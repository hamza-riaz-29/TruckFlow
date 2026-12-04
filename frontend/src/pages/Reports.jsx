import { useState } from 'react';
import { FileSpreadsheet, FileText, History, Trash2 } from 'lucide-react';
import api, { download, errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { EmptyState, ErrorBox, PageHeader, runAction, SearchBox, StatusBadge, Table, useDebounced, useFetch } from '../components/ui';

const MONEY_KEYS = ['amount', 'amount_paid', 'billed', 'received'];

export default function Reports() {
  const { can, money, isAdmin } = useAuth();
  const { toast, confirm } = useUI();
  const { data: types } = useFetch('/reports/types');
  const [type, setType] = useState('deliveries');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState([]);
  const dq = useDebounced(q);
  const params = { type, q: dq, date_from: from, date_to: to };
  const { data, loading, error, reload } = useFetch('/reports', params);

  const exp = (format) => download('/reports/export', { ...params, format }).catch((e) => toast(errMsg(e), 'error'));
  const delSel = async () => {
    if (!(await confirm({ title: `Delete ${selected.length} record(s)?`, message: 'Selected history records will be permanently removed.' }))) return;
    if (await runAction(() => api.post('/reports/delete', { type, ids: selected }), toast, 'Records deleted')) { setSelected([]); reload(); }
  };

  const columns = (data?.columns || []).map((c) => ({
    key: c.key, label: c.label,
    render: (r) => {
      const v = r[c.key];
      if (c.key === 'status') return <StatusBadge status={v} />;
      if (MONEY_KEYS.includes(c.key)) return money(v);
      if (['load_code', 'dispatch_code', 'payment_code'].includes(c.key)) return <span className="mono">{v}</span>;
      return v === null || v === undefined || v === '' ? '—' : String(v);
    },
  }));

  return (
    <div className="page">
      <PageHeader icon={History} title={isAdmin ? 'Reports' : 'History & Reports'}
        subtitle={isAdmin ? 'System-wide history, activity and financial reports.' : 'Your completed and cancelled work, activity summaries and reports.'}>
        {can('reports.export') && (
          <>
            <button className="btn btn-ghost" onClick={() => exp('csv')}><FileSpreadsheet size={17} /> Export CSV</button>
            <button className="btn btn-primary" onClick={() => exp('pdf')}><FileText size={17} /> Export PDF</button>
          </>
        )}
      </PageHeader>
      <div className="chips">
        {(types || []).map((t) => (
          <button key={t.key} className={`chip ${type === t.key ? 'active' : ''}`} onClick={() => { setType(t.key); setSelected([]); }}>{t.label}</button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search records…" />
        <div className="date-range">
          <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          {(from || to) && <button className="btn btn-ghost btn-sm" onClick={() => { setFrom(''); setTo(''); }}>Clear</button>}
        </div>
      </div>
      {data && (
        <div className="report-bar">
          <span className="muted">{data.rows.length} record(s){data.scope === 'own' ? ' · showing records you dispatched' : ''}</span>
          {data.deletable && selected.length > 0 && <button className="btn btn-danger btn-sm" onClick={delSel}><Trash2 size={15} /> Delete {selected.length} selected</button>}
        </div>
      )}
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data?.rows} columns={columns} rowKey={data?.rows?.[0]?.id ? 'id' : data?.columns?.[0]?.key}
          selectable={data?.deletable} selected={selected} onSelect={setSelected}
          empty={<EmptyState title="No records for this filter" />} />
      </div>
    </div>
  );
}
