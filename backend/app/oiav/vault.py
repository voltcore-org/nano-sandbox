"""OIAV vault: content-addressed IP package + Merkle root."""

from __future__ import annotations

from typing import Any

from app.common.hashing import (
    canonical_json,
    merkle_root as _merkle_root,
    sha256_hex,
)


_canonical = canonical_json


def merkle_root(leaves: list[str]) -> str:
    """Merkle root over hex leaf hashes; empty → zero hash."""
    return _merkle_root(leaves, hash_leaves=True)


def build_ip_package(payload: dict[str, Any], sealed_at: float) -> dict[str, Any]:
    """Compile habitat/IP assets into a timestamped, hashed documentation package."""
    title = str(payload.get("title", "Untitled IP Asset"))
    asset_type = str(payload.get("asset_type", "mixed"))  # app|hardware|music|business|mixed
    notes = str(payload.get("notes", ""))
    assets = payload.get("assets")
    if not isinstance(assets, list):
        assets = []

    leaves: list[str] = []
    normalized_assets: list[dict[str, Any]] = []
    for i, item in enumerate(assets):
        if not isinstance(item, dict):
            item = {"name": str(item), "content": str(item)}
        name = str(item.get("name", f"asset-{i}"))
        content = item.get("content", "")
        if not isinstance(content, str):
            content = _canonical(content)
        content_hash = sha256_hex(content)
        leaves.append(content_hash)
        normalized_assets.append({
            "name": name,
            "kind": str(item.get("kind", "blob")),
            "content_hash": content_hash,
            "byte_length": len(content.encode("utf-8")),
        })

    body = {
        "title": title,
        "asset_type": asset_type,
        "notes": notes,
        "assets": normalized_assets,
        "sealed_at": sealed_at,
        "filing_hints": {
            "copyright": asset_type in ("app", "music", "mixed"),
            "patent_sketch": asset_type in ("hardware", "mixed"),
            "business_loan_packet": asset_type in ("business", "mixed"),
        },
    }
    body_canonical = _canonical(body)
    package_hash = sha256_hex(body_canonical)
    root = merkle_root(leaves) if leaves else package_hash

    return {
        "package": body,
        "package_hash": package_hash,
        "merkle_root": root,
        "leaf_count": len(leaves),
        "canonical_bytes": len(body_canonical.encode("utf-8")),
    }
