import { useEffect } from 'react';
import { Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useResource, type Part } from '@/api/assets';
import { useAction } from '@/api/administration';
import { PROVENANCE_LABELS, uploadKnowledgeDocument, type KnowledgeDocument } from '@/api/knowledge';
import { RequestState } from '@/components/assets/RequestState';
import { Button } from '@/components/ui/button';
import { Feedback, Field, Panel, Select } from './Controls';

export function ScopedDocuments({ scope, id, write, parts }: {
  scope: 'plant' | 'asset_type' | 'asset'; id: number; write: boolean; parts?: Part[];
}) {
  const path = scope === 'asset_type' ? 'asset-types' : scope + 's';
  const { data, refresh, error, retry } = useResource<KnowledgeDocument[]>(path + '/' + id + '/documents');
  const action = useAction();
  useEffect(() => {
    if (!data?.some(d => ['pending', 'processing'].includes(d.status))) return;
    const timer = window.setTimeout(refresh, 2000);
    return () => window.clearTimeout(timer);
  }, [data, refresh]);
  return <Panel title="Documents" actions={<Link className="text-sm text-accent" to="/knowledge">Knowledge Hub</Link>}>
    {!data ? <RequestState error={error} retry={retry} /> : !data.length ?
      <p className="text-sm text-ink-muted">No documents attached.</p> :
      <ul className="divide-y divide-line">{data.map(d => <li key={d.id} className="space-y-1 py-3 text-xs text-ink-muted">
        <a href={'/api/v1/documents/' + d.id + '/download'} download={d.file_name}
          className="inline-flex items-center gap-2 text-sm font-medium text-accent"><Download size={15} />{d.title}</a>
        <p>{d.part_label || d.scope.replace('_', ' ')} · {d.kind} · Rev {d.revision} · {PROVENANCE_LABELS[d.provenance]}</p>
        <p>Index {d.status} · Approval {d.approval_status}</p>
        {d.error_message && <p className="text-danger">{d.error_message}</p>}
      </li>)}</ul>}
    <Feedback {...action} />
    {write && <details className="border-t border-line pt-3">
      <summary className="cursor-pointer text-sm font-medium text-accent">Attach document</summary>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const body = new FormData(form);
        void action.run(async () => {
          const file = body.get('file') as File;
          if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('Choose a non-empty file up to 25 MB.');
          body.set('scope', body.get('type_part_id') ? 'part' : scope);
          body.set(scope + '_id', String(id));
          if (!body.get('type_part_id')) body.delete('type_part_id');
          const doc = await uploadKnowledgeDocument(body);
          form.reset();
          refresh();
          return 'Uploaded ' + doc.title + '.';
        });
      }}>
        <Field label="Document title" name="title" required minLength={2} maxLength={200} />
        <Field label="Revision" name="revision" defaultValue="1.0" required maxLength={64} />
        <Select label="Document kind" name="kind">
          {['manual', 'sop', 'datasheet', 'wiring', 'other'].map(k => <option key={k}>{k}</option>)}
        </Select>
        <Select label="Provenance" name="provenance">
          <option value="synthetic">Synthetic demo document</option><option value="real_public">Public source document</option>
        </Select>
        {parts && <Select label="Manual scope" name="type_part_id"><option value="">Whole type</option>
          {parts.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</Select>}
        <Field label="Document file" type="file" name="file" accept=".pdf,.txt,.md,.docx,.jpg,.jpeg,.png" required />
        <p className="self-center text-xs text-ink-muted">25 MB maximum. Only PDF, TXT and Markdown can be indexed.</p>
        <Button type="submit" disabled={action.busy}>Upload document</Button>
      </form>
    </details>}
  </Panel>;
}
