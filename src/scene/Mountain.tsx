import { useMemo } from 'react';
import * as THREE from 'three';
import { RUN_LENGTH, GATE_T, FINISH_T, SLOPE, heightAt, pointAt, trackX, fbm } from './terrain';

const SNOW = '#eef3fb';
const SHADOW_BLUE = '#9fb4d6';

function Terrain() {
  const geometry = useMemo(() => {
    const width = 260;
    const depth = RUN_LENGTH + 160;
    const geo = new THREE.PlaneGeometry(width, depth, 130, 290);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -depth / 2 + 60);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const snow = new THREE.Color(SNOW);
    const shade = new THREE.Color(SHADOW_BLUE);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, heightAt(x, z));
      const off = Math.abs(x - trackX(z));
      const k = THREE.MathUtils.clamp((off - 8) / 60, 0, 1) * 0.55 + fbm(x * 0.1, z * 0.1) * 0.15;
      tmp.copy(snow).lerp(shade, k);
      colors.set([tmp.r, tmp.g, tmp.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.9} metalness={0} flatShading />
    </mesh>
  );
}

/** Groomed piste tracks: two faint grooves following the slalom line. */
function PisteLines() {
  const geometry = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const p = new THREE.Vector3();
    for (let i = 0; i <= 400; i++) {
      pointAt(i / 400, p);
      pts.push(p.clone().add(new THREE.Vector3(0, 0.05, 0)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 600, 0.08, 4, false);
  }, []);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color="#c9d6ea" transparent opacity={0.8} />
    </mesh>
  );
}

function Trees() {
  const { matrices, count } = useMemo(() => {
    const m: THREE.Matrix4[] = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 900 && m.length < 420; i++) {
      const z = 40 - rnd() * (RUN_LENGTH + 140);
      const side = rnd() < 0.5 ? -1 : 1;
      const x = trackX(z) + side * (16 + rnd() * 95);
      const s = 1.6 + rnd() * 2.4;
      if (z > -30 && Math.abs(x - trackX(z)) < 45) continue;
      const y = heightAt(x, z);
      const mat = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y + s * 1.6, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * Math.PI, 0)),
        new THREE.Vector3(s, s, s),
      );
      m.push(mat);
    }
    return { matrices: m, count: m.length };
  }, []);

  const capGeometry = useMemo(() => new THREE.ConeGeometry(0.72, 1.6, 6).translate(0, 1.15, 0), []);

  const setMatrices = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    matrices.forEach((mat, i) => mesh.setMatrixAt(i, mat));
    mesh.instanceMatrix.needsUpdate = true;
  };

  return (
    <group>
      <instancedMesh ref={setMatrices} args={[undefined, undefined, count]} castShadow>
        <coneGeometry args={[1, 3.6, 6]} />
        <meshStandardMaterial color="#1f3b4d" flatShading roughness={1} />
      </instancedMesh>
      <instancedMesh ref={setMatrices} args={[capGeometry, undefined, count]}>
        <meshStandardMaterial color="#f4f8ff" flatShading roughness={1} />
      </instancedMesh>
    </group>
  );
}

/** Distant peaks that frame the run. */
function Peaks() {
  // Peaks sit below the slope line and well away from the run, so the piste never cuts through one.
  const peaks = useMemo(() => {
    const spots: [number, number, number][] = [
      [-190, -120, 80], [-150, -300, 110], [175, -200, 95], [210, -380, 120],
      [-60, -620, 170], [90, -650, 190], [-230, -560, 150], [250, -590, 160],
    ];
    return spots.map(([x, z, h]) => [x, z * SLOPE - h * 0.35, z, h]);
  }, []);
  return (
    <group>
      {peaks.map(([x, y, z, h], i) => (
        <group key={i} position={[x, y, z]}>
          <mesh>
            <coneGeometry args={[h * 0.9, h, 5]} />
            <meshStandardMaterial color="#7f95b8" flatShading roughness={1} />
          </mesh>
          <mesh position={[0, h * 0.32, 0]}>
            <coneGeometry args={[h * 0.33, h * 0.37, 5]} />
            <meshStandardMaterial color="#f4f8ff" flatShading roughness={1} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Gate({ t, index }: { t: number; index: number }) {
  const p = pointAt(t);
  const color = index % 2 === 0 ? '#ff5a36' : '#2f6bff';
  const half = 4.2;
  return (
    <group position={[p.x, p.y, p.z]}>
      {[-half, half].map((dx) => (
        <group key={dx} position={[dx, heightAt(p.x + dx, p.z) - p.y, 0]}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <cylinderGeometry args={[0.07, 0.07, 3.2, 6]} />
            <meshStandardMaterial color="#f5f5f5" />
          </mesh>
          <mesh position={[dx < 0 ? 0.55 : -0.55, 2.6, 0]} castShadow>
            <boxGeometry args={[1.1, 0.9, 0.04]} />
            <meshStandardMaterial color={color} roughness={0.6} />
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
          <meshStandardMaterial color="#111827" />
        </mesh>
      ))}
      <mesh position={[0, 7.2, 0]} castShadow>
        <boxGeometry args={[14.6, 1.6, 0.5]} />
        <meshStandardMaterial color="#ff5a36" />
      </mesh>
    </group>
  );
}

export function Mountain() {
  return (
    <group>
      <Terrain />
      <PisteLines />
      <Trees />
      <Peaks />
      {GATE_T.map((t, i) => (
        <Gate key={t} t={t} index={i} />
      ))}
      <FinishArch />
    </group>
  );
}
