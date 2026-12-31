# dX benchmarks

[Documentation](../docs/index.md) · [Glossary](../docs/glossary.md) · [Verification](../verify/README.md)

Run `bench/run.sh` from the repository root for the [core workloads](workloads.md#workloads).
The benchmark drivers run without Node.
The core and [warm launch](launch.md#warm-command-launches) drivers can run on Linux and Apple Silicon macOS with the [native build tools](../docs/guide/scripts.md#native-build-tools).
The runner uses the self-hosted compiler, works in a temporary directory and writes JSON after the measurements pass their correctness checks.
The report includes raw wall-clock samples in milliseconds, their median, tool versions, CPU, kernel, binary sizes and SHA-256 hashes.

## Compare two revisions

Install the pinned command with `tools/seed.sh` on a fresh checkout.
Use `DX_COMPILER` to select a fixed command or let the launcher rebuild from the checkout seed.
Use a fresh private directory under the system temporary directory for disposable reports and set `DX_CACHE_DIR` to an absolute path inside it for temporary inputs.

Save each report with its host or CPU model, OS, tool versions, compiler revision, input size and worker count.
Record whether the compiler and engine caches were warm.
Compare the same input on the same host, alternating the order of the two revisions.
Keep the raw samples and verify the answers before comparing medians.
If an unchanged Wasm input changes speed between runs, repeat with `wasmtime run -C cache=n`.
To isolate execution, use `wasmtime compile -C cache=n` on each trusted input in a private directory and run only the resulting local files with `wasmtime run --allow-precompiled`.
Keep the same Wasm features, heap settings and compiler options for both versions.
A first reply includes startup when indicated, while a warm session can reuse a checked program.

The recorded samples below describe particular runs.
Repeat the commands before drawing conclusions on another machine or revision.
The [early performance baseline](https://github.com/dialect-x/dx/blob/0c1eacb/bench/README.md) used a separate reference toolchain and different workloads.

## Editor and checker

| Task | Workloads |
| --- | --- |
| [Edit a compiler source file](editor.md) | [First request after an edit](editor.md#first-request-after-an-edit), several sites, multiple files and [caller searches](editor.md#finding-callers) |
| [Edit a project](edits.md) | Valid and invalid edits, [in-memory documents](edits.md#in-memory-document-edits) and regression tests |
| [Locate a binding](locations.md) | Renames, type queries and [batched definitions](locations.md#batched-definition-locations) |
| [Repeat a query](queries.md) | Unsaved buffers, [analysis snapshots](queries.md#analysis-snapshots) and [flow rules](queries.md#flow-rules) |
| [Check nested expressions](generics.md) | Pipelines, generic layouts, [trait receivers](generics.md#trait-receivers), [derived bounds](generics.md#derived-bounds) and specialization reuse |
| [Infer callback arguments](callbacks.md) | Nested calls, bindings, named functions and [generic inputs](callbacks.md#generic-callback-inputs) |
| [Check host access](effects.md) | Cyclic calls, aliases, captures and bounds |

## Compiler and runtime

| Task | Workloads |
| --- | --- |
| [Build a changed program](builds.md) | Imports, [payment rules](builds.md#structured-text-and-dependency-edits), [Git packages](builds.md#packages-in-one-git-repository), [provider selection](builds.md#selecting-provider-builds) and [build sessions](builds.md#build-sessions) |
| [Inspect Wasm](emission.md) | Source positions, [recovery](emission.md#wasm-source-recovery) and direct binary emission |
| [Measure command size](size.md) | Unused code, CLI converters and array literals |
| [Compare enum representations](enums.md) | Derived operations, imported enums and enumeration |
| [Choose heap sizes](heap.md) | Compiler work, test listings, [Git pin histories](heap.md#reviewing-a-long-observation-history) and scripts |
| [Time test runs](tests.md) | Discovery, cached execution, [resident test tables](tests.md#resident-test-tables), focused suites and CLI fixtures |
| [Launch scripts](launch.md) | [Installed filters](launch.md#installed-csv-and-json-filters), [multi-document extensions](launch.md#editing-several-documents), streaming selectors, host grants, compiled code reuse and [cached search](launch.md#cached-repository-search) |

## Programs and libraries

- [Core workloads](workloads.md) cover compilation, execution, expression evaluation and stored prefix lookup.
- [Unit scans](workloads.md#unit-scans) measure delimiter lookup, substring search, splitting and URL decoding.
- [Text joins](workloads.md#text-joins) compare arrays with reusable builders across different fragment sizes.
- [Selector edits](workloads.md#selector-edits) compare replacements, rewrites, splices and output limits.
- [Literal replacement](workloads.md#literal-replacement) measures misses, sparse edits and adjacent matches.
- [JSON key checks](workloads.md#json-key-checks) compare duplicate detection on records of different widths.
- [JSON reading](workloads.md#json-reading) measures short documents, wide containers, whitespace and deep nesting.
- [JSON Pointer lookup](workloads.md#json-pointer-lookup) measures repeated selection by field and array index.
- [JSON writing](workloads.md#json-writing) compares wide arrays, duplicate object members, shared children and deep nesting.
- [JSON Pointer parsing](workloads.md#json-pointer-parsing) measures token decoding and errors before long suffixes.
- [CSV reading](workloads.md#csv-reading) compares complete reads with validation after a row limit.
- [CSV writing](workloads.md#csv-writing) compares plain records, quoted fields and dense escapes.
- [UTF-8 decoding](workloads.md#utf-8-decoding) measures strict, streaming and lossy decoding and scalar counts.
- [Line positions](workloads.md#line-positions) compare scalar column scans, index builds and editor boundaries.
- [WIT strings](workloads.md#wit-strings) measure how the length of an ASCII prefix affects reads from canonical memory.
- [WIT names](workloads.md#wit-names) compare identifier, label and function checks with full package and interface parsing.
- [Graph walks](workloads.md#graph-walks) time the first pull, forward and reverse traversal and connectivity checks.
- [Map copies](workloads.md#map-copies) compare collision chains, sparse buckets and workspace paths across table sizes.
- [Map intersections](workloads.md#map-intersections) compare both argument orders after growth and deletions.
- [Map previews](workloads.md#map-previews) compare bounded and complete snapshots of hash collections.
- [Bitset previews](workloads.md#bitset-previews) time dense, sparse and truncated snapshots.
- [Bitset operations](workloads.md#bitset-operations) compare individual member scans with word operations.
- [Hash set operations](workloads.md#hash-set-operations) compare fresh results and subset checks after growth, collisions and deletions.
- [Range sets](workloads.md#range-sets) compare interleaved, touching and uneven inputs for set operations.
- [Priority queues](workloads.md#priority-queues) compare keeping the largest items in a heap or a sorted window.
- [Queue collection](workloads.md#queue-collection) compares first access with repeated visits and starting from an existing list.
- [List and iterator predicates](workloads.md#list-and-iterator-predicates) measure early matches and full traversals.
- [Iterator pulls](workloads.md#iterator-pulls) compare paired ranges, complete rows and matching prefixes.
- [Iterator and array visits](workloads.md#iterator-and-array-visits) check actions and result folds at different stopping points.
- [Channel selection](workloads.md#channel-selection) measures circular scans over idle, closed and buffered inputs.
- [Vector visits](workloads.md#vector-visits) compare direct actions and maps with folds, array copies and iterators.
- [Array growth](workloads.md#array-growth) measures fallible initialization, maps and partitioning.
- [Array filters](workloads.md#array-filters) compare scalar, indexed, projected and reference results at several match rates.
- [Checked array reads](workloads.md#checked-array-reads) alternate two hits and two misses in a tail loop.
- [Wasm imports](workloads.md#wasm-imports) compare expansion and field range lookup with fixed heap limits.
- [Wasm exports and sections](workloads.md#wasm-exports-and-sections) measure the heap, execution time and stripped code size of the binary readers.
- [Scalar and SIMD applications](simd.md) compare [fixed-step motion](simd.md#fixed-step-motion) and [paired indicators](simd.md#paired-indicators).
