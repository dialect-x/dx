# Libraries developed alongside dX

Keep each library in its own directory with a `dx.lib`, its source, tests and any documentation it needs to move independently.
Each library declares its public namespaces and dependencies.
Consumers choose the import prefix.
The directory name has no special meaning to the compiler.

Use `pkg/` for libraries with their own release schedule, evolving APIs or a particular application domain.
Use `std/` for broadly useful primitives shipped with dX.
Keep compiler internals in `compiler/`.
Avoid relative imports into the rest of the repository.

Run `./dx test pkg` from the repository root.
To test extraction, copy one library outside this checkout and use it from a sibling [local library](../.claude/skills/dx/references/language.md#local-libraries).
Pass their shared parent to `--workspace` when using a standalone compiler.

- [Code analysis](analysis) checks local names and links nested results to parameter slots in compiler snapshots.
- [Technical analysis](technical-analysis) computes paired moving averages and relative strength indices using SIMD.
- [Physics](physics/motion.dx) advances independent points under gravity with a floor and fixed time steps.
- [HTML](html) builds escaped fragments, local links and standalone documents.
- [Documentation](documentation) identifies Markdown fences, tags and runnable examples in dX source.

## Generating an API page

The project at the root of `pkg/` consumes the documentation and HTML libraries through its own [manifest](dx.lib).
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
Use `./dx check FILE` for language diagnostics and `node tools/check-docs.mjs` to check the repository's summaries and tags.

## Checking unit annotations

The [unit checker](unit-lint.dx) combines checked call sites with the documentation tag reader.
It compares an explicit `@returns-unit UNIT` with the receiving function’s `@param-unit NAME UNIT`.
Units are case-sensitive labels with no implicit conversions.
These comments have no effect on compilation.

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
./dx calls --bindings "$dir/units.dx" | ./dx run --read-dir "$dir" pkg/check-unit.dx units.dx
rm "$dir/units.dx"
rmdir "$dir"
```

The warning identifies the producer, the read of `elapsed` and the receiving call by half-open UTF-16 ranges.
The named argument goes to slot 1 even though it appears first.

```text
units.dx:144..149 warning [unit-mismatch] Result in ms via 163..170 reaches slot 1 expecting s at 150..177.
Checked 1, unknown inputs 0, exhausted inputs 0, indirect calls 0
```

For multiple files, list each source path exactly as it appears in the report under the granted directory.
The [command](check-unit.dx) opens only files named on its command line.
A missing source, changed revision or invalid recognized annotation on a referenced declaration stops the check with a nonzero status.
Warnings leave the exit status at zero.

The rule reads leading top-level documentation and skips fenced examples and tail comments.
Only named parameters on ordinary functions can carry input labels.
Omitted inputs are skipped.
Pass `--bindings` to follow simple immutable aliases through `let`, `let/*` and closure captures.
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
An explicit `@returns-unit` takes precedence over this inference.
Only a body consisting of a single parameter name qualifies.
Projections, arithmetic and other calls without result labels leave the origin unknown.

Use `pkg/check-unit.dx --budget 1000 units.dx` in the pipeline above to limit the search to 1,000 expression visits across all annotated arguments.
The default is 65,536.
The limit applies to tracing after the snapshot is parsed and indexed.
An exhausted search keeps earlier findings and counts unfinished inputs separately from unknown values.

Add `--explain` to print a `unit-incomplete` note for each reason an annotated input could not be fully checked.
For example, a delay of `(if flag elapsed (+ elapsed 1))` can produce a mismatch through `elapsed` and a note pointing to the addition in the other arm.
The notes include the receiving slot and any known steps from the stopping point.
A forwarded default argument identifies the omitted slot.
A call without a known result unit points to its invocation.
A budget note identifies the unfinished input without guessing its origin.

Library callers can inspect `Report.details` without parsing text.
Several details can describe one input, so count inputs with `unknown` and `exhausted` instead of counting notes.
The separate `indirect` count includes all indirect calls in the snapshot, even those outside traced arguments.
