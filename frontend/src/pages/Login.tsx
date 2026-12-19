import { useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { ErrorBox, Field } from '../components/ui';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ROLE_LABEL, ROLE_LEVEL } from '../lib/format';
import type { Role } from '../lib/types';

const DEMO_PASSWORD = 'Factory@123';
const SHOW_DEMO = (import.meta.env.VITE_SHOW_DEMO_ACCOUNTS ?? 'true') !== 'false';

const DEMO: { role: Role; name: string; email: string; note?: string }[] = [
  { role: 'admin', name: 'Imran Siddiqui', email: 'ceo@factoryos.demo' },
  { role: 'plant_manager', name: 'Farah Naveed', email: 'plant.manager@factoryos.demo' },
  { role: 'dept_head', name: 'Kamran Akhtar', email: 'head.fabrication@factoryos.demo', note: 'Fabrication' },
  { role: 'dept_head', name: 'Sana Malik', email: 'head.assembly@factoryos.demo', note: 'Assembly' },
  { role: 'inventory_manager', name: 'Hina Javed', email: 'inventory@factoryos.demo' },
  { role: 'qc_inspector', name: 'Usman Tariq', email: 'qc@factoryos.demo' },
  { role: 'supervisor', name: 'Bilal Ahmed', email: 'supervisor.f1@factoryos.demo', note: 'Line F1' },
  { role: 'supervisor', name: 'Ayesha Khan', email: 'supervisor.a1@factoryos.demo', note: 'Line A1' },
  { role: 'worker', name: 'Ali Raza', email: 'worker1@factoryos.demo', note: 'Line F1, task ready' },
  { role: 'worker', name: 'Hamza Iqbal', email: 'worker2@factoryos.demo', note: 'Line F1' },
  { role: 'worker', name: 'Zubair Hussain', email: 'worker3@factoryos.demo', note: 'Line F1' },
  { role: 'worker', name: 'Fatima Noor', email: 'worker4@factoryos.demo', note: 'Line A1, task ready' },
  { role: 'worker', name: 'Saad Qureshi', email: 'worker5@factoryos.demo', note: 'Line A1' },
  { role: 'worker', name: 'Rabia Anwar', email: 'worker6@factoryos.demo', note: 'Line A1' },
  { role: 'hr', name: 'Nadia Rehman', email: 'hr@factoryos.demo' },
  { role: 'maintenance', name: 'Asif Mehmood', email: 'maintenance@factoryos.demo' },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function signIn(e: string, p: string) {
    setBusy(true);
    setError(null);
    try {
      const user = await login(e, p);
      toast.success(`Signed in as ${user.full_name}`);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Sign-in failed'));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    signIn(email.trim(), password);
  }

  return (
    <div className="login">
      <div className="login-panel">
        <form onSubmit={onSubmit} noValidate>
          <div className="row" style={{ marginBottom: 8 }}>
            <svg width="38" height="38" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="3" fill="#1C2B36" />
              <path d="M6 25V14l6 4v-4l6 4v-4l6 4V7h2v18z" fill="#F2B705" />
            </svg>
            <h1 style={{ fontSize: '2rem' }}>FactoryOS</h1>
          </div>
          <p className="muted">Sign in with your factory account. You will land on the dashboard for your role.</p>
          {error && <ErrorBox error={error} />}
          <Field label="Work email">
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Password">
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <button className="btn primary lg block" disabled={busy || !email || !password}>
            {busy ? <span className="spinner" aria-hidden="true" /> : null}
            Sign in
          </button>
        </form>
      </div>

      {SHOW_DEMO && (
        <aside className="login-side" aria-label="Demo accounts">
          <div>
            <h2>Try every level of the hierarchy</h2>
            <p style={{ marginTop: 6 }}>
              Pick an account to sign in. All demo accounts use the password <strong style={{ color: '#fff' }}>{DEMO_PASSWORD}</strong>.
              Each role sees and controls only its own part of the factory.
            </p>
          </div>
          <div className="demo-accounts">
            {DEMO.map((d) => (
              <button key={d.email} type="button" onClick={() => signIn(d.email, DEMO_PASSWORD)} disabled={busy}>
                <div className="r">
                  {ROLE_LABEL[d.role]} <span className="level">{ROLE_LEVEL[d.role]}</span>
                </div>
                <div className="n">{d.name}</div>
                <div className="e">{d.note ? `${d.note}, ${d.email}` : d.email}</div>
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
