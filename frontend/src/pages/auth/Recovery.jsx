import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, Loader2, Mail } from 'lucide-react';
import AuthLayout from './AuthLayout';
import api, { errMsg } from '../../api/client';
import { useUI } from '../../context/UIContext';
import { LogoMark } from '../../components/Logo';
import { passwordIssues, PasswordMeter } from './Signup';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid email address');
    setBusy(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { email });
      setRes(data);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-head">
        <LogoMark size={44} />
        <h1>Forgot password?</h1>
        <p className="muted">Enter your account email and we'll generate a secure reset link.</p>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {res ? (
        <div className="form-stack">
          <div className="alert alert-success">{res.message}</div>
          {res.dev_reset_link && (
            <div className="alert alert-info">
              <div>
                <strong>Development mode:</strong> no email server is configured, so here is the link that would be emailed:
                <a className="link break" href={res.dev_reset_link.replace(/^https?:\/\/[^/]+/, '')}>Open reset link</a>
              </div>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="form-stack" noValidate>
          <label className="field">
            <span className="field-label">Email address</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </label>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? <Loader2 className="spin" size={18} /> : <Mail size={18} />} Send reset link
          </button>
        </form>
      )}
      <div className="auth-alt"><p className="muted"><Link to="/login" className="link">Back to login</Link></p></div>
    </AuthLayout>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { toast } = useUI();
  const [f, setF] = useState({ new_password: '', confirm_password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const issue = passwordIssues(f.new_password);
    if (issue) return setError(issue);
    if (f.new_password !== f.confirm_password) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token: params.get('token') || '', ...f });
      toast('Password reset. Please log in.');
      nav('/login');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-head">
        <LogoMark size={44} />
        <h1>Set a new password</h1>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <form onSubmit={submit} className="form-stack" noValidate>
        <label className="field">
          <span className="field-label">New password</span>
          <input type="password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} />
        </label>
        <PasswordMeter value={f.new_password} />
        <label className="field">
          <span className="field-label">Confirm password</span>
          <input type="password" value={f.confirm_password} onChange={(e) => setF({ ...f, confirm_password: e.target.value })} />
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : <KeyRound size={18} />} Reset password
        </button>
      </form>
    </AuthLayout>
  );
}
