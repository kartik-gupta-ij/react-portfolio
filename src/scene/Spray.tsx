import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt } from './terrain';
import { ski, debug } from './state';

const GRAVITY = 9.81;
/** Powder is light: strong air drag stops it fast, which is what makes spray hang. */
const POWDER_DRAG = 2.4;
const CHUNK_DRAG = 0.6;

/**
 * Fine powder as soft points. Each particle is a little ballistic body: thrown
 * from the outside edge of the skis, slowed by air drag, pulled down by gravity,
 * and it settles (then fades) where it lands on the snow.
 */
function Powder({ count }: { count: number }) {
  const ref = useRef<THREE.Points>(null);
  const state = useMemo(() => {
    const pos = new Float32Array(count * 3).fill(-9999);
    const vel = new Float32Array(count * 3);
    const life = new Float32Array(count);
    const maxLife = new Float32Array(count).fill(1);
    const alpha = new Float32Array(count);
    const size = new Float32Array(count);
    return { pos, vel, life, maxLife, alpha, size, cursor: 0, carry: 0 };
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uScale: { value: 300 } },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          attribute float aSize;
          varying float vAlpha;
          uniform float uScale;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * uScale / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float d = length(c);
            if (d > 0.5) discard;
            float soft = smoothstep(0.5, 0.05, d);
            // sunlit top, faintly blue underside, like backlit powder
            vec3 col = mix(vec3(0.80, 0.86, 0.95), vec3(1.0), smoothstep(0.3, -0.3, c.y));
            gl_FragColor = vec4(col, soft * vAlpha);
          }`,
      }),
    [],
  );

  useFrame(({ size: viewport }, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const pts = ref.current;
    if (!pts) return;
    material.uniforms.uScale.value = viewport.height * 0.9;
    const s = state;

    // Emission rate follows how hard the edges bite: speed times lean.
    const rate = ski.carve * 900 * (count / 1400);
    s.carry += rate * dt;
    const outward = Math.sign(ski.lean) || 1; // spray leaves the outside of the turn
    while (s.carry >= 1) {
      s.carry -= 1;
      const i = s.cursor++ % count;
      const ski01 = Math.random() < 0.5 ? -1 : 1;
      const back = 0.3 + Math.random() * 0.9;
      const px = ski.pos.x + ski.right.x * (ski01 * 0.28 + outward * 0.15) - ski.dir.x * back;
      const pz = ski.pos.z + ski.right.z * (ski01 * 0.28 + outward * 0.15) - ski.dir.z * back;
      s.pos[i * 3] = px;
      s.pos[i * 3 + 1] = heightAt(px, pz) + 0.05;
      s.pos[i * 3 + 2] = pz;
      const lateral = (1.5 + ski.speed * 0.22) * (0.5 + Math.random());
      const lift = 1.2 + Math.random() * 2.8 + ski.speed * 0.06;
      s.vel[i * 3] = ski.vel.x * 0.55 + ski.right.x * outward * lateral + (Math.random() - 0.5) * 1.2;
      s.vel[i * 3 + 1] = ski.vel.y * 0.4 + lift;
      s.vel[i * 3 + 2] = ski.vel.z * 0.55 + ski.right.z * outward * lateral + (Math.random() - 0.5) * 1.2;
      s.maxLife[i] = s.life[i] = 0.9 + Math.random() * 1.1;
      s.size[i] = 0.07 + Math.random() * 0.18;
      debug.sprayEmitted++;
    }

    let alive = 0;
    const dragK = Math.exp(-POWDER_DRAG * dt);
    for (let i = 0; i < count; i++) {
      if (s.life[i] <= 0) {
        s.alpha[i] = 0;
        continue;
      }
      alive++;
      s.life[i] -= dt;
      const ix = i * 3;
      s.vel[ix] *= dragK;
      s.vel[ix + 2] *= dragK;
      s.vel[ix + 1] = s.vel[ix + 1] * dragK - GRAVITY * dt;
      s.pos[ix] += s.vel[ix] * dt;
      s.pos[ix + 1] += s.vel[ix + 1] * dt;
      s.pos[ix + 2] += s.vel[ix + 2] * dt;
      const ground = heightAt(s.pos[ix], s.pos[ix + 2]) + 0.02;
      if (s.pos[ix + 1] < ground) {
        // landed: settle on the snow and stop
        s.pos[ix + 1] = ground;
        s.vel[ix] = s.vel[ix + 1] = s.vel[ix + 2] = 0;
      }
      const k = s.life[i] / s.maxLife[i];
      s.alpha[i] = Math.min(1, k * 2.2) * 0.85;
    }
    debug.sprayAlive = alive;
    const g = pts.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  });

  return (
    <points ref={ref} material={material} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[state.pos, 3]} />
        <bufferAttribute attach="attributes-aAlpha" args={[state.alpha, 1]} />
        <bufferAttribute attach="attributes-aSize" args={[state.size, 1]} />
      </bufferGeometry>
    </points>
  );
}

/** Heavier clumps of snow that tumble, bounce once and cast real shadows. */
function Chunks({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const s = useMemo(
    () => ({
      pos: new Float32Array(count * 3).fill(-9999),
      vel: new Float32Array(count * 3),
      spin: new Float32Array(count * 3),
      rot: new Float32Array(count * 3),
      life: new Float32Array(count),
      scale: new Float32Array(count),
      cursor: 0,
      carry: 0,
    }),
    [count],
  );
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const mesh = ref.current;
    if (!mesh) return;
    s.carry += ski.carve * 70 * dt;
    const outward = Math.sign(ski.lean) || 1;
    while (s.carry >= 1) {
      s.carry -= 1;
      const i = s.cursor++ % count;
      const px = ski.pos.x + ski.right.x * outward * 0.4 - ski.dir.x * 0.5;
      const pz = ski.pos.z + ski.right.z * outward * 0.4 - ski.dir.z * 0.5;
      s.pos.set([px, heightAt(px, pz) + 0.08, pz], i * 3);
      const lateral = (2 + ski.speed * 0.25) * (0.6 + Math.random() * 0.8);
      s.vel.set(
        [
          ski.vel.x * 0.6 + ski.right.x * outward * lateral,
          2 + Math.random() * 2.5,
          ski.vel.z * 0.6 + ski.right.z * outward * lateral,
        ],
        i * 3,
      );
      s.spin.set([(Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12], i * 3);
      s.life[i] = 1.4 + Math.random();
      s.scale[i] = 0.05 + Math.random() * 0.07;
    }
    const dragK = Math.exp(-CHUNK_DRAG * dt);
    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      if (s.life[i] <= 0) {
        m.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, m);
        continue;
      }
      s.life[i] -= dt;
      s.vel[ix] *= dragK;
      s.vel[ix + 2] *= dragK;
      s.vel[ix + 1] -= GRAVITY * dt;
      s.pos[ix] += s.vel[ix] * dt;
      s.pos[ix + 1] += s.vel[ix + 1] * dt;
      s.pos[ix + 2] += s.vel[ix + 2] * dt;
      const ground = heightAt(s.pos[ix], s.pos[ix + 2]) + s.scale[i];
      if (s.pos[ix + 1] < ground) {
        s.pos[ix + 1] = ground;
        // one soft bounce, then it sits in the snow
        s.vel[ix + 1] = Math.abs(s.vel[ix + 1]) > 1.5 ? -s.vel[ix + 1] * 0.25 : 0;
        s.vel[ix] *= 0.4;
        s.vel[ix + 2] *= 0.4;
        s.spin[ix] *= 0.5;
        s.spin[ix + 1] *= 0.5;
        s.spin[ix + 2] *= 0.5;
      }
      s.rot[ix] += s.spin[ix] * dt;
      s.rot[ix + 1] += s.spin[ix + 1] * dt;
      s.rot[ix + 2] += s.spin[ix + 2] * dt;
      const shrink = Math.min(1, s.life[i] * 1.5);
      v.set(s.pos[ix], s.pos[ix + 1], s.pos[ix + 2]);
      q.setFromEuler(e.set(s.rot[ix], s.rot[ix + 1], s.rot[ix + 2]));
      sc.setScalar(s.scale[i] * shrink);
      m.compose(v, q, sc);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
      <icosahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#ffffff" emissive="#dfe8f5" emissiveIntensity={0.35} roughness={0.85} />
    </instancedMesh>
  );
}

export function Spray({ lowPower }: { lowPower: boolean }) {
  return (
    <>
      <Powder count={lowPower ? 500 : 1400} />
      <Chunks count={lowPower ? 40 : 140} />
    </>
  );
}
