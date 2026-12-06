import asyncio, logging
import httpx
from sqlalchemy import select
from .config import CALLBACK_URL, CALLBACK_KEY, CALLBACK_INTERVAL
from .db import SessionLocal, Order, now, get_limits
from .providers import get_provider, LinkExpired

log = logging.getLogger("worker")
PANEL_STATUS = {"pending": "Pending", "in_progress": "In progress", "completed": "Completed",
                "partial": "Partial", "canceled": "Canceled", "error": "Canceled"}
TERMINAL = {"completed", "partial", "canceled", "error"}

def payload(o: Order) -> dict:
    d = {"order": o.id, "status": PANEL_STATUS[o.status], "remains": o.remains,
         "reason": o.reason, "key": CALLBACK_KEY}
    if o.start_count is not None and not o.start_count_sent:  # start count goes out once only
        d["start_count"] = o.start_count
    return d

def send_update(o: Order) -> bool:
    if not CALLBACK_URL: return True  # callbacks disabled in dev
    try:
        r = httpx.post(CALLBACK_URL, json=payload(o), timeout=10); r.raise_for_status()
        if o.start_count is not None: o.start_count_sent = True
        return True
    except Exception as e:
        log.warning("callback failed for order %s: %s", o.id, e); return False

def run_tick():
    """Advance every in-progress order by one step."""
    with SessionLocal() as s:
        for o in s.scalars(select(Order).where(Order.status == "in_progress").with_for_update(skip_locked=True)):
            try:
                o.delivered += get_provider(o.service_id).step(o)
                if o.remains == 0: o.status = "completed"
            except LinkExpired:
                o.status, o.reason = ("partial" if o.delivered else "canceled"), "Link expired during delivery"
            except Exception as e:
                log.exception("order %s failed", o.id); o.status, o.reason = "error", str(e)[:200]
        s.commit()

def check_tick():
    """Pending orders: check the link and quantity, fetch the start count.
    -> In progress when valid, Canceled (with the reason) when not. This is where a real link checker plugs in."""
    with SessionLocal() as s:
        for o in s.scalars(select(Order).where(Order.status == "pending")).all():
            try:
                p = get_provider(o.service_id)
                ok, why = p.validate(o.link)
                lo, hi = get_limits(s, o.service_id)
                problems = [] if ok else [why]
                if o.quantity < lo: problems.append(f"Minimum quantity is {lo:,}")
                elif o.quantity > hi: problems.append(f"Maximum quantity is {hi:,}")
                s.refresh(o)
                if o.status != "pending": continue  # terminated while it was being checked
                if problems: o.status, o.reason = "canceled", "; ".join(problems)
                else: o.start_count, o.status = p.start_count(o.link), "in_progress"
            except Exception as e:
                log.exception("check failed for order %s", o.id); o.status, o.reason = "error", f"Could not check order: {e}"[:200]
            s.commit()
            if o.status in TERMINAL and send_update(o): o.final_sent = True; s.commit()

def notify_tick():
    """Every CALLBACK_INTERVAL seconds: push live status for running orders,
    and retry any terminal status the panel has not yet received."""
    with SessionLocal() as s:
        rows = s.scalars(select(Order).where(
            (Order.status == "in_progress") | (Order.status.in_(TERMINAL) & (Order.final_sent == False)))).all()  # noqa: E712
        for o in rows:
            if send_update(o):
                if CALLBACK_URL: o.last_callback_at = now()
                if o.status in TERMINAL: o.final_sent = True
        s.commit()

async def loop(fn, every):
    while True:
        try: await asyncio.to_thread(fn)
        except Exception: log.exception("%s crashed", fn.__name__)
        await asyncio.sleep(every)

def start_workers():
    return [asyncio.create_task(loop(check_tick, 2)), asyncio.create_task(loop(run_tick, 5)), asyncio.create_task(loop(notify_tick, CALLBACK_INTERVAL))]