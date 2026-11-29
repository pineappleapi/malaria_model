from api.tests.test_api import ok
from malaria_sim.diagnostics import convergence_warning
from malaria_sim.params import Params


def test_optional_time_step_check_keeps_the_original_trajectory():
    baseline = ok("POST", "/api/simulate", json={}).json()
    checked = ok("POST", "/api/simulate?check_convergence=true", json={}).json()
    assert baseline["series"] == checked["series"]
    assert checked["warnings"] == checked["metrics"]["warnings"]
    assert any("Time-step sensitivity" in warning for warning in checked["warnings"])
    assert all("Time-step sensitivity" not in warning for warning in baseline["warnings"])


def test_time_step_check_handles_zero_and_step_budget():
    assert convergence_warning(Params(S0=0, T=1), 0.0) is None
    assert "skipped" in convergence_warning(Params(T=20_000, dt=0.01), 0.0)
