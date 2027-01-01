import type {
  CurrentUser,
  MaintenanceAsset,
  MaintenancePart,
  WorkOrder,
  WorkOrderHistoryEntry,
} from '@/api/maintenance';

export const approverUser: CurrentUser = {
  id: 4,
  org_id: 1,
  plant_id: 1,
  email: 'approver@example.com',
  full_name: 'Asha Approver',
  role: 'approver',
};

export const adminUser: CurrentUser = {
  id: 1,
  org_id: 1,
  plant_id: null,
  email: 'admin@example.com',
  full_name: 'Admin User',
  role: 'admin',
};

export function maintenanceAsset(
  overrides: Partial<MaintenanceAsset> = {},
): MaintenanceAsset {
  return {
    id: 3,
    name: 'Transfer Pump NIS-01',
    tag: 'NIS-01',
    plant_id: 1,
    plant_name: 'Main plant',
    asset_type_id: 2,
    asset_type_name: 'NIS(F)50-32-160 (0.55)',
    ...overrides,
  };
}

export function maintenancePart(
  overrides: Partial<MaintenancePart> = {},
): MaintenancePart {
  return {
    id: 12,
    component_id: 'adapterBracket',
    parent_component_id: 'basePlate',
    label: 'Lantern Adapter Bracket',
    ...overrides,
  };
}

export function maintenanceOrder(
  overrides: Partial<WorkOrder> = {},
): WorkOrder {
  return {
    id: 1,
    org_id: 1,
    plant_id: 1,
    plant_name: 'Main plant',
    asset_id: 3,
    asset_name: 'Transfer Pump NIS-01',
    asset_tag: 'NIS-01',
    model_key: 'nis_50_32_160',
    asset_type_name: 'NIS(F)50-32-160 (0.55)',
    type_part_id: 12,
    part_label: 'Lantern Adapter Bracket',
    component_id: 'adapterBracket',
    rule_id: null,
    alert_id: null,
    tier: 'INSPECTION_ALERT',
    status: 'DRAFT',
    source: 'manual',
    created_by: 2,
    title: 'Check coupling alignment',
    description: 'Inspect the coupling after the reported noise.',
    sla_deadline: null,
    auto_approve_at: null,
    assigned_tech_id: null,
    assigned_tech_name: null,
    approved_by: null,
    approved_by_name: null,
    approved_at: null,
    closed_at: null,
    closed_by: null,
    hold_reason: null,
    evidence_urls: [],
    repair_notes: null,
    safety_notes: 'Isolate power before inspection.',
    missing_info: ['Confirm coupling part number'],
    comments: 'Initial draft',
    rejection_reason: null,
    qa_notes: null,
    ai_summary: null,
    ai_compliance_summary: null,
    created_at: '2027-01-01T10:30:00+00:00',
    updated_at: '2027-01-01T10:30:00+00:00',
    ...overrides,
  };
}

export function maintenanceHistory(
  overrides: Partial<WorkOrderHistoryEntry> = {},
): WorkOrderHistoryEntry {
  return {
    id: 101,
    user_id: 2,
    action: 'create',
    created_at: '2027-01-01T10:30:00+00:00',
    summary: 'Work order #1: create.',
    details_json: {
      previous_status: null,
      new_status: 'DRAFT',
      comments: 'Initial draft',
    },
    ...overrides,
  };
}
