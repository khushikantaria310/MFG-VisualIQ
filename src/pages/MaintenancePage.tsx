import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CheckCircle2,
  Clock3,
  FileText,
  History,
  Paperclip,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

import {
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_TIER_LABELS,
  canClaimTechnicianWork,
  canManageDraft,
  canUploadEvidence,
  isAuthorRole,
  maintenanceErrorMessage,
  needsApproval,
  submitWorkOrder,
  useMaintenanceParts,
  useWorkOrder,
  useWorkOrderHistory,
  useWorkOrders,
  type CurrentUser,
  type WorkOrder,
  type WorkOrderStatus,
} from '@/api/maintenance';
import { useCurrentUser } from '@/api/knowledge';
import { useLiveEventsOptional } from '@/app/liveEventsContext';
import { MachineViewer } from '@/components/MachineViewer';
import { RequestState } from '@/components/assets/RequestState';
import { ApprovalPanel } from '@/components/maintenance/ApprovalPanel';
import { DraftForm } from '@/components/maintenance/DraftForm';
import { EvidenceUploadForm } from '@/components/maintenance/EvidenceUploadForm';
import { HistoryTimeline } from '@/components/maintenance/HistoryTimeline';
import { TechnicianPanel } from '@/components/maintenance/TechnicianPanel';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

import { QueueNavigation } from '@/components/maintenance/QueueNavigation';
import { InspectionAlerts } from '@/components/maintenance/InspectionAlerts';
import { Pager } from '@/components/administration/Controls';

const queueStatus: Record<string, WorkOrderStatus> = {
  progress:'IN_PROGRESS', qa:'SUBMITTED_QA', hold:'ON_HOLD', pending:'PENDING_APPROVAL',
};

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-line bg-canvas-raised px-3 text-sm text-ink focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

const STATUS_VALUES: WorkOrderStatus[] = [
  'DRAFT',
  'PENDING_APPROVAL',
  'OPEN',
  'AUTO_APPROVED',
  'IN_PROGRESS',
  'ON_HOLD',
  'SUBMITTED_QA',
  'CLOSED',
  'DISMISSED',
];

function statusVariant(status: WorkOrderStatus) {
  if (status === 'CLOSED') return 'success' as const;
  if (status === 'DISMISSED') return 'outline' as const;
  if (status === 'ON_HOLD' || status === 'PENDING_APPROVAL') return 'demo' as const;
  if (status === 'DRAFT') return 'default' as const;
  return 'info' as const;
}

function formatTimestamp(value: string | null) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function evidenceName(url: string) {
  const part = url.split('/').pop() ?? url;
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function orderTitle(order: WorkOrder) {
  if (order.source === 'telemetry' && order.status !== 'PENDING_APPROVAL') {
    return order.title.replace(/^\[Approval Needed\]\s*/, '');
  }
  return order.title;
}

function guidanceFor(order: WorkOrder, user: CurrentUser) {
  const terminal = order.status === 'CLOSED' || order.status === 'DISMISSED';
  if (terminal) {
    return 'This work order is terminal; no further changes are allowed.';
  }
  if (user.role === 'admin') {
    return 'Admin access is read-only for work orders. Plant admins and technicians create drafts; approvers record decisions.';
  }
  if (user.role === 'plant_admin' && order.status !== 'DRAFT') {
    return 'Plant admins can edit and submit draft work orders. Technician and approver actions require their assigned roles.';
  }
  if (user.role === 'technician') {
    if (order.status === 'DRAFT') {
      return canManageDraft(order, user)
        ? null
        : 'Only the draft creator or a plant admin can edit, submit, or attach evidence to this draft.';
    }
    if (canClaimTechnicianWork(order, user)) return null;
    if (order.assigned_tech_id && order.assigned_tech_id !== user.id) {
      return 'Only the assigned technician can modify this work order.';
    }
    if (needsApproval(order)) {
      return 'Approver authorization is required before technician work can begin.';
    }
    if (order.status === 'SUBMITTED_QA') {
      return 'This work order is waiting for an approver QA close decision.';
    }
    if (order.status === 'PENDING_APPROVAL') {
      return 'This work order is waiting for an approver decision.';
    }
  }
  return null;
}

function OrderMeta({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <dt className="text-[11px] font-semibold tracking-wide text-ink-subtle uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-ink-muted">{value || 'Not recorded'}</dd>
    </div>
  );
}

function DetailBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <div className="mt-1.5 text-sm text-ink-muted">{children}</div>
    </div>
  );
}

function positiveIntParam(value: string | null) {
  return value && /^[1-9]\d*$/.test(value) ? Number(value) : null;
}

function WorkOrderAssetViewer({ order }: { order: WorkOrder }) {
  const parts = useMaintenanceParts(order.asset_id);
  const [selected, setSelected] = useState<string | null>(order.component_id);

  const partLabels = Object.fromEntries(
    (parts.data?.items ?? []).map((part) => [part.component_id, part.label]),
  );
  const selectedLabel = selected
    ? (partLabels[selected] ?? selected)
    : 'Entire asset';
  const copilotHref = `/copilot?asset=${order.asset_id}${
    selected ? `&component=${encodeURIComponent(selected)}` : ''
  }`;

  return (
    <section
      aria-label="Work-order asset viewer"
      className="space-y-3 border-t border-line pt-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">Asset context</h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            Embedded illustrative demo geometry for {order.asset_name} (
            {order.asset_tag}). Select a part to keep the maintenance and
            Copilot context aligned.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs font-medium">
          <Link
            to={`/assets/${order.asset_id}`}
            className="text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Open asset workspace
          </Link>
          {selected && <Link className="text-accent" to={'/assets/'+order.asset_id+'?component='+encodeURIComponent(selected)}>Open selected component</Link>}
          <Link
            to={copilotHref}
            className="text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Ask Copilot about this asset
          </Link>
        </div>
      </div>

      {parts.error ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
          <span>Component labels unavailable for this asset.</span>
          <button
            type="button"
            onClick={parts.retry}
            className="font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Retry components
          </button>
        </div>
      ) : null}

      <MachineViewer
        modelKey={order.model_key}
        partLabels={partLabels}
        selected={selected}
        onSelect={setSelected}
        height="clamp(220px, 34vh, 340px)"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span>
          Selected component:{' '}
          <span className="font-medium text-ink">{selectedLabel}</span>
        </span>
        {parts.data ? (
          <span>
            {parts.data.items.length} scoped component
            {parts.data.items.length === 1 ? '' : 's'} available
          </span>
        ) : !parts.error ? (
          <span role="status">Loading component labels…</span>
        ) : null}
      </div>
      <p className="text-xs text-ink-subtle">
        Viewer selection is local UI context only; it does not edit the work
        order or control equipment.
      </p>
    </section>
  );
}

export default function MaintenancePage() {
  const currentUser = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const queue = params.get('queue') || '';
  const page = positiveIntParam(params.get('page')) ?? 1;
  const fixedStatus = Object.hasOwn(queueStatus, queue) ? queueStatus[queue] : undefined;
  const requestedStatus = fixedStatus || params.get('status');
  const statusFilter = STATUS_VALUES.includes(
    requestedStatus as WorkOrderStatus,
  )
    ? (requestedStatus as WorkOrderStatus)
    : '';
  const initialAssetId = positiveIntParam(params.get('asset'));
  const initialComponentId = params.get('component')?.trim() || null;
  const [editOpen, setEditOpen] = useState(false);
  const [notice, setNotice] = useState<{
    kind: 'status' | 'alert';
    message: string;
  } | null>(null);
  const [submitPending, setSubmitPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const orders = useWorkOrders(statusFilter, queue, page);
  const items = orders.data?.items ?? [];
  const selectedId = positiveIntParam(params.get('order'));
  const activeId = queue==='alerts' ? null : selectedId ?? items[0]?.id ?? null;

  const detail = useWorkOrder(activeId);
  const history = useWorkOrderHistory(activeId);
  const user = currentUser.data;
  const live = useLiveEventsOptional();
  const liveRevision = live?.revision ?? 0;
  const lastLiveRevision = useRef(0);
  const ordersRetry = orders.refresh;
  const detailRetry = detail.refresh;
  const historyRetry = history.refresh;

  useEffect(() => {
    if (liveRevision === 0 || lastLiveRevision.current === liveRevision) return;
    lastLiveRevision.current = liveRevision;
    if (live?.latest?.type === 'telemetry_point') return;
    ordersRetry();
    if (activeId !== null) {
      detailRetry();
      historyRetry();
    }
  }, [activeId, detailRetry, historyRetry, liveRevision, ordersRetry, live?.latest]);

  function syncParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  }

  function retryInitial() {
    currentUser.retry();
    orders.retry();
  }

  function refreshAll() {
    setEditOpen(false);
    setSubmitError(null);
    orders.retry();
    if (activeId !== null) {
      detail.retry();
      history.retry();
    }
  }

  function selectOrder(id: number) {
    syncParams({ order: String(id) });
    setEditOpen(false);
    setSubmitError(null);
    setNotice(null);
  }

  function handleFilterChange(next: WorkOrderStatus | '') {
    syncParams({ order: null, status: next || null, page:null, ...(fixedStatus ? {queue:null} : {}) });
    setEditOpen(false);
    setSubmitError(null);
    setNotice(null);
  }

  function handleConflict(message:string) {
    setNotice({kind:'alert', message});
    orders.refresh();
    detail.refresh();
    history.refresh();
  }

  function handleCreated(created: WorkOrder) {
    syncParams({ order: String(created.id), queue:null, page:null, status:null });
    setEditOpen(false);
    setNotice({
      kind: 'status',
      message: `Draft work order #${created.id} created.`,
    });
    orders.retry();
  }

  function handleUpdated(updated: WorkOrder, message: string) {
    syncParams({ order: String(updated.id) });
    setEditOpen(false);
    setSubmitError(null);
    setNotice({ kind: 'status', message });
    orders.retry();
    detail.retry();
    history.retry();
  }

  async function handleSubmitForApproval(order: WorkOrder) {
    setSubmitPending(true);
    setSubmitError(null);
    try {
      const updated = await submitWorkOrder(order.id);
      handleUpdated(updated, `Work order #${order.id} submitted for approval.`);
    } catch (error) {
      setSubmitError(maintenanceErrorMessage(error));
    } finally {
      setSubmitPending(false);
    }
  }

  const header = (
    <PageHeader
      eyebrow="Maintenance"
      title="Maintenance Center"
      description="Create local demo work-order drafts, attach evidence, and run the plant-scoped draft-to-approval maintenance workflow."
      actions={
        <>
          <Badge variant="demo">Local demo workflow</Badge>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={refreshAll}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh work orders
          </Button>
        </>
      }
    />
  );

  const honestyNote = (
    <p
      role="note"
      className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-xs text-warning"
    >
      <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        Demo data — not live plant telemetry. Work-order drafts, evidence, approvals,
        and history are local demo records only. No external CMMS write or machine
        control occurs.
      </span>
    </p>
  );

  if (!user) {
    return (
      <div className="space-y-6">
        {header}
        {honestyNote}
        <RequestState error={currentUser.error} retry={retryInitial} />
      </div>
    );
  }

  const tabs = <QueueNavigation role={user.role} active={queue}/>;
  if (queue==='alerts') return <div className="space-y-5">
    <PageHeader eyebrow="Maintenance" title="Maintenance Center"/>{tabs}<InspectionAlerts/>
  </div>;
  if ((['progress','available','assigned'].includes(queue) && user.role!=='technician') ||
      (queue==='pending' && user.role!=='approver') ||
      (['qa','hold','history'].includes(queue) && !['technician','approver'].includes(user.role))) {
    return <div className="space-y-4">{tabs}<p role="alert">This queue is unavailable for your role.</p></div>;
  }
  const author = isAuthorRole(user);
  const selectedOrder = detail.data;
  const orderQueryError = orders.error;

  return (
    <div className="min-w-0 space-y-5 wrap-anywhere">
      {header}
      {tabs}
      {honestyNote}

      {notice ? (
        <p
          role={notice.kind}
          className={
            notice.kind === 'alert'
              ? 'rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger'
              : 'rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success'
          }
        >
          {notice.message}
        </p>
      ) : null}

      {queue && author ? <Link to="/maintenance" className="inline-flex text-sm text-accent">Create work-order draft</Link> : author ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="size-4 text-accent" aria-hidden="true" />
              Create work-order draft
            </CardTitle>
            <CardDescription>
              Drafts start in DRAFT and stay local until submitted for approval. Add
              safety notes and missing information so reviewers have the full story.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DraftForm
              key={`${initialAssetId ?? 'none'}-${initialComponentId ?? ''}`}
              mode="create"
              initialAssetId={initialAssetId}
              initialComponentId={initialComponentId}
              onSaved={handleCreated}
            />
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-ink-muted">
          Draft creation is available to Plant Admin and Technician roles. Your{' '}
          <span className="font-medium text-ink">{user.role.replace('_', ' ')}</span>{' '}
          role can review work orders and use the actions available for its stage.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div>
                <CardTitle>Work-order queue</CardTitle>
                <CardDescription>
                  {orders.data
                    ? `${orders.data.total} work order${orders.data.total === 1 ? '' : 's'} in scope`
                    : 'Scoped work-order records'}
                </CardDescription>
              </div>
              <Badge variant="outline">{user.role.replace('_', ' ')}</Badge>
            </div>
            <label htmlFor="work-order-status-filter" className="mt-2 text-xs font-medium text-ink-muted">
              Filter by status
            </label>
            <select
              id="work-order-status-filter"
              className={SELECT_CLASS}
              value={statusFilter}
              onChange={(event) =>
                handleFilterChange(event.target.value as WorkOrderStatus | '')
              }
            >
              <option value="">All statuses</option>
              {STATUS_VALUES.filter(status =>
                queue==='history' ? ['CLOSED','DISMISSED'].includes(status) :
                queue==='assigned' || queue==='available' ? ['OPEN','AUTO_APPROVED','IN_PROGRESS','ON_HOLD',...(queue==='assigned'?['SUBMITTED_QA']:[])].includes(status) : true
              ).map((status) => (
                <option key={status} value={status}>
                  {WORK_ORDER_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </CardHeader>
          <CardContent className="space-y-3">
            {orders.data && (orders.data.total>orders.data.page_size || page>1) &&
              <Pager data={orders.data} change={value=>syncParams({page:String(value),order:null})}/>}
            {!orders.data && !orderQueryError ? (
              <RequestState retry={refreshAll} />
            ) : !orders.data ? (
              <RequestState error={orderQueryError} retry={refreshAll} />
            ) : items.length === 0 ? (
              <div className="space-y-3">
                <p role="status" className="text-sm text-ink-muted">
                  {queue ? 'No work orders match this queue.' : statusFilter
                    ? 'No work orders match this status filter.'
                    : author
                      ? 'No work orders yet. Create a local demo draft to begin the maintenance workflow.'
                      : 'No work orders are visible in your scope.'}
                </p>
                {statusFilter ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleFilterChange('')}
                  >
                    Clear filter
                  </Button>
                ) : null}
              </div>
            ) : (
              <ul aria-label="Work orders" className="space-y-2">
                {items.map((order) => {
                  const active = order.id === activeId;
                  return (
                    <li key={order.id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => selectOrder(order.id)}
                        className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                          active
                            ? 'border-accent/60 bg-accent/10'
                            : 'border-line bg-canvas-raised/60 hover:border-line-strong hover:bg-panel-strong/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <span className="text-sm font-medium text-ink">
                            {orderTitle(order)}
                          </span>
                          <Badge variant={statusVariant(order.status)}>
                            {WORK_ORDER_STATUS_LABELS[order.status]}
                          </Badge>
                        </div>
                        <p className="mt-1.5 text-xs text-ink-muted">
                          #{order.id} · {order.asset_name} ({order.asset_tag})
                        </p>
                        <p className="mt-1 text-xs text-ink-subtle">
                          {order.source === 'manual' ? 'Manual draft' : WORK_ORDER_TIER_LABELS[order.tier]+' · Telemetry source'}
                          {order.sla_deadline && ' · Due '+formatTimestamp(order.sla_deadline)}
                          {order.status==='PENDING_APPROVAL' && order.auto_approve_at && ' · Auto-approval '+formatTimestamp(order.auto_approve_at)}
                        </p>
                        {order.part_label ? (
                          <p className="mt-1 text-xs text-ink-subtle">
                            Component: {order.part_label}
                          </p>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          {activeId === null ? (
            <CardContent className="pt-5 sm:pt-6">
              <p role="status" className="text-sm text-ink-muted">
                Select a work order from the queue to view details, actions, evidence,
                and history.
              </p>
            </CardContent>
          ) : !selectedOrder && !detail.error ? (
            <CardContent className="pt-5 sm:pt-6">
              <div role="status" className="text-sm text-ink-muted">
                Loading work order details…
              </div>
            </CardContent>
          ) : !selectedOrder ? (
            <CardContent className="pt-5 sm:pt-6">
              <RequestState error={detail.error} retry={detail.retry} />
            </CardContent>
          ) : (
            <>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold tracking-[0.16em] text-accent uppercase">
                      Work order #{selectedOrder.id}
                    </p>
                    <CardTitle className="mt-1">{orderTitle(selectedOrder)}</CardTitle>
                    <CardDescription className="mt-1">
                      {selectedOrder.asset_name} ({selectedOrder.asset_tag}) ·{' '}
                      {selectedOrder.plant_name}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusVariant(selectedOrder.status)}>
                      {WORK_ORDER_STATUS_LABELS[selectedOrder.status]}
                    </Badge>
                    <Badge variant="outline">
                      {selectedOrder.source==='manual'?'Manual':WORK_ORDER_TIER_LABELS[selectedOrder.tier]}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                {editOpen && canManageDraft(selectedOrder, user) ? (
                  <div
                    role="region"
                    aria-label="Edit draft form"
                    className="rounded-lg border border-accent/30 bg-accent/5 p-4"
                  >
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
                      <FileText className="size-4 text-accent" aria-hidden="true" />
                      Edit draft
                    </h3>
                    <DraftForm
                      key={`${selectedOrder.id}-${selectedOrder.updated_at}`}
                      mode="edit"
                      order={selectedOrder}
                      onSaved={(updated) =>
                        handleUpdated(
                          updated,
                          `Draft work order #${updated.id} updated.`,
                        )
                      }
                      onCancel={() => setEditOpen(false)}
                    />
                  </div>
                ) : null}

                {canManageDraft(selectedOrder, user) && !editOpen ? (
                  <div className="space-y-3 border-t border-line pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setEditOpen(true)}
                      >
                        Edit draft
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitPending}
                        onClick={() => void handleSubmitForApproval(selectedOrder)}
                      >
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        {submitPending
                          ? 'Submitting for approval…'
                          : 'Submit for approval'}
                      </Button>
                    </div>
                    {submitError ? (
                      <p role="alert" className="text-sm text-danger">
                        {submitError}
                      </p>
                    ) : null}
                    <p className="text-xs text-ink-subtle">
                      Submitting moves this local draft to PENDING_APPROVAL. An
                      approver can then approve, reject, or place it on hold.
                    </p>
                  </div>
                ) : null}

                {guidanceFor(selectedOrder, user) ? (
                  <p className="rounded-lg border border-line bg-canvas-raised/60 px-3 py-2 text-xs text-ink-muted">
                    {guidanceFor(selectedOrder, user)}
                  </p>
                ) : null}

                <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                  <OrderMeta
                    label="Component"
                    value={
                      selectedOrder.part_label
                        ? `${selectedOrder.part_label} (${selectedOrder.component_id ?? 'component'})`
                        : 'Entire asset'
                    }
                  />
                  <OrderMeta
                    label="Source"
                    value={selectedOrder.source === 'manual' ? 'Manual draft' : 'Telemetry source'}
                  />
                  <OrderMeta
                    label="Created"
                    value={formatTimestamp(selectedOrder.created_at)}
                  />
                  <OrderMeta
                    label="Updated"
                    value={formatTimestamp(selectedOrder.updated_at)}
                  />
                  <OrderMeta
                    label="Assigned technician"
                    value={selectedOrder.assigned_tech_name}
                  />
                  <OrderMeta
                    label="Approved by"
                    value={selectedOrder.approved_by_name}
                  />
                  {selectedOrder.sla_deadline ? (
                    <OrderMeta
                      label="SLA deadline"
                      value={formatTimestamp(selectedOrder.sla_deadline)}
                    />
                  ) : null}
                  {selectedOrder.auto_approve_at && selectedOrder.status==='PENDING_APPROVAL' ? (
                    <OrderMeta
                      label="Auto-approval time"
                      value={formatTimestamp(selectedOrder.auto_approve_at)}
                    />
                  ) : null}
                  {selectedOrder.closed_at ? (
                    <OrderMeta
                      label="Closed"
                      value={formatTimestamp(selectedOrder.closed_at)}
                    />
                  ) : null}
                </div>

                <WorkOrderAssetViewer key={'viewer-'+selectedOrder.id} order={selectedOrder} />

                <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
                  {selectedOrder.description ? (
                    <DetailBlock title="Description">
                      <p className="whitespace-pre-wrap">{selectedOrder.description}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.safety_notes ? (
                    <DetailBlock title="Safety notes">
                      <p className="whitespace-pre-wrap">{selectedOrder.safety_notes}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.missing_info && selectedOrder.missing_info.length > 0 ? (
                    <DetailBlock title="Missing information">
                      <ul className="list-disc space-y-1 pl-5">
                        {selectedOrder.missing_info.map((item, index) => (
                          <li key={`${item}-${index}`}>{item}</li>
                        ))}
                      </ul>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.comments ? (
                    <DetailBlock title="Comments">
                      <p className="whitespace-pre-wrap">{selectedOrder.comments}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.rejection_reason ? (
                    <DetailBlock title="Rejection reason">
                      <p className="whitespace-pre-wrap">{selectedOrder.rejection_reason}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.hold_reason ? (
                    <DetailBlock title="Hold reason">
                      <p className="whitespace-pre-wrap">{selectedOrder.hold_reason}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.repair_notes ? (
                    <DetailBlock title="Repair notes">
                      <p className="whitespace-pre-wrap">{selectedOrder.repair_notes}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.qa_notes ? (
                    <DetailBlock title="QA notes">
                      <p className="whitespace-pre-wrap">{selectedOrder.qa_notes}</p>
                    </DetailBlock>
                  ) : null}
                  {selectedOrder.ai_summary ? (
                    <DetailBlock title="Copilot draft summary (local demo)">
                      <p className="whitespace-pre-wrap">{selectedOrder.ai_summary}</p>
                    </DetailBlock>
                  ) : null}
                </div>

                <section
                  aria-label="Evidence references"
                  className="space-y-3 border-t border-line pt-4"
                >
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <Paperclip className="size-4 text-accent" aria-hidden="true" />
                      Evidence references
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Linked local demo evidence files for this work order.
                    </p>
                  </div>
                  {selectedOrder.evidence_urls.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      No evidence files are attached yet.
                    </p>
                  ) : (
                    <ul className="space-y-1.5" aria-label="Attached evidence files">
                      {selectedOrder.evidence_urls.map((url, index) => (
                        <li key={`${url}-${index}`}>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sm text-accent underline-offset-2 hover:underline"
                          >
                            {evidenceName(url)}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canUploadEvidence(selectedOrder, user) ? (
                    <div className="max-w-xl rounded-lg border border-line bg-canvas-raised/50 p-3">
                      <EvidenceUploadForm
                        key={selectedOrder.id}
                        order={selectedOrder}
                        onUploaded={(updated, message) =>
                          handleUpdated(updated, message)
                        }
                      />
                    </div>
                  ) : null}
                </section>

                {user.role === 'approver' ? (
                  <ApprovalPanel
                    key={'approval-'+selectedOrder.id}
                    order={selectedOrder}
                    user={user}
                    onConflict={handleConflict}
                    onUpdated={handleUpdated}
                  />
                ) : null}

                {user.role === 'technician' ? (
                  <TechnicianPanel
                    key={'technician-'+selectedOrder.id}
                    order={selectedOrder}
                    user={user}
                    onConflict={handleConflict}
                    onUpdated={handleUpdated}
                  />
                ) : null}

                <section
                  aria-label="Work-order history"
                  className="space-y-3 border-t border-line pt-4"
                >
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <History className="size-4 text-accent" aria-hidden="true" />
                      History
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
                      <Clock3 className="size-3.5" aria-hidden="true" />
                      Audit trail for this local demo work order.
                    </p>
                  </div>
                  <HistoryTimeline
                    entries={history.data}
                    error={history.error}
                    onRetry={history.retry}
                  />
                </section>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
