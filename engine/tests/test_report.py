"""Regression coverage for the paper CLI, controlled economics and exported evidence."""

import json

import pandas as pd
import pytest

from malaria_sim.__main__ import run_cli


def test_paper_report_exports_comparable_scenarios_and_real_figures(tmp_path):
    pytest.importorskip("matplotlib")
    from PIL import Image

    assert run_cli(["report", "--out", str(tmp_path)]) == 0
    for name in ("architecture", "populations", "extensions", "sensitivity"):
        assert (tmp_path / f"{name}.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
        with Image.open(tmp_path / f"{name}.png") as chart:
            assert chart.convert("L").getextrema()[1] > 160, f"{name} rendered blank"
    assert all(
        (tmp_path / f"{name}.csv").is_file()
        for name in (
            "baseline",
            "extensions",
            "beta",
            "kappa",
            "remission",
            "convergence",
        )
    )
    settings = json.loads((tmp_path / "settings.json").read_text())
    assert settings["presets"]["itn60_2000"]["c"] == 0.6
    costs = pd.read_csv(tmp_path / "net_costs.csv").set_index("scenario")
    assert costs.at["Combined", "reference"] == "Remission + seasonal"
    assert costs.at["Combined", "averted_events"] == pytest.approx(4253.44845)
    assert costs.at["ITN 60%", "cost_per_event_USD"] == pytest.approx(0.04687289)
    base = pd.read_csv(tmp_path / "baseline.csv").set_index("days")
    assert base.at[11500, "first_M_below_one"] == 6905
    assert base.at[11500, "last_daily_events"] == pytest.approx(8.11313636)
    checks = pd.read_csv(tmp_path / "verification.csv")
    assert checks["test"].tolist() == [f"T{n}" for n in range(1, 18)]
    assert set(checks.result) == {"Pass"}
