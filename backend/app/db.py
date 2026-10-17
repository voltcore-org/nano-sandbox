"""Shared SQLAlchemy engine bootstrap helpers."""

from __future__ import annotations

from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine


def build_connect_args(database_url: str) -> dict[str, Any]:
    url = (database_url or "").strip()
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    elif "postgresql" in url or url.startswith("postgres"):
        connect_args["sslmode"] = "require"
        connect_args["prepare_threshold"] = None
    return connect_args


def create_database_engine(database_url: str, **kwargs: Any) -> Engine:
    return create_engine(
        database_url,
        pool_pre_ping=True,
        future=True,
        connect_args=build_connect_args(database_url),
        **kwargs,
    )
