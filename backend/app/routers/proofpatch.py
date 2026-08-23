"""POST /proofpatch/verify — isolated branch test. Does not load engine modules."""
from __future__ import annotations

from typing import Any

import hmac

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.proofpatch import verify
from app.causalrail_ingest import notify_proofpatch_failure
from app.incidentdojo.hooks import notify_from_proofpatch

router = APIRouter(prefix="/proofpatch", tags=["proofpatch"])


class VerifyIn(BaseModel):
    repo: str = "dominiccalandro1991-byte/nano-sandbox"
    base: str = "main"
    patch: str | None = Field(default=None, max_length=200_000)
    error_stack: str | None = Field(default=None, max_length=200_000)


def _require_admin(token: str | None) -> None:
    """Verify runs attacker-supplied diffs and a test suite, so it needs a secret."""
    expect = (get_settings().proofpatch_admin_token or "").strip()
    if not expect:
        raise HTTPException(status_code=503, detail="proofpatch_admin_token_not_configured")
    got = (token or "").strip()
    if not got or not hmac.compare_digest(got, expect):
        raise HTTPException(status_code=401, detail="proofpatch_forbidden")


@router.post("/verify")
def proofpatch_verify(
    body: VerifyIn,
    x_proofpatch_token: str | None = Header(default=None, alias="X-ProofPatch-Token"),
) -> dict[str, Any]:
    _require_admin(x_proofpatch_token)
    settings = get_settings()
    allowed = tuple(
        r.strip()
        for r in (getattr(settings, "proofpatch_allowed_repos", "") or "dominiccalandro1991-byte/nano-sandbox").split(",")
        if r.strip()
    )
    result = verify(
        repo=body.repo,
        base=body.base or "main",
        patch=body.patch,
        enabled=bool(getattr(settings, "proofpatch_enabled", True)),
        allowed_repos=allowed,
        timeout=float(getattr(settings, "proofpatch_timeout_seconds", 90.0)),
    )
    if not result.get("ok"):
        notify_proofpatch_failure(
            repo=body.repo,
            result=result,
            ingest_url=getattr(settings, "causalrail_ingest_url", None),
        )
    notify_from_proofpatch(
        result=result,
        patch=body.patch,
        error_stack=body.error_stack or "",
    )
    status = int(result.pop("status", 200))
    if status >= 400:
        raise HTTPException(status_code=status, detail=result)
    return result


@router.get("/health")
def proofpatch_health() -> dict[str, Any]:
    settings = get_settings()
    return {
        "ok": True,
        "enabled": bool(getattr(settings, "proofpatch_enabled", True)),
        "authenticated": bool((settings.proofpatch_admin_token or "").strip()),
        "endpoint": "POST /proofpatch/verify",
    }
