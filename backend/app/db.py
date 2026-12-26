from datetime import datetime, timezone
from sqlalchemy import create_engine, inspect, text, String, Integer, DateTime, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from .config import DATABASE_URL

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(engine, expire_on_commit=False)

def now(): return datetime.now(timezone.utc)

# Order lifecycle: pending -> in_progress -> completed | partial | canceled | error
class Base(DeclarativeBase): pass

class Order(Base):
    __tablename__ = "orders"
    id: Mapped[int] = mapped_column(primary_key=True)          # your service's order id
    panel_ref: Mapped[str | None] = mapped_column(String(64))  # optional panel-side reference
    service_id: Mapped[str] = mapped_column(String(8), index=True)  # e.g. "0001" = Instagram Followers
    link: Mapped[str] = mapped_column(Text)
    quantity: Mapped[int] = mapped_column(Integer)
    start_count: Mapped[int | None] = mapped_column(Integer)
    delivered: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
    last_callback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_polled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # last time the panel asked for this order's status
    source: Mapped[str] = mapped_column(String(8), default="manual")  # "manual" = created in this dashboard, "api" = came from PerfectPanel
    start_count_sent: Mapped[bool] = mapped_column(default=False)  # start count already given to the panel
    final_sent: Mapped[bool] = mapped_column(default=False)  # terminal status delivered to panel

    @property
    def remains(self): return max(self.quantity - self.delivered, 0)

class ServiceConfig(Base):
    """Per-service settings. No row = defaults. Keyed by service ID (e.g. "0001")."""
    __tablename__ = "service_configs"
    service_id: Mapped[str] = mapped_column(String(8), primary_key=True)
    min_quantity: Mapped[int] = mapped_column(Integer, default=1)
    max_quantity: Mapped[int] = mapped_column(Integer, default=100000)

class Setting(Base):
    """Simple key/value store. "config_secret" holds the HASH of the configuration secret key."""
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(12))                       # "superadmin" | "admin"
    is_active: Mapped[bool] = mapped_column(default=True)
    email_verified: Mapped[bool] = mapped_column(default=False)         # becomes true after the first successful email code
    must_change_password: Mapped[bool] = mapped_column(default=False)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

class Challenge(Base):
    """A pending email code for one sign-in attempt. The id and the code are stored only as hashes."""
    __tablename__ = "auth_challenges"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    sends: Mapped[int] = mapped_column(Integer, default=1)

class UserSession(Base):
    """A signed-in browser. Only the hash of the session token is stored, so the table cannot be used to sign in."""
    __tablename__ = "auth_sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

DEFAULT_MIN, DEFAULT_MAX = 1, 100_000  # used until a superadmin saves limits for a service

def get_limits(s, service_id: str):
    c = s.get(ServiceConfig, service_id)
    return (c.min_quantity, c.max_quantity) if c else (DEFAULT_MIN, DEFAULT_MAX)

# Columns added after a table was first created: (table, column, SQLite type, Postgres type).
# create_all() never alters existing tables, so these are added on startup when missing. Existing rows are kept.
# An optional 5th item is a SQL statement that fills the new column for rows that already exist.
NEW_COLUMNS = [
    ("orders", "last_polled_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
    # Old orders have no recorded source. Best guess: the panel has polled it -> API, otherwise Manual.
    ("orders", "source", "VARCHAR(8)", "VARCHAR(8)",
     "UPDATE orders SET source = CASE WHEN last_polled_at IS NOT NULL THEN 'api' ELSE 'manual' END"),
]

def add_missing_columns():
    insp = inspect(engine)
    for table, column, sqlite_type, pg_type, *backfill in NEW_COLUMNS:
        if column in {c["name"] for c in insp.get_columns(table)}: continue
        col_type = pg_type if engine.dialect.name == "postgresql" else sqlite_type
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}"))
            for sql in backfill: conn.execute(text(sql))

def init_db():
    Base.metadata.create_all(engine)
    add_missing_columns()