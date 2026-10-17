"""Unit tests for the non-physical analysis validators.

Covers causal fusion (weighted log-odds + softmax), dependency-collision name
graphing, market-absence TF-IDF distance, and tier-drift cosine/complexity
scoring.
"""
from __future__ import annotations

import math

from app.validators.causal_fusion_validator import CausalFusionValidator
from app.validators.dependency_collision import DependencyCollisionValidator
from app.validators.market_absence_indexer import MarketAbsenceIndexerValidator
from app.validators.tier_drift_validator import TierDriftValidator


# ---------------------------------------------------------------------------
# Causal fusion
# ---------------------------------------------------------------------------

def test_causal_fusion_ranks_failing_engine_first():
    report = CausalFusionValidator().run(
        {
            "engine_results": [
                {"engine_id": "thermal", "score": 0.1, "passed": False, "label": "thermal runaway"},
                {"engine_id": "vision", "score": 0.95, "passed": True, "label": "surface defect"},
                {"engine_id": "pressure", "score": 0.9, "passed": True},
            ]
        },
        seed=None,
    )
    assert report.error is None
    assert report.passed is True
    ranked = report.details["ranked_root_causes"]
    assert ranked[0]["engine_id"] == "thermal"
    assert ranked[0]["label"] == "thermal runaway"
    assert [r["rank"] for r in ranked] == [1, 2, 3]
    assert math.isclose(sum(r["probability"] for r in ranked), 1.0, abs_tol=1e-4)
    assert report.metrics["engine_count"] == 3.0
    assert "failed_upstream=1" in report.findings


def test_causal_fusion_flags_ambiguity_when_no_cause_dominates():
    report = CausalFusionValidator().run(
        {"engine_results": [{"engine_id": f"e{i}", "score": 0.5} for i in range(4)]}, None
    )
    assert report.metrics["dominant"] == 0.0
    assert any("no single dominant cause" in f for f in report.findings)
    assert report.metrics["entropy"] > 0


def test_causal_fusion_dominance_threshold_is_caller_tunable():
    # Two identical engines split the posterior 50/50, so dominance here is
    # purely a function of the caller-supplied threshold.
    payload = {"engine_results": [{"engine_id": "a", "score": 0.5}, {"engine_id": "b", "score": 0.5}]}
    strict = CausalFusionValidator().run({**payload, "dominance_threshold": 0.9}, None)
    lax = CausalFusionValidator().run({**payload, "dominance_threshold": 0.1}, None)
    assert strict.metrics["dominant"] == 0.0
    assert lax.metrics["dominant"] == 1.0
    assert lax.metrics["dominance_threshold"] == 0.1
    assert any("dominant root-cause candidate" in f for f in lax.findings)


def test_causal_fusion_weights_shift_posterior_mass():
    payload = {
        "engine_results": [
            {"engine_id": "a", "score": 0.2},
            {"engine_id": "b", "score": 0.2},
        ]
    }
    unweighted = CausalFusionValidator().run(payload, None)
    weighted = CausalFusionValidator().run({**payload, "weights": {"a": 5.0}}, None)
    assert unweighted.details["posterior"] == [0.5, 0.5]
    assert weighted.details["ranked_root_causes"][0]["engine_id"] == "a"
    assert weighted.details["posterior"][0] > 0.5


def test_causal_fusion_all_zero_weights_fall_back_to_uniform():
    report = CausalFusionValidator().run(
        {
            "engine_results": [{"engine_id": "a", "score": 0.2}, {"engine_id": "b", "score": 0.2}],
            "weights": {"a": 0.0, "b": 0.0},
        },
        None,
    )
    assert report.details["posterior"] == [0.5, 0.5]


def test_causal_fusion_pair_coupling_is_applied_symmetrically():
    payload = {
        "engine_results": [
            {"engine_id": "a", "score": 0.2},
            {"engine_id": "b", "score": 0.9},
        ]
    }
    plain = CausalFusionValidator().run(payload, None)
    coupled = CausalFusionValidator().run(
        {
            **payload,
            "pair_weights": [
                {"a": "a", "b": "b", "weight": 3.0},
                {"a": "missing", "b": "b", "weight": 3.0},  # unknown ids ignored
                {"a": "a", "b": "b", "weight": "nan-ish"},  # non-numeric ignored
                "not-a-dict",
            ],
        },
        None,
    )
    assert coupled.details["posterior"] != plain.details["posterior"]
    assert coupled.passed is True


def test_causal_fusion_out_of_range_scores_are_squashed_not_rejected():
    report = CausalFusionValidator().run(
        {"engine_results": [{"engine_id": "a", "score": 42.0}, {"engine_id": "b", "score": -7.0}]},
        None,
    )
    assert report.error is None
    ranked = report.details["ranked_root_causes"]
    assert all(0.0 <= r["evidence"] <= 1.0 for r in ranked)
    # -7 squashes to ~0 evidence mass upstream => strongest root-cause evidence.
    assert ranked[0]["engine_id"] == "b"


def test_causal_fusion_defaults_engine_ids_and_labels():
    report = CausalFusionValidator().run({"engine_results": [{"score": 0.3}, {"id": "x", "score": 0.4}]}, None)
    ids = {r["engine_id"] for r in report.details["ranked_root_causes"]}
    assert ids == {"engine_0", "x"}
    assert all(r["label"] == r["engine_id"] for r in report.details["ranked_root_causes"])


def test_causal_fusion_rejects_bad_payloads():
    v = CausalFusionValidator()
    assert "at least 2 engine result" in (v.run({"engine_results": [{"score": 1.0}]}, None).error or "")
    assert "at least 2 engine result" in (v.run({}, None).error or "")
    assert "must be a dict" in (v.run({"engine_results": [{"score": 1.0}, 5]}, None).error or "")
    assert "must be numeric" in (
        v.run({"engine_results": [{"score": "hot"}, {"score": 0.1}]}, None).error or ""
    )
    assert "non-finite" in (
        v.run({"engine_results": [{"score": float("nan")}, {"score": 0.1}]}, None).error or ""
    )
    assert "weights must be a dict" in (
        v.run({"engine_results": [{"score": 0.1}, {"score": 0.2}], "weights": [1.0]}, None).error or ""
    )
    assert "finite and non-negative" in (
        v.run(
            {"engine_results": [{"engine_id": "a", "score": 0.1}, {"score": 0.2}], "weights": {"a": -1.0}},
            None,
        ).error
        or ""
    )


# ---------------------------------------------------------------------------
# Dependency collision
# ---------------------------------------------------------------------------

def test_dependency_collision_disjoint_names_are_stable():
    report = DependencyCollisionValidator().run(
        {"global_vars": ["alpha", "beta"], "sandbox_vars": ["gamma", "delta"]}, None
    )
    assert report.error is None
    assert report.passed is True
    assert report.metrics["collision_count"] == 0.0
    assert report.metrics["risk_score"] == 0.0
    assert report.details["status"] == "Stable"
    assert report.score == 1.0


def test_dependency_collision_full_overlap_is_flagged():
    report = DependencyCollisionValidator().run(
        {"global_vars": ["shared", "state"], "sandbox_vars": ["shared", "state"]}, None
    )
    assert report.passed is False
    assert report.metrics["risk_score"] == 1.0
    assert report.details["status"] == "Collision Detected"
    assert report.details["colliding_names"] == ["shared", "state"]


def test_dependency_collision_extracts_names_from_source_via_ast():
    source = """
class Widget:
    def render(self, canvas):
        total = canvas.width
        return total
"""
    report = DependencyCollisionValidator().run(
        {"global_vars": ["Widget", "render", "canvas", "width"], "sandbox_source": source}, None
    )
    names = set(report.details["colliding_names"])
    assert {"Widget", "render", "canvas", "width"} <= names
    assert report.metrics["sandbox_name_count"] > 0


def test_dependency_collision_unparseable_source_yields_no_names():
    report = DependencyCollisionValidator().run(
        {"global_vars": ["x"], "sandbox_source": "def broken(:"}, None
    )
    assert report.metrics["sandbox_name_count"] == 0.0
    assert report.metrics["collision_count"] == 0.0
    assert report.passed is True


def test_dependency_collision_empty_inputs_do_not_divide_by_zero():
    report = DependencyCollisionValidator().run({"global_vars": [], "sandbox_vars": []}, None)
    assert report.metrics["risk_score"] == 0.0
    assert report.passed is True


def test_dependency_collision_rejects_non_list_inputs():
    v = DependencyCollisionValidator()
    assert "global_vars must be a list" in (v.run({"global_vars": "x"}, None).error or "")
    assert "sandbox_vars must be a list" in (
        v.run({"global_vars": [], "sandbox_vars": "x"}, None).error or ""
    )


# ---------------------------------------------------------------------------
# Market absence indexer
# ---------------------------------------------------------------------------

def test_market_absence_novel_concept_scores_above_threshold():
    report = MarketAbsenceIndexerValidator().run(
        {
            "new_blueprint_desc": "quantum kelp harvesting drone swarm",
            "existing_market_data": [
                "photo sharing social app",
                "food delivery marketplace",
                "expense tracking spreadsheet",
            ],
        },
        None,
    )
    assert report.error is None
    assert report.metrics["market_size"] == 3.0
    assert report.metrics["min_euclidean"] > 0
    assert report.metrics["vocab_size"] > 0
    assert report.details["nearest_index"] in (0, 1, 2)


def test_market_absence_duplicate_of_existing_product_is_not_absent():
    desc = "photo sharing social app"
    report = MarketAbsenceIndexerValidator().run(
        {"new_blueprint_desc": desc, "existing_market_data": [desc, "food delivery marketplace"]},
        None,
    )
    assert report.passed is False
    assert report.metrics["min_euclidean"] == 0.0
    assert report.metrics["absence_score"] == 0.0
    assert any("too close to existing market cluster" in f for f in report.findings)


def test_market_absence_score_scales_with_market_size():
    desc = "quantum kelp harvesting drone swarm"
    market = ["photo sharing social app"]
    small = MarketAbsenceIndexerValidator().run(
        {"new_blueprint_desc": desc, "existing_market_data": market}, None
    )
    large = MarketAbsenceIndexerValidator().run(
        {"new_blueprint_desc": desc, "existing_market_data": market * 6}, None
    )
    assert large.metrics["market_size"] == 6.0
    assert large.metrics["absence_score"] != small.metrics["absence_score"]


def test_market_absence_rejects_bad_inputs():
    v = MarketAbsenceIndexerValidator()
    assert "non-empty string" in (v.run({"new_blueprint_desc": "  "}, None).error or "")
    assert "non-empty string" in (v.run({"new_blueprint_desc": 7}, None).error or "")
    assert "non-empty list" in (
        v.run({"new_blueprint_desc": "idea", "existing_market_data": []}, None).error or ""
    )
    assert "no tokens extracted" in (
        v.run({"new_blueprint_desc": "!!!", "existing_market_data": ["???"]}, None).error or ""
    )


# ---------------------------------------------------------------------------
# Tier drift
# ---------------------------------------------------------------------------

def test_tier_drift_aligned_vectors_and_simple_source_pass():
    report = TierDriftValidator().run(
        {"idea_vector": [1.0, 0.0], "code_vector": [1.0, 0.0], "source_code": "x = 1"}, None
    )
    assert report.error is None
    assert report.passed is True
    assert math.isclose(report.metrics["cosine_similarity"], 1.0, abs_tol=1e-9)
    assert report.metrics["cyclomatic_complexity"] == 1.0
    # score = 1.0 * 1.2 - 0.05 * 1
    assert math.isclose(report.score, 1.15, abs_tol=1e-6)


def test_tier_drift_orthogonal_vectors_fail():
    report = TierDriftValidator().run(
        {"idea_vector": [1.0, 0.0], "code_vector": [0.0, 1.0], "source_code": ""}, None
    )
    assert report.passed is False
    assert math.isclose(report.metrics["cosine_similarity"], 0.0, abs_tol=1e-9)
    assert any("drift detected" in f for f in report.findings)


def test_tier_drift_complexity_penalty_can_flip_verdict():
    branchy = "\n".join(f"if x == {i}:\n    y = {i}" for i in range(6))
    report = TierDriftValidator().run(
        {"idea_vector": [1.0, 1.0], "code_vector": [1.0, 1.0], "source_code": branchy}, None
    )
    assert report.metrics["cyclomatic_complexity"] == 7.0
    assert report.passed is False
    assert math.isclose(report.details["raw_score"], 1.2 - 0.05 * 7, abs_tol=1e-6)


def test_tier_drift_unparseable_source_is_maximally_complex():
    report = TierDriftValidator().run(
        {"idea_vector": [1.0], "code_vector": [1.0], "source_code": "def broken(:"}, None
    )
    assert report.metrics["cyclomatic_complexity"] == 999.0
    assert report.passed is False


def test_tier_drift_boolean_operators_add_complexity():
    report = TierDriftValidator().run(
        {"idea_vector": [1.0], "code_vector": [1.0], "source_code": "z = a and b and c"}, None
    )
    # base 1 + the And operator node + (len(values) - 1) for the BoolOp itself.
    assert report.metrics["cyclomatic_complexity"] == 4.0


def test_tier_drift_rejects_bad_vectors():
    v = TierDriftValidator()
    assert "must be lists of floats" in (
        v.run({"idea_vector": 1.0, "code_vector": [1.0]}, None).error or ""
    )
    assert "non-empty and same length" in (
        v.run({"idea_vector": [], "code_vector": []}, None).error or ""
    )
    assert "non-empty and same length" in (
        v.run({"idea_vector": [1.0], "code_vector": [1.0, 2.0]}, None).error or ""
    )
    assert "zero-norm vector" in (
        v.run({"idea_vector": [0.0, 0.0], "code_vector": [1.0, 1.0]}, None).error or ""
    )
