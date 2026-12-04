import { useState } from 'react';
import {
  Activity, Copy, Crown, KeyRound, Lock, Pencil, Plus, Power, ShieldCheck, ShieldMinus, ShieldPlus, Trash2, Users,
} from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import {
  DetailGrid, EmptyState, ErrorBox, Field, fmtDate, fmtDateTime, Modal, PageHeader, runAction, SearchBox, StatusBadge,
  Table, Tabs, useDebounced, useFetch,
} from '../../components/ui';
import { passwordIssues } from '../auth/Signup';

function UserForm({ initial, defaultRole, onClose, onSaved }) {
  const { toast } = useUI();
  const [f, setF] = useState(initial ? { ...initial, password: '' } : { full_name: '', email: '', phone: '', password: '', role: defaultRole, is_active: true });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    const e = {};
    if (f.full_name.trim().length < 2) e.full_name = 'Required';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Invalid email';
    if (!/^\+?[0-9\s-]{7,20}$/.test(f.phone.trim())) e.phone = 'Invalid phone';
    if (!initial) { const p = passwordIssues(f.password); if (p) e.password = p; }
    setErrors(e);
    if (Object.keys(e).length) return;
    const ok = await runAction(
      () => initial
        ? api.put(`/admin/users/${initial.id}`, { full_name: f.full_name, email: f.email, phone: f.phone })
        : api.post('/admin/users', { full_name: f.full_name, email: f.email, phone: f.phone, password: f.password, role: f.role, is_active: f.is_active }),
      toast, initial ? 'User updated' : `${f.role === 'admin' ? 'Admin' : 'Dispatcher'} account created`
    );
    if (ok) onSaved();
  };
  return (
    <Modal title={initial ? `Edit ${initial.full_name}` : defaultRole === 'admin' ? 'Create admin account' : 'Add user'} onClose={onClose}
      footer={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Full name" error={errors.full_name}><input value={f.full_name} onChange={set('full_name')} /></Field>
        <Field label="Email" error={errors.email}><input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone" error={errors.phone}><input value={f.phone} onChange={set('phone')} /></Field>
        {!initial && (
          <>
            <Field label="Initial password" error={errors.password} hint="Min 8 chars with letters & numbers"><input type="text" value={f.password} onChange={set('password')} /></Field>
            <Field label="Role">
              <select value={f.role} onChange={set('role')}><option value="dispatcher">Dispatcher</option><option value="admin">Admin</option></select>
            </Field>
            <label className="check field"><input type="checkbox" checked={f.is_active} onChange={set('is_active')} /> Account active</label>
          </>
        )}
      </div>
    </Modal>
  );
}

function PermissionsEditor({ user, onClose, onSaved }) {
  const { toast } = useUI();
  const { data } = useFetch('/admin/users/permissions');
  const [perms, setPerms] = useState(new Set(user.permissions));
  const toggle = (k) => { const n = new Set(perms); n.has(k) ? n.delete(k) : n.add(k); setPerms(n); };
  const groups = {};
  (data?.permissions || []).forEach((p) => { const g = p.key.split('.')[0]; (groups[g] = groups[g] || []).push(p); });
  const save = async () => {
    if (await runAction(() => api.put(`/admin/users/${user.id}/permissions`, { permissions: [...perms] }), toast, 'Permissions updated')) onSaved();
  };
  return (
    <Modal title={`Section access · ${user.full_name}`} onClose={onClose} size="modal-lg"
      footer={<>
        <button className="btn btn-ghost mr-auto" onClick={() => setPerms(new Set(data?.dispatcher_defaults || []))}>Reset to dispatcher defaults</button>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save permissions</button>
      </>}>
      <div className="alert alert-info"><Lock size={15} /> User management, admin roles, activity logs, system settings and deleting history are always admin-only and can't be granted.</div>
      <div className="perm-grid">
        {Object.entries(groups).map(([g, items]) => (
          <div key={g} className="perm-group">
            <h4>{g}</h4>
            {items.map((p) => (
              <label key={p.key} className="toggle-row">
                <span>{p.label}<small className="muted mono"> {p.key}</small></span>
                <span className="switch"><input type="checkbox" checked={perms.has(p.key)} onChange={() => toggle(p.key)} /><span className="switch-track"><span /></span></span>
              </label>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function UserActivity({ user, onClose }) {
  const { data } = useFetch(`/admin/users/${user.id}/activity`);
  return (
    <Modal title={`Activity · ${user.full_name}`} onClose={onClose} size="modal-lg">
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <DetailGrid items={[
            ['Role', data.user.is_super ? 'Super Admin' : data.user.role], ['Status', data.user.is_active ? 'Active' : 'Inactive'],
            ['Joined', fmtDate(data.user.created_at)], ['Last login', fmtDateTime(data.user.last_login)],
            ['Loads created', data.summary.loads_created], ['Dispatches created', data.summary.dispatches_created],
          ]} />
          <h4 className="section-title">Recent actions ({data.summary.actions_logged})</h4>
          {data.logs.length ? (
            <div className="list">{data.logs.map((l) => (
              <div key={l.id} className="list-row"><div className="list-main"><span>{l.action}</span><small className="muted">{fmtDateTime(l.created_at)}</small></div><span className="chip static">{l.category}</span></div>
            ))}</div>
          ) : <p className="muted">No activity recorded.</p>}
        </>
      )}
    </Modal>
  );
}

export default function UserManagement({ role }) {
  const adminsPage = role === 'admin';
  const { user: me } = useAuth();
  const { toast, confirm } = useUI();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState(adminsPage ? 'admin' : '');
  const [status, setStatus] = useState('');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch('/admin/users', { q: dq, role: tab, status });
  const [editing, setEditing] = useState(null);
  const [perm, setPerm] = useState(null);
  const [act, setAct] = useState(null);
  const [tempPw, setTempPw] = useState(null);

  const toggleActive = async (u) => {
    if (!u.is_active || await confirm({ title: 'Deactivate account?', message: `${u.full_name} will be signed out and unable to log in.`, confirmText: 'Deactivate' })) {
      if (await runAction(() => api.patch(`/admin/users/${u.id}/status`, { is_active: !u.is_active }), toast, u.is_active ? 'Account deactivated' : 'Account activated')) reload();
    }
  };
  const changeRole = async (u, r) => {
    const msg = r === 'admin' ? `${u.full_name} will get full system authority.` : `${u.full_name} will lose Admin privileges and become a Dispatcher.`;
    if (!(await confirm({ title: r === 'admin' ? 'Grant Admin role?' : 'Remove Admin privileges?', message: msg, confirmText: 'Confirm', danger: r !== 'admin' }))) return;
    if (await runAction(() => api.patch(`/admin/users/${u.id}/role`, { role: r }), toast, 'Role updated')) reload();
  };
  const del = async (u) => {
    if (!(await confirm({ title: 'Delete user?', message: `${u.full_name} (${u.email}) will be permanently deleted.` }))) return;
    if (await runAction(() => api.delete(`/admin/users/${u.id}`), toast, 'User deleted')) reload();
  };
  const resetPw = async (u) => {
    if (!(await confirm({ title: 'Reset password?', message: `A new temporary password will be generated for ${u.full_name}. Their current sessions will end.`, confirmText: 'Reset password', danger: false }))) return;
    try {
      const { data: r } = await api.post(`/admin/users/${u.id}/reset-password`, {});
      setTempPw({ user: u, pw: r.temporary_password });
    } catch (e) { toast(errMsg(e), 'error'); }
  };

  const isSelf = (u) => u.id === me.id;

  return (
    <div className="page">
      <PageHeader icon={adminsPage ? ShieldCheck : Users} title={adminsPage ? 'Admin Management' : 'User Management'}
        subtitle={adminsPage ? 'Assign roles, create admins and control who has full authority.' : 'All registered accounts — activate, edit, reset passwords and set section access.'}>
        <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} /> {adminsPage ? 'Create Admin' : 'Add User'}</button>
      </PageHeader>
      <div className="toolbar">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: '', label: 'All' }, { value: 'dispatcher', label: 'Dispatchers' }, { value: 'admin', label: 'Admins' }]} />
        <SearchBox value={q} onChange={setQ} placeholder="Search by name or email…" />
        <select className="select-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
          <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="card flush">
        <Table loading={loading} rows={data} empty={<EmptyState title="No users found" />}
          columns={[
            { key: 'full_name', label: 'User', render: (u) => (
              <div className="user-cell">
                <span className="avatar">{u.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
                <div><strong>{u.full_name} {u.is_super && <Crown size={13} className="text-amber" title="Super Admin" />}{isSelf(u) && <small className="muted"> (you)</small>}</strong><div className="muted small">{u.email}</div></div>
              </div>) },
            { key: 'phone', label: 'Phone' },
            { key: 'role', label: 'Role / Access', render: (u) => <div className="stack-cell"><StatusBadge status={u.is_super ? 'Super Admin' : u.role} tone={u.role === 'admin' ? 'purple' : 'blue'} /><small className="muted">{u.role === 'admin' ? 'Full access' : `${u.permissions.length} permissions`}</small></div> },
            { key: 'is_active', label: 'Status', render: (u) => <StatusBadge status={u.is_active ? 'Active' : 'Inactive'} /> },
            { key: 'created_at', label: 'Joined / Last login', render: (u) => <><div>{fmtDate(u.created_at)}</div><small className="muted">{u.last_login ? `Last seen ${fmtDateTime(u.last_login)}` : 'Never logged in'}</small></> },
            { key: 'a', label: '', className: 'right', render: (u) => {
              const protectedSuper = u.is_super && !me.is_super;
              return (
                <div className="row-actions">
                  <button className="icon-btn" title="View activity" onClick={() => setAct(u)}><Activity size={16} /></button>
                  {!protectedSuper && <button className="icon-btn" title="Edit" onClick={() => setEditing(u)}><Pencil size={16} /></button>}
                  {u.role === 'dispatcher' && <button className="icon-btn" title="Section permissions" onClick={() => setPerm(u)}><Lock size={16} /></button>}
                  {!protectedSuper && <button className="icon-btn" title="Reset password" onClick={() => resetPw(u)}><KeyRound size={16} /></button>}
                  {!u.is_super && !isSelf(u) && (u.role === 'dispatcher'
                    ? <button className="icon-btn" title="Make Admin" onClick={() => changeRole(u, 'admin')}><ShieldPlus size={16} /></button>
                    : <button className="icon-btn warn" title="Remove Admin privileges" onClick={() => changeRole(u, 'dispatcher')}><ShieldMinus size={16} /></button>)}
                  {!u.is_super && !isSelf(u) && <button className={`icon-btn ${u.is_active ? 'warn' : 'ok'}`} title={u.is_active ? 'Deactivate' : 'Activate'} onClick={() => toggleActive(u)}><Power size={16} /></button>}
                  {!u.is_super && !isSelf(u) && <button className="icon-btn danger" title="Delete" onClick={() => del(u)}><Trash2 size={16} /></button>}
                </div>);
            } },
          ]} />
      </div>
      <p className="muted small"><Crown size={12} className="text-amber" /> The primary Super Admin cannot be deleted, deactivated or demoted, and only the Super Admin can edit it.</p>
      {editing && <UserForm initial={editing === 'new' ? null : editing} defaultRole={adminsPage ? 'admin' : 'dispatcher'} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {perm && <PermissionsEditor user={perm} onClose={() => setPerm(null)} onSaved={() => { setPerm(null); reload(); }} />}
      {act && <UserActivity user={act} onClose={() => setAct(null)} />}
      {tempPw && (
        <Modal title="Temporary password" onClose={() => setTempPw(null)} footer={<button className="btn btn-primary" onClick={() => setTempPw(null)}>Done</button>}>
          <p className="muted">Share this with {tempPw.user.full_name} through a secure channel. It is shown only once; they'll be asked to change it.</p>
          <div className="temp-pw"><code>{tempPw.pw}</code><button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(tempPw.pw); toast('Copied'); }}><Copy size={14} /> Copy</button></div>
        </Modal>
      )}
    </div>
  );
}
