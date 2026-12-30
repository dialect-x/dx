# Collection traversal, folds and iterators

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

The [array](../../std/array.dx) and [vector](../../std/vector.dx) search loops compare each predicate result with a boolean stop condition.
A search with a known predicate can call it directly.
A loop shared by different predicates still uses the callback supplied by each caller.

[`vector/pack-into`](../../std/vector.dx) writes the low byte of each integer in insertion order.
The [packing checks](../../tests/wasm/arrays/pack.wast) verify that an invalid range traps before any bytes change.
The [array driver](../../tests/wasm/arrays/check.dx) checks stable ordering by walking residue classes and compares binary search results with linear counts.
It also checks probe counts, repeated visits and row identity after an interrupted sort.

The [stable sorter](../../std/array.dx) uses binary insertion on ranges of up to 16 items.
Each insertion checks where the preceding item landed and searches any remaining candidates for the position after matching keys.
For a larger array the sorter finds the longest nondecreasing prefix.
If that prefix covers the array, the sort finishes without allocating a merge buffer.
Otherwise the recursive calls skip ranges already in the prefix and resume insertion at its end when it covers part of a small range.
Merges share a buffer that holds the left half of the input, rounded down.
A merge skips halves whose boundary keys are already in order.
When the largest right key is strictly smaller than the smallest left key, the two halves can exchange places without reversing any ties.
Otherwise the merge reads the saved left half and the original right half, taking the left item first on ties.
The [fixed heap test](../../tests/wasm/arrays/small-heap.dx) limits the temporary storage and the [sorting benchmark](../../bench/workloads.md#array-sorting) checks each result.

[`array/partial-sort-with`](../../.claude/skills/dx/references/standard-library/ordering.md) selects the first `k` items of a stable sort in place.
Selection can reverse an initial strictly decreasing run because there are no ties inside it.
For a short prefix it keeps the best `k` items sorted and stages up to `k` later candidates in the following slots.
An item that compares equal to the current cutoff already has `k` earlier items ahead of it.
Swapping each better item into the next free slot preserves candidate order and leaves unread items untouched.
Each batch reuses the same merge buffer and the sorter skips the already ordered prefix.
Small arrays use binary insertion and a large limit uses the ordinary sort when its merge buffer fits in `k` slots.
For positive limits the worst case takes O(n log(k + 1)) comparisons and at most `k` temporary array slots.

The [list](../../std/list.dx) and [array](../../std/array.dx) modules traverse list spines directly for reversal, concatenation and copying into arrays.
[Recovery tests](../../tests/gc-recovery.mjs) rebuild a program that combines these operations twice and check that the last group remains shared.

[Map lookup](../../std/map.dx) with `map/get-or` returns a stored value, including a null, or a ready default for an absent key.
The [symbol index](../../compiler/symbol.dx) and [sparse sampler](../../std/random.dx) now use it.

[Maps](../../std/map.dx) provide `update-or-insert` to change an existing value or insert an initial one.
[Group counts](../../std/fold.dx) and the [file summary](https://github.com/dialect-x/app/blob/main/app/file-summary.dx) share one increment function across each traversal.

[Maps](../../std/map.dx) append values to per-key vectors with `map/push`.
A missing key starts with [`vector/single`](../../std/vector.dx) and subsequent pushes preserve the vector.
[Map tests](../../tests/map.test.dx) cover colliding keys, growth and removal.

[Vector append](../../std/vector.dx) copies the occupied part of another vector in order.
The compiler uses it to assemble Wasm sections, callback bodies and declaration lists.
The [vector tests](../../tests/vector.test.dx) cover self-appends across growth and preserve the length seen by existing cursors.
`vector/append-range` copies an array range into a vector and checks the bounds before changing it.
`vector/map-range-into` and `vector/try-map-range-into` transform a half-open vector range into an existing array in order.
Both trap before the first call if either range is invalid.
On a callback error the fallible operation preserves the successful writes and leaves the remaining slots untouched.
The [Wasm encoder](../../compiler/binary.dx) copies runs of finished bytes between function references, source markers, delayed loads and hints.
The [encoder tests](../../compiler/binary.test.dx) check exact bytes and source offsets at the boundaries.

[Array maps](../../std/array.dx) apply the callback directly in ascending index order.
`array/map-vector` and `array/try-map-vector` visit the elements present at entry in insertion order and produce a fresh array without copying the input.
Both ignore items appended by the callback.
The [Wasm emitter](../../compiler/emit.dx) uses the first operation for debug names and the [reader](../../std/reader.dx) uses the second to stop at the first failed parse.
The [source map reader](../../tools/source-map.dx) uses `array/map-indexed` to number requests before sorting by byte offset.
[Frame tests](../../tools/source-map.test.dx) cover duplicate offsets, invalid requests and unmapped gaps.
[`array/try-map-indexed`](../../.claude/skills/dx/references/standard-library/results.md#collecting-results) supplies each index before its element so [JSON decoders](../../std/json.dx) and [JSON-RPC clients](../../std/jsonrpc.dx) can identify the first invalid input.
The outputs of `array/try-init`, `array/try-map`, `array/try-map-indexed` and `array/try-map-vector` grow as calls succeed.
Each operation checks the callback result before reserving more slots and caps capacity at the requested length.
The [small heap check](../../tests/wasm/arrays/small-heap.dx) exercises a failure at index one when the full output cannot fit.
The [traversal tests](../../tests/array-traversal.test.dx) cover later writes, empty inputs and failures across growth boundaries.
The [batch tests](../../tests/jsonrpc.test.dx) distinguish missing fields from explicit nulls and check the original response index.
Run `tests/run-wasm.sh jsonrpc` to verify [pending request identity and exact batch replies](../../tests/wasm/jsonrpc/check.dx) across Wasm modules.

[`array/maybe-get`](../../std/array.dx) returns `None` for a negative index or one at or beyond the array length.
A stored null is still a hit when a [direct lookup match](control-emission.md#checked-array-reads) skips the option allocation.

[`vector/get`](../../std/vector.dx) reads a zero-based index and traps outside the current length, including spare capacity.
[`vector/maybe-get`](../../.claude/skills/dx/references/standard-library/sequences.md) remains available for uncertain indices.
The [emitter](../../compiler/emit.dx) searches local slots from the most recent binding and forwards captures from enclosing functions without allocating an option per slot.

[Maps](../../std/map.dx) store nullable links to entries without extra wrappers.
A missing key returns `None` and a stored null still returns `Some` from both `map/get` and `map/take`.
Use `(map/update-or-insert table key initial change)` to store `initial` on a miss or call `change` once on the current value.
The callback can change the same table before returning the final value for that key.
The [editor adapter](../../compiler/adapter.dx) uses `map/clone` to copy a snapshot’s mappings while sharing immutable file texts.
The copy preserves iteration order and bucket placement without hashing or comparing keys.
[Map tests](../../tests/map.test.dx) exercise collisions, growth, nested updates, replacement and removal.
The private layout changed, so rebuild both sides of any Wasm interface that passes maps, sets or values containing them.

[`array/filter-map`](../../.claude/skills/dx/references/standard-library/packed.md#array-traversal) transforms each element once, collecting the values in `Some` and skipping `None`.
`array/filter`, `array/filter-indexed` and `array/filter-map` grow the output with the matches and trim spare slots after the last call.
Plain and indexed filters use separate loops so that each predicate can have a [direct call](elimination.md) when a program uses both signatures.
The [small heap fixture](../../tests/wasm/arrays/small-heap.dx) retains only the first and last of 524,288 elements.
[Traversal tests](../../tests/array-traversal.test.dx) exercise mutations, nullable elements and long runs of skipped values.
The [filter benchmark](../../bench/workloads.md#array-filters) compares sparse and dense results across growth boundaries.
The [selector](../../std/selector.dx) uses it to collect written declaration names.

[`array/partition`](../../.claude/skills/dx/references/standard-library/packed.md#array-traversal) splits the input into matches and nonmatches in one pass.
Each output preserves order and reference identity in independent slots.
The [signature printer](../../compiler/signature.dx) separates direct callback dependencies from projected paths before displaying their effects.
The [position tests](../../compiler/position.test.dx) check projected paths, repeated calls and direct slots together.

[`std/immutable-array`](../../std/immutable-array.dx) provides `maybe-get`, `fold` and `try-fold`.
Use `iter/of-immutable-array` for lazy traversal or `array/of-immutable-array` for independently writable slots.
Immutable arrays implement both `fold/Foldable` and `fold/TryFold`.

`equal/same` compares mutable byte arrays by their current lengths and contents.
`ref/same` checks buffer identity.

## Shared folds and collection contracts

`vector/append` extends the first vector in place with the original elements of the second.
Appending a vector to itself duplicates its original contents once and preserves element identity.
[Vector visits and searches](../../tests/vector.test.dx) traverse the original elements in order and ignore later appends.
`vector/for-each` runs an action on each element and `vector/try-for-each` stops at the first error.
Both keep the original backing array during traversal, so the callback can append even when the vector must grow.
`vector/any`, `vector/all` and `vector/find` stop as soon as the result is known.
`array/find-index` and `vector/find-index` return the zero-based position of the first match or `None`.
The compiler uses these operations to locate declaration parameters, detect duplicate bounds and check for overlapping implementations.

[Shared folds](../../.claude/skills/dx/references/standard-library/folds.md) use `fold/Foldable` to infer callback inputs across arrays, lists, vectors, queues, iterators, homogeneous pairs and user-defined collections.
Import `std/fold` for `fold/left`, `fold/for-each` and `fold/count-if`.
The command binary stays identical when the import is unused.

[Reductions](../../tests/fold.test.dx) start with the first item and combine the remaining items from left to right.
`fold/reduce` returns an option and `fold/try-reduce` wraps that option in a result to distinguish empty input from a failed step.
`fold/min` and `fold/max` use the ordering methods of the item type.
`fold/min-by` and `fold/max-by` evaluate each key once and keep the first item on a tie.

[Grouping](../../tests/group.test.dx) evaluates the key once per item and requires only the key to implement `hash/Hash`.
`fold/group-by` preserves traversal order in a fresh vector per key.
`fold/count-by` keeps an `i32/T` count per key without storing the items.
`fold/try-group-by` and `fold/try-count-by` return the complete map on success or the first key error.
The failing item is consumed and later items remain available.

[Shared searches](../../tests/fold.test.dx) use `fold/TryFold` for `fold/any`, `fold/all`, `fold/find`, `fold/find-index` and `fold/find-map`.
Queues preserve arrival order and remain available for another traversal.
[Sequence searches](../../tests/sequence-search.test.dx) count positions from zero at the beginning of each search.
`list/any` and `list/all` short-circuit and `list/find-index` returns the first matching position.
`iter/find-index` consumes through the match and leaves the remaining items available.

[Fallible iteration](../../tests/unfold.test.dx) starts with `iter/try-unfold` and a state transition returning `(result/T (option/T (pair/T Item State)) E)`.
The iterator yields an `Ok` per item and at most one final `Err`.
Normal exhaustion produces no further item and neither terminal case calls the transition again.
`iter/fold-results` combines successful items with a plain step and returns the first error without pulling again.

[`option/transpose` and `result/transpose`](../../.claude/skills/dx/references/standard-library/results.md#transposing-nested-options-and-results) exchange the nesting of optional and fallible values.
The [conversion tests](../../tests/transpose.test.dx) check each tag combination and reference identity in both directions.
`iter/try-zip-longest` uses `option/transpose` to propagate a failed pull separately from a missing item.

Run `./dx test tests/queue.test.dx` to check the [queue model](../../tests/queue-model.dx) against an array after every history of up to six pops and pushes of two distinct objects with equal payloads.
It checks that both iteration and `queue/try-fold` visit every item by identity.
It repeats those comparisons with `queue/of-list`, including the empty queue and repeated references.
A failure reports a shortest history in operation order.

The [fallible collectors](../../tests/collect.test.dx) expose `try-of-iter` in the array, vector, list, queue, map and set namespaces.
They preserve the ordering and duplicate rules of `of-iter` and return either the complete collection or the original error payload.

[List sizing](../../tests/list.test.dx) uses `list/length` for full counts and `list/compare-length` for a bounded comparison with an `i32/T` count.
The latter returns `order/T` without requiring the elements to implement `order/Ord`.
The compiler counts repeated callback sites and the Wasm reader checks result arity with these operations.

`list/for-each` and `list/try-for-each` visit items in order with bounded call-stack space.
The fallible traversal stops at the first error and preserves its identity.
Both skip the callback on empty input.
Use `fold/for-each` for code that works across collection types.

[`array/fold-right`](../../.claude/skills/dx/references/standard-library/packed.md#array-traversal) visits slots in descending order and calls the step with the element first.
The [import walker](../../compiler/library.dx) uses it to prepend targets in source order without copying the rest of the work list.

`list/append` shares the right tail and reuses the nonempty input if either side is empty.
`list/concat` and `list/flat-map` join groups in linear time and share the last nonempty group.
`list/flat-map` evaluates each callback once in input order.

[Folding a collection of results](../../.claude/skills/dx/references/standard-library/folds.md) uses `fold/try-values`.
A `fold/TryFold` receiver with item `(result/T A E)` supplies both the callback input and the error type.
Traversal stops on the first input or callback error and leaves the rest of an iterator unread.

## Iterating and batching

[Mutable cursors](../../.claude/skills/dx/references/standard-library/iterators.md#adapting-a-mutable-cursor) implement `iter/Cursor` and adapt to `iter/T` with `iter/of-cursor`.
CSV rows, decoded CLI input, streamed lines and words return optional items directly.
Iterators and lookahead cursors share this contract.
The existing iterator representation keeps its direct pull operation and avoids an extra forwarding call.

[`iter/of-pull`](../../std/iter.dx) adapts an existing source and a function returning one optional item.
After `None` it clears its reference to the source and makes no further calls.
[`zip-with`](../../tests/iter.test.dx) and [`zip-all`](../../tests/selection.test.dx) stop at the first missing item, preserving the consumption of earlier inputs in the same round.
[`lookahead/take-while`](../../tests/lookahead.test.dx) stops at the first rejection and leaves that item in the lookahead buffer.

Run `tests/run-wasm.sh iterators` for the [fixed heap checks](../../tests/wasm/iterators/pull.dx).
The checks fit 16,384 pair combinations, 12,288 rows and a 16,384-item prefix into separate 1 MiB heaps without collection.
The exhausted iterator also stays live while a second three MiB item replaces its source in a five MiB heap.

[Iterator batches](../../.claude/skills/dx/references/standard-library/iterators.md) collect consecutive items into independent arrays on demand with `iter/chunks`.
For overlapping pairs, `iter/pairwise` reuses the right item as the next left item without allocating a window array.
It consumes at most two items on the first pull and one per subsequent pull until permanent exhaustion.
For overlapping runs, `iter/windows` yields complete windows and advances by one item between results.
Use `iter/runs-by` for maximal runs of equal keys in input order.
It computes each key once and requires only `equal/Eq`.
The iterator consumes one item past a run when available and stores that item and its key for the next pull.
An empty input yields no runs and the first end of input permanently exhausts the source for this iterator.
Use `iter/dedup-by` to yield the first item of each run without reading ahead.
It computes one key per consumed item and retains only the most recently emitted key for comparison with `equal/Eq`.
The [cursor tests](../../tests/cursor.test.dx) verify exact pull counts, early termination, nonpositive sizes and a short final batch.
