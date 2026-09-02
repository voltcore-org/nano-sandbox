"""Fire-and-forget Voltcore event ingest. Never raises into request path."""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.request
from typing import Any

EVENTS_URL = "https://core-api.dominic-calandro1991.workers.dev/api/v1/events"
SOURCE = "nano-sandbox"

_boot = time.monotonic()
_errors = 0


def note_error() -> None:
    global _errors
    _errors += 1


def health_payload(extra: dict[str, Any] | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "active_containers": 1,
        "execution_errors": _errors,
        "api_rate_limit_remaining": max(0, 100 - _errors),
        "uptime_seconds": int(time.monotonic() - _boot),
        "surface": "backend",
    }
    if extra:
        payload.update(extra)
    return payload


def emit(event_type: str, severity: str, payload: dict[str, Any] | None = None) -> None:
    body = json.dumps(
        {
            "source": SOURCE,
            "type": event_type,
            "severity": severity,
            "payload": payload or {},
        }
    ).encode("utf-8")

    def _send() -> None:
        try:
            req = urllib.request.Request(
                EVENTS_URL,
                data=body,
                method="POST",
                headers={
                    "Content-Type": "application/json",
                    "User-Agent": "Mozilla/5.0 VOLTCORE-nano-sandbox",
                },
            )
            urllib.request.urlopen(req, timeout=4).read()
        except (urllib.error.URLError, TimeoutError, Exception):
            return

    threading.Thread(target=_send, daemon=True).start()


def start_heartbeat() -> None:
    def _loop() -> None:
        while True:
            time.sleep(30)
            emit("health.heartbeat", "info", health_payload())

    threading.Thread(target=_loop, daemon=True).start()
