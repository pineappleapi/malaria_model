"""HTTP contracts for the Phase 2 routes in PLAN §7.1."""

import asyncio
import csv
import json
from datetime import datetime

import httpx
import pytest

from api.main import app
from malaria_sim import Params, simulate
from malaria_sim.metrics import summarize
from malaria_sim.params import PRESETS


def request(method, path, **kwargs):
    async def send():
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **kwargs)

    return asyncio.run(send())


def ok(method, path, **kwargs):
    response = request(method, path, **kwargs)
    assert response.status_code == 200, response.text[:800]
    return response


def assert_field_error(response, *location):
    assert response.status_code == 422, response.text[:800]
    errors = response.json()["detail"]
    assert any(error["loc"] == ["body", *location] and error["msg"] for error in errors), errors


def assert_run(result, params):
    """Compare daily data and outcomes on the wire against the verified engine."""
    frame = simulate(params)
    expected = summarize(params, frame)
    assert result["meta"]["params"] == params.model_dump(mode="json")
    assert result["meta"]["engine_version"]
    assert result["days"] == list(range(params.T + 1))
    aliases = {"new_infections_F": "F", "new_mosq_infections_G": "G", "cum_infections_J": "J"}
    for column in frame.columns.drop("day"):
        values = result["series"][aliases.get(column, column)]
        assert values == pytest.approx(frame[column].tolist(), rel=1e-13, abs=1e-15), column
    assert result["metrics"] == expected
    assert result["warnings"] == expected["warnings"]


@pytest.mark.parametrize("alpha,efficacy", [(0.00016123, 0.5), (0.3, 0.75), (1, 0), (0, 1)])
def test_live_linked_form_values_use_the_engine(alpha, efficacy):
    preview = ok("GET", "/api/linked-values", params={"alpha": alpha, "e_itn": efficacy}).json()
    params = Params(alpha=alpha, e_itn=efficacy)
    assert preview == {"gamma": params.recovery_rate, "e_untreated": params.untreated_efficacy}


@pytest.mark.parametrize("key,value", [("alpha", "nan"), ("alpha", "1e500"), ("e_itn", -0.1), ("e_itn", 1.001)])
def test_linked_preview_rejects_invalid_sources(key, value):
    response = request("GET", "/api/linked-values", params={"alpha": 0, "e_itn": 0, key: value})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", key]


def test_defaults_and_presets_match_the_engine():
    defaults = ok("GET", "/api/defaults").json()
    assert defaults["params"] == Params().model_dump(mode="json")
    fields = defaults["fields"]
    assert fields.keys() == defaults["params"].keys()
    assert all(metadata["help"] and metadata["group"] for metadata in fields.values())
    assert fields["T"]["unit"]
    assert fields["T"]["minimum"] == 1
    assert fields["T"]["maximum"] == 20_000
    assert set(fields["dt"]["choices"]) == {1, 0.5, 0.25, 0.1, 0.05, 0.01}
    assert fields["q"]["constraints_when"] == "relapse"
    assert fields["k"]["constraints_when"] == "nets"
    assert defaults["resolved_defaults"] == {
        "gamma": Params().recovery_rate, "e_untreated": Params().untreated_efficacy,
    }

    presets = ok("GET", "/api/presets").json()
    assert len(presets) == len(PRESETS)
    assert {item["id"] for item in presets} == set(PRESETS)
    for item in presets:
        assert item["label"].strip()
        assert item["params"] == PRESETS[item["id"]].model_dump(mode="json")


@pytest.mark.parametrize("params", [
    Params(T=8, dt=0.25, IM0=4, Rm0=3, relapse=True, nets=True, seasonality=True, c=0.6),
    Params(T=2, S0=0, HM0=0),
])
def test_simulation_includes_all_days_metrics_and_warnings(params):
    result = ok("POST", "/api/simulate", json=params.model_dump()).json()
    assert_run(result, params)


def test_comparison_deltas_and_controlled_net_cost():
    reference = Params(T=15, dt=0.5, relapse=True, seasonality=True)
    scenario = Params(**{**reference.model_dump(), "nets": True, "c": 0.6})
    result = ok("POST", "/api/compare", json={
        "scenario": scenario.model_dump(), "reference": reference.model_dump(),
    }).json()
    assert_run(result["scenario"], scenario)
    assert_run(result["reference"], reference)
    current, baseline = result["scenario"]["metrics"], result["reference"]["metrics"]
    numeric_metrics = {name for name, value in current.items() if isinstance(value, (float, int))}
    for name in numeric_metrics:
        assert result["delta"][name] == pytest.approx(current[name] - baseline[name]), name
    assert "warnings" not in result["delta"]
    averted = baseline["J"] - current["J"]
    assert averted > 0
    assert result["infections_averted"] == pytest.approx(averted)
    assert result["cost_per_infection_averted"] == pytest.approx(584.50 / averted)


def test_comparison_represents_undefined_shares_and_cost_as_null():
    params = {"T": 3, "HM0": 0, "IM0": 0}
    result = ok("POST", "/api/compare", json={
        "scenario": {**params, "nets": True}, "reference": params,
    }).json()
    assert result["delta"]["final_IM_share"] is None
    assert result["infections_averted"] == 0
    assert result["cost_per_infection_averted"] is None


@pytest.mark.parametrize(("param", "base", "values"), [
    ("beta", {"T": 8}, [0.5, 0.0, 0.2]),
    ("kappa", {"T": 8}, [0.0, 1.0]),
    ("q", {"T": 8, "relapse": True}, [1 / 14, 1 / 60]),
    ("p", {"T": 8, "relapse": True}, [0.0, 1.0]),
    ("c", {"T": 8, "nets": True}, [0.0, 0.6]),
])
def test_sensitivity_changes_only_the_requested_parameter(param, base, values):
    result = ok("POST", "/api/sensitivity", json={"param": param, "base": base, "values": values}).json()
    assert result["param"] == param
    assert [row["value"] for row in result["results"]] == values
    for value, row in zip(values, result["results"], strict=True):
        expected = Params(**{**base, param: value})
        assert row["metrics"] == summarize(expected, simulate(expected))
        assert "trajectory" not in row


def test_sensitivity_full_series_preserves_a_null_metric():
    result = ok("POST", "/api/sensitivity", json={
        "base": {"T": 5, "HM0": 0}, "param": "beta", "values": [0.3], "include_series": True,
    }).json()
    row, = result["results"]
    assert_run(row["trajectory"], Params(T=5, HM0=0, beta=0.3))
    assert row["metrics"]["final_IM_share"] is None


def test_csv_download_matches_full_precision_engine_table():
    params = Params(T=5, nets=True, c=0.6, dt=0.5)
    exported = ok("POST", "/api/export/csv", json=params.model_dump())
    assert exported.headers["content-type"].split(";")[0] == "text/csv"
    disposition = exported.headers["content-disposition"].lower()
    assert "attachment" in disposition and ".csv" in disposition
    lines = exported.text.splitlines()
    assert "Malaria Transmission Simulator" in lines[0]
    assert datetime.fromisoformat(lines[0].split(" — exported ")[1]).utcoffset() is not None
    params_line = next(line for line in lines if line.startswith("# parameters="))
    assert json.loads(params_line.removeprefix("# parameters=")) == params.model_dump(mode="json")
    reader = csv.DictReader(line for line in lines if not line.startswith("#"))
    frame = simulate(params)
    assert reader.fieldnames == list(frame.columns)
    for row, expected in zip(reader, frame.itertuples(index=False, name=None), strict=True):
        assert [float(value) for value in row.values()] == list(expected)


@pytest.mark.parametrize(("route", "body", "location"), [
    ("/api/export/csv", {"nets": True, "k": 0}, ("k",)),
    ("/api/compare", {"scenario": {"dt": 0.2}, "reference": {}}, ("scenario", "dt")),
    ("/api/compare", {"scenario": {}, "reference": {"S0": 0, "H0": 0}}, ("reference", "H0")),
    ("/api/sensitivity", {"base": {"beta": -1}, "param": "beta", "values": [1]}, ("base", "beta")),
    ("/api/sensitivity", {"base": {}, "param": "beta", "values": [1, 6]}, ("values", 1)),
    ("/api/sensitivity", {"base": {}, "param": "beta", "values": [True]}, ("values", 0)),
    ("/api/sensitivity", {"base": {}, "param": "unknown", "values": [0.2]}, ("param",)),
    ("/api/sensitivity", {"base": {}, "param": "beta", "values": []}, ("values",)),
    ("/api/sensitivity", {"base": {}, "param": "q", "values": [0.1]}, ("param",)),
])
def test_field_errors_identify_nested_input(route, body, location):
    assert_field_error(request("POST", route, json=body), *location)


def test_comparison_rejects_mismatched_horizons():
    response = request("POST", "/api/compare", json={"scenario": {"T": 1}, "reference": {"T": 2}})
    assert response.status_code == 422
    assert any(error["loc"][:2] == ["body", "reference"] for error in response.json()["detail"])


@pytest.mark.parametrize("number", ["NaN", "Infinity", "-Infinity", "1e999"])
def test_nonfinite_numbers_receive_json_field_errors(number):
    response = request("POST", "/api/simulate", content='{"beta": ' + number + '}',
                       headers={"content-type": "application/json"})
    assert_field_error(response, "beta")


def test_overflow_from_valid_growth_rates_is_a_request_error():
    response = request("POST", "/api/simulate", json={"b": 1, "T": 1050, "S0": 0})
    assert response.status_code == 422, response.text[:800]
    assert "non-finite" in response.text.lower()


def test_overflow_in_cost_per_averted_infection_is_a_request_error():
    reference = {"T": 1, "HM0": 0, "IM0": 1, "beta": 1e-310}
    response = request("POST", "/api/compare", json={
        "reference": reference, "scenario": {**reference, "nets": True, "c": 0.6},
    })
    assert response.status_code == 422, response.text[:800]
    assert response.json()["detail"][0]["msg"]


def test_swagger_ui_and_openapi_cover_all_routes():
    docs = ok("GET", "/docs")
    assert docs.headers["content-type"].startswith("text/html")
    assert "/openapi.json" in docs.text
    paths = ok("GET", "/openapi.json").json()["paths"]
    for path in ("/api/defaults", "/api/presets", "/api/linked-values"):
        assert "application/json" in paths[path]["get"]["responses"]["200"]["content"]
    for path in ("/api/simulate", "/api/compare", "/api/sensitivity", "/api/export/csv"):
        endpoint = paths[path]["post"]
        assert "application/json" in endpoint["requestBody"]["content"]
        assert "422" in endpoint["responses"]
        media_type = "text/csv" if path == "/api/export/csv" else "application/json"
        assert media_type in endpoint["responses"]["200"]["content"]
