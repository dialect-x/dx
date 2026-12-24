"""Emits independent decimal parsing and rendering vectors for the text Wasm checks."""

import math
import re
import struct
from decimal import Decimal


_INFINITY32 = 0x7F800000
_SCALE = 5**150


def _units(bits):
    """Expresses a positive binary32 value in units of 2^-149."""
    field = bits >> 23
    return bits if not field else (0x800000 | (bits & 0x7FFFFF)) << (field - 1)


def _midpoint(bits):
    """Returns the upper rounding boundary in units of 10^-150."""
    return (_units(bits) + _units(bits + 1)) * _SCALE


def _parse32(source):
    """Rounds a decimal directly to binary32 using exact integer comparisons."""
    sign, whole, fraction, exponent = re.fullmatch(
        r"([+-]?)([0-9]*)(?:\.([0-9]*))?(?:[eE]([+-]?[0-9]+))?", source
    ).groups("")
    negative = 0x80000000 if sign == "-" else 0
    # Remove padding and classify extreme exponents before converting long strings to integers.
    digits = whole + fraction
    significant = digits.strip("0")
    if not significant:
        return negative
    if len(exponent.lstrip("+-").lstrip("0")) > len(str(len(source) + 50)):
        return negative if exponent.startswith("-") else -1
    power = int(exponent or "0") + len(whole) - len(digits.rstrip("0"))
    if power + len(significant) < -45:
        return negative
    if power + len(significant) > 39:
        return -1
    scaled = (int(significant) << 150) * 10 ** max(0, power)
    denominator = 10 ** max(0, -power)
    lo, hi = 0, _INFINITY32
    while lo < hi:
        mid = (lo + hi) // 2
        boundary = (_units(mid) + _units(mid + 1)) * denominator
        if scaled > boundary or (scaled == boundary and mid & 1):
            lo = mid + 1
        else:
            hi = mid
    return -1 if lo == _INFINITY32 else negative | lo


def _layout(value):
    """Applies the dX thresholds for decimal and exponential notation."""
    if value.is_nan():
        return "NaN"
    if value.is_infinite():
        return str(value)
    if not value:
        return "-0" if value.is_signed() else "0"
    sign = "-" if value.is_signed() else ""
    exponent = value.adjusted()
    digits = "".join(map(str, value.as_tuple().digits)).rstrip("0")
    if exponent < -6 or exponent >= 21:
        suffix = "." + digits[1:] if len(digits) > 1 else ""
        return f"{sign}{digits[0]}{suffix}e{exponent:+}"
    if exponent < 0:
        return sign + "0." + "0" * (-1 - exponent) + digits
    point = exponent + 1
    if len(digits) <= point:
        return sign + digits.ljust(point, "0")
    return sign + digits[:point] + "." + digits[point:]


def _render32(raw):
    """Selects the nearest shortest decimal inside the binary32 rounding interval."""
    bits = raw & 0x7FFFFFFF
    sign = "-" if raw & 0x80000000 else ""
    if bits > _INFINITY32:
        return "NaN"
    if bits == _INFINITY32:
        return sign + "Infinity"
    if not bits:
        return sign + "0"
    value = 2 * _units(bits) * _SCALE
    # Odd significands exclude both ties.
    low = _midpoint(bits - 1) + (bits & 1)
    high = _midpoint(bits) - (bits & 1)
    step = 10 ** (len(str(value)) - 1)
    for _ in range(9):
        down = value - value % step
        candidates = [x for x in (down, down + step) if low <= x <= high]
        if candidates:
            best = min(candidates, key=lambda x: (abs(value - x), (x // step) % 2))
            return sign + _layout(Decimal(f"{best}e-150"))
        step //= 10
    raise AssertionError(f"No binary32 spelling for {bits:x}")


def _sources(next_word):
    """Generates parse inputs around midpoints, exponent transitions and long tails."""
    yield from (
        "0", "-0", "+.5", "10.", "1.e+03", "-0.00E-2", "0012.3400",
        "9007199254740993", "9007199254740995", "1e308", "1.7976931348623157e308",
        "1.7976931348623159e308", "-1e309", "5e-324", "-2e-324", "2.2250738585072014e-308",
        "1e" + "9" * 5000, "-0e" + "9" * 5000, "-1e-" + "9" * 5000,
        "1" + "0" * 10000 + "e-10000", "0." + "0" * 10000 + "1e10001",
    )
    for odd, power in (
        (1, -1075), (3, -1075), (2**53 - 1, -1075), (2**53 + 1, -1075),
        (2**53 + 1, -53), (2**53 + 3, -53), (2**54 - 1, 970),
    ):
        numerator = odd * 5 ** (-power) if power < 0 else odd << power
        for delta in (-1, 0, 1):
            for sign in ("", "-"):
                yield f"{sign}{numerator * 10**1000 + delta}e{min(0, power) - 1000}"
    for field in range(255):
        sign = "-" if field % 2 else ""
        for offset in (-1, 0, 1, 0x7FFFFF):
            bits = (field << 23) + offset
            if bits >= 0:
                for delta in (-1, 0, 1):
                    yield f"{sign}{_midpoint(bits) + delta}e-150"
    yield "1.000000059604644775390625" + "0" * 1000 + "1"
    for power in range(-11, 12):
        for digits in ("9999999", "10000001"):
            yield f"{digits}e{power}"
    for power in range(-23, 24):
        for digits in ("1", "999999999999999", "1000000000000001"):
            yield f"{digits}e{power}"
    for i in range(600):
        size = 1000 if i % 10 == 0 else next_word() % 30 + 1
        digits = "".join(str(next_word() % 10) for _ in range(size))
        sign = "-" if i % 2 else ""
        yield f"{sign}{digits}e{next_word() % 650 - 330 - size}"


def _neighbors(width):
    """Visits both neighbors of each exponent transition and decimal power."""
    single = width == 32
    for field in range(256 if single else 2048):
        bits = field << (23 if single else 52)
        yield from (bits - 1, bits, bits + 1)
    for power in (range(-45, 39) if single else range(-323, 309)):
        value = float(f"1e{power}")
        bits = int.from_bytes(struct.pack(">f" if single else ">d", value), "big")
        yield from (bits - 1, bits, bits + 1)


def _patterns(width, next_word):
    """Yields raw floating-point patterns as signed Wasm integers."""
    yield from _neighbors(width)
    if width == 64:
        for places in range(25):
            for numerator in (1, 3, 25, 9999, 199999999999999, 200000000000001):
                yield int.from_bytes(struct.pack(">d", -numerator / 2**places), "big", signed=True)
    yield -(1 << (width - 1))
    yield -(1 << (23 if width == 32 else 52))
    sign = 1 << (width - 1)
    for _ in range(2000):
        raw = next_word() if width == 32 else (next_word() << 32) | next_word()
        yield (raw ^ sign) - sign


def _main():
    """Writes parse cases followed by binary32 and binary64 formatting cases."""
    seed = 17

    def next_word():
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        return seed

    for source in _sources(next_word):
        value = float(source)
        # The provider encodes rejected infinities with a quiet NaN.
        bits = 0x7FF8000000000000
        if math.isfinite(value):
            bits = int.from_bytes(struct.pack(">d", value), "big", signed=True)
        print("p", source, _parse32(source), bits, sep="\t")
    for raw in _patterns(32, next_word):
        print("f", raw, _render32(raw), sep="\t")
    for raw in _patterns(64, next_word):
        (value,) = struct.unpack(">d", raw.to_bytes(8, "big", signed=True))
        print("d", raw, _layout(Decimal(repr(value))), sep="\t")


if __name__ == "__main__":
    _main()
