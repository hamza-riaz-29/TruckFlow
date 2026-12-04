import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Clock, Contact, LayoutDashboard, Package, Plus, Send, Truck, UserCheck,
  Navigation,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ErrorBox, fmtDateTime, PageHeader, Spinner, StatCard, StatusBadge, useFetch } from '../components/ui';
import { AreaTrend, BarsChart, ChartCard, Donut, HBars, RevenueHero } from '../components/Charts';

export default function Dashboard() {
  const { user, can, money } = useAuth();
  const nav = useNavigate();
  const { data, loading, error, reload } = useFetch('/dashboard');

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.stats;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page">
      <PageHeader icon={LayoutDashboard} title={`${greet}, ${user.full_name.split(' ')[0]}`} subtitle="Here's what's happening across your dispatch operation today.">
        {can('loads.manage') && <button className="btn btn-primary" onClick={() => nav('/app/loads?new=1')}><Plus size={17} /> New Load</button>}
        {can('dispatch.manage') && <button className="btn btn-ghost" onClick={() => nav('/app/dispatch')}><Send size={17} /> Dispatch</button>}
      </PageHeader>

      {s.total_revenue != null && (
        <RevenueHero received={s.total_revenue} pending={s.pending_amount} overdue={s.overdue_amount} monthly={data.revenue_monthly || []} money={money} onClick={() => nav('/app/payments')} />
      )}

      <div className="stats-grid">
        <StatCard icon={Truck} label="Total Trucks" value={s.total_trucks} hint={`${s.trucks_maintenance} under maintenance`} onClick={() => nav('/app/trucks')} />
        <StatCard icon={CheckCircle2} tone="green" label="Available Trucks" value={s.available_trucks} hint="Ready to dispatch" />
        <StatCard icon={Navigation} tone="violet" label="Trucks on the Road" value={s.trucks_on_road} hint={`${s.utilization_pct}% fleet utilization`} onClick={() => nav('/app/tracking')} />
        <StatCard icon={Contact} label="Total Drivers" value={s.total_drivers} onClick={() => nav('/app/drivers')} />
        <StatCard icon={UserCheck} tone="green" label="Available Drivers" value={s.available_drivers} />
        <StatCard icon={Package} tone="violet" label="Active Loads" value={s.active_loads} hint="Assigned · picked up · in transit" onClick={() => nav('/app/loads')} />
        <StatCard icon={CheckCircle2} tone="green" label="Completed Deliveries" value={s.completed_deliveries} />
        <StatCard icon={Clock} tone="amber" label="Pending Deliveries" value={s.pending_deliveries} hint="Awaiting dispatch" onClick={() => nav('/app/dispatch')} />
      </div>

      <div className="grid-charts">
        <ChartCard title="Weekly deliveries" subtitle="Last 8 weeks">
          <BarsChart data={data.weekly_deliveries} x="week" bars={[{ key: 'deliveries', name: 'Deliveries' }]} />
        </ChartCard>
        <ChartCard title="Monthly deliveries" subtitle="Last 12 months">
          <AreaTrend data={data.monthly_deliveries} x="month" y="deliveries" name="Deliveries" />
        </ChartCard>
        {data.revenue_monthly && (
          <ChartCard title="Revenue statistics" subtitle="Payments received vs billed, last 12 months" className="span-2">
            <BarsChart data={data.revenue_monthly} x="month" money={money} bars={[{ key: 'received', name: 'Received' }, { key: 'billed', name: 'Billed' }]} height={260} />
          </ChartCard>
        )}
        <ChartCard title="Truck utilization" subtitle="Time on dispatch, last 30 days">
          <HBars data={data.truck_utilization} x="utilization" y="truck" />
        </ChartCard>
        <ChartCard title="Load status distribution">
          <Donut data={s.load_status} />
        </ChartCard>
      </div>

      <div className="grid-2 gap-lg">
        <div className="card">
          <div className="card-head"><h3>Active dispatches</h3><button className="link-btn" onClick={() => nav('/app/dispatch')}>View all</button></div>
          <div className="list">
            {data.active_dispatches.length === 0 && <p className="muted pad">No active dispatches.</p>}
            {data.active_dispatches.map((d) => (
              <div key={d.id} className="list-row">
                <div className="list-main">
                  <strong className="mono">{d.load_code}</strong>
                  <span>{d.pickup_location} → {d.delivery_location}</span>
                  <small className="muted">{d.truck_number} · {d.driver_name}</small>
                </div>
                <div className="list-side">
                  <StatusBadge status={d.status} />
                  <small className={d.is_delayed ? 'text-red' : 'muted'}>
                    {d.is_delayed && <AlertTriangle size={12} />} ETA {fmtDateTime(d.eta)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>Recent loads</h3><button className="link-btn" onClick={() => nav('/app/loads')}>View all</button></div>
          <div className="list">
            {data.recent_loads.map((l) => (
              <div key={l.id} className="list-row">
                <div className="list-main">
                  <strong className="mono">{l.load_code}</strong>
                  <span>{l.customer_name}</span>
                  <small className="muted">{l.pickup_location} → {l.delivery_location}</small>
                </div>
                <div className="list-side">
                  <StatusBadge status={l.status} />
                  {can('payments.view') && <small className="muted">{money(l.price)}</small>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
