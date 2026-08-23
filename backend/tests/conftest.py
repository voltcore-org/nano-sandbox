"""Test-suite isolation.

The default database URL points at a fixed file under /tmp, so rows written by
one run leak into the next and break tests that assert on an empty store (e.g.
IncidentDojo's cache-miss path). Point every run at its own throwaway SQLite
file instead; this must happen before ``app.config`` is imported, since the
default URL is resolved at import time.
"""
from __future__ import annotations

import os
import tempfile

_TEST_DB = os.path.join(tempfile.mkdtemp(prefix="nano-sandbox-tests-"), "vault.db")
os.environ.setdefault("NANO_SANDBOX_TEST_DB_PATH", _TEST_DB)
os.environ["NANO_SANDBOX_DATABASE_URL"] = f"sqlite:///{os.environ['NANO_SANDBOX_TEST_DB_PATH']}"
os.environ.pop("NANO_SANDBOX_DATABASE_READ_URL", None)
os.environ.pop("DATABASE_URL", None)
