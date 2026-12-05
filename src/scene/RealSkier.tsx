import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { debug, ski, markLoaded } from './state';

/** Shared motion state written by the run each frame. */
export type SkierMotion = {
  lean: number;
  speed: number;
  counter: number;
  plant: number;
  plantSide: number;
};
import { RUN_LENGTH, TURN_FREQ, heightAt } from './terrain';

/**
 * "Skiing Lady" by lancehuang526 (Sketchfab), CC BY 4.0: a rigged skier in full
 * gear with a hand-animated skiing cycle. Optimised for the web with glTF-Transform
 * (WebP textures, meshopt geometry): 7.0 MB → 1.4 MB.
 *
 * The baked cycle supplies the realistic body mechanics; on top of it the run adds
 * what the cycle can't know: the carving lean that balances each turn (from speed
 * and curvature), chest counter-rotation toward the fall line, and a cycle tempo
 * that follows ground speed.
 */
const TARGET_HEIGHT = 1.78;
const hipsWorld = new THREE.Vector3();
const inv = new THREE.Matrix4();
const rel = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const lowest = new THREE.Vector3();
const lastLowest = new THREE.Vector3();
const invF = new THREE.Matrix4();
const toParent = new THREE.Matrix4();
const m3 = new THREE.Matrix3();
const shift = new THREE.Vector3();
const worldLow = new THREE.Vector3();
let hasLowest = false;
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
        markLoaded('skier');
      })
      .catch(() => (debug.skierModel = 'fallback'));
    return () => {
      alive = false;
    };
  }, []);

  if (!gltf) return null; // the loading screen covers this; no stand-in skier
  return <LoadedSkier gltf={gltf} motion={motion} />;
}

function LoadedSkier({ gltf, motion }: { gltf: GLTF; motion: React.MutableRefObject<SkierMotion> }) {
  const lean = useRef<THREE.Group>(null);
  const rig = useMemo(() => {
    const root = gltf.scene;
    let chest = null as THREE.Object3D | null;
    let neck = null as THREE.Object3D | null;
    let hips = null as THREE.Object3D | null;
    const skiMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if (/ground/i.test(o.name)) o.visible = false;
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow the animation
        if (/^ski\.?[LR]/.test(m.name) || /^ski\.?[LR]/.test(m.parent?.name ?? '')) {
          // Keep a sample of the ski's real vertices: the lowest one is the sole. (A
          // bounding box of a tilted ski reaches lower than the ski does, which lifted
          // the skier off the snow.)
          const pos = m.geometry.attributes.position;
          const step = Math.max(1, Math.floor(pos.count / 160));
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k < pos.count; k += step) pts.push(new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)));
          m.userData.solePoints = pts;
          skiMeshes.push(m);
        }
      }
      if (!chest && /DEF-spine\.?003/.test(o.name)) chest = o;
      if (!neck && /DEF-spine\.?005/.test(o.name)) neck = o;
      if (!hips && /^DEF-spine_\d+$/.test(o.name)) hips = o;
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
    debug.skierRig = [skiMeshes.length, !!chest, !!hips].join(',');
    return { root, mixer, chest, neck, hips, skiMeshes, scale, duration, swingPhase };
  }, [gltf]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

  useFrame(() => {
    const m = motion.current;
    // Contact check for the realism tests, on the frame that was just rendered (its
    // matrices are consistent: this component runs before the run moves the skier).
    if (hasLowest && lean.current?.parent) {
      worldLow.copy(lastLowest).applyMatrix4(lean.current!.parent!.matrixWorld);
      const gap = worldLow.y - heightAt(worldLow.x, worldLow.z);
      debug.skiGap = gap;
      if (ski.t > 0.01 && Math.abs(gap) > Math.abs(debug.skiGapWorst)) debug.skiGapWorst = gap;
    }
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

    // Physics layered on the baked pose: a little extra inclination from the
    // carving lean (the cycle already leans), and the chest facing the fall line.
    if (lean.current) lean.current.rotation.z = m.lean * 0.35;
    // (No per-bone additive twists: this skeleton is flat, so rotating one spine bone
    // alone tears the mesh at the neck and shoulders. The baked cycle already
    // counter-rotates the upper body.)

    // Keep the hips centred over our ski line (the cycle's own sideways sway is the
    // slalom we already ride), and stand the skis exactly on the snow surface.
    rig.root.position.set(0, 0, 0);
    const leanGroup = lean.current!;
    leanGroup.updateMatrixWorld(true);
    inv.copy(rig.root.matrixWorld).invert();
    let hx = 0;
    let hz = 0;
    if (rig.hips) {
      rig.hips.getWorldPosition(hipsWorld).applyMatrix4(inv);
      hx = hipsWorld.x;
      hz = hipsWorld.z;
    }
    rig.root.position.set(-hx, 0, -hz);
    leanGroup.updateMatrixWorld(true);

    // Stand the skis on the snow AFTER every rotation (the lean into the turn rolls
    // the skier about the point between the skis, which would push the inside ski
    // under the surface): find the lowest sole point in the slope-aligned frame of
    // the skier and lift or lower the whole figure so it sits exactly on y = 0.
    const frame = leanGroup.parent!;
    invF.copy(frame.matrixWorld).invert();
    let floor = Infinity;
    for (const mesh of rig.skiMeshes) {
      rel.multiplyMatrices(invF, mesh.matrixWorld);
      for (const p of mesh.userData.solePoints as THREE.Vector3[]) {
        tmpV.copy(p).applyMatrix4(rel);
        if (tmpV.y < floor) {
          floor = tmpV.y;
          lowest.copy(tmpV);
        }
      }
    }
    if (Number.isFinite(floor)) {
      toParent.copy(rig.root.parent!.matrixWorld).invert().multiply(frame.matrixWorld);
      shift.set(0, -floor, 0).applyMatrix3(m3.setFromMatrix4(toParent));
      rig.root.position.add(shift);
      // contact bookkeeping: the lowest point now sits at y = 0 in the skier's frame
      lastLowest.set(lowest.x, 0, lowest.z);
      hasLowest = true;
    }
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
