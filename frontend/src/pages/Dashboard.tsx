import { useMe } from '../lib/auth';
import AttendancePage from './AttendancePage';
import InventoryDashboard from './dashboards/InventoryDashboard';
import MaintenanceDashboard from './dashboards/MaintenanceDashboard';
import ManagerDashboard from './dashboards/ManagerDashboard';
import QcDashboard from './dashboards/QcDashboard';
import SupervisorDashboard from './dashboards/SupervisorDashboard';
import WorkerDashboard from './dashboards/WorkerDashboard';

/** Every user lands on the dashboard built for their role. */
export default function Dashboard() {
  const me = useMe();
  switch (me.role) {
    case 'worker':
      return <WorkerDashboard />;
    case 'supervisor':
      return <SupervisorDashboard />;
    case 'qc_inspector':
      return <QcDashboard />;
    case 'inventory_manager':
      return <InventoryDashboard />;
    case 'dept_head':
    case 'plant_manager':
    case 'admin':
      return <ManagerDashboard />;
    case 'hr':
      return <AttendancePage />;
    case 'maintenance':
      return <MaintenanceDashboard />;
  }
}
