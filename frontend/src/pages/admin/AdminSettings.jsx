import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Building2, KeyRound, LogOut, Settings, ShieldCheck, User } from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { Field, PageHeader, Spinner, useFetch } from '../../components/ui';

export default function AdminSettings() {
  const { setSettings, logout } = useAuth();
  const { toast } = useUI();
  const nav = useNavigate();
  const { data, loading } = useFetch('/admin/settings');
  const { data: perms } = useFetch('/admin/users/permissions');
  const [s, setS] = useState(null);
  useEffect(() => { if (data) setS(data.settings); }, [data]);

  if (loading || !s) return <Spinner />;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleNotif = (k) => setS({ ...s, enabled_notifications: s.enabled_notifications.includes(k) ? s.enabled_notifications.filter((x) => x !== k) : [...s.enabled_notifications, k] });

  const save = async () => {
    try {
      const { data: r } = await api.put('/admin/settings', {
        ...s, payment_due_days: Number(s.payment_due_days), license_alert_days: Number(s.license_alert_days), maintenance_alert_days: Number(s.maintenance_alert_days),
      });
      setSettings((old) => ({ ...old, ...r.settings }));
      toast('Settings saved');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <div className="page narrow">
      <PageHeader icon={Settings} title="Admin Settings" subtitle="System configuration, notification rules and permission defaults.">
        <button className="btn btn-primary" onClick={save}>Save settings</button>
      </PageHeader>
      <div className="settings-links">
        <button className="card link-card" onClick={() => nav('/admin/profile')}><User size={20} /><div><strong>Admin profile</strong><small className="muted">Name, email, phone</small></div></button>
        <button className="card link-card" onClick={() => nav('/admin/profile?tab=password')}><KeyRound size={20} /><div><strong>Change password</strong><small className="muted">Update your credentials</small></div></button>
        <button className="card link-card danger" onClick={async () => { await logout(); nav('/admin/login'); }}><LogOut size={20} /><div><strong>Logout</strong><small className="muted">End this admin session</small></div></button>
      </div>
      <div className="card">
        <div className="card-head"><h3><Building2 size={17} /> System settings</h3></div>
        <div className="form-grid">
          <Field label="Company name"><input value={s.company_name} onChange={set('company_name')} /></Field>
          <Field label="Currency code"><input value={s.currency} onChange={set('currency')} maxLength={8} /></Field>
          <Field label="Support email"><input value={s.support_email} onChange={set('support_email')} /></Field>
          <Field label="Support phone"><input value={s.support_phone} onChange={set('support_phone')} /></Field>
          <Field label="Invoice due after (days)"><input type="number" min="1" value={s.payment_due_days} onChange={set('payment_due_days')} /></Field>
          <Field label="License expiry alert (days before)"><input type="number" min="1" value={s.license_alert_days} onChange={set('license_alert_days')} /></Field>
          <Field label="Maintenance reminder (days before)"><input type="number" min="1" value={s.maintenance_alert_days} onChange={set('maintenance_alert_days')} /></Field>
          <label className="toggle-row field">
            <span>Allow public sign-up<small className="muted"> — new users join as Dispatchers</small></span>
            <span className="switch"><input type="checkbox" checked={s.allow_signup} onChange={set('allow_signup')} /><span className="switch-track"><span /></span></span>
          </label>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3><BellRing size={17} /> Notification settings</h3></div>
        <p className="muted small">Turn system-wide notification types on or off. Disabled types are not generated for anyone.</p>
        <div className="toggle-list two-col">
          {Object.entries(data.notification_types).map(([k, label]) => (
            <label key={k} className="toggle-row">
              <span>{label}</span>
              <span className="switch"><input type="checkbox" checked={s.enabled_notifications.includes(k)} onChange={() => toggleNotif(k)} /><span className="switch-track"><span /></span></span>
            </label>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3><ShieldCheck size={17} /> User permissions</h3></div>
        <p className="muted small">Default access for new Dispatcher accounts. Adjust individual users from <a className="link" onClick={() => nav('/admin/users')}>User Management</a> → lock icon.</p>
        <div className="perm-chips">{(perms?.permissions || []).map((p) => (
          <span key={p.key} className={`chip static ${perms.dispatcher_defaults.includes(p.key) ? 'on' : 'off'}`}>{p.label}</span>
        ))}</div>
        <p className="muted small mt">Always admin-only: user & admin management, role changes, activity logs, system settings, deleting history and payment records.</p>
      </div>
    </div>
  );
}
