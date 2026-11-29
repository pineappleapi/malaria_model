"""Build the paper's T1–T17 evidence table from actual pytest JUnit records."""

from pathlib import Path
from tempfile import TemporaryDirectory
import csv
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CHECKS = (
    "Zero transmission",
    "No infection source",
    "No mosquitoes",
    "Human mass balance",
    "Mosquito balance and analytic total",
    "Nonnegativity and clipping",
    "Baseline hand calculation",
    "Zero relapse share",
    "Annual extrema and mean",
    "Net transmission coefficient",
    "Untreated efficacy",
    "Household rounding and cost",
    "Step refinement",
    "Repeatable exports",
    "Sensitivity directions",
    "Input validation and finite arithmetic",
    "Independent daily reference values",
)


def write_evidence(junit: Path, destination: Path):
    cases = ET.parse(junit).findall(".//testcase")
    with destination.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("test", "check", "cases", "result"))
        for n, label in enumerate(CHECKS, 1):
            matches = [
                case
                for case in cases
                if re.match(f"test_t{n:02d}_", case.get("name", ""))
            ]
            if not matches:
                raise ValueError(f"T{n} missing from test evidence.")
            passed = all(
                all(c.tag not in ("failure", "skipped", "error") for c in case)
                for case in matches
            )
            writer.writerow(
                (f"T{n}", label, len(matches), "Pass" if passed else "Review")
            )


def verify(destination: Path):
    with TemporaryDirectory() as tmp:
        junit = Path(tmp) / "verification.xml"
        subprocess.run(
            [
                sys.executable,
                "-m",
                "pytest",
                "engine/tests/test_verification.py",
                "engine/tests/test_validation.py",
                "-q",
                "-k",
                "test_t",
                f"--junitxml={junit}",
            ],
            cwd=ROOT,
            check=True,
        )
        write_evidence(junit, destination)


if __name__ == "__main__":
    verify(ROOT / "engine/malaria_sim/assets/verification.csv")
