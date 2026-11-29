"""Run one project scenario and export paper §3.6 measures."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

from pydantic import ValidationError

from .export import to_csv
from .metrics import summarize
from .model import simulate
from .params import PRESETS, Params, get_preset


def run_cli(argv: list[str] | None = None) -> int:
    """Run a §3 scenario with the chosen inputs and save the §7.2 daily CSV."""
    parser = argparse.ArgumentParser(prog="python -m malaria_sim")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="simulate one preset and save its daily CSV")
    run.add_argument("--preset", choices=sorted(PRESETS), default="basic_200")
    run.add_argument("--params", type=Path, help="JSON object overriding preset parameters")
    run.add_argument("--out", type=Path, default=Path("results"), help="output directory")
    run.add_argument("--exported-at", type=datetime.fromisoformat,
                     help="ISO timestamp with UTC offset for a reproducible export")
    report = commands.add_parser("report", help="regenerate the classroom paper tables and figures")
    report.add_argument("--out", type=Path, default=Path("results/report"), help="output directory")
    args = parser.parse_args(argv)
    if args.command == "report":
        try:
            from .report import generate_report
            output = generate_report(args.out)
        except ModuleNotFoundError as exc:
            if exc.name == "matplotlib":
                parser.exit(2, 'Report plots require matplotlib. Install with pip install ".[report]".\n')
            raise
        except (OSError, ValueError, ArithmeticError) as exc:
            parser.exit(2, f"Report failed: {exc}\n")
        print(f"Paper tables and figures: {output.resolve()}")
        return 0
    try:
        params = get_preset(args.preset)
        label = args.preset
        if args.params:
            overrides = json.loads(args.params.read_text(encoding="utf-8-sig"))
            if not isinstance(overrides, dict):
                raise ValueError("The parameter file must contain a JSON object.")
            params = Params.model_validate({**params.model_dump(), **overrides})
            label = "custom"
        frame = simulate(params)
        metrics = summarize(params, frame)
        timestamp = args.exported_at or datetime.now(timezone.utc)
        csv = to_csv(params, frame, exported_at=timestamp, preset=label)
        args.out.mkdir(parents=True, exist_ok=True)
        destination = args.out / f"{label}.csv"
        with NamedTemporaryFile(dir=args.out, delete=False) as temporary:
            temp_path = Path(temporary.name)
        try:
            temp_path.write_bytes(csv.encode("utf-8"))
            os.replace(temp_path, destination)
        finally:
            temp_path.unlink(missing_ok=True)
    except (ValidationError, ValueError, ArithmeticError, OSError) as exc:
        parser.exit(2, f"Run failed: {exc}\n")
    print(f"{label} | {params.T} days | cumulative infections {metrics['J']:.3f} | "
          f"peak sick {metrics['peak_S']:.3f} on day {metrics['peak_day']}")
    for warning in metrics["warnings"]:
        print(f"Warning: {warning}")
    print(destination.resolve())
    return 0


if __name__ == "__main__":
    # Windows pipes can select a legacy code page that cannot print model symbols.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    sys.exit(run_cli())
