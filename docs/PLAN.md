# Malaria Transmission Simulator — Execution Plan

**Project:** A Discrete-Time Malaria Transmission Model with Relapse, Seasonality and Bed Nets
**Authors:** Paula Sophia V. Macalindong, Genesis B. Makabenta — De La Salle University–Dasmariñas
**Course:** Final Project in Computational Science (Malaria Model, Gordon & Guilfoos Ch. 14)
**Plan date:** 28 Nov 2026
**Sources this plan is built on:**
- *Malaria Modeling Project* handout (base equations, starting parameters, optional additions)
- *Final Project – Computational Science* brief (goals, document outline, ACM format)
- Paper draft, Sections 1–3 (`malaria_paper_sections_1_to_3.docx`): the authoritative model specification
- *Economic Burden of Malaria in Ghana* (Asante & Asenso-Okyere, WHO-AFRO 2003): Ghana context, net prices, seasonality
- External references for the optional parts (listed in §12)

---

## 0. Summary

We will build a **Python simulation engine** that implements the Section 3 equations of the paper exactly. It sits behind a **FastAPI** service, with a **dark, Poppins-typeset web dashboard** on top. The dashboard lets the user:

1. pick a preset scenario or edit any parameter (validated),
2. switch Relapse, Seasonality and Bed Nets on or off, each on its own,
3. watch the run play back live: line charts grow day by day, and an icon view of humans and mosquitoes changes colour and fades out on death,
4. compare a scenario against the baseline, run the sensitivity sweeps the brief requires (immunity rate κ, bite rate β), and
5. export the results as CSV and the charts as PNG/SVG.

The same engine also runs from a command-line script that produces the tables and figures for paper Sections 4–6.

### 0.1 Decisions — CONFIRMED by the team on 28 Nov 2026

| # | Decision | Confirmed choice | Why |
|---|----------|----------------|-----|
| D1 | What "treated nets (60%)" means | **Coverage-and-use c = 0.60 with ITNs** (e_ITN = 0.50) as the "Bed nets" preset default. c stays editable from 0 to 1. | The handout fixes efficacy at 50%, so 60% is most naturally the share of people covered. For context, Ghana DHS 2022 reports 43% slept under an ITN and two-thirds had access. If you meant something else (for example 60% efficacy), it is a single default to change. |
| D2 | Run lengths for the "Basic" presets | Offer **200 days, 2,000 days (the handout's horizon) and 11,500 days** (your example). | The handout asks for 200 and 2,000 days. 11,500 days (about 31.5 years) shows the long-run outcome, where mosquitoes die out because b_m < d_m. |
| D3 | Numerical scheme | **Forward Euler with Δt = 1 day as the default, exactly as in the paper.** An optional sub-step Δt (0.5, 0.1, 0.01) is available for the convergence study. Negative values are clipped to zero, and the clipped amount is logged and reported. | This answers the paper's open issue in §3.6 with evidence instead of changing the model (see §2.4). |
| D4 | Seasonality formula | Use the paper's **a(t) = [1 + cos(2πt/365)]/2**, not the handout's literal text. | Read literally, the handout's formula has misplaced brackets (`cos(... + 1)`) and can produce negative rates. The paper's reading is the one that makes sense, and it averages to the baseline rates. |
| D5 | Tech stack | Python 3.11 + NumPy/pandas engine; FastAPI; React + Vite + TypeScript frontend; Apache ECharts for charts; HTML Canvas for the icon view. | Python is required by the brief (§4 "Program codes (Python)"). ECharts has dark theming, animation and PNG/SVG export built in. Canvas can draw 1,000+ animated icons smoothly. |

---

## 1. Scope

### 1.1 In scope
- A deterministic, daily, compartmental human–mosquito model (H, S, I, Rm | HM, IM).
- Three switchable extensions: **Relapse/remission**, **Seasonality**, **Bed nets** (ITN or untreated, with coverage).
- Net purchase cost and cost per infection averted.
- Presets, parameter editing with validation, live playback, comparison against baseline, sensitivity sweeps.
- CSV export of results and parameters; PNG/SVG export of charts.
- Automated verification tests, plus a CLI that regenerates every table and figure used in the paper.

### 1.2 Out of scope (stated as limitations in the paper)
- Stochastic or agent-based dynamics, spatial structure, age structure, incubation/latent (E) compartments, waning immunity, drug resistance, net decay or replacement, calibration to real incidence data.
- Note: the icon view is **a picture of the deterministic numbers, not an agent-based simulation.** The UI says this in a tooltip and the paper says it in Section 4.

---

## 2. Backend — Model Specification (single source of truth)

Everything in this section comes from paper §3 and the handout. **Any change here must also be made in the paper.**

### 2.1 State variables (continuous expected counts)

| Symbol | Name | Initial value |
|---|---|---|
| H | Healthy villagers | 499 |
| S | Sick villagers (infectious) | 1 |
| I | Immune villagers | 0 |
| Rm | Remission villagers (only when Relapse is on) | 0 |
| HM | Healthy mosquitoes | 1000 |
| IM | Infected mosquitoes | 0 |
| N | H + S + I + Rm | derived |
| M | HM + IM | derived |

### 2.2 Parameters (per day unless noted)

| Key | Symbol | Meaning | Default | Source |
|---|---|---|---|---|
| `b` | b | Human birth rate | 0.000092 | Handout (annual 0.03358) |
| `mu` | μ | Natural human death rate | 0.00001945 | Handout (annual 0.0071) |
| `alpha` | α | Malaria-induced death rate | 0.00016123 | Handout (annual 0.0588486) |
| `gamma` | γ | Recovery rate | 1 − α = 0.99983877 | Handout. **Derived by default, can be unlocked.** |
| `kappa` | κ | Immunity acquisition rate | 0.01 | Handout |
| `beta` | β | Bite / transmission coefficient | 0.24 | Handout |
| `bm` | b_m | Mosquito birth rate | 0.01 | Handout |
| `dm` | d_m | Mosquito death rate | 0.011 | Handout |
| `q` | q | Remission exit rate | 1/30 | Paper (assumption; see §2.6) |
| `p` | p | Share of remission exits that relapse (dimensionless) | 0.17 | Handout |
| `bm_max` | b_m,max | Seasonal maximum birth rate | 0.02 | Handout |
| `dm_max` | d_m,max | Seasonal maximum death rate | 0.022 | Handout |
| `net_type` | — | `ITN` or `untreated` | ITN | Handout |
| `e_itn` | e_ITN | ITN reduction compared with no nets | 0.50 | Handout; Lengeler 2004 |
| `e_untreated` | e_u | Untreated reduction, derived as 1 − 0.5/0.61 | 0.18033 | Paper §3.5 |
| `c` | c | Coverage × use | 1.0 (paper), **0.6 (preset, D1)** | — |
| `h` | h | Household size | 3.6 | Paper; Ghana 2021 PHC |
| `k` | k | People per net | 2 | Handout |
| `u_itn`, `u_unt` | u | Unit net price | 3.50 / 2.50 | Handout |
| `T` | T | Horizon (days) | 200 | Handout |
| `dt` | Δt | Integration step (days) | 1.0 | D3 |

### 2.3 Flows and update equations (paper §3.3–3.5)

Effective transmission: `βe = β(1 − e·c)` when nets are on, otherwise `βe = β`. Here e is `e_itn` or `e_untreated`.

Mosquito rates: when Seasonality is on, `a(t) = (1 + cos(2πt/365))/2`, `b_m(t) = b_m,max·a(t)`, `d_m(t) = d_m,max·a(t)`. Otherwise they are the constants b_m and d_m.

Flows at step t, all computed from the stocks at the start of the step:
```
F  = βe · H · (IM / M)          if M > 0 else 0     # new human infections
G  = βe · HM · S / (N + 1)                          # new mosquito infections (+1 offset as in handout)
Births_H = b·N        Births_M = b_m(t)·M
Rec = γ·S   Imm = κ·S   SickDeath = (α+μ)·S
```
**Relapse OFF** (Rm ≡ 0):
```
ΔH = b·N + γS − μH − F
ΔS = F − (γ + κ + α + μ)S
ΔI = κS − μI
```
**Relapse ON** (the H and S equations above are replaced; I is unchanged):
```
ΔH  = b·N + (1−p)·q·Rm − μH − F
ΔS  = F + p·q·Rm − (γ + κ + α + μ)S
ΔRm = γS − (q + μ)Rm
```
**Mosquitoes** (always):
```
ΔHM = b_m(t)·M − d_m(t)·HM − G
ΔIM = G − d_m(t)·IM
```
Update: `X(t+Δt) = max(0, X(t) + Δt·ΔX)` for every stock. Before clamping, the engine records `clip_mass(t) = Σ max(0, −X*)`.

With Δt < 1 the engine takes 1/Δt sub-steps per day and **stores one row per day**, so CSVs and charts stay daily.

### 2.4 Numerical issue raised in paper §3.6, and how we handle it

The paper notes that γ + κ + α + μ = 1.01001945 per day. On day 1 this gives S = −0.0100, which is then clipped. A prototype of the specified equations shows:

| Horizon | Total clipped mass (Δt = 1) | Cumulative infections J: Δt = 1 vs Δt = 0.1 |
|---|---|---|
| 200 d | 0.010 person (day 1 only) | 2,776 vs 2,926 (≈5% gap) |
| 2,000 d | 0.010 | 46,100 vs 46,103 (<0.01%) |
| 11,500 d | 0.010 | 102,428 vs 102,430 |

So clipping adds only 0.01 of a person, once. The Δt = 1 scheme agrees with the finer step over long horizons and differs by about 5% at 200 days. **Plan:** keep the specified scheme as the default. Report clip mass in every run. Include the convergence table in paper Section 6 as verification evidence. Show a UI warning chip whenever clip mass exceeds 0.5 person or the Δt-halving check differs by more than 2%.

*Rejected alternative:* a "competing-outflow" form (1 − e^(−rate·Δt), split proportionally) **does not** match the converged solution at Δt = 1 here: J at 200 days is about 7,022 against roughly 2,926. It would also change the model the paper specifies. We mention it only as future work.

*Interpretation note for the Discussion:* because γ ≈ 1 per day, an illness episode lasts about one day in this model. That is why cumulative infection *events* (J) far exceed the population (about 46,000 events among about 500 people over 2,000 days). Say this explicitly so readers do not take it as a bug.

### 2.5 Output measures (paper §3.6)

| Output | Definition |
|---|---|
| Daily stocks | H, S, I, Rm, HM, IM, N, M |
| Daily flows | F, G, births, deaths (natural and malaria), recoveries, immunisations, relapses (p·q·Rm) |
| J(T) | Cumulative new mosquito-borne infections Σ F·Δt (excludes S₀ and relapses) |
| Relapses(T) | Σ p·q·Rm·Δt (reported separately) |
| Cumulative deaths | Σ (μN + αS)·Δt, split into natural and malaria deaths |
| Peak sick | max S and the day it occurs |
| Final shares | H/N, S/N, I/N, Rm/N at T; IM/M at T |
| Balance residual | N(t+1) − N(t) − (bN − μN − αS) and the mosquito equivalent (should be ≈0 apart from clipping) |
| Nets: n_net, C_net | n_net = ⌈ ⌈N₀/h⌉ · ⌈h/k⌉ · c ⌉; C_net = u · n_net |
| Infections averted | A(T) = J_baseline(T) − J_scenario(T), at the same T and with the same other switches |
| Cost per infection averted | C_net / A(T), only when A > 0 and C > 0; otherwise "n/a" |

Reference values for the net cost (500 people, h = 3.6, k = 2): ⌈500/3.6⌉ = 139 households × 2 nets = 278 nets at c = 1, which costs **$973.00** (ITN) or **$695.00** (untreated). At c = 0.6: ⌈166.8⌉ = **167 nets**, costing **$584.50** (ITN) or **$417.50** (untreated).

### 2.6 How each optional addition is grounded

| Addition | Formula source | External reference |
|---|---|---|
| Relapse | Paper §3.3 (remission compartment, p = 0.17 from the handout) | The handout's relapse sentence is cut off. The mechanism follows the paper. Relapse is a P. vivax / P. ovale behaviour (hypnozoites) and its timing varies by region (Battle et al. 2014; White 2011). **q = 1/30 is an assumption** and will be included in the sensitivity runs (q ∈ {1/14, 1/30, 1/60, 1/90}). |
| Seasonality | Handout formula as corrected in the paper (D4) | Ghana report: peak transmission comes just after the major rains (April–July in the south, with a minor season September–November). Day 0 = the peak of a(t). An optional `phase_day` input can line the peak up with a calendar date. |
| Bed nets | Paper §3.5 | Lengeler 2004 (Cochrane CD000363): in stable-transmission areas ITNs cut uncomplicated episodes by 50% against no nets and by 39% against untreated nets. Household size 3.6 is from the Ghana 2021 PHC. Optional price preset "Ghana 2003 survey prices": ITN $4.98, untreated $4.13 (Ghana report). |

---

## 3. Main Simulation Module — Functional Requirements

| ID | Requirement |
|---|---|
| **FR-01** | Show every parameter in §2.2 in grouped panels (Initial populations, Human rates, Mosquito rates, Extensions, Costs, Run settings) with units and a short help tooltip. |
| **FR-02** | Every parameter can be edited. Edits are validated live (§5), and invalid input blocks Run with an inline message. |
| **FR-03** | γ is linked to α (γ = 1 − α) by default. A lock icon unlinks it so γ can be edited directly. |
| **FR-04** | Preset selector. Choosing a preset fills in all parameters and switches, and any later edit marks the preset as "Modified". |
| **FR-05** | Three independent toggles: Relapse, Seasonality, Bed nets. Their sub-parameters are shown only when the toggle is on. Bed nets includes an ITN/Untreated selector and a coverage slider. |
| **FR-06** | Run executes the engine and starts playback. Controls: Play/Pause, Step ±1 day, Speed (1×–200× days/s, plus "Auto" so a full run takes about 15 s), Scrub bar, Jump to end, Reset. |
| **FR-07** | Live charts grow as playback advances: (a) human compartments over time, (b) mosquito compartments over time, (c) daily new infections F, plus a cumulative J toggle. Hovering shows exact values. Series can be toggled from the legend. Linear/log y-axis switch. |
| **FR-08** | KPI tiles update each frame: Total humans, Sick now, Immune, Cumulative infections J, Cumulative deaths (malaria / total), Infected-mosquito share, Net cost (when nets are on). |
| **FR-09** | Population visual box (§4.4): human and mosquito icons coloured by status, deaths fade out, births fade in, synchronised with the playback frame. |
| **FR-10** | Final summary card at the end of a run: final stocks and shares, peak sick and its day, J, deaths, net cost, cost per infection averted (if a comparison exists), warnings. |
| **FR-11** | Compare mode: overlay the current run on a reference run (default: Baseline with the same T). Solid lines for the scenario, dashed for the reference. A delta table is shown. |
| **FR-12** | Sensitivity tab: one-at-a-time sweeps over β and κ (required by the brief), plus optional q, c and p. Output is a small-multiples chart and a table of J, peak S, final I/N and final IM/M for each value. |
| **FR-13** | Export CSV of the daily results: one row per day, all stocks and flows, with a header block of parameters, switches, engine version and timestamp. |
| **FR-14** | Export charts as PNG (2× resolution, dark or light background) and SVG. Export the comparison or sensitivity table as CSV. |
| **FR-15** | Export/import the parameter set as JSON so runs are reproducible ("Save scenario" / "Load scenario"). |
| **FR-16** | Model-notes panel (in the style of the "AI insights" card): deterministic, rule-based notes such as "Mosquito population declines because b_m < d_m", "Clip mass 0.01 person (day 1)", "Mosquitoes below 1 on day X: transmission ends". No LLM. |
| **FR-17** | CLI: `python -m malaria_sim run --preset basic_2000 --out results/` and `python -m malaria_sim report` regenerate every paper table and figure (matplotlib, same palette). |

### 3.1 Preset scenarios

| Preset ID | Label | T (days) | Relapse | Season | Nets | Notes |
|---|---|---|---|---|---|---|
| `basic_200` | Basic · 200 days | 200 | off | off | off | Handout run 1 |
| `basic_2000` | Basic · 2,000 days | 2000 | off | off | off | Handout run 2 |
| `basic_11500` | Basic · 11,500 days | 11500 | off | off | off | Long run; mosquito die-out |
| `relapse_2000` | Relapse · 2,000 days | 2000 | **on** | off | off | p = 0.17, q = 1/30 |
| `season_2000` | Seasonal · 2,000 days | 2000 | off | **on** | off | b_m,max = 0.02, d_m,max = 0.022 |
| `itn60_2000` | ITN 60% · 2,000 days | 2000 | off | off | **on** | ITN, c = 0.60 (D1) |
| `itn100_2000` | ITN 100% · 2,000 days | 2000 | off | off | **on** | ITN, c = 1.0 (paper default) |
| `untreated60_2000` | Untreated nets 60% | 2000 | off | off | **on** | e_u = 0.18033 |
| `combined_2000` | All extensions | 2000 | on | on | on (ITN 60%) | Not suitable for isolating the effect of nets (paper §3.6) |
| `custom` | Custom | — | — | — | — | Any edit |

Each 2,000-day preset has 200 and 11,500-day variants available through the T field.

---

## 4. Frontend

### 4.1 Visual direction (from the four reference designs)
- **Equa:** rounded-card bento grid, large friendly numerals, pill buttons, a soft violet accent, the insight card.
- **LittleBee:** a glowing line chart with a crosshair tooltip, a calculator-style input panel, an accent CTA button.
- **EFT Energy:** deep navy map canvas, gauge arcs, a cyan/amber highlight pair, a dense left data rail.

**Our synthesis:** an EFT-style deep-navy canvas, Equa's card grid and typography, and LittleBee's glowing chart treatment, with **one** accent colour (violet). Status colours are kept strictly for compartments.

### 4.2 Design tokens

**Font:** Poppins (Google Fonts) at weights 300/400/500/600/700. Tabular numerals are set with `font-variant-numeric: tabular-nums` so counters don't jitter.

| Token | Hex | Use |
|---|---|---|
| `--bg-0` | `#080B12` | App background |
| `--bg-1` | `#0E1320` | Sidebar, top bar |
| `--bg-2` | `#141A2A` | Cards |
| `--bg-3` | `#1C2438` | Inputs, hovered rows |
| `--line` | `#26304A` | Borders, grid lines |
| `--text-1` | `#EEF1F8` | Primary text |
| `--text-2` | `#8E98B3` | Secondary text |
| `--accent` | `#8B7CF6` | Primary buttons, active nav, focus ring |
| `--accent-glow` | `rgba(139,124,246,.35)` | Chart and button glow |
| `--healthy` | `#34D399` | Healthy humans and healthy mosquitoes |
| `--sick` | `#FB923C` | Sick humans and infected mosquitoes |
| `--dead` | `#F43F5E` | Death flash before fade-out; death KPIs |
| `--immune` | `#60A5FA` | Immune humans |
| `--remission` | `#FACC15` | Remission humans |
| `--warn` | `#FBBF24` | Warning chips |

Rules: the status colours mean the same thing in charts, icons, KPI tiles and CSV column badges. Species is shown by **icon shape and line style**: humans use solid lines, mosquitoes use dashed lines in the shared-status colour. All text/background pairs meet WCAG AA (4.5:1). Status is never shown by colour alone: tooltips and legends always carry labels.

Radius 20 px for cards and 999 px for pills. Card padding 20–24 px. Shadows: none, plus a subtle 1 px `--line` border. Glow is used only for the active series and the accent CTA.

### 4.3 Layout (desktop ≥ 1280 px; stacks on tablet)

```
┌ Sidebar ─────┐┌ Top bar: scenario name · preset dropdown · [Run ▶] [Compare] [Export ▾] ────────┐
│ Logo         ││ KPI row: Humans | Sick now | Immune | Cum. infections | Deaths | %IM | Net cost │
│ Simulate     │├───────────────────────────────────────────┬─────────────────────────────────────┤
│ Compare      ││ Human compartments line chart (live)       │ Population visual box               │
│ Sensitivity  ││                                            │  [Village: human icons]             │
│ Results table│├───────────────────────────────────────────┤  [Swarm: mosquito icons]           │
│ About model  ││ Mosquito line chart (live)                 │  legend · scale "1 icon = 5 people" │
│──────────────│├──────────────────────┬────────────────────┼─────────────────────────────────────┤
│ Parameters ▸ ││ Daily infections F   │ Playback controls  │ Model notes / Final summary card    │
│ (collapsible ││                      │ ⏮ ⏯ ⏭ speed scrub  │                                     │
│  groups)     │└──────────────────────┴────────────────────┴─────────────────────────────────────┘
```
The parameter drawer can be pinned open. Toggles for Relapse, Seasonality and Bed nets sit at the top of the drawer as large switch cards.

### 4.4 Population visual box (live icon view)

- **Icons:** simple original SVG glyphs converted to `Path2D`: a person glyph and a mosquito glyph.
- **Scale:** humans default to 1 icon = 5 people (100 icons at t₀) and mosquitoes to 1 icon = 10 (100 icons). The scale adjusts automatically so neither pane exceeds about 300 icons (needed for 11,500-day runs where N reaches about 1,100). The current scale is always shown.
- **Status counts per frame:** each compartment's icon count is `stock / scale`, rounded with the largest-remainder method so the counts add up to `round(N/scale)`.
- **Transitions between frames:**
  - Recolouring (for example healthy → sick) uses a 250 ms colour tween on the icons whose status changed. The engine's flow split decides which status gains and which loses.
  - **Death:** a fractional accumulator adds daily deaths ÷ scale. Each time it passes 1, one icon of the dying compartment flashes `--dead` red, then shrinks and fades to 0 over 600 ms, then is removed.
  - **Birth:** new healthy icons fade in.
  - **Mosquito die-out:** IM and HM icons fade out as M falls. A "No mosquitoes remain" overlay appears when M < scale.
- **Motion:** humans sit in a loose village grid with a slight idle bob. Mosquitoes drift with low-speed noise inside their pane. Everything follows `prefers-reduced-motion`, which switches to instant recolouring and no drift.
- **Counters** under each pane: Healthy / Sick / Immune / Remission / Dead (cumulative) for humans; Healthy / Infected / Dead for mosquitoes.
- **Honesty label:** "Icons show the model's expected counts at the stated scale; they are not individually simulated."

### 4.5 Charts (ECharts)
- Line charts with smooth off (the data is discrete), a faint area gradient under the active series, a crosshair tooltip showing all series and the day, and data zoom for long runs.
- Playback appends data with `setOption({series:[{data}]}, {lazyUpdate:true})` at most once per animation frame. For runs over 2,000 days the engine sends every day but the chart uses LTTB sampling for drawing, while tooltips use the full data.
- Export uses `getDataURL({type:'png', pixelRatio:2, backgroundColor})` and the SVG renderer for vector export.

### 4.6 Frontend non-goals
No authentication, no saving to a database (scenarios are saved to JSON files), no mobile-first layout (it is usable on tablet).

### 4.7 Simplified redesign (approved 3 Dec 2026; overrides §4.1–4.5 where they differ)

The backend, engine and model equations are unchanged. The frontend is simplified to explain the model, with the village stage as the main visual.

**Palette.** The deep-navy base stays. Interface colours widen from one accent to three, none of them shared with a compartment:

| Token | Hex | Use |
|---|---|---|
| `--bg-0` … `--bg-3` | `#070A14` `#0C1222` `#121A2E` `#1A2338` | Background layers |
| `--line` | `#263252` | Borders, grid lines |
| `--accent` | `#8B7CF6` | Primary buttons, active nav, focus |
| `--accent-2` | `#A5B4FC` | Gauges, day ruler, links |
| `--accent-3` | `#C084FC` | End of the violet→fuchsia highlight gradient (Run button, insight card, stage glow) |

Compartment colours (§4.2) keep their meaning everywhere.

**Numbers.** One format everywhere except the Results table and CSV exports, which keep exact values. Counts are whole numbers with separators, values in (0, ½) read "<1", and displayed parts use largest-remainder rounding. Shares have one decimal, purchase totals two decimals, and per-infection costs four decimals. Chart axes show full numbers, never "1.5K" or exponents. The interface states "Counts are rounded to whole numbers; the model uses continuous expected values."

**Simulate page, top to bottom.**
1. Top bar with preset chips, Parameters, Files and Run.
2. Playback with day progress, three speeds (1×, 5×, 25×) and a day ruler marking the sick peak.
3. **Village stage** (main visual): human and mosquito icons, transmission arcs whose strength follows the API's daily `F` (mosquito → human) and `G` (human → mosquito), and pinned count labels.
4. Bento row: compartment tiles, sick-share and infected-mosquito-share gauges, a "village today" donut, a seven-day bar strip of `F` with the current day hatched, and a "What's happening" card whose sentences use only API metrics.
5. Line charts (people, mosquitoes, new infections) without per-chart export menus or log toggles.
6. Final summary.

**Stage accuracy.** One icon scale per run, set from the peak and shared by both species where it fits. Any compartment above zero shows at least one icon. Icons change colour only along model flows (H↔S, S→I, S↔Rm). Births and deaths animate from the daily flow counts. Cumulative deaths are labelled "Deaths so far" and sit apart from living counts.

**Other pages.**
- Compare: one reference dropdown, one overlaid chart, a difference table, and a cost per infection averted that follows the playback day. The day ratio is cost ÷ (reference J − scenario J) from API values, shown only under the backend's conditions. A test checks that its final day equals the API's `cost_per_infection_averted`.
- Sensitivity: the bite rate β and immunity rate κ named in the handout.
- Results table: unchanged.
- Parameters: extension switches and run length up front, rates and starting populations under Advanced. Defaults come from the API. The time step is shown only when it differs from 1 day.
- About: numerical notes, run warnings, the seasonal reading `(cos(2πt/365) + 1)/2 × max`, and how to read the stage.

---

## 5. Validation Rules

Validation runs **on the client** (instant feedback) **and again on the server** (Pydantic models are the authority). The server returns HTTP 422 with field-level messages, and the client shows them inline.

| Field(s) | Rule | Message / behaviour |
|---|---|---|
| H₀, S₀, I₀, Rm₀, HM₀, IM₀ | Real ≥ 0, ≤ 1,000,000 | "Must be between 0 and 1,000,000." |
| N₀ = H₀+S₀+I₀+Rm₀ | > 0 | "The village needs at least one person." |
| M₀ = HM₀+IM₀ | ≥ 0. If 0, show warning W1 | W1: "No mosquitoes — no transmission will occur." |
| S₀ = 0 and IM₀ = 0 | Allowed, show warning W2 | W2: "No infection source — the disease cannot start." |
| b, μ, α, κ, b_m, d_m, q | 0 ≤ x ≤ 1 per day | "Daily rate must be between 0 and 1." |
| γ (when unlocked) | 0 ≤ γ ≤ 1 | Same as above |
| γ + κ + α + μ | Warn W3 if > 1 at Δt = 1 | W3: "Sick outflow exceeds 100%/day; values may be clipped. Consider Δt = 0.1." (Shows for the defaults, which is expected and explained in the tooltip.) |
| β | 0 ≤ β ≤ 5 | Upper bound allows sensitivity sweeps |
| p, c, e_itn | 0 ≤ x ≤ 1 | — |
| e_itn > e_u | Derived check | e_u is recomputed from e_itn and the 39% figure; it is shown read-only unless unlocked |
| b_m,max, d_m,max | 0 ≤ x ≤ 1 | — |
| h | 1 ≤ h ≤ 20 | — |
| k | Integer 1–6 | — |
| u_itn, u_unt | 0 ≤ u ≤ 1,000 | — |
| T | Integer 1–20,000 | "Horizon must be 1–20,000 days." |
| Δt | One of {1, 0.5, 0.25, 0.1, 0.05, 0.01}, and (T/Δt) ≤ 2,000,000 steps | Keeps runs under the performance budget |
| Number input format | Accept `0.000092` and `9.2e-5`; reject blank, NaN, ±Inf, commas used as decimals | — |
| Extension sub-parameters | Validated only when that extension is on | Values are kept when it is off |

**Run-time guards (engine):** stop with a clear error if any stock becomes NaN or Inf. Emit warnings for clip mass > 0.5, a balance residual > 1e-6·N (excluding clipping), M dropping below 1 (and the day), or N below 1.

---

## 6. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Correctness | The engine reproduces the reference values in §8.2 to 1e-9 relative tolerance. Every equation is traceable to paper §3 (a docstring cites the equation number). |
| NFR-02 | Determinism | The same inputs give byte-identical CSV output (no randomness in the engine; icon placement uses a seeded RNG so it is also repeatable). |
| NFR-03 | Performance | 11,500 days at Δt = 1 computes in < 50 ms on the server. API round trip < 500 ms. Playback holds ≥ 50 fps with 600 icons on a mid-range laptop. |
| NFR-04 | Usability | First run takes ≤ 2 clicks (choose preset → Run). Every parameter has units and a tooltip. Keyboard shortcuts: Space (play/pause), ←/→ (step), R (run). |
| NFR-05 | Accessibility | WCAG 2.1 AA contrast. Focus rings. Charts have a data-table alternative (Results table tab). Supports reduced motion. Status never shown by colour alone. |
| NFR-06 | Consistency | One token file drives CSS, ECharts and matplotlib colours. Poppins is used everywhere, including exported PNGs (fonts loaded before export). |
| NFR-07 | Portability | Runs locally with `docker compose up` or `make dev`. Works in current Chrome, Edge, Firefox and Safari. |
| NFR-08 | Maintainability | The engine is a pure-Python package with no web dependencies. Type hints and docstrings throughout. Engine test coverage ≥ 90%. |
| NFR-09 | Traceability | Every export includes the parameters, switches, engine version (git short hash) and timestamp. |
| NFR-10 | Transparency | The UI and CSV label which values are model assumptions (q, h, c, prices) and which come from the handout. |

---

## 7. Architecture & Repository Layout

```
malaria-sim/
├── engine/                      # pure Python, no web deps
│   └── malaria_sim/
│       ├── params.py            # Pydantic Params + validation + presets
│       ├── model.py             # step(), simulate() — §2.3 equations
│       ├── extensions.py        # seasonal a(t), effective beta, net cost
│       ├── metrics.py           # J, deaths, peak, A(T), cost/averted, balance residual
│       ├── sensitivity.py       # one-at-a-time sweeps
│       ├── export.py            # CSV with metadata header
│       ├── report.py            # matplotlib figures + paper tables
│       └── __main__.py          # CLI
│   └── tests/                   # pytest (see §8)
├── api/
│   └── main.py                  # FastAPI app
├── web/                         # React + Vite + TS
│   ├── src/theme/tokens.ts      # single palette source (exported to CSS vars + ECharts theme)
│   ├── src/components/          # KpiTile, ParamPanel, ToggleCard, LineChart, PopulationCanvas, Playback, NotesCard
│   ├── src/state/               # zustand store: params, result, playback frame
│   └── src/lib/validation.ts    # mirrors Pydantic rules
├── results/                     # CLI outputs for the paper (CSV, PNG)
└── docker-compose.yml
```

### 7.1 API

| Method | Path | Body / Query | Returns |
|---|---|---|---|
| GET | `/api/defaults` | — | Default params plus field metadata (units, bounds, help text) |
| GET | `/api/presets` | — | List of presets with their params |
| POST | `/api/simulate` | `Params` | `{ meta, days: [...], series: {H,S,I,Rm,HM,IM,N,M,F,G,...}, metrics, warnings }` |
| POST | `/api/compare` | `{ scenario: Params, reference: Params }` | Both results plus a delta table and A(T) and cost per infection averted |
| POST | `/api/sensitivity` | `{ base: Params, param: "beta", values: [...] }` | One summary per value, plus optional full series |
| POST | `/api/export/csv` | `Params` or a result id | `text/csv` download |

The server computes the **whole trajectory in one call**. The client animates it. That keeps runs deterministic, keeps Python as the only implementation of the maths, and makes playback scrubbable. (Streaming over WebSocket/SSE isn't needed at these sizes and is noted only as an option.)

### 7.2 CSV format
```
# Malaria Transmission Simulator v1.0.0 (a1b2c3d) — exported 2026-12-05T14:03:11+08:00
# preset=itn60_2000 relapse=false seasonality=false nets=true net_type=ITN c=0.6 dt=1
# b=0.000092 mu=0.00001945 alpha=0.00016123 gamma=0.99983877 kappa=0.01 beta=0.24 ...
# net_count=167 net_cost=584.50 J_T=... clip_mass=0.0100
day,H,S,I,Rm,N,HM,IM,M,new_infections_F,new_mosq_infections_G,births_H,deaths_natural,deaths_malaria,recoveries,immunised,relapses,cum_infections_J,cum_deaths,bm_t,dm_t,beta_eff
0,499,1,0,0,500,1000,0,1000,...
```

---

## 8. Verification & Testing

### 8.1 Automated engine tests (pytest)

| Test | Expectation |
|---|---|
| T1 Zero transmission (β = 0) | F = G = 0 for all t; IM stays 0; J = 0 |
| T2 No source (S₀ = 0, IM₀ = 0) | No infection ever occurs |
| T3 No mosquitoes (M₀ = 0) | F = 0 (guarded division); no crash |
| T4 Human balance | Before clipping, ΔN = bN − μN − αS each step (≤ 1e-9) |
| T5 Mosquito balance | Before clipping, ΔM = (b_m − d_m)M; with no seasonality, M(t) = 1000·(1 − 0.001)^t exactly |
| T6 Non-negativity | All stored stocks ≥ 0; clip mass is reported |
| T7 Relapse off | Rm ≡ 0 and the results equal the base equations |
| T8 Relapse on with p = 0 | No S inflow from Rm; Rm drains to H |
| T9 Seasonal function | a(0) = 1, a(182.5) = 0; mean of b_m(t) over 365 days = 0.01 (±1e-6); b_m(t) ≤ d_m(t) always |
| T10 Nets | c = 0 → identical to baseline; βe = 0.24·(1 − 0.5·0.6) = 0.168 |
| T11 Untreated efficacy | e_u = 0.180327… |
| T12 Net cost | c = 1 → 278 nets, $973.00 (ITN); c = 0.6 → 167 nets, $584.50 |
| T13 Convergence | |J(Δt=0.5) − J(Δt=0.25)| < |J(Δt=1) − J(Δt=0.5)| (first-order convergence) |
| T14 Determinism | Two runs give byte-identical CSV |
| T15 Monotonic sensitivity | J(T) increases with β (sweep); final I/N increases with κ |
| T16 Validation | Each rule in §5 rejects bad input with a 422 and the expected field name |
| T17 Golden files | `basic_200`, `basic_2000` and `basic_11500` match stored CSVs |

### 8.2 Reference values from the prototype (Δt = 1; confirm in the final engine)

| Run | H | S | I | Rm | N | HM | IM | J |
|---|---|---|---|---|---|---|---|---|
| Basic 200 | 422.43 | 57.54 | 26.91 | — | 506.88 | 345.8 | 472.88 | 2,776 |
| Basic 2,000 | 118.87 | 6.09 | 445.03 | — | 570.00 | 106.1 | 29.15 | 46,100 |
| Basic 11,500 | 230.92 | 8.03 | 884.06 | — | 1,123.02 | ≈0 | ≈0 | 102,428 |
| Relapse 2,000 | 112.80 | 8.68 | 191.70 | 261.51 | 574.69 | 98.8 | 36.38 | 16,474 |
| Seasonal 2,000 | 121.17 | 5.77 | 443.08 | — | 570.03 | 106.9 | 27.10 | 45,903 |
| ITN 60% 2,000 | 237.78 | 8.11 | 326.41 | — | 572.31 | 107.5 | 27.70 | 33,630 |

What these suggest for the Discussion (to be confirmed): the epidemic establishes within 200 days. Over 2,000 days immunity builds up and the mosquito population shrinks, because b_m < d_m. By 11,500 days the mosquitoes are effectively extinct and transmission stops. Relapse moves people into remission, which protects them, so they are not counted in J, and that cuts J sharply. This is a modelling effect to discuss and not to oversell as a benefit. Under these settings seasonality changes the long-run totals very little. ITN at 60% coverage reduces J by about 27% at 2,000 days.

### 8.3 Frontend checks
- Component tests (Vitest + Testing Library) for validation messages, toggles showing and hiding sub-parameters, and a preset filling every field.
- One Playwright smoke test: load → choose `basic_200` → Run → wait for the end → the KPI "Sick now" matches the API value → download CSV and PNG.
- Manual visual QA against the tokens: contrast check, Poppins loaded, reduced-motion mode.

---

## 9. Intended User Workflow

1. **Open the app.** `basic_200` is preselected and the parameter drawer shows the handout defaults.
2. **Choose a scenario** from the preset dropdown, or switch to Custom and edit values. Validation runs as you type, and warnings (W1–W3) show as chips.
3. **Toggle extensions** (Relapse / Seasonality / Bed nets) and adjust their sub-parameters if needed.
4. **Run.** Playback starts: charts grow day by day, KPI tiles count up, icons recolour, and dying icons flash red and fade.
5. **Control playback:** pause, scrub, change speed or jump to the end. The final summary card appears when the run finishes.
6. **Compare** against Baseline (or any saved scenario) to see the dashed overlay, the delta table, infections averted and cost per infection averted.
7. **Sensitivity:** choose β or κ, set values (defaults: β ∈ {0.12, 0.18, 0.24, 0.30, 0.36}; κ ∈ {0.005, 0.01, 0.02, 0.05, 0.10}) and view the small multiples and table.
8. **Export** CSV, PNG/SVG and the scenario JSON. These files go straight into the paper.
9. **For the paper:** run `python -m malaria_sim report` to regenerate every table and figure in §10 in one step.

---

## 10. Paper Updates After the System Is Done (ACM format)

### 10.1 Sections 1–3 (small edits)
- **Abstract:** replace "no calibrated predictions … asserted" framing with a 2–3 sentence summary of the actual findings and the verification result.
- **§1.2 Objectives:** add objective (5) "implement and verify the model in Python with an interactive simulator".
- **§3.2 Table 1:** add the c = 0.6 preset value if D1 is confirmed. Add a row for Δt.
- **§3.4:** add one sentence explaining that the handout's formula is read as [1 + cos(·)]/2 (D4).
- **§3.6:** keep the clipping explanation, then point to the convergence evidence in §6 instead of leaving it open.

### 10.2 Section 4 — Program Codes (Python)
- 4.1 Software architecture: a figure of engine → API → web, plus the CLI.
- 4.2 Core engine listing: `step()` and `simulate()` in full (about 60 lines), with comments mapping each line to an equation number.
- 4.3 Extensions listing: `seasonal_rates()`, `effective_beta()`, `net_cost()`.
- 4.4 Metrics and export (short excerpt).
- 4.5 The simulator interface: 2–3 screenshots (main dashboard, compare view, icon view) with captions. One sentence noting that the icon view shows expected counts.
- 4.6 Reproducibility: repository link, how to run, engine version. The full code goes in an appendix or repository; only excerpts go in the body to respect ACM page limits.

### 10.3 Section 5 — Discussion of Results (tables)
| Table | Contents |
|---|---|
| 5.1 | Basic model at T = 200 and 2,000 (and 11,500): final H, S, I, N, HM, IM, M; shares; peak S and day; J; deaths |
| 5.2 | Sensitivity to β: J, peak S, final I/N, final IM/M for each β |
| 5.3 | Sensitivity to κ: same columns |
| 5.4 | Extensions compared with baseline (same T): Relapse, Seasonal, ITN 60%, ITN 100%, Untreated 60%, Combined. Columns: J, ΔJ, % change, malaria deaths, final I/N |
| 5.5 | Bed-net economics: net type, c, n_net, C_net, A(T), cost per infection averted |
| 5.6 (optional) | Relapse sensitivity to q and p |

Figures: human compartments (200 d, 2,000 d), mosquito compartments, the seasonal overlay, the nets overlay, sensitivity small multiples. Each table is followed by 1–2 paragraphs of interpretation. Mention that an episode lasts about one day (§2.4) when explaining J.

### 10.4 Section 6 — Validation, Analysis and Reporting
- 6.1 **Verification:** results of tests T1–T17 as a pass/fail table; the balance-identity residuals; the clip-mass table; the Δt convergence table (§2.4).
- 6.2 **Face validity:** check that the trends are qualitatively plausible against the literature, for example the ITN direction and size compared with Lengeler 2004, and that seasonal forcing produces annual oscillations.
- 6.3 **Limits of validation:** there is no calibration to Ghana incidence data. The Ghana report is used for context (net prices, seasonality, prevalence), not for fitting. State which parameters are assumptions.
- 6.4 **Sensitivity analysis summary:** which parameter drives the outcomes most. Note that one-at-a-time sweeps are not a global uncertainty analysis (as the paper already says).
- 6.5 **Reporting:** how results were exported and reproduced.

### 10.5 Section 7 — Conclusion
Answer the questions from §1.1: how each extension changes transmission, which assumptions control the trajectories, and what nets cost per infection averted. Then list limitations and future work: stochastic version, E-compartment, waning immunity, net decay, calibration, competing-outflow scheme.

### 10.6 Section 8 — Complete References (add to the existing [1]–[3])
- Gordon, S. I. & Guilfoos, B. (2017). *Introduction to Modeling and Simulation with MATLAB® and Python.* CRC Press. (Ch. 14, Malaria Model)
- Mandal, S., Sarkar, R. R. & Sinha, S. (2011). Mathematical models of malaria — a review. *Malaria Journal* 10:202.
- Lengeler, C. (2004). Insecticide-treated bed nets and curtains for preventing malaria. *Cochrane Database Syst. Rev.* CD000363. doi:10.1002/14651858.CD000363.pub2
- Pryce, J., Richardson, M. & Lengeler, C. (2018). Insecticide-treated nets for preventing malaria. *Cochrane Database Syst. Rev.* CD000363.pub3 (current evidence update)
- Ghana Statistical Service (2021). *Ghana 2021 Population and Housing Census, Preliminary Report* (average household size 3.6).
- Ghana Statistical Service & ICF (2023). *Ghana Demographic and Health Survey 2022* (ITN access and use).
- Asante, F. A. & Asenso-Okyere, K. (2003). *Economic Burden of Malaria in Ghana.* ISSER / WHO-AFRO.
- Battle, K. E. et al. (2014). Geographical variation in *Plasmodium vivax* relapse. *Malaria Journal* 13:144.
- White, N. J. (2011). Determinants of relapse periodicity in *Plasmodium vivax* malaria. *Malaria Journal* 10:297.
- CDC, *Malaria — Biology*; NIAID, *Malaria*; WHO, *Malaria* and the Global Health Observatory (handout references).
- Software: Python, NumPy, pandas, FastAPI, Apache ECharts, React (cite the versions used).

---

## 11. Milestones

| Phase | Deliverable | Done when |
|---|---|---|
| P1 Engine | `malaria_sim` package, CLI, tests T1–T17 | All tests pass; §8.2 values reproduced |
| P2 API | FastAPI endpoints, Pydantic validation | 422s for every §5 rule; OpenAPI docs work |
| P3 UI shell | Tokens, layout, parameter panel, presets, toggles | Presets fill every field; validation shown inline |
| P4 Live visuals | ECharts playback, KPI tiles, icon canvas, playback controls | 11,500-day run plays smoothly; icons match counts |
| P5 Compare + Sensitivity + Export | Overlay, delta table, sweeps, CSV/PNG/SVG/JSON | Exports open correctly in Excel and Word |
| P6 Paper | `report` CLI outputs; Sections 4–8 drafted; Sections 1–3 edits | All tables and figures regenerated from one command |
| P7 QA | Playwright smoke test, accessibility pass, final review | NFRs met; another team member reruns from a clean clone |

---

## 12. References used to build this plan
- Malaria Modeling Project handout; Final Project brief; paper draft Sections 1–3 (provided by the team).
- Asante & Asenso-Okyere (2003), *Economic Burden of Malaria in Ghana* (provided): ITN ≈ US$4.98 and untreated ≈ US$4.13 per net; peak transmission after the major rainy season.
- Lengeler (2004), Cochrane CD000363: https://doi.org/10.1002/14651858.CD000363.pub2
- Ghana 2021 PHC provisional results (household size 3.6): https://statsghana.gov.gh
- Ghana DHS 2022 key indicators (43% slept under an ITN; two-thirds have access): https://dhsprogram.com/pubs/pdf/DM161/DM161.pdf
- Battle et al. (2014), *Malaria Journal* 13:144: https://doi.org/10.1186/1475-2875-13-144
- Rate-to-probability conversion (for the rejected competing-outflow option): Alarid-Escudero et al., cohort state-transition tutorial, https://arxiv.org/abs/2001.07824
