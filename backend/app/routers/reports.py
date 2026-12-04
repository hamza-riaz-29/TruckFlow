"""History & reports with CSV/PDF export. Dispatchers only see records they dispatched."""
import csv
import io
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import db
from ..security import require_permission, require_admin, is_admin, has_permission
from ..sysconfig import get_settings
from ..utils import serialize, now, log_activity, regex, parse_dt, money, oid

router = APIRouter(prefix="/api/reports", tags=["reports"])

REPORT_TYPES = {
    "deliveries": "Completed Deliveries",
    "cancelled": "Cancelled Loads",
    "dispatches": "Dispatch Records",
    "driver_activity": "Driver Activity",
    "truck_activity": "Truck Activity",
    "payments": "Payment History",
    "monthly": "Monthly Report",
    "yearly": "Yearly Report",
}


def _range(date_from: str, date_to: str) -> dict:
    r = {}
    if date_from:
        r["$gte"] = parse_dt(date_from, "date_from")
    if date_to:
        r["$lte"] = parse_dt(date_to + "T23:59:59" if len(date_to) == 10 else date_to, "date_to")
    return r


def fmt_dt(v) -> str:
    return v.strftime("%Y-%m-%d %H:%M") if hasattr(v, "strftime") else (v or "")


def build_report(rtype: str, q: str, date_from: str, date_to: str, user: dict):
    if rtype not in REPORT_TYPES:
        raise HTTPException(400, "Unknown report type")
    admin = is_admin(user)
    rng = _range(date_from, date_to)

    if rtype in ("deliveries", "cancelled"):
        flt: dict = {"outcome": "Delivered" if rtype == "deliveries" else "Cancelled"}
        if not admin:
            flt["dispatched_by"] = user["_id"]
        if rng:
            flt["completed_at"] = rng
        if q:
            flt["$or"] = [{"load_code": regex(q)}, {"customer_name": regex(q)}, {"truck_number": regex(q)},
                          {"driver_name": regex(q)}, {"pickup_location": regex(q)}, {"delivery_location": regex(q)}]
        docs = list(db.delivery_history.find(flt).sort("completed_at", -1))
        cols = [("load_code", "Load"), ("customer_name", "Customer"), ("pickup_location", "From"),
                ("delivery_location", "To"), ("truck_number", "Truck"), ("driver_name", "Driver"),
                ("amount", "Amount"), ("completed_at", "Date")]
        if rtype == "cancelled":
            cols.insert(7, ("reason", "Reason"))
        rows = [{**{k: d.get(k) for k, _ in cols}, "id": str(d["_id"]), "completed_at": fmt_dt(d["completed_at"])}
                for d in docs]
        return cols, rows, True

    if rtype == "dispatches":
        flt = {"status": {"$in": ["Delivered", "Cancelled"]}}
        if not admin:
            flt["created_by"] = user["_id"]
        if rng:
            flt["dispatch_date"] = rng
        if q:
            flt["$or"] = [{"dispatch_code": regex(q)}, {"load_code": regex(q)}, {"truck_number": regex(q)},
                          {"driver_name": regex(q)}]
        docs = list(db.dispatches.find(flt, {"route_geometry": 0}).sort("dispatch_date", -1))
        cols = [("dispatch_code", "Dispatch"), ("load_code", "Load"), ("truck_number", "Truck"),
                ("driver_name", "Driver"), ("pickup_location", "From"), ("delivery_location", "To"),
                ("distance_km", "Km"), ("dispatch_date", "Dispatched"), ("status", "Status"),
                ("created_by_name", "Dispatcher")]
        rows = [{**{k: d.get(k) for k, _ in cols}, "id": str(d["_id"]), "dispatch_date": fmt_dt(d["dispatch_date"])}
                for d in docs]
        return cols, rows, True

    if rtype in ("driver_activity", "truck_activity"):
        key = "driver" if rtype == "driver_activity" else "truck"
        flt = {}
        if not admin:
            flt["created_by"] = user["_id"]
        if rng:
            flt["dispatch_date"] = rng
        agg: dict = defaultdict(lambda: {"total": 0, "delivered": 0, "cancelled": 0, "active": 0, "km": 0.0,
                                         "last": None})
        for d in db.dispatches.find(flt, {"route_geometry": 0}):
            name = d["driver_name"] if key == "driver" else d["truck_number"]
            a = agg[name]
            a["total"] += 1
            if d["status"] == "Delivered":
                a["delivered"] += 1
                a["km"] += d.get("distance_km") or 0
            elif d["status"] == "Cancelled":
                a["cancelled"] += 1
            else:
                a["active"] += 1
            if not a["last"] or d["dispatch_date"] > a["last"]:
                a["last"] = d["dispatch_date"]
        cols = [("name", "Driver" if key == "driver" else "Truck"), ("total", "Dispatches"),
                ("delivered", "Delivered"), ("cancelled", "Cancelled"), ("active", "Active"),
                ("km", "Km Driven"), ("last", "Last Dispatch")]
        rows = [{"name": n, **{k: v for k, v in a.items() if k != "last"}, "km": round(a["km"], 1),
                 "last": fmt_dt(a["last"])} for n, a in agg.items() if not q or q.lower() in n.lower()]
        rows.sort(key=lambda r: -r["total"])
        return cols, rows, False

    if rtype == "payments":
        if not has_permission(user, "payments.view"):
            raise HTTPException(403, "You do not have permission to view payment history")
        flt = {}
        if rng:
            flt["created_at"] = rng
        if q:
            flt["$or"] = [{"payment_code": regex(q)}, {"load_code": regex(q)}, {"customer_name": regex(q)}]
        docs = list(db.payments.find(flt).sort("created_at", -1))
        cols = [("payment_code", "Payment"), ("customer_name", "Customer"), ("load_code", "Load"),
                ("amount", "Amount"), ("amount_paid", "Paid"), ("method", "Method"),
                ("payment_date", "Paid On"), ("status", "Status")]
        rows = [{**{k: d.get(k) for k, _ in cols}, "id": str(d["_id"]), "payment_date": fmt_dt(d.get("payment_date"))}
                for d in docs]
        return cols, rows, False

    # monthly / yearly summaries
    fmt = "%Y-%m" if rtype == "monthly" else "%Y"
    agg = defaultdict(lambda: {"loads": 0, "delivered": 0, "cancelled": 0, "km": 0.0, "billed": 0.0, "received": 0.0})
    lflt = {"created_by": user["_id"]} if not admin else {}
    if rng:
        lflt["created_at"] = rng
    for l in db.loads.find(lflt):
        agg[l["created_at"].strftime(fmt)]["loads"] += 1
    hflt = {"dispatched_by": user["_id"]} if not admin else {}
    if rng:
        hflt["completed_at"] = rng
    for h in db.delivery_history.find(hflt):
        a = agg[h["completed_at"].strftime(fmt)]
        if h["outcome"] == "Delivered":
            a["delivered"] += 1
            a["km"] += h.get("distance_km") or 0
            a["billed"] += money(h.get("amount"))
        else:
            a["cancelled"] += 1
    show_money = has_permission(user, "payments.view")
    if show_money:
        for p in db.payments.find():
            for tx in p.get("transactions", []):
                if not rng or (("$gte" not in rng or tx["date"] >= rng["$gte"]) and
                               ("$lte" not in rng or tx["date"] <= rng["$lte"])):
                    agg[tx["date"].strftime(fmt)]["received"] += money(tx["amount"])
    cols = [("period", "Month" if rtype == "monthly" else "Year"), ("loads", "Loads Created"),
            ("delivered", "Delivered"), ("cancelled", "Cancelled"), ("km", "Km Delivered"),
            ("billed", "Delivered Value")]
    if show_money:
        cols.append(("received", "Payments Received"))
    rows = [{"period": k, **{c: (round(v, 2) if isinstance(v, float) else v) for c, v in a.items()}}
            for k, a in sorted(agg.items(), reverse=True) if not q or q in k]
    if not show_money:
        for r in rows:
            r.pop("received", None)
    return cols, rows, False


@router.get("/types")
def types(user: dict = Depends(require_permission("reports.view"))):
    t = [{"key": k, "label": v} for k, v in REPORT_TYPES.items()]
    if not has_permission(user, "payments.view"):
        t = [x for x in t if x["key"] != "payments"]
    return t


@router.get("")
def report(type: str = "deliveries", q: str = "", date_from: str = "", date_to: str = "",
           user: dict = Depends(require_permission("reports.view"))):
    cols, rows, deletable = build_report(type, q, date_from, date_to, user)
    return {"type": type, "title": REPORT_TYPES[type], "columns": [{"key": k, "label": l} for k, l in cols],
            "rows": serialize(rows), "deletable": deletable and is_admin(user), "scope": "all" if is_admin(user) else "own"}


@router.get("/export")
def export(type: str = "deliveries", format: str = "csv", q: str = "", date_from: str = "", date_to: str = "",
           user: dict = Depends(require_permission("reports.view", "reports.export"))):
    cols, rows, _ = build_report(type, q, date_from, date_to, user)
    title = REPORT_TYPES[type]
    stamp = now().strftime("%Y%m%d-%H%M")
    log_activity(user, f"Exported report '{title}' as {format.upper()}", "report")
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([l for _, l in cols])
        for r in rows:
            w.writerow([r.get(k, "") if r.get(k) is not None else "" for k, _ in cols])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                                 headers={"Content-Disposition": f'attachment; filename="{type}-{stamp}.csv"'})
    if format != "pdf":
        raise HTTPException(400, "format must be csv or pdf")
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.units import mm
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet
    from xml.sax.saxutils import escape as esc
    cfg = get_settings()
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm, topMargin=12 * mm)
    ss = getSampleStyleSheet()
    cell = ss["BodyText"].clone("cell", fontSize=7.5, leading=9)
    head = ss["BodyText"].clone("head", fontSize=8, leading=10, textColor=colors.white, fontName="Helvetica-Bold")
    period = f"{date_from or 'start'} to {date_to or 'today'}" if (date_from or date_to) else "All time"
    story = [Paragraph(f"<font color='#7c3aed'><b>{esc(cfg['company_name'])}</b></font> — {title}", ss["Title"]),
             Paragraph(f"Period: {esc(period)} · Generated {now():%d %b %Y %H:%M} UTC by {esc(user['full_name'])} · "
                       f"{len(rows)} record(s)", ss["Normal"]), Spacer(1, 8)]
    data = [[Paragraph(l, head) for _, l in cols]] + [
        [Paragraph(esc(str(r.get(k, "") if r.get(k) is not None else "")), cell) for k, _ in cols] for r in rows]
    if len(data) == 1:
        data.append([Paragraph("No records", cell)] + [""] * (len(cols) - 1))
    width = (landscape(A4)[0] - 24 * mm) / len(cols)
    t = Table(data, colWidths=[width] * len(cols), repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#5b21b6")),
                           ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f0ff")]),
                           ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#c4b5fd")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(t)
    doc.build(story)
    out.seek(0)
    return StreamingResponse(out, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{type}-{stamp}.pdf"'})


class DeleteIn(BaseModel):
    type: str
    ids: list[str]


@router.post("/delete")
def delete_records(body: DeleteIn, user: dict = Depends(require_admin)):
    """Admin-only: delete selected history records."""
    ids = [oid(i) for i in body.ids]
    if not ids:
        raise HTTPException(400, "No records selected")
    if body.type in ("deliveries", "cancelled"):
        n = db.delivery_history.delete_many({"_id": {"$in": ids}}).deleted_count
    elif body.type == "dispatches":
        n = db.dispatches.delete_many({"_id": {"$in": ids}, "status": {"$in": ["Delivered", "Cancelled"]}}).deleted_count
    else:
        raise HTTPException(400, "These records cannot be deleted")
    log_activity(user, f"Deleted {n} {REPORT_TYPES.get(body.type, body.type)} record(s)", "report")
    return {"message": f"{n} record(s) deleted"}
