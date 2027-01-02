import type { ReactNode } from 'react';
import { Bot } from 'lucide-react';

export interface CopilotContext {
  assetId: number;
  assetName: string;
  modelKey: string;
  componentId: string | null;
  typePartId: number | null;
  partLabel: string | null;
}

export function CopilotContextSlot({ context, render }: { context: CopilotContext; render?: (context: CopilotContext) => ReactNode; }) {
  return <details className="mt-5 border-t border-line pt-4 text-sm">
    <summary className="cursor-pointer font-medium"><Bot size={16} className="mr-2 inline text-accent" />Copilot context</summary>
    {render ? render(context) : <div className="mt-3 space-y-1 text-xs">
      <p>{context.assetName} · {context.partLabel ?? 'Entire asset'}</p>
      <p className="text-ink-muted">Ask the embedded Copilot panel to query approved evidence for this context.</p>
    </div>}
  </details>;
}
