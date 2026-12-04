import { useState } from 'react';
import { AlertTriangle, Contact, Eye, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import {
  DetailGrid, EmptyState, ErrorBox, Field, fmtDate, fmtDateTime, Modal, PageHeader, runAction, SearchBox, StatusBadge,
  Table, toInputDate, useDebounced, useFetch, useOptions,
} from '../components/ui';

const blank = { full_name: '', phone: '', email: '', license_number: '', license_expiry: '', experience_years: '', status: 'Available', address: '' };

function DriverForm({ initial, onClose, onSaved }) {
  const opts = useOptions();
  const { toast } = useUI();
  const [f, setF] = useState(initial ? { ...blank, ...initial, license_expiry: toInputDate(initial.license_expiry) } : blank);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const locked = initial?.active_load;

  const save = async () => {
    const e = {};
    if (f.full_name.trim().length < 2) e.full_name = 'Required';
    if (!/^\+?[0-9\s-]{7,20}$/.test(f.phone.trim())) e.phone = 'Invalid phone';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Invalid email';
    if (f.license_number.trim().length < 4) e.license_number = 'Required';
    if (!f.license_expiry) e.license_expiry = 'Required';
    if (f.experience_years === '' || f.experience_years < 0) e.experience_years = 'Required';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const body = { full_name: f.full_name, phone: f.phone, email: f.email, license_number: f.license_number, license_expiry: f.license_expiry, experience_years: Number(f.experience_years), status: f.status, address: f.address };
    const ok = await runAction(() => (initial ? api.put(`/drivers/${initial.id}`, body) : api.post('/drivers', body)), toast, initial ? 'Driver updated' : 'Driver added');
    setBusy(false);
    if (ok) onSaved();
  };

  return (
    <Modal title={initial ? `Edit driver ${initial.driver_code}` : 'Add new driver'} onClose={onClose} size="modal-lg"
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save driver'}</button></>}>
      <div className="form-grid">
        <Field label="Full name" error={errors.full_name}><input value={f.full_name} onChange={set('full_name')} /></Field>
        <Field label="Phone number" error={errors.phone}><input value={f.phone} onChange={set('phone')} placeholder="+92 300 1234567" /></Field>
        <Field label="Email address" error={errors.email}><input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Driving license number" error={errors.license_number}><input value={f.license_number} onChange={set('license_number')} placeholder="PK-HTV-123456" /></Field>
        <Field label="License expiry date" error={errors.license_expiry}><input type="date" value={f.license_expiry} onChange={set('license_expiry')} /></Field>
        <Field label="Experience (years)" error={errors.experience_years}><input type="number" min="0" value={f.experience_years} onChange={set('experience_years')} /></Field>
        <Field label="Availability status" hint={locked ? `Locked — on active load ${initial.active_load}` : "'On Duty' is set automatically by dispatch"}>
          <select value={f.status} onChange={set('status')} disabled={!!locked}>
            {(locked ? [f.status] : opts.manual_driver_statuses).map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Address / home city"><input value={f.address} onChange={set('address')} /></Field>
      </div>
    </Modal>
  );
}

function AssignTruck({ driver, onClose, onSaved }) {
  const { toast } = useUI();
  const { data: trucks } = useFetch('/trucks');
  const [truckId, setTruckId] = useState(driver.assigned_truck_id || '');
  const save = async () => {
    if (await runAction(() => api.post(`/drivers/${driver.id}/assign-truck`, { truck_id: truckId || null }), toast, truckId ? 'Driver assigned to truck' : 'Truck unassigned')) onSaved();
  };
  return (
    <Modal title={`Assign truck to ${driver.full_name}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save assignment</button></>}>
      <p className="muted">This sets the driver's regular truck. It's suggested automatically when you dispatch that truck.</p>
      <Field label="Truck">
        <select value={truckId} onChange={(e) => setTruckId(e.target.value)}>
          <option value="">— No truck —</option>
          {(trucks || []).filter((t) => t.status !== 'Inactive').map((t) => (
            <option key={t.id} value={t.id}>{t.truck_number} · {t.model} ({t.status}){t.assigned_driver_name && t.assigned_driver_id !== driver.id ? ` — currently ${t.assigned_driver_name}` : ''}</option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

function DriverProfile({ id, onClose }) {
  const { data } = useFetch(`/drivers/${id}`);
  return (
    <Modal title={data ? data.full_name : 'Driver'} onClose={onClose} size="modal-lg">
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="detail-hero">
            <span className="avatar lg">{data.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
            <div><strong>{data.full_name}</strong><div className="muted mono">{data.driver_code}</div></div>
            <StatusBadge status={data.status} />
          </div>
          <DetailGrid items={[
            ['Phone', data.phone], ['Email', data.email], ['License no.', data.license_number],
            ['License expiry', <span key="e" className={data.license_days_left < 30 ? 'text-red' : ''}>{fmtDate(data.license_expiry)} ({data.license_days_left < 0 ? 'expired' : `${data.license_days_left} days left`})</span>],
            ['Experience', `${data.experience_years} years`], ['Assigned truck', data.assigned_truck_number || 'Unassigned'],
            ['Completed deliveries', data.completed_deliveries], ['Current load', data.active_load || '—'], ['Address', data.address || '—'],
          ]} />
          <h4 className="section-title">Recent dispatches</h4>
          {data.recent_dispatches.length ? (
            <div className="list">
              {data.recent_dispatches.map((d) => (
                <div key={d.id} className="list-row">
                  <div className="list-main"><strong className="mono">{d.load_code}</strong><span>{d.pickup_location} → {d.delivery_location}</span><small className="muted">{d.truck_number} · {fmtDateTime(d.dispatch_date)}</small></div>
                  <StatusBadge status={d.status} />
                </div>
              ))}
            </div>
          ) : <p className="muted">No dispatches yet.</p>}
        </>
      )}
    </Modal>
  );
}

export default function Drivers() {
  const { can } = useAuth();
  const { toast, confirm } = useUI();
  const opts = useOptions();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/drivers', { q: dq, status });
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const manage = can('drivers.manage');

  const del = async (d) => {
    if (!(await confirm({ title: 'Delete driver?', message: `${d.full_name} will be permanently removed.` }))) return;
    if (await runAction(() => api.delete(`/drivers/${d.id}`), toast, 'Driver deleted')) reload();
  };

  return (
    <div className="page">
      <PageHeader icon={Contact} title="Driver Management" subtitle="Driver profiles, licenses, availability and truck assignments.">
        {manage && <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} /> Add Driver</button>}
      </PageHeader>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, phone, email, license…" />
        <select className="select-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {opts.driver_statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} onRowClick={(d) => setViewing(d.id)}
          empty={<EmptyState title="No drivers found" />}
          columns={[
            { key: 'driver_code', label: 'Driver ID', render: (d) => <span className="mono">{d.driver_code}</span> },
            { key: 'full_name', label: 'Name', render: (d) => <><strong>{d.full_name}</strong><div className="muted small">{d.email}</div></> },
            { key: 'phone', label: 'Phone' },
            { key: 'license_number', label: 'License', render: (d) => (
              <><div className="mono small">{d.license_number}</div>
                <small className={d.license_days_left < 30 ? 'text-red' : 'muted'}>
                  {d.license_days_left < 30 && <AlertTriangle size={11} />} exp. {fmtDate(d.license_expiry)}
                </small></>) },
            { key: 'experience_years', label: 'Experience', render: (d) => `${d.experience_years} yrs` },
            { key: 'truck', label: 'Assigned Truck', render: (d) => d.assigned_truck_number || <span className="muted">—</span> },
            { key: 'status', label: 'Status', render: (d) => <StatusBadge status={d.status} /> },
            { key: 'a', label: '', className: 'right', render: (d) => (
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" title="View profile" onClick={() => setViewing(d.id)}><Eye size={16} /></button>
                {manage && <button className="icon-btn" title="Assign truck" onClick={() => setAssigning(d)}><Link2 size={16} /></button>}
                {manage && <button className="icon-btn" title="Edit" onClick={() => setEditing(d)}><Pencil size={16} /></button>}
                {manage && <button className="icon-btn danger" title="Delete" onClick={() => del(d)}><Trash2 size={16} /></button>}
              </div>) },
          ]} />
      </div>
      {editing && <DriverForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {viewing && <DriverProfile id={viewing} onClose={() => setViewing(null)} />}
      {assigning && <AssignTruck driver={assigning} onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); reload(); }} />}
    </div>
  );
}
