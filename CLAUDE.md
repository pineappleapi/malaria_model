# CLAUDE.md — Malaria Transmission Simulator

## Spec
- `docs/PLAN.md` is the specification. Read it before making changes. The decisions in §0.1 are confirmed.
- Model equations come from `docs/paper_sections_1-3.pdf` §3 and `docs/malaria_project.pdf`.
  **Never change a model equation, default parameter or formula without asking the user first.** The paper must stay consistent with the code.
- Each engine function cites the paper equation or section it implements in its docstring.

## Rules
- Python is the only implementation of the model maths. The frontend never re-implements equations; it animates results from the API.
- Default scheme: forward Euler, Δt = 1 day, clip negatives to 0 and log the clipped mass. Do not "fix" γ = 1 − α.
- Design: follow the tokens in PLAN.md §4.2 and the references in `docs/design-refs/`. Poppins everywhere. Status colours are reserved for compartments.
- Icons are original glyphs (no third-party characters or logos).
- Work in phases (PLAN.md §11). Run that phase's checks (§8) and stop for user approval before the next phase.

## Commands
From the repository root in an active Python 3.11 virtual environment:

- Install engine and test dependencies with `python -m pip install -e ".[test]"`.
- Run the engine tests with `python -m pytest -q --cov=malaria_sim`.
- Run a scenario with `python -m malaria_sim run --preset basic_2000 --out results`.
- Install the API and its tests with `python -m pip install -e ".[api,test]"`, then start it with `python -m uvicorn api.main:app --host 127.0.0.1 --port 8000`.
- Run the complete engine and API suite with `python -m pytest -q`.
