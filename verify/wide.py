"""Proves two-word addition and subtraction on dX Wasm and optional optimized copies."""

import argparse
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

import z3

from widening import compile_module, run


def arithmetic(wat, words):
    # wasm-tools prints numeric indices for this stripped, import-free module.
    if "(import " in wat or "(start " in wat:
        raise ValueError("unexpected module initializer or dependency")
    index = re.search(r'^  \(export "check" \(func (\d+)\)\)$', wat, re.M)[1]
    signature = rf"^  \(func \(;{index};\) \(type \d+\) \(param i64 i64 i64 i64\) \(result i64 i64\)\n"
    body = re.search(signature + r"((?:    [^\n]+\n)+)  \)$", wat, re.M)
    if body is None:
        raise ValueError("expected a four-word function returning two words")
    # Recognize the exact wrapper and constructor before substituting symbolic pairs.
    if "call " not in body[1]:
        return body, words
    wrapper = """    local.get 0
    local.get 1
    call 1
    local.get 2
    local.get 3
    call 1
    return_call 2
"""
    constructor = r"""^  \(func \(;1;\) \(type \d+\) \(param i64 i64\) \(result \(ref 1\)\)
    local\.get 0
    local\.get 1
    struct\.new 1
  \)$"""
    if index != "0" or body[1] != wrapper or not re.search(constructor, wat, re.M):
        raise ValueError("unsupported pair construction or call order")
    signature = r"^  \(func \(;2;\) \(type \d+\) \(param \(ref 1\) \(ref 1\)\) \(result i64 i64\)\n"
    operation = re.search(signature + r"((?:    [^\n]+\n)+)  \)$", wat, re.M)
    if operation is None:
        raise ValueError("expected a binary pair operation")
    return operation, [words[:2], words[2:]]


def translate(body, parameters):
    stack = []
    locals_ = list(parameters)
    lines = iter(body[1].splitlines())
    for line in lines:
        parts = line.split()
        op = parts[0]
        if re.fullmatch(r"    \(local(?: (?:\(ref 1\)|i64|i32))+\)", line):
            locals_.extend([None] * len(re.findall(r"\(ref 1\)|i64|i32", line)))
        elif op in ("local.get", "local.set", "local.tee") and len(parts) == 2:
            index = int(parts[1])
            if op == "local.get":
                if locals_[index] is None:
                    raise ValueError("read before assignment")
                stack.append(locals_[index])
            elif op == "local.set":
                locals_[index] = stack.pop()
            else:
                locals_[index] = stack[-1]
        elif parts[:2] == ["struct.get", "1"] and len(parts) == 3:
            pair = stack.pop()
            if not isinstance(pair, list) or parts[2] not in ("0", "1"):
                raise ValueError("expected a pair field")
            stack.append(pair[int(parts[2])])
        elif line.partition(";;")[0].strip() == "if (result i32)":
            if [next(lines).strip() for _ in range(4)] != ["i32.const 1", "else", "i32.const 0", "end"]:
                raise ValueError("unsupported conditional")
            stack.append(z3.If(stack.pop() != 0, z3.BitVecVal(1, 32), z3.BitVecVal(0, 32)))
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


def verify(symbol, work, optimize):
    source = f"""(import std/wide :as w)
(import std/pair)
(fn/private check [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/{symbol} (pair/make al ah) (pair/make bl bh)))
(export/values "check" check)"""
    work.mkdir()
    original = compile_module(work, source)
    prove(symbol, original)
    if optimize:
        optimized = work / "optimized.wasm"
        run("wasm-opt", "--all-features", "-O3", original, "-o", optimized)
        prove(symbol, optimized)


def prove(symbol, module):
    mutant = module.with_suffix(".mutant.wasm")
    run("wasm-tools", "validate", module)
    listing = run("wasm-tools", "print", module).decode()
    words = z3.BitVecs("al ah bl bh", 64)
    body, parameters = arithmetic(listing, words)
    al, ah, bl, bh = words
    a, b = z3.Concat(ah, al), z3.Concat(bh, bl)
    expected = a + b if symbol == "+" else a - b
    solver = z3.SolverFor("QF_BV")
    solver.add(translate(body, parameters) != expected)
    if solver.check() != z3.unsat:
        raise AssertionError(f"wide/{symbol}: proof failed")

    comparisons = re.findall(r"i64\.(?:lt|gt)_u", body[1])
    if len(comparisons) != 1:
        raise ValueError("expected one unsigned comparison in export")
    altered = listing[:body.start(1)] + body[1].replace(comparisons[0], comparisons[0][:-1] + "s") + listing[body.end(1):]
    run("wasm-tools", "parse", "-", "-o", mutant, stdin=altered.encode())
    mutated_listing = run("wasm-tools", "print", mutant).decode()
    actual = translate(*arithmetic(mutated_listing, words))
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
    for binary, result in [(module, expected), (mutant, actual)]:
        low, high = map(int, json.loads(run("node", "-e", runner, "--", binary, *witness)))
        packed = ((high % 2**64) << 64) | (low % 2**64)
        if packed != model.eval(result).as_long():
            raise AssertionError(f"{binary.name}: replay disagreed with Z3")
    print(f"wide/{symbol} {module.name}: unsat, signed-comparison mutant replayed at {', '.join(witness)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--optimized", action="store_true", help="Also prove the wasm-opt -O3 output.")
    args = parser.parse_args()
    with TemporaryDirectory() as directory:
        for operation, name in [("+", "add"), ("-", "subtract")]:
            verify(operation, Path(directory) / name, args.optimized)
