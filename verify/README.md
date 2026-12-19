# Compiler verification

## Unicode data and conformance

Run `tools/unicode.sh` to download the pinned [Unicode 17.0.0 data](https://www.unicode.org/Public/17.0.0/ucd/) and check the generated tables byte for byte.
Pass a directory of local inputs to skip the download.
Use `--write` before the optional directory when regenerating the tables.

For the full check use Node with Unicode 17.0 and put all nine files in one directory.
Use the basenames from `UnicodeData.txt`, `CaseFolding.txt`, `SpecialCasing.txt`, `DerivedCoreProperties.txt`, `DerivedNormalizationProps.txt`, `auxiliary/GraphemeBreakProperty.txt`, `emoji/emoji-data.txt`, `auxiliary/GraphemeBreakTest.txt` and `NormalizationTest.txt`.
Run `node verify/unicode.mjs COMPILER.wasm UCD_DIRECTORY` to check input hashes, reproducibility, unused imports, character classification, casing and normalization against the reference data and runtime.
The verifier also compares every extended grapheme boundary with the official test vectors, using UTF-16 offsets in the original input.

## WasmGC module boundaries

Run `tests/run-wasm.sh --abi` to check the local dX compiler.
Run `tests/run-wasm.sh --abi --compiler dx.wasm` for the standalone checks with Node.js, Wasmtime and wasm-tools.
Run `tests/run-wasm.sh --abi --compiler dx.wasm --optimized` with Binaryen 132's `wasm-opt` on the search path.
This checks raw and optimized modules together in both directions and repeats the checks with both sides optimized.
The ordinary standalone run does not need Binaryen.
Each verifier accepts the same options for a focused run.

The mixed pairs cover record factories, recursive enum values, generic type arguments, native callbacks and scalar arrays.
Tests use Wasm imports to reject incompatible providers at link time and erased references to exercise casts at runtime.

## Lexical paths

For `N = path/normalize`, the law is `N(N(p)) = N(p)` by UTF-16 code unit equality.
Only `/` separates components and an initial slash makes the path absolute.
An ordinary name is any nonempty component other than `.` or `..`.
The operation is lexical and leaves backslashes and Unicode spellings alone.

### Source argument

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

### Executable checks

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
Removing `list/reverse` in that copy produces `a/..` on the first pass and `.` on the second.
The check requires this counterexample and exit status 1.
Run `tests/commands.sh --compiler FILE.wasm paths` to check argument transport and printed results.

The relative path test pairs 75 bases with 75 targets.
Each path starts at the absolute root or with zero through three unresolved parents and adds up to three names.
The generator tracks the number of unresolved parents independently of the library.
It checks that every successful answer is normalized, is relative and resolves back to the normalized target.
Removing the root comparison or allowing an unmatched `..` in the base must fail the existence check.
The [library tests](../compiler/library.test.dx) also compare dependency reports across workspace moves.

## Host access through callbacks

Run `node verify/effect.mjs` with the self-hosted compiler or select a particular command with `--compiler FILE.wasm`.
The selected command must support [grouped source inspections](../.claude/skills/dx-compiler/references/lookup.md).
Loading a missing writer or generator also requires streaming support for `module-inputs`.
For repeated compiler edits, use `--adapter ADAPTER.wasm` with a trusted import-free [compiler seed](../README.md#bootstrap-the-standalone-compiler).
The adapter builds a fresh command from the checkout and reuses the same compiler and standard library sources for mutations.
With `--mutate` and no explicit adapter, the selected command builds `compiler/adapter.dx` once after the baseline passes.
The verifier builds every mutation from the same source snapshot.
It checks and replays the original programs through a standalone command.
Choose one of `--adapter` and `--compiler` per run.

Every effect model generates its programs and predictions in dX.
The [model table](model.dx) registers each generator with its predicted case count, execution mode, diagnostic rule and compiler edit.
The selector follows the generator's exported name, so `generic-results` becomes `genericResults`.
The host loads the selected generators before checking any program and reuses their output for mutations.

Repeat `--model` to run several checks together, for example `node verify/effect.mjs --model capturedEnums --model enumParameters`.
The verifier loads the table from the [writer](writer.dx) and rejects unknown names before loading any generator.
Repeated selectors run once in table order.
The verifier reports unknown names once in the order they appeared on the command line.
Even focused runs check that every registered mutation still matches one site in the compiler.
Independent models run concurrently with up to 16 workers by default, bounded by available CPUs and one GiB of available memory per worker.
Set `--jobs N` to change the limit or `--jobs 1` for serial execution.
Parallel workers can print mutation witnesses in a different order.
Compare complete witnesses by model or use `--jobs 1` to compare the combined logs byte for byte.
The first worker waits for a compiler reply before the others start so that Wasmtime can reuse compiled code on a cold run.
Each model uses a private entry path and runs its cases in order.
Each request supplies one complete entry source in memory.
Adjacent inspections of that source within a case use the same validated imports.
The compiler rechecks imported files before reusing an answer in a later request.
Each worker keeps one Wasmtime process and starts a fresh compiler session for each model.
The compiler accepts entry switches only to the declared model paths and resets its caches at each switch.
Only this internal batch session accepts a module request with an unsaved entry.
For each program the verifier inspects effects and types, runs any unbounded module and checks the declared bound.
When an inspection and a module request use the same source, the compiler can reuse checked functions.
The verifier reads newly emitted modules directly from compiler replies.
Progress lines from different models can interleave.

Mutation checks start after the selected models pass.
The row substitution comparison uses a second standalone command.
The comparison runs the selected row models through fresh sessions and compares the original type and check replies and Wasm modules byte for byte.

The reporting mutation, stale type argument check and collision checks each use a fresh import-free adapter.
The verifier queries effects directly on the snapshot containing the unbounded program before checking its bounded counterpart.
For bound mutations, the verifier groups identical edits of the same file and builds one import-free compiler adapter per revision.
The [revision workers](effect-mutant.mjs) use the same job limit and recheck available memory before starting when no limit was supplied.
A single job or a single revision needs no worker threads.
Each worker can reuse checked functions outside the edited file and its importers after validating the revision plan.
Every revision still emits a fresh adapter.
The seed transfers and validates the standard library once, then each trusted adapter gets a fresh source table containing those sealed texts.
Each model has an independent compiler instance and supplies only the current entry, the fixed support modules and the standard library.
A second instance emits the first incorrectly accepted program and the verifier executes the resulting Wasm to confirm the forbidden call.

The summary counts checked programs, compiled modules and executions separately.
Use `check` for models without runtime predictions and `run` for ordinary replay.
Use `rows` to compare replay with row substitution disabled and `collision` to force equal shape keys.
Run `./dx test verify/model.test.dx` to check selector uniqueness, edit targets and additional mutation probes.
The verifier checks this selection against the presence of an expected call count or explicit runs in every program.
Each replay model must run every generated program on at least one input.

The [checker comparison](effect.mjs) generates every program in a small language and sends each one through the standalone compiler's `session` protocol.
It requires a host-access diagnostic naming a reachable import outside the declared bound.
A syntax error or unrelated type error fails the comparison.

The [dX recursion model](recursion.dx) predicts the exact paths in `callbacks`, `methods` and `forwarding`.
The ordinary verifier checks all 3,618 programs without running the potentially infinite recursions.
The mutation check still executes the first wrongly accepted witness and stops at the forbidden import.

Each callback program has two helpers that take one callback.
A helper may invoke its callback once before its final operation.
That operation either returns zero or calls either helper with the incoming callback, a local constant function or an imported function.
The root chooses one helper and one of the two concrete callbacks.
This gives 14 bodies per helper and four roots, or 784 programs.
A second encoding replaces each callback argument with a type argument whose static trait method performs the same operation.
The evaluator is shared across these 1,568 programs.
Two additional method programs start with a nested array of integers and recurse with either the same type or a nested array of booleans.
The receivers have the same outer and immediate constructors, so only a full type comparison distinguishes a pure loop from one that reaches the host.
For each program the verifier first removes the root bound and asks for `effects root`.
It compares the entire report with the expected path to `read` or `(effects)` when no host call is reachable.
It then restores the bound and checks the verdict in the same session.

The reference evaluator takes at most four steps.
At a helper entry the only state is the helper identity and the callback identity.
If a fifth entry occurs, it repeats an earlier state and has the same deterministic future.
The callback either returns zero without effects or reaches the import immediately.
Consequently four steps suffice to detect every reachable host call in this model, even with mutual recursion.
Two callback programs and two static method programs need all four steps.
The comparison covers nonterminating programs and assumes ordinary execution without resource exhaustion.

Run `node verify/effect.mjs --model choices --model matches --mutate` for 432 [callback bound checks](bound.dx).
The `choices` model passes two conditional callbacks in reverse label order and varies which parameters are invoked.
Of the 155 rejected programs, 56 can read only when the flag is true.
Each witness uses zero if the false branch reads and one otherwise.

The `matches` model chooses among a guarded arm, its fallback and a distinct enum case.
A guard can read even when the helper ignores its callback.
Of the 73 rejected programs, 19 have equally short paths through `enabled` and `invoke`.
The model accepts either diagnostic path and selects the first input that reaches a forbidden read.

Run `node verify/effect.mjs --model derived --model defaults --mutate` for the 148 [derived implementation checks](bound.dx).
The `derived` model varies whether equality, hashing and ordering reach the host through a field of a record or enum.
Each operation contributes a path only if the program uses it and its field implementation reads.
The `defaults` model checks a generic box with two nested fields.
A written default or an optional field bypasses its element’s default implementation.
The verifier accepts every equally short diagnostic path in 20 operation checks and one default check.

Run `node verify/effect.mjs --model pipelines --model pipelineApply --model pipelineExits --mutate` to compare first-argument pipelines with nested calls.
All three models check the full unbounded effect report and the verdict under each of `:effects []` and `:effects [read]`.
For a denied program the runtime check removes only the root bound.
Each host call records the incoming value and operation number before returning their sum plus one.
The [dX pipeline models](pipeline.dx) predict the ordered pairs and final result independently.
Their [tests](pipeline.test.dx) distinguish the order of calls from the shortest diagnostic path and check which input first reaches a read.
A pure program omits that input and reports a null path.

The `pipelines` model checks 512 programs on two inputs each.
Each of two stages can be a named function, a local callback, an inline lambda or a lambda that discards its argument.
Each stage and the initial input can independently read from the host.
Discarding a value must preserve the effects that produced it.
The mutation skips argument traversal in the effect checker and must allow a forbidden read in the pipeline input.

The `pipelineApply` model checks 48 programs on two inputs each.
A factory returns a closure capturing the initial value.
The model varies host reads in the initial value, the optional argument and the closure body.
It checks that the callee evaluates before the argument and that a bare `apply` supplies no argument.

The `pipelineExits` model checks 64 programs on three inputs each.
An error runs the `try/result` mapper, a missing value runs the `try/option` fallback and a present value reaches the final stage.
The model varies host access independently at the input and each of those three destinations.
The mutation skips the fallback and must admit a forbidden read on the missing-value input.

Run `node verify/effect.mjs --model forwarding --mutate` to isolate recursive calls with two named callbacks.
Two helpers alternate forever, each invoking any subset of its two parameters before forwarding both.
Each edge can preserve or swap their destinations.
The root and both recursive calls can independently write the labels in either order.
Four initial pairs, 16 invocation patterns, four forwarding patterns and eight label orders give 2,048 programs.
After two rounds even a swapped pair returns to its original order, so the evaluator needs at most four helper visits.
In 32 programs the first reachable host call occurs on the fourth visit.
It predicts the exact path independently of label order and compares it with both the report and any bound diagnostic.
To predict the first helper’s inferred row, the evaluator gives one parameter at a time the reading callback and keeps the other local.
Each parameter that can reach the import contributes a row variable at its original position.
The verifier checks the entire `dx type` answer for every forwarding program, including those that never invoke a callback.

Run `node verify/effect.mjs --model substitutions --mutate` to compare closed row substitution with concrete checking.
Each root calls one alias twice through a forwarding helper that always calls `tick`.
Each argument can be local, the same `tick` import, a separate `read` import or a wrapper around `read`.
The sixteen pairs and four allowances give 64 programs.
The model checks a shortest path to a forbidden import and executes every program, removing the root bound only for rejected cases.
A forbidden `tick` outranks a `read` reached only through `wrapped`.
A direct `read` and a direct `tick` are equally short.
It compares complete checker replies and module bytes with substitution disabled.
A separate mutation drops callback imports from substitution and must allow an actual forbidden call.

Run `node verify/effect.mjs --model openRows --mutate` to check forwarding between higher-order helpers.
The inner helper can invoke neither, either or both callbacks.
Each argument can be one of the outer parameters, a host import or a local function.
The outer helper calls the declaration with reversed argument labels or invokes a local alias positionally.
Two possible permissions for the fixed import give 256 programs.
The model checks both the inferred type and the explicit bound and replays the program with distinct concrete callbacks.
Passing the same outer callback twice contributes one row variable even when both calls execute.
When no callback parameter contributes to the outer row, the expected type still shows the fixed imports or an explicit empty row.
It compares both replies and the emitted bytes with substitution disabled.
The mutation allows fixed imports whenever a row has a free slot and must expose a forbidden call.

Run `node verify/effect.mjs --model slotRows --mutate` for 160 programs with callbacks in positions zero and two.
The intervening scalar contributes to the result and occupies a position without contributing an effect.
Choose any nonempty subset of permitted callbacks and any subset of actual invocations.
Supply the same import twice or two different imports in either order.
Check named helpers and inline lambdas against each contract.
For valid helpers also check the receiver with one required import omitted and query the normalized type.
Across the 64 omissions, 28 replays never call the missing import, split evenly between `read` and `tick`.
The other 36 reach the denied import.
For 32 incompatible helpers check the path to the indirect call and remove both bounds before replaying.
Replacing every row position with zero must allow a forbidden call through the third input.

Run `node verify/effect.mjs --model receiverRows --mutate` for 96 programs forwarding a receiver through a function parameter.
Compare the helper permitted by the forwarding function with the receiver’s allowance through a declaration or a narrowed alias.
For a mismatch, allow both positions on the receiver for execution while leaving the callback arguments unchanged.
Swapping the two positions during invocation must expose a forbidden read.

Run `node verify/effect.mjs --model relayChoices --mutate` for 96 programs that choose a forwarding lambda with `if`, `select` or `match`.
Vary where the host read occurs and whether the relay invokes the chosen function.
Run both inputs of each module to distinguish eager operand evaluation from invocation.
In four programs `select` evaluates a reading initializer on both inputs even though the relay ignores its argument.
Dropping the second alternative must allow a forbidden host call.

Run `node verify/effect.mjs --model inlineRelays --mutate` to compare 60 named, inline and locally bound forwarders.
Vary the captured callback independently of the two receivers and include a relay that ignores its argument.
Check the shortest diagnostic path as well as the result and exact host call count.
A captured read takes precedence over a longer path through the online receiver even when both contribute to the result.
Replacing a captured forwarding lambda with an empty target must let a forbidden read execute.

Run `node verify/effect.mjs --model relayRows --mutate` for 96 programs passing a named forwarder through another function.
Vary the relay’s contract independently of the helper supplied by the forwarder and the receiver supplied by the relay.
Distinguish an invalid forwarder from an invalid receiver and from an otherwise valid call that reaches a forbidden import.
If both contracts fail, the receiver error takes precedence in the relay.
Replay with a compatible intermediate contract and verify both ordinary calls and `apply`.
Ignoring calls through local functions must expose a forbidden read.

Run `node verify/effect.mjs --model forwardRows --mutate` for 72 programs that alias the forwarding function itself.
Check the original helper’s row against the alias and the alias against the supplied receiver.
If both contracts fail, the alias error takes precedence and names the required and declared helper types.
Inspect the alias binder, initializer and call independently.
For rejected programs repair only incompatible bounds before replaying the same callback selections.
Ignoring callback dispatch must expose a forbidden read.

Run `node verify/effect.mjs --model mixedForwardRows --mutate` for 256 programs and 512 executions.
Compare named and inline contracts through a forwarding alias and a supplied receiver.
Vary the fixed permission independently at each level and check the input path and both payload types of each mismatch.
Repair incompatible permissions before querying the alias and its initializer.
Input one selects the open callback and reads from the host, while input zero calls either `tick` or a local function.
Check both case orders with closures and native references and require identical Wasm for equivalent spellings.
Skipping the selected result callback must expose a forbidden read.

Run `node verify/effect.mjs --model aliasRows --mutate` for 32 programs with a typed receiver alias.
Narrow an unrestricted or two-position helper to one position and swap which callback reads from the host.
Check the alias type and compare results and host calls for inline and locally bound lambdas.
Erasing the row at the call site must allow a forbidden read.

Run `node verify/effect.mjs --model mixedRows --mutate` for 96 programs mixing a local call with a checked argument.
Vary each callback independently, call through an alias and exchange the order of the calls.
The direct call only incurs the callback’s imports if the lambda invokes it.
The receiver must account for its declared row even when the supplied lambda ignores its argument.
Eight rejected programs report `root → use → read` while executing zero reads and returning zero.
When both calls can read, the report and diagnostic must choose the direct path in either order.
Replacing the captured helper with an empty target must allow an executable forbidden read.

Run `node verify/effect.mjs --model directHelperRows --mutate` for 128 programs and 256 executions.
Compare positional and named rows on closure inputs and native references with zero, one or two results.
Check the inferred signature of each named helper and replay the emitted module against an independent host call count.
A native reference with no results can read the host even when it leaves the same return value as a local callback.
Removing the invocation of a callback slot must expose a forbidden host call.

Run `node verify/effect.mjs --model optionalHelperRows --mutate` for 384 programs and 768 executions.
Repeat the same comparisons for helpers that match a standard option.
Pass both a named helper and an inline lambda with reordered arguments.
Exercise present, absent and conditional callbacks with independent host calls during setup.
Put the host callback on either branch and select a replay input that reaches it.
Losing the target of a present callback must permit an executable forbidden read.

Run `node verify/effect.mjs --model resultHelperRows --mutate` for 768 programs and 1,536 executions.
Compare closure and native signatures with callbacks in either result payload for successful, failed and conditional tasks.
Check that the data case skips invocation while setup calls remain visible in every case.
Run the callback on either input for both `Ok` and `Err`.
Discarding the callback target during row substitution must expose a forbidden host call.

Run `node verify/effect.mjs --model fixedHelperRows --mutate` for 192 programs and 384 executions.
Pass a fixed callback and a delegated callback in both orders, using closures and native references.
Call the same helper with a local function and a host import and compare the reported paths with the calls across both executions.
Named and positional signatures must produce the same types and Wasm bytes.
In 32 programs the fixed permission is missing on the helper argument itself.
The diagnostic names `k` and the delegated input position even if the surrounding root has no explicit bound.
Treating the fixed input as host-independent must let a helper execute an unauthorized import.

Run `node verify/effect.mjs --model mixedHelperRows --mutate` for 768 programs and 1,536 executions.
Pass the mixed result directly and beneath one or two standard options.
Compare the inferred types and emitted Wasm of equivalent named and positional helper contracts.
Exercise both callback orders, a pure or host-calling fallback, inline and named implementations and aliased signatures.
Only a named implementation adds `invoke` between `use` and the denied read in the diagnostic.
Removing the projected call from the checker must expose an unauthorized read at runtime.

Run `node verify/effect.mjs --model caseHelperRows --mutate` for 768 programs and 1,536 executions.
Compare named and positional permissions on a helper whose input carries two callbacks.
Wrap the result in zero, one or two standard options and check a missing payload at every depth.
When the helper selects `Err`, only the false input reaches the forbidden read.
Passing `tick` in the unselected case must leave its host count at zero.
Check that omitting the receiver’s own row annotations still infers the selected case at both the declaration and the call.
Exercise inline and named helpers, type aliases and all combinations of closures and native references.
Require identical Wasm for equivalent contracts and count calls to the permitted and unpermitted imports separately.
Dropping a selected callback during invocation must expose a forbidden host read.

Run `node verify/effect.mjs --model recursiveArrayRows --mutate` for 192 programs and 384 executions.
Exercise nullable and required elements in both recursive array namespaces.
Read a self reference through the original mutable array and check the length of an immutable array returned by the callback.

Run `node verify/effect.mjs --model declaredArrayRows --mutate` for 144 programs and 288 executions.
Check that helpers preserve the identity of a mutable array, return a new array of immutable records and truncate a byte written through a packed subtype.
Compare each inferred row and host call with the same oracle used for built-in arrays.

Run `node verify/effect.mjs --model nullableDataRows --mutate` for 144 programs and 288 executions.
Pass null and present tagged integers, imported records and arrays through generic helpers.
Check the result of replacing a null input, the effects of choosing a callback and any host read during invocation.
A skipped transform preserves null.

Run `node verify/effect.mjs --model aggregateRows --mutate` for 96 programs and 192 executions.
Pass an imported generic record or an enum containing that record through a helper with a written callback row.
Compare direct calls, calls through a receiver and inline helpers that use or ignore the callback.
The receiver must cover the declared row of an inline helper even when it returns the original input.
Four of these programs report a read even though neither input invokes the callback.
Two grant the read and two reject it.
Check host reads in argument setup separately from calls made by the transform.

Run `node verify/effect.mjs --model arrayRows --mutate` for 96 programs and 192 executions.
Check mutable and immutable arrays and an imported alias for a mutable array of immutable arrays.
Read the original mutable array after the call to distinguish an in-place update from a copy.
Compare host reads during argument evaluation and callback invocation even when the helper ignores its callback.
Dropping the callback row must expose a forbidden read.

Run `node verify/effect.mjs --model numericRows --mutate` for 64 programs using vectors and tagged integers.
Each program sends two signed inputs through an imported generic helper, directly or through a checked receiver.
The host sees only scalar inputs and results.
Check lane two of a four-lane vector and the signed 31-bit payload after adding a host value, including wraparound at each width.
Skipping the callback must preserve the input and still charge any host read during argument setup.

Run `node verify/effect.mjs --model packedRows --mutate` for 160 programs using text and packed arrays.
A separate generic library either invokes a transform or returns its input unchanged.
Query the specialized arrow at each call, including calls through a helper with an explicit row.
Compare the first code unit or packed element and count host reads during argument setup and invocation.
Dropping a substituted callback row must admit an executable forbidden read.

Run `node verify/effect.mjs --model caughtCallbacks --mutate` for 48 programs and 48 executions.
Compare both callback positions in a tagged throw with a literal or a second throw in the middle operand.
Exercise ordinary and nullable native references, helper parameters and both kinds of tagged handler.
The mutation assumes that the outer throw always supplies the callbacks and must disagree with an execution where the middle operand throws first.

Run `node verify/effect.mjs --model caughtRecords --mutate` for 160 programs and 160 executions.
Check both callback fields through named binders and nested patterns in `catch` and `catch/ref`.
Pass fresh records, saved records and helper parameters with ordinary or nullable references.
The mutation skips the initializer check and must miss an earlier throw from a discarded mutable field.

Run `node verify/effect.mjs --model caughtCases --model caughtOptionFields --mutate` for 96 programs and 96 executions.
Check callbacks in a caught enum or an optional field through names, record patterns and returned payloads.
The mutations skip checking an enum argument or an optional initializer that can replace the entire payload.

The [dX delivery models](delivery.dx) generate source, effect paths and execution results for the models from `caughtCallbacks` through `recordUpdates`.
When a callback can be allowed or denied, the effect query drops the bound and execution keeps the original bound on accepted programs.
The [dX contract models](contract.dx) predict diagnostics, replay sources, host calls and results for 160 parameterless programs across `contracts`, `aliases` and `higher`.
The [dX row models](row.dx) generate `lambdaRows`, `helperRows`, `openRows`, `rowChoices`, `slotRows` and `mixedForwardRows` with separate counts for `read` and `tick`.
The same module generates `permissions` and `native` for 252 choices whose callback bound applies even when the helper ignores its argument.
It also generates `mixedHelperRows` and `caseHelperRows` with 768 pairs of named and positional contracts.
The module also checks all four grant combinations for `read` and `tick` in `namedRows`, `namedResultRows`, `genericRows` and `substitutions`.
`distinctRows`, `returnedCases` and `caseCalls` share a generator for independent result case permissions.
Each rejected row predicts the complete diagnostic following the source location, including the denied call path or the incompatible callback types.
The contract, row and receiver models return an empty `diagnostics` array for acceptance and otherwise list every shortest permitted diagnostic body.
Of 68 grant cases that forbid both imports, 63 have two equally short paths.
The other five keep both imports forbidden during execution but accept only the shorter path to `tick`.
`openRows` and `rowChoices` also supply a type query at the outer function’s declaration and choose an input that executes a denied read on rejection.
The contract and row models omit the path to skip an effect query, while a null path in a delivery case requests a report with no reachable import.
The [dX receiver models](receiver.dx) generate `receiverRows`, `relayRows`, `forwardRows` and `aliasRows`.
Their 296 programs check the effect path and the callback types at each use.
They predict the complete diagnostic before repairing a rejected contract for execution.
In 128 programs the verifier repairs an incompatible contract before execution while keeping the original callback arguments.
Half of these repaired programs make no host calls.
The same module generates 60 `genericHelperRows` and 640 `resultRows` programs.
Each group compares equivalent contracts and checks how often the application reads from the host.
The result cases also check that constructing a callback has an empty effect report, even when invoking it reads from the host.
The [dX result delegation models](result-delegation.dx) generate `independentResults`, `optionalDelegation` and `delegatedResults`.
All 560 programs check both producer types and the root’s effect report before replaying the unbounded root on each input.
A fixed result case receives the opposite host callback as its argument so a mistaken input dependency changes the report.
Of the 1,600 executions, 480 exercise an absent option layer without calling either import.
The same module generates 960 `mixedResultInputs` programs with a fixed permission on one case and a named dependency on the other.
These programs check separate reports for the consumer, its forwarder and the root.
The module also generates `pairedRows` and `fixedHelperRows` for 384 pairs of equivalent contract spellings.
Each pair must emit identical Wasm and preserve the calls and results on both inputs.
The [dX factory models](factory.dx) generate `returns`, `factories`, `wrappers`, `callbackExits` and `recordExits`.
They check 169 programs with two independent callback choices or a closure that travels through the host.
Another 192 programs distinguish callback exits from code that cannot run and 180 follow records through early returns.
The [tests](factory.test.dx) distinguish reads in each constructor and at invocation.
The [dX callback result models](callback-result.dx) generate `nestedResults`, `recordResults` and `caseResults`.
Their 402 programs check which callbacks survive a generic call and replay every rejected program with an input that actually reads the host.
The same module generates `inlineFactories`, `factoryInputs` and `helperResults` for 190 programs that construct or return callbacks.
It also generates 160 distinct `matchedInputs` programs that select callbacks from enum arguments.
The [dX error mapper models](error-mapper.dx) generate `inlineMappers`, `forwardedErrors`, `libraryMappers`, `savedMappers` and `savedPropagation`.
Their 336 programs check the inferred type and effect report for `make` separately from the calls and results of `root`.
An eager mapper can invoke a local callback without reading the host, while a mapper with an empty effect report can return a callback that reads the host later.
The [dX enum callback models](enum-callback.dx) generate `enumResults`, `capturedEnums`, `enumParameters`, `deferredHelpers` and `capturedResults`.
The [dX callback helper models](callback-helper.dx) generate `directHelperRows`, `optionalHelperRows` and `resultHelperRows`.
Of their 1,280 programs, 480 deny a host read, 480 grant a host read and 320 execute without one.
The same module generates `packedRows`, `numericRows`, `arrayRows`, `aggregateRows`, `nullableDataRows`, `declaredArrayRows` and `recursiveArrayRows` with a common model of generic transforms.
The [data fixture](../tests/fixtures/transform-data.dx) declares the named array types and the helpers that call or skip a transform.
Each transform checks the result, the host calls and the root’s effect report, including reports with an empty path.
Named helpers also check the inferred callback type at the call site.
The [dX task patterns](task-pattern.dx) generate `nestedEnumArms`, `delayedEnumArms`, `dispatchedEnumArms`, `aliasedEnumArms`, `alternativeEnumArms`, `recordArms` and `literalGuards`.
Their [tests](task-pattern.test.dx) distinguish setup, fallback and invocation even when a returned closure is discarded.
Of the 1,606 programs, 1,174 exceed their host bounds.
The [dX pattern models](pattern.dx) generate `nestedCases`, `partialPatterns` and `orderedAlternatives`.
These 670 programs distinguish 280 forbidden reads from 188 local calls and 202 discarded callbacks.
The same module generates `armPrefixes`, `splitArms`, `coveredCases` and `remainingCases` for 1,088 programs where a helper selects the callback.
Only the 256 programs that call it immediately inside `pick` include the helper in the expected diagnostic path.
The verifier checks that every dX selector emits distinct source texts before it asks the compiler to check any program.
Run `./dx test verify/delivery.test.dx verify/row.test.dx verify/option-callback.test.dx verify/receiver.test.dx verify/callback-result.test.dx verify/error-mapper.test.dx verify/enum-callback.test.dx verify/callback-helper.test.dx verify/pattern.test.dx` to check source uniqueness, input coverage and witnesses without building a mutant.
Before replacing a shared generator, find every model that calls it, including models defined later in the file.
Compare each model’s ordered sources, predictions and mutation witnesses against the original with `--jobs 1`.
If a mutation can both accept a forbidden call and reject a safe one, order the missed call first.
Check that the mutated program executes the forbidden import.
The verifier loads only the selected generators and shares the same cases across the original and mutated compilers.
The [tool loader](../tools/standalone-session.mjs) checks the writer and each selected generator against the current compiler and source files.
The first miss starts one Wasmtime process for the remaining misses, so the writer can select generators without starting another compiler.
Each output has an independent cache entry.
An unselected generator can contain a syntax error without affecting the run.
Each dX generator passes a `json/T` value to a single [writer](writer.dx) through a typed WasmGC reference.
The writer serializes the cases once before the verifier starts any compiler session.
For a selected model that uses a fixture, the verifier reads the file once and passes its sealed text through the same writer to the generator.

Run `node verify/effect.mjs --model scalarThrows --mutate` for 256 programs and 512 executions.
The predicate of an `if`, a match guard or a selected payload compares two integers.
A call in either operand or the discarded quotient can throw the same tag with a different callback.
The mutation skips all scalar inputs and must allow a call to the host.

Run `node verify/effect.mjs --model choiceThrows --model leftThrows --model rightThrows --mutate` for 256 programs and 512 executions.
The first payload uses `if` or `select` to choose a callback or a record containing one.
The handler ignores a second payload whose condition or operands can throw the same tag.
Each mutation skips one of those three expressions and must allow a call to the host.
The eager cases put the competing throw in the operand whose value is discarded.

Run `node verify/effect.mjs --model conditionalThrows --model interruptedThrows --mutate` for 108 programs and 216 executions.
Vary the selected payload position independently of the other callback and return a function, record or case through either kind of tagged handler.
Check both outcomes of a normal branch and an earlier throw in a predicate, unused operand or completing branch.
The mutations drop one possible delivery or trust a predicate that can throw before either branch runs.

Run `node verify/effect.mjs --model matchedThrows --model throwingSubjects --model throwingGuards --mutate` for 72 programs and 208 executions.
In a guarded `match`, vary the callback at each payload position across the first arm, the second arm and a fallback that can return normally.
Check a throw from the scrutinee or guard before any arm supplies its callback.
The mutations keep only the first arm or trust an expression that delivers an earlier host callback.

Run `node verify/effect.mjs --model bindingThrows --model sequenceThrows --mutate` for 96 programs and 192 executions.
Check the final callback and a competing throw in an unused binding or a discarded step.
A throw after an unconditional exit must never supply a callback to the handler.
Calling a helper that can throw in the same position must leave the handler unresolved.
The mutations visit only the body of a binding or the last step of a sequence.

Run `node verify/effect.mjs --model taggedThrows --mutate` for 128 programs and 384 executions.
Check two local tags with equal or different payloads in both handler orders.
An ignored field or slot carries a forbidden callback even in the accepted programs.
The mutation reuses one delivery for every branch of the same tag and must allow a reachable host call.

Run `node verify/effect.mjs --model projectedThrows --mutate` for 64 programs and 128 executions.
Check direct and nested field reads, mutation of a saved callback and an earlier throw from a receiver or an unused initializer.
The mutation skips evaluation of the receiver when checking the visible throw and must allow a reachable host call.

Run `node verify/effect.mjs --model indexedThrows --model initializedThrows --mutate` for 128 programs and 256 executions.
Check selected callbacks in immutable literals, saved arrays and repetitions alongside a mutable array that can change before the throw.
A second operand can deliver an earlier callback from its receiver, index, repetition count or an unselected element.
The mutations skip the index or all initializer checks and must admit a forbidden call.

Run `node verify/effect.mjs --model tryAggregates --mutate` for 96 programs and 192 executions.
Select a callback from a record, enum or immutable array supplied by a protected expression or its handler.
Check saved and immediate results after a normal return, a throw and a rethrow.
The mutation ignores handler results and must admit a forbidden call.

Run `node verify/effect.mjs --model tryResults --mutate` for 140 programs and 268 executions.
Invoke a callback returned by a `try` expression directly and through a local variable.
Compare normal completion, tagged handlers, catch-all handlers, rethrows and a throw while evaluating a payload.
Ignoring the handler result must allow an executable call that the declared effects exclude.

Run `node verify/effect.mjs --model nullableCalls --mutate` for 104 programs and 208 executions.
Compare closures and native references after non-null assertions, matches, immutable field reads and calls to nullable factories.
Count argument setup even when the helper ignores the callback.
The mutation drops a wrapped target and must permit a reachable host read.

Run `node verify/effect.mjs --model unusedOptions --mutate` for 96 programs and 192 executions.
Compare optional arguments, explicit options, conditional presence and defaults with named functions, inline lambdas and saved closures.
The mutation loses the target inside a present option and accepts a call that executes a forbidden import.

Run `node verify/effect.mjs --model unusedData --mutate` for 128 programs and 256 executions.
Compare an imported generic function, a local lambda, an inline lambda and a conditional choice over records and nested enums.
Pass the callback inline or through a binding and vary the host call during argument setup independently of invocation.
Check both outcomes of the choice and require an executable forbidden read when the checker skips an invoked callback.

Run `node verify/effect.mjs --model namedInputs --mutate` for 160 programs that pass two callbacks to a named helper.
Compare a direct call with reversed named arguments, a local alias and three choices between a named function and a local lambda.
Exercise both branches with and without a host call during argument preparation.
The mutation skips a callback body even when the named function invokes it.

Run `node verify/effect.mjs --model captureCollisions --mutate` for 108 programs that permute three callback arguments across two calls to a local helper.
Every pair of permutations shares the same lookup key and each helper invokes one slot.
Passing the host import directly makes the invocation responsible for exposing it.
The mutation ignores argument identity and must admit a reachable read on the second call.

Run `node verify/effect.mjs --model ignoredInputs --mutate` for 96 programs with a host callback and a pure callback.
Swap their positions and vary whether the first local helper uses the host callback.
The second helper always uses the pure callback.
Both branches must still evaluate any setup call when the callback is inline or locally bound.
Skipping every inline callback body must admit an executable forbidden read.

Run `node verify/effect.mjs --model directChoices --mutate` for 96 programs that call a selected helper through an alias.
The same local helper also reaches a receiver with a checked row.
Vary the two callbacks independently and compare both call orders, including cases where neither helper invokes the callback.
In twelve rejected programs the receiver passes `read` to a helper that ignores its argument.
The receiver’s declared row still reports `root → use → read` while both executions make zero host calls.
Replay both branches and use the branch that selects the calling helper to demonstrate the mutation.

Run `node verify/effect.mjs --model helperChoices --mutate` for 72 programs that choose between invoking a callback once or twice.
Compare inline and locally bound choices under `if`, eager `select` and guarded `match`.
Run both inputs for each program and distinguish reads in the condition or arm from reads made through the callback.
Skipping callback invocation in the checker must admit a forbidden read at runtime.

Run `node verify/effect.mjs --model localRows --mutate` for 96 programs with two helper arguments.
Compare the inline form with a local binding, an alias and a chain that shadows the original name.
Either receiver can supply a reading callback and the initializer can independently read once.
The model checks the shortest path in the effects report, the bound diagnostic, the result and the number of reads.
Treating the local lambda as already checked without accounting for its callback must execute a forbidden read.

Run `node verify/effect.mjs --model lambdaRows --mutate` for 72 programs that pass an inline helper.
The lambda makes two calls, each to its callback, a local function or an imported function.
Half the cases route both calls through the same captured closure.
The receiver chooses a local or reading callback and independently permits or excludes the extra import.
Compare the result and both import counts after removing the bounds from rejected programs.
Reusing a closure visit across different arguments must admit an executable counterexample.

Run `node verify/effect.mjs --model helperRows --mutate` for 66 groups of three programs with a unary helper parameter.
Each group compares a numeric row, an inline named row and a generic contract alias.
Half the combinations include a fixed host import.
The receiver invokes the helper directly or through a local alias with a local or reading callback.
The helper invokes that callback zero, one or two times and can also call `tick`.
In 18 rejected programs the receiver omits `read` even though the helper ignores its callback.
Twelve of those make no host calls and six execute only a permitted `tick`.
The helper must have permission for its own `tick` independently of the callback.
A denied `tick` identifies the callback argument and the path through `helper`, while a missing `read` names the bound on `use`.
For rejected programs the replay removes the two bounds and checks the return value and both import counts.
Skipping the proof of the supplied helper must let a forbidden `tick` execute.

Run `node verify/effect.mjs --model rowChoices --mutate` for 192 programs that choose between two callbacks.
Each side can be a forwarded parameter, a host import or a local function.
The helper can invoke the selected callback or ignore it.
In half the programs, the condition and the first operand each call `tick`.
The verifier runs each program once with a true condition and once with a false condition.
Only `select` evaluates both operands, so the host counters distinguish it from `if` and `match` even when the helper ignores its argument.
In the inferred type, the leading flag shifts the callback slots to `(row 1)` and `(row 2)`.
The verifier compares inferred types, bound diagnostics and emitted modules against concrete traversal.
Dropping the alternatives’ rows must expose a call to `read` without permission.

Run `node verify/effect.mjs --model genericHelperRows --mutate` to check 20 groups of three programs with a generic helper contract.
Compare numeric, named and aliased signatures at both the declaration and its specialized calls.
Reuse the same name for the inner helper and outer function and verify that it resolves to different positions in the two scopes.
Compare declaration and call-site rows for inferred and explicit types with both named and inline helpers.
Both named and inline helpers preserve the returned host function and identify the same read at the consumer.

The [dX mapper models](result-mapper.dx) predict how option and result operations consume or forward callback arguments.
Their [tests](result-mapper.test.dx) distinguish eager setup, skipped mappers, replacement callbacks and repeated calls through a relay.

Run `node verify/effect.mjs --model propagatedResults --mutate` for 256 programs that unwrap and return callbacks through `try/result` or `try/option`.
Compare named and inline operands with closures and native references.
Count setup calls on either side of propagation, error mapping, eager invocation and invocation after extraction.
The mutation drops the successful callback during propagation and must expose a reachable host call.

Run `node verify/effect.mjs --model aggregateInputs --mutate` for 128 programs passing records and enums through lambdas.
Two arguments of the same type carry opposite targets, and the mutation resolves both to the first argument.
The programs reverse field order and write through aliases after wrapping the values.
An update to the mutable left field leaves the target of the right field intact.

Run `node verify/effect.mjs --model matchedInputs --mutate` for 160 programs matching enum arguments in inline and saved lambdas.
Each program runs both values of a boolean flag and returns a callback directly or inside a record.
Two cases carry identical payload types but select different slots.
A constant `Skip` ignores the order of the fields.
The model uses it once per fallback and varies the flag between `B` and `Skip` in 16 programs with opposite targets.
Eight reach the host on the false branch and eight on the true branch.
The mutation ignores the case identity and permits a reachable import.

Run `node verify/effect.mjs --model projectedInputs --mutate` for 48 programs selecting immutable and mutable paths inside a lambda.
Each lambda returns a callback, a new record holding the callback or the original nested record.
The mutation always reads field zero and admits a reachable import from the other field.

Run `node verify/effect.mjs --model nestedResults --mutate` for 98 programs returning nested callbacks through a generic helper.
The model checks mixed enum and record paths, alias writes to mutable fields and shared children.
Writing through an alias replaces the second payload even when its original case was `Skip`.
Two programs use 27 records to represent over 67 million paths to one callback.
The mutation treats distinct children of the same type as identical and allows a reachable host call.

Run `node verify/effect.mjs --model recordResults --mutate` for 256 programs returning records through a generic helper.
Exercise closures and native references in fixed and generic records with positional and reordered named initializers.
Reversing the field identities must expose an unpermitted call.

Run `node verify/effect.mjs --model recordUpdates --mutate` for 32 writes through an alias of a returned record.
The mutable field remains unresolved while the immutable sibling retains its target.
In eight rejected programs the mutable field holds a local replacement that returns 3 without calling the host.
Trusting the original value of the mutable field must allow a forbidden replacement to run.

Run `node verify/effect.mjs --model chainedResults --mutate` for 256 programs chaining `result/and-then` or recovering with `result/or-else`.
Each program exercises two lambda inputs and a branch that skips the lambda.
Compare calls during transformation with later calls through the payload and check the inferred invocation row for callbacks in either result case.
Dropping the returned targets must expose an unpermitted host call.

Run `node verify/effect.mjs --model caseResults --mutate` for 48 programs returning a fixed or generic enum through a user-defined helper.
Swap two callback payloads and check both positions independently.
Skipping the payload returns one while ignoring both callbacks in a present payload returns zero.
A checker that reverses the positions must accept a program that invokes a forbidden import.

Use `node verify/effect.mjs --model savedMappers --mutate` and `node verify/effect.mjs --model savedPropagation --mutate` for saved mappers.
Each model runs 96 programs with a local binding or an alias.
Compare the same rows, host calls and results as the inline forms.
Ignoring the captured body or dropping the returned error targets must expose a forbidden import.

Run `node verify/effect.mjs --model libraryMappers --mutate` to exercise the same 48 mapper cases through `result/map-error`.
Compare the inferred row, host calls and values with direct propagation.
The library helper appears on the path for calls during conversion.
Dropping a forwarded input from the returned targets must expose a forbidden import.

Run `node verify/effect.mjs --model inlineMappers --mutate` for 48 programs using an inline error mapper.
Exercise both failure choices and a success that skips conversion.
Check the factory’s inferred row and effect report separately from the caller’s invocation of the returned callback.
Skipping the mapper body must allow an execution that calls a forbidden import.

Run `node verify/effect.mjs --model mappedResults --mutate` for 48 programs with named and aliased error mappers.
Check both outcomes when a mapper invokes or ignores its argument and returns the input, a local function or a host import.
Compare invocation with discarding the mapped error.
Treating every mapper as the identity must expose a forbidden host call.

The [dX result models](result-split.dx) generate closure and native reference pairs for split results, propagation and nested options.
Their [tests](result-split.test.dx) check the first reachable read and distinguish the setup performed on each exit.

Run `node verify/effect.mjs --model splitResults --mutate` for 320 programs with callbacks in both result cases.
Compare the construction row and both callback rows with the inferred type.
Check named callbacks, forwarding lambdas and early returns in sequences, bindings and matches.
Execute both outcomes and count setup calls separately from callback invocations.
Setup inside a returning branch must run only on that branch.
Dropping the error target must allow a forbidden host call through `Err`.

Run `node verify/effect.mjs --model optionalSplit --mutate` for 640 factories returning those two closures through one or two standard options.
The 2,240 executions include an absent branch at each depth.
Compare both inferred invocation rows and the setup row with actual calls and results.
Treating a reachable `Some` as absent must expose a forbidden host call.

The [dX result models](result-split.dx) also follow saved callbacks, intermediate calls, forwarded options and nested propagation.
Their [tests](result-split.test.dx) check when a direct read gives a shorter diagnostic than the first read in a factory.

Run `node verify/effect.mjs --model savedSplit --mutate` for 384 factories that return a result through shadowed local aliases.
The factory and caller choose independently which payload to invoke.
The 1,152 executions count calls through the shared value and setup skipped after an early return.
Hiding the success payload must admit a forbidden call even when the caller discards the result.

Run `node verify/effect.mjs --model forwardedOptions --mutate` for 480 factories that forward another factory’s result with `try/option`.
The 1,360 executions distinguish an outer `None` from `Some None` by counting setup after one or two unwraps.
Check the inferred types, direct and aliased calls, native references and both callback cases.
Dropping the early `None` must admit a forbidden host call in the caller’s absent arm.

Run `node verify/effect.mjs --model nativeSplit --mutate` for 1,344 programs with native references on one or both sides of a standard result.
Check `ref/func`, native parameters and forwarding closures in direct, optional and propagated results.
The 3,456 executions compare both cases, each absent layer and setup on early exits.
Ignoring native targets must admit a forbidden call through `apply`.

Run `node verify/effect.mjs --model splitPropagation --mutate` for 192 factories with callbacks in both cases and a propagated failure.
Compare direct propagation, an identity mapper and an option fallback.
Count setup calls in the operand, continuation or fallback and check both invocation rows.
Dropping the exits at the caller must allow a forbidden callback to execute while leaving the factory’s construction check intact.

Run `node verify/effect.mjs --model intermediateResults --mutate` for 384 programs that unwrap a callback and propagate another.
Check named targets and forwarding lambdas when the factory discards, invokes or returns the success callback.
Execute both paths and count both calls when the factory and its caller invoke the same callback.
Compare effect reports and inferred rows for local bindings and inline constructors.
Dropping the intermediate success target must permit a forbidden call.

Run `node verify/effect.mjs --model nestedPropagation --mutate` for 256 programs that propagate a callback during another operand’s setup.
Execute the inner failure, outer failure and success paths.
Check that only the latter two perform the later setup and only the outer failure uses its mapper.
Keeping just one error exit must allow a forbidden call.

The [result failure models](result-failure.dx) track error payloads, discarded callbacks and independent specializations of one factory.
Their [tests](result-failure.test.dx) check each concrete failure input and identify the safe program used to detect stale specialization.

Run `node verify/effect.mjs --model dataFailures --mutate` for 45 programs where only the successful result carries a callback.
Propagate a data error with `try/result`, `:map-error` or `try/option :error` and inspect the factory row and both effect reports.
Place the host call in the caller’s error arm, its guard or the success arm and execute known and conditional outcomes.
Compare invoking and discarding a success callback when propagation can prevent the factory from returning it.
Forgetting the propagated error tag must permit a forbidden call.

Run `node verify/effect.mjs --model partialFailures --mutate` for 15 programs where an alternative pattern binds either a known failure or a value read from a mutable field.
Execute both alternatives and compare direct host calls with calls through a returned callback.
Treating an incomplete set of cases as a guaranteed failure must permit a forbidden call on success.

Run `node verify/effect.mjs --model dataFallbacks --mutate` for 32 programs with two possible failures and a callback on success.
Compare two option fallbacks with a fallback followed by a mapped result.
Run both failure paths and the successful callback after swapping the error arguments of a discarded call.
Dropping an option fallback must expose a forbidden call in an arm or guard.

Run `node verify/effect.mjs --model nestedDataFallbacks --mutate` for 48 programs where the fallback is itself a `try/result`, a mapped result or a `try/option`.
Exercise the inner failure, the outer failure carrying the inner success and the final callback.
Selecting the error payload in place of a successful record must hide a reachable host call from the checker.

Run `node verify/effect.mjs --model failureResults --mutate` for 24 programs with two early failures and a final result.
Execute all three paths while invoking only the success callback, only the error callback or neither.
The first operand also carries a host callback in its intermediate success case that must never reach the caller.
Dropping the early failures must expose a forbidden host call.

Run `node verify/effect.mjs --model genericResults --mutate` for 60 programs calling one generic factory at two different error types.
Compare the generic declaration and both call-site rows in both orders.
Run each program on success and on a propagated failure with a callable error.
Ignoring type arguments in the body cache must reject a safe discarded callback after a change in error type.
Dropping the early failure must expose a forbidden import through its payload.

Run `node verify/effect.mjs --model enumResults --mutate` for 256 programs using enum errors and success callbacks.
Compare direct propagation with conversion from a specialized generic enum to another enum or an immutable error record.
Read the converted error code both directly and through an enum stored in the record.
Check both signatures, early returns, discarded results, error values and the number of host calls on each branch.
When the error has no payload, setup can still call `tick` before constructing `Missing`.
Both relay calls run setup even when the caller discards the first result.
The mutation drops the successful callback during propagation and must expose a reachable host call.

The [dX error models](error-exit.dx) compare saved fallback callbacks with those constructed only when an option is missing.
Their [tests](error-exit.test.dx) distinguish setup from invocation and compare an early raise with a raise in tail position.

Run `node verify/effect.mjs --model raisedErrors --mutate` for 72 programs raising a callback in a match arm.
Check both a final match and a match in an initializer with a continuing success arm.
Count setup separately from invocation when discarding the result, matching its error or calling a helper.
Dropping the early exit from the match must expose a forbidden host call.

Run `node verify/effect.mjs --model forwardedErrors --mutate` for 48 programs propagating a forwarding lambda in an inline error.
Check each mapper with two failure inputs and a success that skips the mapper.
Compare the reported construction effects and returned callback row with the actual host calls.
Ignoring the mapper must expose a forbidden call through a replacement callback.

Run `node verify/effect.mjs --model savedFallbacks --mutate` for 24 programs binding the fallback before the option check.
Exercise a direct local, an alias and an alias whose original name is shadowed.
Compare the construction and invocation rows against the host call counts on both paths.

Run `node verify/effect.mjs --model optionFallbacks --mutate` for 36 programs returning an error callback on absence.
Check both option cases with an inline closure, a locally bound closure and a closure that computes a result after invoking its target.
Count setup on the discarded result as well as the one used by the caller.
Dropping the fallback target must let a forbidden import execute.

The [dX factory models](factory-payload.dx) check a callback returned in an option or either arm of a result.
Their [tests](factory-payload.test.dx) count setup in both factory calls and check that a caller can discard the returned value without invoking its callback.

Run `node verify/effect.mjs --model payloadResults --mutate` for 288 programs returning callbacks through `result/T`.
Compare closure and native reference rows across early returns, discarded results and matches in the caller or a helper.
Place the callback in either case and count setup in the opposite case separately from invocation.
The mutation drops the payload target during pattern matching and must expose a reachable host call.

Run `node verify/effect.mjs --model optionalResults --mutate` for 240 pairs of inferred and explicitly bounded optional callbacks.
Compare type queries and Wasm bytes for closures and native references.
Execute each pair with both branches selected to check setup, discarded options, pattern extraction and calls through a helper.
Save both the payload before wrapping and the entire option after wrapping.
Count initializer calls separately from unconditional setup when only the present branch saves a closure.
The mutation ignores a present callback and must expose an undeclared host call.

Run `node verify/effect.mjs --model caseMappers --mutate` for 216 programs and 432 executions.
Exercise `result/map`, `result/map-error` and `option/map` directly and through a wrapper.
Compare the general row with calls that always invoke the callback or always skip it.
Forward a captured callback through a recursive helper that copies it and calls the wrapper twice with different argument orders.
Require one setup call when supplied and two callback calls only for the active case.
Check the import path and call count when constructing either argument reads from the host.
The mutation inverts case selection and must let a forbidden call reach the host.

Run `node verify/effect.mjs --model deferredHelpers --mutate` for 768 pairs of programs and 3,072 executions.
Compare unannotated callback payloads with independently named rows at the declaration and call site.
Require identical emitted bytes for each pair.
Check both result cases with a closure or a native callback forwarded through one or two helpers.
The second helper uses labeled arguments in a different source order for the two-input cases.
In 192 pairs a runtime flag chooses the case and local copies carry the callback through the closure and both helpers.
Half of these pairs also copy the captured result before matching it and must emit the same bytes as their direct counterparts.
Compare setup calls with zero, one and two invocations and use subtraction to expose swapped arguments.
In 96 pairs input zero selects the active host callback and input one selects the fallback.
The 64 pairs that invoke this closure use input zero as the witness.
Replay removes the root’s tick bound and preserves the helper’s declaration.
The mutation hides the forwarded target so a pure caller can reach the host.

Run `node verify/effect.mjs --model capturedResults --mutate` for 288 programs and 576 executions.
Compare closures that match a captured result or option containing a closure or native function reference.
Check direct and saved closures with an alias shadowing the subject in the successful arm.
Vary the selected case and invoke the returned closure zero, one or two times.
Of the 48 programs with a host callback on the false branch alone, 32 invoke it at least once.
Setup must run once when present and the mutation must expose a forbidden call through the selected payload.

Run `node verify/effect.mjs --model capturedEnums --mutate` for 512 programs and 1,024 executions.
Compare concrete and generic enums carrying closures or native function references.
Select different slots of the same type in each arm and check that setup runs even when the closure is discarded.
The mutation must expose a forbidden call through the selected slot.

Run `node verify/effect.mjs --model enumParameters --mutate` for 512 programs and 1,024 executions.
The lambda parameter shadows a factory parameter of the same enum type.
Both enum models require identical Wasm for matching the original input and matching a chain of copies.
Pass a stopped task before and after the selected task when keeping the result.
Compare an unused dispatcher with a stopped call that returns 5.
The 128 programs that discard a dynamic call’s result still execute that call, reaching a denied read in 80 programs.
The mutation ignores invocation arguments when reusing a previous visit and must miss a reachable host call.

The [dX callback models](callback-combination.dx) predict which arguments contribute to a returned function’s type and which host calls each input reaches.
Their [tests](callback-combination.test.dx) check table indices, guarded calls, repeated invocations, strict selection and changes to a callback’s argument or result.

Run `node verify/effect.mjs --model resultSequences --mutate` for 128 programs returning a closure that calls two callbacks.
Compare a directly returned sequence with a closure saved and returned through an alias.
Check discarded results, repeated invocation, independent environments, setup and delegation to a consumer.
The mutation treats the first call as an exclusive match, dropping later targets and exposing a reachable host call.

Run `node verify/effect.mjs --model arrayClosures --mutate` for 180 programs that return a closure selecting an immutable array element.
The cases include local index copies, shadowing and calls in computed initializers.
Compare the factory's inferred type and empty construction report with the caller's host path.
Each program runs with two inputs to exercise direct invocation, delegation or discarding the closure.
The mutation considers only the first element at a computed index and must admit a reachable host call.

Run `node verify/effect.mjs --model resultComposition --mutate` for 120 programs that compose scalar calls, add their results or branch on a scalar input or callback result.
Exercise aliases, shadowing, nested bindings, unread call results and calls in match subjects and guards.
Execute each with three inputs to compare actual calls with the inferred union.
The mutation ignores the second alias alternative and must allow an otherwise rejected host call to execute.

Run `node verify/effect.mjs --model resultChoices --mutate` for 336 programs choosing between forwarding lambdas.
Check guarded returns in matches, multiple continuing arms and a match before the final sequence step.
Include a return from either branch of a binding initializer and a later binding that shadows a captured callback.
Compare saving the whole choice with saving each callback before choosing between aliases.
Check early exits in both a sequence and a nested binding that initialize a saved closure.
Exercise guards that return from either arm, two explicit returns and a return inside a match arm.
Compare inferred construction and invocation rows with host calls for both values of the condition.
Discarding the callback preserves setup, including both operands of a strict `select`.
The mutation keeps only the first continuing match arm and misses a possible host call.

Run `node verify/effect.mjs --model resultRows --mutate` for 640 programs with declared and inferred callback dependencies.
Compare 224 pairs using `(call f)` and a named `(row E)` on the returned callback.
Check that removing the result and construction annotations produces identical Wasm in 192 pairs.
These pairs cover direct returns, local aliases and lambdas forwarding the original or aliased callback.
Return the lambda directly, through a local binding and through a chain of aliases.
Compare type queries, construction effects and invocation paths at two independent calls through direct and aliased helpers.
Discard the first result in half the cases and count actual reads in every replay.

Run `node verify/effect.mjs --model resultIdentity --mutate` to check four programs where the returned function changes its arguments or result.
Treating the dependency as the actual returned function must expose a forbidden read.

Run `node verify/effect.mjs --model helperResults --mutate` for 70 programs that return a helper or its result.
Choose between two factory arguments and a captured callback through direct calls and aliases.
A returned helper must retain its invocation row even if the consumer discards the callback it produces.
Four programs return a local capture on input zero and call the second factory’s host callback only on input one.
The mutation witness uses input one in those four programs.
Removing this check must allow a forbidden read inside the factory.

Run `node verify/effect.mjs --model inlineFactories --mutate` for 72 programs with repeated captures at a single lambda site.
Compare aliases, shadowing, conditional results, calls inside the factory and early returns.
Two conservative rejections call only local callbacks after early returns.
Both inputs return 9 without reading the host in those programs.
Run both branches of every program and require a forbidden host read when the checker treats distinct factory results as equal.

Run `node verify/effect.mjs --model factoryInputs --mutate` to check 48 programs that select a named factory and pass it to a generic function.
Execute both branches with the result discarded, invoked directly or invoked through an alias.
Dropping an alternative from the result must allow a forbidden read at runtime.

Run `node verify/effect.mjs --model genericRows --mutate` to check specialized trait dispatch in 256 programs.
A generic helper invokes its callback and calls a static trait method selected by the second type argument.
The method returns a constant for `i32/T` and calls `read` for `bool/T`.
Each root calls one local alias twice, varying both type arguments, the callbacks and the allowed imports.
The verifier checks the unspecialized declaration and both call-site types, including calls whose arrows differ only in their host rows.
It compares all checker replies and emitted modules with substitution disabled.
Ignoring type arguments in the cache must expose a forbidden call.

Run `node verify/effect.mjs --model eventRows --mutate` for 360 programs passing a record or an enum to an optional callback.
The [event generator](callback-helper.dx) compares a scalar observer with concrete and generic transformations that return the same type as the input.
When the transformation is absent, read the original event instead of the observer’s default zero.
Exercise a scalar payload, a recursive list, an optional field and an enum case containing a specialized record.
Compare the inferred slot and executed host calls for closures, native references and omitted arguments.
A host read during event construction still counts when the callback is absent.
Removing the contribution of an invoked callback must expose a forbidden host read.

Run `node verify/effect.mjs --model nestedOptions --mutate` for 72 programs with two or three standard options around an imported helper’s callback.
The [row generator](row.dx) supplies the imported helpers and selects absence at each depth, a local function or a host import for both closures and native references.
Check the imported type, distinguish argument setup from invocation in diagnostics and compare the generated Wasm for inferred and named rows.
Replay every program without its caller bound and count the actual setup and callback calls.
The mutation drops the target under `Some` and must allow a forbidden host call.

Run `node verify/effect.mjs --model omittedResultRows --mutate` for 160 programs with one or two options around a result.
The [row generator](row.dx) varies the callback case, closure or native reference, inferred or named row and optional or defaulted argument.
Compare omission with a plain data payload, a host call during setup, a local callback and a host callback.
The mutation treats a supplied optional argument as absent and must expose a forbidden call in the emitted module.

Run `node verify/effect.mjs --model delayedResultRows --mutate` for 320 programs returning a closure.
Compare inferred and declared construction and invocation rows and require identical Wasm within each pair.
The same [generator](row.dx) uses the arguments from `omittedResultRows` and either invokes or discards each returned closure.
Setup calls must occur in both cases and callback calls only on invocation.
Removing the nested dependency must allow a forbidden host call.

Run `node verify/effect.mjs --model nestedEnumArms --mutate` for 80 programs with two tasks separated by a scalar payload.
Swap the two matching arms and check which callback runs when both tasks are available.
Compare setup calls, fallback calls and the selected callback with the emitted Wasm.
The mutation assumes that every known payload matches and must expose a forbidden host call.

Run `node verify/effect.mjs --model delayedEnumArms --model dispatchedEnumArms --mutate` to reuse those messages in returned closures.
The first model compares invocation and discard across 160 programs that capture the message at construction.
The second passes each message at invocation in 80 programs and surrounds the tested call with harmless calls to the same closure.
Losing a deferred target or reusing an earlier invocation’s argument must expose a forbidden host call.

Run `node verify/effect.mjs --model aliasedEnumArms --model alternativeEnumArms --mutate` to check the same 320 programs per model with `:as` bindings and overlapping `:or` patterns.
Match the enclosing message, a nested task and a callback under aliases.
Reverse the alternatives when both tasks can run and check the first matching callback against the emitted Wasm.
The mutations accept an alias without checking its child or project bindings from the wrong alternative.

Run `node verify/effect.mjs --model armPrefixes --mutate` for 240 programs and 1,920 executions.
An uncertain pattern, guard or both can precede a guaranteed match.
Compare setup and guard calls, early returns and immediate, saved or discarded callbacks.
Stopping at the uncertain arm must expose a forbidden call in a later arm.

Run `node verify/effect.mjs --model splitArms --mutate` for 144 programs and 1,152 executions.
Let the middle arm return a callback while an earlier arm can bind the same local as the fallback.
Count calls during construction, guards and the shared continuation separately from the selected callback.
Check direct aliases, forwarding closures and discarded results.
Compare the same inputs with `armPrefixes` to check that only a returning arm skips the continuation tick.
Dropping the early return must expose a forbidden call.

Run `node verify/effect.mjs --model coveredCases --mutate` for 384 programs and 3,840 executions.
Reverse the arms covering two possible constructors and vary payloads, guards and a third constructor.
Compare setup, guard and fallback calls when a callback runs immediately, returns early or gets discarded.
Omitting one constructor must expose a forbidden call.

Run `node verify/effect.mjs --model remainingCases --mutate` for 320 programs and 1,600 executions.
Handle one of three constructors first and vary the guard that can remove a second constructor.
Exercise both orders of overlapping alternatives, aliases of the remaining subject and early returns.
Retaining only the first remaining constructor must expose a forbidden call through the second.

Run `node verify/effect.mjs --model orderedAlternatives --mutate` for 270 programs and 720 executions.
An unknown constructor can precede a guaranteed match, a mismatch or both.
Count setup and guard calls and compare the first selected callback with a direct call or a call through an alias.
A failed guard and an unmatched pattern can both select the fallback, but only the failed guard adds a tick.
Prematurely treating the unknown alternative as certain must expose a forbidden call.

Run `node verify/effect.mjs --model recordArms --mutate` for 320 programs matching two immutable task fields.
Compare positional and reordered named construction, reversing the alternatives while keeping the declaration order fixed.
The mutation assumes a field always matches and must expose a forbidden fallback call when both tasks stop.

Run `node verify/effect.mjs --model partialPatterns --mutate` for 144 programs and 288 executions.
A dynamic value or a mutable field can precede a known mismatch.
Count host calls in the selected branch and check both invoking and discarding its callback.
Forgetting an earlier unknown field must admit a forbidden call through the fallback.

Run `node verify/effect.mjs --model nestedCases --mutate` for 256 factories and 576 executions.
Each factory returns two or three possible message shapes.
When no message contains a callback, vary the factory order of `Cold` and `Empty` independently of the match arm order.
Check both arm orders, a guard with a host call, early returns and the effects of calling or discarding a saved callback.
Treating a possible tag as certain must expose a forbidden call in another case.

Run `node verify/effect.mjs --model literalGuards --mutate` for 320 programs that guard the first task with `false` and the second with `true`.
Reverse the task order and compare direct matches, captured messages, discarded closures and repeated invocations.
The mutation selects the first matching pattern despite its false guard and must expose a forbidden host call.
Six more cases count calls in a computed guard before a closure is returned.
A mismatching tag must skip the guard even when another arm invokes the same callback.

Run `node verify/effect.mjs --model unknownGuards --mutate` for 96 programs with a boolean parameter as the match input.
The [dX pattern generator](pattern.dx) predicts guard reads and ticks for both boolean inputs.
Its [tests](pattern.test.dx) distinguish a read while deciding the guard from a read in the selected callback.
For the direct guard cases compare the inferred import paths on an unbounded replay.
Compare direct calls and early returns with invoking or discarding a selected callback.
The mutation treats every guard as false and must expose a forbidden call on the true input.

Run `node verify/effect.mjs --model conditionalCalls --mutate` for 320 programs and 640 executions.
Compare a plain `if`, a return from either arm and an eager `select` under the same conditions as the loop model.
Swapping the two branches in the effect walk must expose a forbidden call.

Run `node verify/effect.mjs --model conditionalTargets --mutate` for 1,280 programs and 2,560 executions.
Select a closure or native reference directly, through a binding, in a record or in an enum payload.
Each path also uses inline closures with and without a captured input that changes the result of the selected call.
One setup tick identifies the first operand and two ticks identify the second.
An eager `select` runs both prefixes and invokes one callback.
Reversing a known target must let a forbidden call execute.

Run `node verify/effect.mjs --model loopConditions --mutate` for 160 programs and 320 executions.
A loop can call the host while evaluating the condition even when the body never runs.
Every entered body calls its target once before a return or a break.
The mutation skips every loop body and must miss a reachable call.

Run `node verify/effect.mjs --model operandGuards --mutate` for 320 programs and 640 executions.
Compare host calls before and after a decisive operand in `and` and `or`.
The mutation stops at an unknown operand and misses a call that runs on one input.

Run `node verify/effect.mjs --model logicalGuards --mutate` for 256 programs and 512 executions.
The second operand of a short-circuit guard can force the guard to accept or reject the arm.
Compare the two inputs to distinguish calls in that operand from calls in the selected body.
Changing the deciding operand to the identity of the boolean operation must expose a forbidden read.

Run `node verify/effect.mjs --model negatedGuards --mutate` for 256 programs and 512 executions.
Compare direct and nested negation around bindings, sequences and a variable.
A read in the guard still counts when the arm fails or its callback is discarded.
The mutation inverts the final boolean after setup and must permit a forbidden callback.

Run `node verify/effect.mjs --model setupGuards --mutate` for 352 programs and 704 executions.
Compare reports and bounds after nested setup with a constant or input-dependent result.
Count calls in the subject and guard separately from invoking or discarding the chosen callback.
An earlier match skips guard setup and a guard that returns true excludes later arms.
The mutation assumes that an unknown result is true and must expose a forbidden fallback call.

Run `node verify/effect.mjs --model rejectedGuards --mutate` for 320 programs and 640 executions.
A guard with setup and a false result can call the host before rejecting the arm.
Vary early returns around the guard and count calls when an earlier match skips it.
The mutation removes the guard together with the body and must admit an actual forbidden call.

Run `node verify/effect.mjs --model catchAllGuards --mutate` for 256 programs with a literal true guard on a wildcard.
Vary early returns before, at and after the wildcard, then invoke or discard the chosen callback.
Compare both inputs and count host calls during subject evaluation separately from callback calls.
The mutation drops the shared continuation and must expose a forbidden call on an earlier branch.

Run `node verify/effect.mjs --model nestedFallbackRows --mutate` for 160 programs with a host fallback inside a returned closure.
The [generated closure](row.dx) bypasses the fallback for a present callback and runs it on invocation for an absent option or the other result case.
Count setup calls separately when the argument itself calls the host.
The mutation chooses a mismatching arm and must expose a forbidden fallback call.

Run `node verify/effect.mjs --model nullableRows --mutate` for 84 programs.
The [callback generator](option-callback.dx) pairs a required closure with a nullable closure or native callback.
Compare shared rows, explicit dependencies and inferred rows with and without substitution.
Check immediate calls, returned callbacks and discarded closures.
The mutation drops a non-null pattern binding and must let an undeclared read execute.

Run `node verify/effect.mjs --model optionalRows --mutate` for 252 programs.
The [callback generator](option-callback.dx) compares a shared row with two explicit callback permissions in 108 pairs.
For the 36 immediate calls, remove the annotations and compare the inferred row and emitted bytes.
Pair a required closure with an ordinary or native callback inside a standard option.
Vary explicit options, omitted arguments and absent defaults.
Count reads and fallback calls when invoking immediately, invoking a returned closure or discarding it.
Check that both contracts emit identical Wasm.

Run `node verify/effect.mjs --model optional --mutate` for 144 programs that choose between two optional callbacks.
The [generator](option-callback.dx) covers ordinary functions and native function references, with and without explicit callback declarations on both helpers.
The verifier checks the exact reports for each helper as well as the root.
An unused callback allowance must leave the report empty.
Each slot holds no callback, a local function or the host import.
The generator uses either explicit option constructors or optional arguments written in reverse order.
The selected value passes through a local binding to a helper that either calls the payload or ignores it.
Execute both branch inputs and check callback counts against the chosen value.
Compare inferred rows on the consumer and the forwarding helper with row substitution disabled.
The mutation must accept a program that reaches an undeclared import on the selected branch.

Run `node verify/effect.mjs --model indexedInputs --mutate` for 128 programs selecting closures and native references by literal index.
Each program checks the helper’s reported callback and inferred type against the imports and return value of a concrete caller.
The [dX model](projection.dx) covers direct array parameters and immutable record fields with immediate and deferred calls.
The [projection tests](projection.test.dx) check that deferring the call moves its row to the returned callback and leaves the helper report empty.
Inferred and explicitly annotated pairs must emit identical Wasm.
The mutation shifts the selected index by one and must allow a forbidden host call to execute.

Run `node verify/effect.mjs --model indexedGrants --mutate` for 48 combinations of single and multiple grants, positions and invocation times.
The [dX model](contract.dx) places a host import in the invoked slot and local callbacks everywhere else.
The [tests](contract.test.dx) require both orderings of positions zero and two to leave position one forbidden.
Only a deferred call must report a returned callback exceeding its permitted effects.
Removing the permission bound lets the harness execute each rejected example and observe the call.
The mutation extends a grant into the preceding gap and must admit a forbidden call.

Run `node verify/effect.mjs --model helperIndices --model lambdaIndices --mutate` for 288 programs that pass a literal or computed index to a helper.
The [dX index models](index.dx) cover named helpers, forwarding with reordered arguments and local lambdas that receive or capture the array.
Two executions per program count all host calls and check the result of the last callback.
Reading while evaluating the index gives a direct path from the root even when a forwarding helper also reaches the import.
Each mutation removes the index comparison from one cache and must miss a forbidden import on a repeated call.

Run `node verify/effect.mjs --model indexAliases --mutate` for 144 programs that copy indices at the call and inside the helper.
The models compare two runs per program with named and captured helpers, including a shadowing binding and repeated calls.
The [tests](index.test.dx) include a copied dynamic index that reaches the host only on input one.
The mutation forces a copied index to zero and must admit a reachable import.

Run `node verify/effect.mjs --model indexChoices --mutate` for 192 programs that select a closure with `if`, `select` or a guarded `match`.
The [dX model](index.dx) varies the two captured tables independently.
Two executions per program check both outcomes and count calls made by the condition or guard.
The mutation discards the second target and must admit a reachable import.

Run `node verify/effect.mjs --model safeLookup --mutate` for 288 programs that invoke callbacks returned by safe lookup.
The model compares the standard library with a generic helper and an additional forwarding call.
Each program runs with two valid and two invalid indices.
The [tests](index.test.dx) include a failed lookup whose index still reads the host and a second lookup that succeeds after an initial miss.
The mutation ignores indices when reusing a cached result and must admit a forbidden import when one caller selects different slots.

Run `node verify/effect.mjs --model repeatedCallbacks --mutate` for 156 programs that store callbacks in repeated immutable arrays.
The [dX model](index.dx) checks that an initializer runs once even when a repeat has length zero or its result is discarded.
Two executions distinguish evaluating a repeat from skipping the branch that constructs it.
The model also checks computed lengths, computed indices and branches that mix repeats with literals.
The mutation drops the repeated callback and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model immutableCallbacks --mutate` for 432 programs that invoke callbacks from immutable array literals.
Two executions per program check named functions, native references and closures through literals, copies, factories and parameters.
The model counts eager initializer and index calls separately from the selected callback.
The [tests](index.test.dx) distinguish a factory that reads while constructing the array from a shorter path through an invoked callback.
The mutation checks that considering only the first element for a computed index admits a forbidden host call.

Run `node verify/effect.mjs --model fields --mutate` for 144 programs that select one of two immutable callback fields.
Each field holds a local function, a host import or a local function constructed after an immediate host call.
The [dX generator](projection.dx) varies positional and reversed named initializers, direct and aliased receivers, the selected field and the function representation.
The 112 rejected programs include reads performed while constructing the unselected field.
The verifier removes the root bound and requests every module in one replay session.
It compares both the return value and the number of host calls with the model, including for programs rejected under `:effects []`.

Run `node verify/effect.mjs --model projections --mutate` for 256 programs with a helper that permits one or both immutable callback fields.
The report for the helper must name only the parameter and field it invokes, even when both fields appear in its bound.
The caller supplies a concrete record with a local function or host import in each field.
The [dX models](projection.dx) vary direct and aliased reads, ordinary functions and native references, field initialization order and named argument order.
Only the 128 callers that select the local function satisfy the empty bound.
Each unbounded caller must return the selected callback's result plus one and make exactly the expected number of host calls.

Run `node verify/effect.mjs --model inferredFields --mutate` for 128 pairs of inferred and explicitly bounded field reads.
The [dX models](field-result.dx) compare displayed rows, construction and invocation reports, emitted bytes and host calls.
They cover alias copies, nested records and both result cases.
A direct native field returns a `FnRef` while a closure around the same read returns an ordinary function with the same row.
Erasing field identity must admit an executable forbidden read.

Run `node verify/effect.mjs --model delayedFields --mutate` for 64 programs and 128 executions.
Check the returned type and the caller’s host access for direct and nested result fields.
All 32 grants for the wrong case must fail at the returned lambda, even for the [16 with no host calls](field-result.test.dx) on either input.
Replay both inputs with the correct grant and verify that granting both cases would admit a forbidden host call.

Run `node verify/effect.mjs --model resultFieldCases --mutate` for 960 programs and 2,304 executions.
The [dX models](field-result.dx) check each case permission separately and compare all 240 pairs of complementary permissions in opposite orders for identical Wasm.
Diagnose a missing grant on the helper with an unrestricted caller and replay the same body with a whole-field grant.
Among the 320 missing grants, replay reaches a host read on the missing arm in 160 programs, only on the [permitted arm](field-result.test.dx) in 40 and on neither arm in 120.
Widening a single case to the entire field must allow an executable forbidden read.

Run `node verify/effect.mjs --model resultFieldPaths --mutate` for 240 programs and 576 executions.
Select one or both result callbacks through a direct or nested field using a read or a record pattern.
Both field models also wrap a closure and a native function reference in a result under two options.
Replay both result cases and each absent layer, which must return zero without calling the host.
Check the reported field and case against each selected arm and compare the caller’s bound with the observed host calls.
Dropping one branch from a merged result must expose a forbidden read.

Run `node verify/effect.mjs --model paths --mutate` for 128 programs where both `left` and `right` lead to the same `run` declaration.
The helper permits one or both paths and calls one field directly or through an alias of the child record.
Its report must name the parameter, parent field and leaf in order.
The caller invokes the helper twice and optionally swaps the child records before the second call.
Only 48 callers avoid host access on both visits.
The Wasm replay weights the first result twice and counts calls to the host.
The [projection tests](projection.test.dx) distinguish a host call on the first visit from one on the second even when both executions make a single host call.

Run `node verify/effect.mjs --model records --mutate` to check 128 recursive programs with record arguments.
The [dX models](record-call.dx) follow a helper that calls one field through two forwarding steps, then calls itself once with either the original record or a record with the two fields exchanged.
The forwarding step uses either a concrete helper or a generic helper with a callback parameter.
Both visits invoke the selected field.
Querying the field reader on its own must identify the callback field on its record parameter.
The result weights the first invocation twice so the Wasm replay detects a change in order.
The checker must report the shortest path to a host call, including the second visit when only the swap reaches the import.

Run `node verify/effect.mjs --model nested --mutate` for another 128 rotations with each callback inside its own record.
The field reader alone reports the selected parent field followed by `run`.
Compare the two visits even when only a nested field changes.

Run `node verify/effect.mjs --model computedReceivers --mutate` for 72 programs that compute a callback field’s receiver inside or outside a returned lambda.
Distinct host arguments identify receiver evaluation and callback invocation.
The [tests](record-call.test.dx) distinguish an empty argument trace from a parameterless call.
A receiver outside a lambda runs once even when the caller discards the callback.
Compare the trace for zero, one and two invocations with the report and bound check.
Dropping the selected field from the inferred targets must allow a forbidden callback to run.

Run `node verify/effect.mjs --model mutable --mutate` for 80 programs that replace the callback or its enclosing record through an alias.
Every call through a mutable link without a declared field bound must stay unresolved.
The checker rejects all 48 such calls under the empty bound, including 24 with no host reads in the concrete replay.
A direct call and a closure capturing the receiver observe the replacement.
A callback copied before the write observes the original value.
Check the return value and host call count for both representations and verify that discarding either callback runs neither host function.

Run `node verify/effect.mjs --model payloads --mutate` for 130 programs that select callbacks from an enum.
The [dX generators](record-call.dx) add an empty effect bound to the single root in each fixture for `payloads`, `alternatives` and `partial`.
The [case collision example](../tests/fixtures/case-collision.dx) uses case index pairs 0 and 3 versus 1 and 2.
The verifier reruns the checks with constant shape keys before it disables case comparison.
The verifier exercises both invocation orders and both branches so that a broken case comparison can suppress the call to the host.
The remaining 128 programs give each case the same two callbacks separated by an integer.
One case invokes the first callback and the other invokes the last one.
The callback can be an ordinary function or a native reference and the call can occur in the guard or body.
The model varies the case on two visits and passes the enum directly or in an immutable record.
Check the exact reported path, bound diagnostic, return value and number of host calls.

Run `node verify/effect.mjs --model patterns --mutate` for 128 programs that bind a callback inside a record pattern in an enum payload.
Both cases carry the same record after an integer payload.
The first case calls the left field and the second calls the right field.
Both patterns list the right field first and bind the selected callback as `f`.
The generator varies initializer order, function representation, invocation in a guard or body and the case on each of two visits.
The model selects by case and field name, then weights the first result twice and counts both visits to the host.
A callback bound only in the other case must contribute no host access.

Run `node verify/effect.mjs --model alternatives --mutate` for those 128 programs with the two arms combined into one `:or` pattern and one [runtime choice](../tests/fixtures/alternative-target.dx).
The 128 fixed choices retain their expected result and call count even though the guard and body share one binder.
The runtime choice requires both projections to reach that binder.
Only the second branch calls the host, so dropping it must produce an executable counterexample.

Run `node verify/effect.mjs --model branches --mutate` for 256 programs that choose a record with `if`.
The branches initialize the fields in opposite orders and independently choose a local function or a host import for each field.
The helper reads one field directly or binds it through a record pattern inside the same enum case on both branches.
The [dX models](callback-result.dx) vary the selected field, function representation and which branch reverses the initializers.
The bound permits 64 programs where both branches select a local function, regardless of the unused field.
The verifier runs each unbounded module with both flag values and compares the return value and host call count for each execution.

Run `node verify/effect.mjs --model arms --mutate` for the same 256 choices with a guarded `match`.
Each module runs once with the guard satisfied and once with the fallback selected.
The [tests](callback-result.test.dx) compare the first input that reads the host against the corresponding `if` program.

Run `node verify/effect.mjs --model tags --mutate` for 192 programs that choose between distinct enum cases.
The first two branches cover every ordered pair of `First`, `Second` and `Skip` with different tags.
`First` invokes the first callback and `Second` invokes the second, while `Skip` returns zero.
The unused slot always contains the opposite callback.
The helper uses separate patterns or a shared `:or` pattern with ordinary functions or native references.
The 64 conditionals run with both inputs and the 128 guarded matches add a third input that repeats a payload case with an independently chosen callback.
Only 48 programs avoid the host on every input.
The third input can be the first host call even when its tag already appeared in a local branch.

Run `node verify/effect.mjs --model whole --mutate` for 64 pairs of programs that differ only in how the `:or` pattern obtains a callback.
One binds the callback directly and the other binds a whole record and reads the same field in a guard or body.
`First` and `Second` carry the record in different payload slots and initialize its fields in opposite orders.
Each pair chooses between these two cases or between one of them and `Skip`.
The unused field contains the opposite callback so a wrong projection changes the observed host calls.
The verifier runs both inputs of every module and checks all 256 results and host call counts.

Run `node verify/effect.mjs --model partial --mutate` for 17 programs that first call a helper with a known record or enum.
The second call can use either the same value or a value read through a mutable field.
The [nested task](../tests/fixtures/partial-collision.dx) places the distinguishing completeness flag inside a field.
The verifier checks all 17 programs with constant shape keys and exact comparisons intact.
It then removes the comparison too and must expose a reachable host call.
All 17 must report the second call as unresolved and reject an empty host bound.
On the false input nine unbounded modules read from the host and the other eight call only local functions.
The true input never reads from the host.

Run `node verify/effect.mjs --model contracts --mutate` for 48 programs that pass callbacks to a helper with a host-independent parameter.
Use a local function or host import directly, through an identity or alias, in a lambda or factory or as an alternative in a conditional.
Call the helper with a label or with `apply` and vary whether the helper uses the parameter.
Of the 20 rejected programs, ten pass the host callback to a helper that ignores it.
All four choices between the host and the local function under a literal false condition pass only the local function.
Remove the parameter guarantee for runtime comparisons so rejected cases can execute.
Check both the returned value and the number of host calls.

Run `node verify/effect.mjs --model aliases --mutate` for 64 programs with two aliases of one declaration.
One alias restricts the first callback and the other restricts the second.
Vary the order of the aliases, call syntax and all four callback arguments.
Require the first failing argument in source order to name the correct parameter even in the 16 programs where both calls violate a contract.
Run accepted modules with both requirements intact and remove them for the rejected cases.
Check the weighted result and exact number of host invocations.

Run `node verify/effect.mjs --model permissions --mutate` for 108 programs with a named callback allowance.
The caller may use both imports while the callback may use one or both.
Vary the two possible targets, closure capture and whether the helper calls its argument.
Remove only the callback bound for rejected programs and count reads and ticks separately for both flag values.
Of the 40 rejections, 20 apply to a helper that returns zero without calling its argument.
Allowing any import under a nonempty bound must execute a denied host call.

Run `node verify/effect.mjs --model native --mutate` for 144 native callback programs.
Choose between typed references with `if` or an aliased `select` and vary the bound from empty to both imports.
Check each flag value even when the helper discards its argument.
The helper makes no call in 36 of the 72 rejected programs.
Eight programs with an empty bound allow either of two equally short diagnostic paths.
A repeated target contributes only one path.
Treating every native reference as host-independent must let a forbidden call execute.

The [dX models for imported arguments](imported-bound.dx) generate the selected callers and their `task.dx` or `guard.dx` library.
Each inline declaration precedes its alias and both rejected forms replay through the same unchecked helper.
The [model tests](imported-bound.test.dx) distinguish a missing optional argument from an empty inner option that still performs setup.

Run `node verify/effect.mjs --model resultBounds --mutate` for 72 pairs of imported helpers with one bounded result case.
Compare explicit and aliased closure and native reference permissions on both `Ok` and `Err`.
Run both branches of a conditional argument and check setup calls even when a helper ignores its input.
Replay forbidden callbacks through an unchecked helper and compare the host trace with the prediction.
Removing argument checks must allow a forbidden import to run.

Run `node verify/effect.mjs --model nestedBounds --mutate` for 60 pairs of imported helpers with two option layers.
Compare inline and aliased bounds on closures and native references through direct calls and `apply`.
Pass an omitted argument, an explicit inner `None`, a local callback, a permitted import or a forbidden import.
Check argument setup separately from invoking, delaying or ignoring the callback.
Replay rejected programs through the unchecked helper and compare emitted bytes for equivalent declarations.
Removing argument checks must allow a forbidden import to run.

The [dX models for wrapped callbacks](wrapped-bound.dx) generate the next two sets of programs in groups of three.
Each group uses an inline declaration, a callback alias and an alias of the entire wrapper.
The [model tests](wrapped-bound.test.dx) compare host calls, helper signatures and the declarations that survive replay.

Run `node verify/effect.mjs --model nullableBounds --mutate` for 64 groups of three programs and 384 executions.
Compare inline, callback alias and whole wrapper alias forms of a bounded nullable closure or native function reference.
Pass null, choose between null and a function or choose between a permitted and a forbidden import.
Invoke or ignore the argument, construct an immutable field or assign a mutable field.
Check the exact helper signatures and effect reports of accepted programs.
A field read retains its declared bound even when a direct call with the same value has fewer effects.
Replay rejected programs without the bound and compare module bytes within each group.
Skipping argument checks must allow a forbidden host call.

Run `node verify/effect.mjs --model optionalBounds --mutate` for 192 groups of three programs with a bounded callback in a standard option.
Compare inline bounds, generic payload aliases and aliases of the whole option.
For rejected cases remove the permission clause while keeping each alias in place for the runtime comparison.
Check required, optional and defaulted arguments with omitted values, labeled payloads and explicit cases.
A defaulted slot takes a complete option on both direct and indirect calls.
Compare closure and native results with the exact host counters even when the helper ignores the argument.
Skipping the payload check only on defaulted parameters must allow a forbidden call to execute.

Run `node verify/effect.mjs --model higher --mutate` for 48 programs that pass a helper to another function.
Vary the helper’s own requirement, direct or captured invocation, call syntax and callback expression.
All 24 rejections identify the parameter of `pass` even when `invoke` accepts an unrestricted callback.
Check accepted modules unchanged and remove the requirements from denied modules before replay.
Skipping the indirect check lets a constrained helper call a host import.

Run `node verify/effect.mjs --model eager --mutate` for 144 programs that invoke or discard an ordinary callback or native function reference.
The [dX models](delivery.dx) compare `select` with `if` for both flag values.
Count reads in each evaluated operand, the flag expression and the invoked callback separately when computing the expected total.
The [host trace](../tests/script.mjs) also records the order of these evaluations.

Run `node verify/effect.mjs --model selection --mutate` for 144 programs that choose a helper with a conditional, a pattern or an eager selection.
Repeat choices inside sequences and local bindings to test how the receiving requirement reaches the result.
Compare the report with the union of both possible targets.
For rejected programs remove only the root bound so the [three helper requirements](delivery.test.dx) stay active.
Run both flag values and check the result and host calls independently.
Ignoring the second target lets a forbidden import run when the flag is false.

Run `node verify/effect.mjs --model producers --mutate` for 144 pairs returning a closure with an inline or aliased permission list.
The [dX generators](producer.dx) predict the bound on each return, the selected input and both call traces.
Use both branches, named targets and captured aliases with or without an early return.
Run `node verify/effect.mjs --model nativeProducers --mutate` for 144 matching pairs returning direct or aliased native references.
Every construction calls `tick` once and only an invoked callback contributes another call.
Check the constructor event before comparing later imports with the callback bound.
A producer returning a callback outside its bound still fails to type-check if the caller discards the callback.
That execution cannot witness an invocation.
Each replay checks this distinction before the same event rule is used for mutation witnesses.
Replay rejected programs with the annotations removed and check both input values.
Removing just the result proof must let a forbidden invocation execute.

Run `node verify/effect.mjs --model resultProducers --mutate` for 64 pairs of result producers forwarding an [imported factory](../tests/fixtures/result-factory.dx).
The [dX generator](result-producer.dx) predicts the imported callback path and keeps the original factory bounds during replay.
Compare inline and aliased bounds on either case through fallthrough, explicit returns, error propagation and an identity mapper.
Check the displayed return type and the separate effect reports for construction and invocation.
Replay both flag values with the result matched or discarded.
Skipping the early error proof must let a forbidden call run.

Run `node verify/effect.mjs --model mixedResultInputs --mutate` for 960 programs that mix a named row with a fixed callback bound on a result parameter.
Check the result on its own and beneath one or two standard options.
Private helpers exercise each case separately, both cases and neither case while the exported entry takes only a boolean.
Compare the helper and forwarder reports against the selected case and fixed imports, then check the concrete caller’s report against both Wasm executions.
Of 384 fixed argument rejections, 192 invoke the forbidden callback on input zero.
The other 192 skip that callback, including 96 that discard the entire task and call neither import on either input.
A further 192 programs pass the argument check but forbid the named case at the root, where input one invokes `read`.
The mutation skips the fixed argument check and exposes a forbidden host call.

Run `node verify/effect.mjs --model independentResults --mutate` for 160 programs with two returned callbacks.
Vary closure and native reference types independently and use individual dependencies, named rows or a fixed bound on either side.
Check the types of both producers and the host trace for invoking just one case or discarding the result.
Removing the error dependency must allow a forbidden host call through `try/result`.

Run `node verify/effect.mjs --model optionalDelegation --mutate` for 320 programs returning the two callbacks beneath one or two standard options.
Check explicit returns and forwarding through consecutive `try/option` expressions.
The 1,120 executions cover both result cases and a missing value at each option layer.
Removing the input dependency from a wrapped result must expose a forbidden host call.

Run `node verify/effect.mjs --model delegatedResults --mutate` for 80 programs returning a callback with an input dependency in either result case.
Compare `(call f)` with a named row on closures and native references.
Match or discard the result directly and through a second producer using `try/result`.
Check the inferred rows, host paths and both runtime inputs.
Dropping the dependency after substitution must allow a forbidden host call.

Run `node verify/effect.mjs --model pairedProducers --mutate` for 192 programs with independent permissions on `Ok` and `Err`.
The [dX generator](result-producer.dx) selects a witness input for the arm that exceeds its own permission list.
Vary closure and native reference representations independently, then return branches directly, exit explicitly or propagate a fallback or mapped error.
Compare inline and aliased contracts, query the producer type and check separate reports for construction and use.
Replay both inputs with the result matched or discarded and count each host call.
Skipping the error case proof must let a callback invoke the success case’s import.

Run `node verify/effect.mjs --model optionalCaseProducers --mutate` for 360 programs with [optional callbacks in both result cases](result-producer.dx).
Vary the number of options on each arm independently of the options surrounding the result.
Match both cases or discard the result, then compare both flag values and the inline and aliased signatures.
Removing the inner options from the tag check must allow a forbidden call through a present outer option.

The [dX result storage models](result-storage.dx) generate a single `store.dx` library for any selection of the five models.
Its paired declarations give the success and failure callbacks different bounds.
Its forwarding declarations let `resultFields`, `resultWrites` and `resultPayloads` vary the signature while keeping the stored type fixed.
The [model tests](result-storage.test.dx) check both input values, alias order and the diagnostic slot for each kind of write.

Run `node verify/effect.mjs --model pairedStorage --mutate` for 80 writes of a closure or native reference to imported storage.
Compare construction, replacement, mutation through an alias and direct or indirect enum construction.
Exercise both inputs while invoking either callback, selecting just one case or discarding the result.
Check that setup still runs on discard and that removing the assignment proof permits a forbidden host call.

Run `node verify/effect.mjs --model optionalResultStorage --mutate` for the same 80 writes with two standard options around each result.
Compare immediate setup with invocation through two `Some` patterns.
Skipping the payload proof beneath the options must allow an error callback to invoke the success case’s import.

Run `node verify/effect.mjs --model optionalProducers --mutate` for 144 groups of three optional callback results.
Compare a written contract with an alias of the callback and an alias of the complete option.
Vary the callback representation, permissions, early return and which branch supplies a payload.
Match the result, forward it to a checked helper or discard it.
Check both input values against the expected number of calls for construction and invocation.
Skipping the result proof must allow a forbidden host call in the present branch.

Run `node verify/effect.mjs --model storageSetup --mutate` to compare the reported imports with 420 executions of 210 programs.
The [dX generator](pattern.dx) predicts 180 denials and 30 accepted programs.
Its [tests](pattern.test.dx) check that removing the root bound for replay leaves the callback's own contract intact.
Store direct, nested optional and result callbacks through construction, copying, assignment and direct or applied enum constructors.
Compare a discarded write with a later invocation under both input flags.
The setup import runs in a guard, match subject, condition, sequence, binding or selection.
The invocation import runs only when the callback is selected and used.
Removing the guard visit from `compiler/demand.dx` must admit a program that calls the forbidden setup import.

Run `node verify/effect.mjs --model resultFields --model resultWrites --model resultPayloads --mutate` for 312 pairs of programs storing a bounded callback inside a standard result.
Exercise imported fields, copies, writes through aliases and direct and applied constructors with both result cases.
Check reads through field access and patterns followed by `try/result`.
A discarded write must satisfy the same bound while requiring no host permission to construct a directly stored lambda.
Compare the Wasm bytes for inline and aliased forwarding signatures with the same nominal storage type.
Replay rejected writes with an unchecked storage declaration and confirm that removing each proof lets a forbidden import run.

The [dX storage models](storage.dx) generate the next five sets of programs in pairs.
Each pair declares the same callback inline and through a generic alias declared after its use.
Compare the Wasm bytes of accepted pairs and the diagnostics of rejected pairs.
Replay rejected pairs with the same unchecked inline declaration.
The [model tests](storage.test.dx) count denied callbacks separately from calls that actually execute.

Run `node verify/effect.mjs --model fieldBounds --mutate` for 144 pairs of immutable record programs.
Supply a closure or native reference at construction or replace it in a copy.
Read the field directly, destructure the record or discard it.
Check both host counters and the result after removing bounds from rejected programs.
Skipping the field proof must let a forbidden callback execute.

Run `node verify/effect.mjs --model optionalFields --mutate` for 288 pairs of fields containing an optional closure or native reference.
Vary the bound, target, presence modifier and whether the record is used.
Supply the field by name, by position or in a copy.
Check absent values against both host counters and require an executed counterexample when the field proof is removed.

Run `node verify/effect.mjs --model fieldWrites --mutate` for 168 pairs of assignments to bounded mutable fields.
Start with a local callback and write through the original record or a second reference.
Read the field directly, destructure it or discard the write result without invoking a callback.
Include clearing an optional field and assigning closures and native references.
Removing just the assignment check must expose a forbidden host call even with construction checks intact.

Run `node verify/effect.mjs --model payloadBounds --mutate` for 224 pairs of enum constructions.
Place a closure or native reference in either slot directly or inside one standard option.
Use `variant` or immediate `apply` and either match the result in a helper or discard it.
Check the case name and one-based position in each rejection.
The mutation skips the payload proof and must execute a forbidden callback through a match.

Run `node verify/effect.mjs --model constructorAliases --mutate` to check 96 pairs of constructor alias calls.
Vary the owner, callback representation, option wrapper, call syntax and whether the program uses the result.
The generic case first specializes at a different type.
Check the alias name and the forbidden import in each rejection.
The mutation drops the proof at the alias call while retaining the earlier call and must execute the disallowed callback.

Run `node verify/effect.mjs --model returns --mutate` for 48 programs that invoke returned callbacks directly or pass them to another helper.
Each program supplies two independently chosen callbacks to the same function.
The checker follows generic identities, aliases, chained calls and immutable field reads.
A forwarding lambda reports the captured callback at invocation and leaves construction host-independent.
A direct return passes the callback to its consumer even when a later expression names a different function.

A final program exports both a producer and a consumer.
Returning the import as a closure requires no host call and the consumer reports a dependency on its argument.
Check that passing the closure inside dX and passing it back through the host each reach the same import exactly once.

The [dX list callback models](list-callback.dx) use an array of captured arguments to predict which stored callbacks run.
The nine models check 703 generated programs over 916 executions.
Their [tests](list-callback.test.dx) distinguish possible calls in the diagnostic path from the exact arguments passed to the host on each input.

Run `node verify/effect.mjs --model delayedPayloads --mutate` for 176 programs returning lists or pairs of closures.
Compare direct constructors with `list/prepend` and a helper that swaps two arguments and copies one through an immutable binding.
Compare the setup call with the ordered inputs observed when the caller discards the result, invokes either slot or calls the same head twice.

Run `node verify/effect.mjs --model listTails --mutate` for 68 programs reading callbacks through `list/head` and `list/tail`.
The longer lists select the first, middle or last callback after merging two calls to the same factory.
Execute both branches to distinguish equal-depth lists that differ in the selected callback.
Check both invocation orders, repeated calls and the exact sequence of host inputs.

Run `node verify/effect.mjs --model listSlices --mutate` for 142 programs using `list/take` and `list/drop`.
Compare each callback and the position just past the end with a slice of the original sequence.
Exercise negative, zero, positive and oversized counts, including the largest signed 32-bit integer.
For dynamic counts compare the exact host inputs across five executions of each program, including setup before an empty slice.
The mutation changes a strict comparison at the boundary and must allow a forbidden host call to execute.

Run `node verify/effect.mjs --model listConcat --mutate` for 78 selections from nested lists.
Compare `list/concat`, an append chain and a fold with reordered arguments against the original groups in order.
Include empty groups, repeated references to the same group and reads just past the end.
The mutation ignores the lambda’s argument order and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model listReverse --mutate` for 72 selections from reversed lists.
Compare the standard helper and folds with named and inline steps against an independent index into the original sequence.
Keep the inline case explicit so the mutation that drops callback targets still exercises it when the library uses a direct loop.
Read every position and one past the end, checking the returned value and the exact arguments sent to the host.

Run `node verify/effect.mjs --model listFolds --mutate` for 48 traversals over lists of callbacks.
Compare named, inline and locally bound steps, a step that ignores the callback, an inline visitor and a transform captured by a fold.
Accumulate mapped single-digit values in base ten to detect reordering.
Check empty and mixed lists against both the result and the sequence of host arguments.

Run `node verify/effect.mjs --model listFilter --mutate` for 87 programs that select callbacks after filtering.
Compare named and inline predicates against the original sequence or an empty list.
Track calls during construction, calls inside the predicate and invocation of the surviving callback separately.
Check agreeing alternatives, conflicting alternatives and an early return that bypasses a final literal.
The mutation treats a true predicate as false and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model listPredicates --mutate` for 24 programs using `list/any`, `list/all` and `list/filter`.
Run each at three thresholds to compare short circuits with full traversal.
Check the static permission against all possible calls and each execution against its own host inputs.

Run `node verify/effect.mjs --model listSearch --mutate` for 32 searches and 128 executions.
Select by position to exercise each possible result without calling the element inside the predicate.
Select by threshold to check the host calls made during search and optionally call the selected element again.

The [dX iterator models](iterator-pull.dx) predict each pull with two independent cursors.
Their [tests](iterator-pull.test.dx) check exhaustion, shadowed callback bindings and ties between a read during setup and a read during consumption.

Run `node verify/effect.mjs --model lazyPulls --mutate` for 80 programs with two independent iterators.
Each program passes named or inline transforms to `iter/map` and optionally calls the host during setup.
The model discards both iterators, pulls one, interleaves them or pulls both past exhaustion.
It checks the path to the import and the ordered arguments received by the host.
Each observed value and exhausted pull contributes a digit to the result.
Replacing the stored closure with an already checked target must expose a forbidden host call in Wasm.

Run `node verify/effect.mjs --model savedPulls --mutate` for 160 programs that bind a transform before passing it to a lazy iterator.
A second binding shadows the captured input before the iterator is created.
Exercise an unused copy, a shared callback, a recursive step and two wrappers that reorder the arguments.
Check the ordered host inputs during setup and consumption as well as the path reported for each bound.
Discarding the saved environment in a factory summary must let a rejected program reach the host.

Run `node verify/effect.mjs --model nestedPulls --mutate` for 240 programs using `iter/scan` and `iter/zip-with`.
Each program creates two streams and passes named, inline or locally saved steps through another closure.
Check both the factory and its caller because setup and consumption can reach the same import.
The Wasm host records both inputs and returns their sum plus one.
Compare the ordered input pairs and each pull result, including exhaustion and independent accumulator state.
Removing only the nested capture from a factory summary must expose a forbidden host call.

Run `node verify/effect.mjs --model callbackExits --mutate` for 192 callback producers with an unconditional exit.
Vary the position of a host call before and after the exit in a `do` or binding sequence.
Use both values of the flag to check which callback runs after nested returns, bindings and branch choices.
Replacing the exit with the unreachable suffix must expose a host call on the selected input.

Run `node verify/effect.mjs --model factories --mutate` for 48 programs that call a record factory twice with independently chosen callbacks.
The factory stores the callback directly or through an alias, captures it in a lambda, invokes it during initialization or returns early.
The consumer reads the field directly or through a named helper.
The model checks the reported path and bound, then executes each unbounded module to verify the result and number of host calls.
A guard returning a record exposes its callback to the consumer.
An exit inside an arithmetic operand remains unresolved even when a particular execution only invokes a local function.

Run `node verify/effect.mjs --model recordExits --mutate` for 180 programs that return a record from either branch.
Store an argument directly or through a forwarding lambda and compare both flag values.
The root invokes the callback, passes the record to a helper or discards it.
Replacing an early return with the continuation must expose a forbidden call on the selected input.

Run `node verify/effect.mjs --model wrappers --mutate` for 72 more programs where the outer factory calls an inner factory.
Vary which factory captures a callback, invokes it eagerly or returns early.
Compare both calls with the executed Wasm even when their arguments have the same types.

The conditional callback model checks 324 programs.
A helper takes two callbacks by label in reverse order and invokes neither, either or both.
Each callback chooses between two branches using the same flag.
Each branch can name either of two local functions or the host import.
The reference evaluates both flag values and rejects the program if either reaches the import in an invoked slot.

Another 108 programs choose a callback with a guarded enum match.
Each of three arms selects either local function or the host import.
The guard may call the host independently of whether the helper invokes the callback.
The model tries three inputs to cover a successful guard, its fallback and a separate case.
It records an input that reaches the host for replay with a faulty checker.

A separate comparison covers 112 programs with derived equality, hashing and ordering.
A record or a populated enum case contains one key with three explicit methods.
Each of the eight possible subsets of those methods can call the host.
Each root uses one of the seven nonempty subsets of operations.
The expected result is rejection exactly when the two subsets intersect.
Each operation reaches the key because the test uses a single field and compares the value with itself.

Run `node verify/effect.mjs --model allowances --model delegation --mutate` for 208 [dX grant checks](grant.dx).
The `allowances` model checks 64 programs with three host functions.
The same helper first runs through the checker with exactly the imports it uses and then with all three allowed.
The final caller independently chooses one of the eight possible bounds.
For each of the eight subsets of calls, the checker must accept exactly when the final bound contains every used import.
Each of the 37 rejections must name a missing import and the complete path through the helper.
Ten programs have several equally short paths, including one with all three imports denied.

Run `node verify/effect.mjs --model namedRows --mutate` to compare 36 pairs of explicit and inferred host rows.
Two callback positions share a row name and receive arguments in reverse label order.
Each pair must agree on the displayed type, caller permissions, Wasm bytes, result and host calls.
The mutation checks that an abstract callback permission cannot authorize an unrelated concrete host call.

Run `node verify/effect.mjs --model caseCalls --mutate` to compare direct case permissions with named rows across 672 programs.
The same choices flow through a bare result, an optional result argument and a defaulted parameter with two option layers.
The model compares emitted Wasm for equivalent contracts and checks host calls for both immediate and delayed invocations.
It alternates direct and named case permissions, starting with the two nested options that exercise the mutation.

Run `node verify/effect.mjs --model distinctRows --mutate` for 56 programs with independently named result callbacks.
Vary the selected case, closure or native reference, grant order and caller bound.
Check that each declaration and call site report the same case even when both callbacks are permitted.
Replay both inputs after correcting invalid grants and compare the two host counters with the selected branch.
Granting the opposite case must expose an executable forbidden call.

Run `node verify/effect.mjs --model returnedCases --mutate` for the corresponding 56 returned callback contracts.
A contract that grants both cases retains both in the displayed return type even if the body invokes only one.
Check an invalid grant with an unrestricted caller, then check the caller against a valid grant.
An invalid returned contract identifies the returned callback before giving the path to the indirect call.
A valid contract can instead fail at the caller when it invokes the returned callback.
Dropping a selected case during substitution must allow an executable forbidden import.

Run `node verify/effect.mjs --model pairedRows --mutate` for 288 pairs of shared names and whole-parameter permissions.
Only the shared name should collapse the two input rows in type queries.
Require separate callback cases in the immediate helper’s effect report for both spellings.
For delayed calls the report stays empty until the caller invokes the returned closure.
Check closures and native references in both cases of a result input.
Compare type queries, host bounds and Wasm bytes for immediate and delayed invocation.
In 32 programs both imports are forbidden and their paths are equally short.
Accept either complete path through the immediate helper or directly from the root when the callback is delayed.
Run both outcomes and verify that dropping the success callback from the returned bound permits a forbidden host call.

Run `node verify/effect.mjs --model namedResultRows --mutate` for 192 pairs of shared and individual permissions.
A required result and a direct callback contribute to an immediate call or a returned closure.
Vary which payload carries the callback, the supplied case, the two actual callbacks and the caller’s permitted imports.
Check the inferred positions, emitted bytes, return value and host calls.
Dropping the result parameter’s callback from a returned bound must allow a forbidden import to execute.

The `delegation` model checks 144 programs.
A helper declares two callback effects and invokes neither, either or both parameters.
Its caller supplies the arguments in reverse label order and chooses each from a local function and two host imports.
Each of the four possible import bounds is checked against the imports reached through the invoked slots.
Of the 42 rejected programs, two have equally short paths to distinct denied imports.
Four others call the same denied import twice and retain both calls in slot order with one diagnostic path.

Another 36 programs construct a record through a generic wrapper’s derived default.
Each of two enum fields is required, optional or initialized with a written case.
For each pair of choices the model checks all four subsets of default methods that can call the host.
A host call is reachable only through a required field without a written case.

Run `node verify/effect.mjs --mutate` to repeat each comparison with its own deliberate bug in a temporary copy of the compiler.
When running command checks too, pass `--mutate` to `tests/commands.sh` so the `effect-model` group uses the selected compiler and runs its ordinary cases once.
The [bootstrap](../tests/bootstrap.mjs) accepts the same option with `--native` or `--commands-only`.
Even without `--mutate`, the verifier checks that each mutation identifies exactly one location in the checker.
A focused run reports all missing and ambiguous sites together before compiling any test programs.
One reporting mutation drops reachable imports while leaving enforcement intact.
The verifier requires a falsely empty report for a graph that reaches `read`.

Each model also tests enforcement by making a specific change to the checker.
The first ignores callback bindings when revisiting a helper.
A second ignores the helper’s concrete type arguments.
A third treats all derived methods of the same concrete type as interchangeable.
A fourth drops the false branch when combining callback targets.
A fifth omits the result of the guarded match arm.
A sixth shares successful checks across distinct bounds of equal size.
A seventh reuses the proof for an abstract callback parameter when the caller supplies a concrete target.
An eighth hides record fields from the checker while leaving the emitted default intact.
A ninth compares callback targets without checking their parameter slots.
It can skip a second visit to the first helper when the same two callbacks arrive in opposite slots.
The replay reaches `read` on that second visit.
A tenth treats every present callback as absent, so the replay can invoke an import through a supplied optional argument.
An eleventh ignores the field index when selecting a callback from a record.
The faulty checker accepts a local callback as evidence for a different field that invokes the host.
A twelfth ignores field identity when comparing visits.
The resulting executable reaches the forbidden import after a recursive swap.
A thirteenth trusts the last record constructor despite an early return.
The replay takes the early exit and invokes the import instead of the final local callback.
A fourteenth caches a factory result by type alone.
The replay invokes the host through a record that the checker confused with a local one.
A fifteenth treats all nested record summaries as equal and misses a host call after a swap.
A sixteenth trusts a mutable field’s initializer even after an alias replaces it with a host callback.
A seventeenth ignores the enum case when comparing visits.
The same payload now selects a different callback and the replay reaches the forbidden import.
An eighteenth selects the other field when matching a record pattern inside an enum payload.
The checker then trusts a local function while the actual pattern binds the host import.
A nineteenth keeps only the first alternative’s targets.
The replay selects the second case and invokes the omitted host callback.
A twentieth keeps only the first branch’s targets when combining an immutable field.
The replay selects the branch that invokes the missing import.
A twenty-first keeps only the first arm of a guarded match.
The replay fails the guard and reaches the omitted import in the fallback.
A twenty-second discards enum cases introduced by the second branch.
The replay selects a discarded case that invokes the host.
A twenty-third keeps only the first record when merging alternative bindings.
The replay selects the second record and calls its host import.
A twenty-fourth reuses a complete argument’s proof for a partially known argument.
The replay supplies the unknown alternative and reaches the host on the second call.
A twenty-fifth compares record arguments by field identity alone.
The replay reuses a helper's proof for abstract fields even when the caller supplies a host import in the selected field.
A twenty-sixth ignores parent field identity when comparing child records.
The replay swaps the children and reaches the host through the same leaf on the second visit.
A twenty-seventh assumes that every returned callback has already been checked as a lambda.
The replay calls a host import returned by a generic identity function.
A twenty-eighth skips the argument proof for host-independent callback parameters.
The replay passes a host import by label and invokes it inside the helper.
A twenty-ninth checks only slot zero of each call.
The replay invokes a host import through an alias that restricts the second slot.

A helper that calls its callback and then recurses with `read` looks safe on its first visit with the local callback.
The verifier compiles the accepted counterexample with the mutated compiler and runs the Wasm with host stubs that throw a unique exception on the first disallowed call.
The replay must observe that exception.

This checks the real standalone checker over the finite language above.
It does not establish soundness for arbitrary dX programs, larger call graphs or dynamic dispatch.

## List constructor laws

Run `./dx run verify/list-law.dx < std/list.dx` from the repository root.
The [symbolic checker](list-law.dx) uses the public dX reader to parse [std/list.dx](../std/list.dx).
It assumes the supplied module has already passed type checking against the standard library.
It requires the direct `std/option` import and the declaration `(enum (T Item) (Empty) (Link Item (T Item)))`.
It checks for a single public definition of each function at the following types before reducing that body.

| Function | Parameters | Result |
| --- | --- | --- |
| `prepend` | `Item` and `(T Item)` | `(T Item)` |
| `head` | `(T Item)` | `(option/T Item)` |
| `tail` | `(T Item)` | `(T Item)` |

The checker recognizes these types with the parameter spelled `Item`.
Value parameters and local bindings can be renamed.
It binds one free term to an arbitrary well-typed item and a distinct free term to an arbitrary finite list of that item type.
It reduces the actual body of `prepend`, then passes the resulting term to the bodies of `head` and `tail`.

| Expression | Reduced value |
| --- | --- |
| `(list/head (list/prepend item items))` | `Some item` |
| `(list/tail (list/prepend item items))` | The original `items` |

The proof assumes successful allocation, ordinary immutable enum construction with ordered fields and first-match selection with lexical bindings.
It substitutes symbols, constructs tagged values and selects matching arms.
It cannot inspect a free input.
Because the reductions need only the newly constructed outer node, the same steps apply to every item and list length.
An unsupported expression on the reduction path fails the check.

Run `tests/commands.sh --compiler lib/dx.wasm list-law` to exercise the [mutation checks](../tests/commands/list-law.sh).
They make `head` return `None`, make `tail` return the newly constructed list and replace the original tail with a call to `empty`.
The first two mutations must fail their respective laws and the third must fail because the reducer cannot evaluate arbitrary calls.
A fourth mutation restricts `tail` to lists of lists.
Its unchanged body still projects the second field, but the function no longer works for arbitrary element types.
The harness type-checks every mutation before asking the checker to reject it.
Run `./dx test verify/list-law.test.dx` for renamed bindings, a restricted signature and competing declarations.

The executable check runs the compiled functions at i32 boundaries and on WasmGC records with identical field values and distinct identities.
It observes both the selected record and the original tail by identity for empty and nonempty tails.
These cases exercise the compiler and runtime separately from the source-level reduction.
Run `tests/run-wasm.sh` for the executable checks.
[Runtime cases](../tests/runtime.mjs)

## Option laws

Run `./dx check std/option.dx` and then `./dx run verify/option-law.dx < std/option.dx`.
The [checker](option-law.dx) reads the actual [option definitions](../std/option.dx) and requires exactly the cases `None` and `Some Item`.
It checks each public generic signature before reducing its body.
The six operations in the table take `(T Item)` as their first argument.
The functions `map` and `and-then` quantify an independent result type `U`.

| Function | Second parameter | Result type | On `None` | On `Some x` |
| --- | --- | --- | --- | --- |
| `value-or` | `(fallback Item)` | `Item` | `fallback` | `x` |
| `value-or-else` | `(fallback (-> Item))` | `Item` | `(fallback)` | `x` |
| `or-else` | `(fallback (-> (T Item)))` | `(T Item)` | `(fallback)` | Original option |
| `map` | `(transform (-> Item U))` | `(T U)` | `None` | `Some (transform x)` |
| `and-then` | `(next (-> Item (T U)))` | `(T U)` | `None` | `(next x)` |
| `filter` | `(keep (-> Item bool/T))` | `(T Item)` | `None` | Original option if `(keep x)`, otherwise `None` |

Each callback runs exactly where shown, at most once.
The item, ready fallback and callback results stay opaque except for the two possible predicate results, which the checker explores separately.
A rejected guard continues with the next arm and retains the call already made.
The checker distinguishes an original option from a fresh `Some` carrying the same item.
It checks absence by tag alone.

The checker also requires a direct `std/result` import and the unary signature of `of-result` with independent types `Item` and `E`.
Assuming the [result representation](#result-laws), `Ok x` becomes `Some x` and `Err e` becomes `None`.
The conversion preserves a successful payload even when that payload is itself an absent option.

The proof assumes a well-typed module, ordinary immutable enum construction, successful allocation, lexical bindings, first-match selection and left-to-right evaluation.
It covers calls that return normally.
The input and pattern bindings can be renamed.
The checker fixes the second parameter names because a special form such as `(trap)` can take precedence over a local call.
It rejects unsupported expressions on the evaluated path, including discarded expressions.

Run `./dx test verify/option-law.test.dx` for [generated examples and checker tests](option-law.test.dx).
The compiled examples check object identity and count calls after each operation independently of the source reduction.
Run `tests/commands.sh --compiler lib/dx.wasm list-law` for the [type-checked mutations](../tests/commands/list-law.sh) of all three modules.
The option mutations change defaults, call counts, object identity, guard behavior and callback results.
They also drop the payload of an `Ok` value or add an ignored parameter to `of-result`.
One renames a supplier to `trap` and another restricts `and-then` to callbacks returning the original element type while preserving its body.

## Result laws

Run `./dx check std/result.dx` and then `./dx run verify/result-law.dx < std/result.dx`.
The [result checker](result-law.dx) requires the two constructors `Ok Item` and `Err E` and checks the public signatures of eight [operations](../std/result.dx).
The [shared reducer](variant-law.dx) checks the selected match arm, callback argument, number of calls and returned value.
The success type `Item`, error type `E` and new types `U` and `F` remain independent.

| Function | Second parameter | On `Ok x` | On `Err e` |
| --- | --- | --- | --- |
| `is-ok` | None | `true` | `false` |
| `value-or` | `(fallback Item)` | `x` | `fallback` |
| `value-or-else` | `(fallback (-> E Item))` | `x` | `(fallback e)` |
| `map` | `(transform (-> Item U))` | `Ok (transform x)` | `Err e` |
| `map-error` | `(transform (-> E F))` | `Ok x` | `Err (transform e)` |
| `and-then` | `(next (-> Item (T U E)))` | `(next x)` | `Err e` |
| `or-else` | `(recover (-> E (T Item F)))` | `Ok x` | `(recover e)` |

The eighth operation, `of-option`, takes an `(option/T Item)` and an error of type `E`.
The checker requires a direct `std/option` import and assumes the [option representation](#option-laws).
It reduces `Some x` to `Ok x` and `None` to `Err` with the original error.
Together the conversions preserve the tag and payload of any option on a round trip.
An error converted to an option loses its payload.

Each callback runs exactly once where shown and otherwise stays unused.
The reducer treats the payload and callback reply as opaque.
In particular, `and-then` and `or-else` must return the callback's own result whenever they invoke it.
These source laws assume a type-checked module, normal callback returns, successful allocation, lexical binding, immutable constructors and first-match evaluation.
They make no claim about emitted Wasm.

Run `./dx test verify/result-law.test.dx` for [compiled examples](result-law.test.dx) covering reference identity, both callback reply tags and call counts.
Run `tests/commands.sh --compiler lib/dx.wasm list-law` to check the source laws and reject well-typed mutations.
Each [unsaved revision](check-source.dx) keeps its standard module identity so that `try/result` in `std/result` recognizes the enclosing type.

## Integer widening proof

Run both optional proofs from the repository root with the standalone dX toolchain, Node, wasm-tools and a Python virtual environment.
Set `DX_COMPILER` to an absolute path to reuse an already verified command across both runs.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  python3 -m venv "$work/proof"
  python="$work/proof/bin/python"
  "$python" -m pip install z3-solver==4.15.4.0
  "$python" -B verify/widening.py
  "$python" -B verify/wide.py
)
```

The checker compiles six unary functions with `dx build --module` and decodes each binary directly.
Each function is exported as `check`.

| Fixture | Property for every input |
|---|---|
| Signed and unsigned widening | The low 32 bits equal the i32 input. Signed widening copies bit 31 into every high bit. Unsigned widening clears the high word. |
| Widen then wrap | Both round trips recover the original i32. |
| Wrap then widen | For every i64 input, the result depends only on its low word, interpreted with the chosen signedness. |

The decoder checks the module header, function signature, export and body.
Its instruction model supports `local.get 0`, `i64.extend_i32_s`, `i64.extend_i32_u`, `i32.wrap_i64` and `end`.
It accepts one straight-line function with no declared locals or imports and skips custom sections.
An unsupported module shape or opcode fails the check.

All six queries asking whether the decoded body differed from the property returned `unsat`.
As a negative control, the checker changes the signed extension opcode to unsigned in a copy of the signed fixture.
Z3 returned input −1.
Replaying that input in Node returned −1 from the original module and 4,294,967,295 from the mutated one.

The proof covers the emitted fixture bodies across their entire input domains.
It assumes the decoder, the bit-vector interpretation of the supported Wasm instructions and Z3 are correct.
Runtime replay provides a separate check of the concrete counterexample.

## Two-word addition and subtraction proof

The checker compiles two public Wasm wrappers around the actual [wide library](../std/wide.dx).
It validates each binary with wasm-tools and checks the argument order, pair constructor and tail call in the disassembly.
It then symbolically executes the pair field reads, arithmetic and carry or borrow calculation.
Unsupported instructions or changes to the expected wrapper fail the check.

With Binaryen's `wasm-opt` on the search path, add `--optimized` to the `verify/wide.py` invocation above to repeat the proof after `-O3` inlining.
The optional run was checked with Binaryen 125 and 132.

Z3 checks whether the two returned words, concatenated high then low, can differ from addition or subtraction modulo 2¹²⁸.
Both queries return `unsat`.
Replacing each export’s unsigned comparison with a signed one gives a satisfiable query.
For each proof the checker replays the witness against that binary and its mutated copy in Node and compares both result words with the model.

## Nominal record identity

Two entry-local records with one i32 field provide the structural baseline.

The [identity encoder](../compiler/identity.dx) joins the UTF-8 package path and type name with byte 0xff, which cannot occur in either encoded component.
For separately linkable types each byte maps to four parameter types using two bits per parameter.
Consecutive chunks of up to 32 bytes form sibling function types in the record’s recursion group.
This preserves every input byte and bounds each marker signature at 128 parameters.
It adds no instance field.

A command with a private type space can give each distinct chunk a local number in order of first use.
The [binary writer](../compiler/binary.dx) keeps the same group boundaries and emits an `f64` prefix followed by the positive number in base four, least significant digit first.
The prefix separates the signature from callback and scalar array markers.
[Binary tests](../compiler/binary.test.dx) check repeated chunks, all byte values and the conditions for using the full encoding.
Run `tests/commands.sh --compiler FILE.wasm command-references` to exchange values with a separately compiled module and check that a discarded import leaves the command unchanged.

In the probe, separately compiled copies of `app/a`’s `Point` link under both import orders.
`app/b`’s `Point` has the same fields and fails the import type check.
The tests also distinguish different component boundaries, different Unicode spellings and long names differing only in the final chunk.
The matching group accepts values after Binaryen `-O3`.
The one-record producer module grows by 49 bytes for `app/a` and `Point`.
A host declaring just the structural layout fails to match the marked group.
Mutually recursive records share a group with a delimiter per source node.
The test reverses their declaration order in a second compilation and checks typed linking, nullable reference tests and trapping casts.
Anonymous entry-local declarations still need a cross-module identity design.


## Scalar array identity

The check compiles producers and consumers independently for seven scalar element types.
It exercises all 49 typed links and casts, mutates arrays through narrowed bindings and checks how Binaryen optimization affects boolean, integer and unit arrays.
On the three i32-storage fixtures, the type section occupies 29 bytes for integers, 34 for booleans and 35 for unit.
The binaries occupy 121, 126 and 127 bytes respectively.
The extra types add no storage to array instances.


## Arrays of package types and enum identity

The [record verifier](nominal-records.mjs) compares eight independently compiled array types across two packages.
It varies the nullability of the record or inner-array element, checks imports in both parameter and result positions and tests mutation through the narrowed reference.
Each linking fixture returns an empty array, so type recognition depends only on the Wasm type.

Run `node verify/nominal-enums.mjs` for a recursive enum and record emitted in opposite declaration orders.
It checks payload, recursive and empty cases, array and record patterns, typed linking and nullable reference tests.
An optimized producer must pass the same checks.


The enum verifier also checks the typed factory that previously let an integer `Some(42)` reach a consumer as a boolean.
It checks `None` and two phantom parameters in both orders.
For a scalar application the compiler appends byte 0xff and one byte per type argument to the package/name identity.
In order, codes 0 through 6 denote i32, i64, f32, f64, v128, bool and unit.
The two-case `app/term` fixture’s type section grows from 30 bytes for an entry-local enum to 85 bytes for a package enum.
A single phantom scalar parameter takes it to 93 bytes.


Run `node verify/generic-records.mjs` to check package records with scalar type arguments.
Pass `--compiler FILE.wasm` to use the standalone compiler.
It exercises reordered and phantom arguments and checks the caller observes mutation of the original record.
The pair fixture links a one-object import and a two-result import, rejects swapped providers and checks ordinary calls, typed references, indirect calls, tail calls and re-exports.
It uses an i64 above the exact JavaScript Number range so a width or field-order error is observable.


The generic record verifier checks every pair of phantom reference and callable arguments through two independent compilations using different import aliases.
Nullable and array layers have separate prefix bytes.
A named type argument encodes its kind, UTF-8 package path, declared name and ordered arguments.
Byte 0xff separates the name components and byte 0xfe closes the nested argument list.
In the `Tag` fixture, with the same recursive record declaration loaded in both modules, the type section occupies 124 bytes for an i32 argument and 176 bytes for a nullable `app/a` record argument.


Callable arguments start with a distinct byte for a closure (36), native function (37) or continuation (38).
The ordered constituent types include the final result and end with 0xfe.
Native result vectors start with 39 and end with 0xfe even when empty.
The fixture distinguishes nested signatures with different arities, calls a boxed callback across modules and runs the continuation comparison in Wasmtime with stack switching enabled.


## Native callbacks and closures

Run `node verify/native-callbacks.mjs` to compare boolean, unit and integer positions across independent dX compilations.
It checks inferred references, direct function exports, typed factory and table imports and captured closure state.
The default matrix runs against original and optimized providers.
Pass `--compiler FILE.wasm` to check standalone output directly.
For one exported identity function, the i32 module uses 6 type-section bytes and the boolean module uses 13.
The verifier reports total sizes separately because names and other sections vary by compiler.
The casts exercise erased references, null, recovery of the original exported function and a trap on a different signature.
Separate invocations cover i64, f32, f64 and v128 results.
The pattern cases cover nullable and non-null subjects, guarded and shared arms and direct invocation of a narrowed enum field.
A 129-parameter case crosses a marker chunk boundary.
A Wasmtime preload test resumes a matching callback as a continuation and rejects the mismatched factory at instantiation.

## Paired indicators

The [optional Python check](indicator.py) compiles the [technical analysis package](../pkg/technical-analysis) and invokes its exported Wasm functions through Wasmtime.
It compares each lane separately with TA-Lib using the default initialization settings.
The pinned reference version returns 50 for a flat RSI window.
Older versions can differ on this case.

Run from the repository root with Python 3.14 and the self-hosted compiler.
The temporary environment keeps the comparison libraries outside the project.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  python3 -m venv "$work/env"
  "$work/env/bin/python" -m pip install --only-binary=:all: numpy==2.5.5 TA-Lib==0.8.4 wasmtime==51.0.0
  "$work/env/bin/python" verify/indicator.py --timings
)
```

The script checks output counts, invalid requests, unchanged suffixes, memory growth and 2,249,518 individual values.
It covers trends, flat histories, isolated moves, step changes, alternating series and seeded random walks.
It allows absolute error of 1e-12 plus 5e-14 times the magnitude of the reference value.
The [ordinary dX tests](../pkg/technical-analysis/indicator.test.dx) require no Python dependencies.
