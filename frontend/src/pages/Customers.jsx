import { useState } from 'react';
import { Building2, Eye, Pencil, Plus, Trash2, Users } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import {
  DetailGrid, EmptyState, ErrorBox, Field, fmtDate, Modal, PageHeader, runAction, SearchBox, StatusBadge, Table, Tabs,
  useDebounced, useFetch,
} from '../components/ui';

const blank = { name: '', company: '', email: '', phone: '', address: '' };

function CustomerForm({ initial, onClose, onSaved }) {
  const { toast } = useUI();
  const [f, setF] = useState(initial ? { ...blank, ...initial } : blank);
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Required';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Invalid email';
    if (!/^\+?[0-9\s-]{7,20}$/.test(f.phone.trim())) e.phone = 'Invalid phone';
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = { name: f.name, company: f.company, email: f.email, phone: f.phone, address: f.address };
    if (await runAction(() => (initial ? api.put(`/customers/${initial.id}`, body) : api.post('/customers', body)), toast, initial ? 'Customer updated' : 'Customer added')) onSaved();
  };
  return (
    <Modal title={initial ? `Edit ${initial.customer_code}` : 'Add customer'} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save customer</button></>}>
      <div className="form-grid">
        <Field label="Customer name" error={errors.name}><input value={f.name} onChange={set('name')} /></Field>
        <Field label="Company name"><input value={f.company} onChange={set('company')} /></Field>
        <Field label="Email" error={errors.email}><input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone number" error={errors.phone}><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Address" full><textarea rows={2} value={f.address} onChange={set('address')} /></Field>
      </div>
    </Modal>
  );
}

function CustomerDetail({ id, onClose }) {
  const { data } = useFetch(`/customers/${id}`);
  const { money } = useAuth();
  const [tab, setTab] = useState('active');
  return (
    <Modal title={data ? data.name : 'Customer'} onClose={onClose} size="modal-lg">
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <div className="detail-hero"><div className="entity-icon"><Building2 size={20} /></div><div><strong>{data.company || data.name}</strong><div className="muted mono">{data.customer_code}</div></div></div>
          <DetailGrid items={[
            ['Email', data.email], ['Phone', data.phone], ['Address', data.address || '—'], ['Total orders', data.total_orders],
            data.total_payments != null ? ['Total payments', money(data.total_payments)] : null,
            data.outstanding != null ? ['Outstanding', money(data.outstanding)] : null, ['Customer since', fmtDate(data.created_at)],
          ]} />
          <Tabs value={tab} onChange={setTab} tabs={[{ value: 'active', label: 'Active loads', count: data.active_loads.length }, { value: 'previous', label: 'Previous loads', count: data.previous_loads.length }]} />
          <Table rows={tab === 'active' ? data.active_loads : data.previous_loads} empty={<EmptyState title="No loads" />}
            columns={[
              { key: 'load_code', label: 'Load', render: (l) => <span className="mono">{l.load_code}</span> },
              { key: 'route', label: 'Route', render: (l) => `${l.pickup_location} → ${l.delivery_location}` },
              { key: 'pickup_date', label: 'Pickup', render: (l) => fmtDate(l.pickup_date) },
              { key: 'price', label: 'Price', render: (l) => money(l.price) },
              { key: 'status', label: 'Status', render: (l) => <StatusBadge status={l.status} /> },
            ]} />
        </>
      )}
    </Modal>
  );
}

export default function Customers() {
  const { can, money } = useAuth();
  const { toast, confirm } = useUI();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/customers', { q: dq });
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const manage = can('customers.manage');
  const showMoney = can('payments.view');

  const del = async (c) => {
    if (!(await confirm({ title: 'Delete customer?', message: `${c.name} will be permanently removed.` }))) return;
    if (await runAction(() => api.delete(`/customers/${c.id}`), toast, 'Customer deleted')) reload();
  };

  return (
    <div className="page">
      <PageHeader icon={Users} title="Customer Management" subtitle="Shippers you move freight for, with their order and payment history.">
        {manage && <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} /> Add Customer</button>}
      </PageHeader>
      <div className="toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search name, company, email, phone…" /></div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} onRowClick={(c) => setViewing(c.id)} empty={<EmptyState title="No customers found" />}
          columns={[
            { key: 'customer_code', label: 'Customer ID', render: (c) => <span className="mono">{c.customer_code}</span> },
            { key: 'name', label: 'Customer', render: (c) => <><strong>{c.name}</strong><div className="muted small">{c.company}</div></> },
            { key: 'email', label: 'Contact', render: (c) => <><div>{c.email}</div><small className="muted">{c.phone}</small></> },
            { key: 'address', label: 'Address', render: (c) => <span className="ellipsis">{c.address || '—'}</span> },
            { key: 'total_orders', label: 'Orders', render: (c) => <>{c.total_orders}{c.active_orders ? <small className="muted"> ({c.active_orders} open)</small> : null}</> },
            showMoney && { key: 'total_payments', label: 'Total Payments', render: (c) => <>{money(c.total_payments)}{c.outstanding > 0 && <div className="small text-amber">{money(c.outstanding)} due</div>}</> },
            { key: 'a', label: '', className: 'right', render: (c) => (
              <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" title="View" onClick={() => setViewing(c.id)}><Eye size={16} /></button>
                {manage && <button className="icon-btn" title="Edit" onClick={() => setEditing(c)}><Pencil size={16} /></button>}
                {manage && <button className="icon-btn danger" title="Delete" onClick={() => del(c)}><Trash2 size={16} /></button>}
              </div>) },
          ].filter(Boolean)} />
      </div>
      {editing && <CustomerForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {viewing && <CustomerDetail id={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
