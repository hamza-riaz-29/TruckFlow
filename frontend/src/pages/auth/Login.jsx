import { useState } from 'react';
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, LogIn, ShieldCheck } from 'lucide-react';
import AuthLayout from './AuthLayout';
import { useAuth } from '../../context/AuthContext';
import { errMsg } from '../../api/client';
import { LogoMark } from '../../components/Logo';

// Seeded demo accounts (see README). Only rendered in development builds (`npm run dev`).
const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'admin@truckflow.com', password: 'Admin@12345', admin: true },
  { label: 'Admin', email: 'ayesha.admin@truckflow.com', password: 'Admin@123', admin: true },
  { label: 'Dispatcher', email: 'dispatcher@truckflow.com', password: 'Dispatch@123', admin: false },
  { label: 'Dispatcher', email: 'sana@truckflow.com', password: 'Dispatch@123', admin: false },
];

export default function Login({ admin = false }) {
  const { login, user, settings } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ email: '', password: '', remember: true });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={user.role === 'admin' ? '/admin' : '/app'} replace />;

  const validate = () => {
    const e = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email address';
    if (!form.password) e.password = 'Password is required';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setError('');
    if (!validate()) return;
    setBusy(true);
    try {
      const u = await login(form.email, form.password, form.remember, admin ? 'admin' : 'user');
      const from = loc.state?.from;
      if (u.role === 'admin') nav(admin && from?.startsWith('/admin') ? from : '/admin', { replace: true });
      else nav(from?.startsWith('/app') ? from : '/app', { replace: true });
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  return (
    <AuthLayout admin={admin}>
      <div className="auth-head">
        <LogoMark size={44} />
        {admin && <span className="panel-chip"><ShieldCheck size={13} /> Admin Panel</span>}
        <h1>{admin ? 'Admin sign in' : 'Welcome back'}</h1>
        <p className="muted">{admin ? 'Authorised administrators only.' : 'Log in to your dispatch dashboard.'}</p>
      </div>
      {loc.state?.denied && <div className="alert alert-error">You don't have access to the Admin Panel.</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <form onSubmit={submit} noValidate className="form-stack">
        <label className={`field ${errors.email ? 'has-error' : ''}`}>
          <span className="field-label">Email address</span>
          <input type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" />
          {errors.email && <span className="field-error">{errors.email}</span>}
        </label>
        <label className={`field ${errors.password ? 'has-error' : ''}`}>
          <span className="field-label">Password</span>
          <div className="input-icon">
            <input type={show ? 'text' : 'password'} autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />
            <button type="button" className="icon-btn sm" onClick={() => setShow(!show)} aria-label="Toggle password visibility">
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {errors.password && <span className="field-error">{errors.password}</span>}
        </label>
        <div className="row-between">
          <label className="check">
            <input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
            Remember me
          </label>
          <Link to="/forgot-password" className="link">Forgot password?</Link>
        </div>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : <LogIn size={18} />} {admin ? 'Sign in to Admin Panel' : 'Login'}
        </button>
      </form>
      <div className="auth-alt">
        {admin ? (
          <p className="muted">Dispatcher? <Link to="/login" className="link">Go to dispatcher login</Link></p>
        ) : (
          <>
            {settings.allow_signup !== false && (
              <p className="muted">Don't have an account? <Link to="/signup" className="link">Create one</Link></p>
            )}
            <p className="muted small"><Link to="/admin/login" className="link-subtle"><ShieldCheck size={13} /> Admin login</Link></p>
          </>
        )}
      </div>
      {import.meta.env.DEV && (
        <div className="demo-box">
          <span>Demo accounts · click to fill</span>
          <div className="demo-list">
            {DEMO_ACCOUNTS.filter((d) => d.admin === admin).map((d) => (
              <button key={d.email} type="button" className="demo-btn" onClick={() => { setErrors({}); setError(''); setForm({ ...form, email: d.email, password: d.password }); }}>
                <b>{d.label}</b><small>{d.email}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
