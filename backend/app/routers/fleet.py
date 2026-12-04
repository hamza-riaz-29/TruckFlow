"""Truck and driver management."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, EmailStr

from .. import db, geo
from ..db import next_code
from ..security import require_permission
from ..services import TRUCK_STATUSES, DRIVER_STATUSES, active_dispatch_for
from ..utils import serialize, now, log_activity, get_or_404, opt_oid, regex, parse_dt
from .auth import PHONE_RE

router = APIRouter(prefix="/api", tags=["fleet"])

MANUAL_TRUCK_STATUSES = ["Available", "Under Maintenance", "Inactive"]
MANUAL_DRIVER_STATUSES = ["Available", "On Break", "Inactive"]


# ------------------------------------------------------------------ trucks
class TruckIn(BaseModel):
    truck_number: str = Field(min_length=2, max_length=20)
    model: str = Field(min_length=1, max_length=60)
    truck_type: str = Field(min_length=1, max_length=40)
    capacity_tons: float = Field(gt=0, le=200)
    current_location: str = Field(min_length=2)
    lat: float | None = None
    lng: float | None = None
    status: str = "Available"
    registration_number: str = ""
    registration_expiry: str | None = None
    manufacture_year: int | None = Field(default=None, ge=1980, le=2100)
    vin: str = ""
    next_maintenance: str | None = None


def truck_out(t: dict) -> dict:
    d = serialize(t)
    drv = db.drivers.find_one({"_id": t.get("assigned_driver_id")}) if t.get("assigned_driver_id") else None
    d["assigned_driver_name"] = drv["full_name"] if drv else None
    act = active_dispatch_for("truck_id", t["_id"])
    d["active_load"] = act["load_code"] if act else None
    return d


@router.get("/trucks")
def list_trucks(q: str = "", status: str = "", available_only: bool = False,
                _: dict = Depends(require_permission("trucks.view"))):
    flt: dict = {}
    if q:
        flt["$or"] = [{"truck_number": regex(q)}, {"model": regex(q)}, {"truck_type": regex(q)},
                      {"truck_code": regex(q)}, {"current_location": regex(q)}]
    if status:
        flt["status"] = status
    if available_only:
        flt["status"] = "Available"
    items = [truck_out(t) for t in db.trucks.find(flt).sort("truck_code", 1)]
    if available_only:
        items = [t for t in items if not t["active_load"]]
    return items


@router.get("/trucks/{truck_id}")
def get_truck(truck_id: str, _: dict = Depends(require_permission("trucks.view"))):
    t = get_or_404(db.trucks, truck_id, "Truck")
    d = truck_out(t)
    d["recent_dispatches"] = serialize(list(db.dispatches.find(
        {"truck_id": t["_id"]}, {"route_geometry": 0}).sort("dispatch_date", -1).limit(10)))
    return d


def _truck_doc(body: TruckIn) -> dict:
    if body.status not in TRUCK_STATUSES:
        raise HTTPException(400, "Invalid truck status")
    lat, lng = geo.resolve(body.current_location, body.lat, body.lng)
    return {"truck_number": body.truck_number.strip().upper(), "model": body.model.strip(),
            "truck_type": body.truck_type.strip(), "capacity_tons": body.capacity_tons,
            "current_location": body.current_location.strip(), "lat": lat, "lng": lng, "status": body.status,
            "registration_number": body.registration_number.strip(),
            "registration_expiry": parse_dt(body.registration_expiry, "registration expiry"),
            "manufacture_year": body.manufacture_year, "vin": body.vin.strip(),
            "next_maintenance": parse_dt(body.next_maintenance, "next maintenance"), "updated_at": now()}


@router.post("/trucks", status_code=201)
def create_truck(body: TruckIn, user: dict = Depends(require_permission("trucks.manage"))):
    doc = _truck_doc(body)
    if doc["status"] not in MANUAL_TRUCK_STATUSES:
        raise HTTPException(400, "'On the Road' is set automatically when a truck is dispatched")
    if db.trucks.find_one({"truck_number": doc["truck_number"]}):
        raise HTTPException(409, "A truck with this number/plate already exists")
    doc.update({"truck_code": next_code("TRK"), "assigned_driver_id": None, "created_at": now(),
                "created_by": user["_id"]})
    doc["_id"] = db.trucks.insert_one(doc).inserted_id
    log_activity(user, f"Registered new truck {doc['truck_number']} ({doc['truck_code']})", "truck")
    return truck_out(doc)


@router.put("/trucks/{truck_id}")
def update_truck(truck_id: str, body: TruckIn, user: dict = Depends(require_permission("trucks.manage"))):
    t = get_or_404(db.trucks, truck_id, "Truck")
    doc = _truck_doc(body)
    active = active_dispatch_for("truck_id", t["_id"])
    if active:
        doc["status"] = t["status"]  # status is controlled by the active dispatch
    elif doc["status"] not in MANUAL_TRUCK_STATUSES:
        raise HTTPException(400, "'On the Road' is set automatically when a truck is dispatched")
    if doc["truck_number"] != t["truck_number"] and db.trucks.find_one({"truck_number": doc["truck_number"]}):
        raise HTTPException(409, "A truck with this number/plate already exists")
    db.trucks.update_one({"_id": t["_id"]}, {"$set": doc})
    log_activity(user, f"Updated truck {doc['truck_number']}", "truck")
    return truck_out(db.trucks.find_one({"_id": t["_id"]}))


@router.delete("/trucks/{truck_id}")
def delete_truck(truck_id: str, user: dict = Depends(require_permission("trucks.manage"))):
    t = get_or_404(db.trucks, truck_id, "Truck")
    if active_dispatch_for("truck_id", t["_id"]):
        raise HTTPException(409, "Cannot delete a truck that is on an active dispatch")
    db.drivers.update_many({"assigned_truck_id": t["_id"]}, {"$set": {"assigned_truck_id": None}})
    db.trucks.delete_one({"_id": t["_id"]})
    log_activity(user, f"Deleted truck {t['truck_number']}", "truck")
    return {"message": "Truck deleted"}


# ------------------------------------------------------------------ drivers
class DriverIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    phone: str
    email: EmailStr
    license_number: str = Field(min_length=4, max_length=30)
    license_expiry: str
    experience_years: float = Field(ge=0, le=60)
    status: str = "Available"
    address: str = ""


def driver_out(d: dict) -> dict:
    o = serialize(d)
    t = db.trucks.find_one({"_id": d.get("assigned_truck_id")}) if d.get("assigned_truck_id") else None
    o["assigned_truck_number"] = t["truck_number"] if t else None
    act = active_dispatch_for("driver_id", d["_id"])
    o["active_load"] = act["load_code"] if act else None
    exp = d.get("license_expiry")
    o["license_days_left"] = (exp - now()).days if isinstance(exp, datetime) else None
    return o


@router.get("/drivers")
def list_drivers(q: str = "", status: str = "", available_only: bool = False,
                 _: dict = Depends(require_permission("drivers.view"))):
    flt: dict = {}
    if q:
        flt["$or"] = [{"full_name": regex(q)}, {"phone": regex(q)}, {"email": regex(q)},
                      {"license_number": regex(q)}, {"driver_code": regex(q)}]
    if status:
        flt["status"] = status
    if available_only:
        flt["status"] = "Available"
        flt["license_expiry"] = {"$gt": now()}
    items = [driver_out(d) for d in db.drivers.find(flt).sort("driver_code", 1)]
    if available_only:
        items = [d for d in items if not d["active_load"]]
    return items


@router.get("/drivers/{driver_id}")
def get_driver(driver_id: str, _: dict = Depends(require_permission("drivers.view"))):
    d = get_or_404(db.drivers, driver_id, "Driver")
    o = driver_out(d)
    o["recent_dispatches"] = serialize(list(db.dispatches.find(
        {"driver_id": d["_id"]}, {"route_geometry": 0}).sort("dispatch_date", -1).limit(10)))
    o["completed_deliveries"] = db.delivery_history.count_documents({"driver_id": d["_id"], "outcome": "Delivered"})
    return o


def _driver_doc(body: DriverIn) -> dict:
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    if body.status not in DRIVER_STATUSES:
        raise HTTPException(400, "Invalid driver status")
    return {"full_name": body.full_name.strip(), "phone": body.phone.strip(), "email": body.email.lower(),
            "license_number": body.license_number.strip().upper(),
            "license_expiry": parse_dt(body.license_expiry, "license expiry"),
            "experience_years": body.experience_years, "status": body.status, "address": body.address.strip(),
            "updated_at": now()}


@router.post("/drivers", status_code=201)
def create_driver(body: DriverIn, user: dict = Depends(require_permission("drivers.manage"))):
    doc = _driver_doc(body)
    if doc["status"] not in MANUAL_DRIVER_STATUSES:
        raise HTTPException(400, "'On Duty' is set automatically when a driver is dispatched")
    if db.drivers.find_one({"license_number": doc["license_number"]}):
        raise HTTPException(409, "A driver with this license number already exists")
    doc.update({"driver_code": next_code("DRV"), "assigned_truck_id": None, "created_at": now(),
                "created_by": user["_id"]})
    doc["_id"] = db.drivers.insert_one(doc).inserted_id
    log_activity(user, f"Registered new driver {doc['full_name']} ({doc['driver_code']})", "driver")
    return driver_out(doc)


@router.put("/drivers/{driver_id}")
def update_driver(driver_id: str, body: DriverIn, user: dict = Depends(require_permission("drivers.manage"))):
    d = get_or_404(db.drivers, driver_id, "Driver")
    doc = _driver_doc(body)
    if active_dispatch_for("driver_id", d["_id"]):
        doc["status"] = d["status"]
    elif doc["status"] not in MANUAL_DRIVER_STATUSES:
        raise HTTPException(400, "'On Duty' is set automatically when a driver is dispatched")
    if doc["license_number"] != d["license_number"] and db.drivers.find_one({"license_number": doc["license_number"]}):
        raise HTTPException(409, "A driver with this license number already exists")
    db.drivers.update_one({"_id": d["_id"]}, {"$set": doc})
    log_activity(user, f"Updated driver {doc['full_name']}", "driver")
    return driver_out(db.drivers.find_one({"_id": d["_id"]}))


@router.delete("/drivers/{driver_id}")
def delete_driver(driver_id: str, user: dict = Depends(require_permission("drivers.manage"))):
    d = get_or_404(db.drivers, driver_id, "Driver")
    if active_dispatch_for("driver_id", d["_id"]):
        raise HTTPException(409, "Cannot delete a driver who is on an active dispatch")
    db.trucks.update_many({"assigned_driver_id": d["_id"]}, {"$set": {"assigned_driver_id": None}})
    db.drivers.delete_one({"_id": d["_id"]})
    log_activity(user, f"Deleted driver {d['full_name']}", "driver")
    return {"message": "Driver deleted"}


class AssignTruckIn(BaseModel):
    truck_id: str | None = None


@router.post("/drivers/{driver_id}/assign-truck")
def assign_truck(driver_id: str, body: AssignTruckIn, user: dict = Depends(require_permission("drivers.manage"))):
    """Permanent driver ↔ truck pairing (used as the default when dispatching)."""
    d = get_or_404(db.drivers, driver_id, "Driver")
    if d.get("status") == "Inactive" and body.truck_id:
        raise HTTPException(409, "Inactive drivers cannot be assigned to a truck")
    # unlink current pairings
    db.trucks.update_many({"assigned_driver_id": d["_id"]}, {"$set": {"assigned_driver_id": None}})
    db.drivers.update_one({"_id": d["_id"]}, {"$set": {"assigned_truck_id": None}})
    msg = f"Unassigned truck from driver {d['full_name']}"
    tid = opt_oid(body.truck_id, "truck_id")
    if tid:
        t = get_or_404(db.trucks, tid, "Truck")
        if t["status"] == "Inactive":
            raise HTTPException(409, "Inactive trucks cannot be assigned")
        if t.get("assigned_driver_id"):
            db.drivers.update_one({"_id": t["assigned_driver_id"]}, {"$set": {"assigned_truck_id": None}})
        db.trucks.update_one({"_id": t["_id"]}, {"$set": {"assigned_driver_id": d["_id"]}})
        db.drivers.update_one({"_id": d["_id"]}, {"$set": {"assigned_truck_id": t["_id"]}})
        msg = f"Assigned driver {d['full_name']} to truck {t['truck_number']}"
    log_activity(user, msg, "assignment")
    return driver_out(db.drivers.find_one({"_id": d["_id"]}))


@router.get("/meta/options")
def options(_: dict = Depends(require_permission())):
    from ..services import LOAD_STATUSES, DISPATCH_STATUSES, PAYMENT_STATUSES, PAYMENT_METHODS
    return {"truck_statuses": TRUCK_STATUSES, "driver_statuses": DRIVER_STATUSES,
            "manual_truck_statuses": MANUAL_TRUCK_STATUSES, "manual_driver_statuses": MANUAL_DRIVER_STATUSES,
            "load_statuses": LOAD_STATUSES, "dispatch_statuses": DISPATCH_STATUSES,
            "payment_statuses": PAYMENT_STATUSES, "payment_methods": PAYMENT_METHODS,
            "truck_types": ["Flatbed", "Dry Van", "Refrigerated", "Tanker", "Container Carrier", "Dump Truck",
                            "Car Carrier", "Box Truck"],
            "cities": geo.city_list()}
