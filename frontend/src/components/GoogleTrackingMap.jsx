import { useEffect } from 'react';
import { AdvancedMarker, APIProvider, ColorScheme, Map, Polyline, useMap } from '@vis.gl/react-google-maps';

/** Google Maps key from frontend/.env.local (VITE_GOOGLE_MAPS_API_KEY). Empty → the Leaflet map is used instead. */
export const GOOGLE_MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';

const ll = (p) => ({ lat: p[0], lng: p[1] });

function FitToPoints({ points, padding = 60, fitKey }) {
  const map = useMap();
  const key = JSON.stringify(points);
  useEffect(() => {
    if (!map || !window.google) return;
    const valid = (points || []).filter((p) => Array.isArray(p) && p.length === 2);
    if (valid.length === 1) { map.setCenter(ll(valid[0])); map.setZoom(9); }
    else if (valid.length > 1) {
      const b = new window.google.maps.LatLngBounds();
      valid.forEach((p) => b.extend(ll(p)));
      map.fitBounds(b, padding);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, fitKey]);
  return null;
}

const TRUCK_SVG = (
  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" /><path d="M15 18H9" />
    <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
    <circle cx="17" cy="18" r="2" /><circle cx="7" cy="18" r="2" />
  </svg>
);

const Dot = ({ color, title }) => (
  <div title={title} style={{ width: 12, height: 12, borderRadius: '50%', background: color, border: '2px solid #0b0a10', transform: 'translateY(50%)' }} />
);

/** Live tracking on Google Maps: routes, pickup/destination points and truck markers. */
export default function GoogleTrackingMap({ trucks, selected, onSelect, focusPoints, fitKey, colors, center }) {
  return (
    <APIProvider apiKey={GOOGLE_MAPS_KEY}>
      <Map
        mapId={MAP_ID}
        colorScheme={ColorScheme.DARK}
        defaultCenter={ll(center)}
        defaultZoom={5}
        gestureHandling="greedy"
        streetViewControl={false}
        style={{ height: '100%', width: '100%' }}
      >
        {trucks.filter((t) => t.dispatch).map((t) => (
          <Polyline
            key={`r-${t.truck_id}`}
            path={t.dispatch.route.map(ll)}
            strokeColor={selected === t.truck_id ? '#c4b5fd' : '#7c3aed'}
            strokeWeight={selected === t.truck_id ? 5 : 3}
            strokeOpacity={selected && selected !== t.truck_id ? 0.25 : 0.9}
          />
        ))}
        {trucks.filter((t) => t.dispatch).map((t) => (
          <AdvancedMarker key={`p-${t.truck_id}`} position={ll(t.dispatch.pickup_coords)} title={`Pickup · ${t.dispatch.pickup_location} (${t.dispatch.load_code})`}>
            <Dot color="#34d399" title={`Pickup · ${t.dispatch.pickup_location}`} />
          </AdvancedMarker>
        ))}
        {trucks.filter((t) => t.dispatch).map((t) => (
          <AdvancedMarker key={`d-${t.truck_id}`} position={ll(t.dispatch.delivery_coords)} title={`Destination · ${t.dispatch.delivery_location} (${t.dispatch.load_code})`}>
            <Dot color="#f472b6" title={`Destination · ${t.dispatch.delivery_location}`} />
          </AdvancedMarker>
        ))}
        {trucks.map((t) => (
          <AdvancedMarker key={t.truck_id} position={ll(t.position)} title={`${t.truck_number} · ${t.status}`}
            zIndex={selected === t.truck_id ? 1000 : 10} onClick={() => onSelect(t.truck_id)}>
            <div className="truck-marker-wrap" style={{ transform: 'translateY(50%)' }}>
              <div className={`truck-marker ${selected === t.truck_id ? 'sel' : ''} ${t.status === 'On the Road' ? 'moving' : ''}`}
                style={{ '--c': colors[t.status] || '#a78bfa' }}>
                {TRUCK_SVG}
              </div>
            </div>
          </AdvancedMarker>
        ))}
        <FitToPoints points={focusPoints} fitKey={fitKey} />
      </Map>
    </APIProvider>
  );
}
