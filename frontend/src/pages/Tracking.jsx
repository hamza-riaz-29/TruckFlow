import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip } from 'react-leaflet';
import { AlertTriangle, Clock, FlaskConical, MapPin, Navigation, Radar, Truck, User } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { ErrorBox, fmtDateTime, PageHeader, SearchBox, Spinner, StatusBadge } from '../components/ui';
import { FitBounds, PK_CENTER, TILE_ATTR, TILE_URL } from '../components/RouteMap';
import GoogleTrackingMap, { GOOGLE_MAPS_KEY } from '../components/GoogleTrackingMap';

const MARKER_COLORS = { Available: '#34d399', 'On the Road': '#a78bfa', 'Under Maintenance': '#f59e0b', Inactive: '#6b7280' };

const truckIcon = (status, selected) => L.divIcon({
  className: 'truck-marker-wrap',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
  html: `<div class="truck-marker ${selected ? 'sel' : ''} ${status === 'On the Road' ? 'moving' : ''}" style="--c:${MARKER_COLORS[status] || '#a78bfa'}">
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>
  </div>`,
});

export default function Tracking() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(false);
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [fitKey, setFitKey] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => api.get('/tracking', { params: { demo } })
      .then((r) => { if (alive) { setData(r.data); setError(''); } })
      .catch((e) => alive && setError(errMsg(e)));
    load();
    const t = setInterval(load, demo ? 2000 : 8000);
    return () => { alive = false; clearInterval(t); };
  }, [demo]);

  const trucks = useMemo(() => (data?.trucks || []).filter((t) =>
    (!filter || t.status === filter) && (!q || `${t.truck_number} ${t.driver?.name || ''} ${t.dispatch?.delivery_location || ''}`.toLowerCase().includes(q.toLowerCase()))
  ), [data, filter, q]);
  const sel = (data?.trucks || []).find((t) => t.truck_id === selected);

  if (!data && !error) return <Spinner label="Loading fleet positions…" />;

  const focusPoints = sel?.dispatch ? sel.dispatch.route : sel ? [sel.position] : trucks.map((t) => t.position);

  return (
    <div className="page">
      <PageHeader icon={Radar} title="Live Tracking" subtitle="Truck locations, pickup points, destinations and routes.">
        <label className="switch">
          <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
          <span className="switch-track"><span /></span>
          Demo movement loop
        </label>
      </PageHeader>
      <div className="alert alert-sim">
        <FlaskConical size={18} />
        <div>
          <strong>Simulated tracking.</strong> No GPS devices are connected, so positions are calculated from each dispatch's
          planned route and schedule (time elapsed between dispatch and ETA). {demo ? 'Demo loop is on: moving trucks replay their full route every 2 minutes.' : 'Turn on the demo loop to watch trucks move along their routes.'}
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="tracking-layout">
        <div className="card tracking-list">
          <SearchBox value={q} onChange={setQ} placeholder="Truck, driver, destination…" />
          <div className="chips sm">
            {['', 'On the Road', 'Available', 'Under Maintenance', 'Inactive'].map((s) => (
              <button key={s || 'all'} className={`chip ${filter === s ? 'active' : ''}`} onClick={() => setFilter(s)}>
                {s && <i className="chip-dot" style={{ background: MARKER_COLORS[s] }} />}{s || 'All'}
              </button>
            ))}
          </div>
          <div className="truck-list">
            {trucks.map((t) => (
              <button key={t.truck_id} className={`truck-row ${selected === t.truck_id ? 'active' : ''}`} onClick={() => { setSelected(selected === t.truck_id ? null : t.truck_id); setFitKey((k) => k + 1); }}>
                <span className="truck-dot" style={{ background: MARKER_COLORS[t.status] }} />
                <div className="truck-row-main">
                  <strong>{t.truck_number}</strong>
                  <small className="muted">{t.dispatch ? `→ ${t.dispatch.delivery_location}` : t.location_label}</small>
                </div>
                {t.dispatch && <div className="mini-progress"><span style={{ width: `${Math.round((t.progress || 0) * 100)}%` }} /></div>}
              </button>
            ))}
          </div>
        </div>

        <div className="tracking-map card flush">
          <div className="map-box" style={{ height: '100%' }}>
            {GOOGLE_MAPS_KEY ? (
              <GoogleTrackingMap trucks={trucks} selected={selected} onSelect={setSelected}
                focusPoints={focusPoints} fitKey={fitKey} colors={MARKER_COLORS} center={PK_CENTER} />
            ) : (
              <MapContainer center={PK_CENTER} zoom={5} style={{ height: '100%', width: '100%' }}>
                <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
                {trucks.filter((t) => t.dispatch).map((t) => (
                  <Polyline key={`r-${t.truck_id}`} positions={t.dispatch.route}
                    pathOptions={{ color: selected === t.truck_id ? '#c4b5fd' : '#7c3aed', weight: selected === t.truck_id ? 4 : 2.5, opacity: selected && selected !== t.truck_id ? 0.25 : 0.85, dashArray: t.dispatch.status === 'Assigned' ? '6 6' : null }} />
                ))}
                {trucks.filter((t) => t.dispatch).map((t) => (
                  <CircleMarker key={`p-${t.truck_id}`} center={t.dispatch.pickup_coords} radius={6} pathOptions={{ color: '#0b0a10', weight: 2, fillColor: '#34d399', fillOpacity: 1 }}>
                    <Tooltip>Pickup · {t.dispatch.pickup_location} ({t.dispatch.load_code})</Tooltip>
                  </CircleMarker>
                ))}
                {trucks.filter((t) => t.dispatch).map((t) => (
                  <CircleMarker key={`d-${t.truck_id}`} center={t.dispatch.delivery_coords} radius={6} pathOptions={{ color: '#0b0a10', weight: 2, fillColor: '#f472b6', fillOpacity: 1 }}>
                    <Tooltip>Destination · {t.dispatch.delivery_location} ({t.dispatch.load_code})</Tooltip>
                  </CircleMarker>
                ))}
                {trucks.map((t) => (
                  <Marker key={t.truck_id} position={t.position} icon={truckIcon(t.status, selected === t.truck_id)}
                    eventHandlers={{ click: () => setSelected(t.truck_id) }}>
                    <Tooltip direction="top" offset={[0, -14]}>{t.truck_number} · {t.status}</Tooltip>
                  </Marker>
                ))}
                <FitBounds key={fitKey} points={focusPoints} padding={60} />
              </MapContainer>
            )}
            <div className="map-legend">
              {Object.entries(MARKER_COLORS).map(([k, c]) => <span key={k}><i style={{ background: c }} />{k}</span>)}
              <span><i style={{ background: '#34d399', borderRadius: '50%' }} />Pickup</span>
              <span><i style={{ background: '#f472b6', borderRadius: '50%' }} />Destination</span>
            </div>
          </div>
          {sel && (
            <div className="track-panel">
              <div className="track-panel-head">
                <div><strong>{sel.truck_number}</strong><small className="muted"> {sel.model} · {sel.truck_type}</small></div>
                <StatusBadge status={sel.status} />
              </div>
              <div className="track-facts">
                <div><MapPin size={15} /><span className="muted">Current location</span><strong>{sel.location_label}</strong><small className="mono muted">{sel.position[0].toFixed(4)}, {sel.position[1].toFixed(4)}</small></div>
                <div><User size={15} /><span className="muted">Assigned driver</span><strong>{sel.driver?.name || '—'}</strong><small className="muted">{sel.driver?.phone}</small></div>
                <div><Navigation size={15} /><span className="muted">Destination</span><strong>{sel.dispatch?.delivery_location || '—'}</strong>{sel.dispatch && <small className="muted">{sel.dispatch.remaining_km} km remaining</small>}</div>
                <div><Clock size={15} /><span className="muted">Estimated arrival</span><strong className={sel.dispatch?.is_delayed ? 'text-red' : ''}>{sel.dispatch ? fmtDateTime(sel.dispatch.eta) : '—'}</strong>{sel.dispatch?.is_delayed && <small className="text-red"><AlertTriangle size={11} /> Past ETA</small>}</div>
                <div><Truck size={15} /><span className="muted">Delivery status</span>{sel.dispatch ? <StatusBadge status={sel.dispatch.status} /> : <strong>No active load</strong>}{sel.dispatch && <small className="mono muted">{sel.dispatch.load_code}</small>}</div>
              </div>
              {sel.dispatch && (
                <div className="progress-line">
                  <span className="muted small">{sel.dispatch.pickup_location}</span>
                  <div className="progress"><span style={{ width: `${Math.round(sel.progress * 100)}%` }} /></div>
                  <span className="muted small">{sel.dispatch.delivery_location}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <p className="muted small">Last update {data ? new Date(data.generated_at).toLocaleTimeString() : '—'} · refreshes every {demo ? 2 : 8}s</p>
    </div>
  );
}
