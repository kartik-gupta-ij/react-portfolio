import * as THREE from 'three';

/** Length of the run down the mountain, in world units. */
export const RUN_LENGTH = 420;
/** How steeply the run falls: y drops this much per unit of distance. */
export const SLOPE = 0.58; // ~30°, a proper red/black run
/** Where each chapter's gate sits along the run (0 = top, 1 = finish). */
export const GATE_T = [0.14, 0.3, 0.46, 0.62, 0.78];
export const FINISH_T = 0.94;

/** Cheap deterministic value noise, so the mountain is the same on every load. */
function hash(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x: number, z: number) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number) {
  let total = 0;
  let amp = 1;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    total += smoothNoise(x * freq, z * freq) * amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / 1.875;
}

/** The slalom line the skier follows: x as a function of distance down the run. */
/** Main turn rhythm of the slalom (radians per unit of distance). */
export const TURN_FREQ = 0.045;

export function trackX(z: number) {
  const d = -z;
  return Math.sin(d * TURN_FREQ) * 11 + Math.sin(d * 0.013 + 1.3) * 6;
}

/** Terrain height. The piste around the track is groomed smooth; it gets rougher further out. */
export function heightAt(x: number, z: number) {
  const base = z * SLOPE;
  const off = Math.abs(x - trackX(z));
  const rough = THREE.MathUtils.smoothstep(off, 6, 26);
  // The groomed piste is nearly smooth; small surface texture grows away from it.
  const bumps = fbm(x * 0.06, z * 0.06) * 6 * rough + fbm(x * 0.2, z * 0.2) * (0.12 + 0.5 * rough);
  // gentle rolls up to the tree line; the real Gulmarg terrain forms the valley sides beyond
  const banks = Math.min(14, Math.pow(Math.max(0, off - 18) * 0.12, 2) * 2.2);
  return base + bumps + banks;
}

/** Skier position at run progress t in [0, 1]. */
export function pointAt(t: number, target = new THREE.Vector3()) {
  const z = -t * RUN_LENGTH;
  const x = trackX(z);
  return target.set(x, heightAt(x, z), z);
}

/** Ridged multifractal noise: sharp crests like real alpine ridgelines. */
export function ridged(x: number, z: number) {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < 6; i++) {
    let n = 1 - Math.abs(smoothNoise(x * freq, z * freq) * 2 - 1);
    n *= n * weight;
    weight = THREE.MathUtils.clamp(n * 2, 0, 1);
    total += n * amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return total;
}

/** Curvature of the slalom line at progress t (1 / turn radius, signed). */
export function curvatureAt(t: number) {
  const e = 0.002;
  const a = pointAt(Math.max(0, t - e));
  const b = pointAt(t);
  const c = pointAt(Math.min(1, t + e));
  const d1 = new THREE.Vector2(b.x - a.x, b.z - a.z);
  const d2 = new THREE.Vector2(c.x - b.x, c.z - b.z);
  const ang = Math.atan2(d1.x * d2.y - d1.y * d2.x, d1.dot(d2));
  const len = (d1.length() + d2.length()) / 2 || 1;
  return ang / len;
}
