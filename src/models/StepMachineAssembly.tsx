import { internals, makeInternals } from './nisInternals';
import { semanticId, visible, offset } from './inspection';

import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { type QualityPass } from "./MachineAssembly";
import { type MachineDefinition } from "./machines";
import {
  createHighlightMaterial,
  createMachineMaterials,
  type HighlightTone,
  type MachineMaterials,
} from "./materials";

type MaterialKey = keyof Omit<MachineMaterials, "dispose">;

export interface DbPartSpec {
  parent_component_id?: string | null;
  component_id: string;
  label: string;
  explode_vector: [number, number, number];
}

export interface StepMachineAssemblyProps {
  machine: MachineDefinition;
  parts?: DbPartSpec[];
  modelUrl?: string | null;
  pass?: QualityPass;
  explode?: number;
  selectedGroup?: string | null;
  hiddenGroups?: Record<string, boolean>;
  isolatedGroup?: string | null;
  highlights?: Record<string, HighlightTone>;
  onSelectGroup?: (name: string | null) => void;
  onHoverGroup?: (name: string | null) => void;
}

const VALID_MATERIAL_KEYS = new Set<MaterialKey>([
  "brushedStainless",
  "polishedStainless",
  "shroudStainless",
  "rubberBlack",
  "louverInterior",
  "chromeAccent",
]);

function resolveMaterialKey(mesh: THREE.Mesh): MaterialKey {
  const userDataKey = mesh.userData?.materialKey as MaterialKey | undefined;
  if (userDataKey && VALID_MATERIAL_KEYS.has(userDataKey)) {
    return userDataKey;
  }
  const parts = mesh.name.split("__");
  const candidate = parts[parts.length - 1] as MaterialKey;
  if (VALID_MATERIAL_KEYS.has(candidate)) {
    return candidate;
  }
  return "brushedStainless";
}

export const StepMachineAssembly: React.FC<StepMachineAssemblyProps> = ({
  machine, parts, modelUrl, explode = 0, selectedGroup, hiddenGroups, isolatedGroup,
  highlights, onSelectGroup, onHoverGroup
}) => {
  const { scene } = useGLTF(modelUrl || machine.modelUrl!);
  const materials = useMemo(() => createMachineMaterials(), []);
  const highlightMats = useMemo(() => Object.fromEntries(
    (['selected', 'hover', 'emergency', 'workorder', 'inspection', 'fault'] as HighlightTone[])
      .map(tone => [tone, createHighlightMaterial(materials.brushedStainless, tone)])
  ), [materials]);
  const fault = useRef<THREE.MeshStandardMaterial>(null);
  const groups = useMemo(() => {
    const ids = new Set(machine.subAssemblies.map(s => s.id));
    const result = new Map<string, THREE.Mesh[]>();
    scene.updateMatrixWorld(true);
    scene.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const id = semanticId(node, ids);
      if (!id) return;
      const meshes = result.get(id) ?? [];
      meshes.push(node);
      result.set(id, meshes);
    });
    if (!result.size) throw new Error('Unrecognized model');
    return result;
  }, [machine, scene]);
  const overlay = useMemo(() => machine.id === 'nis_50_32_160' ? makeInternals() : [], [machine]);
  useEffect(() => {
    fault.current = highlightMats.fault;
    return () => {
      materials.dispose();
      Object.values(highlightMats).forEach(m => m.dispose());
      overlay.forEach(g => g.traverse(node => {
        if (node instanceof THREE.Mesh) { node.geometry.dispose(); node.material.dispose(); }
      }));
    };
  }, [overlay, materials, highlightMats]);
  useFrame(({ clock }) => {
    if (fault.current) fault.current.emissiveIntensity = .65 + .2 * Math.sin(clock.elapsedTime * 5);
  });
  const specs = parts ?? [
    ...machine.subAssemblies.map(s => ({ component_id: s.id, explode_vector: s.explodeOffset, parent_component_id: null })),
    ...(overlay.length ? internals.map(([component_id, , parent_component_id, explode_vector]) =>
      ({ component_id, parent_component_id, explode_vector })) : [])
  ];

  if (!specs.some(p => groups.has(p.component_id) || overlay.some(g => g.name === p.component_id))) {
    throw new Error('No matching components in this model');
  }

  // Logical children use absolute model-space offsets. Hiding a casing never
  // masks a separately isolated child or applies its displacement twice.
  return <group dispose={null}>
    {specs.map(({ component_id: id, parent_component_id, explode_vector }) => {
      const child = overlay.find(g => g.name === id);
      const meshes = groups.get(id) ?? child?.children;
      if (!meshes || !visible(id, parent_component_id ?? internals.find(([key]) => key === id)?.[2] ?? null, isolatedGroup, hiddenGroups)) return null;
      const tone = highlights?.[id];
      return <group key={id} name={id} position={offset(explode_vector ?? [0, 0, 0], explode)}
        onClick={e => { e.stopPropagation(); if (e.delta < 5) onSelectGroup?.(selectedGroup === id ? null : id); }}
        onPointerOver={e => { e.stopPropagation(); onHoverGroup?.(id); }}
        onPointerOut={() => onHoverGroup?.(null)}>
        {meshes.map(mesh => {
          if (!(mesh instanceof THREE.Mesh)) return null;
          // Imported GLBs use unlit placeholders with VisualAi material keys.
          const base = child ? mesh.material : mesh.userData.materialKey ? materials[resolveMaterialKey(mesh)] : mesh.material;
          return <mesh key={mesh.uuid} name={id} geometry={mesh.geometry}
            matrixAutoUpdate={false} matrix={mesh.matrixWorld} material={tone ? highlightMats[tone] : base} />;
        })}
      </group>;
    })}
  </group>;
};
