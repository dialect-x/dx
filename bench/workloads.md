# Core workloads and evaluation

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Workloads

Run `bench/run.sh` on Linux amd64, Linux ARM64 or Apple Silicon macOS.
Use Wasmtime and the [native build tools](../docs/guide/scripts.md#native-build-tools) to let the driver launch compiler processes.
On ARM64 this requires a current checkout.
The [dX runner](run.dx) uses `DX_COMPILER` when set and otherwise builds the current command.
The report identifies the host, compiler, runner sources and emitted binaries.

| Workload | Timed interval |
|---|---|
| Small module | Compile two functions that return 42 through a private helper. |
| Generic collection | Compile the [map client](map.dx), including its bundled dX dependencies. |
| Import graph | Compile a chain of 256 supplied source modules sharing a dependency on the first module. |
| Map execution | Time insertion, replacement, lookup and removal separately for 4,096 distinct three-code-unit text keys. |

Compilation timing includes writing fixture inputs, starting Wasmtime, compiling to Wasm and reading the binary.
Each output is instantiated and exercised after the timer stops.
The runner checks byte reproducibility across rounds.
In the import graph, each module after the first imports its predecessor and the root computes 256.

The [map driver](map-call.dx) calls the emitted module directly in Wasmtime.
The fixture returns the final index from each insertion and replacement loop so the driver can check it after timing.
Earlier Node measurements used V8 and a different result signature.
Repeat both sides of a comparison with the same driver and fixture.
Each round starts with a fresh map and insertion includes table growth.
The benchmark prepares the keys once and sums the values during lookups.

Each workload has ten warmup rounds and nine measured rounds.
Compare results on the same machine under similar load.

## Lexical paths

Run `./dx run --allow-clock bench/lexical-path.dx` to measure [path operations](../docs/spec/paths.md).
The [driver](lexical-path.dx) times batches of 4,096 short paths or 128 paths with long names, many separators or deep nesting.
It varies the final name and prepares each expected result before timing.
The long name cases run first because earlier allocations can change their timings.
To isolate a case, pass its name as in `./dx run --allow-clock bench/lexical-path.dx repeated`.
Several names run in the order given.
The relative path cases compare one call per target with reusing a prepared base.
Compare `early-parent` and `late-parent` to catch repeated scans when a parent cancels a name near either end.
The `dotted` case preserves trailing dots in ordinary names and `repeated` collapses a double slash after every name.
Each line reports median batch milliseconds over 15 samples after four warmups.
Every sample checks each path after the clock stops.

## Spelling suggestions

Run `./dx run --allow-clock bench/one-edit.dx` to time [single edits](../std/text.dx) on short names and longer shared prefixes and suffixes.
The [driver](one-edit.dx) includes insertions, deletions, swaps and rejected candidates.
It also exercises paired and unpaired UTF-16 units.
Each line reports median batch milliseconds across 15 samples after four warmups.
Every sample checks each decision after timing.

## Edit distance

Run `./dx run --allow-clock bench/edit-distance.dx` to measure [scalar edit distance](../std/text.dx).
The [driver](edit-distance.dx) covers short names, mixed scripts, unequal lengths, repeated data and long shared ends.
Each line reports median batch milliseconds over 15 samples after four warmups.
It checks each result after timing.

Run `tests/run-wasm.sh text` for independent matrix comparisons, invalid input traps and a four MiB heap check.

## Unit scans

Run `./dx run --allow-clock bench/unit-scan.dx` to measure [forward UTF-16 scans](../std/text.dx), substring search, splitting and [URL component decoding](../std/url.dx).
The [driver](unit-scan.dx) prepares the text before timing and checks a sum of offsets, field counts or lengths for each batch.
Each line gives median batch milliseconds over 15 samples after four warmups.
The last argument of each call is the number of operations per batch.

Compare `first`, `second` and `third` for nearby hits and `arg` for the equals sign after a flag name.
The `miss` and `odd` scans cover 65,536 and 65,535 units.
The `late` scan starts at offset one and finds a final slash.
The `split-dense` case produces 4,097 fields while `split-sparse` finds just the final separator.

Compare the short paths in `split-miss-name`, `split-pair` and `split-short` with the transition from sixteen to seventeen fields.
The `split-adjacent` case has eight consecutive matches of the same four units.
The two `split-double` cases use `::` to compare a short path with thousands of fields.
The `split-prefix` case finds one match at the end of a long run of partial matches.
An empty separator in `split-scalars` and `split-pairs` keeps each supplementary character together.

## Literal replacement

Run `./dx run --allow-clock bench/replace.dx` to time [literal replacement](../std/text.dx) on 131,072 UTF-16 code units.
The [driver](replace.dx) prepares each input and expected result before timing and compares every result after timing.
It reports median milliseconds over 15 runs after four warmups.
Both sparse cases add a match at each end of the input.
The equal-width cases replace individual units, adjacent pairs or just the two end markers.
The lines case replaces CRLF with LF every 128 units.

Run `tests/run-wasm.sh text` for the [fixed heap checks](../tests/wasm/text/run.sh) and overflow traps.
With collection disabled, expanding 131,072 copies of `a` into pairs must fit in 1 MiB.
The [margin check](#text-margins) uses the same edit markers.

## Reverse text search

Run `./dx run --allow-clock bench/last-index.dx` to measure [reverse text search](../std/text.dx), [parent paths](../std/path.dx) and [glob matching](../std/glob.dx).
The [driver](last-index.dx) prepares inputs and compiles glob patterns before timing.
Each line reports the median batch time in milliseconds over 15 samples after four warmups.
The last argument at each call gives the number of operations per batch.
The driver checks the sum of the offsets, parent lengths or match counts.

Compare `suffix` and `next-start` for matches near the end.
The `absent-mid` case has 65,536 copies of a single unit and a needle that differs in the middle.
In `later-mismatch` the unit at the first mismatch is common but a later mismatch reveals a rare one.
The `prefix-table` case forces the prefix search to recover an overlapping match.
The parent and glob cases use both a short path and a path with a 65,536-unit final component.

## Text joins

Run `./dx run --allow-clock bench/text-join.dx` to compare [text joins and builder snapshots](../std/text.dx).
The [driver](text-join.dx) prepares the fields and the builder before timing.
It checks the full text once and verifies the total UTF-16 length after each batch.
An empty builder is read 65,536 times per sample to keep its timing above the clock resolution.
Each line reports median batch milliseconds over 15 samples after four warmups.

Run `./dx run --allow-clock bench/text-join.dx letters words astral lines` to select a mix of short and long fields.
The first three cases join 32,768 fields once per sample.
The last joins 4,096 fields twice.
Repeat a case in a fresh process because earlier allocations can affect its timing.

Run `tests/run-wasm.sh text` for the length limits on fields, separators and their sum.

## Selector edits

Run `./dx run --allow-clock bench/selector-edit.dx` to time [selector patches](../std/selector.dx).
Append one or more case names to run them in the order given.
For example, `./dx run --allow-clock bench/selector-edit.dx duplicate` measures just the repeated capture and its size limit.
Run a case in a fresh process as well as in the full sequence because earlier allocations can change its timing.
An unknown name stops the command before it prints any timings.
The [driver](selector-edit.dx) parses the query and document before timing.
It checks the complete source and edit count after each successful call.
Each `-limit` case reduces the exact output allowance by one UTF-16 unit and requires a size error.
Each line reports median milliseconds over 15 samples after four warmups.

| Case | Edits | Work |
| --- | ---: | --- |
| `dense` | 4,096 | Replace single atoms separated by a space |
| `lines`, `gaps`, `sparse` and `single` | 1,024 to 1 | Preserve increasingly long comments between replacements |
| `constant` | 1,024 | Splice a fixed form without captures |
| `pair` and `duplicate` | 1,024 | Reverse two children or use an entire form twice |
| `unpack` | 1,024 | Splice the children of a group |
| `comments` | 512 | Copy a range including the comment between children |

Run `tests/run-wasm.sh text` for the [fixed heap checks](../tests/wasm/text/selector.dx) on copied gaps, captured ranges and a rejected final gap.
The pair checks reverse the children of 4,096 forms in 4 MiB and reject a patch one UTF-16 unit over its output limit in 3 MiB.

## Literal matching

Run `./dx run --allow-clock bench/glob.dx` to time [pattern compilation and matching](glob.dx) separately.
The compilation cases check the resulting patterns against a path or verify the first invalid escape.
The prefix cases end a long literal, a sequence of supplementary scalars or 64 directories with a wildcard and a suffix.
The star run compiles 256 adjacent stars as one component.
The matching cases reuse one pattern and include paths that differ at the beginning or end of a literal.
The mixed cases cycle through eight file names for 16,384 matches.
One name matches the literal path and three match the wildcard pattern.
Run `tests/run-wasm.sh text` to check that a long mixed-Unicode pattern and its path fit in a four MiB heap.

Run `./dx run --allow-clock bench/xml.dx` to time [XML tokenization](xml.dx).
The cases include long text, comments, CDATA, processing instructions and many short tokens.
Compare the literal runs with attribute normalization, character references and line breaks.
Repeated punctuation exercises partial terminators.
Both drivers prepare inputs before timing and check each batch afterward.

## JSON key checks

Run `./dx run --allow-clock bench/json-unique.dx` to measure [duplicate key detection](../std/json.dx) on decoded objects.
The [driver](json-unique.dx) checks keys in source order on one record per call.
Each sample checks about 4,096 fields across repeated calls, except for 256 fields with a 576-character common prefix and one wide object with 2,048 fields.
Compare the two-member records with the one-member and three-member controls.
The sixteen-member and seventeen-member records straddle the switch from cached hashes to a set.

## JSON reading

Run `./dx run --allow-clock bench/json-read.dx` to measure the [JSON parser](../docs/spec/json.md).
Pass case names in the desired order to run just those cases.
Run `./dx run --allow-clock bench/json-read.dx members` and `./dx run --allow-clock bench/json-read.dx members-five` separately to start each with a fresh heap.
Both read an object with 16,384 identical keys and null values.
The first parses it once per sample and the second parses it five times.
The [driver](json-read.dx) prepares each selected input before timing.
It parses the short document 4,096 times per sample and the remaining larger documents once each.
The wide cases include plain strings, escaped strings and numbers with exponents.
Compare `fields` and `fields-varied` to read 4,096 objects with two string fields each.
The first repeats both keys and the second gives every row a different pair of keys of the same length.
The deepest inputs contain 8,192 arrays or 4,096 alternating pairs of arrays and objects.
The [sample helper](sample.dx) reports the median of 15 samples in milliseconds after four warmups.
After each parse sample the driver serializes the final tree and compares the entire compact document outside the timed interval.
The string validation cases check the offset after the closing quote.
Each sample skips a short escaped string 32,768 times or a long string four times.
The long strings contain mixed text without escapes, raw surrogate pairs, consecutive escapes or escapes interleaved with plain text.

Run `./dx run --allow-clock bench/json-elements.dx` to compare [array decoding](json-elements.dx) with a lazy scan.
Both use the same source text for 32,768 numbers or 8,192 objects, prepared before timing.
The sum cases decode all values, either into an array or one at a time.
The first-item cases decode just one value after parsing the entire document or the first element.
Divide the `scan-first-4096` time by 4,096 for the cost of one query.
Stopping early leaves the remaining syntax unchecked.

Run `tests/run-wasm.sh json` for the [fixed heap checks](../tests/wasm/json/provider.dx) with 65,536 singleton arrays in 5 MiB and 65,536 escaped backslashes in 384 KiB.
Both checks disable garbage collection.

## JSON Patch

Run `./dx run --allow-clock bench/json-patch.dx` to measure [editing a decoded document](../std/json-patch.dx).
The [driver](json-patch.dx) decodes each plan before timing and checks the complete result after every sample.
Each sample includes the initial target validation.
The scalar cases repeat a replacement, a numeric test or a copy 1,024 times.

The record cases start with a single copy of an array of 128 three-field objects.
The other cases copy or move the same array 128 times.
Compare operations at the same depth with copies into a nested object and moves alternating between the two depths.
The chain case copies 2,000 nested singleton arrays one level deeper 16 times at the exact nesting limit.

## JSON Pointer lookup

Run `./dx run --allow-clock bench/json-pointer.dx` to measure [lookups](../std/json-pointer.dx) on a decoded document.
The [driver](json-pointer.dx) parses each pointer before timing and checks that every lookup returns the original leaf by identity.
Each sample visits a single field or a one-digit or five-digit array index 16,384 times.
The mixed path visits two fields and an index 8,192 times.
The deep path crosses 32 singleton arrays 1,024 times.

## JSON writing

Run `./dx run bench/json-write.dx` to measure [compact JSON serialization](../docs/spec/json.md).
The [driver](json-write.dx) builds the input trees and expected text before timing.
Each sample writes a short object 4,096 times or one large document once.
The wide arrays reuse a single value and the wide object repeats the same member 16,384 times.
The `prose` and `supplementary` cases write four copies of the long unescaped strings from the reading benchmark.
The nested case opens 8,192 arrays around one null.
The [sample helper](sample.dx) checks the complete output after timing and reports median milliseconds over 15 samples after four warmups.

Run `tests/run-wasm.sh json` to write [65,536 nulls](../tests/wasm/json/provider.dx) on a fixed 3 MiB heap with garbage collection disabled.

Run `./dx run bench/json-format.dx` to compare indented output for 4,096 records with escaped text and nested arrays.
The [formatting driver](json-format.dx) times `json/try-format` on precomputed source, then times `json/write` followed by `json/try-format` and finally `json/write-pretty` on the same records.
Each path checks the complete output against independently assembled text.

## JSON Pointer parsing

Run `./dx run --allow-clock bench/json-pointer-parse.dx` to measure [pointer parsing](../std/json-pointer.dx) with short, escaped and deeply nested paths.
The [driver](json-pointer-parse.dx) checks the token count and last key of each successful parse.
Each sample parses the root or a single key 16,384 times, two or three keys 8,192 times, seven keys 4,096 times or 128 keys 256 times.
Two more cases parse 8,192-character keys at opposite ends of a two-token pointer 32 times.
The last case reports the first malformed escape before a long suffix 8,192 times.

Run `tests/run-wasm.sh json` to parse `/a/0/b~1c` 8,192 times in a fixed 1.5 MiB heap with collection disabled.

## URL components and form queries

Run `./dx run --allow-clock bench/url.dx` to compare [component and query conversions](../std/url.dx).
The [driver](url.dx) checks both directions for long components with plain text, mixed punctuation, reserved characters, Unicode and a single trailing escape.
The extra cases isolate letters, digits and symbols and place an escape near the start or a supplementary scalar at the end.
It also reads and writes 2,048 ordered fields per batch, including empty pairs, plain names, form spaces and late escapes.
The `boundary` fields end with an escape after 15 and 16 plain ASCII units to cover both sides of the slicing threshold.
The [sample helper](sample.dx) verifies the results after timing.
Use `tests/run-wasm.sh utf8` to [percent-encode 131,072 slashes and a single trailing slash in 917,504 units](../tests/wasm/utf8/provider.dx) on separate 4 MiB heaps without collection.

## CSV reading

Run `./dx run --allow-clock bench/csv-read.dx` to measure [CSV prefix validation](../std/csv.dx).
The [driver](csv-read.dx) first reads all 16,384 rows with source locations or as a stream.
It then keeps a prefix and validates the remaining rows, including escaped quotes, blank lines, a wide row and an error near the end.
The `letters` and `pairs` cases validate 131,072 UTF-16 units in a single field of ASCII letters or supplementary characters.
Pass one or more case names to control their order, as in `./dx run --allow-clock bench/csv-read.dx pairs letters`.
The [sample helper](sample.dx) reports median milliseconds over 15 runs after four warmups and checks counts or error offsets outside the timed interval.

Use `tests/run-wasm.sh csv` to check the [error offset after 16,384 discarded rows](../tests/csv-fixture.dx) on a fixed 4 MiB heap with collection disabled.

## CSV writing

Run `./dx run --allow-clock bench/csv-write.dx` to measure [CSV serialization](../std/csv.dx).
The [driver](csv-write.dx) times batches of 8,192 short rows, 16,384 single-field rows or a single large row.
It prepares inputs before timing and checks the final record of each batch afterward.
The [sample helper](sample.dx) reports median milliseconds per batch over 15 runs after four warmups.

Use `tests/run-wasm.sh csv` to compare output with Python's CSV writer and [encode 131,072 embedded quotes](../tests/wasm/csv/writer.dx) on a fixed 4 MiB heap.

## Hexadecimal writing

Run `./dx run --allow-clock bench/hex-write.dx` to compare both alphabets of the [hexadecimal encoder](../std/hex.dx).
The [driver](hex-write.dx) encodes 4,096 buffers of up to 32 bytes, 512 buffers of 256 bytes and one 128 KiB buffer.
Each sample checks every digit against a repeated pattern after timing.
Use `tests/run-wasm.sh bytes` to [encode 256 KiB](../tests/wasm/bytes/field.dx) on a fixed 4 MiB heap.

## Base64 decoding

Run `./dx run --allow-clock bench/base64-read.dx` to measure [Base64 decoding](../std/base64.dx) on whole and split inputs.
The [driver](base64-read.dx) encodes each input before timing and checks every decoded byte afterward.
It measures 4,096 short strings per batch, 512 strings with 385 output bytes each and individual 192 KiB outputs.
Compare three and four groups to see the transition from individual digits to groups of four.
The split cases leave one or two digits in the decoder before the rest arrives.
Use `tests/run-wasm.sh base64` to check the emitted prefix and error offset across every split of the [malformed examples](../tests/wasm/base64/check.dx).

## DEFLATE decoding

Run `./dx run --allow-clock bench/deflate-read.dx` to measure complete [raw DEFLATE streams](../std/deflate.dx).
The [driver](deflate-read.dx) decodes 2,048 short streams or 32 streams with 4,096 output bytes per batch.
It prepares the compressed bytes before timing and compares every output byte afterward.
The [sample helper](sample.dx) reports the median in milliseconds over 15 batches after four warmups.

The two large fixed blocks contain only eight-bit or only nine-bit literals.
The dynamic blocks produce 4,096 bytes using individual literals or overlapping matches.
`dynamic-literal` uses only one-bit codes.
`dynamic-boundary` alternates seven, eight, nine and eight bits per four literals to exercise both the prefix table and the longer codes.
Compare those cases separately to distinguish work per symbol from work per block.

## UTF-8 encoding

Run `./dx run --allow-clock bench/utf8-write.dx` to time [encoding and byte counts](../std/utf8.dx) separately.
The [driver](utf8-write.dx) measures 8,192 short paths or one large input per sample.
It builds each input before timing and checks the byte count and decoded text afterward.
Compare the single leading accent with repeated accents, alternating characters and runs of 16 ASCII digits and letters between multibyte characters.
The two-, three- and four-byte cases each encode 8,192 copies of a single scalar.

The `-slice` and `-range` cases encode the same field between two delimiters.
The first copies the field with `text/slice-code-units` before encoding it.
The second passes the field's original UTF-16 offsets to `utf8/encode-range`.
The driver decodes each result and compares it with the field outside the timed interval.

The `-copy` and `-direct` cases append the same strings to a reusable byte buffer starting at offset one.
The first uses `utf8/encode` and copies the bytes, while the second passes the previous end offset to `utf8/encode-into`.
The driver checks both surrounding bytes and decodes the written range after each sample.

Use `tests/run-wasm.sh utf8` to compare the emitted bytes for [every Unicode scalar](../tests/wasm/utf8/exchange.dx).

## UTF-8 decoding

Run `./dx run --allow-clock bench/utf8-read.dx` to compare [UTF-8 readers](../std/utf8.dx).
The [driver](utf8-read.dx) measures 8,192 short strings per batch and one large buffer per sample for each remaining case.
The `names` case cycles through 16 ASCII names and paths 512 times and checks the total decoded length.
It builds the input outside the timed interval and checks each final result afterward.
Each scalar count includes formatting the result as decimal text and each chunk starts with a fresh decoder.
The last case replaces one invalid lead byte per output character.

Use `tests/run-wasm.sh utf8` for [all scalar values](../tests/wasm/utf8/exchange.dx) and [incremental and replacement checks](../tests/wasm/utf8/check.dx).

## Graph walks

Run `./dx run --allow-clock bench/digraph.dx` to time [breadth-first walks](../std/digraph.dx) in both directions.
The [driver](digraph.dx) builds a self-loop, a chain, a bidirectional star and two rings before timing each graph.
The chain, star and first ring have 2,048 nodes.
The rings have three outgoing edges per node and 96 edges per node respectively, with only 256 nodes in the denser ring.

The first pull includes discovering all neighbors of the start.
A complete walk sums the node numbers plus one so that skipping node zero changes the sum.
The other batches check strong connectivity and count components.
The component count uses separate depth-first passes as a control.
The [heap checks](../tests/wasm/trees/walk.dx) walk a cycle and a complete graph in separate instances with collection disabled.

## Map copies

Run `./dx run --allow-clock bench/map-clone.dx` to measure [map/clone](../std/map.dx).
The [driver](map-clone.dx) checks the copied values before timing a batch of independent copies.
Each batch checks the sum of their sizes.
The [sample helper](sample.dx) reports median batch milliseconds over 15 samples after four warmups.

Compare eight keys with nine and 8,192 keys with 8,193 to see the effect of a resize.
The collision case puts 1,024 keys in one bucket.
The sparse cases keep only the first or last key after 8,191 removals or clear the whole map.
Text keys model source paths in small and large workspaces.

Pass names to run cases in the order given.
For example, run `./dx run --allow-clock bench/map-clone.dx workspace` to copy 4,096 paths to integers in isolation.
Run `./dx run --allow-clock bench/map-clone.dx sources workspace` to copy paths to source text first.
Earlier allocations can change the time for the same input, so compare both the full run and the isolated case with the same initial heap.

## Map changes

Run `./dx run --allow-clock bench/map-changes.dx` to measure [map/changes](../std/map.dx) when building a sorted report.
The [driver](map-changes.dx) checks the names and optional values against a sorted union with a lookup on both sides.
For a baseline on an older checkout, copy the driver there and use `(reference left right)` as the body of `collect`.

The `field`, `same` and `large` cases compare equal contents in distinct maps with four, 64 and 1,024 entries.
Each `shift` case removes one key and adds one.
The `updates` case replaces every value without changing the keys.
The `half` and `disjoint` cases vary how many keys the maps share.
Use `empty` and `added` to check reports that start with no entries.

## Map intersections

Run `./dx run --allow-clock bench/map-intersection.dx` to measure [intersections](../std/map.dx) in both argument orders.
The [driver](map-intersection.dx) first inserts 8,192 consecutive integer keys into a map.
The `-left` and `-right` suffixes show which argument holds that map.
Before timing, the driver checks that every shared key keeps its left value.
It then checks the sum of the sizes over each batch.

Use `./dx run --allow-clock bench/map-intersection.dx first last` to leave just one member in the first or last bucket and intersect with four keys.
The `early` and `late` cases use the same deletions with 4,096 keys on the other side.
Compare these with `tiny` and `miss` for four keys against the original full map.
The remaining cases keep all 8,192 entries and vary the other map from 2,048 to 8,193 entries.
Compare the two orders of a case because batch sizes differ between cases.

The implementation estimates that eight bucket checks cost about as much as probing one key.
When that estimate favors the map with more entries, it checks a prefix of the sparser map first.
This helps after deletions near the end and adds work when the surviving entries lie just beyond the prefix.
For small inputs, include the cost of choosing a scan direction when comparing revisions.

## Map previews

Run `./dx run --allow-clock bench/map-preview.dx` to time [map](../std/map.dx), [set](../std/set.dx), [graph](../std/digraph.dx) and [radix trie](../std/radix-trie.dx) snapshots.
The [driver](map-preview.dx) prepares the collections before timing each batch.
The default case requests 16 entries from 4,096 consecutive keys 2,048 times.
Other batches include collisions, missing buckets, large requests and complete snapshots with thousands of empty buckets at either end.
The trie contains 64 routes with a common prefix.
The [sample helper](sample.dx) times 15 batches after four warmups and checks the last snapshot of each batch.

Use `tests/run-wasm.sh iterators` to run the [dense and sparse requests](../tests/wasm/iterators/map.dx) on separate 2 MiB heaps with collection disabled.
The two sparse cases leave one reachable member in the first or last bucket of the scan.
The first catches allocations based on total membership and the last catches allocation of an entire window after the scan has skipped most of it.

## Bitset previews

Run `./dx run --allow-clock bench/bitset.dx` to measure [bounded bitset snapshots](../std/bitset.dx).
The [driver](bitset.dx) inserts members at different intervals in a set of capacity 65,536 before timing each batch.
Short batches request one member, 16 members or 64 members across a word boundary.
Longer previews cover full words, alternating bits and sparse sets.
Two other cases stop at the 64-word limit before finding any member or after finding only one.
The [sample helper](sample.dx) times 15 batches after four warmups and checks every index in the last snapshot of each batch.

Use `tests/run-wasm.sh iterators` to preview [131,072 consecutive members](../tests/wasm/iterators/bitset.dx) on a fixed 1 MiB heap with collection disabled.

## Bitset operations

Run `./dx run --allow-clock bench/bitset-operations.dx` to time [union, intersection, difference and subset checks](../std/bitset.dx).
Each `-scan` case visits members with `bitset/first-at-or-after` and each `-words` case calls the corresponding library function.
The [driver](bitset-operations.dx) inserts members at regular intervals in two sets of capacity 65,536 and 131,072.
The larger set uses twice the stride and has the same number of members.
Exactly half the members of either set also belong to the other.
The subset check uses the shared members as the left input.

The dense, spread, sparse and distant cases use strides of 1, 16, 256 and 4,096 in the smaller set.
A timed batch contains 2, 16, 128 and 128 operations respectively.
The [sample helper](sample.dx) reports the median of 15 batches in milliseconds after four warmups.

## Hash set operations

Run `./dx run --allow-clock bench/set-operations.dx` to compare [union, intersection, difference and subset checks](../std/set.dx).
The [driver](set-operations.dx) prepares the two sets outside each timed batch.
Each batch checks the sum of the result sizes or the number of successful subset checks.
The [sample helper](sample.dx) reports median batch milliseconds over 15 samples after four warmups.

Compare `equal` with `same` to distinguish two sets of 8,192 integers from two references to one set.
The small and uneven cases include nine elements just after the first growth and four elements on either side of a large set.
The sparse cases leave a single member after 8,191 removals.
Compare a quarter and half of the larger set on either side of a union.
The text keys share a long prefix and all keys in the collision case have the same hash.

Run `tests/run-wasm.sh iterators` for [repeated unions on a fixed heap](../tests/wasm/iterators/map.dx).
The test keeps the first or the last member and removes it from each fresh result.

## Range sets

Run `./dx run --allow-clock bench/range-merge.dx` to time [range set operations](../std/range-set.dx).
The [driver](range-merge.dx) builds 32,768 disjoint intervals before timing union, intersection and difference.
Shifting a copy by one produces interleaved endpoints and shifting by two makes every interval touch its neighbors.
Merging one short interval near either end tests the cost of processing long runs from one input.
Each sample checks the number of output ranges.
Times are medians in milliseconds over fifteen samples after four warmups.
The tiny union runs 4,096 times per sample and the late intersection runs eight times.
Each other sample runs once.

## Priority queues

Run `./dx run --allow-clock bench/priority-queue.dx` to compare [priority queues](../std/priority-queue.dx) with sorted arrays.
The [driver](priority-queue.dx) prepares a seeded shuffle of the integers from 0 to 32,767 and the same inputs in rising and falling order.
The `sort` case sorts a copy of the full input.
The other cases retain the largest 16, 4,096 or 16,384 values as the items arrive.

The `window` case sorts a copy of the first batch and uses binary search and a block copy to admit each later value above the cutoff.
The `heap` case builds a queue from the same batch and calls `push-pop` on each later value.
Rising input replaces the minimum at every step and falling input never replaces it.
Each case reports median milliseconds over fifteen samples after four warmups.
The driver checks every retained value outside the timer, draining the queue in ascending order.

## Queue collection

Run `./dx run --allow-clock bench/collect-queue.dx` to time [queues](../std/queue.dx) and [lists](../std/list.dx) collected from integer ranges.
The [driver](collect-queue.dx) checks a score for every batch and reports median milliseconds over fifteen samples after four warmups.

| Input | Items | Calls per sample |
| --- | ---: | ---: |
| `empty` | 0 | 4,096 |
| `one` | 1 | 4,096 |
| `few` | 8 | 2,048 |
| `long` | 4,096 | 8 |
| `odd` | 16,385 | 2 |

The `-create` case constructs a queue and peeks at the first item.
The `-pop` case removes the first item before peeking and `-fold` visits every item after construction.
The `-cycle` case alternates pushes and pops on a queue that holds at most one item.
The `-again` and `-try-again` cases fold an existing queue with plain and fallible steps.
The `-of-list` case folds a queue built from a prepared list.
To compare an older checkout, use `(queue/of-iter (iter/of-list xs))` in place of `(queue/of-list xs)`.
The `-list` and `-list-ok` cases count list items after collecting plain and successful results.
The `-ok` case peeks at a queue of successful results.
The `-ok-fold` case collects and folds the queue and `-ok-again` starts with the queue already built.
The `-early` and `-fail` cases stop on the first item and halfway through a nonempty range respectively.
The `-early` case uses 2,048 calls at each size.
A pull after either failure traps.

Run `tests/run-wasm.sh iterators` to check that 512 queues can [share 4,096 items](../tests/queue-model.dx) in 1 MiB without collection.

## List and iterator predicates

Run `./dx run --allow-clock bench/predicate.dx` for the [predicate benchmark](predicate.dx).
Each case repeats a search enough times to visit up to 65,536 elements.
Lists are built before timing and every iterator search starts with a fresh range.
The benchmark checks whether each search found its target.
The `find` case also checks the returned value.

| Case | Elements | Calls per sample | Target |
| --- | ---: | ---: | --- |
| `empty` | 0 | 32,768 | Absent |
| `first` | 12 | 32,768 | First |
| `small` | 8 | 8,192 | Last |
| `miss` | 32 | 2,048 | Absent |
| `long` | 65,536 | 1 | Last |
| `through` | 65,536 | 1 | Absent |

## Iterator pulls

Run `./dx run --allow-clock bench/iterator-pull.dx` for [paired ranges, complete rows and matching prefixes](iterator-pull.dx).
Each call creates fresh iterators and consumes them to exhaustion.
The paired cases add corresponding numbers in two consecutive ranges beginning at zero and one.
The prefix case reads the same number of items from the first range and rejects one more.
The driver checks each batch sum and reports the median milliseconds over 15 samples after four warmups.

| Case | Items per call | Calls per sample |
| --- | ---: | ---: |
| `empty` | 0 | 8,192 |
| `short` | 8 | 2,048 |
| `long` | 32,768 | 1 |

To compare with a revision without this driver, copy only the driver into its `bench` directory.
Use the same compiler, Wasmtime settings and input sizes for both runs.

## Iterator and array visits

Run `./dx run --allow-clock bench/iterator-visit.dx` for the [visit benchmark](iterator-visit.dx).
The driver prepares arrays of consecutive integers and their results before timing.
Each call starts a new iterator or visits the original array.
The fallible action runs on both an array iterator (`-try`) and a range (`-range`), with `-array` visiting the array directly.
The driver checks the sum of the visited values plus one per successful step and checks each expected error position.
The result fold returns the error position instead of a sum on failure.

| Case | Elements | Calls per sample | First error |
| --- | ---: | ---: | --- |
| `empty`, `one` | 0 or 1 | 16,384 | None |
| `first` | 8 | 16,384 | First |
| `short` | 8 | 4,096 | None |
| `half` | 4,096 | 16 | After 2,048 successes |
| `last`, `long` | 32,768 | 1 | Last or none |

Run `tests/run-wasm.sh iterators` to check that [folding shared results](../tests/wasm/iterators/fold-result.dx) fits in 1 MiB without collection.

## Channel selection

Run `./dx run --allow-clock bench/channel.dx` to time [channel selection](../std/channel.dx) and single message exchanges.
The [driver](channel.dx) prepares the input arrays before timing and checks the sum of each batch.

| Case | Channels | Calls per sample |
| --- | ---: | ---: |
| `one` | 1 | 16,384 |
| `few` | 8 | 4,096 |
| `long` | 4,096 | 8 |

The `-idle` and `-closed` cases scan empty channels.
The `-one-open` case reaches the only open input after wrapping.
The `-last` case selects the last channel and `-wrap` finds a buffered item on a closed channel after wrapping.
The `-first` case always polls 16,384 times with a buffered item at the starting position.
Each `-cycle` call alternates sends and receives on a single channel for 1, 8 or 4,096 messages respectively.

Run `tests/run-wasm.sh iterators` to check that [three scans of 131,072 inputs](../tests/wasm/iterators/channel.dx) fit in 1 MiB without collection.

## Vector visits

Run `./dx run --allow-clock bench/vector-visit.dx` to time [vector callbacks](../std/vector.dx) with and without errors.
The [driver](vector-visit.dx) builds each input in descending order before taking any samples.
It sums the same values with a unit fold, an array snapshot, an iterator and a direct visit.
Each loop has one callback per element and result type.
Adding a second callback to only one loop can change how the compiler calls it.

The complete batches visit empty and single-item vectors 8,192 times, eight items 4,096 times, 256 items 128 times and 32,769 items once.
The early error stops at the eighth of 4,097 items on each of 256 traversals.
The last error stops at item 32,769.
Each fallible run checks the rejected value and each batch checks the accumulated sum.

The `-map-copy` and `-map-vector` rows compare mapping a snapshot with mapping the vector directly.
The complete batches add one to each element and sum the endpoints of each nonempty output.
The fallible batches stop at the same positions as the visits and sum the inputs through the rejected item.
The [array heap check](../tests/wasm/arrays/small-heap.dx) maps 524,288 integers and fails a second mapping at index one.
With collection disabled, 5 MiB fits the vector and the first output but cannot hold another copy of the input.

The [fixed heap checks](../tests/wasm/iterators/vector.dx) visit 196,608 integers with 1 MiB and collection disabled.
The fallible callback reuses a single success value.

## Array sorting

Run `./dx run --allow-clock bench/array-sort.dx` to measure [stable sorting](../docs/spec/collections.md).
The [driver](array-sort.dx) prepares ordered, reversed, shuffled and equal inputs, shuffled groups of four equal keys, arrays with swapped endpoints and two sorted halves of even and odd values.
The `last-low` case puts the smallest value at the end of an otherwise ordered array to measure reuse of a long sorted prefix.
Each shuffled batch uses a separate reproducible seed for every array.
It times `array/sorted` on batches of 2,048 arrays of length 8, 528 of length 31, 16 of length 1,024 and one of length 65,536.
The `sort-copy` case clones the same shuffled inputs and calls `array/sort` on each copy.
Running both entry points together checks [forwarding the same comparison function](../docs/spec/elimination.md) into shared code.
After every batch it checks that each result is distinct from its input and compares every element with the expected value.
Each line gives the length, input shape and median batch time in milliseconds over 15 samples after four warmups.

## Array growth

Run `./dx run --allow-clock bench/array-growth.dx` to measure [fallible array operations and partitioning](../docs/spec/collections.md).
The [driver](array-growth.dx) reports median batch times in milliseconds over 15 samples after four warmups.
It builds each input before timing.

| Batch | Entries | Array operations | Callback result |
| --- | ---: | ---: | --- |
| `empty` | 0 | 8,192 | No call |
| `single` | 1 | 8,192 | Success |
| `small` | 8 | 4,096 | Success |
| `medium` | 256 | 128 | Success |
| `large` | 32,769 | 1 | Success |
| `early` | 4,097 | 2,048 | Error at index 7 |
| `last` | 4,097 | 8 | Error at index 4,096 |

Each batch runs separately for `array/try-init`, `array/try-map` and `array/try-map-indexed`.
The driver checks each output length and a sum of the first and last values or the first error index.
The `partition` case splits 65,536 alternating even and odd values and checks both sides in order after timing.

## Array filters

Run `./dx run --allow-clock bench/array-filter.dx` to time [filtering](../docs/spec/collections.md) with the checkout compiler.
The [driver](array-filter.dx) rotates the four operations through four warmup rounds and nine measured rounds.
It reports the median time in milliseconds for each operation.
It creates the input before timing and checks the length, order and value or object identity of every result after timing.

Compare inputs with no matches, both endpoints, a prefix, a suffix, alternating matches and every element.
The dense cases include lengths one past 4,096, 16,384 and 65,536 to measure the cost of growing at the last element.
Compare [standalone size](size.md) and run `tests/run-wasm.sh arrays` for the [small heap checks](../tests/wasm/arrays/small-heap.dx) alongside the timings.

The benchmark deliberately uses both `array/filter` and `array/filter-indexed` on the same integer array.
At `1d079a50` they shared an indexed loop whose predicate could come from either call.
Separate loops let the compiler [resolve both calls](../docs/spec/elimination.md) when each has one known target.

On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, four alternating runs per version gave the following medians for 250,000 matches.
Both versions used the same clock host on a single CPU.

| Operation | Shared loop | Separate loops |
| --- | ---: | ---: |
| Integer filter | 3.026 ms | 0.750 ms |
| Indexed filter | 2.710 ms | 0.760 ms |
| Filter and map | 3.720 ms | 3.720 ms |
| Reference filter | 3.614 ms | 3.404 ms |

The benchmark command shrank from 7,953 to 7,939 bytes.
Compare stripped commands that use each operation alone as well.
For a four-element input, the plain filter example shrank from 603 to 512 bytes while a command selecting between both signatures grew from 645 to 748 bytes.

## Checked array reads

Build [the lookup loop](../tests/wasm/known-branches/lookup-loop.dx) as a standalone command.
The exported `measure` function takes an iteration count and sums 20, 24 and two misses worth −1 each per group of four.
For 4,000,000 iterations the result must be 42,000,000.
Run `tests/run-wasm.sh known-branches branch-command` to exercise the same loop with a noncollecting 128 KiB heap.

On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, the following medians include process startup.
The three versions ran in rotating order on one CPU for twelve samples each.
The [precompiled inputs](README.md) used the same 128 MiB initial heap and a disabled engine cache.
The zero-iteration median was 1.3 ms for each version.

| Compiler and library | Stripped bytes | Four million reads |
| --- | ---: | ---: |
| Both at `0784448c` | 288 | 36.226 ms |
| Same compiler with an unsigned bounds check | 275 | 36.249 ms |
| [Direct lookup match](../docs/spec/control-emission.md#checked-array-reads) | 185 | 4.621 ms |

## Semantic versions

Run `./dx run --allow-clock bench/semver.dx` to measure [parsing and precedence](../std/semver.dx).
The [driver](semver.dx) prepares each batch before timing and checks the results afterward.
It parses 4,096 typical spellings, 256 versions with wide numbers or 128 versions with many identifiers.
Comparisons use parsed versions and include long shared prefixes, mixed identifiers and numeric differences beyond machine precision.
Use the [standalone format checks](https://github.com/dialect-x/app/blob/main/tests/formats.sh) to exercise [selection from stdin](https://github.com/dialect-x/app/blob/main/app/latest.dx) including the first spelling on a tie.

## WIT strings

Generate a minimal text adapter in each checkout to measure [string lifting](../docs/spec/components.md#strings) without the cost of a component call.
Run the [driver](wit-string.dx) against the generated bindings.

```sh
(
  set -euC
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  export DX_CACHE_DIR="$work/cache"
  cp bench/wit-string.dx bench/sample.dx "$work/"
  mkdir "$work/wit"
  printf '%s\n' 'package bench:text@1.0.0;' 'world reader { export length: func(value: string) -> u32; }' > "$work/wit/lib.wit"
  printf '%s\n' '(library "text-bench" (target read (component "adapter.dx") (world "bench:text/reader@1.0.0")))' > "$work/lib.dx"
  ./dx deps --wit --target read --write-adapters main "$work"
  ./dx run --allow-clock "$work/wit-string.dx"
)
```

The driver writes each field into canonical memory once and checks the last decoded value after every timed batch.
The empty and short fields use 16,384 reads per batch.
The `short-prefix` case uses 4,096 reads of 128 bytes with a multibyte character after the first 32 bytes.
The remaining cases use 512 reads of about 1 KiB each.
Compare the same four-byte character at the start, middle and end with ASCII and alternating text.

## WIT names

Run `./dx run --allow-clock bench/wit-id.dx` to measure [WIT name validation](../std/wit-id.dx).
The [driver](wit-id.dx) checks a lowercase identifier, a label that allows uppercase words and a function name with an optional resource prefix.
Long inputs distinguish scanning one word from processing many hyphenated words.
The leading and trailing hyphens put an error at opposite ends of equally long labels.
Package and interface cases include a second version separator to measure rejection before semantic version parsing.
Compare each row with the same row on the other revision because the batch sizes differ.

## Line positions

Run `./dx run --allow-clock bench/line-position.dx` to measure [source locations](../std/line-index.dx).
The [driver](line-position.dx) times a backward scalar column lookup separately from building an index for repeated lookups.
The input covers source lines, adjacent line breaks, tabs, supplementary characters and unpaired UTF-16 units.
The editor cases check valid offsets and cuts inside CRLF or a surrogate pair with the index already built.
Each case checks its answer outside the timer.

## Source map lookups

Build [the lookup command](../tests/fixtures/source-map/lookup.dx) with `./dx build tests/fixtures/source-map/lookup.dx -o lookup.wasm`.
It decodes six markers once and queries four million byte offsets in a repeating range of 32.
Each pass covers the missing prefix, a mapped interval, repeated offsets and two explicit gaps.
The command checks the sum of each mapped byte offset and its source line, counting misses as −1.
Run `tests/commands.sh source-map` to check the same workload on a fixed 128 KiB heap without collection.

On Linux amd64 with a Ryzen 9 7950X3D and Wasmtime 48.0.11, each row gives medians from nine alternating measurements after a warmup.
Both versions used the compiler at `a5d7a6b8`.
Checking used a warm engine cache and execution used [private precompiled inputs](README.md#compare-two-revisions) with the cache disabled.
Both timings include process startup.

| Library | Stripped bytes | Check | Four million lookups |
| --- | ---: | ---: | ---: |
| Generic upper bound at `a5d7a6b8` | 2,411 | 54.784 ms | 320.460 ms |
| Direct offset comparison at `eb43b7de` | 2,185 | 52.523 ms | 37.333 ms |

## Source map encoding

Run `tests/commands.sh source-map` to [encode a map](../tests/fixtures/source-map/encode.dx) on a 5 MiB heap without collection.
The command saves a prefix of 4,100 code units, grows the map to 1,048,580 units and checks every digit and comma in both snapshots.
Each update either maps an interval with a two-digit generated delta or starts an unmapped gap.
The builder stores digits in packed chunks and shares one immutable success result across updates.

These measurements used Linux amd64, a Ryzen 9 7950X3D, Wasmtime 48.0.11 and the compiler at `8c9ff8c3`.
The heap column gives the smallest working size in 64 KiB steps with the null collector.
The medians cover thirteen measurements after a warmup and include process startup.
Checking used a warm engine cache and execution used [private precompiled inputs](README.md#compare-two-revisions) with the default collector and the cache disabled.

| Builder | Stripped bytes | Heap | Check | Encode and verify |
| --- | ---: | ---: | ---: | ---: |
| Integer vector at `8c9ff8c3` | 1,531 | 26,688 KiB | 52.367 ms | 22.184 ms |
| [Packed chunks](../std/source-map.dx) | 1,387 | 4,160 KiB | 52.949 ms | 12.828 ms |

The stripped [mapping command](../tools/mapped.dx) grew from 30,632 to 30,674 bytes.
The [call position benchmark](emission.md#repeated-call-positions) checks the rendered sidecar outside its compiler timer.

## Source map decoding

Run `tests/commands.sh source-map` to decode [65,537 markers](../tests/fixtures/source-map/decode.dx) on a fixed 5 MiB heap without collection.
The command alternates mapped intervals and gaps, checks the position at each boundary and checks a final backward column delta.
The final marker forces one more growth of the temporary vector.
Decoding keeps the first error on the reader and shares a single missing position among all gaps.
The finished index retains an array of exactly the decoded length.

The following comparison used Linux amd64, a Ryzen 9 7950X3D, the compiler at `eb43b7de` and Wasmtime 48.0.11.
The heap column gives the smallest working size in 64 KiB steps with the null collector.
Timings include startup and give the median of eleven alternating measurements after a warmup.
Checking used a warm cache and execution used the default collector with the engine cache disabled and [private precompiled inputs](README.md#compare-two-revisions).

| Library | Stripped bytes | Heap | Check | Decode and verify |
| --- | ---: | ---: | ---: | ---: |
| Per-field results at `eb43b7de` | 2,891 | 14,528 KiB | 51.742 ms | 94.761 ms |
| Reader with shared gaps at `8c9ff8c3` | 2,617 | 4,800 KiB | 52.522 ms | 14.498 ms |

## Wasm imports

Build [the import fixture](../tests/wasm/import-sections/small-heap.dx) with `./dx build --module tests/wasm/import-sections/small-heap.dx -o imports.wasm`.
Run `wasmtime run --invoke expanded imports.wasm` and `wasmtime run --invoke ranges imports.wasm` separately.
Both return 8,192 after checking every result.
The first checks ordinary function imports and the second checks the positions of names sharing one descriptor.
Run `tests/run-wasm.sh import-sections` for the [fixed heap checks](../docs/spec/compiler-tests.md).

The comparison used Linux amd64, a Ryzen 9 7950X3D, Wasmtime 48.0.11 and the compiler at `406f4642`.
The heap columns give the smallest working size in 64 KiB steps with the null collector.
Timings include process startup and report the median of 31 alternating measurements after three warmups.
Checking used a warm cache and execution used the default collector with [private precompiled modules](README.md#compare-two-revisions) and the engine cache disabled.

| Reader | Module bytes | Check | Expansion heap | Expansion | Range heap | Ranges |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Materialized groups at `406f4642` | 14,634 | 55.154 ms | 4,864 KiB | 6.314 ms | 2,112 KiB | 4.277 ms |
| Direct collection | 13,122 | 54.329 ms | 2,944 KiB | 4.970 ms | 704 KiB | 3.230 ms |

## Wasm exports and sections

Build the [export fixture](../tests/wasm/export-sections/small-heap.dx) and the [section fixture](../tests/wasm/section-layout/small-heap.dx) separately.
Each call returns 12,000 after checking every entry in binary order.

```sh
./dx build --module tests/wasm/export-sections/small-heap.dx -o exports.wasm
./dx build --module tests/wasm/section-layout/small-heap.dx -o sections.wasm
wasmtime run --invoke exports exports.wasm
wasmtime run --invoke sections sections.wasm
```

The export fixture constructs 12,000 distinct three-letter names with two-byte function indices.
The section fixture constructs 12,000 custom sections with empty names.
Run `tests/run-wasm.sh export-sections section-layout` to check them with collection disabled in [fixed heaps](../docs/spec/compiler-tests.md).
For the minimum heap, vary both `gc-heap-initial-size` and `gc-heap-reservation` together in 64 KiB steps with `gc-heap-may-move=n` and `-C collector=null`.

Both builds used these fixtures and the compiler from `41eab101` on a Ryzen 9 7950X3D running Linux amd64 with Wasmtime 48.0.11.
The [v0.6.0 compiler](https://github.com/dialect-x/dx/releases/tag/v0.6.0) is byte-identical and its standard library contains the same baseline readers.
Rebuilding with that public compiler reproduced all four fixture binaries and minimum heaps.
Each time is the median of 31 alternating measurements after three warmups on one logical CPU.
The measurements include startup with the default collector, [private precompiled modules](README.md#compare-two-revisions) and the engine cache disabled.

| Fixture | Previous heap | Updated heap | Previous time | Updated time | Previous bytes | Updated bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Exports | 3,968 KiB | 2,624 KiB | 20.331 ms | 12.103 ms | 5,000 | 4,447 |
| Sections | 1,472 KiB | 896 KiB | 8.843 ms | 2.691 ms | 1,896 | 1,768 |

The readers handle one-byte lengths directly and use the full LEB128 decoder for longer or missing fields.
They translate decoder errors at the call site so successful reads can pass their values through without another result wrapper.

To isolate code size, build one command per reader and strip each binary with `wasm-tools strip`.
The command passes an empty core module to the reader, counts the results and traps on a count below `-1`.
Single-value queries return 42 on success and all readers return `-1` on error.
The unused import and the command without that import produced identical bytes.

| Command | Previous bytes | Updated bytes |
| --- | ---: | ---: |
| Core or component sections | 1,726 | 1,605 |
| Exports | 4,648 | 4,100 |
| Import groups | 12,141 | 12,127 |
| Expanded imports | 12,163 | 12,149 |
| Import name ranges | 11,939 | 11,924 |
| Function interface | 25,452 | 24,996 |
| Module name | 10,076 | 10,070 |
| Unused import | 97 | 97 |

## Expression evaluation

Run `bench/eval.sh` with a current standalone compiler.
Repeat with `bench/eval.sh --timeout 100` to include the per-call deadline in both modes.
Use `bench/eval.sh --type` to check the same expressions without emitting or running their modules.
The resident check requires exactly the success flag and inferred type.
Use `bench/eval.sh --import std/path` for path resolution and append `--type` for type queries over the same calls.
Use `bench/eval.sh --import evaluation` for a project call through the compiler's own import graph.
The project case passes consecutive integers to `evaluation/scalar-value`, checks their printed values and repeats the last call 250 more times in the same session.
This separates the cost of checking a changed argument from repeating an identical expression.
Keep `compiler/` unchanged between comparisons and use a separate absolute `DX_CACHE_DIR` for each compiler.
Alternate runs on the same host to account for load and engine cache variation.
The driver builds the compiler once before measurement unless `DX_COMPILER` selects an existing command.
The benchmark checks 12 different expressions in separate launcher processes and runs 251 in one resident session starting with those same expressions.
It reports the mean fresh process time including shutdown, the first resident reply including startup and the mean, 50th percentile and 95th percentile of each group of 250 round trips.
The [dX driver](eval.dx) starts the resident evaluator after validating all fresh results and publishes timings only after a successful exit.
The engine may cache compiler code between processes.

## Text margins

Run `./dx run --allow-clock bench/margin.dx` to time [indentation](../std/text.dx) on small blocks, dense lines, mixed endings and long lines.
The [driver](margin.dx) compares each result after timing and reports the median of 15 samples after four warmups.
The small cases process 4,096 blocks per sample.
The `late` case loses its entire common margin on the last line.
The [fixed heap check](../tests/wasm/text/run.sh) reindents 65,536 lines in 1.25 MiB with collection disabled.
To measure a version without `text/reindent`, set the body of `both` to `(text/indent (text/dedent s) "> ")`.

## Stored prefix lookup

Run `./dx run --allow-clock bench/prefix.dx` from the repository root.
The [Wasm workload](prefix.dx) compares a linear scan with a compressed radix trie for the longest stored prefix of each request.
It prepares numbered routes and a shared fallback before timing.
Each batch includes 4,096 requests split equally between exact keys, longer paths, fallback matches and misses.
The runner checks the sum of matched lengths against an independent calculation.
It alternates the lookup order, discards four warmup rounds and reports medians over nine rounds.
Construction time covers the trie alone and stays separate from both lookup timers.
The [sample helper](sample.dx) reports milliseconds rounded to three decimal places.
Recheck both strategies on the intended host because the native command runtime and the earlier Node harness can give different crossover points.
Include construction cost when evaluating a short-lived command and use representative key distributions before choosing an index.

Run `./dx run --allow-clock bench/prefix-completion.dx` to time [limited completions](prefix-completion.dx).
The driver requests five keys, 32 keys and every key from a single branch with 64, 512 or 4,096 children.
For mixed keys it steps through the available code units by 4,051 and for the ordered control it uses consecutive code units.
The batches use 200, 24 and four lookups respectively.
The numbered route cases make 300 requests for five results, 100 for 16 and one for all 4,097.
The driver compares every selected key with a sorted reference before timing and checks the total result count after each batch.

Run `./dx run bench/prefix-update.dx` to compare [incremental removal](prefix-update.dx) with rebuilding a trie of 4,097 routes after deleting 64, 2,048 or 3,072 keys.
Both paths start with the keys to remove and the survivors already selected.
Rebuilding can be faster for large batches if the caller already has the survivors.
Outside the timer the driver checks the new size, looks up each survivor and restores the removed routes by inserting each one again.

The same command compares collecting completions and removing each key with a single `trie/remove-prefix` call.
The prefixes `service/173`, `service/17`, `service/1` and `service/` select 11, 111, 1,111 and 4,097 routes.
Both timings include finding the keys.
Each run checks the number removed, restores the routes and verifies the complete index outside the timer.
Each time is the median in milliseconds over 15 samples after four warmups.
