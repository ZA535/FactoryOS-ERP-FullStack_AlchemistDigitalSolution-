import { CircleAlert, Inbox, RefreshCw, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { ApiError } from '../lib/api';

// ---------------------------------------------------------------- panel

export function Panel({
  title,
  hint,
  actions,
  children,
  flush,
  hazard,
  id,
}: {
  title?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  flush?: boolean;
  hazard?: boolean;
  id?: string;
}) {
  return (
    <section className={`panel${hazard ? ' hazard' : ''}`} id={id} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || actions) && (
        <header className="panel-head">
          {title && <h2>{title}</h2>}
          {hint && <span className="hint">{hint}</span>}
          {actions && <div className="actions">{actions}</div>}
        </header>
      )}
      <div className={`panel-body${flush ? ' flush' : ''}`}>{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------- KPI tiles with andon lamps

export type Lamp = 'green' | 'amber' | 'red' | 'blue' | 'off';

export function Kpis({ children }: { children: ReactNode }) {
  return <div className="kpis">{children}</div>;
}

export function Kpi({ label, value, unit, foot, lamp = 'off' }: { label: string; value: ReactNode; unit?: string; foot?: ReactNode; lamp?: Lamp }) {
  return (
    <div className="kpi">
      <div className="label">
        <span className={`lamp ${lamp}`} aria-hidden="true" />
        {label}
        {lamp !== 'off' && <span className="sr-only">status {lamp}</span>}
      </div>
      <div className="value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}

/** Lamp for a percentage against thresholds (higher is better). */
export function lampFor(value: number | null | undefined, good: number, warn: number): Lamp {
  if (value === null || value === undefined) return 'off';
  if (value >= good) return 'green';
  if (value >= warn) return 'amber';
  return 'red';
}

/** Lamp for a count of things waiting (zero is good). */
export function lampForQueue(count: number, warnAt = 1, redAt = 5): Lamp {
  if (count >= redAt) return 'red';
  if (count >= warnAt) return 'amber';
  return 'green';
}

// ---------------------------------------------------------------- pills

export function Pill({ tone = 'grey', icon, children }: { tone?: 'green' | 'amber' | 'red' | 'blue' | 'grey'; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`pill ${tone}`}>
      {icon}
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- states

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <Inbox aria-hidden="true" />}
      <div className="title">{title}</div>
      {children && <div className="small">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: ApiError | Error; onRetry?: () => void }) {
  const status = (error as ApiError).status;
  return (
    <div className="error-box" role="alert">
      <CircleAlert aria-hidden="true" />
      <div style={{ flex: 1 }}>
        <strong>{status === 403 ? 'Access denied' : 'Could not load this data'}</strong>
        <div className="small">{error.message}</div>
      </div>
      {onRetry && status !== 403 && (
        <button className="btn sm" onClick={onRetry}>
          <RefreshCw aria-hidden="true" /> Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ rows = 4, height = 18 }: { rows?: number; height?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading" style={{ padding: 16 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton" style={{ height, width: `${90 - (i % 3) * 15}%` }} />
      ))}
    </div>
  );
}

/** Handles the loading → error → empty → content sequence for a data panel. */
export function DataState<T>({
  state,
  empty,
  isEmpty,
  children,
  rows,
}: {
  state: { data: T | null; error: ApiError | null; loading: boolean; reload: () => void };
  empty?: ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
  rows?: number;
}) {
  if (state.loading && !state.data) return <Skeleton rows={rows} />;
  if (state.error && !state.data) {
    return (
      <div style={{ padding: 16 }}>
        <ErrorBox error={state.error} onRetry={state.reload} />
      </div>
    );
  }
  if (!state.data) return null;
  if (isEmpty?.(state.data)) return <>{empty ?? <Empty title="Nothing here yet" />}</>;
  return <>{children(state.data)}</>;
}

// ---------------------------------------------------------------- modal

export function Modal({ title, sub, onClose, children, wide }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.x)');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {sub && <div className="muted small">{sub}</div>}
          </div>
          <button className="btn ghost sm x" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- form bits

export function Field({ label, help, error, children, className }: { label: string; help?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className ?? ''}`}>
      <span>{label}</span>
      {children}
      {error ? <span className="err">{error}</span> : help ? <span className="help">{help}</span> : null}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ value, tabs, onChange }: { value: T; tabs: { value: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label?: string }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="meter" title={label}>
      <div className="track" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'progress'}>
        <div className={`fill${p >= 100 ? ' done' : ''}`} style={{ width: `${p}%` }} />
      </div>
      <span className="val">{max > 0 ? `${Math.round((value / max) * 100)}%` : '—'}</span>
    </div>
  );
}
