import { useEffect } from 'react';
import { AdvancedMarker, APIProvider, ColorScheme, Map, Polyline, useMap } from '@vis.gl/react-google-maps';
import { GOOGLE_MAPS_KEY } from './GoogleTrackingMap';

const MAP_ID = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
const PK_CENTER = { lat: 30.3753, lng: 69.3451 };
const ll = (p) => ({ lat: p[0], lng: p[1] });

const Dot = ({ color, title }) => (
  <div title={title} style={{ width: 14, height: 14, borderRadius: '50%', background: color, border: '2px solid #0b0a10', boxShadow: `0 0 0 2px ${color}`, transform: 'translateY(50%)' }} />
);

function Fit({ points }) {
  const map = useMap();
  const key = JSON.stringify(points);
  useEffect(() => {
    if (!map || !window.google) return;
    const valid = (points || []).filter((p) => Array.isArray(p) && p.length === 2);
    if (valid.length === 1) { map.setCenter(ll(valid[0])); map.setZoom(9); }
    else if (valid.length > 1) {
      const b = new window.google.maps.LatLngBounds();
      valid.forEach((p) => b.extend(ll(p)));
      map.fitBounds(b, 50);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/** Static route preview on Google Maps: pickup (green), delivery (pink), path between them. */
export default function GoogleRouteMap({ route, from, to, fromLabel, toLabel }) {
  const path = route?.length ? route : from && to ? [from, to] : [];
  return (
    <APIProvider apiKey={GOOGLE_MAPS_KEY}>
      <Map mapId={MAP_ID} colorScheme={ColorScheme.DARK} defaultCenter={PK_CENTER} defaultZoom={5}
        gestureHandling="greedy" streetViewControl={false} style={{ height: '100%', width: '100%' }}>
        {path.length > 1 && <Polyline path={path.map(ll)} strokeColor="#a78bfa" strokeWeight={4} strokeOpacity={0.9} />}
        {from && <AdvancedMarker position={ll(from)} title={`Pickup: ${fromLabel || ''}`}><Dot color="#34d399" title={`Pickup: ${fromLabel || ''}`} /></AdvancedMarker>}
        {to && <AdvancedMarker position={ll(to)} title={`Delivery: ${toLabel || ''}`}><Dot color="#f472b6" title={`Delivery: ${toLabel || ''}`} /></AdvancedMarker>}
        <Fit points={path.length ? path : [from, to]} />
      </Map>
    </APIProvider>
  );
}
