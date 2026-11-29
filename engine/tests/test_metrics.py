"""Check the interpretation and costs reported for the paper's §3.6 scenarios."""

import pytest

from malaria_sim.metrics import compare, summarize
from malaria_sim.model import simulate
from malaria_sim.params import Params, get_preset


def test_controlled_bed_net_comparison():
    treated = get_preset("itn60_2000")
    baseline = get_preset("basic_2000")
    result = compare(treated, simulate(treated), baseline, simulate(baseline))
    averted = 46099.58021418111 - 33629.68627265887
    assert result["infections_averted"] == pytest.approx(averted)
    assert result["cost_per_infection_averted"] == pytest.approx(584.50 / averted)


def test_incomparable_scenarios_have_no_cost_per_event():
    baseline = get_preset("basic_2000")
    combined = get_preset("combined_2000")
    reference = simulate(baseline)
    assert compare(combined, simulate(combined), baseline, reference)["cost_per_infection_averted"] is None
    assert compare(baseline, reference, baseline, reference)["cost_per_infection_averted"] is None
    shorter = get_preset("basic_200")
    with pytest.raises(ValueError, match="horizon"):
        compare(shorter, simulate(shorter), baseline, reference)


def test_no_mosquitoes_and_zero_reference_incidence():
    case = Params(HM0=0, IM0=0)
    frame = simulate(case)
    report = summarize(case, frame)
    assert report["final_IM_share"] is None
    assert any("below 1" in warning for warning in report["warnings"])
    assert compare(case, frame, case, frame)["percent_change_J"] is None
