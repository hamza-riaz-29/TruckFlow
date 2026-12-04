"""Live tracking (simulated GPS) and route management."""
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, geo
from ..security import require_permission, is_admin
from ..services import ACTIVE_STATUSES
from ..utils import serialize, now, log_activity, get_or_404

router = APIRouter(prefix="/api", tags=["maps"])


@router.get("/tracking")
def tracking(demo: bool = False, _: dict = Depends(require_permission("tracking.view"))):
    """Truck positions.

    No real GPS devices are connected, so positions are SIMULATED: a truck on an active
    dispatch is placed along its planned route according to elapsed time between the
    dispatch date and ETA. ``demo=true`` loops each moving truck along its route every
    2 minutes so movement is visible during a presentation.
    """
    t = now()
    out = []
    for tr in db.trucks.find().sort("truck_code", 1):
        d = db.dispatches.find_one({"truck_id": tr["_id"], "status": {"$in": ACTIVE_STATUSES}})
        driver = None
        item = {"truck_id": str(tr["_id"]), "truck_code": tr["truck_code"], "truck_number": tr["truck_number"],
                "model": tr["model"], "truck_type": tr["truck_type"], "status": tr["status"],
                "position": [tr["lat"], tr["lng"]], "location_label": tr["current_location"],
                "dispatch": None, "progress": None}
        if d:
            driver = db.drivers.find_one({"_id": d["driver_id"]})
            geom = d.get("route_geometry") or [d["pickup_coords"], d["delivery_coords"]]
            if d["status"] == "Assigned":
                progress = 0.0
            elif demo:
                seed = int(str(d["_id"])[-4:], 16) % 120
                progress = ((time.time() + seed) % 120) / 120
            else:
                span = (d["eta"] - d["dispatch_date"]).total_seconds() or 1
                progress = min(0.99, max(0.01, (t - d["dispatch_date"]).total_seconds() / span))
            pos = geo.point_along(geom, progress)
            remaining = round(d["distance_km"] * (1 - progress), 1)
            item.update({
                "position": pos, "progress": round(progress, 3),
                "location_label": (f"At pickup: {d['pickup_location']}" if d["status"] == "Assigned"
                                   else f"En route to {d['delivery_location']} ({round(progress * 100)}%)"),
                "dispatch": {"id": str(d["_id"]), "dispatch_code": d["dispatch_code"], "load_code": d["load_code"],
                             "status": d["status"], "pickup_location": d["pickup_location"],
                             "delivery_location": d["delivery_location"], "pickup_coords": d["pickup_coords"],
                             "delivery_coords": d["delivery_coords"], "route": geom,
                             "eta": serialize(d["eta"]), "distance_km": d["distance_km"],
                             "remaining_km": remaining, "is_delayed": d["eta"] < t},
            })
        elif tr.get("assigned_driver_id"):
            driver = db.drivers.find_one({"_id": tr["assigned_driver_id"]})
        item["driver"] = {"name": driver["full_name"], "phone": driver["phone"]} if driver else None
        out.append(item)
    return {"mode": "simulated", "demo_loop": demo, "generated_at": serialize(t), "trucks": out}


# ------------------------------------------------------------------ routes
class CalcIn(BaseModel):
    origin: str = Field(min_length=2)
    destination: str = Field(min_length=2)
    origin_lat: float | None = None
    origin_lng: float | None = None
    dest_lat: float | None = None
    dest_lng: float | None = None


@router.post("/routes/calculate")
def calculate(body: CalcIn, _: dict = Depends(require_permission("routes.view"))):
    a = geo.resolve(body.origin, body.origin_lat, body.origin_lng)
    b = geo.resolve(body.destination, body.dest_lat, body.dest_lng)
    if a == b:
        raise HTTPException(400, "Origin and destination must be different")
    r = geo.calculate_route(a, b)
    return {"origin": body.origin, "destination": body.destination, "origin_coords": list(a),
            "dest_coords": list(b), **r, "straight_line_km": round(geo.haversine_km(a, b), 1)}


class SaveRouteIn(CalcIn):
    name: str = Field(min_length=2, max_length=80)
    notes: str = ""


@router.get("/routes")
def list_routes(_: dict = Depends(require_permission("routes.view"))):
    return serialize(list(db.routes.find().sort("use_count", -1)))


@router.post("/routes", status_code=201)
def save_route(body: SaveRouteIn, user: dict = Depends(require_permission("routes.manage"))):
    r = calculate(body, user)
    doc = {"name": body.name.strip(), "origin": body.origin.strip(), "destination": body.destination.strip(),
           "origin_coords": r["origin_coords"], "dest_coords": r["dest_coords"], "distance_km": r["distance_km"],
           "duration_hours": r["duration_hours"], "geometry": r["geometry"], "source": r["source"],
           "notes": body.notes, "use_count": 0, "created_by": user["_id"], "created_by_name": user["full_name"],
           "created_at": now()}
    doc["_id"] = db.routes.insert_one(doc).inserted_id
    log_activity(user, f"Saved route '{doc['name']}' ({doc['origin']} → {doc['destination']})", "route")
    return serialize(doc)


@router.post("/routes/{rid}/use")
def use_route(rid: str, _: dict = Depends(require_permission("routes.view"))):
    r = get_or_404(db.routes, rid, "Route")
    db.routes.update_one({"_id": r["_id"]}, {"$inc": {"use_count": 1}})
    return serialize(db.routes.find_one({"_id": r["_id"]}))


@router.delete("/routes/{rid}")
def delete_route(rid: str, user: dict = Depends(require_permission("routes.manage"))):
    r = get_or_404(db.routes, rid, "Route")
    if not is_admin(user) and r.get("created_by") != user["_id"]:
        raise HTTPException(403, "You can only delete routes you saved")
    db.routes.delete_one({"_id": r["_id"]})
    log_activity(user, f"Deleted saved route '{r['name']}'", "route")
    return {"message": "Route deleted"}
