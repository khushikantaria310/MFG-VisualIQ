/// <reference types="node" />
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Group, Mesh } from 'three';
import { MACHINES } from './machines';
import { internals, makeInternals } from './nisInternals';
import { semanticId, offset, tones, visible } from './inspection';
import type { DbPartSpec } from './StepMachineAssembly';

const hashes = {
  chlf_12_20: 'b5122800b3702e3e63462133adf7a999178d661949c9e660793dfa12d286d8bb',
  nis_50_32_160: '4996810626fa9ef5884a36d8721474caf16e9ec26a22463e9179cb333a1c64a4'
};

describe('Scene contract', () => {
  it.each(Object.values(MACHINES))('matches canonical IDs for $id', machine => {
    const { parts }: { parts: DbPartSpec[]; } = JSON.parse(readFileSync('backend/app/manifests/' + machine.id + '.manifest.json', 'utf8'));
    const expected = new Set(parts.map(p => p.component_id));
    expect(expected.size).toBe(parts.length);
    const ids = new Set(machine.subAssemblies.map(p => p.id));
    if (machine.id !== 'fanel_mikser') {
      const bytes = readFileSync('public' + machine.modelUrl);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hashes[machine.id]);
      const { nodes } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
      expect(new Set(nodes.map((n: { name: string; }) => n.name))).toEqual(ids);
      for (const n of nodes.filter((n: { children?: number[]; }) => n.children)) {
        for (const index of n.children) expect(nodes[index].name).toBe(n.name);
      }
    }
    if (machine.id === 'nis_50_32_160') {
      const groups = makeInternals();
      expect(groups).toHaveLength(5);
      for (const [i, g] of groups.entries()) {
        const [name, label, parent, vector] = internals[i];
        expect(g.name).toBe(name);
        expect(ids.has(parent)).toBe(true);
        expect(g.children.length).toBeGreaterThan(1);
        expect(g.children.every(m => m instanceof Mesh && m.name === name)).toBe(true);
        expect(parts.find(p => p.component_id === name)).toEqual({ component_id: name, label, parent_component_id: parent, explode_vector: vector });
        ids.add(name);
      }
    }
    expect(ids).toEqual(expected);
  });
  it('walks to the nearest semantic ancestor', () => {
    const parent = new Group(), child = new Group(), mesh = new Mesh();
    parent.name = 'pumpVolute'; child.name = 'impeller'; mesh.name = 'impeller_2';
    parent.add(child); child.add(mesh);
    expect(semanticId(mesh, new Set(['pumpVolute', 'impeller']))).toBe('impeller');
    expect(semanticId(mesh, new Set(['electricMotor']))).toBeNull();
  });
  it('resets offsets without drift', () => {
    const v = [.12, -.14, .1];
    for (let i = 0; i < 20; i++) {
      expect(offset(v, .5)).toEqual([.06, -.07, .05]);
      expect(offset(v, 1)).toEqual(v);
      expect(offset(v, 0).every(x => x === 0)).toBe(true);
    }
  });
  it('isolates descendants independently of shell visibility', () => {
    expect(visible('seal', 'pumpVolute', 'pumpVolute')).toBe(true);
    expect(visible('seal', 'pumpVolute', 'seal', { pumpVolute: true })).toBe(true);
    expect(visible('seal', 'pumpVolute', 'seal', { seal: true })).toBe(false);
    expect(visible('shaft', 'adapterBracket', 'seal')).toBe(false);
  });
  it('prioritizes selection, fault, external and hover in order', () => {
    expect(tones('a', 'b', { a: 'inspection', b: 'workorder', c: 'emergency' }, ['a', 'c'])).toEqual({ a: 'selected', b: 'workorder', c: 'fault' });
    expect(tones(null, 'a')).toEqual({ a: 'hover' });
  });
});
