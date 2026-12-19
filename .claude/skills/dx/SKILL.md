---
name: dx
description: Write, test, run and debug dX programs, scripts and standard-library modules. Use for .dx code, language semantics, library APIs and CLI usage. For compiler internals and self-hosting use dx-compiler.
---

# Writing dX

For scripts and libraries, start with the [portable dX skill](../../../plugins/dx-language/skills/dx/SKILL.md).
It covers the installed CLI, extracting a module from a test and previewing edits.
Use `./dx` in this checkout for the development commands below.

Start with the source being changed and one similar use in `std/`, `app/` or `tests/`.
Choose one reference below and search its headings for the relevant operation.
For compiler implementation work, switch to [dx-compiler](../dx-compiler/SKILL.md).

## Editing an existing module

Inspect public signatures with `./dx help --file FILE` or add a name for the full Markdown.
Find examples with `./dx search TERM DIR`.
Keep [`./dx check --stdio ENTRY`](references/commands.md#querying-types) open across edits to the entry or its imports.
For sibling libraries use `./dx check --workspace . --stdio ENTRY` from their shared root.
Each request takes one line and returns one JSON reply.

```sh
./dx check --stdio app/hello.dx <<'EOF'
check
type --sexp --with-definition --select (atom cli/args)
patch (replace (inside (form fn main) (text "Hello from dX!")) "Ready")
EOF
```

The second reply reports the type and definition in `forms`.
The third returns the checked revision in `source` and leaves the file unchanged.
To apply a [structural edit](references/commands.md#structural-editing), review the matches and run `./dx select --check --write QUERY FILE`.
When exactly one form should change, use `(replace QUERY FORM :expect 1)` or `(remove QUERY :expect 1)` to catch a stale or overly broad selector.
Send `check` after saving and run the affected tests.
Check each named component target from its library directory with a workspace that includes the WIT files.
From the checkout root, run `(cd app/label && ../../dx check --workspace ../.. --target label)` for the label component.

## File names

Separate words in file names with hyphens, including `*.test.dx` files.
Use a singular noun for a module filename and let the import supply the namespace.
For example, define `get` in `std/byte-array.dx` and call `byte-array/get` after `(import std/byte-array)`.

## Short feedback loop

- Try a closed expression with `./dx eval '(+ 20 22)'` using a current standalone compiler.
  Use `./dx eval` for multiline expressions and `:cancel` to discard unfinished input.
  Add `--import std/path` for pure calls such as `(path/resolve "src" "main.dx")` and repeat `--import` for other standard namespaces.
  Use `./dx eval --type EXPR` to inspect a type without executing the expression, including functions that have no preview.
  Use `./dx eval --timeout 100` for an optional per-expression execution limit in milliseconds.
  For repeated single-line queries use [`./dx eval --stdio`](references/commands.md#evaluating-expressions).
- Run `./dx help --sexp --file FILE` to get each local member’s `(location LINE FORM-OFFSET NAME-OFFSET)`.
  Pass the name offset to `./dx type --with-definition FILE --offsets N` on the same revision.
  To list just the functions, pipe the help output to `./dx select --forms '(form fn)' -`.
- Run `./dx check FILE` for a complete program check and `./dx run FILE` for a script with a `main` function.
  See [hello.dx](../../../app/hello.dx).
- Use `./dx type FILE LINE COLUMN` and `./dx definition FILE LINE COLUMN` on an identifier.
  Query all public function signatures and definitions with `./dx type --with-definition FILE --select '(name (form fn))'`.
  Use `--sexp` to pipe checked signatures to `./dx select --forms '(clause :result bool/T)' -` for functions returning a boolean.
  Use `./dx references FILE --offset N` to find same-spelling uses of one binding in the entry file.
  Preview an explicit local rename with `./dx rename FILE --offset N NEW-NAME` before editing.
  For an unsaved buffer, [preview on its snapshot](../../../README.md#compile-dx-in-memory) and discard the answer if the buffer changes.
  For a broader change, use `./dx definition FILE --select '(atom NAME)'` to distinguish bindings that share a spelling.
  Use `./dx type FILE --select '(inside (form fn NAME) (atom TOKEN))'` to inspect types in one function.
  Use `./dx select --forms '(nth (form fn/private NAME) 2)' FILE` to inspect just a private function’s parameters.
  Change the index to `-1` for its final expression or add indices to [descend through nested groups](references/commands.md#structural-editing).
  Use `./dx effects FILE --select '(form fn)'` to inspect host imports and unresolved calls across public functions in a single check.
  Use `./dx search TERM PATH` for examples and `./dx select '(form fn NAME)' FILE` for structure.
- Run `node tools/seed.mjs` once in a fresh checkout to install its pinned [seed](../../../README.md#bootstrap-the-standalone-compiler).
  With a trusted command at `lib/dx.wasm`, the launcher rebuilds the compiler when its inputs change.
  Without a seed, supply a trusted standalone compiler explicitly or install the pinned release.
  To select another build, run `export DX_COMPILER="$PWD/dx.wasm"`.
  Override it once with `--compiler FILE.wasm` immediately after the command or restore the default with `unset DX_COMPILER`.
- For queries inside dX programs, reuse a [selector document](references/commands.md#structural-queries-in-dx) for each source text.
- To inspect context at a zero-based UTF-16 offset, run `./dx select --spans '(path N)' FILE`.
  This keeps deeply nested results compact by emitting only file names and ranges.
  Use `./dx select --forms '(at N)' FILE` to inspect the innermost form before replacing it.
- For repeated structural lookups and patch previews, send one S-expression per line to [`dx select --stdio`](references/commands.md#selector-sessions).
- For repeated command edits, use [`dx build --stdio`](references/commands.md#build-sessions) and close stdin when finished.
  Compare fresh and resident builds with `node bench/build-session.mjs 7` before attributing a delay to code generation.
- Format related files together with `./dx fmt FILE...` or check the whole checkout with `node tools/indent-dx.mjs --check`.
  Write named boolean tests in `*.test.dx` and run `./dx test --filter TEXT FILE`.
  Pipe a quick test into `./dx test -` or [test an unsaved revision](references/commands.md#running-tests) with `./dx test --workspace . --stdin-file PATH.test.dx`.
- For repository work follow [AGENTS.md](../../../AGENTS.md).
  Use [pkg/](../../../pkg) and a separate `dx.lib` for libraries that can move to another checkout.
  Before integration, run `./dx check std/NAME.dx` and `./dx test tests/NAME.test.dx`.
  A standalone import only checks the checkout.

For example, save this as `map.test.dx` and run `./dx test map.test.dx`.

```dx
(import std/array)

(test "map doubles integers"
  (let/* [
    (xs (array/literal i32/T 1 2 3))
    (doubled (array/map xs (lambda [x] (* x 2))))]
    (= (array/get doubled 1) 4)))
```

## Conventions

Indent dX by two spaces per level.
Start the first binding on the line after `(let/* [`, two spaces deeper.
Write one complete sentence per line in prose, including comments and Markdown.
Separate paragraphs with a blank line.
Omit the comma before the final “and” in a list.

Document exported symbols with a single `;` per line.
Start new library modules with a detached `; @module` overview and leave an empty source line before code.
Write a direct third-person summary immediately before the form or a brief tail comment on its closing line.
Use [Markdown and documentation tags](references/language.md#documentation-comments) where they clarify behavior.

```dx
; Converts whole minutes to seconds.
(fn seconds [(minutes i32/T)] i32/T (* minutes 60))
```

Group related special forms with a slash.
Use `try/result` and `try/option` for propagation, `import/fn` for a host function and `export/values` for native multiple results.
Keep hyphens inside ordinary function names such as `array/try-map`.

Write combined trait modifiers as `trait/object&private` and `trait/private&view`.
The compiler also accepts them in the reverse order.
Define names locally and qualify them at the use site through an import.
Prefer symbolic arithmetic operators and familiar collection names such as `head` and `tail`.
Use `T` for a module’s principal type.
Put conversions on the destination module.
Use `of-source` with the source module name, as in `list/of-iter`.
The `to-*` prefix is forbidden in standard-library function names.
Use `maybe-get` for optional indexed lookup and `try-` for variants with fallible callbacks or streams.
Keep plain names for naturally optional or fallible operations.

Keep protocol and data-processing logic in pure dX modules.
Pass external events in explicitly and use thin adapters for I/O and asynchronous execution.
See [protocols and host access](../../../spec.md#protocols-and-host-access).

## Find the relevant detail

| Working on | Reference |
| --- | --- |
| Records, enum patterns, nullability, traits, generic functions and closures | [Types, patterns and polymorphism](references/types.md) |
| Scalar operations, conversions, SIMD and wide integers | [Numeric operations](references/numerics.md) |
| Host imports, exports, typed callbacks, tables, memory and exception tags | [Wasm interop](references/wasm-interop.md) |
| Lists, iterators, arrays, maps, text, packed bytes and error propagation | [Standard library](references/standard-library.md) |
| Lazy selections and stream composition | [Combinations and permutations](references/standard-library.md#combinations-and-permutations) and [iterators](references/standard-library.md#iterators) |
| Random selection and shuffle replay | [Sampling and shuffling](references/standard-library.md#sampling-and-shuffling) |
| Reproducible properties and smaller failures | [Typed generators](references/standard-library.md#typed-generators) and [shrinking](references/standard-library.md#shrinking-failing-inputs) |
| Text grammars, typed fields and recursive trees | [Parser combinators](references/standard-library.md#typed-parser-combinators) and [tagged trees](references/standard-library.md#s-expression-adapters) |
| Read-heavy indexes and stable duplicate insertion | [Sorted array snapshots](references/standard-library.md#sorted-array-snapshots) |
| Routing and longest-prefix lookup | [Stored text prefixes](references/standard-library.md#stored-text-prefixes) |
| Intervals and ordered streams | [Sparse ranges](references/standard-library.md#sparse-ranges) and [sorted comparison](references/standard-library.md#sorted-stream-comparison) |
| Ordered snapshots, ranks and duplicate counts | [Persistent ordered collections](references/standard-library.md#persistent-ordered-collections) |
| Dates, UTC instants and time zones | [Calendar operations](references/standard-library.md#dates-and-instants) and [IANA updates](references/standard-library.md#refreshing-time-zone-data) |
| Binary integrity and decompression | [Checksums and compressed data](references/standard-library.md#checksums-and-compressed-data) |
| ZIP files in memory | [ZIP archives](references/standard-library.md#zip-archives) |
| Binary identifiers and text encodings | [UUIDs](references/standard-library.md#uuids), [hexadecimal bytes](references/standard-library.md#hexadecimal-bytes) and [Base64](references/standard-library.md#base64) |
| Queues, subscriptions and backpressure | [Bounded channels](references/standard-library.md#bounded-channels) and [broadcasting events](references/standard-library.md#broadcasting-events) |
| Domain rules, nested paths and alternative failures | [Typed validation](references/standard-library.md#typed-validation) |
| HTTP services | [URLs](references/standard-library.md#url-components-and-query-fields), [HTTP requests](references/standard-library.md#http-requests) and [TCP](references/standard-library.md#tcp) |
| Resolving runtime offsets with `./dx locate OFFSET... < FILE.wasm.map` | [Looking up a backtrace](references/commands.md#looking-up-a-backtrace) |
| Writing custom sections, reading a Wasm binary or recovering dX source for an export | [Wasm binary reader](references/wasm-reader.md) |
| Reading documentation comments and generating an HTML reference | [Source ranges](references/standard-library.md#module-comments) and [manual generator](../../../pkg/README.md#generating-an-api-page) |
| Checking unit annotations, repeated encoding or unread names | [Flow examples](../../../pkg/README.md#checking-unit-annotations) and [writing a lint rule](../../../pkg/analysis/README.md#writing-a-flow-rule) |
| Syntax, imports, namespaces and control flow | [Language](references/language.md) |
| Common idioms, iteration, CLI composition and test patterns | [Writing programs](references/patterns.md) |
| Running scripts, host grants, packaging and source editing | [Commands](references/commands.md) |
