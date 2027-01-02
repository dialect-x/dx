# Working on dX

At the start of every conversation, read `.local/README.md` if it exists.
Always use the [orchestration skill](.claude/skills/orchestration/SKILL.md) and update it when verified evidence changes how to assign or review work.

Write one complete sentence per line in prose, including Markdown and source comments.
Separate paragraphs with a blank line.
Omit the serial comma before the final “and” in a list.

Use lowercase file names with hyphens between words, including `*.test.dx` suites.
Keep tool-required extensions and test suffixes.
Name reusable dX modules with singular nouns, such as `std/argument.dx` and `std/byte-array.dx`.
Command names may describe actions on multiple items, such as `find-files`.

Declarations are private to their namespace by default.
Use [source exports](.claude/skills/dx/references/language/namespaces.md#source-exports) such as `export/fn` and `export/type` for names other modules need.
Document every exported symbol.
In dX, start each comment with a single `;`.
Write a direct third-person summary immediately above the form or a short tail comment after its closing delimiter on the same line.
Use Markdown and optional `@param name description` and `@returns description` tags for details that the signature leaves out.
See [documentation comments](.claude/skills/dx/references/language/syntax.md#documentation-comments).
Use the host language’s documentation syntax outside dX.
Run `tools/check-docs.sh` to check the public dX modules.
Append relative file paths to check only the modules being edited.

Indent dX source with two spaces per level.
Start the first binding on the line after `(let/* [`.
Put each binding and the body on their own lines.
Put each continued child form one level deeper than its parent’s line.
Use `./dx fmt --check FILE...` to check related dX and Markdown files together and `./dx fmt FILE...` to format them.
Use `tools/check-docs.sh --source` to check formatting and public documentation across the checkout in one command.
Use `./dx fmt --check std` to check the standard library or `./dx fmt --check .` for the whole checkout.
Run `./dx fmt DIR...` to format selected directory trees or `./dx fmt .` for the whole checkout.

Read the bootstrap section at the top of `spec.md` for current behavior and the next small milestone.
Replace the previous milestone summary when work advances and keep detailed rules and checks under the [specification index](docs/spec/index.md).
Keep upgrade instructions visible while they apply.
Update the relevant topic and bootstrap summary alongside language changes.
Start at the [documentation index](docs/index.md) for a task or the [glossary](docs/glossary.md) for a term.
When a guide grows into a separate topic, link the new page from its subject index and update links to any moved headings.
Use `tools/check-docs.sh --links FILE.md` for outgoing links and `tools/check-docs.sh --links` in a complete checkout to find broken incoming links.
After adding or moving a topic, run `tools/check-docs.sh --links --all-first --from docs/index.md --depth 2 .claude/skills docs verify bench` to check all links and the routes to those pages in one pass.
Use [dx](.claude/skills/dx/SKILL.md) for writing and using dX and [dx-compiler](.claude/skills/dx-compiler/SKILL.md) for compiler development and self-hosting.
Follow the links relevant to the task.

If a launcher unexpectedly loses execute permission, inspect its contents and compare it with a known working copy before changing permissions or running it.
Preserve any replacement content separately.

Prefer `./dx search TERM [PATH ...]` for literal searches across repository files, including scripts and documentation.
Use `-l` to list matching paths.
For repeated terms, use a [search session](.claude/skills/dx/references/commands/search.md#search-sessions) such as `printf '%s\n' 'type/alias' 'enum' | ./dx search -l --stdio std`.
Use `./dx select --forms '(nth (form heading) 1)' FILE.md` to list titles or [query examples in one section](.claude/skills/dx/references/commands/markdown.md).
Use another tool for regular expressions or when the dX compiler cannot build.

Use `./dx select '(form fn NAME)' FILE` to locate declarations and `./dx select '(inside (form fn NAME) (atom TOKEN))' FILE` for scoped token searches.
Use `./dx select --forms '(enclosing (form fn) (atom NAME))' FILE` to inspect plain `fn` declarations that mention a token.
Use `./dx select --forms '(any (form export/fn NAME) (form fn NAME))' FILE` to match both declaration heads, including `fn` inside an export group.
Use `./dx select --forms '(inside (file "lib.dx") (form target))' examples` to inspect target declarations or pipe them to a second query on `-`.
Use `./dx select --forms '(exact (get walk read))' FILE` for a complete expression, ignoring comments, commas and spacing between tokens.
For repeated queries under a directory grant, send one selector per line to `./dx select --stdio DIR -- PATH ...` and read one JSON reply per line.
See [structural editing](.claude/skills/dx/references/commands/select.md) for patch previews.
Use `./dx select '(patch (replace (atom old-a) new-a) (replace (atom old-b) new-b))' FILE` to preview simultaneous edits.
Use `(remove SELECTOR)` alone or as a patch clause to delete matched forms while preserving surrounding comments and whitespace.
Every selector sees the original file and overlapping matches reject the whole patch.
Use `./dx select '(rewrite (form old) (new (:use 1)))' FILE` to [reuse the written first argument](.claude/skills/dx/references/commands/rewrite.md) of each call.
Use `(splice (form fn answer) [(:use) (test "answer" (= (answer) 42))] :expect 1)` to [insert a sibling](.claude/skills/dx/references/commands/rewrite.md#insert-sibling-forms) without copying the matched declaration.
Use `./dx select --check --write QUERY FILE` to type-check a single-file source patch before applying it.
Use `./dx select --source QUERY FILE | ./dx fmt -` to inspect formatted revisions without writing scratch files.
Preview a [checked import](.claude/skills/dx/references/commands/patch.md#add-a-checked-import) with `./dx fix --import MODULE FILE` before adding `--write`.
If a missing closer blocks formatting, use `./dx fix --edits FILE` to locate each insertion.
Inspect `./dx fix FILE` for the full proposal before writing it.

When changing dX syntax, migrate the compiler, libraries, examples and documentation together.
When renaming a namespace or command path, search tests and generated-source checks for literal spellings and regex-escaped slashes and dots.
Check that a slash starts a qualified name before replacing it, since it can also close a regular expression.
Remove superseded spellings.
Define standard-library conversions in the destination module as `of-source`, so callers write `list/of-iter` or `array/of-iter`.
Standard-library function names must never start with `to-`.

Keep built-in commands and [offline examples](examples/README.md) here with the command that ships them.
Put compiler-only programs under `tests/fixtures/`.
Develop standalone applications and their tests in [dialect-x/app](https://github.com/dialect-x/app).
Check that each repository can build and test without a checkout of the other.

Develop the self-hosted compiler under `compiler/`.
Write new portable tooling and test logic in dX and migrate existing JavaScript as its replacement passes the same checks.
Reserve JavaScript for browser host integration.
Implement each feature once and keep the compiler sources buildable by the supported seed.
Follow the [self-hosting plan](spec.md#self-hosting) and the [compiler skill](.claude/skills/dx-compiler/SKILL.md).
On a fresh checkout use `tools/seed.sh` to install a compatible checkout reader if `lib/dx.wasm` is absent.
[Update an older checkout](docs/guide/compiler.md#update-an-existing-checkout) if its seed is the original v0.25.0 release.
With a trusted `lib/dx.wasm`, leave `DX_COMPILER` unset to test local compiler edits.
An explicit compiler path skips the rebuild.
Keep the standard library in dX under `std/`.
Follow the [standard library policy](spec.md#standard-library-policy) when adding or revising APIs.
Prefer clear contracts over pre-release compatibility aliases and migrate callers in the same change.
Measure tree shaking on a standalone dX build.
For unused host functions, compare stripped command builds because `--module` retains declared imports.
Run `tests/run-wasm.sh` for executable WasmGC checks.
Both `tests/run-wasm.sh` and `tests/commands.sh` build the current dX compiler from the checkout seed by default.
Pass `--compiler FILE.wasm` to test a specific build.
Put the selection after `--modules`, `--runtime` or `--abi` when using those Wasm modes.

Treat developer feedback time as a standing engineering goal.
Start with the affected test group.
For Wasm fixtures, [preview affected groups](docs/spec/compiler-tests.md) with `tests/run-wasm.sh --list --changed` and omit `--list` to run them.
For declared WasmGC array changes, start with `tests/run-wasm.sh cli-array-recovery` and include `gc-recovery` and `cli-null-recovery` at integration.
For example, run `tests/run-wasm.sh iterators` for iterator changes or `tests/run-wasm.sh float-recovery` for float storage and paired results.
Use `scalar-memory` for loads and stores and `bulk-memory` for copies, fills and segment drops.
Use `active-data` for data segment encoding, initialization order and instantiation traps.
Use `memory-sections` for memory limits and the exact instruction bytes of size, growth, scalar and bulk operations.
Use `import-sections` for memory and table limits, reference types, compact import groups and the byte offsets of malformed descriptors.
Use `export-sections` for export names and indices and `section-layout` for header errors, section order and payload offsets.
Use `memory-access` for unaligned words, floating-point payloads, trapping stores and growth at runtime.
Use `element-segments` for the element section reader and `wide-recovery` for two-word arithmetic round trips.
Use `type-sections` for recursion groups, custom descriptors and function type lookup.
Use `startup` for startup and export behavior and `start-recovery` for round trips of imported and local start functions.
Use `frequency-recovery` for branch, loop and call frequencies, predicted targets, compilation priorities and predicate recovery.
Use `integer-data` for packed integer segments, `data-runs` for floating-point and vector data, `module-inputs` for dependency replacement, `inference` for generic expressions, `record-fields` for contextual constructors and `i31-keys` for map aliases.
Use `ascii` for exhaustive ASCII case comparisons, `base64` for canonical Base64, `arrays` for array identity, sorting and binary search, `wide` for portable and native two-word arithmetic, `packed-refs` for text and byte reference interop, `bytes` for packed fields, `websocket` for frames, `jsonrpc` for protocol messages, `stdin` for stream and line reads, `directory` for directory pages, `utf8` for incremental decoding, `csv` for CSV streams, `text` for text operations, `wasm-sections` for module metadata and debug names, `gc-recovery` for GC references, records, arrays and function tables, `callback-recovery` for nested typed function references, `atomic-recovery` for atomic memory, `continuation-bind-recovery` for partial binding and recursive continuation types, `continuation-link-recovery` for continuation imports and parent chains, `continuation-recovery` for other continuations and suspension handlers, `simd-recovery` for vector round trips and `wasm-bodies` or `wasm-interface` for function reader changes.
Pass several groups to run them together.
Run the full suite at integration milestones and for broad compiler or ABI changes.
Keep compiler sources and runner scripts stable during the full run.
Bash can read later commands from a modified file at the old byte offset.
Later CLI checks rebuild from the working tree, so overlapping edits can mix compiler versions.
When a step repeatedly dominates iteration time, measure it, share setup or isolate the relevant assertions, then verify the same behavior and diagnostics.

For scalar arithmetic and conversions, run `tests/commands.sh --compiler FILE.wasm scalar-emission` with a current compiler.
Use `simd-emission` for vector and wide arithmetic, `memory-emission` for linear memory, `tables-emission` for indirect calls and `globals-emission` for global state.
Run `tests/commands.sh scalar-emission simd-emission memory-emission` for numeric checks.
Use `arrays-emission` for array operations, `text-emission` for text and formatting and `propagation-emission` for option and result propagation.
Use `forms-emission` for reader forms and type parameters, `callbacks-emission` for closure exchange and `source-emission` for compiler source loading and symbol lookup.
Use `native-emission` for native callbacks and multi-value results, `host-emission` for host interfaces, `bindings-emission` for destructuring and `continuations-emission` for stack switching.
Use `views-emission` for trait views, `implementations-emission` for method declarations and `associated-emission` for associated types.
Run `node tests/signatures.mjs --compiler FILE.wasm --emit` for all standalone emission checks in one process.
Register focused standalone emission checks in [the command group list](tests/command-groups.txt) and run `tests/commands.sh --compiler FILE.wasm command-runner` alongside the new group.
The [focused checks](.claude/skills/dx-compiler/references/migration/signatures.md) exercise the freshly built command.
Run `node tests/signatures.mjs --emit` to compare the command and rebuilt adapter.

For scalar exports and string lifting, start with `tests/commands.sh motion component-boolean component-string`.
Use `bash tests/commands/component.sh --list` to see the composition checks and pass names such as `typed-streams started-calls` for quick feedback.
For WIT adapter generator changes, run `tests/commands.sh component component-guide directory`.
Check [WASI users](docs/spec/components.md#wasi-command) against the candidate command in the application repository before updating generated adapters there.
For component import or provider changes, run `tests/commands.sh component component-imports component-boolean provider` and `./dx test tools/wit.test.dx tools/provider.test.dx`.
Compare retained core names with the final component's WIT because encoding can remap a compatible version.
Include `tests/commands.sh --native component-host` for the viewport hosts.

For standalone module changes, reuse the shared host assertions with `tests/run-wasm.sh --compiler FILE.wasm GROUP`.
List supported groups with `tests/run-wasm.sh --compiler FILE.wasm --list`.
For repeated recovery checks, build a [module adapter](.claude/skills/dx-compiler/references/backend/aggregates.md) and use `tests/run-wasm.sh --adapter FILE.wasm --list` to see the supported groups.
Run `tests/run-wasm.sh --shared` for all shared module groups without Node or `tests/run-wasm.sh --shared --adapter FILE.wasm` to exercise the adapter.
Use `tests/run-wasm.sh --modules --compiler FILE.wasm` for linking and export checks.
For fast runtime feedback after emitter edits, rebuild `compiler/adapter.dx` as a module and run `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm`.
Keep the command run for filesystem, CLI and ABI coverage.
Use `tests/run-wasm.sh --compiler FILE.wasm` for the full Wasm checks.

Run `tests/run-wasm.sh --exports` for the command builds of shared fixtures without Node.
Register shared Wasm checks as `module` entries in [the Wasm inventory](tests/wasm-groups.txt) so the focused runner and the runtime suite exercise them.
For dX groups, follow [the arithmetic driver](tests/wasm/arithmetic/check.dx) and its [build steps](tests/wasm/arithmetic/run.sh).
For independent Wasm recoveries, use [`queue_recovery` and `recover_queued`](docs/spec/compiler-tests.md#batching-recovery-fixtures) and flush before reading the generated sources.
Check the group with Node blocked using both `--compiler` and `--adapter`, then combine it with a JavaScript group to check the shared runner.
For a command companion, add its name in the third column and run it directly with Node blocked.
Use `export_provider` and `compile_provider` from [the group runner](tests/wasm/group.sh) to compare fresh and resident builds.
The full command export suite schedules the inventory once, so remove separate invocations when moving a fixture.
List each group in `tools/test-group.dx`.
Run `tests/commands.sh test-report` to check that the lists agree and add `command-runner` to verify execution order.

Start with `tests/commands.sh --list --changed` for edits to [registered command scripts](tests/command-groups.txt) or [their inputs](tests/command-inputs.txt) and omit `--list` to run them.
When adding a script group or fixture, list every fixture consumer in [the input inventory](tests/command-inputs.txt).
If the group reads a file under `docs/` or another directory that the clean bootstrap leaves out, add it to the copied files in `tests/bootstrap.mjs`.
Check a new group in that copy with `node tests/bootstrap.mjs "$(node tools/local-compiler.mjs)" --commands-only GROUP`.
For [additions to either inventory](docs/spec/compiler-tests.md), check that `--list --changed` includes `script-runner` and the affected groups.
Use `tests/commands.sh --list` for focused command checks.
On Linux amd64, use `tests/commands.sh --native check-session` for resident checker edits and `tests/commands.sh --native build-session` for build and publication changes.
Use `tests/commands.sh --compiler FILE.wasm --list` for standalone groups such as `command-references`, which checks that unused library imports leave stripped Wasm unchanged.
For example, `tests/commands.sh check-edits launcher` covers checker and launcher caching.
Use `tests/commands.sh --native --timings` for full integration with native packaging.
See the [command test guide](.claude/skills/dx-compiler/references/tooling/commands.md) for serial execution and test isolation.

Write pure library examples as named boolean tests in `tests/*.test.dx` where practical.
Use `./dx test --filter TEXT FILE` while editing and `./dx test` for discovery.
On Linux amd64 with the native test host, use [`tests/changed.sh`](docs/spec/tests.md#native-test-discovery) for affected checkout suites and add `--list` to see the selection.
Keep integration runs separate because verified dependency records describe imports rather than previous test outcomes.
Run `./dx test FILE.md` after editing named documentation tests or `./dx test --markdown DIR` for a guide tree.
Run `./dx test FILE.dx` after editing an `@example` fence in a module.
Keep host-level checks for CLI output, process status, foreign interfaces and independent comparisons.
In shell tests, end standalone `[[ … ]]` and `(( … ))` assertions with `|| false` so Bash 3.2 respects `set -e` and functions can still return a status.

Use a unique system temporary directory for disposable logs, builds, test copies and probes.
Respect `TMPDIR` so each job can isolate its own files.
In shell scripts, use `scratch_directory` from [tools/scratch.sh](tools/scratch.sh) or pass `mktemp -d` an explicit template such as `"${TMPDIR:-/tmp}/dx-example.XXXXXXXX"` because macOS can ignore `TMPDIR` without one.
For ad hoc jobs with temporary inputs, set `DX_CACHE_DIR` to an absolute path inside the job’s private temporary directory.
When comparing checkouts, use separate caches unless the test exercises reuse and include a case that distinguishes the two versions.
The command and Wasm test runners reuse the checkout compiler cache and isolate test artifacts in temporary directories.
Keep disposable files out of `_build` and reserve it for reusable build products and dependency snapshots.
When publishing an output by atomic rename, stage it beside its destination so the rename stays on one filesystem.
Prefer automatic cleanup such as Python’s `tempfile.TemporaryDirectory` or a `finally` block around Node’s `mkdtempSync`.
Wait for background jobs to finish before removing their inputs.
At handoff, check that the task left no scratch files in the checkout.

Create new files with exclusive writes (for example, Python `open(path, "x")` or Bash `set -C` before redirecting).
If a path exists, inspect the file and its callers before editing.
Untracked files can contain existing work.
For scripted edits across files, transform each destination’s own contents and assert the expected context before writing.
When moving a loose module, use `./dx select '(form import NAME)' OLD-DIR NEW-DIR` to find callers, including sibling test suites that omit the file extension.
After a test migration, check the discovered names as well as the pass count.

When adding a construct, give it a focused test in the implementation language and exercise its ordinary entry point.

Before pushing, fetch the destination branch and review any incoming changes.
Integrate concurrent work and repeat the affected checks before a normal fast-forward push.
If the remote advances again, repeat the check.

## Periodic retrospective

Run a brief retrospective automatically at each milestone, before handing off substantive work and after two unsuccessful attempts at the same problem.
During longer work, do this about every 30 minutes of active work.
Combine overlapping checkpoints.

1. Review the available conversation since the last checkpoint alongside changes, diagnostics, test results and timings.
   Look for user corrections, dead ends, missed assumptions, repeated failures and avoidable delays.
   Identify what changed the outcome and the earliest check that could have saved a failed run or an unnecessary handoff.
   Identify any step a future attempt can skip and the evidence that shows coverage will hold.
2. Turn a verified lesson into a short rule describing when it applies, what to do and how to check it.
   Prefer an executable regression test or tool fix when possible.
   Put reusable project guidance here, domain guidance in the relevant skill and detailed examples in its references.
   When a dead end is likely to recur, record the evidence and what would justify another attempt in the local investigation.
   Keep personal context, transcripts and exploratory notes out of shared guidance.
3. Apply the rule to the current work and check the result.
   On the next comparable task, try the cheaper check first and compare retries, elapsed time or review effort.
   Revise or remove advice that duplicates another check, misses the failure or costs more than it saves.
   Leave the documents alone when there is no durable lesson.
   Report material changes briefly at handoff.
