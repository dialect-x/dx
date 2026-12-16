import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const tests = readFileSync(new URL("../../tests/reader-boundary.test.dx", import.meta.url), "utf8");
const calls = [...tests.matchAll(/\(boundary\s+("(?:[^"\\]|\\.)*")\s+("(?:[^"\\]|\\.)*")\)/gu)];
assert.ok(calls.length > 0, "Missing reader boundary cases");
assert.equal(calls.length, tests.match(/\(boundary\s/g).length, "Expected two JSON strings per boundary call");

function written(source) {
  const tree = execFileSync("tree-sitter", ["parse", "--grammar-path", "."], {
    input: source, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
  });
  // Tree-sitter counts bytes from the last LF and dX counts UTF-16 units from the start.
  const bytes = Buffer.from(source);
  const starts = [0];
  for (const [index, byte] of bytes.entries()) if (byte === 10) starts.push(index + 1);
  const offset = (row, column) => bytes.toString("utf8", 0, starts[row] + Number(column)).length;
  const forms = [];
  for (const [, kind, row, col, endRow, endCol] of tree.matchAll(/\((\w+) \[(\d+), (\d+)\] - \[(\d+), (\d+)\]/g)) {
    if (["source_file", "shebang", "comment", "escape_sequence"].includes(kind)) continue;
    forms.push({ kind, start: offset(row, col), end: offset(endRow, endCol) });
  }
  return forms.sort((a, b) => a.end - b.end)
    .map(({ kind, start, end }) => kind + "@" + start + "-" + end).join(" ");
}

for (const [, input, expected] of calls) {
  assert.equal(written(JSON.parse(input)), JSON.parse(expected), input);
}
console.log("Matched " + calls.length + " dX reader boundary cases");
