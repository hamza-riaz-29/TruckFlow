import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, UserPlus } from 'lucide-react';
import AuthLayout from './AuthLayout';
import api, { errMsg } from '../../api/client';
import { useUI } from '../../context/UIContext';
import { LogoMark } from '../../components/Logo';

export const passwordIssues = (pw) => {
  if (pw.length < 8) return 'At least 8 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Include both letters and numbers';
  return '';
};

export function PasswordMeter({ value }) {
  let s = 0;
  if (value.length >= 8) s++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) s++;
  if (/\d/.test(value)) s++;
  if (/[^A-Za-z0-9]/.test(value)) s++;
  const labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
  return (
    <div className="pw-meter" aria-label={`Password strength: ${labels[s]}`}>
      <div className="pw-bars">{[0, 1, 2, 3].map((i) => <span key={i} className={i < s ? `on s${s}` : ''} />)}</div>
      <small className="muted">{value ? labels[s] : ' '}</small>
    </div>
  );
}

export default function Signup() {
  const nav = useNavigate();
  const { toast } = useUI();
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '', confirm_password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const validate = () => {
    const e = {};
    if (f.full_name.trim().length < 2) e.full_name = 'Enter your full name';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email address';
    if (!/^\+?[0-9\s-]{7,20}$/.test(f.phone.trim())) e.phone = 'Enter a valid phone number';
    const pw = passwordIssues(f.password);
    if (pw) e.password = pw;
    if (f.password !== f.confirm_password) e.confirm_password = 'Passwords do not match';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setError('');
    if (!validate()) return;
    setBusy(true);
    try {
      await api.post('/auth/signup', f);
      toast('Account created! Please log in.');
      nav('/login');
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const input = (k, label, type = 'text', ph = '', ac) => (
    <label className={`field ${errors[k] ? 'has-error' : ''}`}>
      <span className="field-label">{label}</span>
      <input type={type} value={f[k]} onChange={set(k)} placeholder={ph} autoComplete={ac} />
      {errors[k] && <span className="field-error">{errors[k]}</span>}
    </label>
  );

  return (
    <AuthLayout>
      <div className="auth-head">
        <LogoMark size={44} />
        <h1>Create your account</h1>
        <p className="muted">New accounts join as <strong>Dispatchers</strong>. An admin can grant more access.</p>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <form onSubmit={submit} noValidate className="form-stack">
        {input('full_name', 'Full name', 'text', 'Ashraf Khan', 'name')}
        <div className="grid-2">
          {input('email', 'Email address', 'email', 'you@company.com', 'email')}
          {input('phone', 'Phone number', 'tel', '+92 300 1234567', 'tel')}
        </div>
        {input('password', 'Password', 'password', 'Min. 8 characters', 'new-password')}
        <PasswordMeter value={f.password} />
        {input('confirm_password', 'Confirm password', 'password', 'Repeat password', 'new-password')}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : <UserPlus size={18} />} Create Account
        </button>
      </form>
      <div className="auth-alt">
        <p className="muted">Already have an account? <Link to="/login" className="link">Log in</Link></p>
      </div>
    </AuthLayout>
  );
}
