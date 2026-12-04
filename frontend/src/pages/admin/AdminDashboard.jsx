import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2, Clock, Contact, LayoutDashboard, Package, Send, ShieldCheck, Truck, Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ErrorBox, PageHeader, Spinner, StatCard, timeAgo, useFetch } from '../../components/ui';
import { AreaTrend, BarsChart, ChartCard, Donut, HBars, RevenueHero } from '../../components/Charts';

export default function AdminDashboard() {
  const { money, user } = useAuth();
  const nav = useNavigate();
  const { data, loading, error, reload } = useFetch('/admin/dashboard');
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.stats;
  return (
    <div className="page">
      <PageHeader icon={LayoutDashboard} title="Admin Dashboard" subtitle={`System overview · signed in as ${user.is_super ? 'Super Admin' : 'Admin'}`}>
        <button className="btn btn-ghost" onClick={() => nav('/admin/users')}><Users size={17} /> Manage users</button>
        <button className="btn btn-primary" onClick={() => nav('/admin/reports')}>Reports</button>
      </PageHeader>
      <RevenueHero received={s.total_revenue} pending={s.pending_amount} overdue={s.overdue_amount} monthly={data.revenue_monthly} money={money} onClick={() => nav('/admin/payments')} />
      <div className="stats-grid">
        <StatCard icon={Users} label="Registered Users" value={s.total_users} hint={`${s.total_dispatchers} dispatchers · ${s.inactive_users} inactive`} onClick={() => nav('/admin/users')} />
        <StatCard icon={ShieldCheck} tone="violet" label="Total Admins" value={s.total_admins} onClick={() => nav('/admin/admins')} />
        <StatCard icon={Truck} label="Total Trucks" value={s.total_trucks} hint={`${s.trucks_on_road} on the road · ${s.available_trucks} available`} onClick={() => nav('/admin/trucks')} />
        <StatCard icon={Contact} label="Total Drivers" value={s.total_drivers} hint={`${s.available_drivers} available`} onClick={() => nav('/admin/drivers')} />
        <StatCard icon={Package} label="Total Loads" value={s.total_loads} hint={`${s.cancelled_loads} cancelled`} onClick={() => nav('/admin/loads')} />
        <StatCard icon={Send} tone="violet" label="Active Dispatches" value={s.active_dispatches} onClick={() => nav('/admin/dispatches')} />
        <StatCard icon={CheckCircle2} tone="green" label="Completed Deliveries" value={s.completed_deliveries} />
        <StatCard icon={Clock} tone="amber" label="Pending Deliveries" value={s.pending_deliveries} />
      </div>
      <div className="grid-charts">
        <ChartCard title="Monthly revenue" subtitle="Received vs billed" className="span-2">
          <BarsChart data={data.revenue_monthly} x="month" money={money} bars={[{ key: 'received', name: 'Received' }, { key: 'billed', name: 'Billed' }]} height={260} />
        </ChartCard>
        <ChartCard title="User registrations" subtitle="New accounts per month">
          <AreaTrend data={data.registrations} x="month" y="users" name="New users" />
        </ChartCard>
        <ChartCard title="Monthly deliveries">
          <BarsChart data={data.monthly_deliveries} x="month" bars={[{ key: 'deliveries', name: 'Deliveries' }]} />
        </ChartCard>
        <ChartCard title="Truck utilization" subtitle="Last 30 days">
          <HBars data={data.truck_utilization} x="utilization" y="truck" />
        </ChartCard>
        <ChartCard title="Load status distribution">
          <Donut data={s.load_status} />
        </ChartCard>
      </div>
      <div className="card">
        <div className="card-head"><h3>Recent activity</h3><button className="link-btn" onClick={() => nav('/admin/activity')}>All activity logs</button></div>
        <div className="list">
          {data.recent_activity.map((a) => (
            <div key={a.id} className="list-row">
              <div className="list-main"><strong>{a.user_name}</strong><span>{a.action}</span></div>
              <div className="list-side"><span className="chip static">{a.category}</span><small className="muted">{timeAgo(a.created_at)}</small></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
