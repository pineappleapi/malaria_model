"""Daily forward-Euler trajectories for the teaching model in paper §§3.1–3.6."""

from collections.abc import Callable
from math import isfinite
from typing import NamedTuple

import numpy as np
import pandas as pd

from .extensions import effective_beta, seasonal_factor, seasonal_rates
from .params import Params

State = tuple[float, float, float, float, float, float]  # H, S, I, Rm, HM, IM


class Flows(NamedTuple):
    """Counts transferred during one interval, including projection in paper §3.6."""

    new_infections_F: float
    new_mosq_infections_G: float
    births_H: float
    deaths_natural: float
    deaths_malaria: float
    recoveries: float
    immunised: float
    relapses: float
    births_M: float
    deaths_M: float
    human_clip: float
    mosquito_clip: float


def _make_step(params: Params) -> Callable[[State, float], tuple[State, tuple[float, ...]]]:
    """Bind constant coefficients for the simultaneous updates in paper §§3.3–3.6."""
    dt = params.dt
    b, mu, alpha, kappa = params.b, params.mu, params.alpha, params.kappa
    gamma, beta = params.recovery_rate, effective_beta(params)
    sick_out = gamma + kappa + alpha + mu
    relapse = params.relapse
    q, p = (params.q, params.p) if relapse else (0.0, 0.0)
    constant_rates = None if params.seasonality else (params.bm, params.dm)

    def advance(state: State, t: float) -> tuple[State, tuple[float, ...]]:
        """Advance one Euler interval from its starting stocks (paper §§3.3, 3.6)."""
        h, s, i, rm, hm, im = state
        n, m = h + s + i + rm, hm + im
        bm, dm = constant_rates or seasonal_rates(params, t)
        f = beta * (im / m) * h if m > 0 else 0.0
        g = beta * (s / (n + 1.0)) * hm
        births_h, births_m = b * n, bm * m
        recovery, immunity = gamma * s, kappa * s

        if relapse:
            exits = q * rm
            returns_h, relapses = (1.0 - p) * exits, p * exits
            rm_next = rm + dt * (recovery - (q + mu) * rm)
        else:
            returns_h, relapses, rm_next = recovery, 0.0, 0.0

        h_next = h + dt * (births_h + returns_h - mu * h - f)
        s_next = s + dt * (f + relapses - sick_out * s)
        i_next = i + dt * (immunity - mu * i)
        hm_next = hm + dt * (births_m - dm * hm - g)
        im_next = im + dt * (g - dm * im)

        # Check before clipping, since max(0, NaN) can silently return zero.
        if not (isfinite(h_next + s_next + i_next + rm_next) and isfinite(hm_next + im_next)):
            raise FloatingPointError(f"Non-finite population at day {t + dt:g}.")
        next_state = h_next, s_next, i_next, rm_next, hm_next, im_next
        human_clip = mosquito_clip = 0.0
        if min(next_state) < 0.0:
            human_clip = sum(-value for value in next_state[:4] if value < 0.0)
            mosquito_clip = sum(-value for value in next_state[4:] if value < 0.0)
            next_state = tuple(max(0.0, value) for value in next_state)

        flows = (
            dt * f, dt * g, dt * births_h, dt * mu * n, dt * alpha * s,
            dt * recovery, dt * immunity, dt * relapses, dt * births_m,
            dt * dm * m, human_clip, mosquito_clip,
        )
        return next_state, flows

    return advance


def step(params: Params, state: State, t: float = 0.0) -> tuple[State, Flows]:
    """Return stocks and integrated flows after one Δt from time t (paper §§3.3–3.6).

    State order is H, S, I, Rm, HM, IM. Rm is zero when remission is disabled.
    """
    if not params.relapse and state[3]:
        state = (state[0], state[1], state[2], 0.0, state[4], state[5])
    next_state, amounts = _make_step(params)(state, t)
    return next_state, Flows(*amounts)


def simulate(params: Params) -> pd.DataFrame:
    """Integrate paper §§3.3–3.6 and store days 0 through T, inclusive.

    Row d holds stocks and instantaneous rates at day d. Its flows sum the
    elapsed substeps since d−1. Day zero therefore has zero flows. Clipping
    records added mass and leaves the original flows intact (paper §3.6).
    """
    state = (params.H0, params.S0, params.I0, params.Rm0 if params.relapse else 0.0,
             params.HM0, params.IM0)
    rows = [state + (0.0,) * len(Flows._fields)]
    advance = _make_step(params)
    dt = params.dt
    substeps = round(1.0 / dt)

    for day in range(params.T):
        state, flows = advance(state, day)
        if substeps == 1:
            rows.append(state + flows)
        else:
            totals = list(flows)
            for substep in range(1, substeps):
                state, flows = advance(state, day + substep * dt)
                for index, amount in enumerate(flows):
                    totals[index] += amount
            rows.append(state + tuple(totals))

    names = ("H", "S", "I", "Rm", "HM", "IM", *Flows._fields)
    data = dict(zip(names, np.asarray(rows, dtype=float).T, strict=True))
    days = np.arange(params.T + 1)
    n = data["H"] + data["S"] + data["I"] + data["Rm"]
    m = data["HM"] + data["IM"]
    data.update(day=days, N=n, M=m)
    data["cum_infections_J"] = data["new_infections_F"].cumsum()
    data["cum_deaths"] = (data["deaths_natural"] + data["deaths_malaria"]).cumsum()
    if params.seasonality:
        scale = np.fromiter((seasonal_factor(t, params.phase_day) for t in days), float)
        data["bm_t"], data["dm_t"] = params.bm_max * scale, params.dm_max * scale
    else:
        data["bm_t"], data["dm_t"] = params.bm, params.dm
    data["beta_eff"] = effective_beta(params)
    data["clip_mass"] = (data["human_clip"] + data["mosquito_clip"]).cumsum()
    data["human_balance_residual"] = (
        np.diff(n, prepend=n[0]) - data["births_H"] + data["deaths_natural"]
        + data["deaths_malaria"] - data["human_clip"]
    )
    data["mosquito_balance_residual"] = (
        np.diff(m, prepend=m[0]) - data["births_M"] + data["deaths_M"] - data["mosquito_clip"]
    )
    if any(not np.isfinite(values).all() for values in data.values()):
        raise FloatingPointError("Non-finite daily total while accumulating the simulation.")
    # Keep the table in the published CSV order (PLAN §7.2), then append diagnostics.
    columns = (
        "day", "H", "S", "I", "Rm", "N", "HM", "IM", "M", *Flows._fields[:8],
        "cum_infections_J", "cum_deaths", "bm_t", "dm_t", "beta_eff", *Flows._fields[8:],
        "clip_mass", "human_balance_residual", "mosquito_balance_residual",
    )
    return pd.DataFrame(data, columns=columns)
