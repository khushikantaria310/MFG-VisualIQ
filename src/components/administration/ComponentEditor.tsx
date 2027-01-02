import { useState } from 'react';
import { mutate, useAction, type Model, type TypeDetail } from '@/api/administration';
import type { Part, TreeNode } from '@/api/assets';
import { MachineViewer } from '@/components/MachineViewer';
import { ComponentTree } from '@/components/assets/ComponentTree';
import { Button } from '@/components/ui/button';
import { Feedback, Field, Panel, Select } from './Controls';
import { hierarchyError } from './validation';

interface Props { type: TypeDetail; model: Model; admin: boolean; refresh: () => void }

export function ComponentEditor({ type, model, admin, refresh }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [explode, setExplode] = useState(0);
  const [isolating, setIsolating] = useState(false);
  const part = type.parts.find(p => p.component_id === selected);
  function tree(parent: string | null): TreeNode[] {
    return type.parts.filter(p => p.parent_component_id === parent).map(p => ({ ...p, children: tree(p.component_id) }));
  }
  function select(id: string | null) {
    setSelected(id);
    setIsolating(false);
    if (type.parts.find(p => p.component_id === id)?.parent_component_id) setExplode(1);
  }
  return <Panel title={'Component hierarchy · ' + type.parts.length} actions={part &&
    <Button variant="secondary" size="sm" aria-pressed={isolating} onClick={() => setIsolating(!isolating)}>
      {isolating ? 'Show assembly' : 'Isolate component'}
    </Button>}>
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <ComponentTree nodes={tree(null)} selected={selected} onSelect={select} hidden={{}} />
      <div className="min-w-0"><MachineViewer modelKey={type.model_key} modelUrl={type.model_url}
        parts={type.parts} height={350} selected={selected} onSelect={select}
        isolated={isolating ? selected : null} explode={explode} onExplodeChange={setExplode} /></div>
    </div>
    {part ? <PartForm key={part.id} {...{ part, type, model, admin, refresh }} /> :
      <p className="text-sm text-ink-muted">Select a component to inspect its mounting point and maintenance information.</p>}
  </Panel>;
}

function PartForm({ type, model, part, admin, refresh }: Props & { part: Part }) {
  const action = useAction();
  const original = model.parts.find(p => p.component_id === part.component_id);
  const fixed = model.model_key === 'fanel_mikser' || !!original?.parent_component_id;
  return <form className="space-y-4 border-t border-line pt-4" onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void action.run(async () => {
      const parent = fixed ? part.parent_component_id : String(form.get('parent') || '') || null;
      const error = hierarchyError(type.parts.map(p => p.id === part.id ? { ...p, parent_component_id: parent } : p), model);
      if (error) throw new Error(error);
      await mutate('asset-types/' + type.id + '/parts/' + part.id, 'PATCH', {
        label: form.get('label'), parent_component_id: parent, function: form.get('function'),
        material: form.get('material'), notes: form.get('notes'), explode_vector: form.getAll('vector').map(Number),
      });
      refresh();
      return 'Component saved.';
    });
  }}>
    <p className="text-xs text-ink-muted">Immutable component ID · <code className="text-accent">{part.component_id}</code></p>
    <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={!admin || action.busy}>
      <Field label="Component label" name="label" defaultValue={part.label} required maxLength={160} />
      <Select label={fixed ? 'Parent (fixed by model)' : 'Parent component'} name="parent" disabled={fixed} defaultValue={part.parent_component_id ?? ''}>
        <option value="">Top level</option>
        {type.parts.filter(p => p.id !== part.id && !p.parent_component_id).map(p =>
          <option key={p.id} value={p.component_id}>{p.label}</option>)}
      </Select>
      <Field label="Function" name="function" maxLength={2000} defaultValue={part.function ?? ''} />
      <Field label="Material" name="material" maxLength={500} defaultValue={part.material ?? ''} />
      <Field label="Maintenance notes" name="notes" maxLength={4000} defaultValue={part.notes ?? ''} />
      <div className="grid grid-cols-3 gap-2">{part.explode_vector.map((v, i) =>
        <Field key={i} type="number" step="any" name="vector" label={'Explode ' + 'XYZ'[i]} defaultValue={v} required />)}</div>
    </fieldset>
    <Feedback {...action} />
    {admin && <Button type="submit" disabled={action.busy}>Save component</Button>}
  </form>;
}
