"""Check the Wasm binaries produced by the MoonBit compiler for integer widening."""

from dataclasses import dataclass
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import z3

ROOT = Path(__file__).resolve().parents[1]
SIGNED, UNSIGNED, WRAP = 0xAC, 0xAD, 0xA7


@dataclass(frozen=True)
class Fixture:
    name: str
    input_bits: int
    result_bits: int
    body: str
    signed: bool = False


FIXTURES = (
    Fixture("signed", 32, 64, "(i64/from-i32 n)", True),
    Fixture("unsigned", 32, 64, "(i64/from-i32-unsigned n)"),
    Fixture("wrap_signed", 32, 32, "(i64/low-bits (i64/from-i32 n))"),
    Fixture("wrap_unsigned", 32, 32, "(i64/low-bits (i64/from-i32-unsigned n))"),
    Fixture("signed_low", 64, 64, "(i64/from-i32 (i64/low-bits n))", True),
    Fixture("unsigned_low", 64, 64, "(i64/from-i32-unsigned (i64/low-bits n))"),
)


def run(*args, stdin=None):
    return subprocess.check_output(args, cwd=ROOT, input=stdin)


def u32(data, pos):
    value = 0
    for shift in range(0, 35, 7):
        if pos >= len(data):
            break
        byte = data[pos]
        pos += 1
        value |= (byte & 127) << shift
        if byte < 128 and value < 2**32:
            return value, pos
    raise ValueError("malformed u32 length")


def instruction_range(module, fixture):
    """Require a single unary function exported as check, with no extra locals."""
    if module[:8] != b"\0asm\x01\0\0\0":
        raise ValueError("invalid Wasm header")
    sections = {}
    pos = 8
    while pos < len(module):
        kind = module[pos]
        size, start = u32(module, pos + 1)
        pos = start + size
        if pos > len(module):
            raise ValueError("truncated section")
        if kind:  # Custom sections carry no runtime semantics.
            if kind in sections:
                raise ValueError("duplicate section")
            sections[kind] = (start, pos)
    if list(sections) != [1, 3, 7, 10]:
        raise ValueError("unsupported module structure")
    valtype = {32: 0x7F, 64: 0x7E}
    signature = bytes([1, 0x60, 1, valtype[fixture.input_bits], 1, valtype[fixture.result_bits]])
    for kind, expected in [(1, signature), (3, b"\1\0"), (7, b"\1\5check\0\0")]:
        start, end = sections[kind]
        if module[start:end] != expected:
            raise ValueError(f"unexpected fixture signature, function or export in section {kind}")
    start, end = sections[10]
    count, pos = u32(module, start)
    size, pos = u32(module, pos)
    if count != 1 or pos + size != end or module[pos:pos + 3] != b"\0\x20\0" or module[end-1] != 0x0B:
        raise ValueError("expected a single body beginning with local.get 0 and ending with end")
    return range(pos + 3, end - 1)


def translate(module, fixture, x):
    value = x
    for pos in instruction_range(module, fixture):
        opcode = module[pos]
        if opcode == WRAP and value.size() == 64:
            value = z3.Extract(31, 0, value)
        elif opcode == SIGNED and value.size() == 32:
            value = z3.SignExt(32, value)
        elif opcode == UNSIGNED and value.size() == 32:
            value = z3.ZeroExt(32, value)
        else:
            raise ValueError(f"unsupported instruction {opcode:#x} on i{value.size()}")
    if value.size() != fixture.result_bits:
        raise ValueError("unexpected result width")
    return value


def specification(fixture, x):
    # Specify the high and low words independently of the emitted instructions.
    low = z3.Extract(31, 0, x)
    if fixture.result_bits == 32:
        return low
    high = z3.BitVecVal(0, 32)
    if fixture.signed:
        high = z3.If(low < 0, z3.BitVecVal(-1, 32), high)
    return z3.Concat(high, low)


def counterexample(module, fixture):
    x = z3.BitVec("input", fixture.input_bits)
    solver = z3.SolverFor("QF_BV")
    solver.add(translate(module, fixture, x) != specification(fixture, x))
    status = solver.check()
    if status == z3.unsat:
        return None
    if status == z3.sat:
        return solver.model().eval(x, model_completion=True).as_signed_long()
    raise RuntimeError(f"inconclusive Z3 result: {solver.reason_unknown()}")


def check_swap(module, fixture, work):
    mutated = bytearray(module)
    (pos,) = [i for i in instruction_range(module, fixture) if module[i] == SIGNED]
    mutated[pos] = UNSIGNED
    witness = counterexample(mutated, fixture)
    if witness is None or witness >= 0:
        raise AssertionError("signedness swap did not produce a negative counterexample")
    # Run both actual Wasm functions with the solver's witness in V8.
    runner = """const { readFileSync } = require('node:fs');
    const mod = new WebAssembly.Module(readFileSync(process.argv[1]));
    console.log(new WebAssembly.Instance(mod).exports.check(Number(process.argv[2])).toString());"""
    path = work / "replay.wasm"
    for data, expected in [(module, witness), (mutated, witness % 2**32)]:
        path.write_bytes(data)
        if int(run("node", "-e", runner, "--", path, str(witness))) != expected:
            raise AssertionError("Wasm replay disagrees with solver model")
    return witness


def verify(work):
    print(f"Z3 {z3.get_version_string()}", flush=True)
    for fixture in FIXTURES:
        source = f"(fn check [(n i{fixture.input_bits}/T)] i{fixture.result_bits}/T {fixture.body})"
        wat, wasm = work / "fixture.wat", work / "fixture.wasm"
        wat.write_bytes(run("moon", "run", "src/cmd/dx", "--", source))
        run("moon-wasm-opt", "--all-features", wat, "-o", wasm)
        module = wasm.read_bytes()
        witness = counterexample(module, fixture)
        if witness is not None:
            raise AssertionError(f"MoonBit {fixture.name} failed at {witness}")
        print(f"MoonBit {fixture.name}: unsat")
        if fixture.name == "signed":
            witness = check_swap(module, fixture, work)
            print(f"MoonBit swapped opcode: sat, replayed i32 input {witness}")


if __name__ == "__main__":
    with TemporaryDirectory() as temp:
        verify(Path(temp))
