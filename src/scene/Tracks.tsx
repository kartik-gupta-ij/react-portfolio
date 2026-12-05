import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, pointAt, curvatureAt, fbm } from './terrain';
import { snowNormalMap } from './materials';
import { scroll } from '../scroll';
import { debug } from './state';

const SKI_GAP = 0.24; // half the distance between the two skis, in world units
const WIDTH = 0.24;
/**
 * Cross-section of one carve, left to right: a little berm of pushed-up snow,
 * the groove wall, the groove floor, the other wall and berm. Offsets are
 * [across, height]; the groove sits slightly below the surface so the low sun
 * shades its walls.
 */
const PROFILE: [number, number][] = [
  [-0.95, 0.0],
  [-0.6, 0.045], // berm of snow pushed out by the edge
  [-0.38, 0.0],
  [-0.24, -0.035], // groove floor, cut by the ski's sidecut
  [0.24, -0.035],
  [0.38, 0.0],
  [0.6, 0.045],
  [0.95, 0.0],
];
const SHADE: number[] = [1, 1, 0.85, 0.7, 0.7, 0.85, 1, 1];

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
    const groove = new THREE.Color('#b4c3d9'); // packed, glazed snow in the shaded cut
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
      // In a turn the outside ski carries most of the weight: its groove is cut deeper
      // and its berm pushed higher; the inside ski leaves a lighter mark. Tipped hard on
      // edge, both cuts get narrower. (Curvature < 0 is a left turn here.)
      const bend = THREE.MathUtils.clamp(Math.abs(curvatureAt(t)) * 55, 0, 1);
      const outsideSide = -Math.sign(curvatureAt(t)) || 1;
      const chatter = (fbm(t * 900, 3.7) - 0.5) * 0.02; // tiny edge chatter in the line
      for (const side of [-1, 1]) {
        const weight = side === outsideSide ? 1 + bend * 0.7 : 1 - bend * 0.45;
        const narrow = 1 - bend * 0.3;
        PROFILE.forEach(([across, h0], k) => {
          const h = h0 * weight;
          const off = side * SKI_GAP + across * WIDTH * narrow + chatter;
          const x = p.x + nx * off;
          const z = p.z + nz * off;
          // lifted so even the groove floor stays above the (coarser) terrain mesh
          pos.push(x, heightAt(x, z) + 0.055 + h, z);
          c.copy(groove).lerp(lip, (SHADE[k] - 0.7) / 0.3);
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
            // counter-clockwise seen from above, so the faces point up at the camera
            idx.push(a, a + 1, b, a + 1, b + 1, b);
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
      roughness: 0.28,
      envMapIntensity: 0.7, // the cut sees less of the open sky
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
    const t = THREE.MathUtils.clamp(scroll.current - 0.0009, 0, 1);
    const n = Math.floor(t * samples);
    debug.trailSegments = n;
    geometry.setDrawRange(0, n * indicesPerSample);
  });

  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />;
}
