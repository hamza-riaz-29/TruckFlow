"""Super Admin bootstrap and demo data.

Run manually:  python -m app.seed            (adds demo data if the DB has no trucks)
               python -m app.seed --reset    (wipes ALL collections and re-seeds)
"""
import random
import sys
from datetime import timedelta

from . import db, geo
from .config import settings
from .db import next_code
from .security import hash_password, DEFAULT_DISPATCHER_PERMISSIONS
from .utils import now


def ensure_super_admin() -> None:
    if db.users.find_one({"is_super": True}):
        return
    existing = db.users.find_one({"email": settings.SUPERADMIN_EMAIL})
    if existing:
        db.users.update_one({"_id": existing["_id"]}, {"$set": {"role": "admin", "is_super": True, "is_active": True}})
        return
    db.users.insert_one({
        "full_name": settings.SUPERADMIN_NAME, "email": settings.SUPERADMIN_EMAIL, "phone": "+92 300 0000000",
        "password_hash": hash_password(settings.SUPERADMIN_PASSWORD), "role": "admin", "is_super": True,
        "permissions": [], "is_active": True, "token_version": 0, "notification_prefs": {},
        "created_at": now() - timedelta(days=330), "last_login": None,
    })
    print(f"[seed] Super Admin created: {settings.SUPERADMIN_EMAIL}")


def seed_demo_data() -> None:
    rnd = random.Random(42)
    t0 = now()
    pw_admin = hash_password("Admin@123")
    pw_disp = hash_password("Dispatch@123")

    # ---------------- users
    people = [("Ayesha Malik", "ayesha.admin@truckflow.com", "admin", 300),
              ("Bilal Ahmed", "dispatcher@truckflow.com", "dispatcher", 260),
              ("Sana Tariq", "sana@truckflow.com", "dispatcher", 180),
              ("Usman Raza", "usman@truckflow.com", "dispatcher", 120),
              ("Hamza Sheikh", "hamza@truckflow.com", "dispatcher", 60),
              ("Zainab Qureshi", "zainab@truckflow.com", "dispatcher", 25)]
    users = []
    for name, email, role, days in people:
        if db.users.find_one({"email": email}):
            users.append(db.users.find_one({"email": email}))
            continue
        u = {"full_name": name, "email": email, "phone": f"+92 3{rnd.randint(0, 4)}{rnd.randint(0, 9)} "
                                                         f"{rnd.randint(1000000, 9999999)}",
             "password_hash": pw_admin if role == "admin" else pw_disp, "role": role, "is_super": False,
             "permissions": list(DEFAULT_DISPATCHER_PERMISSIONS) if role == "dispatcher" else [],
             "is_active": email != "zainab@truckflow.com", "token_version": 0, "notification_prefs": {},
             "created_at": t0 - timedelta(days=days), "last_login": t0 - timedelta(days=rnd.randint(0, 5))}
        u["_id"] = db.users.insert_one(u).inserted_id
        users.append(u)
    dispatchers = [u for u in users if u["role"] == "dispatcher" and u.get("is_active", True)]

    # ---------------- trucks
    models = [("Hino 500 FM", "Flatbed", 25), ("Isuzu FVR", "Dry Van", 12), ("Volvo FH16", "Container Carrier", 40),
              ("Mercedes Actros", "Refrigerated", 22), ("Hino 700", "Tanker", 30), ("FAW J6P", "Dump Truck", 28),
              ("Isuzu NPR", "Box Truck", 5), ("Shacman X3000", "Container Carrier", 40),
              ("Hino 300", "Box Truck", 4), ("Volvo FM", "Car Carrier", 18), ("JAC Gallop", "Flatbed", 32),
              ("Master Grande", "Dry Van", 10), ("Hino 500 FG", "Refrigerated", 14), ("Daewoo Novus", "Tanker", 25)]
    bases = ["Lahore", "Karachi", "Faisalabad", "Multan", "Islamabad", "Lahore", "Karachi", "Port Qasim",
             "Sialkot", "Lahore", "Peshawar", "Gujranwala", "Hyderabad", "Rawalpindi"]
    trucks = []
    for i, ((model, ttype, cap), base) in enumerate(zip(models, bases)):
        lat, lng = geo.CITIES[base]
        status = "Under Maintenance" if i == 6 else ("Inactive" if i == 13 else "Available")
        tr = {"truck_code": next_code("TRK"),
              "truck_number": f"{rnd.choice(['LES', 'LEA', 'TKA', 'JK', 'KHI', 'RIQ'])}-{rnd.randint(1000, 9999)}",
              "model": model, "truck_type": ttype, "capacity_tons": cap, "current_location": base,
              "lat": lat, "lng": lng, "status": status, "registration_number": f"REG-{rnd.randint(100000, 999999)}",
              "registration_expiry": t0 + timedelta(days=rnd.randint(60, 700)),
              "manufacture_year": rnd.randint(2015, 2025), "vin": f"VIN{rnd.randint(10**11, 10**12 - 1)}",
              "next_maintenance": t0 + timedelta(days=(4 if i in (2, 9) else rnd.randint(20, 120))),
              "assigned_driver_id": None, "created_at": t0 - timedelta(days=300 - i * 5), "updated_at": t0}
        tr["_id"] = db.trucks.insert_one(tr).inserted_id
        trucks.append(tr)

    # ---------------- drivers
    names = ["Muhammad Asif", "Imran Khan Niazi", "Tariq Mehmood", "Shahid Iqbal", "Kamran Akmal", "Naveed Anjum",
             "Waseem Abbas", "Faisal Javed", "Rashid Latif", "Zahid Hussain", "Arshad Mahmood", "Sajid Ali",
             "Nadeem Khan", "Abdul Ghaffar"]
    drivers = []
    for i, n in enumerate(names):
        exp = t0 + timedelta(days=(18 if i == 4 else (-10 if i == 13 else rnd.randint(90, 900))))
        dr = {"driver_code": next_code("DRV"), "full_name": n, "phone": f"+92 3{rnd.randint(0, 4)}{rnd.randint(0, 9)} "
                                                                        f"{rnd.randint(1000000, 9999999)}",
              "email": n.lower().replace(" ", ".") + "@drivers.pk", "license_number": f"PK-HTV-{rnd.randint(100000, 999999)}",
              "license_expiry": exp, "experience_years": rnd.randint(2, 22),
              "status": "Inactive" if i == 13 else ("On Break" if i == 11 else "Available"),
              "address": rnd.choice(list(geo.CITIES.keys())), "assigned_truck_id": None,
              "created_at": t0 - timedelta(days=300 - i * 6), "updated_at": t0}
        dr["_id"] = db.drivers.insert_one(dr).inserted_id
        drivers.append(dr)
    for i in range(11):
        db.trucks.update_one({"_id": trucks[i]["_id"]}, {"$set": {"assigned_driver_id": drivers[i]["_id"]}})
        db.drivers.update_one({"_id": drivers[i]["_id"]}, {"$set": {"assigned_truck_id": trucks[i]["_id"]}})

    # ---------------- customers
    comp = [("Ali Raza", "Indus Textiles Ltd", "Faisalabad"), ("Fatima Noor", "Ravi Foods Pvt Ltd", "Lahore"),
            ("Omar Siddiqui", "Karachi Port Traders", "Karachi"), ("Hina Baig", "Margalla Cement", "Islamabad"),
            ("Junaid Akhtar", "Chenab Agro", "Multan"), ("Mehwish Hayat", "Sialkot Sports Exports", "Sialkot"),
            ("Saad Rafique", "Frontier Fruits Co.", "Peshawar"), ("Nida Yasir", "Sukkur Rice Mills", "Sukkur"),
            ("Adnan Butt", "Punjab Steel Works", "Gujranwala"), ("Rabia Anwar", "Bolan Minerals", "Quetta")]
    customers = []
    for i, (n, c, city) in enumerate(comp):
        cu = {"customer_code": next_code("CUS"), "name": n, "company": c,
              "email": c.split()[0].lower() + "@example.pk", "phone": f"+92 {rnd.randint(21, 99)} {rnd.randint(1000000, 9999999)}",
              "address": f"Plot {rnd.randint(1, 300)}, Industrial Area, {city}", "home_city": city,
              "created_at": t0 - timedelta(days=320 - i * 10), "updated_at": t0}
        cu["_id"] = db.customers.insert_one(cu).inserted_id
        customers.append(cu)

    cargo = [("Cotton yarn bales", 18), ("Packaged food cartons", 10), ("Cement bags", 28), ("Rice sacks", 22),
             ("Steel rebars", 30), ("Fresh fruit (chilled)", 12), ("Sports goods cartons", 6), ("Gypsum", 26),
             ("Textile machinery", 15), ("Imported electronics container", 20), ("Wheat flour bags", 24),
             ("Marble slabs", 27)]
    city_names = [c for c in geo.CITIES.keys() if c not in ("Torkham", "Wagah")]
    usable_trucks = [(tr, dr) for tr, dr in zip(trucks[:11], drivers[:11]) if tr["status"] == "Available"]

    def make_load(cu, created, status, pu_city=None, de_city=None, by=None):
        pu = pu_city or cu["home_city"]
        de = de_city or rnd.choice([c for c in city_names if c != pu])
        desc, w = rnd.choice(cargo)
        a, b = geo.CITIES[pu], geo.CITIES[de]
        km = geo.haversine_km(a, b) * 1.25
        price = round(max(25000, km * rnd.uniform(240, 330) * (1 + w / 60)), -2)
        by = by or rnd.choice(dispatchers)
        l = {"load_code": next_code("LD"), "customer_id": cu["_id"], "customer_name": cu["name"],
             "customer_contact": cu["phone"], "pickup_location": pu, "pickup_lat": a[0], "pickup_lng": a[1],
             "delivery_location": de, "delivery_lat": b[0], "delivery_lng": b[1], "pickup_date": created + timedelta(hours=10),
             "expected_delivery_date": created + timedelta(hours=10 + km / 50 + 6), "cargo_description": desc,
             "cargo_weight": w, "price": price, "notes": "", "status": status, "truck_id": None, "driver_id": None,
             "dispatch_id": None, "created_at": created, "updated_at": created, "created_by": by["_id"],
             "created_by_name": by["full_name"]}
        l["_id"] = db.loads.insert_one(l).inserted_id
        return l, km, by

    # ---------------- historical (delivered / cancelled) — last ~11 months, growing volume
    for day in range(345, 2, -1):
        if rnd.random() > 0.22 + (345 - day) / 900:
            continue
        created = (t0 - timedelta(days=day)).replace(hour=rnd.randint(6, 14), minute=rnd.choice([0, 15, 30, 45]))
        cu = rnd.choice(customers)
        tr, dr = rnd.choice(usable_trucks)
        outcome = "Cancelled" if rnd.random() < 0.08 else "Delivered"
        l, km, by = make_load(cu, created, outcome)
        if tr["capacity_tons"] < l["cargo_weight"]:
            db.loads.update_one({"_id": l["_id"]}, {"$set": {"cargo_weight": tr["capacity_tons"]}})
        dd = l["pickup_date"]
        hours = km / geo.AVG_SPEED_KMH
        eta = dd + timedelta(hours=hours)
        delivered_at = eta + timedelta(hours=rnd.uniform(-1, 3))
        d = {"dispatch_code": next_code("DSP"), "load_id": l["_id"], "truck_id": tr["_id"], "driver_id": dr["_id"],
             "customer_id": cu["_id"], "load_code": l["load_code"], "truck_number": tr["truck_number"],
             "driver_name": dr["full_name"], "pickup_location": l["pickup_location"],
             "delivery_location": l["delivery_location"], "pickup_coords": [l["pickup_lat"], l["pickup_lng"]],
             "delivery_coords": [l["delivery_lat"], l["delivery_lng"]], "route_geometry": [],
             "distance_km": round(km, 1), "duration_hours": round(hours, 2), "route_source": "estimate",
             "dispatch_date": dd, "eta": eta, "status": outcome,
             "status_history": [{"status": "Assigned", "at": created, "by": by["full_name"]},
                                {"status": outcome, "at": delivered_at, "by": by["full_name"]}],
             "notes": "", "created_by": by["_id"], "created_by_name": by["full_name"], "created_at": created,
             "updated_at": delivered_at}
        if outcome == "Delivered":
            d["delivered_at"] = delivered_at
        else:
            d["cancel_reason"] = rnd.choice(["Customer postponed order", "Cargo not ready", "Vehicle breakdown"])
        d["_id"] = db.dispatches.insert_one(d).inserted_id
        db.loads.update_one({"_id": l["_id"]}, {"$set": {"truck_id": tr["_id"], "driver_id": dr["_id"],
                                                         "dispatch_id": d["_id"], "delivered_at": d.get("delivered_at")}})
        db.delivery_history.insert_one({
            "load_id": l["_id"], "load_code": l["load_code"], "dispatch_id": d["_id"], "dispatch_code": d["dispatch_code"],
            "customer_id": cu["_id"], "customer_name": cu["name"], "truck_id": tr["_id"],
            "truck_number": tr["truck_number"], "driver_id": dr["_id"], "driver_name": dr["full_name"],
            "pickup_location": l["pickup_location"], "delivery_location": l["delivery_location"],
            "distance_km": round(km, 1), "amount": l["price"], "outcome": outcome,
            "reason": d.get("cancel_reason", ""), "dispatched_by": by["_id"],
            "completed_at": delivered_at if outcome == "Delivered" else created + timedelta(hours=4),
            "recorded_by": by["full_name"]})
        if outcome == "Delivered":
            due = delivered_at + timedelta(days=15)
            age = (t0 - delivered_at).days
            if age > 40 or rnd.random() < 0.55:
                status, paid = "Paid", l["price"]
            elif rnd.random() < 0.3:
                status, paid = "Pending", round(l["price"] * 0.4, -2)
            else:
                status, paid = "Pending", 0.0
            if status == "Pending" and due < t0:
                status = "Overdue"
            pay_date = delivered_at + timedelta(days=rnd.randint(1, 14))
            if pay_date > t0:
                pay_date = t0 - timedelta(hours=2)
            method = rnd.choice(["Bank Transfer", "Bank Transfer", "Cheque", "Cash", "Mobile Wallet"])
            db.payments.insert_one({
                "payment_code": next_code("PAY"), "load_id": l["_id"], "load_code": l["load_code"],
                "customer_id": cu["_id"], "customer_name": cu["name"], "amount": l["price"], "amount_paid": paid,
                "status": status, "method": method if paid else "", "payment_date": pay_date if paid else None,
                "due_date": due, "notes": "", "created_by": by["_id"], "created_at": delivered_at,
                "transactions": ([{"amount": paid, "method": method, "date": pay_date, "reference": f"TXN{rnd.randint(10**6, 10**7)}",
                                   "by": "Accounts"}] if paid else [])})

    # ---------------- active dispatches (moving trucks for the live map)
    active_plan = [(0, "Lahore", "Karachi", "In Transit", 0.45), (1, "Karachi", "Islamabad", "In Transit", 0.2),
                   (2, "Faisalabad", "Peshawar", "Picked Up", 0.05), (3, "Multan", "Lahore", "In Transit", 0.92),
                   (4, "Islamabad", "Quetta", "Assigned", -0.02), (7, "Port Qasim", "Multan", "In Transit", 0.65)]
    for idx, pu, de, status, prog in active_plan:
        tr, dr = trucks[idx], drivers[idx]
        cu = next((c for c in customers if c["home_city"] == pu), rnd.choice(customers))
        by = rnd.choice(dispatchers)
        route = geo.calculate_route(geo.CITIES[pu], geo.CITIES[de])
        span = timedelta(hours=route["duration_hours"])
        dd = t0 - span * max(prog, 0) if prog >= 0 else t0 + timedelta(hours=3)
        eta = dd + span
        if idx == 3:  # make one delivery delayed (ETA already passed)
            eta = t0 - timedelta(minutes=40)
            dd = eta - span
        l, km, by = make_load(cu, dd - timedelta(hours=12), status, pu, de, by)
        db.loads.update_one({"_id": l["_id"]}, {"$set": {"cargo_weight": min(l["cargo_weight"], tr["capacity_tons"])}})
        hist = [{"status": "Assigned", "at": dd - timedelta(hours=2), "by": by["full_name"]}]
        if status in ("Picked Up", "In Transit"):
            hist.append({"status": "Picked Up", "at": dd, "by": by["full_name"]})
        if status == "In Transit":
            hist.append({"status": "In Transit", "at": dd + timedelta(minutes=30), "by": by["full_name"]})
        d = {"dispatch_code": next_code("DSP"), "load_id": l["_id"], "truck_id": tr["_id"], "driver_id": dr["_id"],
             "customer_id": cu["_id"], "load_code": l["load_code"], "truck_number": tr["truck_number"],
             "driver_name": dr["full_name"], "pickup_location": pu, "delivery_location": de,
             "pickup_coords": list(geo.CITIES[pu]), "delivery_coords": list(geo.CITIES[de]),
             "route_geometry": route["geometry"], "distance_km": route["distance_km"],
             "duration_hours": route["duration_hours"], "route_source": route["source"],
             "dispatch_date": dd, "eta": eta, "status": status, "status_history": hist, "notes": "",
             "created_by": by["_id"], "created_by_name": by["full_name"], "created_at": dd - timedelta(hours=2),
             "updated_at": t0}
        d["_id"] = db.dispatches.insert_one(d).inserted_id
        db.loads.update_one({"_id": l["_id"]}, {"$set": {"truck_id": tr["_id"], "driver_id": dr["_id"],
                                                         "dispatch_id": d["_id"], "expected_delivery_date": eta}})
        db.trucks.update_one({"_id": tr["_id"]}, {"$set": {"status": "On the Road"}})
        db.drivers.update_one({"_id": dr["_id"]}, {"$set": {"status": "On Duty"}})

    # ---------------- pending loads awaiting dispatch
    for i in range(6):
        cu = customers[(i * 3) % len(customers)]
        make_load(cu, t0 - timedelta(hours=rnd.randint(1, 30)), "Pending")

    # ---------------- saved routes
    for name, a, b, uses in [("GT Road North", "Lahore", "Islamabad", 34), ("Port to Punjab", "Karachi", "Lahore", 28),
                             ("Cotton Belt", "Faisalabad", "Multan", 17), ("Frontier Run", "Islamabad", "Peshawar", 12),
                             ("Sindh Corridor", "Karachi", "Sukkur", 9)]:
        r = geo.calculate_route(geo.CITIES[a], geo.CITIES[b]) if settings.USE_OSRM else geo.calculate_route(
            geo.CITIES[a], geo.CITIES[b])
        db.routes.insert_one({"name": name, "origin": a, "destination": b, "origin_coords": list(geo.CITIES[a]),
                              "dest_coords": list(geo.CITIES[b]), "distance_km": r["distance_km"],
                              "duration_hours": r["duration_hours"], "geometry": r["geometry"], "source": r["source"],
                              "notes": "", "use_count": uses, "created_by": dispatchers[0]["_id"],
                              "created_by_name": dispatchers[0]["full_name"], "created_at": t0 - timedelta(days=90)})

    # ---------------- notifications & activity logs
    for kind, title, msg, h in [
        ("load_created", "New load created", "Load LD from Ravi Foods (Lahore → Karachi) is awaiting dispatch", 2),
        ("delivery_completed", "Delivery completed", "A load was delivered to Islamabad on time", 5),
        ("truck_assigned", "Truck assigned", "Truck assigned to load bound for Peshawar", 7)]:
        db.notifications.insert_one({"type": kind, "title": title, "message": msg, "key": None, "audience": "all",
                                     "read_by": [], "created_at": t0 - timedelta(hours=h)})
    admin = db.users.find_one({"is_super": True})
    acts = [(admin, "Logged in (admin panel)", "auth"), (users[1], "Logged in (dispatcher portal)", "auth"),
            (users[1], "Created load for Indus Textiles Ltd", "load"),
            (users[2], "Dispatched load with truck and driver", "assignment"),
            (users[0], "Registered new truck", "truck"), (users[0], "Registered new driver", "driver"),
            (admin, "Updated system settings", "settings"), (users[3], "Recorded dispatch status update", "dispatch")]
    for i, (u, a, c) in enumerate(acts):
        db.activity_logs.insert_one({"user_id": u["_id"], "user_name": u["full_name"], "user_email": u["email"],
                                     "role": u["role"], "action": a, "category": c, "details": "",
                                     "created_at": t0 - timedelta(hours=i * 5 + 1)})
    print(f"[seed] Demo data created: {db.trucks.count_documents({})} trucks, {db.drivers.count_documents({})} drivers, "
          f"{db.loads.count_documents({})} loads, {db.payments.count_documents({})} payments")


if __name__ == "__main__":
    if "--reset" in sys.argv:
        for name in db.db.list_collection_names():
            db.db[name].drop()
        print("[seed] Database cleared")
    db.create_indexes()
    ensure_super_admin()
    if db.trucks.count_documents({}) == 0:
        seed_demo_data()
    else:
        print("[seed] Trucks already exist — skipping demo data (use --reset to start over)")
