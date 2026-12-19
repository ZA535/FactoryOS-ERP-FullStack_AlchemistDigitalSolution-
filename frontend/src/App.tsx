import { ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout, NAV } from './components/Layout';
import { Empty, Panel } from './components/ui';
import { useAuth } from './lib/auth';
import type { Role } from './lib/types';
import AttendancePage from './pages/AttendancePage';
import AuditPage from './pages/AuditPage';
import Dashboard from './pages/Dashboard';
import InventoryPage from './pages/InventoryPage';
import IssuesPage from './pages/IssuesPage';
import Login from './pages/Login';
import MaterialsPage from './pages/MaterialsPage';
import MyHistoryPage from './pages/MyHistoryPage';
import OrdersPage from './pages/OrdersPage';
import QcPage from './pages/QcPage';
import ReportsPage from './pages/ReportsPage';
import ReviewsPage from './pages/ReviewsPage';
import SetupPage from './pages/SetupPage';
import TeamPage from './pages/TeamPage';
import UsersPage from './pages/UsersPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) {
    return (
      <div className="center-screen">
        <span className="spinner" aria-label="Loading" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Client-side guard mirrors the server's RBAC (the API still returns 403 on its own). */
function Guard({ path, children }: { path: string; children: ReactNode }) {
  const { user } = useAuth();
  const roles: Role[] = NAV.find((n) => n.path === path)?.roles ?? [];
  if (!user || !roles.includes(user.role)) {
    return (
      <Panel>
        <Empty title="This area is not part of your role" icon={<ShieldCheck aria-hidden="true" />}>
          Your account cannot open this page. <Link to="/">Go to your dashboard</Link>
        </Empty>
      </Panel>
    );
  }
  return <>{children}</>;
}

const PAGES: [string, ReactNode][] = [
  ['/history', <MyHistoryPage />],
  ['/reviews', <ReviewsPage />],
  ['/orders', <OrdersPage />],
  ['/team', <TeamPage />],
  ['/qc', <QcPage />],
  ['/inventory', <InventoryPage />],
  ['/materials', <MaterialsPage />],
  ['/issues', <IssuesPage />],
  ['/reports', <ReportsPage />],
  ['/attendance', <AttendancePage />],
  ['/users', <UsersPage />],
  ['/setup', <SetupPage />],
  ['/audit', <AuditPage />],
];

export default function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        {PAGES.map(([path, el]) => (
          <Route key={path} path={path.slice(1)} element={<Guard path={path}>{el}</Guard>} />
        ))}
        <Route
          path="*"
          element={
            <Panel>
              <Empty title="Page not found">
                <Link to="/">Back to your dashboard</Link>
              </Empty>
            </Panel>
          }
        />
      </Route>
    </Routes>
  );
}
