export const ROLES = [
  'worker',
  'supervisor',
  'qc_inspector',
  'inventory_manager',
  'dept_head',
  'plant_manager',
  'admin',
  'hr',
  'maintenance',
] as const;

export type Role = (typeof ROLES)[number];

/** Hierarchy level for display / sorting (optional roles sit beside level 2). */
export const ROLE_LEVEL: Record<Role, number> = {
  worker: 1,
  supervisor: 2,
  qc_inspector: 3,
  inventory_manager: 4,
  dept_head: 5,
  plant_manager: 6,
  admin: 7,
  hr: 2,
  maintenance: 2,
};

export const ROLE_LABEL: Record<Role, string> = {
  worker: 'Worker / Machine Operator',
  supervisor: 'Line Supervisor',
  qc_inspector: 'QC Inspector',
  inventory_manager: 'Store / Inventory Manager',
  dept_head: 'Department Head',
  plant_manager: 'Plant Manager',
  admin: 'Admin / CEO',
  hr: 'HR / Payroll Officer',
  maintenance: 'Maintenance Technician',
};

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  department_id: string | null;
  line_name: string | null;
  supervisor_id: string | null;
  shift_name: string;
  is_active: boolean;
}

/** Roles that see every department. */
export const FACTORY_WIDE: Role[] = ['admin', 'plant_manager'];
