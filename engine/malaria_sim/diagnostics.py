"""Optional time-step checks for the Euler scheme in paper §3.6."""

from .model import simulate
from .params import Params


def convergence_warning(params: Params, cumulative: float) -> str | None:
    """Compare day-T cumulative infections at Δt and Δt/2 (paper §3.6, PLAN §2.4)."""
    half_step = params.dt / 2
    if params.T * round(1 / half_step) > 2_000_000:
        return "Time-step check skipped: the finer run exceeds two million steps."
    # A half step is internal to this diagnostic, including for the smallest selectable Δt.
    finer = params.model_copy(update={"dt": half_step})
    try:
        refined = float(simulate(finer).cum_infections_J.iloc[-1])
    except ArithmeticError:
        return "Time-step check unavailable: the finer run exceeded the numerical range."
    if refined == cumulative:
        return None
    if refined == 0:
        return "Time-step sensitivity: halving the step gives zero cumulative infections."
    relative = abs(cumulative - refined) / abs(refined)
    if relative > 0.02:
        return (f"Time-step sensitivity: cumulative infections differ by {relative:.2%} "
                f"relative to the finer run at Δt = {half_step:g} days.")
    return None
