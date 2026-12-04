"""System-wide settings stored in the `settings` collection (single document)."""
from . import db

NOTIFICATION_TYPES = {
    "load_created": "New load created",
    "truck_assigned": "Truck assigned",
    "driver_assigned": "Driver assigned",
    "delivery_completed": "Delivery completed",
    "delayed": "Delayed deliveries",
    "license_expiry": "Driver license expiry",
    "maintenance": "Truck maintenance reminders",
    "payment_pending": "Pending payments",
    "payment_overdue": "Overdue payments",
}

DEFAULTS = {
    "company_name": "TruckFlow Logistics",
    "currency": "PKR",
    "allow_signup": True,
    "payment_due_days": 15,
    "license_alert_days": 30,
    "maintenance_alert_days": 7,
    "enabled_notifications": list(NOTIFICATION_TYPES.keys()),
    "support_email": "support@truckflow.com",
    "support_phone": "+92 42 1234 5678",
}


def get_settings() -> dict:
    doc = db.system_settings.find_one({"_id": "system"}) or {}
    merged = {**DEFAULTS, **{k: v for k, v in doc.items() if k != "_id"}}
    return merged


def save_settings(values: dict) -> dict:
    clean = {k: v for k, v in values.items() if k in DEFAULTS}
    db.system_settings.update_one({"_id": "system"}, {"$set": clean}, upsert=True)
    return get_settings()
