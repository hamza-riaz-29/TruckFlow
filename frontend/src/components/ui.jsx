import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Inbox, Loader2, Search, X } from 'lucide-react';
import api, { errMsg } from '../api/client';

/* ---------------- formatting helpers ---------------- */
export const fmtDate = (v) => (v ? new Date(v).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (v) =>
  v ? new Date(v).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const toInputDate = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');
export const toInputDT = (v) => {
  if (!v) return '';
  const d = new Date(v);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};
/** local datetime-local value -> ISO UTC string */
export const fromInputDT = (v) => (v ? new Date(v).toISOString() : null);
export const fmtHours = (h) => {
  if (h == null) return '—';
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${hh}h ${mm}m`;
};
export const timeAgo = (v) => {
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/* ---------------- data hook ---------------- */
export function useFetch(path, params, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const key = JSON.stringify(params || {});
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const r = await api.get(path, { params });
      setData(r.data);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, setData, loading, error, reload: load };
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ---------------- components ---------------- */
export function PageHeader({ title, subtitle, icon: Icon, children }) {
  return (
    <div className="page-header">
      <div className="page-title">
        {Icon && <div className="page-icon"><Icon size={22} /></div>}
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

const STATUS_TONE = {
  Available: 'green', 'On the Road': 'purple', 'Under Maintenance': 'amber', Inactive: 'gray',
  'On Duty': 'purple', 'On Break': 'amber',
  Pending: 'amber', Assigned: 'blue', 'Picked Up': 'cyan', 'In Transit': 'purple', Delivered: 'green', Cancelled: 'red',
  Paid: 'green', Overdue: 'red', Active: 'green', Delayed: 'red', admin: 'purple', dispatcher: 'blue',
};

export function StatusBadge({ status, tone }) {
  if (!status) return <span className="muted">—</span>;
  return <span className={`badge badge-${tone || STATUS_TONE[status] || 'gray'}`}><i />{status}</span>;
}

/** Animates a number from 0 to `value` once (respects prefers-reduced-motion). */
export function CountUp({ value, duration = 900, format = (n) => n.toLocaleString() }) {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const [shown, setShown] = useState(num ?? 0);
  useEffect(() => {
    if (num == null) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || num === 0) { setShown(num); return undefined; }
    let raf;
    const start = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(p < 1 ? Math.round(num * eased) : num);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [num, duration]);
  if (num == null) return <>{value}</>;
  return <>{format(shown)}</>;
}

export function StatCard({ icon: Icon, label, value, hint, tone = 'purple', onClick }) {
  return (
    <div
      className={`stat-card ${onClick ? 'clickable' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()) : undefined}
    >
      <div className={`stat-icon tone-${tone}`}><Icon size={20} /></div>
      <div className="stat-body">
        <span className="stat-label">{label}</span>
        <span className="stat-value"><CountUp value={value} /></span>
        {hint && <span className="stat-hint">{hint}</span>}
      </div>
      {onClick && <span className="stat-go" aria-hidden="true">→</span>}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="spinner-wrap">
      <Loader2 className="spin" size={22} /> <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', text, children }) {
  return (
    <div className="empty">
      <Inbox size={34} />
      <strong>{title}</strong>
      {text && <p className="muted">{text}</p>}
      {children}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert alert-error">
      <span>{error}</span>
      {onRetry && <button className="btn btn-ghost btn-sm" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }) {
  return (
    <div className="search">
      <Search size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button className="icon-btn sm" onClick={() => onChange('')} aria-label="Clear search"><X size={14} /></button>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, size = '' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className={`modal ${size}`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-actions">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function Field({ label, error, children, full, hint }) {
  return (
    <label className={`field ${full ? 'full' : ''} ${error ? 'has-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Table({ columns, rows, loading, empty, rowKey = 'id', onRowClick, selectable, selected, onSelect }) {
  if (loading && !rows) return <Spinner />;
  if (!rows?.length) return empty || <EmptyState />;
  const allSel = selectable && rows.every((r) => selected?.includes(r[rowKey]));
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {selectable && (
              <th className="w-check">
                <input type="checkbox" checked={allSel} onChange={() => onSelect(allSel ? [] : rows.map((r) => r[rowKey]))} aria-label="Select all" />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} className={c.className}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[rowKey]} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? 'clickable' : ''}>
              {selectable && (
                <td className="w-check" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selected.includes(r[rowKey])}
                    onChange={() => onSelect(selected.includes(r[rowKey]) ? selected.filter((x) => x !== r[rowKey]) : [...selected, r[rowKey]])}
                    aria-label="Select row"
                  />
                </td>
              )}
              {columns.map((c) => (
                <td key={c.key} className={c.className} data-label={c.label}>
                  {c.render ? c.render(r) : r[c.key] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} className={`tab ${value === t.value ? 'active' : ''}`} onClick={() => onChange(t.value)}>
          {t.icon && <t.icon size={15} />}
          {t.label}
          {t.count != null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function DetailGrid({ items }) {
  return (
    <div className="detail-grid">
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="detail-item">
          <span className="muted">{k}</span>
          <strong>{v ?? '—'}</strong>
        </div>
      ))}
    </div>
  );
}

/* ---------------- shared hooks ---------------- */
import { useLocation } from 'react-router-dom';

/** '/admin' inside the Admin Panel, '/app' in the dispatcher dashboard. */
export const useBase = () => (useLocation().pathname.startsWith('/admin') ? '/admin' : '/app');

let optionsCache = null;
export function useOptions() {
  const [opts, setOpts] = useState(optionsCache);
  useEffect(() => {
    if (optionsCache) return;
    api.get('/meta/options').then((r) => {
      optionsCache = r.data;
      setOpts(r.data);
    }).catch(() => {});
  }, []);
  return opts || { truck_statuses: [], driver_statuses: [], load_statuses: [], dispatch_statuses: [], payment_statuses: [], payment_methods: [], truck_types: [], cities: [], manual_truck_statuses: [], manual_driver_statuses: [] };
}

export function CityInput({ value, onChange, placeholder = 'City or place', id }) {
  const { cities } = useOptions();
  const listId = `cities-${id || 'x'}`;
  return (
    <>
      <input list={listId} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" />
      <datalist id={listId}>{cities.map((c) => <option key={c.name} value={c.name} />)}</datalist>
    </>
  );
}

/** Run an async action with toast feedback. Returns true on success. */
export async function runAction(fn, toast, success) {
  try {
    await fn();
    if (success) toast(success);
    return true;
  } catch (e) {
    toast(errMsg(e), 'error');
    return false;
  }
}
