"""Check dX output against Python's CSV writer and strict reader."""

import csv
import io
import itertools
import sys

values = ["", " ", "a", "🙂", ",", '"', 'a"b', "\r", "\n", "\r\n", "a\0b", 'x,"y"\nz']
rows = [[], *([s] for s in values), *map(list, itertools.product(values, repeat=2)),
        ["", "x", "", '"', ""], ["a" * 80000 + '"', "b" * 80000]]

expected = io.StringIO(newline="")
csv.writer(expected, lineterminator="\r\n").writerows(rows)
actual = sys.stdin.buffer.read().decode("utf-8")
if actual != expected.getvalue():
    raise AssertionError("dX and Python disagree on CSV quoting or record separators")
if list(csv.reader(io.StringIO(actual, newline=""), strict=True)) != rows:
    raise AssertionError("Python's strict CSV reader did not recover the original fields")
