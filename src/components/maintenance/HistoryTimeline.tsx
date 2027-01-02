import { Clock3 } from 'lucide-react';

import {
  WORK_ORDER_STATUS_LABELS,
  type WorkOrderHistoryEntry,
  type WorkOrderStatus,
} from '@/api/maintenance';
import { RequestState } from '@/components/assets/RequestState';
import { Badge } from '@/components/ui/badge';

const ACTION_LABELS: Record<string, string> = {
  create: 'Work order created',
  edit: 'Draft updated',
  submit: 'Submitted for approval',
  approve: 'Approved',
  reject: 'Rejected',
  hold: 'Placed on hold',
  start: 'Work started',
  repair: 'Repair notes saved',
  submit_qa: 'Submitted for QA',
  qa_close: 'Closed after QA',
  evidence: 'Evidence updated',
  dismiss: 'Dismissed',
};

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function actionLabel(action: string) {
  return ACTION_LABELS[action] ?? action.replaceAll('_', ' ');
}

function statusLabel(value: unknown) {
  if (typeof value !== 'string') return null;
  return value in WORK_ORDER_STATUS_LABELS
    ? WORK_ORDER_STATUS_LABELS[value as WorkOrderStatus]
    : value;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-ink-muted">{value}</dd>
    </div>
  );
}

export interface HistoryTimelineProps {
  entries: WorkOrderHistoryEntry[] | undefined;
  error: Error | undefined;
  onRetry: () => void;
}

export function HistoryTimeline({ entries, error, onRetry }: HistoryTimelineProps) {
  if (!entries && !error) {
    return (
      <div role="status" className="text-sm text-ink-muted">
        Loading work-order history…
      </div>
    );
  }

  if (!entries) {
    return <RequestState error={error} retry={onRetry} />;
  }

  if (entries.length === 0) {
    return (
      <p role="status" className="text-sm text-ink-muted">
        No history entries have been recorded for this work order.
      </p>
    );
  }

  return (
    <ol aria-label="Work-order history" className="relative space-y-3 border-l border-line pl-4">
      {entries.map((entry) => {
        const details = entry.details_json ?? {};
        const previousStatus = statusLabel(details.previous_status);
        const newStatus = statusLabel(details.new_status);
        const comments =
          typeof details.comments === 'string' ? details.comments : null;
        const reason = typeof details.reason === 'string' ? details.reason : null;
        const notes = typeof details.notes === 'string' ? details.notes : null;
        const holdReason =
          typeof details.hold_reason === 'string' ? details.hold_reason : null;
        const repairNotes =
          typeof details.repair_notes === 'string' ? details.repair_notes : null;

        return (
          <li key={entry.id} className="relative">
            <span
              className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border border-accent/50 bg-canvas"
              aria-hidden="true"
            />
            <div className="rounded-lg border border-line bg-canvas-raised/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink">
                    {entry.action === 'create' && details.new_status === 'DRAFT' ? 'Draft created' : actionLabel(entry.action)}
                  </span>
                  {newStatus ? <Badge variant="outline">{newStatus}</Badge> : null}
                </div>
                <time
                  dateTime={entry.created_at}
                  className="flex items-center gap-1 text-xs text-ink-subtle"
                >
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  {formatTimestamp(entry.created_at)}
                </time>
              </div>
              <p className="mt-2 text-sm text-ink-muted">{entry.summary}</p>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                <DetailRow
                  label="Actor"
                  value={
                    entry.user_id === null ? 'System' : `User #${entry.user_id}`
                  }
                />
                {previousStatus ? (
                  <DetailRow label="Previous status" value={previousStatus} />
                ) : null}
                {typeof details.sla_hours === 'number' && (
                  <DetailRow label="Configured SLA" value={details.sla_hours + ' h'} />
                )}
                {typeof details.auto_approve_hours === 'number' && (
                  <DetailRow label="Automatic approval delay" value={details.auto_approve_hours + ' h'} />
                )}
                {typeof details.evidence_count === 'number' && (
                  <DetailRow label="Evidence count" value={String(details.evidence_count)} />
                )}
                {comments ? <DetailRow label="Comments" value={comments} /> : null}
                {reason ? <DetailRow label={entry.action==='hold'?'Hold reason':'Rejection reason'} value={reason} /> : null}
                {holdReason ? <DetailRow label="Hold reason" value={holdReason} /> : null}
                {repairNotes ? (
                  <DetailRow label="Repair notes" value={repairNotes} />
                ) : null}
                {notes ? <DetailRow label="QA notes" value={notes} /> : null}
              </dl>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
