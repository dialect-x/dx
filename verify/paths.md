# Lexical paths

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

For `N = path/normalize`, the law is `N(N(p)) = N(p)` by UTF-16 code unit equality.
Only `/` separates components and an initial slash makes the path absolute.
An ordinary name is any nonempty component other than `.` or `..`.
The operation is lexical and leaves backslashes and Unicode spellings alone.

## Source argument

The [collector](../std/path.dx) reads components from right to left.
After each suffix, `out` holds its surviving ordinary names in their original order and `skip` counts the additional names to cancel on the left.
Both start empty.

- Repeated slashes and a single dot leave both values unchanged.
- A `..` increments `skip`.
- An ordinary name cancels one pending parent when `skip` is positive.
  Otherwise the collector prepends that name to `out`.

These cases preserve the description of the processed suffix.
Once the collector reaches the beginning, it drops pending parents at an absolute root or places them before all remaining names in a relative path.

Each saved range contains a nonempty name with no slash.
The length stored with it is its own length plus one separator and the length of its tail when the tail is present.
Subtracting this suffix length from the result length gives the name’s starting offset.
Writing a slash just before every nonzero offset therefore separates adjacent names and adds exactly one leading slash in the absolute case.

On the second pass the collector visits the ordinary names before any leading parents.
It keeps every name, then counts the same leading parents and restores them in front of the names.
The root and spelling are unchanged.
An empty sequence yields `/` or `.`, each of which produces the same empty sequence and root on the next pass.

This induction assumes successful allocation, representable sizes and exact UTF-16 comparisons and copies.
It concerns the current source definitions.
The emitted Wasm checks below cover finite inputs and do not prove compiler correctness.

## Executable checks

Run `./dx test tests/path.test.dx` for the [generated cases](../tests/path.test.dx).
The generator enumerates every sequence of zero through five components drawn from `.`, `..`, `a`, `δ🙂` and `x\y`.
Each of the 3,906 sequences runs with relative and absolute roots and with plain and repeated separators.
The empty relative sequence has the same spelling in both separator modes.

The model reads left to right and cancels the top ordinary name when a parent arrives.
It builds the expected result from the original components without splitting the generated path or calling path helpers.
Each case checks the exact spelling and idempotence.
Always popping a nonempty stack for `..` would reduce `../..` to `.`, which already passes the second-pass check.
Each nonempty sequence also checks `path/resolve` by appending the last component to a base with repeated separators.
A separate check places each of the 65,536 possible UTF-16 units between repeated slashes, including isolated surrogates and NUL.
Only slash and dot disappear in that position.

Run `bash verify/path-law.sh` for the generated suite and a [mutation check](path-law.sh) using the same standalone compiler.
Set `DX_COMPILER` to an absolute Wasm path to select a specific build.
The [replay program](path-law.dx) first checks `../a` against an unchanged temporary copy of the library.
A [rewrite](../.claude/skills/dx/references/commands/rewrite.md) shortens the copied range for each unresolved parent from two dots to one and checks the modified module.
The changed copy produces `./a` on the first pass and `a` on the second.
The check requires this counterexample and exit status 1.
Run `tests/commands.sh --compiler FILE.wasm paths` to check argument transport and printed results.

The relative path test pairs 75 bases with 75 targets.
Each path starts at the absolute root or with zero through three unresolved parents and adds up to three names.
The generator tracks the number of unresolved parents independently of the library.
It checks that every successful answer is normalized, is relative and resolves back to the normalized target.
Removing the root comparison or allowing an unmatched `..` in the base must fail the existence check.
The [library tests](../compiler/library.test.dx) also compare dependency reports across workspace moves.
