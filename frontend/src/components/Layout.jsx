import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  Activity, Bell, BarChart3, ChevronDown, ChevronsLeft, ChevronsRight, CreditCard, FileClock, History,
  KeyRound, LayoutDashboard, LogOut, Map, Menu, Package, Radar, Route, Settings, ShieldCheck, Truck,
  User, UserCog, Users, Contact, Send, CheckCheck,
} from 'lucide-react';
import Logo from './Logo';
import Footer from './Footer';
import { useAuth } from '../context/AuthContext';
import api from '../api/client';
import { Spinner, timeAgo } from './ui';

export const USER_NAV = [
  { to: '', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: 'trucks', label: 'Trucks', icon: Truck, perm: 'trucks.view' },
  { to: 'drivers', label: 'Drivers', icon: Contact, perm: 'drivers.view' },
  { to: 'loads', label: 'Loads', icon: Package, perm: 'loads.view' },
  { to: 'dispatch', label: 'Dispatch Management', icon: Send, perm: 'dispatch.view' },
  { to: 'tracking', label: 'Live Tracking', icon: Radar, perm: 'tracking.view' },
  { to: 'routes', label: 'Routes', icon: Route, perm: 'routes.view' },
  { to: 'customers', label: 'Customers', icon: Users, perm: 'customers.view' },
  { to: 'payments', label: 'Payments', icon: CreditCard, perm: 'payments.view' },
  { to: 'reports', label: 'History & Reports', icon: History, perm: 'reports.view' },
  { to: 'settings', label: 'Settings', icon: Settings },
];

export const ADMIN_NAV = [
  { to: '', label: 'Admin Dashboard', icon: LayoutDashboard, end: true },
  { to: 'users', label: 'User Management', icon: Users },
  { to: 'admins', label: 'Admin Management', icon: ShieldCheck },
  { to: 'trucks', label: 'Trucks', icon: Truck },
  { to: 'drivers', label: 'Drivers', icon: Contact },
  { to: 'loads', label: 'Loads', icon: Package },
  { to: 'dispatches', label: 'Dispatches', icon: Send },
  { to: 'tracking', label: 'Live Tracking', icon: Map, sub: true },
  { to: 'routes', label: 'Routes', icon: Route, sub: true },
  { to: 'customers', label: 'Customers', icon: UserCog },
  { to: 'payments', label: 'Payments', icon: CreditCard },
  { to: 'reports', label: 'Reports', icon: BarChart3 },
  { to: 'activity', label: 'Activity Logs', icon: FileClock },
  { to: 'settings', label: 'Settings', icon: Settings },
];

function useClickOutside(ref, onOut) {
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && onOut();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [ref, onOut]);
}

function NotificationBell({ base }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ items: [], unread: 0 });
  const ref = useRef(null);
  const navigate = useNavigate();
  useClickOutside(ref, () => setOpen(false));

  const load = () => api.get('/notifications', { params: { limit: 8 } }).then((r) => setData(r.data)).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  const readAll = async () => {
    await api.post('/notifications/read-all');
    load();
  };

  return (
    <div className="dropdown-wrap" ref={ref}>
      <button className="icon-btn bell" onClick={() => { setOpen(!open); if (!open) load(); }} aria-label="Notifications">
        <Bell size={19} />
        {data.unread > 0 && <span className="dot-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="dropdown notif-dropdown">
          <div className="dropdown-head">
            <strong>Notifications</strong>
            {data.unread > 0 && (
              <button className="link-btn" onClick={readAll}><CheckCheck size={14} /> Mark all read</button>
            )}
          </div>
          <div className="notif-list">
            {data.items.length === 0 && <p className="muted pad">You're all caught up.</p>}
            {data.items.map((n) => (
              <div key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => api.post(`/notifications/${n.id}/read`).then(load)}>
                <span className={`notif-dot type-${n.type}`} />
                <div>
                  <strong>{n.title}</strong>
                  <p>{n.message}</p>
                  <small>{timeAgo(n.created_at)}</small>
                </div>
              </div>
            ))}
          </div>
          <button className="dropdown-foot" onClick={() => { setOpen(false); navigate(`${base}/notifications`); }}>
            View all notifications
          </button>
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ base, isAdminPanel }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  useClickOutside(ref, () => setOpen(false));
  const initials = (user?.full_name || '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const go = (p) => { setOpen(false); navigate(p); };
  const doLogout = async () => {
    await logout();
    navigate(isAdminPanel ? '/admin/login' : '/login');
  };
  return (
    <div className="dropdown-wrap" ref={ref}>
      <button className="profile-btn" onClick={() => setOpen(!open)} aria-label="Account menu">
        <span className="avatar">{initials}</span>
        <span className="profile-meta">
          <strong>{user?.full_name}</strong>
          <small>{user?.is_super ? 'Super Admin' : user?.role === 'admin' ? 'Admin' : 'Dispatcher'}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="dropdown menu">
          <div className="menu-user">
            <span className="avatar lg">{initials}</span>
            <div><strong>{user?.full_name}</strong><small className="muted">{user?.email}</small></div>
          </div>
          <button onClick={() => go(`${base}/profile`)}><User size={16} /> My Profile</button>
          <button onClick={() => go(`${base}/profile?tab=settings`)}><Settings size={16} /> Account Settings</button>
          <button onClick={() => go(`${base}/profile?tab=password`)}><KeyRound size={16} /> Change Password</button>
          <button onClick={() => go(`${base}/${isAdminPanel ? 'dispatches' : 'dispatch'}?tab=history`)}><History size={16} /> Dispatch History</button>
          <button onClick={() => go(`${base}/notifications`)}><Bell size={16} /> Notifications</button>
          <hr />
          <button className="danger" onClick={doLogout}><LogOut size={16} /> Logout</button>
        </div>
      )}
    </div>
  );
}

export default function Layout({ mode = 'user' }) {
  const isAdminPanel = mode === 'admin';
  const base = isAdminPanel ? '/admin' : '/app';
  const { can, user } = useAuth();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('tf_sidebar') === '1'; } catch { return false; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  useEffect(() => {
    try { localStorage.setItem('tf_sidebar', collapsed ? '1' : '0'); } catch { /* ignore */ }
  }, [collapsed]);

  const nav = (isAdminPanel ? ADMIN_NAV : USER_NAV).filter((n) => !n.perm || can(n.perm));
  const current = nav.find((n) => (n.to ? loc.pathname.startsWith(`${base}/${n.to}`) : loc.pathname === base));

  return (
    <div className={`shell ${collapsed ? 'collapsed' : ''} ${isAdminPanel ? 'admin-shell' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Link to={base} className="brand-link"><Logo size={38} collapsed={collapsed} /></Link>
        </div>
        {isAdminPanel && !collapsed && <div className="panel-chip"><ShieldCheck size={13} /> Admin Panel</div>}
        <nav className="nav">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to ? `${base}/${n.to}` : base} end={n.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''} ${n.sub ? 'sub' : ''}`} title={collapsed ? n.label : undefined}>
              <n.icon size={19} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {user?.role === 'admin' && (
            <Link className="switch-panel" to={isAdminPanel ? '/app' : '/admin'} title="Switch panel">
              {isAdminPanel ? <Activity size={17} /> : <ShieldCheck size={17} />}
              <span>{isAdminPanel ? 'Open dispatcher view' : 'Back to Admin Panel'}</span>
            </Link>
          )}
          <button className="collapse-btn" onClick={() => setCollapsed(!collapsed)} aria-label="Collapse sidebar">
            {collapsed ? <ChevronsRight size={18} /> : <><ChevronsLeft size={18} /><span>Collapse</span></>}
          </button>
        </div>
      </aside>
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-only" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
            <div className="crumb">
              <span className="muted">{isAdminPanel ? 'Admin' : 'Dispatch'}</span>
              <span className="crumb-sep">/</span>
              <strong>{current?.label || (loc.pathname.includes('profile') ? 'Profile' : loc.pathname.includes('notifications') ? 'Notifications' : '')}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <NotificationBell base={base} />
            <ProfileMenu base={base} isAdminPanel={isAdminPanel} />
          </div>
        </header>
        <main className="content">
          {user?.must_change_password && !loc.pathname.endsWith('/profile') && (
            <div className="alert alert-info pw-banner">
              <KeyRound size={16} />
              <span>An administrator reset your password. Please set a new one to secure your account.</span>
              <Link className="btn btn-primary btn-sm" to={`${base}/profile?tab=password`}>Change password</Link>
            </div>
          )}
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </main>
        <Footer />
      </div>
    </div>
  );
}
