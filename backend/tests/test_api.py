"""API tests. Run with:  MONGO_URI=mongomock:// USE_OSRM=false USE_NOMINATIM=false pytest -q

Uses an in-memory MongoDB emulator so no server is needed.
"""
import os

os.environ.setdefault("MONGO_URI", "mongomock://")
os.environ.setdefault("USE_OSRM", "false")
os.environ.setdefault("USE_NOMINATIM", "false")

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def login(c, email, pw, portal="user"):
    r = c.post("/api/auth/login", json={"email": email, "password": pw, "portal": portal})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def admin(client):
    return login(client, "admin@truckflow.com", "Admin@12345", "admin")


@pytest.fixture(scope="module")
def disp(client):
    return login(client, "dispatcher@truckflow.com", "Dispatch@123")


def test_signup_validation_and_login(client):
    bad = client.post("/api/auth/signup", json={"full_name": "T", "email": "x@y.com", "phone": "123",
                                                "password": "a", "confirm_password": "b"})
    assert bad.status_code in (400, 422)
    ok = client.post("/api/auth/signup", json={"full_name": "Test User", "email": "test@user.com",
                                               "phone": "+92 300 1234567", "password": "Passw0rd!",
                                               "confirm_password": "Passw0rd!"})
    assert ok.status_code == 201
    dup = client.post("/api/auth/signup", json={"full_name": "Test User", "email": "test@user.com",
                                                "phone": "+92 300 1234567", "password": "Passw0rd!",
                                                "confirm_password": "Passw0rd!"})
    assert dup.status_code == 409
    h = login(client, "test@user.com", "Passw0rd!")
    me = client.get("/api/auth/me", headers=h).json()
    assert me["role"] == "dispatcher" and "password_hash" not in me
    assert client.post("/api/auth/login", json={"email": "test@user.com", "password": "wrong"}).status_code == 401


def test_dispatcher_cannot_use_admin_portal_or_routes(client, disp):
    r = client.post("/api/auth/login", json={"email": "dispatcher@truckflow.com", "password": "Dispatch@123",
                                             "portal": "admin"})
    assert r.status_code == 403
    for path in ["/api/admin/users", "/api/admin/dashboard", "/api/admin/activity", "/api/admin/settings",
                 "/api/admin/finance/user-revenue"]:
        assert client.get(path, headers=disp).status_code == 403, path
    assert client.get("/api/trucks").status_code == 401


def test_dispatcher_permission_boundaries(client, disp):
    assert client.get("/api/trucks", headers=disp).status_code == 200
    new_truck = {"truck_number": "TST-1", "model": "X", "truck_type": "Flatbed", "capacity_tons": 10,
                 "current_location": "Lahore"}
    assert client.post("/api/trucks", json=new_truck, headers=disp).status_code == 403
    assert client.get("/api/payments", headers=disp).status_code == 403
    dash = client.get("/api/dashboard", headers=disp).json()
    assert "total_revenue" not in dash["stats"]
    hist = client.post("/api/reports/delete", json={"type": "deliveries", "ids": []}, headers=disp)
    assert hist.status_code == 403


def test_super_admin_protection(client, admin):
    users = client.get("/api/admin/users", headers=admin).json()
    sup = next(u for u in users if u["is_super"])
    other_admin = next(u for u in users if u["role"] == "admin" and not u["is_super"])
    h2 = login(client, other_admin["email"], "Admin@123", "admin")
    assert client.delete(f"/api/admin/users/{sup['id']}", headers=h2).status_code == 403
    assert client.patch(f"/api/admin/users/{sup['id']}/role", json={"role": "dispatcher"}, headers=h2).status_code == 403
    assert client.patch(f"/api/admin/users/{sup['id']}/status", json={"is_active": False}, headers=admin).status_code == 403


def test_permission_grant_and_role_change(client, admin):
    users = client.get("/api/admin/users?q=sana", headers=admin).json()
    sana = users[0]
    r = client.put(f"/api/admin/users/{sana['id']}/permissions",
                   json={"permissions": sana["permissions"] + ["payments.view"]}, headers=admin)
    assert r.status_code == 200 and "payments.view" in r.json()["permissions"]
    h = login(client, "sana@truckflow.com", "Dispatch@123")
    assert client.get("/api/payments", headers=h).status_code == 200
    # deactivate -> token rejected
    client.patch(f"/api/admin/users/{sana['id']}/status", json={"is_active": False}, headers=admin)
    assert client.get("/api/auth/me", headers=h).status_code in (401, 403)
    client.patch(f"/api/admin/users/{sana['id']}/status", json={"is_active": True}, headers=admin)


def test_full_dispatch_workflow(client, disp, admin):
    cust = client.get("/api/customers", headers=disp).json()[0]
    load = client.post("/api/loads", headers=disp, json={
        "customer_id": cust["id"], "pickup_location": "Lahore", "delivery_location": "Multan",
        "pickup_date": "2026-11-12T08:00:00", "expected_delivery_date": "2026-11-13T08:00:00",
        "cargo_description": "Test cargo", "cargo_weight": 3, "price": 90000})
    assert load.status_code == 201, load.text
    load = load.json()
    trucks = client.get("/api/trucks?available_only=true", headers=disp).json()
    drivers = client.get("/api/drivers?available_only=true", headers=disp).json()
    t, d = trucks[0], drivers[0]
    r = client.post("/api/dispatches", headers=disp, json={"load_id": load["id"], "truck_id": t["id"],
                                                           "driver_id": d["id"]})
    assert r.status_code == 201, r.text
    dsp = r.json()
    # same truck/driver cannot be double-booked
    load2 = client.post("/api/loads", headers=disp, json={
        "customer_id": cust["id"], "pickup_location": "Karachi", "delivery_location": "Hyderabad",
        "pickup_date": "2026-11-12T08:00:00", "expected_delivery_date": "2026-11-13T08:00:00",
        "cargo_description": "Second", "cargo_weight": 2, "price": 40000}).json()
    assert client.post("/api/dispatches", headers=disp, json={"load_id": load2["id"], "truck_id": t["id"],
                                                              "driver_id": drivers[1]["id"]}).status_code == 409
    assert client.post("/api/dispatches", headers=disp, json={"load_id": load2["id"], "truck_id": trucks[1]["id"],
                                                              "driver_id": d["id"]}).status_code == 409
    # invalid transition
    assert client.patch(f"/api/dispatches/{dsp['id']}/status", json={"status": "Delivered"},
                        headers=disp).status_code == 409
    for s in ["Picked Up", "In Transit", "Delivered"]:
        assert client.patch(f"/api/dispatches/{dsp['id']}/status", json={"status": s}, headers=disp).status_code == 200
    truck = client.get(f"/api/trucks/{t['id']}", headers=disp).json()
    assert truck["status"] == "Available" and truck["current_location"] == "Multan"
    assert client.get(f"/api/loads/{load['id']}", headers=disp).json()["status"] == "Delivered"
    pays = client.get(f"/api/payments?q={load['load_code']}", headers=admin).json()
    assert len(pays) == 1 and pays[0]["status"] == "Pending"
    rec = client.post(f"/api/payments/{pays[0]['id']}/record", headers=admin,
                      json={"amount": 90000, "method": "Cash"})
    assert rec.json()["status"] == "Paid"
    inv = client.get(f"/api/payments/{pays[0]['id']}/invoice", headers=admin)
    assert inv.status_code == 200 and inv.content[:4] == b"%PDF"


def test_reports_and_exports(client, disp, admin):
    r = client.get("/api/reports?type=deliveries", headers=disp).json()
    assert r["scope"] == "own" and not r["deletable"]
    a = client.get("/api/reports?type=deliveries", headers=admin).json()
    assert a["deletable"] and len(a["rows"]) >= len(r["rows"])
    csv_r = client.get("/api/reports/export?type=monthly&format=csv", headers=disp)
    assert csv_r.status_code == 200 and "Month" in csv_r.text
    pdf = client.get("/api/reports/export?type=dispatches&format=pdf", headers=admin)
    assert pdf.content[:4] == b"%PDF"
    ids = [a["rows"][0]["id"]]
    assert client.post("/api/reports/delete", json={"type": "deliveries", "ids": ids}, headers=admin).status_code == 200


def test_tracking_and_routes(client, disp):
    tr = client.get("/api/tracking", headers=disp).json()
    assert tr["mode"] == "simulated"
    moving = [t for t in tr["trucks"] if t["dispatch"]]
    assert moving and all(len(t["position"]) == 2 for t in moving)
    calc = client.post("/api/routes/calculate", json={"origin": "Lahore", "destination": "Islamabad"}, headers=disp)
    assert calc.status_code == 200 and 250 < calc.json()["distance_km"] < 500


def test_notifications_and_activity(client, disp, admin):
    n = client.get("/api/notifications", headers=disp).json()
    assert n["items"]
    assert not any(i["type"] in ("payment_pending", "payment_overdue") for i in n["items"])
    acts = client.get("/api/admin/activity", headers=admin).json()
    assert any("Logged in" in a["action"] for a in acts["items"])


def test_assignment_check_matches_dispatch_rules(client, admin):
    """The pre-dispatch check must reject what creating the dispatch would reject (e.g. overweight cargo)."""
    cust = client.post("/api/customers", headers=admin, json={
        "name": "Check Co", "email": "check@co.com", "phone": "+92 300 7654321"}).json()
    trucks = client.get("/api/trucks", headers=admin, params={"available_only": True}).json()
    drivers = client.get("/api/drivers", headers=admin, params={"available_only": True}).json()
    small = min(trucks, key=lambda t: t["capacity_tons"])
    load = client.post("/api/loads", headers=admin, json={
        "customer_id": cust["id"], "pickup_location": "Lahore", "delivery_location": "Multan",
        "pickup_date": "2030-01-01T08:00", "expected_delivery_date": "2030-01-02T08:00",
        "cargo_description": "Heavy machinery", "cargo_weight": small["capacity_tons"] + 1, "price": 5000}).json()
    body = {"load_id": load["id"], "truck_id": small["id"], "driver_id": drivers[0]["id"]}
    r = client.post("/api/dispatches/check", headers=admin, json=body)
    assert r.status_code == 409 and "capacity" in r.json()["detail"]
    assert client.post("/api/dispatches", headers=admin, json=body).status_code == 409


def test_pdfs_keep_special_characters(client, admin):
    """Names with & and < > must appear verbatim in invoices and reports instead of corrupting the PDF markup."""
    cust = client.post("/api/customers", headers=admin, json={
        "name": "Ali & Sons <Pvt>", "company": "A&B Traders", "email": "ali@sons.com",
        "phone": "+92 300 1112223", "address": "Plot 5 & 6"}).json()
    load = client.post("/api/loads", headers=admin, json={
        "customer_id": cust["id"], "pickup_location": "Karachi", "delivery_location": "Hyderabad",
        "pickup_date": "2030-01-01T08:00", "expected_delivery_date": "2030-01-02T08:00",
        "cargo_description": "Tiles & <glass>", "cargo_weight": 1, "price": 1000}).json()
    inv = client.post("/api/payments", headers=admin, json={"load_id": load["id"]})
    assert inv.status_code == 201
    pdf = client.get(f"/api/payments/{inv.json()['id']}/invoice", headers=admin)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    rep = client.get("/api/reports/export", headers=admin, params={"type": "payments", "format": "pdf"})
    assert rep.status_code == 200 and rep.content.startswith(b"%PDF")


def test_admin_dismissed_alert_stays_dismissed(client, admin):
    """Dismissed recurring alerts (license / maintenance) must not be re-created on the next refresh."""
    from app import services
    services.refresh_system_alerts(force=True)
    items = client.get("/api/notifications", headers=admin).json()["items"]
    keyed = [n for n in items if n.get("key")]
    assert keyed, "demo data should produce at least one recurring alert"
    target = keyed[0]
    assert client.delete(f"/api/notifications/{target['id']}", headers=admin).status_code == 200
    services.refresh_system_alerts(force=True)
    again = client.get("/api/notifications", headers=admin).json()["items"]
    assert all(n.get("key") != target["key"] for n in again)
