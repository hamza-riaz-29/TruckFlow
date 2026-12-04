"""Dashboards, notifications, activity logs and system settings."""
import csv
import io
from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import db
from ..security import get_current_user, require_admin, has_permission, is_admin
from ..services import ACTIVE_STATUSES, LOAD_STATUSES, TRUCK_STATUSES, refresh_system_alerts
from ..sysconfig import get_settings, save_settings, NOTIFICATION_TYPES
from ..utils import serialize, now, log_activity, regex, parse_dt, oid
from .finance import revenue_summary, month_keys, label

router = APIRouter(prefix="/api", tags=["system"])


def operational_stats() -> dict:
    trucks = list(db.trucks.find({}, {"status": 1}))
    drivers = list(db.drivers.find({}, {"status": 1}))
    tc = Counter(t["status"] for t in trucks)
    lc = Counter(l["status"] for l in db.loads.find({}, {"status": 1}))
    usable = len(trucks) - tc.get("Inactive", 0)
    return {
        "total_trucks": len(trucks), "available_trucks": tc.get("Available", 0),
        "trucks_on_road": tc.get("On the Road", 0), "trucks_maintenance": tc.get("Under Maintenance", 0),
        "total_drivers": len(drivers), "available_drivers": sum(1 for d in drivers if d["status"] == "Available"),
        "active_loads": sum(lc.get(s, 0) for s in ACTIVE_STATUSES),
        "completed_deliveries": lc.get("Delivered", 0), "pending_deliveries": lc.get("Pending", 0),
        "cancelled_loads": lc.get("Cancelled", 0), "total_loads": sum(lc.values()),
        "active_dispatches": db.dispatches.count_documents({"status": {"$in": ACTIVE_STATUSES}}),
        "utilization_pct": round(tc.get("On the Road", 0) / usable * 100, 1) if usable else 0,
        "load_status": [{"status": s, "count": lc.get(s, 0)} for s in LOAD_STATUSES],
        "truck_status": [{"status": s, "count": tc.get(s, 0)} for s in TRUCK_STATUSES],
    }


def delivery_charts() -> dict:
    t = now()
    hist = list(db.delivery_history.find({"outcome": "Delivered"}, {"completed_at": 1}))
    # weekly: last 8 weeks (Mon-start)
    start_week = (t - timedelta(days=t.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    weeks = [start_week - timedelta(weeks=i) for i in range(7, -1, -1)]
    weekly = []
    for w in weeks:
        n = sum(1 for h in hist if w <= h["completed_at"] < w + timedelta(weeks=1))
        weekly.append({"week": w.strftime("%d %b"), "deliveries": n})
    mc = Counter(h["completed_at"].strftime("%Y-%m") for h in hist)
    monthly = [{"month": label(k), "deliveries": mc.get(k, 0)} for k in month_keys(12)]
    # utilization per truck (share of last 30 days on dispatch)
    window = t - timedelta(days=30)
    util = []
    for tr in db.trucks.find({"status": {"$ne": "Inactive"}}, {"truck_number": 1}):
        busy = 0.0
        for d in db.dispatches.find({"truck_id": tr["_id"], "status": {"$ne": "Cancelled"}},
                                    {"dispatch_date": 1, "eta": 1, "delivered_at": 1, "status": 1}):
            end = d.get("delivered_at") or (t if d["status"] in ACTIVE_STATUSES else d["eta"])
            s, e = max(d["dispatch_date"], window), min(end, t)
            if e > s:
                busy += (e - s).total_seconds()
        util.append({"truck": tr["truck_number"], "utilization": round(min(100, busy / (30 * 86400) * 100), 1)})
    util.sort(key=lambda x: -x["utilization"])
    return {"weekly_deliveries": weekly, "monthly_deliveries": monthly, "truck_utilization": util[:10]}


@router.get("/dashboard")
def dashboard(user: dict = Depends(get_current_user)):
    refresh_system_alerts()
    data = {"stats": operational_stats(), **delivery_charts()}
    if has_permission(user, "payments.view"):
        rev = revenue_summary()
        data["stats"].update({"total_revenue": rev["total_revenue"], "pending_amount": rev["pending_amount"],
                              "overdue_amount": rev["overdue_amount"]})
        data["revenue_monthly"] = rev["monthly"]
    active = list(db.dispatches.find({"status": {"$in": ACTIVE_STATUSES}}, {"route_geometry": 0})
                  .sort("eta", 1).limit(6))
    for d in active:
        d["is_delayed"] = d["eta"] < now()
    data["active_dispatches"] = serialize(active)
    data["recent_loads"] = serialize(list(db.loads.find({}, {"load_code": 1, "customer_name": 1, "status": 1,
                                                              "pickup_location": 1, "delivery_location": 1,
                                                              "price": 1, "created_at": 1})
                                          .sort("created_at", -1).limit(6)))
    return data


@router.get("/admin/dashboard")
def admin_dashboard(_: dict = Depends(require_admin)):
    refresh_system_alerts()
    users = list(db.users.find({}, {"role": 1, "is_active": 1, "created_at": 1}))
    rev = revenue_summary()
    stats = operational_stats()
    stats.update({"total_users": len(users), "total_admins": sum(1 for u in users if u["role"] == "admin"),
                  "total_dispatchers": sum(1 for u in users if u["role"] == "dispatcher"),
                  "inactive_users": sum(1 for u in users if not u.get("is_active", True)),
                  "total_revenue": rev["total_revenue"], "pending_amount": rev["pending_amount"],
                  "overdue_amount": rev["overdue_amount"], "total_customers": db.customers.count_documents({})})
    rc = Counter(u["created_at"].strftime("%Y-%m") for u in users if u.get("created_at"))
    registrations = [{"month": label(k), "users": rc.get(k, 0)} for k in month_keys(12)]
    return {"stats": stats, "revenue_monthly": rev["monthly"], "registrations": registrations,
            **delivery_charts(),
            "recent_activity": serialize(list(db.activity_logs.find().sort("created_at", -1).limit(8)))}


# ------------------------------------------------------------------ notifications
def _visible_filter(user: dict) -> dict:
    aud = ["all"]
    if is_admin(user):
        aud.append("admin")
    if has_permission(user, "payments.view"):
        aud.append("payments")
    flt: dict = {"audience": {"$in": aud}, "hidden_for": {"$ne": user["_id"]}, "dismissed": {"$ne": True}}
    muted = [k for k, v in (user.get("notification_prefs") or {}).items() if v is False]
    if muted:
        flt["type"] = {"$nin": muted}
    return flt


@router.get("/notifications")
def list_notifications(limit: int = 50, user: dict = Depends(get_current_user)):
    refresh_system_alerts()
    flt = _visible_filter(user)
    docs = list(db.notifications.find(flt).sort("created_at", -1).limit(min(limit, 200)))
    items = []
    for n in docs:
        o = serialize({k: v for k, v in n.items() if k not in ("read_by", "hidden_for")})
        o["read"] = user["_id"] in n.get("read_by", [])
        items.append(o)
    unread = db.notifications.count_documents({**flt, "read_by": {"$ne": user["_id"]}})
    return {"items": items, "unread": unread, "types": NOTIFICATION_TYPES}


@router.post("/notifications/{nid}/read")
def mark_read(nid: str, user: dict = Depends(get_current_user)):
    db.notifications.update_one({"_id": oid(nid)}, {"$addToSet": {"read_by": user["_id"]}})
    return {"ok": True}


@router.post("/notifications/read-all")
def mark_all_read(user: dict = Depends(get_current_user)):
    db.notifications.update_many(_visible_filter(user), {"$addToSet": {"read_by": user["_id"]}})
    return {"ok": True}


@router.delete("/notifications/{nid}")
def dismiss(nid: str, user: dict = Depends(get_current_user)):
    """Hide a notification for the current user (admins dismiss it for everyone).

    The record is kept (flagged) rather than deleted: recurring system alerts are de-duplicated by
    their key, so deleting one would make it re-appear on the next alert refresh.
    """
    if is_admin(user):
        db.notifications.update_one({"_id": oid(nid)}, {"$set": {"dismissed": True}})
    else:
        db.notifications.update_one({"_id": oid(nid)}, {"$addToSet": {"hidden_for": user["_id"]}})
    return {"ok": True}


# ------------------------------------------------------------------ activity logs
@router.get("/admin/activity")
def activity(q: str = "", category: str = "", date_from: str = "", date_to: str = "", limit: int = 300,
             export: str = "", admin: dict = Depends(require_admin)):
    flt: dict = {}
    if q:
        flt["$or"] = [{"user_name": regex(q)}, {"user_email": regex(q)}, {"action": regex(q)}]
    if category:
        flt["category"] = category
    rng = {}
    if date_from:
        rng["$gte"] = parse_dt(date_from, "date_from")
    if date_to:
        rng["$lte"] = parse_dt(date_to + "T23:59:59" if len(date_to) == 10 else date_to, "date_to")
    if rng:
        flt["created_at"] = rng
    docs = list(db.activity_logs.find(flt).sort("created_at", -1).limit(min(limit, 5000)))
    if export == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Date", "Time (UTC)", "User", "Email", "Role", "Category", "Action"])
        for d in docs:
            w.writerow([f"{d['created_at']:%Y-%m-%d}", f"{d['created_at']:%H:%M:%S}", d.get("user_name"),
                        d.get("user_email"), d.get("role"), d.get("category"), d.get("action")])
        log_activity(admin, "Exported activity logs (CSV)", "report")
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                                 headers={"Content-Disposition": 'attachment; filename="activity-logs.csv"'})
    cats = sorted(set(db.activity_logs.distinct("category")))
    return {"items": serialize(docs), "categories": cats}


# ------------------------------------------------------------------ settings
@router.get("/settings/public")
def public_settings():
    s = get_settings()
    return {k: s[k] for k in ("company_name", "currency", "allow_signup", "support_email", "support_phone")}


@router.get("/admin/settings")
def read_settings(_: dict = Depends(require_admin)):
    return {"settings": get_settings(), "notification_types": NOTIFICATION_TYPES}


class SettingsIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=80)
    currency: str = Field(min_length=1, max_length=8)
    allow_signup: bool
    payment_due_days: int = Field(ge=1, le=180)
    license_alert_days: int = Field(ge=1, le=365)
    maintenance_alert_days: int = Field(ge=1, le=90)
    enabled_notifications: list[str]
    support_email: str = ""
    support_phone: str = ""


@router.put("/admin/settings")
def write_settings(body: SettingsIn, admin: dict = Depends(require_admin)):
    bad = [n for n in body.enabled_notifications if n not in NOTIFICATION_TYPES]
    if bad:
        raise HTTPException(400, "Unknown notification type")
    s = save_settings(body.model_dump())
    log_activity(admin, "Updated system settings", "settings")
    return {"settings": s, "notification_types": NOTIFICATION_TYPES}
