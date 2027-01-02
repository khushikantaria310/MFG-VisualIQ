import { useId, useState, type FormEvent } from 'react';

import {
  createWorkOrder,
  maintenanceErrorMessage,
  updateWorkOrder,
  useMaintenanceAssets,
  useMaintenanceParts,
  type DraftPayload,
  type WorkOrder,
} from '@/api/maintenance';
import { RequestState } from '@/components/assets/RequestState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-line bg-canvas-raised px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50';

const TEXTAREA_CLASS =
  'flex w-full rounded-lg border border-line bg-canvas-raised px-3 py-2 text-sm text-ink placeholder:text-ink-subtle transition-colors focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

type FieldName = 'asset' | 'title' | 'description' | 'safety' | 'missing' | 'comments';

type FieldErrors = Partial<Record<FieldName, string>>;

export interface DraftFormProps {
  mode: 'create' | 'edit';
  order?: WorkOrder;
  initialAssetId?: number | null;
  initialComponentId?: string | null;
  onSaved: (order: WorkOrder) => void;
  onCancel?: () => void;
}

function splitMissingInfo(value: string) {
  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function DraftForm({
  mode,
  order,
  initialAssetId = null,
  initialComponentId = null,
  onSaved,
  onCancel,
}: DraftFormProps) {
  const prefix = useId();
  const assets = useMaintenanceAssets();
  const [assetId, setAssetId] = useState(
    order
      ? String(order.asset_id)
      : initialAssetId
        ? String(initialAssetId)
        : '',
  );
  const [partChoice, setPartChoice] = useState(
    order?.type_part_id
      ? String(order.type_part_id)
      : initialComponentId
        ? `initial:${initialComponentId}`
        : '',
  );
  const [title, setTitle] = useState(order?.title ?? '');
  const [description, setDescription] = useState(order?.description ?? '');
  const [safetyNotes, setSafetyNotes] = useState(order?.safety_notes ?? '');
  const [missingInfo, setMissingInfo] = useState(
    order?.missing_info?.join('\n') ?? '',
  );
  const [comments, setComments] = useState(order?.comments ?? '');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const parts = useMaintenanceParts(assetId ? Number(assetId) : null);
  const editingLockedAsset =
    mode === 'edit' && Boolean(order && order.evidence_urls.length > 0);
  const requestedComponent = partChoice.startsWith('initial:')
    ? partChoice.slice('initial:'.length)
    : null;
  const matchedInitialPart = requestedComponent
    ? parts.data?.items.find(
        (part) => part.component_id === requestedComponent,
      )
    : undefined;
  const partId = requestedComponent
    ? matchedInitialPart
      ? String(matchedInitialPart.id)
      : ''
    : partChoice;

  function fieldId(name: FieldName) {
    return `${prefix}-${name}`;
  }

  function fieldErrorId(name: FieldName) {
    return `${fieldId(name)}-error`;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: FieldErrors = {};
    const cleanTitle = title.trim().replace(/\s+/g, ' ');
    const cleanDescription = description.trim();
    const cleanSafety = safetyNotes.trim();
    const cleanComments = comments.trim();
    const missing = splitMissingInfo(missingInfo);

    if (!assetId) {
      errors.asset = 'Choose an asset for this work order.';
    }
    if (!cleanTitle) {
      errors.title = 'Enter a work-order title.';
    } else if (cleanTitle.length > 240) {
      errors.title = 'Keep the title to 240 characters or fewer.';
    }
    if (cleanDescription.length > 4000) {
      errors.description = 'Description must be 4000 characters or fewer.';
    }
    if (cleanSafety.length > 4000) {
      errors.safety = 'Safety notes must be 4000 characters or fewer.';
    }
    if (cleanComments.length > 4000) {
      errors.comments = 'Comments must be 4000 characters or fewer.';
    }
    if (missing.length > 50) {
      errors.missing = 'List at most 50 missing-information items.';
    } else if (missing.some((item) => item.length > 4000)) {
      errors.missing = 'Keep each missing-information item to 4000 characters or fewer.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const payload: DraftPayload = {
      asset_id: Number(assetId),
      type_part_id: partId ? Number(partId) : null,
      title: cleanTitle,
      description: cleanDescription || null,
      safety_notes: cleanSafety || null,
      missing_info: missing.length > 0 ? missing : null,
      comments: cleanComments || null,
    };

    setPending(true);
    setSubmitError(null);
    try {
      const saved =
        mode === 'edit' && order
          ? await updateWorkOrder(order.id, payload)
          : await createWorkOrder(payload);
      if (mode === 'create') {
        setAssetId('');
        setPartChoice('');
        setTitle('');
        setDescription('');
        setSafetyNotes('');
        setMissingInfo('');
        setComments('');
        setFieldErrors({});
      }
      onSaved(saved);
    } catch (error) {
      setSubmitError(maintenanceErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!assets.data && !assets.error) {
    return (
      <div role="status" className="text-sm text-ink-muted">
        Loading assets for draft selection…
      </div>
    );
  }

  if (!assets.data) {
    return <RequestState error={assets.error} retry={assets.retry} />;
  }

  if (assets.data.items.length === 0) {
    return (
      <p role="status" className="text-sm text-ink-muted">
        No assets are available in your scope. Ask an administrator to seed an asset
        before creating a work-order draft.
      </p>
    );
  }

  const partsLoading = Boolean(assetId) && !parts.data && !parts.error;

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-1.5">
        <label htmlFor={fieldId('asset')} className="text-sm font-medium text-ink">
          Asset
        </label>
        <select
          id={fieldId('asset')}
          className={SELECT_CLASS}
          value={assetId}
          disabled={editingLockedAsset}
          aria-invalid={Boolean(fieldErrors.asset)}
          aria-describedby={
            fieldErrors.asset
              ? fieldErrorId('asset')
              : editingLockedAsset
                ? `${fieldId('asset')}-hint`
                : undefined
          }
          onChange={(event) => {
            setAssetId(event.target.value);
            setPartChoice('');
            setFieldErrors((current) => ({ ...current, asset: undefined }));
          }}
        >
          <option value="">Select an asset…</option>
          {assets.data.items.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.name} ({asset.tag})
            </option>
          ))}
        </select>
        {editingLockedAsset ? (
          <p id={`${fieldId('asset')}-hint`} className="text-xs text-ink-subtle">
            Asset cannot be changed while evidence is linked to this draft.
          </p>
        ) : null}
        {fieldErrors.asset ? (
          <p id={fieldErrorId('asset')} role="alert" className="text-xs text-danger">
            {fieldErrors.asset}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={fieldId('title')} className="text-sm font-medium text-ink">
          Title
        </label>
        <Input
          id={fieldId('title')}
          value={title}
          maxLength={240}
          placeholder="e.g. Inspect coupling alignment"
          aria-invalid={Boolean(fieldErrors.title)}
          aria-describedby={fieldErrors.title ? fieldErrorId('title') : undefined}
          onChange={(event) => setTitle(event.target.value)}
        />
        {fieldErrors.title ? (
          <p id={fieldErrorId('title')} role="alert" className="text-xs text-danger">
            {fieldErrors.title}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={fieldId('description')} className="text-sm font-medium text-ink">
          Description <span className="font-normal text-ink-subtle">(optional)</span>
        </label>
        <textarea
          id={fieldId('description')}
          className={`${TEXTAREA_CLASS} min-h-20 resize-y`}
          rows={3}
          maxLength={4000}
          value={description}
          placeholder="Observed condition, maintenance objective, or operating context"
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={
            fieldErrors.description ? fieldErrorId('description') : undefined
          }
          onChange={(event) => setDescription(event.target.value)}
        />
        {fieldErrors.description ? (
          <p
            id={fieldErrorId('description')}
            role="alert"
            className="text-xs text-danger"
          >
            {fieldErrors.description}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={fieldId('safety')} className="text-sm font-medium text-ink">
          Safety notes <span className="font-normal text-ink-subtle">(optional)</span>
        </label>
        <textarea
          id={fieldId('safety')}
          className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
          rows={2}
          maxLength={4000}
          value={safetyNotes}
          placeholder="Isolation, lockout/tagout, PPE, or permit requirements"
          aria-invalid={Boolean(fieldErrors.safety)}
          aria-describedby={fieldErrors.safety ? fieldErrorId('safety') : undefined}
          onChange={(event) => setSafetyNotes(event.target.value)}
        />
        {fieldErrors.safety ? (
          <p id={fieldErrorId('safety')} role="alert" className="text-xs text-danger">
            {fieldErrors.safety}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={fieldId('missing')} className="text-sm font-medium text-ink">
          Missing information{' '}
          <span className="font-normal text-ink-subtle">(one item per line)</span>
        </label>
        <textarea
          id={fieldId('missing')}
          className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
          rows={2}
          value={missingInfo}
          placeholder={'e.g. Confirm coupling part number\nCheck spare seal availability'}
          aria-invalid={Boolean(fieldErrors.missing)}
          aria-describedby={
            fieldErrors.missing ? fieldErrorId('missing') : `${fieldId('missing')}-hint`
          }
          onChange={(event) => setMissingInfo(event.target.value)}
        />
        <p id={`${fieldId('missing')}-hint`} className="text-xs text-ink-subtle">
          Each line becomes a separate missing-information item.
        </p>
        {fieldErrors.missing ? (
          <p id={fieldErrorId('missing')} role="alert" className="text-xs text-danger">
            {fieldErrors.missing}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={fieldId('comments')} className="text-sm font-medium text-ink">
          Comments <span className="font-normal text-ink-subtle">(optional)</span>
        </label>
        <textarea
          id={fieldId('comments')}
          className={`${TEXTAREA_CLASS} min-h-16 resize-y`}
          rows={2}
          maxLength={4000}
          value={comments}
          placeholder="Planner notes or context for reviewers"
          aria-invalid={Boolean(fieldErrors.comments)}
          aria-describedby={
            fieldErrors.comments ? fieldErrorId('comments') : undefined
          }
          onChange={(event) => setComments(event.target.value)}
        />
        {fieldErrors.comments ? (
          <p id={fieldErrorId('comments')} role="alert" className="text-xs text-danger">
            {fieldErrors.comments}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${prefix}-part`} className="text-sm font-medium text-ink">
          Component <span className="font-normal text-ink-subtle">(optional)</span>
        </label>
        <select
          id={`${prefix}-part`}
          className={SELECT_CLASS}
          value={partId}
          disabled={!assetId || !parts.data}
          onChange={(event) => setPartChoice(event.target.value)}
        >
          <option value="">
            {partsLoading ? 'Loading components…' : 'Entire asset / no component'}
          </option>
          {(parts.data?.items ?? []).map((part) => (
            <option key={part.id} value={part.id}>
              {part.label} ({part.component_id})
            </option>
          ))}
        </select>
        {parts.error ? (
          <p role="alert" className="text-xs text-danger">
            Could not load components for the selected asset.
          </p>
        ) : null}
      </div>

      {submitError ? (
        <p role="alert" className="text-sm text-danger">
          {submitError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending
            ? mode === 'edit'
              ? 'Saving draft changes…'
              : 'Creating draft…'
            : mode === 'edit'
              ? 'Save draft changes'
              : 'Create draft'}
        </Button>
        {mode === 'edit' && onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel edit
          </Button>
        ) : null}
        <span className="text-xs text-ink-subtle">
          Local demo drafts only. No external CMMS write or machine control occurs.
        </span>
      </div>
    </form>
  );
}
