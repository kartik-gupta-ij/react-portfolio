import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Skier, type SkierMotion } from './Skier';
import { debug } from './state';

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
const hipsWorld = new THREE.Vector3(); // matches the stand-in skier, before the run's 1.4× scale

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
    root.traverse((o) => {
      if (/ground/i.test(o.name)) o.visible = false;
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false; // skinned bounds don't follow the animation
      }
      if (!chest && /DEF-spine\.003/.test(o.name)) chest = o;
      if (!neck && /DEF-spine\.005/.test(o.name)) neck = o;
      if (!hips && /^DEF-spine_\d+$/.test(o.name)) hips = o;
    });
    const mixer = new THREE.AnimationMixer(root);
    const clip = gltf.animations[0];
    if (clip) mixer.clipAction(clip).play();
    // Measure the posed figure (not the hidden ground) to scale and plant it on the snow.
    mixer.update(0);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.visible) box.expandByObject(o, true);
    });
    const height = box.max.y - box.min.y || 1;
    const scale = TARGET_HEIGHT / height;
    return { root, mixer, chest, neck, hips, scale, footY: box.min.y };
  }, [gltf]);

  useEffect(() => () => void rig.mixer.stopAllAction(), [rig]);

  useFrame((_, dt) => {
    const m = motion.current;
    // Cycle tempo follows ground speed; a gentle idle rhythm when nearly stopped.
    rig.mixer.timeScale = 0.35 + Math.min(1.4, m.speed * 2.4);
    rig.mixer.update(Math.min(dt, 1 / 20));
    if (lean.current) lean.current.rotation.z = m.lean * 0.85;
    // Additive on top of the baked pose: chest faces down the fall line.
    if (rig.chest) rig.chest.rotation.y += -m.counter * 0.35;
    if (rig.neck) rig.neck.rotation.y += -m.counter * 0.2;
    // The baked cycle sways the whole skier about ±2.3 m sideways (root motion), and
    // the skis and poles travel with it. Our run already provides the path, so keep
    // the hips centred over our ski line: cancel the horizontal root drift each frame.
    if (rig.hips) {
      rig.root.position.set(0, 0, 0);
      rig.root.updateMatrixWorld(true);
      rig.hips.getWorldPosition(hipsWorld);
      rig.root.worldToLocal(hipsWorld);
      rig.root.position.set(-hipsWorld.x, -rig.footY, -hipsWorld.z);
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
