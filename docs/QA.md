# Simulator verification

Release checks run on Windows on November 30, 2026. Reproduce the frontend tests with the commands in the README and the numerical results with `python -m malaria_sim report`.

| Check | Result |
| --- | --- |
| Automated tests | 167 Python tests passed with 96.08% combined engine/API statement coverage. All 26 frontend unit tests and 12 browser workflow tests passed. |
| Model verification | All 17 numbered criteria passed. The three baseline trajectories agreed with the independent decimal fixtures across 13,703 daily rows. The paper reports clipping, balance residuals and step refinement. |
| Browser workflows | Chromium, Firefox, WebKit and installed Microsoft Edge ran the baseline and intervention workflows. The tests checked keyboard stepping, the final sick KPI against the API, net-cost comparison, parameter sensitivity, results paging and file downloads. WebKit ran on Windows. Native Safari on macOS was unavailable. |
| Accessibility | Chromium axe checks reported zero WCAG 2/2.1 A and AA violations in the overview, parameters dialog, comparison, populated sensitivity table, daily results, about view and 390-pixel mobile overview. Keyboard and reduced-motion workflows ran in all four browser configurations. The additional Firefox axe injection crashed the headless browser on this host. |
| Engine benchmark | Median 39.91 ms over nine single runs of 11,500 days with the default one-day step on this machine. |
| HTTP benchmark | A local persistent client received the full 5,175,034-byte response in a median 116.55 ms over five warm requests, or 205.30 ms including the dashboard’s half-step check. The timing ends when the client receives the response body. |
| Playback benchmark | Headless Chromium averaged 86.6 animation callbacks/s over a 15-second playback with three charts, 600 icons and an 11,500-day trajectory. Its 95th-percentile frame interval was 14 ms. Hardware and browser settings affect this result. |
| Microsoft Office | Desktop Excel read days 0–200 as 201 data rows with 29 data columns. The UTF-8 metadata and day-200 sick count of 57.5372081609879 appeared correctly. Desktop Word saved and reopened the exported PNG and SVG as two figures and retained the original vector graphic. |
| Report | The 12-page ACM PDF was rendered and visually reviewed. A clean wheel installation from outside the checkout produced eight CSV tables, four nonblank PNGs and a scenario manifest. Both interface images in the paper were captured from the running dashboard. |
| Packaging | The native launcher and Docker Compose are provided. The Compose configuration passed validation. The Docker daemon was stopped on this machine, so the container build was not exercised. |

## Teammate independent rerun

1. Clone the review branch with `git clone --branch codex/complete-simulator https://github.com/pineappleapi/malaria_model.git`.
2. In the new checkout, run `python scripts/dev.py` or `py scripts/dev.py` on Windows. Open the address printed by the server.
3. Choose **Basic · 200 days**, select **Run**, and jump to the end. Confirm **2,776.48** cumulative infections and **57.54** sick people. Download the daily CSV and check that the last row is day 200.
4. From the same branch, open `paper/paper.pdf` and compare the endpoint with the baseline table. Record the commit, operating system and result when signing off. Independent team-member sign-off and the oral presentation are the authors’ remaining steps.
