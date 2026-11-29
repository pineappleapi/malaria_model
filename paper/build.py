"""Recompute tables, verify specification tests, and typeset the ACM-format paper."""

import argparse
import csv
import inspect
from pathlib import Path
import shutil
import subprocess

from malaria_sim import extensions, model
from malaria_sim.report import generate_report
from verify import verify


PAPER = Path(__file__).resolve().parent
GENERATED = PAPER / "generated"


def safe(text):
    return str(text).replace("%", r"\%").replace("_", r"\_")


def read_table(name):
    with (GENERATED / f"{name}.csv").open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def tabular(name, headers, rows, align):
    def cells(values):
        return " & ".join(str(v) for v in values) + r" \\"

    text = [
        r"\begin{tabular}{@{}" + align + r"@{}}",
        r"\toprule",
        cells(headers),
        r"\midrule",
        *(cells(row) for row in rows),
        r"\bottomrule",
        r"\end{tabular}",
    ]
    (GENERATED / f"tab-{name}.tex").write_text("\n".join(text) + "\n", encoding="utf-8")


def number(row, key, decimals=1, scale=1):
    return f"{float(row[key]) * scale:,.{decimals}f}"


def typeset_data():
    base = read_table("baseline")
    stocks = [
        ("Healthy humans", "final_H"),
        ("Sick humans", "final_S"),
        ("Immune humans", "final_I"),
        ("Total humans", "final_N"),
        ("Healthy mosquitoes", "final_HM"),
        ("Infected mosquitoes", "final_IM"),
        ("Total mosquitoes", "final_M"),
        ("Healthy / humans (\\%)", "final_H_share"),
        ("Sick / humans (\\%)", "final_S_share"),
        ("Immune / humans (\\%)", "final_I_share"),
        ("Infected / mosquitoes (\\%)", "final_IM_share"),
        ("Peak sick", "peak_S"),
        ("Day of peak", "peak_day"),
        ("New events $J$", "J"),
        ("Natural deaths", "natural_deaths"),
        ("Malaria deaths", "malaria_deaths"),
        ("All deaths", "total_deaths"),
    ]
    rows = []
    for label, key in stocks:
        values = []
        for row in base:
            v = float(row[key])
            digits = 5 if 0 < v < 0.02 and "share" not in key else 2
            digits = 0 if key in ("peak_day", "J") else digits
            values.append(number(row, key, digits, 100 if "share" in key else 1))
        rows.append([label, *values])
    tabular("baseline", ["Quantity", "200 d", "2,000 d", "11,500 d"], rows, "lrrr")
    for name, symbol in (("beta", r"$\beta$"), ("kappa", r"$\kappa$")):
        rows = [
            [
                r[name],
                number(r, "J", 0),
                number(r, "peak_S"),
                r["peak_day"],
                number(r, "final_I_share", 1, 100),
                number(r, "final_IM_share", 2, 100),
            ]
            for r in read_table(name)
        ]
        tabular(
            name,
            [symbol, "$J$", "Peak $S$", "Day", r"$I/N$ \%", r"$IM/M$ \%"],
            rows,
            "rrrrrr",
        )
    rows = [
        [
            safe(r["scenario"]),
            number(r, "J", 0),
            number(r, "delta_J", 0),
            number(r, "percent_change", 1),
            number(r, "malaria_deaths", 2),
            number(r, "final_I_share", 1, 100),
            number(r, "relapses", 0),
        ]
        for r in read_table("extensions")
    ]
    tabular(
        "extensions",
        [
            "Scenario",
            "$J$",
            "$\Delta J$",
            r"$\Delta$ \%",
            "Malaria deaths",
            r"$I/N$ \%",
            "Relapses",
        ],
        rows,
        "lrrrrrr",
    )
    rows = [
        [
            safe(r["scenario"]),
            r["reference"],
            r["nets"],
            number(r, "cost_USD", 2),
            number(r, "averted_events", 1),
            number(r, "cost_per_event_USD", 4),
        ]
        for r in read_table("net_costs")
    ]
    tabular(
        "costs",
        [
            "Net scenario",
            "Matched no-net reference",
            "Nets",
            "Cost (USD)",
            "Averted events",
            "USD/event",
        ],
        rows,
        "llrrrr",
    )
    rows = [
        [
            r["varied"],
            r["duration_days"],
            r["p"],
            number(r, "J", 0),
            number(r, "relapses", 0),
            number(r, "final_Rm", 1),
        ]
        for r in read_table("remission")
    ]
    tabular(
        "remission",
        ["Varied", "$1/q$ (d)", "$p$", "$J$", "Relapses", "Final $R_m$"],
        rows,
        "lrrrrr",
    )
    rows = []
    checks = read_table("convergence")
    for horizon in (200, 2000, 11500):
        series = [r for r in checks if r["days"] == str(horizon)]
        for r in series:
            rows.append(
                [
                    f"{horizon:,}",
                    r["dt"],
                    number(r, "J", 2),
                    number(r, "clip_mass", 5),
                    f"{float(r['max_human_residual']):.1e}",
                    f"{float(r['max_mosquito_residual']):.1e}",
                ]
            )
    tabular(
        "convergence",
        ["Days", r"$\Delta t$", "$J$", "Clip", "$|r_N|$", "$|r_M|$"],
        rows,
        "rrrrrr",
    )
    rows = [
        [r["test"], r["check"], r["cases"], r["result"]]
        for r in read_table("verification")
    ]
    tabular(
        "verification", ["ID", "Acceptance criterion", "Cases", "Result"], rows, "llrr"
    )

    # Display source as compiled. Only docstrings/comments contain non-ASCII characters.
    translations = str.maketrans(
        {
            "Δ": "delta ",
            "§": "sec. ",
            "–": "-",
            "−": "-",
            "γ": "gamma",
            "κ": "kappa",
            "β": "beta",
            "α": "alpha",
            "μ": "mu",
            "Σ": "sum",
        }
    )
    for name, functions in {
        "core": (model._make_step, model.step, model.simulate),
        "extensions": (
            extensions.seasonal_factor,
            extensions.seasonal_rates,
            extensions.effective_beta,
            extensions.net_cost,
        ),
    }.items():
        source = "\n\n".join(
            inspect.getsource(f).translate(translations) for f in functions
        )
        (GENERATED / f"{name}.py").write_text(source, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--prepare-only",
        action="store_true",
        help="regenerate figures, tables and source listings without compiling TeX",
    )
    args = parser.parse_args()
    generate_report(GENERATED)
    # Refresh the evidence against this checkout; a failing acceptance case stops the build.
    verify(GENERATED / "verification.csv")
    typeset_data()
    if not args.prepare_only:
        for screenshot in ("dashboard.png", "comparison.png"):
            if not (PAPER / "assets" / screenshot).is_file():
                parser.error(
                    f"Missing recorded interface screenshot: assets/{screenshot}"
                )
        tectonic = shutil.which("tectonic")
        if tectonic is None:
            parser.error(
                "Install Tectonic or compile paper.tex with an acmart-enabled LaTeX installation."
            )
        subprocess.run([tectonic, "paper.tex"], cwd=PAPER, check=True)


if __name__ == "__main__":
    main()
