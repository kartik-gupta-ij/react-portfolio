import { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RUN_LENGTH, heightAt, trackX } from './terrain';
import { debug, markLoaded } from './state';

type Variant = {
  tree: THREE.Group & { update: (t: number) => void };
  branches: THREE.Mesh;
  leaves: THREE.Mesh;
  scale: number;
};

/**
 * Snow resting on the tree: any surface facing the sky is blended toward snow white,
 * like fresh snowfall caught on branches. Chained after the library's own shader
 * edits (wind sway) so both apply.
 */
function addSnowCover(mat: THREE.MeshPhongMaterial, amount: number) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    // EZ-Tree's wind shader rewrites the vertex projection without the instance
    // transform, which stacks every instance's needles at the origin. Put it back.
    shader.vertexShader = shader.vertexShader.replace(
      'mvPosition = modelViewMatrix * mvPosition;',
      '#ifdef USE_INSTANCING\n        mvPosition = instanceMatrix * mvPosition;\n        #endif\n        mvPosition = modelViewMatrix * mvPosition;',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float facing = abs(dot(normal, upView));
        float cover = smoothstep(0.35, 0.85, facing) * ${amount.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.97, 1.0), cover);
      }`,
    );
  };
  mat.needsUpdate = true;
}

/** Where trees stand: in bands along both sides of the run, never on the piste. */
function useTreeSpots(max: number) {
  return useMemo(() => {
    const spots: { pos: THREE.Vector3; yaw: number; size: number }[] = [];
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < max * 4 && spots.length < max; i++) {
      const z = 40 - rnd() * (RUN_LENGTH + 140);
      const side = rnd() < 0.5 ? -1 : 1;
      // denser near the piste edge, thinning out uphill like a real tree line
      const x = trackX(z) + side * (14 + Math.pow(rnd(), 1.6) * 110);
      if (z > -30 && Math.abs(x - trackX(z)) < 45) continue;
      spots.push({ pos: new THREE.Vector3(x, heightAt(x, z), z), yaw: rnd() * Math.PI * 2, size: 0.75 + rnd() * 0.6 });
    }
    return spots;
  }, [max]);
}

/**
 * Himalayan-style conifers generated with EZ-Tree (MIT, procedural branches with
 * bark and needle textures). A few unique trees are generated, then instanced
 * hundreds of times. The library is loaded lazily so it never blocks first paint.
 */
function RealForest({ max }: { max: number }) {
  const spots = useTreeSpots(max);
  const [variants, setVariants] = useState<Variant[] | null>(null);

  useEffect(() => {
    let alive = true;
    import('@dgreenheck/ez-tree').then(({ Tree }) => {
      if (!alive) return;
      const out: Variant[] = [];
      for (let v = 0; v < 3; v++) {
        const tree = new Tree() as unknown as Variant['tree'] & { loadPreset: (n: string) => void; options: { seed: number }; generate: () => void; branchesMesh: THREE.Mesh; leavesMesh: THREE.Mesh };
        tree.loadPreset(v === 2 ? 'Pine Large' : 'Pine Medium');
        tree.options.seed = 1013 + v * 7919;
        const opts = tree.options as unknown as { leaves: { size: number; count: number; alphaTest: number } };
        opts.leaves.size *= 1.45;
        opts.leaves.count = Math.round(opts.leaves.count * 1.3);
        // Needle cards fade out when their texture is mip-mapped at a distance;
        // a lower alpha cutoff keeps far crowns full.
        opts.leaves.alphaTest = 0.18;
        tree.generate();
        const box = new THREE.Box3().setFromObject(tree);
        const height = box.max.y - box.min.y || 1;
        const leafMat = tree.leavesMesh.material as THREE.MeshPhongMaterial;
        // Keep needles visible far away: without mipmaps the needle cards don't fade to
        // nothing at a distance (the reason distant trees looked bare).
        if (leafMat.map) {
          leafMat.map.generateMipmaps = false;
          leafMat.map.minFilter = THREE.LinearFilter;
          leafMat.map.needsUpdate = true;
        }
        leafMat.color = new THREE.Color('#5f8a5a'); // deep Himalayan fir green
        addSnowCover(leafMat, 0.75);
        addSnowCover(tree.branchesMesh.material as THREE.MeshPhongMaterial, 0.55);
        out.push({ tree, branches: tree.branchesMesh, leaves: tree.leavesMesh, scale: 9 / height });
      }
      const tris = out.reduce((n, v) => n + (v.branches.geometry.index?.count ?? 0) / 3 + (v.leaves.geometry.index?.count ?? 0) / 3, 0);
      debug.treeTrisPerVariantSet = Math.round(tris);
      setVariants(out);
      markLoaded('trees');
    });
    return () => {
      alive = false;
    };
  }, []);

  useFrame((state) => {
    variants?.forEach((v) => v.tree.update(state.clock.elapsedTime));
  });

  const meshes = useMemo(() => {
    if (!variants) return null;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    return variants.map((v, vi) => {
      const mine = spots.filter((_, i) => i % variants.length === vi);
      const make = (src: THREE.Mesh) => {
        const inst = new THREE.InstancedMesh(src.geometry, src.material, mine.length);
        mine.forEach((sp, i) => {
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sp.yaw);
          s.setScalar(v.scale * sp.size);
          m.compose(sp.pos.clone().add(new THREE.Vector3(0, -0.3, 0)), q, s);
          inst.setMatrixAt(i, m);
        });
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        return inst;
      };
      return { branches: make(v.branches), leaves: make(v.leaves) };
    });
  }, [variants, spots]);

  if (!meshes) return null; // the loading screen covers this; no stand-in trees
  return (
    <group>
      {meshes.map((g, i) => (
        <group key={i}>
          <primitive object={g.branches} />
          <primitive object={g.leaves} />
        </group>
      ))}
    </group>
  );
}

export function Forest({ lowPower }: { lowPower: boolean }) {
  // Phones get the same realistic pines, fewer of them.
  return <RealForest max={lowPower ? 130 : 360} />;
}
