# Checkout tools and offline libraries

The [dX package registry](https://github.com/dialect-x/pkg) is the source of the libraries used by the compiler tools, examples and benchmarks.
Develop each library there with its own `lib.dx`, tests and guide.
Keep compiler internals in `compiler/` and broadly useful primitives shipped with dX in `std/`.

## Offline examples

The [examples](../examples/README.md) and [launcher inventory](../tools/examples.txt) belong to the compiler checkout.
Run `./dx example --list` from its root to see the editable templates.
A workspace copy preserves paths to the selected [host](../host/README.md) and any libraries it needs from [vendor](vendor).
The [packaging tests](../tests/commands/packaging.sh) exercise those copies in new directories.
The compiler and its release archives build without a checkout of the [standalone applications](https://github.com/dialect-x/app).

## Offline packages

The [Git pins](pins/lib.dx) select the packages and the [lockfile](pins/dx.lock) records their exact contents.
The [vendor directory](vendor) contains those sources and tests so a fresh checkout can build the help reader, run the linter and test the examples offline.
The [tool manifest](lib.dx) uses ordinary path dependencies.
The [editor protocol](editor-protocol.dx) and [compiler archive reader](editor-kit.dx) build as Wasm modules for the [language server](../plugins/vscode/README.md#build-from-source).
For [unread name warnings](../plugins/vscode/README.md#find-unread-names-before-saving), the protocol adapter checks the binding report against the exact editor text before calling the same [lint rule](vendor/analysis/lint.dx) as `dx lint`.
For [unit and encoding warnings](../docs/spec/editor-reuse.md#unit-and-encoding-warnings), the [editor adapter](editor-lint.dx) and [terminal checker](check-flow.dx) share the [annotation reader](flow-tag.dx), [flow rules](vendor/analysis/flow.dx) and [trace descriptions](flow-trace.dx).
Use [`flow/try-prepare-sourced`](https://github.com/dialect-x/pkg/blob/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615/incubator/tooling/analysis/README.md#checking-typed-annotations) to identify a malformed annotation by source file and UTF-16 range.
The [bundle command](editor-bundle.dx) writes the standard library and standalone language server archives.
VS Code uses virtual documents in both extension hosts.
The standalone server ships the same modules as read-only source files so other editors can open definitions directly.
Their tests can read every dependency inside this library's directory.
Run `./dx test support` from the checkout root.

- [Analysis](vendor/analysis) reads binding and call snapshots.
- [Documentation](vendor/documentation) reads signatures, Markdown and links.
- [Frame](vendor/frame) encodes rectangles for a scene.
- [HTML](vendor/html) renders escaped views.
- [LSP](vendor/lsp) tracks document revisions, [prepares simultaneous edits](vendor/lsp/edit.dx), [checks completion edits](vendor/lsp/completion.dx), [checks signature labels](vendor/lsp/signature.dx), [prepares argument hints](vendor/lsp/inlay-hint.dx), groups call sites and removes diagnostics when their last reporting entry changes.
- [Physics](vendor/physics) advances points under gravity.
- [Tar](vendor/tar) indexes releases and writes deterministic archives of regular files.
- [Technical analysis](vendor/technical-analysis) groups market data and computes indicators.

## Sharing a vendored copy

To prepare an [offline export](../docs/spec/dependencies.md#exporting-reviewed-snapshots) without Git or a populated cache, copy the pins and vendor tree into a private directory.
Run the exporter from this checkout.

```sh
work=$(mktemp -d)
mkdir "$work/pins"
cp support/pins/lib.dx support/pins/dx.lock "$work/pins/"
cp -R support/vendor "$work/"
./dx run --write-dir "$work" compiler/vendor.dx export
./dx fetch --locked --from "$work/export" "$work/pins"
```

The exporter runs the same checks as `check` and writes the verified sources to a new `export` directory grouped by digest.
It refuses to reuse an existing directory.
A failed write can leave a partial directory, so share the export only after the command succeeds.
Each recipient verifies the files against their own manifest and lock.

## Keeping relative imports in a vendor tree

By default the helper writes one directory per library name, as in this checkout.
Use `--repository-paths` on all three operations when a manifest reaches another package through a relative path.
This preserves each package's directory below `vendor/` and puts a repository root package directly in `vendor/`.
The same rules apply to any registry layout.

For example, the terminal library uses `../../../stable/ui/components` from `incubator/ui/tui`.
Run this example from a dX checkout.

```sh
work=$(mktemp -d)
mkdir "$work/pins"
cat > "$work/pins/lib.dx" <<'DX'
(library "inspection"
  (depend tui (git "https://github.com/dialect-x/pkg.git" "749e1480607cfd87a5f8969e40e8046583891e1199325a346902ea91cfc5700b" "incubator/ui/tui")))
DX
./dx fetch "$work/pins"
./dx run --write-dir "$work" compiler/vendor.dx stage --repository-paths
./dx run --read-dir "$work" compiler/vendor.dx check --repository-paths
./dx test --workspace "$work" "$work/vendor/incubator/ui/tui"
./dx run --write-dir "$work" compiler/vendor.dx export --repository-paths
```

Only the fetch needs Git.
After staging, the checks and export use the two files under `pins/` and the vendor tree.
The helper leaves the manifests and lock unchanged.
`stage` and `check` count each destination once.
`export` reconstructs every locked snapshot, including any files shared between packages.

A root and nested package can share a file at the same repository revision if the contents match.
The helper rejects competing revisions, different repositories at the same file or a file used as a parent directory before creating output.
For a single pin and its reachable siblings, the installed CLI can [unpack a tree](../docs/spec/dependencies.md#unpacking-a-package-with-its-siblings) directly.

## Updating offline packages

Make and test the library change in its own repository first.
The [vendor checker](../compiler/vendor.dx) uses the same Git pin and inventory checks as the resolver.
Verify the checkout without Git or a populated dependency cache.

```sh
./dx run --read-dir support compiler/vendor.dx check
tests/commands.sh vendor
```

Start each comparison or update in a fresh directory.
Fetch the accepted snapshots first so the [file comparison](../docs/spec/dependencies.md#finding-modified-files) can read both revisions.

```sh
work=$(mktemp -d)
mkdir "$work/pins"
cp support/pins/lib.dx support/pins/dx.lock "$work/pins/"
DX_CACHE_DIR="$work/cache" ./dx fetch --locked "$work/pins"
```

Staging creates a new `vendor` directory and refuses to replace an existing one.
To check the existing lock against Git, stage the files and expect an empty diff.

```sh
DX_CACHE_DIR="$work/cache" ./dx run --write-dir "$work" compiler/vendor.dx stage
diff -ru support/vendor "$work/vendor"
```

For an update, edit `$work/pins/lib.dx` after the locked fetch and before staging.
Independent package directories in one repository can use [different full commit IDs](../docs/spec/dependencies.md#resolving-dependencies).
For example, updating `stable/graphics/frame` alone can leave the other pins unchanged.
Every request for the same package directory must agree on its commit, including sibling dependencies reached by path.

Review the [candidate lock](../docs/spec/dependencies.md#preparing-a-candidate-lock) before changing the temporary lock.

```sh
DX_CACHE_DIR="$work/cache" ./dx fetch --print-lock "$work/pins" > "$work/candidate.lock" &&
  DX_CACHE_DIR="$work/cache" ./dx deps --compare-lock "$work/pins/dx.lock" \
    --candidate "$work/candidate.lock" --files "$work/pins"
```

After review, [accept the candidate](../docs/spec/dependencies.md#accepting-a-reviewed-lock) and stage the files offline.
Check the diff for the changes you approved.
An exit status of 1 from `diff` means that the files differ.

```sh
DX_CACHE_DIR="$work/cache" ./dx fetch --accept-lock "$work/candidate.lock" "$work/pins" &&
  DX_CACHE_DIR="$work/cache" ./dx run --write-dir "$work" compiler/vendor.dx stage &&
  diff -ru support/vendor "$work/vendor"
```

Apply the reviewed changes to `support/pins` and `support/vendor` together.
Check the staged files again with `./dx run --read-dir support compiler/vendor.dx check`.
Run `./dx test support` and the affected consumers before committing.
Remove the temporary directory after comparing the results.

## Generating an API page

The project at the root of `support/` consumes the documentation and HTML libraries through its own [manifest](lib.dx).
The [page renderer](page.dx) takes a title and a source string.
The [command](manual.dx) supplies its title argument and standard input.

```sh
./dx run support/manual.dx std/argument < std/argument.dx > argument.html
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
./dx run support/section.dx < docs/index.md
./dx run support/section.dx '#work-on-the-compiler' < docs/index.md
./dx run support/section.dx --search row a-to-c < docs/glossary.md
./dx run support/section.dx --contains NFKC < docs/glossary.md
./dx run support/section.dx callback-row < docs/glossary.md
```

A fragment on its own prints the heading line and all subsections with their original line endings.
The reader skips headings inside fenced examples and assigns repeated headings the same [numeric suffixes](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/stable/tooling/documentation/README.md#local-links) as the link checker.
An unknown fragment or invalid UTF-8 produces a diagnostic on standard error and exits with status 1.

## Checking Markdown links

Run the [link checker](check-links.dx) from a complete checkout after moving a page or renaming a heading.

```sh
tools/check-docs.sh --links
tools/check-docs.sh --links support/README.md .claude/skills/dx
tools/check-docs.sh --links --from docs/index.md --depth 2 .claude/skills docs verify bench
tools/check-docs.sh --links --from docs/spec/index.md --depth 1 docs/spec
```

With no paths the command checks all `.md` files under the current directory.
It skips symlinks, build directories and hidden directories except `.claude` and `.github`.
With paths it checks outgoing links from just those files and directories.
Targets outside the selection can still supply headings.

Link text and reference labels can wrap across lines in the same paragraph.
Write link destinations and reference definitions on a single line.
A title can follow a path, as in `[notes](guide.md#notes "Notes")`.
Use angle brackets for a path with spaces.
Put definitions such as `[guide]: guide.md "Guide"` at the start of a paragraph.
The checker reports each definition once on its own line, including unused or duplicate definitions.
A link such as `[read][guide]`, `[guide][]` or `[guide]` follows the first definition for that label.
Match the backticks in a code label to those in its definition.
A shortcut can still be followed by a parenthetical comment such as `[guide](it is short)`.
An unused definition or an image alone cannot make a page reachable.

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

The checker reports the source file, line and destination for every broken [local link](https://github.com/dialect-x/pkg/blob/256537b340e01ba1747630f97d2cca895142fff0bbaf391f4d3659d9b7adf851/stable/tooling/documentation/README.md#local-links) and exits with status 1.
A directory fragment names a heading in its `README.md`.
Use `#L12` to point to line 12 in a source file.

## Checking unit annotations

The [flow checker](check-flow.dx) combines checked call sites with the [documentation tag reader](flow-tag.dx).
It compares a result labelled `@returns-unit UNIT` or a parameter labelled `@param-unit NAME UNIT` with the receiving function’s parameter unit.
Units are case-sensitive labels with no implicit conversions.
These comments have no effect on compilation.
The [duration library](../.claude/skills/dx/references/standard-library/time.md#durations-and-monotonic-time) uses these tags for raw counts.
For example, the unit checker reports a mismatch when `duration/milliseconds` supplies the count for `duration/of-nanoseconds`.

The [calendar clock](../std/datetime.dx) uses `h`, `min`, `s` and `ns` on the individual time fields.
The [UTC timestamp](../std/timestamp.dx) and [time zone](../std/tzif.dx) APIs use `s` for whole seconds and offsets.
The [process](../std/process.dx) and [TCP](../std/tcp.dx) APIs expect `ms` for raw timeouts.
Unit checks cannot distinguish two reference points or time zones measured in the same unit.

With binding facts, `@param-unit` also describes the value inside its own function.
Try `./dx lint --rule unit --explain tests/fixtures/lint-parameter.dx` to trace the captured budget through a lambda.
The [parameter reader](https://github.com/dialect-x/pkg/blob/0b1c4131febd9ff833dd80555c581c2066fb8e599d639c6188c09eef36778019/incubator/tooling/analysis/README.md#checking-a-parameter-inside-its-own-function) uses the binding ID so the lambda's own parameter can have the same spelling.
The first warning points to the typed parameter and lists the declared unit, each read and the receiving call.
For an entry function without a direct call, the checker loads its parameter units only when its body supplies a unit-labelled argument.
Omitted arguments do not trigger this check.
An encoding-only check skips such declarations.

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
./dx calls --bindings "$dir/units.dx" | ./dx run --read-dir "$dir" support/check-flow.dx units.dx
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
Use `@encode-ok NAME CODEC` or `@decode-ok CODEC` when the function can fail and only the successful payload carries the label.
These annotations describe the author’s intent.
They do not prove that a codec is correct or grant any permissions.

The standard [JSON encoder](../std/json.dx) marks `json/quote` with `@encode value json`.
See [the timestamp example](../docs/guide/cli.md#check-a-json-timestamp) for the effect of quoting an already quoted string.
Inspect the receiving format before removing a second call.
A protocol can intentionally carry a JSON string inside another JSON string.

The [URL example](../docs/guide/cli.md#encode-a-url-component-once) traces `@encode-ok s url` on `url/encode-component` through `try/result`.
Passing the whole result preserves the distinction between `Ok` and `Err` and leaves the payload label out of that comparison.
The analysis accepts one extraction per path and ignores the error mapper.
It also follows an explicit `Ok` binding in `match` and `if/let`.
The [terminal and editor](flow-trace.dx) link the pattern to its checked read.
The machine report preserves the binding ID and read range as a version 1 `read`.
The matching `@decode-ok url` on `url/decode-component` ends the trace at a decoded success.
A second extraction, an arbitrary transformation or an unknown result leaves the input incomplete.
The compiler checks each expression independently of its annotations.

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
./dx calls --bindings "$dir/example.dx" | ./dx run --read-dir "$dir" support/check-flow.dx --rule encoding example.dx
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
Add `--explain` to see which tags supplied the labels and where each incomplete trace stopped.
The development command links the result, each forwarding step and the receiving call to a path, one-based line and Unicode scalar column.
The explanation uses one-based parameter numbers like the editor.
Use the default or `--sexp` report for zero-based slots and half-open UTF-16 offsets.
If both calls use the same `@encode` tag, its location appears once.
For a duplicate declaration tag, the error identifies the later one.
For a workspace library, put `--workspace DIR` before `--rule`.
Use [`--stdin-file FILE.dx`](../docs/spec/bindings.md) as the final argument pair to check unsaved source against the same project.
The launcher obtains one call and binding snapshot and supplies the project and standard library roots to the checker.
Use `--sexp` for a [versioned flow report](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-flow-diagnostics) or `--deny-warnings` to fail on warnings.
An unknown input contributes to the summary but does not trigger a warning.

The following instructions cover the lower-level `check-flow` pipeline.
Run both rules together to share source validation, call indexing and tag parsing.
Use `--rule unit` or `--rule encoding` to select one report.
Either selection validates all recognized tags on referenced declarations.
Each rule has its own return summaries and visit budget.
See the [analysis API](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#checking-typed-annotations) to supply annotations without Markdown.

List each source as `PATH` when the report and the granted directory use the same path.
Use `NAME=PATH` when a snapshot name differs from its location under the granted directory.
Only the first equals sign separates the name from the file path.
The checker rejects duplicate names, empty names or paths, absolute file paths and parent components before opening any source.
The directory grant still controls filesystem access.

For example, check the tool itself from the repository root.

```sh
(
  set -- std/array.dx std/cli.dx std/command.dx std/line-index.dx std/map.dx std/path.dx std/text.dx
  for path in support/check-flow.dx support/flow-source.dx support/flow-tag.dx support/flow-trace.dx support/vendor/analysis/*.dx; do
    set -- "$@" "${path#support/}=$path"
  done
  ./dx calls --bindings support/check-flow.dx |
    ./dx run --read-dir . support/check-flow.dx "$@"
)
```

The [example](../tests/commands/lint.sh) removes `support/` from each checkout path to obtain its name in the report.
Standard library names keep their `std/` prefix.
By default the [command](check-flow.dx) opens only files named on its command line.
The launcher reserves `--project` for a fresh snapshot from the selected compiler and supplies the expected entry name and display path.
Use this mode only with trusted compiler output since it resolves paths under both directory grants.
A missing source, changed revision or invalid recognized annotation on a referenced declaration stops the check with a nonzero status.
Warnings leave the exit status at zero unless `--deny-warnings` is present.

Add `--sexp` for a [versioned report](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md#reading-flow-diagnostics) with all warnings and incomplete paths.
The `--explain` flag affects only human-readable output.
Use [the tag reader](https://github.com/dialect-x/pkg/blob/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615/stable/tooling/documentation/README.md) on the original comment block to get the half-open UTF-16 range of each tag.
The [analysis package](https://github.com/dialect-x/pkg/blob/06ab39f734096d6f573568812ee2eff1eedc91aecd25910957abe53c4bb38615/incubator/tooling/analysis/README.md#checking-typed-annotations) associates these ranges with a verified file identity.
For example, use this pipeline while the unit fixture above is still on disk.

```sh
./dx calls --bindings "$dir/units.dx" |
  ./dx run --read-dir "$dir" support/check-flow.dx --sexp units.dx |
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

Use `support/check-flow.dx --budget 1000 units.dx` in the pipeline above to limit the search to 1,000 expression visits across the annotated arguments of each rule.
The default is 65,536.
The limit applies to tracing after the snapshot is parsed and indexed.
An exhausted search keeps earlier findings and counts unfinished inputs separately from unknown values.

Add `--explain` to print a `unit-incomplete` or `encoding-incomplete` note for each reason an annotated input could not be fully checked.
For example, a delay of `(if flag elapsed (+ elapsed 1))` can produce a mismatch through `elapsed` and a note pointing to the addition in the other arm.
The notes identify the receiving parameter and any known steps from the stopping point.
A forwarded default argument identifies the omitted slot.
An unlabeled result or a different codec points to its invocation.
A budget note identifies the unfinished input without guessing its origin.

Library callers can inspect `Report.details` without parsing text.
Several details can describe one input, so count inputs with `unknown` and `exhausted` instead of counting notes.
The separate `indirect` count includes all indirect calls in the snapshot, even those outside traced arguments.
