import { useId, useState } from 'react';

import {
  approveWorkOrder,
  canApprove,
  canCloseAfterQa,
  canHold,
  canReject,
  closeWorkOrderAfterQa,
  holdWorkOrder,
  maintenanceErrorMessage,
  rejectWorkOrder,
  type CurrentUser,
  type WorkOrder,
} from '@/api/maintenance';
import { ApiError } from '@/api/assets';
import { Button } from '@/components/ui/button';

const TEXTAREA_CLASS =
  'flex w-full rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export interface ApprovalPanelProps {
  order: WorkOrder;
  user: CurrentUser;
  onConflict: (message:string) => void;
  onUpdated: (order: WorkOrder, message: string) => void;
}

export function ApprovalPanel({ order, user, onUpdated, onConflict }: ApprovalPanelProps) {
  const prefix = useId();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [approvalComments, setApprovalComments] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectionComments, setRejectionComments] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [qaNotes, setQaNotes] = useState('');

  const busy = pendingAction !== null;
  const showApprove = canApprove(order, user);
  const showReject = canReject(order, user);
  const showHold = canHold(order, user);
  const showQaClose = canCloseAfterQa(order, user);

  async function approve() {
    const cleanComments = approvalComments.trim();
    const errors: Record<string, string> = {};
    if (cleanComments.length > 4000) {
      errors.approvalComments = 'Approval comments must be 4000 characters or fewer.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setPendingAction('approve');
    setError(null);
    try {
      const updated = await approveWorkOrder(
        order.id,
        cleanComments ? { comments: cleanComments } : {},
        order.status,
      );
      setApprovalComments('');
      onUpdated(updated, `Work order #${order.id} approved.`);
    } catch (actionError) {
      const message = maintenanceErrorMessage(actionError);
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) onConflict(message);
      else setError(message);
    } finally {
      setPendingAction(null);
    }
  }

  async function reject() {
    const cleanReason = rejectionReason.trim();
    const cleanComments = rejectionComments.trim();
    const errors: Record<string, string> = {};
    if (!cleanReason) {
      errors.rejectionReason = 'Enter a rejection reason.';
    }
    if (cleanComments.length > 4000) {
      errors.rejectionComments = 'Rejection comments must be 4000 characters or fewer.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setPendingAction('reject');
    setError(null);
    try {
      const updated = await rejectWorkOrder(order.id, {
        reason: cleanReason,
        ...(cleanComments ? { comments: cleanComments } : {}),
      }, order.status);
      setRejectionReason('');
      setRejectionComments('');
      onUpdated(updated, `Work order #${order.id} rejected and dismissed.`);
    } catch (actionError) {
      const message = maintenanceErrorMessage(actionError);
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) onConflict(message);
      else setError(message);
    } finally {
      setPendingAction(null);
    }
  }

  async function hold() {
    const cleanReason = holdReason.trim();
    const errors: Record<string, string> = {};
    if (cleanReason.length < 3 || cleanReason.length > 1000) {
      errors.holdReason = 'Enter a hold reason between 3 and 1000 characters.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setPendingAction('hold');
    setError(null);
    try {
      const updated = await holdWorkOrder(order.id, cleanReason, order.status);
      setHoldReason('');
      onUpdated(updated, `Work order #${order.id} placed on hold.`);
    } catch (actionError) {
      const message = maintenanceErrorMessage(actionError);
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) onConflict(message);
      else setError(message);
    } finally {
      setPendingAction(null);
    }
  }

  async function closeAfterQa() {
    const cleanNotes = qaNotes.trim();
    const errors: Record<string, string> = {};
    if (cleanNotes.length > 1000) {
      errors.qaNotes = 'QA notes must be 1000 characters or fewer.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setPendingAction('qa');
    setError(null);
    try {
      const updated = await closeWorkOrderAfterQa(
        order.id,
        cleanNotes || undefined,
        order.status,
      );
      setQaNotes('');
      onUpdated(updated, `Work order #${order.id} closed after QA.`);
    } catch (actionError) {
      const message = maintenanceErrorMessage(actionError);
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) onConflict(message);
      else setError(message);
    } finally {
      setPendingAction(null);
    }
  }

  if (!showApprove && !showReject && !showHold && !showQaClose) {
    return null;
  }

  return (
    <section aria-label="Approver actions" className="space-y-4 border-t border-line pt-4">
      <div>
        <h3 className="text-sm font-semibold text-ink">Approver actions</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          All decisions are recorded in work-order history. Hold is separate from
          rejection.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {showApprove ? (
        <div className="space-y-2 rounded-lg border border-line bg-canvas-raised/60 p-3">
          <label
            htmlFor={`${prefix}-approval-comments`}
            className="text-sm font-medium text-ink"
          >
            Approval comments <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <textarea
            id={`${prefix}-approval-comments`}
            className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
            rows={2}
            maxLength={4000}
            value={approvalComments}
            placeholder="Decision note for the audit history"
            aria-invalid={Boolean(fieldErrors.approvalComments)}
            onChange={(event) => setApprovalComments(event.target.value)}
          />
          {fieldErrors.approvalComments ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.approvalComments}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void approve()}
          >
            {pendingAction === 'approve' ? 'Approving…' : 'Approve'}
          </Button>
        </div>
      ) : null}

      {showQaClose ? (
        <div className="space-y-2 rounded-lg border border-line bg-canvas-raised/60 p-3">
          <label htmlFor={`${prefix}-qa-notes`} className="text-sm font-medium text-ink">
            QA close notes <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <textarea
            id={`${prefix}-qa-notes`}
            className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
            rows={2}
            maxLength={1000}
            value={qaNotes}
            placeholder="Verification notes for closing this work order"
            aria-invalid={Boolean(fieldErrors.qaNotes)}
            onChange={(event) => setQaNotes(event.target.value)}
          />
          {fieldErrors.qaNotes ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.qaNotes}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void closeAfterQa()}
          >
            {pendingAction === 'qa' ? 'Closing work order…' : 'Close after QA'}
          </Button>
        </div>
      ) : null}

      {showHold ? (
        <div className="space-y-2 rounded-lg border border-line bg-canvas-raised/60 p-3">
          <label htmlFor={`${prefix}-hold-reason`} className="text-sm font-medium text-ink">
            Hold reason
          </label>
          <textarea
            id={`${prefix}-hold-reason`}
            className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
            rows={2}
            maxLength={1000}
            value={holdReason}
            placeholder="Why should work pause without dismissing the order?"
            aria-invalid={Boolean(fieldErrors.holdReason)}
            onChange={(event) => setHoldReason(event.target.value)}
          />
          {fieldErrors.holdReason ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.holdReason}
            </p>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void hold()}
          >
            {pendingAction === 'hold' ? 'Placing on hold…' : 'Place on hold'}
          </Button>
        </div>
      ) : null}

      {showReject ? (
        <div className="space-y-2 rounded-lg border border-danger/25 bg-danger/5 p-3">
          <label
            htmlFor={`${prefix}-rejection-reason`}
            className="text-sm font-medium text-ink"
          >
            Rejection reason
          </label>
          <textarea
            id={`${prefix}-rejection-reason`}
            className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
            rows={2}
            maxLength={4000}
            value={rejectionReason}
            placeholder="Required reason for dismissing this work order"
            aria-invalid={Boolean(fieldErrors.rejectionReason)}
            onChange={(event) => setRejectionReason(event.target.value)}
          />
          {fieldErrors.rejectionReason ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.rejectionReason}
            </p>
          ) : null}
          <label
            htmlFor={`${prefix}-rejection-comments`}
            className="block text-sm font-medium text-ink"
          >
            Rejection comments <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <textarea
            id={`${prefix}-rejection-comments`}
            className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
            rows={2}
            maxLength={4000}
            value={rejectionComments}
            placeholder="Additional reviewer context"
            aria-invalid={Boolean(fieldErrors.rejectionComments)}
            onChange={(event) => setRejectionComments(event.target.value)}
          />
          {fieldErrors.rejectionComments ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.rejectionComments}
            </p>
          ) : null}
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={busy}
            onClick={() => void reject()}
          >
            {pendingAction === 'reject' ? 'Rejecting…' : 'Reject'}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
