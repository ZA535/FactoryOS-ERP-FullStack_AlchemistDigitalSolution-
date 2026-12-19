import {
  Boxes,
  Building2,
  ChartColumn,
  ClipboardCheck,
  ClipboardList,
  Gauge,
  History,
  ListChecks,
  Menu,
  PackagePlus,
  ScrollText,
  Siren,
  Timer,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth, useMe } from '../lib/auth';
import { FACTORY_TZ, ROLE_LABEL, SHIFT_LABEL } from '../lib/format';
import { useTick } from '../lib/hooks';
import type { Role } from '../lib/types';

export interface NavItem {
  path: string;
  label: string | ((r: Role) => string);
  icon: LucideIcon;
  roles: Role[];
}

const DASHBOARD_LABEL: Record<Role, string> = {
  worker: 'My shift',
  supervisor: 'Line overview',
  qc_inspector: 'QC overview',
  inventory_manager: 'Stores overview',
  dept_head: 'Department overview',
  plant_manager: "Today's factory",
  admin: "Today's factory",
  hr: 'Attendance & overtime',
  maintenance: 'Downtime tickets',
};

export const NAV: NavItem[] = [
  { path: '/', label: (r) => DASHBOARD_LABEL[r], icon: Gauge, roles: ['worker', 'supervisor', 'qc_inspector', 'inventory_manager', 'dept_head', 'plant_manager', 'admin', 'hr', 'maintenance'] },
  { path: '/history', label: 'My work history', icon: History, roles: ['worker'] },
  { path: '/reviews', label: 'Review work logs', icon: ClipboardCheck, roles: ['supervisor', 'dept_head', 'admin'] },
  { path: '/orders', label: 'Production orders', icon: ClipboardList, roles: ['supervisor', 'dept_head', 'plant_manager', 'admin'] },
  { path: '/team', label: 'Team & shifts', icon: Users, roles: ['supervisor', 'dept_head'] },
  { path: '/qc', label: 'QC inspections', icon: ListChecks, roles: ['qc_inspector', 'plant_manager', 'admin'] },
  { path: '/inventory', label: 'Stock & ledger', icon: Boxes, roles: ['inventory_manager', 'plant_manager', 'admin'] },
  { path: '/materials', label: 'Material requests', icon: PackagePlus, roles: ['supervisor', 'dept_head', 'inventory_manager', 'plant_manager', 'admin'] },
  { path: '/issues', label: 'Line issues', icon: Siren, roles: ['supervisor', 'dept_head', 'plant_manager', 'admin', 'inventory_manager'] },
  { path: '/reports', label: 'Production reports', icon: ChartColumn, roles: ['dept_head', 'plant_manager', 'admin'] },
  { path: '/attendance', label: 'Attendance & overtime', icon: Timer, roles: ['plant_manager', 'admin'] },
  { path: '/users', label: 'Users & roles', icon: UserCog, roles: ['admin'] },
  { path: '/setup', label: 'Factory setup', icon: Building2, roles: ['admin'] },
  { path: '/audit', label: 'Audit log', icon: ScrollText, roles: ['admin'] },
];

export function navLabel(item: NavItem, role: Role) {
  return typeof item.label === 'function' ? item.label(role) : item.label;
}

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="3" fill="#263845" />
      <path d="M6 25V14l6 4v-4l6 4v-4l6 4V7h2v18z" fill="#F2B705" />
    </svg>
  );
}

function ShiftClock({ shift }: { shift: string }) {
  useTick(20_000);
  const now = new Date();
  const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: FACTORY_TZ });
  const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: FACTORY_TZ });
  return (
    <div className="shift-clock" aria-label={`Factory time ${date} ${time}`}>
      <strong>{time}</strong> {date}
      <div>{SHIFT_LABEL[shift] ?? shift}</div>
    </div>
  );
}

export function Layout() {
  const me = useMe();
  const { logout } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const items = NAV.filter((n) => n.roles.includes(me.role));
  const current = items.find((n) => (n.path === '/' ? location.pathname === '/' : location.pathname.startsWith(n.path)));
  const title = current ? navLabel(current, me.role) : 'FactoryOS';

  useEffect(() => {
    setOpen(false);
    document.title = `${title} | FactoryOS`;
  }, [location.pathname, title]);

  return (
    <div className={`app${open ? ' nav-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <NavLink to="/" className="brand">
          <BrandMark />
          <span className="brand-name">FactoryOS</span>
        </NavLink>
        <ul className="nav">
          {items.map((item) => (
            <li key={item.path}>
              <NavLink to={item.path} end={item.path === '/'}>
                <item.icon aria-hidden="true" />
                {navLabel(item, me.role)}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="clock-card">
          <div className="who">{me.full_name}</div>
          <div className="role">{ROLE_LABEL[me.role]}</div>
          <div className="where">
            {[me.department_name, me.line_name].filter(Boolean).join(', ') || 'All departments'}
            {me.employee_code ? ` (${me.employee_code})` : ''}
          </div>
          <button type="button" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="btn ghost menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Open navigation" aria-expanded={open}>
            <Menu aria-hidden="true" />
          </button>
          <div>
            <h1>{title}</h1>
          </div>
          <div className="spacer" />
          <ShiftClock shift={me.shift_name} />
        </header>
        <main className="page" id="main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function PageIntro({ children }: { children: ReactNode }) {
  return <p className="muted" style={{ margin: 0, maxWidth: '72ch' }}>{children}</p>;
}
