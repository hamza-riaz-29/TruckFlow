import { useState } from 'react';
import { ArrowRight, Bookmark, Clock, Gauge, Loader2, Route as RouteIcon, Ruler, Search, Trash2 } from 'lucide-react';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import RouteMap from '../components/RouteMap';
import { CityInput, EmptyState, Field, fmtHours, Modal, PageHeader, runAction, useFetch } from '../components/ui';

export default function RoutesPage() {
  const { can, user, isAdmin } = useAuth();
  const { toast, confirm } = useUI();
  const [origin, setOrigin] = useState('');
  const [dest, setDest] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const { data: saved, reload } = useFetch('/routes');

  const calc = async (o = origin, d = dest) => {
    if (!o.trim() || !d.trim()) return toast('Enter pickup and destination', 'error');
    setBusy(true);
    try {
      const r = await api.post('/routes/calculate', { origin: o, destination: d });
      setResult(r.data);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const applySaved = async (r) => {
    setOrigin(r.origin);
    setDest(r.destination);
    setResult({ ...r, origin_coords: r.origin_coords, dest_coords: r.dest_coords, straight_line_km: null });
    api.post(`/routes/${r.id}/use`).then(reload).catch(() => {});
  };

  const save = async () => {
    if (name.trim().length < 2) return toast('Give the route a name', 'error');
    if (await runAction(() => api.post('/routes', { name, origin, destination: dest }), toast, 'Route saved')) {
      setSaving(false);
      setName('');
      reload();
    }
  };

  const del = async (r) => {
    if (!(await confirm({ title: 'Delete saved route?', message: `"${r.name}" will be removed.` }))) return;
    if (await runAction(() => api.delete(`/routes/${r.id}`), toast, 'Route deleted')) reload();
  };

  return (
    <div className="page">
      <PageHeader icon={RouteIcon} title="Route Management" subtitle="Plan routes, estimate distance and travel time, and save frequent lanes." />
      <div className="route-layout">
        <div className="stack">
          <div className="card">
            <form className="form-stack" onSubmit={(e) => { e.preventDefault(); calc(); }}>
              <Field label="Pickup location"><CityInput id="ro" value={origin} onChange={setOrigin} placeholder="e.g. Lahore" /></Field>
              <Field label="Destination"><CityInput id="rd" value={dest} onChange={setDest} placeholder="e.g. Karachi" /></Field>
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? <Loader2 className="spin" size={17} /> : <Search size={17} />} Calculate route</button>
            </form>
            <p className="muted small mt">Pick from the city list or type any place name. Road routes come from OpenStreetMap (OSRM); if that service is unreachable a distance estimate is shown.</p>
          </div>
          {result && (
            <div className="card route-result">
              <h3>{result.origin} <ArrowRight size={16} /> {result.destination}</h3>
              <div className="route-facts">
                <div><Ruler size={18} /><span className="muted">Distance</span><strong>{result.distance_km} km</strong></div>
                <div><Clock size={18} /><span className="muted">Travel time</span><strong>{fmtHours(result.duration_hours)}</strong></div>
                <div><Gauge size={18} /><span className="muted">Avg. speed</span><strong>{Math.round(result.distance_km / result.duration_hours)} km/h</strong></div>
              </div>
              <p className="muted small">Source: {result.source === 'osrm' ? 'OSRM road routing' : 'straight-line × 1.25 road factor estimate'}{result.straight_line_km ? ` · straight-line ${result.straight_line_km} km` : ''}. Travel time assumes loaded-truck speeds (max 55 km/h average).</p>
              {can('routes.manage') && <button className="btn btn-ghost btn-block" onClick={() => { setName(`${result.origin} – ${result.destination}`); setSaving(true); }}><Bookmark size={16} /> Save as frequent route</button>}
            </div>
          )}
          <div className="card">
            <div className="card-head"><h3>Saved routes</h3><span className="muted small">most used first</span></div>
            {!saved?.length ? <EmptyState title="No saved routes" /> : (
              <div className="list">
                {saved.map((r) => (
                  <div key={r.id} className="list-row clickable" onClick={() => applySaved(r)}>
                    <div className="list-main"><strong>{r.name}</strong><span>{r.origin} → {r.destination}</span><small className="muted">{r.distance_km} km · {fmtHours(r.duration_hours)} · used {r.use_count}×</small></div>
                    {can('routes.manage') && (isAdmin || r.created_by === user.id) && (
                      <button className="icon-btn danger" onClick={(e) => { e.stopPropagation(); del(r); }} aria-label="Delete route"><Trash2 size={16} /></button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="card flush route-map-card">
          <RouteMap route={result?.geometry} from={result?.origin_coords} to={result?.dest_coords} fromLabel={result?.origin} toLabel={result?.destination} height="100%" />
        </div>
      </div>
      {saving && (
        <Modal title="Save route" onClose={() => setSaving(false)} footer={<><button className="btn btn-ghost" onClick={() => setSaving(false)}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
          <Field label="Route name"><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        </Modal>
      )}
    </div>
  );
}
