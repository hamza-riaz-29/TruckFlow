import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Eye, Send, XCircle } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import AssignDispatch from '../components/AssignDispatch';
import RouteMap from '../components/RouteMap';
import {
  DetailGrid, EmptyState, ErrorBox, Field, fmtDateTime, fmtHours, fromInputDT, Modal, PageHeader, runAction, SearchBox,
  StatusBadge, Table, Tabs, toInputDT, useDebounced, useFetch,
} from '../components/ui';

const NEXT = { Assigned: ['Picked Up'], 'Picked Up': ['In Transit', 'Delivered'], 'In Transit': ['Delivered'] };

function Reschedule({ d, onClose, onSaved }) {
  const { toast } = useUI();
  const [dd, setDd] = useState(toInputDT(d.dispatch_date));
  const [eta, setEta] = useState(toInputDT(d.eta));
  const [notes, setNotes] = useState(d.notes || '');
  const save = async () => {
    if (await runAction(() => api.put(`/dispatches/${d.id}`, { dispatch_date: fromInputDT(dd), eta: fromInputDT(eta), notes }), toast, 'Schedule updated')) onSaved();
  };
  return (
    <Modal title={`Schedule · ${d.dispatch_code}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save schedule</button></>}>
      <div className="form-grid">
        <Field label="Dispatch / pickup time"><input type="datetime-local" value={dd} onChange={(e) => setDd(e.target.value)} /></Field>
        <Field label="Estimated arrival"><input type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} /></Field>
        <Field label="Notes" full><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function CancelDispatch({ d, onClose, onSaved }) {
  const { toast } = useUI();
  const [reason, setReason] = useState('');
  const [reopen, setReopen] = useState(true);
  const save = async () => {
    if (await runAction(() => api.patch(`/dispatches/${d.id}/status`, { status: 'Cancelled', reason, reopen_load: reopen }), toast, 'Dispatch cancelled')) onSaved();
  };
  return (
    <Modal title={`Cancel dispatch ${d.dispatch_code}?`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Keep dispatch</button><button className="btn btn-danger" onClick={save}>Cancel dispatch</button></>}>
      <p className="muted">Truck {d.truck_number} and driver {d.driver_name} will be released.</p>
      <Field label="Reason"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. vehicle breakdown" /></Field>
      <label className="check mt">
        <input type="checkbox" checked={reopen} onChange={(e) => setReopen(e.target.checked)} />
        Return load {d.load_code} to <b>Pending</b> so it can be reassigned (otherwise the load is cancelled)
      </label>
    </Modal>
  );
}

function DispatchDetail({ id, onClose }) {
  const { data } = useFetch(`/dispatches/${id}`);
  return (
    <Modal title={data ? `Dispatch ${data.dispatch_code}` : 'Dispatch'} onClose={onClose} size="modal-xl">
      {!data ? <p className="muted">Loading…</p> : (
        <div className="split">
          <div>
            <div className="detail-hero"><StatusBadge status={data.status} /><span className="route-pill">{data.pickup_location} → {data.delivery_location}</span></div>
            <DetailGrid items={[
              ['Load', data.load_code], ['Truck', data.truck_number], ['Driver', data.driver_name],
              ['Dispatch date', fmtDateTime(data.dispatch_date)], ['ETA', fmtDateTime(data.eta)],
              ['Distance', `${data.distance_km} km`], ['Travel time', fmtHours(data.duration_hours)],
              ['Dispatched by', data.created_by_name], ['Notes', data.notes || '—'],
            ]} />
            <h4 className="section-title">Status history</h4>
            <ol className="timeline">
              {data.status_history.map((h, i) => <li key={i}><StatusBadge status={h.status} /><span>{fmtDateTime(h.at)}</span><small className="muted">by {h.by}{h.note ? ` — ${h.note}` : ''}</small></li>)}
            </ol>
          </div>
          <RouteMap route={data.route_geometry} from={data.pickup_coords} to={data.delivery_coords} fromLabel={data.pickup_location} toLabel={data.delivery_location} height={380} />
        </div>
      )}
    </Modal>
  );
}

export default function Dispatch() {
  const { can } = useAuth();
  const { toast } = useUI();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'active';
  const setTab = (t) => setParams({ tab: t });
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const query = tab === 'history' ? { mine: true, q: dq } : { scope: tab === 'completed' ? 'completed' : 'active', q: dq };
  const { data, loading, error, reload } = useFetch('/dispatches', query);
  const { data: pending, reload: reloadPending } = useFetch('/loads', { status: 'Pending' });
  const [assign, setAssign] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [resched, setResched] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const manage = can('dispatch.manage');

  const refresh = () => { reload(); reloadPending(); };
  const update = async (d, s) => {
    if (await runAction(() => api.patch(`/dispatches/${d.id}/status`, { status: s }), toast, `${d.load_code} → ${s}`)) refresh();
  };

  const columns = [
    { key: 'dispatch_code', label: 'Dispatch / Load', render: (d) => <><span className="mono">{d.dispatch_code}</span><div className="muted small mono">{d.load_code}</div></> },
    { key: 'truck_number', label: 'Truck / Driver', render: (d) => <><div>{d.truck_number}</div><small className="muted">{d.driver_name}</small></> },
    { key: 'route', label: 'Pickup → Delivery', className: 'wrap', render: (d) => <>{d.pickup_location} → {d.delivery_location}<div className="muted small">{d.distance_km} km</div></> },
    { key: 'dispatch_date', label: 'Dispatched / ETA', render: (d) => <><div>{fmtDateTime(d.dispatch_date)}</div><small className={d.is_delayed ? 'text-red' : 'muted'}>{d.is_delayed && <AlertTriangle size={12} />} ETA {fmtDateTime(d.eta)}</small></> },
    { key: 'status', label: 'Status', render: (d) => <div className="stack-cell"><StatusBadge status={d.status} />{d.is_delayed && <StatusBadge status="Delayed" />}</div> },
    { key: 'a', label: '', className: 'right', render: (d) => (
      <div className="row-actions" onClick={(e) => e.stopPropagation()}>
        {manage && NEXT[d.status] && (
          <select className="select-xs" value="" onChange={(e) => e.target.value && update(d, e.target.value)} aria-label="Update status">
            <option value="">Update…</option>
            {NEXT[d.status].map((s) => <option key={s}>{s}</option>)}
          </select>
        )}
        <button className="icon-btn" title="View details" onClick={() => setViewing(d.id)}><Eye size={16} /></button>
        {manage && NEXT[d.status] && <button className="icon-btn" title="Edit schedule" onClick={() => setResched(d)}><CalendarClock size={16} /></button>}
        {manage && NEXT[d.status] && <button className="icon-btn danger" title="Cancel dispatch" onClick={() => setCancelling(d)}><XCircle size={16} /></button>}
      </div>) },
  ];

  return (
    <div className="page">
      <PageHeader icon={Send} title="Dispatch Management" subtitle="Assign trucks and drivers, set schedules and move loads through to delivery.">
        {manage && <button className="btn btn-primary" onClick={() => setAssign({})}><Send size={17} /> New Dispatch</button>}
      </PageHeader>

      {manage && pending?.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>Loads awaiting dispatch</h3><span className="badge badge-amber"><i />{pending.length} pending</span></div>
          <div className="pending-strip">
            {pending.map((l) => (
              <div key={l.id} className="pending-item">
                <div><strong className="mono">{l.load_code}</strong><span>{l.pickup_location} → {l.delivery_location}</span><small className="muted">{l.customer_name} · {l.cargo_weight} t · pickup {fmtDateTime(l.pickup_date)}</small></div>
                <button className="btn btn-primary btn-xs" onClick={() => setAssign(l)}>Assign</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="toolbar">
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'active', label: 'Active dispatches' }, { value: 'completed', label: 'Completed' }, { value: 'history', label: 'My dispatch history' },
        ]} />
        <SearchBox value={q} onChange={setQ} placeholder="Search dispatch, load, truck, driver…" />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} columns={columns} onRowClick={(d) => setViewing(d.id)}
          empty={<EmptyState title={tab === 'active' ? 'No active dispatches' : 'No dispatch records'} />} />
      </div>
      {assign && <AssignDispatch load={assign.id ? assign : null} onClose={() => setAssign(null)} onDone={() => { setAssign(null); refresh(); }} />}
      {viewing && <DispatchDetail id={viewing} onClose={() => setViewing(null)} />}
      {resched && <Reschedule d={resched} onClose={() => setResched(null)} onSaved={() => { setResched(null); reload(); }} />}
      {cancelling && <CancelDispatch d={cancelling} onClose={() => setCancelling(null)} onSaved={() => { setCancelling(null); refresh(); }} />}
    </div>
  );
}
