"""Runtime configuration for nano-sandbox / NASE / VoltAegis.

Supabase (project ref sujvxxrwjqsziswuazwm):
  Set NANO_SANDBOX_DATABASE_URL to a SQLAlchemy URL, e.g.:
    postgresql+psycopg://postgres.<ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres
  or direct:
    postgresql+psycopg://postgres:<PASSWORD>@db.<ref>.supabase.co:5432/postgres?sslmode=require

Evidence: host DNS Verified for sujvxxrwjqsziswuazwm.supabase.co.
Password / full URI must come from environment (never commit secrets).

Free-tier constraints (respected by design):
  Supabase Free: 50k MAU, 500 MB DB, 1 GB storage, 5 GB egress, 2 free projects, 7-day inactivity pause.
  Stripe: always start in Test mode (zero cost). Live keys only after explicit go-live.
"""
from __future__ import annotations

import os
import secrets

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Documented Supabase project host (no credentials).
SUPABASE_PROJECT_REF = "sujvxxrwjqsziswuazwm"
SUPABASE_HOST = f"{SUPABASE_PROJECT_REF}.supabase.co"


def normalize_database_url(val: str) -> str:
    """Force SQLAlchemy onto psycopg v3 (psycopg[binary]), not psycopg2."""
    val = (val or "").strip()
    if val.startswith("postgres://"):
        return "postgresql+psycopg://" + val[len("postgres://") :]
    if val.startswith("postgresql://") and "+psycopg" not in val:
        return "postgresql+psycopg://" + val[len("postgresql://") :]
    return val


def _default_database_url() -> str:
    """Prefer explicit env; else safe local SQLite for tests/dev."""
    for key in ("NANO_SANDBOX_DATABASE_URL", "DATABASE_URL"):
        raw = os.environ.get(key, "").strip()
        if raw:
            return normalize_database_url(raw)
    return "sqlite:////tmp/nano-sandbox-nase-vault.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="NANO_SANDBOX_", env_file=".env", extra="ignore")

    cors_allow_origins: str = "http://localhost:3000,http://127.0.0.1:3000,https://dominiccalandro1991-byte.github.io"
    job_timeout_seconds: float = 10.0
    job_memory_limit_bytes: int = 512 * 1024 * 1024
    max_retained_jobs: int = 500

    database_url: str = _default_database_url()
    database_read_url: str | None = None

    kms_seed: str = ""
    kms_provider: str = "software_tee"

    oidc_issuer: str | None = None
    oidc_audience: str | None = None
    oidc_jwks_url: str | None = None

    hmac_rotation_seconds: float = 3600.0
    hmac_grace_seconds: float = 300.0

    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_default_model: str = "google/gemma-4-26b-a4b-it:free"
    openrouter_http_referer: str = "https://dominiccalandro1991-byte.github.io/nano-sandbox/"
    openrouter_app_title: str = "VoltAegis"

    supabase_project_ref: str = SUPABASE_PROJECT_REF
    supabase_host: str = SUPABASE_HOST

    supabase_url: str = f"https://{SUPABASE_HOST}"
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    stripe_secret_key: str = ""
    stripe_publishable_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_id: str = ""
    stripe_trial_days: int = 14

    proofpatch_enabled: bool = False
    proofpatch_allowed_repos: str = "dominiccalandro1991-byte/nano-sandbox"
    proofpatch_timeout_seconds: float = 90.0

    causalrail_ingest_url: str = "https://causalrail-api.onrender.com/api/ingest"

    incidentdojo_enabled: bool = True
    incidentdojo_threshold: float = 0.05

    keyharbor_enabled: bool = True

    @field_validator("database_url", "database_read_url", mode="before")
    @classmethod
    def _coerce_db_url(cls, v):
        if v is None or v == "":
            return v
        return normalize_database_url(str(v))


def get_settings() -> Settings:
    return Settings()


def resolved_openrouter_key(settings: Settings | None = None) -> str:
    s = settings or get_settings()
    key = (s.openrouter_api_key or "").strip()
    if key:
        return key
    return (os.environ.get("OPENROUTER_API_KEY") or "").strip()


_EPHEMERAL_DEV_SEED: str | None = None


def is_explicit_dev_or_test_mode() -> bool:
    if os.environ.get("NANO_SANDBOX_REQUIRE_PROD_KMS") == "1":
        return False
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return True
    if os.environ.get("NANO_SANDBOX_DEV_MODE", "").strip() == "1":
        return True
    return os.environ.get("NANO_SANDBOX_ENV", "").strip().lower() in {"dev", "development", "test"}


def resolve_signing_secret(settings: Settings | None = None) -> str:
    global _EPHEMERAL_DEV_SEED
    s = settings or get_settings()
    seed = (s.kms_seed or os.environ.get("NANO_SANDBOX_KMS_SEED") or "").strip()
    if seed.startswith("nano-sandbox-dev"):
        raise RuntimeError("NANO_SANDBOX_KMS_SEED must not use a hardcoded dev placeholder")
    if seed:
        return seed
    if is_explicit_dev_or_test_mode():
        if _EPHEMERAL_DEV_SEED is None:
            _EPHEMERAL_DEV_SEED = secrets.token_hex(32)
        return _EPHEMERAL_DEV_SEED
    raise RuntimeError("NANO_SANDBOX_KMS_SEED must be configured outside explicit dev/test mode")

