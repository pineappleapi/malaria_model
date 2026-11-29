"""Outcomes and comparisons for the teaching model in paper §3.6."""

import pandas as pd

from .extensions import net_cost
from .params import Params


def _warnings(params: Params, frame: pd.DataFrame) -> list[str]:
    """Check paper §3.6 clipping/balance and the population thresholds in PLAN §5."""
    warnings = list(params.warnings())
    clip = float(frame.clip_mass.iloc[-1])
    if clip > 0.5:
        warnings.append(f"Clipping added {clip:.6g} across the population stocks.")
    for label, total, residual in (
        ("Human", frame.N, frame.human_balance_residual),
        ("Mosquito", frame.M, frame.mosquito_balance_residual),
    ):
        below = frame.day[total < 1]
        if not below.empty:
            warnings.append(f"{label} population below 1 on day {int(below.iloc[0])}.")
        exceeded = frame.day[residual.abs() > 1e-6 * total.shift(1)]
        if not exceeded.empty:
            warnings.append(f"{label} balance residual exceeds tolerance on day {int(exceeded.iloc[0])}.")
    return warnings


def summarize(params: Params, frame: pd.DataFrame) -> dict:
    """Compute final shares, incidence, peak, deaths and diagnostics (paper §§3.5–3.6).

    Shares with an empty population are undefined (None). A tied sick peak is
    assigned to its earliest observed day. J includes only mosquito-borne events.
    """
    last = frame.iloc[-1]
    peak_row = frame.loc[frame.S.idxmax()]
    count, cost = net_cost(params)
    stocks = {f"final_{name}": float(last[name]) for name in ("H", "S", "I", "Rm", "HM", "IM", "N", "M")}
    shares = {
        f"final_{name}_share": float(last[name] / last.N) if last.N else None
        for name in ("H", "S", "I", "Rm")
    }
    return {
        **stocks,
        **shares,
        "final_IM_share": float(last.IM / last.M) if last.M else None,
        "J": float(last.cum_infections_J),
        "peak_S": float(peak_row.S),
        "peak_day": int(peak_row.day),
        "relapses": float(frame.relapses.sum()),
        "births": float(frame.births_H.sum()),
        "natural_deaths": float(frame.deaths_natural.sum()),
        "malaria_deaths": float(frame.deaths_malaria.sum()),
        "total_deaths": float(last.cum_deaths),
        "clip_mass": float(last.clip_mass),
        "max_human_balance_residual": float(frame.human_balance_residual.abs().max()),
        "max_mosquito_balance_residual": float(frame.mosquito_balance_residual.abs().max()),
        "net_count": count,
        "net_cost": cost,
        "warnings": _warnings(params, frame),
    }


def _non_net_dynamics(params: Params) -> tuple:
    """Identify active non-net conditions for the controlled comparison in paper §3.6."""
    return (
        params.H0, params.S0, params.I0, params.HM0, params.IM0, params.dt,
        params.b, params.mu, params.alpha, params.recovery_rate, params.kappa, params.beta,
        (params.Rm0, params.q, params.p) if params.relapse else None,
        (params.bm_max, params.dm_max, params.phase_day) if params.seasonality
        else (params.bm, params.dm),
    )


def compare(
    scenario_params: Params, scenario_frame: pd.DataFrame,
    reference_params: Params, reference_frame: pd.DataFrame,
) -> dict:
    """Compare same-horizon J and isolate net acquisition cost per event averted (paper §3.6)."""
    if scenario_params.T != reference_params.T:
        raise ValueError("Scenario and reference must use the same horizon T.")
    scenario_j = float(scenario_frame.cum_infections_J.iloc[-1])
    reference_j = float(reference_frame.cum_infections_J.iloc[-1])
    delta = scenario_j - reference_j
    averted = reference_j - scenario_j
    _, cost = net_cost(scenario_params)
    comparable_nets = (
        scenario_params.nets and not reference_params.nets
        and _non_net_dynamics(scenario_params) == _non_net_dynamics(reference_params)
    )
    return {
        "delta_J": delta,
        "percent_change_J": 100.0 * (delta / reference_j) if reference_j else None,
        "infections_averted": averted,
        "cost_per_infection_averted": cost / averted if comparable_nets and cost > 0 and averted > 0 else None,
    }
