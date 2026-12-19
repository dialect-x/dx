# dX language specification

## Current bootstrap

dX is a statically typed language that compiles S-expressions to WasmGC.
The [self-hosted compiler](#self-hosting) in `compiler/` builds a standalone command and an [in-memory compiler](README.md#compile-dx-in-memory).
The [bootstrap checks](tests/bootstrap.mjs) rebuild both from the same sources and compare the resulting Wasm bytes.

On a [fresh checkout](README.md#quick-start) without `lib/dx.wasm`, run `node tools/seed.mjs` from the repository root.
With a trusted seed in place, leave `DX_COMPILER` unset so `./dx` rebuilds changed compiler sources.
Use `./dx test --filter TEXT FILE` for a focused test and `./dx test` for discovery.
The [test runner](.claude/skills/dx/references/commands/tests.md) can report the values of the first failed comparison in a final `and`.
Run unsaved tests with `./dx test -` or give them a library path with `./dx test --workspace . --stdin-file FILE.test.dx`.

The [type system](.claude/skills/dx/references/types.md) supports generic functions, traits, typed callbacks and pattern matching.
The [effect checker](#typed-effects) follows host calls through known callbacks and checks explicit bounds.
General row unification and quantification remain planned.
[Host grants](.claude/skills/dx/references/commands/grants.md) control access at runtime.

The [standard library](.claude/skills/dx/references/standard-library.md) lives in `std/` and the [example applications](app/README.md) exercise it in scripts, services and embedded extensions.
Use [structural editing](.claude/skills/dx/references/commands/select.md) to query and patch source or [Wasm recovery](.claude/skills/dx/references/commands/wasm.md) to inspect a compiled module.
Use the [documentation index](docs/index.md) to find a guide and the [glossary](docs/glossary.md) to locate an implementation by term.
The [bootstrap details](#bootstrap-details), [implementation notes](#implementation-notes) and [milestones](#milestones) describe coverage and remaining work.

The [pinned seed](tools/seed.mjs) is [dX v0.2.0](https://github.com/dialect-x/dx/releases/tag/v0.2.0).
The public compiler rebuilds itself byte for byte at `709e789b`.
The [release run](https://github.com/dialect-x/dx/actions/runs/50065282510) checked every standard module, native commands, the Wasm runtime and installation on Linux and Apple Silicon macOS.
The [external project checks](tests/release.sh) run an extensionless script through the installed launcher, including a spaced argument and a literal `--help`.
Keep the [milestone workflow](.github/workflows/compiler-release.yml) as the gate for a tagged release.

## Next small milestone

Split the bootstrap details and implementation notes into topical pages.
Keep the current bootstrap, language goals and next steps easy to find in this specification.

## Bootstrap details

The [verification guide](verify/README.md) groups compiler checks by task.
Its [model index](verify/models.md) links each selector to the command, assumptions and expected result.

The [array](std/array.dx) and [vector](std/vector.dx) search loops take the predicate last so the emitter can call a known predicate directly.
A loop shared by different predicates still uses the callback supplied by each caller.

The [dX link checker](pkg/README.md#checking-markdown-links) resolves local Markdown links, heading fragments and source lines.
Run `tools/check-docs.sh --links` in a complete checkout or pass specific pages for a focused check.

The [dX model table](verify/model.dx) selects effect generators and declares expected diagnostics, support files and compiler edits.
The [verifier](verify/effect.mjs) checks every registered edit even when a focused run loads a single generator.

The [Wasm reader](std/wasm.dx) recovers growable vectors of private records in modules with scalar interfaces.
[Recovery tests](tests/gc-recovery.mjs) decode a directory page and check its cookie, incomplete record and malformed name length.

The [function checker](compiler/function.dx) examines only the input types of an arrow when looking for callback helpers.
[Program tests](compiler/program.test.dx) distinguish callable results from optional callbacks and arrays of callbacks.
A later call must still satisfy its own effect bound.

The [documentation index](docs/index.md) links to short language and compiler guides.
The [glossary](docs/glossary.md) connects terms to examples and implementation files.
The [bootstrap checks](tests/bootstrap.mjs) discover guide examples in nested directories.

The [reader](std/reader.dx) scans the edited text directly when checking whether a group closes at its previous boundary.
[Reader tests](tests/reader.test.dx) compare fresh parses with edits where a token, comment or string crosses that boundary.

The [Wasm reader](std/wasm.dx) recovers arrays of private records such as the ranges returned by `wasm/code-bodies`.
[Recovery tests](tests/gc-recovery.mjs) check both code offsets and the error positions for short and oversized bodies.

The [emitter](compiler/emit.dx) calls a known named callback directly when a helper takes it as its last written argument.
The [closure checks](tests/closure.mjs) preserve fresh closure identity and exercise loops that replace the callback.
[Pipeline tests](compiler/pipeline.test.dx) cover nested arguments, reused adapters and late callers that require indirect calls.

The [effect checker](compiler/signature.dx) treats the four built-in recursive array types as data in callback rows.
The [recursive array model](verify/callback-helper.dx) compares 192 programs that mutate arrays, preserve cycles or return new immutable parents.

The [symbol index](compiler/symbol.dx) groups implementations by trait token offset and checks declaration identity before accepting a match.
It resolves bare receiver names in each program, including when a previous revision shares the implementation’s syntax.
[Symbol tests](compiler/symbol.test.dx) check ordering, matching offsets in different files and changes to the imported receiver.

The [Wasm reader](std/wasm.dx) searches section lists directly and propagates integer decoding errors at the read site.
[Recovery tests](tests/gc-recovery.mjs) rebuild a function index reader twice and check the offset of a truncated index.

The [effect verifier](verify/effect.mjs) sends adjacent queries about the same source together in an [internal batch session](compiler/lookup.dx).
The compiler checks one snapshot, preserves each individual reply and validates imports again on the next request.

The [effect checker](compiler/function.dx) follows the element type of a declared WasmGC array in a callback row.
The [declared array model](verify/callback-helper.dx) checks in-place updates, returned arrays of records and packed stores through a subtype.

The [revision planner](compiler/revision.dx) skips a second scan of shared reader forms after checking file paths, namespace owners and resolved imports.
A [revision test](compiler/revision.test.dx) renames a record field and checks the old shorthand inside a retained test body.

The [list](std/list.dx) and [array](std/array.dx) modules traverse list spines directly for reversal, concatenation and copying into arrays.
[Recovery tests](tests/gc-recovery.mjs) rebuild a program that combines these operations twice and check that the last group remains shared.

The [Wasm reader](std/wasm.dx) recovers private storage for growable sequences of byte arrays.
[Recovery tests](tests/gc-recovery.mjs) check the gzip output limit and verify that aliases observe a replacement while the old array stays independent.

The [effect checker](compiler/function.dx) accepts nullable data in helper signatures whose callback effects depend on an argument.
The [nullable data model](verify/callback-helper.dx) checks null and present values in 144 programs and compares type queries with host calls.

The [source loader](compiler/source.dx) resumes a [reader snapshot](std/reader.dx) after a complete group in an unchanged prefix.
A replacement group that still ends at the same offset can share a matching suffix.
The reader checks that boundary directly in the edited text and retries from the last complete group if a token crosses it.
The [reader tests](tests/reader.test.dx) check closing order, field shorthand and edits that cross a group boundary.
The [source tests](compiler/source.test.dx) check that reused syntax still receives fresh declaration identities after a file changes.

The [compiler](compiler/emit.dx) reuses an immutable local when a match reads its subject directly from that slot.
[Instruction tests](compiler/pipeline.test.dx) check the load and [runtime tests](tests/standalone/pattern.test.dx) capture a narrowed reference across a failed guard.

The [DEFLATE decoder](std/deflate.dx) builds its fixed Huffman table with two array fills.
[Boundary checks](tests/deflate.test.dx) exercise all four ranges of literal and length symbols and [recovery tests](tests/gc-recovery.mjs) round-trip the decoder and its output limit.

The [Wasm reader](std/wasm.dx) recovers private records whose writable fields hold mutable byte arrays.
[Tests](tests/gc-recovery.mjs) check that replacing a buffer preserves aliases to the old bytes.

All [effect models](verify/effects.md#select-models) generate programs and predictions in dX.
The [result failure models](verify/result-failure.dx) also select the [discarded callback](verify/result-failure.test.dx) that detects reuse across different error types.
The host uses the original predictions for every compiler mutation.

The [result models](verify/result-split.dx) also predict 4,048 executions through saved and forwarded callbacks.
Their [tests](verify/result-split.test.dx) distinguish reads in a factory from reads by its caller and track setup bypassed during propagation.

The [Wasm reader](std/wasm.dx) recovers writable references to records from earlier recursion groups in closed modules.
[Tests](tests/gc-recovery.mjs) replace decoder state through an alias and reject references exposed by other exports.

The [split result models](verify/result-split.dx) predict 6,720 executions of 2,496 programs that return a callback in either arm.
Their [tests](verify/result-split.test.dx) track independent callback rows, conditional setup and absent option layers.

The [compiler](compiler/emit.dx) emits a final unguarded wildcard or binding as the result of a match.
A false guard skips the rest of its arm.
[Instruction checks](compiler/pipeline.test.dx) and [runtime tests](tests/standalone/pattern.test.dx) cover jump tables, ordered arms, references and outer exits.

The [mapper models](verify/result-mapper.dx) check 776 programs that propagate, chain or map options and results.
Their [tests](verify/result-mapper.test.dx) cover skipped callbacks, eager setup and the inferred effects of replacing one callback with another.

The [command library](std/cli.dx) reads a UTF-8 [file snapshot](.claude/skills/dx/references/commands/streams.md) from one descriptor, returning decoded text and the original bytes for exact comparisons.
The [file tests](tests/scoped-file.mjs) vary the sizes of successive reads and check malformed sequences, changed bytes and I/O failures.

A pair of 64-bit loads checks all sixteen high bits in each full [ASCII block](std/cli.dx).
[Input checks](tests/stdin-lines.mjs) exercise both descriptors, every byte lane and all shorter suffixes.

The [list callback models](verify/list-callback.dx) track argument order when a list or pair stores a delayed callback.
[Tests](verify/list-callback.test.dx) cover discarded lists, repeated calls and reordered arguments.

The [Wasm reader](std/wasm.dx) recovers writable scalar fields in private records of closed modules.
[Alias checks](tests/gc-recovery.mjs) cover inherited fields and a UTF-16 decoder that holds a partial surrogate between reads.

The [callback models](verify/callback-combination.dx) predict 1,524 executions of 768 programs combining callbacks.
Their [tests](verify/callback-combination.test.dx) check which rows reach a returned function and which inputs reach the host.

The [error models](verify/error-exit.dx) check 132 programs that return callbacks on missing options.
Their [tests](verify/error-exit.test.dx) track eager calls, shadowed aliases and construction through early and tail raises.

The [factory models](verify/factory-payload.dx) check 768 programs returning callbacks in options and results.
Their [tests](verify/factory-payload.test.dx) distinguish construction from invocation and compare each declared option bound with its inferred counterpart.

The [Wasm reader](std/wasm.dx) recognizes the case count in private enums represented by a single immutable tag.
[Recovery tests](tests/gc-recovery.mjs) check nominal identities and reject any interface that could expose a count as a function.

An [in-memory compiler](README.md#compile-dx-in-memory) snapshot reports host access by function name or structural selector.
The [effect verifier](verify/effect.mjs) uses independent adapters for the reporting, specialization and collision checks while comparing row substitution in standalone commands.

The [iterator models](verify/iterator-pull.dx) predict the host calls of 480 programs with two independently consumed iterators.
Their [tests](verify/iterator-pull.test.dx) cover setup, interleaving, exhaustion and the order of arguments passed to saved callbacks.

The [dX pipeline models](verify/pipeline.dx) compare pipelines with nested calls in 624 programs over 1,312 executions.
Their [tests](verify/pipeline.test.dx) check discarded arguments, evaluation order in `apply` and distinct exits through `try/result` and `try/option`.

The [Wasm reader](std/wasm.dx) preserves private record identities with several compact markers in the same recursion group.
[Recovery tests](tests/gc-recovery.mjs) distinguish changes to the first and last markers and round-trip a LEB128 reader.

The [effect checker](compiler/demand.dx) distinguishes building a record or enum payload from calling its closure when `select` discards the value.
The [conditional models](verify/pattern.dx) check captured inputs and both setup prefixes across direct calls, bindings, records and enum payloads.

The [Wasm reader](std/wasm.dx) recovers private records with immutable fields that point to numeric arrays.
[Tests](tests/gc-recovery.mjs) cover writes to the underlying arrays and reject reference imports and exports even when only one function is selected.

The [list callback models](verify/list-callback.dx) predict the host arguments of 703 programs over 916 executions.
Their [tests](verify/list-callback.test.dx) cover repeated calls, short-circuiting predicates and setup before an empty slice.

The [REPL loader](compiler/lookup.dx) uses the same saved file contents as editor requests when checking standard library imports.
The [launcher tests](tests/launcher.mjs) edit a dependency without changing its length or timestamp and corrupt a UTF-8 character across a read boundary.

The [Wasm reader](std/wasm.dx) can recover a list link that refers to the earlier list root in its own recursion group.
[Tests](tests/gc-recovery.mjs) distinguish lists with identical item storage and preserve a shared tail.

The [file watcher](compiler/lookup.dx) compares each file with an [immutable copy](std/cli.dx) of its bytes, reading four 64-bit words at a time where possible.
The [file tests](tests/scoped-file.mjs) cover short reads across word boundaries, length changes and mutations of the original byte array.

The [Wasm reader](std/wasm.dx) checks cast branches using canonical indices for both the target and its declared source.
[Cross-module tests](tests/gc-recovery.mjs) pass records and arrays between original and rebuilt functions with duplicate parent declarations.

The [imported](verify/imported-bound.dx) and [wrapped](verify/wrapped-bound.dx) callback models generate 1,032 programs in dX.
They check inline and aliased bounds, omitted arguments and effect reports for helpers and their callers.

The [Wasm reader](std/wasm.dx) recovers private records containing strings in modules with scalar function boundaries.
[Recovery tests](tests/gc-recovery.mjs) cover equal layouts, distinct siblings and reference exports outside the selected functions.

The [effect checker](compiler/demand.dx) counts eager setup on both sides of `select` and skips the body of a closure that cannot be chosen.
[Editor tests](tests/check-session.mjs) still reject type and contract errors in that closure.

The [result storage verifier](verify/result-storage.dx) generates a shared library for 312 pairs of forwarding signatures and 160 programs with separate bounds on success and failure.
Its [tests](verify/result-storage.test.dx) count setup calls even when the program discards the result.

The [revision planner](compiler/revision.dx) builds only the incoming edges it visits to identify affected files.
The [tests](compiler/revision.test.dx) cover repeated imports, inline namespaces, cycles and a resolver redirect with unchanged source.

The [effect verifier](verify/effect.mjs) sends generated programs directly to the compiler for inspection and module emission.
The [batch tests](tests/build-session.mjs) cover virtual entries, disk builds and changed imports.

A command preserves eager `select` evaluation while [dropping the unused value](compiler/emit.dx) when the condition has a known result.
The [execution tests](tests/known-branch.mjs) cover traps, early returns, mutable globals and repeated closure calls.

The [effect checker](compiler/effect.dx) follows the callback selected by a known boolean, including through immutable records and enum payloads.
[Execution checks](verify/pattern.dx) distinguish invoking a selected callback from evaluating both operands of `select`.

The [storage verifier](verify/storage.dx) generates 920 pairs of inline and aliased callback contracts in dX.
Its [tests](verify/storage.test.dx) distinguish rejected storage from a host call that actually executes.

The [Wasm reader](std/wasm.dx) preserves unused compact identity markers at the end of structural record groups.
[Cross-module tests](tests/gc-recovery.mjs) distinguish identical record layouts and reject active callback slots.

The [storage setup generator](verify/pattern.dx) predicts host calls for 210 programs that store callbacks in fields and enum payloads.
The [tests](verify/pattern.test.dx) keep the callback contract when the verifier removes the root bound for replay.

The [effect checker](compiler/demand.dx) tracks direct calls in the selected arm of an `if` with a known test result.
The [condition model](verify/pattern.dx) compares 320 programs with early returns, setup and eager `select` values.

The [revision planner](compiler/revision.dx) can retain independent functions after the fields of a plain record change.
The [tests](compiler/revision.test.dx) reject an assignment when a field becomes immutable and compare a repaired packed layout with fresh emission.

The [checker](compiler/demand.dx) and [command optimizer](compiler/fold.dx) skip a loop body when the completed condition must be false.
The [command tests](tests/known-branch.mjs) preserve traps, returns and jumps to enclosing loops.
The [loop model](verify/pattern.dx) checks calls during the condition and the first iteration.

On Linux the [launcher tests](tests/bootstrap-worker.mjs) can share the caller's default Wasmtime cache across temporary home directories.
The [worker checks](tests/bootstrap-worker.test.mjs) exercise configuration overrides, cache isolation and cleanup.

The [task pattern generator](verify/task-pattern.dx) predicts callback choices, diagnostics and execution for 1,606 programs.
Its [tests](verify/task-pattern.test.dx) check both task orders and distinguish a discarded callback from a call during setup.

The [record checker](compiler/record.dx) and [Wasm reader](std/wasm.dx) preserve immutable packed array references in structural records.
The [link tests](tests/gc-recovery.mjs) exchange records with recovered modules and reject a different packed width.

The [effect checker](compiler/demand.dx) and [command optimizer](compiler/fold.dx) share the reachable operands of `and` and `or`.
The [operand model](verify/pattern.dx) compares effect reports and host calls in 320 guarded programs on both inputs.

The [launcher](tests/launcher.mjs) and [local compiler](tests/local-compiler.mjs) checks run independent operations in separate directories.
The [worker tests](tests/bootstrap-worker.test.mjs) check that a failed check reports its diagnostic after both copies are idle.

The [revision planner](compiler/revision.dx) rechecks the affected import graph when a type alias changes.
The [revision tests](compiler/revision.test.dx) change an alias in an import cycle, switch nominal types under a generic call and narrow a callback permission.

The [effect checker](compiler/effect.dx) recognizes match guards forced by a later `false` in `and` or `true` in `or`.
The [model](verify/pattern.dx) checks both inputs and the [command tests](tests/known-branch.mjs) verify traps and calls in the evaluated prefix.

The [effect checker](compiler/effect.dx) follows negated constants in guards and callback predicates.
The [command optimizer](compiler/fold.dx) keeps setup and earlier exits when it removes an unreachable arm.
A [guard model](verify/pattern.dx) compares 256 programs with their execution on both inputs.

The [dX pattern generator](verify/pattern.dx) predicts setup calls and early returns in 1,024 programs with match guards.
Its [tests](verify/pattern.test.dx) check host calls during setup, rejection and invocation separately.

The [emitter](compiler/emit.dx) combines predicates as it projects record, array and enum fields.
It evaluates every selected field in order and preserves the payload cast even when no predicate remains.
[ABI tests](tests/boolean.mjs) pass host booleans through aliases, array elements and enum payloads.

A failed [declaration check](compiler/position.dx) can supply the same diagnostic to a later request on the same editor snapshot.
The [pipeline tests](compiler/pipeline.test.dx) cover both request orders and preserve separate export and test diagnostics.
A position request still checks its own cursors with fresh symbols.
A type request and a definition request at the same token can encounter different errors.

The [test runner](tools/test-compiler.mjs) prepares cached modules in parallel up to the job limit.
Its [command checks](tests/dx-test.mjs) cover a rejected module, cache eviction and discovery order across batches.

The [variant reducer](verify/variant-law.dx) checks the option and result conversions and the success predicate with symbolic payloads.
The [mutation tests](tests/commands/list-law.sh) type-check every edited module before verifying that its law fails.

The [compiler pipeline](compiler/pipeline.dx) shares validation and selector spans only for the graph and symbol index that produced them.
The [pipeline tests](compiler/pipeline.test.dx) replace each input separately and preserve the checked bodies across display path overrides.

The [optional callback generator](verify/option-callback.dx) compares 480 programs with optional, defaulted or nullable arguments.
Its [tests](verify/option-callback.test.dx) check reversed argument labels, inferred rows and the first denied import.

The [row generator](verify/row.dx) checks omitted arguments, delayed callbacks and fallbacks in 640 programs.
Its [tests](verify/row.test.dx) separate setup from invocation even when both call the same import.

A first [editor recording](compiler/position.dx) after an edit can reuse independent functions from a successful command or module build.
The [revision tests](compiler/revision.test.dx) compare transitive callback edits, a failed edit and test bodies that emission leaves unchecked.

The [row generator](verify/row.dx) supplies the imported option helpers and 72 caller programs.
The verifier snapshots generated libraries before checking any mutation.

The [optional event generator](verify/callback-helper.dx) checks 360 observer and transformation programs.
It compares type queries, reported host paths and results for two event payloads per program.

The [source reader](std/reader.dx) reuses closed group frames during a parse.
The [reader tests](tests/reader.test.dx) cover field labels, mismatched closers and source positions after indentation.

The [effect verifier](verify/effect.mjs) compiles stale [generator modules](verify/effects.md#load-generators-and-fixtures) in one compiler process.
Each module keeps its own source checks and cached Wasm.

The [effect checker](compiler/effect.dx) follows immutable callback fields through early record returns.
The [record tests](compiler/program.test.dx) distinguish construction from invocation and keep recursive or mutable targets unresolved.

The [first build after an edit](compiler/position.dx) can reuse the earlier check without a separate verification request.
The [revision tests](compiler/revision.test.dx) require fresh diagnostics for invalid edits and for exports that a position query did not validate.

The [effect checker](compiler/effect.dx) follows a returned callback past an unconditional exit in a binding or sequence.
Its [exit tests](verify/factory.test.dx) distinguish earlier setup, the selected callback and unreachable code.

The [dX factory models](verify/factory.dx) generate 541 programs that return callbacks or store them in records.
The [tests](verify/factory.test.dx) check both invocation paths when an opaque closure passes through the host.

The [layout pass](compiler/layout.dx) and [local binding analysis](compiler/demand.dx) keep collision links in their existing records.
Lookups still compare the full type or the identity of the binding token.

The [effect checker](compiler/effect.dx) can reuse a completed proof when inserting or removing a helper shifts unchanged functions with explicit host bounds.
The [revision tests](compiler/revision.test.dx) exercise both directions and require a new proof when a bounded function changes.

[Checked writes](compiler/demand.dx) and [forwarded arguments](compiler/effect.dx) now defer the callback body through options around both a result and its payload.
The [tests](compiler/program.test.dx) also require the caller to account for work that runs during construction.

[Map lookup](std/map.dx) with `map/get-or` returns a stored value, including a null, or a ready default for an absent key.
The [symbol index](compiler/symbol.dx) and [sparse sampler](std/random.dx) now use it.

The [checker and editor](compiler/pipeline.dx) resolve exports without importing the Wasm emitter.
The [builders](compiler/build.dx) and [expression evaluator](compiler/evaluation.dx) share [export records](compiler/program.dx) with the checker.

After a position query or check, the [editor](compiler/position.dx) can offer independent declarations to the first command or module build of an edited program.
The [revision tests](compiler/revision.test.dx) cover transitive importers, stale symbol indexes and predicted call targets.

A [standard result](.claude/skills/dx/references/language/result-rows.md) can now carry an optional callback with its own effect bound in either case.
The [checker tests](compiler/program.test.dx) cover early returns, stored values, mapper setup and calls through imported factories.

The [dX result producers](verify/result-producer.dx) check permissions on both result cases across 320 programs.
The [tests](verify/result-producer.test.dx) select the offending arm and separate callback construction from invocation.

The [dX producer models](verify/producer.dx) compare 1,008 closure, native and optional callback programs.
The [tests](verify/producer.test.dx) separate the constructor call from a later invocation and check both inputs of an optional result.

The [test runner](tools/test-runtime.mjs) shares workers across ready suites that have no Wasm imports.
The [command tests](tests/dx-test.mjs) compare ordered results across a missing host import, repeated test names and a property with a wrapping seed.

The [effect verifier](verify/effect.mjs) checks a producer’s setup call separately from the callback it returns.
The [replays](verify/producers.md#closures-and-native-references) check the distinction even when both calls use the same import.

The [record generator](verify/record-call.dx) reads the selected collision and alternative fixtures through a shared [text buffer](verify/writer.dx).
Its [tests](verify/record-call.test.dx) distinguish a partial callback from a known local callback even when neither concrete input reads from the host.

The [pattern emitter](compiler/emit.dx) tests the tag of a flat enum case once before loading its bindings.
A [compiler test](compiler/pipeline.test.dx) checks the payload casts for ignored fields, bound fields and alternatives.

Redoing a header edit can reuse the [editor’s earlier verification](compiler/pipeline.dx) after checking the current exports.
The [revision tests](compiler/revision.test.dx) cover invalid exports, failed builds and a plain module built after a large command.

The [record models](verify/record-call.dx) check when an assignment changes a callback seen through a field.
The [selection models](verify/delivery.dx) distinguish evaluating an operand from invoking the callback it returns.

The [layout pass](compiler/layout.dx) uses null for a missing node or a type that needs further lowering.
A [compiler test](compiler/pipeline.test.dx) checks that nullable Wasm types keep their representation and recursive layouts preserve nominal and generic identities.

The [callback models](verify/callback-result.dx) cover guarded record choices and repeated payload tags.
Their [tests](verify/callback-result.test.dx) check which input first reaches a host call, including the third branch of a match.

The [returned field models](verify/field-result.dx) compare inferred and declared callback types, effects, diagnostics and emitted bytes.
Their [tests](verify/field-result.test.dx) distinguish a missing case grant from a host read on the selected arm.

The [result proof](verify/result-law.dx) checks which payload reaches a callback and whether its reply is returned directly or wrapped.
The [runtime examples](verify/result-law.test.dx) exercise both reply constructors with distinct reference values.

The [scalar emitter](compiler/emit.dx) descends into the left operand while saving the right operand and the instruction to emit.
A [compiler test](compiler/pipeline.test.dx) checks calls, a division that can trap and a final zero comparison in evaluation order.

The [projection models](verify/projection.dx) check eager reads in both field initializers and delayed calls through immutable array slots.
Each of the 64 inferred and explicitly granted pairs must emit identical Wasm.

The [dX verification models](verify/effects.md#load-generators-and-fixtures) pass typed JSON values to a shared [writer](verify/writer.dx).
The writer provides the model table before the verifier loads the selected generators, each cached independently.
A single `module-inputs` stream can compile the writer and then the selected generators under the same directory grants.
Each request must name a sibling of the initial entry and checks all source digests again.

The [resolver](compiler/symbol.dx) checks the complete suffix after the first slash before resolving an imported member.
The [tests](compiler/symbol.test.dx) cover slash operators, nested spellings and aliases that name ordinary modules.

The [command runner](tests/commands.mjs) can check all effect mutations in the same run as the ordinary models.
Use `tests/commands.sh --mutate effect-model` for that group alone or add `--mutate` to [bootstrap](tests/bootstrap.mjs) with `--native` or `--commands-only`.

Undoing an edit can restore the [independently checked snapshot](compiler/revision.test.dx) even when the loader has reparsed a file.
The [planner](compiler/revision.dx) checks the current entry and every dependency before reusing that snapshot.

The [pattern emitter](compiler/emit.dx) checks each nonempty enum payload after matching its tag.
The [emission checks](tests/signatures.mjs) exercise the same mismatched external value with ordered arms and with a branch table.

The [emitter](compiler/emit.dx) links pending local operations directly and normalizes boolean and unit parameters only at export boundaries.
Integer equality against a right-hand zero literal uses a Wasm zero test while preserving traps and effects in the other operand.

The [dX projection models](verify/projection.dx) check 256 single-field calls and 128 pairs of calls through nested records.
The [tests](verify/projection.test.dx) distinguish the first visit from the second after a swap and require the helper report to name only the field it invokes.

The [revision tests](compiler/revision.test.dx) check both import orders when a function is added or removed in a cycle.
A failed insertion must leave the last successful revision available for repairs.

The [dX indexed grants](verify/contract.dx) check 48 programs with immediate and deferred calls.
Their [tests](verify/contract.test.dx) keep the middle index forbidden when positions zero and two appear in either order and check the full diagnostic for each rejected call.

The [dX index models](verify/index.dx) check 1,500 programs that select, forward or initialize callbacks in immutable arrays.
Their [tests](verify/index.test.dx) distinguish eager reads during initialization and indexing from calls through the selected callback.

The [dX grant models](verify/grant.dx) check 64 combinations of calls and permissions and 144 delegations with reversed argument labels.
Their [tests](verify/grant.test.dx) distinguish different shortest paths from repeated calls to the same denied import.
All nine models without ordinary execution now generate programs and mutation witnesses in dX.

The [specialization checker](compiler/instance.dx) can skip callers whose only generic references lead to standard helpers outside the checked graph.
The [regressions](compiler/revision.test.dx) distinguish declarations at the same offset and check both partial and saturated masks.

The [resident checker](compiler/revision.dx) can retain independent dependencies when free functions or type aliases are added, removed or replaced.
The [program checker](compiler/program.dx) finds earlier bodies by namespace and confirms each declaration by identity.
The [editor](compiler/pipeline.dx) checks all affected callers and can verify later body edits against the new headers.

The [test compiler](compiler/suite.dx) can emit only the selected test roots while checking every test body.
The [runner](tools/test-compiler.mjs) retries a partial selection that needs an unavailable import and keeps its cache entry separate from the complete suite.

The [launcher](dx) passes one-shot command and library streams directly to a selected Wasmtime compiler when wasm-tools is available.
It validates the staged binary before writing an output and [retries validation](tools/standalone.mjs) without rereading stdin.

The [launcher](dx) accepts command source on stdin with `dx build -`.
[Command tests](tests/launcher.mjs) check the entry point, local import grants, unused host imports and output preservation.

The [dX bound models](verify/bound.dx) follow derived comparisons, hashing and default construction.
Their [tests](verify/bound.test.dx) distinguish omitted fields from written or optional fields and check all equally short diagnostic paths.

The [dX bound models](verify/bound.dx) choose an input that reaches a forbidden host call in each rejected conditional or guarded match.
The [tests](verify/bound.test.dx) include 56 cases that require a true flag and 19 matches with equally short diagnostic paths.

The [launcher](dx) can search or select across several directories in one dX process with a separate grant for each path.
The [directory traversal](tools/repository.dx) keeps repeated paths and remembers the last published file for a host retry.

The [command library](std/cli.dx) checks 16 bytes at a time before widening complete ASCII blocks when reading a whole file or standard input.
The [input tests](tests/stdin-lines.mjs) cover partial UTF-8 sequences, absolute byte offsets and host read errors after skipped blocks.

A [table call](.claude/skills/dx/references/wasm-interop/indirect-calls.md) can request an anonymous Wasm signature with a literal `:wasm/type (FnRef ...)` on a typed or erased function table.
The [reader](std/wasm.dx) uses this form to preserve runtime signature checks when an anonymous target differs from the stored type.

The [dX recursion models](verify/recursion.dx) predict callback and static method paths in 3,618 programs without running potentially infinite calls.
Their [tests](verify/recursion.test.dx) cover paths that first reach a host on the fourth helper visit and the inferred effects of forwarded parameters.

After a failed recording, the [editor](compiler/position.dx) retries entry positions with fresh symbols and independent bodies from the last successful check.
A [cursor in another source](compiler/revision.test.dx) still visits the requested body.

Three [dX callback models](verify/contract.dx) check argument contracts, aliases and higher-order calls in 160 generated programs.
The [tests](verify/contract.test.dx) include rejected callbacks that never call a host function.

The [Wasm reader](std/wasm.dx) can preserve declared arrays with immutable numeric storage across direct imports and indirect calls.
[Recovery tests](tests/gc-recovery.mjs) check packed fields, parent groups and mismatched siblings across a call boundary.

The [editor](compiler/position.dx) can verify changed bodies on the first position request and share the result with a later check.
The [revision tests](compiler/revision.test.dx) cover both request orders and invalid exports.

The [dX selector](tools/select.dx) reads a JSON file or an exact basename in a directory as a read-only S-expression.
Both the launcher and the [live reader](compiler/span.dx) use the same UTF-8 byte budget in [`selector/try-json-view`](std/selector.dx).

The [reader](std/wasm.dx) recovers direct record slots on imported functions and indirect calls when every member and parent group meets the [structural storage rules](.claude/skills/dx/references/types/subtyping.md).
[Link tests](tests/gc-recovery.mjs) check the recovered provider and client independently and [table tests](tests/cli-recovery.mjs) distinguish equal-looking siblings.

The [callback permission models](verify/row.dx) generate 108 ordinary and 144 native cases with complete rejection diagnostics.
The [tests](verify/row.test.dx) cover forbidden arguments even when the helper never calls them and paths to distinct forbidden imports.

The [resident checker](compiler/pipeline.dx) remembers whether a checked baseline permits isolated verification.
Its [entry check](compiler/position.dx) separately records whether a local specialization could add reports for that source.

The Linux [launcher](dx) reads each cache record in one pass and checks every listed input before using the saved command.
The [cache tests](tests/launcher.mjs) cover an unfinished last path, linked files and edits with unchanged timestamps.

The [dX selector](tools/select.dx) previews directory patches in sorted order and keeps matches from earlier files on a later error.
An optional [`:expect N`](.claude/skills/dx/references/commands/patch.md) on `replace` or `remove` checks the original match count for that clause in each selected document.
Any mismatch rejects the whole patch for that document before it can be written.
The [launcher tests](tests/launcher.mjs) check previews without Node, read-only access and resuming after a filesystem error.

The [effect verifier](verify/effects.md#compare-compiler-revisions) supplies the same sealed standard library texts to fresh [compiler adapters](tools/in-memory.mjs).
Each checker and witness has its own memory, file table and workspace.

The [binary writer](compiler/binary.dx) uses exports to declare function references and emits a separate declaration for each remaining private target.
The [writer tests](compiler/binary.test.dx) cover aliases, reordered imports and a command entry hidden by its wrapper.

The [Wasm reader](std/wasm.dx) binds the low and high words of wide integer operations once in stack order.
The [native emitter](compiler/emit.dx) forwards both slots when a consumer takes the pair directly and keeps the allocation for first-class pairs.

The [writer](compiler/binary.dx) records the result slots of direct native calls and shares eligible closed scalar signatures.
The [pipeline tests](compiler/pipeline.test.dx) check that a later reference still selects the same tail target.

The [Wasm reader](std/wasm.dx) can initialize a local with its first unconditional null assignment after checking the source heap type.
The [reader tests](tests/standalone/wasm.test.dx) preserve a tee result and a later reset inside a block.

The [callback models](verify/result-delegation.dx) predict paired effect rows and the permissions required by a helper that has one fixed callback.
The [tests](verify/result-delegation.test.dx) distinguish two equally short diagnostic paths and a permitted call preceding a forbidden one.

The [emitter](compiler/emit.dx) lets a suspension branch directly to an enclosing block when every argument including the captured continuation reaches the matching native slot unchanged.
[Continuation tests](tests/continuation-recovery.mjs) check direct transfers, computed handlers and switch clauses without labels.

The [emitter](compiler/emit.dx) skips conversion of a unit result that cannot reach the native caller.
The [pipeline tests](compiler/pipeline.test.dx) distinguish a tail call and a trap from a conditional with one normal return.

The [result argument model](verify/result-delegation.dx) predicts both inputs, callback reports and failure paths for a named effect row paired with a fixed callback bound.
The [effect verifier](verify/result-rows.md#mixed-result-inputs) checks the diagnostic even when the consumer discards that callback.

The [binary writer](compiler/binary.dx) starts a native function directly when there are no text literals to prepare and no dX unit result to drop.
[Start function tests](tests/wasm-sections.mjs) check repeated recovery, instantiation and calls to a shared body.

The [result delegation models](verify/result-delegation.dx) generate checks for both callback positions across result and option layers.
Their [tests](verify/result-delegation.test.dx) relate each denied import to a concrete input and check that missing callbacks make no host calls.

The [emitter](compiler/emit.dx) forwards exception payloads straight to matching block labels when every arm passes its binders in order.
The [handler tests](tests/exception.mjs) check aliased tags, ordered pairs, outer values and labels with different result counts.

[Named host calls](compiler/emit.dx) supply a dX unit after a zero-result import only when the caller uses that value.
[Command tests](tests/command-reachability.mjs) keep a typed `ref/func` adapter and a native `ref/values` entry for the same import.

The [binary writer](compiler/binary.dx) omits the unit result of an effectful operation when the next instruction drops it.
[Emitter tests](compiler/pipeline.test.dx) retain both writes in a sequence, the final unit value and literal zero offsets in data segments.

The [generic helper and result models](verify/receiver.dx) check the host reads of a callback independently at each use.
The [receiver tests](verify/receiver.test.dx) distinguish calling a callback inside a helper from applying it after the helper returns.

On Linux, [bootstrap checks](.claude/skills/dx-compiler/references/tooling/commands.md) accept `--engine-cache DIR` to share compiled Wasmtime code across runs.
Each run retains a separate home and dX caches.

The [compact JSON writer](std/json.dx) batches adjacent punctuation, string runs and escapes.
[Encoding tests](tests/json-encode.test.dx) check long runs on both sides of an escape, duplicate members and exact error offsets in number tokens.

The [binary writer](compiler/binary.dx) checks resolved imports and export slots before shortening private markers in a module or command.
[Binary tests](compiler/binary.test.dx) check scalar aliases, hidden reference functions and public tables and tags.
The [link tests](tests/command-reachability.mjs) cover scalar signatures with type dependencies through a sibling, a parent or a nested recursion group.

[Wasm recovery](.claude/skills/dx/references/wasm-reader.md) preserves floating-point bits when a literal initializes a mutable local at function scope.
[Float tests](tests/recovery-fixtures.mjs) check that a later conditional write changes the local without changing an earlier read.

The [compiler dependency report](compiler/dependency.dx) groups the [checked declaration types](compiler/declaration.dx) with the symbol index and signature resolver.
An edit to a record or function checker can reuse this group.

[Unconditional loops](compiler/emit.dx) omit the test for a literal `true` while keeping the break and continue targets.
The [Wasm interface tests](tests/wasm-sections.mjs) check that the loop frequency survives recovery and that a second recovery produces the same bytes.

The [checker](compiler/body.dx) reuses its binding work list for block and exception initializers.
The [emitter](compiler/emit.dx) releases dispatch frames before compiling nested control flow.
The [depth checks](tests/depth.mjs) exercise 384 protected bindings and an exit from the innermost handler.

[Wasm recovery](.claude/skills/dx/references/wasm-reader.md) avoids duplicating a nonzero test before `select` and initializes a fresh mutable local from its first literal at function scope.
Parameter writes and resets inside branches and loops still occur at the original instruction.

[Consecutive integer matches](.claude/skills/dx/references/types/constructors.md#match-dispatch) can branch straight to surrounding blocks with a shared constant.
The [emission checks](tests/signatures.mjs) exercise every index of a 257-entry table, negative selectors and values above the last index.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) recovers legacy `try` with ordered `catch` and `catch_all` handlers as ordinary dX exception handling.
The [execution checks](tests/cli-recovery.mjs) cover block arguments, tag payloads and exceptions that escape a handler.
Legacy `delegate` and `rethrow` remain unsupported.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) accepts `:custom-descriptors true` or `dx recover --custom-descriptors` for wider `br_on_cast` and `br_on_cast_fail` targets.
The option keeps operand and label checks in both directions.

[Wasm recovery](.claude/skills/dx/references/wasm-reader/aggregates.md) preserves direct arguments and results on either side of a descriptor link.
The [link tests](tests/callback-recovery.mjs) exercise imported functions, indirect calls and native results across modules.
The reader recognizes the compiler’s two-block descriptor test and recovers one `ref/test` so repeated builds keep the same number of tests and casts.
It also removes an unhinted conversion of a comparison or reference predicate to zero or one when that conversion would repeat on every rebuild.
For a nested local assigned once before every read, recovery can bind the value directly when every read stays inside the assigning scope.
Earlier arguments to a cast branch have the label’s declared types on both paths.
The [reader tests](tests/standalone/wasm.test.dx) check the label and the following `return` or `end` even when the branch is skipped.

[Wasm function imports](.claude/skills/dx/references/wasm-interop/imports.md) and indirect table calls accept an explicitly structural record or declared array as a direct parameter or result.
The Wasm layout determines linking and dX still checks its declared type at each call.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/aggregates.md) recovers both descriptor branch directions.
It evaluates each operand once and preserves the narrowed reference, branch arguments and null descriptor trap.

A [descriptor test](.claude/skills/dx/references/types/recursion.md#custom-descriptors) compares metadata with `ref/test` and returns a boolean.
A mismatch returns false and a null descriptor traps even if the result is discarded.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/aggregates.md) recovers descriptor casts with their exactness, nullability and operand order.
It retains the identity check and possible traps when the result is discarded.

A [descriptor cast](.claude/skills/dx/references/types/recursion.md#custom-descriptors) returns the source reference only when its metadata matches the supplied object or a nullable result allows a null source.
A null descriptor always traps.

[Wasm recovery](.claude/skills/dx/references/wasm-reader/descriptors.md) preserves exact results and descriptor identity for both Wasm record constructors with descriptors.
The reader supplies initial field values for `struct.new_default_desc`.

The [record constructor](.claude/skills/dx/references/types/recursion.md#custom-descriptors) takes an exact descriptor after its fields.
[Instantiation tests](tests/commands/proposals.sh) check that unused globals and table defaults preserve null descriptor traps.

[Wasm recovery](.claude/skills/dx/references/wasm-reader/descriptors.md) preserves the record selected by `ref.get_desc` and the exactness of its result.
A discarded read still traps on null.

The [descriptor read](.claude/skills/dx/references/types/recursion.md#custom-descriptors) returns the original descriptor object and traps on a null operand.
[Callback storage checks](compiler/reference.dx) follow descriptor chains before permitting imports, exports and casts.

[Wasm recovery](.claude/skills/dx/references/wasm-reader/descriptors.md) checks open and inherited descriptors before merging equivalent recursion groups.
The [link tests](tests/callback-recovery.mjs) pass child records through their open parents and reject mismatched links.

The [compiler](compiler/record.dx) checks parent links and matching finality for custom descriptor pairs.
An [independent client](tests/commands/proposals.sh) uses an exact child descriptor from dX to allocate a record and passes it to a function expecting the parent.

The [reader](.claude/skills/dx/references/wasm-reader/descriptors.md) recovers custom descriptor pairs and chains in final records with immutable numeric storage.
The [callback checks](tests/callback-recovery.mjs) link an independent client against both the original and recovered exports.

The [compiler](compiler/record.dx) accepts `:wasm/descriptor D` on a concrete final record when `D` follows it in the same `wasm/rec` group.
The [link tests](tests/commands/proposals.sh) build a separate Wasm client and reject a matching field layout without the descriptor links.

The [reader](.claude/skills/dx/references/wasm-reader.md) retains exact types on fresh allocations supplied to direct, indirect and reference calls.
The [callback tests](tests/callback-recovery.mjs) check delayed arguments, trap order and the loss of exactness through ordinary locals.

The [checker](compiler/body.dx) stores checked arguments directly and retries unresolved callback references in written order.
The [argument tests](compiler/body.test.dx) verify which diagnostic wins when several references are deferred.

The [test runner](tools/test-compiler.mjs) verifies the compiler once before caching the first eligible result from each completed worker process.
Each result still checks its own source and workspace inputs.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) preserves exact native callbacks in fields and array elements, including mixed recursion groups.
The [recovery tests](tests/callback-recovery.mjs) exercise typed nulls and check callback identity across modules.

The [list law checker](verify/list-law.dx) checks the list declaration, option import and generic signatures before reducing the constructor laws.
The [option law checker](verify/option-law.dx) checks both constructors, callback counts and the identity of a retained `Some`.
The [mutation tests](tests/commands/list-law.sh) include type-correct restrictions on the generic signatures of `tail` and `and-then`.

The [emitter](compiler/emit.dx) keeps direct calls when several paths forward the same closure code to the same parameter.
The [closure tests](tests/closure.mjs) exercise different destination slots and recursive calls with live captures.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) recovers cycles between records, arrays and native callbacks.
The [linking tests](tests/callback-recovery.mjs) check calls across modules and reject a different sibling order or nullability.

[Build sessions](tools/build-session.mjs) reuse the initial Wasmtime heap setting of ordinary project builds when at least 1 GiB is available.
The [launcher tests](tests/local-compiler.mjs) exercise the memory threshold and check that batch workers keep their smaller heap.

The [body checker](compiler/body.dx) dispatches calls by their symbolic head before checking each special form’s arguments.
The [regression tests](compiler/body.test.dx) cover local `get` and `set` calls and malformed special forms.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) preserves exact record and array references in fields and array elements, including nullable recursive slots.
Mutable storage keeps its declared type while read-only fields can narrow it.

The [effect checker](compiler/effect.dx) tracks callback payloads when exception arguments and guards use arithmetic, comparisons or conversions.
It shares the [scalar instructions](compiler/scalar-op.dx) with the emitter and checks every operand for earlier throws.

[Tables and element segments](.claude/skills/dx/references/wasm-interop/reference-tables.md#exact-table-elements) can hold exact record and array references.
The [reader](.claude/skills/dx/references/wasm-reader.md) restores exact annotations on fresh allocations that reach these writes.

The [specialization checker](compiler/instance.dx) skips a non-generic caller when its recorded targets rule out every checked generic declaration.
Method calls and collisions between declaration offsets keep the full reference walk and declaration identity checks.

The [test runner](tools/test.mjs) shares a larger Wasmtime heap across ordinary suites when discovery finds a large test file.
The [launcher checks](tests/local-compiler.mjs) cover mixed suites, documentation examples, file links and memory limits.

The [effect checker](compiler/effect.dx) follows callbacks selected inside exception arguments.
The [execution models](verify/exceptions.md#throws-in-expressions-and-branches) check for throws while evaluating the condition or an unselected operand.

The [dX delivery models](verify/delivery.dx) generate callback programs, predicted effect paths and runtime witnesses for the effect verifier.
They cover conditional and guarded branches, earlier throws and callbacks carried by records, enum cases, optional fields and arrays.
The models for `try` compare both ordinary returns and handler results, including cases where a second throw replaces the callback.
The callback models vary nullable arguments, captured values and the slots invoked by each helper.
They count host calls while evaluating an argument separately from calls through the resulting callback.
The relay models compare eager and lazy choices and check the shortest path to a host call through a captured callback or a receiver.
The mixed row model distinguishes a receiver's declared effects from the calls its argument makes at runtime.
The field models follow writes through aliases and check that immutable siblings retain their targets.
They include a mutable callback that remains unresolved after a local replacement runs without calling the host.
Their [tests](verify/delivery.test.dx) check program uniqueness, input coverage and host calls for each choice of receiver and callback.
For a helper that ignores its argument, a receiver’s declared effect can rule out a call even if neither run reads from the host.
The tests distinguish that conservative path from a forbidden read that executes.

The [row models](verify/row.dx) count calls to `read` and `tick` separately and compare the Wasm emitted for numeric rows, named rows and generic aliases.
They supply the type queries and the expected diagnostic text after the source location.
When a helper ignores its input, the checker can reject a missing `read` grant even if the helper executes only a permitted `tick`.
The forwarding cases compare inferred signatures with actual calls.
Passing the same callback twice can contribute a single row variable while making two calls at runtime.
The slot cases keep scalar arguments in the numbering and distinguish a missing grant from a call to the omitted import.
The mixed forwarding cases predict both payload types at an incompatible input and check the alias and its initializer after repair.

The [receiver models](verify/receiver.dx) distinguish a rejected callback contract from a forbidden host call.
The [receiver tests](verify/receiver.test.dx) check whether the receiver or its forwarding declaration is diagnosed first before executing the repaired source.
To check the runtime prediction of an incompatible contract, they widen the affected callback positions and replay the original arguments.

The [callback result models](verify/callback-result.dx) track returned functions through record fields, enum payloads and shared subtrees.
They check both outcomes of a skipped payload and the effect of replacing it through a mutable alias.
They also distinguish calls made by a factory from calls made through its result.
If only one branch can reach the host, the mutation test uses an input that takes that branch.
The [matched argument cases](verify/callback-result.test.dx) vary both the selected payload and the fallback and require distinct source programs.
The [enum callback models](verify/enum-callback.dx) also track early setup effects and invocations whose result is discarded.
Their [deferred call tests](verify/enum-callback.test.dx) vary the active branch, count repeated invocations and check argument order through a helper.
The [callback helper tests](verify/callback-helper.test.dx) distinguish denied, granted and absent reads even when a native callback returns no values.
The [pattern tests](verify/pattern.test.dx) distinguish setup, guard evaluation and the first input that can execute a forbidden callback.
A call inside `pick` includes the helper in its diagnostic path, while a saved callback can read the host after `pick` returns.
The [verifier](verify/effect.mjs) rejects duplicate sources within each model generated in dX.

The [error mapper models](verify/error-mapper.dx) predict the effects of constructing and invoking an error callback separately.
They compare the inferred factory type, its named effect report and three executions of the caller.

The [match emitter](compiler/emit.dx) uses UTF-16 lengths to skip impossible literal alternatives before testing full text equality.
Guards and bindings keep their original order and terminate each group.

Immutable [record and array globals](.claude/skills/dx/references/wasm-interop/globals.md) can hold exact references, including nullable ones.
Reads and copies retain the declared type and preserve object identity across module boundaries.

[Resident builds](tests/build-session.mjs) can reuse checked functions after an inspection or a successful build.
When an edit leaves a dependency unchanged, the compiler can reuse its checked bodies while rebuilding the output.
The [effect verifier](verify/effects.md#parallel-workers-and-compiler-sessions) keeps related inspections and executable checks together before applying each source bound.

The [in-memory compiler](compiler/adapter.dx) reuses checked functions when rebuilding related module snapshots.
The [editor tests](tests/editor.mjs) compare results with fresh builds after edits, failures and repairs.

The checker preserves [exact types on fresh allocations](.claude/skills/dx/references/wasm-interop/references.md) without a runtime cast.
The [Wasm reader](std/wasm.dx) reconstructs the annotation from matching function and control results or a direct assignment to an exact local.

The [effect checker](compiler/effect.dx) follows callbacks from immutable array reads into handlers.
The [verification models](verify/exceptions.md#throws-in-tags-projections-and-initializers) exercise mutable replacements and earlier throws while evaluating the array or index.

A thrown callback can come from a nested record field.
The [effect model](verify/exceptions.md#throws-in-tags-projections-and-initializers) checks that a receiver cannot hide a competing throw even when the handler ignores its field.

[Evaluator previews](.claude/skills/dx/references/commands/evaluate.md) use `sorted-array/size` and `sorted-array/maybe-at` to read a sorted snapshot.
Each visible item uses one of the 16 slots shared by the preview.

[Exact record and array references](.claude/skills/dx/references/wasm-interop/references.md) preserve a successful runtime check across module boundaries.
The [reader](std/wasm.dx) keeps exact signatures and local types when recovering source.

The [effect checker](compiler/effect.dx) groups visits and completed factory calls by the cases and fields of their arguments.
An active call still guards against recursion by declaration.
The [factory tests](compiler/program.test.dx) check that collisions keep named callbacks distinct.
The [recursive record tests](compiler/pipeline.test.dx) check shortest paths through field reordering.

A [continuation](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can share a recursion group with a callback that never mentions it.
The reader counts each unreferenced continuation against the signature expansion limit and checks each shared layout once.
The [execution tests](tests/continuation-recovery.mjs) recover a four-member group twice and exercise both transfers.

The [match checker](compiler/match.dx) returns the coverage row it tested so later arms can reuse it.
[Coverage](compiler/coverage.dx) skips matrix construction when every previous alternative tests a different constructor tag.
[Diagnostic tests](compiler/diagnostic.test.dx) check error order and [array patterns](tests/array-patterns.test.dx) exercise failed guards that change the subject.

The [effect checker](compiler/effect.dx) skips a direct call once its checked declaration proves that it only reads a parameter or constructs a record or case from simple values.
[Pipeline tests](compiler/pipeline.test.dx) keep argument effects, stored callbacks and callback contracts visible.

The [effect checker](compiler/effect.dx) records [local helper uses](compiler/demand.dx) once per checked body when recursive calls require eager traversal.
Every visit [binds the captures](compiler/program.test.dx) to its own arguments so a changed callback still contributes its effects.

[Checked dX examples](tools/builtin) supply the built-in calls, signatures and documentation in [standard module help](pkg/catalog.dx).
The [release checks](tests/help.mjs) compile the examples and exercise the generic array calls with concrete types.

The [binary writer](compiler/binary.dx) combines a local store and its immediate read into `local.tee` after comparing the complete encoded index.
A [source marker](compiler/binary.test.dx) or [branch hint](tests/branch-hint.mjs) between them keeps the read separate.

Single source inspections now use the [dX request validator](compiler/session-request.dx) and [command renderer](compiler/lookup.dx).
For a loose file or piped input the [launcher](dx) can return a successful query without starting Node when the compiler is explicit, packaged or verified in a Linux checkout.
This includes `type --sexp --with-definition` and `calls --bindings`.
Piped queries share the empty workspace used by `check -` unless the caller supplies `--workspace`.
Queries on compiler files can use the bootstrap heap when Linux has enough available memory and the visible control groups impose no limit.
The [launcher tests](tests/local-compiler.mjs) compare this path with explicit workspace selection.

The [pattern emitter](compiler/emit.dx) uses a conditional branch per alternative when no values need binding.
[Pattern tests](tests/standalone/pattern.test.dx) check that nested choices keep an outer alias and evaluate the guard once.

The [record checker](compiler/record.dx) accepts `:wasm/structural` on concrete records and declared arrays with immutable numeric storage.
Record fields may also hold immutable references to `immutable-byte-array/T` or `immutable-u16-array/T`.
[Cast tests](tests/reference-cast.test.dx) exercise direct layout checks, nulls, subtyping and distinct source names.

The [Wasm reader](std/wasm.dx) recovers tests, casts and conditional branches from an erased reference or parent to a structural record or declared array.
[Execution tests](tests/gc-recovery.mjs) exchange packed records between original and recovered modules and check that incompatible layouts still trap.

The [effect checker](compiler/effect.dx) skips symbolic callback projections for a record when every field has a built-in type that cannot carry callbacks.
[Pipeline tests](compiler/pipeline.test.dx) keep discarded callbacks out of recursive reports and retain both known imports and unresolved calls.

The [body checker](compiler/body.dx) remembers when a call with arguments in the same namespace can skip the built-in operation tables.
It still looks up each binding in the current scope, including [locally shadowed operators](tests/standalone/control.test.dx).

[Maps](std/map.dx) provide `update-or-insert` to change an existing value or insert an initial one.
[Group counts](std/fold.dx) and the [file summary](app/file-summary.dx) share one increment function across each traversal.

[Checkout compiler selection](tools/local-compiler.mjs) shares the verified command bytes with the build cache and the digest with the test runner for the current invocation.
[Launcher tests](tests/local-compiler.mjs) change file contents while preserving length and timestamps and check that a failed compiler cache write is reported.

[JSON string operations](std/json.dx) scan ordinary UTF-16 runs together and size quoted strings before allocating the output.
[Decoder tests](tests/json-decode.test.dx) check offsets across escapes and [encoder tests](tests/json-encode.test.dx) cover pairs next to unpaired surrogates.

The [body checker](compiler/body.dx) and [effect checker](compiler/effect.dx) link pending work directly through nullable predecessors.
[Pipeline tests](compiler/pipeline.test.dx) check callback factories inside nested initializers and [generated programs](verify/effect.mjs) compare inferred effects with executed host calls.

The [effect checker](compiler/effect.dx) follows known closures and native function references through nullable wrappers, non-null patterns and assertions.
[Pipeline tests](compiler/pipeline.test.dx) cover delegated callbacks and unknown alternatives.
The [nullable callback model](verify/optional-callbacks.md#calls-through-nullable-references) checks setup, selection and invocation against executed Wasm.

The [selector](std/selector.dx) keeps candidate owners and targets as it reads the source for common `inside`, `child` and `enclosing` queries.
[Selector tests](tests/selector.test.dx) compare these queries with document scans and check invalid input after the final match.

[Maps](std/map.dx) append values to per-key vectors with `map/push`.
A missing key starts with [`vector/single`](std/vector.dx) and subsequent pushes preserve the vector.
[Map tests](tests/map.test.dx) cover colliding keys, growth and removal.

A [callback row](.claude/skills/dx/references/language/forwarding.md#passing-a-nullable-callback) can depend on a nullable closure or native function reference.
[Type queries](compiler/position.test.dx) keep the wrapper around the callback.
The [checker](compiler/program.test.dx) distinguishes an absent option from a present null callback when a helper chooses a fallback.

With a packaged or explicitly selected compiler, [`dx check -`](dx) sends piped input straight to the dX command.
A Linux checkout can also do so after verifying its cached compiler against the seed and every source input.
A newer source can rule out a cache hit early.
Matching timestamps alone never select a command.
The [launcher tests](tests/launcher.mjs) check access to the standard library, isolation from nearby files and source locations for broken imports.
An explicit workspace keeps the ordinary layout and import rules.

A [fixed callback contract](.claude/skills/dx/references/language/forwarding.md#passing-a-nullable-callback) can constrain a nullable closure or native function reference.
The [checker tests](compiler/program.test.dx) cover ignored arguments, early returns, writes and inherited fields.
The [execution comparison](verify/optional-callbacks.md#nullable-and-optional-bounds) checks inline annotations and aliases against actual host calls.

After a function body edit, the [resident checker](compiler/program.dx) reuses validated type declarations in modules whose entire import graph stayed unchanged.
The [revision plan](compiler/revision.dx) still invalidates all affected importers.
When a [resident check](compiler/pipeline.dx) only needs a success response, it can verify changes to monomorphic functions with written result types in isolation.
Changes involving local specialization or dependent effect proofs still require the full check.
The checker remembers whether the baseline’s effect proofs permit isolation and whether its entry functions are independent of local specialization.
The checker remembers whether the baseline’s effect proofs permit isolation and whether its entry functions are independent of local specialization.
The checker remembers whether the baseline’s effect proofs permit isolation and whether its entry functions are independent of local specialization.
After an isolated success the [editor](compiler/position.dx) can record the entry against all current declarations when no other unit or specialization can add reports for that source.
A type, definition, reference, binding or call query can request the same check and share that recording even before an explicit check.
A failed attempt preserves the query’s ordinary rules, so position queries can still inspect valid bodies with invalid exports.
Inferred callback rows resolve imported bodies on demand and reuse only matching declaration identities.
Diagnostics, complete effect reports and builds still use the ordinary pass.
The [revision tests](compiler/revision.test.dx) change the target of a returned callback through two aliases and compare the resulting effects, errors and module bytes with fresh checks.
An [editor regression](compiler/pipeline.test.dx) checks that renaming an imported type diagnoses an unused field in an unchanged file and that restoring the name clears the error.

The [emitter](compiler/emit.dx) writes the UTF-16 code units of shared test literals into their final pool offsets.
The [binary writer](compiler/binary.dx) writes ordinary literals directly into passive data segments.
[Raw byte checks](compiler/binary.test.dx) and [command tests](tests/dx-test.mjs) cover empty text, non-ASCII values and surrogate pairs.

The [specialization checker](compiler/instance.dx) resolves a direct call or native reference to a local definition before substituting type arguments.
Method dispatch still uses the receiver and the current graph.
[Collision tests](compiler/program.test.dx) distinguish declarations with the same name and offset in different modules.

[Trait lookup](compiler/trait.dx) matches a named native callback or continuation by its kind and declaration, including through a type alias.
The [callback tests](tests/callback-impl.test.dx) select a named implementation beside a generic `FnRef` implementation.
[Overlap checks](compiler/overlap.test.dx) cover both declaration orders and [visibility checks](compiler/program.test.dx) keep private associated types out of public implementations.

The [test compiler](tools/test-compiler.mjs) keys a suite by its resolved source directory and the supplied file name.
A directory link shares the suite with its physical path.
The [source map writer](tools/source-map.mjs) computes relative URLs from the physical output directory, including when a link names that directory.

Large project checks, inspections and builds share a [compiler heap setting](bench/README.md#compiler-heap-sizing) so Wasmtime can reuse its compiled code.
The [launcher](dx) uses the same setting for direct inspections on Linux when memory is available and every visible cgroup is unrestricted.
The [launcher checks](tests/local-compiler.mjs) cover the byte threshold, limited hosts and a cap inherited from a parent.

Installed `dx fix` previews, `dx fmt -` and formatting checks on stdin or short lists of source files can run the [bundled dX formatter](tools/preview.dx) without Node or directory access.
On Linux, `dx fmt FILE.dx` can use the same command to format a single regular file.
The launcher checks the output length and compares the source with the open file before writing through its original descriptor.
[Launcher tests](tests/launcher.mjs) check file names, invalid input, unchanged files and interrupted writes.
The [editing tests](tests/select.mjs) cover a closed output pipe.

The [checked declaration types](compiler/declaration.dx) describe enum cases, record fields, function headers and parameter patterns.
The [symbol index](compiler/symbol.dx) and [type resolver](compiler/signature.dx) share them without importing the checkers that build them.

The [symbol index](compiler/symbol.dx) supplies the [associated type resolver](compiler/trait.dx) to each checking pass.
[Function headers](compiler/function.dx) and method headers enable `type/of` in their own scopes.
[Position tests](compiler/position.test.dx) check that a callback permission inside a record or alias still shows the host import’s resolved type.

The [symbol index](compiler/symbol.dx) supplies the [associated type resolver](compiler/trait.dx) to each checking pass.
[Function headers](compiler/function.dx) and method headers enable `type/of` in their own scopes.
[Position tests](compiler/position.test.dx) check that a callback permission inside a record or alias still shows the host import’s resolved type.

During an editor check the [symbol index](compiler/symbol.dx) can reuse completed call signatures that produced no cursor reports.
Each written call still records its destination.
For a record or enum without type arguments, the checker can reuse the member list when every report resolves a token inside that declaration to a nonlocal definition.
Each use repeats those reports in the original order until the recording is complete.
[Program tests](compiler/program.test.dx) cover overlapping reports, direct queries and aliases reached through cyclic imports.

Linux checkouts with `sha256sum` can reuse the same [preview command](tools/preview.dx) across repairs and formatting checks.
The [launcher](dx) verifies a private copy against the current seed, command and imported sources.
If it cannot verify the command, the [source reader](compiler/span.dx) can still repair it from the original input.

A [helper contract](#row-polymorphic-host-effects) can give a closure or native reference a fixed host bound while delegating another input’s effects.
The [effect model](verify/helper-rows.md#fixed-bounds-and-case-dependencies) checks both input orders and compares named rows with positional permissions.
[Revision tests](compiler/revision.test.dx) check edits to an imported callback bound.

[Structural search](tools/select.mjs) can reject a document that lacks a required head or declaration name.
The [reader](std/reader.dx) checks its syntax without retaining forms and uses the ordinary parser for ambiguous keywords or errors.
[Command tests](tests/select.mjs) cover escaped names, malformed field shorthand and missing closers after a successful match.

The [CLI library](std/cli.dx) lends a `Writer` for standard output through `cli/stdout`.
The [copy command](app/copy.dx) uses the same streaming loop for a file and standard output and exits with the first I/O error.
The [writer tests](tests/scoped-file.mjs) exercise partial writes, invalid counts and reuse after a failed write.

The [dX selector](tools/select.dx) lists matches and previews simultaneous edits in a source stream or directory.
It supports filename filters, JSON output and `--source`.
The [launcher](dx) verifies the compiler, tool and imported sources on Linux and uses the bundled selector in an installation.
The same command can [search directories](.claude/skills/dx/references/commands/search.md#directory-and-data-queries) for files and forms.
It streams matches in sorted depth-first order and hands filesystem errors to the [full command](tools/select.mjs) after the last published file.
The full command handles explicit compiler selection, mixed inputs, longer file lists, file writes and type checks.
Both paths use the same [structural queries](std/selector.dx) and fail quietly when a pipe closes before the complete revised source is written.
The [checkout tests](tests/local-compiler.mjs) check invalidation and the [launcher tests](tests/launcher.mjs) exercise edits without Node.

The [XML library](std/xml.dx) selects elements on a direct path from the root by namespace URI and local name.
A [feed example](.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) extracts entry titles across nested markup.
[XML tests](tests/xml.test.dx) cover deep paths, namespace changes, source spans and malformed input after the last match.

The [binary writer](compiler/binary.dx) shortens nominal type markers when the types stay private.
[Binary tests](compiler/binary.test.dx) check chunk identity and [command tests](tests/command-reachability.mjs) exchange values with separately compiled modules.
The [linking probes](verify/abi.md) check raw and optimized Wasm.

The [emitter](compiler/emit.dx) shares the code reference for each closure site while allocating a fresh environment on every evaluation.
The [pipeline tests](compiler/pipeline.test.dx) keep both forms of test suite lazy and the [closure tests](tests/lambda-inputs.test.dx) check independent captures.
[Source map tests](tests/source-map.mjs) follow each code global to its original function.

On Linux, [`dx check -`](dx) reuses a verified checkout compiler before reading the first byte of input.
[Checkout tests](tests/local-compiler.mjs) cover changes to the seed, a damaged copy, backdated dependencies and a compiler that no longer builds.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) previews hash maps and sets through `map/preview` and `set/preview`.
Each key, value or member costs one slot in the shared budget of 16.
The evaluator visits at most 64 buckets per table without hashing or comparing keys.
A sparse table can display fewer entries than fit and still reports the exact omitted count.

The [search command](tools/search.dx) reads one regular file or stdin directly without a directory grant.
It checks for NUL bytes before printing any matches and preserves split UTF-8 sequences while writing long rows.
Installed tools use a bundled command and Linux checkouts verify the compiler, tool and library inputs before reusing a cached build.
The same command walks the requested directories in order or the current tree followed by `.claude/skills` for a default repository search.
A directory list shares one pattern and reads successive regular files into the same linear memory.
After a failed read, the [launcher](dx) uses the [last published root and file](tools/repository.dx) to resume with the native diagnostic.
The [host module](tools/search.mjs) shares the SIMD scanner and case folding for longer file lists, mixed inputs, explicit compilers and profiled searches.

The [launcher](dx) shares the syntax of the seven inspection commands with offline help and the [workspace helper](tools/type.mjs).
The [request validator](compiler/session-request.dx) rejects invalid queries before reading piped source.
A direct inspection can print its usage without invoking Node.

Piped checks and inspections can now use an explicit `--workspace` directly with a packaged, supplied or verified checkout compiler.
The [launcher](dx) grants the resolved directory and the standard library.
[Checkout tests](tests/local-compiler.mjs) cover local dependency edits and diagnostics when a workspace link moves during a query.

The [evaluator](compiler/evaluation.dx) reports imported errors at their library locations and generated display failures at the start of the expression.
[Session tests](tests/launcher.mjs) check that a failed type or value request leaves the next request usable.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) shows standard dates, local datetimes, UTC timestamps, durations and UUIDs as quoted text while preserving the inferred type.
The [preview planner](compiler/preview.dx) calls the existing dX formatter inside a checked wrapper or an accessor for the selected leaf.
A nested value uses one display slot and an absent nullable value stays `null`.
[Compiler tests](compiler/pipeline.test.dx) check formatter effects and reject unrelated opaque types even when they implement `text/Display`.

For loose scripts with directory grants the [launcher](dx) checks the saved guest against its compiler and source files.
The [native runner](tools/native-command.c) receives the current permissions on every invocation.

The [dependency command](compiler/dependency.dx) uses [`reader/read-roots`](std/reader.dx) to keep nested forms and source spans without building a second list of written occurrences.
Editing and navigation still use full documents.
[Reader tests](tests/reader.test.dx) check multiple roots, shorthand fields and diagnostics after the first form.

[Function imports](.claude/skills/dx/references/wasm-interop/imports.md) can end with `:wasm/exact` to require an exact dynamic type at link time.
The [reader](std/wasm.dx) preserves this requirement through calls, global initializers and re-exports.
[Linking tests](tests/callback-recovery.mjs) distinguish a function from a subtype with identical parameters and results.

A single [expression type query](dx) can run directly in the standalone [dX command](compiler/lookup.dx).
The launcher preserves the expression as one argument and grants access to the bundled standard directory only when the caller requests imports.
The [checkout tests](tests/local-compiler.mjs) check that a valid compiler cache skips Node and a broken dependency still fails.
Interactive evaluation, `--stdio` and value execution continue to use the [session host](tools/eval.mjs).

The [Wasm reader](.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) preserves functions grouped with records and arrays in any order.
Selecting one function keeps every sibling that determines its type, including packed fields and parent links.
The [linking tests](tests/callback-recovery.mjs) pass the recovered function to an independent client and reject a provider that changes a single field width.

[Binary recovery](tools/recover.dx) reads a regular file or stdin through the script launcher without a directory grant.
The cached script and [in-memory reader](tools/wasm-to-dx.dx) use the same [source formatter and diagnostics](tools/recovery.dx).
The [launcher tests](tests/launcher.mjs) check warm file and stdin requests without Node and invalidate the script on a same-size edit to the shared reader.
WAT assembly still uses the [host](tools/wasm-to-dx.mjs).

[Channels](std/channel.dx) and [broadcast subscriptions](std/broadcast.dx) offer `peek` to inspect the next item without removing it.
The [change feed](app/shared/change-feed.dx) uses this to retry deliveries and rejects stale acknowledgements even when a worker rejoins and the label repeats.
The [loopback tests](tests/listener.mjs) check that reading a label keeps the publisher blocked until the worker confirms it.

A [Wasm recursion group](.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) can refer to any sibling function, record or array through signatures, fields and elements.
Parents still precede their children.
The reader compares references by group position, nullability and exactness and charges nested callback shapes against the signature limit.
The [callback tests](tests/callback-recovery.mjs) link independently compiled providers and consumers and reject groups that refer to a different sibling with the same layout.

The [bootstrap heap](tools/standalone.mjs) increases on large Linux hosts for compiler builds, compiler tests and inspections of compiler sources.
The [launcher tests](tests/local-compiler.mjs) exercise the memory threshold, parent limits and limits at the cgroup mount root.
Ordinary projects keep the same settings.

A [loose file check](.claude/skills/dx/references/commands/check.md) can return directly to the dX compiler after an edit on Linux.
The [launcher](dx) verifies a private compiler copy and publishes the digests of the sources that the compiler actually read.
The [launcher tests](tests/local-compiler.mjs) cover a second edit during publication, invalid UTF-8 and cleanup after failure.

The [CLI byte reader](std/cli.dx) combines short reads in a scratch page before copying complete pages into the result.
A whole-stream read of oversized stdin consumes one byte beyond the limit and leaves all later bytes for the next read.
The [stream tests](tests/stdin-lines.mjs) cover partial words, page boundaries, exact limits and failures after complete pages.

For two to four regular files the [launcher](dx) can run the dX search or selection command on each file in argument order without a directory grant.
An installation uses the bundled command and a Linux checkout can reuse one prepared by a single-input query.
The [launcher tests](tests/launcher.mjs) cover repeated files and an error after an earlier match.

The [effect checker](compiler/effect.dx) follows native callbacks from the operands of a direct throw to the corresponding handler parameters.
The [pipeline tests](compiler/pipeline.test.dx) exercise abstract and concrete callers, argument bounds and explicit returns.
The [callback model](verify/exceptions.md#callbacks-in-caught-payloads) checks that an earlier throw in another operand cannot supply an unchecked target.

The [effect checker](compiler/effect.dx) combines the possible callback results of a `try` expression and its handlers.
The [result tests](compiler/pipeline.test.dx) check both sides of a branch, returned references and the dependencies of a callback parameter.
The [execution model](verify/exceptions.md#aggregate-and-result-handlers) exercises saved and immediately invoked callbacks, including through rethrows.

[Native packages](.claude/skills/dx/references/commands/packaging.md) can reuse compiled guest code through Wasmtime’s optional cache.
Each launch creates a fresh store and applies its own grants.
The [packaging checks](tests/commands/packaging.sh) exercise repeated launches, an empty environment, invalid configuration and the `DX_NATIVE_CACHE=0` opt-out.

A [mixed Wasm recursion group](.claude/skills/dx/references/wasm-reader/groups.md#functions-with-records-and-arrays) can refer to records and arrays in earlier groups through signatures, fields, elements and parent links.
A [local tag](tests/cli-recovery.mjs) can use a stable signature even when a sibling requires a package identity.
Imports and exports of the tag still check the whole group.

The [CLI byte writer](std/cli.dx) fills the first scratch page before writing the next slice.
It retries only the unwritten suffix and reports a host error on invalid progress.
The [file tests](tests/scoped-file.mjs) exercise short writes, partial failures and path restoration during replacement.

The [effect checker](compiler/effect.dx) follows callbacks in immutable record fields through a direct `throw` and [handler patterns](.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns).
It checks all field initializers before using the record because an earlier throw can supply different values.
The [record model](verify/exceptions.md#callbacks-in-caught-payloads) compares saved, fresh and forwarded records with actual host calls.

The [constructor checker](compiler/body.dx) and [emitter](compiler/emit.dx) keep nested records and enum cases on their work lists through `ref/nullable`.
[Inference](compiler/inference.dx) reuses a single substitution when a recursive field forwards the same type argument.
The [depth checks](tests/depth.mjs) build 4,096 linked generic records and verify field order and early exits on the default stack.

A group of [structural records and arrays](.claude/skills/dx/references/types/subtyping.md) can preserve the positions of otherwise identical members for dynamic Wasm casts.
Every member and parent group must meet the same structural storage rules.
The [link tests](tests/gc-recovery.mjs) exchange objects across independently compiled modules and check the effects of changing a sibling or parent.

With `sha256sum` and `wasm-tools` on Linux an edited loose script can return directly to the dX compiler after a prior plain run.
The [emitter](compiler/emit.dx) reports the retained host functions and the [launcher](dx) validates the compiled bytes before running them.
The [launcher tests](tests/local-compiler.mjs) check an edit during compilation and a newly reachable clock import.

The [emitter](compiler/emit.dx) reads local operands directly and emits arguments already in parameter order without allocating a permutation array.
The [call tests](compiler/pipeline.test.dx) check that both ordered and reordered calls stop at an unconditional exit.

The [effect checker](compiler/effect.dx) follows callbacks inside caught enum payloads and optional fields.
A `try` can return a record, enum or immutable callback array through the protected expression or a handler.
The [execution models](verify/exceptions.md#aggregate-and-result-handlers) check every result path and throws that replace a payload during construction.

The [test runner](tools/test-compiler.mjs) shares a Wasmtime compiler configuration across ordinary listings and execution.
The [launcher checks](tests/local-compiler.mjs) verify that switching after an edit can reuse compiled code while a smaller worker heap still gets its own warmup.

An immutable non-null [function global](.claude/skills/dx/references/wasm-interop/globals.md) can require an exact function type at link time.
The [reader](std/wasm.dx) preserves this requirement when recovering imports and exports.
The [link tests](tests/callback-recovery.mjs) reject a proper subtype and a global with the same function but no exact type guarantee.

The [emitter](compiler/emit.dx) follows chains of earlier globals on an explicit work list.
The [pipeline tests](compiler/pipeline.test.dx) check the indices of shared dependencies.
The [Wasm reader](std/wasm.dx) validates a selected callback global through its entire initializer chain in tail position and the [execution tests](tests/callback-recovery.mjs) check function identity.

The [demand analysis](compiler/demand.dx) links each pending visit or definition to the rest of the traversal.
The [closure tests](compiler/body.test.dx) check that sibling expressions resume at the original frame depth and that earlier bindings still see every read.

The [Wasm reader](std/wasm.dx) preserves both `describes` and `descriptor` type indices in `wasm/type-section`.
[Binary tests](tests/standalone/wasm.test.dx) check prefix order and absolute error offsets.
[Interface and source recovery](.claude/skills/dx/references/wasm-reader.md) still reject these clauses because the recovered declarations would lose their runtime requirements.

On Linux a [plain Wasm build](.claude/skills/dx/references/commands/scripts.md) can reuse a verified loose command or module without starting Node.
The [launcher tests](tests/launcher.mjs) check separate binaries, backdated edits and damaged outputs.
[Compiler selection tests](tests/local-compiler.mjs) require the standard directory on a cache hit and reject text in place of binary Wasm.

The [effect checker](compiler/effect.dx) combines callback targets when an `if` selects between throws to the same handler.
The [execution checks](verify/exceptions.md#throws-in-expressions-and-branches) cover multiple payload positions, completing branches and a predicate that throws before either branch runs.

The [dX compiler](compiler/lookup.dx) can refresh a loose module after an edit without starting Node.
The [launcher](dx) checks the module header and the validated binary against the digests returned for this compilation.
[Integration tests](tests/local-compiler.mjs) edit an import during a build and compare the resulting record with a fresh compilation.

The [source loader](compiler/source.dx) skips the occurrence index for dependencies in one-shot builds.
The [reader](std/reader.dx) scans past an already checked initial character while retaining full validation for UTF-16 surrogate pairs.
[Source tests](compiler/source.test.dx) check entry positions and promotion of a cached dependency to the entry file.

The [analysis library](pkg/analysis/call.dx) stops treating a helper as a forwarding function when `raise`, `try/option` or `try/result` can return before its last expression.
The [call tests](pkg/analysis/call.test.dx) distinguish a return inside a nested lambda from one in the helper and cover a bare propagation stage in a pipeline.

The [Wasm reader](std/wasm.dx) uses `ref/values` for imported functions with zero or multiple Wasm results.
[Callback tests](tests/callback-recovery.mjs) check native signatures and identity after erasure and storage in a typed table.

The [compiler](compiler/body.dx) and [Wasm reader](std/wasm.dx) support exact dynamic tests and casts on concrete records, arrays and native function references.
[Recovery tests](tests/callback-recovery.mjs) distinguish a proper subtype from its parent and exercise both branch directions with null.

The [Node supervisor](app/supervise.mjs) honors shared signals even when a prior listener stops event propagation.
Cancellation during setup reaches [dX](app/supervise.dx) before the first job starts and a tied deadline wins.

The [analysis library](pkg/analysis/README.md#linking-nested-results-to-parameters) traces results through `try` and each exception handler.
The [call tests](pkg/analysis/call.test.dx) check scope, early exits, diagnostic spans and a limited traversal budget.

Declared [immutable numeric arrays](.claude/skills/dx/references/types/arrays.md) can opt into `:wasm/structural` checks alongside records.
[Recovery tests](tests/gc-recovery.mjs) exchange arrays across modules and check storage width, parent identity and recursion group position.

The [test runner](tools/test.mjs) uses the same Wasmtime heap to build the checkout documentation reader and compile its examples.
[Launcher tests](tests/local-compiler.mjs) compare the effective settings at ordinary and constrained worker budgets.

The [dX supervisor](app/supervise.dx) checks the deadline when claiming a job and before each paced launch or retry.
The [host adapter](app/supervise.mjs) arms the timer before the first claim and clears it even if registration triggers cancellation.

The [launcher](dx) sends inspections of ordinary local library files and the installed standard library straight to dX.
[Launcher checks](tests/launcher.mjs) exercise a manifest dependency and the standard namespace with Node blocked.

The [batch tests](tests/dx-test.mjs) reuse one compiled command with fresh WASI instances for the expected frames.
The full batch still runs under Wasmtime and the changing-import test still compares against separate Wasmtime runs.

The [effect checker](compiler/effect.dx) follows callbacks thrown by the arms of a `match`, including callbacks bound by a pattern.
[Generated checks](verify/exceptions.md#throws-in-matches-bindings-and-sequences) compare each arm with executed Wasm and cover a throw from the match input or a guard.

The [CSV cursor](std/csv.dx) attaches a one-based record and field to syntax and input failures on a fallible stream.
The [column filter](app/csv-columns.dx) and [tape reader](pkg/technical-analysis/tape.dx) keep the original offset or cause alongside that position.

The [effect checker](compiler/effect.dx) follows callbacks through protected `let` bindings and `do` sequences.
[Generated checks](verify/exceptions.md#throws-in-matches-bindings-and-sequences) exercise a competing throw in an earlier step and a throw after an unconditional exit.

The [Linux bootstrap](tests/bootstrap.mjs) lets launcher and compiler checks reuse Wasmtime code in the job’s own cache.
[Isolation checks](tests/bootstrap-worker.test.mjs) cover unusable cache paths and the tests still use separate homes and dX caches.

[Exact callback types](.claude/skills/dx/references/wasm-interop/references.md#exact-function-references) preserve a successful cast across parameters, locals and results.
The [Wasm reader](std/wasm.dx) keeps these types in signatures and [linked tests](tests/callback-recovery.mjs) distinguish a parent function from a proper subtype.

Short `dx fmt --check` lists can reuse the [dX preview command](tools/preview.dx) without granting directory access.
[Launcher tests](tests/launcher.mjs) check diagnostic order and failures that precede clean files.

The [Wasm library](.claude/skills/dx/references/wasm-reader/metadata.md#target-features) reads and writes ordered `target_features` metadata.
The [dX inspector](tools/wasm-features.dx) lists the declarations from stdin without running the module.

Small interactive checks can [reuse compiled code](bench/README.md#compiler-heap-sizing) from ordinary queries on Linux hosts with ample memory.
The [editing benchmark](bench/check-session.mjs) includes the Wasm recovery helper when building a temporary project.

The [JSON Lines examples](.claude/skills/dx/references/standard-library/decoding.md) report syntax errors in Unicode scalar columns.
[Chunk tests](tests/json-lines.test.dx) check split text, UTF-8, CRLF and early termination after errors.

The [effect checker](compiler/effect.dx) tracks callbacks delivered to each local exception tag, including equally named tags from different modules.
[Execution checks](tests/exception.mjs) exercise two imported tags with distinct and shared identities.

The single-source commands `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings` accept `-` for stdin.
Diagnostics and local definitions retain `<stdin>`.
Standard imports work directly and loose local imports require `--workspace DIR`.
Rename rechecks edited text against the original dependency snapshot.
The external project checks pipe a rename into a check and verify that a rejected edit leaves stdout empty.
Resident sessions use a file path to resolve imports.
Send `check-source` followed by a JSON string to `dx check --stdio FILE` to check one unsaved revision.
Append a checker query after the JSON string to inspect the same revision, for example `type --with-definition --select (atom total)`.
The next plain request reads the saved file.
Use `node bench/query-session.mjs --unsaved` to time mixed queries on the same unsaved source.
Repeated identical revisions reuse answers only after validating dependencies, including manifests and lockfiles.
Use `node bench/check-session.mjs --unsaved` to measure repeated edits against `dx check -`.

Use `dx type --with-definition FILE --offsets N ...` or `dx type --with-definition FILE --select QUERY` for paired answers in a single command.
One checked snapshot supplies both fields, including for stdin and resident checker requests.
The fields can be missing independently.
Selector replies also preserve the original UTF-16 atom spans.

The in-memory adapter exposes `detailsAtOffsets` and `selectDetails` on both the compiler and its snapshots.
Both use the same dX queries as the CLI and preserve workspace-relative definition paths.
An invalid offset leaves the last successful checking pass intact.

Batched test compilation rereads each source and shares parsed documents and UTF-8 digests with the last complete import graph when the path and text match.
Each suite checks inline namespace conflicts and builds its own declaration index.
The [changing import test](tests/dx-test.mjs) compares module bytes, input hashes and diagnostics with independent compilations after edits and recovery.

Component targets accept `bool/T` for WIT Boolean parameters and results.
Use `export/values` when the WIT function returns no values.
The [component checks](tests/component.mjs) exercise both Boolean inputs and call through a typed dX reference.
Component checks and builds reuse the same adapted core module while the compiler and dX inputs remain unchanged.
Each invocation still resolves the target and validates the current WIT packages before publishing any output.
Declare each local WIT dependency inside the selected `world` with `(depend (path "..."))`.
The [component checks](tests/component.mjs) revisit a transitive include after edits even on a core cache hit.

The compiler supplies the same one-based Unicode scalar coordinates to test listings, failure reports and source diagnostics.
Use a rebuilt compiler with the checkout's test runner.

Large test modules materialize text literals on first use and reuse each reference within the instance.
Literals used by global initializers keep direct reads at every site.
Ordinary modules and commands keep their original literal layout.

The [test host](tests/fixture.mjs) reuses compiled code with private streams and a fresh WASI instance for each runtime, ABI, signature and emission query.
Parallel Wasm runs schedule the function interface checks separately from the other runtime checks.
Depth checks still exercise Wasmtime's default stack.
[Checker edit tests](tests/check-session.mjs) compare the resident CLI with fresh compiler instances and keep separate launcher checks for filesystem errors, library roots and overlays.
The command runner, Wasm suite and clean bootstrap default to at most 16 workers within CPU and memory limits.
When multiple test workers need the same compiler and initial heap, [the runner](tools/test-compiler.mjs) starts it once without directory grants to populate Wasmtime’s cache.
An existing test record for the same compiler and initial heap can skip this step even when an input changed.
The [effect verifier](verify/effect.mjs) starts the other workers after the first compiler reply.
Use `--jobs 1` on either suite for serial execution or set `--check-jobs N` on the clean bootstrap to bound its worker pools.

The emitter indexes checked bodies by declaration offset.
The specialization checker, effect checker and emitter group generic calls by this offset and the resolved constructors of each type argument and its immediate children.
The effect checker also distinguishes callback depth and case shape.
Full comparisons preserve declaration identity and the first reusable slot in discovery order.
The [pipeline checks](compiler/pipeline.test.dx) exercise unrelated declarations at the same offset and deeper type arguments with the same outer constructors.

`dx type --sexp` renders the original atom, span, inferred type and outer arrow result directly in dX.
Its optional definition paths use the same locations as the JSON queries.
The launcher supplies display roots independently of the compiler's directory grants.

WasmGC layout lookup groups concrete types by the resolved constructor and the constructors of its immediate arguments.
Full type equality distinguishes collisions, including nested specializations with the same outer arguments.

The launcher defaults to a 128 MiB Wasmtime compiler heap for one-shot queries, test listings and test execution.
Evaluation sessions and ordinary batch workers start with 32 MiB.
For a project entry, `build --stdio` starts with 128 MiB or 256 MiB when the saved entry is at least 32 KiB.
It falls back to 32 MiB if less than 1 GiB of memory is available.
Small `check --stdio` sessions use 64 MiB by default.
On Linux hosts eligible for the 1.5 GiB bootstrap heap they use 128 MiB to reuse compiled code across project queries.
A long session can then retain more memory between edits.
The checkout builds the documentation reader with the same heap as its examples so Wasmtime can reuse one compilation.
The [standalone helper](tools/standalone.mjs) uses 256 MiB for one-shot project checks, inspections and builds when the entry spans at least 32 KiB and the host reports at least 1 GiB available.
A resident checker can also meet the size threshold with its first request.
When discovery finds a regular `.test.dx` file of at least 64 KiB outside the launcher’s compiler directory, ordinary suites share a 256 MiB heap setting for that invocation.
Documentation examples and their reader use the same setting.
A symlink to a test file cannot trigger the larger heap.
Ordinary test listings, execution and documentation collection fall back to 32 MiB when the available memory per requested worker is below 1 GiB.
Resident checks of this checkout’s compiler sources normally use 256 MiB.
Compiler test suites and bootstrap entries use the bootstrap heap.
The bootstrap heap starts at 512 MiB and rises to 1.5 GiB on Linux when at least 32 GiB is available and every visible cgroup allows unlimited memory.
On that larger tier, resident checks and public builds of regular files of at least 64 KiB in this checkout’s compiler directory share the bootstrap heap.
The [launcher checks](tests/local-compiler.mjs) exercise both sides of this threshold.
Compiler test workers keep 512 MiB when the runner has less than 1 GiB per requested worker.
See [compiler heap sizing](bench/README.md#compiler-heap-sizing) for the benchmark settings.

The [command, module and test caches](tools/artifact.mjs) store raw Wasm after a JSON metadata line.
A single SHA-256 digest covers both fields.
Within the test cache a listing can reuse an executable record, while an entry with no Wasm bytes can serve only another listing.

A successful `dx check FILE` records the source hashes reported by `check-inputs`.
The launcher checks the selected compiler, directory grants and every source digest before reusing that result.
Unused imports, library manifests and the absence of a lockfile participate in invalidation.
Failed checks, source streams and editor requests never publish a successful file check.
The [SHA-256 implementation](std/sha256.dx) reads complete blocks with [signed word getters](std/byte-array.dx) to avoid allocating an option per word.
Use `read-i32-be` or `read-i32-le` when four bytes might be missing.

Each [effect verifier](verify/effect.mjs) worker reuses a Wasmtime process with fixed directory grants for ordinary checks and replays.
The compiler starts a fresh session for each model.
The verifier groups inspections, execution and the bound check for one case before moving to the next.
Requests supply the entry source in memory and the compiler rechecks imports before reusing a reply.
Only internal batch sessions accept `inspect-source JSON` followed by one or more inspections, each prefixed with a tab.
The compiler validates the entire list before running `check`, `module`, `effects NAME` and `type LINE COLUMN` queries in order.
One line holds the individual JSON replies separated by tabs.
An unbounded module request can share the same checked source as the preceding inspection.
Only entries named when starting a batch can replace the current entry.
The [session tests](tests/build-session.mjs) cover a denied switch, a changed import and a return to the original file.
The verifier compares observed host calls and results with each model’s independent predictions.
With `--mutate`, models that make the same edit share one [compiler build](verify/effect-mutant.mjs).
Each model checks its own programs and emits a counterexample with a fresh instance of the modified adapter.
Use `node verify/effect.mjs --jobs 1` to run both the model checks and compiler builds serially.

Inherited read-only callbacks may narrow their allowed host imports.
Writable callbacks require the same effect bound in both views, including when a declaration uses a type alias.
The [checker tests](tests/check-session.mjs) revalidate the child after edits to its imported parent.

The public resident checker uses `session check` to validate requests in [dX](compiler/session-request.dx).
It preserves selector text and source overlays and rejects build and evaluation requests without closing the session.

The effect checker indexes recursive visits by maximum case depth and an order-independent key for the callback slots and case indices.
A matching key still requires exact comparison of the target, specialization and callback contents.
The [program checks](compiler/program.test.dx) exercise identical layouts with different targets in both argument orders.
The [pipeline checks](compiler/pipeline.test.dx) verify breadth-first path order.

Resident structural queries reuse unchanged trees up to the [session limits](.claude/skills/dx/references/commands/selectors.md#selector-sessions).
The [reader](compiler/span.dx) builds a line index for detailed hits and reuses it with the parsed tree.
The [selector](std/selector.dx) indexes written atoms on the second query that uses only exact atom or form patterns against a document.
For `inside`, `child` and `enclosing` steps it walks indexed candidates in source order to find matching ancestors.
An `any` query over exact patterns checks each relevant bucket once and preserves the written order of matching atoms and groups.
Indexed queries verify each spelling and preserve source order even when unrelated tokens share a hash.
Requests for forms, spans or revised source use offsets alone.
Larger scans still read and validate every selected file without displacing earlier entries.
The [selector checks](tests/select.mjs) exercise both limits, same-length edits, malformed input and deleted files.

The [reader](compiler/span.dx) prepares read-only JSON documents without copying the rendered text back into the parser through JavaScript.
[`sexp/json-view`](std/sexp.dx) writes a single S-expression directly from validated JSON, preserving duplicate keys, number spellings and the depth limit of the tagged tree.
The 64 MiB budget includes a final newline.
Near that boundary [`utf8/encoded-length`](std/utf8.dx) counts the bytes in an i64 without allocating a byte array.
The [distribution tests](tests/launcher.mjs) check exact number spellings and diagnostic offsets outside the checkout.

The structural reader compiles listings, source selectors and patches once with `selector/try-parse-request`.
The [selector library](std/selector.dx) checks that every replacement has the same file scope and keeps each replacement's original spelling.

The compiler reuses successfully checked record fields and enum cases for declarations without type arguments in the same pass.
The [member checks](compiler/program.test.dx) cover display namespaces, opaque access, data-only checks and editor reports.

The resident checker accepts `type --sexp [--with-definition] --select QUERY` for saved and unsaved entries.
The `forms` field holds the same text as the one-shot command without the final newline.
The [overlay tests](tests/check-session.mjs) compare local and standard definitions and revalidate edited dependencies.

The formatter and test runner share the [dX documentation reader](pkg/documentation/README.md) for closed Markdown fences and marked source examples.
The checkout caches this reader and the distribution includes it in `lib/catalog.wasm`.
It formats closed `dx` and `lisp` fragments in place and numbers closed `dx` examples before filtering by content.
The [compiler inventory](tests/fixtures/function-name.dx) uses `std/comment` to collect top-level function names independently of the checked graph.
The [signature checks](tests/signatures.mjs) compare those names in source order with the compiler’s own declarations.

The [test runner](tools/test-compiler.mjs) batches cold listings and documentation examples under identical directory grants.
Repeated paths keep separate source text, locations and input hashes.
The [batch checks](tests/dx-test.mjs) compare Wasmtime output for each module, listing and diagnostic with a fresh WASI instance of the same compiler.
For documentation the instance reads one block on its own input stream.

The checker reuses completed call signatures by caller namespace and spelling after resolving lexical bindings.
Body checks own their callback flags and [editor passes](compiler/program.test.dx) retain individual source reports.

The dX checker renders JSON and S-expression definition paths against the launcher's display roots.
The [position tests](compiler/position.test.dx) keep the underlying answers relative and preserve misses.
The resident checker retains successful inspections as UTF-8 bytes and revalidates every input before returning a cached reply.

The [UTF-8 codec](std/utf8.dx) handles ASCII directly and validates surrogate pairs while computing the encoded length.
Strict decoding fills a fresh packed UTF-16 buffer after validating the byte range.
`utf8/decode-lossy` emits one U+FFFD for each maximal subpart of an ill-formed sequence as described in [Unicode §3.9.6](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-3/).
Both decoders preserve a leading byte order mark and embedded NULs.
The [stream tests](tests/utf8-stream.test.dx) check original error offsets and independence from the input bytes.

The [Unicode table generator](tools/unicode-table.dx) now runs in dX.
The [command](tools/unicode.dx) checks each input digest before decoding.
Use [the launcher](tools/unicode.sh) with a local UCD directory to work offline.
It compares the generated files by default and replaces each changed file atomically only with `--write`.

Direct functions can grant either callback case of a standard result beneath consecutive standard options.
The [effect checker](compiler/effect.dx) keeps `Ok` and `Err` separate through each `Some`, including the layer supplied by an optional argument.
A returned closure can name the same cases independently of its construction.

The [ASCII helpers](std/ascii.dx) trim space and codes 9 through 13 at either or both ends of text.
Trimming and letter case conversion preserve all non-ASCII UTF-16 units, including unpaired surrogates from a host.
The Unicode table generator and documentation tools share the same trimming rules.

[Character predicates](std/character.dx) check scalar validity and the Unicode 17.0.0 `White_Space` property.
`text/trim-start`, `text/trim-end` and `text/trim` use that property and preserve unpaired UTF-16 units.
The reader, comment scanner and test-name checker share the predicate without importing the case or normalization tables.

The [dX source mapper](tools/source-map.dx) resolves instruction markers, fallback positions and unmapped gaps between functions.
Mapped builds transfer module bytes and encoded segments through linear memory in the same process that requested the build.
Mapped runs defer position lookup until a trap.
The mapper sorts requested byte offsets, resolves them in one pass over the same validated markers and renders frames in their original order.
Only frames with a source location need a path from the host.

[Wasm recovery](tools/wasm-to-dx.dx) transfers module bytes, export names and recovered text through a single 64 KiB page.
The [recovery benchmark](bench/README.md#wasm-source-recovery) measures dX processing and the complete transfer separately.

[Structural edits](.claude/skills/dx/references/commands/patch.md) support `(remove SELECTOR)` alone or alongside `(replace SELECTOR FORM)` in a patch.
Removals keep the surrounding comments and whitespace and reject token merges and newly exposed script headers.
The [selector checks](tests/select.mjs) replay mixed edits through the CLI and JSON-RPC.

The [effect checker](compiler/effect.dx) stops inferring a display row once an unresolved call has made it incomplete.
It still infers independent result rows and follows all reachable calls for permission checks and effect reports.
The [program tests](compiler/program.test.dx) count body resolutions for both operations.

Checkout evaluation, recovery and resident checks and builds select the compiler in the command process.
The [startup tests](tests/local-compiler.mjs) count launches, check complete rebuild diagnostics and protect compiler aliases from session output.
The shell rejects invalid session input and output paths before rebuilding.

The launcher uses [the dX import reader](tools/host-import.dx) after fallback validation for modules the host engine cannot inspect directly.
It decodes the full import section before reporting any functions, including those after memory64 limits and custom page sizes.
The compiler adapter, source and documentation readers, host import reader, source mapper and recovery tool use [one fixed transfer page per instance](std/transfer.dx).
`transfer/seal-text` shares the packed input as text and prevents further writes through the original handle.
The compiler and both readers validate the sealed text before accepting it, including pairs that cross page boundaries.
The [source reader](compiler/span.dx) reports invalid labels, source files and selectors separately.
The [range tests](tests/source-ranges.mjs) exercise surrogate pairs across page boundaries and isolated units in separate fields.

[Higher-order helpers](.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) can name the callback cases of a standard result beneath consecutive standard options.
Named and positional permissions select the same case, including through imported aliases.
The [resident checker tests](tests/check-session.mjs) change the selected case in a dependency without editing the caller.

[Position queries](compiler/position.dx) scan functions from the requested source when a batch refers to one file.
Callback inference still sees every checked body.
The [replay tests](compiler/position.test.dx) check repeated offsets within a token and exclude its end.

[Script checks](tests/script.mjs) share the [inference suite](tests/step-inference.test.dx) with ordinary dX test discovery.
The launcher checks both types and definitions in the same snapshot and exercises guest execution, exit status and source mapping.

[Mixed callback permissions](.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) survive consecutive standard options on direct and higher-order inputs.
The checker validates the fixed callback at the call site even if the receiver ignores it.
Only the other case can supply a row, including when the caller supplies the payload of an optional argument.

A grant on an immutable result field can select either callback through consecutive standard options.
The [effect checker](compiler/effect.dx) keeps both the field path and the case when the function passes that grant to a returned closure.
The [field tests](compiler/program.test.dx) distinguish absent options from unresolved callbacks and reject mutable paths.

[Word iteration](std/text.dx) consumes both units of a valid surrogate pair and counts an isolated surrogate as one position.
The [word tests](tests/text.test.dx) cover every surrogate value next to a separator, another surrogate or the end of the input.

[Text joins and builder snapshots](std/text.dx) copy fragments directly into packed UTF-16 storage.
Splits, replacements, line readers and indentation preserve unpaired units from host text.
An empty separator keeps each valid surrogate pair together.
The [text tests](tests/text.test.dx) exercise isolated units and surrogate pairs formed across chunk boundaries.
`text/slice-code-units` preserves every selected unit even when a boundary splits a surrogate pair.
The checked primitives `text/slice` and `text/from-code-units` still require valid UTF-16.

The [emitter](compiler/emit.dx) uses one overflow check for all fragments of a `text/format` expression.
The [emission tests](tests/signatures.mjs) exercise both the signed length limit and a sum that wraps back to zero.

The [editor checker](compiler/position.dx) finishes recording position reports before a checked snapshot becomes available for queries.
Inspecting a type cannot append reports through an earlier signature context.
Display inference skips record fields that cannot expose a callback through a visible immutable path.
The [position tests](compiler/position.test.dx) cover recursive paths, opaque records and fixed permissions on other parameters.

The [resident checker](tools/standalone-session.mjs) considers the entry size and the first request when choosing its starting heap.
If either spans at least 32 KiB and the system has at least 1 GiB available, a project check starts with 256 MiB to hold its snapshot during an edit.
Later edits keep the same worker and the [launcher tests](tests/local-compiler.mjs) check the threshold and low-memory behavior.

The [type-query checks](tests/type-query.mjs) compare batched command output with individual resident answers at the same source locations.
Raw lookups share compiled code in fresh instances and compare granted and denied reads with the Wasmtime command.

[Character classification](std/character.dx) recognizes Unicode 17.0.0 letters and decimal digits.
Each predicate links only its own table.
The [Unicode verifier](verify/unicode.mjs) compares all four character predicates over the full code point range.

[Extended grapheme clusters](std/grapheme.dx) preserve original text and half-open UTF-16 offsets.
The [rule generator](tools/grapheme-rule.dx) compiles the Unicode 17 rules into a forward scan with bounded state.
The verifier checks all 766 boundary vectors and [library tests](tests/grapheme.test.dx) exercise unpaired surrogates and long joining sequences.

[Editor type queries](compiler/position.dx) reuse inferred callback rows within a completed check.
Each entry belongs to one declaration and one caller namespace.
Queries with explicit or inferred type arguments use their own specialization.
The [position checks](compiler/position.test.dx) compare fresh and cached replies across specializations, opaque fields and edits.

The [in-memory compiler](compiler/adapter.dx) exchanges sources, signed offsets and results through one fixed 64 KiB page.
It reads 32,768 UTF-16 units or 16,384 signed offsets per full page.
The [transfer tests](tests/in-memory.mjs) split a pair across pages and reject writes through a sealed input handle.
Its [binding](tools/in-memory.mjs) preserves raw UTF-16 replies and owns the bytes returned from each build.
Rebuild an older adapter with `node tools/bootstrap.mjs --module OUTPUT.wasm COMMAND.wasm` before using it as a seed.

[Vector append](std/vector.dx) copies the occupied part of another vector in order.
The compiler uses it to assemble Wasm sections, callback bodies and declaration lists.
The [vector tests](tests/vector.test.dx) cover self-appends across growth and preserve the length seen by existing cursors.
`vector/append-range` copies an array range into a vector and checks the bounds before changing it.
The [Wasm encoder](compiler/binary.dx) copies runs of finished bytes between function references, source markers, delayed loads and hints.
The [encoder tests](compiler/binary.test.dx) check exact bytes and source offsets at the boundaries.

[Array maps](std/array.dx) apply the callback directly in ascending index order.
The [traversal tests](tests/array-traversal.test.dx) exercise changes to later elements, empty inputs and failure on the first or a subsequent call.

[Type substitution](compiler/inference.dx) reuses empty argument arrays without merging type identities.
The [recursion checks](compiler/program.test.dx) distinguish growing specializations from recursive calls that reset a type to a fixed value or an array of that value.

[Unicode case conversion](std/unicode.dx) reuses unchanged input and copies the prefix before the first mapped scalar in one operation.
Uppercase, lowercase and case folding share a filter for pages with mappings and units that may expand.
Only candidate units need a table lookup to size the result.
The [case tests](tests/unicode.test.dx) cover expansion after this prefix, contextual Greek sigma and unpaired units in foreign text.

[Unicode normalization](std/unicode.dx) checks small per-form bitsets before allocating a decomposition buffer.
The [generator](tools/unicode-table.dx) marks every block that can require decomposition, reordering or composition.
Long disordered runs use stable counting sort by combining class.
The [normalization tests](tests/unicode.test.dx) check raw host text, ordering across skipped blocks and both sorting paths.

[Pattern coverage](compiler/coverage.dx) checks a single integer or text literal directly against earlier arms when the pattern has no sibling fields.
Nested patterns still use the full coverage matrix.
The [coverage tests](compiler/coverage.test.dx) check signed limits, guarded UTF-16 prefixes and alternatives with shared suffixes.

[Launcher tests](tests/launcher.mjs) share a process for printed previews with identical imports.
The packaged checker and [standalone checks](tests/check-session.mjs) exercise the same [callback edits](tests/session-edits.mjs) and compare exact diagnostics.
Native integration schedules the long launcher and effect model groups early.

Standard options can enclose a result with independent fixed callback permissions on either or both cases.
The [effect checker](compiler/effect.dx) verifies the present payloads at calls, returns and storage boundaries even when discarded.
The [snapshot tests](compiler/pipeline.test.dx) change a single case in an imported alias and recheck the same caller.

The [JSON decoder](std/json.dx) shares one string scanner across standalone tokens, values and object keys.
It validates a plain prefix before copying it and decodes escapes into a packed UTF-16 buffer.
The [decoder tests](tests/json-decode.test.dx) cover a surrogate pair across buffer growth and the offset of an earlier unmatched surrogate.

The [source reader](std/reader.dx) recognizes a lone minus as a symbol and single decimal digits directly.
It reports an unpaired surrogate in an atom at its original offset and shares the JSON scanner for string literals.
An unfinished string still takes precedence over invalid escapes until its closing quote arrives.
The [reader tests](tests/reader.test.dx) preserve the original UTF-16 spans around decoded strings.
The [pipeline tests](compiler/pipeline.test.dx) check that an escaped surrogate paired with a raw unit in foreign text leaves later error locations intact.
[Position queries](compiler/position.dx) reject the boundary inside a surrogate pair and allow either side of an isolated unit.
[Local renames](compiler/rename.dx) and [structural edits](std/selector.dx) preserve the original UTF-16 units in comments and string spellings.
Clause selectors compare the written strings, so different escapes for the same scalar can match different queries.

A function returning a standard result under consecutive standard options can delegate each callback’s permissions to its inputs.
The [checker](compiler/effect.dx) removes one option at each `try/option` while preserving the result cases through forwarding and explicit returns.
The [effect verifier](verify/result-rows.md#independent-and-delegated-results) compares the declared bounds and inferred types with execution for both cases and each absent option.

The [effect checker](compiler/effect.dx) infers independent invocation effects for unannotated callback pairs in standard results.
Either case can hold a closure or a native `FnRef`, including a reference returning multiple values.
It follows direct constructors, immutable local aliases and explicit returns through consecutive standard options when each reachable callback can be identified.
A call through a matched local before the return contributes to construction as well as any later invocation.
The [position tests](compiler/position.test.dx) compare inferred effects on declarations and calls.
The [program tests](compiler/program.test.dx) keep setup effects on absent paths and check incomplete branches conservatively.

[Forwarding a result](.claude/skills/dx/references/language/optional-results.md) with `try/option` removes one option layer and preserves the inferred invocation effects of both callbacks.
The [checker](compiler/effect.dx) includes an early `None` in the caller’s choices unless the operand is known to be present.
The [forwardedOptions model](verify/result-propagation.md#saved-forwarded-and-native-callbacks) counts setup before and after each unwrap and exercises host calls in the caller’s absent arm.

The [effect checker](compiler/effect.dx) excludes impossible nested cases even when an earlier pattern or guard is undecided.
For example, a factory returning `None` or `Some (Some x)` never enters a `Some None` arm.
The [nestedCases model](verify/patterns.md#record-arms-and-partial-patterns) compares guard calls, setup, early returns and callback invocations against emitted Wasm.

An unknown field or payload cannot prevent a later immutable mismatch from ruling out a pattern.
The [partialPatterns model](verify/patterns.md#record-arms-and-partial-patterns) exercises both field orders, writes through mutable fields and callbacks returned from the match.

For an ordered `:or` pattern, the effect checker keeps every possible binding up to the first alternative that must match.
That alternative guarantees coverage even when an earlier alternative might supply the callback.
The [orderedAlternatives model](verify/patterns.md#case-coverage-and-ordered-alternatives) checks unknown guards, shadowed callbacks and aliases of match results against emitted Wasm.

The [effect checker](compiler/effect.dx) retains possible arms in order through the first arm that must run if reached.
An unknown pattern or guard leaves the following arms eligible and a known mismatch excludes the guard as well as the body.
The [armPrefixes model](verify/patterns.md#shared-prefixes-and-split-arms) counts setup and guard effects and checks the selected callback after a match.
A sequence of callback invocations retains every call.

When a match can return early, [both groups of arms](compiler/effect.dx) use the original order to decide which patterns and guards are reachable.
The continuing arms share one copy of the suffix and only their values flow into its local binding.
The [splitArms model](verify/patterns.md#shared-prefixes-and-split-arms) counts guard and continuation calls before invoking or discarding the chosen callback.

When the subject can have several known constructors, [effect analysis](compiler/effect.dx) checks each one against the arms in order.
Separate arms can cover every possible case and exclude the fallback.
The [coveredCases model](verify/patterns.md#case-coverage-and-ordered-alternatives) checks that an unknown nested pattern, a guard that can fail or an additional constructor can still reach the fallback.

An overlapping `:or` pattern or an alias of the subject sees just the constructors that can reach that arm.
The [remainingCases model](verify/patterns.md#case-coverage-and-ordered-alternatives) checks that a guard which can fail leaves its constructor available to later bindings.
The [checker](compiler/effect.dx) shares identical lists of cases across arms and retains each arm’s source position across early returns.

A matching guard that ends in `true` after setup can rule out later arms.
The [setupGuards model](verify/control-flow.md#guard-setup-rejection-and-fallback) checks that the setup still runs when the selected callback is discarded.
An unresolved result or a possible early exit keeps the fallback eligible.

A guard that ends in `false` can still call the host before rejecting its arm.
The checker retains that setup when the pattern can match and excludes the arm’s body from both the result and any continuation.
The [rejectedGuards model](verify/control-flow.md#guard-setup-rejection-and-fallback) compares bounds, results and host calls for both invoked and discarded callbacks.

Command builds [discard impossible match arms](compiler/fold.dx) after checking every arm.
A literal false guard excludes its arm and a literal true guard on a catch-all excludes the following arms.
[Emission checks](tests/known-branch.mjs) verify that the subject runs once and the command omits unused imports.

A guard ending in a boolean literal after `do` or `let` keeps its setup within the pattern that matched.
Command builds exclude a rejected body or omit the fallback after an unconditional success.
[Demand tests](compiler/body.test.dx) check that setup still reads its locals while dead paths supply no captures.

The [emitter](compiler/emit.dx) can turn a direct tail call to the same function specialization into a branch to a typed loop.
It evaluates changed arguments in source order before replacing any parameters.
[Recursive tests](tests/tail-recursion.test.dx) cover named arguments, captured values, early returns, reference identity and handler scope.
[Emission tests](compiler/pipeline.test.dx) check the loop and call site positions and retain calls with explicit hints.

Wasm recovery preserves a [continuation switch](tests/continuation-recovery.mjs) even when its reply is empty.
Folding a null test keeps the producer of the reference and any traps from computing it.
Dropping an operand above a live reference preserves its type and the order of evaluation.
[Round trips](tests/cli-recovery.mjs) compare these results, traps and reference identities with the original module.

[Wasm tables](.claude/skills/dx/references/wasm-interop/function-tables.md) accept an optional index type before the element type.
The default is `i32/T`.
Wide tables use `i64/T` for slots, sizes, growth and active element offsets.
[Table tests](tests/standalone/table.test.dx) cover mixed-width copies and initialization from 32-bit segment positions.
[Emission checks](tests/signatures.mjs) validate the full unsigned range and reject width mismatches at link time.

Wasm recovery carries each table’s address type through active segments, indirect calls and bulk operations.
[Reader tests](tests/standalone/wasm.test.dx) preserve the full unsigned range.
[Linked modules](tests/cli-recovery.mjs) share updates between original and rebuilt code and trap on out-of-range indices.

The [binary writer](compiler/binary.dx) attaches test locations and source digests to a completed module by copying its packed bytes.
[Custom section tests](compiler/binary.test.dx) check repeated names, non-ASCII labels, empty data and independence from the input buffers.

[Text tests](tests/text.test.dx) check that repeated reads in a test instance share the original value even when a mutable global changes.
[Compiler checks](compiler/pipeline.test.dx) compare data segments in large test suites and standalone modules.

The [test runner](tools/test-runtime.mjs) can run independent cases from a large import-free suite on spare workers.
For at least 32 emitted tests the runner requests one function table and indexes it in declaration order.
A filtered suite with an unavailable host function can omit the tests that require it.
The narrowed table uses its own declaration order and keeps module initialization intact.
Each case and property seed still gets a fresh instance.
The ordinary standalone `tests` query keeps its named exports.
The test cache uses `dx-tests-v3` to keep table indices separate from records consumed by older runners.
A compiled suite or documentation example belongs to its standard library root, even if two installations share the entry path, compiler and cache directory.
[Runner checks](tests/dx-test.mjs) compare reports, property replay and fresh state across serial and concurrent execution.

Wasm recovery uses the operand’s declared ancestry to reconstruct casts to a known record or array parent.
On a failed cast branch the value has the instruction’s source type and excludes null if the target accepts it.
[Recovery checks](tests/cli-recovery.mjs) verify both branch directions, reference identity across modules and single evaluation of the operand.

The [structural reader](compiler/span.dx) prints span records in packed batches and sends raw form offsets one page at a time.
The host slices the original source at those offsets so overlapping forms retain their exact spelling.
Source-only edits return the count and revised text without reporting individual ranges.
[Projection tests](tests/select.mjs) check quoted file names, ordered output, partial failures and closed pipes.

The [test compiler](tools/test-compiler.mjs) can warm distinct Wasmtime heap configurations together before starting multiple workers.
Preparation respects the requested job count and runs serially under memory pressure.
The [example checks](tests/doc-test.mjs) preserve locations across LF, CRLF and CR input.
Addresses and escaped examples in test strings no longer trigger a catalog build.

The [text module](std/text.dx) uses `text/format` for both signed integer widths.
Conversions and `Display` share the emitter’s packed decimal writer.
[Decimal tests](tests/decimal.test.dx) cover the signed limits, powers of ten and generated bit patterns.

The [checker](compiler/program.dx) shares completed signatures between declarations and local calls within a checking pass.
Each body keeps its own record of callback checks and helper calls.
[Program tests](compiler/program.test.dx) cover both declaration orders and isolate cursor and recording passes.

[Evaluator previews](compiler/preview.dx) read ordered bags with `bag/size` and `bag/maybe-at`.
Each occurrence consumes one of the 16 slots shared by the entire preview.
The [launcher checks](tests/launcher.mjs) cover nested bags and the exact omission count for 2,147,483,647 copies.

[Wasm recovery](std/wasm.dx) evaluates tail-call arguments and dynamic targets under the original handlers.
A labeled block passes them to a call outside the handlers.
The [recovery tests](tests/cli-recovery.mjs) check exception identity, ordinary returns and 100,000 recursive calls.

The [Wasm reader](std/wasm.dx) recovers `br_on_non_null` with external, GC, function, exception and continuation references.
A known null still requires every preceding branch operand to match the destination.
The [execution checks](tests/cli-recovery.mjs) compare host object identity, reference widening and exception propagation.

On hosts with at least 1 GiB available, one-shot checks and inspection queries in this checkout’s compiler directory can share the bootstrap heap with compiler test workers.
This lets Wasmtime reuse compiled code across an edit, a check and a focused test.
The [launcher tests](tests/local-compiler.mjs) check both sides of the file size threshold and the low-memory fallback.

[Exception recovery](std/wasm.dx) checks every `try_table` clause and emits handlers through the first catch-all in their original order.
An export selection omits tag imports used only by the skipped handlers.
The [execution tests](tests/cli-recovery.mjs) cover repeated tags, foreign exceptions and rethrow identity.

[Standard library help](.claude/skills/dx/references/commands/scripts.md) covers `text/format` and unsigned comparisons on both integer widths.
The variadic example includes its result type and required import in module help, direct lookup and search.
[Release checks](tests/help.mjs) compile the built-in examples and [catalog checks](tests/doc-test.mjs) compare the checkout and installed renderers.

The [dX reader](compiler/span.dx) formats default selector rows and patch previews in batches.
Long overlapping matches use slices of the original source at UTF-16 offsets.
JSON replies and resident queries retain their structured fields.
The [selector tests](tests/select.mjs) check output across page boundaries, removals, read failures and closed pipes.

The [lexical path argument](verify/paths.md#source-argument) establishes idempotence of `path/normalize` by induction on the current component stack.
The [path tests](tests/path.test.dx) cover 15,624 generated paths and all 65,536 single-unit components.
Run `bash verify/path-law.sh` to replay a counterexample with a mutated copy of the implementation.

The [trait checker](compiler/trait.dx) receives the method target resolver from declaration checking, specialization, effect checking and emission.
Each pass uses [private result inference](compiler/body.dx) for both explicit implementations and defaults.
An edit to an expression checker body can now reuse checked signatures and trait declarations outside its import cycle.
The [program checks](compiler/program.test.dx) trace inferred method effects through an import and the [method tests](tests/default-method.test.dx) execute both dispatch paths.

The [specialization checker](compiler/instance.dx) reuses the generic references of unchanged checked functions from one independent editor pass.
Each edit still resolves method calls and checks for growing types in the current program.
The [editor tests](compiler/pipeline.test.dx) change a caller to select an expanding default method in an unchanged dependency.

The [diagnostic walk](compiler/program.dx) checks dependencies before reporting an error in their importer.
On failure it finds the first function of each module in the independent snapshot and reuses a body only if the resolved declaration is identical.
The [revision tests](compiler/revision.test.dx) compare fresh and edited diagnostics through an import cycle.
Use the [editor benchmark](bench/README.md#editor-check-latency) with `--position` and `--large` to compare an error in the entry with the same error in a dependency.

The [test emitter](compiler/emit.dx) follows the test result through setup forms and nested `and` operands.
Short-circuit evaluation lets only the first false operand record comparison details.
Comparisons inside `or` or `!` can fail without making the test fail, so they never record operands.

The [test compiler](compiler/text-op.dx) shares the text equality loop with a prefix reader for failed comparisons.
The [writer](compiler/binary.dx) emits one set of text readers per test module that captures text.
The [runner](tools/test-runtime.mjs) asks Wasm for the matching UTF-16 length, adjusts the offset to a scalar boundary and reads only nearby excerpts.
Validation failures still include the complete report.

The [session host](tools/standalone-session.mjs) separates UTF-8 records on LF, CRLF or CR across read boundaries.
Unicode line and paragraph separators inside a string survive a [rename preview](tests/check-session.mjs) without changing the next request.
The public selector, evaluator and builder use the same framing on pipes.

The [revision planner](compiler/revision.dx) now compares the original forms recorded by the reader.
An edit between top-level forms or inline namespace members can [reuse independent checks](compiler/revision.test.dx) even when the same revision changes a function body.
The checker refreshes the edited namespaces and their importers so positions refer to the current text.
Use the [editor benchmark](bench/README.md#editor-check-latency) with `--site gap` to compare every reply with a fresh session.

A [callback factory](compiler/effect.dx) can return a plain data error before constructing its success callback.
The effect checker tracks that exit through `try/result`, `:map-error` and `try/option :error` so the caller pays for host calls in reachable error arms and guards.
The [dataFailures model](verify/result-propagation.md#data-failures-and-fallbacks) checks the factory and caller separately and runs both outcomes.
When `try/option :error` supplies an immutable record or enum, the caller can rule out patterns that contradict its known fields and tags.
The [dataFallbacks model](verify/result-propagation.md#data-failures-and-fallbacks) covers two possible failures, a successful callback and a discarded call with different arguments.
Unknown data, mutable fields and host calls made while constructing a fallback still count.
A direct `let` binding or `do` step that must propagate `Err` or `None` rules out the final callback.
A matching constructor or a local with one fully known case proves that exit.
Earlier errors and setup effects still count, and the [partialFailures model](verify/result-propagation.md#data-failures-and-fallbacks) checks that an unknown alternative keeps success reachable.

The [declaration checker](compiler/name.dx) distinguishes malformed names from names reserved for module declarations, built-in forms, operations or types.
[Diagnostic tests](compiler/diagnostic.test.dx) locate the written token and identify a conflicting qualified name when needed.
Fields, parameters and public namespace members can still use `start` and `data`.

The [search scanner](tools/search.dx) batches complete command-line rows in one page of scratch memory per scanner.
It copies the path prefix and writes the line number alongside the original bytes, then reports the number of matches.
Oversized rows, path listings and custom printers keep individual callbacks.
Use the [search benchmark](bench/README.md#cached-repository-search) to compare path listings with dense output.

The [clean bootstrap](tests/bootstrap.mjs) builds the standalone adapter while the first example warms the launcher.
The launcher then builds the other adapter alongside the remaining examples.
Both phases respect `--check-jobs` and wait for active work to finish before editing or removing sources.
The bootstrap still compares both adapters and reproduces the command from the pinned seed.

The [evaluator](tools/eval-runtime.mjs) shares a [dX-generated text reader](compiler/text-op.dx) across expressions in the same worker.
It reads full text results through one 64 KiB page and preserves every UTF-16 unit across page boundaries.
Expression instances stay fresh and nested previews still read at most 128 units.
Each compiled reply with a reachable text leaf carries the reader so evaluation can resume in a new worker after an interrupt.

The [source reader](std/reader.dx) keeps pending children in one growable array.
Each open group remembers its starting index so a closing delimiter can replace just that suffix with the completed group.
The [reader tests](tests/reader.test.dx) check child identity across array growth and shorthand fields in nested pipelines.
`reader/read-one` skips collecting the separate list of written occurrences.

The effect checker follows successful records and enum values through nested `try/result` and `try/option` expressions.
When a fallback itself uses propagation, its inner failure returns directly and its inner success supplies the outer failure.
The [nestedDataFallbacks model](verify/result-propagation.md#data-failures-and-fallbacks) checks both paths independently against the actual host calls.

[Wasm recovery](std/wasm.dx) preserves typed continuation references in tag parameters and replies.
The tag, continuation and underlying function must each be a final root in a singleton recursion group.
The [continuation tests](tests/continuation-recovery.mjs) link original and rebuilt modules in both directions and check payload and reply nullability separately.

[Wasm recovery](std/wasm.dx) recognizes corresponding callback and record types across copies of a recursion group.
The callback and its position contribute to group identity even when no field references it.
Repeated references inside a group share one resolved callback signature.
The [linker](tests/cli-recovery.mjs) and [runtime tests](tests/gc-recovery.mjs) check mismatched groups at import and indirect call boundaries.

The [emitter](compiler/emit.dx) stores an ordinary single-element array literal in a Wasm local when every live use directly reads or writes index zero in the same function.
The slot takes the declared element type so later writes can store null after a non-null initializer.
[Singleton tests](tests/array-literals.test.dx) and [trap checks](tests/literal-array.mjs) cover evaluation order, shared captures and bounds.
[Recovered continuation code](tests/continuation-recovery.mjs) can update a local through a branch and still run where stack switching cannot use GC.

The [source cache](compiler/source.dx) reuses collected namespaces for identical text at the same path and owner when neither load uses a custom resolver.
A fresh editor check can share declaration scopes for those units under the same entry.
The [revision planner](compiler/revision.dx) separately invalidates checked bodies throughout the reverse import closure, including cycles.
The [source](compiler/source.test.dx) and [revision tests](compiler/revision.test.dx) check changes to owners, resolvers, standard helpers and host permissions.

[Wasm recovery](std/wasm.dx) retains open and derived function types within ordered recursion groups.
An internal parent keeps its slot and an external parent keeps its identity even when a sibling has an identical signature.
The [callback tests](tests/callback-recovery.mjs) link rebuilt children through both declarations, check wider parameters and narrower results and keep null calls trapping at runtime.

The [loopback change feed](app/README.md#relay-file-changes-to-local-workers) keeps each delivery queued through repeated reads.
A worker acknowledges its current `Change-Id` or cancels its subscription before the publisher can refill that slot.
The [handler tests](app/change-feed.test.dx) cover lost replies, stale acknowledgements and rejoining without replay.
The [listener checks](tests/listener.mjs) drive the same state across independent HTTP connections.

[Base64 encoding](std/base64.dx) writes ASCII units into a fresh packed array and returns the finished text without copying.
The [stream tests](tests/base64.test.dx) check that reusing the input buffer and encoding more chunks leave earlier results intact.

[Named native callbacks](.claude/skills/dx/references/types/native.md) can take or return themselves and other callbacks in the same cycle.
The checker follows one layer of a declared signature at a time and still rejects cycles of plain aliases.
[Generic record checks](verify/generic-records.mjs) distinguish imported callback declarations even when the argument occupies no storage.
[Continuation tests](tests/commands/proposals.sh) bind a prefix of a named callback and return the shorter continuation across a function boundary.

[Callback recovery](.claude/skills/dx/references/wasm-reader/groups.md) now names recursive function signatures and retains each sibling's position in the recursion group.
A [recursive singleton](tests/wasm-recovery.test.dx) stays distinct from a separate callback with the same visible slots.
The [linking tests](tests/callback-recovery.mjs) also cover recursive result references through a table and reject hidden record types at dynamic casts.

[Mixed recursion groups](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can pair a record with an open or derived native callback whose signature uses earlier types.
[Independent clients](tests/callback-recovery.mjs) check that equivalent parent groups share a declaration and a different companion field prevents linking.
The [command checks](tests/cli-recovery.mjs) keep the open group during whole-module recovery and omit it when selecting an unrelated function.

[Repeated editor checks](compiler/symbol.dx) retain a scope's checked-storage flag and the locations of its implementation declarations on the second use.
Each pass still resolves the trait names against its current imports.
The [scope tests](compiler/symbol.test.dx) replace a private trait, change its signature and remove it while reusing the importing file.

[Continuation binding](.claude/skills/dx/references/wasm-interop/continuations.md#continuation-argument-inference) can now name a compatible destination through an expected type.
The checker shares parameter and result variance rules with declared native callbacks.
The [execution checks](tests/commands/proposals.sh) pass a bound continuation across a function boundary before resuming it.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) recovers `cont.bind` even when the target narrows a remaining parameter or widens a result.
It writes `as` only when the target differs from the inferred continuation type.
The [round trips](tests/continuation-recovery.mjs) preserve a dropped bind that traps and a mixed three-result resume.

[One-shot selectors](.claude/skills/dx/references/commands/select.md) can match exact atoms and forms while the reader parses the source.
Both `dx select` and the [dX span tool](tools/select-span.dx) use this path.
The reader still checks skipped files and preserves the context needed by shorthand fields.
Repeated queries reuse their original documents and token indexes.

A [suspension handler](.claude/skills/dx/references/wasm-interop/suspension.md#typing-a-captured-continuation) can now annotate its final binding with a non-null continuation type.
The compiler checks the reply inputs and native results before using that type for the Wasm handler label.
A bare name or `_` still infers the original type.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) writes a typed suspension binder when a label changes the captured continuation's signature.
The [recovery tests](tests/continuation-recovery.mjs) distinguish fresh captures from ordinary payload values and exercise nullable destinations.

[Named continuations](.claude/skills/dx/references/types/native.md#named-continuations) can refer to an inline signature or a declared callback.
They preserve their own open or final status and can share a `wasm/rec` group with the callback.
[Execution tests](tests/signatures.mjs) cover recursive jobs, generic binding and several results from a continuation returned by a callback.

The self-hosted compiler uses direct loops for lexical lookup, heap layout lookup and hashing the immediate arguments of a type.
The [binary writer](compiler/binary.dx) copies callback markers and expands each byte of a public nominal marker into four Wasm parameters.
Modules and commands can number distinct marker chunks locally when their only exports are scalar functions and linear memories.
They must also import no globals, tags or tables and pass no references across function imports.
The writer follows each exported alias to its final slot and treats a command’s last export as the scalar entry wrapper.
A local function export keeps full markers if it has a preassigned signature or recursive function types are available for interning.
An imported scalar function whose resolved type has siblings or a parent keeps full markers because its Wasm identity includes those types.
[Command checks](tests/command-reachability.mjs) link callbacks through both direct and nested groups and reject a matching layout from a different owner.
A user-defined scalar signature with no results in a mixed recursion group also keeps the full encoding because it could match a local marker.
[Layout tests](compiler/pipeline.test.dx) check that imported specializations with the same shallow hash stay distinct while aliases reuse the original type.

The [Wasm reader](std/wasm.dx) recovers standalone open continuation roots over earlier anonymous function signatures.
Equivalent open roots share a declaration, while final continuations with the same parameters and results keep their own identity.
The [recovery tests](tests/continuation-recovery.mjs) exercise construction, binding across both kinds of roots and transfer to a nullable handler label.

The reader now recovers `cont.new` when its operand is a dynamic null-only function reference.
It ascribes the nullable callback type from the continuation without duplicating the operand.
The [trap tests](tests/continuation-recovery.mjs) check that a table bounds failure precedes construction and a callback-producing call runs exactly once.

A [named continuation](.claude/skills/dx/references/types/native.md#named-continuations) can extend an open continuation with `:wasm/parent`.
The checker requires the same callback or a declared callback subtype and checks the full parent chain even for unused declarations.
It also checks parent order in an explicit `wasm/rec` group before any member reaches layout.
The [execution tests](tests/signatures.mjs) cover parent retention, widening across modules and binding in mutually recursive hierarchies.

The [evaluation planner](compiler/preview.dx) uses the public dX enum declaration to display options and results.
It shares constructor order, recursive references and the preview budget with other enums.
The [planner tests](compiler/pipeline.test.dx) exercise recursive aliases and the [launcher checks](tests/launcher.mjs) cover inactive branches and payloads hidden by the slot limit.

The [Wasm reader](std/wasm.dx) retains the declared pair type when it removes a block label from a multi-result expression.
Destructuring can then recover the result slots even when every arm returns, throws or traps.
The [execution tests](tests/wasm-sections.mjs) compare both arms of a conditional, a tail call and a null-reference trap.

The [dX search scanner](tools/search.dx) skips 16 bytes at a time with standard Wasm SIMD when no partial match is in progress.
A candidate byte, line ending or non-ASCII folded input returns control to the scalar matcher.
The [search tests](tests/search.mjs) cross every vector lane and stop at the last byte of a memory page.

The [emitter](compiler/emit.dx) can use a direct call through an internal parameter when every reachable caller supplies the same closure code.
It still evaluates the closure and passes that invocation’s environment.
An immutable alias may forward the same code address.
The [closure tests](tests/closure.mjs) cover fresh captures, a later reference to the callee and a loop that replaces the callback.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) recovers a mutually recursive pair of a function and a continuation.
It preserves their order and open flags and distinguishes a grouped function from a standalone callback with the same slots.
The [link tests](tests/continuation-recovery.mjs) check construction, switching, table calls, aliases and traps with independent clients.

The [focused Wasm runner](tests/focused.mjs) accepts `--adapter` for `continuation-recovery`, `values-recovery` and `float-recovery`.
It builds the reader and recovered modules with the same in-memory compiler.
With `--compiler` these groups reuse the compiled command and give each fixture fresh imports and an isolated instance.

A [standalone continuation](.claude/skills/dx/references/wasm-reader/continuations.md) can refer to an earlier open, derived or self-recursive callback.
Recovery preserves the callback’s declared parent and the continuation’s own finality.
The [link tests](tests/continuation-recovery.mjs) resume a child callback through a parent signature and reject widening between unrelated continuations.

The [reader](.claude/skills/dx/references/wasm-reader/continuations.md) retains declared parents of standalone continuations.
It checks the callback at every step, keeps ancestors visible through exported records and widens a child at its use site.
The [recovery tests](tests/continuation-recovery.mjs) link independently compiled providers and consumers and check the nesting limit for parent chains.

The [module cache](tools/standalone-cache.mjs) keeps one build for the bundled seed and one for another compiler per entry and export selection.
Alternating `dx select` with `dx fmt` or `dx fix` can reuse both builds while editing the compiler.
[Cache tests](tests/search-cache.mjs) check reuse across equivalent compilers and invalidation after edits to the reader or its dependencies.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/continuations.md) accepts a child-typed null for a global, table or element declared at a nullable parent continuation type.
Read-only fields may narrow along the same parent chain.
A [link test](tests/continuation-recovery.mjs) checks that a mutable global retains its declared parent type when a separate client writes and resumes a child.

[Literal text search](std/text.dx) scans a one-unit needle without allocating a prefix table.
[Tests](tests/text.test.dx) check the first matching UTF-16 offset even when the needle is one half of a surrogate pair.
Longer needles still use the linear-time prefix search.

[`vector/get`](std/vector.dx) reads a zero-based index and traps outside the current length, including spare capacity.
[`vector/maybe-get`](.claude/skills/dx/references/standard-library/sequences.md) remains available for uncertain indices.
The [emitter](compiler/emit.dx) searches local slots from the most recent binding and forwards captures from enclosing functions without allocating an option per slot.

A local or imported [Wasm tag](.claude/skills/dx/references/wasm-interop/exceptions.md#named-tag-signatures) can take its payload and replies from a named function type with `:wasm/type`.
Two positions in a recursion group keep distinct identities even if their signatures have equal slots.
The [link tests](tests/signatures.mjs) exchange exceptions between dX and independent Wasm modules and check native suspension replies.

[Tag recovery](.claude/skills/dx/references/wasm-reader/functions.md) preserves the selected function type of an exception or suspension tag.
The [link tests](tests/cli-recovery.mjs) exchange original and rebuilt providers and clients in both directions.
A [suspension test](tests/continuation-recovery.mjs) resumes the handler’s reply with the same named tag signature.

The [resident selector](tools/select.mjs) compares every file with its last successful byte sequence before decoding it again.
It checks through the end of the file on each request so a same-length edit is visible even with unchanged timestamps.
[Session tests](tests/select.mjs) cover a split UTF-8 character, invalid input, recovery, truncation and growth.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) can widen a child continuation from an immutable global and keep a narrower element segment when it initializes a parent table.
[Recovery tests](tests/continuation-recovery.mjs) copy and resume two independent continuations through a table and an array.
[Declaration tests](tests/standalone/wasm.test.dx) reject narrowing, mutable source globals and incompatible nullability.

[Maps](std/map.dx) store nullable links to entries without extra wrappers.
A missing key returns `None` and a stored null still returns `Some` from both `map/get` and `map/take`.
Use `(map/update-or-insert table key initial change)` to store `initial` on a miss or call `change` once on the current value.
The callback can change the same table before returning the final value for that key.
[Map tests](tests/map.test.dx) exercise collisions, growth, nested updates, replacement and removal.
The private layout changed, so rebuild both sides of any Wasm interface that passes maps, sets or values containing them.

A [recursive group](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can include several functions and continuations, including callbacks that never mention a continuation.
The reader keeps unused siblings in binary order because removing one changes the group's type.
[Link tests](tests/continuation-recovery.mjs) exchange the grouped continuation between original and rebuilt modules.

The [test runner](tools/test-compiler.mjs) uses the native filesystem resolver to check every cached input path.
Even a [filtered-out suite](tests/dx-test.mjs) reports a dependency moved outside the compiler's directory grant when the new file has the same contents and timestamp.

[`array/filter-map`](.claude/skills/dx/references/standard-library/packed.md#array-traversal) transforms each element once, collecting the values in `Some` and skipping `None`.
[Traversal tests](tests/array-traversal.test.dx) exercise mutations, nullable elements and long runs of skipped values.
The [selector](std/selector.dx) uses it to collect written declaration names.

[Recursive function and continuation groups](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md) can include several continuations and parent links to earlier siblings.
The [reader](std/wasm.dx) checks each continuation's callback ancestry before allowing a parent to accept a child result.
[Tests](tests/continuation-recovery.mjs) link the recovered declarations and exercise the signature limits with shared callbacks.

The [`nth` selector](.claude/skills/dx/references/commands/select.md) extracts children by written position, counting backward from the end for negative indices.
For example, `(nth (form fn filter-map) 2 1 0)` selects the name of the second parameter in [`array/filter-map`](std/array.dx).
[Selector tests](tests/selector.test.dx) check nested groups and edits whose projected children appear in a different order from their parents.

A [binding read](compiler/emit.dx) now specializes its type only for a local with nullable storage.
[Projection tests](tests/projections.test.dx) cover null, non-null and function references loaded from a pattern.
[Generic substitution](compiler/inference.dx) traverses argument arrays directly while retaining [fresh identities](compiler/signature.test.dx) for recursive growth checks.

[Direct position queries](compiler/symbol.dx) can share callee and member resolutions outside the queried file.
A resolution that reports an answer through an import remains specific to the cursor.
[Program tests](compiler/program.test.dx) cover that distinction for a circular import and a local type alias.

[Function reference tests and casts](.claude/skills/dx/references/types/casts.md) accept `funcref` and `non-null-funcref` targets without requiring a signature.
The [Wasm reader](std/wasm.dx) preserves nullability when recovering these instructions.
[Recovery tests](tests/callback-recovery.mjs) check that a cast evaluates its operand once and traps on null before the next host call.

[Function cast branches](.claude/skills/dx/references/wasm-reader.md) can consume a typed callback or a null-only reference when the instruction declares an erased source.
The reader preserves the declared type and the remaining nullability on a failed cast.
The [callback checks](tests/callback-recovery.mjs) exercise a literal function and a host call through both branch instructions.

## Implementation notes

Use `dx type --sexp FILE --select QUERY` to pipe checked types into structural selectors.
Each match includes its quoted spelling, original UTF-16 span and type from one snapshot.
An outer arrow also exposes its result before any effect bound.
Add `--with-definition` to include the resolved location.
The [CLI tests](tests/type-query.mjs) cover stdin, paths with spaces, missing answers and queries over the result.
Position queries skip projected callback inference for records proven to contain only data.

Use `(name (form fn))` to query public function name atoms in one pass, including generic declarations.
The outer `name` selector accepts queries that return groups, including enclosing scopes.
It shares name extraction with named form matches and the CLI’s structural metadata.
[Unsaved checker queries](tests/check-session.mjs) preserve the original atom offsets and checked patches change only the selected tokens.

The [callback field tests](tests/callback-recovery.mjs) exercise standalone open and derived functions stored in records and arrays.
Recovery preserves the declared type across construction, nullable reads and updates by an independent client.
Immutable fields can narrow to a child callback in a derived layout while mutable fields remain invariant.
Callbacks in the same recursive group as their record retain separate rules.

Active element segments accept an optional reference type between the offset and the entries.
The compiler validates the entries against that type and the segment against the table before emitting the declared segment type.
A typed table call can request a related named signature and the runtime checks the selected entry.
The [callback table tests](tests/callback-recovery.mjs) compare original and rebuilt providers and consumers, including shared updates, active and passive initialization, tail calls and traps.

Callback globals retain their declared function type when the initializer is a child.
The reader emits explicit widening for initializers and assignments and keeps reads of open and derived globals at their declared type.
The [callback global tests](tests/callback-recovery.mjs) link original and rebuilt modules, update a shared mutable cell and reject narrowing on initialization, read or write.

The reader preserves named callback subtypes in parameters and results, including nested callbacks and multiple results.
The [boundary tests](tests/callback-recovery.mjs) link a separate provider and client before and after two recovery passes.
Equivalent derived types share a declaration only when their parent chains agree.
An import cannot hide a nominal record in an ancestor by widening its parameter in a child signature.

Named function types support `:wasm/parent Base` and `:wasm/open :wasm/parent Base`.
The checker resolves ancestors in their declaring namespaces and checks parameter contravariance and result covariance across the native slot lists.
Use `(as Base child)` to widen a typed reference explicitly.
The emitter orders parents before children and rejects the reverse order in explicit recursion groups.
The [independent Wasm client](tests/cli-array-recovery.mjs) imports a child as its parent and exercises direct and indirect calls.

Named function types accept a trailing `:wasm/open` on both public and private declarations.
Functions annotated with `:wasm/type` and their typed references retain the non-final root.
The [linking test](tests/cli-array-recovery.mjs) calls both through an independent Wasm client and rejects a final function with the same signature in the open import.

Known function references and typed nulls can call a parent signature through declared subtypes with wider reference parameters and narrower reference results.
Recovery checks each edge for parameter and result compatibility, equal arity and a non-final parent.
Every argument must fit the parent’s parameter before it widens for the child.
The callback tests check argument evaluation order and side effects before a typed null traps.
Ordinary calls keep the parent’s static result types.
A tail call checks the parent’s results against the caller before forwarding the child’s results in one step.

The reader preserves standalone open and derived function declarations for local callbacks.
The [callback tests](tests/callback-recovery.mjs) cover nullable locals, explicit widening at assignment and ordinary and tail calls through a parent.
The reader checks the declared edges and charges ancestor signatures against the callback expansion limits.
Whole-module recovery retains unreferenced open functions while selected recovery only names reachable declarations.
The [CLI tests](tests/cli-recovery.mjs) link a re-exported open import to its original provider.

Multi-value tail calls check every result slot against its destination.
The reader binds the call once and widens each reference independently.
The native emitter forwards those results directly when the bindings stay in order and the conversions require no instructions.
Reordered, repeated or computed fields keep the normal lowering path.
A known null callback or incompatible table entry cannot hide an invalid tail result signature.

Recovery checks a single `return_call_ref` result with the same assignment rules as a direct tail call.
A known null still needs a compatible result even though invoking it traps.
Widening a concrete record or array to its abstract heap uses static type ascription so the call stays in tail position.
The `callback-recovery` checks compare the rebuilt instructions, returned values and null traps with the original modules.

Branch table recovery checks the original stack against each destination, including the default.
Equal arity is required but reference slots may have different supertypes.
The reader emits each destination’s conversions separately and preserves the order of operand and selector evaluation.
The `gc-recovery` checks compare both label orders, loop backedges, function exits and mixed results with the original modules.

Resident sessions accept `patch` with one or more `(replace QUERY FORM)` or `(remove QUERY)` clauses on disk or after `check-source JSON`.
Each preview reuses the indexed entry for selection and checks all edits together with the original library resolver.
A preview shares validated source text and parsed imports and uses a separate incremental checking pass.
Only successful replies whose reads all belong to the original snapshot enter the session cache.
New imports are loaded again on every preview until the original graph also watches them.
The response contains the complete revised source on success or a diagnostic on failure.
The original snapshot stays available after either outcome.

Resident checker sessions accept `rename POSITION NAME` on saved and unsaved entries.
A successful reply contains the full revised text in `source` and does not change the file or the current revision.
The compiler replays the edit with the prepared graph’s namespace resolver and dependency texts.
Both saved and unsaved previews reject binding capture even if the types agree.

`dx select --source` writes the complete patched text to stdout for a single file or stdin.
It emits nothing on no match or failure and can type-check a revision with `--check` before printing it.
`dx fix -` and `dx fmt -` let a script repair delimiters and format dX without writing intermediate files.
The installed command checks pipe source through repair, rename, patching, formatting and checking.
The [repair pass](std/formatter.dx) recognizes a column-one `test` with a quoted name as a new declaration.
The [formatter tests](tests/formatter.test.dx) distinguish a named test from an ordinary call and preserve intervening comments.

Use `dx select --check` to validate a structural patch before previewing it or `--check --write` to apply it to one file.
The compiler checks the complete revision under the entry’s own name with its original import resolution.
Use `--workspace DIR` to grant access to sibling libraries.
The original file can contain a type error that the patch repairs.
A failed check produces no edit records and leaves the file unchanged.

An irrefutable arm with a literal `:when true` ends the reachable part of a match for host effects.
Earlier branches and subject evaluation still count, even when the guarded arm returns a callback and an earlier arm continues.
The [catchAllGuards model](verify/control-flow.md#guard-setup-rejection-and-fallback) checks both boolean inputs across 256 programs with early returns, discarded closures and setup calls.

The host effect checker ignores bodies guarded by a known `false` even when the subject is unknown.
It still checks the subject and computed guards for calls, including expressions that end in `false`.
The ordinary type checker still checks unreachable bodies.
The [unknownGuards model](verify/control-flow.md#literal-and-unknown-guards) compares both input values across 96 programs, including early returns and discarded callbacks.

When selecting nested arms for a known input, the host effect checker skips literal `false` guards and accepts literal `true` after the pattern matches.
It also handles those guards on captured values and invocation arguments in returned closures.
A computed guard such as `(do (ask) true)` can call the host and stays in the ordinary effect walk unless its pattern is proven to fail.
The [literalGuards model](verify/control-flow.md#literal-and-unknown-guards) compares 326 programs with emitted Wasm.

The host effect checker follows nested constructor patterns through immutable record fields by declaration identity.
Reordered fields and overlapping alternatives select the first proven callback even when a returned closure performs the match.
Unknown or mutable fields cannot establish a constructor from its initializer.
Continue checking later fields for a definite mismatch even after an earlier field is unknown.
A later successful test still leaves the earlier field undecided.
The [recordArms model](verify/patterns.md#record-arms-and-partial-patterns) checks 320 programs against emitted Wasm.

Nested enum matches keep their inferred host effects through `:as` aliases.
For overlapping `:or` alternatives the checker retains the original binding tokens shared by the guard and body.
An unresolved alternative can still supply a callback, while a definite match rules out every later alternative.
If a guard rejects those bindings the next arm runs without retrying the alternatives.
The [aliasedEnumArms and alternativeEnumArms models](verify/patterns.md#nested-enum-arms-and-dispatch) exercise 640 programs across direct calls, captured messages and repeated invocations.

Returned closures can defer unguarded nested enum matches on immutable captures or their own inputs.
The checker keeps argument setup immediate and checks each invocation against its own message.
The [delayedEnumArms and dispatchedEnumArms models](verify/patterns.md#nested-enum-arms-and-dispatch) compare 240 programs with host calls at runtime.

The host effect checker selects the first proven arm of a nested enum match using constructor identity and declared payload positions.
A missing child summary or a guard with an unresolved result prevents it from assuming that an arm matches.
The [nestedEnumArms model](verify/patterns.md#nested-enum-arms-and-dispatch) checks 80 programs with two callback positions separated by a scalar.

A declared callback row on a returned closure now follows nested options to the selected result case.
A known absent option or data case contributes no callback invocation and an incomplete summary stays unresolved.
For an unguarded nested constructor match on a captured optional result, the checker infers separate construction and invocation rows.
For optional results, the checker follows complete singleton cases through the pattern in source order.
It keeps the union of possible arms when a guard or incomplete evidence prevents a decision.
The [nestedFallbackRows model](verify/optional-callbacks.md#nested-fallback-rows) checks 160 programs with a host fallback and counts setup and invocation calls.
The [delayedResultRows model](verify/optional-callbacks.md#nested-options-and-delayed-results) compares invocation and discard across 320 programs and checks byte equality between inferred and declared variants.

A parameter can bind a [callback row](.claude/skills/dx/references/language/helper-bounds.md#named-rows) in one result case beneath consecutive standard options.
The opposite case must carry data.
Type queries retain both wrappers and mark the callback with the original parameter position.
Concrete calls keep the nested cases separate so the checker distinguishes argument evaluation from callback invocation.
For immediate calls, the [omittedResultRows model](verify/optional-callbacks.md#nested-options-and-delayed-results) checks implicit option construction and explicit defaults against 160 executable programs.

[`range-set/maybe-at` and `range-map/maybe-at`](.claude/skills/dx/references/standard-library/ordered.md#sparse-ranges) select a normalized interval by zero-based position in constant and logarithmic time respectively.
Both return `None` outside the collection.
The [preview planner](compiler/preview.dx) uses the same indexed operations for intervals and ordered trees.
Each endpoint and map value shares the existing display budget and the outer length counts normalized intervals.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) shows persistent ordered trees in ascending key order.
The preview uses `rb-tree/size` and `rb-tree/maybe-at` so repeated keys contribute to the total without expanding the tree.
Keys and values each consume one of the 16 shared slots before their nested contents.

Mixed unary pipelines with fixed signatures support up to 1,024 stages.
The checker resolves functions from the outside in and checks each argument in evaluation order.
The emitter saves pending direct calls, callback references, counted repetitions and lifted closures on an explicit stack.
The [depth benchmark](bench/README.md#pipeline-depth) checks 21 boundary modules and compares 168 smaller programs with a baseline.

Pipelines repeating one eligible unary name reuse the [iterative call checkers](.claude/skills/dx-compiler/references/lookup/imports.md#checking-pipeline-stages).
The [depth benchmark](bench/README.md#pipeline-depth) checks both compiler entry points and executes the generated modules.

An [`apply` stage](.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) invokes the incoming function with only the written arguments.
The bare stage supplies no arguments.
Checked calls expose the callee signature at `apply` and the result type at `|>`.
The flow reader recognizes computed callees and follows type annotations to the checked source ranges.
The `pipelineApply` effect model exercises 48 programs with zero or one argument.

The [pipeline effect models](verify/control-flow.md#pipelines-and-early-exits) compare reports, bounds and ordered host calls for 576 programs.
The checks cover discarded inputs, mapped errors and option fallbacks and execute a witness for each deliberately missed effect.

The [flow checker](pkg/README.md#running-the-flow-rules) accepts explicit `NAME=PATH` mappings under a single granted directory.
It validates the command-line mappings before reading files and checks source digests under their original snapshot names.

The flow checker follows immutable local callback aliases through their checked bindings.
Each rule summarizes a lambda once and uses the supplied arguments of each invocation independently.
Explanations distinguish the original lambda definition from the call site.

The flow checker traces unchanged arguments through immediately applied lambdas in `apply` and pipelines.
Every result path must reach the same checked parameter binding.
Explanations retain both the invocation range and the original lambda range.

[Pipeline stages](.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) accept a unary inline lambda.
The checker applies the lambda directly to the incoming value, preserving argument inference and callback effects.
Type queries on the keyword of an immediately applied lambda show its checked signature.

The [flow checker](pkg/analysis/README.md#linking-nested-results-to-parameters) resolves chains of direct helpers that return one parameter unchanged.
Each rule builds its own return slots so explicit annotations stop only the corresponding rule.
Recursive dependencies, ambiguous return paths and omitted forwarded arguments leave the enclosing helper unresolved.

The [call reader](pkg/analysis/call.dx) reconstructs intermediate pipeline results from the entry source.
Flow searches and diagnostic checks distinguish results by both UTF-16 offsets because consecutive stages can share their start.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) previews public record fields in declaration order and enum payloads in constructor order.
Recursive values reuse the enclosing type’s accessors, including nested JSON values and reader forms.
Generated accessors share the 16-slot budget with nested containers.
Opaque record and enum layouts remain hidden.

[Generic layout checking](compiler/growth.dx) skips cycle detection when every wrapping edge ends at a node without successors.
The [layout benchmark](bench/generic-layout.mjs) compares shared and independent leaves with chains and cycles.
For other graphs the checker searches directly for a single wrapping edge and shares one strongly connected component index across multiple edges.
Checking the original edges in order preserves the first diagnostic even when the index visits nodes in a different order.
The [graph tests](tests/digraph.test.dx) compare mutual reachability on all 512 directed three-node graphs and exercise a 20,001-node chain and cycle.

Use `dx type --select` with an `(atom |>)` selector to inspect each written pipeline’s result.
Wide integer arithmetic accepts pipeline inputs and reports its low and high words as a pair using the visible namespace alias.
Memory instruction signatures include the checked runtime operands with their address widths.
The memory name, offset, alignment and any lane index are compile-time inputs.

[SIMD operations](.claude/skills/dx/references/numerics/simd.md) accept the incoming pipeline value as their first operand.
Type queries show the checked runtime inputs and result.
Literal lane indices and shuffle masks remain instruction immediates.

[`dx type`](.claude/skills/dx/references/commands/types.md) shows specialized signatures at the names of checked array reads and writes, text operations and scalar arithmetic.
Ordinary calls and pipeline stages share the same query path.
An intrinsic has no source definition, while an identically named function in a local namespace keeps its own declaration.

The [clean bootstrap](tests/bootstrap.mjs) chooses up to 16 workers based on available CPUs and a budget of one GiB of available memory per worker.
Use `--check-jobs N` to override the limit for example and adapter builds, independent checks and native command groups.
Each pool starts at most one worker per task.
Use `--check-jobs 1` to isolate failures within these pools.
Each suite gets its own temporary directory and dX cache.

`dx eval` previews growable vectors using `vector/length` and `vector/maybe-get`.
The reported length counts appended elements and the shared display budget applies to nested vector elements.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) displays standard lists in order as `(list item ...)`.
Each element shares the 16-slot budget with nested containers.
The evaluator checks the next tag for truncation and omits the total length so it never scans the remaining tail.

[First-argument pipelines](.claude/skills/dx/references/language/pipelines.md#first-argument-pipelines) accept bare function names and calls with trailing arguments.
An explicit stage such as `(|> value ((id i32/T)))` checks like `((id i32/T) value)`.
Type holes, labeled arguments and editor queries use the ordinary generic call rules.
Pipelines accept indexed array reads, array lengths, text slices, UTF-16 code unit reads and qualified binary arithmetic.
Use `(get field)` to project a record field and `(with {field value})` to update a copy.
Pipeline stages `try/result` and `try/option` propagate failures from the nearest function or lambda before later stage arguments run.
Their `:map-error` and `:error` arguments run only on the corresponding failure path.
The reader recognizes shorthand fields in an update stage while leaving map arguments in other stages unchanged.
Resolve namespace aliases before selecting an intrinsic so a local namespace can still define its own `array/length`.
The checker handles `(|> input f (g x))` as `(g (f input) x)` using ordinary call inference and effect checking.
The [runtime tests](tests/pipeline.test.dx) cover input evaluation, early return, callbacks, parameter defaults and nested generic inference.
General pipelines accept up to 128 stages.
Chains of fixed unary functions and repetitions of an unconstrained generic identity signature accept up to 1,024 stages.
Both bare and parenthesized unary names qualify.
Keep the compiler and standard library buildable with the pinned seed before using new syntax in their sources.

The in-memory adapter accepts sequential document changes via [snapshot.withChanges](README.md#compile-dx-in-memory).
The pure [text change API](std/text-change.dx) checks each half-open range in the preceding revision using zero-based UTF-16 positions.
Each ranged edit copies the retained prefix, replacement and suffix directly into one packed buffer.
An isolated surrogate from foreign text occupies one column and an edit may join two isolated units into a pair.
Whole replacements reset the document and invalid ranges fail the batch without affecting the previous snapshot.
A snapshot and its descendants share one syntax cache for the last successfully loaded source graph.
Checks and builds reuse parsed documents only when both the path and text agree.
A failed load leaves the last complete graph available for recovery.
Related editor snapshots also share one independently prepared baseline with the same reuse rules as the resident checker.
When the plain source loader retains the entry document and every resolved unit, the [editor](compiler/pipeline.dx) can reuse that entire baseline.
This avoids rechecking a program after an edit outside its import graph.
After an undo, a reparsed file can also match the baseline by its path, exact text, namespaces and resolved imports.
The editor keeps only the current independent baseline even when an older revision returns.
Edits to free functions, type aliases and plain record fields across several files can reuse checked functions outside the changed files and their reverse imports.
Field edits require an unchanged written record header without generic parameters or modifiers.
If an affected namespace contains a `wasm/rec` group, a field edit requires independent preparation.
The loader keeps each file’s inline namespaces together and the planner compares their declarations in source order.
A single reverse traversal from all edited files visits shared importers once.
The checker compares written forms in order and ignores comments and separators between declarations at file or namespace scope.
A changed declaration count, header, type alias or field list requires ordinary checking of the affected units.
So does an edit to a function with an inferred result.
The checker expands packed traits before testing for reuse and builds the final symbol index once on a successful edit.
After a successful recording the editor can retain one summary of changed headers, eligible declaration identities and entry specialization.
This summary can support later isolated checks without becoming a source of checked bodies or emission metadata.
When the same graph returns, the editor still checks exports because a previous cursor query may have skipped them.
A subsequent plain module or cacheable command can request a full recording for the current graph and symbol index.
When a planned edit lacks a current recording or usable prior build, the checker can reuse independent function bodies before or after verifying the edit.
It invalidates changed namespaces and their importers before comparing declaration identities.
The build checks exports, excludes passes with predicted call targets and retains no new baseline above the cache limit.
Replacing the independent snapshot clears the summary.
Plain module builds from related adapter snapshots use the same revision planner with a separate baseline.
The adapter keeps only a successful independent check without call target predictions and emits fresh Wasm for every build.
The [snapshot benchmark](bench/README.md#in-memory-document-edits) measures a full edit and check with standard imports.
Each ranged edit currently rebuilds the line index for its input.

Each compiler source builds its [line index](std/line-index.dx) on demand.
A resident checker reuses the index with the parsed document while the path and text are unchanged.
The same index supplies one-based Unicode scalar positions for diagnostics and zero-based UTF-16 positions for source maps.
The index checks neighboring entries before falling back to binary search for distant positions.
The [definition benchmark](bench/README.md#batched-definition-locations) checks repeated lookups after a long comment prefix.

When an aggregate result depends on a predicate call, the [host effect checker](#row-polymorphic-host-effects) can select a branch if every known target returns the same boolean literal.
This includes named functions, inline lambdas and predicates ending in a literal after setup.
An early return can bypass the literal and prevents that proof.
The [filter model](verify/traversals.md#folds-filters-predicates-and-search) checks callback identities and the calls made while constructing and filtering the input.

The [host effect checker](#row-polymorphic-host-effects) follows callbacks through `list/take` and `list/drop` with known inputs and literal counts.
A helper can compare a known count with a signed integer literal and pass a positive count minus one to its recursive step.
A shrinking input still has to justify the recursion.
Unknown counts retain both possible branches and setup effects still apply.
The [slice model](verify/traversals.md#slicing-concatenation-and-reversal) compares the selected callbacks with executed Wasm.

The [host effect checker](#row-polymorphic-host-effects) follows callback groups through `list/concat`.
A nested fold can work on an element type of the enclosing collection.
A forwarding lambda preserves the named helper’s parameter slots even when arguments are reordered.
The [concatenation model](verify/traversals.md#slicing-concatenation-and-reversal) compares each selected element with an append chain and a fold over independently ordered groups.

The [host effect checker](#row-polymorphic-host-effects) tracks callbacks through `list/reverse` and equivalent folds.
A fold can grow an immutable accumulator while consuming known children of its input.
Invoking the reversed head requires only the last callback’s permissions, while setup calls still count.
The [reversal model](verify/traversals.md#slicing-concatenation-and-reversal) checks every position and one past the end with both inline and named steps.

The [test runner](tools/test-compiler.mjs) verifies cached inputs before filtering names.
It skips Wasm decoding for a cached suite without matching tests.
When excluded tests are the only users of a missing host function, the runner can cache one narrowed module per saved suite alongside the full record.
The narrowed record must match the requested filter and pass the same input checks.
An unresolved import still required by the selected tests or by startup reports its kind, module and symbol before instantiation.
The [command tests](tests/dx-test.mjs) check that a matching run repairs a broken payload and that a filtered run still diagnoses missing dependencies.

The host effect checker tracks optional callbacks returned by a search such as `list/find`.
A recursive search may continue when the next input is a known child of the matched value.
Unknown tails and repeated inputs still prevent a proof.
The [search model](verify/traversals.md#folds-filters-predicates-and-search) distinguishes invoking an element inside the predicate from invoking the selected callback later.

The host effect checker follows transforms that invoke callback elements in `list/map` and predicates passed through `list/any`, `list/all` and `list/filter`.
It distinguishes a direct call inside the traversal step from storing a callback for later.
Setup calls still count when the list is empty.
The [traversal models](verify/traversals.md#folds-filters-predicates-and-search) check mapped values in order and compare possible host effects with actual calls under several predicate thresholds.

The host effect checker follows inline and saved steps through `list/fold` and `list/for-each` over finite lists of callbacks.
It checks the body with the element supplied at each invocation.
An empty traversal skips the step, while invoking a callback from an unknown tail still requires a proof.
The [traversal model](verify/traversals.md#folds-filters-predicates-and-search) compares named, inline and saved steps with Wasm execution.

The host effect checker follows finite chains of enum payloads through immutable constructors and known branches.
Repeated `list/tail` calls can select a callback at any known position without requiring the effects of its siblings.
The [list model](verify/traversals.md#delayed-payloads-and-list-tails) checks both branches of a choice between equal-length lists with different closures.
Cached case depth rules out unequal shapes before comparing their contents.
Recursive construction and substitution of unknown tails retain conservative checks.

A helper such as `list/prepend` can forward a callback unchanged into an immutable enum payload.
The host effect checker follows immutable aliases and argument positions through generic helpers.
The [effect model](verify/traversals.md#delayed-payloads-and-list-tails) compares direct constructors with helpers that reorder their inputs.

The host effect checker separates constructing a list of closures from invoking its head.
A direct lambda in the final returned enum constructor keeps its lexical bindings until the caller invokes it.
Other arguments still run during construction.
The [effect model](verify/traversals.md#delayed-payloads-and-list-tails) compares list heads and independent payloads with actual Wasm calls.

[Callback rows](.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) support immutable recursive data such as `(list/T i32/T)`.
Optional callbacks can infer a row over these values and written helper contracts can carry them between calls.
The [effect model](verify/helper-rows.md#event-callbacks-and-enum-errors) checks closures and native references over a recursive enum.
The [editor checks](tests/check-session.mjs) change a dependency from plain recursive data to a type carrying a callback and back.
They also compare inferred types, runtime host calls and missing permissions for `list/map` and `list/filter`.

Packaged offline help uses [a dX Wasm module](pkg/catalog.dx) to select declarations and render plain text and S-expressions.
The module imports no host functions.
It matches exact symbols and searches qualified names and Markdown with Unicode lowercase mappings before formatting matching signatures.
Offline help in a fresh checkout loads a [JavaScript fallback](tools/checkout-catalog.mjs) only for declaration queries so help works before the first compiler download.
The distribution omits this fallback.
The [launcher checks](tests/launcher.mjs) compare both complete S-expression catalogs with a missing compiler path.


Use `(comment/fields source start :limit 3)` to read a function's head, name and parameter list.
The [documentation checker](pkg/documentation/check.dx) uses this after scanning complete top-level forms to avoid reading each function body twice.
A limited read validates only the requested fields.
The [field tests](tests/comment.test.dx) distinguish an unfinished field from an unread suffix.


Run `tools/check-docs.sh` to check public documentation in maintained modules.
Pass relative module paths to shorten the feedback loop or use `--list` to inspect the inventory.
The [pure checker](pkg/documentation/check.dx) reads declarations after a script shebang and keeps source line numbers.
The [tests](pkg/documentation/check.test.dx) cover parameter names, Markdown fences and tags that share a prefix with flow annotations.

The Wasm reader recovers function imports and indirect calls that take a callback from the same [function group](.claude/skills/dx/references/wasm-reader/groups.md).
The [boundary checks](tests/callback-recovery.mjs) link a recovered client to an independent provider and reject private record types nested inside callbacks.
Cached groups count toward both signature limits, so resolving inner types first cannot bypass either check.

Recovery retains [groups of function types](.claude/skills/dx/references/wasm-reader/groups.md) in binary order.
Members can refer to one another in either order when the references form no cycle.
Selecting a single export preserves every sibling type while omitting unused bodies.
The [callback tests](tests/callback-recovery.mjs) link independent providers and consumers, reject swapped slots with identical signatures and check that equivalent groups share declarations.

Use `(table/call slots i [i32/T] i32/T :wasm/type Step 40)` to select a [named callback](.claude/skills/dx/references/types/native.md) in an erased function table.
The annotation also works on `table/call-values`.
Recovery retains the named type and checks the written argument and result types.
The [mixed table tests](tests/cli-array-recovery.mjs) check both directions of a runtime signature mismatch and distinguish a single unit from zero results.
A literal anonymous callback requires matching written operands, stable signatures and storage without checked callback fields.
This explicit dispatch retains the effects of an indirect call.
An inferred or named call on a typed table still checks compatibility with its element type.

Recovery preserves ordinary and tail calls through a table of [named callbacks](.claude/skills/dx/references/types/native.md).
The [dispatch tests](tests/cli-array-recovery.mjs) exercise imported functions returning zero, one or several results.
Calling a named table entry with a distinct ordinary signature still traps before invoking the host.

Use `:wasm/type` on [function imports](.claude/skills/dx/references/wasm-interop/imports.md) to preserve a named callback's group across modules.
The annotation works with `import/fn` and `import/values` and retains host effect checks.
The [linking tests](tests/cli-array-recovery.mjs) call a grouped import alongside an ordinary import of the same signature and reject swapped providers.

Bind a concrete function to a [named native callback](.claude/skills/dx/references/types/native.md) with `(fn empty [] (Nullable extern/T) :wasm/type Read (ref/null extern/T))`.
The checker requires matching parameters and results.
Use `ref/func` for a single native result and `ref/values` for zero or multiple results.
A named export follows the declared result convention while ordinary dX calls continue to return unit or a pair.
The [native result checks](tests/cli-array-recovery.mjs) distinguish zero results from a single unit, count side effects and preserve a 64-bit integer beyond JavaScript's safe integer range.
The [recovery tests](tests/cli-array-recovery.mjs) exercise both group orders and select the function and its record constructor independently.

A record and its callback can now appear in either order in a two-member WasmGC group.
A leading callback can also take its own record as a parameter.
The [mixed group test](tests/gc-recovery.mjs) checks that opposite layouts remain distinct in one module.
The [CLI checks](tests/cli-array-recovery.mjs) link the original and recovered exports against matching clients and reject clients expecting the opposite order.

Use [named native callbacks](.claude/skills/dx/references/types/native.md) to keep a record field's function signature in an explicit WasmGC recursion group.
Recovery preserves an independent callback after its record and distinguishes it from an ordinary signature with the same parameters and results.
The [linking tests](tests/cli-array-recovery.mjs) invoke both signatures through an independent client and repeat the grouped call after selecting one export.

Use [`(wasm/rec [First Second])`](.claude/skills/dx/references/types/recursion.md#explicit-wasmgc-recursion-groups) to keep independent records, declared arrays, callbacks or continuations together in binary order.
Selecting a single export preserves its complete group, including members that have no incoming field references.
Ordinary dX declarations continue to use automatic grouping.

For [custom descriptors](.claude/skills/dx/references/types/recursion.md#custom-descriptors), declare the forward link once with `:wasm/descriptor`.
The compiler derives the reverse link and requires the pair to be either both open or both final.
A descriptor can have its own descriptor later in the group.
A parent and child must agree on each role and their corresponding members must have the same immediate parent relationship.
Parent pairs can appear in the same recursion group as their children or in an earlier group.
Construct a described record with `(new Row 42 :wasm/descriptor (new Info 7))`.
The descriptor follows every field in source order and must be exact for the declared pair.
A fresh allocation supplies its exact type directly.
An exact annotation can identify the record in a named constructor that omits the type name.
A descriptor operand can be nullable and traps on null, even if the constructed record is discarded.
An unused global, table default or passive segment keeps an initializer that could trap on a null descriptor.
Use an explicit constructor to copy a described record because `with` cannot supply its descriptor.
Use `:wasm/structural` throughout the group when linking against a client without dX package markers.

The expression `(ref/descriptor Base value)` reads the descriptor of a record or its subtype.
The result is non-null and has the descriptor type declared by `Base`.
An exact `Base` operand or a reference with heap type `none/T` gives the exact descriptor type.
An exact child read through `Base` gives the ordinary parent descriptor type.
Null traps even when the result is discarded.

The test `(ref/test Base value :wasm/descriptor info)` and the corresponding cast evaluate the source before the descriptor.
The test returns false on a mismatch and true for a null source only when the target is nullable.
The cast `(ref/cast Base value :wasm/descriptor info)` returns the original reference on success.
It compares object identity and accepts a descriptor of the named record or one of its subtypes.
An exact result requires the exact descriptor of the selected type.
A null source yields null for a nullable target and traps otherwise.
A null descriptor traps during both operations, even if the source is null.
The usual [runtime identity restrictions](.claude/skills/dx/references/types/casts.md) still apply.

Recovery checks the reciprocal links of every descriptor group, including groups omitted by export selection.
A selected member retains the complete ordered group, descriptor links and parent groups.
The two sides of an inherited link must point to the original parent pair even if another pair has an equivalent layout.
An ordinary child cannot drop an inherited descriptor role.
Record construction, field and descriptor reads and typed nulls can round-trip.
A recovered `struct.new_desc` supplies its descriptor after every field and `struct.new_default_desc` also supplies the default fields.
Whole-module recovery retains passive segments with descriptor allocations and rejects such allocations in declarative segments.
Recovery checks the type index of `ref.get_desc` even in unreachable code.
Direct imports, indirect calls and native result lists can include either side of a descriptor link.
The reader checks that the entire recursion group and its parents have the required immutable numeric layouts.
An unrelated sibling or a containing array still needs a separate identity.

A declaration such as `(array/type Values (array/T i32/T))` creates a final array without a parent.
Recovery emits positional declarations when expanding structural aliases would reorder a recursion group or merge distinct members.
This preserves final arrays before records, permuted array layouts and standalone arrays that share their slots with a recursive member.

Recovery preserves self-references in open arrays and the order of records and declared arrays in a shared recursion group.
For example, `(array/type Node (array/T (Nullable Node)) :wasm/open)` can hold a reference to itself.
The [cross-module tests](tests/cli-array-recovery.mjs) verify cycles, required slots and a parent whose element refers to its child.
Final singleton arrays without parents retain their structural recursive types.

Declared arrays support packed 8-bit and 16-bit integer storage.
For example, `(array/type Bytes byte-array/T :wasm/open)` uses byte storage and accepts `i32/T` operands.
Use `byte-array/get-signed` for sign extension or `byte-array/get` for zero extension.
The [packed read tests](tests/declared-array.test.dx) cover literal truncation and copies between declared and structural arrays.

Construct declared arrays from passive segments with `array/type/from-data` and `array/type/from-elements`.
The destination supplies the layout for `array/init-data` and `array/init-elements`.
Run `tests/run-wasm.sh cli-array-recovery` to check identity, evaluation order, transfer rules and bounds traps across module boundaries.

Allocate a declared array with `(array/type/new-default Child n)`, `(array/type/repeat Child value n)` or `(array/type/literal Child first second)`.
The constructors preserve the declared layout and check the element type before emission.
Recovery retains operand order and evaluates repeated values once.

Use [declared arrays](.claude/skills/dx/references/types/arrays.md) to exchange non-final WasmGC arrays and their children across modules.
Recovery preserves declared array hierarchies, including read-only element narrowing and invariant mutable storage.
The [module tests](tests/cli-array-recovery.mjs) link original and rebuilt exports against the same independent provider and check identity, mutation and rejection of unrelated arrays.

Use `dx build -` to compile a command or `dx build --module -` to compile a library from stdin.
Wasm and WAT default to stdout.
A native command requires `-o FILE` and a source map requires a file entry.
For example, `dx build --module counter.dx -o - | dx recover - increment | dx build --module - -o rebuilt.wasm` rebuilds one export.
The compiler resolves standard imports directly and loose local imports only under an explicit `--workspace DIR`.
It labels stream diagnostics `<stdin>` and rejects empty input so an upstream failure cannot turn into an empty module.
The launcher bypasses the file cache for this virtual entry.

Use `dx recover module.wat` for WebAssembly text or `dx recover module.wasm` for a binary.
A one-shot core module or command build can write Wasm or WAT to stdout with `-o -`.
For example, `dx build --module counter.dx -o - | dx recover - increment` recovers one export without an intermediate file.
Use `dx recover --wat -` to read text from stdin.
Only WAT input needs `wasm-tools parse`.
Both inputs use the same dX reader and export selection.
The [recovery tests](tests/cli-recovery.mjs) rebuild whole modules and selected exports and compare their results.

For a returned lambda that calls a field on a captured record, the checker keeps calls in a receiver sequence on the invocation row.
A local copy can preserve the receiver even when another binding shadows its name.
The [computed receiver checks](verify/records.md#computed-receivers-and-mutable-fields) compare the call trace with an equivalent field lookup performed during construction.

A returned closure that forwards its arguments to a callback field on a captured record can be created without invoking the callback, even through mutable fields.
It observes later writes through aliases.
An invocation needs the field’s checked host bound or remains unresolved when the field is mutable and unbounded.

For factories, `dx type` shows complete host rows on the returned callback separately from the construction row.
For example, `(-> (-> i32/T :effects [read]) :effects [])` creates a callback without host calls and allows it to call `read` when invoked.
An unresolved target keeps its callback arrow unannotated.

A local alias of an imported higher-order function instantiates its host effect row independently at each use.
For a helper that ignores an unrestricted callback, `dx type` shows the known host imports or `:effects []` on the outer arrow.
An unresolved indirect call still leaves that arrow unannotated.
The [session checks](tests/check-session.mjs) compare direct and aliased calls for inferred and explicit rows, including rejected bounds, emitted imports and runtime call order.

Use `(struct Row [(value i32/T)] :wasm/open)` for a non-final WasmGC record root.
Ordinary records remain final.
A record can declare `:wasm/parent Base` after its complete field list.
Use `:wasm/open :wasm/parent Base` on an intermediate record.

Use `:wasm/structural` after any parent options and before `:derive` to match an external Wasm layout without a package marker.
A concrete `struct`, `struct/private`, `array/type` or `array/type/private` can opt in.
An array takes the marker last and does not accept `:derive`.
In an explicit `wasm/rec` group every named member must opt in and its position contributes to the runtime identity.
At least two structural records without descriptors can share a trailing [compact identity marker](.claude/skills/dx/references/types/recursion.md#compact-identity-markers) such as `(FnRef f64/T i64/T [])`.
This anonymous slot preserves the group layout without introducing a callable type.
Emitting it keeps full package markers for other nominal types in the module.
All fields and elements must be immutable.
They can hold `i32/T`, `i64/T`, `f32/T`, `f64/T` or `v128/T`.
Record fields can also hold standalone immutable packed array references.
Packed fields and array elements retain their storage widths.
A structural child requires a structural parent.
Distinct declarations retain their own dX types even when their layouts match.
An explicit structural type can occupy a direct argument or result of `import/fn`, `import/values` and calls through an erased function table.
The [linking tests](tests/commands/proposals.sh) exchange a described record and an immutable packed array in a single call.
An enclosing array still requires stable element identity.

The checker and reader support chains of up to 63 parent links.
The [record rules](.claude/skills/dx/references/types/records.md) require non-generic parent and child declarations with a compatible field prefix.
Inherited fields support numbers, vectors and references to GC data, functions, continuations, host values or exceptions.
A typed continuation stored through a parent and resumed through its child remains single-use across both views.
A read-only function field can narrow from an erased reference to a typed callback.
A mutable callback can take the child as an argument even when a parent stores it.
A parent view preserves the identity of a host object or caught exception stored through the child.
External and exception references each have a distinct null-only subtype.
A read-only reference can narrow to a subtype or become non-null.
A read-only array field can still hold writable elements.
A mutable field must preserve its exact type, nullability and callback effect bound.
A read-only callback can strengthen the parent's guarantee by permitting fewer imports.
Bulk table and array operations can copy a child reference into a slot of any declared ancestor.
Recovery preserves object identity across active and passive element segments.
A global initializer can widen an earlier immutable child global to a declared ancestor.
Selecting the alias keeps the source global and its allocation, even through intermediate aliases.
Mutable global imports still require an exact type match.
A nullable source requires a nullable destination even when the transfer count is zero.
A field can refer back to the child in the same recursion group even though the parent links must remain acyclic.
Use `(as Base child)` to access the same object through any declared ancestor.
The compiler retains all ancestors for a leaf-only export and recovery preserves the parent even when inherited fields have different labels.
[Recovery](.claude/skills/dx/references/wasm-reader.md) preserves record finality in singleton groups and strongly connected groups with other records, arrays or a recursive callback.
Within a group the parent precedes its child and parent links count toward connectivity.
Singleton array aliases retain eligible debug names across signatures, typed nulls, casts and tests.
Multi-member groups keep positional names to preserve type order.
The [interoperability checks](tests/gc-recovery.mjs) exchange records with the original module and distinguish otherwise identical final and open layouts.
A callback can accept or return a record or array from an earlier recursive group, including a record that holds its own visitor.
A local function can also take or return the visitor itself, directly or through a callback factory.
Equivalent groups share one record declaration while each inline visitor counts toward the enclosing callback limits.
Recovery rejects a separate callback with the visitor’s exact signature because dX would merge two distinct Wasm types.
The reader shares the group with direct parameters and preserves dependencies visible only through callback signatures.

The evaluator displays `std/pair/T` as `(Pair first second)`.
Try `dx eval --import std/text '(text/split-once "a=b" "=")'` to see `(Some (Pair "a" "b"))`.
Each field costs one slot and the preview finishes the first field before reading the second.

The evaluator displays standard results as `(Ok value)` or `(Err error)`.
Try `dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65 255))'` to see `(Err 1) : (std/result/T text/T i32/T)`.
The [preview planner](compiler/preview.dx) reads option and result constructors from their public enum declarations.
It checks every payload type and emits an accessor for each payload the preview can reach.
The host reads only the selected branch.

The evaluator displays standard options as `(Some value)` or `(None)`, including options nested in arrays.
Try `dx eval --import std/path '(path/maybe-relative "a" "b")'` to see `(Some "../b") : (std/option/T text/T)`.
A present payload costs one preview slot and an absent option never reads its payload.

A resident evaluator reuses the expanded standard library and checked function bodies for effect analysis while the imports and dependency contents stay unchanged.
Each request checks the expression and its host effect bound afresh.
Display accessors use the same source snapshot as type inference.

Use `dx eval --import std/path '(path/resolve "src/lib" "../main.dx")'` to evaluate a pure standard library call.
Repeat `--import` for more namespaces or add `--type` to inspect the inferred type.

Use [`dx eval --type`](.claude/skills/dx/references/commands/evaluate.md) to inspect an expression without running it.
The compiler checks the body and returns the inferred type before planning display accessors or emitting Wasm.
Functions and opaque references can be inspected even when the evaluator cannot display their values.

The evaluator displays `i31/T` as a signed integer after truncating the source to 31 bits.
Nullable integer references, text and arrays display `null` when absent, including inside nested arrays.
An absent array has no length and the compiler still checks whether its element type can be displayed.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) displays `v128/T` as 16 hexadecimal bytes in lane order.
The generated Wasm binds each vector once and packs its bytes before returning to the host.
Vectors nested in arrays use the same 16-slot preview budget as packed byte arrays.

[Path resolution](.claude/skills/dx/references/standard-library/paths.md) combines a directory and a child path with `path/resolve`.
The compiler uses it for manifests, dependency snapshots and library sources.
Use `path/join` when the original spelling of dot components matters.
Use `path/maybe-relative` for one target or `path/relative-from` to prepare a base directory once.
Dependency reports reuse that base for every manifest, source directory, command and component world.

The effect checker uses callback source locations to narrow the search for a previous invocation of a local helper.
It still compares the defining scope, callback slots and literal indices before reusing a result.

The checker follows literal indices passed alongside immutable callback arrays to named helpers and local lambdas.
A local lambda can capture the array and take the index as its only argument.
Each call selects its own slot while setup calls and escaping reads still contribute their effects.
When `if`, `select` or `match` chooses between such lambdas, the checker combines the selected slots of all possible targets.
It still accounts for calls in the condition, guards and setup expressions.
Forwarding an unchanged parameter preserves the index, including through calls with reordered named arguments.
Immutable local copies preserve literal indices in named helpers, local lambdas and the bodies of returned closures.
A new binding with the same name selects its own slot.
A computed index still includes all possible callbacks and any effects of computing the index itself.

A helper can declare `(call (immutable-array/get xs 1))` on its own body or on a returned callback.
The receiver can be a named parameter or a path through immutable record fields.
Only the named slot is permitted and the caller remains responsible for its actual host imports.

Type queries show callback dependencies through immutable record fields and literal immutable array indices on both immediate and returned arrows.
For example, `(row (immutable-array/get 0 1))` selects the second callback of the first argument.
The corresponding `dx effects` report includes `(index 1)` after the parameter name and any field names.
Computed indices on unknown arrays remain unresolved.

[`std/selector`](std/selector.dx) resolves `rows`, `where` and `column` against the same indexed document as other selectors.
Use `selector/try-select` for spans and `selector/try-select-forms` for parsed forms.
Both report schema and row errors before returning matches.
The CLI and editor service can combine cell edits with ordinary replacements in one patch.

Host effect checks follow callback targets through generic immutable array lookups such as `immutable-array/maybe-get`.
A literal index forwarded unchanged selects one slot while a computed index includes all possible targets.
A missing slot supplies no callback, though the checker still includes calls written in fallback arms.

[`std/immutable-array`](std/immutable-array.dx) provides `maybe-get`, `fold` and `try-fold`.
Use `iter/of-immutable-array` for lazy traversal or `array/of-immutable-array` for independently writable slots.
Immutable arrays implement both `fold/Foldable` and `fold/TryFold`.

Returning a lambda that selects a callback from an immutable array preserves the selected callback's effect row.
Calls inside the lambda, including array initialization and index evaluation, count when the lambda runs.
A helper that discards the lambda incurs none of those calls.

Host effect checks now follow callbacks through immutable array literals, repeated values, local copies and helper calls.
A repeated value takes one range in the checker regardless of the requested length.
A literal index selects one position while a computed index includes every possible callback.
Element initialization and index evaluation still contribute their own host calls.

Run `dx effects FILE NAME [NAME ...]` to trace several functions in one checked graph.
Use `dx effects FILE --select '(form fn)'` to inspect public functions in source order without naming them individually.
Both `argument/parse` and `argument/help` now have checked host-independent bounds, including their stored conversion and formatting callbacks.
The [command guide](.claude/skills/dx/references/commands/grants.md#querying-host-access) shows how to filter the named reports with `dx select`.

[`dx effects`](.claude/skills/dx/references/commands/grants.md#querying-host-access) identifies callbacks from standard result parameters with `(case "Ok")` or `(case "Err")`.
Each case keeps a shortest call path even when both bind the same effect row.
For a visible immutable result field, the report includes the field path before the case.
Direct parameters accept `(call task Ok)` or `(call task Err)` in the function bound and in a returned callback bound.
A helper can grant both cases with `(call (get box task))` or only the error callback with `(call (get box task) Err)`.
Returned callbacks can use the same grants through nested immutable fields and consecutive standard options.
An omitted optional field or a `None` layer contributes no callback calls.
The checker infers the field path for a direct return or a lambda forwarding its arguments to the field.
For example, `dx type` displays the latter dependency as `(row (get 0 task) Err)` when `box` is the first parameter.

`dx fix`, `dx fmt` and the repository formatting check use [std/formatter](.claude/skills/dx/references/standard-library/source.md#source-formatting).
A checkout builds the cached Wasm editing module with `lib/dx.wasm` by default.
An installation uses `lib/preview.wasm` for `dx fix` previews of stdin and regular files, `dx fmt -` and `dx fmt --check` on stdin or short lists of regular `.dx` files.
An explicit `--compiler FILE.wasm` selects the editing module built with that compiler.
The host reads and writes files while the dX documentation reader selects and formats Markdown fences.
`dx recover` uses the same formatter for whole modules and named selections before writing source to stdout.
The `std/wasm` declaration functions keep their compact output.
For writes, `dx fmt` reuses each reader across the supplied paths and checks every input before writing changes.

Checked storage separates setup effects from delayed lambda bodies through branch choices, consecutive standard options and standard results.
A guard or an earlier expression still needs permission at the write site even when the caller discards the stored value.

A returned standard result can delegate a callback’s host effects to enclosing parameters with `(call f)` or `(row E)`, including beneath consecutive standard options.
Each of `Ok` and `Err` can delegate independently, including when the other case has a fixed bound.
The checker verifies each returned callback in a separate scope and checks propagated errors with the error case’s grants.
Construction needs its own permissions and propagation preserves the callback’s dependency.

Each case of a standard result can carry its own fixed host bound on a closure or native reference.
Required parameters, return values, record fields and enum payloads enforce the bound.
The producer checks explicit returns, fallthrough and early errors even if the caller discards the result.
A result parameter beneath zero or more standard options can combine a fixed bound in one case with a named row in the other, including inside a higher-order helper signature.
The caller must satisfy the fixed bound even when the callee ignores that case.
Named [receiver and forwarding types](.claude/skills/dx/references/language/receivers.md) preserve nested callback contracts on parameters and local declaration aliases.

Fixed callback permissions survive consecutive standard options on parameters, results, record fields and enum payloads.
A supplied `:optional` argument adds exactly one outer `Some`.

Callback parameters can bind a host effect row beneath consecutive standard options.
Type queries preserve every wrapper and place the row on the innermost arrow or native reference.

`dx eval` displays unsigned hexadecimal elements for mutable and immutable byte and 16-bit arrays.
Packed values participate in the same 16-slot budget as nested ordinary arrays.

[XML tokenization](.claude/skills/dx/references/standard-library/markup.md#xml) preserves original source spans and resolves namespaces without host access.
[Element selection](.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) matches paths from the root by namespace URI and local name without retaining the token array.

[`./dx search -i`](tools/search.dx) matches Unicode case folds while reporting original lines.
The scanner keeps the byte offsets of each line, folds an ASCII prefix directly and decodes the remaining UTF-8 with replacement.
The default scanner matches literal bytes and omits Unicode conversion.

Immutable local copies reuse the original Wasm slot.
Calls through a local closure or native callback use that slot directly.
An internal call can carry the code address of a trailing closure literal through forwarding functions.
Once all reachable callers are known, the compiler can replace `call_ref` and `return_call_ref` with direct calls.
It keeps indirect calls for annotated sites, source maps and test suites with deferred text loads.
Several paths can forward the same closure code to the same parameter without duplicating the callee.
A different code source, a different destination parameter or a self-tail call that changes the parameter invalidates the code address along the forwarding chain.
Nested closures store one capture per outer slot and Wasm representation.
A computed callee still runs once before its arguments.

Calls and record constructors can fill omitted defaults directly on the Wasm stack when supplied arguments or fields follow declaration order.
The compiler preserves written evaluation order when names appear out of order.

Command builds can remove discarded calls that only construct records with optional fields and literal defaults.
The compiler checks the supplied payload before removing a call so mutations, traps and early exits keep their behavior.

Missing record and array patterns preserve reference tests such as `(non-null _)` and `(struct _)`.
A nested nullable record also retains the field constraints that distinguish the missing case.

Immediate pair patterns on native suspension, switch and unhandled resume results can ignore a suffix without constructing it.
A named suffix packs only the remaining slots.
When the final slot already contains a pair reference, the binding preserves its identity.

Destructuring nested `new` expressions can eliminate every record allocation along the selected paths.
Shared child records still reflect mutations made by later initializers.
Missing record patterns show enum constructors with parentheses, constrained payloads and wildcards for untested slots.

The self-hosted launcher runs executable scripts beginning with `#!/usr/bin/env dx`.
The reader ignores a leading `#!` line at offset zero and preserves source offsets.
[Shared cases](tests/reader-boundary.test.dx) check the reader and [Tree-sitter](tree-sitter-dx/test/boundary.mjs) against the same written forms and UTF-16 ranges.
An extensionless script can import a sibling `.dx` module of the same name.
Arguments after the entry path belong to the guest, including strings that look like grants.

A direct method call with no receiver reports the required argument count at the method name.
Inherited methods use the declaring trait’s signature.
Conditional type errors retain the written `if/likely` or `if/unlikely` spelling.

A command rejects `(start main)` when it names the command entry itself.
A plain module can use that function for startup.
A public trait implementation on a public receiver cannot require a private trait through a method helper.
The diagnostic points to the helper’s bound.

An opaque enum can be matched as a whole outside its declaring namespace.
A guarded wildcard alone leaves `_` uncovered, while a constructor pattern still reports the inaccessible enum.

An invalid `array/copy` reports the destination and source element types at the source operand.
Copies allow individual references to widen while preserving the type of every mutable array.

Heap layout follows reachable type dependencies with an explicit stack.
Long record chains no longer consume a compiler call frame per field.
Recursive groups preserve declaration identity, nullability and the ordering of array and record layouts.

Named callbacks share one Wasm adapter per specialized target and callback layout.
Constructor references such as `(variant/fn _ Left)` and `(variant/fn Choice Left)` share an adapter when the inferred enum, case and callback layout agree.
With source maps enabled, each constructor site retains its own location.
Each evaluation still allocates a distinct closure, so sharing code preserves `ref/same` results.
The [emitter](compiler/emit.dx) loads closure code from an immutable global initialized by `ref.func`.
The initializer declares the function, so it needs no duplicate element entry.
Test suites keep the reference in the function body to avoid initializing unused code in every fresh instance.

[Type aliases](.claude/skills/dx/references/language/namespaces.md#type-aliases) can forward through long chains of bare names without consuming a call frame per link.
The checker shares successful expansions within one pass and resolves them again after edits.

[Handler diagnostics](.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns) report expected and actual binding counts at the written list.
They distinguish missing exception and continuation slots from duplicate names and invalid patterns.
An operand that exits before `rethrow` bypasses the throw.

[Overlapping trait implementations](.claude/skills/dx/references/types/implementations.md) report both receiver types and both locations.
An explicit conflict across namespaces highlights the entry implementation when possible.
The checker locates a derived implementation at the trait name in the `:derive` list.

[Reference identity](.claude/skills/dx/references/types/nullable.md) infers missing generic arguments from either operand of `ref/same` while preserving evaluation order.
Simple unguarded matches on presence emit one Wasm null test.
Nullable record coverage reports the full missing pattern, including `non-null`.

[Native reference inference](.claude/skills/dx/references/types/native.md) uses later operands and constructor fields to specialize generic callbacks.
Missing type arguments point to the referenced function name even when it appears inside `ref/func` or `ref/values`.

[Named blocks](.claude/skills/dx/references/language/expressions.md) infer their result from matching leaves and fallthrough, including complementary enum payloads.
Definition and type queries on a `leave` label report its enclosing block and result type.

The self-hosted compiler emits WasmGC directly and reads the dX standard library from the checkout.
[Array allocations](.claude/skills/dx/references/standard-library/arrays.md) can infer a written `_` from an expected element type in `new-default`, `from-data` and `from-elements`.
The checker reports the type at the hole and checks that it supports the requested operation.
[Dense matches](.claude/skills/dx/references/types/constructors.md#match-dispatch) can use one Wasm branch table for reordered i32 literals, alternatives or flat enum tags.
Tables that introduce one block per arm have at most 256 entries and at least half the slots occupied.
A zero-based sequence of unguarded literals followed by a wildcard can branch to existing block labels when every arm leaves with the same i32 constant or with `()`.
The emitter places the shared value below the selector and uses one table without an intermediate block for each arm.
Guards, sparse integer labels and nested payload tests keep ordered matching.
A run of at least twelve unguarded text literals can skip impossible UTF-16 lengths before checking equality in source order.
The emitter checks one shared length directly or dispatches on the low three bits of different lengths.
Guards and bindings end the run.
Ordered matches and branch tables skip wildcard field reads while retaining the enum tag and payload cast checks.
Direct bindings save their field before the guard runs without testing the saved value.
When every field binds a name or ignores its value, the tag selects the branch that reads the payload.
An alternative with bindings can use the same branch to initialize its shared locals.
Complete [type ascriptions](.claude/skills/dx/references/wasm-interop/globals.md) preserve exact floating-point bits, boolean literal copies and active segment offsets.
An initializer can use a private type alias without exposing it in a public global’s signature.
[Global initializers](.claude/skills/dx/references/wasm-interop/globals.md) can read immutable globals through direct imports.
The checker rejects cycles through those reads and suggests a local alias for an [unresolved qualified name](.claude/skills/dx/references/commands/check.md) when exactly one import matches.
[Typed table calls](.claude/skills/dx/references/wasm-interop/indirect-calls.md) report signature mismatches at the parameter list, individual parameter or result annotation.
The checker reports incompatible table and element transfers at the source operand with both element types.
It distinguishes a table bound outside the declared index range from a maximum below the minimum.
[Integer literals](.claude/skills/dx/references/language/syntax.md#reader) must denote whole numbers before binary64 rounding.
This also applies to memory limits, static offsets, alignment hints, table limits and data bytes.
A memory64 offset or a 64-bit table limit above 2⁵³−1 requires an explicit `i64/literal` bit pattern.
[Literal defaults](.claude/skills/dx/references/language/arguments.md#parameter-defaults) resolve aliases where the parameter or field is declared.
An alias for `std/i64` also works in exact patterns, alternatives and range endpoints.
Vector literal and shuffle diagnostics point to the first invalid element or to the whole list when its length is wrong.
A mismatched [literal pattern](.claude/skills/dx/references/types/match.md) reports the expected field type and the type of the literal.
The subject type distinguishes a nullable presence test from an enum constructor named `non-null`.
A match on `true` and `false` lowers to a single conditional in either arm order when both guards are absent or folded away.
The checker still validates both arms before the command compiler removes unreachable code.
A block that supplies fresh pairs to `[[a b] [c d]]` can pass all four fields directly to the binding.
[Native exports](.claude/skills/dx/references/wasm-interop/exports.md) still expose the left pair as one reference followed by the two right fields.
[Mapped propagation](.claude/skills/dx/references/types/errors.md#translating-errors-during-propagation) combines the expected success type with the mapper’s input type.
On a constructor’s type name, [`dx type`](.claude/skills/dx/references/commands/types.md) shows the instantiated type and `dx definition` follows the written name.
Commands omit [unreachable boolean operands](.claude/skills/dx/references/language/functions.md) and loop bodies with a known false condition.
Record and array initializers can [read immutable boolean globals](.claude/skills/dx/references/wasm-interop/globals.md) when the compiler can trace them to a literal.
Checks and builds validate explicit exports in each declaring namespace.
Only the entry namespace supplies [host function labels](.claude/skills/dx/references/language/functions.md).

An import alias for `std/array`, `std/byte-array` or `std/text` qualifies the type, built-in operations and library functions together.
Argument and arity errors use the operation name written in the call.
Text indexing, slicing and conversion respect early exits while checking the types of later operands.

Recursive calls and layouts can reuse one type in several parameter positions and later specialize those positions independently.
The [specialization tests](tests/standalone/specialization.test.dx) exercise finite permutations, forwarded wrappers and resets in emitted Wasm.

Continuation argument errors retain the imported operation name, such as `c/resume`.
Implementation diagnostics and type queries distinguish a method parameter from a receiver parameter with the same name by adding a prime to the method parameter.
They reserve all written parameter names before choosing a suffix.

The checker validates argument counts before resolving names for table operations, `memory/size`, `memory/grow` and named function references.
Indirect calls count the arguments after the signature against its parameter list.
Parenthesized declaration names require type parameters.
Lambda parameters use square brackets and a malformed parameter list is diagnosed at its opening token.
Opaque constructor errors show the caller’s known type arguments and omit unresolved declaration parameters.

Named calls to compatible `import/fn` declarations use the host slot directly, including calls nested inside other operands.
The emitter keeps adapters for boolean normalization, ordinary function references that must return a unit value and packing native results into pairs.
It emits a counted loop for [derived enumeration](bench/README.md#derived-enumeration) above eight cases.
The [pipeline tests](compiler/pipeline.test.dx) check code size in modules and commands and verify that a type query leaves both outputs unchanged.

The standalone checker locates missing type arguments at the alias name and invalid trait modifiers at the declaration head.
When a constructor input cannot match the expected outer type, the diagnostic identifies the field or payload even if its type arguments are still unknown.

For an inferred result, the first known error type from `raise` or `try/result` guides later exits.
A mapper contributes its output type and a complete return type takes precedence over inferred error types.
The [propagation tests](tests/propagation.mjs) check the diagnostic location through both compiler entry points.

When siblings supply incompatible partial results, the checker revisits the conflicting expression with the earlier type information.
For example, callbacks returning `Ok 1` and `Ok false` in the same array point to `false` even if neither callback specifies the error type.
The [checker tests](compiler/program.test.dx) also cover reordered fields, discarded arguments and the locations of lambda annotations.

Case suggestions for `variant/fn` show the specialized enum when the callback result fixes its arguments.
For example, a callback returning `(option/T i32/T)` reports that full type while a standalone constructor with unresolved arguments reports `option/T`.
Opaque types keep their cases and fields hidden.

Local lambda input and result holes retain the enclosing generic parameters in editor queries.
The [pipeline tests](compiler/pipeline.test.dx) compare inferred and annotated Wasm for destructured parameters and empty array exits.
A closure captures names at its definition while its arguments resolve at the call site.
The [checker tests](compiler/program.test.dx) locate unresolved phantom parameters and reject evidence from unreachable expressions.

For a forwarding lambda used at multiple types, [editor queries](compiler/position.test.dx) distinguish the generic target, the local signature and each concrete use.
Passing one local parameter twice can link the generic target’s input and result types in the local signature.
A labeled call that only permutes local reads emits the same Wasm as the equivalent positional call.
Other reordered arguments still evaluate in written order.

Generic declarations share the [type parameter naming rules](.claude/skills/dx/references/types/generic.md) used for receivers.
The checker rejects qualified or reserved parameters at the binder, including in unused declarations and imported aliases.
Private helpers can infer results internally, but both `export` and `export/values` require a complete written result.
The editor can still show an inferred type to help fill the missing annotation.

[Private trait defaults](tests/default-method.test.dx) infer their result in the defining namespace before the checker compares it with the method signature.
A mismatch points to the default function named in the trait.
A cycle points to the unresolved result in the private helper.

Extracting an aliased inline namespace into its own file preserves the Wasm bytes for both commands and libraries.
The [editor checks](tests/check-session.mjs) keep the caller in place while the definition moves between files and changes lines.
Returning to the inline form drops diagnostics from the unused file.

The emitter packs constant byte literals by their low eight bits and uses a single fill for uniform values.
Larger payloads share passive data across reachable functions while every evaluation allocates a fresh array.
Global and table initializers use only constant instructions.
The [runtime checks](tests/literal-array.mjs) exercise large literals, mutation, dropped user data and evaluation order.

The [pipeline tests](compiler/pipeline.test.dx) compare an empty command with one containing unused local globals, host callbacks and a recursive function reference.
The checker validates their initializers and signatures before pruning.
The [discard checks](tests/discard.mjs) compare commands with and without unused constructors, local lambda calls and nested helper calls.

The emitter resolves named functions through local bindings and sequences while preserving effects before argument evaluation.
It can inline a small local lambda used once or pass captured values as extra parameters when several calls share the same body.
Escaping callbacks keep their identity and [deep applications](tests/call.mjs) retain the counted loop.

The emitter can bind fields of a fresh record directly to locals and read one field without constructing the record.
Initializers still run in written order, including unused fields that can trap or change state.
The [aggregate checks](tests/aggregate.mjs) compare a pair factory with direct construction and verify that nested projections observe later mutations.

The compiler is self-hosted.
The checkout, release tools and tests use the same dX sources under `compiler/`.
Develop language features in dX and use the current self-built compiler for daily work.
On a fresh checkout, run `node tools/seed.mjs` to install the [pinned seed](tools/seed.mjs) at `lib/dx.wasm`.
The installer verifies the release command against the SHA-256 digest recorded in this checkout and refuses to overwrite a file.
A seed can be older than the source it builds.
Passing the seed directly via `--compiler` skips that build and may reject newer programs.

The [release workflow](.github/workflows/compiler-release.yml) builds the current compiler from the pinned Wasm seed and verifies that the downloaded candidate can reproduce itself.
The clean bootstrap runs the [compiler tool checks](tests/compiler-tools.mjs) against that rebuilt command and its import-free adapter.
The checks cover recovery from diagnostics, JSON conversion, repository search, directory traversal, test reports and source map lookup.

The [application checks](tests/application.mjs) reuse the binaries built by the clean bootstrap.
They verify command output and exit status, the router’s empty effect set and the extension’s fixed memory boundary.
The time command runs with simulated clock and process imports.

The clean bootstrap also checks the [test runner](tests/self-host-suite.mjs).
It verifies the generated test module directly and compares every discovered test name with the execution log in order.
Explicit directory arguments preserve their order and absolute paths while listing the same test names and locations.
Listings use the same initial WasmGC heap as test builds for the same suite and memory budget.

The [editor checks](tests/editor.mjs) follow inherited methods and associated items through imported trait aliases.
A query on the written child trait selects that trait while an inherited item selects its original declaration.
Type queries preserve the declaring trait’s alias inside an inferred private result.
The [program checks](compiler/program.test.dx) keep projections from independent receivers distinct and recheck earlier operands once a later argument fixes the receiver.

The signature suite rebuilds the command from the checkout’s seed.
The standalone graph check discovers declarations from source and compares the types reported through each entry graph with queries on individual files.
The clean bootstrap compares the command and adapter output for an explicit module with a renamed private function and executes that export.

For a partially annotated lambda input, a direct empty array points to the unresolved element hole in the annotation.
This applies to mutable and immutable arrays even when an alias reorders or drops type arguments.
A conflict with a fixed part of the annotation points to that part.
For an optional constructor field, a type query on `{:value}` shows the payload type and a definition query still finds the field.

Local getters and setters check the record owner and fixed type arguments at the call.
An unrelated record leaves unfilled receiver slots visible as `_` in the expected type.
Setter value errors follow the supplied argument through aliases and reordered wrappers.
An immutable or opaque field still reports the access inside the wrapper.
An array copy checks the source element type even for a fixed count of zero in an unused generic function.

Each written `_` in a constructor starts as an independent type variable.
If a nested alias discards a hole, the diagnostic points to that occurrence and names the enclosing constructor parameter.
If a local wrapper forwards one parameter to two fields, type queries show the shared type at both holes.
An incompatible field with a known type takes precedence over a missing type argument elsewhere in the record.

In a generic record constructor, the label of an optional field shows the stored option type.
The named value supplies its payload while a positional argument supplies the option itself.
For a local wrapper around a positional record or enum constructor, a conflicting operand points to the argument at the failing call.
The message identifies the underlying field or case slot even if the wrapper reorders its parameters.

When a callback input depends on an associated type, a missing implementation is reported at the call that requires it.
The diagnostic uses the caller's names for the function, receiver and trait.
If the receiver satisfies the bound, the checker reports errors inside the callback at the conflicting expression.

When comparing two implementation receivers, the checker reuses successful comparisons of shared subterms within that pair.
A repeated constraint still has to admit a finite type.

Receiver parameters in `impl` and `trait/view` must be distinct unqualified names.
They cannot shadow `Self`, `_` or built-in types.
Omit `:params` when there are no parameters to name.
An unused receiver parameter diagnostic names the first unused binder and points to its declaration, even when a type alias discards the argument.
Diagnostics for invalid nullable receivers preserve the written parameter name through aliases.

A closure signature needs a result type, including `unit/T` when it returns unit.
Use `[]` for a native function reference or continuation with no result values.
A missing result diagnostic names the written constructor, including a local alias for `cont/T`.

`equal/same` compares mutable byte arrays by their current lengths and contents.
`ref/same` checks buffer identity.

The checker diagnoses a wrong choice of `method`, `method/bind` or `method/static` before looking for an implementation on the inferred receiver.
The diagnostic names the method and suggests the correct call form.
An unknown method diagnostic includes the trait as spelled in the caller’s namespace.
An explicit receiver type in `method/static` does not count as a value argument.

Generic trait views require distinct unqualified parameters other than `Self` and `_`.
The pack declaration displays its receiver as `Self` and uses the view's written parameters.
Duplicate, ambiguous and unknown item bindings report the offending name.

A later receiver can supply the associated type needed to check an earlier array literal or callback.
Arguments still run in written order and stored arrays keep their element types.

A public trait implementation on a public receiver rejects private associated types even when no method is called.
The checker reports the private type where the implementation defines it.

An implementation query distinguishes a receiver parameter `A` from an independent method parameter `A'`.
It reserves the written names of all parameters before choosing an unused display name.

When a receiver supplies an associated type, a conflicting later argument is diagnosed at that argument.
This holds both in result position and when `do` discards the call.

Type queries on `(variant _ Ok x)` show the inferred enum type at `_`.
In a constructor such as `(new (Box _) x)`, the same query shows the inferred argument of `Box`.

Record construction and `with` updates report a delayed function at the incompatible field once the field type is known.
An identity function without a concrete input is displayed as `(-> T0 T0)`.
A later field can still supply a missing callback signature.

A [local array helper](tests/standalone/callback.test.dx) can infer callback inputs and empty values from a later destination or the expected array result.
Array copies use independent source and destination element types even through a forwarding lambda.

The [Linux installer](install.sh) manages a complete release under the user’s home directory.
Run `dx upgrade` from that installation to check the latest archive and switch toolchains after a successful compilation check.
Use `dx help` to browse commands and `dx help std` to inspect the standard library without a compiler or network connection.
[`dx help --sexp std`](.claude/skills/dx/references/commands/scripts.md) emits module and member forms with queryable signatures and quoted Markdown.
Use `dx help --file FILE [SYMBOL]` for public declarations in a local module or `--file -` for unsaved source.
The same `--sexp` format uses the supplied path or `<stdin>` in place of the standard library name.
Local documentation requires no compiler, import resolution or execution.
Each local member carries `(location LINE FORM-OFFSET NAME-OFFSET)` in its structured output.
The line counts from one and both offsets count UTF-16 units from zero in the original source.
The [help tests](tests/help.mjs) compare form positions with selector spans and name positions with compiler definitions.
Use `(clause :effects [])` in a structural selector to find groups with an explicit empty host bound.
Select quoted strings with `(text)` or match a decoded value with `(text "name")` while retaining the original source spelling.
Module pages and search include scalar arithmetic, comparisons, integer bit operations and both mutable and immutable array operations.
Function signatures retain declared `:effects` clauses.
The [release test](tests/help.mjs) checks the built-in calls without imports, instantiates generic examples and validates the resulting Wasm.

Pass `--compiler FILE.wasm` immediately after `fetch`, `deps`, `eval`, `check`, `build`, `run`, `test`, `search`, `select`, `fix`, `locate`, `recover`, `effects`, `bindings`, `calls`, `type`, `definition`, `references` or `rename` to select the [standalone dX compiler](README.md#bootstrap-the-standalone-compiler).
Set `DX_COMPILER` to an absolute path to select a trusted compiler for a shell session.
An explicit `--compiler` takes precedence and an invalid selection fails without fallback.
Both selections use the supplied binary directly.
Otherwise a source checkout uses `lib/dx.wasm` as a trusted seed to [build the current compiler](tools/local-compiler.mjs).
The build cache checks the seed and compiler input graph including standard library imports.
A cached self-build can reuse the seed digest when its bytes match exactly.
The [standalone cache](tools/standalone-cache.mjs) uses the selected bytes for a cache miss.
The [test compiler](tools/test-compiler.mjs) verifies the command file again before publishing newly compiled tests.
Search, test and source query commands select the checkout compiler in the process that serves the request.
The [launcher checks](tests/local-compiler.mjs) count host starts and exercise failed rebuilds.
Each session keeps one compiler generation and a failed rebuild stops the new invocation.
If the seed is missing, commands that need a compiler stop with setup instructions.

`dx recover [--compiler FILE.wasm] [--wat] [--custom-descriptors] (FILE.wasm | FILE.wat | -) [EXPORT ...]` writes [recovered dX source](.claude/skills/dx/references/wasm-reader.md) to standard output.
It uses the launcher’s compiler selection to build the reader and treats the input module as data.
The `--wat` flag selects WAT for stdin and files regardless of their names.
Pass `--custom-descriptors` before the input to allow ordinary cast branches between types in the same reference hierarchy.
The default rule requires the target to be a subtype of the source.
The default stdin format is binary, including when the header is malformed.
A failed selection reports a diagnostic without emitting partial source.
WAT syntax diagnostics retain the input file name and source location.
Assembly drops source comments.
Header and section directory errors report the cause and zero-based byte offset in the binary.
Duplicate exports and unknown function indices identify the offending name or index.

A distribution uses its bundled binary directly.
The [distribution tool](tools/distribute.mjs) copies a trusted compiler into a new directory with the launcher, standard library, editing parser and host tools.
The resulting directory can move independently of the source checkout.
The [clean bootstrap test](tests/bootstrap.mjs) rebuilds that file from a trusted seed and runs examples and tests with no compiler environment setting.
Formatting, inspection and running prebuilt Wasm bypass compiler selection.

[`./dx eval`](.claude/skills/dx/references/commands/evaluate.md) uses a standalone compiler session without directory grants by default.
With explicit imports the compiler receives only the bundled standard library directory.
The launcher sends `eval` or `eval --type`, an optional `--import` with comma-separated standard names and a JSON string containing the accumulated input.
Only `reader/Unclosed` requests another line in an interactive or plain piped session.
The launcher keeps `--stdio` requests independent and treats an open group as a failed request.
The compiler checks one form under `:effects []` with an inferred private result and returns its type.
Only value requests also return Wasm bytes.
The launcher checks for imports and runs each result in a fresh instance.
The optional [execution deadline](.claude/skills/dx/references/commands/evaluate.md#execution-deadlines) covers only the call into the expression.
Terminal sessions use a replaceable execution worker so Ctrl+C can stop a loop without closing the compiler.

With a standalone compiler, `./dx check --stdio FILE` keeps a Wasmtime process open for checks, position queries, effects and analysis snapshots.
Send `bindings`, `calls` or `calls --bindings` to retrieve the same S-expression as the corresponding standalone command.
Use `./dx build --stdio FILE` for repeated command builds or `./dx build --module --stdio FILE` for libraries and plugins.
Checks, queries and builds share one prepared graph and up to 16 successful replies while every recorded source, manifest and lockfile remains byte-identical.
The prepared graph stores the result of whole-program validation, including a deterministic diagnostic if validation failed.
Display path overrides can reuse validation and selector spans for the same graph and symbol index.
Replacing either input requires a fresh check and source positions.
Cursor queries can still resolve symbols independently.
The session also checks whether a previously absent lockfile appeared.
An edit or read failure invalidates the current replies.
The session keeps one independently prepared snapshot as a baseline and resolves all inputs before considering reuse.
On the next load the checker can reuse syntax for identical paths and text from the last complete source graph.
It resolves imports and checks declarations again.
Resident builds use the same source validation and syntax reuse as checks.
The session stores the complete encoded replies for command builds and module builds under separate keys.
The launcher [validates the Wasm and checks the output path](tests/build-session.mjs) on every publication, including a repeated build after an independent change to the output.
Successful builds report distinct input paths before namespace expansion, including manifests and present lockfiles.
Field, argument and function result mismatches show both types using the caller’s import aliases.
For a transitive standard type without a direct import, the standalone checker shows the conventional name such as `option/T`.
It keeps `std/option/T` when another namespace owns `option`.
The host reopens the compiler when the entry gains or loses a manifest or a granted directory changes identity.

The compiler supports [scalar operators](.claude/skills/dx/references/numerics.md), integer bit counts and zero tests.
The standalone compiler lowers named and symbolic forms such as `i64/mul` and `i64/*` to the same operation.
It supports `f32/from-f64`, `f64/from-f32` and exact binary64 word construction and extraction.
The compiler supports native wide arithmetic with `std/pair`.
Use `i64/mul-wide`, `i64/mul-wide-unsigned`, `i64/add128` or `i64/sub128` for a pair of low and high words.
The standalone launcher validates instructions outside Node’s feature set with Wasmtime before publishing a build.
Use `std/wide` for portable operations in Node-hosted tests.

The standalone compiler supports `v128/T` in function signatures, arrays, globals and literal defaults.
The [six standard lane modules](.claude/skills/dx/references/numerics/simd.md) expose `T` as an alias of `v128/T` together with `pack`, `init`, `lane` and `maybe-lane`.
The two narrow integer modules also provide `lane-unsigned`.
A standard lane import brings its built-in operations under the same alias as its helpers.
The [technical analysis package](pkg/technical-analysis) processes two independent time series with standard binary64 SIMD and exposes an import-free Wasm module.
Use `v128/literal` with sixteen bytes in memory order.
The [SIMD instruction table](compiler/simd.dx) covers whole-vector bit operations, lane splats, extraction and replacement for all six shapes, byte shuffles and swizzles.
The compiler supports lane comparisons, integer reductions, shifts, arithmetic, widening, narrowing and vector conversions.
Comparisons produce vector masks.
Use an integer shape’s `bitmask` to read lane sign bits or `all-true` to check that every lane is nonzero.
[Relaxed SIMD](.claude/skills/dx/references/numerics/simd.md) requires runtime support.
The compiler accepts [wide numeric defaults](tests/numeric-default.test.dx) for parameters and record fields.
The standalone compiler checks local records, enums and type aliases even if no executable code uses them.
The standalone compiler checks function names and named Wasm bindings during symbol collection, including unused imports and private declarations.
Public namespace functions reserve their qualified names, so `get` and `+` can be exported as `math/get` and `math/+`.
The same declarations in the entry scope would collide with built-ins.
Type declarations cannot shadow built-in names such as `array/T` or `Nullable`.
Type aliases and private traits take unqualified names.
Public records, enums and traits in imported and inline namespaces also take unqualified names.

The compiler accepts a single `i32/T` expression after optional imports in the entry file.
Raw Wasm emission exposes its value through a zero-argument `main`.
The expression cannot call this generated function by name.
Imported files and files containing declarations reject stray expressions.
For a runnable command, declare `(fn main [] unit/T ...)` explicitly.

Standalone commands export a generated `_start` wrapper and honor explicit function exports such as `(export "answer" answer)`.
Multiple host names for one function share its Wasm index.
Both checkers validate explicit exports even without a `main` function.
Export labels share a namespace across functions, memories, globals, tables and tags.
The standalone compiler locates a duplicate explicit export at its quoted label and an unknown target at its written name.
Malformed targets point to the target form and malformed declarations point to the opening parenthesis.
A plain module check includes generated test names and implicitly exported functions in that namespace.
Use `(module/exports explicit)` to suppress implicit function exports.
In plain modules explicit exports retain their declaration order across functions, tables, memories, globals and tags.
Command builds instead reserve `_start` and reject empty export labels.
Use `export/values` to expose a unit result as zero Wasm results or a right-nested pair as multiple results.
Native export labels and `ref/values` share a function while ordinary dX calls preserve their original result.
The standalone compiler emits native function bodies for zero or multiple results.
Compatible direct calls, calls through references and table calls can forward those results in tail position.
An imported function returning a single pair still needs a conversion when the caller exposes its fields as native results.
Use `import/values` for a host function with at least two results.
Ordinary dX calls receive a right-nested pair and re-exports preserve the native result order.
The compiler accepts `import/global` and `(export "count" (global count))` for numeric cells, text and supported function references.
An exported global and its initializer dependencies stay live even when no function reads the cell.
The compiler supports local table and exception tag exports, including declarations reached through a namespace alias.
An exported table retains its initializer and active element segments even when no function reads it.
Use `import/tag` for a supplied exception tag and `import/table` for a supplied reference table.
The compiler retains these bindings even when no function uses them.
The compiler supports `table/call` and `table/call-values` on typed and erased function tables.
An erased table can hold different signatures in different slots, as in the [native result tests](tests/native-results.test.dx).
Tables of `extern/T` and `(Nullable extern/T)` preserve host object identity across element segments and arrays.
The compiler supports `exception`, `structref` and `arrayref` globals.
A table default can read an immutable imported global while a segment can also read an immutable local global.
[Constant initializer tests](tests/constant.mjs) cover reference identity and signed 31-bit wrapping after integer arithmetic.
The compiler checks every nested global read in `i31/from-i32`, including operands of addition, subtraction and multiplication.
Active element segments run in declaration order before startup, even when two imports refer to the same host table.
The compiler applies [data and element segments](tests/constant.mjs) from dependencies before their importers.
If writes overlap, the last write wins.
The self-hosted compiler validates all passive data but emits only segments referenced by reachable instructions.
A named segment has one lifetime across namespace aliases, independent of other segments and byte literals with the same contents.
Active segment offsets accept immutable globals and constant addition, subtraction and multiplication at the target address width.
The compiler supports passive function-reference segments shared by `table/init`, `array/from-elements`, `array/init-elements` and `elements/drop`.
A drop empties the segment in that instance and preserves references already copied into tables or arrays.
The compiler supports local and imported [linear memory](.claude/skills/dx/references/wasm-interop/memory.md).
The address type defaults to `i32/T`.
Use `i64/T` for Memory64 and `:page-size 1` for one-byte pages.
Shared memories require a maximum.
Atomic operations require natural alignment and include packed updates, compare-exchange, waits, notifications and fences.
Scalar and vector loads and stores take optional `:offset` and `:align` immediates.
Vector lane loads and stores take the address, vector and literal lane index in that order.
A lane load returns the updated vector.
A lane store returns `unit/T`.
Active `data` segments apply in declaration order before startup.
Active and passive data can mix bytes, UTF-8 text, packed integer and floating-point runs and fixed-width lane groups.
The compiler accepts named `passive-data` segments and the bulk operations `memory/init`, `data/drop`, `memory/copy` and `memory/fill`.
The compiler can construct and update packed byte arrays and numeric arrays from those segments.
The standalone compiler supports i32, i64, f32, f64 and v128 elements.
It supports all signed and unsigned integer conversions to and from f32 and f64, including trapping and saturating truncation.
Import `std/i32` or `std/i64` for [checked truncation](.claude/skills/dx/references/numerics/scalars.md#checked-truncation) returning an option.
The destination range applies after truncation toward zero.
For the reverse direction, [exact integer conversions](.claude/skills/dx/references/numerics/scalars.md#exact-integer-to-float-conversions) return `None` when rounding would change the value.
Use the memory’s address type for growth and the destination and length of `memory/fill`.
For `memory/init` only the destination follows the memory width.
For `memory/copy` each address follows its own memory and the length uses the narrower type.

A standalone module can declare one `(start initialize)` across the local import graph.
Instantiation prepares literal globals and initializes local text cells before calling the start function.
Calling `_start` runs `main` without repeating module initialization.

The standalone compiler reads local imports and standard library sources through separate WASI directory grants.

Standalone runs and builds without source maps share compiled commands in `_build/dx-standalone-v2/`.
The `build-inputs` query returns the executable and the hashes of the source snapshots checked in that compilation.
The launcher verifies the compiler bytes, workspace, command record and every input before reuse.
Library inputs include manifests, the presence and contents of the lockfile and every verified file in pinned dependencies.
Standalone search, selection, bracket repair, source mapping and Wasm inspection reuse compiled tools in `_build/dx-modules-v2/`.
The `emit-inputs` and `module-inputs` queries report the same source hashes for named exports and declared module exports respectively.
The cache distinguishes export order and never stores the files being inspected as tool inputs.
The ordinary `build`, `emit` and `module` queries still emit raw Wasm.
The launcher inspects the emitted imports before choosing a runtime and applies the script’s own grants.

The Linux launcher can record a successful loose-file check in `_build/dx-check-v1/`.
It binds the check to the installation’s standard directory even when the entry has no standard imports.
A hit still verifies the compiler and every input against the recorded hashes.
Compilers without `check-inputs` always perform a fresh check.

For a loose script that needs only WASI Preview 1 functions, the Linux launcher can store a validated command in `_build/dx-run-v1/`.
A plain Wasm build can reuse the same validated command as a run.
Loose module builds use a separate `_build/dx-module-v1/` record.
Each build verifies a private copy before writing the requested output.
The index binds the Wasm bytes to the ordered paths and SHA-256 digests of the compiler, entry and imported sources.
With a checkout build the index covers the seed and the compiler’s source graph as well.
Each run verifies a private copy against the index and applies the current environment and directory grants.
After an edit the launcher can ask the dX compiler to return a rebuilt command or module and the digests of the sources it read.
It checks the matching `dx-run-v1` or `dx-module-v1` header, validates the private binary with `wasm-tools` and verifies its digest before publishing the binary and its input record.
A missing tool, unsupported compiler or unsupported layout falls back to the ordinary build path.
Libraries, source maps and commands that need the clock, process or TCP host use the ordinary path.

Use [`./dx deps --compiler FILE.wasm`](.claude/skills/dx/references/commands/dependencies.md) to inspect local libraries as S-expressions or JSON.
The standalone launcher discovers `dx.lib` beside the entry file and resolves local libraries for checking, building, running, testing and position queries.
Pass `--workspace DIR` after the compiler path or directly after the command when using `DX_COMPILER` to include sibling libraries.
The compiler defaults to the entry directory and never passes its workspace grant to the script.
The standalone compiler verifies version 2 Git lockfiles offline using [SHA-256](std/sha256.dx).
The fetch adapter uses Git to retrieve committed sources and asks the selected compiler to validate the candidate lockfile before replacing the current one.

Name modules in the singular.
For example, `(import std/byte-array)` brings `byte-array/T` and `byte-array/get` into scope.

[Documentation comments](.claude/skills/dx/references/language/syntax.md#documentation-comments) use a single `;` and Markdown.
A first-line `; @module` introduces a file overview separated from the first declaration by an empty source line.
Use `std/comment` to read and replace these blocks without rewriting surrounding code.
Put the summary immediately before the form or after its closing delimiter on the same line.
Optional `@param` and `@returns` tags describe behavior beyond the types.
Use [`@example`](.claude/skills/dx/references/commands/tests.md#testing-source-examples) above a fenced dX test to exercise it in the declaring module with `./dx test FILE.dx`.
The documentation checker verifies each `@param` name against the named inputs of a top-level public `fn`.

A slash groups related language forms.
Use `try/result` and `try/option` to propagate a failed result or a missing value.
Use `import` for a namespace and `import/fn`, `import/values`, `import/global`, `import/memory`, `import/table` or `import/tag` for a Wasm import.
Use `export/values` for a native multi-value export.
Ordinary identifiers can still contain hyphens, as in `array/try-map`.

Start with the [quick start](README.md#quick-start).
The following references describe implemented behavior.
Goals and milestones below describe work in progress.

| Topic | Reference |
|---|---|
| Forms, bindings, control flow and namespaces | [Language](.claude/skills/dx/references/language.md) |
| Type checking, generics, inference and traits | [Types](.claude/skills/dx/references/types.md) |
| Arithmetic and conversions | [Numerics](.claude/skills/dx/references/numerics.md) |
| Collections, text, protocols and data formats | [Standard library](.claude/skills/dx/references/standard-library.md) |
| Imports, exports and low-level operations | [WebAssembly interop](.claude/skills/dx/references/wasm-interop.md) |
| Decoding and recovering modules | [WebAssembly reader](.claude/skills/dx/references/wasm-reader.md) |
| Running, building, testing and editing | [Commands](.claude/skills/dx/references/commands.md) |

[Source maps](.claude/skills/dx/references/commands/wasm.md#source-maps) locate user function and lambda bodies, calls to named dX functions, closures and typed function references, table dispatch, explicit traps, integer division and remainder and trapping float-to-integer conversions.
With `./dx build FILE --source-map`, [nested divisions](tests/arithmetic-map.mjs) have distinct locations even when the two Wasm opcodes are consecutive.
The self-hosted compiler also maps bounds checks for array, byte-array, table and linear memory accesses, including bulk operations and passive segment reads.
Each location spans the opcode and any prefix, indices, alignment, offset and SIMD lane immediates.
Nested accesses on the same line have independent locations.
Text code unit reads and checked reference casts point to the written operation.
A failed `ref/cast` and a failed `ref/require-non-null` have separate locations even when one consumes the other's result directly.

[`./dx run --source-map FILE`](.claude/skills/dx/references/commands/wasm.md#source-maps) appends source locations to recognized Wasmtime traps.
A caller frame identifies which call reached the failing function, even for two invocations of the same captured closure.
A failed `table/call` or `table/call-values` dispatch points to the call itself.
A successful tail dispatch replaces the caller’s frame.
Both the CLI and embedded runner preserve the guest’s exit status.
[Run tests](tests/run-map.mjs) exercise script input, errors, deliberate exits and source edits.

[Instruction position lookup](bench/README.md#repeated-call-positions) searches from the last match for the same name within a function.
Type checking skips this data.
A later mapped build in the same session reparses any user modules that lack it.

The build tool uses [std/source-map](.claude/skills/dx/references/standard-library/encoding.md#wasm-source-map-segments) to encode byte offsets and original source positions in dX.
The encoder validates each segment before changing its state.
Use `result/is-ok` to check success or match the error for details.

[`./dx locate OFFSET... < FILE.wasm.map`](.claude/skills/dx/references/commands/wasm.md#looking-up-a-backtrace) resolves decimal and hexadecimal offsets with a single dX index.
[`std/source-map`](std/source-map.dx) decodes the mappings string, preserves gaps and finds the last applicable segment by binary search.

An [inline namespace](.claude/skills/dx/references/language/namespaces.md) and an imported file share a resolver.
A top-level `(namespace math ...)` can move to `math.dx` with `(import math)` at its old location.

[Local libraries](.claude/skills/dx/references/language/namespaces.md#local-libraries) support direct and transitive path dependencies between separate checkouts.
A shared provider has one nominal identity across callers.
Library cycles and conflicting identities report the dependency chains.
The compiler reads a data-only `dx.lib` beside the entry file, enforces exposed namespaces and resolves each provider’s internal imports under its own source root.
Run `tests/commands.sh libraries` to check cross-library edits, including manifest changes that preserve source order.

[`dx deps`](.claude/skills/dx/references/commands/dependencies.md) uses the compiler resolver and presents the graph as an S-expression or JSON.
It reads manifests and verifies pinned inputs without compiling source files.
A trailing slash on a directory preserves its identity.

[`dx fetch`](.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) installs direct and transitive Git dependencies pinned to exact commits.
Only the root authorizes repositories.
Shared providers have one nominal identity, and `dx fetch --locked` checks the complete version 2 lock without rewriting it.
The root `dx.lock` and local snapshots let ordinary commands run offline.
Run `tests/commands.sh git-libraries git-graph` to exercise both Git object formats, failed updates, cache corruption and builds with the original repository absent.

[Conditional implementations](.claude/skills/dx/references/types/implementations.md#fixed-receiver-arguments) can fix receiver arguments and bind the others in order of first appearance in `:params`.
[Repeated arguments](.claude/skills/dx/references/types/implementations.md#repeated-receiver-arguments) require equal types and supply one argument to the method target.
[Array patterns](.claude/skills/dx/references/types/receiver-patterns.md) bind parameters beneath one or more array layers.
[Struct and enum patterns](.claude/skills/dx/references/types/receiver-patterns.md#struct-and-enum-patterns-in-trait-implementations) preserve nominal identity through imports and expand type aliases.
Disjoint implementations can coexist, including when a shared receiver would require an infinite type.
The compiler rejects overlapping receiver patterns regardless of bounds or declaration order.
The check runs even when no call selects either implementation.
[JSON maps](.claude/skills/dx/references/standard-library/decoding.md#json-objects-as-maps) use this rule for text keys, reject duplicate decoded keys and write entries in ascending key order.

[Typed JSON encoding](.claude/skills/dx/references/standard-library/json.md#typed-json-encoding) maps scalar values, containers and records to `json/T`.
Records can derive `json/Encode` with inferred field bounds.
JSON-RPC uses explicit implementations to preserve omitted keys.
`json/write` accepts any encodable value directly and checks number tokens and JSON tree cycles.

[Enums](.claude/skills/dx/references/standard-library/decoding.md#json-for-enums) can derive `json/Encode` and `json/Decode` independently.
Bare constructors use their exact names as strings.
Constructors with payloads use arrays starting with the constructor name.
A decoder checks the field count before decoding the payload and reports errors at the original JSON indices.
[Round trips](tests/json-derive.test.dx) cover mixed, generic and recursive enums.

[Runtime decimal parsing](.claude/skills/dx/references/numerics/scalars.md#floating-point-values) uses `f32/of-text` and `f64/of-text` for finite values.
Both widths share the scanner and bounded integer arithmetic in `std/decimal`.
Each rounds directly to its own precision, including on the short path with exact operands.
Typed JSON decoders enforce JSON number syntax and retain the width and original token in `InvalidFloat`.

[Float formatting](.claude/skills/dx/references/numerics/scalars.md#floating-point-values) supplies `text/of-f32`, `text/of-f64`, `text/Display` and `json/Encode`.
Finite values round trip through their shortest significant digits, including the sign of zero.
The JSON writer rejects nonfinite tokens.
Run `tests/run-wasm.sh text json` and `./dx test tests/f32.test.dx tests/f64.test.dx tests/json-decode.test.dx tests/json-encode.test.dx`.

[Decimal options](.claude/skills/dx/references/commands/cli.md) support optional, required, defaulted and repeated finite `f64/T` values.
The [scale command](app/scale.dx) uses `cli/decimal-or` to supply a typed factor and display it in help.
Explicit argument counts exclude defaults.
The [in-range command](app/in-range.dx) reads inclusive bounds, filters standard input and keeps the original spelling of each matching number.
Run `tests/commands.sh decimal-options` to check parsing, completion, help and tree shaking.

[Typed JSON decoders](.claude/skills/dx/references/standard-library/decoding.md) are ordinary dX functions.
Compose text, boolean, signed integer, nullable and array decoders with record constructors.
Structural errors preserve the field names and array indices leading to the problem.

`((json/read-as Type) source)` combines parsing and typed decoding.
Its `json/ReadError` distinguishes `Syntax` with a UTF-16 offset from `Decode` with a nested error.
The [JSON Lines totals command](app/json-total.dx) displays typed decoding errors through `text/Display`.
It distinguishes syntax positions from paths through parsed values and reports the input line.

`json/read-with` applies a supplied decoder to a complete document.
`json/try-lines` applies it to each line of a fallible text stream and stops at the first input, syntax or decoding error.
`Syntax` carries a one-based line and Unicode scalar column alongside the original zero-based UTF-16 offset within that line.
`Input` and `Decode` retain the line number and the original cause.
Use `json/line-position` for the same coordinates when reading a single line.
The [JSON Lines to CSV filter](app/json-csv.dx) uses `json/decode-fields` to select required keys in order.
It writes null as an empty cell and reports missing or non-scalar fields by line and path.

[Static trait methods](.claude/skills/dx/references/types/methods.md#static-trait-methods) use `:static` after the result type.
A call such as `(method/static Make zero Counter)` selects a concrete or bounded type without an existing receiver.
Ordinary and static methods share implementation checks and specialization.

[Type-directed defaults](.claude/skills/dx/references/standard-library/defaults.md) use a static method on `default/T`.
The expected type selects an implementation for `(default/value)` or a caller can supply the type explicitly.
The [default tests](tests/default.test.dx) cover independent mutable values, generic bounds and lazy fallbacks.

The self-hosted compiler supports [derived record defaults](.claude/skills/dx/references/standard-library/defaults.md#derived-record-defaults).
Written defaults and optional omissions take precedence over trait calls.
The checker rejects eager construction cycles, including cycles through generic parameters.
For a record containing `(map/T K V)`, deriving `default/T` requires `hash/Hash` for `K` and imposes no constraint on `V`.
If another field stores a required `K` directly, the key also needs `default/T`.
Run `./dx test tests/fixtures/default.dx` to exercise this extension.

[Record decoding](.claude/skills/dx/references/standard-library/decoding.md) supports `:derive [json/Decode]` and handwritten implementations.
The payments command decodes an entire batch before calculating its total.
Derived decoders require every declared key, accept explicit null for options and reject packed fields at compile time.
For configuration files, `json/decode-field-or-else` lets a handwritten decoder supply a lazy fallback for a missing key.
Present values still pass through the decoder and retain their full error paths.

[Custom JSON decoders](.claude/skills/dx/references/standard-library/decoders.md) can return `Validation` with a reason when an otherwise valid input violates a domain rule.
Combinators retain the field and index path.

The default [resident checker](.claude/skills/dx/references/commands/check.md) verifies inputs before reusing either a success or a diagnostic.
The [editor benchmark](bench/README.md#editor-check-latency) measures valid edits, invalid edits, repairs and repeated requests separately.
The self-hosted checker reuses unchanged source text and syntax across edits.
Editor requests can reuse independent checked bodies after additions, removals and replacements of `fn` and `fn/private` declarations.
Comments and separators between declarations can also change.
If a file or namespace changes its declaration count, every other kind of form must remain unchanged and in its original order.
The loader shares the original top-level forms across namespaces from each file.
The planner compares them in written order, including every import and module directive.
An isolated check requires the complete header to stay byte-identical, including generic parameters, trait constraints, effect permissions and priority hints.
The result may be a simple name, a type application or a callback type.
An edit to a function with an inference hole at any depth in its result requires ordinary checking of its file and every importer.
The [revision planner](compiler/revision.dx) compares resolved imports and walks back through every importer of the edited namespaces, including cycles.
It falls back to a complete check if the affected set includes a standard namespace or explicit trait implementation.
Otherwise, effect analysis can reuse standard helper bodies checked in the independent baseline.
The [effect checker](compiler/effect.dx) reuses a completed proof only when every function with an explicit `:effects` bound retains its checked body in the same relative order.
A single scan of the earlier functions allows unrelated helpers to shift a bounded function to a different slot.
The checker repeats the proof in declaration order when a bounded function is new, changes its checked body or moves past another bounded function.
The checker still validates callback arguments and results in [edited functions](compiler/revision.test.dx).
It can reuse a list of generic references and method calls only for the identical checked function in its original slot.
Every pass rebuilds the specialization graph and revalidates growth, exports and tests.
Generic declarations, calls to local generic functions and method dispatches remain candidates whenever the graph includes a generic declaration.
For other callers only checked standard generic declarations can contribute a specialization.
The [revision tests](compiler/revision.test.dx) check collisions, saturated masks and the distinction between growth and effect diagnostics.
Namespaces in the same source file are rechecked together.
Position queries and analysis reports share the recorded pass with checks in any request order.
A resident command or module build can reuse checked functions after an inspection of the same prepared graph and symbol index.
A direct build after an edit can also use independent bodies from a previous position query or check.
A successful build of a multi-unit program can supply one independent baseline for later edits.
The first editor check or query after an edit can reuse those functions while checking current test bodies and recording new source positions.
The [revision planner](compiler/revision.dx) identifies unchanged declarations before the compiler reuses a checked body.
The baseline includes standard functions reached during lowering.
If checking or lowering records call target predictions, the next build checks those bodies again to reproduce their metadata.
The compiler limits the extra build baseline to 1,048,576 UTF-16 code units across the loaded source files.
On a reply cache miss it checks exports and layout and emits a new binary.
A repeated build of the same kind can reuse a successful reply after rechecking the inputs.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) recovers continuation construction, leading-argument binding and resumption with ordered label and switch handlers for supported callbacks with zero, one or multiple native results.
The final `[]` in `(FnRef i32/T [])` or `(cont/T [])` denotes zero native results.
Use `ref/values` to select that entry for a dX procedure.
Applying or resuming it produces a dX unit value.
For multiple results, write the slots in order, as in `(FnRef i32/T [i32/T i64/T])`.
A matching `ref/values` entry returns both fields of a pair on the Wasm stack.
Applying it or resuming its continuation produces a right-nested pair in dX.
When a positional pattern immediately consumes every native result of `apply`, the self-hosted compiler binds or drops each stack value without constructing a temporary pair.
Keeping a pair suffix as one value still uses the ordinary pair representation.
The [recovery check](tests/cli-recovery.mjs) rebuilds a callback returning an integer, a nullable array and a wide integer twice.
Typed locals, block results, typed selections and direct function calls preserve continuation identity.
Wasm imports and exports can exchange nullable and non-null continuations through functions and globals.
The reader resolves concrete record and array types inside continuation globals and tables against the module’s declarations.
Selecting a global retains the types used by its signature and any earlier globals used by its initializer.
[Nested callback recovery](.claude/skills/dx/references/wasm-reader/callbacks.md) follows up to 16 function signatures along a chain of typed callbacks and continuations.
Each nested reference must point to an earlier type.
The reader allows 4,096 expanded callback nodes and slots per enclosing signature, counting each use of a shared type.
The reader reports `CallbackDepthLimit` or `CallbackSizeLimit` for an oversized exported signature and the recovery command prints the corresponding limit.
Handwritten dX types are independent of these recovery limits.
The [execution tests](tests/callback-recovery.mjs) check function identity, null traps, nested type mismatches and both recovery limits.
The reader resolves [concrete callback arguments and results](tests/gc-recovery.mjs) against the same declarations as direct function arguments.
A supported record or final root array in an earlier recursion group keeps its nullability and canonical layout through nested callbacks, ordinary calls and tail calls.
The reader follows the same dependencies through callback fields and elements of mutable arrays.
Named aggregate declarations separate inline signature expansions and preserve their individual limits.
Records nested inside an imported callback signature still require package identity.
Selecting an exported typed callback global retains the functions and globals needed by its initializer.
The reader also retains earlier records used only in the callback signature.
An immutable global initialized with a typed null or named function can seed a mutable cell with an equivalent function signature.
[Reference global exports](tests/gc-recovery.mjs) preserve the declared heap type, nullability and mutability across module boundaries, including when re-exporting an imported cell.
When handlers exit, resume directly or construct fresh pairs, the compiler keeps multiple results on the stack through the handler boundary.
Handlers can transfer multiple payloads and a captured continuation through a block as native Wasm results.
The compiler flattens fresh pairs according to the nested binding pattern.
Mutable global reads capture the reference before later writes.
Recovery preserves `suspend` with local and imported tags, ordered payloads and zero, one or multiple replies.
Exceptional resumption can inject a tagged payload or forward a caught exception reference.
Both forms preserve handlers for subsequent suspensions.
Recovery also supports `switch` with a typed outgoing continuation.
Both the replies to the switch and the final results of the enclosing computation can independently contain zero, one or multiple values in declaration order.
[Round trips](tests/continuation-recovery.mjs) check execution order, nullable defaults and traps on null or repeated resumption in Wasmtime.

A pair pattern directly on [`cont/suspend`](.claude/skills/dx/references/wasm-interop/suspension.md#replying-to-a-suspension) or `cont/switch` binds native replies to locals.
The compiler drops ignored replies and constructs only the pairs still needed as values.
The [execution fixtures](tests/run-wasm.sh) cover complete and partial destructuring and a returned pair.
The [command tests](tests/commands/proposals.sh) check that a switch with all replies ignored still executes once.

[Closure casts](.claude/skills/dx/references/types/casts.md) recover a callable value from `eq/T` with `ref/test`, `ref/cast` and `:is`.
The original environment survives narrowing.
A general struct pattern covers all closures.
Direct host imports keep their existing type restrictions.

[Checked callback casts](.claude/skills/dx/references/types/casts.md) accept native functions that take or return dX closures.
`ref/test`, `ref/cast` and `:is` require stable runtime identity throughout the signature.
This also permits arrays of such closures across module boundaries.
A local record without a package identity disqualifies a signature even inside a nested closure.

A [generic native reference](.claude/skills/dx/references/wasm-interop/callbacks.md) can specialize from the expected `FnRef` type, including through `cont/new` with a fully or partially known `cont/T` result.
For `ref/values`, the compiler matches zero slots to `unit/T` and multiple slots to a right-nested pair.
A [partially known result list](.claude/skills/dx/references/types/callback-choice.md#partially-known-callback-results) can specialize a zero-argument callback from a single slot.
Immediate `apply` and `cont/resume` of a fresh `cont/new` can infer the specialization from positional arguments or the expected result.
Trailing `:on` clauses are checked against the specialized continuation.
When `cont/bind` consumes a fresh `cont/new`, its supplied arguments and the expected continuation signature jointly specialize the callback.
Typed global, table and element initializers share the same entry as expressions.
An erased `funcref` alone supplies no type arguments.

For an unspecialized generic function reference, the standalone checker names the first missing type argument and the referenced function.
When `apply` invokes a native reference or a variant constructor, value argument errors identify `apply`.
When it invokes a named dX function directly, they identify the function.

The standalone compiler binds native results from named `import/values` calls and `table/call-values` directly when a pattern names or ignores every slot.
The same pattern can call a nongeneric dX function through its native entry, including a private helper with no exported label.
A right-nested pattern such as `[first [_ last]]` avoids allocating intermediate pairs.
Keeping a pair as a value still uses the ordinary pair representation.
The host function runs once even if every result is ignored.
Each boolean result is normalized before binding.
For a table call the index expression runs before the arguments and the table lookup happens after them.
Recovery preserves Wasm operand order by capturing arguments before evaluating the index.
It can recover nullable array references in indirect call signatures when their types keep the same identity across modules.
[Recovery tests](tests/recovery-fixtures.mjs) compare direct and indirect calls, tail calls and re-exports against original Wasm modules.
[Callback tests](verify/native-callbacks.mjs) check boolean normalization, non-null function references and evaluation order.
[Command tests](tests/command-result.mjs) check that a host failure propagates even when every result is ignored.

The self-hosted compiler checks [conditional pattern bindings](.claude/skills/dx/references/language/control.md) as a two-arm match.
In `(if/let pattern value then else)`, the subject runs once and only the successful branch sees the new bindings.
An optional `:when guard` after the value runs in the pattern scope only after a match.
A false guard selects the fallback in the outer scope.
The [boolean tests](tests/boolean.mjs) compare emitted bytes with explicit matches and check evaluation order.

The self-hosted compiler lowers [pattern loops](.claude/skills/dx/references/language/expressions.md#pattern-loops) to a loop with a match and an implicit break.
The [loop tests](tests/loop.mjs) compare emitted bytes and verify cursor reads through exhaustion, nested transfers and guard failure.

The self-hosted [type and definition queries](.claude/skills/dx/references/commands/types.md) cover native tags, tables, globals and linear memories at declarations, uses and export targets.
Signatures preserve payload and reply order, unsigned table limits and global mutability.
Memory signatures show the address width, exact page limits, explicit page size and sharing.
The [position tests](compiler/position.test.dx) distinguish both operands of a memory copy and separate memory names from data segment names.
The [editor tests](tests/editor.mjs) change imported signatures without changing the client and compare fresh and resident replies.

An [irrefutable alias](.claude/skills/dx/references/language/control.md) binds a whole value alongside the parts selected by its pattern.
The self-hosted compiler accepts `(:as pattern name)` in local bindings and parameter lists.
The [call tests](tests/call.mjs) check identity, closure capture and single evaluation.

The self-hosted compiler accepts [handler patterns](.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns) in `catch`, `catch/ref` and suspension handlers.
Each tag payload retains one Wasm slot and the handler projects fields before executing its body.
[Exception tests](tests/exception.mjs) check captured field values, sibling inference and the identity of a rethrown exception.

[Fresh pair bindings](.claude/skills/dx/references/language/destructuring.md) can skip allocation for nested constructors, including `pair/make`.
Pattern reads follow all initializers, so a later mutation is visible through an earlier reference.
The [command tests](tests/aggregate.mjs) compare binaries and exercise effects, traps and identity.

[Named record patterns](.claude/skills/dx/references/types/fields.md) can bind fields directly from fresh constructors and copies.
The compiler preserves evaluation order, delayed reads of nested mutable fields, packed storage conversions and visibility.
[Type queries](tests/type-query.mjs) cover shorthand, labels and renamed bindings.

[Recursive arrays](.claude/skills/dx/references/standard-library/arrays.md) have a WasmGC heap type that refers directly to itself.
The `recursive-array` namespace provides mutable slots and `immutable-recursive-array` provides immutable slots.
In each namespace `T` permits null elements and `Required` requires every element to refer to an array of the same type.
An empty `literal/required` creates a leaf while `repeat/required` builds a parent from one child.
Only nullable slots support default allocation.
Both namespaces provide `from-elements` and `from-elements/required` to allocate from a passive segment.
Use `array/init-elements` to overwrite a range in a mutable array.
All four heap types differ from ordinary arrays containing those references.
The [reader](.claude/skills/dx/references/wasm-reader/recursive-data.md) preserves this distinction when recovering an entire module or selected exports.
Ordinary type aliases still reject cycles.

The self-hosted compiler represents immutable WasmGC arrays with `(immutable-array/T Element)`.
Slot mutability is part of the type and does not affect objects referenced by those slots.
[Constructors and accessors](.claude/skills/dx/references/standard-library/arrays.md) support fixed literals, repeated values, default initialization, passive segments and copying into a mutable destination.
The [recovery tests](tests/cli-recovery.mjs) exchange arrays between original and rebuilt modules, including recursive groups that contain both layouts for the same element type.

[Array patterns](.claude/skills/dx/references/types/patterns.md) match exact lengths or a prefix ending in `:rest`.
Use [`:bytes`](.claude/skills/dx/references/types/patterns.md#byte-patterns) and [`:u16`](.claude/skills/dx/references/types/patterns.md#raw-16-bit-patterns) for unsigned packed slots in mutable or immutable arrays.
Mutable arrays accept `(:array first :rest tail)`, `(:bytes tag :rest payload)` and `(:u16 word :rest remaining)` according to their storage type.
A named suffix captures a fresh shallow copy of the subject's remaining elements before the guard runs.
Bare `:rest` and `:rest _` ignore the same suffix without allocating.
For computed bounds, `array/slice`, `byte-array/slice` and `u16-array/slice` return an optional copy of a half-open range.
The [hello script](app/hello.dx) handles empty and nonempty arrays exhaustively without copying the remaining arguments.
The checker tracks coverage by length and element, checks the length before any element read and accounts for mutations in guards.
The [copy command](app/copy.dx) handles zero, one and excess arguments this way.

[Checked type patterns](.claude/skills/dx/references/types/casts.md) test runtime identity before inspecting the contents of an erased reference.
In `(:is events/Count {valid true value n})`, an invalid count remains available to later arms, as do references of other types.
[Executable tests](tests/checked-patterns.test.dx) cover aliases through mutable guards, identical record layouts and nested type tests.

[Nullable patterns](.claude/skills/dx/references/types/nullable.md) check the contents of present references separately from null.
For example, `(non-null {valid true value n})` binds a field only after the record passes both tests.
[Executable examples](tests/nullable-patterns.test.dx) cover nested arrays, enum payloads and mutable guards.

[Packed record patterns](.claude/skills/dx/references/types/fields.md#packed-fields) check exhaustiveness and reachability over the field’s unsigned 8-bit or 16-bit range, including after guard mutations.
Extracted values retain type `i32/T`.

[Byte patterns](.claude/skills/dx/references/types/patterns.md#byte-patterns) support exact lengths, prefixes, guards and nested alternatives on `byte-array/T`.
The checker restricts patterns to 0 through 255 and binds each byte as `i32/T`.
The [Wasm reader](std/wasm.dx) and [WebSocket reader](std/websocket.dx) check headers directly on packed buffers.

[Pattern diagnostics](.claude/skills/dx/references/language/destructuring.md) point to the opening delimiter of a mismatched pair or record pattern and show the actual type.
The [resident checker tests](tests/check-session.mjs) compare repeated patterns after edits with fresh checks.

[Duplicate pattern diagnostics](.claude/skills/dx/references/language/destructuring.md) distinguish a repeated field from a repeated variable and point to the second occurrence.
The [discard tests](tests/discards.test.dx) cover repeated `_` and shadowing across separate bindings.

[Malformed pattern diagnostics](.claude/skills/dx/references/language/destructuring.md) point to the incorrect pair or entry, including inside nested patterns in imported files.
A missing record binding shows both shorthand and explicit renaming.

[Sequential binding diagnostics](.claude/skills/dx/references/language/destructuring.md) identify malformed `let/*` entries in source order before expansion.
The compiler distinguishes a missing list, an incomplete entry and an invalid binder.
The standalone checker reports the local name on initializer mismatches even when a nested binding or sequence supplies the value.

[Whole-pattern annotations](.claude/skills/dx/references/types/partial.md) guide pair and record initializers in `let` and `let/*`.
Named locals, pattern annotations and `as` share inference for generic calls.
A known component of the result can supply the element type of an empty array.

[Nested generic calls](.claude/skills/dx/references/types/partial.md) carry partial result types through individual type parameters.
Repeated occurrences of a parameter and explicit type arguments can fill complementary holes.
The compiler checks the original constraints independently.

[Compound arguments](.claude/skills/dx/references/types/partial.md) pass known components to generic calls in function arguments and record fields.
`dx type` reports the inferred type at each underscore in an array literal’s element annotation.

[Deferred generic calls](.claude/skills/dx/references/types/partial.md) can use type information from later arguments and record fields.
Two calls passed to the same function can supply complementary components.
The runtime keeps written evaluation order and early exits.

[Record field inference](.claude/skills/dx/references/types/partial.md) shares known type components between calls in separate fields, including named fields and reordered aliases.
An empty array at the end of `do` can receive a type from a later operand.
Earlier statements keep their own type context.

[Array inference in branches](.claude/skills/dx/references/types/partial.md) lets an empty array in a local binding’s body, an `if` branch or a `match` arm use a sibling array or a later argument.
The checker retains lexical scope and excludes values after unconditional exits.

[Private helpers](.claude/skills/dx/references/language/pipelines.md) infer array elements across explicit returns and the final expression for both `_` and `(array/T _)` results.
When no exit determines an element type, the standalone checker points to the unresolved result hole.
For a partial enum result it follows the written order of the holes through aliases and reports a conflicting fixed payload type before a missing type.

The standalone checker reuses completed private results by defining namespace and name within one checking pass.
It follows dependencies on an explicit worklist so long chains of inferred results do not exhaust the Wasm call stack.

A later argument can also type both empty operands of `select`.
Its operands and condition still run in source order.

[Lambda results](.claude/skills/dx/references/types/callback-choice.md) infer array elements across explicit returns and the final expression.
Sibling callbacks in a conditional or array can supply the element type.
Captures and return destinations remain local to each lambda.
For nested callbacks the standalone checker reports an unsolved input at the parameter or its written type hole.
If a written result lacks evidence, it reports the unresolved result hole while preserving errors inside unrelated initializers.
An argument that exits cannot fill a hole in an applied callback’s local type or ascription.

When an `if` or `match` arm needs a callback parameter type, another arm can supply it.
The callback still infers its own result from its returns and final expression.
An empty array or an unconditional exit can use the sibling’s result type.
If both callbacks are valid but their types disagree, the diagnostic compares their signatures in source order.
For `select`, a known first callback can constrain the second operand directly.

[Generic callback results](.claude/skills/dx/references/types/callback-choice.md#partially-known-callback-results) can obtain array element types from later arguments, other callbacks and constructor fields.
This works when the signature names the entire array with a type parameter or spells out the array constructor.

[Generic trait methods](.claude/skills/dx/references/types/traits.md#generic-trait-methods) infer their own type arguments at each call.
Receiver arguments precede method arguments when specializing the implementation.
The compiler checks method targets even when no call selects the implementation.
A target can require fewer bounds on a method parameter than the trait declares.
It cannot require stronger bounds.
Packed trait objects require fixed signatures.
The compiler supports `trait/object` and `trait/view`.
An object introduces ordinary functions for its own method labels.
Inherited methods and methods on a view remain accessible through `method`.
Packing evaluates the receiver once and shares it across the stored closures.
An inherited method keeps its original argument and result types even when the packing namespace has no direct import for those types.

The self-hosted compiler supports [packed methods returning their own type](.claude/skills/dx/references/types/views.md#returning-a-packed-receiver) directly as `Self` or inside `(option/T Self)` or `(result/T Self E)`.
The generated closure packs the returned concrete value in the original view, including its type arguments and child methods.
Each call runs once and preserves `None` or the original `Err` payload.
The [packed view tests](tests/fixtures/packed-view.dx) exercise two implementations, inherited methods, defaults, typed errors and repeated calls.

A [packed cursor](tests/fixtures/persistent-cursor.dx) can return `(option/T (pair/T Item Self))` directly to `iter/unfold`.
The step keeps the item and packs the successor into the original child view.
A fallible step returns `(result/T (option/T (pair/T Item Self)) E)` to `iter/try-unfold`.
Each pull invokes the method once until the first error or normal exhaustion.
The compiler preserves the item and error values and only packs a successor for a successful item.
Only the standard option, result and pair declarations qualify, including through import aliases.
Additional parameters, yielded items, error types and other nested results cannot contain `Self`.

The self-hosted compiler supports [bound instance methods](.claude/skills/dx/references/types/methods.md#binding-an-instance-method) with `(method/bind Trait label receiver)`.
It evaluates the receiver once and returns a closure over the remaining arguments.
The receiver determines associated types and the expected callback signature can specialize generic methods.
The [binding tests](tests/fixtures/bound-method.dx) cover shared cursor state, escaping callbacks, packed results and argument order.
An immediate `(apply (method/bind Trait label receiver) args ...)` infers method parameters from the arguments and expected result.
It lowers to a direct method call with the receiver evaluated first.
Editor queries show the specialized callback type without the receiver and argument errors count from the first supplied argument.

An unannotated local such as `(let save (method/bind Keep keep x) (save 42))` can infer the callback signature from its use.
The checker retains the receiver’s lexical scope while checking the arguments in the caller’s scope.
Direct calls, `apply` and higher-order uses share one specialization across aliases.
If the signature remains unresolved, the diagnostic points to the method label.

The self-hosted compiler accepts [unbound method references](.claude/skills/dx/references/types/methods.md) such as `(method/ref order/Ord compare i32/T)`.
An instance callback takes the receiver first and a static callback takes only the declared parameters.
The written type selects the implementation, including inherited and default methods.
Immediate application emits a direct call and generic references share the inference rules of bound methods.

An [instance reference](tests/fixtures/method-reference.dx) such as `(method/ref order/Ord compare _)` infers its receiver from the first callback input or the first argument of an application.
A local reference can wait for a later call and shares the resulting signature with its aliases.
The compiler checks fixed annotation slots after specialization and reports the inferred receiver at the underscore.
A static method can infer its implementation type from the expected callback or call result when the declaration returns `Self` directly or inside a type such as `(option/T Self)`.
The first argument of a static method is always an ordinary argument.
Write the type explicitly when the result context leaves `Self` unknown.

[Associated types](.claude/skills/dx/references/types/traits.md#associated-types) let a trait declare `(type Item)` and each implementation define it.
Whole constructors use `:params [E]` to name their receiver arguments.
The same fold contract works directly with `array/fold` and `list/fold`.
Inside a bounded function the element stays abstract until specialization.

[Associated type projections](.claude/skills/dx/references/types/traits.md#naming-an-associated-type) use `(type/of Trait Member Receiver)` in function signatures and local annotations.
Private result inference preserves the receiver across arrays and callbacks.
A caller must supply evidence for the receiver independently of the item type.

[Associated type equalities](.claude/skills/dx/references/types/item-types.md) on named functions and generic methods can fix an item to a concrete type.
For example, `(T (Fold (Item i32/T)))` supports integer addition in a fold callback.
The checker verifies the equality at calls and rejects implementations that strengthen the method contract.

[Shared item types](.claude/skills/dx/references/types/item-types.md#sharing-an-item-type) use a projection on an earlier parameter.
For example, `(T Source) (U (Sink (Item (type/of Source Item T))))` lets a function write to a sink using a value read from a different type.
Generic methods can declare the same relation.
The checker follows chains in declaration order and rejects self references and forward references.

[Item parameter inference](.claude/skills/dx/references/types/item-types.md#inferring-an-item-parameter) lets `(fn (read-value E (T (Source (Item E)))) [(x T)] E ...)` infer `E` from the receiver.
Generic methods, named callbacks and private result inference use the same relation.
The compiler checks explicit arguments and other inferred types for agreement.
Knowing the item alone cannot select a receiver.

[Shared key lookup](.claude/skills/dx/references/standard-library/maps.md) infers `Key` and `Value` from a `lookup/Lookup` receiver.
`lookup/get` uses the map’s hash index or returns the first equal key’s value in an array, list or vector of pairs.
The returned option distinguishes missing keys from stored `None` values.

[Layered lookup](.claude/skills/dx/references/standard-library/maps.md#layered-lookup) uses `lookup/of` to pack sources as live `(lookup/T K V)` views.
Arrays, lists and vectors of views implement `lookup/Lookup` and stop at the first hit.
`vector/find-map` and `array/find-map` join the list and iterator operations for ordered searches that return a transformed value.

`vector/append` extends the first vector in place with the original elements of the second.
Appending a vector to itself duplicates its original contents once and preserves element identity.
[Vector searches](tests/vector.test.dx) visit the original elements in order and ignore later appends.
`vector/any`, `vector/all` and `vector/find` stop as soon as the result is known.
`array/find-index` and `vector/find-index` return the zero-based position of the first match or `None`.
The compiler uses these operations to locate declaration parameters, detect duplicate bounds and check for overlapping implementations.

[Shared folds](.claude/skills/dx/references/standard-library/folds.md) use `fold/Foldable` to infer callback inputs across arrays, lists, vectors, queues, iterators, homogeneous pairs and user-defined collections.
Import `std/fold` for `fold/left`, `fold/for-each` and `fold/count-if`.
The command binary stays identical when the import is unused.

[Reductions](tests/fold.test.dx) start with the first item and combine the remaining items from left to right.
`fold/reduce` returns an option and `fold/try-reduce` wraps that option in a result to distinguish empty input from a failed step.
`fold/min` and `fold/max` use the ordering methods of the item type.
`fold/min-by` and `fold/max-by` evaluate each key once and keep the first item on a tie.

[Grouping](tests/group.test.dx) evaluates the key once per item and requires only the key to implement `hash/Hash`.
`fold/group-by` preserves traversal order in a fresh vector per key.
`fold/count-by` keeps an `i32/T` count per key without storing the items.
`fold/try-group-by` and `fold/try-count-by` return the complete map on success or the first key error.
The failing item is consumed and later items remain available.

[Shared searches](tests/fold.test.dx) use `fold/TryFold` for `fold/any`, `fold/all`, `fold/find`, `fold/find-index` and `fold/find-map`.
Queues preserve arrival order and remain available for another traversal.
[Sequence searches](tests/sequence-search.test.dx) count positions from zero at the beginning of each search.
`list/any` and `list/all` short-circuit and `list/find-index` returns the first matching position.
`iter/find-index` consumes through the match and leaves the remaining items available.

[Fallible iteration](tests/unfold.test.dx) starts with `iter/try-unfold` and a state transition returning `(result/T (option/T (pair/T Item State)) E)`.
The iterator yields an `Ok` per item and at most one final `Err`.
Normal exhaustion produces no further item and neither terminal case calls the transition again.
`iter/fold-results` combines successful items with a plain step and returns the first error without pulling again.
The [fallible collectors](tests/collect.test.dx) expose `try-of-iter` in the array, vector, list, queue, map and set namespaces.
They preserve the ordering and duplicate rules of `of-iter` and return either the complete collection or the original error payload.

[List sizing](tests/list.test.dx) uses `list/length` for full counts and `list/compare-length` for a bounded comparison with an `i32/T` count.
The latter returns `order/T` without requiring the elements to implement `order/Ord`.
The compiler counts repeated callback sites and the Wasm reader checks result arity with these operations.

`list/for-each` and `list/try-for-each` visit items in order with bounded call-stack space.
The fallible traversal stops at the first error and preserves its identity.
Both skip the callback on empty input.
Use `fold/for-each` for code that works across collection types.

`list/append` shares the right tail and reuses the nonempty input if either side is empty.
`list/concat` and `list/flat-map` join groups in linear time and share the last nonempty group.
`list/flat-map` evaluates each callback once in input order.

Child traits can use inherited associated types in new method signatures.
Two inheritance paths to the same declaration agree.
Unrelated declarations of the same name are ambiguous when used.
[Fallible folds](.claude/skills/dx/references/standard-library/folds.md) use this in `fold/TryFold`, which extends `fold/Foldable`.
Shared traversal stops on the first error and leaves any remaining iterator items available.

[Mapped error propagation](.claude/skills/dx/references/types/errors.md#translating-errors-during-propagation) uses `(try/result value :map-error mapper)`.
Only the failure branch evaluates and calls the mapper.
Direct lambda mappers in commands use local slots.
The Wasm reader, JSON-RPC decoder and file operations use this form.

[Lazy option errors](.claude/skills/dx/references/types/propagation.md#returning-an-error-for-a-missing-option) use `(try/option value :error expression)` inside a result-returning function or lambda.
Only `None` evaluates the error expression.
Command lookup uses this to compute spelling suggestions on demand.
JSON-RPC decoding distinguishes missing fields from malformed values.

[Lazy defaults](.claude/skills/dx/references/standard-library/results.md) use `option/value-or-else` with a zero-argument callback or `result/value-or-else` with an error handler.
Use `option/or-else` to try another optional lookup.
It preserves a present option by identity and invokes the fallback once on absence.
Use `result/or-else` for fallible recovery, including a change of error type.
Success wraps the original payload in a fresh `Ok` of the output type.
The compiler omits an unused callback literal for a fresh `Some` or `Ok` in command builds.
Both argument expressions still run in order.
For example, in `(option/value-or-else (variant option/T Some (read)) (do (log) (lambda [] (retry))))`, the command calls `read` and then `log`.
It can omit the import for `retry`.

The compiler eliminates the failure branch of [immediate successful propagation](tests/known-branch.mjs) through `try/option` and `try/result`.
The payload of a fresh `Some` or `Ok` still runs once, including any side effects or trap.
The compiler also omits the unused arm of a literal `if` after checking both paths.
[Literal command tests](tests/literal.mjs) compare signed and unsigned i32 comparisons, UTF-16 code unit lookups and text matches with their constant results.
The standalone compiler bounds evaluation of closed expressions and emits ordinary code when it cannot prove a result.
An out-of-bounds lookup still traps at runtime.
A text match omits guards for impossible patterns and evaluates remaining guards in order.
A command can omit imports used only on these unreachable paths.
The operands of `select` remain eager even with a constant condition.
A command can drop the unused value and its callback import after preserving the effects and traps of both operands and the condition in source order.
The compiler can omit later arguments, calls and their imports after an immediate `None` or `Err` in a strict expression.
Earlier operands still run in source order, including calls with reordered arguments.
[Executable tests](tests/known-branch.mjs) cover effects, traps, runtime branches and local exits from immediate lambdas.
The compiler still checks the types of expressions following a known failure.

[Compound item constraints](.claude/skills/dx/references/types/item-types.md#inferring-parameters-inside-an-item) infer earlier parameters inside a type such as `(Item (array/T E))` or `(Item (-> A B))`.
Generic functions and methods can forward the same equality.
Repeated parameters must agree and nested projections still require a known receiver.

[Folding a collection of results](.claude/skills/dx/references/standard-library/folds.md) uses `fold/try-values`.
A `fold/TryFold` receiver with item `(result/T A E)` supplies both the callback input and the error type.
Traversal stops on the first input or callback error and leaves the rest of an iterator unread.

[Receiver items in method bounds](.claude/skills/dx/references/types/item-types.md#using-the-receivers-item-in-a-method-bound) let a destination require a source with a matching item.
In `(Source (Item Item))`, the right-hand side refers to the enclosing trait's item.
This also works for inherited items, default methods and the whole receiver through `Self`.

[Method projections](.claude/skills/dx/references/types/traits.md#projecting-an-item-in-a-method-signature) support `(type/of Source Item S)` in trait method parameters and results.
A later argument can determine an earlier callback's input.
Declaration checks also cover unused traits and projections on `Self` through a parent.

`dx check` and `dx type` recognize standard library files by their `std/NAME.dx` path.
They check the edited file in its own namespace, so a name such as `get` can coexist with field access.

[Trait member queries](.claude/skills/dx/references/commands/types.md) show symbolic method signatures and associated types at their declaration.
On an implementation label, `dx type` substitutes the receiver and its item definitions while keeping method parameters distinct.

[Fixed trait views](.claude/skills/dx/references/types/views.md#packing-a-view-with-fixed-associated-types) pack different receiver types into one opaque type.
A view such as `(trait/view IntSource :of (Source (Item i32/T)) :pack pack)` checks the equality at the pack call and supplies it to generic callers.
Multiple items, inherited methods and nested callback types are supported.

[Generic trait views](.claude/skills/dx/references/types/views.md#generic-trait-views) use `(trait/view (SourceOf E) :of (Source (Item E)) :pack pack)`.
The receiver determines the item type, including through imported pack functions.
Each specialization remains a distinct type.
Unused specializations can disappear entirely from a command.
The standalone checker follows [generic references](compiler/instance.dx) before emission.
It rejects recursive calls that repeatedly wrap a type argument in another constructor, including calls through imported trait defaults.
Repeated calls at one type and finite permutations of type arguments are valid.
For example, a recursive call can replace `(A B)` with `((array/T B) i32/T)`.
Even when both slots start with the same type, the second slot becomes constant and the first settles at `(array/T i32/T)` on the next call.
The [checker tests](compiler/program.test.dx) compare three-slot calls with an independent simulation of array depth.

The [layout check](compiler/growth.dx) also rejects unbounded growth in record and enum declarations before a program uses them.
For example, a field of type `(array/T (Tree A))` can reuse the enclosing `(Tree A)` layout.
A field of type `(Tree (array/T A))` would require a new specialization at every level.
Transparent aliases can forward, wrap or discard parameters across namespace boundaries.

[Mutable cursors](.claude/skills/dx/references/standard-library/iterators.md#adapting-a-mutable-cursor) implement `iter/Cursor` and adapt to `iter/T` with `iter/of-cursor`.
CSV rows, decoded CLI input, streamed lines and words return optional items directly.
Iterators and lookahead cursors share this contract.
The existing iterator representation keeps its direct pull operation and avoids an extra forwarding call.

[Iterator batches](.claude/skills/dx/references/standard-library/iterators.md) collect consecutive items into independent arrays on demand with `iter/chunks`.
For overlapping runs, `iter/windows` yields complete windows and advances by one item between results.
The [cursor tests](tests/cursor.test.dx) verify exact pull counts, early termination, nonpositive sizes and a short final batch.

[Streaming UTF-8](.claude/skills/dx/references/standard-library/encoding.md#streaming-utf-8) accepts a synchronous read callback or a fallible byte iterator.
The CLI supplies the descriptor read and owns file cleanup.
The decoder preserves source errors and reports an invalid sequence once after any valid prefix.
The [UTF-8 tests](tests/utf8.mjs) compare every first byte and every second byte after a legal multibyte lead with a strict streaming decoder.
A malformed prefix fails immediately even when it is shorter than the indicated sequence length.

[Native exports](.claude/skills/dx/references/wasm-interop/exports.md) can return fresh right-nested pairs as separate Wasm results.
The standalone compiler emits the fields of positional `new pair/T` and `pair/make` in order through sequential bindings, explicit returns and final conditionals.
An existing pair is evaluated once before the compiler reads its fields.
The self-hosted compiler can destructure a conditional directly and return a different set of results from the binding body.
Guarded matches and dense integer dispatch can return multiple values while preserving pattern order and guard effects.
[Recovery tests](tests/cli-recovery.mjs) verify that compiling a recovered two-result conditional twice produces identical bytes.
Conditions run once and preserve branch hints.
Direct and indirect tail calls forward all results without extra field reads.
[Command checks](tests/aggregate.mjs) cover reference identity, traps, effects and early returns.

A [single-use local lambda](.claude/skills/dx/references/types/lambdas.md) passed to a generic function can infer its inputs from other arguments or the expected call result.
Without a mapper, `try/result` uses the surrounding return type for errors and the expression context for successes.
With `:map-error`, the surrounding error type guides the mapper’s output.
The mapper’s input can then supply a missing error type for the operand.
The callback body can determine an independent result type.
Plain aliases and later bindings in the same `let/*` chain preserve the lambda’s original captures.

The checker can use literals, typed locals, declared call results, nested generic calls, array elements, record fields and enum payloads.
It also combines the value arms of `if`, `if/likely`, `if/unlikely`, `select` and `match`.
The final expression of a `do`, `let` or `let/*` argument can supply the input.
Each initializer sees the preceding bindings.
Pattern bindings are local to the corresponding guard and body.
Guards and exiting arms supply no callback input type.
For example, `option/map` identifies the enum in both arms of `(if flag (variant _ Some 41) (variant _ None))`, and the payload supplies the callback input.
[Callback tests](tests/callback-results.test.dx) cover type inference and evaluation order.

The [WasmGC emitter](compiler/emit.dx) lowers checked expressions directly into Wasm bytes.

The encoder uses an explicit stack to emit operands in source order.
Both arms of a tail-position `if` inherit tail position.
Eligible direct self calls can branch back to a loop in the same frame.
Other direct tail calls use `return_call` when their result layouts agree.
Calls in conditions, arguments and arithmetic use `call`.
Functions with the same signature share one Wasm type.
Boolean and unit results use distinct named recursive groups before the inline integer signatures.

Use [`./dx build --module FILE.dx`](README.md#building-a-wasm-module) for a plain Wasm module with no generated command wrapper.
The entry namespace supplies public monomorphic functions alongside explicit exports unless `(module/exports explicit)` disables implicit exports.
The standalone compiler builds these through `module-inputs` and caches them independently of commands.
The compiler supports Wasm and WAT output for one-shot and resident module builds.

[Build sessions](.claude/skills/dx/references/commands/check.md#build-sessions) keep the compiler loaded between edits.
Start `./dx build --stdio FILE` and send `build` on its own line after each save.
A successful reply follows replacement of the Wasm or WAT output.

The standalone session validates the Wasm bytes and checks the destination against the compiler and loaded source files before replacing it.
Failures leave the last successful output intact.
[Paired edit timings](bench/README.md#build-sessions) compare build sessions with one-shot builds.

[Nested initializers](bench/README.md#callback-inputs-in-the-resident-checker) in plain and fully annotated bindings use an explicit checker stack for `let`, `let/*` and the final expression of `do`.
Callback inference shares the unconditional exit scan across nested initializers.
A lambda whose body only traps needs a result annotation or a contextual result type.
The [command tests](tests/depth.mjs) check identical binaries for inferred and annotated callbacks, count effects at 1,024 levels and verify that early return skips later effects.

[Parameter](.claude/skills/dx/references/language/arguments.md#parameter-defaults) and [named field defaults](.claude/skills/dx/references/types/fields.md#field-defaults) accept `(variant _ Case)` for cases without payloads.
Omission uses the declaring namespace’s constructor access.
Explicit values use the caller’s access.
Generic defaults require independent evidence for the type arguments.
In a default, `dx type` shows the declared enum type at `_` and the constructor signature at the case name.

[Enum values](.claude/skills/dx/references/standard-library/defaults.md#enumerating-cases) use `:derive [enum/Values]` on payload-free enums.
`((enum/values Unit))` returns a fresh array in declaration order.
The [measure command](app/measure.dx) uses these cases for parsing, help and completion while choosing its own spellings.

[Defaulted choices](.claude/skills/dx/references/commands/choices.md) use `(enum/alternatives fallback)` with `enum/Values` and `equal/Eq`.
[Greet](app/greet.dx) supplies its fallback once and keeps the other cases in declaration order.
[Array filtering](.claude/skills/dx/references/standard-library/packed.md#array-traversal) evaluates the predicate once per slot and returns a fresh array.

[Derived equality for payload-free enums](bench/README.md#derived-enum-operations) compares two case tags directly.
The compiler retains the ordinary function call and evaluates both operands even for a single case.
Enums with payloads still compare the fields of the selected case.

[Derived hashing and ordering](bench/README.md#derived-enum-operations) also use case tags for payload-free enums.
The hash is the declaration index starting at zero.
Ordering compares those indices, or returns `Equal` for a single case after evaluating both operands.
Payload mixing, lexicographic comparisons and handwritten implementations keep their existing behavior.

[Payload-free enum layout](bench/README.md#derived-enum-operations) uses one WasmGC struct per enum.
Each construction still allocates a fresh reference with an immutable tag.
Imported types retain their owner, name, type arguments and case count in the recursion group.
Rebuild both sides of a Wasm interface that passes these types when upgrading from the previous layout.
Enums with payloads retain their separate case subtypes.

[Derived enumeration](bench/README.md#derived-enumeration) uses an array literal for up to eight cases and a counted loop for larger enums.
Every call creates a fresh array with one fresh value per case in declaration order.
The loop avoids the fixed array length limit enforced by V8.

[Array lowering](compiler/emit.dx) uses individual stores for dynamic literals above the 10,000-element limit of `array.new_fixed`.
The first element initializes the destination, including arrays of non-null references.
Subsequent elements run once in source order.
Command optimization can still discard unused arrays and project constant indices before lowering.

[Constant byte literals](bench/README.md#constant-byte-literals) keep only the low eight bits of each integer.
The compiler selects a fixed array, a repeated byte or a passive data segment.
Identical payloads can share segment storage.
Each evaluation still creates a fresh mutable buffer.
Command builds can fold constant signed and unsigned reads without retaining the segment.

[Base64](.claude/skills/dx/references/standard-library/encoding.md) supports canonical padded encoding and strict decoding in one call or incrementally.
The [command](app/base64.dx) encodes stdin without a newline.
Use `-d` for all-or-nothing decoding or `-d --stream` to emit complete groups before the input ends.
Base64 errors carry an absolute UTF-16 offset of type `i64/T`.
Use `finish-encode` and `finish-decode` for the two stream directions.

[Callback receiver patterns](.claude/skills/dx/references/types/receiver-patterns.md#function-patterns-in-trait-implementations) bind generic parameters inside `->`, `FnRef` and `cont/T` signatures.
A signature can be the [receiver itself](.claude/skills/dx/references/types/receiver-patterns.md#implementing-a-trait-directly-on-a-function) or sit inside an array, struct or enum.
Inputs and results can supply associated types.
Matching and overlap checks distinguish closures, native functions and continuations, count inputs and results separately and enforce repeated parameters.

[Nullable receiver patterns](.claude/skills/dx/references/types/receiver-patterns.md#nullable-reference-patterns) bind parameters inside known reference constructors.
A nullable reference can be the receiver itself or part of a larger pattern.
A nullable row and a non-null row can have separate implementations.
This distinction survives alias expansion.

[Monotonic timing](.claude/skills/dx/references/standard-library/time.md#durations-and-monotonic-time) separates pure signed durations from clock reads.
`text/Display` and `duration/parse` round-trip signed nanoseconds exactly using `ns`, `us`, `ms` and `s`.
The [timing command](app/time.dx) measures a child process and checks an optional `--max` threshold after it exits.
[Named and positional durations](.claude/skills/dx/references/commands/cli.md) support required, optional, defaulted and repeated values without importing a clock.
Scripts and native builds use an explicit [clock grant](.claude/skills/dx/references/commands/grants.md#monotonic-clock).

[CLI argument conversion](bench/README.md#cli-argument-conversion) is independent of argument position.
Named and positional integers share bounds checking and conversion.
Each explicit occurrence is validated as it arrives.
Typed storage is allocated on the first successful conversion, and defaults stay separate from explicit values.
Commands without integer declarations can omit the signed integer parser.

[Positional decimals](.claude/skills/dx/references/commands/cli.md) support required, optional, defaulted and trailing values.
Use `--` before negative positionals.
Every value must be finite, including a default with an explicit override.

[Repeated local calls](.claude/skills/dx/references/types/forwarding.md) can infer a shared lambda signature from direct calls and `apply`.
For example, `(let add (lambda [x] (+ x 1)) (+ (add 19) (add 21)))` evaluates to 42.
Calls through plain immutable aliases contribute to the same signature.
Rebinding a name hides only that name, including in a match arm.
The checker validates each argument against the shared signature and keeps ordinary closure evaluation.

[Repeated callback arguments](.claude/skills/dx/references/types/receivers.md) can infer lambda inputs from fixed and generic named functions.
Labeled arguments, explicit type arguments and immutable callback aliases work together.
A lambda can also be called directly while computing an argument for a function that receives it.
A concrete callback result guides the body even with annotated inputs or earlier direct calls.
When the result stays open the checker uses the body.

[Partial callback results](.claude/skills/dx/references/types/receivers.md) combine information from multiple uses of the same lambda.
A receiver can fix the error type of `result/T` while the callback determines the success type.
Receivers may also constrain complementary slots of a shared enum or record.
Each call retains its own generic bindings.

For local constructor callbacks, `dx type` shows the instantiated signature at each call.
A lambda used at several call sites keeps its generic signature at the binding even when two calls share one specialization.
A single call can determine a concrete lambda type.
A stored callback has a fixed signature.
A `variant/fn` reference retains its constructor signature at the case name.

Run `./dx test` to discover `*.test.dx` files recursively from the working directory.
Pass a file explicitly to run tests in any dX source or Markdown document.

[Test compilation](bench/README.md#test-runner-feedback) uses up to twelve workers by default, limited by available CPUs and a budget of one GiB of available memory per worker.
Uncached loose suites in the same directory can share a compiler process with identical workspace grants.
Each group contains at most four entries.
Documentation blocks can share a batch with other blocks, including different examples from the same file.
Library suites and large compiler suites keep separate invocations.
The compiler builds an independent source graph per suite and returns its module, listing or diagnostic before processing the next entry.
The [command tests](tests/dx-test.mjs) compare the framed bytes with individual compilations across an intervening failure.
The runner gives each case a fresh instance and reports results in discovery order.
Imported suites run serially.
The runner shares workers across ready suites without Wasm imports.
It splits large selections at test boundaries and drains pending results before a host call, a file error or the next validation batch.
All seeds of a property run in order and stop at the first failure.
If a worker runs out of stack space, the main thread retries the affected case.
A host that forbids worker threads runs tests serially.
Use `./dx test --jobs 1` for a serial comparison.

Use `./dx test --compiler FILE.wasm` to compile source tests with a [standalone compiler](README.md#bootstrap-the-standalone-compiler).
The same runner handles filtering, ordered reporting and property replay.
Pass a Markdown file explicitly to compile its named examples independently.
The standalone compiler checks each file or example and resolves standard library sources from the launcher’s checkout.
The runner caches compiled suites and checked listings.
The compiler hashes each source snapshot before returning the suite.
The runner verifies the compiler bytes and every input hash before reuse and runs each selected case again.
Suites in one synchronous validation batch share hashes of imported dX files.
Every record still checks the canonical path and its own expected digest.
Entries, documentation blocks, manifests and lockfiles are checked independently.
Each Markdown block has its own record keyed by document path and block number.
Library suites also track the granted workspace, each manifest, the presence and contents of `dx.lock` and every verified Git snapshot file.
For `--list` it returns test names and source ranges without generating Wasm.
The runner filters after checking all test bodies and reports locations in Unicode scalar columns.

[Producer metadata](.claude/skills/dx/references/wasm-reader/metadata.md#producer-metadata) is optional.
`wasm/producers` reads ordered fields from all matching sections and `wasm/encode-producers` writes one complete custom section.
Both preserve duplicate names and empty versions.

`wasm/target-features` reads used and disallowed features in section order and `wasm/encode-target-features` emits a single section.
These declarations preserve unfamiliar names and carry no authority to change the enabled Wasm proposals.

[Wasm debug names](.claude/skills/dx/references/wasm-reader/sections.md) now cover types, struct fields, control labels, element segments and data segments.
The reader checks nested maps independently for each owner and reports malformed metadata at its byte offset.

[Segment recovery](.claude/skills/dx/references/wasm-reader/sections.md) preserves eligible data and passive element names across declarations, bulk operations, array construction and initialization and drops.
Positional fallback labels retain the original segment indices.

[Struct field recovery](.claude/skills/dx/references/wasm-reader/aggregates.md) shares field labels across equivalent Wasm types.
Debug names affect declarations and field accesses only after the reader determines structural identity.
For `ref.test`, `ref.cast`, `br_on_cast` and `br_on_cast_fail`, a concrete operand can prove ordinary membership by its parent chain.
An exact target still requires dynamic identity.
For a dynamic check using a structural layout, the reader marks the target group and every group providing a parent with `:wasm/structural`.
Every named member of those groups must be a record or declared array with [checked immutable storage](.claude/skills/dx/references/types/subtyping.md).
The reader preserves a trailing compact marker only when no retained code or declaration needs its callback type, including through an equivalent group.
A record field may reference a standalone immutable packed array, retaining its width, nullability and exactness.
Writable fields and mutable packed arrays remain excluded from the structural layout.
[Branch tests](tests/cli-recovery.mjs) distinguish a final record from its open parent and a separate root with the same fields.

A closed module can use [private record casts](.claude/skills/dx/references/wasm-reader/groups.md#private-record-casts) when an immutable field references an earlier record or a standalone packed or numeric array.
The earlier record can be a sibling in the same group, as in the tail field of a list link.
Private records can also have writable i32, i64, f32 and f64 fields, including fields inherited from an open parent.
A writable reference can hold a record from an earlier recursion group, such as the current phase of a Base64 decoder.
It can also hold a standalone final array of mutable bytes, as in the pending bytes of a UTF-8 decoder.
A gzip decoder can replace the array that holds those byte arrays while accumulating members.
This outer array must be standalone and final with mutable non-null references to an earlier standalone final array of mutable bytes.
Numeric arrays retain their element type and mutability, including the mutable i32 words of a bitset.
A standalone final array can also have mutable, non-null slots of an earlier final record with no parent.
A writable field can hold this array, as in the growable vector of directory entries in `directory/decode-page`.
Private records can carry multiple trailing compact markers when the compiler splits a long identity into chunks.
For a tag-only enum, the case-count function precedes these markers and follows a single open record with one immutable i32 tag.
Every marker and case count contributes to the group's identity and must remain unused as a callback.
The reader checks every import and export even for single-export recovery.
Only scalar functions and exported linear memory may cross this boundary.
Fresh nominal records preserve the module's observable casts and traps without promising external linkage for those private types.

[Records with recursive callbacks](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can be recovered from a WasmGC recursion group with a single record or parent chain followed by its callback.
The callback must refer to the last record in at least one parameter or result and may also refer to its ancestors.
Other slots can carry numbers, vectors, supported abstract references, earlier records or arrays, standalone functions or continuations and the record itself.
Resolve earlier aggregates before constructing the group and propagate visibility through the callback’s parameters and results.
The callback field and each record reference can be nullable independently.
Zero and multiple results use native result lists subject to the usual package identity checks.
The reader supports mutable and nullable callback fields, typed callback locals, ordinary and tail calls through fields and equivalent groups at different type indices.
A direct visitor parameter can be nullable and can use the callback type from an equivalent group.
Exposing the visitor also exposes its record even when no other parameter mentions it.

[Wasm record and array names](.claude/skills/dx/references/wasm-reader/aggregates.md) survive recovery for singleton groups.
GC slot equality and recursive array checks use typed references independently of their source names.
Booleans can now be map keys and participate in derived hashes.

[64-bit keys](tests/i64-hash.test.dx) work in maps, sets and records deriving `hash/Hash`.
The hash uses both halves of the integer, and `duration/T` keys retain nanosecond precision.

[Boolean ordering](tests/bool-order.test.dx) places `false` before `true` in ordered collections, derived comparisons and stable projection sorts.

[Custom comparators](tests/sort.test.dx) let `array/sort-with` reorder an array in place and `array/sorted-with` return a shallow copy.
Both preserve ties and share the merge sort used by `array/sorted-by`, which still computes each key once.
The [compiler](compiler/layout.dx) renders each recursive group member’s name once and sorts by UTF-16 length with code units breaking ties.

[Binary search with a comparator](.claude/skills/dx/references/standard-library/ordering.md) accepts different item and key types.
`array/lower-bound-with`, `array/upper-bound-with` and `array/equal-range-with` share the logarithmic search used for natural and projected keys.
A [bound generic method](tests/fixtures/bound-method.dx) can supply the same ordering to sorting and search.

[File-based CLI checks](bench/README.md#cli-file-fixtures) run independently through `tests/run-wasm.sh cli-diagnostics`, `cli-imports` and `cli-recovery`.
Diagnostics share one compiler build across four isolated projects.

[Local name diagnostics](.claude/skills/dx/references/commands/check.md) suggest one unambiguous spelling in lexical scope.
The compiler exposes the optional suggestion in the final field of `UnboundNameAt`.
The original symbol and its source location stay intact.

[Record field diagnostics](.claude/skills/dx/references/types/records.md) offer a unique one-edit suggestion in reads, writes, constructors, copies and patterns.
The final field of `UnknownFieldAt` carries the optional spelling.
The checker considers only writable fields for `set` and excludes labels already supplied in braces.
A write to an immutable field reports `ImmutableFieldAt` at the field label when source positions are available.

[Enum diagnostics](.claude/skills/dx/references/types/enums.md) suggest a visible case of the resolved enum for a unique one-edit match.
The optional suggestion is the final field of `UnknownCaseAt`.
Parameter and record defaults consider only cases without payloads.

[Local lambda inference](.claude/skills/dx/references/types/inputs.md) can use a direct call, `apply` or a callback parameter inside a larger expression or nested lambda.
A local function can supply a callback type through a known signature or a declared parameter, even when the function is bound later or written inline in `apply`.
Plain aliases and captures share a signature.
Local bindings hide outer declarations.
A single final use still qualifies for command inlining.

[Local callback checking](bench/README.md#many-callbacks-in-one-binding-chain) indexes first uses when several lambdas in a binding chain need inference.
At 128 callbacks the median warm check fell from 159 to 13 ms in a paired run.
Earlier uses, shadowing and aliases still follow lexical scope.

[Named functions with fixed signatures](bench/README.md#fixed-signatures-on-named-functions) also use the callback index.
Label order and omitted defaults follow ordinary call checking.
A paired run with 128 callbacks measured 55.5 ms before and 7.3 ms after this change.

[Generic callback checking](bench/README.md#generic-callback-inputs) indexes a single call with literal arguments alongside the callback.
Each call infers its own type arguments.
A second use can contribute result information, so the checker retains the full scan for those callbacks.
At 128 independent callbacks the median warm check fell from 110.5 to 13.5 ms in a paired run.

[Computed arguments](.claude/skills/dx/references/types/inputs.md) can supply a local lambda’s input type through integer and floating-point arithmetic, comparisons and scalar conversions.
Namespace resolution follows ordinary calls.
Operand validation and evaluation stay in source order.

[Direct local calls](.claude/skills/dx/references/types/inputs.md) and `apply` share argument inference with generic callback receivers.
Conditional branches, match arms and sequence tails can supply input types.
The [nested argument benchmark](bench/README.md#direct-local-calls-with-nested-arguments) exercises 1,024 initializers on the default stack.

[Callback argument diagnostics](.claude/skills/dx/references/types/inputs.md) preserve the location of a branch mismatch when one arm is a computed expression.
The checker follows early exits through strict operands and eager `select` candidates.
A conditional arm that does return a value can still supply the input type.

[Opaque host references](.claude/skills/dx/references/wasm-interop/references.md#opaque-host-references) preserve object identity across function imports, exports, globals and arrays.
Use `extern/T` for a non-null value and `(Nullable extern/T)` when the host can supply null.
Access to host operations requires explicit imports.

The [Wasm reader](.claude/skills/dx/references/wasm-reader.md) recovers nullable and non-null external references in function signatures, locals, globals, struct fields and array elements.
The original and recovered modules can exchange handles through imports and exports.

[External reference tables](.claude/skills/dx/references/wasm-interop/reference-tables.md#external-reference-tables) share opaque handles with hosts.
Local and imported tables of either index width support reads, writes, growth, bulk transfers and element segments.
A local non-null table needs an initial handle from an immutable imported global.

The [Wasm reader](.claude/skills/dx/references/wasm-reader/tables.md#external-reference-tables) recovers local and imported external tables, including immutable global seeds, active and passive segments, bulk operations and re-exports.
It rejects indirect calls on external tables.

[Active segment offsets](.claude/skills/dx/references/wasm-reader/tables.md#active-segment-offsets) can use immutable local or imported globals and constant addition, subtraction and multiplication.
Wasm recovery preserves instance-specific placement, segment order and bounds traps for tables, Wasm32 memory and Memory64.

[Function globals](.claude/skills/dx/references/wasm-reader/elements.md) retain their declared signature or erased `funcref` type, nullability and mutability during Wasm recovery.
Export aliases share a cell.
Active and passive [function table segments](.claude/skills/dx/references/wasm-interop/function-tables.md) can read immutable local or imported function globals with `(global/get seed)`.
An unannotated passive segment containing such a read defaults to `funcref`.

[Local projections](.claude/skills/dx/references/types/lambdas.md) such as `(lambda [x] x)` and `(lambda [a b] b)` can specialize independently at repeated direct calls, `apply` sites and callback arguments to concrete or generic functions.
The receiving parameter must declare a function type, possibly through a type alias.
Plain aliases preserve the projection or receiver they name at binding time.
For a projection with one direct call, `dx type` shows the concrete function type at its binding.
Multiple direct calls preserve the generic binding type such as `(-> T0 T1 T1)` even when the calls share the same specialization.
A callback returned to the caller keeps its identity per binding and concrete signature, including through nested captures.
A lambda that escapes as a value still receives a single contextual signature.

[Local field getters](.claude/skills/dx/references/types/composition.md) such as `(lambda [(item (Box _))] (get item value))` can specialize at repeated direct calls, `apply` sites and callback arguments.
The receiver annotation selects the record or an alias.
Only type holes vary across calls.
The getter checks field visibility and reads the current value on each invocation.

[Local field setters](.claude/skills/dx/references/types/composition.md) such as `(lambda [(item (Cell _)) x] (set item value x))` infer the value type from the mutable field and return `unit/T`.
The value can precede the receiver.
Direct calls, `apply` and typed callback arguments specialize independently and preserve caller evaluation order.

[Local array operations](.claude/skills/dx/references/types/composition.md) can specialize `array/length`, `array/get`, `array/set` and `array/fill` at multiple element types.
Only `array/length` needs a partial array annotation to distinguish it from abstract reference length.
Indices and counts may be fixed `i32/T` literals or parameters.
Calls and callbacks follow the lambda’s parameter order and preserve Wasm bounds traps.

[Local array constructors](.claude/skills/dx/references/types/composition.md) such as `(lambda [x] (array/literal _ x))` and `(lambda [n x] (array/repeat x n))` can build arrays of several element types in one scope.
A literal may reorder and repeat inputs.
Each call creates a fresh array.
Repeating a reference shares the seed object across all slots.
Repeated calls through a chain of local forwarding lambdas also specialize the original helper.

[Local array copies](.claude/skills/dx/references/types/composition.md) infer source and destination elements independently.
A reference may widen during the copy while both arrays retain their original types.
The same array parameter can supply both operands for an overlapping copy.
Direct calls, forwarding lambdas and callbacks check the element types even in unused generic bodies.

[Local constructor references](.claude/skills/dx/references/types/constructors.md) such as `(let wrap (variant/fn o/T Some) ...)` can specialize independently at direct calls, `apply` sites and callback arguments.
A partial owner such as `(variant/fn (r/T _ text/T) Ok)` fixes the error type and infers the success type at each use.
An expected result can supply missing type arguments for a case with no payload.
Direct calls avoid closure allocation.
Callback identity is shared across aliases of one binding at the same concrete signature.

[Local enum constructor lambdas](.claude/skills/dx/references/types/constructor-inference.md) such as `(lambda [x] (variant o/T Some x))` can specialize independently at direct calls, `apply` sites and callback arguments.
Each input must occur at least once as a payload.
Repeated positions share the same type and value.
Each call can use its expected result to supply type arguments absent from the payloads, such as the error type of `Ok`.
For example, `(lambda [x] (variant (result/T _ text/T) Ok x))` fixes the error type and infers the success type.
Reordering inputs preserves caller evaluation order.

[Local record constructor lambdas](.claude/skills/dx/references/types/constructor-inference.md) specialize like enum constructors.
An expected record type can supply arguments absent from the fields, including the type of an omitted optional field.
In `(new (Box _) x)`, each call can supply a different type for `x`.
Written types, including enclosing generic parameters, stay fixed.
Named construction can omit default and optional fields.
A supplied named optional field takes the payload, while a positional argument takes the stored option.
Positional construction, named fields and shorthand all preserve caller evaluation order.
Each call creates a fresh record.
In `(lambda [x] (new Twice x x))`, the caller evaluates the argument once and the constructor stores the same value in both fields.

[Constructor lambdas](.claude/skills/dx/references/types/constructor-inference.md) can infer type parameters through nested arrays, nominal applications, callback signatures and aliases.
A discarded alias argument or an associated type projection alone provides no evidence.
Each call must resolve its own type arguments.
A zero-argument constructor can take all of them from the expected result.
A generic alias can also name the constructor itself.
Its fixed and reordered arguments constrain every use, and the underlying record or enum retains its identity and visibility.

[Local callback invocation](.claude/skills/dx/references/types/lambdas.md) infers `(-> (-> T0 T1) T0 T1)` for `(lambda [f x] (apply f x))`.
A callback may have zero or more arguments.
Reordering or repeating inputs preserves caller evaluation order.
A forwarding helper can move the callback slot and still accept a local projection at several types.

[Callback composition](.claude/skills/dx/references/types/lambdas.md) shares the type of each intermediate value across nested calls.
A local helper such as `(lambda [x f g] (g (f x)))` can specialize at several types.
Each callback parameter has one signature per specialization.
For multiple direct calls, `dx type` shows the shared type variables in the composition and concrete types at each call.
An incompatible callback or seed is diagnosed at the conflicting argument.
Repeated calls execute independently.
For example, `(lambda [f x] (f (f x)))` requires the input and result types of `f` to agree, while `(lambda [join f x y] (join (f x) (f y)))` only requires the types of `x` and `y` to agree.

[Returned closures](.claude/skills/dx/references/types/composition.md) can capture callbacks and delay their invocation.
The local helper `(lambda [g f] (lambda [x] (g (f x))))` infers independent input, intermediate and result types.
Calls at the same signature share code and retain separate captures.

[Local forwarding lambdas](.claude/skills/dx/references/types/forwarding.md) can specialize independently when they pass each parameter unchanged at least once to a generic function, in any order.
Repeated arguments share a value.
The input type must satisfy every destination, including trait bounds on distinct type parameters.
A direct call inside the lambda can use labels, omit default or optional arguments and wrap supplied optional payloads in `Some`.
Omitted arguments use the target’s defaults at each invocation.
An `apply` in the body requires every argument and takes complete options unchanged.
Calls to the lambda remain positional and require all inputs.
A forwarding lambda can also specialize at each callback argument where the receiving parameter declares a function type.
The same binding and signature share a closure across aliases and nested captures.
Direct calls alone allocate no closure.
Arguments evaluate once in the caller’s written order.
The lambda’s type reflects its own parameter order.
The target is resolved at the binding.
The same trait checks and specializations apply as for a named generic alias.

The [focused launch benchmark](bench/README.md#warm-command-launches) checks cached scripts and compiler selection with `node bench/warm-run.mjs --runs-only 11`.
[Scripts with host grants](bench/README.md#reusing-compiled-guest-code-across-script-hosts) reuse verified Wasm and Wasmtime’s compiled guest code.
A loose Linux script with `--read-dir` or `--write-dir` can use the [same input checks](dx) as a plain run when its imports need no separate clock, process or TCP adapter.
Each invocation validates the guest and rebuilds the host with fresh permissions.
The [directory tests](tests/commands/directory.sh) change the grant between runs with Node blocked on the second invocation.

Keep the 50 ms goal open and preserve compiler and source invalidation.

[Packed integer tables](.claude/skills/dx/references/wasm-interop/reference-tables.md#packed-integer-tables) support `i31/T` and `(Nullable i31/T)` entries.
The compiler and [Wasm reader](.claude/skills/dx/references/wasm-reader/tables.md#packed-integer-tables) preserve limits, imports, packed initializers, active and passive segments, mutations and growth.
Null and packed zero remain distinct.

[Equality reference tables](.claude/skills/dx/references/wasm-interop/reference-tables.md#equality-reference-tables) hold packed integers, structs and arrays.
The compiler and [reader](.claude/skills/dx/references/wasm-reader/tables.md#equality-reference-tables) support nullable and non-null `eq/T`, `structref` and `arrayref` slots.
Bulk copies can widen entries while preserving object identity.
Imports require the same element type and nullability.

[Exception reference tables](.claude/skills/dx/references/wasm-interop/reference-tables.md) let one module save a caught exception and another rethrow it with the original tag and payload.
The [Wasm reader](.claude/skills/dx/references/wasm-reader/tables.md#exception-reference-tables) preserves table nullability, imports and segments.
Rethrowing a null entry traps.

[Shell completion](.claude/skills/dx/references/commands/completion.md) works in Bash, Zsh and Fish.
The adapters pass arguments through the cursor to the same dX parser.
The command exits after writing candidates and skips the handler.

[Go to definition](.claude/skills/dx/references/commands/types.md) follows function references across namespaces and imports.
Local uses resolve to their lexical bindings, including captured parameters, sequential bindings, pattern variables and inlined function aliases.
Field labels and enum cases lead to declarations on the resolved type, including generic instances and imported aliases.
Named type annotations lead to the written declaration, preserving aliases as separate steps and respecting type parameter shadowing.
`dx definition FILE LINE COLUMN` and the resident checker's `definition LINE COLUMN` use the same one-based Unicode coordinates as type queries.

Trait references lead to the named trait.
Method and associated type labels lead to their declaring trait’s member, even through inheritance.
Implementation and default function references lead to the function body.
See the [four targets in one implementation](.claude/skills/dx/references/commands/types.md).

The standalone compiler supports position queries for functions, ordinary locals, record fields and enum cases.
It preserves definition links for generic aliases and callbacks that disappear during specialization.
On an inherited call, the trait name leads to the requested trait and the method name leads to its declaring parent.
Implementation and default function references lead to the functions they name.
A method signature in a trait retains `Self` and its associated types.
The same method in an implementation shows the receiver and associated types with the method’s own generic parameters still open.
Type queries on written `_` annotations show the inferred type in private results, local bindings, lambdas, array literals and record or enum constructors.
Constructor arguments follow the written order even when a type alias reverses them.
An inferred enum owner has no definition link of its own.
The case name links to its declaration.
A shorthand record label and its local can occupy the same source range.
Definition queries on the shorthand select the field while later uses select the local binder.

The standalone checker accepts early returns in array indices, write destinations and copy sources.
Earlier effects run once and later operands still undergo type checking even when execution skips them.

Array constructors retain their declared array type when an operand exits.
For example, `(fn f [] i32/T (array/literal bool/T (return 42)))` returns 42.
A surrounding read still checks the element type and index.
A literal with an inferred element requires an array context or enough evidence from its elements.

The standalone compiler supports `cont/T`, `cont/new`, `cont/bind` and direct `cont/resume`.
Use `cont/type` or `cont/type/private` for a [named continuation](.claude/skills/dx/references/types/native.md#named-continuations) with a declared layout.
The expected type can select that declaration for construction, binding or a suspension handler.
A continuation can name an open parent with `:wasm/parent` if its callback matches or extends the parent callback.
Use `as` to widen an existing continuation explicitly.
A fresh generic callback can learn from the supplied arguments and the expected remaining signature.
Bindings consume their input even when they bind no arguments.
A destination signature may narrow the remaining parameter types and widen the native result types without changing either count.
The [runtime requirements](.claude/skills/dx/references/commands/targets.md) depend on the host and the Wasm features used by the callback.

Suspension tags can carry a payload and return zero, one or several values.
The standalone compiler supports `cont/suspend`, ordered `:on` handlers, `cont/resume-throw`, `cont/resume-throw-ref` and `cont/switch`.
A captured continuation accepts the tag replies and retains the original computation's native result signature by default.
The final `:on` binding can specify a non-null continuation with narrower inputs or wider results using `(name Type)`.
The standalone compiler can keep multiple results on the Wasm stack when an unguarded positional pattern binds or discards every result.
This also works across labeled block exits and resume handlers.
Only empty payloads can serve as switch tags.

The standalone compiler's `module` query exports public monomorphic functions in the entry namespace by default.
Use explicit exports to expose functions from dependencies under stable host names.
[Linking tests](tests/link.mjs) check imported functions against separately compiled providers.
Plain modules retain declared host functions even when no call reaches them.
Command builds omit unused host functions.
When a live WASI Preview 1 import comes from a namespace that exports its memory as `memory`, standalone commands retain that export.
Wasmtime needs it even when the only call is `cli/exit`.
The compiler can remove [discarded local values](tests/discard.mjs), including chains of aliases, callback literals and arrays of callbacks.
The standalone compiler follows references to the original declaration through shadowing and nested closures.
It can omit a discarded scalar operation or literal array while still evaluating operands in order.
Command builds can also remove discarded calls to generic and monomorphic helpers whose bodies contain only nontrapping operations without observable effects.
The self-hosted compiler bounds the search through nested calls and keeps calls when it cannot prove they are safe to skip.
Discarding a record, enum or array length still evaluates any observable operands in source order.
Arguments still run in source order.
Integer division, checked float truncation and non-null assertions can still trap even when no one reads the result.

The compiler emits retained host imports in dependency order and preserves declaration order within each namespace.
A shared dependency contributes its imports once.
Two declarations that request the same host field perform separate lookups, even when the signatures match.
When the native signature needs no conversion, re-exports and function references preserve the imported function's identity.
A boolean boundary needs normalization and an ordinary dX unit result needs a value even when the native function returns none.
A provider can export a suspension tag to a separately compiled client without a command wrapper.
Run `tests/run-wasm.sh --modules` to check module exports and imports.
Run `tests/run-wasm.sh --abi --compiler FILE.wasm` to check independently compiled records, enums, arrays and callbacks.

Run `tests/run-wasm.sh --runtime --compiler FILE.wasm` to exercise the [shared module groups](tests/module-group.mjs) and the broader runtime suite with a rebuilt compiler.
Use `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm` with a module built from `compiler/adapter.dx` for faster local checks.
The adapter shares one compiler instance and standard library across the suite and gives each fixture its own files.

The self-hosting check runs CLI imports, diagnostics and Wasm recovery separately.
All focused groups in `tests/run-wasm.sh --list` accept `--compiler FILE.wasm`.
Use `wasm-interface` for cross-module calls and `cli-recovery` for file and command round trips.
Text literals and earlier immutable text globals can initialize wider reference types.
An early exit during `text/format` preserves preceding display effects and skips later arguments.

The standalone compiler writes the entry file's `module/name` into the Wasm name section.
An anonymous entry stays anonymous even when it imports a named dependency.
Run `tests/run-wasm.sh module-name` to check the name section.

Standalone diagnostics now suggest a unique visible local after a one-character edit or an adjacent swap.
A direct call considers callable bindings and a call with explicit type arguments considers only generic aliases.
An inner binding hides its outer namesake even if it cannot be called.

The standalone checker validates derived implementations even on unused records and enums.
It rejects empty lists of traits, unsupported derivations and overlaps with explicit implementations.
A nested failure reports the missing trait and the chain of instantiated containers and fields that require it.
The diagnostic uses the caller’s imports and retains the position of the failing call or field declaration.
Repeated requirements keep the first proof discovered for each parameter and trait.
Each inferred explanation shows up to 16 steps with a marker for omitted detail.

When a namespace fails validation, the standalone checker checks its remaining dependencies before reporting the caller error.
Imports are visited once in dependency order even across cycles.
Successful programs retain loader order.

Trait diagnostics use the caller's import aliases and the usual namespace for indirect standard traits.
Default method errors identify the target, method and trait and explain the failed requirement.
The `cli-diagnostics` fixtures check file locations, spelling suggestions and method diagnostics.

The compiler checks nested binding syntax before resolving a let initializer.
A duplicate binding points to the repeated name even when the initializer also contains an error.
An alias cycle reports the chain from the first repeated declaration back to itself.

Standalone builds support `--format wat` in both single builds and persistent sessions.
The launcher prints validated Wasm with `wasm-tools print --name-unnamed` and keeps the previous output if conversion fails.
The generated names make unnamed definitions readable without adding debug names to the binary.
The launcher maps compiler diagnostic locations back to host paths in both modes.

The standalone compiler supports `dx build FILE --source-map` and `dx run --source-map FILE`.
[Instruction markers](compiler/line-map.dx) survive closure capture insertion and resolve after function index encoding.
The launcher uses the selected compiler to build the [source map reader](tools/source-map.dx).
Ordinary builds omit markers and mapped builds append a sidecar URL without changing the instruction bytes.

Mapped standalone builds add function names to the same Wasm name section as an explicit module name.
The [source map tests](tests/source-map.mjs) follow both specializations of a capturing lambda and distinguish named adapters from source bodies.
Ordinary builds omit generated names.

The standalone checker keeps the first known callback parameter type when sibling branches supply a missing result.
A contradictory lambda annotation reports the later type even if both results are still unknown.
It follows the final expression of nested `let`, `let/*` and `do` forms to locate that annotation.
An inferred array copy points at the element that conflicts with the first array.

When two callbacks construct `Ok`, the standalone checker uses their shared input type before reporting a missing error type at the first unresolved constructor.
An [explicit return](tests/callback-results.test.dx) can supply the enum name and success type while the other callback supplies the error type.
The inferred signature survives a local alias and a call through a generic function.
The standalone compiler also accepts a callback whose only action is `trap` when the other callback can infer a result after learning its input.

An open type argument does not hide a conflict in a known enum payload.
For example, when `result/and-then` fixes the error type to `text/T`, the checker points at the boolean in `(variant result/T Err false)` even if the success type remains open.
After the error value is corrected, the checker can ask for the missing success type.

The standalone compiler resolves `bool/&&` and `bool/||` through aliases of `std/bool`.
Each operand must satisfy its type and callback contracts even when short-circuit evaluation skips it.
The effect checker excludes calls after a known `false` in `and`, a known `true` in `or` or an unconditional exit.
For example, `(and flag (do (tick) false) (read))` counts `tick` but cannot call `read`.
When emitting a command, the compiler stops after the first decisive constant or unconditional exit in `and` or `or`.
Earlier operands can still call the host, trap or exit.
The same analysis removes unreachable imports and closure captures in a discarded branch.

The standalone writer emits `metadata.code.branch_hint` before the code section when at least one hinted conditional survives.
Ordinary conditionals add no metadata.

The compiler supports [labeled loops](tests/loop.mjs).
The standalone compiler resolves `break` and `continue` to the enclosing loop even when a value block shares its name.
A typed block that always exits keeps its declared type for checking later bindings without making those bindings reachable.

The standalone compiler supports [ordered exception handlers](tests/exception.mjs).
The first matching tag wins even when two imports share a tag instance.
Exceptions raised by a handler propagate to the enclosing `try`.

The compiler handles [12,000 nested binary arithmetic operations](tests/arithmetic.mjs) on the default stack.
The standalone checker tracks pending operands explicitly and the emitter evaluates each left operand before its right sibling.
An early exit skips the remaining runtime work while the checker still validates both operands.

The standalone compiler handles [4,000 repeated calls](tests/call.mjs) through the same immutable unary closure or native function reference when the input and output types agree.
It checks the innermost argument first and preserves each callback application.
For ten or more calls it emits a counted loop followed by the final call, which can still be a tail call.
A source map associates the loop instruction’s callback with the outermost application inside the loop.
The final call has its own source location.
The same instructions run with and without a source map.

The [standalone compiler](tests/script.mjs) checks, reports and emits a chain of 4,000 field reads followed by a callback selection on the default Wasm stack.
The receiver runs once and an early return skips all pending reads.

The compiler handles [deep field assignments, annotations and generic calls](tests/depth.mjs) on the default Wasm stack.
The tests cover 4,000 nested writes, 12,000 partial array annotations and 4,000 repeated applications of a generic function with one required parameter of its result type.
The standalone checker handles direct calls and explicit `apply` in the same chain and retains the source location of each use.
A written specialization such as `((id i32/T) value)` guides the inner call and checks the resulting argument against its own signature.
The [diagnostic tests](tests/cli-diagnostics-calls.mjs) check the innermost operand through 4,000 calls and the final field after 4,000 projections.

The checker infers nested immediately applied lambdas from the inside out when their single unannotated parameter supplies no argument hint.
The emitter keeps simplified bindings on the same work list as calls whose bodies need a separate return scope.
The [depth checks](tests/depth.mjs) exercise 4,000 nested applications including closures that capture the enclosing parameter and return early.

Repeated applications of `(ref/func name)` also infer a single generic specialization when the parameter and result share the same unconstrained type variable.
The emitter shares a saved native reference only when the declaration, type arguments and function type agree.
The [source map checks](tests/arithmetic-map.mjs) distinguish a trap in the counted loop from a trap in the final call.
The standalone compiler checks each annotation from the outside in and resolves its holes from the inside out.
Assignments evaluate receivers in source order before storing the innermost value.
An early return skips pending stores and calls.

The compiler runs [512 nested conditionals](tests/runtime.mjs) with the deep expression in either arm.
The standalone emitter uses an explicit work list for the two arms and the end of each block.
The [standalone command](tests/script.mjs) also executes 1,024 nested conditionals and resolves the innermost local by type and definition.

The compiler handles [1,024 nested initializers](tests/depth.mjs) with `let`, `let/*` and `do` on the default Wasm stack.
The initializer sees the surrounding bindings and a new local becomes visible only after its value is computed.
The standalone compiler also handles deeply nested binding bodies and later initializers in a binding list.
The [editor checks](tests/script.mjs) query the innermost shadowed local by type and definition.

The compiler infers a [common native function reference type](tests/function-reference.mjs) across `if`, `select`, `match` and `try`.
A nullable reference and a non-null reference with the same signature keep the signature and allow null.
Distinct signatures widen to `non-null-funcref` when neither branch can return null and to `funcref` otherwise.
An arm that exits contributes no value to the result.

The compiler compares table bounds as unsigned integers from zero through 2³²−1 or 2⁶⁴−1 according to the declared index type.
The [table tests](tests/command-exports.mjs) inspect the emitted limits without allocating the tables.

The standalone checker follows aliases when checking host imports.
An entry-local record lacks a cross-module identity even inside an array of callbacks.
Each result of `import/values` must independently satisfy the host interface rules.

The compiler can infer a [callback payload](tests/callback-results.test.dx) from a sibling enum case even when the constructor names the enum explicitly.
For example, a case carrying a seed of type `A` can supply the input to a callback of type `(-> A B)` in another arm.
An inferred output can supply the next callback’s input across several match arms in either order.

The standalone checker also follows the declared result of a named factory in either arm.
For a factory returning `(Step A B)`, a sibling seed can determine `A` before the callback supplies `B`.
This works even when the factory declares its parameters in the order `B A`.

The standalone checker can also share a partial type across arguments of a generic function.
For example, `(choose flag (next (lambda [x] x)) (variant Step Seed 42))` works when both alternatives have type `T` and `choose` returns `T`.
The seed refines the partial `Step` type even though the call cannot yet determine all of `T`.
Reversing the arguments preserves the inferred types and each call evaluates its arguments in written order.

When a `let` or `let/*` body directly returns a name, the standalone checker can use the result context for its initializer.
For example, `(let g (next (lambda [x] x)) g)` can infer the input from a sibling seed.
A partial annotation on the returned name lets the same evidence fill its holes.
In either branch order, the seed below supplies `i32/T` for the input of `x` and the lambda body determines the output.

```dx
(enum (Step A B) (Seed A) (Next (-> A B)))
(fn (next A B) [(f (-> A B))] (Step A B) (variant _ Next f))
(fn answer [(flag bool/T)] i32/T
  (let step (if flag (let (g (Step _ _)) (next (lambda [x] x)) g) (variant Step Seed 42))
    (match step
      ((Seed x) x)
      ((Next f) (f 42)))))
```

The branch can also use `(as (Step _ _) (next (lambda [x] x)))` directly.
The standalone checker passes known arguments inward through nested ascriptions and checks each annotation against the completed value, starting with the innermost one.
For example, `(as (array/T bool/T) (as (array/T _) (array/literal _)))` builds an empty boolean array.
If the element remains unknown, the diagnostic points to the closest annotation hole.

Written arguments stay fixed, including those in aliases that reorder the parameters.
An unused alias parameter still needs an explicit argument.
Later bindings can shadow the name, including through destructuring.
The initializer still runs once in its original scope.
A generic function alias remains available at different types before its final use.

The standalone compiler can infer an earlier callback’s input from a later local function that shadows a top-level declaration.

After a rename, the [editor checks](tests/check-session.mjs) verify both the inferred parameter type and the definition selected by the call.

When a local lambda simply returns a parameter, the selected argument determines the call’s result type.
An identity function passed to multiple receivers can keep a generic declaration while each use shows the concrete callback type.
An alias of a receiver keeps the binding visible at the alias declaration even when a later binding reuses the receiver’s name.
If the callback call succeeds but its result conflicts with the surrounding expression, the diagnostic points to the call that produced that result.
If two conditional arms then disagree, the standalone checker reports the conflict at the second arm.
An unresolved type argument in a record or enum constructor keeps the alias used at the call site.
The checker points to the explicit hole when present, including a hole in a parameter annotation that supplies the constructor’s type.

A receiver’s associated type can determine the input of a callback that appears earlier in the call.
For a constraint such as `(Item (-> E E))`, the input and output must agree before either supplies `E`.
When they conflict, the checker points to the call and shows the required shape and the receiver’s actual type.

For an empty array literal, the closest partial annotation supplies the element type.
If neither side determines it, the checker points to the hole in that annotation.
When an alias reorders arguments, a conflict points to the argument as written by the caller.
If the alias itself fixes the conflicting type, the diagnostic points to the alias name at the use site.

An inferred lambda can learn its error type from another `raise` or from a complete result.
If that type remains open, the checker points to the first unresolved raised constructor with a known owner.
When no raised constructor supplies an owner, the missing error type stays on the result.
Retries keep the lambda’s parameter bindings even when a nested variant still needs a type.

Calls through immutable local aliases of a named function can use the same direct Wasm call as the function itself.
This includes chained aliases and a generic function specialized by a local type annotation.
When the program also reads the function value, the emitter keeps the binding so reference comparisons and escaping callbacks retain their identity.
Run `tests/commands.sh --compiler FILE.wasm command-references` to compare the binaries and execute both versions.

The [file summary command](app/file-summary.dx) walks a granted directory and reports regular files by extension as CSV.
It uses `path/extension` for the final suffix and `map/entries` for a snapshot in ascending key order.
The pure traversal accepts a supplied reader so the same code can be tested without filesystem access.

[Path patterns](.claude/skills/dx/references/standard-library/paths.md#path-patterns) compile once with `glob/try-compile`.
The pure `glob/matches` function uses one row of prefix matches at each level to avoid recursive wildcard backtracking.
The [file finder](tools/find-files.dx) accepts `--glob` alongside suffix filters and applies `--first` after both.

[Semantic versions](.claude/skills/dx/references/standard-library/identity.md#semantic-versions) retain arbitrary-length decimal components and build metadata.
`semver/try-parse` checks the complete spelling and `semver/compare` orders versions independently of build metadata.
The [latest command](app/latest.dx) selects the first highest version in a single pass without changing pinned dependency resolution.

The [replace command](app/replace.dx) previews `text/replace` on UTF-8 input with a read grant.
It rejects a final symlink, skips unchanged files and requires both `--write` and a writable grant to change a file.
`cli/replace-file` creates a sibling exclusively, closes it after writing and renames it over the destination.
The [file access guide](.claude/skills/dx/references/commands/streams.md) describes cleanup errors, new permissions and the limits under concurrent access or a crash.
Run `tests/run-wasm.sh scoped-file` for injected I/O failures and `tests/commands.sh --native files` for directory grants.

The self-hosted compiler accepts [host-access bounds](.claude/skills/dx/references/language/host-access.md) on public and private named functions.
`:effects []` requires host independence across helpers and recursive groups before tree shaking.
A nonempty bound such as `:effects [read clock/read-nanoseconds]` permits calls to the listed `import/fn` or `import/values` declarations.
Entries resolve in the declaring namespace and must be unique by declaration identity.
An ordinary helper, an imported resource or an unknown name cannot stand for an imported function.
A named row on one callback payload of a required `result/T` grants only that case when the other payload binds a different name.
For a result carrying two callbacks, `dx type` distinguishes `(row 0 Ok)` from `(row 0 Err)` in the first slot even when neither callback binds a row.
A shared name keeps the whole-slot display `(row 0)`.
A returned closure can defer a captured callback through a chain of named helpers that ends by invoking the callback.
Each call must preserve the data arguments by slot, even when labels change their written order.
A closure or helper can copy local inputs through `let` and `let/*` before the call.
The checker follows the original bindings through shadowing and checks setup calls even in unused bindings.
A closure can match a copy of a captured enum and retain the dependency on the selected payload.
A closed dispatcher matching a copy of its own input selects the case separately at each call.
For an ordinary match with a known tag, the invocation check can select the first matching arm when every arm has an irrefutable payload and no guard.
The checker retains evaluation of the subject and arguments and checks written callback contracts independently.
This lets a pure caller pass a host callback to `result/map` for a known `Err` while the general helper type still includes the callback row.
An inline mapper can keep its captured environment through named wrappers that forward it to a checked match.
The checker follows immutable copies and labeled argument slots and falls back to eager checking when the callback can escape.
A cycle alone cannot establish a callback dependency.
A returned callback can declare a dependency on either named result case or both.
The checker verifies this promise separately from construction and substitutes only the permitted cases when the callback runs.
A higher-order helper can likewise grant one callback in a result input using a local name or a position and case such as `(row 0 Ok)`.
A receiver alias cannot widen the permission or switch cases.

A required parameter such as `(f (-> A B :effects []))` on a named function requires a host-independent callback.
The guarantee belongs to invocation of the supplied callback.
Evaluating the argument expression still contributes to the caller’s own effects.
The checker proves the requirement at each direct call, including calls written with `apply` or labeled arguments.
It checks all possible targets even if the helper ignores the argument or the caller has permission to use the host.
A named function can satisfy the requirement by its body without an explicit annotation.
Captured callbacks retain their defining bindings and a forwarded unrestricted parameter fails the proof.
No `(call f)` permission is needed or accepted for such a parameter.

A nonempty callback bound such as `(f (-> i32/T :effects [read clock/tick]))` permits a subset of the named host imports.
Each name must resolve to a distinct `import/fn` or `import/values` in the declaring namespace.
Two declarations of the same host module and field are distinct permissions.
Inside the helper, calling `f` requires accounting for its entire allowance.
A caller supplying a known callback can rely on its narrower effects.
The argument must meet its bound even when the helper never calls it.
Use `(call f)` only for an unrestricted callback.
The inner bound checks the callback independently of the outer function’s own host access.

The same checks apply to typed native callbacks such as `(f (FnRef i32/T :effects [read]))`.
Use `ref/func` for a single result or `ref/values` for native result slots such as `(FnRef [i32/T i32/T] :effects [fetch])`.
The result list precedes the effect list.
Only a known target with the expected non-null signature can satisfy the callback requirement.
Ascribing `funcref`, `non-null-funcref` or a nullable type hides the more precise source type.
A cast or null check alone cannot prove what a callback may call.
Constrained helpers themselves cannot become native references.

A standard result parameter can carry a bounded callback in `Ok` or `Err` when the other case carries data or another bounded callback.
Each case has its own permission list.
Consecutive standard options can wrap the result when both permissions are fixed or one case carries data and the other has a fixed permission.
The checker verifies all possible callbacks before the call even if the helper discards the argument.
A known opposite case adds no invocation effects.
The same contract can be shared across checked boundaries through a type alias.

A parameter may wrap the bounded callback in consecutive standard options, including through a namespace alias.
A required option takes an explicit value.
With `:optional`, a direct call can omit the argument or supply its payload by label.
An `apply` call takes the full option in either case.
Every possible present callback must meet its bound even when the helper ignores it.
Omission and known absence contribute no invocation effects.
The expressions constructing the option still contribute their own effects.
With `:default (variant _ None)`, omission supplies the absent case and a written argument must be a full option.
The declaration and any checked alias must agree on how arguments are supplied.
Other defaults and unrelated generic containers cannot carry this guarantee.

The guarantee applies to a named declaration or a local alias of that declaration.
An unannotated `let` or `let/*` alias preserves every requirement and specializes generic declarations at each use.
A local alias of a nongeneric helper can explicitly require host independence in additional callback slots.
Each slot must retain the declared type.
An alias can narrow a permission list and cannot widen or remove it.
The checker uses the alias selected at that call, so a stricter alias has no effect on other uses of the same helper.
It reports the first failing callback argument in source order.

A required parameter such as `(k (-> (-> i32/T :effects []) i32/T))` accepts a helper that takes a host-independent callback.
The receiving function must prove that every callback it supplies to `k` meets the requirement, including through `apply`, local aliases and captured calls.
The inner guarantee says nothing about host access by `k` itself.
Use `:effects [(call k)]` when the receiving function delegates host access to that helper.

A named helper can be passed directly if each slot it restricts is also restricted by the receiving parameter.
A helper accepting callbacks with `[read write]` can fill a slot whose caller promises to supply only `[read]` callbacks.
The reverse would let the caller pass `write` to a helper that excludes it.
An ordinary helper can accept the same checked arguments.
Forwarding a helper parameter uses the same rule.
A checked argument can select a helper with `if`, `if/likely`, `if/unlikely`, `if/let`, `match` or `select`.
Check each result arm against the receiving slot before joining types, including arms behind constant conditions.
Only the result arms inherit that slot.
The final expression of `do`, `let` or `let/*` can also supply a checked helper.
Earlier expressions still contribute their effects and cannot use the slot to hide a requirement.
An initializer that happens to be returned by name may have other uses, so it receives only inference hints.
Conditions, scrutinees, guards, casts and generic identities cannot use it to erase a requirement.
The host access report includes all possible targets even when the emitted code selects just one.
Only one level of checked helper inputs is supported.

A named function can declare a closure result such as `(-> i32/T :effects [read])` or a native result such as `(FnRef i32/T :effects [read])`.
Each explicit return and the final expression must independently satisfy this promise even if the result is discarded.
A return inside a lambda belongs to that lambda.
Parameters captured by a returned closure need sufficient bounds for every call the closure makes.
The producer’s outer `:effects` list covers construction, including callbacks invoked before returning.
A direct call to the producer supplies its declared permission set when the resulting callback is invoked or passed to another helper.
This is an upper bound even when a particular call returns a host-independent function.
A receiver with a narrower allowance rejects the result.
Recursive construction can conservatively count nested lambda bodies when the same producer is entered again.
A native producer can return `(ref/func read)` or use `ref/values` for multiple slots such as `(FnRef [i32/T i32/T] :effects [fetch])`.
A matching type annotation preserves the producer’s permission set.
A runtime cast can recover an erased signature but cannot prove its host access.
A result may wrap either representation in consecutive standard options, including through a namespace alias.
For example, `(option/T (-> i32/T :effects [read]))` requires every possible `Some` payload to satisfy the declared bound.
Returning `None` requires no callback proof but still checks the expressions evaluated to construct it.
A caller can match the option or forward it to a compatible option parameter.
The declaration supplies the upper bound for any present payload even when a particular call returns `None`.
A standard result may carry independent callback permissions in both cases.
A directly returned result can use fixed permissions, input dependencies or a combination of both in either case.
A result beneath standard options can use independent fixed permissions.
An inline error mapper pays for immediate host access during propagation and checks any returned callback against the error case’s own bound.
The producer checks each explicit return and the final value separately.
For an error callback it also checks each propagated `Err`, mapped error and `try/option` fallback.
A caller can propagate the declared bound through another result without invoking the callback.
The result annotation cannot introduce a callback bound through an arbitrary generic container.

A record field can require a closure or native reference with a declared host bound.
For example, `(struct Hooks [(run (-> i32/T :effects [read]))])` permits `read` when invoking `run`.
Every explicit initializer in `new` and replacement in `with` must satisfy the field bound even when the record is discarded.
A field read or pattern binding carries that upper bound across dX calls and namespace imports.
The body of a directly stored lambda is checked separately from construction.
The delayed position follows the final value of a `let` or `do`, either choice of `if` or `select` and each `match` arm.
Binding initializers, earlier expressions, conditions, match subjects and guards remain immediate.
These rules also apply inside consecutive standard options, either callback case of a standard result and a result wrapped in standard options.
Computing an initializer still counts toward the enclosing function’s effects.
The checker can conservatively count a lambda bound to a local before storage.

Consecutive standard options can wrap a checked field callback, including through an import alias.
A required option field takes an explicit option.
With `:optional`, named construction accepts the payload and omission supplies `None`.
With `:default (variant _ None)`, named construction accepts a full option and omission supplies `None`.
Positional construction and `with` always take the stored option, so a copy can clear the field with `(variant _ None)`.
Checking a present payload uses the field’s permission list even when the record is discarded.
Evaluating an expression that produces `None` still contributes its own effects.
An invocation through a field uses the declared upper bound even if a particular initializer omitted it.

A mutable field such as `(mut run (-> i32/T :effects [read]))` checks the same bound at every `set`.
The proof applies even through aliases and in helpers whose callers never read the field.
The receiver and replacement expressions contribute their immediate effects at assignment.
Storing a lambda directly defers its body until invocation.
A mutable option field takes the entire option on assignment, including when declared `:optional`.
A read uses the declared bound because another reference may have replaced the initial value.
A callback bound to a local before a write retains the value read at that point.

Checked fields exclude defaults other than absence and derived construction.

A result field requires an explicit initializer.
A directly stored callback in `Ok` or `Err` defers its body even when an `if` selects the case.
The condition and expressions producing the data payload still contribute their immediate effects.
Reads and destructuring preserve the declared case for subsequent `try/result` propagation.

An enum case can require callback permissions independently at each payload position.
For example, `(enum Event (Run i32/T (-> i32/T :effects [read])) (Idle))` requires the second payload of `Run` to use at most `read`.
A slot accepts a closure or native reference directly, inside consecutive standard options or in one case of a standard result.
The declaration determines which slots need proofs before generic substitution.
Direct `variant` construction and immediate `apply` of `variant/fn` check the arguments even if the result is discarded.
A directly stored lambda can capture values without invoking the host at construction.
Matching a possible case supplies the declared bound even when the input comes from a parameter.
The diagnostic identifies the case and its one-based payload position.

A constructor with checked slots can be passed directly to a helper parameter that guarantees every callback the constructor requires.
For example, a helper that supplies only host-independent callbacks can use a constructor permitting `read`.
An unrestricted function value would lose the proof and is rejected.
A plain local binding of `variant/fn` and subsequent aliases retain the case’s callback requirements.
Each call by name or through `apply` checks its own arguments.
A generic alias can specialize independently at each use while keeping the same restrictions on the declared slots.
Forwarding to a matching helper preserves these checks.
Storing a checked lambda directly through a constructor alias defers its body just as direct construction does.
Expressions that compute its arguments still run at the call site.

Records with checked fields and enums with checked payloads cannot cross a Wasm function boundary through an import or export.
This restriction includes nested records, enum payloads and type arguments.
The checker also excludes these types from globals, tables, tags and concrete cast targets.

A constrained helper can be imported and called through a local name in dX.
It cannot be used as an unrestricted function value, native reference, trait implementation or Wasm export.
These checks prevent the requirement from being erased where callers cannot be checked.
The [self-host tests](tests/script.mjs) compare the emitted bytes with an equivalent program without annotations.

A `(call f)` entry allows the helper to invoke its named callback parameter `f` directly or through forwarding helpers.
The parameter can be a function, a native function reference or a standard option containing either.
A `(call (get h run))` entry permits the same callback types in an immutable field `run` of parameter `h` without its own bound.
A path such as `(call (get (get h left) run))` can traverse multiple immutable fields visible from the declaration.
For a standard result field, a trailing `Ok` or `Err` restricts the grant to that case and requires a callback in its payload.
The opposite case remains reachable and invoking its callback requires a separate grant.
A grant for the entire field overlaps either case and repeating any grant is an error.
Each path needs its own entry even when two paths select the same field on different parents.
The report names the parameter followed by each field in selection order.
For example, `(callback "h" "left" "run" (path "invoke"))` identifies the dependency of `invoke`.
When following a parameter through a recursive helper, the checker stops a path that repeats a selection site at the same type.
Separate written selections of the same field remain distinct.
A report requested outside an opaque record’s namespace leaves calls through hidden fields unresolved.
Reports name the original parameter when its payload is invoked under a pattern binding.
The checker resolves the binder by its parameter slot and follows the actual callback when checking each bounded caller.
A local binding with the same spelling has its own identity.
Each caller must cover the reachable imports even when another caller allows more.
Bounds neither retain unused imports in a command nor grant access at runtime.
The checker follows immutable aliases and diagnoses a path to an imported operation or an unresolved call.
It tracks known callback arguments through generic helpers, named arguments and recursive calls.
For example, a bounded caller can use `array/map` with a text transformation chosen by `if` or `match`.
The checker follows arm results through local bindings and the final expression of `do`.
It checks the match input, guards and intermediate expressions independently.
For `(select a b flag)`, evaluation proceeds through `a`, `b` and `flag` in order even when the result is discarded.
Only `a` and `b` supply possible callbacks.
A later invocation depends on both targets when the condition is unknown.
When the condition has a known final boolean, the checker follows only the selected callback while retaining the effects of evaluating all three operands.
A direct `Some` pattern on `option/T` carries known callback targets through aliases and forwarding calls.
Omission and explicit `None` contribute no target, while an unknown payload leaves an unresolved call.
For a locally constructed record the checker follows immutable callback fields through direct reads, local aliases and named helper arguments.
It revisits a helper when a field changes targets, including when two fields exchange callbacks.
It selects the field by declaration and checks every initializer in the construction.
A field can hold another record, including a different instantiation of the same generic record.
The checker reuses comparisons of shared subtrees and stops at a repeated concrete type on a field path.
Without a declared field bound, invoking a callback through a mutable link or an unknown record remains unresolved.
For a known enum or record constructor the checker follows nested case and record patterns before inspecting the guard and body.
An `:as` alias keeps the projected value while the inner pattern introduces its own names.
The enum declaration, case index and original payload positions distinguish visits even when the callbacks are identical.
An incompatible case supplies no target to a callback binder.
For `:or` patterns the checker aligns binders by name and combines their possible targets across alternatives.
A whole record or enum retains its known fields and payloads for later use in guards, arm bodies and helper calls.
An excluded alternative imposes no constraint on the other alternatives.
An alternative whose callback source is unknown still contributes an unresolved call.
A matching case with an unknown payload still leaves an unresolved call.
The checker inspects every initializer and the guard and body of each reachable arm.
A complete set of possible cases can exclude a tag or a nested payload pattern independently of the other arms.
An unknown alternative keeps every case reachable until more information is available.
A named factory can return a callback, record or enum through local bindings, the final expression of a `do` or a call to another named factory.
Calling a returned function or native reference follows the target at the point of invocation.
A generic identity function preserves the caller’s callback dependency, including when the caller passes the result to another helper.
For `if`, `match` and `select`, the checker keeps every possible enum case and combines callback targets by immutable field and payload position within each case.
A branch that constructs `Skip` leaves the callbacks of `Use` unchanged, while a branch that constructs `Use` with an unknown payload prevents a proof about that payload.
Expansion stops at recursive calls and reuses completed field summaries for matching types and callback arguments.
For factories without a result bound the checker specializes each call separately and inspects factory initializers.
A final lambda that forwards its parameters unchanged to a named function or captured callback transfers the target’s effects to invocation.
The checker recognizes these lambdas separately in each result arm of `if`, `match` and `select`.
A choice saved in an immutable local keeps those invocation effects when returned through aliases.
A branch that returns early bypasses later calls to the saved local.
It also follows the payload of `Some` when the result is a standard option of a callback.
An absent case adds no invocation effects, while an unknown payload prevents inference of a complete result row.

For `result/T` with two unbounded callback types, infer a row per case when each final path constructs or forwards a result with identifiable callbacks.
Each `try/option` unwraps one layer of a forwarded result.
An early absence produces `None` at the outermost layer of the enclosing function.
A known `Some` excludes that exit even when its payload is itself `None`.
Include guarded returns in sequences and bindings when the checker can follow both the return and the continuation.
Keep setup in the call row and charge the caller for each callback it may invoke.
Include propagated failures and option fallbacks in the error row.
A forwarding lambda in a propagated error can defer its effects when the operand has a data-only success type or two unbounded callback types with identifiable targets.
Collect nested propagation sites independently within the enclosing function.
An inner failure skips later setup and the outer mapper.
Check explicit returns separately and stop collecting at a lambda boundary.
Use the same targets when resolving the unwrapped success in local bindings and inline constructors.
Charge the success callback to construction if invoked there and include its row in each case that returns it.
Evaluating the operand and invoking an error mapper still count toward construction.

For `result/T` the checker infers the invocation row of a callback inside `Ok` or `Err` when the opposite payload is a [supported built-in value](.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) or a nested combination of immutable records, enums and typed arrays of these values.
Check every type argument, case payload and field in the factory’s namespace, including cases that the factory never constructs.
For a generic factory, apply the rule after substituting the call’s type arguments into the opposite payload.
Keep the declaration conservative when that payload is still unknown.
When a factory forwards an error unchanged with `try/result`, its caller can track callbacks in the propagated `Err` independently of success row inference.
Only the failure case flows to the caller through this early exit.
Even when only success carries a callback, a plain data failure can select an effectful arm of the caller.
Keep the failure possible unless the operand is known to succeed on every path.
Project one `Some` or `Ok` payload for each successful unwrap and preserve known nested cases when an error passes through unchanged.
If a condition is unknown, the checker can charge both outcomes to the caller.
For `try/option`, inspect the option operand and any setup in `:error` during construction.
When the factory can track the returned error callback, use the same forwarding targets for the fallback and the caller’s error case.
An immutable alias used as a fallback counts as a return even when the function discards the unwrapped value.
A separate call to the alias still contributes to the construction row.
For a named `:map-error` function or a direct mapper lambda, use the original error as its input and the mapper’s return value as the propagated payload.
Invoking the original callback in the mapper still contributes to construction even if the caller discards the result.
A named helper with a single analyzable exit can supply the actual callback to an inline unary mapper if it calls that mapper directly on every use.
The checker retains eager inspection for helpers containing nested lambdas, unused mappers and escaping uses.
A mapper returning its callback input preserves the supplied target without invoking it.
When all uses permit deferral, a locally bound mapper and its immutable aliases retain these properties.
The checker supplies each invocation with its own callback argument and keeps setup effects at the binding site.
A lambda with a single analyzable exit can return callbacks nested in immutable record fields and enum payload slots.
Keep the original field identity even when named initializers appear in reverse order.
Do not infer a mutable field’s current target from its initializer.
Substitute symbolic inputs separately at each call and retain the declaring case and slot index through a match.
A lambda can forward a whole record or enum argument and select an immutable record path before returning or wrapping the value.
Use the parameter binding, slot and field identities to resolve each path at the call site.
For a final unguarded match on an enum argument, specialize the returned value by the possible cases when payload patterns always match.
Keep payload slots separate from the original arguments and merge results across every possible case.
The ordinary effect walk still checks setup expressions and the match bodies.
Fallbacks remain conservative when a nested summary would depend on another lambda’s symbolic inputs.
The error expression still contributes its own effects during construction.
Explicit callback bounds still determine the obligations for both present and absent paths.
A returned lambda over [supported built-in values](.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows) can combine calls to named functions and captured callbacks using `do`, `if`, `let`, `let/*`, matches on those values and primitive operations.
Calls in initializers, match subjects and guards contribute to invocation.
A match on a captured enum can defer each arm’s calls when the subject is a local outside the lambda parameters and the arms select by tag alone.
The effect pass preserves pattern binding identities and leaves setup outside the lambda in the construction row.
A directly returned lambda matching its own enum parameter by tag can use each invocation’s arguments when it reads no factory parameters and produces a supported built-in value.
The factory argument expressions still run during construction.
A previous invocation on a different task cannot discharge a callback obligation.
Only invoked aliases contribute their targets, including every alternative in an `if`, `select` or scalar `match`.
Calls that take higher-order arguments can also form a sequence when every step returns a scalar and forwards every parameter unchanged in order.
The checker combines the targets for host access only.
The emitted closure preserves call order, multiplicity and the actual result of each expression.
Other captured bodies can still contribute effects during construction.
For callback results, the checker follows explicit returns in result positions and returns from `if` or `match` arms in a `do` sequence or binding initializer.
When some arms return and others continue, only continuing arms supply a value to the binding.
A callback can pass through `try/result` or `try/option` and return inside a standard result with an eligible error or a standard option.
Propagation evaluates the operand and any applicable error mapper or fallback before the caller can invoke the returned callback.
The checker conservatively skips target recovery for remaining early exits such as returns inside call arguments or an unsupported final expression.
When a known boolean selects an `if` arm, only that arm contributes its direct calls to the effect bound.
Calls in the condition still count, including setup before a known final value.
A known final boolean also selects the callback value delivered by `if` or `select`, including callbacks carried in records and enum payloads.
The checker still verifies the types and callback contracts inside both arms.
For example, `(use (if true local read))` can supply `local` to a host-independent parameter, but `(if true 0 (use read))` still violates the parameter contract.
Calling an unresolved callback remains an error.
For concrete receivers the checker follows directly resolved trait methods, including overrides and defaults.
It carries concrete type arguments through recursive calls and named callbacks, so a bounded caller can use integer comparisons in `array/upper-bound`.
For derived equality, hashing and ordering it visits every specialized record field and enum payload.
The checker distinguishes the three methods even when they share a receiver.
For record defaults, display and JSON codecs the checker follows the generated body, including calls to user implementations.
Written defaults and optional fields bypass the field type’s default method.
Generated enum value lists construct cases without calling user code.
Unresolved calls remain unsupported.
The bound does not change the Wasm signature, enforce termination or restrict local mutation.

### Loopback TCP

The Linux x86-64 embedded host supports [separate loopback grants](.claude/skills/dx/references/commands/processes.md) for connecting and listening.
The [TCP adapter](std/tcp.dx) transfers chunks of up to 64 KiB without exposing socket handles.
The EOF-delimited client and server limit each message to 64 KiB.
The [chunked input API](.claude/skills/dx/references/standard-library/tcp.md#reading-a-request-in-chunks) permits up to 1 MiB plus 16 KiB per direction.
Its handler can reply before EOF and the host closes the connection after the last reply chunk.
The [server](app/serve.dx) accepts a bounded number of requests in sequence and reuses the [shared JSON-RPC handler](app/shared/rpc.dx).
Each accept has a timeout and the accepted peer has a separate exchange deadline.
An accept failure ends the listener.
A timed-out or disconnected peer spends its slot and can yield to the next peer when the application opts in.
Run `tests/commands.sh --native tcp listener` to exercise both dX commands, denied ports, timeouts, size checks and port reuse after failures.

### HTTP message framing

The [incremental HTTP reader](.claude/skills/dx/references/standard-library/http.md#http-requests) consumes a bounded HTTP/1.1 request without host access.
It preserves field order and reports the first unconsumed offset in the final chunk.
It accepts one decimal content length or no body and rejects repeated lengths and transfer coding.
The request head allows up to 128 fields and 16 KiB in total.
The server rejects Expect with a final 417 response before waiting for a request body.
The [response writer](.claude/skills/dx/references/standard-library/http.md#http-responses) encodes one final reply with a calculated length and connection close.
It checks the supplied fields, suppresses payloads for HEAD and rejects content for 204, 205 and 304.
Run `./dx test tests/http.test.dx` for split points, framing and limits.
Run `tests/commands.sh http` to check the [inspector and binary echo command](app/http.dx) with an open input pipe.
The [loopback HTTP server](app/http-server.dx) reuses the same echo function with one reader per connection.
Run `tests/commands.sh --native listener` to exercise a 1 MiB HTTP request and reply, premature EOF and an exchange that times out while data is still arriving.

### URL, UUID and hexadecimal codecs

[URL components and query fields](.claude/skills/dx/references/standard-library/http.md) use strict UTF-8 decoding and preserve source offsets on failure.
The [query command](app/query.dx) and the HTTP server’s `/query` endpoint share form normalization.
The [UUID command](app/uuid.dx) formats UUIDs in canonical or compact form.
[Hexadecimal encoding](.claude/skills/dx/references/standard-library/bytes.md#hexadecimal-bytes) also supplies the compiler’s SHA-256 formatting.
Run `tests/commands.sh codec` for command examples and `tests/commands.sh --native listener` for the endpoint.

### Embedded text extension

The [text extension](app/extension.dx) applies a host-independent edit to a UTF-8 document.
The [example host](app/extension-host.c) checks the import-free interface before instantiation and enforces the [buffer and execution limits](.claude/skills/dx/references/wasm-interop/components.md#embedded-text-extension).
Run `tests/commands.sh --native extension` to exercise the host with dX and independently assembled Wasm modules.

### Checksums and compression

The [binary library guide](.claude/skills/dx/references/standard-library/bytes.md#checksums-and-compressed-data) covers incremental IEEE CRC-32 and Adler-32, bounded raw DEFLATE and the gzip and zlib wrappers.
The raw DEFLATE reader supports stored, fixed and dynamic blocks.
The writer searches up to eight candidates per position in a 32 KiB window and emits a fixed Huffman block when it beats stored blocks.
It splits stored blocks at 65,535 bytes.
The gzip and zlib writers produce deterministic output and include framing in the byte limit.
Gzip validates optional header checksums, member lengths and CRC-32 across concatenated members.
Zlib checks the advertised window and Adler-32 and reports unsupported preset dictionaries.
Run `tests/commands.sh compression` to compare generated streams, check limits and verify that invalid input produces no partial output.

[ZIP archives](.claude/skills/dx/references/standard-library/bytes.md#zip-archives) use named byte arrays and a separate limit for the number of entries.
The reader checks local records, central directory entries and optional trailing descriptors before decompressing any file.
The deterministic writer stores each file directly or uses a smaller raw DEFLATE representation.
Run `./dx test tests/zip-read.test.dx tests/zip-write.test.dx` to check both directions and their byte limits.

### Dates, instants and time zones

The [calendar guide](.claude/skills/dx/references/standard-library/time.md) describes Gregorian dates, timestamps with nanosecond precision and offset lookup from TZif files.
Calendar days and instants are distinct types.
The [log filter](app/log-filter.dx) compares instants across offsets and the [zone command](app/zone.dx) renders them with supplied zone rules.
Local date-times carry no offset.
[Zoned values](.claude/skills/dx/references/standard-library/time.md#local-and-zoned-date-times) keep the named zone and instant together and distinguish calendar days from elapsed durations.
A skipped or repeated time requires an explicit choice of earlier or later for successful conversion.
Zone data stays separate from code and the caller chooses the database release.
Run `tests/commands.sh calendar` for offline checks and [refresh the dataset](.claude/skills/dx/references/standard-library/time.md#refreshing-time-zone-data) independently.

### Persistent ordered collections

The [ordered index and bag](.claude/skills/dx/references/standard-library/ordered.md) share unchanged subtrees and cache occurrence counts.
The [median command](app/median.dx) removes the oldest observation from each sliding window and selects by rank without sorting.
Run `tests/commands.sh median` for independent comparisons and `./dx test tests/rb-tree.test.dx tests/bag.test.dx` for model and snapshot checks.

### Sparse spans and sorted streams

[Sparse ranges](.claude/skills/dx/references/standard-library/ordered.md#sparse-ranges) support membership and immutable set operations over half-open intervals.
[Sorted comparison](.claude/skills/dx/references/standard-library/ordered.md#sorted-stream-comparison) pairs matching keys lazily and preserves duplicates.
Run `./dx test --cases 1000 tests/diff.test.dx tests/range-set.test.dx` to check both against independent models.

### Callback verification

The [callback model](verify/recursion.md#recursive-helpers) checks the standalone compiler on 784 two-helper programs in each of two encodings, using callbacks and static trait methods.
Two more trait cases revisit the same helper with nested arrays whose outer constructors coincide.
Each graph must give the model’s exact path to the host or an empty report when its root has no bound.
Another 2,048 programs vary the written order of named arguments independently of their destinations on recursive calls.
The model checks the exact path in the report and the bound diagnostic, including revisits with swapped callbacks.
A further 144 programs compare explicit option constructors with supplied and omitted callback arguments for both ordinary functions and native references.
They check the reports and caller verdicts with and without callback declarations on the forwarding helpers.
The record model compares 144 field selections with the return values and host calls of the emitted modules.
The projections model checks 256 programs with a helper that declares one or two callback field dependencies.
Its caller must account for the selected field’s actual host access even if the helper’s own bound has already passed.
The paths model adds 128 programs where the same leaf belongs to two parent records and the second call can swap the parents.
Two more models check 256 conditional constructors each with `if` and guarded `match`.
Each module runs with both values of the flag so a missing target in either branch is observable.
The tags model adds 192 programs with different cases, including a repeated case in a guarded match.
It compares the result and host calls of all 512 executions with the selected payload.
Another 128 programs compare direct callback patterns with field reads through whole records.
Each runs with both inputs to check guard and body calls against the emitted Wasm.
The partial model checks 16 more programs where a helper receives a known argument before an alternative adds an unknown source.
The checker must revisit the helper even when the known part of the argument stays the same.
Another 128 programs exercise recursive forwarding of record arguments through concrete and generic helpers and compare both visits with executable Wasm.
The contracts model checks 48 combinations of callback producers, call syntax and whether the callee invokes the callback.
The aliases model checks 64 programs where two names for one declaration require host independence in different argument slots.
The higher model checks 48 combinations of constrained and ordinary helpers, captured calls, call syntax and callback producers.
The permissions model checks 108 named callback bounds against direct and captured choices with two independent host counters.
The native model checks 144 typed reference choices under empty and named bounds.
The optionalBounds model checks 192 combinations of presence, invocation, call syntax and callback permissions.
The selection model checks 144 helper choices and executes both outcomes of each choice.
The eager model compares evaluation and invocation counts in 144 programs with ordinary closures or native function references.
The producers and nativeProducers models each check 144 declared callback results and count construction and invocation separately.
The optionalProducers model checks 144 programs that match, forward or discard an optional callback result.
The fieldBounds model checks 144 constructions and updates with direct reads, destructuring or discarded records.
The optionalFields model checks 288 combinations of field presence, construction, replacement and invocation.
The fieldWrites model checks 168 assignments through direct and aliased receivers with reads, destructuring or discarded writes.
The payloadBounds model checks 224 direct and applied enum constructors with either payload position carrying the callback.
The constructorAliases model checks 96 direct and applied calls through concrete and generic constructor aliases.
Use `node verify/effect.mjs --adapter SEED.wasm --model constructorAliases --mutate` with a trusted in-memory compiler to build both the candidate and the modified checker from one source snapshot.
The verifier checks the original programs through the ordinary CLI.
It checks the modified effect bound with an import-free adapter and executes the emitted counterexample.
The returns model compares 48 programs that call returned functions directly or through another helper.
One additional program passes the same callback between exports inside dX and via the host.
The factory model compares 40 reports and bound checks with the results and host calls of the unbounded modules.
Another 64 programs put a wrapper around the factory and exercise both levels against executable Wasm.
Another 128 programs swap nested records and 80 replace a mutable link through an alias before invoking or discarding a callback.
The enum model compares 128 pairs of calls that vary case selection, callback representation, guard placement and record wrapping.
Run `node verify/effect.mjs --mutate` to catch a missing report entry and replay each unsound checker change against a Wasm host.

### Typed parser combinators

[Text grammars](.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators) preserve distinct field types through nested pairs and destructuring.
Use `parser/and-then` to select a parser from an earlier value, `parser/natural` for bounded decimal lengths, `parser/take` for scalar counts and `parser/repeat` for item counts.
The [tagged tree query](tools/sexp-query.dx) combines a recursive grammar with the JSON string scanner.
Run `./dx test tests/parser.test.dx tests/sexp.test.dx` for scanner comparisons, failure offsets and recursion limits.

### Property shrinking

[Bounded shrinking](.claude/skills/dx/references/standard-library/generation.md#shrinking-failing-inputs) reuses the test runner’s seed and equality diagnostics.
Run `./dx test tests/shrink.test.dx` for search limits, replay and integer boundaries.
The [runner checks](tests/dx-test.mjs) replay a byte round trip that reduces to a single out-of-range integer.

### Composable ordering

Use `order/by`, `order/by-with`, `order/reverse` and `order/then` for [custom ordering](.claude/skills/dx/references/standard-library/ordering.md).
The compiler orders recursive heap members by UTF-16 name length and then by code units.
Run `./dx test tests/order.test.dx` to exercise the same comparator across sorting, searching and lazy alignment.

### Sorted array snapshots

[Sorted arrays](.claude/skills/dx/references/standard-library/ordered.md#sorted-array-snapshots) cache projected keys for repeated probes.
Insertion preserves equal-key order and merging rejects a change in key.
`sorted-array/maybe-at` reads an item by its zero-based position and returns `None` outside the snapshot.
It uses the stored order without calling the projection or comparator.
Run `./dx test --cases 1000 tests/sorted-array.test.dx` to compare every update with a linear model.

### Typed validation

[Validation rules](.claude/skills/dx/references/standard-library/validation.md) support predicate checks and typed results with field and index paths.
Independent checks share a limit on retained issues with alternatives.
A later successful alternative discards its own earlier failures and restores the budget.
Run `./dx test tests/validation.test.dx` for the pure API and `tests/commands.sh codec` for [configuration checks](app/check-config.dx).

### Reproducible array sampling

[Array sampling](.claude/skills/dx/references/standard-library/generation.md#sampling-and-shuffling) and shuffling share a deterministic stream and return the state after the last required draw.
Run `tests/run-wasm.sh random` to compare sample prefixes and subsequent words against an independent model.
Run `./dx test tests/random.test.dx tests/gen.test.dx` for input preservation, replay and generator composition.

### Lazy selections and stream composition

[Combinations and permutations](.claude/skills/dx/references/standard-library/folds.md#combinations-and-permutations) operate on array snapshots and emit independent rows in position order.
`iter/zip-all` and `iter/interleave` consume complete rounds from any number of same-typed streams.
Run `./dx test tests/selection.test.dx` for cursor boundaries and `tests/run-wasm.sh iterators` for exhaustive small-domain comparisons.

### Stored text prefixes

The [compressed radix trie](.claude/skills/dx/references/standard-library/source.md) supports exact membership and shortest, longest or all stored prefixes at a UTF-16 offset.
Run `./dx test --cases 1000 tests/radix-trie.test.dx` for model comparisons and `tests/run-wasm.sh text` for host-supplied surrogate boundaries.
Use `node bench/prefix.mjs` to compare repeated lookups with a linear scan before changing an existing caller.

### Spelling suggestions

The compiler and argument parser use `text/one-edit-apart` for a single Unicode scalar insertion, deletion, substitution or adjacent transposition.
Both callers suppress ambiguous hints and apply their own name eligibility rules.
Run `tests/run-wasm.sh text args` for exhaustive short strings and option diagnostics.

`text/levenshtein` measures general scalar edit distance with one row of working storage.
It counts an adjacent swap as two edits.
The text suite checks it against an independent full matrix.

### Documentation and independent libraries

Use [pkg/](pkg) for libraries with their own manifests and public namespaces.
[Static HTML views](pkg/html) compose escaped text without browser dependencies.
Keep rendering pure and allow a future interactive host to supply events and effects separately.

`std/comment` reads declaration ranges and edits leading and tail comments.
The [documentation package](pkg/documentation) identifies Markdown fences and tags and maps runnable examples back to source lines.
Use `tests/commands.sh doc-test` to check those positions against the test runner.

Run `./dx run pkg/manual.dx std/comment < std/comment.dx > comment.html` for a [single-module HTML reference](pkg/README.md#generating-an-api-page).
The command consumes the documentation and HTML libraries through a [local manifest](pkg/dx.lib).
It renders paragraphs, headings, inline code and fenced examples and links diagnostics to the affected sections.
Use `./dx test pkg tests/comment.test.dx` to check field ranges, signature extraction, Markdown and rendering.
Defer browser state, messages and update loops until a page needs interaction.

### Recent progress

The [path model](verify/paths.md#executable-checks) checks 15,624 normalization cases, 7,810 resolution cases and 5,625 relative path pairs.
It distinguishes unresolved relative parents from parents clamped at the absolute root.

The `ignored` benchmark now varies alias depth, call count and callback reuse independently with `node bench/effect.mjs --ignored`.
The `captureCollisions` model checks all pairs of three-argument permutations and detects reuse across different slot assignments.
The `indexed` benchmark checks 500 calls through 500 conditional aliases and now reuses one helper proof per local binding.
Only the proof is shared across calls and each invocation still carries its own index.
The `indexAliases` model checks 144 programs against 288 Wasm executions and detects a substituted index.
The `indexChoices` model checks 192 conditional helpers against 384 Wasm executions and detects a dropped branch.
The `helperIndices` and `lambdaIndices` models exercise 288 programs with 576 Wasm executions.
The `indexedInputs` model compares 64 pairs of annotated and inferred programs and detects a shifted array index.
The `indexedGrants` model checks 48 programs and detects a grant extended to a neighboring slot.
The `safeLookup` model compares 288 programs with 1,152 Wasm executions.
The [compiler tests](compiler/program.test.dx) cover generic construction, different literal indices in one caller and mutable storage.

The [focused test catalog](tools/test-group.dx) now exposes immutable slots through a lazy iterator.
The [immutable-array tests](tests/immutable-array.test.dx) cover negative and extreme indices, empty input, shared references, stopping on failure and a 100,000-element fold.
The resident checker verifies callback paths through both public folds under a namespace alias.

The `arrayClosures` model checks 180 returned closures against 360 Wasm executions.
It compares construction and invocation reports, inferred rows and execution through direct calls and higher-order helpers.

The `repeatedCallbacks` model checks 156 programs against 312 Wasm executions.
Compiler tests cover billion-element bounds without allocating runtime arrays and session tests change lengths in a dependency.

The `immutableCallbacks` model checks 432 programs against 864 Wasm executions.
The resident compiler also refreshes its report when a dependency reorders callbacks without changing its signature.

Structural effect queries reuse the entry document and the checked graph.
The [pipeline tests](compiler/pipeline.test.dx) cover generic functions, private declarations, nested namespaces and empty selections.
The [session tests](tests/check-session.mjs) compare a selector with an explicit batch and move a matching call between functions.

The server’s effect report now resolves argument conversion and default rendering.
Checking the stored callbacks leaves the server Wasm unchanged and rejects replacements that perform host I/O.

Multiple effect queries share checked function bodies and keep separate paths for each report.
For a local timing comparison, run `dx effects std/iter.dx next fold find any all map filter take` and compare with eight separate calls using the same compiler.
The session tests check repeated names, missing names and edits in an imported namespace.

The [inferredFields model](verify/records.md#inferred-and-delayed-fields) compares inferred and written dependencies through record fields.
The live session test switches the selected field in an imported helper and compares both forms with fresh queries.

The [delayedFields model](verify/records.md#inferred-and-delayed-fields) checks returned closure contracts for both cases of a result field.
It compares the caller’s reported effects with executed imports for closures and native references.
Live checker tests move a returned grant between sibling fields while leaving the implementation pure.

The [caseCalls model](verify/result-rows.md#calls-and-dependencies-by-case) compares direct case grants with named rows for immediate calls and returned closures.
A grant overlaps any other permission for the same payload, including the whole parameter.

The [resultFieldCases model](verify/records.md#result-fields-and-diagnostic-paths) checks each grant separately and both orders of complementary grants.
The [compiler tests](compiler/program.test.dx) reject overlapping permissions and wrong-case calls through forwarding helpers.

The [resultFieldPaths model](verify/records.md#result-fields-and-diagnostic-paths) checks result callbacks reached through nested record fields.
The [session tests](tests/check-session.mjs) change a field’s visibility and mutability without changing the caller.

The [effect report tests](compiler/program.test.dx) check separate shortest paths for result cases and distinguish case tags from record field names.
The [generated checks](verify/result-rows.md#mixed-result-inputs) compare abstract callback reports with concrete host calls, including delayed calls and mixed fixed and named bounds.

The [mixedForwardRows model](verify/forwarding.md#forwarding-through-relays) compares inline and named contracts at each level of a forwarding function.
The [position tests](compiler/position.test.dx) check a generic receiver alias at its declaration and specialization.

The [session tests](tests/check-session.mjs) compare resident type queries and diagnostics with a fresh compiler after moving a row, tightening a fixed bound and restoring an imported helper alias.

The [mixedHelperRows model](verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares named and positional helper signatures with one fixed callback and one open row.
The [compiler tests](compiler/program.test.dx) check indirect calls and preserve the fixed case even when the helper omits the named grant.

The [mixedResultInputs model](verify/result-rows.md#mixed-result-inputs) checks direct and forwarded result arguments with a named row in one case and a fixed callback bound in the other.
It checks both case orders under zero, one and two options, including helpers that discard the argument.

The [independentResults model](verify/result-rows.md#independent-and-delegated-results) checks two returned callbacks with different dependencies or a fixed bound on either case.
The [compiler tests](compiler/program.test.dx) also reject cross-case grants in local aliases and early fallbacks.

The [delegatedResults model](verify/result-rows.md#independent-and-delegated-results) follows a closure or native reference through a returned result and another producer.
It checks reported effects and types against execution for both named rows and individual callback dependencies.

The [pairedProducers model](verify/producers.md#independent-permissions-by-case) checks independent fixed permissions on both result cases through inline and aliased signatures.
The [pairedStorage model](verify/storage.md#paired-and-optional-result-storage) exercises imported fields, mutable aliases and enum payloads with separate setup and invocation counts.
The [optionalResultStorage model](verify/storage.md#paired-and-optional-result-storage) repeats these writes through two standard options and checks the selected payload at runtime.
The [compiler tests](compiler/program.test.dx) cover forwarding across imports, discarded writes, alias widening and immediate effects of inline error mappers.

[Batch formatting](.claude/skills/dx/references/commands/check.md) handles mixed source and Markdown inputs in argument order.
The [editing checks](tests/select.mjs) cover failed batches and the [packaged launcher](tests/launcher.mjs) accepts paths containing spaces.

[Delimiter repair](.claude/skills/dx/references/commands/patch.md#repairing-missing-closers) shares the dX formatter’s scanner and preserves every original character.
The reader checks both the original and the proposed source.
The [launcher regression](tests/local-compiler.mjs) repairs the compiler entry itself using the installed seed.

[Source formatting](.claude/skills/dx/references/commands/check.md) now uses dX for source files and documentation fragments.
The [formatter tests](tests/formatter.test.dx) check original offsets, shebangs, mixed line endings, nested bindings, modifier ordering and idempotence.

The [storageSetup model](verify/storage.md#effects-during-storage) compares inferred imports with host traces for immediate setup and delayed invocation.
The [compiler tests](compiler/program.test.dx) also reject forbidden callback bodies in discarded writes through implicit options and local enum constructors.

The [result storage models](verify/storage.md#result-fields-writes-and-payloads) check imported fields and enum payloads with fixed callback permissions in one result case.
They cover mutable aliases, discarded writes and error propagation through field reads and patterns.

The [optionalCaseProducers model](verify/producers.md#independent-permissions-by-case) checks 360 programs with optional callbacks on both result arms.
The verifier runs both flag values and compares inline and aliased signatures even when the consumer discards the result.

The [resultProducers model](verify/producers.md#optional-and-result-producers) checks fixed permissions on callbacks returned in either standard result case.
It compares imported closure and native reference factories across explicit returns, fallthrough and early errors.

The [resultBounds model](verify/optional-callbacks.md#result-and-nested-bounds) checks fixed callback permissions on either case of a standard result parameter.
It compares direct and aliased declarations, ignored arguments and setup calls against host traces.

[Fixed callback contracts](.claude/skills/dx/references/language/callback-bounds.md) now check every present payload beneath nested options.
The [nestedBounds model](verify/optional-callbacks.md#result-and-nested-bounds) compares imported helpers with inline and aliased contracts.
The [program tests](compiler/program.test.dx) check discarded constructors, record updates, mutable assignments and returns.

[Callback rows](.claude/skills/dx/references/language/forwarding.md#passing-a-callback-through-an-option) retain the original parameter slot across nested options.
[Generated checks](verify/optional-callbacks.md#nested-options-and-delayed-results) compare inferred and written rows on imported helpers, including concrete host calls and setup effects.

[Evaluation previews](.claude/skills/dx/references/commands/evaluate.md) now read packed arrays through unsigned WasmGC accessors.
The [launcher checks](tests/launcher.mjs) cover empty results, truncation at the depth boundary and a fresh budget for the next request.
The [pipeline checks](compiler/pipeline.test.dx) verify the packed type and accessor depth.

[XML tokens](std/xml.dx) preserve ordered mixed content, names, attributes and original UTF-16 spans.
The tokenizer uses an explicit element stack and persistent namespace scopes.
`xml/select` follows direct children in the same pass and returns each match's name, attributes, descendant text and full span.
A malformed suffix rejects the entire result.
[XML checks](tests/xml.test.dx) cover every truncated prefix of a mixed document, reserved bindings, reference decoding, duplicate expanded names and deep nesting.
DTDs and undeclared entities are rejected.

[Unicode casing](std/unicode.dx) uses the [Unicode 17.0.0 Character Database](https://www.unicode.org/Public/17.0.0/ucd/) under the [Unicode License v3](unicode-license.txt).
Use `unicode/uppercase` and `unicode/lowercase` for default full case conversion, including contextual Greek final sigma.
Use `unicode/fold-case` for comparison keys.
All three preserve unpaired UTF-16 units and omit normalization and locale tailoring.

Run `tools/unicode.sh --write UCD_DIRECTORY` to regenerate the tables or omit the directory to fetch the pinned data.
The generator checks the hashes of `UnicodeData.txt`, `SpecialCasing.txt`, `DerivedCoreProperties.txt`, `DerivedNormalizationProps.txt`, `CaseFolding.txt`, `GraphemeBreakProperty.txt` and `emoji-data.txt`.
Run `node verify/unicode.mjs COMPILER.wasm UCD_DIRECTORY` with a Unicode 17.0 Node runtime to check reproducibility, every scalar, sigma contexts, idempotence and tree shaking.
The verification bridge passes raw UTF-16 units so malformed input reaches the implementation.

Use `unicode/nfd` and `unicode/nfc` for canonical decomposition and composition.
Use `unicode/nfkd` and `unicode/nfkc` when compatibility distinctions such as letter width can be discarded.
The generator expands mappings recursively for each family and shares identical sequences within each pool.
Only canonical mappings outside the full composition exclusions supply composition pairs.
Standalone probes for NFD, NFC, NFKD and NFKC occupy 35,858, 47,919, 76,134 and 88,195 bytes respectively.
The runtime orders marks stably and handles Hangul algorithmically.
Use `unicode/is-nfd`, `unicode/is-nfc`, `unicode/is-nfkd` and `unicode/is-nfkc` to test whether normalization would change a string.
The predicates check combining order and the corresponding Unicode Quick_Check property.
A block of 16 basic-plane code units or 1,024 supplementary code points can skip the detailed lookup if every member has combining class zero and Quick_Check Yes.
Skipping a block resets the combining order check.
Any possible change sends the entire source through normalization so a later mark can still combine with an earlier starter.
Only ambiguous composition checks compare against normalized text.
Standalone NFD and NFKD predicates occupy 6,327 and 7,656 bytes respectively.
Include `NormalizationTest.txt` and `GraphemeBreakTest.txt` in the same [verification directory](verify/unicode.md) to check every normalization and grapheme boundary vector.
The verifier compares unused imports byte for byte and measures each probe independently.
With the verification bridge, folding occupies 4,243 bytes, uppercase conversion 4,231 and lowercase conversion 8,078.
The [search tests](tests/search.mjs) exercise full folding across line endings and paths.

Use `grapheme/boundaries` for UTF-16 offsets at [default extended grapheme boundaries](https://www.unicode.org/reports/tr29/tr29-47.html#Grapheme_Cluster_Boundary_Rules).
An empty input yields only zero.
For a nonempty input the first offset is zero and the last is the input length in UTF-16 units.
Use `grapheme/clusters` for the text between successive offsets and its original range.
Each unpaired surrogate occupies a separate cluster.

[Structural queries](.claude/skills/dx/references/commands/select.md) accept `any` at one step, including the scope of an enclosing query.
Use `./dx select --forms '(any (form fn/private nested-use) (form fn/private stores-input))' compiler/effect.dx` to inspect related declarations together.
A patch edits each matched span once and semantic queries accept alternatives that all return atoms.
The [selector tests](tests/selector.test.dx) compare generated choices with independent queries and exercise deeply nested alternatives.

A callback can now pass through another lambda on its way into a lazy factory.
The checker follows the receiving argument slot to the immutable field and keeps setup calls visible.
The [nestedPulls model](verify/traversals.md#lazy-and-saved-iterator-pulls) compares named, inline and saved callbacks for `iter/scan` and `iter/zip-with` across 240 programs.
Two scans starting at 5 and adding each item plus one produced `6 6 8 None 8 None` when pulled in order `a b a a b b`.
The host received `(5 0) (5 0) (6 1) (6 1)`.

A locally saved transform can flow through immutable copies and named wrappers into a lazy iterator.
The checker follows the defining binder through shadowing and leaves setup calls visible.
The [savedPulls model](verify/traversals.md#lazy-and-saved-iterator-pulls) compares 160 programs with host traces, including wrappers that reorder arguments and recursively invoked transforms.

A named factory can defer a lambda in an immutable field of its final record constructor.
The checker keeps setup effects at construction and resolves the captured environment when a caller invokes the field.
Both named and inline transforms in `iter/map` can build a stream under `:effects []` and report host access through `iter/next`.
The [lazyPulls model](verify/traversals.md#lazy-and-saved-iterator-pulls) checks 80 programs with independent cursors, repeated pulls and exhaustion.
Recursive field calls that keep creating fresh captures can yield an unresolved call.

[Inline mappers](.claude/skills/dx/references/language/forwarding.md) retain their effects through generic helpers and recursive forwarding.
The verifier compares skipped and active cases with repeated calls, reordered arguments and captured locals.

[Known cases](.claude/skills/dx/references/language/forwarding.md) refine callback effects through ordinary enum matches.
The [caseMappers model](verify/error-handling.md#callbacks-mapped-by-case) compares 216 programs against the standard library.

[Deferred matches](.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) distinguish a captured value from a same-named argument through local copies.
The [effect verifier](verify/returned-callbacks.md#captured-results-and-enum-parameters) checks both paths and accepts repeated `--model` selections.

[Emitter tests](compiler/pipeline.test.dx) compare callback aliases with direct calls and verify that nested captures share storage.
A standalone `(fn forward [(f (-> i32/T))] i32/T (let run f (run)))` now matches the direct version at 65 bytes, down from 76.

[Deferred callbacks](.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) retain their inferred result case through local copies of the callback and its arguments.
The verifier checks 96 additional pairs with local copies and a runtime choice of case.

[Type queries](compiler/position.test.dx) infer independent result cases through aliases, deferred calls and higher-order helpers.
The [effect verifier](verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares the inferred and written forms at declarations and uses.

[Higher-order helper contracts](.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) support independent permissions for result callbacks.
The [caseHelperRows verifier](verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares named and positional contracts across 768 programs.

[Returned callback contracts](.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) retain the selected result case across imports and edits.
The [returnedCases verifier](verify/result-rows.md#calls-and-dependencies-by-case) checks both declaration and call-site types and replays both inputs for 56 programs.

[Effect analysis](compiler/effect.dx) follows chains of forwarding helpers and caches the result for each original checked body.
The [deferredHelpers model](verify/returned-callbacks.md#deferred-helpers) compares direct and chained forwarding across 768 pairs of programs and replays both paths.

[Type queries](compiler/position.test.dx) track independently bound result callbacks through matches, local aliases and returned closures.
The [effect verifier](verify/result-rows.md#calls-and-dependencies-by-case) compares declarations with call sites and replays both paths.

Direct functions can grant [separate callback rows](.claude/skills/dx/references/language/result-cases.md) for `Ok` and `Err`.
The [distinctRows verifier](verify/result-rows.md#calls-and-dependencies-by-case) checks 56 programs and replays both outcomes of each.
Granting both cases on a single permission produces an executable counterexample.

[Passive element segments](tests/reference-array-recovery.mjs) initialize all four recursive array layouts in whole-module and selected-export recovery.
The checker validates segment types even for empty ranges and runtime checks cover bounds, dropped segments and shared references.
Each instance allocates inline segment elements once and repeated reads create fresh parents sharing the same child.

[Recursive arrays](tests/recursive-array.test.dx) support immutable slots and required self references.
[Independent consumers](tests/reference-array-recovery.mjs) link to original and rebuilt producers for each of the four layouts and reject every mismatched pairing.
Evaluation previews stop at a recursive type before trying to expand the same element indefinitely.

[Recursive arrays](tests/gc-recovery.mjs) now preserve null slots, self-references and distinct children across module boundaries.
The checker rejects unrelated array references and the reader keeps equivalent recursive declarations separate from ordinary outer arrays.

[Incremental checks](compiler/revision.test.dx) now handle generic functions and declarations with effect and priority clauses.
[Session tests](tests/check-session.mjs) compare expanding generic calls, undeclared host effects and repairs against fresh compiler instances.
The [generic editor benchmark](bench/README.md#editor-check-latency) dropped from 1,074 to 129 ms per edit at the median.

Public body edits now [recheck every importer](compiler/revision.test.dx) while retaining independent functions.
[Session checks](tests/check-session.mjs) verify that adding a host call updates inferred effects and invalidates a caller with a narrower bound.
The median check after editing [a public function in the compiler](bench/README.md#editor-check-latency) fell from 1,054 to 123 ms.

Private body edits now support [compound results](compiler/revision.test.dx) including nested options and returned callbacks.
This extends the signature check to 707 more private functions in the compiler, before dependency checks.
On the [compound result benchmark](bench/README.md#editor-check-latency), the median check fell from 987 to 120 ms.

The resident checker now shares recorded positions across [checks and queries](compiler/revision.test.dx) after eligible edits.
On the [compiler workload](bench/README.md#editor-check-latency), median latency after a check fell from 1,400 to 14 ms for the first type query and from 1,629 to 163 ms for the first call report.
All replies matched fresh sessions.

The resident checker now [reuses independent function bodies](compiler/revision.test.dx) across eligible private edits.
In a [paired compiler benchmark](bench/README.md#editor-check-latency) against `ebe1155`, median valid edits fell from 1,454 to 218 ms, invalid edits from 1,716 to 149 ms and repairs from 1,513 to 248 ms.
Both sessions agreed with fresh checks on every revision.
These local measurements used Wasmtime 48.0.11 on Linux x86-64 during concurrent tests.

Each namespace now indexes preferred aliases and each match resolves its subject’s enum constructors once on demand.
A [paired compiler benchmark](bench/README.md#editor-check-latency) against `2c52914` reduced median valid edits from 2,118 to 1,227 ms, invalid edits from 1,740 to 1,154 ms and repairs from 2,173 to 1,250 ms.
Repeats stayed near 8 ms and both sessions agreed with fresh checks throughout.
Concurrent tests affected these local timings.
[Heap tuning](bench/README.md#compiler-heap-sizing) also covers checks and sessions on the two compiler entry files in this checkout.

The [large editor benchmark](bench/README.md#editor-check-latency) now edits an imported compiler module while checking `lookup.dx`.
On Linux x86-64 with Wasmtime 48.0.11, the median repeated type error fell from 1,959 ms at `fc2e596` to 8.6 ms after caching validation on the prepared graph.
An unchanged success took 7.7 ms.
Valid edits took 1,780 ms, invalid edits took 1,632 ms and repairs took 1,791 ms at the median.
Both resident checkers agreed with a fresh command on all revisions.
These local timings include concurrent test activity.

The [effect verifier](verify/effects.md#choose-a-compiler) now reuses an in-memory compiler for mutations when starting from a command.
A focused Linux x86-64 run built two modified commands in 9.2 seconds including adapter construction, down from 55.7 seconds for separate CLI builds in temporary directories.
Both commands matched byte for byte.
The measurement covers the two builds on an i9-9980HK with Node.js 26.15.0 and Wasmtime 48.0.11.
Keep the standalone replay and self-hosting checks as integration gates.

Both callback payloads of a required `result/T` can now [share a row](.claude/skills/dx/references/language/result-arguments.md).
The [paired row checks](verify/result-rows.md#paired-and-named-result-rows) compare named and positional permissions for closures and native references across 576 programs.
Higher-order helper contracts still require a shared row when both payloads bind names.

Nested propagation can return an error callback independently of the enclosing operand’s success and failure callbacks.
The [nested propagation checks](verify/result-propagation.md#intermediate-results-and-nested-propagation) cover all three paths in 256 programs with and without an outer error mapper.

An intermediate `try/result` can now propagate one callback while its success callback is discarded, invoked or returned.
The [effect checks](verify/result-propagation.md#intermediate-results-and-nested-propagation) compare permissions, type queries and actual calls for both outcomes of 384 programs.

Factories returning callbacks in both cases can share the same propagation analysis across permission checks and type queries.
The [propagation checks](verify/result-propagation.md#intermediate-results-and-nested-propagation) run 192 programs on success and failure with direct propagation, error mapping and option fallbacks.

A factory returning callbacks in both cases of `result/T` can now expose separate construction, success and failure rows across guarded early returns.
The [effect checks](verify/result-propagation.md#splitting-results-and-options) compare type queries and host calls for both outcomes of 320 programs.

The CLI uses `selector/try-parse-request` to allow a shared file filter and JSON-RPC uses `selector/try-parse-patch` for a single document.
Editors can send an unsaved buffer to `dx/patch` and replay the returned edits in reverse source order.

[Structural patches](.claude/skills/dx/references/commands/patch.md) apply several edits to one original document.
The selector library sorts all matches by source offset, rejects overlapping targets and reparses the combined result once.
`dx select` and its resident session preview the same edits in source order.

On Linux with `sha256sum`, repeated checks and runs of loose files can skip Node startup.
The launcher hashes the compiler or checkout seed and every recorded input.
A newer timestamp can reject a saved check or run but cannot establish a cache hit.
The [launcher checks](tests/launcher.mjs) block Node on a cache hit and require a fresh check or build after an input changes.
The [checkout checks](tests/local-compiler.mjs) cover changes to the compiler’s own dependencies.

The [streaming benchmark](bench/README.md#streaming-selectors) checks the [CSV column selector](app/csv-columns.dx) and [JSON Lines field selector](app/json-field.dx) on 1,024 records each.
The [format checks](tests/commands/formats.sh) cover empty input, split UTF-8 sequences and partial output before an error in both script and compiled modes.

The dX compiler builds from a pinned Wasm command.
The Bash launcher and JavaScript tools use that compiler for scripts and compilation.
The command and in-memory adapter build each other and compare generated bytes and diagnostics.
The [bootstrap instructions](#self-hosting) describe how to verify a fresh checkout.

The review covered all 705 tests in the [reference language suite](https://github.com/dialect-x/dx/blob/5b85825/src/language_test.mbt).
The [pipeline tests](compiler/pipeline.test.dx) check constructor sharing and direct application of generic native functions.
The [packed field tests](compiler/packed-field.test.dx) cover unsigned bounds and mutation in guards.
The [editor tests](tests/check-session.mjs) check constructor locations and types when an edit reorders enum cases.

The [field tests](tests/fields.test.dx) check evaluation order and the [pipeline tests](compiler/pipeline.test.dx) compare implicit array defaults with explicit initializers.
The [session checks](tests/check-session.mjs) track inferred types across edits to an imported declaration whose alias reverses type parameters.
The [array checks](tests/reference-arrays.mjs) exercise captured closures across the host boundary.

The [reachability checks](tests/command-reachability.mjs) verify that pure standard modules introduce no host imports and that importing the whole library leaves the empty command unchanged.
The [diagnostic tests](compiler/diagnostic.test.dx) cover imported trait signatures, overridden defaults, array literals and named arguments.
The [pipeline tests](compiler/pipeline.test.dx) compare inferred and explicit array layouts and verify that ordinary builds omit named tests.
The [argument tests](tests/discards.test.dx) check evaluation order across skipped defaults.

The [pipeline tests](compiler/pipeline.test.dx) compare imported record shorthand with explicit option constructors and default values in both modules and commands.
The [diagnostic tests](compiler/diagnostic.test.dx) check field locations, partial type inference, opaque records and names visible in each failing file.
The [session tests](tests/check-session.mjs) compare fresh and resident checks after changes to generic bounds and unused bodies.
The [source map tests](tests/source-map.mjs) follow nested named arguments in evaluation order across two specializations of an imported function.

The [pipeline tests](compiler/pipeline.test.dx) check unused generic bodies in dependencies and distinguish implicit entry exports from explicit reexports.
The [Wasm tests](tests/standalone/wasm.test.dx) distinguish an empty recovery request from an unknown export.
The [link tests](tests/link.mjs) verify import order and function identity across aliases of a multi-result host function.

The [program tests](compiler/program.test.dx) check missing reference patterns, cast eligibility through nested callbacks and opacity after narrowing.
The [reference tests](tests/standalone/reference.test.dx) distinguish generic applications even without payloads.
The [link tests](tests/link.mjs) exercise recursive callback signatures, nullable i31 imports and direct host references across independently compiled modules.

The [specialization tests](tests/standalone/specialization.test.dx) exercise packed methods returning `Self` and default methods returning a fixed record type.
The [diagnostic tests](compiler/diagnostic.test.dx) check trait object visibility, inherited requirements and distinct packed types with identical methods.

The [continuation checks](tests/signatures.mjs) exercise partial binding, imported tags, aliased reply types and native reply destructuring.
The [program tests](compiler/program.test.dx) distinguish exception payloads from suspension replies and check switch signatures, handler scope and wide arithmetic operands.

The [import tests](tests/standalone/import.test.dx) exercise qualified short-circuit operators and indexed conversions through aliased iterators.
The [alias tests](tests/standalone/alias.test.dx) exercise derived operations on opaque keys and reordered generic arguments.
The [CLI diagnostics](tests/cli-diagnostics.mjs) locate visitor errors in local and imported code.
The [trait diagnostics](tests/cli-diagnostics-traits.mjs) trace nested requirements through fields, payloads and handwritten implementations.
The [emission checks](tests/signatures.mjs) verify that byte and floating-point loads retain the maximum Memory64 offset and trap on address overflow.

The [pipeline tests](compiler/pipeline.test.dx) compare pair parameters with explicit bindings and check packed masks on fresh nested records.
The [aggregate tests](tests/aggregate.mjs) verify initializer order, traps and delayed reads through shared references.
The [link tests](tests/link.mjs) compare native procedure identities and call two-result entries through table defaults and overrides.
The [program tests](compiler/program.test.dx) verify that a reported missing constructor pattern completes its original match.

The [diagnostic suite](compiler/diagnostic.test.dx) checks source positions after sequential binding expansion, nested trait requirements, conditional joins and match coverage in imported files.
The [checker session](tests/check-session.mjs) exercises aliases, generic inference and iterator errors across revisions.
The [branch hint tests](tests/branch-hint.mjs) verify that a return in the condition leaves no prediction metadata.

The [pipeline tests](compiler/pipeline.test.dx) check command entry validation, shared native unit exports and tail calls that forward two results.
The [program tests](compiler/program.test.dx) preserve private implementation bounds when either the trait or receiver is private.
The [lookahead tests](tests/lookahead.test.dx) exercise unsigned byte reads, optional elements, signed ranges and typed folds.
The [command checks](tests/command-reachability.mjs) verify that a file reader omits rename and unlink imports.

The [diagnostic suite](compiler/diagnostic.test.dx) checks opaque enum access, deep call chains, nested constructors and projections.
The [queue tests](tests/queue.test.dx) combine persistent updates with iterator selection, scanning and collection.
The [Wasm reader tests](tests/standalone/wasm.test.dx) inspect an exported function by name, index and byte offset.
The [pipeline tests](compiler/pipeline.test.dx) verify native result types for opaque enums and text.

The [diagnostic tests](compiler/diagnostic.test.dx) track callback types through multiple results, exception payloads, nullable slots and array transfers.
The [table tests](tests/standalone/table.test.dx) copy native callbacks into nullable arrays and replace them from a passive segment.
The [exception tests](tests/standalone/exception.test.dx) invoke a typed callback from a generic handler.
The [session tests](tests/check-session.mjs) check vector encapsulation, element bounds and iterator collection through import aliases.

The [pipeline tests](compiler/pipeline.test.dx) inspect every reference in a 3,000-link record chain and distinguish cyclic dependencies from finished siblings.
They compare public and private recursive array layouts and check native tail calls.
The [diagnostic tests](compiler/diagnostic.test.dx) check relaxed lane selection at every integer width and enforce callback signatures in globals, imports, tables and element segments.

The [pipeline tests](compiler/pipeline.test.dx) inspect callback adapter reuse and compare diamond dispatch with a direct ancestor call.
The [diagnostic tests](compiler/diagnostic.test.dx) cover nested nullability and generic bounds on references in functions, globals, tables and element segments.
The [specialization tests](tests/standalone/specialization.test.dx) resolve generic default methods through the declaring namespace's import alias.
The [session tests](tests/check-session.mjs) distinguish equality, hashing and ordering requirements on map keys.
The [map tests](tests/map.test.dx) enumerate ordered keys with unordered values.
The [source tests](compiler/source.test.dx) verify that a cyclic import graph reads each file once.

The [session tests](tests/check-session.mjs) build and run a 10,000-link alias chain, follow a definition in the middle and check edits that introduce and repair a cycle.
They also verify that making a record opaque prevents construction through an unchanged alias in another namespace.
The [alias tests](tests/standalone/alias.test.dx) exercise nominal identity, recursive layouts and nested native references.

The [exception tests](tests/standalone/exception.test.dx) exercise rethrow identity, early exits, handler patterns and shared result inference.
[Binary checks](tests/signatures.mjs) inspect imported tag ordering and direct `throw_ref` emission.
The [SIMD tests](tests/standalone/simd.test.dx) combine masks, shifts, saturation and shuffling.
The [diagnostic tests](compiler/diagnostic.test.dx) check the first invalid extraction and replacement lane for each vector shape.

The [memory tests](tests/standalone/memory.test.dx) check truncation and extension at each packed i64 width on 32-bit and 64-bit memories.
The [emission checks](tests/signatures.mjs) compare signed and unsigned reads with independent integer conversions and inspect the selected instructions.
The [session tests](tests/check-session.mjs) trace missing ordering and equality implementations through generic calls and enum payloads.

The [reference tests](tests/standalone/reference.test.dx) cover identity, nullable generic records, narrowing, equality patterns and signed and unsigned i31 reads.
The [emission checks](tests/signatures.mjs) count null tests in both arm orders and check that a wildcard needs none.

The [inference suite](tests/standalone/inference.test.dx) executes complementary enum payloads, guarded matches, phantom record arguments and generic callbacks specialized by other branches or fields.
The [diagnostic suite](compiler/diagnostic.test.dx) checks callback ambiguity and invalid `select` operands after early returns.

The [block tests](tests/standalone/block.test.dx) exercise local bindings in deferred exits, same-named loops and eager evaluation of `select`.
The [session checks](tests/check-session.mjs) nest blocks with ambiguous exits in both orders to catch repeated checking of unrelated prefixes.

The [allocation tests](tests/standalone/allocation.test.dx) check single evaluation of lengths, byte offsets and copies from typed function segments into nullable slots.
The [array emission checks](tests/signatures.mjs) compare inferred and explicit type arguments for default allocation, initialization, mapping, search and folding.
[Segment diagnostics](compiler/diagnostic.test.dx) number arguments from the first written operand and still check later operands after an early exit.

The [pattern tests](tests/standalone/pattern.test.dx) exercise gaps, captured enum payloads and adjacent i64 intervals beyond binary64 precision.
The [emission checks](tests/signatures.mjs) verify branch tables at both i32 limits, preserve tail calls and compare inferred nested callbacks with annotated ones.
The [command checks](tests/command-exports.mjs) observe one subject evaluation per call while the selected arm returns two native results.

The [emission tests](tests/signatures.mjs) compare inferred constructors and callbacks with their fully specialized forms byte for byte.
They check the bits of a signaling NaN and negative zero before comparing annotated global initializers with the same literals.
The [diagnostic tests](compiler/diagnostic.test.dx) check that type annotations preserve constant restrictions and unreachable operands still receive their declared types.

The [namespace tests](tests/namespace.test.dx) exercise same-named declarations through aliases, recursive payloads, trait bounds and sequential shadowing.
The [export checks](tests/command-exports.mjs) combine local and imported globals with the same name in a Wasm initializer.
The [resident checker](tests/check-session.mjs) drops an alias suggestion when the dependency makes a function private or changes it to a global.

The [global initializer checks](tests/command-exports.mjs) compare wide arithmetic against an independent integer calculation and verify that data and element offsets use the initialized global.
A private function stored in a global and a table has the same identity through both paths.
The [operand checks](tests/signatures.mjs) reject a narrow import in a wide constant expression.

The [indirect call tests](tests/standalone/table.test.dx) pass nullable functions and caught exceptions through erased tables and exercise 100,000 tail calls with an exact i64 result.
The [host checks](tests/command-exports.mjs) compare zero-result and ordinary unit exports, observe function identity and check native result order.
The [diagnostic tests](compiler/diagnostic.test.dx) distinguish native result lists from ordinary result types and locate aliased call annotations.

The [propagation tests](tests/propagation.test.dx) exercise generic recovery with a new error type while [compiler checks](tests/propagation.mjs) reject changed success types and invalid raises in unused generic functions.
The [table tests](tests/standalone/table.test.dx) exercise overlapping copies, widening, dropped segments and growth.
The [host checks](tests/command-exports.mjs) verify forward exports, imported table identity and unchanged entries after failed copies.

The [Wasm reader tests](tests/standalone/wasm.test.dx) check reference-call offsets and signature indices along with active, passive and declarative element contents.
The [text tests](tests/text.test.dx) compose field operations and the [decimal tests](tests/decimal.test.dx) cover both signed integer widths.
The [compiler checks](tests/signatures.mjs) verify the source location and argument type reported for invalid calls.

The [data segment checks](tests/command-exports.mjs) compare builds with and without unused passive data and drop a segment through its declaring namespace.
The [integer checks](tests/integer-data.mjs) compare packed bytes with independently encoded words.
The [floating-point and vector checks](tests/data-runs.mjs) compare memory contents with Wasm stores for both float widths and all six lane shapes.
The [diagnostic tests](compiler/diagnostic.test.dx) reject invalid typed runs even in unused segments.

The [linear memory tests](tests/standalone/memory.test.dx) exercise mixed-width copies, overlapping ranges, stores, growth and early exits.
The [host checks](tests/signatures.mjs) inspect the largest static offsets and verify that effective addresses trap on overflow.
The [decimal tests](tests/decimal.test.dx) cover exact exponent cancellation, long fractional tails and underflow.

The [literal tests](tests/standalone/literal.test.dx) exercise defaults across namespace boundaries and the [reader tests](tests/reader.test.dx) check vector error spans.
The [table checks](tests/command-exports.mjs) distinguish a forward function reference from an imported global that holds a function from another instance.
The [memory checks](tests/signatures.mjs) compare encoded page limits against independently assembled Wasm declarations.

The [pattern tests](tests/standalone/pattern.test.dx) exercise nullable fields, guarded fallthrough, text alternatives and exact signed 64-bit comparisons.
The [diagnostic tests](compiler/diagnostic.test.dx) verify literal types, redundant products and missing-case witnesses next to both signed minima.

The [boolean match tests](tests/standalone/pattern.test.dx) check subject effects, guarded fallthrough and the selection of exactly one arm.
The [command checks](tests/known-branch.mjs) compare both orders of a boolean match with the equivalent conditional at the byte level.

The [Wasm reader tests](tests/standalone/wasm.test.dx) check section spans, debug names, typed imports and exports, continuation handlers and instruction operands against fixed byte sequences.
The [source loader tests](compiler/source.test.dx) check invalid and duplicate module names in both the entry file and an imported file.
The [host check](tests/module-name.mjs) reads the emitted binary to verify that only the entry file supplies its name.

The [pair tests](tests/standalone/pair.test.dx) cover stored values, generic bindings and early returns inside nested constructors.
The [host checks](tests/aggregate.mjs) verify that fresh pairs cross both exits without record allocations or field reads and that the public signature stays unchanged.

The [control tests](tests/standalone/control.test.dx) exercise nested loops, labeled transfers, generic calls and early exits across numeric widths.
The [host tests](tests/known-branch.mjs) verify evaluation order, traps and skipped imports in short-circuit expressions.
The [conversion checks](tests/scalar.mjs) exercise signed and unsigned boundaries and the [diagnostic tests](compiler/diagnostic.test.dx) reject incorrect operand types at each width.

The [result tests](tests/standalone/result.test.dx) combine contextual success types, generic error mappers, guarded matches and nested branches.
The [diagnostic tests](compiler/diagnostic.test.dx) reject unreachable evidence, incomplete matches and incompatible mapper signatures.
The [pipeline tests](compiler/pipeline.test.dx) inspect the instructions emitted for early returns in `do` and `let/*`.

The [session checks](tests/check-session.mjs) validate the callback signature of `list/zip-with` even when both lists are empty.
The [numeric checks](tests/signatures.mjs) exercise signed and unsigned widening, bit counts and comparison results at both integer widths.

The [pattern tests](tests/standalone/pattern.test.dx) check wildcard evaluation, opaque values and nested aliases across alternatives.
The [diagnostic tests](compiler/diagnostic.test.dx) cover 27 errors in pattern coverage, binding scope, nullable aliases and constructor visibility.

The [global tests](tests/standalone/global.test.dx) exercise immutable boolean copies, exact integers, signed zero and NaN payloads in Wasm.
The [host checks](tests/command-exports.mjs) distinguish a global from a function with the same name and copy both float widths between imported cells.
The [specialization tests](tests/standalone/specialization.test.dx) read private generic storage through an opaque record at two widths.

The [pipeline tests](compiler/pipeline.test.dx) check invalid dependency exports after cursor queries and compare output bytes when a dependency exports an unused helper.
The [position tests](compiler/position.test.dx) follow function names in `start`, `export` and `export/values`.
The [host tests](tests/command-exports.mjs) exercise imported startup code, opaque state and independent function labels in command and library builds.

The [import tests](tests/standalone/import.test.dx) run aliased operations, repeated imports, recursive arrays and early exits.
The [pipeline tests](compiler/pipeline.test.dx) inspect nested captures, direct and indirect tail calls and shared UTF-16 literal data.
The [diagnostic suite](compiler/diagnostic.test.dx) checks import failures, closure inference, array invariance, text operations, skipped operands and numeric widths.

The [diagnostic tests](compiler/diagnostic.test.dx) cover 31 generic enum, recursive function and trait errors with complete declarations.
The [pipeline tests](compiler/pipeline.test.dx) check that repeated uses share a specialization and that a public generic template adds no Wasm export.

The [diagnostic suite](compiler/diagnostic.test.dx) checks 37 cases for record identity, lexical scope, writes, sequences and enum coverage with their enclosing declarations.
The [program tests](compiler/program.test.dx) check unused generic implementations, method bounds and the distinction between continuation operands and handlers.
The [emission tests](tests/signatures.mjs) bind a generic continuation through an imported namespace and resume it after suspension.

The [program tests](compiler/program.test.dx) check imported alias arity, field binders, lambda annotations and Unicode columns.
The [editor checks](tests/editor.mjs) revisit constructor references when the defining module changes visibility.
The [callback tests](tests/standalone/callback.test.dx) exercise nested calls that infer an input from the innermost argument.

The [diagnostic suite](compiler/diagnostic.test.dx) checks exact columns and messages through the self-hosted pipeline.
The [checker session](tests/check-session.mjs) exercises cases that need the installed standard library as imports change.
Together with the [initializer tests](compiler/program.test.dx), these cover the first table of reference diagnostics.
Three historical rejections are valid boolean global declarations in dX.

The [release checks](tests/release.sh) recover a module with the installed launcher and rebuild it byte for byte.

Run `command-references` and `command-exports` to check reachability and exported adapters.
The latter runs the shared optimization cases through the resident dX compiler.

The [command runner](tests/commands.mjs) and [Wasm runner](tests/run-wasm.sh) build the self-hosted compiler from the checkout seed by default.
Both reuse the compiled command across runs and isolate each suite’s test artifacts in a private temporary directory.
Use `--list` without a seed to see the default groups.
Pass `--compiler FILE.wasm` to select a particular build.

The [integer proofs](verify/arithmetic.md) check the standalone compiler's Wasm directly.
The two-word proof also supports an optional optimized run with `wasm-opt`.
Both proofs replay signedness counterexamples against the original and altered instructions.

The [pipeline tests](compiler/pipeline.test.dx) decode emitted Wasm to check signature sharing, grouped locals, parameter indices, tail calls and conditional arms.
The [link checks](tests/link.mjs) exercise arithmetic operand order, host exceptions and boolean normalization in modules and commands.

The [pipeline checks](compiler/pipeline.test.dx) preserve export diagnostics across position queries and count displayed columns after non-BMP text.
The [command checks](tests/command-exports.mjs) locate invalid exports in plain modules and commands.
The [evaluator](tests/launcher.mjs) recovers from out-of-range literals and invalid calls in one session.
The [in-memory checks](tests/in-memory.mjs) instantiate empty modules and verify that comment-only input produces identical bytes.

The [reader checks](tests/reader-emission.mjs) replay the shared scanner and leaf fixtures through the generated reader.
They compare UTF-16 token spans for valid input, decoded leaf values, binary64 bits and the first diagnostic for malformed input.
The [dX tests](tests/reader.test.dx) distinguish unfinished strings from invalid escapes and check the sign of zero.

The [list constructor proof](verify/laws.md#list-constructor-laws) now runs in dX against the current source.
The [option laws](verify/laws.md#option-laws) cover seven operations, including result conversion and both outcomes of a filter predicate.
The [result laws](verify/laws.md#result-laws) check both constructors and eight operations with independent success and error types.
The [reducer](verify/variant-law.dx) treats a callback reply as an arbitrary value and assumes the call returns normally.
The standalone `list-law` command group type-checks each module and tests all three proofs against type-correct mutations.

The [resident project checks](tests/check-session.mjs) switch a dependency between two loaded providers by editing only a manifest.
They compare the resulting direct and inferred type errors with a fresh check and verify recovery after restoring the original binding.
The [dependency checks](tests/deps.mjs) share an opaque type across a diamond even when its defining library contains a namespace cycle.

[Library reports](compiler/library.test.dx) remain readable as dX data when the workspace moves and dependency declarations change order.
[Manifest](compiler/manifest.test.dx) and [lockfile](compiler/lock.test.dx) tests check relative HTTPS paths and prevent pinned providers from granting repository access or adding editable dependencies.

[Local accessor checks](tests/editor.mjs) change a record's visibility and mutability behind an alias and compare emitted bytes after recovery.
[Callback tests](compiler/position.test.dx) cover nested invocations and repeated callbacks alongside composition and returned closures.

[Call checks](compiler/program.test.dx) identify the missing bound even when the callback precedes the receiver or the receiver is a generic parameter.
[Resident checks](tests/check-session.mjs) compare fold and JSON diagnostics with fresh CLI checks, including the source location and nested requirements.
[Method queries](compiler/pipeline.test.dx) preserve the declaring trait through projected bounds and leave emitted bytes unchanged.

[Concrete substitutions](compiler/overlap-witness.test.dx) check overlap and one-way inference for records, arrays, closures, function references and continuations.
[Shared receiver tests](compiler/overlap.test.dx) compare nested constraints at depth 40 and reject cyclic substitutions in either declaration order.

[Receiver checks](compiler/program.test.dx) distinguish fixed, repeated, nested and independent parameters when checking inherited bounds.
[Editor checks](tests/editor.mjs) resolve each occurrence to its receiver binder and retain the imported namespace in specialized signatures.

[Overlap checks](compiler/overlap.test.dx) test both declaration orders and locate conflicts on the second receiver.
[Pipeline tests](compiler/pipeline.test.dx) compare command and module bytes before and after querying reachable callable methods and after adding unused marker implementations.
[Byte-array tests](tests/byte-array.test.dx) cover content equality after mutation and differences at the end of large buffers.

[Static call tests](compiler/program.test.dx) distinguish a wrong call form from an unsatisfied trait bound and locate the first value after the explicit type.
[Editor checks](tests/editor.mjs) change an imported factory into an instance method and back without editing the caller.

[View checks](compiler/pipeline.test.dx) validate associated type bindings before packing and preserve the original trait method signature.
[Editor checks](tests/editor.mjs) follow the imported pack declaration through a rename and execute both item specializations after the queries.

[Projection tests](tests/standalone/projection.test.dx) check fresh literals, callback results and evaluation order when another callback supplies the receiver.
[Editor checks](tests/editor.mjs) change the imported item type and compare diagnostics with a fresh check.

[Implementation checks](compiler/program.test.dx) reject private types nested inside public associated definitions.
[Editor checks](tests/editor.mjs) change an imported record from public to private to opaque and recheck the same projection.

[Method queries](compiler/position.test.dx) distinguish receiver and method parameters in static and instance signatures and preserve item ownership through a diamond.
[Editor checks](tests/editor.mjs) rename the imported method parameter, follow both definition links and compare emitted Wasm before and after the queries.

[Associated type checks](compiler/program.test.dx) cover written argument order, explicit holes and compound constraints that fail after a partial match.
[Position queries](compiler/position.test.dx) preserve the original receiver across chained equalities.
[Editor checks](tests/editor.mjs) change the result type that guides a callback while a private wrapper keeps its symbolic projection.

[Constructor queries](compiler/position.test.dx) cover nested record arguments, reordered enum aliases and case functions.
[Editor revisions](tests/editor.mjs) change one lambda exit and query the updated result and both enum owners by selector and offset.
[Array result diagnostics](compiler/body.test.dx) point to the conflicting element after an early return or in the later argument of a generic call.
An explicit result type can identify a conflict in the first element instead.

[Guarded matches](tests/lambda-inputs.test.dx) can shadow a sibling callback or its captured variable within an arm.
[Position queries](compiler/position.test.dx) distinguish these bindings and follow callback inputs through array, record and enum constructors, repeated aliases and 1,024 nested initializers.
[Diagnostic tests](compiler/body.test.dx) preserve match errors and reject unreachable values as evidence for callback inputs.

[Body checks](compiler/body.test.dx) cover delayed projections in positional fields, shorthand, updates and aliases.
[Editor revisions](tests/editor.mjs) alternate scalar fields with compatible and incompatible stored callbacks.
[Position queries](compiler/position.test.dx) cover partial function ascriptions and operator results in direct calls, `apply` and generic callback arguments.

The [editor checks](tests/editor.mjs) vary array copy types in unused generic bodies and verify that editing an imported sibling invalidates the local callback type.
[Session edits](tests/session-edits.mjs) check branch results through direct calls and `apply`, including early exits and shadowed bindings.
Array store, literal and repeat mismatches point to the offending argument at the local call.

[Local helper queries](compiler/position.test.dx) preserve shared types at array operations, field accessors and partially annotated constructors.
A repeated constructor argument links its payload slots while each call retains its own concrete signature.
[Session tests](tests/session-edits.mjs) cover repeated and reordered array stores, an invalid store and recovery to a single concrete call.

The [composition planner](compiler/composition.dx) uses an explicit stack for nested arguments and merges repeated callback types after checking their children.
The [depth suite](tests/depth.mjs) executes 4,000 nested applications and compares inferred and explicit lambda inputs across long chains of aliases and nested initializers.
[Position checks](compiler/position.test.dx) cover the deepest argument and distinguish captured parameters from delayed ones.
[Session edits](tests/session-edits.mjs) exercise a switch from a single use to multiple specializations, a bad argument and recovery.

Run `node tests/signatures.mjs --compiler FILE.wasm --emit` to exercise all emission cases in a single process.
Use `--items` for the subset covering declarations, inference, patterns and derived implementations.
The [focused groups](tests/emission-group.mjs) also cover the full set in parallel.
Both full runs compare emitted bytes and diagnostics with a rebuilt in-memory dX compiler.
The parallel runner shares one adapter file across workers and verifies the two subsequent generations in the core group.
Derived JSON checks verify the exact path of malformed nested values and record field order.
Floating-point checks compare the generated functions with direct Wasm instructions and explicit rounding boundaries.

The standalone compiler checks trait views, default and static methods, parent requirements, overlapping implementations and associated types.
The [trait view suite](tests/trait-views.test.dx) packs two receiver types together and distinguishes methods with identical signatures even when an implementation reverses their declaration order.
The [signature checks](tests/signatures.mjs) verify trait diagnostics against expected locations and messages.

Run `node tests/signatures.mjs --compiler FILE.wasm --exports` to check export boundaries.
The `native-emission` group exchanges callbacks with an independent Wasm module and checks each result slot and the number of calls.
The `host-emission`, `bindings-emission` and `continuations-emission` groups cover host interfaces, destructuring and stack switching.
Wasmtime 48 cannot execute a switch that replies with a typed function reference, so that case uses binary validation.

The `nominal-emission` group checks record and enum identity across modules with different reachable declarations.
It also checks inherited fields before mutation, recursive layouts and the distinction between rejected host arguments and runtime traps.

The `forms-emission` group checks [reader spans and values](tests/reader-emission.mjs) and exchanges forms with a [typed fixture](tests/fixtures/reader-form.dx).
The `source-emission` group passes loaders and symbol indexes across modules and checks the generated checker against the command on every compiler entry point.
It reads top-level declarations independently of imports and resolves each file’s function names in a single batch.
A missing private function, an extra graph entry or a signature that changes between entry points fails the check.
Run `node tests/signatures.mjs --compiler FILE.wasm --reader` for both groups and callbacks in one process.

The `callbacks-emission` group checks captures, mutation and short-circuiting.
An independent Wasm module builds and invokes closures with a boolean result.
The boundary rejects integer-returning functions even though both results use Wasm `i32`.

The [standalone emission groups](tests/emission-group.mjs) include `arrays-emission`, `text-emission` and `propagation-emission`.
The array checks read back independently allocated WasmGC arrays after successful and trapping operations.
The text checks distinguish equal contents from shared references and exercise formatting, UTF-16 ranges and invalid surrogate pairs.
Propagation checks cover both success and early return for options and results.

The standalone [command suite](tests/commands.mjs) checks SIMD and wide arithmetic with `simd-emission` and linear memory with `memory-emission`.
The [vector fixtures](tests/vector-emission.mjs) compare both halves of each vector operation with explicit Wasm instructions on the same engine.
The memory fixtures cover Memory64, shared memory, custom page sizes, vector lanes and unaligned access.
Use `tables-emission` and `globals-emission` to check indirect calls, exceptions and state changes across repeated calls.

Run `tests/commands.sh --compiler FILE.wasm scalar-emission` to check scalar arithmetic, operator aliases, bit patterns and numeric conversions.
The [host checks](tests/scalar.mjs) cover trapping and saturating conversions around integer limits and direct rounding from 64-bit integers to binary32.

Run `tests/commands.sh --compiler FILE.wasm signature-queries type-query` to check signatures, function bodies and editor queries.
The first group compares declared types with editor answers and the second checks inferred effects.
When labeled arguments conflict, dX checks them in written order and reports the first mismatch at its source location.

The [standalone launcher checks](tests/launcher.mjs) compare warm and cold diagnostics for missing transitive dependencies and invalid generic declarations.
Failed builds preserve the last successful output and restoring its inputs reuses the cached bytes.
Even a complete compiler reply cannot populate the cache if the process exits unsuccessfully.
Replacing the compiler during a build leaves that request on its original snapshot and invalidates the next cache lookup.
Run `node tests/launcher.mjs --compiler FILE.wasm --cache` for a focused check.

The launcher tests synchronize two cache misses after repairing an invalid transitive dependency.
Both outputs must match a fresh compilation.
With further compilation disabled, `build` and `run` must reuse the result while arguments and environment permissions change on each launch.

The behavior exercised by [command reachability](tests/command-reachability.mjs) now runs under the standalone `command-references` and `command-exports` groups.
The latter covers [large literals](tests/literal-array.mjs), [enum derivations](tests/derivation.mjs), [fresh field reads](tests/aggregate.mjs) and [deep bindings](tests/depth.mjs).
The compiler compares unused length calls, field reads and discarded iterator construction with commands that omit them.

[Trait and discard checks](tests/discard.mjs) compare stripped binaries with and without unused view specializations, host imports and collection dependencies.
The compiler checks argument effects, traps, captured array writes and constructor identity.
The shared byte comparisons check that discarded constructors and helper calls leave only observable operands.

[Aggregate checks](tests/aggregate.mjs) cover nested destructuring, field evaluation order, reference identity and traps in discarded results.
They also check early exits and tail calls through a sequence containing an indirect call.
The [host procedure regression](tests/fixtures/aggregate-sequence.dx) checks that a named imported procedure can be called through an erased table.

[Command result checks](tests/command-result.mjs) verify boolean normalization, import compaction and traps from calls whose results are discarded.
They compare inferred signatures with explicit annotations for direct calls, generic closures and partially annotated types.
[Closure checks](tests/closure.mjs) exercise capture order, local returns, escaping function references and deep tail recursion.
Both suites compare the bytes of inlined closures with equivalent direct calls.

[Propagation checks](tests/known-branch.mjs) exercise the resident command compiler.
They compare `try/option` with an explicit match and `try/result` with a capturing error mapper against a separate mapping call.
Both alternatives run success and failure paths before the tests compare command sizes.

[Conditional checking](compiler/body.dx) and [Wasm emission](compiler/emit.dx) use explicit work lists for nested `if` arms and conditions.
The [command tests](tests/command-exports.mjs) exercise 2,048 levels in each position with both flag values.
They check host calls, eager `select` evaluation and branch hints.
The [diagnostic tests](compiler/body.test.dx) check that an invalid condition is reported before either malformed arm.

[Discarded conditionals](tests/discard.mjs) omit the branch when neither arm can affect execution.
The compiler still evaluates effects and possible traps in the condition.
When a branch must remain, it keeps its hint and evaluates only the selected arm without producing an unused result.
The [local demand analysis](compiler/demand.dx) and [Wasm emitter](compiler/emit.dx) share the same test for skippable expressions.

[Local receivers](tests/standalone/callback.test.dx) can infer an earlier callback reference from a later typed parameter in a direct call or `apply`.
Aliases keep the same closure and [definition queries](compiler/position.test.dx) follow the receiver visible at each use.
If an earlier argument requires a number, the diagnostic identifies that argument with the resolved callback type.

[Named calls](tests/lambda-inputs.test.dx) check supplied arguments in written order and keep their destination slots for emission.
A generic call can infer an input through a [callback expression](.claude/skills/dx/references/types/generic.md#passing-a-local-callback) while the callback body determines the result.
[Diagnostic tests](compiler/body.test.dx) cover both label orders and the case where the same callback also appears in a scalar slot.

[Partially annotated callback aliases](.claude/skills/dx/references/types/partial.md) can obtain an input type from a later call.
The original binding and its aliases share the stored closure even when the first call used a direct projection.
Wrong arity points to the alias name and conflicting type arguments point to the incompatible annotation.

[Local callback queries](compiler/position.test.dx) retain the source binding even when a projection eliminates the runtime closure.
Each alias keeps its written definition and its initializer reports the inferred signature.
[Rename previews](compiler/rename.test.dx) follow the original local references and reject capture even when two calls share a specialization.

A call to a lambda with a fully annotated parameter now reports a type conflict on the supplied argument.
Direct calls and `apply` preserve the declared type as the expected type.
The clean bootstrap compares inferred and explicit lambda inputs in editor queries, module builds and command builds.

The [frontend suite](tests/frontend.mjs) checks reader diagnostics and symbol lookup across independently emitted modules during clean bootstrap.
It checks all six reader errors, scalar columns at UTF-16 offsets, declaration locations, visibility and invalid names.
The [reader tests](tests/reader.test.dx) also cover synthetic collection heads, escaped strings and numeric spellings.

The [propagation suite](tests/propagation.mjs) runs with the rebuilt command and in-memory compiler during clean bootstrap.
It checks inferred signatures, emitted bytes, execution, failure identity and four diagnostic locations.
An explicit early return and a `raise` must emit identical modules and evaluate the host callback only on failure.

The checker lowers `raise` to an early return of `Err` after validating its payload against the enclosing result type.
This lets a returned closure delegate its invocation effects while setup still runs at the raise site.
The [raised error model](verify/error-handling.md#raised-and-forwarded-errors) exercises both a final match and a match that can skip a later binding.

A forwarding lambda in an inline `Err` operand of `try/result` can now pass its invocation row to the caller.
A mapper that calls the lambda still needs the permission during propagation.
The [forwarded error model](verify/error-handling.md#raised-and-forwarded-errors) checks both paths with mappers that retain, replace or choose the returned callback.

A local closure passed as `try/option`’s error fallback can delegate its invocation effects through immutable aliases.
The [saved fallback model](verify/error-handling.md#saved-and-optional-fallbacks) checks that invoking the alias before unwrapping still requires permission during construction.
A nested lambda has its own return destination.

An inline forwarding lambda in `try/option :error` now contributes its invocation row to the returned error callback.
Calls that construct the fallback still contribute to the enclosing function.
The [effect model](verify/error-handling.md#saved-and-optional-fallbacks) checks both option cases and counts setup separately from invocation.

A factory returning a callback inside `Err` can defer the callback’s host permissions until invocation.
The inferred error row includes failures propagated through `try/result`, saved error mappers and the fallback in `try/option :error`.
The [effect models](verify/error-handling.md) compare the rows with Wasm execution for both result cases.

[Result inputs](.claude/skills/dx/references/language/result-arguments.md) can delegate a callback row through `Err` when the success payload is data.
The [effect models](verify/result-rows.md#calls-and-dependencies-by-case) check both cases with named and positional permissions, native callbacks, shared rows and returned closures.
The checker accounts for host calls made while constructing the argument even when the receiving helper skips the callback.

[Callback fields and array elements](tests/callback-recovery.mjs) now retain records referenced only through a stored function signature.
The tests call selected and complete providers from an independent client, check 128 successive record boundaries and reject imports that require unavailable package identity.

[Typed function globals](tests/callback-recovery.mjs) preserve record arguments across module boundaries.
The tests link original and rebuilt clients against selected and complete providers, replace a named or null callback and reject incompatible record layouts.

[Continuation globals](tests/continuation-recovery.mjs) retain record parameters across imports, exports and typed null initializers.
The linking tests pair each original and rebuilt provider with both clients.
The standalone reader also preserves an array result when a continuation moves from a mutable global into a table before resumption.

[Recursive record callbacks](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can receive and return a typed continuation.
The [continuation tests](tests/continuation-recovery.mjs) resume values through required and nullable signatures across two rebuilds.
A separate test passes a record to the resumed function and checks that selecting only the enclosing record keeps the parameter type visible.

[Checked return summaries](pkg/analysis/README.md#linking-nested-results-to-parameters) and argument tracing now share the selection of result expressions in local bindings, conditionals, sequences and matches.
The [summary tests](pkg/analysis/call.test.dx) require every arm to return the same parameter and reject shadowing or early exits in guards and discarded expressions.

[Conditional return summaries](pkg/analysis/README.md#linking-nested-results-to-parameters) follow both arms to the same parameter through checked immutable aliases.
Each shared initializer is expanded once per summary.
The [flow tests](pkg/flow-lint.test.dx) exercise both rules on repeated calls with reordered arguments and leave different parameters or constants unknown.

[Recursive record callbacks](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can receive and return earlier standalone typed function references.
The [linking tests](tests/callback-recovery.mjs) preserve function identity and reject differences in inner parameter width or nullability.
The callback field counts as level one and shares its 4,096 expansion units across nested signatures.

[Recursive record callbacks](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) can reference earlier records and arrays including members of recursive aggregate groups.
The [linking tests](tests/gc-recovery.mjs) check equivalent groups at different indices, dependencies visible only through callback signatures and a layout mismatch in an earlier record.

[Recursive callback recovery](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) now finds the record in any parameter or result, including the sole result of a zero-argument factory.
The [cross-module tests](tests/gc-recovery.mjs) exercise selected exports and repeated rebuilds while rejecting lookalike signatures outside the group.

[Recursive record callbacks](.claude/skills/dx/references/wasm-reader/recursive-callbacks.md#records-with-recursive-callbacks) now accept external references, other supported abstract references and additional arguments of the record type.
The reader preserves zero and multiple results and distinguishes groups by every slot.
The [linking tests](tests/gc-recovery.mjs) exchange host objects and records between original and rebuilt modules.

[Wasm recovery](.claude/skills/dx/references/wasm-reader.md) accepts reference parameters on conditionals, blocks and loops.
Each arm starts with the declared input types even when the stack holds narrower operands.
The [runtime checks](tests/wasm-sections.mjs) compare host call order, reference identity, loop backedges and implicit else results.

A [returned lambda](.claude/skills/dx/references/language/returned-callbacks.md) can now match its own enum parameter with different callback payloads at each invocation.
The [enumParameters model](verify/returned-callbacks.md#captured-results-and-enum-parameters) checks shadowed names, discarded closures and repeated calls with different tags.

A [returned closure](.claude/skills/dx/references/language/returned-callbacks.md) can now match a captured user-defined enum and defer calls through the selected payload.
The [capturedEnums model](verify/returned-callbacks.md#captured-results-and-enum-parameters) checks distinct callback slots with identical types in concrete and generic enums.

A [returned closure](.claude/skills/dx/references/language/returned-callbacks.md) can match a captured result or optional callback without charging its invocation to construction.
The [capturedResults model](verify/returned-callbacks.md#captured-results-and-enum-parameters) compares closure and native payloads across repeated invocations.

[Named result parameters](.claude/skills/dx/references/language/shared-rows.md#sharing-a-host-row-with-a-result-parameter) can share a row with a direct callback in an immediate or returned bound.
The [namedResultRows model](verify/result-rows.md#paired-and-named-result-rows) compares each shared row with its individual permissions.

[Helper effects](.claude/skills/dx/references/language/result-arguments.md) can now depend on the success callback in a standard result.
The [resultHelperRows model](verify/helper-rows.md#direct-optional-and-result-helpers) compares named helpers with inline lambdas and checks host calls during argument setup separately from invocation.

[Return summaries](pkg/analysis/README.md#linking-nested-results-to-parameters) now follow checked immutable aliases in the entry file with `dx calls --bindings`.
A shadowing local resolves to its own initializer and the resulting parameter slot applies separately at each invocation.
An early return in an initializer prevents the summary even when the binding itself goes unused.
This includes `raise`, `try/option` and `try/result`, including propagation in a pipeline.
A nested lambda has its own return destination.
A protected expression and each handler can forward a result.
A direct `throw`, `rethrow` or `trap` contributes no result.
A summary requires at least one completing path and the same parameter on every completing path.

The [flow diagnostic reader](pkg/analysis/README.md#reading-flow-diagnostics) checks source revisions and reconstructs ordered paths from `check-flow --sexp`.
Warnings, incomplete alternatives and budget exhaustion remain distinguishable in the same report.

The [flow rules](pkg/analysis/README.md#checking-typed-annotations) share a call index and validate each referenced declaration once.
The [command](pkg/check-flow.dx) checks both unit mismatches and repeated encoding with separate visit budgets.
A matching decoder stops the encoding trace while a different codec leaves it incomplete.
The [snapshot benchmark](bench/README.md#flow-rules) compares both rules together with two independent runs.

`dx calls` now resolves chains of immutable aliases to a named function or native reference by binder identity.
A parameter or a conditional choice remains indirect even if it shadows a known alias.

Written helper rows now support [native callbacks](.claude/skills/dx/references/language/shared-rows.md#native-callbacks-in-helper-rows) directly or in consecutive standard options.
Written and inferred rows check each native result slot and type queries render zero slots as `[]`.
The [directHelperRows and optionalHelperRows models](verify/helper-rows.md#direct-optional-and-result-helpers) compare closures with native references returning zero, one or two values.

Written helper rows now accept [closures in consecutive standard options](.claude/skills/dx/references/language/forwarding.md#passing-a-callback-through-an-option).
A shared name can bind direct and wrapped inputs together.
The [optionalHelperRows model](verify/helper-rows.md#direct-optional-and-result-helpers) checks named and inline helpers over present, absent and conditional callbacks.
Inline matches resolve payloads in the scope of each invocation.

The checker now recognizes an unread callback supplied through an optional argument or an explicit standard `Some`.
The [unusedOptions model](verify/callback-inputs.md#unused-options-and-data) checks named functions, inline lambdas and saved closures with both present and absent values.
Constructing an argument can still require host access even when its callback never runs.

Direct calls to helpers over immutable records and enums no longer charge the caller for the body of a provably unused lambda.
The [unusedData model](verify/callback-inputs.md#unused-options-and-data) compares imported functions, local aliases, inline helpers and choices between lambdas.
Every target must leave the callback unread and the caller still accounts for argument setup.

Written helper contracts can now describe transformations of immutable records and enums.
The [aggregateRows model](verify/helper-rows.md#aggregates-and-array-transforms) compares imported helpers and inline lambdas over a record and an enum containing that record.
Written and inferred rows share the same checks for visibility, specialization and recursion.

Optional transforms now share their host row with a helper returning the transformed record or enum.
The [eventRows model](verify/helper-rows.md#event-callbacks-and-enum-errors) checks concrete and generic transforms through closures and native references.
For a helper that directly matches an omitted callback or explicit `None`, the checker can follow a callable field returned by the fallback.
It still checks the effects of the helper body separately.

Optional callback inputs and result errors can contain nested records, enums and arrays.
The [type query tests](compiler/position.test.dx) cover mutual recursion, repeated specializations and the traversal limit.
The [effect models](verify/helper-rows.md#event-callbacks-and-enum-errors) execute nested events and conversions to records containing enum errors.

An optional callback can now accept an immutable record of supported built-in values.
The same check permits such an error record when inferring the callback row of a successful result.
The [effect models](verify/helper-rows.md#event-callbacks-and-enum-errors) compare record and enum events and check error conversion through `try/result`.

Typed arrays qualify for callback rows when their elements recursively resolve to supported built-in values.
The [arrayRows model](verify/helper-rows.md#aggregates-and-array-transforms) checks mutation of the original array, immutable results and nested arrays through an imported alias.

The checker accepts `v128/T` and `i31/T` in [callback rows](.claude/skills/dx/references/language/shared-rows.md#values-in-callback-rows).
The [numericRows model](verify/helper-rows.md#numeric-and-packed-transforms) checks imported transforms at signed wraparound boundaries with scalar Wasm entry points.

Host effect rows now accept text and mutable or immutable packed arrays at both element widths.
The [packedRows model](verify/helper-rows.md#numeric-and-packed-transforms) checks imported generic helpers, type queries and host calls with and without a forwarding contract.

Named dX helpers can now ignore callback arguments under the same rules as local lambdas.
The [namedInputs model](verify/callback-inputs.md#named-inputs-captures-and-ignored-arguments) checks reordered arguments, aliases and choices of named and local targets.

A directly called local helper can ignore a callback without charging the caller for the callback body.
The [ignoredInputs model](verify/callback-inputs.md#named-inputs-captures-and-ignored-arguments) compares two callback slots, argument setup and both outcomes of a helper choice.

Direct calls through local helper choices now use the actual callback at each invocation.
The [directChoices model](verify/callback-inputs.md#direct-calls-and-helper-choices) checks both branches and both call orders when the same helper also reaches a checked receiver.

The self-hosted checker accepts local helper choices passed to parameters with [polymorphic host rows](#row-polymorphic-host-effects).
The [helperChoices model](verify/callback-inputs.md#direct-calls-and-helper-choices) checks both inputs of 72 programs against actual host calls.

The self-hosted compiler checks and emits [predicted indirect call targets](.claude/skills/dx/references/wasm-interop/hints.md#predicted-call-targets).
It assigns weights after reachability and import ordering, so metadata alone never keeps a function alive.
Recovery preserves weights alongside frequencies on table calls and typed reference calls.

The self-hosted compiler accepts [conditional frequencies](.claude/skills/dx/references/wasm-interop/hints.md#conditional-frequency) independently of branch direction.
Both hints follow the final opcode through local insertion and disappear together when a literal condition folds.
Expression recovery, declaration recovery and value flow analysis recognize the annotated forms.

The self-hosted compiler emits and recovers [loop frequencies](.claude/skills/dx/references/wasm-interop/hints.md#loop-frequency) on `while`.
Nested loops retain separate hints and transfers still resolve to the intended label.
A hint on the block type following the opcode is ignored.

The self-hosted compiler emits and recovers [call frequency hints](.claude/skills/dx/references/wasm-interop/hints.md#call-frequency) for `call` and `return_call`.
The same annotation covers `call_ref`, `return_call_ref`, `call_indirect` and `return_call_indirect`.
It follows the invocation when recovery resolves a known callback to a direct call.
The compiler computes offsets after emitting locals, argument spills and final indices.
The checker preserves partial generic results through the annotation.

The self-hosted compiler supports [function priorities](.claude/skills/dx/references/wasm-interop/hints.md#function-priorities) on `fn` and `fn/private`.
Recovery preserves both priority words and recomputes function indices after selection.
Unreachable functions contribute no priority metadata.

[Reference conversions](.claude/skills/dx/references/wasm-reader/casts.md) around new records and arrays now survive recovery of globals, table defaults and segment entries.
The reader distinguishes conversions inside a field from those wrapping the completed object.
Tests check repeated host reads, cross-instance identity and invalid conversion directions.

The self-hosted compiler and reader support [record and array allocation in tables](.claude/skills/dx/references/wasm-interop/reference-tables.md#allocating-table-entries).
Each instance shares its default object across the initial slots.
Active and passive segments allocate each constructor separately.
The checker enforces global visibility inside nested constructors and rejects recursive reads of tables and segments.

[Array global initializers](.claude/skills/dx/references/wasm-interop/globals.md) support literals, repetition and default values.
The reader preserves packed and immutable storage, empty arrays and shared references.
Recovery follows callbacks in aggregate initializers and retains each reachable function and global once, including cycles.

A [record global initializer](.claude/skills/dx/references/wasm-interop/globals.md) can allocate a fresh object with constant fields.
The self-hosted compiler places named fields in declaration order without local variables.
Recovery preserves aliases, nested records and per-instance allocation for `struct.new` and `struct.new_default`.

The self-hosted compiler and reader support [concrete record and array globals](.claude/skills/dx/references/wasm-reader/tables.md).
Immutable imports can supply global initializers and table defaults.
An immutable record or array global can declare `(:wasm/exact T)` or `(Nullable (:wasm/exact T))` as its value type.
The checker preserves that type on a read and rejects an ordinary reference as an exact initializer.
Storage inside the referenced object can remain mutable.
Widening a concrete reference to `structref` or `arrayref` preserves nullability and requires no runtime cast.

The self-hosted compiler and reader support [concrete record and array tables](.claude/skills/dx/references/wasm-interop/reference-tables.md#concrete-record-and-array-tables).
A copied entry aliases the original object and retains its field or element mutability.
The checker rejects transfers between distinct dX record types even when their fields match.

The self-hosted compiler and reader support [typed continuation tables](.claude/skills/dx/references/wasm-interop/continuations.md#typed-continuation-tables).
A read retains the resumption signature and copied entries share the same one-shot state.
Transfers into erased continuation tables preserve the value and hide its signature.

The self-hosted compiler and reader support [erased continuation references](.claude/skills/dx/references/types/nullable.md#erased-continuation-references) in signatures, tables and globals.
A typed continuation widens to `contref/T` without being consumed.
The erased value cannot be resumed or cast back to its original signature.

The self-hosted compiler and reader preserve [null-only continuations](.claude/skills/dx/references/types/nullable.md#null-only-continuation-references) as `(Nullable nocont/T)`.
Stack-switching tests check that typed widening preserves null and that binding or resuming null traps.

The self-hosted compiler and reader preserve [null-only exception references](.claude/skills/dx/references/types/nullable.md#null-only-exception-references) as `(Nullable noexn/T)`.
Exception casts stay within the exception heap and throwing a null reference traps.

The self-hosted compiler and reader preserve [null-only function references](.claude/skills/dx/references/types/nullable.md#null-only-function-references) as `(Nullable nofunc/T)`.
Choosing between a native function and its null-only counterpart preserves the callback signature.
The same nullable inference applies to internal values and host handles in their respective hierarchies.

The self-hosted compiler and reader support [null-only external references](.claude/skills/dx/references/types/nullable.md#null-only-external-references).
Wasm `nullexternref` round trips through `(Nullable noextern/T)` and accepts only null at the host boundary.

The self-hosted compiler and reader support [null-only internal references](.claude/skills/dx/references/types/nullable.md#null-only-internal-references).
Wasm `nullref` round trips through `(Nullable none/T)` and the uninhabited non-null form uses `none/T`.
Coverage checking treats an unguarded null arm as exhaustive on the nullable form.

The [UTF-16 library](.claude/skills/dx/references/standard-library/packed.md#utf-16-code-units) validates packed code units before copying a buffer to text or text to a mutable buffer.
It reports unpaired surrogates in original slot coordinates.
The [byte stream decoder](.claude/skills/dx/references/standard-library/packed.md#utf-16-bytes-and-streams) accepts either byte order and reports absolute byte offsets across chunk boundaries.

The [16-bit array library](.claude/skills/dx/references/standard-library/packed.md#packed-16-bit-arrays) supports checked reads, independent clones and checked slices in slot units.
One import alias covers the type, built-in operations and library functions.

When checked patterns view the same erased reference as text and a mutable 16-bit buffer, coverage compares the literal’s UTF-16 units against slot patterns.
A failed guard can change the contents seen by a later arm.

Packed patterns read unsigned bytes and 16-bit slots from mutable and immutable arrays.
The checker uses the slot width for coverage and missing cases.
Immutable packed slots retain their values across failed guards.

[Checked patterns](.claude/skills/dx/references/types/nullable.md#general-internal-references) now narrow `any/T` and `(Nullable any/T)` to equality references, heap classes and concrete types.
Matching all equality classes still leaves a fallback for other host values.
Reachability accounts for the common Wasm layout of text and mutable 16-bit buffers.

The self-hosted compiler and reader implement [explicit host reference conversions](.claude/skills/dx/references/wasm-interop/references.md#converting-host-references).
The source type determines result nullability.
Functions, global initializers, table defaults and element segments can cross the boundary.

The self-hosted compiler and reader support [general internal references](.claude/skills/dx/references/types/nullable.md#general-internal-references).
`any/of-ref` widens equality references without changing identity or nullability.
A value of type `any/T` requires narrowing before comparison.
The [CLI tests](tests/cli-recovery.mjs) exchange both host objects and WasmGC values across independently compiled modules.

The compiler and reader support [immutable packed arrays](.claude/skills/dx/references/standard-library/packed.md#immutable-packed-arrays) at both widths.
Copies can read immutable storage and require a writable destination with matching slot width.
The reader checks those conditions even for empty copies.

The self-hosted compiler and Wasm reader support [mutable 16-bit arrays](.claude/skills/dx/references/standard-library/packed.md#packed-16-bit-arrays).
The checker distinguishes `u16-array/T` from `text/T` while both use the same WasmGC heap type.
The [recovery tests](tests/cli-recovery.mjs) exchange arrays between original and rebuilt modules in both directions.

The self-hosted compiler now builds and recovers immutable arrays with unpacked elements.
Mutable and immutable arrays can coexist in one recursive group and the reader rejects instructions that would write to immutable slots.

The numeric recovery audit found executable fixtures for scalar, SIMD and atomic instruction families.
Floating-point literal tests compare result bits and wide arithmetic runs separately in Wasmtime.
The CLI exercises layout-sensitive round trips in addition to the focused reader tests.

A lambda can select a returned callback by matching its enum argument, including through local aliases and record destructuring.
The checker distinguishes payload slots from other parameters and joins the possible returned targets for a branch-dependent input.
Guards and refutable payload patterns keep the conservative result.

Lambdas can return whole record and enum arguments, wrap them or select fields along an immutable record path.
Each call supplies its own values, even when two slots have the same type or a saved lambda is reused.
A mutable intermediate field keeps the call unresolved.

The checker follows callbacks through nested records and enum payloads constructed inside a lambda.
Each transformation visits shared children once and distinguishes separate values of the same type.
A recursive edge can remain unresolved while an immutable sibling retains its target.

The checker uses one representation for callbacks in immutable record fields and enum payloads returned by lambdas.
Field identity survives reordered initializers and separate calls to a generic helper.
A mutable field cannot hide the target of its immutable sibling.

Lambdas passed to generic helpers can return callbacks inside enum cases.
The checker follows a forwarded or replacement callback through `result/or-else` and `result/and-then` and distinguishes multiple slots in a user-defined enum.

Saved callback mappers and their aliases now retain the inline form’s effects with both `result/map-error` and `try/result`.
The checker accounts for escaping reads before deferring a lambda and distinguishes different inputs to the same mapper.

The checker follows a callback through a generic helper such as `result/map-error` when the helper calls its inline mapper directly.
The library and `try/result` forms share executable cases for the same inferred rows, decisions, host calls and return values.

An inline error mapper now gets its own argument binding and can capture callbacks from the enclosing function.
The checker distinguishes calls during conversion from subsequent invocation of a callback selected by the mapper.

The checker follows the error argument into a named mapper or its local alias.
It distinguishes calls made by the mapper from calls through its returned value.
Known host imports remain visible alongside unresolved alternatives.

Factory summaries now merge unchanged errors from multiple `try/result` sites with the final result.
Matching an error can recover a callback even when the operand and factory have different success types.
An unknown alternative still requires an indirect call check.

A generic callback factory can infer separate construction and invocation rows once a call fixes its error type.
The checker shares the original declaration and caches its effect analysis by ordered type arguments.
An unresolved error or a callback-bearing specialization retains the conservative check even when a scalar call came first.

A concrete enum error with scalar arguments and scalar payloads permits a separate callback row on `Ok`.
The checker resolves every case in the declaring namespace and falls back to conservative checking for recursive, hidden or callback-bearing payloads.
A mapper can translate between two eligible error enums without losing the success callback.

Optional native references now contribute inferred host rows for required options, optional arguments and defaults of `None`.
A known absent argument supplies an empty row during substitution while an unknown callback still requires the concrete check.
The checker also specializes required native references with scalar signatures.

The checker preserves callback targets when `try/result` or `try/option` unwraps a callback before returning it again.
It keeps mapper and fallback effects at the propagation site.
Calling the unwrapped callback before returning it charges both construction and invocation.
Type queries also show call rows for required native references alongside closure inputs.

The checker infers an invocation row on the success payload of a standard result with a scalar error.
It preserves setup on the error branch and uses the enum summary to recover callback targets after a match.
Imported factories specialize independently at each call and an unknown success payload prevents a partial row.

The checker follows locally saved choices of forwarding closures through aliases.
It keeps setup in the factory and combines invocation rows across branches, including choices between previously saved closures.
An unused alias no longer counts as an escape.
The same separation applies when the whole option containing a callback is saved before return.

A saved closure can follow setup in a `do` or a nested binding initializer.
The checker charges setup to construction and keeps the forwarding closure’s calls on the result.
An early return in setup can bypass the binding and the remaining steps.

The checker follows a locally saved forwarding closure into a direct or optional result through immutable aliases.
Calling an alias before returning the closure charges construction as well.
Passing an alias to another consumer or storing it in a mutable field keeps the conservative construction check.

The checker infers invocation rows for a closure or native reference returned inside consecutive standard options.
The type query puts the row on the payload and preserves the option around it.
The same callback slot can pass through an optional parameter and an optional result.

Returned scalar closures now follow local bindings and aliases through shadowing and choices.
An unused callback alias adds no call, while an initializer such as `(read)` contributes its effect even when its result is unused.
A dynamically selected array element stays unresolved at invocation.

A returned closure can invoke several captured callbacks in a sequence, a scalar expression or the branches of an `if`.
The invocation row includes every possible call while the construction row retains setup outside the lambda.
The checker also follows sequences of scalar-returning calls forwarding the same higher-order parameters in order.

A `match` in a binding initializer or an intermediate `do` step can return a callback from one arm and continue from several others.
The effect checker joins the continuing values before inspecting the suffix once.
Subject and guard calls contribute to construction and each arm retains its own payload bindings.

An `if` in a `let` or `let/*` initializer can return a callback from either branch.
Only the continuing arm supplies the binding and executes subsequent setup.
A return inside a nested lambda belongs to that lambda and does not interrupt the enclosing factory.

The effect checker follows a conditional return in a `do` sequence through the remaining steps of its continuing arm.
It combines the possible callback targets even when both final arms return explicitly.
An unknown exit prevents inference of a complete result row.

A factory can choose between forwarding lambdas with `if`, `match` or `select`.
Its result row combines the possible invocation effects.
The checker retains effects of conditions, guards and setup even when the result is discarded.

The self-hosted checker infers an empty construction row for `(fn defer [(f (-> i32/T))] (-> i32/T) (lambda [] (f)))`.
It places the callback row on the result and checks invocation at the use site.
A final forwarding lambda can follow bindings and eager setup without losing their effects.
The [resultRows model](verify/returned-callbacks.md#result-rows-and-identity-functions) compares inferred and declared bounds with executed host calls.

The [float recovery checks](tests/recovery-fixtures.mjs) compare original Wasm, recovered modules and direct dX conversions with bit patterns computed using integer arithmetic.
The cases cover both tie directions, adjacent integers and carries across powers of two for signed and unsigned i64 inputs.
[Binary32 tests](tests/f32.test.dx) include a value that would round differently through binary64.

The [arithmetic checks](tests/arithmetic-map.mjs) compare all 16 trapping and saturating float-to-integer operations with independent Wasm instructions.
They check the [optional conversions](tests/truncation.test.dx) against the same inputs including NaN, infinities and adjacent representable values at range boundaries.
The integer namespaces now combine source functions and built-in operators under a single import alias.

The [block exit tests](tests/command-exports.mjs) exercise 100,000 calls through labeled blocks with scalar and mixed-width results.
The tests check the following paths after independent Wasm validation.

| dX expression in a final block | Expected Wasm behavior |
|---|---|
| `(leave :done (scalar n))` inside an operand | A direct `return_call` bypasses the abandoned operand. |
| A final direct call in an `export/values` body | A `return_call` forwards the i32 and i64 results. |
| `(leave :done (table/call-values slots 0 [i32/T] Reply n))` | A `return_call_indirect` forwards both results. |
| `(leave :done (apply (ref/values target) n))` | A `return_call_ref` forwards both results. |

Calls inside a protected expression retain the handler.
A call supplying a block with work left after it returns normally.
[Branch recovery tests](tests/cli-recovery.mjs) also exercise conditional branches and table dispatch with mixed-width values.

The [unit checker](pkg/README.md#checking-unit-annotations) traces results through guarded and unguarded `match` and `if/let` branches.
The [tests](pkg/flow-lint.test.dx) distinguish calls in guards and scrutinees from producers and check nested arm spans, pattern shadowing and the exact traversal budget.

The resident checker now serves binding and call snapshots from the same validated graph as cursor queries.
[Session tests](tests/check-session.mjs) compare answers with fresh processes across edits, broken dependencies and recovery.
Changing just a declaration comment refreshes the imported revision even when the file length stays the same.
The [query benchmark](bench/README.md#analysis-snapshots) measures unchanged requests separately from startup.

The [analysis library](pkg/analysis) follows possible values through both conditional arms, sequence tails and local binding bodies.
It keeps a shortest explanation for each producer and receiving slot.
The [unit checker](pkg/README.md#checking-unit-annotations) reports unknown alternatives and budget exhaustion independently while retaining known mismatches.

`dx calls --bindings FILE` captures calls and resolved local reads in one check.
The [unit checker](pkg/README.md#checking-unit-annotations) follows simple immutable initializers through shadowing and closure captures.
Each warning gives the read ranges in producer-to-consumer order.
Projections, mutable field loads and arithmetic remain unknown.

The [analysis library](pkg/analysis) verifies all referenced source revisions and joins nested call results to parameter slots.
The [unit checker](pkg/README.md#checking-unit-annotations) uses leading documentation to compare result and parameter labels.
It reports unknown inputs separately and leaves the language’s type rules unchanged.

[`dx calls FILE`](.claude/skills/dx/references/commands/analysis.md#call-snapshots) reports checked calls, declaration identities and result spans in the entry file.
Supplied arguments retain source order and carry their formal slots.
Omitted slots have no caller span.
The binding query stays independent of call extraction.

The [analysis package](pkg/analysis) validates binding snapshots and reports unread names in source order.
Closure captures count as reads.
An unused name never justifies an automatic deletion of its initializer.

`dx bindings FILE` exposes explicit local declarations and resolved reads on demand before optimization.
The report includes the entry file revision and half-open UTF-16 spans.
Ordinary builds skip the snapshot entirely.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) previews nested arrays, pairs, options and results with a shared budget of 16 slots.
The reply reports truncation throughout the tree and includes a length for outer arrays, vectors, ordered bags, hash maps, hash sets, ordered trees, range sets and range maps.
Bag and tree lengths count occurrences including duplicates.
The [launcher tests](tests/launcher.mjs) check the accessor budget on deep types and trap on extra reads at either level of a nested array.

[`std/broadcast`](.claude/skills/dx/references/standard-library/channels.md#broadcasting-events) publishes to independent bounded queues in one pure transition.
A full queue rejects the event for all subscribers so a retry cannot duplicate a partial delivery.
The [model tests](tests/broadcast.test.dx) compare reader histories against independent cursors on an append-only log.

[`selector/path`](.claude/skills/dx/references/commands/selectors.md) and `(path N)` return written forms from the root through the innermost form covering offset N.
Use [`dx select --spans`](.claude/skills/dx/references/commands/select.md) to stream compact S-expressions without repeating nested source text.
The [selector tests](tests/select.mjs) compare multiple paths in one JSON-RPC request with individual lookups.

[`selector/maybe-at`](.claude/skills/dx/references/commands/selectors.md) and the [`(at N)` selector](.claude/skills/dx/references/commands/select.md) find the innermost written form at a zero-based UTF-16 offset.
They reuse the closing order of the reader and the document’s parent links.
Point queries compose with structural filters, enclosing queries and patch previews.
Run `./dx test --cases 1000 tests/selector.test.dx` to compare every position in generated documents with a linear scan.

[`std/range-map`](.claude/skills/dx/references/standard-library/ordered.md#labeling-ranges) associates values with half-open intervals in a persistent red-black tree.
New writes replace overlaps, retain unaffected fragments and join equal neighbors.
Run `./dx test --cases 1000 tests/range-map.test.dx` to check replacements and removals against per-position labels and exercise UTF-16 token boundaries.
Use `tests/commands.sh --compiler FILE.wasm command-references` to check unused standard library imports.

Record fields and enum payloads now enforce fixed callback contracts written through type aliases.
The checker follows aliases across namespaces and through consecutive standard options, even if no field or payload spells out its permissions.
The [program tests](compiler/program.test.dx) cover writes through another reference and prevent generic substitution from granting a storage guarantee.
The [effect models](verify/storage.md#field-bounds-and-writes) compare 920 pairs of inline and aliased declarations.

A fixed callback contract alias can now describe an input or a returned callback, directly or inside consecutive standard options.
An alias can also name the entire option.
The [program tests](compiler/program.test.dx) check host identity across namespaces and private result inference.
The [effect models](verify/optional-callbacks.md#nullable-and-optional-bounds) compare the contracts with inline bounds for ignored arguments, early returns and deferred calls.

Generic type aliases can name callback contracts on function parameters.
The [program tests](compiler/program.test.dx) check a second namespace forwarding an alias and two distinct declarations of the same host field.
The [position tests](compiler/position.test.dx) check generic and specialized displays.
The [helper models](verify/callback-inputs.md#helper-rows-and-generic-calls) compare permissions, host calls and Wasm output with inline contracts.
The [generic transform models](verify/callback-helper.dx) compare eager reads and callback invocations for packed values, signed integers, vectors, arrays, records and enums.
An inline helper can require a read grant even when it returns the input unchanged.
For callbacks carried by a result, the [handler tests](verify/row.test.dx) compare the inferred type at the declaration and the call.
The expected diagnostic includes `invoke` only when a named helper makes the call.
The [grant tests](verify/row.test.dx) retain every denied import for execution and accept each shortest diagnostic path.
A direct `tick` outranks a `read` reached only through a wrapper.
The [case permission tests](verify/row.test.dx) compare immediate and returned callbacks across optional arguments.
A returned callback keeps its written upper bound even when its body invokes just one case.

Named rows can include a required callback and a callback inside a standard option.
The [program tests](compiler/program.test.dx) check cross-library calls, aliases and effects in fallback branches.
The [optional row model](verify/optional-callbacks.md#nullable-and-optional-rows) compares direct calls and returned closures with explicit callback dependencies.

Helper signatures resolve local callback row names before checking their numeric positions.
The [program tests](compiler/program.test.dx) cover imports, shadowing and aliases.
The [effect models](verify/callback-inputs.md#helper-rows-and-generic-calls) compare numeric and named rows on ordinary and generic helpers.

A callback result can share a named row with one or more inputs.
The [result tests](compiler/program.test.dx) check closure construction separately from invocation, including native and optional results.
The [effect model](verify/returned-callbacks.md#result-rows-and-identity-functions) compares named and positional dependencies through generic functions, aliases and early returns.

A required callback can bind a named host row in a function signature.
The [program tests](compiler/program.test.dx) check fresh substitutions through imported helpers and generic aliases.
The [effect model](verify/result-rows.md#named-rows) compares named and inferred rows for the same calls, diagnostics, types and Wasm bytes.

Static factories accept `_` in both `method/ref` and `method/static` when the expected result identifies `Self` even through nested constructors.
For example, `json/read-with` can select the integer decoder from the expected read result.
Constructor identity comes from the declaring namespace so an unrelated type with the same name cannot supply the receiver.
The [method reference fixture](tests/fixtures/method-reference.dx) covers inherited defaults, immediate calls, delayed aliases and two implementations sharing an input type.
The [position tests](compiler/position.test.dx) check the inferred type at the underscore and the declaring trait at the method name.

Successful editor checks and position queries share checked bodies on the same snapshot.
The [pipeline tests](compiler/pipeline.test.dx) cover both request orders, failed checks and invalid exports that still permit symbol lookup.
Use `node bench/type-query.mjs --large --check --adapter ADAPTER.wasm` to time the check and the first cursor move separately.

The resident checker and in-memory compiler reuse checked function and test bodies across cursor moves.
The [symbol index](compiler/symbol.dx) records type and definition reports for the entry before specialization can erase written names.
The [position tests](compiler/position.test.dx) compare both query kinds at every offset of a generic alias fixture and check isolation across programs.
Use [the large position benchmark](bench/README.md) to separate initial checking from new and repeated cursor positions.

The [in-memory compiler](tools/in-memory.mjs) previews local renames on unsaved snapshots by position, offset or selector.
The same dX implementation serves the command and editor with dependencies from the original graph.
Each revision shares one checking pass for exports, tests and local binder resolution.
The [rename benchmark](bench/rename.mjs) exercises different replacements on the same snapshot.
The [editor checks](tests/editor.mjs) compare output and diagnostics through dependency changes, invalid edits and recovery.

The [local rename command](compiler/rename.dx) previews changes to explicit local bindings and required parameters without writing files.
It rechecks the proposed source with the original dependencies and compares local binder offsets for both spellings after adjusting for every edit.
The [regressions](compiler/rename.test.dx) include type-correct capture in both directions, nested closures and shared field shorthand.

The self-hosted `dx references` command finds same-spelling symbols in the entry file that resolve to one definition.
The [position tests](compiler/position.test.dx) cover captures and the initializer of a shadowing local.
The editor and in-memory APIs accept a position or a selector that identifies one symbol.

The [type and definition commands](tools/type.mjs) accept `--select QUERY` to resolve atom matches in source order.
The compiler indexes the entry’s original written forms on demand and checks all hits against the same graph.
The [editor tests](tests/editor.mjs) exercise moved matches, dependency edits and whitespace in quoted selectors.

The [self-hosted checker](compiler/position.dx) resolves a batch of type or definition queries in one checking pass.
Use `--offsets N ...` with either command or the resident session.
The [in-memory API](tools/in-memory.mjs) accepts ordered offset arrays and keeps duplicate hits and misses.
[Position tests](compiler/position.test.dx) compare answers with separate queries for generic calls, shadowed bindings and symbols erased by lowering.

The [position checker](compiler/position.dx) resolves selector offsets directly in the original source.
Use `--offset N` with `type` or `definition` in the self-hosted launcher and checker session.
The [in-memory compiler](tools/in-memory.mjs) exposes the same queries on immutable snapshots.
The checker rejects offsets outside the source or inside a surrogate pair and accepts a cursor at the end.

The [JSON-RPC handler](app/shared/rpc.dx) can reuse one document index across an array of selectors.
It bounds query count, total selector length and total matches before returning results in request order.

The [patch preview](app/shared/rpc.dx) accepts `dx/replace` with a selector, source and replacement form.
It returns original UTF-16 spans and one replacement string after checking the edited syntax and output length.
For simultaneous changes, `dx/patch` accepts a patch expression and the original document.
It returns an array of replacement strings in rule order and a source-ordered array of `[start, end, rule]` triples.
The replacement string for a removal is empty.
The handler bounds rule count, selector length, expression size, total matches and edited length before returning a preview.
[CLI comparisons](tests/select.mjs) apply the spans backwards and check the result against `dx select --write`.

The [JSON-RPC handler](app/shared/rpc.dx) now answers `dx/select` queries on supplied source over standard streams, loopback TCP and HTTP.
The reply contains only match spans so nested matches never duplicate source text.

[Optional callback rows](compiler/position.test.dx) now accept enum inputs such as `tcp/Error` and `(option/T i32/T)` when all type arguments and payloads are scalar.
An imported helper taking a callback over `(result/T A B)` can specialize independently at two calls in the same expression.
[Resident tests](tests/check-session.mjs) invalidate the row when a library edit adds a closure-bearing case and check the denied import path after restoring the scalar cases.

The [HTTP listener](app/http-server.dx) now continues after an accepted peer times out or disconnects while other slots remain.
Both [TCP server functions](.claude/skills/dx/references/standard-library/tcp.md#serving-requests) expose opt-in recovery through `:on-peer-error`.
[Loopback tests](tests/listener.mjs) cover interrupted reads, late replies, connection resets, callback permissions and port reuse in one guest instance.

The [HTTP header API](.claude/skills/dx/references/standard-library/http.md#http-requests) uses `http/Headers` for requests and responses.
The [JSON media-type check](app/shared/json-http.dx) instantiates the same generic function on both sides of the exchange.
[Client tests](tests/tcp.mjs) separate framing errors, unexpected status, media-type failures and invalid JSON.

The [request writer](.claude/skills/dx/references/standard-library/http.md#http-requests) validates typed requests and calculates framing before sending any bytes.
Both writers use `http/WriteError`.
The JSON-RPC client supplies Host and Content-Type while the loopback adapter enforces the separate 65,536-byte transport budget.

The [response reader](.claude/skills/dx/references/standard-library/http.md#http-responses) accepts one complete fixed-length HTTP/1.1 reply.
The reader and writer count generated fields toward the same 128-field limit.
The [typed client](app/request.dx) now accepts `--http` for a JSON-RPC call over the bounded loopback exchange.
[Transport checks](tests/tcp.mjs) verify the byte count of a Unicode request and reject malformed replies before JSON decoding.

The [HTTP server](app/http-server.dx) now exposes `POST /rpc` using the [same handler](app/shared/rpc.dx) as the line command and TCP service.
The [router tests](app/http-server.test.dx) preserve numeric IDs, notification semantics and UTF-8 byte lengths.
The [listener checks](tests/listener.mjs) compare replay and loopback bytes for nine requests using one compiled replay command.

[HTTP replay](app/http.dx) runs the server router on the first request from stdin without a socket grant.
Use `--mode summary` for the default description, `--mode echo` for binary echo or `--mode replay` for the full router.
[Stream checks](tests/http.mjs) separate malformed requests from application errors and verify completion before EOF.
[Listener checks](tests/listener.mjs) compare the raw response bytes for identical requests over stdin and TCP.

The [HTTP router](app/shared/http-route.dx) now accepts a complete request independently of TCP framing and returns a complete encoded response.
[Application tests](app/http-server.test.dx) exercise query normalization, malformed input, HEAD responses and escaped delimiters without a listener.
The self-host suite checks that the inferred host effect set of `route` is empty.

[Generic optional callbacks](compiler/position.test.dx) now expose host rows at scalar call sites.
The checker specializes the declared callback signature and the helper result while keeping a bare type variable distinct from a callback.
[Session tests](tests/check-session.mjs) check two scalar specializations across a library boundary and restore a denied permission after an edit.

[Host effect queries](.claude/skills/dx/references/language/queries.md) now connect a closure inside a standard option to the helper that calls it.
The row uses the position of the enclosing argument and follows option aliases across imports.
[Query tests](compiler/position.test.dx) check optional, required and defaulted options.
[Resident checks](tests/check-session.mjs) cover edits to a dependency, denied host calls and unchanged Wasm bytes across queries.

[Rate-limited batches](app/README.md#pace-launches-and-retries) share one token bucket across fresh launches and retries.
Only the first waiter arms a refill timer and an early wakeup checks the remaining delay without spending credit.
[Host checks](tests/supervise.mjs) cover simultaneous waiters, deadline ties, cancellation and failure while waiting.

[Token buckets](.claude/skills/dx/references/standard-library/retries.md#token-bucket-rate-limits) track fractional credit with integer arithmetic and return an exact whole-nanosecond wait.
A request can consume multiple tokens and a rejected request never reserves future capacity.
[Rate tests](tests/token-bucket.test.dx) compare short request schedules with a tick-by-tick model and check the largest representable refill time.

[Supervised retries](app/README.md#retry-transient-failures) require an explicit classification and apply the shared batch deadline to every attempt.
Waiting jobs retain their slots and yield to cancellation even for immediate retries.
[Host tests](tests/supervise.mjs) cover early wakeups, exhausted budgets, synchronous failure, sibling cancellation and cleanup.

[Retry policies](.claude/skills/dx/references/standard-library/retries.md) cap exponential delays before addition can overflow.
Each wakeup rechecks cancellation and requires enough time to start the next attempt before the deadline.
[Schedule tests](tests/retry.test.dx) cover every initial delay through each cap from zero to 64 nanoseconds and signed boundary cases.
Task groups and retry waits share the saturating `duration/remaining` calculation.

[Bounded batches](app/README.md#supervise-asynchronous-jobs) claim jobs in input order from dX as worker slots become available.
Each admission binds an input position to a new handle so delayed completions cannot release a reused slot.
[Host checks](tests/supervise.mjs) measure peak concurrency and verify caller cancellation, ordered results and cleanup with work still queued.

[Supervised host jobs](app/README.md#supervise-asynchronous-jobs) use a single host timer and opaque WasmGC handles.
The dX supervisor checks elapsed time before admission, paced attempts, retries and completion so a delayed timer cannot turn a timeout into success.
The native `claim` result returns the input index, opaque job and stop requests from one clock reading.
The native `charge` result pairs the wait duration with any stop requests due at that instant.
[Host checks](tests/supervise.mjs) exercise early and stale wakeups, synchronous launch failures and asynchronous cleanup with a real timer.

[Task group deadlines](.claude/skills/dx/references/standard-library/tasks.md#task-group-deadlines) use a shared duration budget and caller-supplied elapsed time.
A timeout requests cancellation once and waits for every acknowledgement before reporting `TimedOut`.
At a tie the caller chooses whether to process the deadline or the completion first.
[Clock integration](tests/commands/clock.sh) checks the final nanosecond and expiry with a controlled monotonic clock and verifies that pure checks need no host imports.

[Bounded task groups](.claude/skills/dx/references/standard-library/tasks.md#bounded-task-groups) track independently completing workers and report stop requests on the first failure or cancellation.
Final outcomes wait for every worker to terminate.
[Schedule tests](tests/task-group.test.dx) cover all three-worker completion orders and failure combinations with cancellation before, between or after completions.

[Serial work](.claude/skills/dx/references/standard-library/tasks.md) admits bounded waiting jobs and reserves one worker until termination.
Separate submission tickets and dispatch leases let callers remove queued work, request cancellation and ignore stale completions.
[Lifecycle tests](tests/serial.test.dx) cover shutdown, replayed snapshots and repeated payloads.

[Bounded channels](.claude/skills/dx/references/standard-library/channels.md) preserve rejected items and drain buffered values after closing.
Circular selection leaves the inputs intact and lets callers rotate fairly across ready producers.
[Model tests](tests/channel.test.dx) compare all eight-step send, receive and close schedules at capacities one through four against an array.

The self-hosted compiler supports [boolean globals](.claude/skills/dx/references/wasm-interop/globals.md) including aliases, constant copies and shared host cells.
The [host checks](tests/command-exports.mjs) exercise nonzero values supplied at startup or after instantiation and compare command bytes with and without an unused boolean cell.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) previews up to 16 scalar or text array elements and reports the original length and any truncation.
It evaluates the expression once and uses [specialized accessors](.claude/skills/dx-compiler/references/tooling/evaluation.md) to read the visible prefix.

[`dx eval --timeout MS`](.claude/skills/dx/references/commands/evaluate.md#execution-deadlines) bounds execution independently for each expression.
The [launcher tests](tests/launcher.mjs) verify that deadlines and terminal interrupts leave the next request usable.
The [benchmark](bench/eval.mjs) accepts the same timeout flag.

[`dx eval`](.claude/skills/dx/references/commands/evaluate.md) reads multiline expressions, preserves diagnostic locations and supports cancellation of unfinished input.
The [reader tests](tests/reader.test.dx) distinguish incomplete groups from extra roots, invalid closers and unfinished strings.
The launcher tests exercise pasted input, cancellation, EOF and strict JSON request boundaries.

The standalone [evaluator](tools/eval.mjs) displays typed scalar, text and array results in single requests and resident sessions.
The [launcher checks](tests/launcher.mjs) exercise isolation, precision and recovery after errors and traps.
Compare fresh and resident latency with [the evaluation benchmark](bench/README.md#expression-evaluation).

[`diagnostic/process`](.claude/skills/dx/references/standard-library/validation.md#structured-diagnostics) emits typed failures and progress snapshots independently of rendering.
The [directory commands](app/README.md#directory-diagnostics-and-progress) share `--json` and `--progress` on stderr.
Check interval boundaries, empty phases and early stopping with `./dx test tests/diagnostic.test.dx` and `tests/commands.sh codec`.

[`json/try-format`](.claude/skills/dx/references/standard-library/json.md#formatting-json-source) changes whitespace without rewriting tokens.
[format-json](app/format-json.dx) previews by default, checks all inputs before replacing files and skips unchanged content.
Each replacement is independent and requires an explicit write flag.
Run `./dx test tests/json-format.test.dx` and `tests/commands.sh codec` for the pure operation and command checks.

[`directory/read-files`](.claude/skills/dx/references/commands/directories.md#walking-a-directory) pulls typed results for regular files and preserves listing and reader failures with their paths.
[check-directory](app/check-directory.dx) reuses the server configuration validator and emits one JSON report per failing file.
Run `tests/commands.sh codec` to exercise the complete command with a directory grant.

[`shrink/trace`](.claude/skills/dx/references/standard-library/generation.md#shrinking-operation-traces) reduces failing operation sequences with a fresh model per replay.
The [queue model](tests/shrink.test.dx) rejects invalid operations and distinguishes two failures.
The [runner check](tests/dx-test.mjs) reproduces a lossy store and load with the reported seed.

`json/decode-parsed` lifts a string parser into typed JSON decoding.
UUIDs, calendar dates, local date-times and timestamps support both JSON traits.
The [latest event command](app/README.md#latest-event-per-uuid) groups JSON Lines by UUID and compares instants at nanosecond precision.

The standalone compiler marks [validation assertions](.claude/skills/dx/references/commands/tests.md) for the test runner.
`(text/= (validation/diagnostics rule value) "")` reports complete typed paths as JSON on failure.
The runner reads the stored result without repeating the validation.

`validation/collect` and `validation/collect-each` check independent requirements and array items in order.
[Configuration validation](app/check-config.dx) accepts `--json` for structured reports from decoding and domain checks.
`validation/of-json-error` preserves typed paths while omitting rejected tokens.

`parser/take-bounded` reads a range of matching Unicode scalars without consuming the next field.
The [library guide](.claude/skills/dx/references/standard-library/parsing.md#typed-parser-combinators) exercises adjacent fixed-width fields.
`parser/label` names a recoverable expectation at the start of a parser while preserving deeper and fatal errors.
The [tree reader](std/sexp.dx) diagnoses a bare record at its original offset even at the start of a batch.
`parser/longest` chooses the longer successful alternative and honors fatal errors from either branch.

[`parser/located`](std/parser.dx) pairs a decoded value with its half-open UTF-16 source range.
The [S-expression reader](std/sexp.dx) shares one grammar across ordinary and located reads.
[`sexp-query --records`](tools/sexp-query.dx) selects matching top-level records with their original spelling after validating the entire input.

The [ASCII helpers](std/ascii.dx) convert ASCII letter case and compare text without folding non-ASCII characters.
The [HTTP reader and writer](std/http.dx) use that comparison for field names.
`http/header-values` retains ordered duplicate values and the request keeps the original method and target.

The [reindent command](app/reindent.dx) uses `text/dedent` and `text/indent` to move a block to a new margin.
Both operations preserve blank lines and exact line endings.
The [text tests](tests/text.test.dx) cover mixed spaces and tabs, non-ASCII content and a final unterminated line.

The first standalone release rehearsal passed at `ff0c137`.
The downloaded compiler reproduced itself from a clean checkout and the installed archive passed external project and native tests.
The [organization transition](#organization-and-website) moved both seed and toolchain downloads to `dialect-x/dx`.

Resident command and module builds reuse validated syntax and prepared declarations.
The [build session checks](tests/build-session.mjs) compare bytes and source paths with one-shot builds, reorder imports and verify publication after errors.
The [build benchmark](bench/build-session.mjs) measures both modes with a standalone compiler and an optional baseline.

The resident checker reuses decoded text and parsed documents for unchanged files across edits.
The [source tests](compiler/source.test.dx) exercise syntax identity, changed namespace resolution, eviction and repair.
The [edit benchmark](bench/check-session.mjs) can compare two standalone sessions against fresh one-shot checks with `DX_BASELINE`.

The self-hosted session validates exact file bytes before reusing prepared declarations or replies.
The [file comparison](std/cli.dx) reads up to 4 KiB first and then fills the remaining scratch page on long matches.
It stops on a mismatch and reads at most one byte beyond the expected length.
[Scoped file tests](tests/scoped-file.mjs) cover short reads, a partial last group of bytes, an extra byte and read or close errors.
The [query benchmark](bench/query-session.mjs) measures first visits and repeated requests separately.
Use `node tests/check-session.mjs --compiler FILE.wasm --reuse` to compare mixed queries with fresh sessions across edits.

The [payment benchmark](bench/README.md#structured-text-and-dependency-edits) now checks library edits against an independent result.
One-shot source checkout builds, checks and runs select the current compiler inside the same Node process that invokes it.

The self-hosted compiler supports [named commands](.claude/skills/dx/references/commands/targets.md#named-commands) in the current directory's `dx.lib`.
Use `--target NAME` in place of the source file for one-shot checks, builds and runs.
The compiler resolves the name to a sibling file and the launcher applies the ordinary library and workspace rules.
Keep loose scripts and direct file builds working.

The [application directory](app) contains loose commands and a [named command](app/outline/dx.lib) that imports a sibling package.
The self-hosted `dx deps` lists command targets in S-expression and JSON reports without reading editable command sources.
Each library owns its names and command paths are relative to the requested root.

The [motion example](wit/README.md#motion) wraps a core dX module in the `dx:motion/simulation@0.1.0` world with wasm-tools.
The standalone component test checks scalar results against the core module and rejects unknown worlds, incorrect versions and mismatched export signatures.

[Named components](.claude/skills/dx/references/commands/targets.md#named-components) select one world from a local WIT package.
List additional package directories explicitly on the world, including transitive dependencies.
The self-hosted compiler resolves a typed target and reports the entry, world and package directories through `dx deps`.
The launcher snapshots regular WIT files inside the workspace, builds the current core module and validates the component with wasm-tools.
The `component-inputs` query emits standalone core signatures for Boolean imports and forwards marked exports through an adapter shared by aliases.
Typed dX references and ordinary core modules retain their original function identities.
Checks discard the bytes and builds publish only after validation.
Direct commands and plain modules remain independent of component tooling.

The [viewport host](host/README.md#viewport) supplies a scalar WIT import only with an explicit grant.
The motion component still runs without any grants.

The [label component](wit/README.md#label) accepts one or two UTF-8 strings through the canonical ABI.
The `measure`, `starts-with` and `initial` exports share a 64 KiB page and reject calls exceeding that combined input limit.
The `initial` export returns the first Unicode scalar as text and retains the page until the component runtime calls its post-return hook.
Both `measure` and `initial` use `utf8/scalar-count` to validate the complete buffer without constructing decoded text.
The `inspect` export accepts arbitrary bytes as `list<u8>` and returns a scalar count or the first malformed byte offset as `result<u32, u32>`.
An error result releases the page through the same post-return hook as a successful count.
The [host test](tests/component-string.c) alternates all four exports on one instance and checks each allocation trap in a fresh store.

The [enclosing selector](.claude/skills/dx/references/commands/select.md) returns the nearest matching group for each occurrence in source order.
It works on declarations, manifest targets and other written forms without resolving symbol identity.

[Selector sessions](.claude/skills/dx/references/commands/selectors.md#selector-sessions) reuse the dX reader and unchanged source trees across queries and patch previews.
The [session checks](tests/select.mjs) compare fresh and resident results across edits, syntax errors, repairs and removals.

[Structural queries in dX](.claude/skills/dx/references/commands/selectors.md) reuse the compiler’s [reader](std/reader.dx).
The [selector library](std/selector.dx) indexes a document once and returns written source spans for each compiled query.
[Command comparisons](tests/select.mjs) check exact ranges against written forms and reconstruct edits from previews.

The standalone command uses the same matcher for source queries, patch previews and replacement targets.
It retains indexed documents in WasmGC across session requests.
[Structural editing](.claude/skills/dx/references/commands/patch.md) uses `selector/try-replace-many` to reject overlaps and check the boundaries of each edited range after reparsing.
The host handles file filters, permission checks, concurrent edits and atomic file replacement.
The [command checks](tests/select.mjs) verify that the complete source transformation passes `:effects []`.

[Host-access checks](.claude/skills/dx/references/language/helper-bounds.md#named-rows) now support `:effects [(call f)]` on higher-order helpers.
The [effect model](verify/bounds.md#allowed-imports-and-delegation) checks concrete calls after checking the helper’s own declaration.

[`dx effects FILE NAME`](.claude/skills/dx/references/commands/grants.md#querying-host-access) and the checker session’s `effects NAME` return a sorted S-expression of reachable imports, callback dependencies and unresolved calls.
The report follows the same paths as explicit bounds before tree shaking.
Use `dx inspect FILE.wasm` for the compiled module’s runtime requirements.

The checker follows the optional `ready` callback from `app/serve.dx` through `tcp/serve-loopback` into `tcp/run`.
The default renderer in `argument/describe` and the conversion functions in `argument/record` have checked empty host bounds.
Run `dx effects app/serve.dx main respond` to compare the host imports of the server with its request handler.

The checker follows immutable callbacks through record arguments and chains of named factories.
It resolves `iter/scan` through `iter/map` and CLI parser constructors through `field`.
The self-host suite checks that summing a range and folding its running totals produce the same import-free Wasm with and without host bounds.
The two examples return 45 and 20 respectively.
`iter/chain` pulls directly from its two inputs and never revisits an exhausted cursor.

The checker follows nested immutable records through generic factories and aliases.
The session test checks two independent trees of 40 levels with shared children.
It also checks `app/read-integers.dx`, where a line cursor holds the input iterator.
The report resolves the pull callback and lists the same three imports as the compiled command.

The [language guide](.claude/skills/dx/references/language/patterns.md) shows how a nested `(Use {run f})` pattern selects a callback.
The [session test](tests/check-session.mjs) edits just the field in a pattern and verifies that the report follows local, imported and omitted optional callbacks.
Dynamically selected argument specifications still lack a known constructor.

The self-hosted compiler checks and emits 4,096 nested generic enum constructors on the default stack.
The [self-host test](tests/script.mjs) supplies `(Chain i32/T)` once and mixes inferred `_` heads with immediate `variant/fn` applications under `:effects []`.
It checks the innermost case’s type and definition, executes a length calculation and observes payload order before and after an early return.

The same test checks 4,096 alternating pairs of enum and record constructors with inferred generic types.
It observes named fields in written order, reads them back in declaration order and uses each omitted default to compute the result.
The checker resolves the deepest field and case in one editor session.

For `(:or (First {left f}) (Second {right f}))`, the checker follows the field selected by a known case.
The [alternatives model](verify/patterns.md#record-patterns-and-alternatives) checks guard and body calls against actual Wasm executions.

For `if` and guarded `match`, a helper that invokes `f` in `(Use {run f})` now sees all possible targets of `run` when each branch constructs `Use`.
The [session test](tests/check-session.mjs) edits one branch of a 40-level shared record tree to check that the checker reuses repeated pairs within a query and invalidates them across edits.

For `(if flag (variant Action Use (new Hook local read)) (variant Action Skip))`, invoking `run` in the `Use` arm now has an empty host effect report.
The [tags model](verify/patterns.md#case-tags-and-partial-arguments) checks both ordinary and native callbacks across distinct cases.

The checker now resolves `(apply (get hook run))` after `(:or (First hook) (Second hook))` as well as `(f)` after `(:or (First {run f}) (Second {run f}))`.
The [whole record model](verify/patterns.md#case-tags-and-partial-arguments) checks both spellings in guards and bodies.

Run `./dx effects std/iter.dx fold` to see the dependency on `items` and its `pull` field through `next` alongside the direct callback `step`.
The [projections model](verify/records.md#fields-and-projections) checks that a helper’s field bound cannot hide a host call from a concrete caller.

Nested callback paths now work in reports and bounds.
The [session test](tests/check-session.mjs) joins a 40-level record tree with a parameter and reports only the path selected by the program.
It also verifies that making an imported child opaque invalidates an enclosing field permission.

The checker now follows a callback through 4,000 nested calls to a generic identity function on the default Wasm stack.
The [returns model](verify/producers.md#invoking-returned-callbacks) verifies that forwarding a host import this way still requires permission to call it.

Named functions now accept required host-independent callback parameters.
The [contracts model](verify/bounds.md#contracts-aliases-and-higher-order-calls) checks admission even when a callee ignores its argument.
A captured lambda is checked once per binding environment in each proof.
The [editor checks](tests/check-session.mjs) exercise a chain of 2,000 closures with two uses of each predecessor.

Local aliases now preserve callback requirements at direct calls and explicit `apply`.
The [aliases model](verify/bounds.md#contracts-aliases-and-higher-order-calls) checks both call orders when aliases impose different requirements on one declaration.
The editor follows each alias to its immediate binding and rechecks 4,000 links after an imported declaration changes.

Required helper parameters now check callback slots on indirect calls.
The [higher model](verify/bounds.md#contracts-aliases-and-higher-order-calls) exercises ordinary and constrained helpers with direct and captured calls.
An exported parameter cannot rely on a guarantee erased from its Wasm type.

Checked arguments now preserve helper requirements through conditional and pattern choices.
The [selection model](verify/control-flow.md#eager-selection) compares both outcomes with executable Wasm.
The editor invalidates a choice when an imported arm changes the slot it restricts.

Eager `select` tracks possible callback targets through helpers, factories and immutable fields.
The [eager model](verify/control-flow.md#eager-selection) counts host calls and the [runtime trace](tests/script.mjs) checks operand order with both flag values.

A checked helper can now pass through the final expression of `do`, `let` or `let/*`.
The editor follows a 4,000-link argument alias chain and rechecks a change to the imported helper’s body.

Required callback parameters now accept named host permissions through direct calls, aliases and checked helper arguments.
The [permissions model](verify/bounds.md#callback-permissions-and-native-references) compares both branch outcomes and executes a counterexample after weakening the import check.
Editor queries qualify permission names in the caller’s namespace and invalidate a call when its dependency changes its bound.

Required native callbacks now accept empty and named effect bounds, including multi-result references.
The [native model](verify/bounds.md#callback-permissions-and-native-references) checks both outcomes and runs a counterexample after treating native targets as host-independent.
The [self-host suite](tests/script.mjs) checks erasure, export rejection and byte equality with ordinary typed callbacks.

Required and optional parameters now accept a bounded callback in consecutive standard options.
The [optionalBounds model](verify/optional-callbacks.md#nullable-and-optional-bounds) checks both representations and counts host calls after replay.

A bounded callback in a standard option can default to `(variant _ None)`.
The [self-host suite](tests/script.mjs) compares its Wasm bytes with an explicit absent argument for both closures and native references.

Named functions can now declare a closure result with empty or named host permissions.
The [producers model](verify/producers.md#closures-and-native-references) checks early returns, captured calls and discarded results.
The [editor tests](tests/check-session.mjs) recheck the producer and its consumer after edits to the imported declaration.

Native callback results now use the same permission checks as closures.
The [nativeProducers model](verify/producers.md#closures-and-native-references) checks both outcomes of direct and aliased reference choices.
The [self-host suite](tests/script.mjs) checks the order of host calls and byte equality for a multi-result reference.

Named functions can now return a standard option containing a bounded closure or native callback.
The [optionalProducers model](verify/producers.md#optional-and-result-producers) checks early returns, forwarding, invocation and discarded results.
The self-host suite compares multi-result native references inside options with the same programs after removing annotations.

Immutable record fields now support direct closure and native callback bounds.
The [fieldBounds model](verify/storage.md#field-bounds-and-writes) verifies initializers and replacements including discarded records.
The self-host suite compares emitted bytes and checks the timing of host calls for captured and replaced callbacks.

Immutable callback fields accept consecutive standard options with explicit values, an optional payload or an absent default.
The [optionalFields model](verify/storage.md#field-bounds-and-writes) checks both representations against host counters.
The self-host suite compares annotated and unannotated bytes and checks that clearing a closure and installing a native reference runs only the replacement.

Mutable callback fields now check assignments through direct and aliased receivers.
The [fieldWrites model](verify/storage.md#field-bounds-and-writes) covers closures and native references with and without an option.
The self-host suite checks that a callback read before reassignment still invokes the earlier value.

Enum cases now support callback bounds directly and inside consecutive standard options.
The [payloadBounds model](verify/storage.md#payload-bounds-and-constructor-aliases) checks both payload positions and observes the results and host calls of each program.
The self-host suite checks a constructor passed to a helper with two independently bounded callback parameters.

Local constructor aliases now carry payload requirements through calls, generic specialization and forwarding.
The [constructorAliases model](verify/storage.md#payload-bounds-and-constructor-aliases) checks both accepted and rejected calls and executes a counterexample with the argument proof removed.
The self-host suite checks byte equality and invocation timing and the annotation session checks edits to an imported case.

The clean bootstrap can now retain its verified adapter with `--keep-adapter FILE.wasm`.
It times command and adapter rebuilds and checks that the adapter reproduces both outputs byte for byte.
The output must be new and is created only after all requested checks succeed.
Launcher selection, runtime grants and release checks remain independent of the saved adapter.

The self-hosted `dx type` now shows [inferred host effect rows](#row-polymorphic-host-effects) on helpers that invoke required closure parameters.
The [position tests](compiler/position.test.dx) cover multiple slots, repeated calls and shadowed aliases.
The annotation session checks imported signatures, caller diagnostics and incomplete rows.

The checker now substitutes closed callback rows into inferred helper rows during host-bound checks.
The [substitutions model](verify/forwarding.md#closed-substitution-and-open-rows) compares checker replies and emitted modules with the concrete traversal and runs a counterexample when callback imports are dropped.

Forwarded callback rows now compose by binder identity.
The [openRows model](verify/forwarding.md#closed-substitution-and-open-rows) checks swapped slots, repeated slots and mixtures of fixed imports and forwarded callbacks.
A missing permission still reports the concrete call chain.

The checker now joins the host rows of possible callbacks selected by `if`, `select` and `match`.
The [rowChoices model](verify/callback-inputs.md#helper-rows-and-generic-calls) compares the inferred signature and the explicit bound with concrete traversal and executes both branches.

Generic helpers now specialize host rows at calls with scalar type arguments.
The [genericRows model](verify/helper-rows.md#specialized-trait-dispatch) checks calls with identical arrow types that dispatch to different trait implementations.
The annotation session checks that changing imported implementations invalidates their inferred rows.

A unary helper parameter can now promise `:effects [(row 0)]` or combine the callback’s effects with fixed imports.
The [helperRows model](verify/callback-inputs.md#helper-rows-and-generic-calls) checks the helper and the receiver independently and replays the concrete calls.

An inline lambda can now invoke the callback covered by a unary helper’s row.
The [lambdaRows model](verify/callback-inputs.md#local-functions-and-lambda-rows) checks repeated calls to a captured closure with different callbacks.
An independent test checks two closures created at one site with different captures.

A local lambda now retains the callback relationship when every use passes it to a checked helper parameter.
The [localRows model](verify/callback-inputs.md#local-functions-and-lambda-rows) compares extraction, alias chains and shadowing with the inline form.

Direct calls of a local unary helper now bind their callbacks independently, including when the same helper is passed as a checked argument.
The [mixedRows model](verify/forwarding.md#aliases-and-mixed-rows) checks both call orders and requires the shortest path when both calls reach the same import.

Written helper types now support multiple callback rows with scalar arguments between them.
The [slotRows model](verify/forwarding.md#parameter-slots) varies both the allowed positions and the callbacks actually invoked.
Imported receivers check the relationship independently of the supplying namespace.

Explicit local aliases of named receivers can now narrow the fixed imports and callback positions allowed to a helper.
Each alias checks against its immediate source and leaves the original declaration unchanged.
The [aliasRows model](verify/forwarding.md#aliases-and-mixed-rows) checks both inline and locally bound lambdas.

A function can now forward a receiver whose helper depends on one or more callback rows.
The [receiverRows model](verify/forwarding.md#receivers-and-relay-choices) checks declarations and narrowed aliases through both ordinary calls and `apply`.

Typed aliases of forwarding functions now preserve receiver contracts.
The [forwardRows model](verify/forwarding.md#forwarding-through-relays) checks both directions of the permission comparison and inspects the alias separately from its original declaration.

Function arguments and typed aliases now share the same nested permission comparison.
The [relayRows model](verify/forwarding.md#forwarding-through-relays) passes a named forwarder through a function parameter and checks the resulting host calls.
A mismatch such as `callback input 0.1` identifies the second input of the first function parameter.

A named relay now supplies its actual receivers to inline and locally bound forwarding lambdas.
The [inlineRelays model](verify/forwarding.md#receivers-and-relay-choices) compares the same closure called with different receivers against the named version and checks captured imports.

Named relays now preserve forwarding lambdas selected by `if`, `select` and `match`.
The [relayChoices model](verify/forwarding.md#receivers-and-relay-choices) checks direct arguments and local bindings against both runtime branches.
A local choice can take its parameter types from its first checked use.

Generic functions now accept helper contracts such as `(-> (-> A) A :effects [(row 0)])`.
The [genericHelperRows model](verify/callback-inputs.md#helper-rows-and-generic-calls) checks explicit and inferred specializations and rejects unproven calls through generic results.

A generic function that calls a named factory now preserves the returned callback through local aliases and choices between named factories.
The [factoryInputs model](verify/returned-callbacks.md#helper-results-and-inline-factories) checks both branches and distinguishes producer effects from later invocation.

The checker follows callbacks returned by zero-argument inline factories through both direct application and generic calls.
The [inlineFactories model](verify/returned-callbacks.md#helper-results-and-inline-factories) checks distinct captured values at one lambda site, shadowing, discarded results and early returns.

Parameterized inline helpers such as `(lambda [make] (make))` now preserve the callback returned by each zero-argument factory.
The [helperResults model](verify/returned-callbacks.md#helper-results-and-inline-factories) checks that returning the helper itself preserves its invocation row even when the caller discards its result.

A returned callback can now declare `:effects [(call f)]` to share the host effects of an enclosing callback parameter.
The [resultRows and resultIdentity models](verify/returned-callbacks.md#result-rows-and-identity-functions) check independent instantiation and prevent a shared effect row from implying a shared function identity.

For an unannotated function returning a callback parameter directly or through aliases, `dx type` now shows the shared row.
It combines known alternatives and omits the result row if any exit is unresolved.
This query leaves concrete call checking and emitted Wasm unchanged.

## Design goals

Accelerate development for people and coding agents by using dX to build dX.
Measure the time to locate code, inspect data, preview a change and verify it alongside compilation and runtime speed.
Turn repeated tasks into small dX programs that read and write reusable data.
Keep structured records in S-expressions where the same selectors can inspect source, query data and preview patches.
Exercise each tool on real repository work and preserve correctness checks as it gets faster.

Prioritize the standard library and programs that use it while maintaining [self-hosting](#self-hosting).
Use the default Wasmtime runtime for routine development.
Revisit engine comparisons when a reproducible failure affects a workload or a new deployment needs qualification.

Make CLI authoring a first-class use of dX.
A small script should declare inputs once, receive typed values and get useful help, errors and shell completion automatically.
Keep parsing pure and testable.
Exercise both scripts and packaged executables.
Use real tools to identify boilerplate and prefer composable declarations as commands grow.

Design dX for one-off scripts, everyday tools, reusable libraries, embedded extensions, production services and full applications including games.
Use the compiler as the first large application to exercise the language.
Check design decisions against other workloads as well.

Use WebAssembly as the common foundation across browsers, servers and embedded hosts.
Keep portable logic independent of the host and document the Wasm features and imports each deployment requires.
Let hosts limit what plugins and AI-generated scripts can access and bound the resources they can consume.
Keep the S-expression grammar small, preserve sound static types and target WasmGC throughout.
Develop the self-hosted compiler under conformance tests and keep the pinned seed usable.
Use the [compiler coverage milestones](#milestones) to identify gaps.

### Delivery order

1. **Everyday tools and libraries.**
   Build the directory report, a streaming CSV and JSON filter and a command that updates files safely.
   Use these programs to identify missing operations in paths, collections, streams, text and structured errors.
   Keep I/O adapters thin and test the same pure logic with in-memory data.
   Each addition needs a documented contract, edge cases, a working caller and a check on the standalone compiler.
2. **Embedded extensions and typed effects.**
   Give a plugin one input document and a bounded host interface.
   Check its declared effects and exercise denied access, cancellation and resource limits in the host.
3. **Services.**
   Use the same protocol logic over streams and a local network transport.
   Exercise deadlines, backpressure, cancellation, partial messages and cleanup after a peer disconnects.
4. **Larger applications.**
   Replay the same game simulation on two WasmGC hosts and compare state at each tick.
   Use an extension to test the host boundary under an interactive workload.

Keep language work focused on problems exposed by these programs, compiler correctness and bootstrap reliability.
Measure feedback time and binary size at each milestone.
Prioritize changes that shorten repeated edit, check and test cycles.
Move portable tooling logic from JavaScript into dX as the language gains the necessary capabilities.
Check the ordinary command, compare diagnostics and measure cold and warm runs before removing an existing host path.
Advance verification alongside the code it covers.

### Standard library policy

Prefer a comprehensive standard library for widely useful, reusable functionality.
Use recurring tasks, established APIs and package demand to find gaps.
Check whether a popular dependency solves a general problem, supplies a framework convention or works around a missing runtime feature.
Keep vendor integrations and application-specific policy outside the core library.

Prioritize stream processing, path matching, structured decoding errors and version comparison.
Follow with time and identifiers, compression and bounded concurrency as programs need them.
Build pure operations independently of host adapters so a caller can use a parser or matcher without acquiring I/O capabilities.

Tree shaking should keep unused functions, data and host imports out of the binary.
Compare a small module with and without the new imports and measure checking time separately.
Avoid eager initialization that would make an unrelated feature observable.

Before a stable release, improve an API when the new contract is clearer.
Migrate the library, compiler, packages, examples, tests and documentation together and remove superseded names.
Search the whole repository for the module before narrowing the search to specific functions or constructors.
For changes that cross many projects, consider a structural rewrite with a preview and a type check.

### Standard library roadmap

Cover common tasks in the standard library even when a task can also be solved by composing several lower-level functions.
Organize APIs around the data and contracts they share.
Give each addition a runnable example, a failure or boundary test and a check that unused imports add no runtime cost.
Treat this list as planned work and consult the [library guide](.claude/skills/dx/references/standard-library.md) for available APIs.

1. **Collections and text.**
   Keep Unicode case conversion separate from the existing ASCII protocol operations.
2. **Parsing and validation.**
   Use [XML paths](.claude/skills/dx/references/standard-library/markup.md#selecting-xml-elements) for direct child queries and tokens for other document consumers.
   Keep external resources disabled.
3. **Testing and tools.**
   Extend bounded interactive previews to additional value types.
4. **Concurrency and services.**
   Exercise event subscriptions with real service workloads alongside bounded channels, circular selection, serial work and task groups.
   Check cancellation, timeouts, retries, throttling and stream backpressure before adding scheduler adapters.
   Build supervised actors, remote request handling and clock synchronization on those contracts.

### Typed effects

Typed errors and runtime host grants already cover parts of the problem.
The static check follows named calls and known callbacks and rejects host imports outside the declared set.
It conservatively rejects operations whose host access cannot yet be determined.
The checker tracks callback dependencies by parameter name.
It follows a native callback through a direct `throw` to a matching `catch` or `catch/ref` when the operands are local variables, literals or function references, including nullable references.
This also works through enum payloads and immutable record fields constructed from those values.
A throw can read a callback through nested fields if evaluating the receiver cannot deliver another payload.
An `if` or `select` inside an operand can supply either callback.
The checker inspects the condition and both operands for earlier throws, including the discarded value of an eager `select`.
It checks the operands of each scalar instruction even when a handler ignores the result.
A Wasm trap bypasses the handler while a call in an operand can deliver a different callback.
An immutable array read retains the selected slot for a known index and combines the possible callbacks in a known array otherwise.
The checker includes both the index and any array initializers when checking for earlier throws.
When `if` or `match` selects a throw, the checker combines possible values at each payload position separately for each local tag.
Distinct imported tags can share one runtime tag, so a handler can rely on an imported payload only when all possible imported throws use its declaration.
An arm can pass a callback from its pattern to the handler.
A protected `let` can pass a locally bound callback and the checker includes throws from every initializer and every step of a `do` sequence up to the first definite exit.
If a predicate, scrutinee, guard, completing branch or operand can itself throw, the handler may receive different callbacks and the target stays unresolved.
For a callback returned directly or inside a record, enum or immutable array, the checker combines the possible results of the protected expression and its handlers.
A throw or rethrow produces no normal value.
The checker can infer rows for higher-order helpers and substitute closed rows at eligible calls.
General row unification and quantification in the type checker remain planned.

Named functions can already declare a dependence on a callback’s effects with `(call f)`.
Function types can carry concrete upper bounds on host access.
Required callbacks and callbacks inside consecutive standard options support empty and named effect bounds without knowing their callers.
Named functions can promise a checked closure or native callback result.
A result bound may combine fixed host imports with `(call f)` for an individual callback or `(row E)` for a group of direct, optional or result-wrapped callbacks.
Each slot or result case may occur only once in the bound, including when a named row overlaps an individual dependency.
Each reference resolves to the enclosing parameter and uses that input’s effect row at the call site.
The dependency says nothing about the arguments passed to that input or the value it returns.
Only the proof of a returned callback can use these permissions.
Construction, field initialization and passing a callback to another checked function have their own obligations.
A standard option can wrap the entire result or a callback in either case.
Each case can have its own number of option layers and its own permission list.
The checker distinguishes an absent outer result from a present case with no callback.
Record fields check direct, option-wrapped and result-wrapped callback bounds at construction, replacement and assignment through aliases.
Enum payloads check the same bounds at construction and carry them into case patterns.
Check higher-order calls, trait dispatch and imported signatures across library boundaries.
Keep the syntax open until those cases work together.

An effect describes what a program might do.
The host still controls which resources it may use and enforces limits at runtime.
Distinguish absence of host access from stronger claims about mutation, traps, termination and determinism.

#### Row-polymorphic host effects

dX supports row polymorphism for host imports tied to callback positions.
In a function with an explicit host bound, a named callback can bind a row with `(-> i32/T :effects [(row E)])`.
The callback may be a required input, the innermost payload of consecutive standard options or either payload of a required standard result.
Both direct functions and higher-order helpers can receive that result in consecutive standard options.
One case can carry data and the other a callback, or both cases can carry callbacks with shared or independent rows.
The outer option may be required, optional or defaulted to `None`.
A supplied `:optional` argument gains exactly one `Some` layer and a defaulted parameter accepts the whole option.
A bare result with a named callback row still requires a supplied argument.
The checker follows `Some` through every layer before selecting the callback case.
The opposite payload can carry data or a callback with a fixed host bound.
A direct function can bind different names on the two callback payloads and grant either or both in its own bound.
Use `(call task Ok)` or `(call task Err)` to select a payload directly in either the immediate or returned bound.
A shared name or `(call task)` covers both payloads.
Only a shared name ties the two inputs together for inference.
Without annotations the checker infers separate dependencies for the two cases.
Returned callback contracts can grant either or both case names independently.
A returned bound can also name an immutable callback field with `(call (get box task))` and select a result payload with `(call (get box task) Ok)`.
The checker follows the field path on the actual argument at each call.
An inferred return can combine field dependencies with direct callback positions.
Repeated reads of the same field contribute one dependency.
A mutable step or an unresolved alternative prevents the checker from reporting a complete inferred path.
Creating the closure still checks setup effects separately from invoking it.
Higher-order helper types can select one callback by name or by position and case.
An omitted optional callback, a known `None` or the data case of a result contributes no invocation effects to the helper or a returned closure.
The checker follows a known `->` or `FnRef` through `ref/nullable`, `ref/require-non-null` and `non-null` patterns.
A nullable callback can supply a named row or a dependency written as `(call f)`.
A dependency can also select an immutable field that holds the nullable callback.
Each enclosing standard option stays visible in the inferred type.
A null reference contributes no callback target.
`None` and `Some null` can select different fallback expressions.
The checker still verifies fixed host imports in the fallback branch and effects of evaluating the argument.
An unknown nullable callback keeps an indirect call unresolved even when another branch has a known target.
An enclosing `:effects [(row E)]` permits the helper to invoke any callback binding that name.
Multiple binders contribute their union and each call substitutes its own arguments.
The name is local to the function and occupies a separate namespace from types and values.
The checker rejects unknown names and duplicate permissions for the same callback.
Rows cannot yet be quantified independently of callback parameters and there are no user-defined effect handlers.

For a helper that logs and invokes a callback with host effect row `ε`, the inferred requirement is `{log} ∪ ε`.
The [query notation](.claude/skills/dx/references/language/helper-bounds.md#named-rows) uses `(row 0)` for the first parameter and numbers subsequent positions from there.
Repeated invocations share a slot and each invoked closure parameter contributes its own slot.
The compiler derives this information on demand from the checked body and renders imports in the querying namespace.
Unknown operations leave the type unrestricted.
Type queries do not change emitted code.

When checking a host bound, the compiler can prove a call by combining the helper’s fixed imports with those of each invoked callback.
It substitutes each call independently and merges imports by declaration identity.
Two declarations targeting the same host field still require distinct permissions.
This proof accepts the built-in values listed below as helper results, value parameters, generic arguments and callback inputs or results.
These values cannot carry a callback across a call.
A required closure or native function reference can supply a row, as can an unbounded callback inside consecutive standard options or one standard result.
A result with two callbacks uses one parameter position for both cases and checks the data restrictions on both signatures.
The option parameter may be required, optional or defaulted to the absent case.
The helper and callback may take or return nested immutable records, enums and typed arrays.
For an `array/type` declaration, check the element in its declared storage type, including through aliases and nested arrays.
Packed elements contain integers and mutable array elements follow the same data restriction as immutable ones.
The four built-in [recursive arrays](.claude/skills/dx/references/standard-library/arrays.md) qualify because each non-null element has the same type as its array.
The proof needs no traversal of the stored values, even if a mutable array contains itself.
The same data check applies to generic arguments after substitution.
Check all type arguments, specialized fields and case payloads in the helper’s namespace.
Within one proof, visit each declaration with the same resolved arguments once.
An exact recursive edge introduces no new obligations, but the first visit still checks every other field and case.
Fall back to concrete traversal on expanding recursion, a mutable field, an inaccessible or unresolved type or an unsupported leaf.
Limit each proof to 128 distinct record, enum or declared array types and fall back if it needs more.
For a generic helper, check the inputs and results after substitution at each call.
Only a callback declared inside the option supplies a row, even when a bare payload variable resolves to a callback.
An omitted callback contributes no invocation but host imports in the fallback still count.
Type queries use the resolved arguments at the call site to select trait implementations.
The checker caches each declaration’s rows separately for each ordered sequence of type arguments.
An unspecialized declaration whose trait dispatch is unresolved stays unrestricted.
Each invoked callback can resolve to one or more named functions or forwarded parameters with supported inputs and results.
A choice joins all their imports and caller slots.
An unresolved alternative prevents a proof from the remaining alternatives.
An unused parameter contributes no invocation effects, even when its argument is a choice.
A forwarded parameter contributes its slot in the caller’s signature.
Substitution is simultaneous, so swapping two arguments swaps their dependencies and passing one argument twice contributes one slot.
A checked `(call f)` permission covers only the corresponding binder.
Any fixed imports remain separate obligations even if the caller also grants a callback permission.
Supported scalars are `unit/T`, `bool/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
The other supported built-in values are `v128/T`, `i31/T`, `text/T`, `byte-array/T`, `immutable-byte-array/T`, `u16-array/T` and `immutable-u16-array/T`.
Packed array writes can change the contents of a buffer without invoking a host function.
Both `array/T` and `immutable-array/T` qualify when their elements recursively resolve to supported data.
A `Nullable` reference qualifies as data when its non-null payload qualifies.
For example, `(Nullable (array/T (Nullable text/T)))` can cross a helper boundary, while `(Nullable any/T)` can conceal a callback.
A written helper contract can use a concrete record or enum in any value position if the same data check succeeds in the declaring namespace.
A bare type variable is also allowed in a value position but cannot identify a callback slot.
An unresolved element type, a callback or an erased reference such as `any/T` prevents this proof.
Other calls and any unsuccessful proof use the concrete traversal, which retains a shortest diagnostic path.
The caller still accounts for effects incurred while evaluating its arguments.

A type alias for a callback arrow can carry fixed host imports and local row positions.
Check each alias body with its own type variables and resolve permissions in its declaring namespace.
A parameter using an alias enforces the expanded contract, including through another alias or a typed local binding.
Fixed callback contracts also work on function results, record fields and enum payloads.
Use `(Nullable (-> i32/T :effects []))` for a null reference or a host-independent closure.
A nullable `FnRef` can likewise restrict the imports a native function may call.
The checker follows an alias of the callback or its nullable wrapper and checks every supplied value even for an unused argument.
A nullable callback result can also depend on the enclosing function’s inputs through `(call f)`.
Each position accepts consecutive standard options around a fixed contract.
A helper row that depends on input positions still requires a checked parameter.
The checker rejects contract aliases inside arbitrary generic containers.

In a helper parameter, `(-> (-> i32/T :effects [(row E)]) i32/T :effects [(row E)])` binds `E` to the helper’s first input.
A helper with local row binders resolves its row names only against its own inputs.
Those names can shadow an enclosing function’s rows and never escape the helper.
A shared name expands to all matching positions before the checker validates duplicates and callback types.

A required helper parameter of type `(-> (-> i32/T) i32/T :effects [(row 0)])` ties its upper bound to its input.
The checker verifies each supplied helper even when the receiver ignores it.
Inside the receiver each call instantiates the row with its own callback and always includes the helper’s fixed imports.
A helper can mix closures, native function references and value inputs.
A closure or native reference input may appear directly or in either case of one standard result.
Consecutive standard options may wrap the callback or the result.
The opposite result payload must pass the data check in the declaring namespace or be a second callback.
In the latter case check both callback signatures and preserve the known case during substitution.
When one callback has a fixed bound, a positional grant must select the other case explicitly.
The helper needs its own permission for any imports it may invoke through the fixed callback.
The same rule applies when a fixed closure or native function reference and a delegated callback occupy separate inputs.
For example, `(-> (-> i32/T :effects []) (-> i32/T) i32/T :effects [(row 1)])` requires a host-independent first input and delegates the second.
Only a delegated input can supply a row.
Check each fixed input against its own bound and prove the helper with every import allowed by that bound, even if one caller supplies a local function.
For `(result/T i32/T (-> i32/T))`, a known `Ok` contributes no callback imports and a possible `Err` contributes the fallback callback’s imports.
Bind a local row name on the payload arrow or refer to the position of the entire wrapper.
A known `None` contributes no callback imports while a possible `Some` contributes the payload’s imports.
The helper’s own imports and the effects of evaluating the argument still apply.
Its result and the inputs and result slots of each callback must independently qualify as supported data or type variables.
A bare type variable never declares a callback position, even if a caller specializes it to a closure.
Write `(row i)` for a whole position or use `(row i Ok)` and `(row i Err)` for individual callbacks in a pair, counting all inputs from zero.
The checker rejects duplicate positions, non-callback positions and positions outside the input list.
Type queries and diagnostics show the fixed imports followed by the positions in ascending order.
At a call the receiver accounts for every listed callback even when a particular helper omits one.
A supplied helper cannot invoke an unlisted callback.
When a receiver is passed to a forwarding function, the receiver must accept every helper the forwarder may supply.
Compare the forwarder’s permitted slots and imports as a subset of those accepted by the receiver.
Use the alias type for this comparison when the receiver has been narrowed.
Resolve named receiver inputs in the namespace of their declaration.
A receiver with checked inputs needs a call boundary and cannot escape through a return, record field or enum payload.

An alias of the forwarder can require a more capable receiver.
At each bounded input the original helper’s permissions must be a subset of those written on the alias.
The alias permissions must in turn be a subset of those accepted by the supplied receiver.
Keep each bounded input in place across alias chains.
Reject adding a restriction to a previously unrestricted receiver input because the original forwarder could supply an unchecked helper.

Each further step into a function input reverses the permission comparison.
Check each branch producing a forwarder because its ordinary function type can hide a missing receiver restriction.
The bound applies to direct input arrows and does not authorize returning or storing a restricted function.

The inner row shown by type queries remains implicit in source.
A lambda supplied at this boundary is checked using a fresh binding for its callback.
For a local lambda, inspect every read through aliases and nested closures before deferring the body.
If every use is a direct call or checked argument, follow direct calls with their actual callbacks and use each receiver’s declared bound for checked arguments.
For a checked argument or a direct call target, follow each possible helper through choices and immutable aliases.
Check each argument against the parameter contract and inspect each direct target with the supplied callbacks.
Count condition, guard and arm setup effects in the caller.
A direct invocation adds no named step to the diagnostic path.
For a helper over supported data and callbacks over that data, a slot is unused only if every possible target leaves the corresponding parameter unread.
The proof covers a direct closure or consecutive standard options around it, including an implicit wrapper for a supplied optional argument.
Check aggregate visibility in the lexical context of the call, including when a captured lambda runs in another function.
Follow named declarations across imports and use the checked parameter slot even when arguments are reordered.
Missing bodies and unknown targets prevent the proof.
A declared callback contract still applies to an unused input.
Count references inside nested closures and distinguish shadowed names by binder identity.
An unused slot does not invoke the body of an inline or locally bound callback.
Keep setup effects and inspect any other uses independently.
Escaping uses retain the conservative walk.
Effects of evaluating the initializer still count in the enclosing function.
The receiver accounts for the promised effects when it invokes the helper, including after returning it through a factory.
Captured functions retain their own obligations.

When a named function takes a forwarder, inspect an inline forwarding lambda with its original bindings and the actual receiver at each invocation.
A locally bound lambda can use the same proof when its uses stay within checked calls.
For a choice of forwarders, combine all possible invocation targets.
Check effects of conditions, match subjects, guards and earlier initializer expressions even when the relay ignores the result.
An inferred local choice retains the receiver contract at later uses.
Forwarding the same closure recursively can reuse a previous visit.
When recursion creates new forwarding closures, inspect their bodies conservatively to keep the search finite.

Current row polymorphism is limited to host imports indexed by callback position.
Generalize row variables in function signatures and instantiate them freshly at each use.
Unify rows across higher-order calls and preserve the relationship through local aliases and imported signatures.
Count a repeated host import once and keep unresolved rows distinct from the empty row.
Check inferred requirements against explicit `:effects` upper bounds.
Retain a path to any offending import and compare emitted Wasm and host traces with the original checker.

### Formal verification

Build on the [existing proof checks](verify/README.md#library-laws-and-integer-proofs) for list operations and integer lowering.
Choose a precise law with each suitable library feature and test it with generated examples before attempting a proof.
The [path law](verify/paths.md) distinguishes a source argument about idempotence from finite checks of the compiled program.
The [effect model](verify/patterns.md#record-patterns-and-alternatives) checks record patterns inside enum payloads against reachable host calls.

Prefer checks over the actual dX definitions or emitted Wasm.
Use SMT solvers for bounded arithmetic and evaluate a proof assistant for structural or type-system arguments.
Document the trusted assumptions, include a failing mutation and replay counterexamples where practical.
Track which guarantees cover the standalone compiler separately from proofs about the bootstrap or a model.

### Priorities for everyday use

1. **A useful standard library.**
   Cover routine text, collections, bytes, file traversal, data formats, time and command-line work in dX.
   Use familiar names, predictable iteration order where specified and typed errors with enough context to act on them.
2. **Fast feedback.**
   Long term, aim for a median under 50 ms to run a cached small script, measured from invocation through exit.
   Aim for the same budget from an edit to the next diagnostic in a warm checker.
   Measure cold startup, unchanged checks, valid and invalid dependency edits separately.
   Record the machine, toolchain, workload and sample count.
   Keep diagnostic accuracy and cache invalidation under test.
3. **Concise scripts.**
   Reduce boilerplate in real examples.
   Start with typed formatting via `text/Display` and propagating errors with context.
   Evaluate interpolation, return type inference, record access, iteration forms, pipelines and derived codecs against concrete programs.
   These are design candidates.
   Check evaluation order, type errors and source positions before adopting syntax.
4. **Testing and interactive work.**
   Build on replayable property tests and checked examples with type and documentation queries, editor support and an interactive evaluator sharing the compiler.
5. **System access and distribution.**
   Extend explicit host grants to support processes, networking and concurrent work where feasible.
   Keep portable WasmGC commands usable without rebuilding.
   Measure startup and artifact size and add standalone packaging one verified platform at a time.

### Tree shaking and initialization

Keep the cost of unused functionality close to zero.
Check all declarations, then emit the command reachable from `main`, explicit host exports and observable initialization.
Public visibility within dX alone should never force code into a command.
Preserve function identity, nominal type identity, traps, evaluation order and host effects.

Keep global initializers in the constant expression subset.
Put effectful setup in `start` or `main`.
An unused function may contain effects and can still be removed if it cannot run.
Do not drop an executed expression just because its result is unused.
Active data and element segments can modify imported storage or trap during instantiation.
Preserve them unless their removal is proven unobservable.
Measure binary size and compile time together when extending these rules.

### Development tools

Make command authoring a first-class workflow.
Aim for one declaration per argument and pass checked values directly to ordinary dX functions.
Keep scripts, portable WasmGC commands and native launchers consistent.
Extend command declarations with typed defaults and more shell adapters.
Keep help, validation and completion in sync by deriving them from the same data.
Evaluate ergonomics by migrating real tools and checking how much manual parsing remains.

Use the compiler reader as the shared source of syntax and ranges for structural tools.
Prefer small, composable dX scripts when the necessary library and host capabilities exist.
Keep the selection and editing rules independent of filesystem access.
Evolve the selector language toward reusable dX transformations as common edits establish a need.
Measure repeated use on the standard library.
Keep previews, exact original source outside edited ranges and regression tests for rejected edits.

### Data modules

Use lazy child adapters for hierarchical data and explicit identity for graphs.
Keep application metadata, persistence and policy outside the traversal primitives.
Model shared parents, references and cycles without copying entire subtrees.
For example, a hierarchical knowledge store could keep its records in typed tables and index relationships by stable IDs.
Prefer read-only file adapters until a format has a reliable mapping from view positions back to source.
Measure the effect on recurring repository tasks before adding query syntax.

Keep small, human-maintained tables in importable dX modules when typed columns and reusable views help.
Use an immutable row struct, literal constructors, a fresh iterator per query and pure functions for filtering and projection.
Put reporting and persistence in thin commands.
Support source inspection and patch previews without evaluating code.
Use the compiler to check types and compiled views to compute values.
Keep external CSV and JSON interchangeable at the boundaries where practical.
Explore schema-driven import and export when another dataset needs them.

### Protocols and host access

For built core Wasm commands, require explicit grants for each host interface and separate resource limits for files, network destinations and processes.
Native bindings have an independent host-controlled registry.
Inspect and validate the full import set before loading guest-requested libraries or starting a guest.
The [restricted runner](.claude/skills/dx/references/commands/grants.md) implements monotonic clock reads, scalar WASI randomness and SQLite version lookup.
Keep grants for this runner separate from the embedded script host.

Keep protocol rules and data transformations in pure dX modules.
A parser consumes data and returns values or typed errors.
A stateful protocol accepts events and returns actions for its caller.
Internal mutation is fine when it stays local.
Pass time, random bytes and other external inputs explicitly.
Exercise the same protocol tests without a network, clock, scheduler or filesystem.

Keep synchronous and asynchronous adapters thin.
They own I/O, scheduling, cancellation, backpressure and resource cleanup.
They pass events to the same protocol implementation.
A transport can supply framing, such as length headers for a pipe or message boundaries for a WebSocket.
Avoid baking a transport into a message codec.

dX commands currently import `wasi_snapshot_preview1` for stream and file I/O.
WasmGC provides the in-memory representation of dX values.
The host supplies network operations.
The current TCP adapter uses a numeric loopback address only.
Name resolution needs an explicit bridge to host services such as [WASI 0.2 hostname lookup](https://github.com/WebAssembly/wasi-sockets/blob/main/wit/ip-name-lookup.wit).
Keep lookup and address permissions independent.
A test that connects to a numeric loopback address should work with lookup disabled.

The proposed sequence starts with messages that work over existing streams.

1. **JSON-RPC 2.0.**
   The pure library handles requests, notifications, success and error replies and batches.
   The client correlates out-of-order replies with outstanding requests.
   The stdin example supplies newline framing.
2. **WebSocket.**
   The pure codec reads and writes frame headers, masks chunks, tracks fragmented messages, streams data and validates Close payloads.
   The closing handshake accepts transport events and returns actions without host access.
   Test fragmented frames, interleaved control frames, incremental UTF-8 validation, masking rules for each role, close handling and size limits before allocation.
   Have the client adapter supply a fresh unpredictable masking key per frame.
   Keep the HTTP upgrade and TLS transport separate.
3. **Network host.**
   The embedded host checks independent outbound and inbound grants for loopback TCP.
   Gate hostname resolution independently.
   Test cancellation and cleanup with deterministic host events.
   Keep the WasmGC target and document what the host must provide before promising network portability.

### Programs that guide the design

Use each program to expose a missing capability.
Keep runnable examples and failure cases.
Revisit priorities when a real workload changes the tradeoffs.

| Program | Evidence of progress |
|---|---|
| JSON and CSV filter | Stream input, select fields, preserve data accurately and locate malformed records. |
| Directory search | Traverse a granted directory, handle inaccessible entries and stop at the grant boundary. |
| HTTP client and small server | Exchange a typed payload locally and handle timeouts, cancellation and denied network access. |
| Embedded plugin | Run a transformation on a supplied document, deny unrelated file and network access and stop a runaway extension within its budget. |
| Multiplayer game | Replay the same inputs through a simulation in a browser and on a server and compare the resulting state. |
| Test runner | Run the same dX test suite from source and a built command, isolate failures and reproduce a failing case. |
| Formatter and language server | Format real projects idempotently, resolve symbols across modules and refresh diagnostics after edits. |
| Compiler | Evaluate a bootstrap using the same conformance suite and representative compile-time and binary-size measurements. |

### Applications, interfaces and runtime selection

The [next small milestone](#next-small-milestone) continues this roadmap.
Local commands and components are implemented for the self-hosted compiler.
Keep the compiler focused on WasmGC and share artifacts across compatible hosts.
An application should describe what it needs without naming a particular execution engine.

#### 1. Named targets and typed data

Extend the existing [manifest](compiler/manifest.dx) and [lockfile](compiler/lock.dx) in small steps.
Use local command and component targets in `dx.lib`.
Keep direct file invocation for scripts.
Group runnable examples under `app/` and keep reusable code in libraries.
Keep reusable domain libraries in `pkg/` and generic data support in `std/`.

```lisp
(library "demo"
  (target greet (command "hello.dx"))
  (target motion (component "motion.dx")
    (world "dx:motion/simulation@0.1.0" (path "../wit/motion/0.1.0"))))
```

Build typed decoding and canonical writing on [std/sexp](std/sexp.dx).
Preserve source locations for diagnostics and reject duplicate fields, unknown targets and paths outside the granted workspace.
Keep target semantics in the compiler.
Share a single resolved plan across `check`, `build`, `run` and dependency inspection.
Keep command builds byte-identical to direct file builds and component builds byte-identical to manual assembly.

#### 2. Versioned interfaces and components

Store local WIT packages under `wit/<name>/<version>/` in standard WIT syntax.
Keep target choices and dependency metadata in S-expressions.
Check the package identity, exact version and selected world against the files.
Resolve local dependencies first and reject conflicts before compilation.
Keep revalidating the complete interface graph on each invocation while only the adapted core is cached.
Include all interface inputs and adapter versions in any future component cache keys and session invalidation.

The [scalar export test](tests/component.mjs) compares the core and component results and checks signature rejection.
The [host test](tests/component-host.mjs) checks a required import with and without its grant.
Keep GC objects internal and implement canonical ABI handling for strings, lists, results and resource lifetimes incrementally.
Leave ordinary core modules and command builds independent of component tooling.

Extend the existing pinned Git graph only after local builds work.
Move the current JSON lock to a deterministic versioned S-expression when extending its schema.
Include transitive WIT inputs and content digests, verify offline and reject altered or missing files under `fetch --locked`.
Keep network access confined to explicit fetching.

#### 3. Multiple runtimes and host implementations

Keep Wasmtime as the default and make runtime selection a launch option.
Record the requirements of the final artifact after tree shaking.
Distinguish core modules, commands and components, required Wasm features, imported interfaces and host grants.
A world declares requirements and never grants authority.
For prebuilt artifacts verify actual imports against policy before instantiation.
Reject unsupported features, missing providers and denied grants with a precise diagnostic.
Never silently switch runtimes or broaden permissions.

Qualify each engine version and execution mode separately.
For deterministic results compare the same validated bytes and inputs across at least three independent engines when available.
Count different modes of one engine as a single implementation.
Treat a two-to-one split as a lead and check it against the specification or an independent calculation.
Record unsupported features separately from incorrect results.
Start with pure modules and compare checksums, traps, GC allocation, tail calls and nested collections against independent expectations.
Require denial tests before enabling I/O.
Measure startup, warmed throughput, memory and distribution size separately.
Keep engine-specific compiled caches private to a compatible engine, configuration and architecture.

Use `host/` for native providers and runtime adapters once a custom interface needs one.
Try a Rust component host first and evaluate Zig for a small C ABI adapter if it reduces deployment cost.
Share contract tests across providers and keep existing command hosts working during evaluation.
Prefer standard WASI interfaces where available.
Keep custom interfaces narrow and explicitly versioned.

#### 4. Interactive applications

The [motion package](pkg/physics/motion.dx) uses standard SIMD to advance four independent points per batch.
The [headless replay](app/README.md#replay) checks the state after a fixed number of steps.
Keep the [scalar comparison](bench/README.md#fixed-step-motion) and bitwise checks as the simulation grows.
Use SIMD for independent work such as integration and bounding box tests.
For contact constraints, batch only updates with disjoint writable bodies and preserve deterministic ordering between batches.
Check partial batches, shared contacts and the cost of packing before choosing a layout.
Add a thin window and input provider before GPU rendering.
Evaluate GTK bindings in `pkg/gtk` separately from a graphics package.
Keep handles scoped to their host and test cleanup, denied access and frame timing.
Use the first playable example to decide how much collision detection and rigid-body physics belongs in a reusable package.

## Milestones

Development velocity is a project-wide goal alongside WebAssembly coverage, type soundness and WasmGC runtime quality.
Spend time early on improvements that shorten a recurring edit–check–run cycle.
Measure representative changes before and after, prioritizing time to the first useful failure and time to a verified milestone.
Use the same behavioral assertions for focused runs and full conformance.
Batch related changes for the broad run and retain negative cases, cross-module checks and executable round trips.

Each row has an observable exit condition.
Implement one feature family at a time and test its supported behavior, diagnostics and runtime results.

| Area | Working milestone |
|---|---|
| Typed scalar functions (landed) | Factorial compiles, runs and rejects a non-boolean condition. A forward call resolves to the intended function. |
| GC records and lexical bindings (landed) | Pass a nominal record between functions, bind an inferred local, read and update a mutable field and reject an invalid field or mutation. |
| Algebraic data and matching (nested constructor patterns landed) | Represent an enum, destructure payloads with exhaustive matches and run a recursive list traversal. Reject a missing case. |
| MoonBit-style polymorphism (initial milestone landed) | Instantiate a generic enum and function at two types, infer arguments from calls and diagnose inconsistent substitutions. Check trait implementations, bounds and method resolution with generic equality. |
| Higher-order functions and errors | Run a capturing closure through a function-typed parameter. Type-check and execute typed raises, propagation and handlers. Cover package visibility, methods and signature checking across modules. |
| Scalar and control coverage | Cover all integer and float widths, conversions, multiple results, loops, branches, blocks, tail and indirect calls. Compare signedness, traps and result values with executable WebAssembly fixtures. Preserve literal precision across widths. |
| WasmGC and module coverage | Cover recursion groups, subtyping, arrays, nullability, casts, function references, tables, globals, imports/exports, memories and segments. Validate representative positive and negative modules with a Wasm validator. |
| Remaining instruction and proposal coverage | Exercise exception handling, bulk memory, memory64, multiple memories, SIMD, atomics, stack switching, wide arithmetic, hints, custom pages and opt-in extensions. Check each family’s feature flags and validation behavior. |
| Binary and tooling parity | Exercise assembly, validation, decoding and reverse conversion through the standalone toolchain. Round-trip dX, WAT and Wasm fixtures with metadata. Cover source diagnostics, recovery, source maps, editor and CLI workflows with acceptance cases. |
| Standard library and packages | Grow from option, result and collections into iterators, text, bytes, numeric conversions, ordering, maps, sets and parser utilities. Exercise each module from a client. Add source modules, visibility and package dependency resolution as the library requires them. |
| [Organization and website](#organization-and-website) | Rebuild the toolchain from a fresh `dialect-x/dx` checkout, pass integration checks with pinned `pkg` and `app` revisions and serve tested examples over HTTPS at `dialect-x.com`. |
| [Row-polymorphic host effects](#row-polymorphic-host-effects) | Infer a shared effect variable for a helper and its callback and specialize it independently at each call across a library boundary. |
| Performance and verification | Track compiler time, emitted binary size and execution time on fixed workloads as the compiler and library grow. Use the [WasmGC baseline](bench/README.md) to compare changes under the same workload. Verify a scalar lowering rule and a library law. The [integer widening proof](verify/arithmetic.md#integer-widening-proof) covers the scalar rule. The [list constructor laws](verify/laws.md#list-constructor-laws) cover the library milestone. |

Track each feature with its dX spelling, validation rules and executable tests.
Exercise optional WebAssembly proposals with a runtime or validator that supports them.

## Organization and website

[dialect-x/dx](https://github.com/dialect-x/dx) is the authoritative repository for compiler development and releases.
Keep a single authoritative branch for each project and publish releases only at milestones.
The [pinned seed](tools/seed.mjs) and latest toolchain downloads come from this repository.
The bootstrap package identifier is independent of the repository URL.

Write the user-facing changes, runnable examples and migration guidance in `releases/vX.Y.Z.md`.
Check the examples against the packaged CLI outside the checkout.
The publish job uses the matching file from the tag and falls back to generated notes if it is absent.
Run the [compiler milestone workflow](.github/workflows/compiler-release.yml) manually to verify packaging and clean bootstrap before tagging.
When changing download locations, verify the original tag object and all release files, including both checksums.
Exercise [release tests](tests/release.mjs) and rebuild a fresh checkout from the public download before retiring the old location.

1. Extract `pkg/` and `app/` into `dialect-x/pkg` and `dialect-x/app` once core CI runs independently.
   Keep minimal compiler fixtures in the toolchain repository.
   Use sibling checkouts named `dx`, `pkg` and `app` for development and pin revisions for integration CI.
   Run the package tests, replay and outline commands, both benchmarks and all three component builds from a fresh workspace.
   Keep WIT in `dx/wit` and grant the shared workspace explicitly.
   Update cross-repository links, manifest paths, license files and release checks before removing the original trees.
2. Build a static site for `dialect-x.com` with the [dX documentation renderer](pkg/README.md#generating-an-api-page).
   Start with a language overview, installation, runnable examples and a searchable standard library index.
   Check links and examples in a preview and test the Pages deployment at its default URL before the DNS switch.
   [Verify the domain for the organization](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages) and [configure it on the Pages site](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) before pointing web traffic there.
   Check HTTPS, the canonical URL and redirects once DNS resolves.

## Self-hosting

The dX compiler can rebuild its [standalone command and in-memory compiler](compiler/lookup.dx).

Keep compiler sources compatible with the supported seed until a replacement passes the transition criteria below.

A fresh checkout needs one compatible WasmGC seed for its [first build](README.md#bootstrap-the-standalone-compiler).
Subsequent builds can use the local compiler.
Use the pinned release for the launcher and CI so a later release cannot change the result of checking out an older commit.
The standalone bootstrap helper uses the latest release when invoked without a local seed.
Keep local seeds usable offline.
Keep repeated builds and byte comparisons in verification.
Run `tests/commands.sh --compiler FILE.wasm --timings` to exercise the portable commands and mapped traps with the rebuilt command.
Select `launcher build-session search search-cache select source-ranges git-graph git-libraries source-map arithmetic-map` to check the standalone tools without rebuilding the compiler.
Select `libraries` for sibling workspace grants, local dependency edits and diamond imports.
Select `tree-tools test-report completion format-errors` for tree adapters, dependency inspection and scripting tools.
Select `command-references` to execute compacted commands with callbacks, tables, global aliases and host imports.

Select `command-exports deps type-query` for standalone export, dependency and editor checks.
Select `check-edits` for cache reuse, suggestions, propagation, annotations, specialization growth, associated types and derived traits.
Select `callback-edits` for local functions, constructors, bindings, exits and private results or `pattern-edits` for pattern changes.
Select `project-edits` for dependency changes, default arguments, recovery after invalid imports and the final request at end of input.
Use `--jobs 1` for a serial command run or `--list` to see the available groups.

On Linux x86-64, add `--native` to the `--compiler` run to exercise embedded commands, process execution and capability grants.
Run `tests/run-wasm.sh --compiler FILE.wasm` for the complete standalone Wasm suite, including file imports, diagnostics and recovery.

Run `node tests/bootstrap.mjs SEED.wasm --native` to exercise the Wasm and command suites with a clean rebuild.
For a release built from an older seed, add `--save-command FILE.wasm` and pass that verified command to `tools/release.sh`.
The first build can still reflect the older compiler's code generation.

The primary CI job uses the same pinned command as a fresh checkout.
Change the version and digest together after verifying a milestone release against a clean local build.

Migrate pure behavior tests to named dX suites and retain host tests for independent oracles, wire formats, interop and process behavior.

Track the compiler build and the default toolchain separately.
Verify the build from a clean source tree with a trusted Wasm seed.
Run `./dx test --compiler dx.wasm compiler` and compile every example with that build.
Exercise the ordinary launcher from a fresh checkout without cached artifacts.
Cover build, run, test discovery, checking, type and definition queries, dependencies and source tools.
Check the full conformance suite including failing programs, diagnostic locations and host behavior.

Reserve version tags for deliberate milestones such as a working compiler transition or a substantial improvement to scripting.
The [release workflow](.github/workflows/compiler-release.yml) builds a candidate on manual dispatch and publishes only on a pushed `vMAJOR.MINOR.PATCH` tag.
The verification job builds from the pinned seed and compares two independently packaged copies of the same candidate.

The candidate discovers and executes every suite, including compiler internals and features in `tests/standalone/` that the reference cannot parse.
Publication requires the Linux Wasm and command suites plus the Apple Silicon installation and execution checks.
The Linux jobs run in parallel on the same downloaded candidate.
One reproduces the compiler byte for byte and runs the Wasm checks while the other tests the downloaded compiler in an isolated checkout.
The native checks use the checksum-verified Wasmtime C API SDK.
A separate job downloads the seed and the toolchain archive and verifies both checksums in a fresh checkout.
The [archive test](tests/release.sh) compares the bundled compiler with the seed and exercises a separate project through `PATH`.
It checks source tools, resident editor queries, repeated module builds, Wasm output, cache removal and a native build that runs without tools on the search path.
The workflow publishes `dx-tools.tar.gz` alongside `dx.wasm` and their SHA-256 files.
Downloads from the latest release channel check `dx.wasm.sha256` before execution.
The [bootstrap test](tests/bootstrap.mjs) requires that candidate to reproduce its own bytes.
It then builds every example in the clean checkout, runs a mapped greeting and executes the source and documentation suites.
The published `dx.wasm` is the tested standalone compiler command.
The [bootstrap tool](tools/bootstrap.mjs) also accepts a trusted in-memory compiler with the current adapter interface and no host imports.
It builds the WASI command by default or the import-free adapter with `--module`.
An in-memory seed needs only Node.js for either output.
A command seed runs under Wasmtime with a temporary copy of the dX sources.
The launcher uses the command format at `lib/dx.wasm`.

Run `tests/commands.sh --compiler FILE.wasm script` to check external scripts with the selected command.
The [script checks](tests/script.mjs) exercise host access, effect bounds, deep expressions, mapped traps and position queries.

The [bootstrap test](tests/bootstrap.mjs) starts from a trusted command such as `lib/dx.wasm`.
The first build can differ from later builds when the seed predates a change to the emitter.
The second and third commands must match byte for byte.

The `build` query selects a public, nongeneric `(fn main [] unit/T ...)` and exports a nullary `_start` wrapper that drops the unit result.
The wrapper is separate from the initializer that sets up shared literal data.
The `emit` query preserves the requested function names and signatures.
The rebuilt command [emits a seed](tests/seed.mjs) with `./dx build --module compiler/adapter.dx`.
The [host interface](compiler/adapter.dx) and the CLI share [source preparation](compiler/pipeline.dx) and [function emission](compiler/build.dx).
The [JavaScript binding](tools/in-memory.mjs) accepts source snapshots and returns Wasm bytes or a diagnostic.
Omitting the names uses the same module exports as `./dx build --module`.
Passing a nonempty list selects those functions in order and retains their dependencies.
The compiler and each fixed snapshot expose `compile` for modules and `buildCommand` for WASI commands.
The latter uses the same entry validation, reachable functions and `_start` wrapper as a file build.
The same interfaces expose `check`, `typeAt` and `definitionAt` without emitting code.
Checks validate all declarations, explicit exports and test bodies through the same pipeline as the standalone checker.
Position queries use one-based Unicode scalar coordinates and report definitions relative to the source workspace.
The [editor comparisons](tests/editor.mjs) replay edits against the resident checker and independent in-memory snapshots.
Each snapshot caches up to 64 immutable replies by operation, entry, standard library setting and position.
On a miss it reuses one prepared graph and symbol index for the active entry and standard library setting.
A new checking pass starts with its own inferred results and optional cursor.
Builds prepare their own graphs.
An edit requires a fresh snapshot.
The [host checks](tests/in-memory.mjs) cover independent snapshots, library access and recovery from rejected inputs.
The clean bootstrap compares command bytes and executes the result with an argument supplied by the runtime.
The same module supplies source tables, loader callbacks, export names, UTF-16 conversion and result access.
Its fixed 64 KiB memory transfers UTF-16 code units and signed 32-bit offsets in little-endian order.
After all pages arrive, the adapter validates the complete string and seals the packed buffer against further writes.
The binding reads UTF-16LE replies in chunks of at most 8,192 code units and copies compiled bytes into independent `Uint8Array` values.
A [fresh Node process](tests/self-host-check.mjs) loads the saved module and sources from a temporary directory with an empty `PATH`.
That module reads the same compiler and library sources through a callback and emits a second generation using the declared module interface.
The second generation repeats that build with the same declared functions and memory.
All three modules must be byte-identical and have no host imports.
The final module builds `compiler/lookup.dx` from memory and must reproduce the standalone command that emitted the first module.
The final generation must observe edits and deletions at the same path, report errors at the expected locations and compile a valid program again.
The host checks compare declared and selected exports on a separate module whose bytes span multiple pages.
The [tool checks](tests/compiler-tools.mjs) verify diagnostics against the same fixtures through the command and its rebuilt adapter.

The rebuilt compiler also compiles the pure `sexp/json-view` function used by [the JSON adapter](tools/json-sexp.dx).
The test supplies a small result reader and the actual standard library.
It checks that no host imports survive and compares output and status with the production command on the scanner corpus, duplicate fields, malformed JSON and excessive nesting.
The rebuilt compiler also emits the command’s `main` with the WASI imports for reading, writing and exiting.
The parent process runs it in Wasmtime and compares output, error messages and exit status with the production command.
The inputs include a four-byte UTF-8 scalar spanning two 4096-byte reads.
The standalone compiler also builds the JSON command with `_start` and [find-files](tools/find-files.dx) with real directory access.
The directory check exercises suffix filtering, nested paths and hidden files.
The rebuilt command compiles [the test catalog](tools/test-report.dx) from its actual source graph.
The test compares CSV output, filtered names, a group description and a failed lookup with the production command.
The rebuilt [measure](app/measure.dx) and [greet](app/greet.dx) commands exercise derived enum choices, including defaults, completion and invalid input.
The rebuilt [scale](app/scale.dx), [in-range](app/in-range.dx) and [json-total](app/json-total.dx) commands must match the production CLI on output, diagnostics and exit status.
The [time command](app/time.dx) measures a deterministic 2.5 ms interval with no real clock or child process.
A successful child fails the time limit only when the elapsed duration exceeds it.
A nonzero child status or signal takes precedence over a timeout.
The process host checks the encoded program and Unicode argument before returning an exit status, signal or error.
The [extension](app/extension.dx) rejects invalid lengths, malformed UTF-8 and an oversized result without losing the input.
An encoded result can fill the entire page.
The release check compiles every example command with the same rebuilt compiler and validates its WasmGC output.
The rebuilt [location command](tools/locate.dx) reads source maps through a derived record decoder.
Its comparisons include Unicode filenames, invalid JSON, an invalid array member, a missing field and an integer outside the signed 32-bit range.

The [test declaration reader](compiler/test-case.dx) turns entry-file tests into private function definitions with their original body forms.
Standalone `check` validates these bodies without emitting code or running them.
The type and definition queries inspect test expressions and seed references without exposing generated function names.
The [test compiler](compiler/suite.dx) exports the same declarations for execution.
Each exported `dx.test:NAME` returns a boolean and optionally accepts one signed 32-bit seed.
The `dx.tests` custom section stores four little-endian 32-bit words per test in export order.
The first two delimit the body by UTF-16 offsets with an exclusive end.
The last two give the one-based line and Unicode scalar column where the body starts.
The `test-list` query returns the export name followed by these same four numbers.
The runner slices the source to show the expression on failure.
Imported tests stay out of the suite.
The [test runner checks](tests/self-host-suite.mjs) compare the recursively discovered `*.test.dx` files with the listing and match the listed names to execution results.
An empty test module exports nothing and carries one empty range section.
Invalid declarations and a deeply nested callback with insufficient type information must fail within the timeout without emitting partial Wasm.

The runner pads each example with blank lines and sends it over stdin with `--test-block`.
The document path supplies the diagnostic label and import directory.
A reader scan ignores examples without top-level tests, including incomplete fragments.
An unfinished test still reaches the parser.
For a final primitive numeric or text equality, the generated module records both operands on failure without evaluating either twice.
Text comparisons expose length and UTF-16 code unit readers so the runner can quote the differing excerpts.
Only test modules with observed text comparisons need these readers.
The compiler recognizes a final `equal/same` comparison by its resolved definition, including aliased imports.
They preserve argument evaluation order and call the selected equality implementation once.
On failure they report integers, booleans and text directly and render other values through `text/of` when its bounds hold.
A missing renderer leaves the test expression and source location intact.
The standalone compiler checks explicit local annotations in `let` and `let/*` and passes the expected type into generic initializers.

The [source range adapter](compiler/span.dx) reports written forms in closing order to the selector and bracket repair tool.
It uses UTF-16 offsets so the host can slice the original source without translating byte offsets.
The standalone reader passes ranges directly to structural editing tools.
[Form output](.claude/skills/dx/references/commands/select.md) lets one query feed another or supply a batch of tagged records to `sexp/try-read-many`.
The same compiler builds the [repository search scanner](tools/search.dx) and compares its hits with `./dx search` on the scanner source.
Only the hit callback survives when the host requests scanning and path transfer.
A second module exercises directory traversal with a simulated directory tree.
It imports the listing and visit callbacks and omits the scanner’s memory and hit callback.

Run `node tests/signatures.mjs --associated --quick` for associated type constraints, projections and callback inference.
Omit `--quick` to compare the same emissions and diagnostics with the self-built compiler.
Run `node tests/signatures.mjs --items` for broader coverage of methods, expressions and data layouts.
Run `node tests/signatures.mjs --exports` for export visibility, shared helpers, destructuring, host functions, linear memory, WASI and reader interop.
Run `node tests/signatures.mjs --emit` for [emission comparisons](tests/signatures.mjs).
Each emission request runs in a fresh dX command built from the checkout and in one shared [rebuilt compiler](tests/rebuild.mjs).
Compare the emitted bytes or diagnostic before using the rebuilt output for execution checks.

The entry takes a relative path, a source loader, an array of function names and a flag controlling standard library imports.
It returns `(result/T byte-array/T text/T)`.
A successful result contains a WasmGC module exporting the named functions in request order.
Provide at least one public function and use each name once.
A missing, private or duplicate name fails the entire request.
The loader receives paths and returns source text or a diagnostic.
It determines which inputs are available to the compiler.

The original bootstrap baseline was `3a70758`.
The [reference snapshot](.claude/skills/dx-compiler/references/migration/wasm.md#reproducing-the-reference-checks) at `5b85825` on `bootstrap/moonbit` preserves the compiler, standard library and checks together.
Keep that branch available for independent bootstrap fixes.
Develop on `main` and check that a fresh checkout can build with a compatible seed.
When changing the compiler’s own syntax, verify a working bootstrap path before adopting it throughout the compiler.

### Current reader

The [dX reader](std/reader.dx) returns a document with two views.
`written` holds one form per source range, children before parents.
`roots` holds the expanded trees.
Brackets introduce `list`.
Braces introduce `map` or `:fields` according to the enclosing expression.
A field pun produces two symbol occurrences sharing the keyword’s span.
Synthetic heads point to the opening delimiter.
Numbers carry both the original lexeme and its binary64 value.
Invalid JSON number spellings such as `01` remain symbols.

Run `./dx run compiler/range.dx < std/reader.dx` to inspect half-open UTF-16 ranges.
Add `--values` after the filename for the expanded tree in parent-first order.
Each JSON row starts with the start offset, end offset and kind.
Groups include the opening code unit and child count.
Numbers include the lexeme and the signed decimal representation of the 64 bits as a string.
Diagnostics count Unicode scalar columns from one and treat CRLF as one line break.

Run `tests/commands.sh source-ranges` to compare written ranges with the reader host and test expanded forms, numeric bits and diagnostics.
Reader acceptance alone does not establish that a program type checks.

### Source modules and lookup

[Module collection](compiler/module.dx) separates the entry module and inline namespaces.
Each owns its debug name, explicit export setting, import bindings and declarations.
Repeated imports remain separate occurrences.
Bindings and declarations retain the original reader forms in source order within each collection.

The [declaration index](compiler/symbol.dx) records function, type, trait and global names separately and keeps their name tokens.
[Lookup](compiler/lookup.dx) resolves local and alias-qualified names on stdin or in the local import graph.
Pass several names to share a source graph and declaration index.
Answers appear in argument order after every query succeeds.
The [source loader](compiler/source.dx) accepts a read callback, tracks each module’s physical source and visits shared dependencies once.
With `--entry` and `--std` it follows standard library imports under the directory grant.
Pass `--library` to the standalone command to resolve imports through `dx.lib` beside the entry file.
See [lookup commands](.claude/skills/dx-compiler/references/lookup/declarations.md).

The [function checker](compiler/function.dx) uses [type resolution](compiler/signature.dx) to check written signatures, including generic parameters, callbacks, arrays, named types and aliases.
It keeps the original use and declaration tokens and expands aliases in their defining scope.
It checks the requested header only.
Scalar and vector defaults share the literal reader used by ordinary expressions.
A continuation signature shares its input and native result syntax with `FnRef` and has a distinct heap type.
Run `./dx test compiler` and `tests/commands.sh signature-queries tree-tools type-query source-ranges` for compiler and editor checks.

The [body checker](compiler/body.dx) builds a typed expression tree for one explicitly annotated function.
It retains binder and declaration identity through shadowing, imports and aliases.
It handles literals, references, conditionals, sequential bindings, a subset of operators and calls to named functions and callbacks.
The [inference module](compiler/inference.dx) specializes generic calls independently, using positional arguments first and an expected result for remaining variables.
Explicit calls such as `((vector/create Form))` resolve written types in the caller’s scope.
Each `_` introduces a separate inference slot, including inside a larger type.
Each function reference in the typed tree stores its definition and ordered type arguments.
A plain unannotated binding of a generic function retains its declaration through alias chains and shadowing.
Each [call or callback use](tests/generic-apply.test.dx) specializes the declaration independently and checks the resulting trait requirements.
A partially known callback signature can supply enough information to infer the remaining types, as in [the vector cursor test](tests/vector.test.dx).
An unused alias requires no concrete instance.
A written function type fixes one signature.
Lambdas can capture outer bindings, mix explicitly typed and inferred parameters and declare or infer the callback result.
Body annotations share the enclosing function’s generic binders and may use private types visible in that namespace.
The [array checker](compiler/array-type.dx) and body checker handle literals, repetition, length, reads, writes, filling and copies between arrays of the same element type.
An alias of `std/array` also qualifies the built-in array type and operations.

A [body query](.claude/skills/dx-compiler/references/lookup/body.md) checks the selected body against its declared result and uses only the signatures of functions it calls.

A nested call can use its enclosing result type or a later argument to resolve missing type arguments.
A callback may know a record or enum declaration before its type arguments are known.
The checker uses the fields or payloads to infer the remaining arguments.
An unhinted `if`, `match` or `catch/all` can defer a constructor, callback, empty array or explicitly partial call until a sibling supplies a type.
Enum cases can supply complementary type arguments even when no single case determines the full result.
A generic factory returning a record or enum can share its partially inferred result with sibling branches.
This includes aliases that reorder the arguments of the underlying type.
A bare result variable alone cannot identify a record or enum family.

An [array literal](tests/array-literals.test.dx) can delay a generic factory, anonymous record, callback or nested literal while looking for an element type.
An exit cannot determine the element type of a literal.
The checker retains the written order of the elements so an exit prevents later side effects.
A `do` sequence with an unconditional exit supplies no input type to a later callback.
The checker first checks an unreachable tail independently and retries with a hint only when it needs more type information.
See `stop-in-prefix` and `stop-in-arm` in [the partial local tests](tests/partial-locals.test.dx).
A strict scalar operation or eager `select` evaluates its operands in order up to the first exit.
Short-circuit `and` and `or` can skip a later exit.
When an argument exits before a named call, the declared result can still type a local binding or constrain an enclosing argument.
The backend evaluates arguments up to the exit in written order and omits the call.

A [private function](tests/private-results.test.dx) can leave its result type or individual result arguments open with `_`.
The checker combines explicit returns and fallthrough in the defining scope before specializing generic calls.
A written result breaks a cycle of forward calls.
Public signatures still require complete results.
A lambda collects its own returns independently of the enclosing function.
A concrete `raise` or unmapped `try/result` can supply the missing error type of a success constructor.

Local annotations and `as` expressions can infer independent holes from the value and provide known parts of a callback, record or enum type to it.
The checker follows reordered aliases and checks the resolved type before erasing the ascription.
A [partial local annotation](tests/partial-locals.test.dx) can supply a nested argument of a generic call.
Repeated parameters can combine complementary fields through a reordered alias.
Global initializers and active segment offsets require complete ascriptions.
An offset annotation resolves in the segment’s namespace and must match the target address width.
Checking an annotation preserves the restrictions on negative offsets, literal words and immutable reads.

[Sibling lambdas](tests/lambda-results.test.dx) can exchange parameter and result information.
For example, one branch can name a parameter type while the other uses that parameter to determine the element type of an empty array.
[Nested choices](tests/callback-results.test.dx) can pass a partial callback result to an enclosing conditional, match or exception handler.
For example, one choice can determine the success type of a result while another determines its error type.
Named calls in later `let/*` initializers or the final expression can also constrain an earlier callback through a visible alias.
The checker looks through simple arithmetic, conditionals and sequences for this evidence.
The dX backend preserves `if/likely` and `if/unlikely` predictions on the emitted Wasm `if` instructions.
[Branch offsets](compiler/binary.test.dx) include the local declarations and the final widths of call indices.
An [array literal](tests/partial-arrays.test.dx) can combine a partially written element type with information from the enclosing array type and its elements.

An [immediately applied lambda](tests/immediate-apply.test.dx) infers inputs from its arguments, including discarded values and destructuring patterns.
Explicit inputs can guide those arguments while the enclosing result guides the body.
A [partial callback ascription](tests/partial-ascriptions.test.dx) can supply further constraints through an alias.
The checker can defer a local lambda until a call or callback parameter supplies its missing inputs.
It checks arguments in the caller’s scope and keeps the original lexical scope for the lambda.
Unannotated local parameter projections can specialize at direct calls, through `apply` and as callback arguments.
A direct projection evaluates every argument once in source order and keeps the selected value on the Wasm stack.
[Local compositions](tests/lambda-inputs.test.dx) can connect the result of one callback to the input of another.
For example, `(lambda [x f g] (g (f x)))` can infer the input of `g` from the result of `f` even when both callbacks are inline.
Repeated calls to the same parameter share a signature and each call evaluates separately.
A returned lambda can delay one or more stages while capturing earlier arguments.
A callback and its plain aliases share one closure per binding and concrete signature.
Storing or comparing the callback requires a single signature.
The same specialization machinery handles simple parameter forwarding to generic functions and constructors, including [array defaults](tests/array-defaults.test.dx) and [omitted fields](tests/optional-fields.test.dx).
Captured callbacks retain one signature.
Forwarding lambdas use the target’s labels and optional payload types to guide arguments in caller order.
Local helpers that forward parameters to array primitives can specialize across element types.
A copy helper shares the element type between source and destination even when the source is an empty literal.
A direct field getter or setter can specialize a partially annotated receiver at each use.
A setter takes its value from the other parameter and evaluates arguments in written order.
Each use still checks the concrete field type, visibility and mutability.

The [argument planner](compiler/call.dx) resolves direct calls with positional and labeled arguments.
The checker visits supplied arguments in written order and retries operands that need evidence from a sibling.
A fixed callback signature can clarify an earlier unresolved reference without replaying a completed argument.
Each typed argument retains its destination slot, label token if present and value in evaluation order.
[Defaults](compiler/default.dx) share declaration checking with record fields.
Omitted arguments use literal, empty-array or nullary enum defaults after specialization.
A direct optional argument supplies the payload and receives one `Some` wrapper.
Omission supplies `None`.
Calls via `apply` or function values require the full stored types.

The [record checker](compiler/record.dx) resolves fields in the defining namespace and preserves both the declaration and use tokens.
Writes with `set` require a mutable field, check the value against its specialized type and return `unit/T`.
Positional and named `new` expressions can specify type arguments or infer them from the expected result and initializers.
Named construction and `with` copies keep explicit values in written order, even when a later field determines an earlier callback’s input.
The checker supports optional fields and [literal and empty-array defaults](compiler/default.dx).
The comparison suite includes `pair/make`, `body/arrow`, `source/location` and `body/error`.

The [enum checker](compiler/variant.dx) resolves cases for explicit and contextual `variant` expressions and nullary field defaults.
It preserves declaration and use tokens, the case index and specialized payload types.
Generic record and enum constructors can infer omitted arguments from context and payloads or fill individual `_` slots.
The checker handles the recursive `list/prepend` constructor and `list/empty`.

The [pattern checker](compiler/pattern.dx) handles enum, boolean, i32 and text patterns, including aliases, wildcards, guards and `:or` alternatives.
Directly nested groups such as `(:or (:or 1 2) 3)` form one ordered sequence of choices in the self-hosted compiler.
Every group requires at least two choices.
The checker reports a redundant choice at the original leaf and keeps alternatives in separate payloads independent.
Only the first matching choice supplies bindings and a false guard advances to the next arm.
Each alternative keeps its own binding tokens.
The guard and body refer to the first alternative’s tokens after the checker verifies matching names and types.
The checker resolves `text/Display` for formatted values, including receivers with a generic bound.
The [match checker](compiler/match.dx) translates typed patterns into [coverage rows](compiler/coverage.dx) and reports redundant choices and missing cases.
The [function checker](compiler/function.dx) can resolve destructured parameters without depending on match coverage.
The dX checker now checks `list/head`, `list/fold`, `option/value-or`, `option/filter`, `result/map` and its own `coverage/specialize` and `coverage/useful` functions.

Text patterns compare decoded contents.
For a particular string, coverage considers matching literals and wildcards.
Only wildcard rows can cover strings absent from the patterns.

Record patterns bind fields in written order.
Coverage compares them in declaration order and treats omitted fields as wildcards.
Array patterns match an exact length or a prefix ending in `:rest`.
The suite compares all eleven [module collector](compiler/module.dx) bodies and all nine [source loader](compiler/source.dx) bodies with the bootstrap.

The [trait checker](compiler/trait.dx) checks explicit and inferred function arguments and generic function references against declared bounds.
Each bound retains the type parameter and trait declaration identities.
The checker follows `:extends` in the declaring namespace and accepts evidence from the caller’s bounds or matching implementations.

A generic bound such as `(C (Cursor (Item A)))` can constrain a direct or inherited associated type.
The checker attaches the equality to the trait that declares the item.
A known receiver supplies evidence for earlier type variables and holes in written arguments.
If an independent value appears first, the subsequent receiver must satisfy the resulting equality.
If the receiver appears first, its item constrains the later value, including when labels reverse the parameter order.
The checker also uses the expected result to guide callback inputs and compares the final specialization with the receiver’s definition.
A generic caller can forward evidence from a constraint on its own receiver.
The checker diagnoses duplicate associated declarations, missing or repeated definitions and unknown or conflicting constraints.

A [projection](tests/projections.test.dx) such as `(type/of Read Item T)` keeps the declaring trait and receiver binder until the item is known.
A fixed equality supplies the item immediately, including when a generic function forwards its receiver to another function.
A concrete projection checks the implementation’s bounds before resolving the member in its defining namespace.
The receiver determines the item, while an item alone cannot identify the receiver.
The checker visits later bounds first so that a chain of equalities can supply earlier parameters.
An earlier callback can wait for a later receiver without changing the order of evaluation.

A `method` call can use a declared or inherited trait member with a `Self` receiver and associated types in subsequent parameters or the result.
A `method/static` call selects a declared or inherited static method using a written type, a bounded type parameter or `_` inferred from the expected result.
The type selects the implementation without occupying an argument slot.
The checker distinguishes the two call forms even when a static method takes no arguments.
For [inherited methods](tests/default-method.test.dx), the most specific declaration determines which implementation supplies the method.
Unrelated declarations of the same name are ambiguous.
The checker validates a method’s default function against an abstract receiver even if the implementation overrides it.
An omitted receiver or [static method](tests/static-methods.test.dx) specializes the declaring trait’s helper at the entire concrete receiver type.
[Generic methods](tests/generic-methods.test.dx) infer their own type arguments after the receiver and check their bounds independently.
A [default method](tests/transfer.test.dx) can use a parent’s associated type in a method parameter’s bound.
The [UTF-8 stream](std/utf8.dx) supplies the result of `iter/Cursor.next`.
The [map implementation of Lookup](std/lookup.dx) uses separate key and value types.
The [program checker](compiler/program.test.dx) checks trait declarations even when no implementation or call uses them.
It resolves method signatures against an abstract `Self` and checks receivers, duplicate names and inheritance cycles.
A direct associated type shadows inherited names.
Two distinct inherited declarations with the same name conflict only at an unqualified use.
A diamond that reaches one declaration twice is unambiguous.

The checker rejects unknown traits, unknown or repeated method labels and missing target functions.
The standalone compiler checks target signatures at the implementation using the receiver, associated types and method parameters.
A signature mismatch points to the written target name.
When an implementation or default function adds a trait bound, the diagnostic names the method’s declared type parameter and the extra trait.
Renaming a parameter in the implementation leaves the declaration’s name in the message.
An implementation that adds an associated type constraint points to the method label and names the extra constraint.
The standalone checker verifies each parent on the full receiver even for an unused implementation.
Parent implementations can appear later.
Only bounds on receiver parameters can establish a parent requirement.
A closed type alias selects only its underlying specialization.
The emitter selects a unique explicit implementation and checks its specialized signature before calling it.
A structured receiver such as `(array/T (array/T A))` binds variables in first occurrence order as declared by `:params`.
Fixed components and repeated variables must agree with the entire receiver after substitution.
The implementation function takes receiver variables before method variables and cannot strengthen the method’s bounds.
The standalone compiler [checks overlap](compiler/overlap.dx) once per implemented trait in the local graph.
It compares explicit receivers after alias expansion and keeps type parameters distinct by declaration.
A shared receiver must satisfy every position with one finite substitution.
A scalar result parameter cannot stand for an empty or multiple-result vector.
The [overlap tests](compiler/overlap.test.dx) exercise both declaration orders and distinguish nominal types across namespaces.

The [derivation checker](compiler/derive.dx) resolves standard `Eq`, `Hash`, `Ord`, `text/Display`, `enum/Values`, `default/T`, `json/Encode` and `json/Decode` in the declaring namespace on demand.
Deriving `hash/Hash` or `order/Ord` requires `equal/Eq` on the same receiver even when no caller uses the implementation.
Equality may be handwritten or derived in either order.
A single specialization cannot satisfy a requirement for every instantiation.
Each derived implementation tracks distinct pairs of type parameter and required trait.
Requirements propagate through fields and payloads until recursive declarations stop adding pairs.
The [diagnostic tests](tests/derived-traits.mjs) cover recursive payloads, reordered aliases, repeated fields, independent missing bounds and bounded output for deeply nested applications.
A container can require a different trait than the one being derived, as when equality on a set requires hashing for its elements.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" derived-traits` to check executable cases and rejection diagnostics.
Phantom parameters need no bound.
Mutable fields preclude derived hashing and ordering.
Derived `enum/Values` requires a payload-free enum and returns a fresh array in declaration order.
Derived `default/T` follows only required fields when computing bounds.
After the bounds stabilize, the checker rejects cycles of eager default construction.
The emitter uses the same initializers as ordinary record construction for omitted fields and calls the static trait method for each remaining field.
The emitter generates equality, hashing and ordering for records and enums, including recursive payloads.
[Derived ordering](tests/enum-hash.test.dx) compares cases in declaration order and fields from left to right.
It returns the first non-equal comparison result and skips the remaining fields.
The defaults for `order/min` and `order/max` preserve the left object on ties.
It compares tags before reading payloads and stops at the first unequal field.
Hashing starts at the variant tag or zero for a record and combines field hashes in declaration order with a multiplier of 31.
For a derived JSON record decoder the checker builds ordinary calls to `json/decode-field` in declaration order.
The first failed field stops construction and keeps its path in the diagnostic.
An empty record still requires a JSON object.
A recursive record can contain an array of itself because element bounds participate in the same derivation pass.
[Derived display](tests/derived-display.test.dx) reads each field just before formatting its value in declaration order.
Enum cases without payloads render as their name and other cases render as a parenthesized name followed by their payloads.
The work queue keeps display, encoding and decoding distinct for each concrete receiver.
The [method generator](compiler/derive-form.dx) encodes records in field order and uses the declaring namespace to access opaque fields.
Enums with no payloads decode from strings.
Mixed enums check the tag and arity before decoding payloads at their original array indices.
A case without payloads encodes as a string and a case with payloads encodes as an array starting with its name.

[Trait views](compiler/view.dx) lower to records of closures before ordinary type checking.
The pack function binds the receiver once and all its methods capture that same value.
Generated implementations cover the declared trait and each distinct ancestor.
The declaring trait determines which names denote associated types.
Fresh parameters prevent closed method types from being captured by a view parameter of the same name.
The [view tests](tests/trait-views.test.dx) exercise fixed and generic bounds, callbacks, private views and diamond inheritance.

Integer literals and inclusive ranges share an interval representation with signed 64-bit endpoints.
The subject width determines both the exhaustiveness domain and the Wasm comparison instructions.
Exact `i64/literal` bounds use the same decimal parser as expressions.
Wrapping subtraction and unsigned comparison handle ranges that cross zero, including both signed extremes.
Coverage splits a range where the set of matching arms changes and checks the remaining payload fields at each split.
The dX checker also supports text equality, UTF-16 code unit access, slicing and construction from code units.
It checks the reader’s `separator`, `atom-end`, `comment-end`, `atom`, `field-context`, `advance` and `delimiter` against the bootstrap.

The [propagation checker](compiler/propagation.dx) resolves the standard result declaration through aliases.
The typed tree records the nearest function or lambda return type for `raise`, `try/result` and `try/option`.
It keeps any `:map-error` callback or `:error` fallback on the failure path.
Without a mapper, `try/result` can supply the destination error type to a generic call even when its success type is unknown.
This lets a callback passed to `array/try-for-each` raise an error while the containing function returns a different success type.
With a mapper, only the expected success type guides the operand.
This lets `json/read-as` specialize `json/decode` while converting a decoding error into a read error.
An early exit from `return`, `raise` or `trap` does not determine the type of a sibling branch.
Comparisons include the reader’s `string-form`, `leaf`, `add-leaf` and `scan`.
They also cover `array/try-init` and its recursive helper.

The [program checker](compiler/program.dx) checks functions across a local import graph, including private functions and inline namespaces.
It resolves local type aliases, record fields and enum payloads with the declaration’s own type parameters.
This catches invalid defaults and cyclic aliases in unused declarations while allowing recursive records and enums.
Each typed body retains the signature that supplied its binders.
Single-result `import/fn` declarations have positional parameters and no body.
Multi-result `import/values` declarations require a pair and validate every native result slot even when the function is unused.
Standard imports supply declarations and signatures.
Graph checks skip standard bodies outside the entry namespace.
The standalone launcher preserves the `std/NAME` identity of a file checked directly in the installed standard library.
A project directory also named `std` stays local to that project.
The release check validates each standard module as an entry file so unused helpers receive the same checks as public functions.

The [comparison suite](tests/signatures.mjs) runs the [graph query](.claude/skills/dx-compiler/references/lookup/declarations.md#checking-a-local-import-graph) from `adapter.dx`, `lookup.dx`, `dependency.dx` and `range.dx`.
It compares the resulting declarations with an independent scan of all non-test dX modules directly under `compiler/`.
Each body must satisfy its signature and each signature must match the bootstrap.
This includes `i64/reinterpret-f64` in the range reporter.

The [dX backend](compiler/emit.dx) emits [executable Wasm](.claude/skills/dx-compiler/references/lookup/emission.md#emitting-an-executable-function) directly from checked functions.
It queues all requested monomorphic exports before lowering any body.
It specializes reachable direct calls by declaration identity and concrete type arguments so exports can share helpers.
Finite nested arguments are allowed.
The backend rejects a recursive call that wraps an earlier type argument in another constructor in the same parameter slot.
The emitter checks imported standard-library bodies on first use and reuses the checked definition across specializations.
The reader’s `field-context` and `open-group` now use `std/vector` specialized for `Form`.
The comparison suite passes bootstrap frames into the generated code and reads the resulting synthetic heads back through the bootstrap.

The [binary writer](compiler/binary.dx) shares function types by the ordered Wasm layouts of parameters and results.
`i32/T`, `bool/T` and `unit/T` use Wasm `i32`.
The export boundary normalizes nonzero booleans to one and unit arguments to zero.
The backend stores `i64/T`, `f32/T` and `f64/T` in their corresponding Wasm types.
It emits signed 64-bit literals, integer arithmetic, bit operations and signed and unsigned comparisons.
Both floating-point widths support explicit literals, arithmetic, comparisons, rounding, square root, minimum, maximum and sign operations.
The compiler rounds binary32 literal strings directly at binary32 precision and takes binary64 values from the reader.
Both widths preserve signed zero.
Parameter and record defaults use the same literal decoder as ordinary expressions.
The checker stores the decoded value with the declaration and lowers it only when the caller omits the input.
It supports `array/new-default` for numeric, boolean, unit and nullable reference elements.
Mutable and immutable allocations can infer element types from a result annotation, a local binding or another branch.
An omitted element type in `array/from-elements` preserves the segment type while a written `_` requests inference from the surrounding array type.

[Nullable references](tests/nullable-value.test.dx) use the same heap type as their non-null counterparts.
Use `ref/null` to construct an absent value or `ref/nullable` to widen a present reference without copying it.
Use `ref/is-null` to test for absence.
The operation `ref/require-non-null` traps on null.
A [non-null pattern](tests/nullable-patterns.test.dx) checks for absence before reading fields, inspecting enum payloads or indexing arrays.
After a failed guard, the checker discards exclusions that depend on mutable fields the guard could have changed.

[Runtime type checks](tests/reference-cast.test.dx) can distinguish named records from other namespaces even when they have identical fields.
Use `eq/of-ref` to widen a GC reference without changing identity or nullability.
Use `ref/test` to check the target type and `ref/cast` to narrow the value or trap.
Place `:wasm/exact` before a concrete record, array or native `FnRef` target to reject proper subtypes.
A nullable exact target also accepts null.
A successful exact cast returns `(:wasm/exact T)` for a [record or array](.claude/skills/dx/references/wasm-interop/references.md) or [native function](.claude/skills/dx/references/wasm-interop/references.md#exact-function-references) of type `T` and retains any enclosing `Nullable`.
An exact type can occur in parameters, results, local bindings, casts and checked patterns.
It widens to its ordinary type.
An explicit `as` or binding annotation can give a fresh record or array its exact type when the declared heap matches the allocation.
A function result annotation alone leaves a constructor ordinary.
A stored value of the ordinary type requires a dynamic check before it can fill an exact slot.
Executing an exact check requires Wasm custom descriptors.
Nominal casts require runtime identity for the concrete target, including the components of array and function types.
The entry namespace’s own unmarked nominal records and enums cannot serve as cast targets.
A record or declared array with `:wasm/structural` can serve directly as a target, including under `Nullable`.
Its layout alone cannot identify a containing array or function type for a checked cast.
[Checked patterns](tests/checked-patterns.test.dx) test the type before projecting a payload or field.
A concrete record pattern covers only that type, while `(struct _)` covers the entire struct class.
The other equality reference classes are `array` and `i31`.
[Closures](tests/closure-casts.test.dx) retain their captures when narrowed from `eq/T`.
Native function references use `funcref` and can be narrowed to a concrete `FnRef` signature.

Packed byte arrays support literals, repetition, length, signed and unsigned reads, writes, fill and overlapping copies.
The dX compiler checks [byte-array patterns](tests/byte-array.test.dx) over the unsigned range from 0 through 255.
It checks the length before reading any elements, skips wildcard loads and binds each captured byte as an ordinary `i32/T`.
A failed guard can mutate the contents of an ordinary or packed array through an alias.
The checker preserves length-only exclusions and conservatively discards earlier element constraints that the guard might invalidate.
For an earlier [array or enum alternative](tests/array-patterns.test.dx), the checker considers each top-level `:or` choice separately.
A guard that replaces an array element can make the same element pattern reachable again while leaving previously matched enum tags excluded.
This can lose precision for nested patterns or overlapping prefixes.

The reader’s `maybe-i32` returns a standard option that a bootstrap consumer can inspect directly.
The subset includes integer operations, local bindings, conditionals, short-circuit logic, sequencing, traps, labeled arguments, defaults and tail calls.
A `while` loop requires a boolean condition and a unit body.
Its optional label is visible in the body and can shadow an outer loop label.
A transfer in the condition still targets an enclosing loop.
A `return` exits the nearest function or lambda.
A `leave` targets the nearest matching `block` in the same function or lambda.
Its value and the ordinary fallthrough must agree with the block result type.
[Propagated errors](tests/propagation.test.dx) from `raise` and `try/option :error` share type information independently of successful returns.
A typed `:map-error` callback can supply a missing error type for an `Ok` operand.
The dX backend supports local and imported exception tags with ordered payloads, multiple `catch` or `catch/ref` arms and an optional final `catch/all`.
A captured exception retains its tag and payload across storage and `rethrow`.
A null exception reference traps on rethrow.
An imported exception tag keeps its identity when re-exported, thrown or caught.
Calls inside the protected expression retain their exception handler even in an explicit return.
Wasm traps bypass the handler.
The backend also supports `i64/from-bits` with high and low words in that order.

Named functions and lambdas can destructure nested pairs and records in their parameter lists.
Each pattern takes one Wasm parameter and projects its fields at function entry.
Names must be unique across the parameter list except for `_`.
The surrounding call can supply a destructured lambda input type through a later argument.
A closure that captures a projected field keeps the value from function entry even if the field is reassigned.

Pair and record patterns in `let` and `let/*` evaluate their initializer once.
Pair patterns also work in `match`, including inside enum payloads.
Nested bindings may discard values with `_` and use record field shorthand.
Square brackets require the standard pair type, including through a namespace alias.

Commands retain reachable `import/fn` and `import/values` declarations.
Plain modules retain all declared imports in order.
References to one declaration share a slot and separate declarations keep distinct slots even when the host name and Wasm signature match.
The optional final `:wasm/exact` marker selects the exact function import descriptor from the Wasm custom descriptors proposal.
On an immutable non-null `FnRef` global the same marker requires the exact heap type in the global definition or import.
A local initializer must reference a matching local function, exact function import or exact global.
A read still has the ordinary dX function reference type.
The launcher leaves experimental runtime features disabled.
Host functions returning `unit/T` have no Wasm result and their dX callers receive zero.
The adapter converts any nonzero host boolean result to one.
For multiple results the standalone compiler packs the normalized slots into a dX pair for ordinary calls.
Native re-exports and references share an adapter that leaves the results on the Wasm stack.
Local function indices follow the import section, including targets of `call`, `return_call` and `ref.func`.

The [memory lowering stage](compiler/memory.dx) supports imported and reachable local Wasm32 memories with minimum and optional maximum page counts.
It retains explicit memory exports in the declaring namespace.
An exported local memory in the command entry survives even when no live function accesses it.
Alongside `memory/size` and `memory/grow`, the standalone compiler handles full-width i32, i64, f32 and f64 loads and stores.
Packed integer loads sign-extend or zero-extend to i32 or i64 and packed stores retain the low bits.
The static offset is an unsigned 32-bit integer and the alignment is a power of two in bytes up to the access width.
An effective address beyond the end of memory traps even if wrapping the sum to 32 bits would produce a valid address.
Re-exporting a qualified memory preserves the provider’s memory and aliases observe growth.
Active segments keep their target memory and offset dependencies live.
Named active segments have length zero after instantiation.
A passive segment retains its bytes until the instance runs `data/drop`.
Bulk operations evaluate their operands in order and validate both ranges before changing memory.
An offset can reference immutable i32 globals and combine values with wrapping addition, subtraction and multiplication.
Literal offsets span the unsigned Wasm32 address space.
The WASI comparison runs a compiled `std/cli` byte echo in Wasmtime.

The backend compiles the [namespace collector](compiler/module.dx) and the [source loader](compiler/source.dx).
The loader accepts a callback for reading files and has no direct filesystem access.
The comparison suite supplies the compiler’s own sources through a bootstrap closure and compares the loaded graph with the bootstrap.
It also checks import cycles, standard library resolution, inline namespaces and failure diagnostics.
The generated symbol index separates same-name declarations of different kinds and reports duplicate names with source locations.
The generated checker verifies its own compiler graphs and compares signatures with per-file queries.

The dX backend compiles the full [reader](std/reader.dx) entry `read`, including JSON strings and correctly rounded decimal conversion.
The [comparison suite](tests/signatures.mjs) runs both readers on the reader’s own source and on valid and malformed inputs.
It compares nested groups, written occurrence order, shared form identities, UTF-16 spans, numeric bits and error messages.

The [layout planner](compiler/layout.dx) groups mutually recursive records, enums and arrays by strongly connected component.
It orders each component by the UTF-16 length of the type name and then by code unit.
The [signature checker’s](compiler/signature.dx) `type-params` helper receives syntax trees from a separately compiled parser and preserves the identity of their children.
Expanding generic cycles still produce a diagnostic.

The backend emits `raise`, `try/result` and `try/option`.
It evaluates the operand once and reuses a matching failure object when no conversion is needed.
A changed success type requires a fresh failure of the destination type.
An inline error mapper has its own return boundary and can capture locals.
Named mapper functions are direct calls.
Other mapper values use an indirect call on the failure path.

The dX backend supports `FnRef` signatures with zero, one or multiple Wasm results.
A known native signature or the arguments and result of an immediate `apply` can specialize a generic declaration.
Each native entry uses the concrete parameter types to normalize boolean and unit inputs from the host.
The name resolves to a function declaration even when a local binding has the same spelling.
A native reference needs only the code signature and takes no environment argument.
The backend can compile the integer option in [std/argument.dx](std/argument.dx) with its native conversion callback.

A [native reference](tests/native-results.test.dx) made with `ref/values` exposes a zero-result entry for unit or a multi-result entry for a right-nested pair.
The same function can supply a single pair reference through `ref/func`.
[Receiver matching](tests/native-impl.test.dx) distinguishes these shapes even behind aliases or in arrays.
The checker infers type parameters from individual result slots and verifies the result count again after specialization.
Local and imported function tables support `table/get`, `table/set`, `table/size`, `table/call` and `table/call-values`.
A typed table checks the written call signature at compile time even when the entry is nullable.
For `funcref` and `non-null-funcref`, the written signature determines the Wasm dispatch type.
Null, out-of-bounds and mismatched entries trap at dispatch.
An erased call with result `unit/T` expects zero Wasm results unless the explicit signature declares a single unit slot.
In an active or passive element segment, a bare `import/fn` name with result `unit/T` keeps that zero-result signature in an erased table or an explicitly zero-result slot.
A typed slot such as `(FnRef i32/T unit/T)` requests the dX adapter that returns a unit value.
Use `ref/values` for a dX procedure or a function that returns multiple native results.
The slot expression runs before the arguments and the indirect call reads the entry after they run.
Local tables support nullable reference slots, constant reference initializers and active element segments.
`table/fill`, `table/grow` and `table/copy` use the corresponding Wasm instructions.
Copies can widen reference types and preserve the identity of stored values.
Active segments target local or imported tables using the same table index space.
The compiler retains their target even when no reachable code reads it because initialization can trap.
An active segment can target another namespace’s table while resolving private callbacks and global offsets in its own namespace.
The standalone compiler validates passive segments in their defining namespace and emits reachable segments before declarative and active segments.
An unannotated segment of named functions has element type `non-null-funcref`.
A null entry or global read changes the default to `funcref`.
An explicit annotation can preserve a typed callback signature across table and array initialization.

A `variant/fn` constructor lowers to a lambda with one parameter per payload field.
A callback signature can supply generic arguments or the enum owner for `_`.
An [immediately applied constructor](tests/variant-functions.test.dx) uses ordinary variant construction with positional arguments.
An empty case can supply the enum owner while a sibling case supplies a payload type.
A local binding of a generic case reference can specialize independently at calls and callback arguments.
Partial owner annotations fix the written types and open fresh slots for the holes.
Aliases share the same closure at a given signature while separate bindings remain distinct.

Lambdas and ordinary named function values share a closure representation.
A recursion group pairs the code signature with an open struct containing the function reference.
Captured values occupy immutable fields of a subtype and nested lambdas forward outer bindings by binder identity.
The code receives the closure before its explicit arguments.
Calls evaluate the callee once and use `call_ref` or `return_call_ref`.
Boolean and unit positions carry type markers so signatures with identical Wasm storage remain distinct.

The [identity encoder](compiler/identity.dx) encodes the defining namespace, declaration name and type arguments of imported records and enums.
The writer includes those bytes in sibling function signatures in the same WasmGC group.
This distinguishes values with identical field layouts without adding fields to each instance.
The entry module’s own declarations remain unmarked.
When a type argument contains a native callback, the identity includes its complete result vector.
An empty vector `[]` differs from a single `extern/T` result, even for a phantom argument with no corresponding field.
Rebuild both sides of existing module boundaries that use callback result vectors as type arguments.

Enums use a WasmGC recursion group with an open tag struct.
When any case has a payload, each case gets its own final subtype in declaration order.
The group and case positions determine whether separately compiled modules can exchange these values.
Patterns check the tag before casting to the subtype and reading the payload.
The [reader tests](tests/signatures.mjs) check message text and source locations on malformed inputs.

Records use WasmGC structs with fields in declaration order.
The backend resolves generic field types before interning layouts and preserves field mutability.
[Packed fields](tests/fields.test.dx) use 8-bit or 16-bit WasmGC storage and unsigned loads.
Construction and assignment truncate automatically.
Pattern coverage uses the unsigned storage range while a bound field value has the ordinary `i32/T` type.
Packed fields need a custom JSON decoder to check the input range.
Named construction evaluates inputs in written order.
Field reads and writes preserve identity through aliases.
A `with` copy reads inherited fields before evaluating replacements and allocates a fresh record.
Record patterns bind projected values before guards run.
The comparison suite reads both fields of the [reader’s](std/reader.dx) private `Position` result from an independent Wasm module.

The dX backend checks local globals of type `bool/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T` or `text/T` even when unused.
Initializers accept scalar constants, integer addition, subtraction and multiplication and reads of immutable globals.
A local definition must precede the read in its namespace.
A read through an import follows the dependency regardless of source position and cannot form a cycle.
Boolean literals use i32 zero and one.
An immutable global copy preserves the source bits during Wasm initialization.
Function reads normalize nonzero bits to one, including copies of host values and host writes to exported mutable cells.
Functions can use qualified names with `global/get` and can update mutable globals with `global/set`.
The writer emits only reachable globals and their dependencies.
Scalar globals and text literals share Wasm global indices while text data segments have their own numbering.
A text initializer can refer to a literal, an immutable import or an earlier immutable text global in its namespace.
A mutable text global starts with the same reference and retains its own writable cell.
Constant initializers can also supply typed function references, packed integers and null references.
Each imported global receives a slot before any local global, even when unused.
A constant expression can read an immutable imported cell regardless of declaration order or namespace.
Re-exporting an imported mutable global exposes the provider’s original cell.

The backend represents `text/T` as a non-null reference to a packed, mutable WasmGC array of 16-bit code units.
Text operations include length, indexing, [equality and slicing](compiler/text-op.dx).
Slices validate the selected UTF-16 range.
The backend formats text, signed 32-bit and 64-bit integers, booleans and unit directly.
Other arguments to `text/format` call the receiver’s `text/Display` implementation.
It evaluates arguments in order, measures the output and fills one packed array from the end.
The emitter checks the sign bits of all partial lengths together before allocation, so a later wraparound cannot hide an overflow.
The reader’s `location` and `diagnostic` functions exercise this path with Unicode source positions.
Ordinary modules and commands share equal literals through one immutable global holding a non-null array allocated by `array.new_default`.
The module initializer fills each array with `array.init_data` from a passive little-endian data segment before calling the user start function.
A mutable global initialized from a literal holds its own reference to the shared array.

The test runner creates a fresh instance for each case.
When a suite has at least 32 distinct literals with a single load and no global initializer, the emitter packs those literals into one passive data segment.
The first load of each value uses `array.new_data` and subsequent executions of the same load reuse the cached reference in that instance.
The [pipeline checks](compiler/pipeline.test.dx) compare data segment counts at the threshold and the [text suite](tests/text.test.dx) checks reference identity alongside active data and a dropped passive segment.
The writer omits unused helpers, literal storage and GC types.

Mutable WasmGC arrays support integer, boolean, unit, double and reference elements with either nullability.
[Reference array copies](tests/reference-arrays.test.dx) allow elements to widen as they move into the destination.
Both arrays retain their original element types.
Boolean and unit arrays have different group markers from integer arrays even though all three use 32-bit storage.
The backend handles literals, repetition, length, indexed reads and writes, fill and overlapping copy.
Command builds skip allocation for an immediate literal length or an in-bounds constant index.
The selected value remains on the operand stack while later initializers run, including mutations, traps and early exits.
Packed reads truncate to the slot width before signed or unsigned extension.
Dynamic and out-of-bounds indices retain the Wasm array access and its bounds check.
Large literals seed a fresh array with the first element and evaluate the remaining elements once in source order with bounded operand stack use.
The writer assigns heap type indices on demand.
Integer arrays alone require no packed text type.
`text/from-code-units` checks the selected integers and validates UTF-16 before returning text.
The comparison suite exercises this path through the reader’s own `delimiter` function.

Matches evaluate the subject once.
Arms run in order and support integer, boolean and text literals, inclusive integer ranges, alternatives, aliases, guards and wildcards.
Array patterns test exact lengths or prefixes before loading elements.
Alternative bindings follow the first matching choice, even when later choices bind the same names at different positions.
The comparison suite emits the private `separator` predicate directly from [the reader](std/reader.dx) and checks every UTF-16 code unit and signed boundary cases.
It also compares `atom-end` and `comment-end` on text passed from an independent WasmGC module, including long inputs, surrogate pairs and invalid starting offsets.

The [dependency report](compiler/dependency.dx) validates all starting namespaces before writing output.
It follows imports or reverse imports from all starts in one breadth-first traversal.
Direct reports list each immediate neighbor once in first-seen order.
The `--component` filter keeps nodes mutually reachable with at least one start in the selected report order.
It uses [`digraph/component-filter`](std/digraph.dx) to record selected components once for all starts.
The [graph tests](tests/digraph.test.dx) compare every start set across all 512 directed three-node graphs.
Run `./dx run --read-dir compiler compiler/dependency.dx --component signature` to inspect the signature checker’s import cycle.
For example, `./dx run --read-dir compiler compiler/dependency.dx --direct dependency` lists the tool’s own imports.
The graph uses source spellings and does not resolve external libraries.
See [directory and data queries](.claude/skills/dx/references/commands/search.md#directory-and-data-queries).
