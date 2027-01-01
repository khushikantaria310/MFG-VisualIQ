import { useId, useState, type FormEvent } from 'react';
import { Bot, FileText, Send, ShieldAlert } from 'lucide-react';

import {
  askCopilot,
  copilotErrorMessage,
  copilotTraceErrorMessage,
  useCopilotRun,
  type CopilotChatResult,
} from '@/api/copilot';
import type { CopilotContext } from '@/components/assets/CopilotContextSlot';
import { PROVENANCE_LABELS } from '@/api/knowledge';
import { TracePanel } from '@/components/trace/TracePanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface CopilotPanelProps {
  context?: CopilotContext | null;
  compact?: boolean;
}

const FIELD_CLASS =
  'flex w-full rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export function CopilotPanel({ context = null, compact = false }: CopilotPanelProps) {
  const inputId = useId();
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CopilotChatResult | null>(null);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const trace = useCopilotRun(result?.run_id ?? null);

  async function ask(text: string) {
    const clean = text.trim();
    if (!clean) {
      setError('Enter a question about approved maintenance evidence.');
      return;
    }
    const payload: { message: string; asset_id?: number; type_part_id?: number; component_id?: string } = {
      message: clean,
    };
    if (context) {
      payload.asset_id = context.assetId;
      if (context.componentId) payload.component_id = context.componentId;
      if (context.typePartId) payload.type_part_id = context.typePartId;
    }
    setPending(true);
    setError(null);
    try {
      const response = await askCopilot(payload);
      setResult(response);
      setLastQuestion(clean);
      setMessage('');
    } catch (err) {
      setError(copilotErrorMessage(err));
      setResult(null);
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(message);
  }

  return (
    <section aria-label={compact ? 'Copilot for selected component' : 'Copilot chat'} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-sm font-medium text-ink">
          <Bot className="size-4 text-accent" aria-hidden="true" />
          Ask Copilot
        </p>
        <Badge variant="info">Local demo AI mode</Badge>
        {context ? (
          <span className="text-xs text-ink-muted">
            {context.assetName} · {context.partLabel ?? 'Entire asset'}
          </span>
        ) : (
          <span className="text-xs text-ink-muted">
            No asset context — searching all visible approved documents.
          </span>
        )}
      </div>

      <form className="space-y-2" onSubmit={handleSubmit}>
        <label htmlFor={inputId} className="sr-only">
          Ask about maintenance evidence
        </label>
        {compact ? (
          <input
            id={inputId}
            className={FIELD_CLASS}
            placeholder="Ask about approved manuals or SOPs…"
            value={message}
            maxLength={1000}
            onChange={(event) => setMessage(event.target.value)}
          />
        ) : (
          <textarea
            id={inputId}
            className={`${FIELD_CLASS} min-h-20 resize-y`}
            placeholder="e.g. How should I inspect the drive-end bearing?"
            value={message}
            maxLength={1000}
            rows={3}
            onChange={(event) => setMessage(event.target.value)}
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size={compact ? 'sm' : 'md'} disabled={pending}>
            <Send className="size-4" aria-hidden="true" />
            {pending ? 'Asking…' : 'Ask Copilot'}
          </Button>
          {lastQuestion && !pending && (
            <span className="text-xs text-ink-subtle">Last question: {lastQuestion}</span>
          )}
        </div>
      </form>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {result && (
        <div className="space-y-4">
          <div
            role="region"
            aria-label="Copilot answer"
            className="space-y-3 rounded-lg border border-line bg-panel px-4 py-3 text-sm"
          >
          <p className="text-xs text-ink-subtle">
            Run <span className="font-mono">{result.run_id.slice(0, 8)}</span> ·{' '}
            {result.mode_label} · {result.context?.asset_name ?? 'No asset context'}
            {result.context?.component_label ? ` · ${result.context.component_label}` : ''}
          </p>

          {result.abstained ? (
            <div
              role="note"
              aria-label="Copilot abstention"
              className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/5 px-3 py-2 text-warning"
            >
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p>{result.answer}</p>
                <p className="text-xs">No approved evidence — no citations generated.</p>
              </div>
            </div>
          ) : (
            <>
              <p className="wrap-anywhere leading-relaxed text-ink">{result.answer}</p>

              <div className="grid gap-3 lg:grid-cols-3">
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Sourced facts
                  </h3>
                  <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                    {result.sections.sourced_facts.map((fact) => (
                      <li key={fact} className="wrap-anywhere">
                        {fact}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Hypotheses
                  </h3>
                  <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                    {result.sections.hypotheses.map((item) => (
                      <li key={item} className="wrap-anywhere">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Suggested actions
                  </h3>
                  <ul className="mt-1 space-y-1 text-xs text-ink-muted">
                    {result.sections.suggested_actions.map((item) => (
                      <li key={item} className="wrap-anywhere">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {result.citations.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Citations
                  </h3>
                  <ol className="space-y-2">
                    {result.citations.map((citation, index) => (
                      <li key={citation.chunk_id}>
                        <article
                          aria-label={`Citation ${index + 1}`}
                          className="space-y-1 rounded-lg border border-line bg-canvas-raised px-3 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium text-ink">
                              [{index + 1}] {citation.document_title}
                            </p>
                            <Badge variant="outline">
                              {PROVENANCE_LABELS[citation.provenance]}
                            </Badge>
                          </div>
                          <p className="text-xs text-ink-subtle">
                            {citation.section ? `${citation.section} · ` : ''}
                            {citation.page ? `Page ${citation.page} · ` : ''}
                            Chunk #{citation.chunk_id} · Rev {citation.revision}
                          </p>
                          <details className="text-xs text-ink-muted">
                            <summary className="cursor-pointer text-accent">Source preview</summary>
                            <p className="wrap-anywhere mt-1 leading-relaxed">{citation.excerpt}</p>
                            <a
                              className="mt-1 inline-flex items-center gap-1 text-accent hover:underline"
                              href={`/api/v1/documents/${citation.document_id}/download`}
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              Open source document
                            </a>
                          </details>
                        </article>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {result.follow_ups.length > 0 && (
                <div className="space-y-2" aria-label="Follow-up questions">
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Follow-ups
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {result.follow_ups.map((followUp) => (
                      <Button
                        key={followUp}
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={pending}
                        onClick={() => void ask(followUp)}
                      >
                        {followUp}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          </div>

          {!trace.data && !trace.error ? (
            <div
              role="status"
              aria-label="Agent trace loading"
              className="rounded-lg border border-line bg-panel px-4 py-3 text-sm text-ink-muted"
            >
              Loading bounded agent trace…
            </div>
          ) : trace.data ? (
            <TracePanel run={trace.data} compact={compact} />
          ) : (
            <section
              aria-label="Agent trace unavailable"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Bounded agent trace unavailable
                </h3>
                <p role="alert" className="mt-1 text-sm text-danger">
                  {copilotTraceErrorMessage(trace.error)}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={trace.retry}
              >
                Retry trace
              </Button>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
