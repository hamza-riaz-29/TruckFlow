import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Package, Pencil, Plus, Send, Trash2, XCircle } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import AssignDispatch from '../components/AssignDispatch';
import {
  CityInput, DetailGrid, EmptyState, ErrorBox, Field, fmtDate, fmtDateTime, fromInputDT, Modal, PageHeader, runAction,
  SearchBox, StatusBadge, Table, toInputDT, useDebounced, useFetch, useOptions,
} from '../components/ui';

const NEXT = { Assigned: ['Picked Up'], 'Picked Up': ['In Transit', 'Delivered'], 'In Transit': ['Delivered'] };

function LoadForm({ initial, onClose, onSaved }) {
  const { toast } = useUI();
  const { data: customers } = useFetch('/customers');
  const locked = initial && initial.status !== 'Pending';
  const [f, setF] = useState(() => initial ? {
    ...initial, pickup_date: toInputDT(initial.pickup_date), expected_delivery_date: toInputDT(initial.expected_delivery_date),
  } : {
    customer_id: '', customer_contact: '', pickup_location: '', delivery_location: '', pickup_date: '', expected_delivery_date: '',
    cargo_description: '', cargo_weight: '', price: '', notes: '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });

  const save = async () => {
    const e = {};
    if (!f.customer_id) e.customer_id = 'Select a customer';
    if (f.pickup_location.trim().length < 2) e.pickup_location = 'Required';
    if (f.delivery_location.trim().length < 2) e.delivery_location = 'Required';
    if (f.pickup_location.trim().toLowerCase() === f.delivery_location.trim().toLowerCase()) e.delivery_location = 'Must differ from pickup';
    if (!f.pickup_date) e.pickup_date = 'Required';
    if (!f.expected_delivery_date) e.expected_delivery_date = 'Required';
    else if (f.pickup_date && new Date(f.expected_delivery_date) <= new Date(f.pickup_date)) e.expected_delivery_date = 'Must be after pickup';
    if (f.cargo_description.trim().length < 2) e.cargo_description = 'Required';
    if (!(Number(f.cargo_weight) > 0)) e.cargo_weight = 'Enter weight in tons';
    if (!(Number(f.price) > 0)) e.price = 'Enter a price';
    setErrors(locked ? {} : e);
    if (!locked && Object.keys(e).length) return;
    setBusy(true);
    const body = {
      customer_id: f.customer_id, customer_contact: f.customer_contact || '', pickup_location: f.pickup_location,
      delivery_location: f.delivery_location, pickup_date: fromInputDT(f.pickup_date), expected_delivery_date: fromInputDT(f.expected_delivery_date),
      cargo_description: f.cargo_description, cargo_weight: Number(f.cargo_weight), price: Number(f.price), notes: f.notes || '',
    };
    const ok = await runAction(() => (initial ? api.put(`/loads/${initial.id}`, body) : api.post('/loads', body)), toast, initial ? 'Load updated' : 'Load created');
    setBusy(false);
    if (ok) onSaved();
  };

  return (
    <Modal title={initial ? `Edit load ${initial.load_code}` : 'Create new load'} onClose={onClose} size="modal-lg"
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save load'}</button></>}>
      {locked && <div className="alert alert-info">This load is <b>{initial.status}</b>. Route, customer and dates are locked; you can still edit cargo details, contact, notes and price.</div>}
      <div className="form-grid">
        <Field label="Customer" error={errors.customer_id}>
          <select value={f.customer_id} onChange={set('customer_id')} disabled={locked}>
            <option value="">— Select customer —</option>
            {(customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ''}</option>)}
          </select>
        </Field>
        <Field label="Customer contact" hint="Defaults to the customer's phone"><input value={f.customer_contact} onChange={set('customer_contact')} /></Field>
        <Field label="Pickup location" error={errors.pickup_location}>{locked ? <input value={f.pickup_location} disabled /> : <CityInput id="pu" value={f.pickup_location} onChange={set('pickup_location')} />}</Field>
        <Field label="Delivery location" error={errors.delivery_location}>{locked ? <input value={f.delivery_location} disabled /> : <CityInput id="de" value={f.delivery_location} onChange={set('delivery_location')} />}</Field>
        <Field label="Pickup date & time" error={errors.pickup_date}><input type="datetime-local" value={f.pickup_date} onChange={set('pickup_date')} disabled={locked} /></Field>
        <Field label="Expected delivery" error={errors.expected_delivery_date}><input type="datetime-local" value={f.expected_delivery_date} onChange={set('expected_delivery_date')} disabled={locked} /></Field>
        <Field label="Cargo description" error={errors.cargo_description} full><input value={f.cargo_description} onChange={set('cargo_description')} placeholder="e.g. 400 cartons of packaged food" /></Field>
        <Field label="Cargo weight (tons)" error={errors.cargo_weight}><input type="number" min="0" step="0.1" value={f.cargo_weight} onChange={set('cargo_weight')} disabled={locked} /></Field>
        <Field label="Load price" error={errors.price}><input type="number" min="0" value={f.price} onChange={set('price')} disabled={locked && ['Delivered', 'Cancelled'].includes(initial.status)} /></Field>
        <Field label="Notes" full><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

function LoadDetail({ id, onClose }) {
  const { data } = useFetch(`/loads/${id}`);
  const { money, can } = useAuth();
  return (
    <Modal title={data ? `Load ${data.load_code}` : 'Load'} onClose={onClose} size="modal-lg">
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="detail-hero"><StatusBadge status={data.status} /><span className="route-pill">{data.pickup_location} → {data.delivery_location}</span></div>
          <DetailGrid items={[
            ['Customer', data.customer_name], ['Contact', data.customer_contact], ['Pickup date', fmtDateTime(data.pickup_date)],
            ['Expected delivery', fmtDateTime(data.expected_delivery_date)], ['Cargo', data.cargo_description],
            ['Weight', `${data.cargo_weight} t`], can('payments.view') || can('loads.manage') ? ['Price', money(data.price)] : null,
            ['Truck', data.truck_number || '—'], ['Driver', data.driver_name || '—'], ['Created by', data.created_by_name],
            ['Created', fmtDate(data.created_at)], ['Notes', data.notes || '—'],
          ]} />
          {data.dispatch && (
            <>
              <h4 className="section-title">Dispatch timeline · <span className="mono">{data.dispatch.dispatch_code}</span></h4>
              <ol className="timeline">
                {data.dispatch.status_history.map((h, i) => (
                  <li key={i}><StatusBadge status={h.status} /><span>{fmtDateTime(h.at)}</span><small className="muted">by {h.by}{h.note ? ` — ${h.note}` : ''}</small></li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

export default function Loads() {
  const { can, money } = useAuth();
  const { toast, confirm } = useUI();
  const opts = useOptions();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/loads', { q: dq, status, date_from: from, date_to: to });
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const manage = can('loads.manage');

  useEffect(() => {
    if (params.get('new') && manage) { setEditing('new'); setParams({}, { replace: true }); }
  }, [params, manage, setParams]);

  const del = async (l) => {
    if (!(await confirm({ title: 'Delete load?', message: `Load ${l.load_code} will be permanently deleted.` }))) return;
    if (await runAction(() => api.delete(`/loads/${l.id}`), toast, 'Load deleted')) reload();
  };
  const cancel = async (l) => {
    if (!(await confirm({ title: 'Cancel load?', message: `Load ${l.load_code} will be cancelled and any assigned truck/driver released.`, confirmText: 'Cancel load' }))) return;
    if (await runAction(() => api.patch(`/loads/${l.id}/status`, { status: 'Cancelled', reason: 'Cancelled from Load Management' }), toast, 'Load cancelled')) reload();
  };
  const setLoadStatus = async (l, s) => {
    if (await runAction(() => api.patch(`/loads/${l.id}/status`, { status: s }), toast, `Load ${l.load_code} → ${s}`)) reload();
  };

  return (
    <div className="page">
      <PageHeader icon={Package} title="Load Management" subtitle="Transportation orders from creation to delivery.">
        {manage && <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} /> Create Load</button>}
      </PageHeader>
      <div className="chips">
        <button className={`chip ${!status ? 'active' : ''}`} onClick={() => setStatus('')}>All</button>
        {opts.load_statuses.map((s) => <button key={s} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setStatus(status === s ? '' : s)}>{s}</button>)}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search load ID, customer, city, cargo…" />
        <div className="date-range">
          <label>Pickup from <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>to <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} onRowClick={(l) => setViewing(l.id)} empty={<EmptyState title="No loads found" />}
          columns={[
            { key: 'load_code', label: 'Load / Status', render: (l) => <div className="stack-cell"><span className="mono">{l.load_code}</span><StatusBadge status={l.status} /></div> },
            { key: 'customer_name', label: 'Customer', render: (l) => <><strong>{l.customer_name}</strong><div className="muted small">{l.customer_contact}</div></> },
            { key: 'route', label: 'Route / Assignment', className: 'wrap', render: (l) => <><div>{l.pickup_location} → {l.delivery_location}</div><small className="muted">{l.truck_number ? `${l.truck_number} · ${l.driver_name}` : 'Not assigned yet'}</small></> },
            { key: 'dates', label: 'Pickup / Delivery', render: (l) => <><div>{fmtDateTime(l.pickup_date)}</div><small className="muted">{fmtDateTime(l.expected_delivery_date)}</small></> },
            { key: 'cargo', label: 'Cargo', className: 'wrap', render: (l) => <><div className="clamp-2">{l.cargo_description}</div><small className="muted">{l.cargo_weight} t</small></> },
            { key: 'price', label: 'Price', render: (l) => money(l.price) },
            { key: 'a', label: '', className: 'right', render: (l) => (
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                {l.status === 'Pending' && can('dispatch.manage') && <button className="btn btn-primary btn-xs" onClick={() => setAssigning(l)}><Send size={13} /> Assign</button>}
                {NEXT[l.status] && can('dispatch.manage') && (
                  <select className="select-xs" value="" onChange={(e) => e.target.value && setLoadStatus(l, e.target.value)} aria-label="Update status">
                    <option value="">Update…</option>
                    {NEXT[l.status].map((s) => <option key={s}>{s}</option>)}
                  </select>
                )}
                <button className="icon-btn" title="View" onClick={() => setViewing(l.id)}><Eye size={16} /></button>
                {manage && <button className="icon-btn" title="Edit" onClick={() => setEditing(l)}><Pencil size={16} /></button>}
                {manage && !['Delivered', 'Cancelled'].includes(l.status) && <button className="icon-btn warn" title="Cancel load" onClick={() => cancel(l)}><XCircle size={16} /></button>}
                {manage && !['Assigned', 'Picked Up', 'In Transit'].includes(l.status) && <button className="icon-btn danger" title="Delete" onClick={() => del(l)}><Trash2 size={16} /></button>}
              </div>) },
          ]} />
      </div>
      {editing && <LoadForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {viewing && <LoadDetail id={viewing} onClose={() => setViewing(null)} />}
      {assigning && <AssignDispatch load={assigning} onClose={() => setAssigning(null)} onDone={() => { setAssigning(null); reload(); }} />}
    </div>
  );
}
