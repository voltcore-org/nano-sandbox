"""NNACC session hashing — every message is a CAS leaf."""

from __future__ import annotations

from typing import Any

from app.common.hashing import canonical_json, merkle_root as _merkle_root, sha256_hex


_canonical = canonical_json


def hash_message(role: str, content: str, ts: float) -> str:
    blob = _canonical({"role": role, "content": content, "ts": ts})
    return sha256_hex(blob)


def session_merkle(message_hashes: list[str]) -> str:
    return _merkle_root(message_hashes, hash_leaves=False)
