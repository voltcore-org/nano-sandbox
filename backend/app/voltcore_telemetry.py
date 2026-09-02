"""Fire-and-forget Voltcore event ingest. Never raises into request path."""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from typing import Any

EVENTS_URL = "https://core-api.dominic-calandro1991.workers.dev/api/v1/events"
SOURCE = "nano-sandbox"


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
                headers={"Content-Type": "application/json"},
            )
            urllib.request.urlopen(req, timeout=4).read()
        except (urllib.error.URLError, TimeoutError, Exception):
            return

    threading.Thread(target=_send, daemon=True).start()
