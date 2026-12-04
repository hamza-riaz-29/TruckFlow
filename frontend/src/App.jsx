import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import Login from './pages/auth/Login';
import Signup from './pages/auth/Signup';
import { ForgotPassword, ResetPassword } from './pages/auth/Recovery';
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Trucks = lazy(() => import('./pages/Trucks'));
const Drivers = lazy(() => import('./pages/Drivers'));
const Loads = lazy(() => import('./pages/Loads'));
const Dispatch = lazy(() => import('./pages/Dispatch'));
const Tracking = lazy(() => import('./pages/Tracking'));
const RoutesPage = lazy(() => import('./pages/RoutesPage'));
const Customers = lazy(() => import('./pages/Customers'));
const Payments = lazy(() => import('./pages/Payments'));
const Reports = lazy(() => import('./pages/Reports'));
const Profile = lazy(() => import('./pages/Profile'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Info = lazy(() => import('./pages/Info'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const UserManagement = lazy(() => import('./pages/admin/UserManagement'));
const ActivityLogs = lazy(() => import('./pages/admin/ActivityLogs'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));

function RequireAuth({ mode, children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="center-screen"><Spinner /></div>;
  if (!user) return <Navigate to={mode === 'admin' ? '/admin/login' : '/login'} replace state={{ from: loc.pathname }} />;
  if (mode === 'admin' && user.role !== 'admin') return <Navigate to="/app" replace state={{ denied: true }} />;
  return children;
}

export function Denied() {
  return (
    <div className="denied card">
      <ShieldAlert size={40} />
      <h2>Access restricted</h2>
      <p className="muted">Your role does not include access to this section. Ask an administrator if you need it.</p>
    </div>
  );
}

function Perm({ p, children }) {
  const { can } = useAuth();
  return can(p) ? children : <Denied />;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-screen"><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'admin' ? '/admin' : '/app'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<Login />} />
      <Route path="/admin/login" element={<Login admin />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/info/:page" element={<Suspense fallback={<div className="center-screen"><Spinner /></div>}><Info /></Suspense>} />

      {/* Dispatcher (operational) dashboard */}
      <Route path="/app" element={<RequireAuth mode="user"><Layout mode="user" /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="trucks" element={<Perm p="trucks.view"><Trucks /></Perm>} />
        <Route path="drivers" element={<Perm p="drivers.view"><Drivers /></Perm>} />
        <Route path="loads" element={<Perm p="loads.view"><Loads /></Perm>} />
        <Route path="dispatch" element={<Perm p="dispatch.view"><Dispatch /></Perm>} />
        <Route path="tracking" element={<Perm p="tracking.view"><Tracking /></Perm>} />
        <Route path="routes" element={<Perm p="routes.view"><RoutesPage /></Perm>} />
        <Route path="customers" element={<Perm p="customers.view"><Customers /></Perm>} />
        <Route path="payments" element={<Perm p="payments.view"><Payments /></Perm>} />
        <Route path="reports" element={<Perm p="reports.view"><Reports /></Perm>} />
        <Route path="settings" element={<Profile defaultTab="settings" />} />
        <Route path="profile" element={<Profile />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>

      {/* Admin Panel */}
      <Route path="/admin" element={<RequireAuth mode="admin"><Layout mode="admin" /></RequireAuth>}>
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<UserManagement key="users" role="dispatcher" />} />
        <Route path="admins" element={<UserManagement key="admins" role="admin" />} />
        <Route path="trucks" element={<Trucks />} />
        <Route path="drivers" element={<Drivers />} />
        <Route path="loads" element={<Loads />} />
        <Route path="dispatches" element={<Dispatch />} />
        <Route path="tracking" element={<Tracking />} />
        <Route path="routes" element={<RoutesPage />} />
        <Route path="customers" element={<Customers />} />
        <Route path="payments" element={<Payments />} />
        <Route path="reports" element={<Reports />} />
        <Route path="activity" element={<ActivityLogs />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="profile" element={<Profile />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
