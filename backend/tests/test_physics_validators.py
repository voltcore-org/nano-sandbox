"""Unit tests for the physics-flavored validators (thermal, pressure, fluid, QC matrix).

These validators are pure functions of (payload, seed) -> ValidationReport, so
each test drives `run()` directly with hand-built inputs whose expected verdict
follows from the documented model (FTCS stability, linear fit slope, Re number,
weighted Euclidean divergence).
"""
from __future__ import annotations

import math

from app.validators.fluid_viscosity_validator import FluidViscosityValidator
from app.validators.physics_qc_matrix import PhysicsQCMatrixValidator
from app.validators.pressure_validator import BarometricPressureValidator
from app.validators.thermal_gradient_validator import ThermalGradientValidator
from app.validators.thermal_validator import ThermalDissipationValidator
from app.validators.thermo_mechanical_validator import ThermoMechanicalStressValidator


def _grid(rows: int, cols: int, value: float = 0.0) -> list[list[float]]:
    return [[value for _ in range(cols)] for _ in range(rows)]


# ---------------------------------------------------------------------------
# Thermal dissipation (FTCS diffusion)
# ---------------------------------------------------------------------------

def test_thermal_dissipation_hotspot_diffuses_and_energy_decays():
    field = _grid(6, 6, 20.0)
    field[3][3] = 100.0
    report = ThermalDissipationValidator().run({"temperature_field": field}, seed=None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["final_energy"] <= report.metrics["initial_energy"]
    assert report.metrics["energy_increase_steps"] == 0.0
    assert report.metrics["fourier_number"] == 0.02  # alpha*dt/dx^2 = 0.2*0.1/1


def test_thermal_dissipation_uniform_field_is_a_fixed_point():
    report = ThermalDissipationValidator().run({"temperature_field": _grid(4, 4, 7.0), "steps": 5}, seed=None)
    assert report.passed is True
    assert report.metrics["dissipated"] == 0.0
    assert report.details["energy_history_head"][0] == report.details["energy_history_tail"][-1]


def test_thermal_dissipation_rejects_unstable_fourier_number():
    report = ThermalDissipationValidator().run(
        {"temperature_field": _grid(4, 4, 1.0), "alpha": 1.0, "dt": 1.0, "dx": 1.0},
        seed=None,
    )
    assert report.passed is False
    assert "FTCS unstable" in (report.error or "")
    assert report.metrics["fourier_number"] > 0.25


def test_thermal_dissipation_rejects_bad_parameters_and_shapes():
    v = ThermalDissipationValidator()
    assert "at least 2 rows" in (v.run({"temperature_field": [[1.0, 2.0]]}, None).error or "")
    assert "must be a 2-D list" in (v.run({"temperature_field": "hot"}, None).error or "")
    assert "2-D with shape" in (v.run({"temperature_field": [1.0, 2.0, 3.0]}, None).error or "")
    assert "non-finite" in (v.run({"temperature_field": [[1.0, float("nan")], [2.0, 3.0]]}, None).error or "")
    assert "steps >= 1" in (v.run({"temperature_field": _grid(3, 3, 1.0), "alpha": 0.0}, None).error or "")
    assert "steps >= 1" in (v.run({"temperature_field": _grid(3, 3, 1.0), "steps": 0}, None).error or "")


def test_thermal_dissipation_ragged_field_is_rejected_not_raised():
    report = ThermalDissipationValidator().run({"temperature_field": [[1.0, 2.0], [3.0]]}, None)
    assert report.passed is False
    assert report.error is not None


# ---------------------------------------------------------------------------
# Thermal gradient
# ---------------------------------------------------------------------------

def test_thermal_gradient_flat_field_has_zero_gradient():
    report = ThermalGradientValidator().run({"temperature_field": _grid(4, 4, 12.0)}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["max_gradient"] == 0.0
    assert report.metrics["hotspot_count"] == 0.0
    assert report.score == 1.0


def test_thermal_gradient_linear_ramp_matches_analytic_slope():
    # T = 3 * col  =>  |grad| == 3 everywhere (central differences are exact
    # for a linear field, including the one-sided edges).
    field = [[3.0 * c for c in range(5)] for _ in range(5)]
    report = ThermalGradientValidator().run({"temperature_field": field, "gradient_threshold": 10.0}, None)
    assert math.isclose(report.metrics["max_gradient"], 3.0, rel_tol=1e-9)
    assert math.isclose(report.metrics["mean_gradient"], 3.0, rel_tol=1e-9)
    assert report.passed is True


def test_thermal_gradient_spacing_scales_gradient():
    field = [[3.0 * c for c in range(5)] for _ in range(5)]
    report = ThermalGradientValidator().run(
        {"temperature_field": field, "dx": 0.5, "gradient_threshold": 100.0}, None
    )
    assert math.isclose(report.metrics["max_gradient"], 6.0, rel_tol=1e-9)


def test_thermal_gradient_hotspots_reported_and_safety_band_fails():
    field = _grid(5, 5, 0.0)
    field[2][2] = 500.0
    report = ThermalGradientValidator().run({"temperature_field": field, "gradient_threshold": 5.0}, None)
    assert report.passed is False
    assert report.metrics["hotspot_count"] > 0
    assert report.details["hotspot_coords"]
    assert any("hotspots_detected" in f for f in report.findings)


def test_thermal_gradient_rejects_bad_inputs():
    v = ThermalGradientValidator()
    assert "at least 2 rows" in (v.run({"temperature_field": [[1.0, 2.0]]}, None).error or "")
    assert "2-D with shape" in (v.run({"temperature_field": [1.0, 2.0]}, None).error or "")
    assert "non-finite" in (v.run({"temperature_field": [[1.0, float("inf")], [2.0, 3.0]]}, None).error or "")
    assert "dx and dy must be > 0" in (v.run({"temperature_field": _grid(3, 3), "dx": 0.0}, None).error or "")


# ---------------------------------------------------------------------------
# Thermo-mechanical stress
# ---------------------------------------------------------------------------

def test_thermo_mechanical_scalar_delta_matches_hand_computed_stress():
    # sigma = E * alpha * dT = 200e9 * 12e-6 * 10 = 24 MPa; SF = 250/24 ~= 10.4
    report = ThermoMechanicalStressValidator().run({"delta_T": 10.0}, None)
    assert report.error is None
    assert report.passed is True
    assert math.isclose(report.metrics["peak_stress_Pa"], 24e6, rel_tol=1e-9)
    assert math.isclose(report.metrics["safety_factor"], 250e6 / 24e6, rel_tol=1e-9)
    assert report.details["delta_T_shape"] == [1]


def test_thermo_mechanical_large_delta_fails_safety_factor():
    report = ThermoMechanicalStressValidator().run({"delta_T": [[200.0, 10.0], [5.0, 1.0]]}, None)
    assert report.passed is False
    assert report.metrics["safety_factor"] < 1.5
    assert report.details["peak_location_flat_index"] == 0
    assert any("safety factor below" in f for f in report.findings)


def test_thermo_mechanical_zero_delta_gives_infinite_safety_factor():
    report = ThermoMechanicalStressValidator().run({"delta_T": 0.0}, None)
    assert report.passed is True
    assert report.metrics["peak_stress_Pa"] == 0.0
    assert report.metrics["safety_factor"] == 1e12
    assert report.score == 1.0


def test_thermo_mechanical_uses_caller_material_properties():
    report = ThermoMechanicalStressValidator().run(
        {
            "delta_T": 50.0,
            "youngs_modulus": 70e9,
            "thermal_expansion": 23e-6,
            "yield_strength": 300e6,
            "safety_factor_min": 2.0,
        },
        None,
    )
    assert math.isclose(report.metrics["peak_stress_Pa"], 70e9 * 23e-6 * 50, rel_tol=1e-9)
    assert report.metrics["required_SF"] == 2.0


def test_thermo_mechanical_rejects_missing_and_invalid_inputs():
    v = ThermoMechanicalStressValidator()
    assert "delta_T is required" in (v.run({}, None).error or "")
    assert "finite and non-empty" in (v.run({"delta_T": []}, None).error or "")
    assert "finite and non-empty" in (v.run({"delta_T": float("nan")}, None).error or "")
    assert "must be > 0" in (v.run({"delta_T": 5.0, "youngs_modulus": 0.0}, None).error or "")
    assert "must be > 0" in (v.run({"delta_T": 5.0, "safety_factor_min": -1.0}, None).error or "")
    assert (v.run({"delta_T": "warm"}, None).error or "") != ""


# ---------------------------------------------------------------------------
# Barometric / pneumatic pressure
# ---------------------------------------------------------------------------

def test_pressure_holding_steady_passes():
    times = [float(i) for i in range(10)]
    pressures = [100.0] * 10
    report = BarometricPressureValidator().run({"times": times, "pressures": pressures}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["loss_rate"] == 0.0
    assert report.metrics["total_drop"] == 0.0
    assert report.score == 1.0


def test_pressure_slow_bleed_within_limit_passes_with_known_slope():
    times = [0.0, 1.0, 2.0, 3.0, 4.0]
    pressures = [100.0, 99.8, 99.6, 99.4, 99.2]
    report = BarometricPressureValidator().run({"times": times, "pressures": pressures}, None)
    assert report.passed is True
    assert math.isclose(report.metrics["slope_dp_dt"], -0.2, rel_tol=1e-9)
    assert math.isclose(report.metrics["loss_rate"], 0.2, rel_tol=1e-9)


def test_pressure_fast_leak_fails_rate_gate():
    times = [0.0, 1.0, 2.0, 3.0]
    pressures = [100.0, 90.0, 80.0, 70.0]
    report = BarometricPressureValidator().run({"times": times, "pressures": pressures}, None)
    assert report.passed is False
    assert report.metrics["loss_rate"] > report.metrics["loss_rate_limit"]
    assert any("seal integrity risk" in f for f in report.findings)


def test_pressure_below_floor_fails_even_with_flat_series():
    report = BarometricPressureValidator().run(
        {"times": [0.0, 1.0], "pressures": [10.0, 10.0], "min_pressure": 50.0}, None
    )
    assert report.passed is False
    assert "floor_ok=False" in report.findings
    assert report.score == 0.3


def test_pressure_setpoint_tolerance_is_ten_percent():
    base = {"times": [0.0, 1.0], "pressures": [100.0, 100.0], "min_pressure": 0.0}
    inside = BarometricPressureValidator().run({**base, "setpoint": 105.0}, None)
    outside = BarometricPressureValidator().run({**base, "setpoint": 200.0}, None)
    assert inside.passed is True
    assert outside.passed is False
    assert outside.details["setpoint"] == 200.0


def test_pressure_zero_setpoint_requires_zero_final_pressure():
    v = BarometricPressureValidator()
    args = {"times": [0.0, 1.0], "min_pressure": -1.0, "setpoint": 0.0}
    assert v.run({**args, "pressures": [0.0, 0.0]}, None).passed is True
    assert v.run({**args, "pressures": [1.0, 1.0]}, None).passed is False


def test_pressure_rejects_malformed_series():
    v = BarometricPressureValidator()
    assert "must be lists" in (v.run({"times": 0.0, "pressures": [1.0]}, None).error or "")
    assert "equal length >= 2" in (v.run({"times": [0.0], "pressures": [1.0]}, None).error or "")
    assert "equal length >= 2" in (v.run({"times": [0.0, 1.0], "pressures": [1.0]}, None).error or "")
    assert "non-finite" in (
        v.run({"times": [0.0, 1.0], "pressures": [1.0, float("nan")]}, None).error or ""
    )
    assert "strictly increasing" in (
        v.run({"times": [1.0, 1.0], "pressures": [1.0, 2.0]}, None).error or ""
    )
    assert "setpoint must be" in (
        v.run({"times": [0.0, 1.0], "pressures": [1.0, 2.0], "setpoint": "high"}, None).error or ""
    )
    assert (v.run({"times": [0.0, 1.0], "pressures": ["a", "b"]}, None).error or "") != ""


# ---------------------------------------------------------------------------
# Fluid viscosity / Reynolds number
# ---------------------------------------------------------------------------

def test_fluid_viscosity_water_like_sample_passes_with_expected_density():
    report = FluidViscosityValidator().run(
        {"mass_kg": 1.0, "volume_m3": 1e-3, "flow_rate_m3_s": 1e-5, "pipe_diameter_m": 0.05},
        None,
    )
    assert report.error is None
    assert report.passed is True
    assert math.isclose(report.metrics["density_kg_m3"], 1000.0, rel_tol=1e-9)
    expected_v = 1e-5 / (math.pi * 0.025**2)
    assert math.isclose(report.metrics["velocity_m_s"], expected_v, abs_tol=1e-6)
    assert math.isclose(report.metrics["reynolds"], expected_v * 0.05 * 1000.0 / 1e-3, rel_tol=1e-6)


def test_fluid_viscosity_out_of_band_density_fails():
    report = FluidViscosityValidator().run(
        {"mass_kg": 100.0, "volume_m3": 1e-3, "flow_rate_m3_s": 1e-6, "pipe_diameter_m": 0.05},
        None,
    )
    assert report.passed is False
    assert "density_ok=False" in report.findings
    assert report.score == 0.4


def test_fluid_viscosity_regime_expectations():
    v = FluidViscosityValidator()
    slow = {"mass_kg": 1.0, "volume_m3": 1e-3, "flow_rate_m3_s": 1e-6, "pipe_diameter_m": 0.05}
    assert v.run({**slow, "expected_regime": "laminar"}, None).passed is True
    turbulent_expected = v.run({**slow, "expected_regime": "turbulent"}, None)
    assert turbulent_expected.passed is False
    assert "regime_ok=False" in turbulent_expected.findings
    assert v.run({**slow, "expected_regime": "any"}, None).passed is True

    fast = {**slow, "flow_rate_m3_s": 1.0}
    assert v.run({**fast, "expected_regime": "turbulent"}, None).passed is True
    assert v.run({**fast, "expected_regime": "laminar"}, None).passed is False


def test_fluid_viscosity_negative_flow_uses_magnitude():
    v = FluidViscosityValidator()
    base = {"mass_kg": 1.0, "volume_m3": 1e-3, "pipe_diameter_m": 0.05}
    forward = v.run({**base, "flow_rate_m3_s": 1e-5}, None)
    reverse = v.run({**base, "flow_rate_m3_s": -1e-5}, None)
    assert forward.metrics["reynolds"] == reverse.metrics["reynolds"]


def test_fluid_viscosity_rejects_bad_inputs():
    v = FluidViscosityValidator()
    assert "required as finite numbers" in (v.run({"mass_kg": 1.0}, None).error or "")
    assert "must be > 0" in (
        v.run(
            {"mass_kg": 1.0, "volume_m3": 0.0, "flow_rate_m3_s": 1.0, "pipe_diameter_m": 0.1}, None
        ).error
        or ""
    )
    assert "non-finite" in (
        v.run(
            {
                "mass_kg": float("inf"),
                "volume_m3": 1e-3,
                "flow_rate_m3_s": 1.0,
                "pipe_diameter_m": 0.1,
            },
            None,
        ).error
        or ""
    )
    assert "dynamic_viscosity_pa_s must be > 0" in (
        v.run(
            {
                "mass_kg": 1.0,
                "volume_m3": 1e-3,
                "flow_rate_m3_s": 1.0,
                "pipe_diameter_m": 0.1,
                "dynamic_viscosity_pa_s": 0.0,
            },
            None,
        ).error
        or ""
    )


# ---------------------------------------------------------------------------
# Physics QC matrix
# ---------------------------------------------------------------------------

def test_physics_qc_identical_states_have_zero_divergence():
    state = [[1.0, 2.0], [3.0, 4.0]]
    report = PhysicsQCMatrixValidator().run({"simulated_state": state, "ideal_state": state}, None)
    assert report.error is None
    assert report.passed is True
    assert report.metrics["q_score"] == 0.0
    assert report.details["per_entity_distances"] == [0.0, 0.0]


def test_physics_qc_default_weights_are_applied_to_first_two_dims():
    # dx=1 on dim0 (weight 1.5), dy=1 on dim1 (weight 2.0) => sqrt(3.5) per entity
    report = PhysicsQCMatrixValidator().run(
        {"simulated_state": [[1.0, 1.0]], "ideal_state": [[0.0, 0.0]]}, None
    )
    assert math.isclose(report.metrics["q_score"], math.sqrt(3.5), abs_tol=1e-6)
    assert report.passed is True


def test_physics_qc_custom_weights_override_defaults():
    report = PhysicsQCMatrixValidator().run(
        {"simulated_state": [[1.0, 1.0]], "ideal_state": [[0.0, 0.0]], "weights": [1.0, 1.0]}, None
    )
    assert math.isclose(report.metrics["q_score"], math.sqrt(2.0), abs_tol=1e-6)


def test_physics_qc_single_dim_states_use_plain_distance():
    report = PhysicsQCMatrixValidator().run(
        {"simulated_state": [[3.0], [4.0]], "ideal_state": [[0.0], [0.0]]}, None
    )
    assert math.isclose(report.metrics["q_score"], 7.0, rel_tol=1e-9)
    assert report.metrics["max_entity_divergence"] == 4.0


def test_physics_qc_large_divergence_fails_threshold():
    report = PhysicsQCMatrixValidator().run(
        {"simulated_state": [[100.0, 100.0]], "ideal_state": [[0.0, 0.0]]}, None
    )
    assert report.passed is False
    assert report.metrics["q_score"] > report.metrics["pass_threshold"]
    assert any("exceeds threshold" in f for f in report.findings)


def test_physics_qc_rejects_bad_shapes_and_non_finite():
    v = PhysicsQCMatrixValidator()
    assert "must be lists of vectors" in (v.run({"simulated_state": 1, "ideal_state": []}, None).error or "")
    assert "non-empty and same length" in (
        v.run({"simulated_state": [], "ideal_state": []}, None).error or ""
    )
    assert "must be 2-D" in (v.run({"simulated_state": [1.0], "ideal_state": [2.0]}, None).error or "")
    assert "shape mismatch" in (
        v.run({"simulated_state": [[1.0, 2.0]], "ideal_state": [[1.0, 2.0, 3.0]]}, None).error or ""
    )
    nonfinite = v.run({"simulated_state": [[1.0, float("nan")]], "ideal_state": [[0.0, 0.0]]}, None)
    assert "non-finite" in (nonfinite.error or "")
    assert nonfinite.findings == ["numerical instability detected in input states"]
    assert (v.run({"simulated_state": [["a", "b"]], "ideal_state": [[1.0, 2.0]]}, None).error or "") != ""
