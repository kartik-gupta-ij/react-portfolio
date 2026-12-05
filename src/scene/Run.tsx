import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Mountain } from './Mountain';
import { Skier } from './Skier';
import { pointAt } from './terrain';
import { scroll } from '../scroll';

/** Falling snow around the camera. */
function Snow({ count = 1800 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const { positions, speeds } = useMemo(() => {
    const p = new Float32Array(count * 3);
    const s = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (Math.random() - 0.5) * 80;
      p[i * 3 + 1] = Math.random() * 40;
      p[i * 3 + 2] = (Math.random() - 0.5) * 80;
      s[i] = 2 + Math.random() * 3;
    }
    return { positions: p, speeds: s };
  }, [count]);

  useFrame((state, dt) => {
    const pts = ref.current;
    if (!pts) return;
    const arr = pts.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= speeds[i] * dt;
      arr[i * 3] += Math.sin(state.clock.elapsedTime + i) * 0.01;
      if (arr[i * 3 + 1] < -10) arr[i * 3 + 1] = 30;
    }
    pts.geometry.attributes.position.needsUpdate = true;
    pts.position.copy(state.camera.position).add(new THREE.Vector3(0, -12, -20));
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#ffffff" size={0.18} sizeAttenuation transparent opacity={0.9} depthWrite={false} />
    </points>
  );
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const lookTarget = new THREE.Vector3();

export function Run({ lowPower }: { lowPower: boolean }) {
  const skier = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const { camera } = useThree();
  const lean = useRef(0);

  useFrame((state, dt) => {
    // Ease the run toward the scroll position so motion stays smooth.
    scroll.current += (scroll.target - scroll.current) * Math.min(1, dt * 4);
    const t = THREE.MathUtils.clamp(scroll.current, 0, 0.995);

    pointAt(t, tmpA);
    pointAt(Math.min(1, t + 0.004), tmpB);
    const dir = tmpB.clone().sub(tmpA).normalize();
    // The camera follows a smoothed heading so it doesn't swing on every turn.
    const camDir = pointAt(Math.min(1, t + 0.03)).sub(pointAt(Math.max(0, t - 0.02))).normalize();

    if (skier.current) {
      skier.current.position.copy(tmpA);
      skier.current.rotation.y = Math.atan2(-dir.x, -dir.z);
    }

    // Lean into the turn, from the change of direction just ahead.
    const ahead = pointAt(Math.min(1, t + 0.012)).sub(tmpB).normalize();
    const turn = dir.x * ahead.z - dir.z * ahead.x;
    lean.current += (THREE.MathUtils.clamp(turn * 40, -0.6, 0.6) - lean.current) * Math.min(1, dt * 6);
    if (body.current) {
      body.current.rotation.z = lean.current;
      body.current.position.y = Math.sin(state.clock.elapsedTime * 3) * 0.04;
    }

    // Chase camera: behind and above, looking down the slope past the skier.
    camTarget.copy(tmpA).addScaledVector(camDir, -11).add(new THREE.Vector3(0, 7, 0));
    camera.position.lerp(camTarget, Math.min(1, dt * 5));
    lookTarget.copy(tmpA).addScaledVector(camDir, 10).add(new THREE.Vector3(0, -0.5, 0));
    camera.lookAt(lookTarget);

    if (sun.current) {
      sun.current.position.copy(tmpA).add(new THREE.Vector3(30, 40, 20));
      sun.current.target.position.copy(tmpA);
      sun.current.target.updateMatrixWorld();
    }
  });

  return (
    <>
      <color attach="background" args={['#cfe0f5']} />
      <fog attach="fog" args={['#cfe0f5', 40, 190]} />
      <hemisphereLight args={['#ffffff', '#8aa3c7', 0.9]} />
      <directionalLight
        ref={sun}
        intensity={1.6}
        color="#fff4e0"
        castShadow={!lowPower}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
      />
      <Mountain />
      <Skier ref={skier} bodyRef={body} />
      <Snow count={lowPower ? 600 : 1800} />
    </>
  );
}
