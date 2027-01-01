import { useResource } from '@/api/assets';

export interface DashboardSetup {
  has_team: boolean;
  has_asset_types_ready: boolean;
  has_assets: boolean;
  has_rules: boolean;
  all_done: boolean;
}

export interface DashboardCounts {
  users: number;
  plants: number;
  asset_types: number;
  assets: number;
  active_rules: number;
  open_alerts: number;
  open_work_orders: number;
  pending_approvals: number;
  documents: number;
}

export interface WorkOrderCounts {
  DRAFT: number;
  PENDING_APPROVAL: number;
  OPEN: number;
  AUTO_APPROVED: number;
  IN_PROGRESS: number;
  ON_HOLD: number;
  SUBMITTED_QA: number;
  CLOSED: number;
  DISMISSED: number;
}

export interface AlertCounts {
  EMERGENCY_4H: number;
  WARNING_24H_AUTO: number;
  INSPECTION_ALERT: number;
}

export interface DashboardBreakdown {
  assets: { active: number; inactive: number };
  work_orders: WorkOrderCounts;
  alerts: AlertCounts;
}

export interface DashboardQuickAction {
  id: string;
  label: string;
  route: string;
}

export interface AuditLogEntry {
  id: number;
  org_id: number;
  plant_id: number | null;
  user_id: number | null;
  user_name: string | null;
  user_email: string | null;
  action: string;
  entity: string;
  entity_id: number | null;
  summary: string;
  details_json: Record<string, unknown> | null;
  created_at: string;
}

export interface Dashboard {
  is_demo: boolean;
  demo_notice: string;
  plant_id: number | null;
  setup: DashboardSetup;
  counts: DashboardCounts;
  status_breakdown: DashboardBreakdown;
  recent_activity: AuditLogEntry[];
  recent_runs: Record<string, unknown>[];
  quick_actions: DashboardQuickAction[];
}

export function useDashboard() {
  return useResource<Dashboard>('dashboard');
}
