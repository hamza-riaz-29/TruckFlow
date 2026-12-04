import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Mail, MapPin, Phone } from 'lucide-react';
import Logo from '../components/Logo';
import Footer from '../components/Footer';
import { useAuth } from '../context/AuthContext';

const PAGES = {
  faqs: {
    title: 'Frequently Asked Questions',
    body: [
      ['Who can use TruckFlow?', 'Dispatchers handle daily operations — loads, assignments and tracking. Admins manage users, roles, finances and system settings from a separate Admin Panel.'],
      ['How do I dispatch a load?', 'Create the load, then use Assign (or Dispatch Management → New Dispatch) to choose an available truck and driver. The system blocks trucks or drivers that are unavailable or already on an active load.'],
      ['Is the live map real GPS?', 'Not yet. Positions are simulated along each planned route according to the dispatch schedule, and the map is clearly labelled as simulated. A GPS provider can be plugged into the tracking API later.'],
      ['How are invoices created?', 'An invoice is generated automatically when a load is marked Delivered. Payments can be recorded in part or in full, and invoices downloaded as PDF.'],
      ['I need access to another section.', 'Ask an administrator — they can grant individual permissions to your dispatcher account.'],
    ],
  },
  about: {
    title: 'About Us',
    body: [['Our mission', 'TruckFlow helps trucking companies run cleaner dispatch operations: fewer double-bookings, faster assignments, live visibility of every load and paid-on-time invoices.'],
      ['What we build', 'A complete dispatching platform — fleet and driver management, load and dispatch workflows, route planning, tracking, customer accounts, payments and reporting, secured with role-based access.']],
  },
  privacy: {
    title: 'Privacy Policy',
    body: [['Data we store', 'Account details (name, email, phone), operational records (trucks, drivers, loads, dispatches, customers) and payment records needed to run your dispatch operation.'],
      ['Security', 'Passwords are hashed with bcrypt and never stored in plain text. Access to data is controlled by user roles and enforced on the server.'],
      ['Your rights', 'You can update your profile at any time. Contact an administrator to export or delete your account data.']],
  },
  terms: {
    title: 'Terms & Conditions',
    body: [['Use of the service', 'Accounts are personal. Keep your credentials confidential and use the platform only for legitimate transport operations.'],
      ['Accuracy', 'Route distances, travel times and simulated positions are estimates for planning purposes and should not replace on-the-ground judgement.'],
      ['Changes', 'These terms may be updated; continued use of the service means you accept the latest version.']],
  },
  contact: { title: 'Contact Us', body: [] },
};

export default function Info() {
  const { page } = useParams();
  const nav = useNavigate();
  const { settings } = useAuth();
  const p = PAGES[page] || PAGES.about;
  return (
    <div className="info-page">
      <header className="info-head">
        <Link to="/"><Logo size={36} /></Link>
        <button className="btn btn-ghost btn-sm" onClick={() => nav(-1)}><ArrowLeft size={15} /> Back</button>
      </header>
      <main className="info-main">
        <h1>{p.title}</h1>
        {page === 'contact' ? (
          <div className="contact-grid">
            <div className="card"><Mail size={22} /><strong>Email</strong><a className="link" href={`mailto:${settings.support_email}`}>{settings.support_email}</a></div>
            <div className="card"><Phone size={22} /><strong>Phone</strong><span>{settings.support_phone}</span></div>
            <div className="card"><MapPin size={22} /><strong>Office</strong><span>Gulberg III, Lahore, Pakistan</span></div>
          </div>
        ) : (
          p.body.map(([h, t]) => (
            <section key={h} className="card info-section"><h3>{h}</h3><p className="muted">{t}</p></section>
          ))
        )}
      </main>
      <Footer />
    </div>
  );
}
