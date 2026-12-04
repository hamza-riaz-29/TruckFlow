import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BellRing, KeyRound, Settings, ShieldCheck, User } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { Field, fmtDate, fmtDateTime, PageHeader, Tabs, useFetch } from '../components/ui';
import { passwordIssues, PasswordMeter } from './auth/Signup';

export default function Profile({ defaultTab = 'profile' }) {
  const { user, setUser, updateToken, can } = useAuth();
  const { toast } = useUI();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || defaultTab;
  const [f, setF] = useState({ full_name: user.full_name, email: user.email, phone: user.phone });
  const [prefs, setPrefs] = useState(user.notification_prefs || {});
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const { data: notifMeta } = useFetch('/notifications', { limit: 1 });
  useEffect(() => setF({ full_name: user.full_name, email: user.email, phone: user.phone }), [user]);

  const saveProfile = async (extra = {}) => {
    try {
      const { data } = await api.put('/auth/me', { ...f, notification_prefs: prefs, ...extra });
      setUser(data);
      toast('Saved successfully');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  const changePw = async (e) => {
    e.preventDefault();
    const issue = passwordIssues(pw.new_password);
    if (issue) return toast(issue, 'error');
    if (pw.new_password !== pw.confirm_password) return toast('Passwords do not match', 'error');
    try {
      const { data } = await api.post('/auth/change-password', pw);
      updateToken(data.token);
      setUser({ ...user, must_change_password: false });
      setPw({ current_password: '', new_password: '', confirm_password: '' });
      toast('Password changed. Other sessions have been signed out.');
    } catch (err) {
      toast(errMsg(err), 'error');
    }
  };

  const types = Object.entries(notifMeta?.types || {}).filter(([k]) => can('payments.view') || !k.startsWith('payment'));

  return (
    <div className="page narrow">
      <PageHeader icon={User} title="My Account" subtitle="Your profile, preferences and security." />
      {user.must_change_password && <div className="alert alert-info">An administrator reset your password. Please choose a new one below.</div>}
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} tabs={[
        { value: 'profile', label: 'My Profile', icon: User }, { value: 'settings', label: 'Account Settings', icon: Settings },
        { value: 'password', label: 'Change Password', icon: KeyRound },
      ]} />
      {tab === 'profile' && (
        <div className="card">
          <div className="profile-hero">
            <span className="avatar xl">{user.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
            <div>
              <h2>{user.full_name}</h2>
              <p className="muted">{user.email}</p>
              <span className={`badge badge-${user.role === 'admin' ? 'purple' : 'blue'}`}><i />{user.is_super ? 'Super Admin' : user.role === 'admin' ? 'Admin' : 'Dispatcher'}</span>
            </div>
          </div>
          <div className="form-grid">
            <Field label="Full name"><input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
            <Field label="Email address"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Phone number"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Member since"><input value={fmtDate(user.created_at)} disabled /></Field>
          </div>
          <div className="form-foot"><span className="muted small">Last login {fmtDateTime(user.last_login)}</span><button className="btn btn-primary" onClick={() => saveProfile()}>Save changes</button></div>
        </div>
      )}
      {tab === 'settings' && (
        <>
          <div className="card">
            <div className="card-head"><h3><BellRing size={17} /> Notification preferences</h3></div>
            <p className="muted small">Choose which alerts appear in your notification bell.</p>
            <div className="toggle-list">
              {types.map(([k, label]) => (
                <label key={k} className="toggle-row">
                  <span>{label}</span>
                  <span className="switch">
                    <input type="checkbox" checked={prefs[k] !== false} onChange={(e) => setPrefs({ ...prefs, [k]: e.target.checked })} />
                    <span className="switch-track"><span /></span>
                  </span>
                </label>
              ))}
            </div>
            <div className="form-foot"><span /><button className="btn btn-primary" onClick={() => saveProfile()}>Save preferences</button></div>
          </div>
          <div className="card">
            <div className="card-head"><h3><ShieldCheck size={17} /> Your access</h3></div>
            <p className="muted small">{user.role === 'admin' ? 'Admins have full access to every section.' : 'Permissions granted to your dispatcher account by an administrator:'}</p>
            <div className="perm-chips">{user.permissions.map((p) => <span key={p} className="chip static">{p}</span>)}</div>
          </div>
        </>
      )}
      {tab === 'password' && (
        <form className="card form-stack" onSubmit={changePw}>
          <Field label="Current password"><input type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} autoComplete="current-password" /></Field>
          <Field label="New password"><input type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} autoComplete="new-password" /></Field>
          <PasswordMeter value={pw.new_password} />
          <Field label="Confirm new password"><input type="password" value={pw.confirm_password} onChange={(e) => setPw({ ...pw, confirm_password: e.target.value })} autoComplete="new-password" /></Field>
          <div className="form-foot"><span className="muted small">Changing your password signs out your other sessions.</span><button className="btn btn-primary">Update password</button></div>
        </form>
      )}
    </div>
  );
}
