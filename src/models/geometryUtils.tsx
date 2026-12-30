import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
export interface InstanceTransform {
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

export interface InstancedPartGroupProps {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  instances: InstanceTransform[];
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/**
 * Renders repeated identical parts (feet, louvers, clamp rings, bolts) as a single InstancedMesh draw call.
 */
export const InstancedPartGroup: React.FC<InstancedPartGroupProps> = ({
  geometry,
  material,
  instances,
  castShadow = true,
  receiveShadow = true,
}) => {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    instances.forEach((inst, i) => {
      dummy.position.set(...inst.position);
      dummy.rotation.set(...(inst.rotation ?? [0, 0, 0]));
      dummy.scale.set(...(inst.scale ?? [1, 1, 1]));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [instances, dummy]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, instances.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    />
  );
};
