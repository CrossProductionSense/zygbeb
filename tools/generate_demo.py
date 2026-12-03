"""Build the deterministic, entirely synthetic NQ-format example. No external inputs."""
import csv
import io
import random
from datetime import datetime, timedelta
from pathlib import Path

HEADER = "ts_utc,open,high,low,close,volume,contract,expiry_month,instrument_id,roll,offset_points,source_degraded"
DAYS = (16, 19, 20, 21, 22, 23, 27, 28, 29, 30)


def generate():
    rng = random.Random(42112)
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(HEADER.split(","))
    last = 48000
    for day in DAYS:
        start = datetime(2022, 12, day, 14, 30)
        last += rng.randint(-150, 150)
        for minute in range(390):
            stamp = start + timedelta(minutes=minute)
            scale = 20 if minute < 45 or minute > 340 else 11
            close = last + rng.randint(-scale, scale)
            high = max(last, close) + rng.randint(0, 10)
            low = min(last, close) - rng.randint(0, 10)
            prices = [f"{t/4:.2f}" for t in (last, high, low, close)]
            writer.writerow([stamp.strftime("%Y-%m-%dT%H:%M:00Z"), *prices,
                             rng.randint(60, 760), "NQ-DEMO", "202303", 0, 0, 0, 0])
            last = close
    return output.getvalue().encode("ascii")


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[1] / "sample" / "nq-demo.csv"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(generate())
    print(f"Wrote {len(DAYS)} simulated sessions to {path}")
