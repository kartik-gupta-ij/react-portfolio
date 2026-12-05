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
};

declare global {
  interface Window {
    __ski?: { ski: typeof ski; debug: typeof debug };
  }
}

if (typeof window !== 'undefined') {
  window.__ski = { ski, debug };
}
