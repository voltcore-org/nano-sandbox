"""Unit tests for app.rls.apply_rls.

apply_rls is intentionally best-effort: every statement is wrapped in a
try/except so a partially-migrated database can still boot. These tests drive
both branches (sqlite and postgres) against a recording stub connection so the
emitted DDL is asserted without needing a live postgres, plus one real sqlite
run to prove the sqlite path actually adds the owner_id columns.
"""
from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import create_engine, text

from app.rls import apply_rls

PREFIX = "project_nano_sandbox"


class _RecordingConn:
    """Minimal Connection stand-in that records SQL and can fail on demand."""

    def __init__(self, fail_on: tuple[str, ...] = (), auth_uid_exists: bool = False):
        self.statements: list[str] = []
        self.fail_on = fail_on
        self.auth_uid_exists = auth_uid_exists

    def execute(self, clause: Any):  # noqa: ANN401 - mirrors Connection.execute
        sql = str(clause)
        self.statements.append(sql)
        if any(token in sql for token in self.fail_on):
            raise RuntimeError(f"boom: {sql}")
        if "pg_proc" in sql:
            return _Result((1,) if self.auth_uid_exists else None)
        return _Result(None)


class _Result:
    def __init__(self, row: Any):
        self._row = row

    def first(self) -> Any:  # noqa: ANN401 - mirrors Result.first
        return self._row


def _sqlite_conn():
    engine = create_engine("sqlite+pysqlite:///:memory:")
    conn = engine.connect()
    conn.execute(text("CREATE TABLE threads (id TEXT)"))
    conn.execute(text("CREATE TABLE projects (id TEXT)"))
    return conn


def test_sqlite_path_adds_owner_id_columns():
    conn = _sqlite_conn()
    try:
        apply_rls(conn, is_pg=False)
        for table in ("threads", "projects"):
            cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
            assert "owner_id" in cols
    finally:
        conn.close()


def test_sqlite_path_is_idempotent():
    conn = _sqlite_conn()
    try:
        apply_rls(conn, is_pg=False)
        apply_rls(conn, is_pg=False)  # duplicate-column errors are swallowed
        cols = [row[1] for row in conn.execute(text("PRAGMA table_info(threads)"))]
        assert cols.count("owner_id") == 1
    finally:
        conn.close()


def test_sqlite_path_emits_no_postgres_ddl():
    conn = _RecordingConn()
    apply_rls(conn, is_pg=False)
    assert len(conn.statements) == 2
    assert all("ADD COLUMN owner_id TEXT" in s for s in conn.statements)
    assert not any(PREFIX in s for s in conn.statements)


def test_postgres_path_emits_expected_ddl_and_policies():
    conn = _RecordingConn()
    apply_rls(conn, is_pg=True)
    sql = "\n".join(conn.statements)

    assert f"ALTER TABLE {PREFIX}.threads ADD COLUMN IF NOT EXISTS owner_id TEXT" in sql
    assert f"CREATE INDEX IF NOT EXISTS projects_owner_idx ON {PREFIX}.projects (owner_id)" in sql
    assert f"ALTER TABLE {PREFIX}.profiles ENABLE ROW LEVEL SECURITY" in sql
    assert f"GRANT ALL ON ALL TABLES IN SCHEMA {PREFIX} TO CURRENT_USER" in sql

    for policy, table in (
        ("profiles_self", "profiles"),
        ("settings_self", "user_settings"),
        ("threads_owner", "threads"),
        ("projects_owner", "projects"),
    ):
        assert f"DROP POLICY IF EXISTS {policy} ON {PREFIX}.{table}" in sql
        assert f"CREATE POLICY {policy} ON {PREFIX}.{table} FOR ALL USING" in sql


def test_postgres_policies_omit_auth_uid_when_helper_is_absent():
    conn = _RecordingConn(auth_uid_exists=False)
    apply_rls(conn, is_pg=True)
    policies = [s for s in conn.statements if s.startswith("CREATE POLICY")]
    assert policies
    assert not any("auth.uid()" in s for s in policies)
    assert all("current_setting('app.user_id', true)" in s for s in policies)


def test_postgres_policies_include_auth_uid_when_helper_exists():
    conn = _RecordingConn(auth_uid_exists=True)
    apply_rls(conn, is_pg=True)
    policies = {s.split(" ON ")[0]: s for s in conn.statements if s.startswith("CREATE POLICY")}
    assert "auth.uid()::text" in policies["CREATE POLICY profiles_self"]
    assert "id = COALESCE(auth.uid()::text, '')" in policies["CREATE POLICY profiles_self"]
    assert "user_id = COALESCE(auth.uid()::text, '')" in policies["CREATE POLICY settings_self"]
    assert "owner_id = COALESCE(auth.uid()::text, '')" in policies["CREATE POLICY threads_owner"]


def test_owner_tables_allow_null_owner_rows():
    conn = _RecordingConn()
    apply_rls(conn, is_pg=True)
    owner_policies = [s for s in conn.statements if s.startswith("CREATE POLICY threads_owner")]
    assert owner_policies and "owner_id IS NULL" in owner_policies[0]


def test_service_role_bypass_is_present_in_every_policy():
    conn = _RecordingConn()
    apply_rls(conn, is_pg=True)
    for stmt in (s for s in conn.statements if s.startswith("CREATE POLICY")):
        assert "current_user LIKE 'postgres%'" in stmt


@pytest.mark.parametrize(
    "fail_on",
    [
        ("ALTER TABLE",),
        ("pg_proc",),
        ("CREATE POLICY", "DROP POLICY"),
        ("",),  # every statement raises
    ],
)
def test_postgres_path_tolerates_failing_statements(fail_on):
    conn = _RecordingConn(fail_on=fail_on)
    apply_rls(conn, is_pg=True)  # must not raise
    assert conn.statements


def test_sqlite_path_tolerates_failing_statements():
    conn = _RecordingConn(fail_on=("ALTER TABLE",))
    apply_rls(conn, is_pg=False)
    assert len(conn.statements) == 2
