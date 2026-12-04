"""Customers, loads and dispatches."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, EmailStr

from .. import db, geo
from ..db import next_code
from ..security import require_permission, is_admin, has_permission
from ..services import (LOAD_STATUSES, ACTIVE_STATUSES, DISPATCH_STATUSES, active_dispatch_for, create_dispatch,
                        update_dispatch_status, cancel_load, check_assignment as validate_assignment)
from ..utils import serialize, now, log_activity, get_or_404, oid, regex, parse_dt, money, notify
from .auth import PHONE_RE

router = APIRouter(prefix="/api", tags=["operations"])


# ------------------------------------------------------------------ customers
class CustomerIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    company: str = ""
    email: EmailStr
    phone: str
    address: str = ""


def customer_stats(c: dict) -> dict:
    o = serialize(c)
    o["total_orders"] = db.loads.count_documents({"customer_id": c["_id"]})
    o["active_orders"] = db.loads.count_documents({"customer_id": c["_id"], "status": {"$in": ACTIVE_STATUSES + ["Pending"]}})
    paid = [p for p in db.payments.find({"customer_id": c["_id"]})]
    o["total_payments"] = round(sum(money(p.get("amount_paid")) for p in paid), 2)
    o["outstanding"] = round(sum(money(p["amount"]) - money(p.get("amount_paid")) for p in paid
                                 if p["status"] != "Paid"), 2)
    return o


@router.get("/customers")
def list_customers(q: str = "", _: dict = Depends(require_permission("customers.view"))):
    flt = {"$or": [{"name": regex(q)}, {"company": regex(q)}, {"email": regex(q)}, {"phone": regex(q)},
                   {"customer_code": regex(q)}]} if q else {}
    return [customer_stats(c) for c in db.customers.find(flt).sort("customer_code", 1)]


@router.get("/customers/{cid}")
def get_customer(cid: str, user: dict = Depends(require_permission("customers.view"))):
    c = get_or_404(db.customers, cid, "Customer")
    o = customer_stats(c)
    lds = serialize(list(db.loads.find({"customer_id": c["_id"]}).sort("created_at", -1)))
    o["active_loads"] = [l for l in lds if l["status"] in ACTIVE_STATUSES + ["Pending"]]
    o["previous_loads"] = [l for l in lds if l["status"] in ("Delivered", "Cancelled")]
    if not has_permission(user, "payments.view"):
        o.pop("total_payments", None)
        o.pop("outstanding", None)
    return o


def _cust_doc(body: CustomerIn) -> dict:
    if not PHONE_RE.match(body.phone.strip()):
        raise HTTPException(400, "Enter a valid phone number")
    return {"name": body.name.strip(), "company": body.company.strip(), "email": body.email.lower(),
            "phone": body.phone.strip(), "address": body.address.strip(), "updated_at": now()}


@router.post("/customers", status_code=201)
def create_customer(body: CustomerIn, user: dict = Depends(require_permission("customers.manage"))):
    doc = _cust_doc(body)
    doc.update({"customer_code": next_code("CUS"), "created_at": now(), "created_by": user["_id"]})
    doc["_id"] = db.customers.insert_one(doc).inserted_id
    log_activity(user, f"Added customer {doc['name']} ({doc['customer_code']})", "customer")
    return customer_stats(doc)


@router.put("/customers/{cid}")
def update_customer(cid: str, body: CustomerIn, user: dict = Depends(require_permission("customers.manage"))):
    c = get_or_404(db.customers, cid, "Customer")
    doc = _cust_doc(body)
    db.customers.update_one({"_id": c["_id"]}, {"$set": doc})
    db.loads.update_many({"customer_id": c["_id"]}, {"$set": {"customer_name": doc["name"], "customer_contact": doc["phone"]}})
    log_activity(user, f"Updated customer {doc['name']}", "customer")
    return customer_stats(db.customers.find_one({"_id": c["_id"]}))


@router.delete("/customers/{cid}")
def delete_customer(cid: str, user: dict = Depends(require_permission("customers.manage"))):
    c = get_or_404(db.customers, cid, "Customer")
    if db.loads.count_documents({"customer_id": c["_id"], "status": {"$in": ACTIVE_STATUSES + ["Pending"]}}):
        raise HTTPException(409, "This customer has pending or active loads. Cancel or complete them first.")
    db.customers.delete_one({"_id": c["_id"]})
    log_activity(user, f"Deleted customer {c['name']}", "customer")
    return {"message": "Customer deleted"}


# ------------------------------------------------------------------ loads
class LoadIn(BaseModel):
    customer_id: str
    customer_contact: str = ""
    pickup_location: str = Field(min_length=2)
    pickup_lat: float | None = None
    pickup_lng: float | None = None
    delivery_location: str = Field(min_length=2)
    delivery_lat: float | None = None
    delivery_lng: float | None = None
    pickup_date: str
    expected_delivery_date: str
    cargo_description: str = Field(min_length=2, max_length=300)
    cargo_weight: float = Field(gt=0, le=200)
    price: float = Field(gt=0)
    notes: str = ""


def load_out(l: dict) -> dict:
    o = serialize(l)
    t = db.trucks.find_one({"_id": l.get("truck_id")}) if l.get("truck_id") else None
    d = db.drivers.find_one({"_id": l.get("driver_id")}) if l.get("driver_id") else None
    o["truck_number"] = t["truck_number"] if t else None
    o["driver_name"] = d["full_name"] if d else None
    return o


@router.get("/loads")
def list_loads(q: str = "", status: str = "", customer_id: str = "", date_from: str = "", date_to: str = "",
               _: dict = Depends(require_permission("loads.view"))):
    flt: dict = {}
    if q:
        flt["$or"] = [{"load_code": regex(q)}, {"customer_name": regex(q)}, {"pickup_location": regex(q)},
                      {"delivery_location": regex(q)}, {"cargo_description": regex(q)}]
    if status:
        flt["status"] = status
    if customer_id:
        flt["customer_id"] = oid(customer_id)
    rng = {}
    if date_from:
        rng["$gte"] = parse_dt(date_from, "date_from")
    if date_to:
        rng["$lte"] = parse_dt(date_to + "T23:59:59" if len(date_to) == 10 else date_to, "date_to")
    if rng:
        flt["pickup_date"] = rng
    return [load_out(l) for l in db.loads.find(flt).sort("created_at", -1)]


@router.get("/loads/{lid}")
def get_load(lid: str, _: dict = Depends(require_permission("loads.view"))):
    l = get_or_404(db.loads, lid, "Load")
    o = load_out(l)
    d = db.dispatches.find_one({"load_id": l["_id"]}, sort=[("created_at", -1)])
    o["dispatch"] = serialize(d) if d else None
    return o


def _load_doc(body: LoadIn) -> dict:
    c = get_or_404(db.customers, body.customer_id, "Customer")
    pu = parse_dt(body.pickup_date, "pickup date")
    de = parse_dt(body.expected_delivery_date, "expected delivery date")
    if de <= pu:
        raise HTTPException(400, "Expected delivery must be after pickup date")
    plat, plng = geo.resolve(body.pickup_location, body.pickup_lat, body.pickup_lng)
    dlat, dlng = geo.resolve(body.delivery_location, body.delivery_lat, body.delivery_lng)
    if (plat, plng) == (dlat, dlng):
        raise HTTPException(400, "Pickup and delivery locations must be different")
    return {"customer_id": c["_id"], "customer_name": c["name"],
            "customer_contact": body.customer_contact.strip() or c["phone"],
            "pickup_location": body.pickup_location.strip(), "pickup_lat": plat, "pickup_lng": plng,
            "delivery_location": body.delivery_location.strip(), "delivery_lat": dlat, "delivery_lng": dlng,
            "pickup_date": pu, "expected_delivery_date": de, "cargo_description": body.cargo_description.strip(),
            "cargo_weight": body.cargo_weight, "price": round(body.price, 2), "notes": body.notes.strip(),
            "updated_at": now()}


@router.post("/loads", status_code=201)
def create_load(body: LoadIn, user: dict = Depends(require_permission("loads.manage"))):
    doc = _load_doc(body)
    doc.update({"load_code": next_code("LD"), "status": "Pending", "truck_id": None, "driver_id": None,
                "dispatch_id": None, "created_at": now(), "created_by": user["_id"],
                "created_by_name": user["full_name"]})
    doc["_id"] = db.loads.insert_one(doc).inserted_id
    notify("load_created", "New load created",
           f"Load {doc['load_code']} for {doc['customer_name']}: {doc['pickup_location']} → {doc['delivery_location']}")
    log_activity(user, f"Created load {doc['load_code']} for {doc['customer_name']}", "load")
    return load_out(doc)


@router.put("/loads/{lid}")
def update_load(lid: str, body: LoadIn, user: dict = Depends(require_permission("loads.manage"))):
    l = get_or_404(db.loads, lid, "Load")
    if l["status"] == "Pending":
        doc = _load_doc(body)
    else:
        # once dispatched, route/customer/dates are locked; only descriptive fields can change
        doc = {"cargo_description": body.cargo_description.strip(), "notes": body.notes.strip(),
               "customer_contact": body.customer_contact.strip() or l.get("customer_contact", ""),
               "updated_at": now()}
        if l["status"] not in ("Delivered", "Cancelled"):
            doc["price"] = round(body.price, 2)
    db.loads.update_one({"_id": l["_id"]}, {"$set": doc})
    log_activity(user, f"Updated load {l['load_code']}", "load")
    return load_out(db.loads.find_one({"_id": l["_id"]}))


class LoadStatusIn(BaseModel):
    status: str
    reason: str = ""


@router.patch("/loads/{lid}/status")
def load_status(lid: str, body: LoadStatusIn, user: dict = Depends(require_permission("loads.manage"))):
    l = get_or_404(db.loads, lid, "Load")
    if body.status not in LOAD_STATUSES:
        raise HTTPException(400, "Invalid status")
    if body.status == "Cancelled":
        cancel_load(l, user, body.reason)
    else:
        d = active_dispatch_for("load_id", l["_id"])
        if not d:
            raise HTTPException(409, "Assign a truck and driver first (Dispatch Management) before changing status")
        if not has_permission(user, "dispatch.manage"):
            raise HTTPException(403, "You do not have permission to update dispatch status")
        update_dispatch_status(d, body.status, user, body.reason)
    return load_out(db.loads.find_one({"_id": l["_id"]}))


@router.delete("/loads/{lid}")
def delete_load(lid: str, user: dict = Depends(require_permission("loads.manage"))):
    l = get_or_404(db.loads, lid, "Load")
    if l["status"] in ACTIVE_STATUSES:
        raise HTTPException(409, "Cannot delete a load that is currently being dispatched. Cancel it first.")
    if l["status"] == "Delivered" and not is_admin(user):
        raise HTTPException(403, "Only admins can delete delivered loads")
    db.loads.delete_one({"_id": l["_id"]})
    log_activity(user, f"Deleted load {l['load_code']}", "load")
    return {"message": "Load deleted"}


# ------------------------------------------------------------------ dispatches
class DispatchIn(BaseModel):
    load_id: str
    truck_id: str
    driver_id: str
    dispatch_date: str | None = None
    eta: str | None = None
    notes: str = ""


@router.get("/dispatches")
def list_dispatches(q: str = "", status: str = "", scope: str = "", mine: bool = False,
                    user: dict = Depends(require_permission("dispatch.view"))):
    flt: dict = {}
    if q:
        flt["$or"] = [{"dispatch_code": regex(q)}, {"load_code": regex(q)}, {"truck_number": regex(q)},
                      {"driver_name": regex(q)}, {"pickup_location": regex(q)}, {"delivery_location": regex(q)}]
    if status:
        flt["status"] = status
    elif scope == "active":
        flt["status"] = {"$in": ACTIVE_STATUSES}
    elif scope == "completed":
        flt["status"] = {"$in": ["Delivered", "Cancelled"]}
    if mine:
        flt["created_by"] = user["_id"]
    raw = list(db.dispatches.find(flt, {"route_geometry": 0}).sort("dispatch_date", -1))
    t = now()
    for d in raw:
        d["is_delayed"] = d["status"] in ACTIVE_STATUSES and d["eta"] < t
    return serialize(raw)


@router.get("/dispatches/{did}")
def get_dispatch(did: str, _: dict = Depends(require_permission("dispatch.view"))):
    return serialize(get_or_404(db.dispatches, did, "Dispatch"))


@router.post("/dispatches/check")
def check_assignment(body: DispatchIn, _: dict = Depends(require_permission("dispatch.manage"))):
    """Validate a proposed assignment and return the route estimate, without saving."""
    l = get_or_404(db.loads, body.load_id, "Load")
    t = get_or_404(db.trucks, body.truck_id, "Truck")
    d = get_or_404(db.drivers, body.driver_id, "Driver")
    validate_assignment(l, t, d)
    route = geo.calculate_route((l["pickup_lat"], l["pickup_lng"]), (l["delivery_lat"], l["delivery_lng"]))
    return {"ok": True, "distance_km": route["distance_km"], "duration_hours": route["duration_hours"],
            "source": route["source"]}


@router.post("/dispatches", status_code=201)
def new_dispatch(body: DispatchIn, user: dict = Depends(require_permission("dispatch.manage"))):
    l = get_or_404(db.loads, body.load_id, "Load")
    t = get_or_404(db.trucks, body.truck_id, "Truck")
    d = get_or_404(db.drivers, body.driver_id, "Driver")
    doc = create_dispatch(l, t, d, parse_dt(body.dispatch_date, "dispatch date"), parse_dt(body.eta, "ETA"),
                          body.notes, user)
    return serialize(doc)


class DispatchUpdate(BaseModel):
    dispatch_date: str | None = None
    eta: str | None = None
    notes: str | None = None


@router.put("/dispatches/{did}")
def update_schedule(did: str, body: DispatchUpdate, user: dict = Depends(require_permission("dispatch.manage"))):
    d = get_or_404(db.dispatches, did, "Dispatch")
    if d["status"] not in ACTIVE_STATUSES:
        raise HTTPException(409, "Completed dispatches cannot be rescheduled")
    upd: dict = {"updated_at": now()}
    dd = parse_dt(body.dispatch_date, "dispatch date") or d["dispatch_date"]
    eta = parse_dt(body.eta, "ETA") or d["eta"]
    if eta <= dd:
        raise HTTPException(400, "Estimated arrival must be after the dispatch date")
    upd.update({"dispatch_date": dd, "eta": eta})
    if body.notes is not None:
        upd["notes"] = body.notes
    db.dispatches.update_one({"_id": d["_id"]}, {"$set": upd})
    db.loads.update_one({"_id": d["load_id"]}, {"$set": {"expected_delivery_date": eta}})
    log_activity(user, f"Rescheduled dispatch {d['dispatch_code']}", "dispatch")
    return serialize(db.dispatches.find_one({"_id": d["_id"]}))


class DispatchStatusIn(BaseModel):
    status: str
    reason: str = ""
    reopen_load: bool = False


@router.patch("/dispatches/{did}/status")
def dispatch_status(did: str, body: DispatchStatusIn, user: dict = Depends(require_permission("dispatch.manage"))):
    d = get_or_404(db.dispatches, did, "Dispatch")
    if body.status not in DISPATCH_STATUSES:
        raise HTTPException(400, "Invalid status")
    return serialize(update_dispatch_status(d, body.status, user, body.reason, body.reopen_load))
