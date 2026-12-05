import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Skier, type SkierMotion } from './Skier';
import { debug, ski } from './state';
import { RUN_LENGTH, TURN_FREQ } from './terrain';

/**
 * "Skiing Lady" by lancehuang526 (Sketchfab), CC BY 4.0: a rigged skier in full
 * gear with a hand-animated skiing cycle. Optimised for the web with glTF-Transform
 * (WebP textures, meshopt geometry): 7.0 MB → 1.4 MB.
 *
 * The baked cycle supplies the realistic body mechanics; on top of it the run adds
 * what the cycle can't know: the carving lean that balances each turn (from speed
 * and curvature), chest counter-rotation toward the fall line, and a cycle tempo
 * that follows ground speed. Until the model has loaded, the simple skier stands in.
 */
const TARGET_HEIGHT = 1.78;
const hipsWorld = new THREE.Vector3();
const inv = new THREE.Matrix4();
const rel = new THREE.Matrix4();
const tmpBox = new THREE.Box3();
const grip = new THREE.Matrix4();
const target = new THREE.Matrix4();
const local = new THREE.Matrix4();
const qp = new THREE.Quaternion();

const upAxis = new THREE.Vector3();
const rightAxis = new THREE.Vector3();
const dirA = new THREE.Vector3();
const dirB = new THREE.Vector3();
const pa = new THREE.Vector3();
const pb = new THREE.Vector3();
const qAim = new THREE.Quaternion();
const qId = new THREE.Quaternion();

const wp = new THREE.Vector3();
const wq = new THREE.Quaternion();

/**
 * Rotate a set of bones rigidly about the `joint` bone so that the segment joint→`tip`
 * points along `dir` (world), blended by `weight`. Works with flat skeletons, where
 * moving a limb means moving every bone of it.
 */
function aimChain(bones: THREE.Object3D[], joint: THREE.Object3D, tip: THREE.Object3D, dir: THREE.Vector3, weight: number) {
  joint.getWorldPosition(pa);
  tip.getWorldPosition(pb);
  qAim.setFromUnitVectors(pb.sub(pa).normalize(), dir);
  qId.identity().slerp(qAim, weight);
  for (const b of bones) {
    b.getWorldPosition(wp);
    b.getWorldQuaternion(wq);
    wp.sub(pa).applyQuaternion(qId).add(pa);
    wq.premultiply(qId);
    const parent = b.parent!;
    parent.getWorldQuaternion(qp);
    b.position.copy(parent.worldToLocal(wp.clone()));
    b.quaternion.copy(qp.invert().multiply(wq));
  }
}

let cached: Promise<GLTF> | null = null;
function loadSkier() {
  if (!cached) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    cached = loader.loadAsync('/assets/skier.glb');
  }
  return cached;
}

export function SkierModel({ motion }: { motion: React.MutableRefObject<SkierMotion> }) {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  useEffect(() => {
    let alive = true;
    loadSkier()
      .then((g) => {
        if (alive) setGltf(g);
        debug.skierModel = 'skiing-lady';
      })
      .catch(() => (debug.skierModel = 'fallback'));
    return () => {
      alive = false;
    };
  }, []);

  if (!gltf) return <Skier motion={motion} />;
  return <LoadedSkier gltf={gltf} motion={motion} />;
}

function LoadedSkier({ gltf, motion }: { gltf: GLTF; motion: React.MutableRefObject<SkierMotion> }) {
  const lean = useRef<THREE.Group>(null);
  const rig = useMemo(() => {
    const root = gltf.scene;
    let chest = null as THREE.Object3D | null;
    let neck = null as THREE.Object3D | null;
    let hips = null as THREE.Object3D | null;
    let upperArmR = null as THREE.Object3D | null;
    let forearmR = null as THREE.Object3D | null;
    let handR = null as THREE.Object3D | null;
    let poleR = null as THREE.Object3D | null;
    const armR: THREE.Object3D[] = []; // every bone from shoulder to fingertips (flat hierarchy)
    const foreR: THREE.Object3D[] = []; // elbow to fingertips
    const skiMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if (/ground/i.test(o.name)) o.visible = false;
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow the animation
        if (/^ski\.?[LR]/.test(m.name) || /^ski\.?[LR]/.test(m.parent?.name ?? '')) {
          m.geometry.computeBoundingBox();
          skiMeshes.push(m);
        }
      }
      if (!chest && /DEF-spine\.?003/.test(o.name)) chest = o;
      if (!neck && /DEF-spine\.?005/.test(o.name)) neck = o;
      if (!hips && /^DEF-spine_\d+$/.test(o.name)) hips = o;
      if (!upperArmR && /^DEF-upper_arm\.?R_\d+$/.test(o.name)) upperArmR = o;
      if (!forearmR && /^DEF-forearm\.?R_\d+$/.test(o.name)) forearmR = o;
      if (!handR && /^DEF-hand\.?R_\d+$/.test(o.name)) handR = o;
      if (!poleR && /^pole\.?R$/.test(o.name)) poleR = o;
      // This export's skeleton is flat: every bone is a child of the root, not of its
      // neighbour, so posing an arm means moving all of its bones together.
      if (/^DEF-(upper_arm|forearm|hand|palm|f_|thumb)[^]*R_\d+$/.test(o.name) && !/_end_/.test(o.name)) {
        armR.push(o);
        if (!/upper_arm/.test(o.name)) foreR.push(o);
      }
    });
    const mixer = new THREE.AnimationMixer(root);
    const clip = gltf.animations[0];
    const duration = clip?.duration ?? 1;
    if (clip) mixer.clipAction(clip).play();

    // Measure the posed figure (not the hidden ground) to scale it.
    mixer.setTime(0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.visible) box.expandByObject(o, true);
    });
    const scale = TARGET_HEIGHT / (box.max.y - box.min.y || 1);

    // The cycle is one left turn and one right turn: the hips swing side to side.
    // Find the phase of that swing (first Fourier component) so the cycle can be
    // locked to the turns of our slalom line.
    let c = 0;
    let sn = 0;
    const N = 48;
    const v = new THREE.Vector3();
    for (let k = 0; k < N; k++) {
      mixer.setTime((k / N) * duration);
      root.updateMatrixWorld(true);
      if (hips) {
        hips.getWorldPosition(v);
        root.worldToLocal(v);
        c += v.x * Math.cos((2 * Math.PI * k) / N);
        sn += v.x * Math.sin((2 * Math.PI * k) / N);
      }
    }
    const swingPhase = Math.atan2(sn, c); // hips x ≈ A·cos(2πτ/D − swingPhase)
    // The loader strips '.' from names (ski.L -> skiL); report what was found.
    debug.skierRig = [skiMeshes.length, !!chest, !!hips, !!upperArmR, !!forearmR, !!handR, !!poleR, armR.length, foreR.length].join(',');
    return { root, mixer, chest, neck, hips, upperArmR, forearmR, handR, poleR, armR, foreR, skiMeshes, scale, duration, swingPhase };
  }, [gltf]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

  useFrame((state) => {
    const m = motion.current;
    // The pose is a function of where the skier is on the run, not of the clock:
    // stop scrolling and the skier holds still; scroll back and the motion reverses.
    // Path phase θ = distance · TURN_FREQ matches the slalom's main turn rhythm; the
    // model's hips swing to the outside of each turn in step with it. (The model is
    // turned 180°, so its +x is our −x, hence the π/2 shift.)
    const distance = ski.t * RUN_LENGTH;
    const theta = distance * TURN_FREQ;
    const cycle = (((theta + rig.swingPhase + Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1;
    rig.mixer.setTime(cycle * rig.duration);
    debug.skierPhase = cycle;

    // Greeting: on the opening frame the skier waves to the visitor with the right
    // hand (pole still in it), then settles into the run as scrolling begins.
    const wave = 1 - THREE.MathUtils.smoothstep(ski.t, 0.004, 0.03);
    if (wave > 0.001 && rig.upperArmR && rig.forearmR && rig.handR && rig.poleR) {
      rig.root.updateMatrixWorld(true);
      // keep the pole in the glove: remember the grip relative to the hand
      grip.copy(rig.handR.matrixWorld).invert().multiply(rig.poleR.matrixWorld);
      // Aim the bones rather than spin them: upper arm up and out to her right side,
      // forearm upright, swinging side to side at the elbow.
      const up = upAxis.set(0, 1, 0);
      const right = rightAxis.set(-1, 0, 0).transformDirection(rig.root.matrixWorld); // model faces +Z, her right is -X
      aimChain(rig.armR, rig.upperArmR, rig.forearmR, dirA.copy(up).multiplyScalar(0.55).addScaledVector(right, 0.85).normalize(), wave);
      rig.root.updateMatrixWorld(true);
      const swing = Math.sin(state.clock.elapsedTime * 6.5) * 0.45;
      aimChain(rig.foreR, rig.forearmR, rig.handR, dirB.copy(up).addScaledVector(right, swing).normalize(), wave);
      rig.root.updateMatrixWorld(true);
      target.multiplyMatrices(rig.handR.matrixWorld, grip);
      local.copy(rig.poleR.parent!.matrixWorld).invert().multiply(target);
      local.decompose(rig.poleR.position, rig.poleR.quaternion, rig.poleR.scale);
    }

    // Physics layered on the baked pose: a little extra inclination from the
    // carving lean (the cycle already leans), and the chest facing the fall line.
    if (lean.current) lean.current.rotation.z = m.lean * 0.35;
    if (rig.chest) rig.chest.rotation.y += -m.counter * 0.35;
    if (rig.neck) rig.neck.rotation.y += -m.counter * 0.2;

    // Keep the hips centred over our ski line (the cycle's own sideways sway is the
    // slalom we already ride), and stand the skis exactly on the snow surface.
    rig.root.position.set(0, 0, 0);
    rig.root.updateMatrixWorld(true);
    inv.copy(rig.root.matrixWorld).invert();
    let hx = 0;
    let hz = 0;
    if (rig.hips) {
      rig.hips.getWorldPosition(hipsWorld).applyMatrix4(inv);
      hx = hipsWorld.x;
      hz = hipsWorld.z;
    }
    let floor = Infinity;
    for (const mesh of rig.skiMeshes) {
      rel.multiplyMatrices(inv, mesh.matrixWorld);
      tmpBox.copy(mesh.geometry.boundingBox!).applyMatrix4(rel);
      floor = Math.min(floor, tmpBox.min.y);
    }
    if (!Number.isFinite(floor)) floor = 0;
    rig.root.position.set(-hx, -floor, -hz);
  });

  return (
    <group ref={lean}>
      {/* The model faces +Z; the run moves the skier along -Z, so turn it around. */}
      <group rotation={[0, Math.PI, 0]} scale={rig.scale}>
        <primitive object={rig.root} />
      </group>
    </group>
  );
}
