import hmac, re, sys, threading, logging
from datetime import datetime, timedelta, timezone
from io import BytesIO
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, Header, HTTPException, Form, Request, Response
from starlette.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, func, or_
from .config import PANEL_API_KEY, PANEL_CURRENCY, PROVIDER_BALANCE, ALLOWED_ORIGINS, EMAIL_PROVIDER, SETUP_CODE, MFA_ENABLED
from .db import init_db, SessionLocal, Order, ServiceConfig, Setting, get_limits, now
from .security import hash_secret, verify_secret
from .providers import get_provider, NETWORKS, SERVICES
from .auth import router as auth_router, current_user
from .worker import start_workers, send_update, PANEL_STATUS, TERMINAL

@asynccontextmanager
async def lifespan(app):
    init_db(); tasks = start_workers()
    if MFA_ENABLED and EMAIL_PROVIDER == "console": plog.warning("EMAIL_PROVIDER=console: sign-in codes are only written to this log. Set brevo or resend for real use.")
    if not SETUP_CODE: plog.warning("SETUP_CODE is not set: the first superadmin cannot be created until it is.")
    yield
    for t in tasks: t.cancel()

DB_INT_MAX = 2_147_483_647          # database INTEGER ceiling

app = FastAPI(title="Tesky SMM Services", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_router)

@app.get("/")
def health(): return {"service": "Tesky SMM Services", "status": "ok"}  # used by the host's health check

def same(a: str, b: str) -> bool: return hmac.compare_digest(a.encode(), b.encode())
def admin(user: dict = Depends(current_user)):
    """Any signed-in admin or superadmin (not while a forced password change is pending). Returns the role."""
    if user["must_change"]: raise HTTPException(403, "You must change your password first")
    return user["role"]
def superadmin(role: str = Depends(admin)):
    if role != "superadmin": raise HTTPException(403, "Superadmin access required")
    return role

_create_lock = threading.Lock()  # one order is created at a time, so two requests cannot both pass the duplicate check

class OrderRefused(Exception):
    """The order is NOT created. The message goes back to the caller (PerfectPanel marks the order Fail)."""
    def __init__(self, message, status=400): super().__init__(message); self.status = status

def dup_message(order_id): return f"You already have an active order number {order_id} for the same link. Please try later."

def link_key(link: str) -> str:
    """Same profile written differently (http/https, www, case, ?query, trailing /) gives the same key."""
    u = re.sub(r"^https?://(www\.)?", "", link.strip().lower())
    return re.split(r"[?#]", u)[0].rstrip("/")

def create_order(link: str, quantity: int, service_id: str, ref=None, source: str = "manual") -> Order:
    """Place an order as PENDING. A background checker then validates the link and moves it to In progress or Canceled.
    Refused (nothing is created) if the quantity is outside the service's min/max, or if the same link already
    has a Pending / In progress order for this service."""
    with _create_lock, SessionLocal() as s:
        lo, hi = get_limits(s, service_id)
        if quantity < lo: raise OrderRefused(f"Minimum quantity is {lo:,}")
        if quantity > hi: raise OrderRefused(f"Maximum quantity is {hi:,}")
        key = link_key(link)
        for a in s.scalars(select(Order).where(Order.service_id == service_id, Order.status.in_(("pending", "in_progress")))):
            if link_key(a.link) == key: raise OrderRefused(dup_message(a.id), 409)
        o = Order(link=link.strip(), quantity=quantity, service_id=service_id, panel_ref=ref, status="pending", source=source)
        s.add(o); s.commit()
        return o

def stop_order(order_id: int) -> Order:
    """Manual terminate: partial if anything was delivered, else canceled."""
    with SessionLocal() as s:
        o = s.get(Order, order_id)
        if not o: raise HTTPException(404, "Order not found")
        if o.status in TERMINAL: raise HTTPException(409, f"Order already {o.status}")
        o.status = "partial" if o.delivered else "canceled"; o.reason = "Terminated manually"
        s.commit()
        if send_update(o): o.final_sent = True; s.commit()
        return o

# ---- Panel-facing API: PerfectPanel / standard SMM API v2 ----
# Actions: services, balance, add, status (one or many), cancel (many). Replies are plain JSON, HTTP 200.
def sid_of(service):
    """PerfectPanel uses numeric IDs (1); we store "0001". Accept both."""
    try: sid = f"{int(str(service).strip()):04d}"
    except (TypeError, ValueError): return None
    return sid if sid in SERVICES else None

def id_list(v): return [x.strip() for x in str(v or "").split(",") if x.strip()][:100]

def get_rate(s, sid) -> float:
    r = s.get(Setting, f"rate:{sid}")
    return float(r.value) if r else 0.0

def is_ready(s, sid) -> bool:
    """A service is offered to PerfectPanel only if it is switched on AND min/max were saved. (Rate is optional for now.)"""
    on = s.get(Setting, f"enabled:{sid}")
    return bool(on and on.value == "1" and s.get(ServiceConfig, sid))

def status_obj(o: Order, rate: float):
    units = o.quantity if o.status in ("pending", "in_progress", "completed") else o.delivered
    return {"charge": f"{units * rate / 1000:.5f}", "start_count": str(o.start_count or 0),
            "status": PANEL_STATUS[o.status], "remains": str(o.remains), "currency": PANEL_CURRENCY}

def panel_add(d):
    sid = sid_of(d.get("service"))
    with SessionLocal() as s: ready = bool(sid) and is_ready(s, sid)
    if not ready: return {"error": "Incorrect service ID"}  # services that are not switched on are hidden from the panel
    link, qs = str(d.get("link") or "").strip(), str(d.get("quantity") or "").strip()
    if not link or not re.fullmatch(r"[0-9]+", qs) or int(qs) > DB_INT_MAX:
        return {"error": "link and a whole-number quantity are required"}
    try: o = create_order(link, int(qs), sid, source="api")  # came from PerfectPanel
    except OrderRefused as e: return {"error": str(e)}  # PerfectPanel marks this order Fail; nothing is created here
    return {"order": o.id}  # starts as Pending; the checker moves it to In progress or Canceled

def panel_status(d):
    """Read-only apart from stamping last_polled_at, so the dashboard can show when the panel last checked each order."""
    with SessionLocal() as s:
        def one(i):
            o = s.get(Order, int(i)) if i.isdigit() else None
            if o: o.last_polled_at = now()
            return status_obj(o, get_rate(s, o.service_id)) if o else {"error": "Incorrect order ID"}
        res = {i: one(i) for i in id_list(d["orders"])} if d.get("orders") else one(str(d.get("order") or "").strip())
        s.commit()
        return res

def panel_cancel(d):
    res = []
    for i in id_list(d.get("orders") or d.get("order")):
        try: stop_order(int(i)); res.append({"order": int(i), "cancel": 1})
        except ValueError: res.append({"order": i, "cancel": {"error": "Incorrect order ID"}})
        except HTTPException as e:
            res.append({"order": int(i), "cancel": {"error": "Incorrect order ID" if e.status_code == 404 else e.detail}})
    return res

def panel_services():
    names = {n["key"]: n["name"] for n in NETWORKS}
    with SessionLocal() as s:
        return [{"service": int(i), "name": f"{names[v['network']]} {v['name']}", "type": "Default", "category": names[v["network"]],
                 "rate": f"{get_rate(s, i):.4f}", "min": str(get_limits(s, i)[0]), "max": str(get_limits(s, i)[1]),
                 "dripfeed": False, "refill": False, "cancel": True} for i, v in SERVICES.items() if is_ready(s, i)]

def handle_panel(d: dict, header_key: str = ""):
    if not same(str(d.get("key") or header_key), PANEL_API_KEY): return {"error": "Invalid API key"}
    act = d.get("action")
    if act == "services": return panel_services()
    if act == "balance": return {"balance": PROVIDER_BALANCE, "currency": PANEL_CURRENCY}
    if act == "add": return panel_add(d)
    if act == "status": return panel_status(d)
    if act == "cancel": return panel_cancel(d)
    return {"error": "Unknown action"}

plog = logging.getLogger("uvicorn.error")  # shows up in the host's log screen

# The same handler answers every common spelling of the address (with/without trailing slash, /api/v1), so a small
# difference in what the panel calls cannot turn into "not found".
@app.post("/api/v2")
@app.post("/api/v2/")
@app.post("/api/v1")
@app.post("/api/v1/")
async def panel_api(request: Request, x_api_key: str = Header("")):
    """Accepts form-encoded (PerfectPanel default) or JSON bodies; query-string values are accepted too."""
    try:
        body = dict(await request.json()) if "json" in request.headers.get("content-type", "") else dict(await request.form())
        d = {**dict(request.query_params), **body}
    except Exception:
        plog.warning("panel request: unreadable body, content-type=%s", request.headers.get("content-type"))
        return {"error": "Invalid request body"}
    key_ok = same(str(d.get("key") or x_api_key), PANEL_API_KEY)   # logged as ok / WRONG, never the key itself
    plog.info("panel request: path=%s action=%s service=%s order=%s key=%s fields=%s ua=%s", request.url.path, d.get("action"), d.get("service"),
              d.get("order") or d.get("orders"), "ok" if key_ok else "WRONG-or-missing", sorted(d), request.headers.get("user-agent", "-")[:60])
    return await run_in_threadpool(handle_panel, d, x_api_key)

@app.get("/api/v2")
@app.get("/api/v2/")
@app.get("/api/v1")
@app.get("/api/v1/")
def panel_info():
    """A browser or a probe using GET gets a clear answer instead of an error page."""
    return {"error": "Send a POST request with key and action (balance, services, add, status, cancel)"}

# ---- Admin API ----
def iso(d):
    """SQLite returns naive datetimes; they are UTC, so label them before sending."""
    if d is None: return None
    return (d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d).isoformat()

def out(o: Order):
    return {"id": o.id, "service_id": o.service_id, "link": o.link, "quantity": o.quantity,
            "start_count": o.start_count, "delivered": o.delivered, "remains": o.remains, "status": o.status,
            "reason": o.reason, "created_at": iso(o.created_at), "last_callback_at": iso(o.last_callback_at), "last_polled_at": iso(o.last_polled_at), "source": o.source or "manual"}

@app.get("/admin/catalog", dependencies=[Depends(admin)])
def catalog():
    with SessionLocal() as s: lim = {i: get_limits(s, i) for i in SERVICES}
    return [{**n, "services": [{"id": i, "name": v["name"], "min_quantity": lim[i][0], "max_quantity": lim[i][1]}
                               for i, v in SERVICES.items() if v["network"] == n["key"]]} for n in NETWORKS]

@app.get("/admin/me")
def me(role: str = Depends(admin)): return {"role": role}

@app.get("/admin/overview", dependencies=[Depends(admin)])
def overview():
    with SessionLocal() as s:
        rows = s.execute(select(Order.service_id, Order.status, func.count(),
                                func.coalesce(func.sum(Order.delivered), 0), func.coalesce(func.sum(Order.quantity), 0))
                         .group_by(Order.service_id, Order.status)).all()
    svc = {}
    for sid, st, c, d, q in rows:
        e = svc.setdefault(sid, {"statuses": {}, "delivered": 0, "ordered": 0})
        e["statuses"][st] = c; e["delivered"] += d; e["ordered"] += q
    return {"services": svc}

@app.get("/admin/orders", dependencies=[Depends(admin)])
def list_orders(service_id: str | None = None, status: str | None = None, limit: int = 200):
    with SessionLocal() as s:
        q = select(Order).order_by(Order.id.desc()).limit(min(limit, 500))
        if service_id: q = q.where(Order.service_id == service_id)
        if status: q = q.where(Order.status == status)
        return [out(o) for o in s.scalars(q)]

@app.post("/admin/delete_order/{order_id}/terminate", dependencies=[Depends(admin)])
def terminate(order_id: int): return out(stop_order(order_id))

@app.post("/admin/create_order", dependencies=[Depends(admin)])
def admin_create(service_id: str = Form(...), link: str = Form(""), quantity: str = Form("")):
    """Empty link, empty/negative/non-numeric quantity are refused (no order). A quantity outside min/max, or an already-active link, is refused (no order). Otherwise the order starts Pending; the checker then moves it to In progress, or Canceled if the link is invalid."""
    if service_id not in SERVICES: raise HTTPException(400, "Unknown service ID")
    if not link.strip(): raise HTTPException(400, "Link is required")
    if not quantity.strip(): raise HTTPException(400, "Quantity is required")
    qs = quantity.strip()
    if re.fullmatch(r"-\d+", qs): raise HTTPException(400, "Quantity cannot be negative")
    if not re.fullmatch(r"[0-9]+", qs): raise HTTPException(400, "Quantity must be a whole number (digits only, no letters or symbols)")
    q = int(qs)
    if q > DB_INT_MAX: raise HTTPException(400, "Quantity is too large")
    try: return out(create_order(link, q, service_id, source="manual"))  # created from this dashboard
    except OrderRefused as e: raise HTTPException(e.status, str(e))


# ---- Configuration (superadmin only). Saving limits also needs the secret key. ----
def _check_service(service_id):
    if service_id not in SERVICES: raise HTTPException(404, "Unknown service ID")

@app.get("/admin/config/{service_id}", dependencies=[Depends(superadmin)])
def get_config(service_id: str):
    _check_service(service_id)
    with SessionLocal() as s:
        lo, hi = get_limits(s, service_id); has = s.get(Setting, "config_secret") is not None; rate = get_rate(s, service_id)
        en = s.get(Setting, f"enabled:{service_id}"); enabled = bool(en and en.value == "1")
        offered = is_ready(s, service_id); limits_saved = s.get(ServiceConfig, service_id) is not None
    missing = [] if limits_saved else ["min/max"]
    return {"service_id": service_id, "min_quantity": lo, "max_quantity": hi, "rate": f"{rate:.4f}", "secret_set": has,
            "enabled": enabled, "offered": offered, "missing": missing}

@app.post("/admin/config/{service_id}", dependencies=[Depends(superadmin)])
def save_config(service_id: str, min_quantity: str = Form(""), max_quantity: str = Form(""), rate: str = Form(""), enabled: str = Form(""), secret: str = Form("")):
    _check_service(service_id)
    if not (re.fullmatch(r"[0-9]+", min_quantity.strip()) and re.fullmatch(r"[0-9]+", max_quantity.strip())):
        raise HTTPException(400, "Minimum and maximum must be whole numbers (digits only)")
    lo, hi = int(min_quantity), int(max_quantity)
    if lo < 1: raise HTTPException(400, "Minimum must be at least 1")
    if hi < lo: raise HTTPException(400, "Maximum cannot be less than the minimum")
    if hi > DB_INT_MAX: raise HTTPException(400, f"Maximum cannot exceed {DB_INT_MAX:,}")
    if rate.strip() and not re.fullmatch(r"[0-9]+(\.[0-9]{1,4})?", rate.strip()):
        raise HTTPException(400, "Rate must be a number like 0.50 (up to 4 decimals)")
    with SessionLocal() as s:
        st = s.get(Setting, "config_secret")
        if not st: raise HTTPException(409, "Set a secret key first")
        if not verify_secret(secret, st.value): raise HTTPException(403, "Wrong secret key")
        c = s.get(ServiceConfig, service_id) or ServiceConfig(service_id=service_id)
        c.min_quantity, c.max_quantity = lo, hi; s.add(c)
        if rate.strip():
            rs = s.get(Setting, f"rate:{service_id}")
            if rs: rs.value = rate.strip()
            else: s.add(Setting(key=f"rate:{service_id}", value=rate.strip()))
        if enabled in ("0", "1"):
            fl = s.get(Setting, f"enabled:{service_id}")
            if fl: fl.value = enabled
            else: s.add(Setting(key=f"enabled:{service_id}", value=enabled))
        s.commit()
    return {"service_id": service_id, "min_quantity": lo, "max_quantity": hi}

@app.post("/admin/secret", dependencies=[Depends(superadmin)])
def set_secret(new_secret: str = Form("")):
    """Set or reset the configuration secret key (a superadmin can reset it if it is lost)."""
    if len(new_secret) < 6: raise HTTPException(400, "Secret key must be at least 6 characters")
    with SessionLocal() as s:
        st = s.get(Setting, "config_secret")
        if st: st.value = hash_secret(new_secret)
        else: s.add(Setting(key="config_secret", value=hash_secret(new_secret)))
        s.commit()
    return {"secret_set": True}


# ---- Excel export (same filters as the track page; includes every matching order, not just the ones on screen) ----
IST = timezone(timedelta(hours=5, minutes=30))  # IST has no daylight saving, so a fixed offset is exact

def ist_day_start(s: str):
    """'2026-11-14' (an IST calendar day) -> the UTC moment that day starts."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s or ""): raise HTTPException(400, "Dates must look like 2026-11-14")
    try: return datetime(*map(int, s.split("-")), tzinfo=IST).astimezone(timezone.utc)
    except ValueError: raise HTTPException(400, "Invalid date")

def to_ist(d):
    if d is None: return None
    return (d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d).astimezone(IST).replace(tzinfo=None)

def _export(service_id, status, source, date_from, date_to, q):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter
    qry = select(Order).order_by(Order.id.desc())
    if service_id: qry = qry.where(Order.service_id == service_id)
    if status: qry = qry.where(Order.status == status)
    if source: qry = qry.where(Order.source == source)
    if date_from: qry = qry.where(Order.created_at >= ist_day_start(date_from))
    if date_to: qry = qry.where(Order.created_at < ist_day_start(date_to) + timedelta(days=1))
    # Search matches order IDs only, several at once ("17, 16 #15"). Anything that is not a number matches nothing.
    terms = [t for t in (x.lstrip("#") for x in re.split(r"[\s,;]+", q or "")) if t][:200]
    if terms: qry = qry.where(Order.id.in_([int(t) for t in terms if t.isdigit() and len(t) < 10]))
    with SessionLocal() as s: rows = s.scalars(qry).all()
    if not rows: raise HTTPException(404, "No orders match these filters")

    names = {n["key"]: n["name"] for n in NETWORKS}
    svc = lambda i: f"{names[SERVICES[i]['network']]} {SERVICES[i]['name']}" if i in SERVICES else i
    heads = ["Order ID", "Service ID", "Service", "Link", "Status", "Reason", "Quantity", "Start count", "Delivered", "Remains", "Source", "Created (IST)", "Panel last checked (IST)"]
    wb = Workbook(); ws = wb.active; ws.title = "Orders"; ws.append(heads)
    for o in rows:
        ws.append([o.id, o.service_id, svc(o.service_id), o.link, o.status.replace("_", " ").title(), o.reason or "", o.quantity,
                   o.start_count, o.delivered, o.remains, "API" if o.source == "api" else "Manual", to_ist(o.created_at), to_ist(o.last_polled_at)])
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="3B4CCA"); c.alignment = Alignment(horizontal="center")
    for r in ws.iter_rows(min_row=2, min_col=12, max_col=13):
        for c in r: c.number_format = "dd/mm/yy hh:mm:ss AM/PM"
    for i, w in enumerate([10, 11, 24, 42, 13, 34, 10, 12, 11, 10, 9, 22, 24], 1): ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"; ws.auto_filter.ref = ws.dimensions
    buf = BytesIO(); wb.save(buf)
    name = f"orders_{service_id or 'all'}_{datetime.now(IST):%Y%m%d_%H%M}.xlsx"
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/admin/orders/export", dependencies=[Depends(admin)])
def export_orders(service_id: str | None = None, status: str | None = None, source: str | None = None,
                  date_from: str | None = None, date_to: str | None = None, q: str | None = None):
    """Excel file of the orders matching the filters. Any failure is reported in plain words (and logged) instead of a bare 500."""
    try: return _export(service_id, status, source, date_from, date_to, q)
    except HTTPException: raise
    except ImportError:
        raise HTTPException(503, f"Excel export needs the openpyxl package, and it is missing from the Python running this backend ({sys.executable}). "
                                 f"Install it with:  \"{sys.executable}\" -m pip install openpyxl   then restart the backend.")
    except Exception as e:
        logging.getLogger("export").exception("export failed")
        raise HTTPException(500, f"Export failed: {type(e).__name__}: {e}")