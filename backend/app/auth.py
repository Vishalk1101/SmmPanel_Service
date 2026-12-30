"""Accounts, email codes (MFA) and sessions.

Sign-in = password -> 6-digit code emailed to the user -> session token.
Only hashes are stored: passwords (scrypt), codes, challenge ids and session tokens."""
import hmac, logging, re, secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, func, delete
from .config import SETUP_CODE, SESSION_HOURS, MFA_ENABLED
from .db import SessionLocal, User, Challenge, UserSession, now
from .emailer import send_email
from .security import hash_password, verify_password, DUMMY_HASH, sha256, new_token

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/auth", tags=["auth"])
CODE_MINUTES, MAX_CODE_TRIES, MAX_SENDS, RESEND_WAIT = 10, 5, 3, 30
LOCK_AFTER, LOCK_MINUTES = 5, 15
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")

def aware(d): return None if d is None else (d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d)
def norm_email(e: str) -> str:
    e = e.strip().lower()
    if len(e) > 254 or not EMAIL_RE.match(e): raise HTTPException(400, "Enter a valid email address")
    return e
def check_password(pw: str, email: str = ""):
    if len(pw) < 10 or not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw):
        raise HTTPException(400, "Password must be at least 10 characters and include letters and numbers")
    if email and pw.lower() == email.lower(): raise HTTPException(400, "Password cannot be your email address")
def make_password() -> str:
    while True:
        p = secrets.token_urlsafe(12)
        if re.search(r"[A-Za-z]", p) and re.search(r"\d", p): return p
def mask(e: str) -> str: name, _, dom = e.partition("@"); return f"{name[:1]}***@{dom}"
def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "role": u.role, "is_active": u.is_active, "email_verified": u.email_verified,
            "must_change": u.must_change_password, "last_login_at": aware(u.last_login_at).isoformat() if u.last_login_at else None}

class LoginIn(BaseModel):
    email: str = Field(max_length=254); password: str = Field(max_length=128); portal: str = "admin"
class VerifyIn(BaseModel):
    challenge: str = Field(max_length=100); code: str = Field(max_length=12)
class ResendIn(BaseModel):
    challenge: str = Field(max_length=100)
class SetupIn(BaseModel):
    email: str = Field(max_length=254); password: str = Field(max_length=128); setup_code: str = Field(max_length=200)
class ChangePwIn(BaseModel):
    current_password: str = Field(max_length=128); new_password: str = Field(max_length=128)
class NewAdminIn(BaseModel):
    email: str = Field(max_length=254)
class ActiveIn(BaseModel):
    active: bool
class RoleIn(BaseModel):
    role: str

# ---------- who is calling (used by every protected route) ----------
def current_user(authorization: str = Header("")) -> dict:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip(): raise HTTPException(401, "Not signed in")
    with SessionLocal() as s:
        sess = s.get(UserSession, sha256(token.strip()))
        if not sess or aware(sess.expires_at) < now(): raise HTTPException(401, "Session expired. Please sign in again.")
        u = s.get(User, sess.user_id)
        if not u or not u.is_active: raise HTTPException(401, "Session expired. Please sign in again.")
        return {"id": u.id, "email": u.email, "role": u.role, "must_change": u.must_change_password}

def require_super(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "superadmin" or user["must_change"]: raise HTTPException(403, "Superadmin access required")
    return user

# ---------- first-time setup ----------
@router.get("/status")
def status():
    with SessionLocal() as s:
        done = s.scalar(select(func.count()).select_from(User).where(User.role == "superadmin", User.email_verified == True)) > 0  # noqa: E712
    return {"needs_setup": not done, "setup_code_set": bool(SETUP_CODE), "mfa_enabled": MFA_ENABLED}

@router.post("/setup")
def setup(body: SetupIn):
    """Creates the first superadmin. Refused once a superadmin has verified their email. Needs the SETUP_CODE from the server settings."""
    if not SETUP_CODE: raise HTTPException(503, "SETUP_CODE is not set on the server")
    if not hmac.compare_digest(body.setup_code.encode(), SETUP_CODE.encode()): raise HTTPException(403, "Wrong setup code")
    email = norm_email(body.email); check_password(body.password, email)
    with SessionLocal() as s:
        if s.scalar(select(func.count()).select_from(User).where(User.role == "superadmin", User.email_verified == True)) > 0:  # noqa: E712
            raise HTTPException(409, "A superadmin account already exists")
        s.execute(delete(User).where(User.role == "superadmin", User.email_verified == False))  # drop an earlier attempt (e.g. a mistyped email)  # noqa: E712
        if s.scalar(select(User).where(User.email == email)): raise HTTPException(409, "That email is already in use")
        # without email codes there is no way to confirm the address, so the account counts as ready straight away
        s.add(User(email=email, password_hash=hash_password(body.password), role="superadmin", email_verified=not MFA_ENABLED)); s.commit()
    return {"ok": True}

# ---------- sign in: password (then an emailed code, only when MFA_ENABLED) ----------
def _open_session(s, u: User) -> dict:
    """Signs the user in: stamps the login time and creates a session. The caller commits."""
    u.last_login_at = now(); token = new_token()
    s.add(UserSession(id=sha256(token), user_id=u.id, expires_at=now() + timedelta(hours=SESSION_HOURS)))
    s.execute(delete(UserSession).where(UserSession.expires_at < now()))
    return {"token": token, "user": user_out(u)}

def _send_code(email: str, token: str, code: str):
    send_email(email, "Your Tesky sign-in code",
               f"Your sign-in code is {code}\n\nIt expires in {CODE_MINUTES} minutes. If you did not try to sign in, ignore this email and change your password.")

@router.post("/login")
def login(body: LoginIn):
    email = body.email.strip().lower(); allowed = {"superadmin"} if body.portal == "superadmin" else {"admin", "superadmin"}   # hierarchy: a superadmin may use the admin page, an admin may not use the superadmin page
    with SessionLocal() as s:
        u = s.scalar(select(User).where(User.email == email))
        if u and u.locked_until and aware(u.locked_until) > now(): raise HTTPException(429, "Too many failed attempts. Try again in a few minutes.")
        ok = verify_password(body.password, u.password_hash if u else DUMMY_HASH)
        if not (u and ok and u.is_active and u.role in allowed):
            if u and not ok:
                u.failed_logins += 1
                if u.failed_logins >= LOCK_AFTER: u.locked_until, u.failed_logins = now() + timedelta(minutes=LOCK_MINUTES), 0
                s.commit()
            raise HTTPException(401, "Invalid email or password")   # same message for every reason
        u.failed_logins = 0
        if not MFA_ENABLED:
            out = _open_session(s, u); s.commit()
            return {"mfa_required": False, **out}
        code, token = f"{secrets.randbelow(10**6):06d}", new_token()
        s.execute(delete(Challenge).where(Challenge.user_id == u.id))
        s.add(Challenge(id=sha256(token), user_id=u.id, code_hash=sha256(f"{token}:{code}"), expires_at=now() + timedelta(minutes=CODE_MINUTES)))
        s.commit(); to = u.email
    try: _send_code(to, token, code)
    except Exception:
        log.exception("could not send sign-in code")
        with SessionLocal() as s: s.execute(delete(Challenge).where(Challenge.id == sha256(token))); s.commit()
        raise HTTPException(503, "Could not send the verification email. Check the email settings and try again.")
    return {"mfa_required": True, "challenge": token, "email_hint": mask(to)}

@router.post("/resend")
def resend(body: ResendIn):
    with SessionLocal() as s:
        ch = s.get(Challenge, sha256(body.challenge))
        if not ch or aware(ch.expires_at) < now(): raise HTTPException(400, "This sign-in has expired. Start again.")
        if (now() - aware(ch.last_sent_at)).total_seconds() < RESEND_WAIT: raise HTTPException(429, "Please wait a few seconds before asking for another code.")
        if ch.sends >= MAX_SENDS: raise HTTPException(429, "No more codes for this sign-in. Start again.")
        code = f"{secrets.randbelow(10**6):06d}"
        ch.code_hash, ch.sends, ch.attempts, ch.last_sent_at = sha256(f"{body.challenge}:{code}"), ch.sends + 1, 0, now()
        to = s.get(User, ch.user_id).email; s.commit()
    try: _send_code(to, body.challenge, code)
    except Exception:
        log.exception("could not resend sign-in code"); raise HTTPException(503, "Could not send the verification email. Try again.")
    return {"ok": True}

@router.post("/verify")
def verify(body: VerifyIn):
    with SessionLocal() as s:
        ch = s.get(Challenge, sha256(body.challenge))
        if not ch or aware(ch.expires_at) < now(): raise HTTPException(400, "This code has expired. Sign in again.")
        if ch.attempts >= MAX_CODE_TRIES:
            s.delete(ch); s.commit(); raise HTTPException(429, "Too many wrong codes. Sign in again.")
        ch.attempts += 1
        if not hmac.compare_digest(sha256(f"{body.challenge}:{body.code.strip()}"), ch.code_hash):
            left = MAX_CODE_TRIES - ch.attempts; s.commit()
            raise HTTPException(400, "That code is not correct." + (f" {left} tries left." if left else " Sign in again."))
        u = s.get(User, ch.user_id)
        if not u or not u.is_active: raise HTTPException(401, "Invalid email or password")
        s.delete(ch); u.email_verified = True
        out = _open_session(s, u); s.commit()
        return out

@router.get("/me")
def me(user: dict = Depends(current_user)):
    with SessionLocal() as s: return user_out(s.get(User, user["id"]))

@router.post("/logout")
def logout(authorization: str = Header("")):
    token = authorization.partition(" ")[2].strip()
    with SessionLocal() as s: s.execute(delete(UserSession).where(UserSession.id == sha256(token))); s.commit()
    return {"ok": True}

@router.post("/change-password")
def change_password(body: ChangePwIn, user: dict = Depends(current_user), authorization: str = Header("")):
    keep = sha256(authorization.partition(" ")[2].strip())
    with SessionLocal() as s:
        u = s.get(User, user["id"])
        if not verify_password(body.current_password, u.password_hash): raise HTTPException(400, "Current password is not correct")
        check_password(body.new_password, u.email)
        if verify_password(body.new_password, u.password_hash): raise HTTPException(400, "Choose a password you have not used just now")
        u.password_hash, u.must_change_password = hash_password(body.new_password), False
        s.execute(delete(UserSession).where(UserSession.user_id == u.id, UserSession.id != keep))   # other devices are signed out
        s.commit()
    return {"ok": True}

# ---------- team management (superadmin only) ----------
@router.get("/users")
def users(_: dict = Depends(require_super)):
    with SessionLocal() as s: return [user_out(u) for u in s.scalars(select(User).order_by(User.role.desc(), User.id))]

@router.post("/users")
def create_admin(body: NewAdminIn, _: dict = Depends(require_super)):
    """Creates an admin with a temporary password (shown once). The admin must change it at the first sign-in."""
    email = norm_email(body.email); temp = make_password()
    with SessionLocal() as s:
        if s.scalar(select(User).where(User.email == email)): raise HTTPException(409, "That email is already in use")
        u = User(email=email, password_hash=hash_password(temp), role="admin", must_change_password=True); s.add(u); s.commit()
        return {"user": user_out(u), "temp_password": temp}

def _target(s, uid: int, me_id: int) -> User:
    u = s.get(User, uid)
    if not u: raise HTTPException(404, "User not found")
    if u.id == me_id or u.role != "admin": raise HTTPException(400, "Only other admins can be changed here")
    return u

@router.post("/users/{uid}/reset-password")
def reset_password(uid: int, me_: dict = Depends(require_super)):
    temp = make_password()
    with SessionLocal() as s:
        u = _target(s, uid, me_["id"])
        u.password_hash, u.must_change_password, u.failed_logins, u.locked_until = hash_password(temp), True, 0, None
        s.execute(delete(UserSession).where(UserSession.user_id == u.id)); s.commit()
        return {"user": user_out(u), "temp_password": temp}

@router.post("/users/{uid}/active")
def set_active(uid: int, body: ActiveIn, me_: dict = Depends(require_super)):
    with SessionLocal() as s:
        u = _target(s, uid, me_["id"]); u.is_active = body.active
        if not body.active: s.execute(delete(UserSession).where(UserSession.user_id == u.id))
        s.commit(); return user_out(u)

@router.post("/users/{uid}/role")
def set_role(uid: int, body: RoleIn, me_: dict = Depends(require_super)):
    """Promote an admin to superadmin, or move another superadmin back to admin. You cannot change your own role, and nobody
    can change the owner (the first account), so the owner always remains a superadmin. The new role applies on the person's next request."""
    if body.role not in ("admin", "superadmin"): raise HTTPException(400, "Role must be admin or superadmin")
    with SessionLocal() as s:
        u = s.get(User, uid)
        if not u: raise HTTPException(404, "User not found")
        if u.id == me_["id"]: raise HTTPException(400, "You cannot change your own role")
        if u.id == s.scalar(select(func.min(User.id))): raise HTTPException(403, "The first superadmin (owner) account cannot be changed by others")
        if body.role == "superadmin" and not u.is_active: raise HTTPException(400, "Enable the account before making it a superadmin")
        u.role = body.role; s.commit(); return user_out(u)

@router.delete("/users/{uid}")
def delete_admin(uid: int, me_: dict = Depends(require_super)):
    """Permanently removes another admin and signs them out. Only admins can be deleted (a superadmin must be made an admin first;
    the owner and yourself are protected). To block access but keep the account, use Disable instead."""
    with SessionLocal() as s:
        u = _target(s, uid, me_["id"])
        s.execute(delete(UserSession).where(UserSession.user_id == u.id))
        s.execute(delete(Challenge).where(Challenge.user_id == u.id))
        s.delete(u); s.commit()
    return {"ok": True}