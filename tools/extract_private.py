"""Select 10 complete NQ day sessions from a private QBit CSV. Python 3.10+."""
import argparse
import csv
import hashlib
import os
from datetime import date, datetime, timedelta
from itertools import groupby
from pathlib import Path

from generate_demo import HEADER


def open_minute(day):
    # US Eastern DST rules for the supported 2010–2022 window.
    def sunday(month):
        first = date(day.year, month, 1)
        return first + timedelta(days=(6 - first.weekday()) % 7)
    return 810 if sunday(3) + timedelta(days=7) <= day < sunday(11) else 870


def sessions(source, start):
    with source.open("r", encoding="utf-8-sig", newline="") as stream:
        records = csv.reader(stream)
        if next(records, None) != HEADER.split(","):
            raise ValueError("Expected the QBit one-minute NQ CSV header.")
        previous = ""
        for key, group in groupby(records, lambda row: row[0][:10]):
            if key >= "2023-01-01":
                break
            if key < start:
                continue
            day = date.fromisoformat(key)
            if day.weekday() > 4:
                continue
            opening = open_minute(day)
            selected = []
            for row in group:
                if len(row) != 12 or previous >= row[0]:
                    raise ValueError("Unexpected CSV fields or timestamp order.")
                previous = row[0]
                ts = datetime.strptime(row[0], "%Y-%m-%dT%H:%M:00Z")
                if opening <= ts.hour * 60 + ts.minute < opening + 390:
                    selected.append(row)
            contracts = {(r[6], r[7]) for r in selected}
            if len(selected) == 390 and len(contracts) == 1 and all(r[11] == "0" for r in selected):
                yield selected


def extract(source, output, start):
    if not "2010-06-07" <= start < "2023-01-01" or date.fromisoformat(start).isoformat() != start:
        raise ValueError("Choose a date from 2010-06-07 through 2022-12-31.")
    chosen = []
    for session in sessions(source, start):
        chosen.extend(session)
        if len(chosen) == 3900:
            break
    if len(chosen) != 3900:
        raise ValueError("Fewer than 10 complete, unflagged sessions before the reserve date.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(HEADER.split(","))
        writer.writerows(chosen)
    return hashlib.sha256(output.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Local NQ_1m_continuous.csv")
    parser.add_argument("--start", default="2010-06-07", help="First eligible date, YYYY-MM-DD")
    parser.add_argument("--output", type=Path, default=Path(os.getenv("LOCALAPPDATA") or Path.home()) /
                        "QBitEnginePublic" / "private" / "nq-10.csv")
    args = parser.parse_args()
    output = args.output.expanduser().resolve()
    if output.is_relative_to(Path(__file__).resolve().parents[1]) or output.suffix.lower() != ".csv":
        parser.error("Choose a new .csv path outside the repository.")
    try:
        digest = extract(args.source, output, args.start)
    except (OSError, ValueError, IndexError, csv.Error) as error:
        parser.error(str(error))
    print("Saved 3,900 private bars locally. Start a new engine process in PowerShell with")
    print("$env:QBIT_CSV = '" + str(output).replace("'", "''") + "'")
    print("$env:QBIT_CSV_SHA256 = '" + digest + "'")


if __name__ == "__main__":
    main()
