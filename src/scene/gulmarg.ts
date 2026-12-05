/**
 * Real terrain around Gulmarg, Kashmir: elevation tiles (AWS Open Data / Mapzen
 * "terrarium", zoom 12) stitched into one 768×768 image covering ~24 km of the
 * Pir Panjal range, from Apharwat (4,259 m) down to the Gulmarg meadow.
 *
 * The run is laid on the real fall line: it starts at the Kongdori bowl and points
 * toward Gulmarg (bearing ~53°, east-north-east), so the ridges beside the piste
 * and on the horizon are the actual ridgelines seen when skiing there.
 */
const SIZE = 768;
const METRES_PER_PX = 31.67;
const START_PX = { u: 255, v: 446 }; // Kongdori
const BEARING = (53 * Math.PI) / 180; // run direction: towards Gulmarg
/** Scene units are about 7 m when mapping real terrain into the scene. */
export const METRES_PER_UNIT = 7;

let heights: Float32Array | null = null;
let loading: Promise<Float32Array> | null = null;

export function loadGulmarg(): Promise<Float32Array> {
  if (heights) return Promise.resolve(heights);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, SIZE, SIZE).data;
      const h = new Float32Array(SIZE * SIZE);
      for (let i = 0; i < SIZE * SIZE; i++) {
        // terrarium encoding: metres = R*256 + G + B/256 - 32768
        h[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
      }
      heights = h;
      resolve(h);
    };
    img.onerror = reject;
    img.src = '/assets/gulmarg_terrarium.png';
  });
  return loading;
}

/** Real elevation in metres under a scene position (bilinear, clamped to the map). */
export function gulmargHeight(h: Float32Array, x: number, z: number) {
  const forward = -z * METRES_PER_UNIT;
  const right = x * METRES_PER_UNIT;
  const east = forward * Math.sin(BEARING) + right * Math.cos(BEARING);
  const north = forward * Math.cos(BEARING) - right * Math.sin(BEARING);
  const u = Math.min(SIZE - 1.001, Math.max(0, START_PX.u + east / METRES_PER_PX));
  const v = Math.min(SIZE - 1.001, Math.max(0, START_PX.v - north / METRES_PER_PX));
  const u0 = Math.floor(u);
  const v0 = Math.floor(v);
  const fu = u - u0;
  const fv = v - v0;
  const i = v0 * SIZE + u0;
  const a = h[i];
  const b = h[i + 1];
  const c = h[i + SIZE];
  const d = h[i + SIZE + 1];
  return a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
}
