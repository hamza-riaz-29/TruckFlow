import { Link } from 'react-router-dom';
import { MapPin, ShieldCheck, Truck, Zap } from 'lucide-react';
import Logo from '../../components/Logo';

export default function AuthLayout({ children, admin }) {
  return (
    <div className="auth-page">
      <section className="auth-brand">
        <Logo size={48} />
        <div className="auth-hero">
          <h2>{admin ? 'Command the whole fleet.' : 'Every load, every mile — under control.'}</h2>
          <p>
            {admin
              ? 'The Admin Panel gives you full authority over users, roles, finances and every dispatching operation.'
              : 'Assign trucks and drivers, track deliveries live and keep customers paid-up from one dashboard.'}
          </p>
          <ul className="auth-points">
            <li><Truck size={17} /> Fleet, drivers & load management</li>
            <li><MapPin size={17} /> Live route tracking map</li>
            <li><Zap size={17} /> Smart, conflict-free dispatching</li>
            <li><ShieldCheck size={17} /> Role-based secure access</li>
          </ul>
        </div>
        <div className="auth-road" aria-hidden="true">
          <div className="road-line" />
          <Truck className="road-truck" size={30} />
        </div>
        <div className="auth-brand-foot">
          <Link to="/info/about">About</Link>
          <Link to="/info/privacy">Privacy</Link>
          <Link to="/info/terms">Terms</Link>
          <span>© {new Date().getFullYear()} TruckFlow</span>
        </div>
      </section>
      <section className="auth-form-side">
        <div className="auth-card">{children}</div>
      </section>
    </div>
  );
}
