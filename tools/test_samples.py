# 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
"""Regression tests using only generated data. Run python tools/test_samples.py."""
import tempfile
import unittest
from datetime import date
from pathlib import Path

from extract_private import extract, open_minute
from generate_demo import generate


class SampleTests(unittest.TestCase):
    def test_demo_is_reproducible(self):
        expected = Path(__file__).resolve().parents[1] / "sample" / "nq-demo.csv"
        self.assertEqual(expected.read_bytes(), generate())

    def test_new_york_open(self):
        for month, day, expected in [(3, 11, 870), (3, 14, 810), (11, 4, 810), (11, 7, 870)]:
            self.assertEqual(open_minute(date(2022, month, day)), expected)

    def test_complete_sessions_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.csv"
            target = Path(tmp) / "private.csv"
            source.write_bytes(generate())
            extract(source, target, "2022-12-16")
            self.assertEqual(source.read_bytes(), target.read_bytes())
            with self.assertRaises(FileExistsError):
                extract(source, target, "2022-12-16")

    def test_refuses_short_input_and_reserved_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.csv"
            target = Path(tmp) / "private.csv"
            lines = generate().splitlines(keepends=True)
            source.write_bytes(lines[0] + b"".join(lines[2:]))
            for start in ["2022-12-16", "2023-01-01"]:
                with self.assertRaises(ValueError):
                    extract(source, target, start)
            self.assertFalse(target.exists())


if __name__ == "__main__":
    unittest.main()
