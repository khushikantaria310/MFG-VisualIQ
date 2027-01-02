import { useId, useRef, useState } from 'react';

import {
  canClaimTechnicianWork,
  maintenanceErrorMessage,
  saveRepairNotes,
  startWorkOrder,
  submitWorkOrderQa,
  type CurrentUser,
  type WorkOrder,
} from '@/api/maintenance';
import { ApiError } from '@/api/assets';
import { Button } from '@/components/ui/button';

const TEXTAREA_CLASS =
  'flex w-full rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

const ALLOWED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.pdf'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function fileExtension(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '';
}

function validateQaFiles(files: File[]) {
  for (const file of files) {
    if (!ALLOWED_EXTENSIONS.includes(fileExtension(file.name))) {
      return 'Evidence must be PNG, JPEG, WebP, or PDF files.';
    }
    if (file.size === 0) return `The file "${file.name}" is empty.`;
    if (file.size > MAX_FILE_BYTES) {
      return `The file "${file.name}" is larger than the 10 MB limit.`;
    }
  }
  return null;
}

export interface TechnicianPanelProps {
  order: WorkOrder;
  user: CurrentUser;
  onConflict: (message:string) => void;
  onUpdated: (order: WorkOrder, message: string) => void;
}

export function TechnicianPanel({ order, user, onUpdated, onConflict }: TechnicianPanelProps) {
  const prefix = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [repairNotes, setRepairNotes] = useState(order.repair_notes ?? '');
  const [qaFiles, setQaFiles] = useState<File[]>([]);

  if (user.role !== 'technician' || !canClaimTechnicianWork(order, user)) {
    return null;
  }

  const busy = pendingAction !== null;
  const canStart = ['OPEN', 'AUTO_APPROVED', 'ON_HOLD'].includes(order.status);
  const isDraft = order.status === 'DRAFT';

  async function start() {
    setPendingAction('start');
    setError(null);
    try {
      const updated = await startWorkOrder(order.id);
      onUpdated(updated, `Work order #${order.id} started.`);
    } catch (actionError) {
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) {
        onConflict('Work may have been claimed or changed. Review the refreshed queue.');
      } else setError(maintenanceErrorMessage(actionError));
    } finally {
      setPendingAction(null);
    }
  }

  function validateRepairNotes() {
    const cleanNotes = repairNotes.trim();
    const errors: Record<string, string> = {};
    if (cleanNotes.length < 5) {
      errors.repairNotes = 'Repair notes must be at least 5 characters.';
    } else if (cleanNotes.length > 10000) {
      errors.repairNotes = 'Repair notes must be 10000 characters or fewer.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length > 0 ? null : cleanNotes;
  }

  async function saveRepair() {
    const cleanNotes = validateRepairNotes();
    if (!cleanNotes) return;
    setPendingAction('repair');
    setError(null);
    try {
      const updated = await saveRepairNotes(order.id, cleanNotes);
      onUpdated(updated, `Repair notes saved for work order #${order.id}.`);
    } catch (actionError) {
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) {
        onConflict('Work may have been claimed or changed. Review the refreshed queue.');
      } else setError(maintenanceErrorMessage(actionError));
    } finally {
      setPendingAction(null);
    }
  }

  async function submitQa() {
    const cleanNotes = validateRepairNotes();
    if (!cleanNotes) return;
    const fileError = validateQaFiles(qaFiles);
    if (fileError) {
      setFieldErrors((current) => ({ ...current, qaFiles: fileError }));
      return;
    }
    setFieldErrors({});
    setPendingAction('qa');
    setError(null);
    try {
      const updated = await submitWorkOrderQa(order.id, cleanNotes, qaFiles);
      setQaFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onUpdated(updated, `Work order #${order.id} submitted for QA.`);
    } catch (actionError) {
      if (actionError instanceof ApiError && [400,403,409].includes(actionError.status)) {
        onConflict('Work may have been claimed or changed. Review the refreshed queue.');
      } else setError(maintenanceErrorMessage(actionError));
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <section aria-label="Technician actions" className="space-y-4 border-t border-line pt-4">
      <div>
        <h3 className="text-sm font-semibold text-ink">Technician work</h3>
        <p className="mt-0.5 text-xs text-ink-muted">
          Claim work, record repair notes, and submit evidence for QA. No live plant
          or machine control is available.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {canStart && !isDraft ? (
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => void start()}
        >
          {pendingAction === 'start' ? 'Starting work…' : 'Start work'}
        </Button>
      ) : null}

      <div className="space-y-2 rounded-lg border border-line bg-canvas-raised/60 p-3">
        <label htmlFor={`${prefix}-repair-notes`} className="text-sm font-medium text-ink">
          Repair notes
        </label>
        <textarea
          id={`${prefix}-repair-notes`}
          className={`${TEXTAREA_CLASS} min-h-20 resize-y`}
          rows={3}
          maxLength={10000}
          value={repairNotes}
          placeholder="Describe checks performed, parts replaced, and observed condition"
          aria-invalid={Boolean(fieldErrors.repairNotes)}
          onChange={(event) => setRepairNotes(event.target.value)}
        />
        <p className="text-xs text-ink-subtle">
          At least 5 characters are required to save or submit for QA.
        </p>
        {fieldErrors.repairNotes ? (
          <p role="alert" className="text-xs text-danger">
            {fieldErrors.repairNotes}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor={`${prefix}-qa-files`} className="text-sm font-medium text-ink">
            QA evidence files <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <input
            ref={fileInputRef}
            id={`${prefix}-qa-files`}
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
            aria-invalid={Boolean(fieldErrors.qaFiles)}
            className="block w-full cursor-pointer rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink-muted file:mr-3 file:rounded-md file:border-0 file:bg-panel-strong file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
            onChange={(event) => setQaFiles(Array.from(event.target.files ?? []))}
          />
          <p className="text-xs text-ink-subtle">
            PNG, JPEG, WebP, or PDF; up to 10 MB per file.
          </p>
          {fieldErrors.qaFiles ? (
            <p role="alert" className="text-xs text-danger">
              {fieldErrors.qaFiles}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void saveRepair()}
          >
            {pendingAction === 'repair' ? 'Saving repair notes…' : 'Save repair notes'}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void submitQa()}
          >
            {pendingAction === 'qa' ? 'Submitting for QA…' : 'Submit for QA'}
          </Button>
        </div>
      </div>
    </section>
  );
}
