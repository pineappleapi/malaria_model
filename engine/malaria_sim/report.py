"""Reproduce the fixed classroom comparisons and numerical checks from paper §§4–6."""

from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import shutil
import sysconfig

import pandas as pd

from .export import engine_version
from .metrics import compare, summarize
from .model import simulate
from .params import PRESETS, Params, get_preset


ASSETS = Path(__file__).with_name("assets")
BASE = "basic_2000"
HORIZONS = (200, 2000, 11500)
LABELS = {
    BASE: "Baseline",
    "relapse_2000": "Remission",
    "season_2000": "Seasonal",
    "itn60_2000": "ITN 60%",
    "itn100_2000": "ITN 100%",
    "untreated60_2000": "Untreated 60%",
    "combined_2000": "Combined",
}
SWEEPS = {
    "beta": (0.12, 0.18, 0.24, 0.30, 0.36),
    "kappa": (0.005, 0.01, 0.02, 0.05, 0.10),
}
METRICS = ("J", "peak_S", "peak_day", "final_I_share", "final_IM_share")


def _colors():
    """Read the common interface/print palette from the checkout or installed data."""
    source = Path(__file__).resolve().parents[2] / "web/src/theme/tokens.json"
    if not source.is_file():
        source = Path(sysconfig.get_path("data")) / "share/malaria_sim/tokens.json"
    tokens = json.loads(source.read_text(encoding="utf-8"))
    names = {
        "H": "healthy",
        "HM": "healthy",
        "S": "sick",
        "IM": "sick",
        "I": "immune",
        "Rm": "remission",
        "accent": "accent",
        "text": "text-1",
        "muted": "text-2",
        "bg": "bg-2",
        "grid": "line",
    }
    return {key: tokens[name] for key, name in names.items()}


def _variant(base: Params, **changes) -> Params:
    """Validate each one-at-a-time variant of the paper §3 parameters."""
    return Params.model_validate({**base.model_dump(), **changes})


def _tables():
    """Run the published scenarios using the original §3 model and comparison code."""
    frames = {key: simulate(params) for key, params in PRESETS.items()}
    metrics = {key: summarize(PRESETS[key], frame) for key, frame in frames.items()}
    tables = defaultdict(list)
    for days in HORIZONS:
        key = f"basic_{days}"
        stats, frame = metrics[key], frames[key]
        row = {"days": days, **{k: v for k, v in stats.items() if k != "warnings"}}
        first_below = frame.loc[frame.M < 1, "day"]
        row["first_M_below_one"] = (
            int(first_below.iloc[0]) if len(first_below) else None
        )
        row["last_daily_events"] = frame.new_infections_F.iloc[-1]
        tables["baseline"].append(row)
        for dt in (1.0, 0.5, 0.25, 0.1):
            params = _variant(PRESETS[key], dt=dt)
            run = frame if dt == 1 else simulate(params)
            result = summarize(params, run)
            tables["convergence"].append(
                {
                    "days": days,
                    "dt": dt,
                    "J": result["J"],
                    "clip_mass": result["clip_mass"],
                    "max_human_residual": result["max_human_balance_residual"],
                    "max_mosquito_residual": result["max_mosquito_balance_residual"],
                }
            )
    base = PRESETS[BASE]
    for key, label in LABELS.items():
        stats = metrics[key]
        diffs = compare(PRESETS[key], frames[key], base, frames[BASE])
        tables["extensions"].append(
            {
                "scenario": label,
                "J": stats["J"],
                "delta_J": diffs["delta_J"],
                "percent_change": diffs["percent_change_J"],
                "malaria_deaths": stats["malaria_deaths"],
                "final_I_share": stats["final_I_share"],
                "relapses": stats["relapses"],
            }
        )
        if PRESETS[key].nets:
            # Keep all active non-net switches fixed when attributing effects to nets (§3.6).
            control = _variant(PRESETS[key], nets=False)
            control_frame = (
                simulate(control)
                if control.relapse or control.seasonality
                else frames[BASE]
            )
            matched = compare(PRESETS[key], frames[key], control, control_frame)
            tables["net_costs"].append(
                {
                    "scenario": label,
                    "reference": "Remission + seasonal"
                    if control.relapse
                    else "Baseline",
                    "net_type": PRESETS[key].net_type,
                    "coverage": PRESETS[key].c,
                    "nets": stats["net_count"],
                    "cost_USD": stats["net_cost"],
                    "averted_events": matched["infections_averted"],
                    "cost_per_event_USD": matched["cost_per_infection_averted"],
                }
            )
    for name, values in SWEEPS.items():
        for value in values:
            params = _variant(base, **{name: value})
            stats = summarize(params, simulate(params))
            tables[name].append({name: value, **{k: stats[k] for k in METRICS}})
    remission = get_preset("relapse_2000")
    for name, values in (
        ("q", (1 / 14, 1 / 30, 1 / 60, 1 / 90)),
        ("p", (0.0, 0.17, 0.34)),
    ):
        for value in values:
            params = _variant(remission, **{name: value})
            stats = summarize(params, simulate(params))
            tables["remission"].append(
                {
                    "varied": name,
                    "duration_days": 1 / params.q,
                    "p": params.p,
                    "J": stats["J"],
                    "relapses": stats["relapses"],
                    "final_Rm": stats["final_Rm"],
                }
            )
    return {name: pd.DataFrame(rows) for name, rows in tables.items()}, frames


def _figures(out, tables, frames):
    """Make print-ready plots of the same daily series and tables used in §5."""
    import matplotlib as mpl
    from matplotlib import font_manager
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure

    font_manager.fontManager.addfont(ASSETS / "Poppins-Regular.ttf")
    colors = _colors()
    theme = {
        "font.family": "Poppins",
        "font.size": 8,
        "text.color": colors["text"],
        "axes.labelcolor": colors["text"],
        "xtick.color": colors["text"],
        "ytick.color": colors["text"],
        "axes.facecolor": colors["bg"],
        "figure.facecolor": colors["bg"],
        "axes.edgecolor": colors["muted"],
        "grid.color": colors["grid"],
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.formatter.use_mathtext": False,
        "axes.unicode_minus": False,
        "lines.linewidth": 1.8,
        "legend.frameon": False,
    }

    def figure(rows=1, cols=1, width=6.7, height=2.55):
        fig = Figure(figsize=(width, height), layout="constrained")
        FigureCanvasAgg(fig)
        axes = fig.subplots(rows, cols, squeeze=False)
        for ax in axes.flat:
            ax.grid(axis="y", linewidth=0.7)
            ax.set_axisbelow(True)
            ax.margins(x=0)
            ax.tick_params(width=0.7, length=3)
        return fig, axes

    def finish(fig, name):
        fig.savefig(
            out / f"{name}.png", dpi=220, metadata={"Software": "Malaria Simulator"}
        )
        fig.clear()

    with mpl.rc_context(theme):
        fig, axes = figure(2, 2, height=4.25)
        for column, horizon in enumerate((200, 2000)):
            frame = frames[f"basic_{horizon}"]
            for row, entries in enumerate(
                (
                    (("H", "Healthy"), ("S", "Sick"), ("I", "Immune")),
                    (("HM", "Healthy"), ("IM", "Infected")),
                )
            ):
                ax = axes[row, column]
                for stock, label in entries:
                    ax.plot(
                        frame.day,
                        frame[stock],
                        label=label,
                        color=colors[stock],
                        linestyle="--" if row else "-",
                    )
                ax.set_ylim(bottom=0)
                ax.set_ylabel("Mosquitoes" if row else "People")
                if not row:
                    ax.set_title(f"First {horizon:,} days")
                if row:
                    ax.set_xlabel("Simulated day")
                ax.legend(
                    ncols=len(entries),
                    loc="upper right",
                    fontsize=7,
                    handlelength=1.4,
                    columnspacing=0.8,
                )
        finish(fig, "populations")

        fig, axes = figure(1, 2, height=2.6)
        baseline = frames[BASE]
        ax, bx = axes[0]
        for data, label, color, style in (
            (baseline, "Baseline", colors["muted"], "--"),
            (frames["season_2000"], "Seasonal", colors["accent"], "-"),
        ):
            ax.plot(
                data.day,
                data.new_infections_F,
                label=label,
                color=color,
                linestyle=style,
            )
        for key, color, style in (
            (BASE, colors["muted"], "--"),
            ("itn60_2000", colors["accent"], "-"),
            ("itn100_2000", colors["text"], ":"),
            ("untreated60_2000", colors["muted"], "-."),
        ):
            data = frames[key]
            bx.plot(
                data.day,
                data.cum_infections_J / 1000,
                label=LABELS[key],
                color=color,
                linestyle=style,
            )
        ax.set_ylabel("New events per day")
        bx.set_ylabel("Cumulative events (thousands)")
        for panel in (ax, bx):
            panel.set_xlabel("Simulated day")
            panel.legend(fontsize=7)
            panel.set_ylim(bottom=0)
        finish(fig, "extensions")

        fig, axes = figure(2, 2, height=3.85)
        for col, (name, xlabel) in enumerate(
            (
                ("beta", "Bite coefficient (per day)"),
                ("kappa", "Immunity rate (per day)"),
            )
        ):
            data = tables[name]
            for row, (measure, scale, label) in enumerate(
                (
                    ("J", 1 / 1000, "Events (thousands)"),
                    ("final_I_share", 100, "Final immune (%)"),
                )
            ):
                ax = axes[row, col]
                ax.plot(
                    data[name],
                    data[measure] * scale,
                    color=colors["accent"],
                    marker="o",
                    ms=4,
                )
                if row:
                    ax.set_xlabel(xlabel)
                ax.set_ylabel(label)
                ax.set_ylim(bottom=0)
                ax.margins(x=0.08)
        finish(fig, "sensitivity")

        fig, axes = figure(width=6.7, height=1.62)
        ax = axes[0, 0]
        ax.set(xlim=(0, 1), ylim=(0, 1))
        ax.set_axis_off()
        positions = {
            "Python engine": (0.14, 0.53),
            "FastAPI": (0.47, 0.76),
            "React interface": (0.83, 0.76),
            "Report CLI": (0.47, 0.27),
            "Tables and figures": (0.83, 0.27),
        }
        for first, second in (
            ("Python engine", "FastAPI"),
            ("FastAPI", "React interface"),
            ("Python engine", "Report CLI"),
            ("Report CLI", "Tables and figures"),
        ):
            ax.annotate(
                "",
                xy=positions[second],
                xytext=positions[first],
                arrowprops={
                    "arrowstyle": "-|>",
                    "color": colors["muted"],
                    "shrinkA": 36,
                    "shrinkB": 44,
                    "linewidth": 1.5,
                },
            )
        for label, (x, y) in positions.items():
            ax.text(
                x,
                y,
                label,
                ha="center",
                va="center",
                fontsize=10,
                bbox={
                    "boxstyle": "round,pad=.5",
                    "fc": colors["bg"],
                    "ec": colors["accent"],
                },
            )
        finish(fig, "architecture")


def generate_report(destination: Path) -> Path:
    """Regenerate all numerical tables and plots for the paper at a chosen output path."""
    destination.mkdir(parents=True, exist_ok=True)
    tables, frames = _tables()
    with TemporaryDirectory(dir=destination) as temporary:
        staging = Path(temporary)
        for name, table in tables.items():
            table.to_csv(
                staging / f"{name}.csv",
                index=False,
                float_format="%.15g",
                lineterminator="\n",
            )
        shutil.copyfile(ASSETS / "verification.csv", staging / "verification.csv")
        _figures(staging, tables, frames)
        manifest = {
            "engine_version": engine_version(),
            "generated_utc": datetime.now(timezone.utc).isoformat(),
            "verification": "Recorded T1–T17 pytest results; rerun python paper/verify.py to refresh.",
            "description": "Deterministic classroom simulations. Counts are expected events.",
            "presets": {key: params.model_dump() for key, params in PRESETS.items()},
            "sweeps": SWEEPS,
            "step_check_days": list(HORIZONS),
            "step_check_dt": [1, 0.5, 0.25, 0.1],
            "remission_sweeps": {
                "duration_days": [14, 30, 60, 90],
                "p": [0, 0.17, 0.34],
            },
            "cost_reference": "Same inputs and horizon, with nets disabled.",
        }
        (staging / "settings.json").write_text(
            json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
        )
        for file in staging.iterdir():
            file.replace(destination / file.name)
    return destination
