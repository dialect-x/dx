# Paths, argument parsing and command examples

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

[Path resolution](../../.claude/skills/dx/references/standard-library/paths.md) combines a directory and a child path with `path/resolve`.
The compiler uses it for manifests, dependency snapshots and library sources.
Use `path/join` when the original spelling of dot components matters.
Use `path/maybe-relative` for one target or `path/relative-from` to prepare a base directory once.
Dependency reports reuse that base for every manifest, source directory, command and component world.

The [normalizer](../../std/path.dx) scans the child from right to left, then continues through the base for a relative child.
It counts pending parents and saves ranges for surviving names so it can allocate the result once.
A prepared base owns a snapshot of the normalized names.
The [path law](../../verify/paths.md) checks the spelling against a forward scan and the [benchmark](../../bench/workloads.md#lexical-paths) covers short and deep paths.

## Command examples

The [file summary command](https://github.com/dialect-x/app/blob/main/app/file-summary.dx) walks a granted directory and reports regular files by extension as CSV.
It uses `path/extension` for the final suffix and `map/entries` for a snapshot in ascending key order.
The pure traversal accepts a supplied reader so the same code can be tested without filesystem access.

[Path patterns](../../.claude/skills/dx/references/standard-library/paths.md#path-patterns) compile once with `glob/try-compile`.
An invalid escape or unpaired surrogate in a pattern reports the first offending UTF-16 offset.
A path containing an unpaired surrogate never matches.
`glob/try-compile` keeps a copy of the pattern when it has no wildcards or escapes.
Otherwise it copies the directory prefix up to the first component with a wildcard or escape.
Consecutive unescaped stars act like one star unless the entire component is `**`.
The pure `glob/matches` function scans ranges of the path without copying components or allocating a row per match.
It compares a pattern without wildcards or escapes in one step.
For other patterns, it checks the fixed suffix from the end at each level, then scans forward up to the final star.
On a mismatch it grows only the most recent star by one scalar or component.
This uses constant extra space and can revisit a partial match between stars.
The [file finder](../../tools/find-files.dx) accepts `--glob` alongside suffix filters and applies `--first` after both.

[Semantic versions](../../.claude/skills/dx/references/standard-library/identity.md#semantic-versions) retain arbitrary-length decimal components and build metadata.
`semver/try-parse` checks the complete spelling and `semver/compare` orders versions independently of build metadata.
The [latest command](https://github.com/dialect-x/app/blob/main/app/latest.dx) selects the first highest version in a single pass without changing pinned dependency resolution.
When a Wasm import or export uses `glob/T` or `semver/T`, follow the [upgrade instructions for opaque types](../../verify/abi.md#opaque-records-across-upgrades).

The [replace command](../../tests/fixtures/cli/replace.dx) previews `text/replace` on UTF-8 input with a read grant.
It rejects a final symlink, skips unchanged files and requires both `--write` and a writable grant to change a file.
`cli/replace-file` creates a sibling exclusively, closes it after writing and renames it over the destination.
The [file access guide](../../.claude/skills/dx/references/commands/streams.md) describes cleanup errors, new permissions and the limits under concurrent access or a crash.
Run `tests/run-wasm.sh scoped-file` for injected I/O failures and `tests/commands.sh --native files` for directory grants.

[`diagnostic/process`](../../.claude/skills/dx/references/standard-library/validation.md#structured-diagnostics) emits typed failures and progress snapshots independently of rendering.
The [directory commands](https://github.com/dialect-x/app/blob/main/app/README.md#directory-diagnostics-and-progress) share `--json` and `--progress` on stderr.
Check interval boundaries, empty phases and early stopping with `./dx test tests/diagnostic.test.dx` and the [directory checks](https://github.com/dialect-x/app/blob/main/tests/json-directory.sh).

[`directory/read-files`](../../.claude/skills/dx/references/commands/directories.md#walking-a-directory) pulls typed results for regular files and preserves listing and reader failures with their paths.
[check-directory](https://github.com/dialect-x/app/blob/main/app/check-directory.dx) reuses the server configuration validator and emits one JSON report per failing file.
Run the [application suite](https://github.com/dialect-x/app#check-a-change) to exercise the command with a directory grant.

The [ASCII helpers](../../std/ascii.dx) convert ASCII letter case and compare text without folding non-ASCII characters.
The [HTTP reader and writer](../../std/http.dx) use that comparison for field names.
`http/header-values` retains ordered duplicate values and the request keeps the original method and target.

The [reindent command](https://github.com/dialect-x/app/blob/main/app/reindent.dx) uses `text/reindent` to replace the common margin of a block.
It gives the same text as applying `text/dedent` and then `text/indent`, preserving blank lines and exact line endings.
The library records nonblank line offsets and copies directly into the result.
The [text tests](../../tests/text.test.dx) cover mixed spaces and tabs, non-ASCII content and a final unterminated line.

## Argument conversion and timing

[Monotonic timing](../../.claude/skills/dx/references/standard-library/time.md#durations-and-monotonic-time) separates pure signed durations from clock reads.
`text/Display` and `duration/parse` round-trip signed nanoseconds exactly using `ns`, `us`, `ms` and `s`.
The [timing command](../../tests/fixtures/cli/time.dx) measures a child process and checks an optional `--max` threshold after it exits.
[Named and positional durations](../../.claude/skills/dx/references/commands/cli.md) support required, optional, defaulted and repeated values without importing a clock.
Optional [duration bounds](../../.claude/skills/dx/references/commands/options.md) compare signed nanoseconds inclusively.
Registration rejects reversed endpoints and out-of-range defaults.
The first invalid occurrence stops parsing even if a later option would replace it.
The timing command uses a lower bound of zero before reading the clock or starting the child.
Scripts and native builds use an explicit [clock grant](../../.claude/skills/dx/references/commands/grants.md#monotonic-clock).

[CLI argument conversion](../../bench/size.md#cli-argument-conversion) is independent of argument position.
Named and positional integers share bounds checking and conversion.
Each explicit occurrence is validated as it arrives.
Typed storage is allocated on the first successful conversion, and defaults stay separate from explicit values.
Commands without integer declarations can omit the signed integer parser.

[Positional decimals](../../.claude/skills/dx/references/commands/cli.md) support required, optional, defaulted and trailing values.
Use `--` before negative positionals.
Every value must be finite, including a default with an explicit override.
