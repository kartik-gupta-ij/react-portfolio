import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, pointAt } from './terrain';
import { snowNormalMap } from './materials';
import { scroll } from '../scroll';
import { debug } from './state';

const SKI_GAP = 0.2; // half the distance between the two skis, in world units
const WIDTH = 0.13;
/**
 * Cross-section of one carve, left to right: a little berm of pushed-up snow,
 * the groove wall, the groove floor, the other wall and berm. Offsets are
 * [across, height]; the groove sits slightly below the surface so the low sun
 * shades its walls.
 */
const PROFILE: [number, number][] = [
  [-0.75, 0.0],
  [-0.5, 0.022],
  [-0.28, -0.012],
  [0.28, -0.012],
  [0.5, 0.022],
  [0.75, 0.0],
];
const SHADE: number[] = [1, 1, 0.8, 0.8, 1, 1];

/**
 * Carve marks cut into the snow behind the skis. The whole line is built once,
 * but only the part the skier has already passed is drawn, so the tracks
 * appear as the skier goes and disappear again when the visitor scrolls back.
 */
export function Tracks({ samples = 1600 }: { samples?: number }) {
  const { geometry, material } = useMemo(() => {
    const cols = PROFILE.length;
    const perSample = cols * 2; // two skis
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const groove = new THREE.Color('#c3d1e4');
    const lip = new THREE.Color('#ffffff');
    const c = new THREE.Color();
    let dist = 0;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      pointAt(t, p);
      pointAt(Math.min(1, t + 1 / samples), q);
      const fx = q.x - p.x;
      const fz = q.z - p.z;
      const len = Math.hypot(fx, fz) || 1;
      const nx = -fz / len;
      const nz = fx / len;
      for (const side of [-1, 1]) {
        PROFILE.forEach(([across, h], k) => {
          const off = side * SKI_GAP + across * WIDTH;
          const x = p.x + nx * off;
          const z = p.z + nz * off;
          pos.push(x, heightAt(x, z) + 0.03 + h, z);
          c.copy(groove).lerp(lip, SHADE[k] === 1 ? 1 : 0);
          col.push(c.r, c.g, c.b);
          uv.push((k / (cols - 1)) * 0.5, dist * 2);
        });
      }
      dist += len;
      if (i < samples) {
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          for (let k = 0; k < cols - 1; k++) {
            const a = i * perSample + sIdx * cols + k;
            const b = a + perSample;
            idx.push(a, b, a + 1, a + 1, b, b + 1);
          }
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.setDrawRange(0, 0);
    // Compressed-snow texture: the same grain as the piste but stretched along the track.
    const normalMap = snowNormalMap().clone();
    normalMap.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    return { geometry: geo, material: mat };
  }, [samples]);

  const indicesPerSample = (PROFILE.length - 1) * 2 * 6;

  useFrame(() => {
    // The trail ends just behind the skier's boots.
    const t = THREE.MathUtils.clamp(scroll.current - 0.0022, 0, 1);
    const n = Math.floor(t * samples);
    debug.trailSegments = n;
    geometry.setDrawRange(0, n * indicesPerSample);
  });

  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />;
}
