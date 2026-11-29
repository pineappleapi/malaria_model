"""Paper-based acceptance checks from PLAN §8.1 and the prototype in §8.2."""

from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from malaria_sim.export import to_csv
from malaria_sim.extensions import effective_beta, net_cost, seasonal_factor, seasonal_rates
from malaria_sim.model import simulate
from malaria_sim.params import Params, get_preset


GOLDEN = Path(__file__).with_name("golden")
STOCKS = ["H", "S", "I", "Rm", "HM", "IM"]
F = "new_infections_F"
G = "new_mosq_infections_G"
J = "cum_infections_J"


def case(preset="basic_200", **changes):
    return Params(**{**get_preset(preset).model_dump(), **changes})


def test_t01_zero_transmission():
    frame = simulate(case(beta=0))
    assert (frame[[F, G, "IM", J]] == 0).all().all()


def test_t02_no_infection_source():
    frame = simulate(case(S0=0, IM0=0))
    assert (frame[["S", "IM", F, G, J]] == 0).all().all()


def test_t03_zero_mosquito_denominator():
    frame = simulate(case(HM0=0, IM0=0))
    assert np.isfinite(frame[STOCKS]).all().all()
    assert (frame[["HM", "IM", "M", F, G, J]] == 0).all().all()


@pytest.mark.parametrize("preset", ["basic_2000", "combined_2000"])
def test_t04_unprojected_human_balance(preset):
    p = case(preset)
    frame = simulate(p)
    expected_growth = ((p.b - p.mu) * frame.N - p.alpha * frame.S).to_numpy()[:-1]
    observed_growth = np.diff(frame.N) - frame.human_clip.to_numpy()[1:]
    np.testing.assert_allclose(observed_growth, expected_growth, rtol=0, atol=1e-9)
    np.testing.assert_allclose(frame.N, frame[STOCKS[:4]].sum(axis=1), rtol=0, atol=1e-9)


def test_t05_baseline_analytic_mosquito_population():
    p = case("basic_11500")
    frame = simulate(p)
    expected = 1000 * np.power(0.999, frame.day)
    np.testing.assert_allclose(frame.M, expected, rtol=1e-9, atol=0)
    np.testing.assert_allclose(frame.M, frame.HM + frame.IM, rtol=0, atol=1e-9)


def test_t05_seasonal_mosquito_balance():
    p = case("season_2000")
    frame = simulate(p)
    t = frame.day.to_numpy()[:-1]
    factor = (1 + np.cos(2 * np.pi * t / 365)) / 2
    expected_growth = (p.bm_max - p.dm_max) * factor * frame.M.to_numpy()[:-1]
    observed_growth = np.diff(frame.M) - frame.mosquito_clip.to_numpy()[1:]
    np.testing.assert_allclose(observed_growth, expected_growth, rtol=0, atol=1e-9)


def test_t06_clipping_is_reported_separately_from_raw_flows():
    frame = simulate(case("basic_11500"))
    assert (frame[STOCKS] >= 0).all().all()
    assert frame.S.iloc[1] == 0
    np.testing.assert_allclose(frame.human_clip.iloc[:2], [0, 0.01001945], rtol=1e-12)
    assert (frame.human_clip.iloc[2:] == 0).all()
    assert (frame.mosquito_clip == 0).all()
    np.testing.assert_allclose(frame.clip_mass, (frame.human_clip + frame.mosquito_clip).cumsum())


def test_t07_relapse_disabled_matches_single_step_by_hand():
    # Eleven villagers and ten mosquitoes, chosen so both transfer directions
    # are active. The N+1 offset gives 7/12 new mosquito infections.
    p = case(T=1, H0=8, S0=2, I0=1, HM0=7, IM0=3, b=.02, mu=.01,
             alpha=.02, kappa=.03, beta=.5, bm=.04, dm=.08)
    frame = simulate(p)
    expected = [8.90, 1.12, 1.05, 0., 7 + .40 - .56 - 7/12, 3 + 7/12 - .24]
    np.testing.assert_allclose(frame[STOCKS].iloc[1], expected, rtol=0, atol=1e-12)
    assert frame[F].iloc[1] == pytest.approx(1.2)
    assert frame[G].iloc[1] == pytest.approx(7/12)
    assert (simulate(case("basic_2000")).Rm == 0).all()


def test_t08_zero_relapse_share_returns_remission_exits_to_healthy():
    p = case(relapse=True, S0=0, Rm0=30, q=.1, p=0, b=0, mu=0)
    frame = simulate(p)
    remaining = 30 * np.power(.9, frame.day)
    np.testing.assert_allclose(frame.Rm, remaining, rtol=1e-12)
    np.testing.assert_allclose(frame.H, p.H0 + 30 - remaining, rtol=1e-12)
    assert (frame[["S", "relapses", F, J]] == 0).all().all()


def test_t09_seasonality_extrema_and_mean():
    p = case("season_2000")
    assert seasonal_factor(0) == pytest.approx(1)
    assert seasonal_factor(182.5) == pytest.approx(0, abs=1e-15)
    rates = np.array([seasonal_rates(p, day) for day in range(365)])
    assert rates[:, 0].mean() == pytest.approx(.01, abs=1e-6)
    assert rates[:, 1].mean() == pytest.approx(.011, abs=1e-6)
    assert (rates >= 0).all() and (rates[:, 0] <= rates[:, 1]).all()


def test_t10_zero_net_coverage_is_identical():
    baseline = simulate(case())
    coverage_zero = simulate(case(nets=True, c=0))
    pd.testing.assert_frame_equal(coverage_zero, baseline, check_exact=True)


def test_t10_itn_coefficient_applies_to_both_transmission_directions():
    p = case(T=1, nets=True, c=.6, IM0=10)
    assert effective_beta(p) == pytest.approx(.168)
    day_one = simulate(p).iloc[1]
    assert day_one[F] == pytest.approx(.168 * 499 * 10 / 1010)
    assert day_one[G] == pytest.approx(.168 * 1000 / 501)


def test_t11_untreated_efficacy_is_multiplicative():
    p = case(nets=True, net_type="untreated", c=.6)
    assert p.untreated_efficacy == pytest.approx(.180327868852459, rel=1e-12)
    assert effective_beta(p) == pytest.approx(.24 * (1 - .6 * p.untreated_efficacy))
    changed = case(nets=True, e_itn=.6)
    assert changed.untreated_efficacy == pytest.approx(1 - .4 / .61)


@pytest.mark.parametrize(("coverage", "kind", "count", "cost"), [
    (1, "ITN", 278, 973.), (.6, "ITN", 167, 584.50),
    (1, "untreated", 278, 695.), (.6, "untreated", 167, 417.50),
    (0, "ITN", 0, 0.),
])
def test_t12_household_rounding_and_purchase_cost(coverage, kind, count, cost):
    assert net_cost(case(nets=True, c=coverage, net_type=kind)) == (count, cost)


def test_t13_smaller_steps_converge_at_200_days():
    cumulative = []
    for dt in (1., .5, .25):
        frame = simulate(case(dt=dt))
        np.testing.assert_array_equal(frame.day, np.arange(201))
        np.testing.assert_allclose(frame[J], frame[F].cumsum(), rtol=1e-12, atol=0)
        cumulative.append(frame[J].iloc[-1])
    coarse, medium, fine = cumulative
    assert 0 < abs(medium - fine) < abs(coarse - medium)


def test_t13_substeps_integrate_all_opening_flows_before_daily_output():
    # With two half-day steps, G at the first half-step seeds IM. F in the
    # second half-step uses that newly infected fraction, even on day one.
    frame = simulate(case(T=1, dt=.5))
    mid_h = 499 + .5 * (.000092 * 500 + .99983877 - .00001945 * 499)
    mid_s = 1 - .5 * 1.01001945
    mid_n = 500 + .5 * ((.000092 - .00001945) * 500 - .00016123)
    mid_im = .5 * .24 * 1000 / 501
    mid_m = 1000 - .5
    expected_f = .5 * .24 * mid_h * mid_im / mid_m
    expected_g = mid_im + .5 * .24 * (mid_m - mid_im) * mid_s / (mid_n + 1)
    assert frame[F].iloc[1] == pytest.approx(expected_f, rel=1e-12)
    assert frame[G].iloc[1] == pytest.approx(expected_g, rel=1e-12)
    assert frame[J].iloc[1] == pytest.approx(expected_f, rel=1e-12)


def test_t14_deterministic_export():
    p = case("combined_2000")
    metadata = {"exported_at": datetime(2026, 11, 28, tzinfo=timezone.utc), "version": "abc1234"}
    first = to_csv(p, simulate(p), **metadata).encode("utf-8")
    second = to_csv(p, simulate(p), **metadata).encode("utf-8")
    assert first == second
    assert b"2026-11-28" in first and b"abc1234" in first
    assert len([line for line in first.splitlines() if line and not line.startswith(b"#")]) == 2002


def test_t15_transmission_coefficient_and_cumulative_incidence():
    values = [.12, .18, .24, .30, .36]
    totals = [simulate(case("basic_2000", beta=value))[J].iloc[-1] for value in values]
    assert (np.diff(totals) > 0).all()


def test_t15_immunity_rate_and_final_immune_share():
    shares = []
    for rate in [.005, .01, .02, .05, .10]:
        last = simulate(case("basic_2000", kappa=rate)).iloc[-1]
        shares.append(last.I / last.N)
    assert (np.diff(shares) > 0).all()


def test_t16_runtime_nonfinite_guard():
    # In-range coefficients can still overflow a float during a long run.
    p = case(T=1400, b=1., beta=0., HM0=0)
    with pytest.raises(FloatingPointError, match="(?i)non-finite"):
        simulate(p)


@pytest.mark.parametrize("days", [200, 2000, 11500])
def test_t17_every_day_matches_independent_baseline_csv(days):
    frame = simulate(case(f"basic_{days}"))
    expected = pd.read_csv(GOLDEN / f"basic_{days}.csv.gz", float_precision="round_trip")
    np.testing.assert_array_equal(frame.day, expected.day)
    numeric = [*STOCKS, "N", "M", "J"]
    actual = frame.rename(columns={J: "J"})
    np.testing.assert_allclose(actual[numeric], expected[numeric], rtol=1e-9, atol=0)


# §8.2 gives HM to one decimal and J to the nearest whole event. H, S, I,
# Rm, N and IM are given to two decimals, except for the near-zero mosquito
# counts at day 11,500. Strings preserve the printed number of decimal places.
PROTOTYPE = {
    # H, S, I, Rm, N, HM, IM, J
    "basic_200": ("422.43", "57.54", "26.91", "0", "506.88", "345.8", "472.88", "2776"),
    "basic_2000": ("118.87", "6.09", "445.03", "0", "570.00", "106.1", "29.15", "46100"),
    "basic_11500": ("230.92", "8.03", "884.06", "0", "1123.02", None, None, "102428"),
    "relapse_2000": ("112.80", "8.68", "191.70", "261.51", "574.69", "98.8", "36.38", "16474"),
    "season_2000": ("121.17", "5.77", "443.08", "0", "570.03", "106.9", "27.10", "45903"),
    "itn60_2000": ("237.78", "8.11", "326.41", "0", "572.31", "107.5", "27.70", "33630"),
}


@pytest.mark.parametrize("preset", PROTOTYPE)
def test_prototype_endpoints(preset):
    frame = simulate(case(preset)).rename(columns={J: "J"})
    last = frame.iloc[-1]
    endpoints = pd.read_csv(GOLDEN / "endpoints.csv", index_col="preset", float_precision="round_trip")
    expected = endpoints.loc[preset]
    np.testing.assert_allclose(last[expected.index], expected, rtol=1e-9, atol=0)
    fields = ["H", "S", "I", "Rm", "N", "HM", "IM", "J"]
    for field, printed in zip(fields, PROTOTYPE[preset], strict=True):
        if printed is None:
            assert 0 < last[field] < .01
        else:
            precision = len(printed.partition(".")[2])
            assert f"{last[field]:.{precision}f}" == printed
    if preset == "basic_11500":
        # Fractional mosquitoes survive mathematically, so F stays positive.
        assert 0 < last.M < 1
        assert last[F] > 0
