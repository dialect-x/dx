# Lexical paths

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

For `N = path/normalize`, the law is `N(N(p)) = N(p)` by UTF-16 code unit equality.
Only `/` separates components and an initial slash makes the path absolute.
An ordinary name is any nonempty component other than `.` or `..`.
The operation is lexical and leaves backslashes and Unicode spellings alone.

## Source argument

In [`components`](../std/path.dx), read the fold stack from its head after any prefix of the input.
It consists of ordinary names followed by unresolved `..` components, with either part possibly empty.
An absolute path has no unresolved parents.
This holds for the empty stack and each step preserves it.

- An empty field or `.` leaves the stack unchanged.
- An ordinary name goes on the front.
- A `..` removes a leading name if one exists.
  Otherwise the absolute case ignores it and the relative case prepends it to a stack containing only parents.

`list/reverse` followed by `array/of-list` therefore puts every unresolved parent before every remaining name.
These components are nonempty and contain no slash, so `text/join` separates them unambiguously and `join` with base `/` adds exactly one leading slash for absolute paths.
A second pass sees the same root, keeps every leading parent and then pushes every name without cancellation.
Reversing that stack restores the same sequence and spelling.
An empty sequence yields `/` or `.`, each of which produces the same empty sequence and root on the next pass.

This induction assumes successful allocation, representable sizes, left-to-right `array/fold`, ordinary list and array operations and literal UTF-16 comparisons, splitting and joining.
It concerns the current source definitions.
The emitted Wasm checks below cover finite inputs and do not prove compiler correctness.

## Executable checks

Run `./dx test tests/path.test.dx` for the [generated cases](../tests/path.test.dx).
The generator enumerates every sequence of zero through five components drawn from `.`, `..`, `a`, `δ🙂` and `x\y`.
Each of the 3,906 sequences runs with relative and absolute roots and with plain and repeated separators.
The empty relative sequence has the same spelling in both separator modes.

The model works right to left and counts the earlier names that unresolved parents must cancel.
It builds the expected result from the original components without splitting the generated path or calling path helpers.
Each case checks the exact spelling and idempotence.
Always popping a nonempty stack for `..` would reduce `../..` to `.`, which already passes the second-pass check.
Each nonempty sequence also checks `path/resolve` by appending the last component to a base with repeated separators.
A separate check places each of the 65,536 possible UTF-16 units between repeated slashes, including isolated surrogates and NUL.
Only slash and dot disappear in that position.

Run `bash verify/path-law.sh` for the generated suite and a [mutation check](path-law.sh) using the same standalone compiler.
Set `DX_COMPILER` to an absolute Wasm path to select a specific build.
The [replay program](path-law.dx) first checks `../a` against an unchanged temporary copy of the library.
A [rewrite](../.claude/skills/dx/references/commands/rewrite.md) unwraps exactly one `list/reverse` call and checks the modified module.
The changed copy produces `a/..` on the first pass and `.` on the second.
The check requires this counterexample and exit status 1.
Run `tests/commands.sh --compiler FILE.wasm paths` to check argument transport and printed results.

The relative path test pairs 75 bases with 75 targets.
Each path starts at the absolute root or with zero through three unresolved parents and adds up to three names.
The generator tracks the number of unresolved parents independently of the library.
It checks that every successful answer is normalized, is relative and resolves back to the normalized target.
Removing the root comparison or allowing an unmatched `..` in the base must fail the existence check.
The [library tests](../compiler/library.test.dx) also compare dependency reports across workspace moves.
