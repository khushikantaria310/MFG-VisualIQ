import { Clock3, ShieldAlert, Workflow } from 'lucide-react';

import type { AgentStepOut, AgentStepStatus, CopilotRunOut } from '@/api/copilot';
import { PROVENANCE_LABELS } from '@/api/knowledge';
import { Badge } from '@/components/ui/badge';

const STEP_STATUS_LABELS: Record<AgentStepStatus, string> = {
  completed: 'Completed',
  abstained: 'Abstained',
  skipped: 'Skipped',
  failed: 'Failed',
};

function stepStatusVariant(status: AgentStepStatus) {
  if (status === 'completed') return 'success' as const;
  if (status === 'abstained') return 'demo' as const;
  return 'outline' as const;
}

function formatCreatedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function SourceList({ step }: { step: AgentStepOut }) {
  if (step.sources.length === 0) return null;
  return (
    <div className="mt-2.5 space-y-1.5">
      <p className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
        Sources
      </p>
      <ul
        aria-label={`${step.title} sources`}
        className="space-y-1.5"
      >
        {step.sources.map((citation) => (
          <li
            key={`${step.key}-${citation.chunk_id}`}
            className="rounded-lg border border-line bg-panel/70 px-3 py-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">
                {citation.document_title}
              </span>
              <Badge variant="outline">
                {PROVENANCE_LABELS[citation.provenance]}
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-ink-subtle">
              {citation.section ? `${citation.section} · ` : ''}
              {citation.page ? `Page ${citation.page} · ` : ''}
              Chunk #{citation.chunk_id} · Rev {citation.revision}
            </p>
            <p className="wrap-anywhere mt-1 text-xs leading-relaxed text-ink-muted">
              {citation.excerpt}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepCard({
  step,
  index,
}: {
  step: AgentStepOut;
  index: number;
}) {
  return (
    <li className="relative">
      <span
        aria-hidden="true"
        className="absolute top-4 -left-[29px] flex size-5 items-center justify-center rounded-full border border-accent/40 bg-panel text-[10px] font-semibold text-accent"
      >
        {index + 1}
      </span>
      <article
        aria-label={`${step.title} trace step`}
        className="rounded-lg border border-line bg-canvas-raised/60 p-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold tracking-wide text-ink-subtle uppercase">
              Step {index + 1} · {step.key}
            </p>
            <h5 className="mt-0.5 text-sm font-semibold text-ink">
              {step.title}
            </h5>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={stepStatusVariant(step.status)}
              className={
                step.status === 'failed'
                  ? 'border-danger/30 bg-danger/10 text-danger'
                  : undefined
              }
            >
              {STEP_STATUS_LABELS[step.status]}
            </Badge>
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] text-ink-muted">
              <Clock3 className="size-3" aria-hidden="true" />
              {step.duration_label}
            </span>
          </div>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          {step.summary}
        </p>

        {step.source_refs.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
              Source refs
            </span>
            {step.source_refs.map((ref, refIndex) => (
              <code
                key={`${ref}-${refIndex}`}
                className="rounded border border-line bg-panel px-1.5 py-0.5 text-[11px] text-ink-muted"
              >
                {ref}
              </code>
            ))}
          </div>
        ) : null}

        <SourceList step={step} />
      </article>
    </li>
  );
}

export function TracePanel({
  run,
  compact = false,
}: {
  run: CopilotRunOut;
  compact?: boolean;
}) {
  const postureLabel = run.abstained
    ? 'Abstained'
    : run.grounded
      ? 'Grounded'
      : 'Not grounded';

  return (
    <section
      aria-label="Bounded agent trace"
      className="space-y-4 rounded-xl border border-line bg-panel px-4 py-4 text-sm"
    >
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Workflow className="size-4 text-accent" aria-hidden="true" />
            Bounded agent trace
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={run.bounded ? 'info' : 'outline'}>
              {run.bounded ? 'Bounded' : 'Unbounded'}
            </Badge>
            <Badge variant={run.simulated ? 'demo' : 'outline'}>
              {run.simulated ? 'Simulated' : 'Measured'}
            </Badge>
            <Badge variant="outline">{run.mode_label}</Badge>
          </div>
        </div>
        <p className="text-xs text-ink-subtle">
          Run <span className="font-mono">{run.run_id}</span> ·{' '}
          {formatCreatedAt(run.created_at)} · {run.provider}
        </p>
      </header>

      <p
        role="note"
        aria-label="Bounded trace honesty label"
        className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {run.bounded
            ? 'Bounded allowlisted workflow — only the fixed specialist steps below run.'
            : 'This trace is not marked as bounded by the backend.'}{' '}
          {run.simulated
            ? 'Duration labels are simulated demo values, not measured wall-clock time.'
            : 'Durations are reported by the run, not simulated labels.'}{' '}
          No autonomous external actions, work-order writes, or machine control
          occur.
        </span>
      </p>

      <div className={compact ? 'grid gap-3' : 'grid gap-3 sm:grid-cols-3'}>
        <div className="rounded-lg border border-line bg-canvas-raised/50 p-3">
          <h4 className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
            User question
          </h4>
          <p className="wrap-anywhere mt-1.5 text-sm text-ink">{run.message}</p>
        </div>

        <div className="rounded-lg border border-line bg-canvas-raised/50 p-3">
          <h4 className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
            Asset context
          </h4>
          {run.context ? (
            <dl className="mt-1.5 space-y-1 text-xs">
              <div>
                <dt className="text-ink-subtle">Asset</dt>
                <dd className="text-ink">
                  {run.context.asset_name
                    ? `${run.context.asset_name}${run.context.asset_tag ? ` (${run.context.asset_tag})` : ''}`
                    : 'No asset selected'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Component</dt>
                <dd className="text-ink">
                  {run.context.component_label
                    ? `${run.context.component_label}${run.context.component_id ? ` (${run.context.component_id})` : ''}`
                    : 'Entire asset'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-subtle">Plant</dt>
                <dd className="text-ink">
                  {run.context.plant_id !== null
                    ? `Plant #${run.context.plant_id}`
                    : 'Not recorded'}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              No asset or component context was supplied; retrieval used all
              visible approved documents.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-line bg-canvas-raised/50 p-3">
          <h4 className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
            Run posture
          </h4>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge
              variant={
                run.abstained
                  ? 'demo'
                  : run.grounded
                    ? 'success'
                    : 'outline'
              }
            >
              {postureLabel}
            </Badge>
            <Badge variant="outline">
              {run.citations.length} citation
              {run.citations.length === 1 ? '' : 's'}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-ink-muted">
            Provider: {run.provider}
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">Mode: {run.mode_label}</p>
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
            Step timeline
          </h4>
          <span className="text-[11px] text-ink-subtle">
            Allowlisted steps · {run.steps.length}
          </span>
        </div>
        {run.steps.length === 0 ? (
          <p role="status" className="mt-2 text-sm text-ink-muted">
            No trace steps were returned for this run.
          </p>
        ) : (
          <ol
            aria-label="Trace step timeline"
            className="relative mt-3 space-y-3 border-l border-line pl-5"
          >
            {run.steps.map((step, index) => (
              <StepCard key={step.key} step={step} index={index} />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
