# Kickoff prompt for Claude Code

Paste the block below into Claude Code from the repository root.

```
We're building the Malaria Transmission Simulator described in docs/PLAN.md.
Read docs/PLAN.md fully first — it is the spec. The decisions in §0.1 (D1–D5)
are CONFIRMED by me: ITN coverage c = 0.60 preset, horizons 200/2000/11500,
forward Euler Δt=1 default with optional sub-steps and logged clipping,
seasonality a(t) = [1+cos(2πt/365)]/2, stack = Python engine + FastAPI +
React/Vite/TS + ECharts + Canvas.

Source of truth for equations: docs/paper_sections_1-3.pdf §3 and
docs/malaria_project.pdf. Do not change any model equation without asking me.
Every function in the engine must cite the paper equation it implements.

Design: match the look of the images in docs/design-refs/ (dark navy canvas,
rounded card grid, glowing line charts, gauge/KPI tiles). Use ONLY the tokens
in PLAN.md §4.2 and Poppins everywhere. Status colours (healthy green, sick
orange, dead red, immune blue, remission yellow) are reserved for compartments.
The icons must be original glyphs.

Work phase by phase following PLAN.md §11 (P1 → P7). For each phase:
1. Briefly state what you'll build.
2. Build it.
3. Run the tests/checks listed for that phase in §8 and show me the output.
4. Stop and wait for my OK before starting the next phase.

P1 is done only when all engine tests T1–T17 pass AND the reference values
in §8.2 are reproduced (state any difference). Start with P1 now.
```

## Tips
- After P1 passes, ask Claude Code to update `CLAUDE.md` with the real run/test commands.
- For a visual check during P3–P4, ask it to screenshot the running app and compare it with `docs/design-refs/`.
