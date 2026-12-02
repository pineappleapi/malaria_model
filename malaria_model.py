"""Discrete-time malaria transmission model: standalone script.

Paula Sophia V. Macalindong and Genesis B. Makabenta
Final Project in Computational Science, De La Salle University-Dasmarinas

This single file implements the model in the paper (Sections 3.2-3.6) using
the same equations and default inputs as the full simulator in engine/:

  * the basic village model from the Chapter 14 handout (Gordon & Guilfoos),
  * optional remission with relapse (17% of exits from remission),
  * optional seasonal mosquito birth and death rates,
  * optional bed nets (insecticide-treated or untreated) with purchase cost.

Each day is one forward Euler step (dt = 1). All flows are computed from the
stocks at the start of the day and applied together. A stock that would go
negative is set to zero and the added amount is recorded as "clip".

Usage (Python 3.9+, standard library only; matplotlib is optional):

    python malaria_model.py            # print every table in the paper
    python malaria_model.py --plot     # also show the population plots
"""

from __future__ import annotations

import argparse
import math
from dataclasses import dataclass, replace
from decimal import Decimal


# ---------------------------------------------------------------------------
# Inputs (paper Table 1)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Params:
    # Switches for the optional components
    relapse: bool = False
    seasonality: bool = False
    nets: bool = False

    # Starting stocks
    H0: float = 499.0      # healthy humans
    S0: float = 1.0        # sick humans
    I0: float = 0.0        # immune humans
    Rm0: float = 0.0       # humans in remission (relapse runs only)
    HM0: float = 1000.0    # healthy mosquitoes
    IM0: float = 0.0       # infected mosquitoes

    # Daily rates from the handout
    b: float = 0.000092        # human birth rate
    mu: float = 0.00001945     # natural human death rate
    alpha: float = 0.00016123  # malaria death rate
    kappa: float = 0.01        # immunity rate
    beta: float = 0.24         # bite (transmission) rate
    bm: float = 0.01           # mosquito birth rate
    dm: float = 0.011          # mosquito death rate

    # Remission and relapse (optional addition 1)
    q: float = 1 / 30          # rate of leaving remission (30-day residence)
    p: float = 0.17            # share of remission exits that relapse

    # Seasonal mosquito rates (optional addition 2)
    bm_max: float = 0.02
    dm_max: float = 0.022
    phase_day: float = 0.0

    # Bed nets (optional addition 3)
    net_type: str = "ITN"      # "ITN" (insecticide-treated) or "untreated"
    e_itn: float = 0.5         # 50% fewer episodes than no nets
    c: float = 1.0             # coverage: share of people covered and using nets
    h: float = 3.6             # Ghana average household size
    k: float = 2               # people covered by one net
    u_itn: float = 3.50        # US$ per insecticide-treated net
    u_unt: float = 2.50        # US$ per untreated net

    T: int = 200               # number of days to simulate

    @property
    def gamma(self) -> float:
        """Recovery rate: the handout's convention, 1 - malaria death rate."""
        return 1 - self.alpha

    @property
    def e_untreated(self) -> float:
        """Untreated-net efficacy implied by ITNs giving 39% fewer episodes than untreated nets."""
        return 1 - (1 - self.e_itn) / (1 - 0.39)


# ---------------------------------------------------------------------------
# Extension functions (paper Sections 3.4-3.5, Equations 5-6)
# ---------------------------------------------------------------------------

def seasonal_factor(t: float, phase_day: float = 0.0) -> float:
    """a(t) = [1 + cos(2*pi*(t - phase)/365)] / 2, which stays between 0 and 1."""
    offset = (t % 365.0) - (phase_day % 365.0)
    return (1.0 + math.cos(2 * math.pi * offset / 365.0)) / 2.0


def mosquito_rates(p: Params, t: float) -> tuple[float, float]:
    """Mosquito birth and death rates on day t."""
    if not p.seasonality:
        return p.bm, p.dm
    a = seasonal_factor(t, p.phase_day)
    return p.bm_max * a, p.dm_max * a


def effective_beta(p: Params) -> float:
    """Nets scale the bite rate in both infection flows: beta * (1 - efficacy * coverage)."""
    if not p.nets:
        return p.beta
    efficacy = p.e_itn if p.net_type == "ITN" else p.e_untreated
    return p.beta * (1.0 - efficacy * p.c)


def net_cost(p: Params) -> tuple[int, float]:
    """Nets bought for the starting village and their one-time cost (Equation 6)."""
    if not p.nets:
        return 0, 0.0
    people = p.H0 + p.S0 + p.I0 + (p.Rm0 if p.relapse else 0.0)
    households = math.ceil(people / p.h)
    nets_per_household = math.ceil(p.h / p.k)
    count = math.ceil(households * nets_per_household * Decimal(str(p.c)))
    price = p.u_itn if p.net_type == "ITN" else p.u_unt
    return count, count * price


# ---------------------------------------------------------------------------
# The model (paper Section 3.3, Equations 1-4)
# ---------------------------------------------------------------------------

def simulate(p: Params) -> list[dict]:
    """Return one record per day, 0..T, with stocks and that day's flows."""
    beta = effective_beta(p)
    gamma, kappa, alpha, mu = p.gamma, p.kappa, p.alpha, p.mu
    q, relapse_share = (p.q, p.p) if p.relapse else (0.0, 0.0)

    H, S, I, Rm = p.H0, p.S0, p.I0, (p.Rm0 if p.relapse else 0.0)
    HM, IM = p.HM0, p.IM0
    J = deaths_malaria = deaths_natural = relapses_total = clip_total = 0.0
    days = [dict(day=0, H=H, S=S, I=I, Rm=Rm, HM=HM, IM=IM, F=0.0, G=0.0,
                 J=0.0, malaria_deaths=0.0, natural_deaths=0.0, relapses=0.0, clip=0.0)]

    for t in range(p.T):
        N, M = H + S + I + Rm, HM + IM
        bm, dm = mosquito_rates(p, t)

        # Equation 1: new infections in people (F) and in mosquitoes (G)
        F = beta * H * (IM / M) if M > 0 else 0.0
        G = beta * HM * S / (N + 1.0)

        recover, immune = gamma * S, kappa * S
        if p.relapse:
            exits = q * Rm
            back_to_healthy, relapses = (1 - relapse_share) * exits, relapse_share * exits
            Rm_next = Rm + recover - (q + mu) * Rm          # Equation 3
        else:
            back_to_healthy, relapses, Rm_next = recover, 0.0, 0.0

        # Equations 2-4 with dt = 1 day
        H_next = H + p.b * N + back_to_healthy - mu * H - F
        S_next = S + F + relapses - (gamma + kappa + alpha + mu) * S
        I_next = I + immune - mu * I
        HM_next = HM + bm * M - dm * HM - G
        IM_next = IM + G - dm * IM

        new = [H_next, S_next, I_next, Rm_next, HM_next, IM_next]
        clip_total += sum(-x for x in new if x < 0)
        H, S, I, Rm, HM, IM = (max(0.0, x) for x in new)

        J += F
        deaths_malaria += alpha * days[-1]["S"]   # uses the sick count at the start of the day
        deaths_natural += mu * N
        relapses_total += relapses
        days.append(dict(day=t + 1, H=H, S=S, I=I, Rm=Rm, HM=HM, IM=IM, F=F, G=G, J=J,
                         malaria_deaths=deaths_malaria, natural_deaths=deaths_natural,
                         relapses=relapses_total, clip=clip_total))
    return days


def summarize(p: Params, days: list[dict]) -> dict:
    """Final counts, shares, peak sickness and totals used in the paper's tables."""
    last = days[-1]
    N = last["H"] + last["S"] + last["I"] + last["Rm"]
    M = last["HM"] + last["IM"]
    peak = max(days, key=lambda d: d["S"])   # max() keeps the earliest day on ties
    nets, cost = net_cost(p)
    return dict(
        H=last["H"], S=last["S"], I=last["I"], Rm=last["Rm"], N=N,
        HM=last["HM"], IM=last["IM"], M=M,
        healthy_share=last["H"] / N, sick_share=last["S"] / N, immune_share=last["I"] / N,
        infected_mosquito_share=last["IM"] / M if M > 0 else 0.0,
        peak_sick=peak["S"], peak_day=peak["day"], J=last["J"],
        malaria_deaths=last["malaria_deaths"], natural_deaths=last["natural_deaths"],
        relapses=last["relapses"], clip=last["clip"], nets=nets, cost=cost,
    )


# ---------------------------------------------------------------------------
# Reports: the runs behind the paper's tables
# ---------------------------------------------------------------------------

def table(title: str, header: list[str], rows: list[list]) -> None:
    widths = [max(len(str(x)) for x in col) for col in zip(header, *rows)]
    print("\n" + title)
    print("  ".join(h.rjust(w) for h, w in zip(header, widths)))
    print("  ".join("-" * w for w in widths))
    for row in rows:
        print("  ".join(str(x).rjust(w) for x, w in zip(row, widths)))


def run(p: Params) -> dict:
    return summarize(p, simulate(p))


def report() -> None:
    base = Params()

    # Basic model at 200, 2,000 and 11,500 days (paper Table 2)
    runs = {T: run(replace(base, T=T)) for T in (200, 2000, 11500)}
    rows = []
    for label, key, fmt in [
        ("Healthy humans", "H", ".2f"), ("Sick humans", "S", ".2f"), ("Immune humans", "I", ".2f"),
        ("Total humans", "N", ".2f"), ("Healthy mosquitoes", "HM", ".2f"),
        ("Infected mosquitoes", "IM", ".2f"), ("Total mosquitoes", "M", ".2f"),
        ("Healthy / humans (%)", "healthy_share", "%"), ("Sick / humans (%)", "sick_share", "%"),
        ("Immune / humans (%)", "immune_share", "%"),
        ("Infected / mosquitoes (%)", "infected_mosquito_share", "%"),
        ("Peak sick", "peak_sick", ".2f"), ("Day of peak", "peak_day", "d"),
        ("New infections J", "J", ",.0f"), ("Malaria deaths", "malaria_deaths", ".2f"),
    ]:
        cells = [f"{runs[T][key] * 100:.1f}" if fmt == "%" else format(runs[T][key], fmt) for T in runs]
        rows.append([label, *cells])
    table("Basic model (Table 2)", ["Quantity", "200 d", "2,000 d", "11,500 d"], rows)

    # Sensitivity to bite rate and immunity rate at 2,000 days (Tables 3-4)
    for name, values in (("beta", [0.12, 0.18, 0.24, 0.30, 0.36]),
                         ("kappa", [0.005, 0.01, 0.02, 0.05, 0.1])):
        rows = []
        for v in values:
            s = run(replace(base, T=2000, **{name: v}))
            rows.append([v, f"{s['J']:,.0f}", f"{s['peak_sick']:.2f}", s["peak_day"],
                         f"{s['immune_share'] * 100:.1f}", f"{s['infected_mosquito_share'] * 100:.1f}"])
        label = "Bite rate" if name == "beta" else "Immunity rate"
        table(f"{label} sweep at 2,000 days", [name, "J", "Peak sick", "Peak day", "Immune %", "Inf. mosq. %"], rows)

    # Optional components at 2,000 days (Table 5)
    scenarios = {
        "Baseline": replace(base, T=2000),
        "Remission": replace(base, T=2000, relapse=True),
        "Seasonal": replace(base, T=2000, seasonality=True),
        "ITN 60%": replace(base, T=2000, nets=True, c=0.6),
        "ITN 100%": replace(base, T=2000, nets=True, c=1.0),
        "Untreated 60%": replace(base, T=2000, nets=True, net_type="untreated", c=0.6),
        "Combined": replace(base, T=2000, relapse=True, seasonality=True, nets=True, c=0.6),
    }
    results = {name: run(p) for name, p in scenarios.items()}
    J0 = results["Baseline"]["J"]
    rows = [[name, f"{s['J']:,.0f}", f"{s['J'] - J0:,.0f}", f"{(s['J'] - J0) / J0 * 100:.1f}",
             f"{s['malaria_deaths']:.2f}", f"{s['immune_share'] * 100:.1f}", f"{s['relapses']:,.0f}"]
            for name, s in results.items()]
    table("Optional components at 2,000 days (Table 5)",
          ["Scenario", "J", "Change J", "Change %", "Malaria deaths", "Immune %", "Relapses"], rows)

    # Net cost and infections averted against a matched no-net run (Table 7)
    reference_for = {"ITN 60%": "Baseline", "ITN 100%": "Baseline", "Untreated 60%": "Baseline"}
    combined_reference = run(replace(scenarios["Combined"], nets=False))
    rows = []
    for name in ("ITN 60%", "ITN 100%", "Untreated 60%", "Combined"):
        s = results[name]
        ref = combined_reference if name == "Combined" else results[reference_for[name]]
        averted = ref["J"] - s["J"]
        rows.append([name, s["nets"], f"{s['cost']:.2f}", f"{averted:,.1f}", f"{s['cost'] / averted:.4f}"])
    table("Bed-net cost and infections averted at 2,000 days (Table 7)",
          ["Net scenario", "Nets", "Cost (USD)", "Averted", "USD per infection"], rows)

    print(f"\nClipped mass at dt = 1 day: {runs[200]['clip']:.5f} people (first-day sick outflow > 1).")


def plot(T: int = 2000) -> None:
    """Handout plots: each human group and the mosquito population over time."""
    import matplotlib.pyplot as plt

    days = simulate(Params(T=T))
    t = [d["day"] for d in days]
    fig, (top, bottom) = plt.subplots(2, 1, sharex=True, figsize=(8, 6))
    for key, label, colour in (("H", "Healthy", "tab:green"), ("S", "Sick", "tab:orange"), ("I", "Immune", "tab:blue")):
        top.plot(t, [d[key] for d in days], label=label, color=colour)
    top.set_ylabel("People")
    top.legend()
    for key, label, colour in (("HM", "Healthy", "tab:green"), ("IM", "Infected", "tab:orange")):
        bottom.plot(t, [d[key] for d in days], label=label, color=colour, linestyle="--")
    bottom.set_ylabel("Mosquitoes")
    bottom.set_xlabel("Day")
    bottom.legend()
    fig.suptitle(f"Basic malaria model, {T:,} days")
    fig.tight_layout()
    plt.show()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--plot", action="store_true", help="show the population plots (needs matplotlib)")
    parser.add_argument("--days", type=int, default=2000, help="horizon for --plot (default 2000)")
    args = parser.parse_args()
    report()
    if args.plot:
        plot(args.days)
