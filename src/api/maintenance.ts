import { ApiError, request, useResource } from '@/api/assets';
import type { CurrentUser } from '@/api/knowledge';

export type WorkOrderStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'OPEN'
  | 'AUTO_APPROVED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'SUBMITTED_QA'
  | 'CLOSED'
  | 'DISMISSED';

export type WorkOrderTier =
  | 'EMERGENCY_4H'
  | 'WARNING_24H_AUTO'
  | 'INSPECTION_ALERT';

export interface WorkOrder {
  id: number;
  org_id: number;
  plant_id: number;
  plant_name: string;
  asset_id: number;
  asset_name: string;
  asset_tag: string;
  model_key: string;
  asset_type_name: string;
  type_part_id: number | null;
  part_label: string | null;
  component_id: string | null;
  rule_id: number | null;
  alert_id: number | null;
  tier: WorkOrderTier;
  status: WorkOrderStatus;
  source: 'manual' | 'telemetry';
  created_by: number | null;
  title: string;
  description: string | null;
  sla_deadline: string | null;
  auto_approve_at: string | null;
  assigned_tech_id: number | null;
  assigned_tech_name: string | null;
  approved_by: number | null;
  approved_by_name: string | null;
  approved_at: string | null;
  closed_at: string | null;
  closed_by: number | null;
  hold_reason: string | null;
  evidence_urls: string[];
  repair_notes: string | null;
  safety_notes: string | null;
  missing_info: string[] | null;
  comments: string | null;
  rejection_reason: string | null;
  qa_notes: string | null;
  ai_summary: string | null;
  ai_compliance_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderPage {
  items: WorkOrder[];
  total: number;
  page: number;
  page_size: number;
}

export interface WorkOrderHistoryEntry {
  id: number;
  user_id: number | null;
  action: string;
  created_at: string;
  summary: string;
  details_json: Record<string, unknown> | null;
}

export interface MaintenanceAsset {
  id: number;
  name: string;
  tag: string;
  plant_id: number;
  plant_name: string;
  asset_type_id: number;
  asset_type_name: string;
}

export interface MaintenancePart {
  id: number;
  component_id: string;
  parent_component_id: string | null;
  label: string;
}

export interface DraftPayload {
  asset_id: number;
  type_part_id?: number | null;
  title: string;
  description?: string | null;
  safety_notes?: string | null;
  missing_info?: string[] | null;
  comments?: string | null;
}

export interface ApprovalPayload {
  comments?: string;
}

export interface RejectionPayload {
  reason: string;
  comments?: string;
}

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending approval',
  OPEN: 'Open',
  AUTO_APPROVED: 'Auto-approved',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  SUBMITTED_QA: 'Submitted for QA',
  CLOSED: 'Closed',
  DISMISSED: 'Dismissed',
};

export const WORK_ORDER_TIER_LABELS: Record<WorkOrderTier, string> = {
  EMERGENCY_4H: 'Emergency',
  WARNING_24H_AUTO: 'Warning',
  INSPECTION_ALERT: 'Inspection alert',
};

export function isAuthorRole(user: CurrentUser | undefined) {
  return user?.role === 'plant_admin' || user?.role === 'technician';
}

export function canManageDraft(order: WorkOrder, user: CurrentUser | undefined) {
  if (!user || order.status !== 'DRAFT') return false;
  if (user.role === 'plant_admin') return true;
  return user.role === 'technician' && order.created_by === user.id;
}

export function needsApproval(order: WorkOrder) {
  return (
    (order.source === 'manual' || order.tier === 'WARNING_24H_AUTO') &&
    !order.approved_at
  );
}

export function canClaimTechnicianWork(order: WorkOrder, user: CurrentUser | undefined) {
  if (!user || user.role !== 'technician' || needsApproval(order)) return false;
  if (!['OPEN', 'AUTO_APPROVED', 'IN_PROGRESS', 'ON_HOLD'].includes(order.status)) {
    return false;
  }
  return order.assigned_tech_id === null || order.assigned_tech_id === user.id;
}

export function canUploadEvidence(order: WorkOrder, user: CurrentUser | undefined) {
  if (canManageDraft(order, user)) return true;
  return canClaimTechnicianWork(order, user);
}

export function canApprove(order: WorkOrder, user: CurrentUser | undefined) {
  return (
    user?.role === 'approver' &&
    (order.status === 'PENDING_APPROVAL' || order.status === 'ON_HOLD')
  );
}

export function canReject(order: WorkOrder, user: CurrentUser | undefined) {
  return (
    user?.role === 'approver' &&
    !['CLOSED', 'DISMISSED'].includes(order.status)
  );
}

export function canHold(order: WorkOrder, user: CurrentUser | undefined) {
  return (
    user?.role === 'approver' &&
    order.status !== 'ON_HOLD' &&
    !['CLOSED', 'DISMISSED'].includes(order.status)
  );
}

export function canCloseAfterQa(order: WorkOrder, user: CurrentUser | undefined) {
  return user?.role === 'approver' && order.status === 'SUBMITTED_QA';
}

export function useWorkOrders(status: WorkOrderStatus | '', queue = '', page = 1) {
  const params = new URLSearchParams({ page_size: queue ? '10' : '100' });
  if (page > 1) params.set('page',String(page));
  if (['assigned','available','history'].includes(queue)) params.set('queue',queue);
  if (status) params.set('status', status);
  return useResource<WorkOrderPage>(`work-orders?${params.toString()}`);
}

export function useWorkOrder(id: number | null) {
  return useResource<WorkOrder>(id ? `work-orders/${id}` : null);
}

export function useWorkOrderHistory(id: number | null) {
  return useResource<WorkOrderHistoryEntry[]>(
    id ? `work-orders/${id}/history` : null,
  );
}

export function useMaintenanceAssets() {
  return useResource<{
    items: MaintenanceAsset[];
    total: number;
    page: number;
    page_size: number;
  }>('assets?page_size=100');
}

export function useMaintenanceParts(assetId: number | null) {
  return useResource<{ items: MaintenancePart[] }>(
    assetId ? `assets/${assetId}/components` : null,
  );
}

function jsonRequest<T>(path: string, method: string, body?: unknown, expected?: WorkOrderStatus) {
  return request<T>(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json', ...(expected ? {'Expected-Status':expected}:{}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function createWorkOrder(payload: DraftPayload) {
  return jsonRequest<WorkOrder>('work-orders', 'POST', payload);
}

export function updateWorkOrder(id: number, payload: DraftPayload) {
  return jsonRequest<WorkOrder>(`work-orders/${id}`, 'PATCH', payload);
}

export function submitWorkOrder(id: number) {
  return jsonRequest<WorkOrder>(`work-orders/${id}/submit`, 'POST');
}

export function uploadWorkOrderEvidence(id: number, form: FormData) {
  return request<WorkOrder>(`work-orders/${id}/evidence`, {
    method: 'POST',
    body: form,
  });
}

export function approveWorkOrder(id: number, payload: ApprovalPayload = {}, expected?:WorkOrderStatus) {
  return jsonRequest<WorkOrder>(`work-orders/${id}/approve`, 'POST', payload, expected);
}

export function rejectWorkOrder(id: number, payload: RejectionPayload, expected?:WorkOrderStatus) {
  return jsonRequest<WorkOrder>(`work-orders/${id}/reject`, 'POST', payload, expected);
}

export function holdWorkOrder(id: number, holdReason: string, expected?:WorkOrderStatus) {
  return jsonRequest<WorkOrder>(`approver/work-orders/${id}/hold`, 'POST', {
    hold_reason: holdReason,
  }, expected);
}

export function closeWorkOrderAfterQa(id: number, notes?: string, expected?:WorkOrderStatus) {
  return jsonRequest<WorkOrder>(`approver/work-orders/${id}/qa-close`, 'POST', {
    notes,
  }, expected);
}

export function startWorkOrder(id: number) {
  return jsonRequest<WorkOrder>(`technician/work-orders/${id}/start`, 'POST');
}

export function saveRepairNotes(id: number, repairNotes: string) {
  return jsonRequest<WorkOrder>(`technician/work-orders/${id}/repair`, 'PATCH', {
    repair_notes: repairNotes,
  });
}

export function submitWorkOrderQa(
  id: number,
  repairNotes: string,
  files: File[] = [],
) {
  const form = new FormData();
  form.append('repair_notes', repairNotes);
  files.forEach((file) => form.append('files', file));
  return request<WorkOrder>(`technician/work-orders/${id}/submit-qa`, {
    method: 'POST',
    body: form,
  });
}

export function maintenanceErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'This order has changed. Review the refreshed details before deciding.';
    if (error.status === 401) {
      return 'Sign in to manage maintenance work orders.';
    }
    if (error.status === 403) {
      if (error.code === 'forbidden_plant') {
        return 'This plant is outside your assigned scope.';
      }
      return 'You do not have permission to perform this work-order action.';
    }
    if (error.status === 400 && error.code === 'invalid_transition') {
      return 'This action is not allowed in the work order\'s current status.';
    }
    if (error.status === 404) {
      return 'The selected work order could not be found in your scope.';
    }
    if (error.status === 422) {
      if (error.code === 'file_too_large') {
        return 'Evidence exceeds the 10 MB limit.';
      }
      if (error.code === 'invalid_file_type') {
        return 'Evidence must be a valid PNG, JPEG, WebP, or PDF file.';
      }
      if (error.code === 'invalid_part') {
        return 'The selected component does not belong to this asset type.';
      }
      if (error.code === 'invalid_evidence') {
        return 'Evidence references are managed by uploading files directly to the work order.';
      }
      return 'Check the work-order details and try again.';
    }
    return error.message;
  }
  return 'Backend offline or unreachable.';
}

export type { CurrentUser };
