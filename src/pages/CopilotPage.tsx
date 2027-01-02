import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import { useCopilotAssets, useCopilotComponents } from '@/api/copilot';
import type { CopilotContext } from '@/components/assets/CopilotContextSlot';
import { RequestState } from '@/components/assets/RequestState';
import { CopilotPanel } from '@/components/copilot/CopilotPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-line bg-canvas-raised px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export default function CopilotPage() {
  const assets = useCopilotAssets();
  const [params, setParams] = useSearchParams();
  const [assetId, setAssetId] = useState(params.get('asset') ?? '');
  const [componentId, setComponentId] = useState(params.get('component') ?? '');
  const parts = useCopilotComponents(assetId ? Number(assetId) : null);

  function updateContext(nextAssetId: string, nextComponentId: string) {
    setAssetId(nextAssetId);
    setComponentId(nextComponentId);
    const next = new URLSearchParams(params);
    if (nextAssetId) next.set('asset', nextAssetId);
    else next.delete('asset');
    if (nextComponentId) next.set('component', nextComponentId);
    else next.delete('component');
    setParams(next, { replace: true });
  }

  const asset = assets.data?.items.find((item) => String(item.id) === assetId) ?? null;
  const part = (parts.data?.items ?? []).find((item) => item.component_id === componentId) ?? null;
  const context: CopilotContext | null = asset
    ? {
        assetId: asset.id,
        assetName: asset.name,
        modelKey: asset.model_key,
        componentId: part?.component_id ?? null,
        typePartId: part?.id ?? null,
        partLabel: part?.label ?? null,
      }
    : null;

  const loadingAssets = !assets.data && !assets.error;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Grounded assistance"
        title="Manufacturing Copilot"
        description="Ask equipment questions and inspect grounded answers with visible citations, source previews, and follow-ups."
        actions={<Badge variant="demo">Local demo AI mode</Badge>}
      />

      <div
        role="note"
        aria-label="Copilot honesty label"
        className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 px-4 py-3 text-sm text-warning"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Answers use only approved, ready local documents and cite stored chunks. When
          evidence is insufficient the Copilot abstains with no citations. No live plant
          connection and no machine control.
        </p>
      </div>

      {loadingAssets ? (
        <RequestState error={undefined} retry={assets.retry} />
      ) : !assets.data ? (
        <RequestState error={assets.error} retry={assets.retry} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Context</CardTitle>
              <CardDescription>
                Optionally scope retrieval and answers to a selected asset and component.
                Leave empty to search all visible approved documents.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="copilot-asset" className="text-sm font-medium text-ink">
                  Asset context
                </label>
                <select
                  id="copilot-asset"
                  className={SELECT_CLASS}
                  value={assetId}
                  onChange={(event) => updateContext(event.target.value, '')}
                >
                  <option value="">No asset context</option>
                  {assets.data.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.tag})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="copilot-component" className="text-sm font-medium text-ink">
                  Component context
                </label>
                <select
                  id="copilot-component"
                  className={SELECT_CLASS}
                  value={componentId}
                  disabled={!assetId || !parts.data}
                  onChange={(event) => updateContext(assetId, event.target.value)}
                >
                  <option value="">Entire asset</option>
                  {(parts.data?.items ?? []).map((item) => (
                    <option key={item.id} value={item.component_id}>
                      {item.label} ({item.component_id})
                    </option>
                  ))}
                </select>
                {parts.error && (
                  <p role="alert" className="text-xs text-danger">
                    Could not load components for this asset.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <CopilotPanel context={context} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
