"""Exercise the normal Phase 1 entry point and its reproducible CSV export."""

from io import StringIO
import json
import os
from pathlib import Path
import subprocess
import sys

import pandas as pd
import pytest

from malaria_sim.__main__ import run_cli
from malaria_sim.export import to_csv
from malaria_sim.model import simulate
from malaria_sim.params import get_preset


def test_module_from_legacy_windows_pipe(tmp_path: Path) -> None:
    run = subprocess.run(
        [sys.executable, "-m", "malaria_sim", "run", "--out", str(tmp_path)],
        env={**os.environ, "PYTHONIOENCODING": "cp1252"},
        capture_output=True, check=True, encoding="utf-8",
    )
    assert "2776.478" in run.stdout
    assert (tmp_path / "basic_200.csv").is_file()


def test_cli_round_trip(tmp_path: Path) -> None:
    args = ["run", "--out", str(tmp_path), "--exported-at", "2026-11-30T00:00:00+08:00"]
    assert run_cli(args) == 0
    path = tmp_path / "basic_200.csv"
    original = path.read_bytes()
    assert run_cli(args) == 0 and original == path.read_bytes()
    text = original.decode("utf-8")
    assert "2026-11-30T00:00:00+08:00" in text
    assert "# preset=basic_200" in text
    params_line = next(line for line in text.splitlines() if line.startswith("# parameters="))
    assert json.loads(params_line.partition("=")[2])["H0"] == 499
    daily = pd.read_csv(StringIO(text), comment="#")
    assert daily.day.tolist() == list(range(201))
    assert daily.cum_infections_J.iloc[-1] == pytest.approx(2776.478411270992)


def test_cli_custom_net_scenario(tmp_path: Path) -> None:
    overrides = tmp_path / "options.json"
    overrides.write_text('{"T":3,"dt":0.25}', encoding="utf-8")
    assert run_cli(["run", "--preset", "itn60_2000", "--params", str(overrides),
                    "--out", str(tmp_path)]) == 0
    csv = (tmp_path / "custom.csv").read_text(encoding="utf-8")
    assert "# net_count=167 net_cost=584.50" in csv
    assert pd.read_csv(StringIO(csv), comment="#").day.tolist() == [0, 1, 2, 3]


@pytest.mark.parametrize("payload", ["[]", "{", '{"T":-2}', '{"typo":0}'])
def test_cli_invalid_json_leaves_no_csv(tmp_path: Path, payload: str) -> None:
    path = tmp_path / "options.json"
    path.write_text(payload, encoding="utf-8")
    with pytest.raises(SystemExit) as error:
        run_cli(["run", "--params", str(path), "--out", str(tmp_path)])
    assert error.value.code == 2
    assert not list(tmp_path.glob("*.csv"))


def test_timestamp_required_to_have_offset() -> None:
    from datetime import datetime

    params = get_preset("basic_200")
    with pytest.raises(ValueError, match="UTC offset"):
        to_csv(params, simulate(params), exported_at=datetime(2026, 11, 30))
