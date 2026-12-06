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
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "change-me-too")            # role: admin
SUPERADMIN_TOKEN = os.getenv("SUPERADMIN_TOKEN", "change-me-super")  # role: superadmin
PANEL_CURRENCY = os.getenv("PANEL_CURRENCY", "USD")        # currency shown to PerfectPanel
PROVIDER_BALANCE = os.getenv("PROVIDER_BALANCE", "999999")  # placeholder balance reported to the panel
CALLBACK_URL = os.getenv("PANEL_CALLBACK_URL", "")
CALLBACK_KEY = os.getenv("PANEL_CALLBACK_KEY", "")
CALLBACK_INTERVAL = int(os.getenv("CALLBACK_INTERVAL", "30"))