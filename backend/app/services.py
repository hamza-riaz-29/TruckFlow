"""Core dispatching workflow: assignment rules, status transitions and their side effects.

All status changes for loads/dispatches go through this module so trucks, drivers,
payments, history and notifications always stay consistent.
"""
import time
from datetime import timedelta

from fastapi import HTTPException

from . import db, geo
from .utils import now, log_activity, notify, money
from .sysconfig import get_settings

LOAD_STATUSES = ["Pending", "Assigned", "Picked Up", "In Transit", "Delivered", "Cancelled"]
ACTIVE_STATUSES = ["Assigned", "Picked Up", "In Transit"]
DISPATCH_STATUSES = ["Assigned", "Picked Up", "In Transit", "Delivered", "Cancelled"]
TRUCK_STATUSES = ["Available", "On the Road", "Under Maintenance", "Inactive"]
DRIVER_STATUSES = ["Available", "On Duty", "On Break", "Inactive"]
PAYMENT_STATUSES = ["Paid", "Pending", "Overdue"]
PAYMENT_METHODS = ["Bank Transfer", "Cash", "Cheque", "Credit Card", "Mobile Wallet"]

# allowed forward transitions for a dispatch
TRANSITIONS = {
    "Assigned": ["Picked Up", "Cancelled"],
    "Picked Up": ["In Transit", "Delivered", "Cancelled"],
    "In Transit": ["Delivered", "Cancelled"],
    "Delivered": [],
    "Cancelled": [],
}


def active_dispatch_for(field: str, _id) -> dict | None:
    return db.dispatches.find_one({field: _id, "status": {"$in": ACTIVE_STATUSES}})


def check_truck_assignable(truck: dict) -> None:
    if truck.get("status") != "Available":
        raise HTTPException(409, f"Truck {truck['truck_number']} is not available (status: {truck.get('status')})")
    if active_dispatch_for("truck_id", truck["_id"]):
        raise HTTPException(409, f"Truck {truck['truck_number']} is already assigned to an active load")


def check_driver_assignable(driver: dict) -> None:
    if driver.get("status") != "Available":
        raise HTTPException(409, f"Driver {driver['full_name']} is not available (status: {driver.get('status')})")
    if active_dispatch_for("driver_id", driver["_id"]):
        raise HTTPException(409, f"Driver {driver['full_name']} is already assigned to an active load")
    exp = driver.get("license_expiry")
    if exp and exp < now():
        raise HTTPException(409, f"Driver {driver['full_name']}'s license has expired")


def check_assignment(load: dict, truck: dict, driver: dict) -> None:
    """Every rule a load/truck/driver combination must pass before it can be dispatched."""
    if load["status"] != "Pending":
        raise HTTPException(409, f"Load {load['load_code']} is '{load['status']}'. Only Pending loads can be dispatched")
    if active_dispatch_for("load_id", load["_id"]):
        raise HTTPException(409, "This load already has an active dispatch")
    check_truck_assignable(truck)
    check_driver_assignable(driver)
    if money(load.get("cargo_weight")) > money(truck.get("capacity_tons")):
        raise HTTPException(409, f"Cargo weight {load.get('cargo_weight')} t exceeds truck capacity "
                                 f"{truck.get('capacity_tons')} t")


def create_dispatch(load: dict, truck: dict, driver: dict, dispatch_date, eta, notes: str, user: dict) -> dict:
    check_assignment(load, truck, driver)

    route = geo.calculate_route((load["pickup_lat"], load["pickup_lng"]), (load["delivery_lat"], load["delivery_lng"]))
    dispatch_date = dispatch_date or load.get("pickup_date") or now()
    eta = eta or dispatch_date + timedelta(hours=route["duration_hours"])
    if eta <= dispatch_date:
        raise HTTPException(400, "Estimated arrival must be after the dispatch date")

    from .db import next_code
    doc = {
        "dispatch_code": next_code("DSP"),
        "load_id": load["_id"], "truck_id": truck["_id"], "driver_id": driver["_id"],
        "customer_id": load.get("customer_id"),
        "load_code": load["load_code"], "truck_number": truck["truck_number"], "driver_name": driver["full_name"],
        "pickup_location": load["pickup_location"], "delivery_location": load["delivery_location"],
        "pickup_coords": [load["pickup_lat"], load["pickup_lng"]],
        "delivery_coords": [load["delivery_lat"], load["delivery_lng"]],
        "route_geometry": route["geometry"], "distance_km": route["distance_km"],
        "duration_hours": route["duration_hours"], "route_source": route["source"],
        "dispatch_date": dispatch_date, "eta": eta, "status": "Assigned",
        "status_history": [{"status": "Assigned", "at": now(), "by": user.get("full_name")}],
        "notes": notes or "", "created_by": user["_id"], "created_by_name": user.get("full_name"),
        "created_at": now(), "updated_at": now(),
    }
    res = db.dispatches.insert_one(doc)
    doc["_id"] = res.inserted_id

    db.loads.update_one({"_id": load["_id"]}, {"$set": {
        "status": "Assigned", "truck_id": truck["_id"], "driver_id": driver["_id"], "dispatch_id": res.inserted_id,
        "expected_delivery_date": eta, "updated_at": now()}})
    db.trucks.update_one({"_id": truck["_id"]}, {"$set": {"status": "On the Road", "updated_at": now()}})
    db.drivers.update_one({"_id": driver["_id"]}, {"$set": {"status": "On Duty", "updated_at": now()}})

    notify("truck_assigned", "Truck assigned",
           f"Truck {truck['truck_number']} assigned to load {load['load_code']}")
    notify("driver_assigned", "Driver assigned",
           f"{driver['full_name']} assigned to load {load['load_code']} ({load['pickup_location']} → {load['delivery_location']})")
    log_activity(user, f"Dispatched load {load['load_code']} with truck {truck['truck_number']} "
                       f"and driver {driver['full_name']}", "assignment")
    return doc


def _release(dispatch: dict, location: str | None = None, coords=None) -> None:
    upd = {"status": "Available", "updated_at": now()}
    if location:
        upd.update({"current_location": location, "lat": coords[0], "lng": coords[1]})
    truck = db.trucks.find_one({"_id": dispatch["truck_id"]})
    if truck and truck.get("status") == "On the Road":
        db.trucks.update_one({"_id": truck["_id"]}, {"$set": upd})
    elif truck and location:
        db.trucks.update_one({"_id": truck["_id"]}, {"$set": {k: v for k, v in upd.items() if k != "status"}})
    driver = db.drivers.find_one({"_id": dispatch["driver_id"]})
    if driver and driver.get("status") == "On Duty":
        db.drivers.update_one({"_id": driver["_id"]}, {"$set": {"status": "Available", "updated_at": now()}})


def record_history(load: dict, dispatch: dict | None, outcome: str, user: dict, reason: str = "") -> None:
    db.delivery_history.insert_one({
        "load_id": load["_id"], "load_code": load["load_code"], "dispatch_id": dispatch["_id"] if dispatch else None,
        "dispatch_code": dispatch.get("dispatch_code") if dispatch else None,
        "customer_id": load.get("customer_id"), "customer_name": load.get("customer_name"),
        "truck_id": dispatch.get("truck_id") if dispatch else None,
        "truck_number": dispatch.get("truck_number") if dispatch else None,
        "driver_id": dispatch.get("driver_id") if dispatch else None,
        "driver_name": dispatch.get("driver_name") if dispatch else None,
        "pickup_location": load["pickup_location"], "delivery_location": load["delivery_location"],
        "distance_km": dispatch.get("distance_km") if dispatch else None,
        "amount": money(load.get("price")), "outcome": outcome, "reason": reason,
        "dispatched_by": dispatch.get("created_by") if dispatch else None,
        "completed_at": now(), "recorded_by": user.get("full_name"),
    })


def ensure_payment(load: dict, user: dict) -> None:
    if db.payments.find_one({"load_id": load["_id"]}):
        return
    from .db import next_code
    db.payments.insert_one({
        "payment_code": next_code("PAY"), "load_id": load["_id"], "load_code": load["load_code"],
        "customer_id": load.get("customer_id"), "customer_name": load.get("customer_name"),
        "amount": money(load.get("price")), "amount_paid": 0.0, "status": "Pending", "method": "",
        "payment_date": None, "due_date": now() + timedelta(days=int(get_settings()["payment_due_days"])),
        "notes": "Auto-created on delivery", "transactions": [], "created_by": user["_id"], "created_at": now(),
    })
    notify("payment_pending", "Payment pending",
           f"Invoice for load {load['load_code']} ({load.get('customer_name')}) is awaiting payment",
           audience="payments")


def update_dispatch_status(dispatch: dict, new_status: str, user: dict, reason: str = "",
                           reopen_load: bool = False) -> dict:
    cur = dispatch["status"]
    if new_status == cur:
        return dispatch
    if new_status not in TRANSITIONS.get(cur, []):
        raise HTTPException(409, f"Cannot change dispatch status from '{cur}' to '{new_status}'")

    load = db.loads.find_one({"_id": dispatch["load_id"]})
    upd = {"status": new_status, "updated_at": now()}
    if new_status == "Picked Up":
        upd["picked_up_at"] = now()
    if new_status == "In Transit":
        upd["in_transit_at"] = now()
        if not dispatch.get("picked_up_at"):
            upd["picked_up_at"] = now()
    if new_status == "Delivered":
        upd["delivered_at"] = now()
    if new_status == "Cancelled":
        upd["cancel_reason"] = reason
    db.dispatches.update_one({"_id": dispatch["_id"]}, {
        "$set": upd, "$push": {"status_history": {"status": new_status, "at": now(), "by": user.get("full_name"),
                                                  "note": reason}}})

    if load:
        if new_status == "Cancelled" and reopen_load:
            db.loads.update_one({"_id": load["_id"]}, {"$set": {
                "status": "Pending", "truck_id": None, "driver_id": None, "dispatch_id": None, "updated_at": now()}})
        else:
            lu = {"status": new_status, "updated_at": now()}
            if new_status == "Delivered":
                lu["delivered_at"] = now()
            db.loads.update_one({"_id": load["_id"]}, {"$set": lu})

    if new_status == "Delivered":
        _release(dispatch, dispatch["delivery_location"], dispatch["delivery_coords"])
        if load:
            record_history(load, dispatch, "Delivered", user)
            ensure_payment(load, user)
        notify("delivery_completed", "Delivery completed",
               f"Load {dispatch['load_code']} delivered to {dispatch['delivery_location']} by {dispatch['driver_name']}")
    elif new_status == "Cancelled":
        _release(dispatch)
        if load and not reopen_load:
            record_history(load, dispatch, "Cancelled", user, reason)

    log_activity(user, f"Dispatch {dispatch['dispatch_code']} ({dispatch['load_code']}) status: {cur} → {new_status}",
                 "dispatch")
    return db.dispatches.find_one({"_id": dispatch["_id"]})


def cancel_load(load: dict, user: dict, reason: str = "") -> None:
    d = active_dispatch_for("load_id", load["_id"])
    if d:
        update_dispatch_status(d, "Cancelled", user, reason)
        return
    if load["status"] in ("Delivered", "Cancelled"):
        raise HTTPException(409, f"Load is already {load['status']}")
    db.loads.update_one({"_id": load["_id"]}, {"$set": {"status": "Cancelled", "updated_at": now()}})
    record_history(load, None, "Cancelled", user, reason)
    log_activity(user, f"Cancelled load {load['load_code']}", "load")


# ---------------------------------------------------------------- system alerts
_last_refresh = 0.0


def refresh_system_alerts(force: bool = False) -> None:
    """Generate recurring alerts (license expiry, maintenance, delays, overdue payments).

    Throttled to once a minute; each alert has a de-duplication key.
    """
    global _last_refresh
    if not force and time.time() - _last_refresh < 60:
        return
    _last_refresh = time.time()
    t = now()
    today = t.strftime("%Y-%m-%d")
    cfg = get_settings()

    for d in db.drivers.find({"license_expiry": {"$lte": t + timedelta(days=int(cfg["license_alert_days"]))}, "status": {"$ne": "Inactive"}}):
        days = (d["license_expiry"] - t).days
        msg = (f"{d['full_name']}'s driving license expired on {d['license_expiry']:%d %b %Y}" if days < 0
               else f"{d['full_name']}'s driving license expires in {days} day(s) ({d['license_expiry']:%d %b %Y})")
        notify("license_expiry", "Driver license expiry", msg, key=f"lic-{d['_id']}-{d['license_expiry']:%Y%m%d}")

    for tr in db.trucks.find({"next_maintenance": {"$lte": t + timedelta(days=int(cfg["maintenance_alert_days"]))}, "status": {"$ne": "Inactive"}}):
        notify("maintenance", "Truck maintenance reminder",
               f"Truck {tr['truck_number']} is due for maintenance on {tr['next_maintenance']:%d %b %Y}",
               key=f"mnt-{tr['_id']}-{tr['next_maintenance']:%Y%m%d}")

    for d in db.dispatches.find({"status": {"$in": ACTIVE_STATUSES}, "eta": {"$lt": t}}):
        notify("delayed", "Delayed delivery",
               f"Load {d['load_code']} to {d['delivery_location']} is past its ETA ({d['eta']:%d %b %H:%M} UTC)",
               key=f"delay-{d['_id']}-{today}")

    for p in db.payments.find({"status": "Pending", "due_date": {"$lt": t}}):
        db.payments.update_one({"_id": p["_id"]}, {"$set": {"status": "Overdue"}})
        notify("payment_overdue", "Payment overdue",
               f"Payment {p['payment_code']} for load {p['load_code']} ({p.get('customer_name')}) is overdue",
               key=f"overdue-{p['_id']}", audience="payments")
