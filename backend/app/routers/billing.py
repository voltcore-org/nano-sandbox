"""VoltAegis Stripe billing surface.

Evidence classification
-----------------------
- Checkout session + Customer Portal + webhook signature verify: Partially Verified
  (Stripe official API contracts; live charges Missing until sk_live_).
- Entitlement mapping: Partially Verified (status → free/trial/pro).
- Stripe Test mode is zero-cost; no live money moves without live keys.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, HttpUrl

from app.config import Settings, get_settings
from app.routers.auth import current_user
from app import billing_store as store

router = APIRouter(prefix="/billing", tags=["billing"])


def _billing_configured(settings: Settings | None = None) -> bool:
    s = settings or get_settings()
    return bool((s.stripe_secret_key or "").strip() and (s.stripe_price_id or "").strip())


def _stripe_mod(settings: Settings):
    key = (settings.stripe_secret_key or "").strip()
    if not key:
        raise HTTPException(status_code=503, detail="stripe_not_configured")
    try:
        import stripe  # type: ignore[import-untyped]
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="stripe_sdk_missing") from exc
    stripe.api_key = key
    return stripe


class CheckoutIn(BaseModel):
    success_url: str = Field(..., min_length=8, max_length=2048)
    cancel_url: str = Field(..., min_length=8, max_length=2048)


def _safe_url(value: str) -> str:
    parsed = str(HttpUrl(value))
    if not parsed.startswith(("https://", "http://localhost", "http://127.0.0.1")):
        raise HTTPException(status_code=400, detail="url_must_be_https_or_localhost")
    return value


@router.get("/config")
def billing_config(settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    return {
        "configured": _billing_configured(settings),
        "publishable_key": (settings.stripe_publishable_key or "").strip(),
        "trial_days": int(settings.stripe_trial_days),
        "price_id_set": bool((settings.stripe_price_id or "").strip()),
        "test_mode": (settings.stripe_secret_key or "").startswith("sk_test_"),
    }


@router.get("/entitlement")
def entitlement(
    user: dict[str, Any] = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    configured = _billing_configured(settings)
    try:
        sub = store.get_subscription(user["id"])
    except RuntimeError:
        sub = {"status": "free", "tier": "free", "current_period_end": None}
    status = str(sub.get("status") or "free")
    return {
        "user_id": user["id"],
        "email": user.get("email"),
        "status": status,
        "tier": store.tier_for(status),
        "current_period_end": sub.get("current_period_end"),
        "engines_unlocked": store.engines_unlocked(status, configured),
        "billing_configured": configured,
        "on_device_always_free": True,
    }


@router.post("/checkout")
def create_checkout(
    body: CheckoutIn,
    user: dict[str, Any] = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not _billing_configured(settings):
        raise HTTPException(status_code=503, detail="stripe_not_configured")
    stripe = _stripe_mod(settings)
    success_url = _safe_url(body.success_url)
    cancel_url = _safe_url(body.cancel_url)
    trial_days = int(settings.stripe_trial_days) if settings.stripe_trial_days > 0 else None
    kwargs: dict[str, Any] = {
        "mode": "subscription",
        "line_items": [{"price": settings.stripe_price_id, "quantity": 1}],
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": user["id"],
        "customer_email": user.get("email"),
        "metadata": {"user_id": user["id"], "email": user.get("email") or ""},
        "allow_promotion_codes": True,
    }
    if trial_days:
        kwargs["subscription_data"] = {
            "trial_period_days": trial_days,
            "metadata": {"user_id": user["id"]},
        }
    session = stripe.checkout.Session.create(**kwargs)
    try:
        store.upsert_subscription(user["id"], email=user.get("email"), status="free")
    except RuntimeError:
        pass
    return {"id": session.id, "url": session.url}


@router.post("/portal")
def customer_portal(
    body: CheckoutIn,
    user: dict[str, Any] = Depends(current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not _billing_configured(settings):
        raise HTTPException(status_code=503, detail="stripe_not_configured")
    stripe = _stripe_mod(settings)
    try:
        sub = store.get_subscription(user["id"])
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail="billing_store_unavailable") from exc
    customer = sub.get("stripe_customer_id")
    if not customer:
        raise HTTPException(status_code=400, detail="no_stripe_customer")
    session = stripe.billing_portal.Session.create(
        customer=customer,
        return_url=_safe_url(body.success_url),
    )
    return {"url": session.url}


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    secret = (settings.stripe_webhook_secret or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="webhook_secret_missing")
    if not stripe_signature:
        raise HTTPException(status_code=400, detail="missing_stripe_signature")
    payload = await request.body()
    stripe = _stripe_mod(settings)
    try:
        event = stripe.Webhook.construct_event(payload, stripe_signature, secret)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"invalid_signature: {exc}") from exc

    etype = event["type"]
    data = event["data"]["object"]
    handled = _apply_event(etype, data)
    return {"received": True, "type": etype, "handled": handled}


def _period_end(obj: dict[str, Any]) -> float | None:
    raw = obj.get("current_period_end")
    if raw is None:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def _apply_event(etype: str, obj: dict[str, Any]) -> bool:
    user_id = None
    metadata = obj.get("metadata") or {}
    if isinstance(metadata, dict):
        user_id = metadata.get("user_id")
    customer = obj.get("customer")
    sub_id = obj.get("id") if etype.startswith("customer.subscription.") else obj.get("subscription")
    status = obj.get("status") or "free"
    price_id = None
    items = (obj.get("items") or {}).get("data") if isinstance(obj.get("items"), dict) else None
    if items:
        price = (items[0] or {}).get("price") or {}
        price_id = price.get("id") if isinstance(price, dict) else None

    if etype == "checkout.session.completed":
        user_id = user_id or obj.get("client_reference_id")
        customer = obj.get("customer")
        sub_id = obj.get("subscription")
        status = "trialing" if obj.get("mode") == "subscription" else status
        email = None
        details = obj.get("customer_details") or {}
        if isinstance(details, dict):
            email = details.get("email")
        if not user_id:
            return False
        store.upsert_subscription(
            str(user_id),
            email=email,
            stripe_customer_id=str(customer) if customer else None,
            stripe_subscription_id=str(sub_id) if sub_id else None,
            status=str(status),
        )
        return True

    if etype in {
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
        "customer.subscription.trial_will_end",
    }:
        if etype == "customer.subscription.deleted":
            status = "canceled"
        if not user_id and customer:
            found = store.get_by_customer(str(customer))
            user_id = found["user_id"] if found else None
        if not user_id and sub_id:
            found = store.get_by_subscription_id(str(sub_id))
            user_id = found["user_id"] if found else None
        if not user_id:
            return False
        store.upsert_subscription(
            str(user_id),
            stripe_customer_id=str(customer) if customer else None,
            stripe_subscription_id=str(sub_id) if sub_id else None,
            status=str(status),
            price_id=price_id,
            current_period_end=_period_end(obj),
        )
        return True
    return False
