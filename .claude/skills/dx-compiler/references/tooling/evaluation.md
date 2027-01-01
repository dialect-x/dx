# Evaluator results

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

Trace [`evaluation/evaluate`](../../../../../compiler/evaluation.dx) through the compiler session in `compiler/lookup.dx` and the [display runtime](../../../../../tools/eval-runtime.mjs).
The session accepts `eval [--type] [--import std/path,std/option] JSON_STRING`.
For a single `eval --type EXPR`, the launcher can call `eval-type -- EXPR [std/NAME ...]` directly.
Keep the expression in one literal argument and use the same 32 MiB initial heap and standard loader as the session.
Exit 3 carries a checked diagnostic verbatim so the launcher can distinguish it from a compiler that needs the session protocol.
For `eval --type --stdio` the default compiler accepts `eval-type -- --stdio [std/NAME ...]` and returns one JSON object per expression.
For plain piped `eval --type`, the launcher supplies the internal `--lines` marker so the compiler retains unfinished input.
Verify explicitly selected compilers before consuming stream input.
Wait for the compiler's `DXTYPE1` greeting or the native host's `DXVALUE1` greeting before starting Readline.
Submit one physical line at a time in terminal mode because a second queued line signals cancellation.
Keep the compiler pipe open after an interrupted call and drain both replies before accepting more input.
Never apply this rule to a plain or JSON pipeline, where the caller can submit several requests at once.
Keep CR as the Readline delimiter because the default LF delimiter discards later lines in a bracketed paste.
Return from the active read on Ctrl+C so the next edit starts empty.
Run `tests/commands.sh --compiler FILE.wasm --native eval-terminal` on Linux amd64 to check editing, compiler reuse and installed commands with both JavaScript evaluators absent.
The pseudoterminal test uses util-linux `script` and restores default SIGINT handling for the asynchronous job.
When parsing flags in Bash, check that `bash -O nocasematch dx eval --TYPE --stdio` still reports usage and exits with status 2.
For one-shot deadlines, test both a scalar loop and a text literal with Node blocked.
Wasmtime 48 can interrupt a preload before it arms the CLI timeout.
Keep timed display calls in the native host and run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs scalarStream` with a current compiler.
For timed streams, check the compiler launch count and read each reply before sending the next expression.
Include back-to-back timeouts, a normal trap, an idle interval and successful scalar and helper calls.

Call `evaluation-imports` once per expression because its loader memoizes file reads for a single request.
Check a same-size library edit with restored timestamps in the open stream before measuring imported queries.
Keep closed effect proofs with the [evaluator snapshot](../../../../../compiler/evaluation.dx).
When changing the [effect walk](../../../../../compiler/effect.dx), compare the inputs to `proved` with the visit identity in `enqueue`.
Run `./dx test --filter "evaluation " compiler/pipeline.test.dx` for rejected walks, callback arguments, returned closures and transitive source changes.

With standard imports alone the launcher preopens the bundled standard library at descriptor 3.
With `--workspace` the project has descriptor 3 and the standard library has descriptor 4.
Validate transitive names before loading them and reuse the session document cache.
Keep byte comparisons and reads on the same descriptor with the same final symlink policy.
For a project, include the manifest search, optional lock and every checked Git snapshot file alongside the imported units.
Use [the Git library checks](../../../../../tests/commands/git-libraries.sh) to exercise a damaged unimported header and a pin change in the same session.
Compare emitted modules and errors with a fresh compiler after changing a callback that affects the host bound.
Run [the project benchmark](../../../../../bench/workloads.md#expression-evaluation) to measure changing arguments separately from identical requests.
The evaluator reuses one prepared graph only when the import list and every dependency still match.
Rebuild the expression scope and inference tables for each pass and reuse the same library snapshot for display helpers.
Use a separate reader cache for the generated wrapper so the inference pass cannot evict its syntax.
Keep the imports ahead of the edited value function because the reader needs an unchanged root before it can share the suffix.
Validate a prediction against the current result type and spelling before checking or emitting the wrapper.
Compare cached and fresh diagnostics, helper names, Wasm bytes and literal pools through a type change, a failed edit and a dependency change.
Test a generic callback returning a pair through `option/map` alongside a direct `Some` expression.
Resolve the substituted payload with `signature/underlying` before checking the pair declaration and run the native stream with Node blocked to detect silent fallback.
Run the proof for each expression because callback arguments can change the permitted calls.
Give emission a read-only view of the checked standard bodies.
Cache local reads only for the exact body already retained under its definition and match the folding mode on lookup.
Check both fresh expressions at the same offset and unchanged requests in [the revision tests](../../../../../compiler/revision.test.dx).
Discard the snapshot whenever a check records call target predictions, including in type queries and failed checks.
Compare the emitted Wasm across requests because missing hints can leave the displayed value unchanged.
Measure resident type and value costs separately with `bench/eval.sh --import std/path --type` and `bench/eval.sh --import std/path`.
Keep the default session free of directory grants.
For the [native evaluation stream](../../../../../docs/spec/evaluator.md), alternate expression requests and runtime replies on the same input.
Use the default compiler to measure the public Linux amd64 path and select the same command explicitly for a hosted comparison.
Verify the checkout host with `tools/test-host.sh --check-eval` before comparing starts.
For explicit checkout selections, trace both the private `--lines` probe and the real worker.
Compare a copy of the verified seed with a changed module and repeat with a different Wasmtime executable to check fallback before reading stdin.
Run `tests/commands.sh --native test-host` to check stale host fallback and independence from the test reporters.
Use one line iterator for both so a buffered read cannot lose a reply.
In `--lines` mode acknowledge every blank, pending, cancelled or failed line with `skip` because the host waits for a reply before forwarding more input.
Check that a complete expression following cancellation prints before EOF and that `--stream` still treats each line independently.
The launcher checks compare the JSON lines with `dx eval --stdio` and instantiate a fresh module for every scalar.
On Linux amd64 run `DX_COMPILER="$PWD/lib/dx.wasm" node tests/test-host.mjs scalarStream` with a current command to check native replies, fresh mutable globals and import rejection.
Pass `--helper text lib/eval-text.wasm` and other named helpers to the host and `--env DX_EVAL_HELPERS` to Wasmtime so the compiler sees only the available names.
Check missing files, unused invalid helpers and a multiline escaped value larger than a pipe buffer.
For native pool changes compare both the compiler frames and the final values with and without the `@pool ` capability.
Measure text, integer, floating-point and mixed edits alongside a control that changes the operation.
Check both decimal literals and bit constructors because their lowering paths differ.
Reinterpret NaNs as integers inside Wasm before comparing payloads so a host conversion cannot quiet them.
Check both signed limits and transitions through zero because instruction selection can change the executable.
The host must compare executable bytes and instantiate fresh memory even after a trap.
Advertise `@native` in `DX_EVAL_HELPERS` to check the missing-helper diagnostic before emission.
Test a missing helper between two scalar requests and repeat after restoring the helper with Node blocked.
Send a CR and wait for its reply before sending the LF to catch blocking reads at a split CRLF.
Use the [shared sequence cases](../../../../../tests/evaluation-sequences.mjs) for both the one-shot command and native stream.
Check original length and truncation separately because shortening one text element can truncate an array even when every index fits.
For a shared [nested array helper](../../../../../tools/eval-nested-array.dx), check the complete source type before erasing it because booleans and 32-bit integers share storage.
For deeper arrays, test depths sixteen and seventeen to distinguish an exact fit from a visible row whose children are all omitted.
Keep mutable cursors local to the generated wrapper because structural records crossing the helper boundary require immutable fields.
For recursive visitors, spend a slot before calling the enclosing visitor and pass the same counter to every child.
Compare a cycle through a mutable array with an acyclic sibling and check a type reached only through transitive imports.
For vector and two-dimensional array helpers, widen only the synthetic value function after type and effect checking.
Its generated name excludes dX callers, so changing its emitted result to non-null `eq/T` leaves every internal call intact.
Use `wasm/function-interface` and `wasm/code-bodies` on a nested literal to check the exact import signature and the single function body.
Pass the checked type to select a concrete cast before calling a generic row reader as in the [nested array helper](../../../../../tools/eval-nested-array.dx).
Alternate boolean and integer arrays with identical stored bits to check that module reuse preserves display semantics.
Check one-shot evaluation, plain pipelines and `node tests/test-host.mjs scalarStream` because the first two use the short helper argument list.
For linked lists test the exact limit and one extra item, check the truncation flag and require the JSON reply to omit `length`.
When testing fallback after reordering fields, use operands of the same type and assert that compilation returns a general preview.
Otherwise a type error can prevent the test from reaching helper selection.
Measure each helper's first use separately from later requests in mixed sessions.
Time a stream of distinct literal edits as well as repeated inputs.
If only distinct edits slow down, inspect `DXPOOL1` frames and compare executable bytes before tuning the host cache.
Compare empty, warm and disabled helper caches with the compiler cache held constant.
Give the compiler worker a separate cache directory when counting helper artifacts and confirm scalar-only requests leave the helper cache untouched.
Only pass the direct in-process result of `wasmtime_module_serialize` to `wasmtime_module_deserialize`.
Keep output private until the helper finishes so a trap can still return one complete reply.
Carry truncation from the original text length through the helper reply because a quoted value can contain a literal ellipsis.
Exercise each field independently at the UTF-16 boundary and compare the full JSON line including the checked type spelling.
Keep quoting in a function called only by helpers with text fields.
Passing a quoting closure through every renderer retains that code in numeric modules, so compare the standalone helper sizes after shared renderer changes.
Measure repeated, alternating and distinct expressions separately.
Compare the first cycle with later cycles and exceed 16 distinct small executables to exercise eviction.
Vary operators or expression structure because different literals can share one executable.
Match the launcher's Wasmtime heap settings in direct compiler probes and verify latency through the ordinary launcher.
Run `DX_COMPILER=FILE.wasm node tests/test-host.mjs scalarStream` with an absolute compiler path to check changes to imports during a value stream.
Run `tests/commands.sh --compiler FILE.wasm launcher` to check the installed layout and workspace shadowing.
The launcher group gives session edits and command checks separate copies of the installed distribution.
Keep mutable compiler, engine, application and library inputs separate and wait for both branches before deleting the shared temporary home.

Infer the result type before generating typed accessors in [the preview planner](../../../../../compiler/preview.dx).
For `eval --type`, finish `graph/check` before returning `Typed` and skip display validation, emission and execution.
Check that the compiler session itself returns only `ok` and `type` so a launcher that merely hides the Wasm cannot pass.
For one-shot evaluation select the advertised helper before compiling accessors.
Compare explicit construction with a generic factory such as `pair/make` under a blocked Node executable.
Resolve substitutions with `signature/underlying` before matching concrete field types and verify the declaration layout separately.
Check that a native helper receives only the `value` export and that an absent helper leaves the general runtime its accessors.
Reserve the `-array` helper suffix for top-level sequences because the stream reader expects a length.
Check both `sequence-helper` and `constructor-helper` in the pipeline tests for a new constructor that contains arrays.
Compare native and hosted streams with identical imports because importing `std/result` directly changes the displayed type name.
Keep the conversion wrappers for `pair-values`, `option-pair-values` and `result-payloads` and run the expression's effect and host import checks even when accessors are omitted.
When a helper changes its Wasm import signature or the meaning of its fields, choose a name absent from the history of `tools/eval-helpers.txt` so an older binary cannot be selected.
Build each package from its own checkout and verify the advertised helper names before testing both compiler and launcher combinations.
Passing an old compiler to the current distribution script still packages the current helpers.
Check which source owns a diagnostic before subtracting a generated wrapper’s header length.
Use the original library location for imported code and anchor generated helper errors at the start of the expression.
Test a short expression against a longer broken import and send a valid request in the same session afterward.
Compare short scalar requests against the previous compiler with `bench/eval.sh` because checking extra declarations on every request can dominate their cost.
Validate every leaf even when its branch is inactive or too deep to display.
Unwrap `Nullable` when planning accessors without adding a level or changing the inferred type.
Check each payload declaration before linking a [typed enum helper](../../../../../docs/spec/evaluator.md).
The preview shape can hide a nullable field or a display conversion.
For pair fields, check the concrete arguments on the underlying pair and compare `None`, `Some` with null fields and the quoted string `"null"` against the hosted evaluator.
Run `node tests/launcher.mjs --compiler FILE.wasm --evaluation` to verify the installed helper and fallback paths.
When editing the Bash coprocess, save its descriptors before releasing the startup barrier and close both ends before waiting.
The launcher tests cover immediate diagnostics and unsupported replies larger than a pipe buffer.
For a reachable text leaf, send the cached [reader](../../../../../compiler/text-op.dx) with each compiled reply so a replacement worker can read the next result after Ctrl-C.
Reuse the reader instance only while its bytes match and instantiate the expression afresh for every evaluation.
Use the [transfer bridge](../../../../../tools/transfer.mjs) to copy complete outer strings or a bounded prefix for a [nested preview](../../../dx/references/commands/previews.md#json-and-preview-limits).
The compiler supplies `textLimit` with the text reader.
Read one extra code unit when clipping to distinguish a split surrogate pair from an isolated high surrogate.
Check for null before reading lengths or text units and charge the containing slot even when a child is absent.
Use a strict null comparison to preserve zero, false and the unit result.
The compiler sends a finite shape tree with references to enclosing shapes and a shared slot limit.
Each leaf names its display type and each container carries a unique accessor ID followed by its child shapes.
A cut child is encoded as JSON `null` and has no accessor.
Recognize `std/map/T`, `std/set/T`, `std/range-set/T`, `std/range-map/T`, `std/rb-tree/T`, `std/bag/T`, `std/sorted-array/T`, `std/line-index/T`, `std/vector/T`, `std/list/T` and `std/pair/T` by their defining namespaces and declarations, independent of visible aliases.
Keep any generated import alias private to preview helpers and report the original inferred type.
For native growable vectors, check the opaque field order, mutability and element parameter before casting the shared reference.
The reader prefixes bracketed fields with a `list` symbol in `Group 91`.
Test both a matching declaration and a reordered one in `compiler/pipeline.test.dx`.
When one sequence helper serves scalar and text elements, check the inferred type in `sequence-reply` before accepting truncation below the slot limit.
Use public `length` and `maybe-get` for growable vectors in recursive rows and general accessors.
Read the logical length once per native row and check the shared budget before each item.
Keep the generated structural row in sync with `constructor-preview/Row` and rebuild both `eval-tree` and `eval-tree-array` after changing its fields.
For line indexes, use `size` and `maybe-at` to read UTF-16 line starts as `i32/T` without a text reader.
For ordered bags and sorted arrays, use `size` and `maybe-at` so each occurrence costs one slot.
For sorted arrays, qualify the cached key type and its arguments in generated signatures but plan a display shape only for the item.
Guard both callbacks in tests so a projection or comparison during display would trap.
Qualify both generated calls and types when the collection namespace is a transitive dependency.
Keep the `vector` shape distinct from the packed byte array used for SIMD values.
Use `preview/scanned` to distinguish bounded scans from direct positional reads in both planners.
For bitsets, radix tries, hash maps, hash sets and directed graphs, read the total with `sizeN` and generate `previewN` and `countN` only when a slot remains.
Use the public bounded snapshot for `entryN-I` accessors and count omitted entries against the original total.
A sparse table may exhaust the bucket budget before the slot budget.
In a native snapshot wrapper, bind the expression once and read both the total and the snapshot from that binding.
Compare native and general previews in both one-shot and streamed tests, including a sparse table with an unvisited suffix.
Check the original length and truncation flag separately from the rendered text.
When adding a collection to the native member renderer, check the outer declaration before selecting the helper.
A nullable result has the same preview shape as its inner collection and requires a separate null check.
For recursive helpers alternate a null root, an empty array and a clipped array of the same nullable type.
Check that only the null reply omits both metadata fields.
For ordered trees, range sets and range maps, use `size` and `maybe-at` to read a bounded prefix without materializing all entries.
Generate a separate `entryN-I` accessor for each reachable field at position `I` in collection `N` because an earlier field can exhaust the budget.
Use `preview/entry-names` and `preview/entry-types` to keep the public field order consistent across general accessors and native snapshots.
Validate even the fields beyond the slot limit.
In recursive rows, charge each field through `tree-field` and count a partially visible entry once without charging another slot.
For list ID `N`, use `emptyN` to check the tag before spending a slot on `headN` and advancing through `tailN`.
At the depth limit generate only the tag check so the runtime can distinguish an empty list from a truncated suffix.
Resolve public record fields with `record/fields` in the evaluation context and retain their labels in declaration order.
For the [native record helper](../../../../../tools/eval-record.dx), use the checked scalar storage on each member and exclude nullable outer records before generating the wrapper.
The host signature cannot expose an array of named records directly.
Pass the array as `eq/T`, cast it to `(array/T (Nullable eq/T))` and cast each visible entry to the matching structural field type.
Check the boundary with 16 and 17 fields in the installed launcher.
For record ID `N` and zero-based field index `I`, generate `fieldN-I` only when the minimum cost of preceding fields leaves a slot.
Validate every field and guard against growing layouts because preview planning precedes the final program check.
Keep the standard containers ahead of general record handling.
Use the public enum planner for `std/option/T` and `std/result/T` so declarations supply the constructor order and payload types.
Keep those two types on their specialized paths even if a helper is missing or a declaration changes.
For other public enums, check every constructor's scalar storage before selecting the [enum helper](../../../../../tools/eval-enum.dx).
Pass the constructor name in the first array entry and count only subsequent entries against the slot limit.
Compare both successful values and expected diagnostics with the hosted evaluator so a shared failure cannot pass as a valid preview.
For public enums, `tagN` returns the checked constructor index and `payloadN-C-I` reads slot `I` of constructor `C`.
Read only payloads of the active constructor and omit accessors that cannot be reached.
Keep the tag at the budget boundary so the host can distinguish `(None)` from `(Some …)`.
An `ancestor` node reuses an enclosing record or enum ID for an identical specialization.
Every path to that reference must consume a slot so cyclic values terminate.
For pair ID `N`, `firstN` and `secondN` each cost one slot.
Plan the second field one slot deeper than the first because the host always visits them in order.
Check the remaining budget again after visiting the first subtree.
Pass a top-level `v128/T` directly between Wasm modules when the launcher advertises the [SIMD helper](../../../../../tools/eval-simd.dx).
Use `preview/vector-bytes` for both native snapshots and general accessors so each nested vector is evaluated once in lane order.
When a native helper gains support for an expression used to test fallback, run the expression with the helper installed and again with that helper omitted from a private installation.
Compare traps as well as values and keep the compiler invocation counts distinct.
Bind the source once before extracting the lanes and preserve the inferred type separately from the `byte-array/T` display leaf.
Use `preview/payload` for native formatted fields and general accessors so both verify the empty effect bound on the conversion.
Keep the original inferred type in the helper arguments even though the `formatted` helper imports nullable text.
For `std/text/Builder`, snapshot the complete result with `std/text/of-builder` and nested values with `std/text/builder-prefix`.
Request two extra UTF-16 units for a nested builder so a pair just beyond the visible text still indicates truncation.
For standard calendar, duration, UUID, semantic version, JSON Pointer and random state values, call `std/text/of` in the root wrapper or the leaf accessor with an empty effect bound.
A random state uses at most 20 UTF-16 units for its signed decimal representation.
The semantic version and JSON Pointer formatters return the stored text.
Use `std/zoned/format-prefix` for a nested zoned timestamp with two extra units so the host can detect clipping even at a surrogate pair.
Restrict this conversion to the selected opaque declarations because a general `Display` method can run arbitrary work.
Return nullable text for a nullable value and request the text reader only when the leaf is reachable.
Generate a length accessor at the budget boundary so an empty child is distinguishable from an omitted suffix.
Run `node tests/launcher.mjs --compiler FILE.wasm --previews` for focused checks of the portable distribution.
On Linux amd64 run `DX_COMPILER=/absolute/path/to/compiler.wasm node tests/test-host.mjs nativePreviews` to exercise the same examples with the native host and no Node in the launcher's search path.
Pass an existing native host path after `--previews` to reuse it during iteration.
The launcher tests check exported accessors and supply modules that trap on a second evaluation or a read beyond either array boundary.
Prefer testing evaluator emission through the existing standalone session to avoid pulling the entire emitter into an editor test binary.
Run `tests/commands.sh --compiler FILE.wasm launcher command-exports` with a compiler built from the current sources.
