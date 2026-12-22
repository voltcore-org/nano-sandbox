"""project_nano_sandbox schema: projects + threads (archive, search)."""
from __future__ import annotations

import threading
import time
import uuid
from typing import Any

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

_lock = threading.Lock()
_engine: Engine | None = None
_is_pg = False


def init_workspace(database_url: str) -> None:
    global _engine, _is_pg
    url = (database_url or "").strip()
    if not url:
        return
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    elif "postgresql" in url or url.startswith("postgres"):
        connect_args["sslmode"] = "require"
        connect_args["prepare_threshold"] = None
    with _lock:
        _engine = create_engine(url, pool_pre_ping=True, future=True, connect_args=connect_args)
        _is_pg = _engine.dialect.name == "postgresql"
        with _engine.begin() as conn:
            if _is_pg:
                conn.execute(text("CREATE SCHEMA IF NOT EXISTS project_nano_sandbox"))
                conn.execute(text("CREATE SCHEMA IF NOT EXISTS project_nano_cloud"))
                prefix = "project_nano_sandbox."
            else:
                prefix = ""
            conn.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS {prefix}projects (
                      id TEXT PRIMARY KEY,
                      name TEXT NOT NULL,
                      owner_id TEXT NOT NULL DEFAULT '',
                      created_at DOUBLE PRECISION NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS {prefix}threads (
                      id TEXT PRIMARY KEY,
                      title TEXT,
                      preview TEXT,
                      haystack TEXT,
                      archived INTEGER NOT NULL DEFAULT 0,
                      pinned INTEGER NOT NULL DEFAULT 0,
                      project_id TEXT,
                      owner_id TEXT NOT NULL DEFAULT '',
                      updated_at DOUBLE PRECISION NOT NULL,
                      created_at DOUBLE PRECISION NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS {prefix}profiles (
                      id TEXT PRIMARY KEY,
                      email TEXT UNIQUE NOT NULL,
                      display_name TEXT,
                      password_hash TEXT NOT NULL,
                      created_at DOUBLE PRECISION NOT NULL
                    )
                    """
                )
            )
            conn.execute(
                text(
                    f"""
                    CREATE TABLE IF NOT EXISTS {prefix}user_settings (
                      user_id TEXT PRIMARY KEY,
                      traits TEXT NOT NULL DEFAULT '[]',
                      memory TEXT NOT NULL DEFAULT '[]',
                      instructions TEXT,
                      api_key_cipher TEXT,
                      updated_at DOUBLE PRECISION NOT NULL
                    )
                    """
                )
            )
            from app.rls import apply_rls as _apply_rls

            _apply_rls(conn, _is_pg)


def _prefix() -> str:
    return "project_nano_sandbox." if _is_pg else ""


def _require() -> Engine:
    if _engine is None:
        raise RuntimeError("workspace_db not initialized")
    return _engine


def list_projects(owner_id: str) -> list[dict[str, Any]]:
    eng = _require()
    with eng.connect() as conn:
        rows = conn.execute(
            text(
                f"SELECT id, name, owner_id, created_at FROM {_prefix()}projects "
                "WHERE owner_id = :owner_id ORDER BY created_at DESC"
            ),
            {"owner_id": owner_id},
        ).mappings()
        return [dict(r) for r in rows]


def create_project(name: str, owner_id: str) -> dict[str, Any]:
    pid = uuid.uuid4().hex[:12]
    row = {"id": pid, "name": (name or "Folder").strip()[:80], "owner_id": owner_id, "created_at": time.time()}
    eng = _require()
    with eng.begin() as conn:
        conn.execute(
            text(
                f"INSERT INTO {_prefix()}projects (id, name, owner_id, created_at) "
                "VALUES (:id, :name, :owner_id, :created_at)"
            ),
            row,
        )
    return row


def delete_project(pid: str, owner_id: str) -> None:
    eng = _require()
    with eng.begin() as conn:
        conn.execute(
            text(f"UPDATE {_prefix()}threads SET project_id = NULL WHERE project_id = :id AND owner_id = :owner_id"),
            {"id": pid, "owner_id": owner_id},
        )
        conn.execute(
            text(f"DELETE FROM {_prefix()}projects WHERE id = :id AND owner_id = :owner_id"),
            {"id": pid, "owner_id": owner_id},
        )


def upsert_thread(payload: dict[str, Any], owner_id: str) -> dict[str, Any]:
    now = time.time()
    row = {
        "id": payload["id"],
        "title": (payload.get("title") or "Untitled")[:160],
        "preview": (payload.get("preview") or "")[:240],
        "haystack": (payload.get("haystack") or "")[:8000],
        "archived": 1 if payload.get("archived") else 0,
        "pinned": 1 if payload.get("pinned") else 0,
        "project_id": payload.get("project_id") or None,
        "owner_id": owner_id,
        "updated_at": payload.get("updated_at") or now,
        "created_at": payload.get("created_at") or now,
    }
    eng = _require()
    p = _prefix()
    with eng.begin() as conn:
        existing = conn.execute(
            text(f"SELECT owner_id FROM {p}threads WHERE id = :id"),
            {"id": row["id"]},
        ).first()
        if existing is not None and (existing[0] or "") != owner_id:
            raise PermissionError("thread_forbidden")
        conn.execute(
            text(
                f"""
                INSERT INTO {p}threads
                  (id, title, preview, haystack, archived, pinned, project_id, owner_id, updated_at, created_at)
                VALUES
                  (:id, :title, :preview, :haystack, :archived, :pinned, :project_id, :owner_id, :updated_at, :created_at)
                ON CONFLICT (id) DO UPDATE SET
                  title = excluded.title,
                  preview = excluded.preview,
                  haystack = excluded.haystack,
                  archived = excluded.archived,
                  pinned = excluded.pinned,
                  project_id = excluded.project_id,
                  updated_at = excluded.updated_at
                WHERE {p}threads.owner_id = :owner_id
                """
            ),
            row,
        )
    return row


def search_threads(q: str, owner_id: str, archived: bool | None = None, limit: int = 40) -> list[dict[str, Any]]:
    eng = _require()
    p = _prefix()
    where = ["owner_id = :owner_id"]
    params: dict[str, Any] = {"owner_id": owner_id, "lim": limit}
    if q:
        where.append("(lower(title) LIKE :q OR lower(preview) LIKE :q OR lower(haystack) LIKE :q)")
        params["q"] = "%" + q.lower() + "%"
    if archived is True:
        where.append("archived = 1")
    elif archived is False:
        where.append("archived = 0")
    sql = f"""
      SELECT id, title, preview, haystack, archived, pinned, project_id, owner_id, updated_at, created_at
      FROM {p}threads
      WHERE {' AND '.join(where)}
      ORDER BY pinned DESC, updated_at DESC
      LIMIT :lim
    """
    with eng.connect() as conn:
        rows = conn.execute(text(sql), params).mappings()
        out = []
        for r in rows:
            d = dict(r)
            d["archived"] = bool(d.get("archived"))
            d["pinned"] = bool(d.get("pinned"))
            out.append(d)
        return out


def set_archived(tid: str, archived: bool, owner_id: str) -> None:
    eng = _require()
    with eng.begin() as conn:
        conn.execute(
            text(f"UPDATE {_prefix()}threads SET archived = :a, updated_at = :t WHERE id = :id AND owner_id = :owner_id"),
            {"a": 1 if archived else 0, "t": time.time(), "id": tid, "owner_id": owner_id},
        )


def set_project(tid: str, project_id: str | None, owner_id: str) -> None:
    eng = _require()
    with eng.begin() as conn:
        conn.execute(
            text(f"UPDATE {_prefix()}threads SET project_id = :p, updated_at = :t WHERE id = :id AND owner_id = :owner_id"),
            {"p": project_id, "t": time.time(), "id": tid, "owner_id": owner_id},
        )


def delete_thread(tid: str, owner_id: str) -> None:
    eng = _require()
    with eng.begin() as conn:
        conn.execute(
            text(f"DELETE FROM {_prefix()}threads WHERE id = :id AND owner_id = :owner_id"),
            {"id": tid, "owner_id": owner_id},
        )


import hashlib
import json
import os

from app.config import resolve_signing_secret


def _hash_password(password: str, salt_hex: str | None = None) -> str:
    salt = bytes.fromhex(salt_hex) if salt_hex else os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return salt.hex() + "$" + dk.hex()


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, dk_hex = stored.split("$", 1)
    except ValueError:
        return False
    return _hash_password(password, salt_hex) == stored


def _xor_cipher(plain: str) -> str:
    seed = resolve_signing_secret().encode("utf-8")
    digest = hashlib.sha256(seed).digest()
    raw = plain.encode("utf-8")
    out = bytes(b ^ digest[i % len(digest)] for i, b in enumerate(raw))
    return out.hex()


def _xor_plain(cipher_hex: str) -> str:
    if not cipher_hex:
        return ""
    seed = resolve_signing_secret().encode("utf-8")
    digest = hashlib.sha256(seed).digest()
    raw = bytes.fromhex(cipher_hex)
    out = bytes(b ^ digest[i % len(digest)] for i, b in enumerate(raw))
    return out.decode("utf-8", errors="replace")


def create_profile(email: str, password: str, display_name: str) -> dict[str, Any]:
    email = email.strip().lower()
    if not email or "@" not in email:
        raise ValueError("invalid_email")
    if len(password) < 8:
        raise ValueError("password_too_short")
    pid = uuid.uuid4().hex
    row = {
        "id": pid,
        "email": email,
        "display_name": (display_name or email.split("@")[0])[:80],
        "password_hash": _hash_password(password),
        "created_at": time.time(),
    }
    eng = _require()
    with eng.begin() as conn:
        exists = conn.execute(
            text(f"SELECT id FROM {_prefix()}profiles WHERE email = :e"), {"e": email}
        ).first()
        if exists:
            raise ValueError("email_taken")
        conn.execute(
            text(
                f"""
                INSERT INTO {_prefix()}profiles (id, email, display_name, password_hash, created_at)
                VALUES (:id, :email, :display_name, :password_hash, :created_at)
                """
            ),
            row,
        )
        conn.execute(
            text(
                f"""
                INSERT INTO {_prefix()}user_settings (user_id, traits, memory, instructions, api_key_cipher, updated_at)
                VALUES (:id, '[]', '[]', '', NULL, :t)
                """
            ),
            {"id": pid, "t": time.time()},
        )
    return {"id": pid, "email": email, "display_name": row["display_name"]}


def get_profile_by_email(email: str) -> dict[str, Any] | None:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(
                f"SELECT id, email, display_name, password_hash, created_at FROM {_prefix()}profiles WHERE email = :e"
            ),
            {"e": email.strip().lower()},
        ).mappings().first()
        return dict(row) if row else None


def get_profile(pid: str) -> dict[str, Any] | None:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(f"SELECT id, email, display_name, created_at FROM {_prefix()}profiles WHERE id = :id"),
            {"id": pid},
        ).mappings().first()
        return dict(row) if row else None


def get_user_settings(user_id: str) -> dict[str, Any]:
    eng = _require()
    with eng.connect() as conn:
        row = conn.execute(
            text(
                f"""
                SELECT traits, memory, instructions, api_key_cipher, updated_at
                FROM {_prefix()}user_settings WHERE user_id = :id
                """
            ),
            {"id": user_id},
        ).mappings().first()
    if not row:
        return {"traits": [], "memory": [], "instructions": "", "has_api_key": False}
    traits = json.loads(row["traits"] or "[]")
    memory = json.loads(row["memory"] or "[]")
    return {
        "traits": traits if isinstance(traits, list) else [],
        "memory": memory if isinstance(memory, list) else [],
        "instructions": row["instructions"] or "",
        "has_api_key": bool(row["api_key_cipher"]),
        "updated_at": row["updated_at"],
    }


def put_user_settings(user_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    current = get_user_settings(user_id)
    traits = patch.get("traits", current["traits"])
    memory = patch.get("memory", current["memory"])
    instructions = patch.get("instructions", current["instructions"])
    cipher = None
    eng = _require()
    with eng.begin() as conn:
        existing = conn.execute(
            text(f"SELECT api_key_cipher FROM {_prefix()}user_settings WHERE user_id = :id"),
            {"id": user_id},
        ).first()
        cipher = existing[0] if existing else None
        if patch.get("api_key"):
            cipher = _xor_cipher(str(patch["api_key"]))
        if patch.get("clear_api_key"):
            cipher = None
        conn.execute(
            text(
                f"""
                INSERT INTO {_prefix()}user_settings
                  (user_id, traits, memory, instructions, api_key_cipher, updated_at)
                VALUES (:id, :traits, :memory, :instructions, :cipher, :t)
                ON CONFLICT (user_id) DO UPDATE SET
                  traits = excluded.traits,
                  memory = excluded.memory,
                  instructions = excluded.instructions,
                  api_key_cipher = excluded.api_key_cipher,
                  updated_at = excluded.updated_at
                """
            ),
            {
                "id": user_id,
                "traits": json.dumps(traits)[:4000],
                "memory": json.dumps(memory)[:8000],
                "instructions": (instructions or "")[:4000],
                "cipher": cipher,
                "t": time.time(),
            },
        )
    return get_user_settings(user_id)

