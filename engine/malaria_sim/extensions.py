"""Seasonal mosquito rates and bed-net assumptions from paper §§3.4–3.5."""

from decimal import Decimal
from math import ceil, cos, tau

from .params import Params


def seasonal_factor(t: float, phase_day: float = 0.0) -> float:
    """Return a(t) in paper §3.4, peaking on phase_day of the 365-day cycle."""
    offset = (t % 365.0) - (phase_day % 365.0)
    return (1.0 + cos(tau * offset / 365.0)) / 2.0


def seasonal_rates(params: Params, t: float) -> tuple[float, float]:
    """Return mosquito birth and death rates at the given instant (paper §3.4)."""
    if not params.seasonality:
        return params.bm, params.dm
    factor = seasonal_factor(t, params.phase_day)
    return params.bm_max * factor, params.dm_max * factor


def effective_beta(params: Params) -> float:
    """Apply the selected net efficacy to both transmission flows (paper §3.5)."""
    if not params.nets:
        return params.beta
    efficacy = params.e_itn if params.net_type == "ITN" else params.untreated_efficacy
    return params.beta * (1.0 - efficacy * params.c)


def net_cost(params: Params) -> tuple[int, float]:
    """Return the rounded household net count and one-time purchase cost (paper §3.5)."""
    if not params.nets:
        return 0, 0.0
    households = ceil(params.initial_humans / params.h)
    nets_per_household = ceil(params.h / params.k)
    # A decimal coverage such as 0.14 must cover exactly 14 of 100 nets.
    count = ceil(households * nets_per_household * Decimal(str(params.c)))
    unit_price = params.u_itn if params.net_type == "ITN" else params.u_unt
    return count, count * unit_price
