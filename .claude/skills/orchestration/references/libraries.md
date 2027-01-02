# Checking standard library changes

## Imports and independent comparisons

Run the [offline reader byte check](compiler.md#command-help-and-self-hosting) after standard library changes.
The [offline help examples](../../../../tests/offline-help.sh) can pass with a stale reader when the output stays the same.

When assigning project discovery, include both a [source module named `src/lib.dx`](../../../../tests/commands/project-check.sh) and a [nested library](../../../../tests/commands/manifest-review.sh).
Check the exact file or suite names because a walk that skips both can still finish successfully.
For unsaved project checks, repair one module in memory and leave an independent error in another source.
Require that error alone, then repair the second file and repeat the same check.

For vendored libraries with their own tests, check discovery from the parent with plain `dx test --list` before testing the libraries with an explicit workspace.
A [packaged example](../../../../tests/commands/vendor.sh) can omit dependency tests that import sibling packages outside the default grant.

When a vendored enum gains a case, include command fixtures in the search for exhaustive matches.
For example, `./dx search -l '(Indirect ' tests support` finds the [call snapshot consumer](../../../../tests/fixtures/snapshot/calls.dx) outside the editor and lint suites.
Run `tests/commands.sh --list --changed` and check each listed consumer after updating the pin.
For a new record field, search for positional constructors even if named initializers may omit the field.

When keeping a report version, pass a new example through the reader from the previous pin and compare the serialized result.
A round trip through the new reader alone can hide a change to [the accepted order of spans](../../../../support/vendor/analysis/diagnostic.dx).

After changing a standard library import, run affected fixtures with `--adapter` as well as `--compiler`.
The command can find a transitive dependency missing from the [adapter’s explicit inputs](../../../../tests/wasm/adapter.dx).

For [library help](../../../../docs/spec/documentation.md#library-help), compare `--sexp` from the owner with the output under a different import name.
Change only the module and member prefixes in the expected output so the comparison covers complete signatures and Markdown.
For a Git dependency, add an exposed file absent from the lock to the cache and require both the import and help to reject it.
When checking for Git calls, [record them beside the wrapper](../../../../tests/commands/git-graph.sh) using its own path.
The [fetch host](../../../../tools/fetch.sh) clears unrelated environment variables before running Git.
Check the recorder with a connected request before trusting an empty offline log.

If a library must also work as an entry point, [check it directly](../../dx/references/language/namespaces.md) before assigning work that depends on an export name.
A qualified call can pass even when [selecting the function by name](../../../../docs/guide/wasm.md#build-selected-functions) fails.

When comparing [standard library revisions](../../../../spec.md#standard-library-policy), copy the launcher and its tools into each checkout and test an API that exists in only one revision.
A symlink to the other checkout's tools can redirect the general runner to its standard library.
Default discovery uses the library directory as its import grant, so a passing `--workspace` run can hide a dependency outside that directory.

When a streaming API exposes counters to callbacks, read them inside a callback and again after it returns.
Move the counter update past the callback to confirm the test detects the difference.
For a [line reader that closes on failure](https://github.com/dialect-x/pkg/blob/cd968e0760c264823cb77d4fa255be783598530d325c7a95a53994a264df7417/incubator/io/line-reader/line.test.dx), reject a final line without a delimiter and check both the returned error and the next call.

## Packages with native adapters

Build a small consumer with `dx build --module` after [fetching the pinned package](thin.md#check-a-locked-project) under a different nickname.
If the package has a portable interface, instantiate that module in [plain Wasmtime](https://github.com/dialect-x/pkg/blob/2027a3005a6c4b8cf2bf50c199c2e0e46f373193c69221bdaeec99f8fbf2d76e/incubator/io/mapped-file/tools/test-host.sh).
A command can discard a host import that a standalone module retains.

Run a second consumer against the [native adapter](https://github.com/dialect-x/pkg/blob/2027a3005a6c4b8cf2bf50c199c2e0e46f373193c69221bdaeec99f8fbf2d76e/incubator/vendor/sqlite/tools/test-host.sh) from the same revision as its dX sources.
The installed dX files omit the C adapter.
If the host needs guest memory, inspect the module exports and exercise a transfer across a page boundary.
Check the explicit memory export in the [declaring namespace](../../../../docs/spec/wasm-imports.md) as well as the memory itself.

For a [host built from a Git dependency](../../../../docs/guide/typed-errors.md#serve-the-same-client-from-c), run `tests/commands/component-choices.sh "$dx" --wit-c "$tool"` with the unpacked dependency.
Block Git and Node after fetching, compare the runtime files with the pinned revision and change the priority fee to check that the same client rejects a wrong answer.

For [temporary byte storage](https://github.com/dialect-x/pkg/blob/637bd287ece281df552cb1c14d2221aeed7bcd75e92a8c2861308e4066f2e8a9/incubator/tooling/wit-c/share/wit.c), count heap requests during a real call and retain the earlier buffers until result conversion.
With a 256-byte block, requests of 0, 256, 255 and 128 bytes should allocate two 256-byte blocks on the heap.
The first request reserves one byte, the second spills separately and the third fills the original block exactly.
Fail each heap request in turn and check that all earlier blocks are released.

For a [borrowed byte range](https://github.com/dialect-x/pkg/blob/b830bf0e96b28be70e91cc8c8485853f17e8f5133a263c0810d02ac5f66738f0/incubator/tooling/wit-c/README.md#borrow-a-byte-range), give the generated callback a test packer that returns synthetic lengths without allocating the payload.
Place the boundary on the second argument, check equality and the first rejected length and repeat with the full-width count type.

For a SQLite transaction helper, check the stored rows and [autocommit state](https://www.sqlite.org/c3ref/get_autocommit.html) after each failure.
Exercise cleanup both when a savepoint is still active and when SQLite has already rolled back the transaction.

For [borrowed SQLite values](https://www.sqlite.org/c3ref/column_blob.html), compute different text and blobs on each row and inspect earlier cells after advancing.
Literal values can survive a missing copy, so remove each copy independently to check the fixture.

For row batches under a cell limit, choose a row width that does not divide the limit.
Give a worker the row count, the two expected batch sizes and one example of the guest assertions.
Verify the cells on both sides of the split and check that rounding the capacity up breaks the test.

### WIT interfaces

Check the [declared package dependencies](../../../../docs/spec/components.md#declaring-wit-dependencies) from the project root and from a parent workspace.
Select the target's own WIT package and let the resolver find its imports.
Listing a dependency as an extra root can hide a missing edge.
Compare `dx deps --wit` with `dx deps --wit --target app` when both commands select the same package and dependencies.
Test the [package report](../../../../docs/spec/components.md#comparing-a-wit-package) with an interface that no world uses and compare the [selected world](../../../../docs/spec/components.md#comparing-a-wit-world) after changing only a sibling world.
Check the difference again before and after accepting a lock with the upstream repository offline.

For [generated WIT](../../../../docs/spec/components.md#generating-wit-from-dx), check a selected world alongside a handwritten world in another file of the same package.
Give their implementations the same function name and different results.
For [several generated worlds](../../../../docs/spec/components.md#several-worlds-in-one-library), start twice from just the handwritten files and reverse the order of the commands.
Compare each file and run each target.
Place the generated marker after the package declaration because wasm-tools rejects package documentation in more than one file.
Pass the module name relative to the declared source root to `--write-adapters` and build the named target.
For a [nested entry](../../../../tests/commands/component-contract.sh), put different `wit-type.dx` and `wit-state.dx` files at the source root to detect imports that lose the directory prefix.
Checking the entry as a loose file can resolve different imports.

When [selecting a dX type across modules](../../../../tests/commands/component-model.sh), give two records identical names and fields.
Switch the declaring module's import and verify the WIT `use` and provider alias both change while the returned value stays the same.
Then change a selected record unused by any function and check the cached build against the saved contract.

When [sharing a new type with its implementation](../../../../tests/commands/component-choices.sh), build a world with only the new kind of declaration.
A record alongside an enum can enable the right alias by accident.
Run the generated adapter in both directions without adding derives to the user’s type.

When comparing [WIT worlds](../../../../docs/spec/components.md#comparing-a-wit-world), change a field of an exported record that no function mentions.
Check that the report identifies the record and that the original world rejects the changed component.
Use an edit confined to another world as a control and select both worlds by name.

When [reviewing a proposed lock](../../../../tests/commands/component-review.sh), give a tools-off worker the two world roles and ask for one edit that breaks the client while preserving the provider report.
Verify the unchanged report, a named client change and rejection of the old client component before accepting the case.
For a compatible control, add an identically named type outside the selected world and compare generated modules byte for byte.
When changing which flags can accompany `--candidate`, run `tests/commands.sh deps component-review` to check both the [argument errors](../../../../tests/commands/deps.sh) and the valid client workflow.

When combining [WIT adapter passes](../../../../tools/wit.test.dx), compare the generated modules with each standalone operation on the same world.
Put a bad function signature and a malformed world entry in one graph and check the first error from each operation.
Separate failures can hide changes in validation order.

For a change to [generated documentation](../../../../docs/spec/components.md#sharing-wit-with-an-implementer), check existing marked files with the previous release as well as the new generator.
Compare canonical text from `wasm-tools component wit --no-docs` to check that only documentation changed.
The JSON output of wasm-tools 1.264.0 retains documentation even with that option.

During a syntax migration, keep the generated modules separate from the editable implementation.
The first two comment lines identify a generated module for `--write-adapters`.
Regenerate bindings with that command and run `--check-adapters` and a named build.

For [implementation stubs](../../../../docs/spec/components.md#starting-from-an-existing-wit-world), compile the client before creating the new implementation.
Keep the original WIT because dX signatures can lose distinctions such as signedness.
Include a resource method and a destructor to distinguish a handle from its state.

For [nested WIT records](../../../../tests/commands/component-records.sh), run one client against a provider with an independent memory layout.
Use 64-bit values with nonzero high words after 32-bit fields and repeat the call.
A misplaced store can pass component validation and still return the wrong value.

For [a proposed WIT change](../../../../docs/guide/shared-types.md#review-a-change-to-the-price), change a signed field to its unsigned counterpart of the same width.
Check the generated modules and the existing component separately, then compare the combined check with both results.
The bindings can stay identical even though the old component fails the new contract.
Use [the client review](../../../../tests/commands/component-review.sh) to confirm both checks use the same staged WIT directory when the proposal arrives on stdin.
For a proposed manifest, give a target a name absent from the live project.
Check its exported WIT and adapter locations together because the target resolver and adapter generator each read the manifest.

For [provider constructors](../../../../tests/commands/component-model.sh), give two types the same WIT case with different source spellings.
Compare `--export-adapters MODULE` with the saved adapter and run both types through it.
Change just one source spelling while preserving the WIT and require the adapter check to detect it.
Pass that variant alone and in a list because the entry module and the shared memory helpers can both refer to the constructor.
Verify that a combined write leaves every output intact when one destination is handwritten.
Check that an independent client still uses `case-NAME`.

For [shared interface types](../../../../tests/commands/component-sharing.sh), inspect the final component's WIT for unexpected imports.
Pass a value returned by one interface directly to another and check its payload after an error.
Include a local member with the same name as an imported type and a second type whose plain name matches the expected alias.
Reverse declaration order and compare the WIT.
When Rust with `wasm32-unknown-unknown` is available, run `bash tests/commands/component-sharing.sh "$PWD/dx" --rust` to check both providers with the same client.

For [replaceable components](../../../../tests/commands/component-contract.sh), build the client once from a locked copy with the original library unavailable.
Check the same boundary inputs with both implementations and verify the client and lock stayed byte-identical.
Try a provider with a different WIT result that still lowers to the same core type, such as `s32` in place of `bool`.
Run `--check-component` on each replacement and require both the check and composition to reject the wrong result before any guest call.
Give one replacement an extra export and another an extra required import to test compatibility in both directions.

For [component linking](../../../../docs/spec/components.md#linking-component-files), update a counter through one export and read it through a different interface.
A separate instance per export can pass stateless tests.
Link the same files in both orders and compare the result of the call.

For a [native provider](https://github.com/dialect-x/pkg/blob/bfa95df4c998953e651df2944c18643fb22f8f194ad2cc94e4dbcf70ee3a1f6e/incubator/tooling/wit-c/tools/test-host.sh), generate the host and [guest adapters](../../../../docs/spec/components.md#generating-all-adapter-modules) from the same contract.
Run an independent command through the host, then inspect `wasm-tools component wit app.wasm`.
For a full interface test, match retained methods by resource and name because two resources can both define `close`.
Check runtime effects separately because the component can retain an unexecuted call.
When composing providers, build a guest that uses both in one run and check which import fails when each is omitted.

For a [direct C binding](https://github.com/dialect-x/pkg/blob/04df3b38c349b81cf6dd0b363a7e122098dffd0b377de0642d7f2459b9e72beb/incubator/tooling/wit-c/tools/string-call.c), give the fixture author the C prototype and the WIT parameter and result types.
Check an absent argument with a nonempty default, a present empty string and a null result in separate calls.
Return a substring of a borrowed argument to exercise copying before cleanup.
For [native flags](https://github.com/dialect-x/pkg/blob/48be015c0b0b2c3693e10aabfcba68f3a14a54baa78b4eae08a41634991dacbe/incubator/vendor/sqlite/native/provider.c), include one whose C constant differs from its WIT bit and check the effect alone and in combination.

For a [Clang importer](https://github.com/dialect-x/pkg/blob/b6e4f04f07d31feeb03e0b32e88e484b15a842d95df02468ebce3aee3be88d84/incubator/tooling/wit-c/tools/test-clang.sh), give the fixture author a small C header and run the extractor on it.
Include a variadic function and an array parameter with a static bound because `functionSignature` can omit the tail and show only a pointer.
Check the declaration fragments and test more than one Clang version for differences such as `**` and `* *`.
Clang can emit the same symbols in a different order.
Compare copies sorted by complete symbol records, preserving duplicates and the order of declaration fragments and parameters.
Run the importer on the original graphs and compare the WIT and generated headers byte for byte.
For a borrowed handle, reject a numeric typedef and compile the generated header against a deliberately different struct tag.
For a returned handle, expose the resource only through aliases and check that the C tag and destructor slot still belong to the original resource.

For a C integer typedef, compile the generated header with the host warning flags on both Clang and GCC.
Keep the prototype and typedef consistent while varying the signedness and width, so the range check must catch the mismatch.
Include a target where two distinct C types cover the same range.
Pass a value above 2³² whose low bits would be a valid small input and check the result through the guest.

For a [signature comparison](../../../../tools/world-report.test.dx), use different types at positions that can change places.
Reverse just those positions and check the exact before and after signatures.
A symmetric tuple can hide a reversal even when the whole signature matches the expected text.

For C output pointers, put a two-parameter byte span between two outputs and reject a position inside the span.
Use unequal values of the same type and swap only the output arguments to verify the guest detects the change.
Check a status code separately and include a call that leaves one output untouched.

To review a generated C constant table, compare the preprocessed provider and optimized object before and after the substitution.
For a separate [header test](https://github.com/dialect-x/pkg/blob/45a02def81bc5d6f906175867a8a367a4edcb4924abd24fd584418fe20ff94e1/incubator/tooling/wit-c/tools/test-clang.sh), define each callback and link the runtime even when the driver reads only the table.
Omit one referenced constant and check that the C compiler names it.

When substituting a generated header, keep the driver outside the competing include directories.
Check the path in `cc -MM` output with the same include flags because a quoted header beside the source can win over `-I`.
On early failure, compare resource acquisitions with releases for the calls each guest reached.

For a [C call returning an owned handle](https://github.com/dialect-x/pkg/blob/93080f08ba0a185570d447e84d68031e7e0ad11980c51b9d492203beb1aaef3f/incubator/tooling/wit-c/tools/string-call.dx.in#L9-L20), keep a second handle live.
After an error that returns a provisional handle, check the release count immediately and borrow the survivor.
Repeat with an error that returns no handle and check that the count stays unchanged.
Delay the first release until teardown to verify that the guest catches the delay even when the final count matches.

For a second client of a generated interface, give a tools-off worker the guest declarations, ownership rules and expected values.
Compile the returned source with the generated header and run it against the same host as the dX guest.
For borrowed resources, hold two handles and release them in the opposite order from the dX guest.
Call the surviving handle after the first release and check both destructor counts and the owner's final close.
For lists of tuples, vary both fields and the order of the elements.
Break the reader and writer separately so matching mistakes cannot cancel out.
For [canonical byte transfers](../../../../tests/commands/component.sh), compare each direction with a known pattern at the end of memory and check the bytes around the destination.
For a named byte list, compile a C assignment from a nested element to the alias because structs with identical fields can be incompatible.

When a visitor and resource cleanup can both fail, give each failure a distinct code in the test.
Repeat the same cleanup failure with a successful visitor.
Check that the caller can close the owner immediately after each case.
Reverse the error order and skip cleanup separately to verify that the test detects both mistakes.

For a command that writes variable-length results, exercise the [WASI write limit](https://github.com/dialect-x/app/blob/main/app/line-count/main.dx) with a multibyte character crossing the 4,096-byte boundary.
Compare the complete output including its newline and reopen any persisted value with an independent client.

For an expected guest error, check the diagnostic stream as well as the exit status.
The [command host](https://github.com/dialect-x/pkg/blob/65fdbf4df8cd5dfc9eaac13bc1f62590cce6a3aa50d0b0f300c2769d20327d28/incubator/tooling/wit-c/native/wit-command.c) returns status one for both a guest error and a trap.
When a provider returns owned handles in a collection, [fail after allocation](https://github.com/dialect-x/pkg/blob/65fdbf4df8cd5dfc9eaac13bc1f62590cce6a3aa50d0b0f300c2769d20327d28/incubator/tooling/wit-c/tools/test-host.sh) and compare the release counts with a successful call.

When probing a wrong optional handle, make the same destructor accept the probe handle in both runs.
Require the guest to reject the unexpected value and check that weakening its pattern admits the value without a trap.

Test early owner drops, explicit close errors and teardown after a trap.
When several child resources can [block an operation on their parent](https://github.com/dialect-x/pkg/blob/5cbdf23a8f80268245ab6230c7eceea9445083ebe112f547a343634ba78a3403/incubator/vendor/sqlite/tools/check.dx.in), test each one alone.
Retry after closing the children explicitly while retaining their wrappers.
Run both a normal optimized host and a sanitizer build.
A zero-initialized result slot in the [Wasmtime C caller](https://github.com/dialect-x/pkg/blob/bfa95df4c998953e651df2944c18643fb22f8f194ad2cc94e4dbcf70ee3a1f6e/incubator/tooling/wit-c/native/wit-command.c) avoids relying on a particular stack layout.

Check the operating system's observable effect on the optimized build because a sanitizer can intercept a native call and report success.
For [page locks](https://github.com/dialect-x/pkg/blob/f7931ccfee4c501861474ba0301ca8b9a3bb1a0b2b7082e49e6311fdd6f96110/incubator/io/mapped-file/tools/test-provider.sh), limit the test process to one locked page and lock two different pages in succession with an unlock between them.
An unlocked page can stay resident, so a residency query alone misses a broken unlock.

## Text builders and malformed UTF-16

Before splitting a helper in [verified code](../../../../verify/README.md), check which source patterns and Wasm instructions the proof driver recognizes.
For [line index changes](../../../../std/line-index.dx), run `tests/commands.sh editor-boundary` early because a helper split can pass the [cursor model](../../../../verify/editor-boundary.md#bounded-coordinate-model) while breaking proof generation and a mutation selector.

For edits to `copy-units` or `builder-units` in [std/text.dx](../../../../std/text.dx), run `tests/commands.sh list-law` before broad tests.
Check the [builder proof](../../../../verify/builder-prefix.md) with `bash verify/text-prefix.sh` because a type-correct change can invalidate its source pattern.

Before tuning a codec, compare a mature implementation's input representation and error rules with the caller's requirements.
For [UTF-8 ranges](../../../../docs/spec/codecs.md), use Go's [AppendRune](https://pkg.go.dev/unicode/utf8#AppendRune) for independent scalar bytes.
Check split surrogate pairs separately because [utf16.Decode](https://pkg.go.dev/unicode/utf16#Decode) replaces malformed input and dX reports the original offset.
Compare the whole consumer and the existing short-input cases before extending an optimization.

For [malformed UTF-16 tests](../../../../tests/semver.test.dx), assemble the input with packed units or `text/join` and assert the raw unit at the expected offset.
Using `text/format` on an isolated surrogate can trap before the call under test.

When checking [JSON strings](../../dx/references/standard-library/json.md) against Python, require decoded keys and values to encode as strict UTF-8.
Python can accept isolated surrogate escapes that dX rejects.
For a lazy array reader, compare the emitted prefix as well as the final error, including a value followed by a missing delimiter.

When a decoder reads several ASCII units at once, try a non-ASCII unit with a valid low byte in each position.
For [Base64](../../../../tests/base64.test.dx), narrowing `Ł` to `A` must fail the test even after a valid prefix.
Check the emitted bytes and error offset across [chunk splits](../../../../tests/wasm/base64/check.dx) and [time inputs on both sides of the shortcut](../../../../bench/workloads.md#base64-decoding).

When a parser expects a one-unit prefix or suffix, test a supplementary character in that position.
Check that the [ordinary command](../../../../tests/commands/deps.sh) reports invalid input without trapping.
Inspect the raw unit before using [`text/slice`](../../dx/references/standard-library/text.md) at a boundary that could divide a surrogate pair.

## Shared text and pattern order

When skipping a [shared prefix](../../../../tests/text.test.dx), include a string that ends with the high surrogate of a pair in the other string.
When removing [text copies](../../../../tests/text.test.dx), compare `ref/same` as well as contents on misses and empty inputs.
Callers can observe sharing through a packed array reference.

When changing [literal comparisons](../../../../bench/workloads.md#literal-matching), time misses at each end as well as complete matches.
Exercise each caller because a suffix and an opening delimiter can reject candidates at different ends.
To check [text pattern order](../../../../tests/standalone/pattern.test.dx), make two pooled literals equal through a packed array alias and restore the changed units before returning.
Reverse the comparisons within one length group and require the test to distinguish which arm won.

For a [prepared path](../../../../tests/path.test.dx), change the backing buffer after preparing the base and check the next result against the original names.
Time long names as well as short ones to catch extra passes over the output.

## Growth and fixed heaps

When iterating over [packed edit positions](../../../../tests/text.test.dx), place hits at offsets 63, 64 and 65 with a later hit beyond an empty word.
Dropping all remaining bits after the first hit in a word must fail the test.
Offsets 63 and 64 alone can miss that error.

For changes to collection growth, compare [small heap failures](../../../../tests/wasm/arrays/small-heap.dx) and time sparse and dense results across several sizes.
Include sizes just beyond a growth boundary to expose extra copies.

For a bounded snapshot, [test the same heap limit](../../../../tests/wasm/iterators/map.dx) with a dense result and a large request that can reach only one item.
Place the only reachable member in the first and last eligible buckets in separate runs.
Check that a later collision chain can still fill the result after a sparse start.

For [graph walks](../../../../tests/wasm/trees/walk.dx), check a long cycle and a dense graph separately with the same heap limit.
Keeping the old queue can pass the dense case and copying each neighbor list can pass the cycle.

## Maps, sets and ranges

For [hash set operations](../../../../tests/map.test.dx), compare membership with an independent model and mutate each result to check that the inputs stay unchanged.
Run [repeated copies](../../../../tests/wasm/iterators/map.dx) after deleting all but one member because ordinary dense cases can hide the cost of retaining empty buckets.

For [map intersections](../../../../bench/workloads.md#map-intersections), put that survivor at either end of the table and reverse the arguments.
Check which key object and value survive when a scan changes direction.

For [range operations](../../../../tests/range-set.test.dx), use distinct endpoint objects that compare equal.
Change the selected object in one operation at a time and require its identity check to fail even when membership is unchanged.

## Reader proofs and sorting

Before using another parser to label generated cases, check a small input that distinguishes the intended format versions.
For example, [YAML 1.2.2](https://yaml.org/spec/1.2.2/#742-flow-mappings) reads `{ttl:}` as a null value for `ttl`, while Go YAML v3.0.6 includes the colon in the key.
When the outputs differ, check the rule against a second implementation and keep the distinguishing case in the tests.

When optimizing a shared parser, compare the stripped size of each reader alone and a neighboring reader that only shares the low-level decoder.
If a changed helper feeds a [compiled library proof](../../../../docs/spec/proofs.md), run its command group before merging.
For example, `tests/commands.sh hex-law` checks how the hexadecimal scanner supplies the digit fallback even when only a URL caller motivated the change.
Check [malformed inputs and fixed heap limits](../../../../bench/workloads.md#wasm-imports) alongside ordinary and grouped inputs.

For [DEFLATE](../../../../bench/workloads.md#deflate-decoding), measure literal-heavy and match-heavy blocks separately.
A faster block setup can hide extra work per literal.
For dynamic codes, also time a larger stream of standard library sources and a gzip member per file.
For a prefix table, keep a one-bit control and mix widths below, at and above the cutoff in the same block.
Include two or more long prefixes so selecting the first group unconditionally cannot pass.
Also try a [tree with no codes at the cutoff](../../../../tests/deflate.test.dx) and check that resetting the cumulative count at that width breaks the test.
Alternate the two standalone [decoders](https://github.com/dialect-x/app/blob/main/app/inflate.dx) on identical inputs, verify every decoded byte and include a fixed-code control.
When sharing a byte writer between compression and decompression, compare a standalone [encoder](https://github.com/dialect-x/app/blob/main/app/deflate.dx) against its parent build and time it if the bytes change.
Check a byte-aligned end code with a second stream immediately after it and truncate a literal with the output buffer already full.

For [partial sorting](../../../../tests/sort.test.dx), ask for the original positions of tied items on both sides of the cutoff.
Check that the example reaches the intended branch after any small array shortcut and that the remaining slots preserve every other item once.

For [sorting benchmarks](../../../../bench/workloads.md#array-sorting), shuffle each small input independently before timing and repeat the comparison with text keys that share a long prefix.
Repeating one permutation can hide the cost of an extra comparison.
For an ordered prefix, also time `last-low` and count comparisons to catch a scan that restarts at the beginning.
To isolate sort storage without collection, [reuse one comparator result](../../../../tests/wasm/arrays/sort.dx) across comparisons and verify the limit against the original implementation.
