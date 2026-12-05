import * as THREE from 'three';
import { fbm } from './terrain';
import { markLoaded } from './state';

/**
 * Textures generated in code (no downloads): a fine snow-grain normal map and a
 * soft round sprite for falling snow.
 */
let snowNormal: THREE.Texture | null = null;
export function snowNormalMap() {
  if (snowNormal) return snowNormal;
  const size = 256;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tileable: sample noise on a torus so the edges match.
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      h[y * size + x] =
        fbm(Math.cos(u) * 3 + 10, Math.sin(u) * 3 + Math.cos(v) * 3) * 0.7 +
        fbm(Math.cos(u) * 14 + 40, Math.sin(v) * 14 + Math.sin(u) * 14) * 0.3;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 3.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x];
      const u = h[((y + 1) % size) * size + x];
      const n = new THREE.Vector3((l - r) * strength, (d - u) * strength, 1).normalize();
      const i = (y * size + x) * 4;
      data[i] = (n.x * 0.5 + 0.5) * 255;
      data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  snowNormal = tex;
  return tex;
}

let flake: THREE.Texture | null = null;
export function flakeSprite() {
  if (flake) return flake;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  flake = new THREE.CanvasTexture(c);
  return flake;
}

/**
 * Snow that glints: a standard PBR material plus a shader patch that adds tiny
 * sun-facing sparkles which flicker as the camera moves, like real snow crystals.
 */
/**
 * Photo-scanned snow from Poly Haven ("Snow 02", CC0): normal and roughness maps at
 * 1K (its colour map is not used: the scan is trampled, grey snow). Loaded once and
 * shared; the loading screen waits for both.
 */
const loader = new THREE.TextureLoader();
type Kind = 'normalMap' | 'roughnessMap';
const scanned: Partial<Record<Kind, THREE.Texture>> = {};
let texturesIn = 0;
function scannedSnow(kind: Kind) {
  if (!scanned[kind]) {
    const file = { normalMap: 'snow_nor_gl.jpg', roughnessMap: 'snow_rough.jpg' }[kind];
    const tex = loader.load(`/assets/${file}`, () => {
      texturesIn++;
      if (texturesIn === 2) markLoaded('textures');
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    scanned[kind] = tex;
  }
  return scanned[kind]!;
}

export function makeSnowMaterial(opts: { repeat: number; vertexColors?: boolean }) {
  const tex = (kind: Kind) => {
    const t = scannedSnow(kind).clone();
    t.repeat.set(opts.repeat, opts.repeat);
    t.needsUpdate = true;
    // clones share the image; re-flag when the shared image finishes loading
    scannedSnow(kind).addEventListener?.('update' as never, () => (t.needsUpdate = true));
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: opts.vertexColors ?? false,
    roughness: 1,
    metalness: 0,
    normalMap: tex('normalMap'),
    roughnessMap: tex('roughnessMap'),
    normalScale: new THREE.Vector2(0.32, 0.32),
    // Snow's albedo is ~0.9: lift it slightly so shaded foreground snow stays white, not brown.
    emissive: new THREE.Color('#e9f0fa'),
    emissiveIntensity: 0.12,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSparkleWorld;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvSparkleWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSparkleWorld;
float sparkleHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  vec3 cell = floor(vSparkleWorld * 34.0);
  float h = sparkleHash(cell);
  vec3 viewDir = normalize(cameraPosition - vSparkleWorld);
  float flicker = sparkleHash(cell + floor(viewDir * 40.0));
  float glint = step(0.993, h) * step(0.6, flicker);
  float fade = 1.0 - smoothstep(6.0, 28.0, length(cameraPosition - vSparkleWorld));
  totalEmissiveRadiance += vec3(1.0, 0.99, 0.95) * glint * fade * 2.2;
}`,
      );
  };
  return mat;
}
