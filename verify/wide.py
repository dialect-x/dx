"""Prove the optimized Wasm exports for std/wide addition and subtraction."""

import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

import z3

from widening import run


def export_body(wat):
    # wasm-tools prints numeric indices for this stripped, import-free module.
    if "(import " in wat or "(start " in wat:
        raise ValueError("unexpected module initializer or dependency")
    index = re.search(r'^  \(export "check" \(func (\d+)\)\)$', wat, re.M)[1]
    signature = rf"^  \(func \(;{index};\) \(type \d+\) \(param i64 i64 i64 i64\) \(result i64 i64\)\n"
    body = re.search(signature + r"((?:    [^\n]+\n)+)  \)$", wat, re.M)
    if body is None:
        raise ValueError("expected a four-word function returning two words")
    return body


def translate(body, words):
    stack = []
    locals_ = list(words)
    for line in body.splitlines():
        parts = line.split()
        op = parts[0]
        if op in ("local.get", "local.set", "local.tee") and len(parts) == 2:
            index = int(parts[1])
            if op == "local.get":
                stack.append(locals_[index])
            elif op == "local.set":
                locals_[index] = stack.pop()
            else:
                locals_[index] = stack[-1]
        elif op in ("i64.add", "i64.sub", "i64.lt_s", "i64.lt_u", "i64.gt_s", "i64.gt_u") and len(parts) == 1:
            right, left = stack.pop(), stack.pop()
            if op == "i64.add":
                stack.append(left + right)
            elif op == "i64.sub":
                stack.append(left - right)
            else:
                if op.startswith("i64.gt"):
                    left, right = right, left
                condition = left < right if op.endswith("_s") else z3.ULT(left, right)
                stack.append(z3.If(condition, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32)))
        elif parts == ["i64.extend_i32_s"]:
            stack.append(z3.SignExt(32, stack.pop()))
        else:
            raise ValueError(f"unsupported Wasm instruction {line.strip()}")
    low, high = stack
    return z3.Concat(high, low)


def verify(symbol, work):
    source = f"""(import std/wide :as w)
(import std/pair)
(fn/private check [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/{symbol} (pair/make al ah) (pair/make bl bh)))
(export-values "check" check)"""
    wat, original, optimized, mutant = [work / name for name in
                                        ("source.wat", "source.wasm", "optimized.wasm", "mutant.wasm")]
    wat.write_bytes(run("moon", "run", "src/cmd/dx", "--", source))
    run("wasm-tools", "parse", wat, "-o", original)
    run("moon-wasm-opt", "--all-features", "-O3", original, "-o", optimized)
    run("wasm-tools", "validate", optimized)
    listing = run("wasm-tools", "print", optimized).decode()
    body = export_body(listing)
    words = z3.BitVecs("al ah bl bh", 64)
    al, ah, bl, bh = words
    a, b = z3.Concat(ah, al), z3.Concat(bh, bl)
    expected = a + b if symbol == "+" else a - b
    solver = z3.SolverFor("QF_BV")
    solver.add(translate(body[1], words) != expected)
    if solver.check() != z3.unsat:
        raise AssertionError(f"wide/{symbol}: proof failed")

    comparisons = re.findall(r"i64\.(?:lt|gt)_u", body[1])
    if len(comparisons) != 1:
        raise ValueError("expected one unsigned comparison in export")
    altered = listing[:body.start(1)] + body[1].replace(comparisons[0], comparisons[0][:-1] + "s") + listing[body.end(1):]
    run("wasm-tools", "parse", "-", "-o", mutant, stdin=altered.encode())
    mutated_listing = run("wasm-tools", "print", mutant).decode()
    actual = translate(export_body(mutated_listing)[1], words)
    solver = z3.SolverFor("QF_BV")
    solver.add(actual != expected)
    if solver.check() != z3.sat:
        raise AssertionError("expected a signed-comparison counterexample")
    model = solver.model()
    witness = [str(model.eval(w, model_completion=True).as_signed_long()) for w in words]
    runner = """const fs = require('node:fs');
const binary = new WebAssembly.Module(fs.readFileSync(process.argv[1]));
const pair = new WebAssembly.Instance(binary).exports.check(...process.argv.slice(2).map(BigInt));
console.log(JSON.stringify(pair.map(String)));"""
    for binary, result in [(original, expected), (optimized, expected), (mutant, actual)]:
        low, high = map(int, json.loads(run("node", "-e", runner, "--", binary, *witness)))
        packed = ((high % 2**64) << 64) | (low % 2**64)
        if packed != model.eval(result).as_long():
            raise AssertionError(f"{binary.name}: replay disagreed with Z3")
    print(f"wide/{symbol}: unsat, signed-comparison mutant replayed at {', '.join(witness)}")


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        for operation in ("+", "-"):
            verify(operation, Path(directory))
