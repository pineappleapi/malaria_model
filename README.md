# Malaria Transmission Simulator

An interactive simulator for a discrete-time malaria transmission model with optional **relapse**, **seasonality** and **bed nets**. It is the final project in Computational Science at De La Salle University–Dasmariñas.

**Authors:** Paula Sophia V. Macalindong, Genesis B. Makabenta

## Open the simulator

Install Python 3.11+ and Node.js 22.12+ with npm. From a clean checkout of this branch, run:

```powershell
python scripts/dev.py
```

On Windows with the Python launcher, use `py scripts/dev.py`. The launcher creates a local Python environment, installs the application, builds the dashboard and serves it at [localhost:8000](http://127.0.0.1:8000). Use `--port 8011` if port 8000 is busy. On systems with Make, `make dev` runs the same launcher. With Docker Engine running, `docker compose up --build` serves the same dashboard. For revision-tagged container exports, set the build environment variable `ENGINE_REVISION` to the output of `git rev-parse --short HEAD`.

Choose a preset and click **Run**. The playback bar can step by day or jump to the final summary. **Compare** overlays a second scenario at the same horizon and time step. **Sensitivity** varies one input at a time. **Files** saves or loads a scenario and exports daily results. Each chart has a menu for PNG, SVG and exact daily values. The baseline opens with the completed 200-day example.

## Paper and reproducibility

The [paper](paper/paper.pdf) and [editable LaTeX](paper/paper.tex) accompany the software. They report results from the classroom model. To reproduce its numerical tables and figures from the repository root:

```powershell
.\.venv\Scripts\python -m pip install -e ".[api,report,test]"
.\.venv\Scripts\python -m malaria_sim report --out results/paper
```

To rebuild the PDF with recorded interface screenshots, install Tectonic and run `python paper/build.py` in the activated environment. See the [project plan](docs/PLAN.md) for the original acceptance criteria.

## Run the model

From the repository root on Windows with Python 3.11:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[test]"
.\.venv\Scripts\python -m malaria_sim run --preset basic_200 --out results
.\.venv\Scripts\python -m pytest -q --cov=malaria_sim
```

The 200-day run writes `results/basic_200.csv`. Day 0 gives the initial populations. Each subsequent row gives the stocks at the end of that day and the flows accumulated during it. All counts represent model expectations and can be fractional. Cumulative infections count new infection events and exclude the initially sick person and relapses.

Run `python -m malaria_sim run --help` inside the activated environment to list presets. Use `--params overrides.json` to override individual values, such as `{"T": 200, "dt": 0.25}`. For byte-identical exports from the same engine revision and inputs, supply a fixed timestamp, for example `--exported-at 2026-11-30T00:00:00+08:00`.

## Checking the results

The tests compare all six scenarios in plan §8.2 with the table at its published precision. For the three baseline runs, every daily stock and cumulative infection count is also compared at relative tolerance `1e-9` with an independent decimal calculation in `engine/tests/golden/`.

The baseline gives 2,776.48 cumulative infection events at day 200 and 46,099.58 at day 2,000. Under the 60% treated-net preset, the day-2,000 total is 33,629.69. At day 11,500 the baseline still has 0.010072 expected mosquitoes and 8.113 new infection events in the last day. The transmission equation uses the infected fraction of mosquitoes, so a population below one does not imply that transmission has stopped.

## Run the API

From the repository root in your Python environment:

```powershell
python -m pip install -e ".[api,test]"
python -m uvicorn api.main:app --host 127.0.0.1 --port 8000
```

Open [the interactive API documentation](http://127.0.0.1:8000/docs). To reproduce the 200-day baseline, open `POST /api/simulate`, choose **Try it out**, replace the example body with `{}`, and select **Execute**. The response includes days 0–200 and a final `metrics.J` of about 2,776.48.

| Endpoint | What it returns |
| --- | --- |
| `GET /api/defaults` | Editable defaults, linked values, units, bounds and input help |
| `GET /api/linked-values` | A preview of the linked recovery rate and untreated-net efficacy calculated by the Python engine for the supplied alpha and treated-net efficacy |
| `GET /api/presets` | The nine named scenarios and their full parameter objects |
| `POST /api/simulate` | Daily stocks, flows, summary and warnings. Passing `?check_convergence=true` also compares the endpoint against a half-step run. The series names `F`, `G` and `J` denote the two daily infection flows and cumulative human infections. |
| `POST /api/compare` | Two trajectories, numeric differences (scenario minus reference), infections averted, and the cost per infection averted for a qualifying comparison |
| `POST /api/sensitivity` | One summary per input value, in request order. Set `include_series` to true to include trajectories. |
| `POST /api/export/csv` | A downloadable UTF-8 CSV for the supplied parameters, with engine version and export time |

For example, send `{"scenario":{"T":2000,"nets":true,"c":0.6},"reference":{"T":2000}}` to the comparison endpoint. A sweep uses `{"base":{"T":2000,"nets":true},"param":"c","values":[0,0.3,0.6]}`. Each sweep accepts up to 64 values and two million combined time steps. Requests for trajectories also have a 60,000-row limit including day zero for each run. Invalid requests return HTTP 422 with the relevant field under `detail[].loc`. The schema is at [openapi.json](http://127.0.0.1:8000/openapi.json).

## Repository layout
```
docs/
  PLAN.md                  Execution plan and specification (decisions confirmed)
  CLAUDE_CODE_PROMPT.md    Kickoff prompt for Claude Code
  paper_sections_1-3.pdf   Paper draft, Sections 1–3 (model specification)
  malaria_project.pdf      Malaria Modeling Project handout
  final_project_brief.pdf  Final project brief and document outline
  ghana_report.pdf         Economic Burden of Malaria in Ghana (context and citations)
  design-refs/             UI style references
CLAUDE.md                  Working rules for Claude Code
engine/malaria_sim/        Simulation, inputs, summaries, CSV and CLI
engine/tests/              Phase 1 verification
api/                       FastAPI endpoints, request schemas and API tests
web/                       Dashboard, parameter controls, charts and browser tests
paper/                     ACM paper, editable source and rebuild scripts
scripts/dev.py             Single-command local launcher
```

## Browser checks

In `web/`, run `npm ci`, `npm run build`, `npm test`, `npx playwright install`, then `npm run test:e2e`. The tests start a private server on port 8814. They exercise the compiled dashboard, verify downloads, and check keyboard navigation and WCAG A/AA rules. For an installed Microsoft Edge, set `TEST_EDGE=1`. Set `SIMULATOR_TEST_URL` to test an already-running instance.

The [verification notes](docs/QA.md) give the measured results and the teammate rerun procedure.
