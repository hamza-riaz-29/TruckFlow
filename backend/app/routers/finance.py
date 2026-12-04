"""Payments, revenue and invoices."""
import io
from collections import defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import db
from ..db import next_code
from ..security import require_permission, require_admin
from ..services import PAYMENT_METHODS, refresh_system_alerts
from ..sysconfig import get_settings
from ..utils import serialize, now, log_activity, get_or_404, regex, parse_dt, money, oid

router = APIRouter(prefix="/api", tags=["finance"])


def month_keys(n: int) -> list[str]:
    t = now().replace(day=1)
    keys = []
    for _ in range(n):
        keys.append(t.strftime("%Y-%m"))
        t = (t - timedelta(days=1)).replace(day=1)
    return list(reversed(keys))


def label(k: str) -> str:
    from datetime import datetime
    return datetime.strptime(k, "%Y-%m").strftime("%b %y")


def revenue_summary() -> dict:
    pays = list(db.payments.find())
    received = sum(money(p.get("amount_paid")) for p in pays)
    pending = sum(money(p["amount"]) - money(p.get("amount_paid")) for p in pays if p["status"] == "Pending")
    overdue = sum(money(p["amount"]) - money(p.get("amount_paid")) for p in pays if p["status"] == "Overdue")
    billed = sum(money(p["amount"]) for p in pays)
    months = month_keys(12)
    by_month = defaultdict(float)
    billed_month = defaultdict(float)
    for p in pays:
        for tx in p.get("transactions", []):
            if tx.get("date"):
                by_month[tx["date"].strftime("%Y-%m")] += money(tx["amount"])
        if p.get("created_at"):
            billed_month[p["created_at"].strftime("%Y-%m")] += money(p["amount"])
    by_method = defaultdict(float)
    for p in pays:
        for tx in p.get("transactions", []):
            by_method[tx.get("method") or "Other"] += money(tx["amount"])
    return {
        "total_revenue": round(received, 2), "total_billed": round(billed, 2),
        "pending_amount": round(pending, 2), "overdue_amount": round(overdue, 2),
        "paid_count": sum(1 for p in pays if p["status"] == "Paid"),
        "pending_count": sum(1 for p in pays if p["status"] == "Pending"),
        "overdue_count": sum(1 for p in pays if p["status"] == "Overdue"),
        "monthly": [{"month": label(k), "received": round(by_month[k], 2), "billed": round(billed_month[k], 2)}
                    for k in months],
        "by_method": [{"method": k, "amount": round(v, 2)} for k, v in sorted(by_method.items(), key=lambda x: -x[1])],
    }


@router.get("/payments/summary")
def payments_summary(_: dict = Depends(require_permission("payments.view"))):
    refresh_system_alerts()
    return revenue_summary()


@router.get("/payments")
def list_payments(q: str = "", status: str = "", customer_id: str = "", date_from: str = "", date_to: str = "",
                  _: dict = Depends(require_permission("payments.view"))):
    refresh_system_alerts()
    flt: dict = {}
    if q:
        flt["$or"] = [{"payment_code": regex(q)}, {"load_code": regex(q)}, {"customer_name": regex(q)}]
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
        flt["created_at"] = rng
    items = serialize(list(db.payments.find(flt).sort("created_at", -1)))
    for p in items:
        p["balance"] = round(money(p["amount"]) - money(p.get("amount_paid")), 2)
    return items


class InvoiceIn(BaseModel):
    load_id: str
    amount: float | None = Field(default=None, gt=0)
    due_date: str | None = None
    notes: str = ""


@router.post("/payments", status_code=201)
def create_invoice(body: InvoiceIn, user: dict = Depends(require_permission("payments.manage"))):
    l = get_or_404(db.loads, body.load_id, "Load")
    if l["status"] == "Cancelled":
        raise HTTPException(409, "Cannot invoice a cancelled load")
    if db.payments.find_one({"load_id": l["_id"]}):
        raise HTTPException(409, "An invoice already exists for this load")
    due = parse_dt(body.due_date, "due date") or now() + timedelta(days=int(get_settings()["payment_due_days"]))
    doc = {"payment_code": next_code("PAY"), "load_id": l["_id"], "load_code": l["load_code"],
           "customer_id": l.get("customer_id"), "customer_name": l.get("customer_name"),
           "amount": round(body.amount or money(l["price"]), 2), "amount_paid": 0.0, "status": "Pending",
           "method": "", "payment_date": None, "due_date": due, "notes": body.notes, "transactions": [],
           "created_by": user["_id"], "created_at": now()}
    doc["_id"] = db.payments.insert_one(doc).inserted_id
    log_activity(user, f"Created invoice {doc['payment_code']} for load {l['load_code']}", "payment")
    return serialize(doc)


class RecordIn(BaseModel):
    amount: float = Field(gt=0)
    method: str
    payment_date: str | None = None
    reference: str = ""


@router.post("/payments/{pid}/record")
def record_payment(pid: str, body: RecordIn, user: dict = Depends(require_permission("payments.manage"))):
    p = get_or_404(db.payments, pid, "Payment")
    if body.method not in PAYMENT_METHODS:
        raise HTTPException(400, "Invalid payment method")
    balance = round(money(p["amount"]) - money(p.get("amount_paid")), 2)
    if balance <= 0:
        raise HTTPException(409, "This invoice is already fully paid")
    if body.amount > balance + 0.001:
        raise HTTPException(400, f"Amount exceeds outstanding balance ({balance:,.2f})")
    date = parse_dt(body.payment_date, "payment date") or now()
    paid = round(money(p.get("amount_paid")) + body.amount, 2)
    status = "Paid" if paid >= money(p["amount"]) - 0.001 else ("Overdue" if p["due_date"] < now() else "Pending")
    db.payments.update_one({"_id": p["_id"]}, {
        "$set": {"amount_paid": paid, "status": status, "method": body.method, "payment_date": date},
        "$push": {"transactions": {"amount": round(body.amount, 2), "method": body.method, "date": date,
                                   "reference": body.reference, "by": user["full_name"]}}})
    log_activity(user, f"Recorded payment of {body.amount:,.2f} for {p['payment_code']} ({p['load_code']}) "
                       f"— status {status}", "payment")
    return serialize(db.payments.find_one({"_id": p["_id"]}))


class PaymentEdit(BaseModel):
    due_date: str | None = None
    notes: str = ""
    amount: float | None = Field(default=None, gt=0)


@router.put("/payments/{pid}")
def edit_payment(pid: str, body: PaymentEdit, user: dict = Depends(require_permission("payments.manage"))):
    p = get_or_404(db.payments, pid, "Payment")
    upd: dict = {"notes": body.notes}
    if body.due_date:
        upd["due_date"] = parse_dt(body.due_date, "due date")
    if body.amount:
        if body.amount < money(p.get("amount_paid")):
            raise HTTPException(400, "Amount cannot be less than what has already been paid")
        upd["amount"] = round(body.amount, 2)
    amount = upd.get("amount", p["amount"])
    due = upd.get("due_date", p["due_date"])
    upd["status"] = "Paid" if money(p.get("amount_paid")) >= amount - 0.001 else (
        "Overdue" if due < now() else "Pending")
    db.payments.update_one({"_id": p["_id"]}, {"$set": upd})
    log_activity(user, f"Updated payment {p['payment_code']}", "payment")
    return serialize(db.payments.find_one({"_id": p["_id"]}))


@router.delete("/payments/{pid}")
def delete_payment(pid: str, user: dict = Depends(require_admin)):
    p = get_or_404(db.payments, pid, "Payment")
    db.payments.delete_one({"_id": p["_id"]})
    log_activity(user, f"Deleted payment record {p['payment_code']}", "payment")
    return {"message": "Payment deleted"}


@router.get("/payments/{pid}/invoice")
def invoice_pdf(pid: str, _: dict = Depends(require_permission("payments.view"))):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet

    from xml.sax.saxutils import escape as esc

    p = get_or_404(db.payments, pid, "Payment")
    l = db.loads.find_one({"_id": p["load_id"]}) or {}
    c = db.customers.find_one({"_id": p.get("customer_id")}) or {}
    cfg = get_settings()
    cur = cfg["currency"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm)
    ss = getSampleStyleSheet()
    purple = colors.HexColor("#7c3aed")
    story = [
        Paragraph(f"<font color='#7c3aed' size=20><b>{esc(cfg['company_name'])}</b></font>", ss["Title"]),
        Paragraph(f"INVOICE {p['payment_code']}", ss["Heading2"]),
        Paragraph(f"Issued: {p['created_at']:%d %b %Y} &nbsp;&nbsp; Due: {p['due_date']:%d %b %Y} &nbsp;&nbsp; "
                  f"Status: <b>{p['status']}</b>", ss["Normal"]),
        Spacer(1, 8),
        Paragraph(f"<b>Bill to:</b> {esc(c.get('name', p.get('customer_name', '')) or '')}"
                  f"{' — ' + esc(c['company']) if c.get('company') else ''}<br/>{esc(c.get('address', '') or '')}<br/>"
                  f"{esc(c.get('email', '') or '')} &nbsp; {esc(c.get('phone', '') or '')}", ss["Normal"]),
        Spacer(1, 12),
    ]
    rows = [["Load", "Route", "Cargo", "Weight (t)", f"Amount ({cur})"],
            [p["load_code"], f"{l.get('pickup_location', '')} - {l.get('delivery_location', '')}",
             (l.get("cargo_description", "") or "")[:40], str(l.get("cargo_weight", "")), f"{p['amount']:,.2f}"]]
    t = Table(rows, colWidths=[22 * mm, 60 * mm, 45 * mm, 20 * mm, 28 * mm])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), purple), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                           ("GRID", (0, 0), (-1, -1), 0.3, colors.grey), ("FONTSIZE", (0, 0), (-1, -1), 9),
                           ("ALIGN", (-1, 0), (-1, -1), "RIGHT")]))
    story += [t, Spacer(1, 10)]
    tot = Table([["Total", f"{cur} {p['amount']:,.2f}"], ["Paid", f"{cur} {money(p.get('amount_paid')):,.2f}"],
                 ["Balance due", f"{cur} {money(p['amount']) - money(p.get('amount_paid')):,.2f}"]],
                colWidths=[40 * mm, 40 * mm], hAlign="RIGHT")
    tot.setStyle(TableStyle([("ALIGN", (1, 0), (1, -1), "RIGHT"), ("FONTNAME", (0, 2), (-1, 2), "Helvetica-Bold"),
                             ("LINEABOVE", (0, 2), (-1, 2), 0.8, purple)]))
    story += [tot, Spacer(1, 16)]
    if p.get("transactions"):
        story.append(Paragraph("Payment history", ss["Heading4"]))
        tx = [["Date", "Method", "Reference", "Amount"]] + [
            [f"{x['date']:%d %b %Y}", x.get("method", ""), x.get("reference", ""), f"{x['amount']:,.2f}"]
            for x in p["transactions"]]
        tt = Table(tx, colWidths=[30 * mm, 40 * mm, 60 * mm, 30 * mm])
        tt.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.3, colors.grey), ("FONTSIZE", (0, 0), (-1, -1), 9)]))
        story.append(tt)
    story += [Spacer(1, 20), Paragraph(f"Thank you for your business. Questions: {esc(cfg['support_email'])} · "
                                       f"{esc(cfg['support_phone'])}", ss["Italic"])]
    doc.build(story)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="invoice-{p["payment_code"]}.pdf"'})


@router.get("/admin/finance/user-revenue")
def user_revenue(_: dict = Depends(require_admin)):
    """Revenue attributed to the dispatcher/admin who created each load."""
    agg: dict = defaultdict(lambda: {"loads": 0, "billed": 0.0, "received": 0.0})
    for p in db.payments.find():
        l = db.loads.find_one({"_id": p["load_id"]}, {"created_by": 1, "created_by_name": 1})
        key = l.get("created_by_name", "Unknown") if l else "Deleted load"
        agg[key]["loads"] += 1
        agg[key]["billed"] += money(p["amount"])
        agg[key]["received"] += money(p.get("amount_paid"))
    return sorted([{"user": k, "loads": v["loads"], "billed": round(v["billed"], 2),
                    "received": round(v["received"], 2)} for k, v in agg.items()], key=lambda x: -x["billed"])
