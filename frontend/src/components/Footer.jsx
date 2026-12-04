import { Link } from 'react-router-dom';
import Logo from './Logo';
import { useAuth } from '../context/AuthContext';

const Social = {
  facebook: <path d="M14 8h3V4h-3c-2.8 0-4.5 1.8-4.5 4.6V11H7v4h2.5v9h4v-9h3l.5-4h-3.5V8.9c0-.6.3-.9.9-.9z" />,
  linkedin: <path d="M5 9h3.5v11H5zM6.8 3.5a2 2 0 110 4 2 2 0 010-4zM10.5 9H14v1.6c.5-.9 1.7-1.9 3.6-1.9 3.6 0 4.2 2.3 4.2 5.4V20h-3.5v-5.3c0-1.3 0-2.9-1.8-2.9s-2.1 1.4-2.1 2.8V20h-3.5z" />,
  x: <path d="M17.5 3h3.2l-7 8 8.3 10h-6.5l-5-6.3L4.8 21H1.6l7.5-8.6L1.2 3h6.6l4.6 5.8zm-1.1 16h1.8L6.7 4.9H4.8z" />,
  instagram: <path d="M12 7.3A4.7 4.7 0 1012 16.7 4.7 4.7 0 0012 7.3zm0 7.7a3 3 0 110-6 3 3 0 010 6zm6-7.9a1.1 1.1 0 11-2.2 0 1.1 1.1 0 012.2 0zM12 3.5c-2.3 0-2.6 0-3.5.1-3 .1-4.7 1.8-4.8 4.8C3.6 9.4 3.5 9.7 3.5 12s0 2.6.1 3.5c.1 3 1.8 4.7 4.8 4.8.9.1 1.2.1 3.5.1s2.6 0 3.5-.1c3-.1 4.7-1.8 4.8-4.8.1-.9.1-1.2.1-3.5s0-2.6-.1-3.5c-.1-3-1.8-4.7-4.8-4.8-.9-.1-1.2-.1-3.5-.1z" />,
};

export default function Footer() {
  const { settings } = useAuth() || {};
  return (
    <footer className="footer">
      <div className="footer-left">
        <Logo size={32} />
        <p className="muted">
          A modern platform for managing trucks, drivers, loads and dispatch operations — from assignment to delivery
          and payment, in one place.
        </p>
      </div>
      <div className="footer-right">
        <nav className="footer-links">
          <Link to="/info/faqs">FAQs</Link>
          <Link to="/info/about">About Us</Link>
          <Link to="/info/contact">Contact Us</Link>
          <Link to="/info/privacy">Privacy Policy</Link>
          <Link to="/info/terms">Terms &amp; Conditions</Link>
        </nav>
        <div className="socials">
          {Object.entries(Social).map(([k, p]) => (
            <a key={k} href={`https://www.${k === 'x' ? 'x' : k}.com`} target="_blank" rel="noreferrer" aria-label={k}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">{p}</svg>
            </a>
          ))}
        </div>
      </div>
      <div className="footer-bottom muted">
        © {new Date().getFullYear()} {settings?.company_name || 'TruckFlow'} · Truck Dispatching System. All rights reserved.
      </div>
    </footer>
  );
}
