import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export const C = {
  purple: '#8b5cf6', violet: '#a78bfa', lilac: '#c4b5fd', deep: '#6d28d9', grid: '#1f1d2b', axis: '#6b6880',
};
export const STATUS_COLORS = {
  Pending: '#f59e0b', Assigned: '#60a5fa', 'Picked Up': '#22d3ee', 'In Transit': '#a78bfa', Delivered: '#34d399',
  Cancelled: '#f87171', Available: '#34d399', 'On the Road': '#a78bfa', 'Under Maintenance': '#f59e0b', Inactive: '#6b7280',
};

const tooltip = {
  contentStyle: { background: '#14121d', border: '1px solid #2e2940', borderRadius: 10, color: '#e9e6f5', fontSize: 12 },
  labelStyle: { color: '#c4b5fd', fontWeight: 600 },
  cursor: { fill: 'rgba(139,92,246,.08)' },
};
const axis = { stroke: C.axis, fontSize: 11, tickLine: false, axisLine: false };

export function ChartCard({ title, subtitle, children, action, className = '' }) {
  return (
    <div className={`card chart-card ${className}`}>
      <div className="card-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="chart-body">{children}</div>
    </div>
  );
}

const compact = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k` : v);

export function BarsChart({ data, x, bars, height = 240, money }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id="barG" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={C.violet} />
            <stop offset="1" stopColor={C.deep} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} tickFormatter={compact} allowDecimals={false} />
        <Tooltip {...tooltip} formatter={money ? (v) => money(v) : undefined} />
        {bars.length > 1 && <Legend iconType="circle" iconSize={9} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: '#b6b1c9' }}>{v}</span>} />}
        {bars.map((b, i) => (
          <Bar key={b.key} dataKey={b.key} name={b.name} fill={i === 0 ? 'url(#barG)' : '#4a3a78'} radius={[5, 5, 0, 0]} maxBarSize={34} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function AreaTrend({ data, x, y, name, height = 240, money }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id={`ag-${y}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={C.purple} stopOpacity={0.45} />
            <stop offset="1" stopColor={C.purple} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey={x} {...axis} />
        <YAxis {...axis} tickFormatter={compact} allowDecimals={false} />
        <Tooltip {...tooltip} formatter={money ? (v) => money(v) : undefined} />
        <Area type="monotone" dataKey={y} name={name} stroke={C.violet} strokeWidth={2.5} fill={`url(#ag-${y})`} dot={false} activeDot={{ r: 5, fill: C.violet }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function HBars({ data, x, y, height = 260, unit = '%' }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} horizontal={false} />
        <XAxis type="number" {...axis} domain={[0, (max) => Math.min(100, Math.max(10, Math.ceil(max / 10) * 10))]} unit={unit} />
        <YAxis type="category" dataKey={y} {...axis} width={78} />
        <Tooltip {...tooltip} formatter={(v) => `${v}${unit}`} />
        <Bar dataKey={x} name="Utilization" fill={C.purple} radius={[0, 5, 5, 0]} maxBarSize={16}>
          {data.map((d, i) => <Cell key={i} fill={d[x] > 60 ? C.violet : d[x] > 25 ? C.purple : '#4c3a7a'} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, nameKey = 'status', valueKey = 'count', height = 240 }) {
  const shown = data.filter((d) => d[valueKey] > 0);
  const total = shown.reduce((s, d) => s + d[valueKey], 0);
  return (
    <div className="donut-wrap">
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={shown} dataKey={valueKey} nameKey={nameKey} innerRadius="62%" outerRadius="88%" paddingAngle={2} stroke="none">
            {shown.map((d) => <Cell key={d[nameKey]} fill={STATUS_COLORS[d[nameKey]] || C.purple} />)}
          </Pie>
          <Tooltip {...tooltip} />
        </PieChart>
      </ResponsiveContainer>
      <div className="donut-center"><strong>{total}</strong><span className="muted">total</span></div>
      <div className="legend">
        {data.map((d) => (
          <span key={d[nameKey]}><i style={{ background: STATUS_COLORS[d[nameKey]] || C.purple }} />{d[nameKey]} <b>{d[valueKey]}</b></span>
        ))}
      </div>
    </div>
  );
}

/** Small borderless trend line, used inside the revenue banner. */
export function Sparkline({ data, y, height = 64 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`sp-${y}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c4b5fd" stopOpacity={0.55} />
            <stop offset="1" stopColor="#c4b5fd" stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey={y} stroke="#ddd6fe" strokeWidth={2} fill={`url(#sp-${y})`} dot={false} isAnimationActive />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Highlight banner: money received, collection rate, outstanding amounts and a 12-month trend. */
export function RevenueHero({ received, pending = 0, overdue = 0, monthly = [], money, onClick }) {
  const outstanding = (pending || 0) + (overdue || 0);
  const billed = received + outstanding;
  const rate = billed > 0 ? Math.round((received / billed) * 100) : 0;
  const last = monthly.length ? monthly[monthly.length - 1].received : 0;
  return (
    <div className={`revenue-hero ${onClick ? 'clickable' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick() : undefined}>
      <div className="rh-main">
        <span className="rh-label">Total revenue received</span>
        <strong className="rh-value">{money(received)}</strong>
        <div className="rh-pills">
          <span className="rh-pill"><i className="dot-green" /> {rate}% collected</span>
          <span className="rh-pill"><i className="dot-amber" /> {money(pending)} pending</span>
          {overdue > 0 && <span className="rh-pill"><i className="dot-red" /> {money(overdue)} overdue</span>}
        </div>
      </div>
      <div className="rh-trend">
        <div className="rh-trend-head"><span>Last 12 months</span><b>{money(last)} this month</b></div>
        <Sparkline data={monthly} y="received" />
      </div>
    </div>
  );
}
