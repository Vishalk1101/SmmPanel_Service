import os
from dotenv import load_dotenv
load_dotenv()  # reads backend/.env if present
def _db_url(u: str) -> str:
    """Hosts such as Render give postgres:// or postgresql://. SQLAlchemy with the psycopg driver needs postgresql+psycopg://."""
    if u.startswith("postgres://"): u = "postgresql://" + u[len("postgres://"):]
    if u.startswith("postgresql://"): u = "postgresql+psycopg://" + u[len("postgresql://"):]
    return u
DATABASE_URL = _db_url(os.getenv("DATABASE_URL", "sqlite:///./dev.db"))
# Websites allowed to call this API from a browser (your dashboard's address). Comma-separated.
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
PANEL_API_KEY = os.getenv("PANEL_API_KEY", "change-me")
# ---- accounts / sign-in ----
# One-time code needed to create the FIRST superadmin account (so nobody else can claim it on a public site).
SETUP_CODE = os.getenv("SETUP_CODE", "")
SESSION_HOURS = int(os.getenv("SESSION_HOURS", "8"))
# Email code (MFA) at sign-in. OFF by default: sign in with email + password only. Set MFA_ENABLED=true (and the EMAIL_* settings below) to turn it on.
MFA_ENABLED = os.getenv("MFA_ENABLED", "false").strip().lower() in ("1", "true", "yes", "on")
# How the 6-digit sign-in codes are emailed: "brevo" or "resend" (web APIs, work on every host), "smtp", or "console" (prints the code in the log, for local testing only).
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "console").lower()
EMAIL_FROM = os.getenv("EMAIL_FROM", "Tesky <no-reply@example.com>")
EMAIL_API_KEY = os.getenv("EMAIL_API_KEY", "")
SMTP_HOST = os.getenv("SMTP_HOST", ""); SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", ""); SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
PANEL_CURRENCY = os.getenv("PANEL_CURRENCY", "USD")        # currency shown to PerfectPanel
PROVIDER_BALANCE = os.getenv("PROVIDER_BALANCE", "999999")  # placeholder balance reported to the panel
CALLBACK_URL = os.getenv("PANEL_CALLBACK_URL", "")
CALLBACK_KEY = os.getenv("PANEL_CALLBACK_KEY", "")
CALLBACK_INTERVAL = int(os.getenv("CALLBACK_INTERVAL", "30"))