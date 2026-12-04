"""Shared helpers: ObjectId handling, JSON serialisation, activity logging, notifications."""
from datetime import datetime, date, timezone
from typing import Any

from bson import ObjectId
from fastapi import HTTPException

from . import db


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # stored as naive UTC


def oid(value: Any, field: str = "id") -> ObjectId:
    if isinstance(value, ObjectId):
        return value
    try:
        return ObjectId(str(value))
    except Exception:
        raise HTTPException(400, f"Invalid {field}")


def opt_oid(value: Any, field: str = "id") -> ObjectId | None:
    if value in (None, "", "null"):
        return None
    return oid(value, field)


def serialize(doc: Any) -> Any:
    """Convert Mongo documents to JSON-safe dicts (ObjectId -> str, datetime -> ISO)."""
    if isinstance(doc, list):
        return [serialize(d) for d in doc]
    if isinstance(doc, dict):
        out = {}
        for k, v in doc.items():
            if k in ("password_hash",):
                continue
            key = "id" if k == "_id" else k
            out[key] = serialize(v)
        return out
    if isinstance(doc, ObjectId):
        return str(doc)
    if isinstance(doc, datetime):
        return doc.isoformat() + ("Z" if doc.tzinfo is None else "")
    if isinstance(doc, date):
        return doc.isoformat()
    return doc


def get_or_404(collection, _id, label: str) -> dict:
    doc = collection.find_one({"_id": oid(_id)})
    if not doc:
        raise HTTPException(404, f"{label} not found")
    return doc


def parse_dt(value: Any, field: str) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        s = str(value).replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt
    except ValueError:
        raise HTTPException(400, f"Invalid date for {field}")


def regex(q: str) -> dict:
    import re
    return {"$regex": re.escape(q.strip()), "$options": "i"}


def log_activity(user: dict | None, action: str, category: str, details: str = "") -> None:
    db.activity_logs.insert_one({
        "user_id": user["_id"] if user else None,
        "user_name": user.get("full_name") if user else "System",
        "user_email": user.get("email") if user else "",
        "role": user.get("role") if user else "system",
        "action": action,
        "category": category,
        "details": details,
        "created_at": now(),
    })


def notify(kind: str, title: str, message: str, key: str | None = None, audience: str = "all") -> None:
    """Create a notification. ``key`` de-duplicates recurring system alerts.

    audience: 'all' (everyone), 'admin' (admins only) or 'payments' (users with payments.view).
    """
    if key and db.notifications.find_one({"key": key}):
        return
    from .sysconfig import get_settings
    if kind not in get_settings().get("enabled_notifications", []):
        return
    db.notifications.insert_one({
        "type": kind, "title": title, "message": message, "key": key,
        "audience": audience, "read_by": [], "created_at": now(),
    })


def money(v: Any) -> float:
    try:
        return round(float(v or 0), 2)
    except (TypeError, ValueError):
        return 0.0
