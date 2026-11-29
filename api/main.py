"""Serve the Phase 1 teaching model using the HTTP contracts in plan §7.1."""

from datetime import datetime, timezone
from math import isfinite
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from malaria_sim.diagnostics import convergence_warning
from malaria_sim.export import engine_version, to_csv
from malaria_sim.metrics import compare as compare_metrics
from malaria_sim.metrics import summarize
from malaria_sim.model import simulate
from malaria_sim.params import PRESETS, Params

from .catalog import router as catalog
from .schemas import (
    CompareRequest, CompareResponse, RunMeta, RunMetrics, RunResponse,
    SensitivityRequest, SensitivityResponse, SensitivityResult,
)

ENGINE_VERSION = engine_version()
app = FastAPI(title="Malaria Transmission Simulator", version="0.2.0",
              description="Run and compare deterministic classroom scenarios. Day 0 is the initial state.")
app.include_router(catalog, prefix="/api")
SERIES_NAMES = {
    "new_infections_F": "F",
    "new_mosq_infections_G": "G",
    "cum_infections_J": "J",
}


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Return field locations even when a rejected value cannot be encoded as JSON."""
    details = [{key: error[key] for key in ("type", "loc", "msg")} for error in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": details})


def evaluate(params: Params, *location: str | int) -> tuple[pd.DataFrame, RunMetrics]:
    """Compute the daily trajectory and its summary using paper §3.6."""
    try:
        frame = simulate(params)
        metrics = summarize(params, frame)
        if any(isinstance(value, float) and not isfinite(value) for value in metrics.values()):
            raise FloatingPointError("The simulation summary exceeded the numerical range.")
    except ArithmeticError as exc:
        raise HTTPException(422, detail=[{
            "type": "simulation_range", "loc": ["body", *location], "msg": str(exc),
        }]) from exc
    return frame, RunMetrics(**metrics)


def trajectory(params: Params, frame: pd.DataFrame, metrics: RunMetrics) -> RunResponse:
    """Expose each daily series once, with the public F, G and J names from §7.1."""
    return RunResponse(
        meta=RunMeta(params=params, engine_version=ENGINE_VERSION),
        days=frame["day"].to_list(),
        series={SERIES_NAMES.get(column, column): values.to_list()
                for column, values in frame.items() if column != "day"},
        metrics=metrics,
        warnings=metrics.warnings,
    )


@app.post("/api/simulate", response_model=RunResponse)
def simulate_scenario(params: Params, check_convergence: bool = False) -> RunResponse:
    """Return every day of a scenario, the final summary and numerical warnings."""
    frame, metrics = evaluate(params)
    if check_convergence:
        warning = convergence_warning(params, metrics.J)
        if warning:
            metrics = metrics.model_copy(update={"warnings": [*metrics.warnings, warning]})
    return trajectory(params, frame, metrics)


@app.post("/api/compare", response_model=CompareResponse)
def compare_scenarios(request: CompareRequest) -> CompareResponse:
    """Compare two same-horizon runs. Each delta is scenario minus reference."""
    scenario, reference = request.scenario, request.reference
    left, left_metrics = evaluate(scenario, "scenario")
    right, right_metrics = evaluate(reference, "reference")
    comparison = compare_metrics(scenario, left, reference, right)
    unit_cost = comparison["cost_per_infection_averted"]
    if unit_cost is not None and not isfinite(unit_cost):
        raise HTTPException(422, detail=[{
            "type": "comparison_range", "loc": ["body", "scenario"],
            "msg": "Cost per infection averted exceeds the numerical range for this comparison.",
        }])
    delta = {}
    for name, value in left_metrics.model_dump(exclude={"warnings"}).items():
        other = getattr(right_metrics, name)
        delta[name] = value - other if value is not None and other is not None else None
    return CompareResponse(
        scenario=trajectory(scenario, left, left_metrics),
        reference=trajectory(reference, right, right_metrics),
        delta=delta,
        infections_averted=comparison["infections_averted"],
        cost_per_infection_averted=unit_cost,
    )


@app.post("/api/sensitivity", response_model=SensitivityResponse, response_model_exclude_unset=True)
def sensitivity(request: SensitivityRequest) -> SensitivityResponse:
    """Vary one classroom parameter and return the results in the requested order."""
    results = []
    for index, (value, params) in enumerate(zip(request.values, request.scenarios, strict=True)):
        frame, metrics = evaluate(params, "values", index)
        if request.include_series:
            result = SensitivityResult(value=value, metrics=metrics, trajectory=trajectory(params, frame, metrics))
        else:
            result = SensitivityResult(value=value, metrics=metrics)
        results.append(result)
    return SensitivityResponse(param=request.param, results=results)


class CsvDownload(Response):
    """UTF-8 CSV response as specified in plan §7.2."""
    media_type = "text/csv"


@app.post("/api/export/csv", response_class=CsvDownload,
          responses={200: {"description": "Daily rows and reproducibility metadata",
                           "content": {"text/csv": {"schema": {"type": "string"}}}}})
def export_csv(params: Params) -> Response:
    """Download the same metadata and daily series used by the Phase 1 CLI."""
    frame, _ = evaluate(params)
    preset = next((name for name, candidate in PRESETS.items() if candidate == params), "custom")
    body = to_csv(params, frame, preset=preset, exported_at=datetime.now(timezone.utc),
                  version=ENGINE_VERSION)
    return CsvDownload(body, headers={"Content-Disposition": f'attachment; filename="{preset}.csv"'})


web_dist = Path(__file__).resolve().parents[1] / "web" / "dist"
if (web_dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=web_dist, html=True), name="dashboard")
