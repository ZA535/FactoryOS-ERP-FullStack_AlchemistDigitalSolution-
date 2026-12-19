export type Role =
  | 'worker'
  | 'supervisor'
  | 'qc_inspector'
  | 'inventory_manager'
  | 'dept_head'
  | 'plant_manager'
  | 'admin'
  | 'hr'
  | 'maintenance';

export interface User {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  department_id: string | null;
  department_name: string | null;
  line_name: string | null;
  supervisor_id: string | null;
  supervisor_name: string | null;
  shift_name: 'morning' | 'evening' | 'night';
  employee_code: string | null;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface Department {
  id: string;
  name: string;
  description: string | null;
  head_user_id: string | null;
  head_name: string | null;
  line_count: number;
  user_count: number;
  worker_count: number;
}

export interface Line {
  id: string;
  name: string;
  department_id: string;
  department_name: string;
  is_active: boolean;
  supervisors: string | null;
  worker_count: number;
}

export interface Product {
  id: string;
  sku_code: string;
  name: string;
  unit_name: string;
  default_daily_target: number;
  is_active: boolean;
  finished_good_qty: number;
}

export interface Order {
  id: string;
  batch_code: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  unit_name: string;
  department_id: string;
  department_name: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
  line_name: string | null;
  assigned_by_name: string | null;
  target_qty: number;
  due_date: string;
  status: 'pending' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled';
  notes: string | null;
  units_submitted: number;
  units_approved: number;
  qc_passed: number;
  qc_defects: number;
  task_count: number;
  assigned_qty: number;
  created_at: string;
}

export type ApprovalStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export type QcStatus = 'passed' | 'rework' | 'rejected';

export interface Task {
  id: string;
  order_id: string;
  batch_code: string;
  order_status: string;
  due_date: string;
  sku_code: string;
  product_name: string;
  unit_name: string;
  department_name: string;
  worker_id: string;
  worker_name: string;
  line_name: string | null;
  shift_name: string;
  assigned_by_name: string | null;
  work_date: string;
  target_qty: number;
  status: string;
  notes: string | null;
  log_id: string | null;
  clock_in: string | null;
  clock_out: string | null;
  break_minutes: number | null;
  hours_worked: number | null;
  units_submitted: number | null;
  approval_status: ApprovalStatus | null;
  rejection_reason: string | null;
  qc_status: QcStatus | null;
  log_notes: string | null;
}

export interface WorkLog {
  id: string;
  worker_id: string;
  worker_name: string;
  line_name: string | null;
  shift_name: string;
  employee_code: string | null;
  order_id: string;
  batch_code: string;
  sku_code: string;
  product_name: string;
  unit_name: string;
  department_id: string;
  department_name: string;
  task_id: string | null;
  target_qty: number | null;
  work_date: string;
  clock_in: string;
  clock_out: string | null;
  break_minutes: number;
  hours_worked: number | null;
  units_submitted: number;
  notes: string | null;
  approval_status: ApprovalStatus;
  submitted_at: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  qc_status: QcStatus | null;
  last_qc_notes?: string | null;
}

export interface Inspection {
  id: string;
  log_id: string;
  batch_code: string;
  inspector_name: string;
  passed_qty: number;
  defect_qty: number;
  defect_reason: string | null;
  qc_status: QcStatus;
  notes: string | null;
  inspected_at: string;
  units_submitted: number;
  worker_name: string;
  line_name: string | null;
  department_name: string;
  sku_code: string;
  product_name: string;
  unit_name: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  type: 'raw_material' | 'finished_good';
  sku_code: string | null;
  current_qty: number;
  reorder_level: number;
  unit: string;
  is_low: boolean;
  requested_qty: number;
}

export interface Movement {
  id: string;
  item_name: string;
  item_type: string;
  unit: string;
  movement_type: 'in' | 'out';
  quantity: number;
  reason: string;
  reference_batch: string | null;
  notes: string | null;
  recorded_by_name: string;
  created_at: string;
}

export interface MaterialRequest {
  id: string;
  order_id: string;
  batch_code: string;
  department_name: string;
  item_id: string;
  item_name: string;
  unit: string;
  item_stock: number;
  requested_by_name: string;
  line_name: string | null;
  quantity: number;
  status: 'pending' | 'approved' | 'issued' | 'rejected';
  notes: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  decision_reason: string | null;
  created_at: string;
}

export interface Issue {
  id: string;
  department_id: string;
  department_name: string;
  line_name: string | null;
  raised_by_name: string;
  issue_type: 'machine_downtime' | 'material_shortage' | 'quality' | 'safety' | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  description: string | null;
  status: 'open' | 'in_progress' | 'resolved';
  assigned_to: string | null;
  assigned_to_name: string | null;
  resolved_by_name: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface SeriesPoint {
  period: string;
  target: number;
  actual: number;
  passed: number;
  defects: number;
  hours: number;
  workers: number;
  efficiency_pct: number | null;
  pass_rate: number | null;
}

export interface Overview {
  range: { from: string; to: string; group: string; department_id: string | null };
  totals: {
    target_units: number;
    units_produced: number;
    units_approved: number;
    hours_logged: number;
    hours_approved: number;
    workers_present: number;
    pending_reviews: number;
    rejected_logs: number;
    qc_passed: number;
    qc_defects: number;
    rework_holds: number;
    active_workers: number;
    efficiency_pct: number | null;
    qc_pass_rate: number | null;
    scrap_rate: number | null;
  };
  series: SeriesPoint[];
  by_department: {
    department_id: string;
    department_name: string;
    target: number;
    actual: number;
    approved: number;
    passed: number;
    defects: number;
    hours: number;
    workers_present: number;
    active_workers: number;
    open_issues: number;
    efficiency_pct: number | null;
    pass_rate: number | null;
  }[];
  by_line: {
    line_name: string;
    department_name: string;
    target: number;
    actual: number;
    passed: number;
    defects: number;
    workers: number;
    supervisor: string | null;
    efficiency_pct: number | null;
    pass_rate: number | null;
  }[];
  defect_reasons: { reason: string; qty: number }[];
  shortages: { id: string; name: string; current_qty: number; reorder_level: number; unit: string; requested_qty: number }[];
  orders_at_risk: { id: string; batch_code: string; product_name: string; department_name: string; status: string; due_date: string; target_qty: number; qc_passed: number; produced: number }[];
  open_issues: { id: string; title: string; issue_type: string; severity: string; status: string; line_name: string | null; department_name: string }[];
  bottlenecks: { kind: string; severity: 'high' | 'medium'; title: string; detail: string }[];
}

export interface TodayOverview extends Overview {
  date: string;
  live: {
    clocked_in_now: number;
    present_today: number;
    active_workers: number;
    pending_reviews: number;
    qc_queue: number;
    open_material_requests: number;
    open_issues: number;
    open_orders: number;
    low_stock_items: number;
    finished_goods_units: number;
  };
  trend: SeriesPoint[];
}

export interface TeamMember {
  worker_id: string;
  full_name: string;
  employee_code: string | null;
  line_name: string | null;
  shift_name: string;
  department_name: string | null;
  target: number;
  tasks: number;
  units: number;
  hours: number;
  clocked_in: boolean;
  present: boolean;
  pending_reviews: number;
  rejected: number;
}
