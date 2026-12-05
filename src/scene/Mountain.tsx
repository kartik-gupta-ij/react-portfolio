import { useMemo } from 'react';
import * as THREE from 'three';
import { RUN_LENGTH, GATE_T, FINISH_T, SLOPE, heightAt, pointAt, trackX, fbm, ridged } from './terrain';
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

function Piste() {
  const { geometry, material } = useMemo(() => {
    const width = 300;
    const depth = RUN_LENGTH + 200;
    const geo = new THREE.PlaneGeometry(width, depth, 180, 360);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -depth / 2 + 70);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
    paintBySlope(geo, 0.32, 0.5);
    return { geometry: geo, material: makeSnowMaterial({ repeat: 140, vertexColors: true }) };
  }, []);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

/**
 * The surrounding range: ridged-noise massifs that rise steeply away from the
 * run corridor, with snowfields on top and exposed rock on the steep faces.
 */
function Range() {
  const { geometry, material } = useMemo(() => {
    const size = 1500;
    const geo = new THREE.PlaneGeometry(size, size, 260, 260);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -RUN_LENGTH / 2 - 120);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const off = Math.abs(x - trackX(Math.max(-RUN_LENGTH - 60, Math.min(60, z))));
      const ahead = Math.max(0, -z - RUN_LENGTH - 20);
      // Beside the run: steep massifs. Ahead of the finish: the valley keeps dropping
      // away, with a far ridge on the horizon, so the view always reads as downhill.
      const side = THREE.MathUtils.smoothstep(off - 110, 0, 240);
      const farRidge = THREE.MathUtils.smoothstep(ahead, 380, 700);
      const peaks = ridged(x * 0.0035 + 3.1, z * 0.0035 + 7.7) * 560 + fbm(x * 0.02, z * 0.02) * 30;
      const valley = -ahead * 0.55;
      pos.setY(i, z * SLOPE - 30 + valley + peaks * Math.max(side, farRidge));
    }
    paintBySlope(geo, 0.38, 0.62);
    return { geometry: geo, material: makeSnowMaterial({ repeat: 120, vertexColors: true }) };
  }, []);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

/** Spruce trees: three tiers of foliage with snow resting on each tier. */
function Trees() {
  const { matrices, count, tiers, caps, trunk } = useMemo(() => {
    const m: THREE.Matrix4[] = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 1400 && m.length < 520; i++) {
      const z = 40 - rnd() * (RUN_LENGTH + 140);
      const side = rnd() < 0.5 ? -1 : 1;
      const x = trackX(z) + side * (15 + rnd() * 110);
      if (z > -30 && Math.abs(x - trackX(z)) < 45) continue;
      const s = 1.4 + rnd() * 2.2;
      const y = heightAt(x, z);
      m.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.08, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.08)),
          new THREE.Vector3(s, s * (0.9 + rnd() * 0.3), s),
        ),
      );
    }
    const tierGeos: THREE.BufferGeometry[] = [];
    const capGeos: THREE.BufferGeometry[] = [];
    [
      [1.25, 2.2, 1.6],
      [0.95, 1.9, 2.7],
      [0.62, 1.6, 3.7],
    ].forEach(([r, h, y]) => {
      tierGeos.push(new THREE.ConeGeometry(r, h, 9, 1).translate(0, y, 0));
      capGeos.push(new THREE.ConeGeometry(r * 0.78, h * 0.42, 9, 1).translate(0, y + h * 0.3, 0));
    });
    return {
      matrices: m,
      count: m.length,
      tiers: mergeGeometries(tierGeos),
      caps: mergeGeometries(capGeos),
      trunk: new THREE.CylinderGeometry(0.12, 0.18, 1.2, 6).translate(0, 0.5, 0),
    };
  }, []);

  const setMatrices = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    matrices.forEach((mat, i) => mesh.setMatrixAt(i, mat));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  };

  return (
    <group>
      <instancedMesh ref={setMatrices} args={[trunk, undefined, count]} castShadow>
        <meshStandardMaterial color="#3a2a1e" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={setMatrices} args={[tiers, undefined, count]} castShadow receiveShadow>
        <meshStandardMaterial color="#1d3a2f" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={setMatrices} args={[caps, undefined, count]} castShadow receiveShadow>
        <meshStandardMaterial color="#f4f8ff" roughness={0.6} />
      </instancedMesh>
    </group>
  );
}

/** Minimal merge for non-indexed cone geometries (avoids pulling in BufferGeometryUtils). */
function mergeGeometries(geos: THREE.BufferGeometry[]) {
  const parts = geos.map((g) => g.toNonIndexed());
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  let o = 0;
  parts.forEach((g) => {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nrm.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

function Gate({ t, index }: { t: number; index: number }) {
  const p = pointAt(t);
  const color = index % 2 === 0 ? '#e63b1f' : '#1f55e6';
  const half = 4.2;
  return (
    <group position={[p.x, p.y, p.z]}>
      {[-half, half].map((dx) => (
        <group key={dx} position={[dx, heightAt(p.x + dx, p.z) - p.y, 0]}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.05, 3.2, 8]} />
            <meshStandardMaterial color={color} roughness={0.35} metalness={0.1} />
          </mesh>
          <mesh position={[dx < 0 ? 0.55 : -0.55, 2.55, 0]} castShadow>
            <boxGeometry args={[1.1, 0.95, 0.02]} />
            <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={0.25} roughness={0.5} sheen={1} sheenColor="#ffffff" side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function FinishArch() {
  const p = pointAt(FINISH_T);
  return (
    <group position={[p.x, p.y, p.z]}>
      {[-7, 7].map((dx) => (
        <mesh key={dx} position={[dx, 3.5, 0]} castShadow>
          <boxGeometry args={[0.6, 7, 0.6]} />
          <meshStandardMaterial color="#111827" roughness={0.3} metalness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 7.2, 0]} castShadow>
        <boxGeometry args={[14.6, 1.6, 0.5]} />
        <meshPhysicalMaterial color="#e63b1f" roughness={0.35} clearcoat={0.6} />
      </mesh>
    </group>
  );
}

export function Mountain() {
  return (
    <group>
      <Piste />
      <Range />
      <Trees />
      {GATE_T.map((t, i) => (
        <Gate key={t} t={t} index={i} />
      ))}
      <FinishArch />
    </group>
  );
}
