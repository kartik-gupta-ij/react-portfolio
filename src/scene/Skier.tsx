import { forwardRef } from 'react';
import * as THREE from 'three';

const JACKET = '#ff5a36';
const PANTS = '#111827';
const SKI = '#2f6bff';
const SKIN = '#f1c7a5';

/**
 * A stylised low-poly skier built from primitives, facing -z.
 * The outer group is moved along the run; `body` leans into turns.
 */
export const Skier = forwardRef<THREE.Group, { bodyRef: React.Ref<THREE.Group> }>(function Skier({ bodyRef }, ref) {
  return (
    <group ref={ref}>
      <group ref={bodyRef}>
        {/* skis */}
        {[-0.22, 0.22].map((x) => (
          <mesh key={x} position={[x, 0.05, -0.2]} castShadow>
            <boxGeometry args={[0.14, 0.05, 2.1]} />
            <meshStandardMaterial color={SKI} roughness={0.4} />
          </mesh>
        ))}
        {/* boots and legs, knees bent */}
        {[-0.22, 0.22].map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <mesh position={[0, 0.2, 0]} castShadow>
              <boxGeometry args={[0.2, 0.3, 0.34]} />
              <meshStandardMaterial color="#e5e7eb" />
            </mesh>
            <mesh position={[0, 0.58, -0.12]} rotation={[0.45, 0, 0]} castShadow>
              <capsuleGeometry args={[0.1, 0.42, 4, 8]} />
              <meshStandardMaterial color={PANTS} />
            </mesh>
            <mesh position={[0, 1.0, 0.02]} rotation={[-0.55, 0, 0]} castShadow>
              <capsuleGeometry args={[0.11, 0.38, 4, 8]} />
              <meshStandardMaterial color={PANTS} />
            </mesh>
          </group>
        ))}
        {/* torso leaning forward */}
        <mesh position={[0, 1.45, -0.18]} rotation={[0.55, 0, 0]} castShadow>
          <capsuleGeometry args={[0.24, 0.5, 4, 10]} />
          <meshStandardMaterial color={JACKET} roughness={0.7} />
        </mesh>
        {/* arms holding poles */}
        {[-1, 1].map((s) => (
          <group key={s}>
            <mesh position={[s * 0.34, 1.45, -0.42]} rotation={[1.1, 0, s * -0.25]} castShadow>
              <capsuleGeometry args={[0.07, 0.45, 4, 8]} />
              <meshStandardMaterial color={JACKET} />
            </mesh>
            <mesh position={[s * 0.48, 0.85, -0.25]} rotation={[-0.5, 0, s * 0.12]} castShadow>
              <cylinderGeometry args={[0.02, 0.02, 1.5, 5]} />
              <meshStandardMaterial color="#d1d5db" metalness={0.6} roughness={0.3} />
            </mesh>
          </group>
        ))}
        {/* head, helmet, goggles */}
        <mesh position={[0, 1.95, -0.5]} castShadow>
          <sphereGeometry args={[0.2, 12, 12]} />
          <meshStandardMaterial color={SKIN} />
        </mesh>
        <mesh position={[0, 2.02, -0.48]} castShadow>
          <sphereGeometry args={[0.23, 12, 12, 0, Math.PI * 2, 0, Math.PI / 1.9]} />
          <meshStandardMaterial color="#f9fafb" roughness={0.3} />
        </mesh>
        <mesh position={[0, 1.97, -0.68]}>
          <boxGeometry args={[0.32, 0.1, 0.06]} />
          <meshStandardMaterial color="#0ea5e9" metalness={0.8} roughness={0.15} />
        </mesh>
      </group>
    </group>
  );
});
