import { Download } from 'lucide-react';
import { type AssetDetail, type DocumentItem, type Links, type Part, type Rule, useResource } from '@/api/assets';
import { RequestState } from './RequestState';
import { CopilotContextSlot } from './CopilotContextSlot';
import { CopilotPanel } from '../copilot/CopilotPanel';

export function Fields({ values }: { values: Record<string, unknown>; }) {
  return <dl className="grid gap-3 text-sm wrap-anywhere">{Object.entries(values).map(([name, value]) =>
    <div key={name}><dt className="mb-0.5 text-xs text-ink-muted">{name}</dt>
      <dd>{value == null || value === '' ? 'Not provided' : typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
    </div>)}</dl>;
}

export function Documents({ items }: { items: DocumentItem[]; }) {
  return items.length ? <ul className="divide-y divide-line text-sm">{items.map(d =>
    <li key={d.id} className="py-2">
      <a href={'/api/v1/documents/' + d.id + '/download'} download={d.file_name} className="inline-flex items-center gap-2 text-accent wrap-anywhere"><Download size={14} />{d.title}</a>
      <p className="text-xs text-ink-muted">{d.part_label || d.scope} · {d.kind}</p>
    </li>)}</ul> : <p className="text-xs text-ink-muted">No linked documents.</p>;
}

export function Rules({ items }: { items: Rule[]; }) {
  return items.length ? <ul className="divide-y divide-line text-sm">{items.map(r =>
    <li key={r.id} className="space-y-1 py-2">
      <strong>{r.name}</strong>
      <p className="text-xs text-ink-muted">{r.response} · {r.is_enabled ? 'Enabled' : 'Disabled'}{r.part_label ? ' · ' + r.part_label : ''}</p>
      <p>{r.summary_sentence}</p>
      {r.conditions.map(c => <p key={c.id} className="text-xs text-ink-muted">{c.metric_key} {c.operator} {c.value}{c.value_to != null ? ' to ' + c.value_to : ''} · {c.duration_seconds}s</p>)}
    </li>)}</ul> : <p className="text-xs text-ink-muted">No linked rules.</p>;
}

export function ComponentMetadataPanel({ asset, part, parts }: { asset: AssetDetail; part?: Part; parts: Part[]; }) {
  const { data, error, retry } = useResource<Part & Links>(part ? 'assets/' + asset.id + '/components/' + encodeURIComponent(part.component_id) : null);
  return <aside className="min-w-0 wrap-anywhere">
    <h2 className="mb-3 text-sm font-semibold">{part ? 'Selected component' : 'Asset summary'}</h2>
    {part ? <><h3 className="text-lg font-medium">{part.label}</h3>
      <code className="mb-4 inline-block text-xs text-accent">{part.component_id}</code>
      {data ? <><Fields values={{
        Parent: parts.find(p => p.component_id === data.parent_component_id)?.label ?? 'Top level',
        Function: data.function, Material: data.material, Notes: data.notes
      }} />
        <h3 className="mt-4 mb-1 text-sm font-medium">Linked rules</h3><Rules items={data.rules} />
        <h3 className="mt-4 mb-1 text-sm font-medium">Linked documents</h3><Documents items={data.documents} />
      </> : <RequestState error={error} retry={retry} />}
    </> : <><Fields values={{ Model: asset.model, Location: asset.location, 'Serial number': asset.serial_no, Components: parts.length }} />
      <p className="mt-5 text-xs leading-relaxed text-ink-muted">Choose a component in the tree or model to inspect its metadata and links.</p></>}
    <CopilotContextSlot context={{
      assetId: asset.id, assetName: asset.name, modelKey: asset.model_key,
      componentId: part?.component_id ?? null, typePartId: part?.id ?? null, partLabel: part?.label ?? null
    }} render={(context) => <div className="mt-3"><CopilotPanel context={context} compact /></div>} />
  </aside>;
}
