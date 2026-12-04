"""MongoDB connection. Set MONGO_URI=mongomock:// to run with an in-memory emulator (testing only)."""
from pymongo import MongoClient, ASCENDING, DESCENDING
from .config import settings

if settings.MONGO_URI.startswith("mongomock://"):
    import mongomock  # type: ignore
    client = mongomock.MongoClient()
else:
    client = MongoClient(settings.MONGO_URI, serverSelectionTimeoutMS=5000)

db = client[settings.MONGO_DB]

users = db["users"]
trucks = db["trucks"]
drivers = db["drivers"]
loads = db["loads"]
dispatches = db["dispatches"]
customers = db["customers"]
routes = db["routes"]
payments = db["payments"]
notifications = db["notifications"]
delivery_history = db["delivery_history"]
activity_logs = db["activity_logs"]
system_settings = db["settings"]
password_resets = db["password_resets"]
counters = db["counters"]


def create_indexes() -> None:
    users.create_index([("email", ASCENDING)], unique=True)
    trucks.create_index([("truck_number", ASCENDING)], unique=True)
    drivers.create_index([("license_number", ASCENDING)], unique=True)
    loads.create_index([("status", ASCENDING)])
    dispatches.create_index([("status", ASCENDING)])
    payments.create_index([("status", ASCENDING)])
    activity_logs.create_index([("created_at", DESCENDING)])
    notifications.create_index([("created_at", DESCENDING)])


def next_code(prefix: str) -> str:
    """Human-readable sequential IDs such as TRK-0001, LD-0042."""
    from pymongo import ReturnDocument
    doc = counters.find_one_and_update(
        {"_id": prefix}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return f"{prefix}-{doc['seq']:04d}"
