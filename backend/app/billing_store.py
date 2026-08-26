"""Subscription entitlements for VoltAegis billing.

Evidence classification
-----------------------
- Table + upsert/read: Partially Verified (SQLAlchemy DDL + row contracts).
- Stripe object mapping: Partially Verified against Stripe Billing event names.
- Live Stripe network / production charges: Missing until sk_live_ is provisioned.
"""
from __future__ import annotations

import threading
import time
from typing import Any

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

_lock = threading.Lock()
_engine: Engine | None = None
_is_pg = False

ACTIVE_STATUSES = frozenset({"active", "trialing"})


def init_billing(database_url: str) -> None:
    global _engine, _is_pg
    url = (database_url or "").strip()
    if not url:
        return
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    elif "postgresql" in url or url.startswith("postgres"):
        connect_args["sslmode"] = "require"
        connect_args["prepare_threshold"] = None
    with _lock:
        _engine = create_engine(url, pool_pre_ping=True, future=True, connect_args=connect_args)
        _is_pg = _engine.dialect.name == "postgresql"
        prefix = "project_nano_sandbox." if _is_pg else ""
        with _engine.begin() as conn:
            if _is_pg:
                conn.execute(text("CREATE SCHEMA IF NOT EXISTS project_nano_sandbox"))
            conn.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS {prefix}subscriptions (
                      user_id TEXT PRIMARY KEY,
                      email TEXT,
                      stripe_customer_id TEXT,
                      stripe_subscription_id TEXT,
                      status TEXT NOT NULL DEFAULT 'free',
                      price_id TEXT,
                      current_period_end DOUBLE PRECISION,
                      updated_at DOUBLE PRECISION NOT NULL
                    )
                    """
                )
            )


def _prefix() -> str:
    return "project_nano_sandbox." if _is_pg else ""


def _require() -> Engine:
    if _engine is None:
        raise RuntimeError("billing_store not initialized")
    return _engine


def tier_for(status: str | None) -> str:
    s = (status or "free").lower()
    if s == "trialing":
        return "trial"
    if s == "active":
        return "pro"
    return "free"


def engines_unlocked(status: str | None, billing_configured: bool) -> bool:
    """On-device NHSE is always free. Remote engines unlock on trial/pro,
    or whenever Stripe is not configured (zero-cost local/native testing)."""
    if not billing_configured:
        return True
    return tier_for(status) in {"trial", "pro"}


def get_subscription(user_id: str) -> dict[str, Any]:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(
                f"""
                SELECT user_id, email, stripe_customer_id, stripe_subscription_id,
                       status, price_id, current_period_end, updated_at
                FROM {_prefix()}subscriptions WHERE user_id = :id
                """
            ),
            {"id": user_id},
        ).mappings().first()
    if not row:
        return {
            "user_id": user_id,
            "email": None,
            "stripe_customer_id": None,
            "stripe_subscription_id": None,
            "status": "free",
            "price_id": None,
            "current_period_end": None,
            "updated_at": None,
            "tier": "free",
        }
    out = dict(row)
    out["tier"] = tier_for(out.get("status"))
    return out


def upsert_subscription(
    user_id: str,
    *,
    email: str | None = None,
    stripe_customer_id: str | None = None,
    stripe_subscription_id: str | None = None,
    status: str = "free",
    price_id: str | None = None,
    current_period_end: float | None = None,
) -> dict[str, Any]:
    existing = get_subscription(user_id)
    row = {
        "user_id": user_id,
        "email": email if email is not None else existing.get("email"),
        "stripe_customer_id": stripe_customer_id
        if stripe_customer_id is not None
        else existing.get("stripe_customer_id"),
        "stripe_subscription_id": stripe_subscription_id
        if stripe_subscription_id is not None
        else existing.get("stripe_subscription_id"),
        "status": status or existing.get("status") or "free",
        "price_id": price_id if price_id is not None else existing.get("price_id"),
        "current_period_end": current_period_end
        if current_period_end is not None
        else existing.get("current_period_end"),
        "updated_at": time.time(),
    }
    eng = _require()
    p = _prefix()
    with eng.begin() as conn:
        conn.execute(
            text(
                f"""
                INSERT INTO {p}subscriptions
                  (user_id, email, stripe_customer_id, stripe_subscription_id,
                   status, price_id, current_period_end, updated_at)
                VALUES
                  (:user_id, :email, :stripe_customer_id, :stripe_subscription_id,
                   :status, :price_id, :current_period_end, :updated_at)
                ON CONFLICT (user_id) DO UPDATE SET
                  email = excluded.email,
                  stripe_customer_id = excluded.stripe_customer_id,
                  stripe_subscription_id = excluded.stripe_subscription_id,
                  status = excluded.status,
                  price_id = excluded.price_id,
                  current_period_end = excluded.current_period_end,
                  updated_at = excluded.updated_at
                """
            ),
            row,
        )
    return get_subscription(user_id)


def get_by_customer(stripe_customer_id: str) -> dict[str, Any] | None:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(
                f"""
                SELECT user_id FROM {_prefix()}subscriptions
                WHERE stripe_customer_id = :c LIMIT 1
                """
            ),
            {"c": stripe_customer_id},
        ).first()
    if not row:
        return None
    return get_subscription(str(row[0]))


def get_by_subscription_id(stripe_subscription_id: str) -> dict[str, Any] | None:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(
                f"""
                SELECT user_id FROM {_prefix()}subscriptions
                WHERE stripe_subscription_id = :s LIMIT 1
                """
            ),
            {"s": stripe_subscription_id},
        ).first()
    if not row:
        return None
    return get_subscription(str(row[0]))
