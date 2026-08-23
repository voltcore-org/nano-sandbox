"""Canonical serialization and content hashing helpers."""

from __future__ import annotations

import hashlib
import json
from typing import Any


def canonical_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_hex(data: str | bytes | None) -> str:
    if data is None:
        data = ""
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def merkle_root(leaves: list[str], *, hash_leaves: bool = True) -> str:
    """Compute a binary SHA-256 Merkle root over a layer."""
    if not leaves:
        return sha256_hex("")
    if hash_leaves:
        layer = [sha256_hex(x) for x in leaves]
    else:
        layer = [x.lower() for x in leaves]
    while len(layer) > 1:
        nxt: list[str] = []
        for i in range(0, len(layer), 2):
            left = layer[i]
            right = layer[i + 1] if i + 1 < len(layer) else left
            nxt.append(sha256_hex(left + right))
        layer = nxt
    return layer[0]
