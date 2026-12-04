import { useState } from 'react';
import { FileClock, FileSpreadsheet } from 'lucide-react';
import { download, errMsg } from '../../api/client';
import { useUI } from '../../context/UIContext';
import { EmptyState, ErrorBox, PageHeader, SearchBox, Table, useDebounced, useFetch } from '../../components/ui';

export default function ActivityLogs() {
  const { toast } = useUI();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const dq = useDebounced(q);
  const params = { q: dq, category, date_from: from, date_to: to };
  const { data, loading, error, reload } = useFetch('/admin/activity', params);

  return (
    <div className="page">
      <PageHeader icon={FileClock} title="Activity Logs" subtitle="Logins, registrations, assignments, dispatch and payment updates, and account changes.">
        <button className="btn btn-ghost" onClick={() => download('/admin/activity', { ...params, export: 'csv', limit: 5000 }).catch((e) => toast(errMsg(e), 'error'))}><FileSpreadsheet size={17} /> Export CSV</button>
      </PageHeader>
      <div className="chips">
        <button className={`chip ${!category ? 'active' : ''}`} onClick={() => setCategory('')}>All</button>
        {(data?.categories || []).map((c) => <button key={c} className={`chip ${category === c ? 'active' : ''}`} onClick={() => setCategory(c)}>{c}</button>)}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search user or action…" />
        <div className="date-range">
          <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data?.items} empty={<EmptyState title="No activity found" />}
          columns={[
            { key: 'date', label: 'Date', render: (a) => new Date(a.created_at).toLocaleDateString() },
            { key: 'time', label: 'Time', render: (a) => new Date(a.created_at).toLocaleTimeString() },
            { key: 'user_name', label: 'User', render: (a) => <><strong>{a.user_name}</strong><div className="muted small">{a.user_email}</div></> },
            { key: 'role', label: 'Role', render: (a) => <span className="chip static">{a.role}</span> },
            { key: 'category', label: 'Category', render: (a) => <span className={`cat cat-${a.category}`}>{a.category}</span> },
            { key: 'action', label: 'Action Performed' },
          ]} />
      </div>
    </div>
  );
}
