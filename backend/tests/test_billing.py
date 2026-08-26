from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_billing_config_unconfigured():
    res = client.get("/billing/config")
    assert res.status_code == 200
    body = res.json()
    assert "configured" in body
    assert "trial_days" in body
    assert "publishable_key" in body


def test_entitlement_requires_auth():
    res = client.get("/billing/entitlement")
    assert res.status_code == 401


def test_checkout_requires_auth():
    res = client.post(
        "/billing/checkout",
        json={"success_url": "http://localhost:3000/", "cancel_url": "http://localhost:3000/"},
    )
    assert res.status_code == 401


def test_webhook_rejects_missing_signature():
    res = client.post("/billing/webhook", content=b"{}", headers={"Content-Type": "application/json"})
    assert res.status_code in (400, 503)
