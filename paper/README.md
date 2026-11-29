# Course paper

Open **paper.pdf** for the complete ACM-format paper. The editable LaTeX manuscript starts in `paper.tex`, includes the results in `analysis.tex` and cites the sources in `references.tex`. The authors’ original stock-and-flow diagram is preserved from page 2 of `docs/paper_sections_1-3.pdf`. Both dashboard images in `assets/` are captures of the running application.

Use Python 3.11 in the repository root.

```console
python -m pip install -e ".[report,test]"
python -m malaria_sim report
```

The report command writes eight CSV tables, four PNG figures and the fixed scenario settings to `results/report/`. Use `--out DIRECTORY` to change the destination. The CSVs retain additional digits and diagnostics. The verification CSV records the most recent checked-in T1–T17 evidence. The plots use Poppins Regular from the Google Fonts Poppins collection, distributed with its SIL Open Font License in the engine assets.

To rebuild the PDF, put [Tectonic](https://tectonic-typesetting.github.io/) on the path and run the following command. The first compilation downloads its standard TeX bundle, which includes ACM’s `acmart` class. The builder refreshes all derived tables and figures, executes the numbered acceptance tests and extracts the published code listings from the installed engine. Its intermediate files appear in `paper/generated/`.

```console
python paper/build.py
```

For a separate LaTeX installation with `acmart`, first run `python paper/build.py --prepare-only`, then compile `paper/paper.tex` from its own directory with XeLaTeX and repeat until its references resolve. Use `python paper/verify.py` to refresh the checked-in T1–T17 export from a new test run.

## Oral presentation notes

1. Start with the compartment diagram. Follow the two dashed arrows, define an infection event, and distinguish a recurrent episode.
2. Show the 200- and 2,000-day baseline plots. Explain why the first panel ends before the sick peak, and why repeated infections can outnumber the people living in the village.
3. Use the extension and cost tables to compare 60% ITNs with the matched no-net reference. Explain why the combined scenario uses a different reference and how the assumed effect changes the denominator.
4. Close with the step-refinement table. Separate numerical verification from field validation, and explain why sustained incidence after the modeled mosquito population falls below one is a limitation.
