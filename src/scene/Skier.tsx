import { forwardRef, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/** Shared motion state written by the run each frame. */
export type SkierMotion = { lean: number; speed: number };

const C = {
  jacket: '#ff5a36',
  jacketDark: '#d9421f',
  pants: '#1b2333',
  boot: '#f3f4f6',
  ski: '#2f6bff',
  skiTop: '#0b1220',
  helmet: '#f9fafb',
  goggle: '#22d3ee',
  strap: '#111827',
  glove: '#111827',
  skin: '#f1c7a5',
  pole: '#cbd5e1',
};

const SHIN = 0.46;
const THIGH = 0.46;
const TORSO = 0.5;
const UPPER_ARM = 0.3;
const FOREARM = 0.28;

/** Physical materials: fabric gets sheen, hard shells get a clearcoat that catches the sun. */
function useMat(color: string, rough = 0.7, metal = 0, kind: 'fabric' | 'shell' | 'plain' = 'plain') {
  return useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal });
    if (kind === 'fabric') {
      m.sheen = 1;
      m.sheenRoughness = 0.45;
      m.sheenColor = new THREE.Color('#ffd9cc');
    }
    if (kind === 'shell') {
      m.clearcoat = 1;
      m.clearcoatRoughness = 0.08;
    }
    return m;
  }, [color, rough, metal, kind]);
}

/** A ski with a turned-up tip, binding and boot. */
function Ski({ side }: { side: number }) {
  const base = useMat(C.ski, 0.3, 0.1, 'shell');
  const top = useMat(C.skiTop, 0.4);
  const boot = useMat(C.boot, 0.3, 0, 'shell');
  const buckle = useMat(C.strap, 0.5);
  return (
    <group position={[side * 0.14, 0, 0]}>
      <mesh material={base} position={[0, 0.02, -0.05]} castShadow>
        <boxGeometry args={[0.1, 0.025, 1.6]} />
      </mesh>
      <mesh material={base} position={[0, 0.06, -0.9]} rotation={[0.45, 0, 0]} castShadow>
        <boxGeometry args={[0.1, 0.022, 0.2]} />
      </mesh>
      <mesh material={top} position={[0, 0.036, -0.05]}>
        <boxGeometry args={[0.06, 0.008, 1.4]} />
      </mesh>
      {/* binding */}
      <mesh material={buckle} position={[0, 0.05, 0.02]}>
        <boxGeometry args={[0.09, 0.03, 0.36]} />
      </mesh>
      {/* boot */}
      <mesh material={boot} position={[0, 0.15, 0.02]} castShadow>
        <boxGeometry args={[0.12, 0.2, 0.3]} />
      </mesh>
      <mesh material={buckle} position={[0, 0.2, -0.02]}>
        <boxGeometry args={[0.13, 0.02, 0.2]} />
      </mesh>
    </group>
  );
}

/** Snow kicked up by the skis, stronger in hard turns. */
function Spray({ motion }: { motion: React.MutableRefObject<SkierMotion> }) {
  const COUNT = 140;
  const ref = useRef<THREE.Points>(null);
  const data = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const vel = new Float32Array(COUNT * 3);
    const life = new Float32Array(COUNT);
    return { pos, vel, life };
  }, []);
  let cursor = 0;

  useFrame((_, dt) => {
    const pts = ref.current;
    if (!pts) return;
    const { pos, vel, life } = data;
    const m = motion.current;
    const intensity = Math.min(1, Math.abs(m.lean) * 1.6) * Math.min(1, m.speed * 3);
    const spawn = Math.floor(intensity * 6);
    for (let s = 0; s < spawn; s++) {
      const i = cursor++ % COUNT;
      const side = Math.sign(m.lean) || 1;
      pos.set([side * 0.25 + (Math.random() - 0.5) * 0.2, 0.05, 0.3 + Math.random() * 0.4], i * 3);
      vel.set([side * (0.6 + Math.random()), 0.8 + Math.random() * 1.2, 1 + Math.random() * 1.5], i * 3);
      life[i] = 0.6 + Math.random() * 0.4;
    }
    for (let i = 0; i < COUNT; i++) {
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -100;
        continue;
      }
      life[i] -= dt;
      vel[i * 3 + 1] -= 3.5 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    pts.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#ffffff" size={0.09} sizeAttenuation transparent opacity={0.85} depthWrite={false} />
    </points>
  );
}

/**
 * A stylised skier in a carving crouch, facing -z. Joints are nested groups,
 * so the pose (knee bend, hip lean, pole plants) is animated rather than baked.
 */
export const Skier = forwardRef<THREE.Group, { motion: React.MutableRefObject<SkierMotion> }>(function Skier({ motion }, ref) {
  const jacket = useMat(C.jacket, 0.6, 0, 'fabric');
  const jacketDark = useMat(C.jacketDark, 0.65, 0, 'fabric');
  const pants = useMat(C.pants, 0.75, 0, 'fabric');
  const glove = useMat(C.glove, 0.6);
  const helmet = useMat(C.helmet, 0.2, 0.05, 'shell');
  const goggle = useMat(C.goggle, 0.05, 1, 'shell');
  const strap = useMat(C.strap, 0.6);
  const skin = useMat(C.skin, 0.8);
  const pole = useMat(C.pole, 0.3, 0.7);

  const carve = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Group | null)[]>([]);
  const knees = useRef<(THREE.Group | null)[]>([]);
  const pelvis = useRef<THREE.Group>(null);
  const shoulders = useRef<(THREE.Group | null)[]>([]);
  const elbows = useRef<(THREE.Group | null)[]>([]);
  const head = useRef<THREE.Group>(null);

  useFrame((state) => {
    const m = motion.current;
    const time = state.clock.elapsedTime;
    // Deeper crouch at speed; a gentle rhythm keeps the pose alive.
    const crouch = 0.55 + Math.min(0.25, m.speed * 0.6) + Math.sin(time * 2.4) * 0.03;
    const ankle = crouch * 0.55;
    const knee = crouch * 1.25;

    if (carve.current) {
      // The whole body tips onto the edges into the turn.
      carve.current.rotation.z = m.lean * 0.9;
    }

    [0, 1].forEach((i) => {
      const inside = (i === 0 ? -1 : 1) * Math.sign(m.lean) > 0;
      const extra = inside ? Math.abs(m.lean) * 0.35 : 0; // inside leg bends more
      const a = ankle + extra * 0.4;
      const b = knee + extra;
      legs.current[i]?.rotation.set(-a, 0, 0);
      knees.current[i]?.rotation.set(b, 0, 0);
    });

    // Hip position from the leg chain: shin leans forward, thigh comes back.
    if (pelvis.current) {
      const y = 0.12 + SHIN * Math.cos(ankle) + THIGH * Math.cos(knee - ankle);
      const z = -SHIN * Math.sin(ankle) + THIGH * Math.sin(knee - ankle);
      pelvis.current.position.set(0, y, z);
      pelvis.current.rotation.set(-0.75 - crouch * 0.25, 0, -m.lean * 0.35);
    }

    // Pole plants: arms swing forward on a beat, the inside arm leads in a turn.
    [0, 1].forEach((i) => {
      const side = i === 0 ? -1 : 1;
      const phase = Math.sin(time * 2.4 + (side < 0 ? 0 : Math.PI));
      const plant = Math.max(0, phase) * 0.35 + (side * Math.sign(m.lean) > 0 ? Math.abs(m.lean) * 0.4 : 0);
      // The torso leans ~0.9 rad forward, so these angles put the hands out in front at waist height.
      shoulders.current[i]?.rotation.set(1.25 + plant, 0, side * 0.28);
      elbows.current[i]?.rotation.set(0.45 - plant * 0.3, 0, 0);
    });

    if (head.current) head.current.rotation.set(0.85, m.lean * 0.25, 0);
  });

  return (
    <group ref={ref}>
      <group ref={carve}>
        <Ski side={-1} />
        <Ski side={1} />

        {[0, 1].map((i) => (
          <group key={i} ref={(g) => (legs.current[i] = g)} position={[(i === 0 ? -1 : 1) * 0.14, 0.12, 0.02]}>
            <mesh material={pants} position={[0, SHIN / 2, 0]} castShadow>
              <capsuleGeometry args={[0.075, SHIN - 0.1, 4, 10]} />
            </mesh>
            <group ref={(g) => (knees.current[i] = g)} position={[0, SHIN, 0]}>
              <mesh material={pants} position={[0, THIGH / 2, 0]} castShadow>
                <capsuleGeometry args={[0.095, THIGH - 0.1, 4, 10]} />
              </mesh>
            </group>
          </group>
        ))}

        <group ref={pelvis}>
          {/* hips */}
          <mesh material={pants} castShadow>
            <capsuleGeometry args={[0.13, 0.16, 4, 10]} />
          </mesh>
          {/* torso and jacket */}
          <mesh material={jacket} position={[0, TORSO / 2 + 0.05, 0]} castShadow>
            <capsuleGeometry args={[0.18, TORSO - 0.12, 6, 12]} />
          </mesh>
          <mesh material={jacketDark} position={[0, TORSO / 2 + 0.05, -0.17]}>
            <boxGeometry args={[0.02, TORSO - 0.05, 0.02]} />
          </mesh>
          {/* collar */}
          <mesh material={jacketDark} position={[0, TORSO + 0.06, 0]}>
            <cylinderGeometry args={[0.1, 0.13, 0.08, 12]} />
          </mesh>

          {/* head with helmet and goggles */}
          <group ref={head} position={[0, TORSO + 0.12, 0]}>
            <mesh material={skin} position={[0, 0.11, 0]} castShadow>
              <sphereGeometry args={[0.11, 16, 16]} />
            </mesh>
            <mesh material={helmet} position={[0, 0.14, 0.01]} castShadow>
              <sphereGeometry args={[0.135, 16, 16, 0, Math.PI * 2, 0, Math.PI / 1.85]} />
            </mesh>
            <mesh material={strap} position={[0, 0.12, 0]} rotation={[0, 0, 0]}>
              <torusGeometry args={[0.125, 0.012, 6, 24]} />
            </mesh>
            <mesh material={goggle} position={[0, 0.12, -0.115]}>
              <boxGeometry args={[0.17, 0.06, 0.03]} />
            </mesh>
          </group>

          {/* arms with poles */}
          {[0, 1].map((i) => {
            const side = i === 0 ? -1 : 1;
            return (
              <group key={i} ref={(g) => (shoulders.current[i] = g)} position={[side * 0.2, TORSO, 0]}>
                <mesh material={jacket} position={[0, -UPPER_ARM / 2, 0]} castShadow>
                  <capsuleGeometry args={[0.055, UPPER_ARM - 0.06, 4, 8]} />
                </mesh>
                <group ref={(g) => (elbows.current[i] = g)} position={[0, -UPPER_ARM, 0]}>
                  <mesh material={jacket} position={[0, -FOREARM / 2, 0]} castShadow>
                    <capsuleGeometry args={[0.05, FOREARM - 0.06, 4, 8]} />
                  </mesh>
                  <group position={[0, -FOREARM, 0]}>
                    <mesh material={glove} castShadow>
                      <sphereGeometry args={[0.055, 10, 10]} />
                    </mesh>
                    {/* pole angles back toward the snow */}
                    <group rotation={[-1.3, 0, side * 0.15]}>
                      <mesh material={pole} position={[0, -0.55, 0]} castShadow>
                        <cylinderGeometry args={[0.012, 0.009, 1.1, 6]} />
                      </mesh>
                      <mesh material={strap} position={[0, -1.0, 0]}>
                        <torusGeometry args={[0.05, 0.008, 4, 12]} />
                      </mesh>
                    </group>
                  </group>
                </group>
              </group>
            );
          })}
        </group>

        <Spray motion={motion} />
      </group>
    </group>
  );
});
