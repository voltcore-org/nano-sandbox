"""Runtime configuration for nano-sandbox / NASE.

Supabase (project ref sujvxxrwjqsziswuazwm):
  Set NANO_SANDBOX_DATABASE_URL to a SQLAlchemy URL, e.g.:
    postgresql+psycopg://postgres.<ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres
  or direct:
    postgresql+psycopg://postgres:<PASSWORD>@db.<ref>.supabase.co:5432/postgres?sslmode=require

Evidence: host DNS Verified for sujvxxrwjqsziswuazwm.supabase.co.
Password / full URI must come from environment (never commit secrets).
"""
from __future__ import annotations

import logging
import os
import secrets

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Documented Supabase project host (no credentials).
SUPABASE_PROJECT_REF = "sujvxxrwjqsziswuazwm"
SUPABASE_HOST = f"{SUPABASE_PROJECT_REF}.supabase.co"

# Origins allowed to call the API when NANO_SANDBOX_CORS_ALLOW_ORIGINS is unset.
DEFAULT_CORS_ALLOW_ORIGINS = ",".join(
    (
        "https://dominiccalandro1991-byte.github.io",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    )
)

_ephemeral_kms_seed: str | None = None


def _default_kms_seed() -> str:
    """Signing seed for JWTs, attestation HMACs and KeyHarbor tokens.

    A shared, committed default would let anyone forge session tokens, so when
    no seed is provisioned we generate a process-local random one instead. It
    does not survive a restart and is not shared between workers, which is the
    intended pressure to set NANO_SANDBOX_KMS_SEED in any real deployment.
    """
    global _ephemeral_kms_seed
    if _ephemeral_kms_seed is None:
        _ephemeral_kms_seed = secrets.token_urlsafe(48)
        logging.getLogger("nano-sandbox.config").error(
            "NANO_SANDBOX_KMS_SEED is not set; using an ephemeral per-process seed. "
            "Sessions and minted tokens will not survive a restart."
        )
    return _ephemeral_kms_seed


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

    cors_allow_origins: str = DEFAULT_CORS_ALLOW_ORIGINS
    job_timeout_seconds: float = 10.0
    job_memory_limit_bytes: int = 512 * 1024 * 1024
    max_retained_jobs: int = 500

    # Resolved at settings construction from env (see _default_database_url).
    database_url: str = _default_database_url()
    database_read_url: str | None = None

    kms_seed: str = ""
    kms_provider: str = "software_tee"

    oidc_issuer: str | None = None
    oidc_audience: str | None = None
    oidc_jwks_url: str | None = None

    hmac_rotation_seconds: float = 3600.0
    hmac_grace_seconds: float = 300.0

    # OpenRouter — NEVER commit the real key. Set NANO_SANDBOX_OPENROUTER_API_KEY
    # or OPENROUTER_API_KEY in the Render/host environment.
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_default_model: str = "google/gemma-4-26b-a4b-it:free"
    openrouter_http_referer: str = "https://dominiccalandro1991-byte.github.io/nano-sandbox/"
    openrouter_app_title: str = "Voltage Cipher Studio"

    supabase_project_ref: str = SUPABASE_PROJECT_REF
    supabase_host: str = SUPABASE_HOST

    proofpatch_enabled: bool = True
    proofpatch_allowed_repos: str = "dominiccalandro1991-byte/nano-sandbox"
    proofpatch_timeout_seconds: float = 90.0

    # HTTP ingest to CausalRail (separate product / separate DB). NEVER a postgres URI.
    # Empty string disables. Default is the live CausalRail API.
    causalrail_ingest_url: str = "https://causalrail-api.onrender.com/api/ingest"

    incidentdojo_enabled: bool = True
    incidentdojo_threshold: float = 0.05

    keyharbor_enabled: bool = True

    # Shared secret required by POST /keyharbor/tokens. Empty disables minting.
    keyharbor_mint: str = ""

    # Shared secret required by POST /proofpatch/verify (it executes a patch).
    # Empty disables the endpoint.
    proofpatch_admin_token: str = ""

    @field_validator("kms_seed", mode="after")
    @classmethod
    def _fill_kms_seed(cls, v: str) -> str:
        return v.strip() or _default_kms_seed()

    @field_validator("database_url", "database_read_url", mode="before")
    @classmethod
    def _coerce_db_url(cls, v):
        if v is None or v == "":
            return v
        return normalize_database_url(str(v))


def get_settings() -> Settings:
    return Settings()


def resolved_openrouter_key(settings: Settings | None = None) -> str:
    """Resolve API key from Settings or unprefixed OPENROUTER_API_KEY env."""
    s = settings or get_settings()
    key = (s.openrouter_api_key or "").strip()
    if key:
        return key
    return (os.environ.get("OPENROUTER_API_KEY") or "").strip()
