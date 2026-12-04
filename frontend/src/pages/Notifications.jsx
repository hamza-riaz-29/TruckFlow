import { useState } from 'react';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, fmtDateTime, PageHeader, Spinner, timeAgo, useFetch } from '../components/ui';

export default function Notifications() {
  const { isAdmin } = useAuth();
  const { data, loading, reload } = useFetch('/notifications', { limit: 200 });
  const [type, setType] = useState('');
  const items = (data?.items || []).filter((n) => !type || n.type === type);
  const present = [...new Set((data?.items || []).map((n) => n.type))];

  return (
    <div className="page narrow">
      <PageHeader icon={Bell} title="Notifications" subtitle={`${data?.unread || 0} unread`}>
        <button className="btn btn-ghost" onClick={() => api.post('/notifications/read-all').then(reload)}><CheckCheck size={17} /> Mark all read</button>
      </PageHeader>
      <div className="chips">
        <button className={`chip ${!type ? 'active' : ''}`} onClick={() => setType('')}>All</button>
        {present.map((t) => <button key={t} className={`chip ${type === t ? 'active' : ''}`} onClick={() => setType(t)}>{data.types[t] || t}</button>)}
      </div>
      {loading && !data ? <Spinner /> : !items.length ? <EmptyState title="No notifications" /> : (
        <div className="card flush notif-page">
          {items.map((n) => (
            <div key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => !n.read && api.post(`/notifications/${n.id}/read`).then(reload)}>
              <span className={`notif-dot type-${n.type}`} />
              <div className="grow">
                <strong>{n.title}</strong>
                <p>{n.message}</p>
                <small title={fmtDateTime(n.created_at)}>{timeAgo(n.created_at)} · {data.types[n.type] || n.type}</small>
              </div>
              <button className="icon-btn" title={isAdmin ? 'Delete for everyone' : 'Dismiss'} onClick={(e) => { e.stopPropagation(); api.delete(`/notifications/${n.id}`).then(reload); }}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
