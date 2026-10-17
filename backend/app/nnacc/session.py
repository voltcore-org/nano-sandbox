"""NNACC session hashing — every message is a CAS leaf."""

from __future__ import annotations

from app.common import hashing
from app.common.hashing import canonical_json, sha256_hex


def hash_message(role: str, content: str, ts: float) -> str:
    blob = canonical_json({"role": role, "content": content, "ts": ts})
    return sha256_hex(blob)


def session_merkle(message_hashes: list[str]) -> str:
    return hashing.merkle_root(message_hashes, hash_leaves=False)
