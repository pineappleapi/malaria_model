"""Rebuild the Phase 1 CSV fixtures from paper §§3.2–3.6 with the standard library.

This independent accounting uses decimal arithmetic and explicit transfers
between compartments. It imports no production code or preset definitions.
Run directly with Python 3.11+ only when reviewing a specification change.
"""

import csv
import gzip
import math
from decimal import Decimal as D
from decimal import localcontext
from pathlib import Path


HERE = Path(__file__).resolve().parent
FIELDS = ("day", "H", "S", "I", "Rm", "HM", "IM", "N", "M", "J")
HORIZONS = (200, 2_000, 11_500)


def trajectory(days: int, scenario: str = "basic"):
    """Yield independently evaluated daily stocks and cumulative incidence."""
    zero = D(0)
    b, mu, alpha = D(".000092"), D(".00001945"), D(".00016123")
    gamma, kappa = 1 - alpha, D(".01")
    beta = D(".24") * (1 - D(".50") * D(".60")) if scenario == "itn60" else D(".24")
    h, s, immune, rem = D(499), D(1), zero, zero
    hm, im, infections = D(1000), zero, zero

    for day in range(days + 1):
        humans, mosquitoes = h + s + immune + rem, hm + im
        yield (day, h, s, immune, rem, hm, im, humans, mosquitoes, infections)
        if day == days:
            return

        # Paper §3.3. Entries in each column transfer the same number out of
        # one stock and into the next, using only the opening balances.
        f = beta * h * im / mosquitoes if mosquitoes else zero
        g = beta * hm * s / (humans + 1)
        recovery, immunisation = gamma * s, kappa * s
        if scenario == "relapse":
            remit, exit_rem = recovery, rem / 30
            relapse = D(".17") * exit_rem
        else:
            remit = exit_rem = relapse = zero
        if scenario == "season":
            scale = (1 + D(str(math.cos(math.tau * (day % 365) / 365)))) / 2
            bm, dm = D(".02") * scale, D(".022") * scale
        else:
            bm, dm = D(".01"), D(".011")

        next_h = h * (1 - mu) + b * humans + recovery - remit + exit_rem - relapse - f
        next_s = s * (1 - mu - alpha) + f + relapse - recovery - immunisation
        next_i = immune * (1 - mu) + immunisation
        next_r = rem * (1 - mu) + remit - exit_rem
        next_hm = hm * (1 - dm) + bm * mosquitoes - g
        next_im = im * (1 - dm) + g
        h, s, immune, rem, hm, im = (
            max(zero, x) for x in (next_h, next_s, next_i, next_r, next_hm, next_im)
        )
        infections += f


def csv_bytes(rows) -> bytes:
    """Round decimal counts to 18 significant digits and use stable CSV bytes."""
    from io import StringIO

    stream = StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(FIELDS)
    for day, *counts in rows:
        writer.writerow([day, *(format(value.normalize(), ".18g") for value in counts)])
    return stream.getvalue().encode("ascii")


def main() -> None:
    """Write full trajectories for all baselines and one endpoint per §8.2 row."""
    endpoints = []
    with localcontext() as context:
        context.prec = 50
        for days in HORIZONS:
            rows = list(trajectory(days))
            name = f"basic_{days}"
            (HERE / f"{name}.csv.gz").write_bytes(gzip.compress(csv_bytes(rows), mtime=0))
            endpoints.append((name, rows[-1]))
        for name in ("relapse", "season", "itn60"):
            row = next(row for row in trajectory(2_000, name) if row[0] == 2_000)
            endpoints.append((f"{name}_2000", row))

        with (HERE / "endpoints.csv").open("w", encoding="ascii", newline="") as stream:
            writer = csv.writer(stream, lineterminator="\n")
            writer.writerow(["preset", *FIELDS])
            for name, (day, *counts) in endpoints:
                writer.writerow([name, day, *(format(x.normalize(), ".18g") for x in counts)])


if __name__ == "__main__":
    main()
