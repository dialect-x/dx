# Libraries developed alongside dX

Keep each library in its own directory with a `lib.dx`, its source, tests and any documentation it needs to move independently.
Each library declares its public namespaces and dependencies.
Consumers choose the import prefix.
The directory name has no special meaning to the compiler.

Use `pkg/` for libraries with their own release schedule, evolving APIs or a particular application domain.
Use `std/` for broadly useful primitives shipped with dX.
Keep compiler internals in `compiler/`.
Avoid relative imports into the rest of the repository.

Run `./dx test pkg` from the repository root.
To test extraction, copy one library outside this checkout and use it from a sibling [local library](../.claude/skills/dx/references/language/namespaces.md#local-libraries).
Pass their shared parent to `--workspace` when using a standalone compiler.

- [Code analysis](analysis) checks local names and links nested results to parameter slots in compiler snapshots.
- [Technical analysis](technical-analysis) groups one-minute price and volume bars into larger intervals and computes paired moving averages and relative strength indices using SIMD.
- [Physics](physics/motion.dx) advances independent points under gravity with a floor and fixed time steps.
- [Frame](frame/rectangle.dx) packs RGBA colors and [encodes a rectangle list](frame/batch.dx) for the scene world.
- [Stream](stream/chunk.dx) splits writes at a host's size limit and folds over reads until a stream ends.
- [HTML](html) builds escaped fragments, local links and standalone documents.
- [Documentation](documentation) identifies Markdown fences, tags and runnable examples in dX source.

## Generating an API page

The project at the root of `pkg/` consumes the documentation and HTML libraries through its own [manifest](lib.dx).
The [page renderer](page.dx) takes a title and a source string.
The [command](manual.dx) supplies its title argument and standard input.

```sh
./dx run pkg/manual.dx std/argument < std/argument.dx > argument.html
```

The output is one HTML document with inline styles, no scripts and no external assets.
A navigation index links to declarations in source order.
Warnings for missing summaries and unclosed code fences show the original source line and link to the relevant section.
Targets use UTF-16 offsets to distinguish declarations on the same line and may change when the source changes.

Use a checked dX module as input.
This command reads the source directly and stops at an unbalanced form.
It does not resolve imports, infer omitted types, expand inline namespaces or run code.
Use `./dx check FILE` for language diagnostics and `tools/check-docs.sh` to check the repository's summaries and tags.

The full [Wasm test run](../tests/run-wasm.sh) uses [check-source.dx](check-source.dx) to check formatting before checking public documentation.
It reports formatting problems in directory order without writing to the source files.
Use `./dx fmt --check FILE` for a single file.

## Reading one Markdown section

The [section command](section.dx) reads UTF-8 Markdown from standard input.
Without arguments it lists the one-based line, heading level, fragment and title on each row, separated by tabs.
Use `--search TERM` to list headings whose titles or fragments contain the term after Unicode case folding.
Use `--contains TEXT` to find the heading that owns a definition, code sample or link.
Each heading owns its line and the original Markdown up to the next heading at any level.
A match in a subsection lists only that subsection.
Combine the filters to require both matches.
Give a fragment as well to search just that heading and its subsections.
An explicit `--search=` or `--contains=` still selects heading search and leaves that filter unrestricted.
A search with no matches prints nothing and succeeds.
Copy a fragment with or without the leading `#`.
Quote a leading `#` in the shell so it reaches the command.

```sh
./dx run pkg/section.dx < docs/index.md
./dx run pkg/section.dx '#work-on-the-compiler' < docs/index.md
./dx run pkg/section.dx --search row a-to-c < docs/glossary.md
./dx run pkg/section.dx --contains NFKC < docs/glossary.md
./dx run pkg/section.dx callback-row < docs/glossary.md
```

A fragment on its own prints the heading line and all subsections with their original line endings.
The reader skips headings inside fenced examples and assigns repeated headings the same [numeric suffixes](documentation/README.md#local-links) as the link checker.
An unknown fragment or invalid UTF-8 produces a diagnostic on standard error and exits with status 1.

## Checking Markdown links

Run the [link checker](check-links.dx) from a complete checkout after moving a page or renaming a heading.

```sh
tools/check-docs.sh --links
tools/check-docs.sh --links pkg/README.md .claude/skills/dx
tools/check-docs.sh --links --from docs/index.md --depth 2 .claude/skills docs verify bench
tools/check-docs.sh --links --from docs/spec/index.md --depth 1 docs/spec
```

With no paths the command checks all `.md` files under the current directory.
It skips symlinks, build directories and hidden directories except `.claude` and `.github`.
With paths it checks outgoing links from just those files and directories.
Targets outside the selection can still supply headings.

Add `--all-first` to check every page’s links before checking the selection.
For example, `tools/check-docs.sh --links --all-first --from docs/index.md --depth 2 .claude/skills docs verify bench` reports totals for the whole checkout and then for the selected pages.
The two checks share one inventory and reuse the parsed Markdown pages.
If any link is broken, the command reports the link errors in file order and stops before checking routes.
A route failure keeps the first summary.

Use `--from INDEX` to require a route from the index to every selected page.
Add `--depth N` to limit the shortest route to N links.
The index itself has depth zero.
A directory leads to its `README.md` when present.
A route may cross pages outside the selection, but an image embed does not count as a step.
The checker reports unreachable pages separately from pages that need too many steps.

The checker reports the source file, line and destination for every broken [local link](documentation/README.md#local-links) and exits with status 1.
A directory fragment names a heading in its `README.md`.
Use `#L12` to point to line 12 in a source file.

## Checking unit annotations

The [flow checker](check-flow.dx) combines checked call sites with the [documentation tag reader](flow-tag.dx).
It compares an explicit `@returns-unit UNIT` with the receiving function’s `@param-unit NAME UNIT`.
Units are case-sensitive labels with no implicit conversions.
These comments have no effect on compilation.
The [duration library](../.claude/skills/dx/references/standard-library/time.md#durations-and-monotonic-time) uses these tags for raw counts.
For example, the unit checker reports a mismatch when `duration/milliseconds` supplies the count for `duration/of-nanoseconds`.

Run this example from the repository root.

```sh
dir=$(mktemp -d)
cat > "$dir/units.dx" <<'DX'
; @returns-unit ms
(fn now [] i32/T 1000)
; @param-unit delay s
(fn wait [(id i32/T) (delay i32/T)] i32/T delay)
(fn demo [] i32/T (let elapsed (now) (wait :delay elapsed :id 0)))
DX
./dx calls --bindings "$dir/units.dx" | ./dx run --read-dir "$dir" pkg/check-flow.dx units.dx
rm "$dir/units.dx"
rmdir "$dir"
```

The warning identifies the producer, the read of `elapsed` and the receiving call by half-open UTF-16 ranges.
The named argument goes to slot 1 even though it appears first.

```text
units.dx:144..149 warning [unit-mismatch] Result in ms via 163..170 reaches slot 1 expecting s at 150..177.
unit checked 1, unknown inputs 0, exhausted inputs 0, indirect calls 0
encoding checked 0, unknown inputs 0, exhausted inputs 0, indirect calls 0
```

## Checking repeated encoding

`@encode NAME CODEC` marks a function that encodes the named argument and returns an encoded value.
`@decode CODEC` marks a result as decoded for that codec.
These annotations describe the author’s intent.
They do not prove that a codec is correct or grant any permissions.

This example uses identity functions as stand-ins for a codec.
The checker never executes the program.

```sh
dir=$(mktemp -d)
cat > "$dir/example.dx" <<'DX'
; @decode url
(fn raw [] text/T "a b")
; @encode value url
(fn escape [(value text/T)] text/T value)
; @decode url
(fn undo [(value text/T)] text/T value)
(fn show [(flag bool/T)] text/T
  (let once (escape (raw))
    (escape (if flag once (undo once)))))
DX
./dx calls --bindings "$dir/example.dx" | ./dx run --read-dir "$dir" pkg/check-flow.dx --rule encoding example.dx
rm "$dir/example.dx"
rmdir "$dir"
```

Only the first branch sends an encoded result straight back into an encoder for the same codec.

```text
example.dx:199..213 warning [double-encoding] Result encoded with url via 235..239 via then 226..252 reaches slot 0 of another url encoder at 218..253.
encoding checked 3, unknown inputs 0, exhausted inputs 0, indirect calls 0
```

A different codec leaves that branch unknown.
The checker preserves any known warning in another branch.
A matching decoder stops the trace even when the decoder body just returns its input.
Each declaration can carry a single encoding result and an independent unit result.
A parameter may have both `@param-unit` and `@encode`.

## Running the flow rules

Use `./dx lint --rule unit FILE` to check units or `./dx lint --rule encoding FILE` to check repeated encoding.
Use `./dx lint --rule flow FILE` to run both rules on one checked snapshot.
Use `./dx lint --rule all FILE` to report unread names first and run both flow rules on the same snapshot.
Add `--explain` for a note showing where each incomplete trace stopped.
For a workspace library, put `--workspace DIR` before `--rule`.
The launcher obtains one call and binding snapshot and supplies the project and standard library roots to the checker.
Use `--sexp` for a [versioned flow report](analysis/README.md#reading-flow-diagnostics) or `--deny-warnings` to fail on warnings.
An unknown input contributes to the summary but does not trigger a warning.

The following instructions cover the lower-level `check-flow` pipeline.
Run both rules together to share source validation, call indexing and tag parsing.
Use `--rule unit` or `--rule encoding` to select one report.
Either selection validates all recognized tags on referenced declarations.
Each rule has its own return summaries and visit budget.
See the [analysis API](analysis/README.md#checking-typed-annotations) to supply annotations without Markdown.

List each source as `PATH` when the report and the granted directory use the same path.
Use `NAME=PATH` when a snapshot name differs from its location under the granted directory.
Only the first equals sign separates the name from the file path.
The checker rejects duplicate names, empty names or paths, absolute file paths and parent components before opening any source.
The directory grant still controls filesystem access.

For example, check the tool itself from the repository root.

```sh
./dx calls --bindings pkg/check-flow.dx |
  ./dx run --read-dir . pkg/check-flow.dx \
    check-flow.dx=pkg/check-flow.dx flow-source.dx=pkg/flow-source.dx \
    analysis/diagnostic.dx=pkg/analysis/diagnostic.dx \
    analysis/flow.dx=pkg/analysis/flow.dx analysis/call.dx=pkg/analysis/call.dx \
    std/map.dx std/cli.dx std/array.dx std/text.dx std/command.dx
```

The report uses package-relative names for the entry and local imports while standard imports retain their `std/` prefix.
By default the [command](check-flow.dx) opens only files named on its command line.
The launcher reserves `--project` for a fresh snapshot from the selected compiler and supplies the expected entry name and display path.
Use this mode only with trusted compiler output since it resolves paths under both directory grants.
A missing source, changed revision or invalid recognized annotation on a referenced declaration stops the check with a nonzero status.
Warnings leave the exit status at zero unless `--deny-warnings` is present.

Add `--sexp` for a [versioned report](analysis/README.md#reading-flow-diagnostics) with all warnings and incomplete paths.
The `--explain` flag affects only human-readable output.
For example, use this pipeline while the unit fixture above is still on disk.

```sh
./dx calls --bindings "$dir/units.dx" |
  ./dx run --read-dir "$dir" pkg/check-flow.dx --sexp units.dx |
  ./dx select --forms '(form warning unit-mismatch)' -
```

The checker reads leading top-level documentation and skips fenced examples and tail comments.
Only named parameters on ordinary functions can carry input labels.
Omitted inputs are skipped.
Pass `--bindings` to follow simple immutable aliases through `let`, `let/*`, closure captures and `:as` around an entire `match` or `if/let` pattern.
For example, `(match (now) ((:as _ elapsed) (wait :delay elapsed :id 0)))` passes the result of `now` to `wait`.
With or without bindings, the checker follows the branches of `if`, `if/likely`, `if/unlikely` and `if/let`, each `match` arm body, the last expression of `do` and the body of a local binding.
A warning shows the range of each enclosing `match` arm from the innermost outward.
Calls used only to select an arm or evaluate its guard do not supply the result.
It does not try to prove which branches execute.
For example, `(wait :delay (if fast (now) 0) :id 0)` can report a mismatch for `(now)` and an unknown input for the literal in the other arm.

The summary counts known producer comparisons, inputs with at least one unknown alternative, inputs with unfinished searches and indirect calls.
These counts can overlap.
A producer that reaches the same slot along several routes contributes one comparison and at most one warning.
The checker reports a shortest path and prefers the first branch on ties.
For a function like `(fn pick [(x i32/T) (y i32/T)] i32/T x)`, the checker follows the argument bound to `x` at that particular call.
In `(pick :y (seconds) :x (now))` the result comes from `now`, even though it appears second.
An explicit result annotation takes precedence over this inference for its own rule.
A helper can return the parameter directly or, with `--bindings`, through immutable aliases in the entry file.
For example, `(let x y x)` returns the parameter `y` even when the function also has a parameter called `x`.
If `same` returns its argument, `(|> (pick :y 0 :x value) same)` forwards `value` through both calls.
A result annotation inside the chain stops forwarding for that rule alone.
With binding rows, both branches of a conditional can return the same parameter under different names.
For example, `(let a y (if flag (let y a y) a))` always returns the original `y`.
If one branch returns `x` instead, the checker leaves the helper’s result unknown even when the caller supplies a literal flag.
The same rule applies to every arm of a `match` and the final expression of a `do`.
For example, `(match x (0 (do 1 x)) (_ (let a x a)))` returns the parameter `x` on both paths.
An explicit `return` in a guard or discarded expression must agree with the ordinary result.
For example, `(let a x (if flag (return a) x))` forwards `x`.
Returning a different parameter on either path leaves the origin unknown.
Projections, arithmetic and calls without a result label or a proven return slot leave the origin unknown.

Use `pkg/check-flow.dx --budget 1000 units.dx` in the pipeline above to limit the search to 1,000 expression visits across the annotated arguments of each rule.
The default is 65,536.
The limit applies to tracing after the snapshot is parsed and indexed.
An exhausted search keeps earlier findings and counts unfinished inputs separately from unknown values.

Add `--explain` to print a `unit-incomplete` or `encoding-incomplete` note for each reason an annotated input could not be fully checked.
For example, a delay of `(if flag elapsed (+ elapsed 1))` can produce a mismatch through `elapsed` and a note pointing to the addition in the other arm.
The notes include the receiving slot and any known steps from the stopping point.
A forwarded default argument identifies the omitted slot.
An unlabeled result or a different codec points to its invocation.
A budget note identifies the unfinished input without guessing its origin.

Library callers can inspect `Report.details` without parsing text.
Several details can describe one input, so count inputs with `unknown` and `exhausted` instead of counting notes.
The separate `indirect` count includes all indirect calls in the snapshot, even those outside traced arguments.
