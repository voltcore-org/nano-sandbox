"""Apply per-user RLS to project_nano_sandbox. Does not touch engine tables."""
from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection

log = logging.getLogger("workspace.rls")


def _execute(
    conn: Connection,
    statement: str,
    *,
    level: int,
    failures: list[tuple[str, str]] | None = None,
) -> None:
    try:
        with conn.begin_nested():
            conn.execute(text(statement))
    except Exception as exc:  # noqa: BLE001
        log.log(
            level,
            "RLS statement failed: %s (%s: %s)",
            statement,
            type(exc).__name__,
            exc,
        )
        if failures is not None:
            failures.append((statement, f"{type(exc).__name__}: {exc}"))


def apply_rls(conn: Connection, is_pg: bool) -> list[tuple[str, str]]:
    security_failures: list[tuple[str, str]] = []
    if not is_pg:
        for table in ("threads", "projects"):
            try:
                columns = {column["name"] for column in inspect(conn).get_columns(table)}
            except Exception as exc:  # noqa: BLE001
                log.warning(
                    "Could not inspect SQLite table %s (%s: %s)",
                    table,
                    type(exc).__name__,
                    exc,
                )
                continue
            if "owner_id" not in columns:
                _execute(
                    conn,
                    f"ALTER TABLE {table} ADD COLUMN owner_id TEXT",
                    level=logging.WARNING,
                )
        return security_failures

    prefix = "project_nano_sandbox"
    for stmt in (
        f"ALTER TABLE {prefix}.threads ADD COLUMN IF NOT EXISTS owner_id TEXT",
        f"ALTER TABLE {prefix}.projects ADD COLUMN IF NOT EXISTS owner_id TEXT",
        f"CREATE INDEX IF NOT EXISTS threads_owner_idx ON {prefix}.threads (owner_id)",
        f"CREATE INDEX IF NOT EXISTS projects_owner_idx ON {prefix}.projects (owner_id)",
        f"ALTER TABLE {prefix}.profiles ENABLE ROW LEVEL SECURITY",
        f"ALTER TABLE {prefix}.user_settings ENABLE ROW LEVEL SECURITY",
        f"ALTER TABLE {prefix}.threads ENABLE ROW LEVEL SECURITY",
        f"ALTER TABLE {prefix}.projects ENABLE ROW LEVEL SECURITY",
        f"GRANT USAGE ON SCHEMA {prefix} TO CURRENT_USER",
        f"GRANT ALL ON ALL TABLES IN SCHEMA {prefix} TO CURRENT_USER",
    ):
        level = logging.ERROR if " ENABLE ROW LEVEL SECURITY" in stmt else logging.WARNING
        _execute(
            conn,
            stmt,
            level=level,
            failures=security_failures if level == logging.ERROR else None,
        )

    has_auth = False
    try:
        with conn.begin_nested():
            row = conn.execute(
                text(
                    "SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
                    "WHERE n.nspname = 'auth' AND p.proname = 'uid'"
                )
            ).first()
        has_auth = bool(row)
    except Exception as exc:  # noqa: BLE001
        log.warning("RLS auth.uid probe failed (%s: %s)", type(exc).__name__, exc)
        has_auth = False

    uid_or = " OR id = COALESCE(auth.uid()::text, '')" if has_auth else ""
    owner_or = " OR owner_id = COALESCE(auth.uid()::text, '')" if has_auth else ""
    user_or = " OR user_id = COALESCE(auth.uid()::text, '')" if has_auth else ""
    service = "current_user LIKE 'postgres%'"

    policies = [
        (
            f"{prefix}.profiles",
            "profiles_self",
            f"({service} OR id = COALESCE(current_setting('app.user_id', true), ''){uid_or})",
        ),
        (
            f"{prefix}.user_settings",
            "settings_self",
            f"({service} OR user_id = COALESCE(current_setting('app.user_id', true), ''){user_or})",
        ),
        (
            f"{prefix}.threads",
            "threads_owner",
            f"({service} OR owner_id IS NULL OR owner_id = COALESCE(current_setting('app.user_id', true), ''){owner_or})",
        ),
        (
            f"{prefix}.projects",
            "projects_owner",
            f"({service} OR owner_id IS NULL OR owner_id = COALESCE(current_setting('app.user_id', true), ''){owner_or})",
        ),
    ]
    for table, name, using in policies:
        _execute(
            conn,
            f"DROP POLICY IF EXISTS {name} ON {table}",
            level=logging.WARNING,
        )
        _execute(
            conn,
            f"CREATE POLICY {name} ON {table} FOR ALL USING {using} WITH CHECK {using}",
            level=logging.ERROR,
            failures=security_failures,
        )
    return security_failures
