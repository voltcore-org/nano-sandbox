"""Pure payload coercion helpers shared by validators."""

from __future__ import annotations

import time
from typing import Any

import numpy as np

from app.models import ValidationReport
from app.nase.invariants import DEFAULT_DELTA_SECONDS, check_attestation_freshness


def coerce_numeric_grid(
    payload: dict[str, Any],
    key: str,
    *,
    min_dimension: int = 2,
    row_error: str | None = None,
    shape_error: str | None = None,
) -> tuple[np.ndarray | None, ValidationReport | None]:
    value = payload.get(key)
    if not isinstance(value, list) or len(value) < min_dimension:
        return None, ValidationReport(
            passed=False,
            error=row_error
            or f"{key} must be a 2-D list with at least {min_dimension} rows.",
        )
    try:
        array = np.asarray(value, dtype=float)
    except (ValueError, TypeError) as exc:
        return None, ValidationReport(passed=False, error=f"could not coerce {key}: {exc}")
    if array.ndim != 2 or min(array.shape) < min_dimension:
        return None, ValidationReport(
            passed=False,
            error=shape_error
            or f"{key} must be 2-D with shape >= ({min_dimension},{min_dimension}).",
        )
    if not np.all(np.isfinite(array)):
        return None, ValidationReport(passed=False, error=f"non-finite values in {key}.")
    return array, None


def coerce_increasing_series(
    payload: dict[str, Any],
    value_key: str,
) -> tuple[np.ndarray | None, np.ndarray | None, ValidationReport | None]:
    times = payload.get("times")
    values = payload.get(value_key)
    if not isinstance(times, list) or not isinstance(values, list):
        return None, None, ValidationReport(
            passed=False,
            error=f"times and {value_key} must be lists of numbers.",
        )
    if len(times) < 2 or len(times) != len(values):
        return None, None, ValidationReport(
            passed=False,
            error=f"times and {value_key} must have equal length >= 2.",
        )
    try:
        t = np.asarray(times, dtype=float)
        values_array = np.asarray(values, dtype=float)
    except (ValueError, TypeError) as exc:
        return None, None, ValidationReport(passed=False, error=f"could not coerce series: {exc}")
    if not np.all(np.isfinite(t)) or not np.all(np.isfinite(values_array)):
        return None, None, ValidationReport(
            passed=False,
            error=f"non-finite values in times or {value_key}.",
        )
    if np.any(np.diff(t) <= 0):
        return None, None, ValidationReport(
            passed=False,
            error="times must be strictly increasing.",
        )
    return t, values_array, None


def least_squares_slope(times: np.ndarray, values: np.ndarray) -> float:
    t_mean = float(np.mean(times))
    values_mean = float(np.mean(values))
    denom = float(np.sum((times - t_mean) ** 2))
    if denom == 0:
        return 0.0
    return float(np.sum((times - t_mean) * (values - values_mean)) / denom)


def label_components(mask: np.ndarray) -> tuple[np.ndarray, int]:
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=int)
    current = 0
    for i in range(h):
        for j in range(w):
            if not mask[i, j] or labels[i, j] != 0:
                continue
            current += 1
            stack = [(i, j)]
            labels[i, j] = current
            while stack:
                ci, cj = stack.pop()
                for di, dj in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ni, nj = ci + di, cj + dj
                    if 0 <= ni < h and 0 <= nj < w and mask[ni, nj] and labels[ni, nj] == 0:
                        labels[ni, nj] = current
                        stack.append((ni, nj))
    return labels, current


def attestation_freshness(
    payload: dict[str, Any],
) -> tuple[float, ValidationReport | None]:
    now = float(payload["now"]) if payload.get("now") is not None else time.time()
    delta = float(payload.get("delta_seconds", DEFAULT_DELTA_SECONDS))
    att_ok, reason = check_attestation_freshness(
        payload.get("attestation_timestamp"), now, delta
    )
    if not att_ok:
        return now, ValidationReport(
            passed=False,
            error=f"NASE attestation-freshness failed: {reason}",
            findings=[reason],
        )
    return now, None


def attestation_reason(payload: dict[str, Any], now: float) -> str:
    _, reason = check_attestation_freshness(
        payload.get("attestation_timestamp"),
        now,
        float(payload.get("delta_seconds", DEFAULT_DELTA_SECONDS)),
    )
    return reason
