import { useEffect } from 'react';
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';
import GoogleRouteMap from './GoogleRouteMap';
import { GOOGLE_MAPS_KEY } from './GoogleTrackingMap';

export const TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
export const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>';
export const PK_CENTER = [30.3753, 69.3451];

export function FitBounds({ points, padding = 40 }) {
  const map = useMap();
  const key = JSON.stringify(points);
  useEffect(() => {
    const valid = (points || []).filter((p) => Array.isArray(p) && p.length === 2);
    if (valid.length === 1) map.setView(valid[0], 9);
    else if (valid.length > 1) map.fitBounds(valid, { padding: [padding, padding] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

/** Static route preview: pickup (green), delivery (purple) and the path between them. */
export default function RouteMap({ route, from, to, fromLabel, toLabel, height = 320 }) {
  const path = route?.length ? route : from && to ? [from, to] : [];
  return (
    <div className="map-box" style={{ height }}>
      {GOOGLE_MAPS_KEY ? (
        <GoogleRouteMap route={route} from={from} to={to} fromLabel={fromLabel} toLabel={toLabel} />
      ) : (
      <MapContainer center={PK_CENTER} zoom={5} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTR} />
        {path.length > 1 && (
          <>
            <Polyline positions={path} pathOptions={{ color: '#6d28d9', weight: 9, opacity: 0.25 }} />
            <Polyline positions={path} pathOptions={{ color: '#a78bfa', weight: 3.5 }} />
          </>
        )}
        {from && (
          <CircleMarker center={from} radius={8} pathOptions={{ color: '#0b0a10', weight: 2, fillColor: '#34d399', fillOpacity: 1 }}>
            <Tooltip direction="top">Pickup: {fromLabel}</Tooltip>
          </CircleMarker>
        )}
        {to && (
          <CircleMarker center={to} radius={8} pathOptions={{ color: '#0b0a10', weight: 2, fillColor: '#a78bfa', fillOpacity: 1 }}>
            <Tooltip direction="top">Delivery: {toLabel}</Tooltip>
          </CircleMarker>
        )}
        <FitBounds points={path.length ? path : [from, to]} />
      </MapContainer>
      )}
    </div>
  );
}
