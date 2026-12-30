# Ordered indexes, sorting and text prefixes

[Specification](../../spec.md) · [Standard library](index.md#standard-library) · [Glossary](../glossary.md)

[`range-set/maybe-at` and `range-map/maybe-at`](../../.claude/skills/dx/references/standard-library/ordered.md#sparse-ranges) select a normalized interval by zero-based position in constant and logarithmic time respectively.
Both return `None` outside the collection.
The [preview planner](../../compiler/preview.dx) uses the same indexed operations for intervals and ordered trees.
Each endpoint and map value shares the existing display budget and the outer length counts normalized intervals.

## Persistent ordered collections

The [ordered index and bag](../../.claude/skills/dx/references/standard-library/ordered.md) share unchanged subtrees and cache occurrence counts.
The [median command](https://github.com/dialect-x/app/blob/main/app/median.dx) removes the oldest observation from each sliding window and selects by rank without sorting.
Run the [application median checks](https://github.com/dialect-x/app/blob/main/tests/median.sh) for independent comparisons and `./dx test tests/rb-tree.test.dx tests/bag.test.dx` for model and snapshot checks.

## Priority queues

A [mutable priority queue](../../.claude/skills/dx/references/standard-library/sequences.md#priority-queues) stores each item once in the occupied prefix of a binary heap.
A parent never follows either child in the supplied order.
To replace a subtree root, move the earlier child up until a leaf is free and then move the replacement up within that subtree.
This avoids comparing the replacement at every level on the way down.
Removing an item clears the vacated slot while keeping the capacity available for reuse.

Run `./dx test --cases 1000 tests/priority-queue.test.dx` for comparison with a sorted array after each update.
Run `tests/run-wasm.sh arrays` for [reuse within a fixed heap](../../tests/wasm/arrays/priority-queue.dx).
Compare [bounded selection](../../bench/workloads.md#priority-queues) with a sorted window and sorting the entire input.

## Sparse spans and sorted streams

[Sparse ranges](../../.claude/skills/dx/references/standard-library/ordered.md#sparse-ranges) support membership and immutable set operations over half-open intervals.
[Sorted comparison](../../.claude/skills/dx/references/standard-library/ordered.md#sorted-stream-comparison) pairs matching keys lazily and preserves duplicates.
Run `./dx test --cases 1000 tests/diff.test.dx tests/range-set.test.dx` to check both against independent models.

[`std/range-map`](../../.claude/skills/dx/references/standard-library/ordered.md#labeling-ranges) associates values with half-open intervals in a persistent red-black tree.
New writes replace overlaps, retain unaffected fragments and join equal neighbors.
Run `./dx test --cases 1000 tests/range-map.test.dx` to check replacements and removals against per-position labels and exercise UTF-16 token boundaries.
Use `tests/commands.sh --compiler FILE.wasm command-references` to check unused standard library imports.

## Ordering and comparator search

[64-bit keys](../../tests/i64-hash.test.dx) work in maps, sets and records deriving `hash/Hash`.
The hash uses both halves of the integer, and `duration/T` keys retain nanosecond precision.

[Boolean ordering](../../tests/bool-order.test.dx) places `false` before `true` in ordered collections, derived comparisons and stable projection sorts.

[Custom comparators](../../tests/sort.test.dx) let `array/sort-with` reorder an array in place and `array/sorted-with` return a shallow copy.
Both preserve ties and share the merge sort used by `array/sorted-by`, which still computes each key once.
The [compiler](../../compiler/layout.dx) renders each recursive group member’s name once and sorts by UTF-16 length with code units breaking ties.

[Binary search with a comparator](../../.claude/skills/dx/references/standard-library/ordering.md) accepts different item and key types.
`array/lower-bound-with`, `array/upper-bound-with` and `array/equal-range-with` share the logarithmic search used for natural and projected keys.
A [bound generic method](../../tests/fixtures/bound-method.dx) can supply the same ordering to sorting and search.

## Composable ordering

Use `order/by`, `order/by-with`, `order/reverse` and `order/then` for [custom ordering](../../.claude/skills/dx/references/standard-library/ordering.md).
The compiler orders recursive heap members by UTF-16 name length and then by code units.
Run `./dx test tests/order.test.dx` to exercise the same comparator across sorting, searching and lazy alignment.

## Sorted array snapshots

[Sorted arrays](../../.claude/skills/dx/references/standard-library/ordered.md#sorted-array-snapshots) cache projected keys for repeated probes.
Insertion preserves equal-key order and merging rejects a change in key.
`sorted-array/maybe-at` reads an item by its zero-based position and returns `None` outside the snapshot.
It uses the stored order without calling the projection or comparator.
Run `./dx test --cases 1000 tests/sorted-array.test.dx` to compare every update with a linear model.

## Stored text prefixes

The [compressed radix trie](../../.claude/skills/dx/references/standard-library/source.md) supports exact membership and shortest, longest or all stored prefixes at a UTF-16 offset.
`radix-trie/remove` deletes one exact key and compresses any branch left with a single child unless the branch is the root or stores a key itself.
A split that borrowed the removed key keeps only the prefix it needs.
`radix-trie/completions` returns full keys that start with a supplied prefix in Unicode scalar order, up to the requested count.
Run `./dx test --cases 1000 tests/radix-trie.test.dx` for model comparisons and `tests/run-wasm.sh text` for host-supplied surrogate boundaries.
Use [the prefix benchmark](../../bench/workloads.md#stored-prefix-lookup) with `./dx run --allow-clock bench/prefix.dx` to compare repeated lookups with a linear scan before changing an existing caller.

## Spelling suggestions

The compiler and argument parser use `text/one-edit-apart` for a single Unicode scalar insertion, deletion, substitution or adjacent transposition.
Both callers suppress ambiguous hints and apply their own name eligibility rules.
Run `tests/run-wasm.sh text args` for [exhaustive short strings](../../tests/wasm/text/distance.dx) and option diagnostics.

`text/levenshtein` measures general scalar edit distance with one row of working storage.
It counts an adjacent swap as two edits.
Equal code units give zero before validation.
For other inputs an unpaired surrogate traps, including in a common prefix or suffix.
After trimming complete matching scalars, the implementation processes up to 64 columns per update.
The [text suite](../../tests/wasm/text/distance.dx) checks the first two block boundaries in both directions against an independent full matrix.
