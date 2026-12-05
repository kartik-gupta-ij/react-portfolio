import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GATE_T, FINISH_T, heightAt, pointAt } from './terrain';

/**
 * Giant-slalom gates as used in racing: each gate is two pairs of flexible poles
 * with a fabric panel stretched between them. The panel is a cloth strip pinned
 * at its two vertical edges; a wind field (gusting, travelling waves) displaces
 * it in the vertex shader, more in the middle where the fabric is free.
 */
const wind = { value: 0 };

function makePanelMaterial(color: string) {
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.62,
    sheen: 1,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color('#ffffff'),
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // uv.x 0..1 across the panel: pinned at both poles, free in the middle
          float pin = sin(uv.x * 3.14159);
          float gust = 0.6 + 0.4 * sin(uTime * 0.7 + position.x * 0.3);
          float wave = sin(uv.x * 7.0 - uTime * 5.5) * 0.6 + sin(uv.y * 4.0 + uTime * 3.1) * 0.4;
          transformed.z += pin * gust * wave * 0.07 + pin * gust * 0.05;
        }`,
      );
  };
  return mat;
}

function Pole({ color }: { color: string }) {
  return (
    <group>
      <mesh position={[0, 0.9, 0]} castShadow>
        <cylinderGeometry args={[0.022, 0.026, 1.8, 10]} />
        <meshPhysicalMaterial color={color} roughness={0.25} clearcoat={0.8} />
      </mesh>
      {/* hinge base where the pole enters the snow */}
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 0.1, 10]} />
        <meshStandardMaterial color="#1f2937" roughness={0.5} />
      </mesh>
    </group>
  );
}

function Gate({ t, index }: { t: number; index: number }) {
  const color = index % 2 === 0 ? '#d7261e' : '#1f4fd6';
  const p = pointAt(t);
  const q = pointAt(Math.min(1, t + 0.003));
  const heading = Math.atan2(-(q.x - p.x), -(q.z - p.z));
  const panel = useMemo(() => new THREE.PlaneGeometry(0.75, 0.5, 18, 8), []);
  const mat = useMemo(() => makePanelMaterial(color), [color]);
  const half = 4.4; // the skier passes between the two panels
  return (
    <group position={[p.x, p.y, p.z]} rotation={[0, heading, 0]}>
      {[-half, half].map((dx) => {
        const local = new THREE.Vector3(dx, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
        const ground = heightAt(p.x + local.x, p.z + local.z) - p.y;
        return (
          <group key={dx} position={[dx, ground, 0]}>
            <group position={[-0.4, 0, 0]}>
              <Pole color={color} />
            </group>
            <group position={[0.4, 0, 0]}>
              <Pole color={color} />
            </group>
            <mesh geometry={panel} material={mat} position={[0, 1.3, 0]} castShadow receiveShadow />
          </group>
        );
      })}
    </group>
  );
}

function FinishArch() {
  const p = pointAt(FINISH_T);
  const banner = useMemo(() => new THREE.PlaneGeometry(14, 1.4, 40, 6), []);
  const mat = useMemo(() => makePanelMaterial('#d7261e'), []);
  return (
    <group position={[p.x, p.y, p.z]}>
      {[-7, 7].map((dx) => (
        <mesh key={dx} position={[dx, 3.5, 0]} castShadow>
          <cylinderGeometry args={[0.18, 0.22, 7, 12]} />
          <meshStandardMaterial color="#e5e7eb" roughness={0.35} metalness={0.7} />
        </mesh>
      ))}
      <mesh geometry={banner} material={mat} position={[0, 6.4, 0]} castShadow />
    </group>
  );
}

export function Gates() {
  useFrame((state) => {
    wind.value = state.clock.elapsedTime;
  });
  return (
    <group>
      {GATE_T.map((t, i) => (
        <Gate key={t} t={t} index={i} />
      ))}
      <FinishArch />
    </group>
  );
}
