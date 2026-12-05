import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Mountain } from './Mountain';
import { SkierModel, type SkierMotion } from './RealSkier';
import { Tracks } from './Tracks';
import { Spray } from './Spray';
import { ski, debug, markLoaded, onLoaded, assetsReadyForWarmup } from './state';
import { RUN_LENGTH, curvatureAt, pointAt, heightAt } from './terrain';
import { flakeSprite } from './materials';
import { scroll } from '../scroll';

const SUN_ELEVATION = 32; // degrees: late-morning winter sun, natural shadow lengths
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

/**
 * Image-based lighting from a real snowy landscape (Poly Haven "Horn-Koppe Snow",
 * CC0): soft sky and snow bounce light on everything, on top of the sun.
 */
function SnowLighting() {
  const { gl, scene } = useThree();
  useEffect(() => {
    let alive = true;
    const pmrem = new THREE.PMREMGenerator(gl);
    new RGBELoader().load('/assets/sky_snow_1k.hdr', (hdr) => {
      if (!alive) return;
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const env = pmrem.fromEquirectangular(hdr).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.45;
      hdr.dispose();
      debug.envLoaded = true;
      markLoaded('env');
    });
    return () => {
      alive = false;
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/**
 * Once every asset is in, compile all shaders off-screen and let two frames render
 * behind the loading screen, so the reveal has no first-frame hitch.
 */
function Warmup() {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    let done = false;
    const tryWarm = () => {
      if (done || !assetsReadyForWarmup()) return;
      done = true;
      requestAnimationFrame(() => {
        gl.compile(scene, camera);
        requestAnimationFrame(() => requestAnimationFrame(() => markLoaded('warm')));
      });
    };
    const off = onLoaded(tryWarm);
    tryWarm();
    return off;
  }, [gl, scene, camera]);
  return null;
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
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const surfaceUp = new THREE.Vector3();
const yaw = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const SHADOW_EXTENT = 110;

export function Run({ lowPower }: { lowPower: boolean }) {
  const skier = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const { camera, size, gl } = useThree();
  const motion = useRef<SkierMotion>({ lean: 0, speed: 0, counter: 0, plant: 0, plantSide: 1 });
  const lastTurnSign = useRef(0);
  const lean = useRef({ angle: 0, vel: 0 });
  const lastT = useRef(0);

  useEffect(() => {
    // Neutral tone mapping keeps white snow white (ACES greys it out).
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }, [gl]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    // Ease the run toward the scroll position so motion stays smooth.
    scroll.current += (scroll.target - scroll.current) * Math.min(1, dt * 6);
    // Settle exactly: an eased value never quite arrives, which made a parked skier creep.
    if (Math.abs(scroll.target - scroll.current) < 1e-4) scroll.current = scroll.target;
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
    // A turn transition is where the curvature changes sign: plant the new inside pole.
    const turnSign = Math.sign(kappa);
    if (turnSign !== 0 && turnSign !== lastTurnSign.current && speed > 1) {
      motion.current.plant = 1;
      motion.current.plantSide = -turnSign > 0 ? 1 : -1;
    }
    lastTurnSign.current = turnSign || lastTurnSign.current;
    motion.current.plant = Math.max(0, motion.current.plant - dt * 2.6);

    const prevPos = ski.pos.clone();
    pointAt(t, tmpA);
    pointAt(Math.min(1, t + 0.004), tmpB);
    const dir = tmpB.clone().sub(tmpA).normalize();

    // Publish the skier's state for the spray, the lens snow and the tests.
    debug.frames++;
    debug.lowPower = lowPower;
    ski.t = t;
    ski.vel.copy(tmpA).sub(prevPos).divideScalar(Math.max(dt, 1e-4));
    if (ski.vel.length() > 60) ski.vel.setLength(60); // first frame / big jumps
    ski.pos.copy(tmpA);
    ski.dir.copy(dir);
    ski.right.set(-dir.z, 0, dir.x).normalize();
    ski.speed = speed;
    ski.lean = L.angle;
    // How hard the edges bite: needs speed and edge angle together.
    ski.carve = THREE.MathUtils.clamp(speed / 16, 0, 1) * THREE.MathUtils.clamp(Math.abs(L.angle) / 0.35, 0.2, 1);
    // Skis' heading relative to straight down the hill, for upper-body counter-rotation.
    motion.current.counter = THREE.MathUtils.clamp(Math.atan2(dir.x, -dir.z), -0.8, 0.8);
    const camDir = pointAt(Math.min(1, t + 0.03)).sub(pointAt(Math.max(0, t - 0.02))).normalize();

    if (skier.current) {
      // Stand on the snow and pitch with the slope, so the skis lie flat on it.
      skier.current.position.copy(tmpA); // ski soles sit exactly on the snow surface (fitted in SkierModel)
      skier.current.scale.setScalar(1.4);
      // Stand perpendicular to the snow under the skis: heading from the path, "up"
      // from the surface normal, so the ski bases lie flat on the slope both along
      // and across it (crossing the fall line, the snow tilts sideways too).
      const e = 0.4;
      const nx = heightAt(tmpA.x - e, tmpA.z) - heightAt(tmpA.x + e, tmpA.z);
      const nz = heightAt(tmpA.x, tmpA.z - e) - heightAt(tmpA.x, tmpA.z + e);
      surfaceUp.set(nx, 2 * e, nz).normalize();
      yaw.setFromAxisAngle(Y_AXIS, Math.atan2(-dir.x, -dir.z));
      tilt.setFromUnitVectors(Y_AXIS, surfaceUp);
      skier.current.quaternion.copy(tilt).multiply(yaw);
    }

    // Chase camera. Portrait screens pull back and up so the skier clears the card below.
    const portrait = size.width / size.height < 0.9;
    const cam = camera as THREE.PerspectiveCamera;
    const fov = portrait ? 62 : 50;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    // Behind and above, looking down the fall line past the skier, so the drop is obvious.
    const back = portrait ? 14 : 10;
    const up = portrait ? 8 : 6;
    camTarget.copy(tmpA).addScaledVector(camDir, -back).add(new THREE.Vector3(0, up, 0));
    lookTarget.copy(tmpA).addScaledVector(camDir, portrait ? 12 : 18).add(new THREE.Vector3(0, portrait ? -3.5 : -2.5, 0));
    // Opening shot: in front of the skier and a little to the side, close up, so the
    // first frame is a portrait (face, gear, skis). Scrolling swings it round behind.
    const intro = 1 - THREE.MathUtils.smoothstep(t, 0.0, 0.045);
    if (intro > 0) {
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      // On tall phone screens the headline fills the top, so look above the skier
      // to place her in the lower half of the frame, full body in view.
      const front = tmpA.clone().addScaledVector(dir, portrait ? 7.5 : 5.2).addScaledVector(side, portrait ? 1.6 : 2.4).add(new THREE.Vector3(0, portrait ? 2.2 : 1.5, 0));
      const face = tmpA.clone().add(new THREE.Vector3(0, portrait ? 3.4 : 1.25, 0)).addScaledVector(side, portrait ? 0.3 : -0.9);
      const k = intro * intro * (3 - 2 * intro);
      camTarget.lerp(front, k);
      lookTarget.lerp(face, k);
    }
    camera.position.lerp(camTarget, Math.min(1, dt * 6));
    camera.lookAt(lookTarget);
    ski.camDistance = camera.position.distanceTo(tmpA);
    // where the skier's feet are on screen (0..1), for the realism tests
    const sp = tmpA.clone().project(camera);
    debug.skierScreen = { x: (sp.x + 1) / 2, y: (1 - sp.y) / 2 };

    // The sun's shadow camera follows the skier so shadows stay crisp nearby.
    // One wide shadow area, centred ahead of the skier so everything on screen is
    // covered, and snapped to the shadow-map texel grid so shadows don't swim or pop.
    if (sun.current) {
      const cam = sun.current.shadow.camera as THREE.OrthographicCamera;
      const texel = (cam.right - cam.left) / sun.current.shadow.mapSize.x;
      const centre = tmpA.clone().addScaledVector(camDir, SHADOW_EXTENT * 0.45);
      centre.x = Math.round(centre.x / texel) * texel;
      centre.z = Math.round(centre.z / texel) * texel;
      sun.current.position.copy(centre).addScaledVector(sunDir, 260);
      sun.current.target.position.copy(centre);
      sun.current.target.updateMatrixWorld();
    }
  });

  return (
    <>
      <Atmosphere />
      <SnowLighting />
      <Warmup />
      <fog attach="fog" args={['#d3deec', 120, 1900]} />
      <hemisphereLight args={['#eef4ff', '#b7c6de', 0.6]} />
      <directionalLight
        ref={sun}
        intensity={3.0}
        color="#ffffff"
        castShadow
        shadow-mapSize={lowPower ? [2048, 2048] : [4096, 4096]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.015}
        shadow-radius={3}
        shadow-camera-near={20}
        shadow-camera-far={600}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
      />
      <Mountain lowPower={lowPower} />
      <Tracks samples={lowPower ? 900 : 1600} />
      <Spray lowPower={lowPower} />
      <group ref={skier}>
        <SkierModel motion={motion} />
      </group>
      <Snow count={lowPower ? 600 : 1800} />
    </>
  );
}
