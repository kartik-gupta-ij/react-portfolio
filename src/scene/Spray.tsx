import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { heightAt, SLOPE } from './terrain';
import { ski, debug } from './state';

const GRAVITY = 9.81;
/** Powder is light: strong air drag stops it fast, which is what makes spray hang. */
const POWDER_DRAG = 3.2;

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
    // ground height where each grain was released, plus the z it was released at:
    // the slope is near-planar over the metre or two a grain travels
    const grow = new Float32Array(count); // puffs expand as the powder disperses
    const baseAlpha = new Float32Array(count);
    const ground0 = new Float32Array(count);
    const z0 = new Float32Array(count);
    return { pos, vel, life, maxLife, alpha, size, grow, baseAlpha, ground0, z0, cursor: 0, carry: 0 };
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
            float soft = smoothstep(0.5, 0.0, d);
            soft *= soft;
            // sunlit top, faintly blue underside, like backlit powder
            vec3 col = mix(vec3(0.80, 0.86, 0.95), vec3(1.0), smoothstep(0.3, -0.3, c.y));
            // tiny ice grains catch the sun: brighter core, soft halo
            gl_FragColor = vec4(col + 0.15 * smoothstep(0.25, 0.0, d), soft * vAlpha);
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
    const rate = ski.carve * 1600 * (count / 1400);
    s.carry += rate * dt;
    const outward = Math.sign(ski.lean) || 1; // spray leaves the outside of the turn
    while (s.carry >= 1) {
      s.carry -= 1;
      const i = s.cursor++ % count;
      // released from the ski tails, where the edge exits the snow
      const ski01 = Math.random() < 0.5 ? -1 : 1;
      const back = 0.7 + Math.random() * 0.5;
      const px = ski.pos.x + ski.right.x * (ski01 * 0.25 + outward * 0.1) - ski.dir.x * back;
      const pz = ski.pos.z + ski.right.z * (ski01 * 0.25 + outward * 0.1) - ski.dir.z * back;
      s.pos[i * 3] = px;
      const g = heightAt(px, pz);
      s.ground0[i] = g;
      s.z0[i] = pz;
      s.pos[i * 3 + 1] = g + 0.05;
      s.pos[i * 3 + 2] = pz;
      // A light sprinkle thrown backward and a little outward: the skis keep moving
      // forward while the loose snow they shear off is left behind and kicked up.
      const backKick = 1.2 + Math.random() * 2.2 + ski.speed * 0.05;
      const lateral = (0.4 + ski.speed * 0.06) * Math.random();
      const lift = 0.6 + Math.random() * 1.6 + ski.speed * 0.03;
      s.vel[i * 3] = ski.vel.x * 0.25 - ski.dir.x * backKick + ski.right.x * outward * lateral + (Math.random() - 0.5) * 0.6;
      s.vel[i * 3 + 1] = Math.max(0, ski.vel.y * 0.2) + lift;
      s.vel[i * 3 + 2] = ski.vel.z * 0.25 - ski.dir.z * backKick + ski.right.z * outward * lateral + (Math.random() - 0.5) * 0.6;
      // Two kinds of powder: fine glittering grains, and soft dust puffs that hang in
      // the air, spread out and fade, which is what reads as a powder cloud.
      if (Math.random() < 0.3) {
        s.maxLife[i] = s.life[i] = 1.2 + Math.random() * 1.4;
        s.size[i] = 0.12 + Math.random() * 0.18;
        s.grow[i] = 0.35 + Math.random() * 0.5;
        s.baseAlpha[i] = 0.16 + Math.random() * 0.12;
        s.vel[i * 3 + 1] *= 0.6;
      } else {
        s.maxLife[i] = s.life[i] = 0.6 + Math.random() * 0.9;
        s.size[i] = 0.02 + Math.random() * 0.045;
        s.grow[i] = 0;
        s.baseAlpha[i] = 0.75;
      }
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
      const ground = s.ground0[i] + (s.pos[ix + 2] - s.z0[i]) * SLOPE + 0.02;
      if (s.pos[ix + 1] < ground) {
        // landed: settle on the snow and stop
        s.pos[ix + 1] = ground;
        s.vel[ix] = s.vel[ix + 1] = s.vel[ix + 2] = 0;
      }
      s.size[i] += s.grow[i] * dt;
      const k = s.life[i] / s.maxLife[i];
      // fade in quickly, fade out slowly as the dust thins
      s.alpha[i] = Math.min(1, (1 - k) * 8) * Math.min(1, k * 1.8) * s.baseAlpha[i];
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

export function Spray({ lowPower }: { lowPower: boolean }) {
  // Soft snow only: a sprinkle of fine powder, no thrown clumps.
  return <Powder count={lowPower ? 900 : 2400} />;
}
