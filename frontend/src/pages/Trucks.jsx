import { useEffect, useState } from 'react';
import { Eye, LayoutGrid, List, MapPin, Pencil, Plus, Trash2, Truck, User, Weight } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import {
  CityInput, DetailGrid, ErrorBox, Field, fmtDate, fmtDateTime, Modal, PageHeader, runAction, SearchBox, StatusBadge,
  Table, toInputDate, useDebounced, useFetch, useOptions, EmptyState,
} from '../components/ui';

const blank = {
  truck_number: '', model: '', truck_type: 'Flatbed', capacity_tons: '', current_location: '', status: 'Available',
  registration_number: '', registration_expiry: '', manufacture_year: '', vin: '', next_maintenance: '',
};

function TruckForm({ initial, onClose, onSaved }) {
  const opts = useOptions();
  const { toast } = useUI();
  const [f, setF] = useState(initial ? {
    ...blank, ...initial, registration_expiry: toInputDate(initial.registration_expiry),
    next_maintenance: toInputDate(initial.next_maintenance), manufacture_year: initial.manufacture_year || '',
  } : blank);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const locked = initial?.active_load;

  const save = async () => {
    const e = {};
    if (f.truck_number.trim().length < 2) e.truck_number = 'Required';
    if (!f.model.trim()) e.model = 'Required';
    if (!(Number(f.capacity_tons) > 0)) e.capacity_tons = 'Enter a capacity in tons';
    if (f.current_location.trim().length < 2) e.current_location = 'Required';
    if (f.manufacture_year && (f.manufacture_year < 1980 || f.manufacture_year > 2100)) e.manufacture_year = 'Invalid year';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const body = {
      ...f, capacity_tons: Number(f.capacity_tons), manufacture_year: f.manufacture_year ? Number(f.manufacture_year) : null,
      registration_expiry: f.registration_expiry || null, next_maintenance: f.next_maintenance || null,
    };
    const ok = await runAction(
      () => (initial ? api.put(`/trucks/${initial.id}`, body) : api.post('/trucks', body)),
      toast, initial ? 'Truck updated' : 'Truck added'
    );
    setBusy(false);
    if (ok) onSaved();
  };

  return (
    <Modal title={initial ? `Edit truck ${initial.truck_code}` : 'Add new truck'} onClose={onClose} size="modal-lg"
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save truck'}</button></>}>
      <div className="form-grid">
        <Field label="Truck number / License plate" error={errors.truck_number}><input value={f.truck_number} onChange={set('truck_number')} placeholder="LES-1234" /></Field>
        <Field label="Model" error={errors.model}><input value={f.model} onChange={set('model')} placeholder="Hino 500" /></Field>
        <Field label="Truck type">
          <select value={f.truck_type} onChange={set('truck_type')}>{opts.truck_types.map((t) => <option key={t}>{t}</option>)}</select>
        </Field>
        <Field label="Max load capacity (tons)" error={errors.capacity_tons}><input type="number" min="0" step="0.5" value={f.capacity_tons} onChange={set('capacity_tons')} /></Field>
        <Field label="Current location" error={errors.current_location}><CityInput id="truck" value={f.current_location} onChange={set('current_location')} /></Field>
        <Field label="Availability status" hint={locked ? `Locked — on active load ${initial.active_load}` : "'On the Road' is set automatically by dispatch"}>
          <select value={f.status} onChange={set('status')} disabled={!!locked}>
            {(locked ? [f.status] : opts.manual_truck_statuses).map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Registration number"><input value={f.registration_number} onChange={set('registration_number')} /></Field>
        <Field label="Registration expiry"><input type="date" value={f.registration_expiry} onChange={set('registration_expiry')} /></Field>
        <Field label="Manufacture year" error={errors.manufacture_year}><input type="number" value={f.manufacture_year} onChange={set('manufacture_year')} placeholder="2022" /></Field>
        <Field label="VIN / Chassis no."><input value={f.vin} onChange={set('vin')} /></Field>
        <Field label="Next maintenance date" hint="Used for maintenance reminders"><input type="date" value={f.next_maintenance} onChange={set('next_maintenance')} /></Field>
      </div>
    </Modal>
  );
}

function TruckDetail({ id, onClose }) {
  const { data } = useFetch(`/trucks/${id}`);
  return (
    <Modal title={data ? `${data.truck_number} · ${data.truck_code}` : 'Truck'} onClose={onClose} size="modal-lg">
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="detail-hero"><StatusBadge status={data.status} />{data.active_load && <span className="muted">On load <b className="mono">{data.active_load}</b></span>}</div>
          <DetailGrid items={[
            ['Model', data.model], ['Type', data.truck_type], ['Capacity', `${data.capacity_tons} t`],
            ['Current location', data.current_location], ['Assigned driver', data.assigned_driver_name || 'Unassigned'],
            ['Registration no.', data.registration_number || '—'], ['Registration expiry', fmtDate(data.registration_expiry)],
            ['Year', data.manufacture_year || '—'], ['VIN', data.vin || '—'], ['Next maintenance', fmtDate(data.next_maintenance)],
          ]} />
          <h4 className="section-title">Recent dispatches</h4>
          {data.recent_dispatches.length ? (
            <div className="list">
              {data.recent_dispatches.map((d) => (
                <div key={d.id} className="list-row">
                  <div className="list-main"><strong className="mono">{d.load_code}</strong><span>{d.pickup_location} → {d.delivery_location}</span><small className="muted">{d.driver_name} · {fmtDateTime(d.dispatch_date)}</small></div>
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

export default function Trucks() {
  const { can } = useAuth();
  const { toast, confirm } = useUI();
  const opts = useOptions();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState(() => { try { return localStorage.getItem('tf_truck_view') || 'table'; } catch { return 'table'; } });
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/trucks', { q: dq, status });
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  useEffect(() => { try { localStorage.setItem('tf_truck_view', view); } catch { /* */ } }, [view]);
  const manage = can('trucks.manage');

  const del = async (t) => {
    if (!(await confirm({ title: 'Delete truck?', message: `Truck ${t.truck_number} will be permanently removed.` }))) return;
    if (await runAction(() => api.delete(`/trucks/${t.id}`), toast, 'Truck deleted')) reload();
  };

  const actions = (t) => (
    <div className="row-actions" onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn" title="View" onClick={() => setViewing(t.id)}><Eye size={16} /></button>
      {manage && <button className="icon-btn" title="Edit" onClick={() => setEditing(t)}><Pencil size={16} /></button>}
      {manage && <button className="icon-btn danger" title="Delete" onClick={() => del(t)}><Trash2 size={16} /></button>}
    </div>
  );

  const counts = (data || []).reduce((a, t) => ({ ...a, [t.status]: (a[t.status] || 0) + 1 }), {});

  return (
    <div className="page">
      <PageHeader icon={Truck} title="Truck Management" subtitle="Register, update and monitor every truck in your fleet.">
        {manage && <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} /> Add Truck</button>}
      </PageHeader>
      <div className="chips">
        <button className={`chip ${!status ? 'active' : ''}`} onClick={() => setStatus('')}>All</button>
        {opts.truck_statuses.map((s) => (
          <button key={s} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setStatus(status === s ? '' : s)}>
            {s}{!status && counts[s] ? <span className="chip-n">{counts[s]}</span> : null}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search by number, model, type, location…" />
        <div className="seg">
          <button className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} aria-label="Table view"><List size={16} /></button>
          <button className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')} aria-label="Card view"><LayoutGrid size={16} /></button>
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {view === 'table' ? (
        <div className="card flush">
          <Table loading={loading} rows={data} onRowClick={(t) => setViewing(t.id)}
            empty={<EmptyState title="No trucks found" text="Try another search or add a truck." />}
            columns={[
              { key: 'truck_code', label: 'Truck ID', render: (t) => <span className="mono">{t.truck_code}</span> },
              { key: 'truck_number', label: 'Number / Plate', render: (t) => <strong>{t.truck_number}</strong> },
              { key: 'model', label: 'Model / Type', render: (t) => <><div>{t.model}</div><small className="muted">{t.truck_type}</small></> },
              { key: 'capacity_tons', label: 'Capacity', render: (t) => `${t.capacity_tons} t` },
              { key: 'current_location', label: 'Location' },
              { key: 'status', label: 'Status', render: (t) => <StatusBadge status={t.status} /> },
              { key: 'driver', label: 'Driver', render: (t) => t.assigned_driver_name || <span className="muted">Unassigned</span> },
              { key: 'reg', label: 'Registration', render: (t) => <><div>{t.registration_number || '—'}</div><small className="muted">exp. {fmtDate(t.registration_expiry)}</small></> },
              { key: 'a', label: '', className: 'right', render: actions },
            ]} />
        </div>
      ) : (
        <div className="cards-grid">
          {(data || []).map((t) => (
            <div key={t.id} className="entity-card" onClick={() => setViewing(t.id)}>
              <div className="entity-top">
                <div className="entity-icon"><Truck size={20} /></div>
                <StatusBadge status={t.status} />
              </div>
              <h3>{t.truck_number}</h3>
              <p className="muted">{t.model} · {t.truck_type}</p>
              <div className="entity-meta">
                <span><Weight size={14} /> {t.capacity_tons} t</span>
                <span><MapPin size={14} /> {t.current_location}</span>
                <span><User size={14} /> {t.assigned_driver_name || 'Unassigned'}</span>
              </div>
              <div className="entity-foot"><span className="mono muted">{t.truck_code}</span>{actions(t)}</div>
            </div>
          ))}
          {data && !data.length && <EmptyState title="No trucks found" />}
        </div>
      )}
      {editing && <TruckForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {viewing && <TruckDetail id={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
