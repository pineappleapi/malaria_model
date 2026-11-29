"""Daily series and model metadata for the exports in plan §7.2."""

from datetime import datetime
from importlib.metadata import PackageNotFoundError, version as package_version
import json
import os
from pathlib import Path
import subprocess

import pandas as pd

from .extensions import net_cost
from .params import Params


def engine_version() -> str:
    """Identify the engine used for a §7.2 export, including its checkout if available."""
    try:
        release = package_version("malaria-sim")
    except PackageNotFoundError:
        release = "0.1.0"
    root = Path(__file__).resolve().parents[2]
    if (root / ".git").exists():
        try:
            revision = subprocess.check_output(
                ["git", "rev-parse", "--short", "HEAD"], cwd=root, text=True,
                stderr=subprocess.DEVNULL, timeout=3,
            ).strip()
            status = subprocess.check_output(
                ["git", "status", "--porcelain", "--", "engine/malaria_sim", "pyproject.toml"],
                cwd=root, text=True, stderr=subprocess.DEVNULL, timeout=3,
            )
            return f"{release} ({revision}{'-modified' if status else ''})"
        except (OSError, subprocess.SubprocessError):
            pass
    build_revision = os.environ.get("MALARIA_ENGINE_REVISION")
    return f"{release} ({build_revision})" if build_revision else release


def to_csv(
    params: Params, frame: pd.DataFrame, *, exported_at: datetime | None = None,
    version: str | None = None, preset: str = "custom",
) -> str:
    """Serialize paper §§3.2–3.6 inputs and daily results following plan §7.2.

    Supplying a timezone-aware timestamp includes it in the header. Without one,
    the serialization is canonical. Each CLI export supplies a timestamp.
    """
    title = f"# Malaria Transmission Simulator {version or engine_version()}"
    if exported_at is not None:
        if exported_at.utcoffset() is None:
            raise ValueError("exported_at requires a UTC offset")
        title += f" — exported {exported_at.isoformat()}"
    inputs = params.model_dump(mode="json")
    count, cost = net_cost(params)
    last = frame.iloc[-1]
    header = [
        title, f"# preset={preset}",
        "# parameters=" + json.dumps(inputs, sort_keys=True, allow_nan=False),
        f"# gamma_used={params.recovery_rate:.17g}",
        "# assumptions: q (remission exit), h (household size), c (coverage), net prices",
        f"# net_count={count} net_cost={cost:.2f} J_T={last['cum_infections_J']:.17g} "
        f"clip_mass={last['clip_mass']:.17g}",
    ]
    body = frame.to_csv(index=False, float_format="%.17g", lineterminator="\n")
    return "\n".join(header) + "\n" + body
