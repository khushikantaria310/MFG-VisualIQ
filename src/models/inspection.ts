import type { Object3D } from 'three';
import type { HighlightTone } from './materials';

export function semanticId(node: Object3D | null, ids: Set<string>): string | null {
  while (node) {
    const name = node.userData.name ?? node.name;
    if (ids.has(name)) return name;
    node = node.parent;
  }
  return null;
}

export function visible(id: string, parent: string | null, isolated?: string | null, hidden?: Record<string, boolean>) {
  return !hidden?.[id] && (!isolated || isolated === id || isolated === parent);
}

export function tones(selected: string | null, hover: string | null, external: Record<string, HighlightTone> = {}, faults: string[] = []) {
  const result: Record<string, HighlightTone> = { ...external };
  if (hover && !result[hover]) result[hover] = 'hover';
  for (const id of faults) result[id] = 'fault';
  if (selected) result[selected] = 'selected';
  return result;
}

export function offset(vector: readonly number[], explode: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, explode));
  return [vector[0] * t, vector[1] * t, vector[2] * t];
}
