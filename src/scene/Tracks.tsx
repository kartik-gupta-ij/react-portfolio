import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, pointAt } from './terrain';
import { scroll } from '../scroll';

const SAMPLES = 1600;
const SKI_GAP = 0.2; // half the distance between the two skis, in world units
const WIDTH = 0.085;

/**
 * Carve marks cut into the snow behind the skis. The whole line is built once,
 * but only the part the skier has already passed is drawn, so tracks appear as
 * the skier goes and disappear again when the visitor scrolls back up.
 */
export function Tracks() {
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => {
    const pos: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      pointAt(t, p);
      pointAt(Math.min(1, t + 1 / SAMPLES), q);
      const fx = q.x - p.x;
      const fz = q.z - p.z;
      const len = Math.hypot(fx, fz) || 1;
      const nx = -fz / len;
      const nz = fx / len;
      for (const side of [-1, 1]) {
        for (const edge of [-1, 1]) {
          const off = side * SKI_GAP + edge * (WIDTH / 2);
          const x = p.x + nx * off;
          const z = p.z + nz * off;
          pos.push(x, heightAt(x, z) + 0.035, z);
        }
      }
      if (i < SAMPLES) {
        const a = i * 4;
        const b = (i + 1) * 4;
        // left ski strip, then right ski strip
        idx.push(a, b, a + 1, a + 1, b, b + 1);
        idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.setDrawRange(0, 0);
    return geo;
  }, []);

  useFrame(() => {
    // Trail ends a little behind the skier's boots.
    const t = THREE.MathUtils.clamp(scroll.current - 0.0025, 0, 1);
    geometry.setDrawRange(0, Math.floor(t * SAMPLES) * 12);
  });

  return (
    <mesh ref={mesh} geometry={geometry} receiveShadow frustumCulled={false}>
      <meshStandardMaterial color="#dbe5f2" roughness={0.35} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}
