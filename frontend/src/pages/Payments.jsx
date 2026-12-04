import { useState } from 'react';
import { AlertCircle, Banknote, CheckCircle2, Clock, CreditCard, FileDown, FilePlus2, Pencil, Trash2, Wallet } from 'lucide-react';
import api, { download, errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { BarsChart, ChartCard } from '../components/Charts';
import {
  EmptyState, ErrorBox, Field, fmtDate, Modal, PageHeader, runAction, SearchBox, StatCard, StatusBadge, Table,
  toInputDate, useDebounced, useFetch, useOptions,
} from '../components/ui';

function RecordPayment({ p, onClose, onSaved }) {
  const { toast } = useUI();
  const { money } = useAuth();
  const opts = useOptions();
  const [f, setF] = useState({ amount: p.balance, method: 'Bank Transfer', payment_date: toInputDate(new Date()), reference: '' });
  const save = async () => {
    if (!(Number(f.amount) > 0)) return toast('Enter an amount', 'error');
    if (await runAction(() => api.post(`/payments/${p.id}/record`, { ...f, amount: Number(f.amount) }), toast, 'Payment recorded')) onSaved();
  };
  return (
    <Modal title={`Record payment · ${p.payment_code}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Record payment</button></>}>
      <p className="muted">{p.customer_name} · Load {p.load_code} · Outstanding <b>{money(p.balance)}</b></p>
      <div className="form-grid">
        <Field label="Amount"><input type="number" min="0" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Payment method"><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{opts.payment_methods.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Payment date"><input type="date" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} /></Field>
        <Field label="Reference / transaction no."><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function EditPayment({ p, onClose, onSaved }) {
  const { toast } = useUI();
  const [f, setF] = useState({ amount: p.amount, due_date: toInputDate(p.due_date), notes: p.notes || '' });
  const save = async () => {
    if (await runAction(() => api.put(`/payments/${p.id}`, { ...f, amount: Number(f.amount) }), toast, 'Payment updated')) onSaved();
  };
  return (
    <Modal title={`Edit invoice · ${p.payment_code}`} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Total amount"><input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        <Field label="Notes" full><textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function NewInvoice({ onClose, onSaved, invoiced }) {
  const { toast } = useUI();
  const { money } = useAuth();
  const { data: loads } = useFetch('/loads');
  const [loadId, setLoadId] = useState('');
  const [due, setDue] = useState('');
  const eligible = (loads || []).filter((l) => l.status !== 'Cancelled' && !invoiced.has(l.id));
  const save = async () => {
    if (!loadId) return toast('Select a load', 'error');
    if (await runAction(() => api.post('/payments', { load_id: loadId, due_date: due || null }), toast, 'Invoice created')) onSaved();
  };
  return (
    <Modal title="Generate invoice" onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Create invoice</button></>}>
      <p className="muted">Invoices are created automatically when a load is delivered. Use this to bill a load early.</p>
      <Field label="Load">
        <select value={loadId} onChange={(e) => setLoadId(e.target.value)}>
          <option value="">— Select load without an invoice —</option>
          {eligible.map((l) => <option key={l.id} value={l.id}>{l.load_code} · {l.customer_name} · {money(l.price)} ({l.status})</option>)}
        </select>
      </Field>
      <Field label="Due date (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
    </Modal>
  );
}

export default function Payments() {
  const { can, money, isAdmin } = useAuth();
  const { toast, confirm } = useUI();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/payments', { q: dq, status });
  const { data: sum, reload: reloadSum } = useFetch('/payments/summary');
  const { data: byUser } = useFetch(isAdmin ? '/admin/finance/user-revenue' : null);
  const [rec, setRec] = useState(null);
  const [edit, setEdit] = useState(null);
  const [creating, setCreating] = useState(false);
  const manage = can('payments.manage');
  const refresh = () => { reload(); reloadSum(); };

  const del = async (p) => {
    if (!(await confirm({ title: 'Delete payment record?', message: `${p.payment_code} and its transaction history will be removed.` }))) return;
    if (await runAction(() => api.delete(`/payments/${p.id}`), toast, 'Payment deleted')) refresh();
  };
  const invoice = (p) => download(`/payments/${p.id}/invoice`).catch((e) => toast(errMsg(e), 'error'));

  return (
    <div className="page">
      <PageHeader icon={CreditCard} title="Payments & Revenue" subtitle="Invoices, receipts and outstanding balances for every load.">
        {manage && <button className="btn btn-primary" onClick={() => setCreating(true)}><FilePlus2 size={17} /> Generate Invoice</button>}
      </PageHeader>
      {sum && (
        <div className="stats-grid four">
          <StatCard icon={Wallet} label="Total revenue (received)" value={money(sum.total_revenue)} hint={`${money(sum.total_billed)} billed`} />
          <StatCard icon={CheckCircle2} tone="green" label="Paid invoices" value={sum.paid_count} />
          <StatCard icon={Clock} tone="amber" label="Pending payments" value={money(sum.pending_amount)} hint={`${sum.pending_count} invoices`} onClick={() => setStatus('Pending')} />
          <StatCard icon={AlertCircle} tone="red" label="Overdue" value={money(sum.overdue_amount)} hint={`${sum.overdue_count} invoices`} onClick={() => setStatus('Overdue')} />
        </div>
      )}
      {sum && (
        <div className="grid-charts">
          <ChartCard title="Monthly revenue" subtitle="Received vs billed" className="span-2">
            <BarsChart data={sum.monthly} x="month" money={money} bars={[{ key: 'received', name: 'Received' }, { key: 'billed', name: 'Billed' }]} />
          </ChartCard>
          <div className="card">
            <div className="card-head"><h3>Received by method</h3></div>
            <div className="method-bars">
              {sum.by_method.map((m) => (
                <div key={m.method}><div className="row-between"><span><Banknote size={14} /> {m.method}</span><b>{money(m.amount)}</b></div>
                  <div className="progress"><span style={{ width: `${(m.amount / (sum.total_revenue || 1)) * 100}%` }} /></div></div>
              ))}
            </div>
          </div>
          {byUser && (
            <div className="card">
              <div className="card-head"><h3>User-wise revenue</h3><span className="muted small">by load creator</span></div>
              <div className="list">
                {byUser.map((u) => (
                  <div key={u.user} className="list-row"><div className="list-main"><strong>{u.user}</strong><small className="muted">{u.loads} loads</small></div><div className="list-side"><b>{money(u.billed)}</b><small className="muted">{money(u.received)} received</small></div></div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="chips">
        {['', 'Paid', 'Pending', 'Overdue'].map((s) => <button key={s || 'all'} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setStatus(s)}>{s || 'All payments'}</button>)}
      </div>
      <div className="toolbar"><SearchBox value={q} onChange={setQ} placeholder="Search payment ID, load, customer…" /></div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} empty={<EmptyState title="No payments found" />}
          columns={[
            { key: 'payment_code', label: 'Payment ID', render: (p) => <span className="mono">{p.payment_code}</span> },
            { key: 'customer_name', label: 'Customer' },
            { key: 'load_code', label: 'Load ID', render: (p) => <span className="mono">{p.load_code}</span> },
            { key: 'amount', label: 'Total Amount', render: (p) => <><b>{money(p.amount)}</b>{p.balance > 0 && p.amount_paid > 0 && <div className="small muted">{money(p.amount_paid)} paid</div>}</> },
            { key: 'payment_date', label: 'Payment Date', render: (p) => p.payment_date ? fmtDate(p.payment_date) : <small className="muted">due {fmtDate(p.due_date)}</small> },
            { key: 'method', label: 'Method', render: (p) => p.method || '—' },
            { key: 'status', label: 'Status', render: (p) => <StatusBadge status={p.status} /> },
            { key: 'a', label: '', className: 'right', render: (p) => (
              <div className="row-actions">
                {manage && p.balance > 0 && <button className="btn btn-primary btn-xs" onClick={() => setRec(p)}>Record</button>}
                <button className="icon-btn" title="Download invoice (PDF)" onClick={() => invoice(p)}><FileDown size={16} /></button>
                {manage && <button className="icon-btn" title="Edit" onClick={() => setEdit(p)}><Pencil size={16} /></button>}
                {isAdmin && <button className="icon-btn danger" title="Delete" onClick={() => del(p)}><Trash2 size={16} /></button>}
              </div>) },
          ]} />
      </div>
      {rec && <RecordPayment p={rec} onClose={() => setRec(null)} onSaved={() => { setRec(null); refresh(); }} />}
      {edit && <EditPayment p={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); refresh(); }} />}
      {creating && <NewInvoice invoiced={new Set((data || []).map((p) => p.load_id))} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); refresh(); }} />}
    </div>
  );
}
