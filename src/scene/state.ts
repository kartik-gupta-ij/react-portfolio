import * as THREE from 'three';

/**
 * Live skier state, written by the run each frame and read by the spray, the
 * screen-snow overlay and the end-to-end tests.
 */
export const ski = {
  t: 0,
  pos: new THREE.Vector3(),
  /** World velocity in units per second. */
  vel: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 0, -1),
  right: new THREE.Vector3(1, 0, 0),
  speed: 0,
  lean: 0,
  /** 0..1: how hard the skis are biting into the snow right now. */
  carve: 0,
  /** Camera distance to the skier, used to decide whether spray reaches the lens. */
  camDistance: 10,
};

/** Counters exposed to tests as window.__ski. */
export const debug = {
  frames: 0,
  trailSegments: 0,
  sprayAlive: 0,
  sprayEmitted: 0,
  splats: 0,
  splatsTotal: 0,
  lowPower: false,
  treeTrisPerVariantSet: 0,
  envLoaded: false,
  skierModel: 'loading' as string,
  /** Animation cycle position (0..1); driven by scroll position, not time. */
  skierPhase: 0,
  soundImpacts: 0,
  skierRig: '',
  soundLevels: { carve: 0, wind: 0, dust: 0 },
  /** Lowest ski sole minus the snow surface under it, in metres (per frame / worst seen). */
  skiGap: 0,
  skierScreen: { x: 0.5, y: 0.5 },
  skiGapWorst: 0,
  soundState: 'off' as string,
};

/** Test hook: queue snow hits on the lens without having to ride for them. */
export const lens = { forced: 0 };

declare global {
  interface Window {
    __ski?: { ski: typeof ski; debug: typeof debug; splash: (n?: number) => void; loaded?: Record<string, boolean> };
  }
}

if (typeof window !== 'undefined') {
  window.__ski = { ski, debug, splash: (n = 1) => void (lens.forced += n) };
}

/**
 * Asset loading. The page shows a loading screen until every real asset is in and
 * the shaders have been compiled, so the scene appears once, complete, with no
 * stand-ins swapping out and no first-frame stutter.
 */
export type AssetKey = 'skier' | 'terrain' | 'trees' | 'textures' | 'env' | 'warm';
export const ASSET_LABELS: Record<AssetKey, string> = {
  skier: 'Skier',
  terrain: 'Gulmarg terrain',
  trees: 'Forest',
  textures: 'Snow',
  env: 'Light',
  warm: 'Preparing the slope',
};
export const loaded: Record<AssetKey, boolean> = { skier: false, terrain: false, trees: false, textures: false, env: false, warm: false };
const listeners = new Set<() => void>();
export function markLoaded(key: AssetKey) {
  if (loaded[key]) return;
  loaded[key] = true;
  listeners.forEach((l) => l());
}
export function onLoaded(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export const assetsReadyForWarmup = () => loaded.skier && loaded.terrain && loaded.trees && loaded.textures && loaded.env;

if (typeof window !== 'undefined' && window.__ski) window.__ski.loaded = loaded;
