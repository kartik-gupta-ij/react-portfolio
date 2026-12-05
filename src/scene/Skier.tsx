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
      {/* ski boot: shell, cuff up the shin, buckles */}
      <mesh material={boot} position={[0, 0.12, 0.02]} castShadow>
        <boxGeometry args={[0.13, 0.14, 0.32]} />
      </mesh>
      <mesh material={boot} position={[0, 0.25, 0.04]} rotation={[-0.25, 0, 0]} castShadow>
        <cylinderGeometry args={[0.085, 0.075, 0.2, 14]} />
      </mesh>
      {[0.2, 0.28].map((y) => (
        <mesh key={y} material={buckle} position={[0, y, 0.0]} rotation={[-0.25, 0, 0]}>
          <torusGeometry args={[0.083, 0.008, 6, 18]} />
        </mesh>
      ))}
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
      const y = 0.2 + SHIN * Math.cos(ankle) + THIGH * Math.cos(knee - ankle);
      const z = -SHIN * Math.sin(ankle) + THIGH * Math.sin(knee - ankle);
      pelvis.current.position.set(0, y, z);
      // Torso leans forward ~30° over the skis (the root is already pitched with the slope).
      pelvis.current.rotation.set(-0.42 - crouch * 0.15, 0, -m.lean * 0.3);
    }

    // Pole plants: arms swing forward on a beat, the inside arm leads in a turn.
    [0, 1].forEach((i) => {
      const side = i === 0 ? -1 : 1;
      const phase = Math.sin(time * 2.4 + (side < 0 ? 0 : Math.PI));
      const plant = Math.max(0, phase) * 0.35 + (side * Math.sign(m.lean) > 0 ? Math.abs(m.lean) * 0.4 : 0);
      // Upper arms reach forward and slightly out; elbows bend so hands sit in front of the hips.
      shoulders.current[i]?.rotation.set(1.05 + plant, 0, side * 0.22);
      elbows.current[i]?.rotation.set(0.75 - plant * 0.3, 0, 0);
    });

    // Eyes stay level, looking down the hill.
    if (head.current) head.current.rotation.set(0.5, m.lean * 0.25, 0);
  });

  return (
    <group ref={ref}>
      <group ref={carve}>
        <Ski side={-1} />
        <Ski side={1} />

        {[0, 1].map((i) => (
          <group key={i} ref={(g) => (legs.current[i] = g)} position={[(i === 0 ? -1 : 1) * 0.14, 0.2, 0.02]}>
            {/* boot cuff hides the ankle joint */}
            <mesh material={pants} position={[0, SHIN / 2, 0]} castShadow>
              <cylinderGeometry args={[0.078, 0.062, SHIN, 14]} />
            </mesh>
            <group ref={(g) => (knees.current[i] = g)} position={[0, SHIN, 0]}>
              <mesh material={pants} castShadow>
                <sphereGeometry args={[0.082, 14, 12]} />
              </mesh>
              <mesh material={pants} position={[0, THIGH / 2, 0]} castShadow>
                <cylinderGeometry args={[0.105, 0.082, THIGH, 14]} />
              </mesh>
              <mesh material={pants} position={[0, THIGH, 0]} castShadow>
                <sphereGeometry args={[0.105, 14, 12]} />
              </mesh>
            </group>
          </group>
        ))}

        <group ref={pelvis}>
          {/* pelvis spans both hip joints */}
          <mesh material={pants} rotation={[0, 0, Math.PI / 2]} castShadow>
            <capsuleGeometry args={[0.12, 0.16, 6, 14]} />
          </mesh>
          {/* torso: a flattened capsule, broader at the chest */}
          <mesh material={jacket} position={[0, 0.27, 0]} scale={[1.18, 1, 0.82]} castShadow>
            <capsuleGeometry args={[0.17, 0.26, 8, 18]} />
          </mesh>
          <mesh material={jacketDark} position={[0, 0.06, 0]} scale={[1.2, 1, 0.86]}>
            <cylinderGeometry args={[0.165, 0.165, 0.06, 18]} />
          </mesh>
          <mesh material={jacketDark} position={[0, 0.3, -0.142]}>
            <boxGeometry args={[0.018, 0.4, 0.012]} />
          </mesh>
          {/* backpack with straps */}
          <mesh material={strap} position={[0, 0.27, 0.16]} castShadow>
            <boxGeometry args={[0.26, 0.34, 0.12]} />
          </mesh>
          <mesh material={jacketDark} position={[0, 0.2, 0.225]}>
            <boxGeometry args={[0.2, 0.14, 0.03]} />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} material={strap} position={[sx * 0.11, 0.3, -0.005]} scale={[1, 1, 1.15]}>
              <torusGeometry args={[0.155, 0.012, 6, 20, Math.PI]} />
            </mesh>
          ))}
          {/* hood folded down behind the collar */}
          <mesh material={jacket} position={[0, 0.5, 0.09]} rotation={[0.5, 0, 0]} scale={[1.1, 0.7, 0.9]} castShadow>
            <sphereGeometry args={[0.12, 16, 12, 0, Math.PI * 2, 0, Math.PI / 1.6]} />
          </mesh>
          {/* collar and neck */}
          <mesh material={jacketDark} position={[0, 0.52, 0]}>
            <cylinderGeometry args={[0.085, 0.11, 0.08, 14]} />
          </mesh>
          <mesh material={skin} position={[0, 0.58, 0]}>
            <cylinderGeometry args={[0.05, 0.055, 0.08, 10]} />
          </mesh>

          {/* head with helmet and goggles */}
          <group ref={head} position={[0, 0.6, 0]}>
            <mesh material={skin} position={[0, 0.1, -0.01]} scale={[0.9, 1.05, 1]} castShadow>
              <sphereGeometry args={[0.105, 20, 16]} />
            </mesh>
            <mesh material={helmet} position={[0, 0.13, 0.005]} castShadow>
              <sphereGeometry args={[0.128, 20, 16, 0, Math.PI * 2, 0, Math.PI / 1.85]} />
            </mesh>
            <mesh material={strap} position={[0, 0.115, 0]}>
              <torusGeometry args={[0.122, 0.011, 6, 28]} />
            </mesh>
            <mesh material={goggle} position={[0, 0.115, -0.108]} scale={[1, 0.55, 0.45]}>
              <sphereGeometry args={[0.085, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
          </group>

          {/* arms: ball joints at shoulder and elbow so limbs stay attached as they move */}
          {[0, 1].map((i) => {
            const side = i === 0 ? -1 : 1;
            return (
              <group key={i} ref={(g) => (shoulders.current[i] = g)} position={[side * 0.2, 0.44, 0]}>
                <mesh material={jacket} castShadow>
                  <sphereGeometry args={[0.072, 14, 12]} />
                </mesh>
                <mesh material={jacket} position={[0, -UPPER_ARM / 2, 0]} castShadow>
                  <cylinderGeometry args={[0.066, 0.054, UPPER_ARM, 12]} />
                </mesh>
                <group ref={(g) => (elbows.current[i] = g)} position={[0, -UPPER_ARM, 0]}>
                  <mesh material={jacket} castShadow>
                    <sphereGeometry args={[0.056, 12, 10]} />
                  </mesh>
                  <mesh material={jacket} position={[0, -FOREARM / 2, 0]} castShadow>
                    <cylinderGeometry args={[0.054, 0.046, FOREARM, 12]} />
                  </mesh>
                  <group position={[0, -FOREARM - 0.03, 0]}>
                    <mesh material={jacketDark} position={[0, 0.03, 0]}>
                      <cylinderGeometry args={[0.05, 0.05, 0.03, 12]} />
                    </mesh>
                    {/* glove: gauntlet cuff, padded palm, fingers wrapped round the grip, thumb */}
                    <mesh material={glove} position={[0, 0.05, 0]}>
                      <cylinderGeometry args={[0.062, 0.05, 0.07, 12]} />
                    </mesh>
                    <mesh material={glove} scale={[0.8, 1.1, 1]} castShadow>
                      <sphereGeometry args={[0.052, 12, 10]} />
                    </mesh>
                    <mesh material={glove} position={[0, -0.045, -0.02]} rotation={[0.6, 0, 0]}>
                      <capsuleGeometry args={[0.03, 0.05, 4, 8]} />
                    </mesh>
                    <mesh material={glove} position={[side * -0.04, -0.005, -0.025]} rotation={[0.3, 0, side * 0.7]}>
                      <capsuleGeometry args={[0.016, 0.035, 4, 6]} />
                    </mesh>
                    {/* pole angles back toward the snow */}
                    <group rotation={[-1.5, 0, side * 0.12]}>
                      <mesh material={pole} position={[0, -0.6, 0]} castShadow>
                        <cylinderGeometry args={[0.011, 0.008, 1.2, 8]} />
                      </mesh>
                      <mesh material={strap} position={[0, -1.08, 0]} rotation={[Math.PI / 2, 0, 0]}>
                        <torusGeometry args={[0.05, 0.007, 6, 16]} />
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
