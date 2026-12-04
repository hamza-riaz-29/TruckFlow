"""Geocoding and route calculation.

1. Places are first looked up in a built-in list of major cities (works offline).
2. Unknown places are geocoded with OpenStreetMap Nominatim (if USE_NOMINATIM=true).
3. Routes use the public OSRM road-routing API (if USE_OSRM=true); when it is
   unreachable we fall back to a straight-line (haversine) estimate x 1.25 road factor.
"""
import math

import httpx
from fastapi import HTTPException

from .config import settings

CITIES: dict[str, tuple[float, float]] = {
    "Lahore": (31.5204, 74.3587), "Karachi": (24.8607, 67.0011), "Islamabad": (33.6844, 73.0479),
    "Rawalpindi": (33.5651, 73.0169), "Faisalabad": (31.4504, 73.1350), "Multan": (30.1575, 71.5249),
    "Peshawar": (34.0151, 71.5249), "Quetta": (30.1798, 66.9750), "Sialkot": (32.4945, 74.5229),
    "Gujranwala": (32.1877, 74.1945), "Hyderabad": (25.3960, 68.3578), "Bahawalpur": (29.3956, 71.6836),
    "Sargodha": (32.0836, 72.6711), "Sukkur": (27.7052, 68.8574), "Dera Ghazi Khan": (30.0459, 70.6403),
    "Rajanpur": (29.1044, 70.3301), "Sahiwal": (30.6682, 73.1114), "Okara": (30.8138, 73.4534),
    "Rahim Yar Khan": (28.4202, 70.2952), "Gujrat": (32.5731, 74.0789), "Jhelum": (32.9425, 73.7257),
    "Abbottabad": (34.1688, 73.2215), "Mardan": (34.1986, 72.0404), "Gwadar": (25.1216, 62.3254),
    "Port Qasim": (24.7853, 67.3481), "Sheikhupura": (31.7131, 73.9783), "Kasur": (31.1179, 74.4467),
    "Mianwali": (32.5839, 71.5370), "Larkana": (27.5570, 68.2264), "Nawabshah": (26.2442, 68.4100),
    "Torkham": (34.1069, 71.0887), "Wagah": (31.6047, 74.5731),
}

AVG_SPEED_KMH = 55.0  # average loaded-truck speed used for estimates


def city_list() -> list[dict]:
    return [{"name": n, "lat": c[0], "lng": c[1]} for n, c in sorted(CITIES.items())]


def geocode(place: str) -> tuple[float, float]:
    if not place or not place.strip():
        raise HTTPException(400, "Location is required")
    p = place.strip()
    for name, coords in CITIES.items():
        if name.lower() == p.lower() or p.lower().startswith(name.lower() + ","):
            return coords
    if settings.USE_NOMINATIM:
        try:
            r = httpx.get("https://nominatim.openstreetmap.org/search",
                          params={"q": p, "format": "json", "limit": 1},
                          headers={"User-Agent": "TruckFlow-Dispatch/1.0"}, timeout=6)
            data = r.json()
            if data:
                return float(data[0]["lat"]), float(data[0]["lon"])
        except Exception:
            pass
    raise HTTPException(400, f"Could not find location '{p}'. Pick a city from the list or enter coordinates.")


def resolve(place: str, lat=None, lng=None) -> tuple[float, float]:
    if lat not in (None, "") and lng not in (None, ""):
        try:
            return float(lat), float(lng)
        except (TypeError, ValueError):
            raise HTTPException(400, "Invalid coordinates")
    return geocode(place)


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, [a[0], a[1], b[0], b[1]])
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def calculate_route(a: tuple[float, float], b: tuple[float, float]) -> dict:
    """Returns distance_km, duration_hours, geometry [[lat,lng],...] and the source used."""
    if settings.USE_OSRM:
        try:
            url = f"{settings.OSRM_URL}/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}"
            r = httpx.get(url, params={"overview": "simplified", "geometries": "geojson"}, timeout=8)
            data = r.json()
            if data.get("code") == "Ok" and data.get("routes"):
                rt = data["routes"][0]
                coords = [[c[1], c[0]] for c in rt["geometry"]["coordinates"]]
                km = rt["distance"] / 1000
                # OSRM car speeds are optimistic for trucks; use the slower of the two
                hours = max(rt["duration"] / 3600, km / AVG_SPEED_KMH)
                return {"distance_km": round(km, 1), "duration_hours": round(hours, 2),
                        "geometry": coords, "source": "osrm"}
        except Exception:
            pass
    km = haversine_km(a, b) * 1.25
    steps = 24
    geometry = [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps] for i in range(steps + 1)]
    return {"distance_km": round(km, 1), "duration_hours": round(km / AVG_SPEED_KMH, 2),
            "geometry": geometry, "source": "estimate"}


def point_along(geometry: list[list[float]], progress: float) -> list[float]:
    """Interpolated position at ``progress`` (0..1) along a polyline."""
    if not geometry:
        return [0, 0]
    if progress <= 0 or len(geometry) == 1:
        return geometry[0]
    if progress >= 1:
        return geometry[-1]
    seg = [haversine_km(tuple(geometry[i]), tuple(geometry[i + 1])) for i in range(len(geometry) - 1)]
    total = sum(seg) or 1
    target = total * progress
    for i, d in enumerate(seg):
        if target <= d:
            t = target / d if d else 0
            a, b = geometry[i], geometry[i + 1]
            return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
        target -= d
    return geometry[-1]
