"""Regression tests for the security review fixes."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import workspace_db as ws
from app.config import Settings, get_settings
from app.main import app

client = TestClient(app)


def test_cors_default_is_not_wildcard():
    assert get_settings().cors_allow_origins.strip() != "*"


def test_kms_seed_default_is_random_not_committed():
    seed = get_settings().kms_seed
    assert seed
    assert seed != "nano-sandbox-dev-kms-seed-change-me"
    # Stable within the process so issued tokens keep verifying.
    assert seed == Settings().kms_seed


def test_proofpatch_verify_disabled_without_admin_token(monkeypatch):
    monkeypatch.delenv("NANO_SANDBOX_PROOFPATCH_ADMIN_TOKEN", raising=False)
    r = client.post("/proofpatch/verify", json={"repo": "dominiccalandro1991-byte/nano-sandbox"})
    assert r.status_code == 503
    assert r.json()["detail"] == "proofpatch_admin_token_not_configured"


def test_proofpatch_verify_rejects_wrong_admin_token(monkeypatch):
    monkeypatch.setenv("NANO_SANDBOX_PROOFPATCH_ADMIN_TOKEN", "unit-admin-token")
    r = client.post(
        "/proofpatch/verify",
        json={"repo": "dominiccalandro1991-byte/nano-sandbox"},
        headers={"X-ProofPatch-Token": "wrong"},
    )
    assert r.status_code == 401


def test_keyharbor_mint_requires_configured_secret(monkeypatch):
    monkeypatch.delenv("NANO_SANDBOX_KEYHARBOR_MINT", raising=False)
    r = client.post("/keyharbor/tokens", json={"service": "studio"}, headers={"X-KeyHarbor-Mint": "guess"})
    assert r.status_code == 503
    assert client.post("/keyharbor/tokens", json={"service": "studio"}).status_code == 401


def test_keyharbor_mint_rejects_wrong_secret(monkeypatch):
    monkeypatch.setenv("NANO_SANDBOX_KEYHARBOR_MINT", "unit-mint-secret")
    r = client.post("/keyharbor/tokens", json={"service": "studio"}, headers={"X-KeyHarbor-Mint": "nope"})
    assert r.status_code == 401
    r = client.post(
        "/keyharbor/tokens",
        json={"service": "studio"},
        headers={"X-KeyHarbor-Mint": "unit-mint-secret"},
    )
    assert r.status_code == 200
    assert r.json()["token"]


def test_keyharbor_audit_requires_token():
    assert client.get("/keyharbor/audit").status_code == 401


def test_user_api_key_is_aead_sealed_at_rest():
    plain = "sk-or-v1-user-supplied-key"
    cipher = ws._seal_api_key(plain)
    assert plain not in cipher
    assert plain.encode().hex() not in cipher
    assert ws._open_api_key(cipher) == plain
    # Same plaintext must not produce the same ciphertext (random nonce).
    assert ws._seal_api_key(plain) != cipher


def test_sealed_api_key_rejects_tampering():
    from cryptography.exceptions import InvalidTag

    cipher = ws._seal_api_key("sk-or-v1-user-supplied-key")
    tampered = cipher[:-2] + ("00" if cipher[-2:] != "00" else "11")
    with pytest.raises(InvalidTag):
        ws._open_api_key(tampered)
