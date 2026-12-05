import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Mountain } from './Mountain';
import { Skier, type SkierMotion } from './Skier';
import { RUN_LENGTH, curvatureAt, pointAt } from './terrain';
import { flakeSprite } from './materials';
import { scroll } from '../scroll';

const SUN_ELEVATION = 14; // degrees: a low winter sun for long, soft shadows
const SUN_AZIMUTH = 205;
const sunDir = new THREE.Vector3().setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - SUN_ELEVATION),
  THREE.MathUtils.degToRad(SUN_AZIMUTH),
);

/** Physically based sky (Preetham model), matched to the sun used for lighting. */
function Atmosphere() {
  const sky = useMemo(() => {
    const s = new Sky();
    s.scale.setScalar(4000);
    const u = s.material.uniforms;
    u.turbidity.value = 3.5;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(sunDir);
    return s;
  }, []);
  useFrame(({ camera }) => sky.position.copy(camera.position));
  return <primitive object={sky} />;
}

/** Falling snow with wind drift, drawn as soft round flakes. */
function Snow({ count = 1800 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const { positions, speeds } = useMemo(() => {
    const p = new Float32Array(count * 3);
    const s = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      p[i * 3] = (Math.random() - 0.5) * 80;
      p[i * 3 + 1] = Math.random() * 40;
      p[i * 3 + 2] = (Math.random() - 0.5) * 80;
      s[i] = 1.2 + Math.random() * 2.2;
    }
    return { positions: p, speeds: s };
  }, [count]);

  useFrame((state, dt) => {
    const pts = ref.current;
    if (!pts) return;
    const arr = pts.geometry.attributes.position.array as Float32Array;
    const gust = Math.sin(state.clock.elapsedTime * 0.4) * 0.8 + 0.6;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= speeds[i] * dt;
      arr[i * 3] += (gust + Math.sin(state.clock.elapsedTime * 1.3 + i) * 0.4) * dt;
      if (arr[i * 3 + 1] < -10) {
        arr[i * 3 + 1] = 30;
        arr[i * 3] = (Math.random() - 0.5) * 80;
      }
    }
    pts.geometry.attributes.position.needsUpdate = true;
    pts.position.copy(state.camera.position).add(new THREE.Vector3(0, -12, -20));
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial map={flakeSprite()} color="#ffffff" size={0.22} sizeAttenuation transparent opacity={0.9} depthWrite={false} />
    </points>
  );
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const G = 9.81;

export function Run({ lowPower }: { lowPower: boolean }) {
  const skier = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const { camera, size, gl } = useThree();
  const motion = useRef<SkierMotion>({ lean: 0, speed: 0 });
  const lean = useRef({ angle: 0, vel: 0 });
  const lastT = useRef(0);

  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 0.95;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    // Ease the run toward the scroll position so motion stays smooth.
    scroll.current += (scroll.target - scroll.current) * Math.min(1, dt * 6);
    const t = THREE.MathUtils.clamp(scroll.current, 0, 0.995);

    // Physics of a carved turn. Ground speed comes from how fast the visitor
    // scrolls (world units per second); the lean that balances the turn is
    // atan(v² · κ / g), and a damped spring gives the body inertia.
    const v = (Math.abs(t - lastT.current) / Math.max(dt, 1e-4)) * RUN_LENGTH;
    lastT.current = t;
    const speed = Math.min(v, 30);
    motion.current.speed += (Math.min(0.6, speed / 40) - motion.current.speed) * Math.min(1, dt * 4);
    const kappa = curvatureAt(t);
    const cruise = Math.max(speed, 6); // even at rest the skier holds a gentle carving stance
    const target = THREE.MathUtils.clamp(-Math.atan((cruise * cruise * kappa) / G), -0.75, 0.75);
    const L = lean.current;
    L.vel += ((target - L.angle) * 38 - L.vel * 9) * dt;
    L.angle += L.vel * dt;
    motion.current.lean = L.angle;

    pointAt(t, tmpA);
    pointAt(Math.min(1, t + 0.004), tmpB);
    const dir = tmpB.clone().sub(tmpA).normalize();
    const camDir = pointAt(Math.min(1, t + 0.03)).sub(pointAt(Math.max(0, t - 0.02))).normalize();

    if (skier.current) {
      skier.current.position.copy(tmpA);
      skier.current.scale.setScalar(1.4);
      skier.current.rotation.y = Math.atan2(-dir.x, -dir.z);
    }

    // Chase camera. Portrait screens pull back and up so the skier clears the card below.
    const portrait = size.width / size.height < 0.9;
    const cam = camera as THREE.PerspectiveCamera;
    const fov = portrait ? 62 : 50;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const back = portrait ? 15 : 11;
    const up = portrait ? 9 : 7;
    camTarget.copy(tmpA).addScaledVector(camDir, -back).add(new THREE.Vector3(0, up, 0));
    camera.position.lerp(camTarget, Math.min(1, dt * 6));
    lookTarget.copy(tmpA).addScaledVector(camDir, portrait ? 6 : 10).add(new THREE.Vector3(0, portrait ? -2.2 : -0.5, 0));
    camera.lookAt(lookTarget);

    // The sun's shadow camera follows the skier so shadows stay crisp nearby.
    if (sun.current) {
      sun.current.position.copy(tmpA).addScaledVector(sunDir, 120);
      sun.current.target.position.copy(tmpA);
      sun.current.target.updateMatrixWorld();
    }
  });

  return (
    <>
      <Atmosphere />
      <fog attach="fog" args={['#cfdced', 80, 560]} />
      <hemisphereLight args={['#e4eeff', '#9fb1cf', 0.9]} />
      <directionalLight
        ref={sun}
        intensity={3.0}
        color="#fff4e6"
        castShadow
        shadow-mapSize={lowPower ? [1024, 1024] : [2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={4}
        shadow-camera-near={10}
        shadow-camera-far={300}
        shadow-camera-left={-45}
        shadow-camera-right={45}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
      />
      <Mountain />
      <Skier ref={skier} motion={motion} />
      <Snow count={lowPower ? 600 : 1800} />
    </>
  );
}
