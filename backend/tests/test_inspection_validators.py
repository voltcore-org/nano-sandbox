"""Unit tests for the inspection-flavored validators.

Covers the grid/geometry inspection family: Sobel surface defects, solder-bridge
and cold-joint detection, UV luminescence blob stats, geometry tolerance, and
corrosion rate. Inputs are small hand-built grids/series so the expected verdict
is derivable by hand rather than from a fixture snapshot.
"""
from __future__ import annotations

import math

from app.validators.corrosion_validator import CorrosionOxidationValidator
from app.validators.geometry_tolerance_validator import GeometryToleranceValidator
from app.validators.solder_bridge_validator import SolderBridgeInspectionValidator
from app.validators.uv_luminescence_validator import UVLuminescenceValidator
from app.validators.vision_surface_validator import VisionSurfaceDefectsValidator


def _grid(rows: int, cols: int, value: float = 0.0) -> list[list[float]]:
    return [[value for _ in range(cols)] for _ in range(rows)]


# ---------------------------------------------------------------------------
# Vision surface defects (Sobel)
# ---------------------------------------------------------------------------

def test_vision_uniform_surface_has_no_edges():
    report = VisionSurfaceDefectsValidator().run({"intensity_field": _grid(5, 5, 128.0)}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["max_edge"] == 0.0
    assert report.metrics["defect_count"] == 0.0
    assert report.score == 1.0


def test_vision_step_edge_matches_sobel_magnitude():
    # Vertical step from 0 to 100 => |gx| = 4 * 100, gy = 0 at the boundary.
    field = [[0.0, 0.0, 100.0, 100.0] for _ in range(3)]
    report = VisionSurfaceDefectsValidator().run(
        {"intensity_field": field, "edge_threshold": 1000.0}, None
    )
    assert math.isclose(report.metrics["max_edge"], 400.0, abs_tol=1e-4)
    assert report.metrics["defect_count"] == 0.0  # below the raised threshold
    assert report.passed is True


def test_vision_low_threshold_flags_defects_with_coordinates():
    field = [[0.0, 0.0, 100.0, 100.0] for _ in range(3)]
    report = VisionSurfaceDefectsValidator().run(
        {"intensity_field": field, "edge_threshold": 30.0}, None
    )
    assert report.metrics["defect_count"] > 0
    coords = report.details["defect_coords"]
    assert coords and all(c["row"] == 1 for c in coords)


def test_vision_dense_defect_field_fails_density_gate():
    # A constant vertical ramp gives every interior cell the same non-zero
    # gradient, so a tiny threshold makes the defect density 1.0.
    field = [[100.0 * i for _ in range(6)] for i in range(6)]
    report = VisionSurfaceDefectsValidator().run(
        {"intensity_field": field, "edge_threshold": 1.0}, None
    )
    assert report.passed is False
    assert report.metrics["defect_density"] > 0.35
    assert report.score == 0.0
    assert any("high defect density" in f for f in report.findings)


def test_vision_rejects_small_and_malformed_fields():
    v = VisionSurfaceDefectsValidator()
    assert "at least 3 rows" in (v.run({"intensity_field": _grid(2, 3)}, None).error or "")
    assert "at least 3 rows" in (v.run({"intensity_field": "img"}, None).error or "")
    assert "2-D with shape" in (v.run({"intensity_field": [[1.0], [2.0], [3.0]]}, None).error or "")
    assert "non-finite" in (
        v.run({"intensity_field": [[1.0, 2.0, float("nan")]] * 3}, None).error or ""
    )
    assert (v.run({"intensity_field": [[1.0, 2.0], [3.0], [4.0, 5.0]]}, None).error or "") != ""


# ---------------------------------------------------------------------------
# Solder bridge inspection
# ---------------------------------------------------------------------------

def test_solder_two_isolated_pads_pass():
    # Two bright pads separated by a dark column: no bridging cell.
    grid = [
        [0.9, 0.9, 0.0, 0.9, 0.9],
        [0.9, 0.9, 0.0, 0.9, 0.9],
        [0.0, 0.0, 0.0, 0.0, 0.0],
    ]
    report = SolderBridgeInspectionValidator().run({"pad_grid": grid}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["bridge_count"] == 0.0
    assert report.metrics["cold_joint_count"] == 0.0
    assert report.metrics["pad_count"] == 2.0
    assert report.score == 1.0


def test_solder_bridge_between_labeled_pads_is_detected():
    grid = [
        [0.9, 0.9, 0.9, 0.9],
        [0.0, 0.0, 0.0, 0.0],
    ]
    labels = [
        [1, 1, 2, 2],
        [0, 0, 0, 0],
    ]
    report = SolderBridgeInspectionValidator().run({"pad_grid": grid, "pad_labels": labels}, None)
    assert report.passed is False
    assert report.metrics["bridge_count"] >= 1.0
    assert report.details["bridge_coords"]
    assert any("bridging" in f for f in report.findings)


def test_solder_cold_joint_flagged_from_low_mean_intensity():
    grid = [
        [0.9, 0.9, 0.0, 0.3],
        [0.9, 0.9, 0.0, 0.3],
    ]
    labels = [
        [1, 1, 0, 2],
        [1, 1, 0, 2],
    ]
    report = SolderBridgeInspectionValidator().run(
        {"pad_grid": grid, "pad_labels": labels, "cold_joint_threshold": 0.5}, None
    )
    assert report.passed is False
    assert report.metrics["cold_joint_count"] == 1.0


def test_solder_auto_labeling_splits_disconnected_pads():
    grid = [
        [0.9, 0.0, 0.9],
        [0.9, 0.0, 0.9],
    ]
    report = SolderBridgeInspectionValidator().run({"pad_grid": grid}, None)
    assert report.metrics["pad_count"] == 2.0


def test_solder_rejects_bad_grids_and_label_shapes():
    v = SolderBridgeInspectionValidator()
    assert "at least 2 rows" in (v.run({"pad_grid": [[0.1, 0.2]]}, None).error or "")
    assert "at least 2 rows" in (v.run({"pad_grid": 0.5}, None).error or "")
    assert "2-D with shape" in (v.run({"pad_grid": [0.1, 0.2]}, None).error or "")
    assert "non-finite" in (
        v.run({"pad_grid": [[0.1, float("inf")], [0.2, 0.3]]}, None).error or ""
    )
    assert "pad_labels shape must match" in (
        v.run({"pad_grid": _grid(2, 2, 0.9), "pad_labels": [[1, 1, 1], [1, 1, 1]]}, None).error or ""
    )
    assert "coerce pad_grid" in (v.run({"pad_grid": [[0.1, 0.2], [0.3]]}, None).error or "")
    assert "coerce pad_labels" in (
        v.run({"pad_grid": _grid(2, 2, 0.9), "pad_labels": [["a", "b"], ["c", "d"]]}, None).error or ""
    )


# ---------------------------------------------------------------------------
# UV luminescence
# ---------------------------------------------------------------------------

def test_uv_dark_field_has_no_blobs():
    report = UVLuminescenceValidator().run({"uv_field": _grid(4, 4, 0.05)}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["blob_count"] == 0.0
    assert report.metrics["total_bright_cells"] == 0.0


def test_uv_small_blobs_are_counted_and_located():
    field = _grid(5, 5, 0.0)
    field[0][0] = 0.6
    field[3][3] = 0.7
    field[3][4] = 0.7
    report = UVLuminescenceValidator().run({"uv_field": field}, None)
    assert report.passed is True
    assert report.metrics["blob_count"] == 2.0
    assert report.metrics["total_bright_cells"] == 3.0
    stats = {b["area"] for b in report.details["blob_stats"]}
    assert stats == {1, 2}
    assert report.details["blob_stats"][0]["centroid_row"] == 0.0


def test_uv_oversized_blob_fails():
    report = UVLuminescenceValidator().run({"uv_field": _grid(6, 6, 0.8), "max_blob_area": 5}, None)
    assert report.passed is False
    assert report.metrics["oversized_blobs"] == 1.0
    assert any("exceed area or peak limits" in f for f in report.findings)


def test_uv_hot_peak_blob_fails_even_when_small():
    field = _grid(4, 4, 0.0)
    field[1][1] = 0.99
    report = UVLuminescenceValidator().run({"uv_field": field}, None)
    assert report.passed is False
    assert report.metrics["hot_peak_blobs"] == 1.0
    assert report.metrics["oversized_blobs"] == 0.0


def test_uv_threshold_controls_what_counts_as_bright():
    field = _grid(4, 4, 0.3)
    assert UVLuminescenceValidator().run({"uv_field": field}, None).metrics["blob_count"] == 0.0
    lowered = UVLuminescenceValidator().run({"uv_field": field, "intensity_threshold": 0.1}, None)
    assert lowered.metrics["blob_count"] == 1.0
    assert lowered.metrics["total_bright_cells"] == 16.0


def test_uv_rejects_malformed_fields():
    v = UVLuminescenceValidator()
    assert "at least 2 rows" in (v.run({"uv_field": [[0.1, 0.2]]}, None).error or "")
    assert "at least 2 rows" in (v.run({"uv_field": None}, None).error or "")
    assert "2-D with shape" in (v.run({"uv_field": [0.1, 0.2]}, None).error or "")
    assert "non-finite" in (v.run({"uv_field": [[0.1, float("nan")], [0.2, 0.3]]}, None).error or "")
    assert "coerce uv_field" in (v.run({"uv_field": [[0.1, 0.2], [0.3]]}, None).error or "")


# ---------------------------------------------------------------------------
# Geometry tolerance
# ---------------------------------------------------------------------------

def test_geometry_exact_match_passes_with_zero_deviation():
    pts = [[0.0, 0.0], [1.0, 1.0], [2.0, 3.0]]
    report = GeometryToleranceValidator().run({"measured": pts, "baseline": pts}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["max_deviation"] == 0.0
    assert report.metrics["feature_count"] == 3.0
    assert report.score == 1.0


def test_geometry_point_deviation_is_euclidean():
    report = GeometryToleranceValidator().run(
        {"measured": [[3.0, 4.0]], "baseline": [[0.0, 0.0]], "tolerance": 10.0}, None
    )
    assert math.isclose(report.metrics["max_deviation"], 5.0, abs_tol=1e-6)
    assert report.details["per_item_deviations"] == [5.0]
    assert report.passed is True


def test_geometry_outliers_are_reported_by_index():
    report = GeometryToleranceValidator().run(
        {
            "measured": [[0.0, 0.0], [0.0, 1.0], [0.0, 0.0]],
            "baseline": [[0.0, 0.0], [0.0, 0.0], [0.0, 0.0]],
            "tolerance": 0.05,
        },
        None,
    )
    assert report.passed is False
    assert report.metrics["outlier_count"] == 1.0
    assert report.details["outlier_indices"] == [1]
    assert any("exceed absolute tolerance" in f for f in report.findings)


def test_geometry_boxes_mode_uses_corner_deviation():
    report = GeometryToleranceValidator().run(
        {
            "measured": [[0.0, 0.0, 2.0, 2.0]],
            "baseline": [[0.0, 0.0, 1.0, 1.0]],
            "mode": "boxes",
            "tolerance": 10.0,
        },
        None,
    )
    # Worst corner moves from (1,1) to (2,2) -> sqrt(2).
    assert math.isclose(report.metrics["max_deviation"], math.sqrt(2.0), abs_tol=1e-6)
    assert "mode=boxes" in report.findings


def test_geometry_zero_tolerance_scores_binary():
    pts = [[0.0, 0.0]]
    exact = GeometryToleranceValidator().run({"measured": pts, "baseline": pts, "tolerance": 0.0}, None)
    off = GeometryToleranceValidator().run(
        {"measured": [[0.0, 0.1]], "baseline": pts, "tolerance": 0.0}, None
    )
    assert exact.score == 1.0
    assert off.score == 0.0
    assert off.passed is False


def test_geometry_rejects_bad_inputs():
    v = GeometryToleranceValidator()
    assert "must be lists" in (v.run({"measured": 1, "baseline": []}, None).error or "")
    assert "non-empty and same length" in (v.run({"measured": [], "baseline": []}, None).error or "")
    assert "must be 2-D" in (v.run({"measured": [1.0], "baseline": [2.0]}, None).error or "")
    assert "shape mismatch" in (
        v.run({"measured": [[1.0, 2.0]], "baseline": [[1.0, 2.0, 3.0]]}, None).error or ""
    )
    assert "non-finite" in (
        v.run({"measured": [[1.0, float("inf")]], "baseline": [[0.0, 0.0]]}, None).error or ""
    )
    assert "tolerance must be >= 0" in (
        v.run({"measured": [[1.0, 2.0]], "baseline": [[1.0, 2.0]], "tolerance": -1.0}, None).error or ""
    )
    assert "boxes mode requires 4" in (
        v.run({"measured": [[1.0, 2.0]], "baseline": [[1.0, 2.0]], "mode": "boxes"}, None).error or ""
    )
    assert "points mode requires at least 2" in (
        v.run({"measured": [[1.0]], "baseline": [[1.0]]}, None).error or ""
    )
    assert "coerce coordinates" in (
        v.run({"measured": [[1.0, 2.0], [3.0]], "baseline": [[1.0, 2.0], [3.0]]}, None).error or ""
    )


# ---------------------------------------------------------------------------
# Corrosion / oxidation
# ---------------------------------------------------------------------------

def test_corrosion_stable_thickness_passes():
    report = CorrosionOxidationValidator().run(
        {"times": [0.0, 1.0, 2.0, 3.0], "thickness": [1.0, 1.0, 1.0, 1.0]}, None
    )
    assert report.error is None
    assert report.passed is True
    assert report.metrics["loss_rate"] == 0.0
    assert report.score == 1.0


def test_corrosion_slow_loss_within_limit_matches_linear_fit():
    report = CorrosionOxidationValidator().run(
        {"times": [0.0, 1.0, 2.0, 3.0], "thickness": [1.0, 0.99, 0.98, 0.97]}, None
    )
    assert report.passed is True
    assert math.isclose(report.metrics["slope_dh_dt"], -0.01, abs_tol=1e-6)
    assert math.isclose(report.metrics["total_loss"], 0.03, abs_tol=1e-6)


def test_corrosion_fast_loss_fails_rate_gate():
    report = CorrosionOxidationValidator().run(
        {"times": [0.0, 1.0, 2.0], "thickness": [1.0, 0.6, 0.2]}, None
    )
    assert report.passed is False
    assert "rate_ok=False" in report.findings
    assert any("out of design limits" in f for f in report.findings)


def test_corrosion_below_thickness_floor_fails():
    report = CorrosionOxidationValidator().run(
        {"times": [0.0, 1.0], "thickness": [0.05, 0.05], "min_thickness": 0.1}, None
    )
    assert report.passed is False
    assert "thickness_ok=False" in report.findings
    assert report.score == 0.3


def test_corrosion_growth_is_not_treated_as_loss():
    report = CorrosionOxidationValidator().run(
        {"times": [0.0, 1.0, 2.0], "thickness": [1.0, 1.5, 2.0]}, None
    )
    assert report.passed is True
    assert report.metrics["loss_rate"] == 0.0
    assert report.metrics["slope_dh_dt"] > 0


def test_corrosion_rejects_malformed_series():
    v = CorrosionOxidationValidator()
    assert "must be lists" in (v.run({"times": 0.0, "thickness": [1.0]}, None).error or "")
    assert "equal length >= 2" in (v.run({"times": [0.0], "thickness": [1.0]}, None).error or "")
    assert "equal length >= 2" in (v.run({"times": [0.0, 1.0], "thickness": [1.0]}, None).error or "")
    assert "non-finite" in (
        v.run({"times": [0.0, 1.0], "thickness": [1.0, float("nan")]}, None).error or ""
    )
    assert "strictly increasing" in (
        v.run({"times": [1.0, 0.5], "thickness": [1.0, 0.9]}, None).error or ""
    )
    assert "coerce series" in (v.run({"times": [0.0, 1.0], "thickness": ["a", "b"]}, None).error or "")
