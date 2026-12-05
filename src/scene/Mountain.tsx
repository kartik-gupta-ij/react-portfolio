import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { RUN_LENGTH, SLOPE, heightAt, trackX, fbm, ridged } from './terrain';
import { Forest } from './Forest';
import { loadGulmarg, gulmargHeight, METRES_PER_UNIT } from './gulmarg';
import { Gates } from './Gates';
import { makeSnowMaterial } from './materials';

const SNOW = new THREE.Color('#ffffff');
const SNOW_SHADE = new THREE.Color('#edf3fb');
const ROCK = new THREE.Color('#5d5a57');
const ROCK_DARK = new THREE.Color('#3b3936');

/** Colour each vertex by slope: snow on gentle ground, bare rock on steep faces. */
function paintBySlope(geo: THREE.BufferGeometry, rockFrom: number, rockTo: number) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const steep = 1 - nrm.getY(i);
    const rock = THREE.MathUtils.smoothstep(steep, rockFrom, rockTo);
    const grain = fbm(x * 0.15, z * 0.15);
    c.copy(SNOW).lerp(SNOW_SHADE, grain * 0.4);
    const r = ROCK.clone().lerp(ROCK_DARK, fbm(x * 0.4, z * 0.4));
    c.lerp(r, rock);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function Piste({ lowPower }: { lowPower: boolean }) {
  const { geometry, material } = useMemo(() => {
    const width = 300;
    const depth = RUN_LENGTH + 200;
    const geo = new THREE.PlaneGeometry(width, depth, lowPower ? 120 : 180, lowPower ? 240 : 360);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -depth / 2 + 70);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
    paintBySlope(geo, 0.32, 0.5);
    return { geometry: geo, material: makeSnowMaterial({ repeat: 140, vertexColors: true }) };
  }, [lowPower]);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

/**
 * The surrounding range, from real elevation data around Gulmarg (see gulmarg.ts).
 * Close to the piste the valley stays groomed; away from it the real ridgelines rise,
 * with snowfields on gentle ground and bare rock on the steep faces. Until the
 * heightmap has loaded, a procedural range of the same scale stands in.
 */
function Range({ lowPower }: { lowPower: boolean }) {
  const [real, setReal] = useState<Float32Array | null>(null);
  useEffect(() => {
    let alive = true;
    loadGulmarg()
      .then((h) => alive && setReal(h))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const { geometry, material } = useMemo(() => {
    const size = 2600;
    const seg = lowPower ? 170 : 300;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -RUN_LENGTH / 2 - 500);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const base = real ? gulmargHeight(real, 0, 0) : 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const off = Math.abs(x - trackX(Math.max(-RUN_LENGTH - 60, Math.min(60, z))));
      const ahead = Math.max(0, -z - RUN_LENGTH - 20);
      const side = THREE.MathUtils.smoothstep(off - 45, 0, 200);
      const farRidge = THREE.MathUtils.smoothstep(ahead, 300, 900);
      const lift = Math.max(side, farRidge);
      let relief: number;
      if (real) {
        // real relief relative to the start of the run, in scene units
        relief = Math.max(0, (gulmargHeight(real, x, z) - base) / METRES_PER_UNIT + 140) + fbm(x * 0.05, z * 0.05) * 4;
      } else {
        relief = ridged(x * 0.0035 + 3.1, z * 0.0035 + 7.7) * 560;
      }
      const valley = -ahead * 0.45;
      pos.setY(i, z * SLOPE - 30 + valley + relief * lift);
    }
    paintBySlope(geo, 0.36, 0.6);
    return { geometry: geo, material: makeSnowMaterial({ repeat: 200, vertexColors: true }) };
  }, [lowPower, real]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

export function Mountain({ lowPower }: { lowPower: boolean }) {
  return (
    <group>
      <Piste lowPower={lowPower} />
      <Range lowPower={lowPower} />
      <Forest lowPower={lowPower} />
      <Gates />
    </group>
  );
}
