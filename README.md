# Malaria Transmission Simulator

An interactive simulator for a discrete-time malaria transmission model with optional **relapse**, **seasonality** and **bed nets**. It is the final project in Computational Science at De La Salle University–Dasmariñas.

**Authors:** Paula Sophia V. Macalindong, Genesis B. Makabenta

## Status
Phase 1 implements the Python engine and command-line runner. The API and dashboard are later milestones in [the project plan](docs/PLAN.md).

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
```

## Planned stack
Python engine (NumPy/pandas) · FastAPI · React + Vite + TypeScript · Apache ECharts · HTML Canvas · Poppins
