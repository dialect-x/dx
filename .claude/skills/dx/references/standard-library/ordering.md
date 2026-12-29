# Comparing, sorting and searching arrays

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `equal/same` on arrays whose elements implement `equal/Eq`.
Arrays of different lengths compare unequal without visiting their elements.
Otherwise comparison uses the current elements in index order, stopping at the first mismatch.
Use `ref/same` to check array identity.

Arrays implement `order/Ord` when their elements do.
`order/compare` compares corresponding elements from index zero and returns the first unequal ordering.
When the shared prefix compares equal, the shorter array sorts first.
For example, sorting rows places `[1]` before `[1 2]` and both before `[2]`.

Use `(array/sort items)` to sort the supplied array in place and return unit.
Use `(array/sorted items)` to return a fresh array ordered by the elements’ `order/Ord` implementation.
The input keeps its original order.
Elements that compare `Equal` retain their relative order and, for records, their original identities.
Empty and singleton inputs also return a fresh array.
The [stable merge sort](../../../../../docs/spec/collections.md) uses at most half the input length in temporary slots in addition to the result.
It makes O(n log n) comparisons in the worst case and one comparison per adjacent pair on already ordered data.
Its output can be passed directly to `array/lower-bound`.

Use `(array/sort-with items compare)` in place or `(array/sorted-with items compare)` for a fresh shallow copy.
Both preserve the input order of ties.
The comparator takes two items and returns `Less`, `Equal` or `Greater` from `std/order`.
Keep the ordering consistent and leave the array and sort keys unchanged during comparisons.
Items need no `order/Ord` implementation, so a [bound method](../../../../../tests/fixtures/bound-method.dx) can choose the ordering for each call.

Use `(array/partial-sort items k)` to put the least `k` items at the front in ascending order.
Use `(array/partial-sort-with items k compare)` to supply a comparator.
The first `k` slots match a full stable sort, even when a tie spans the cutoff.
The remaining items stay in the array in unspecified order.
A nonpositive limit leaves the array unchanged and a limit at least as large as the array sorts all of it.

```dx
(import std/array)
(import std/order)

(test "put the two largest values first"
  (let values (array/literal _ 3 9 1 6 2 4 8)
    (do
      (array/partial-sort-with values 2 (order/reverse order/compare))
      (and (= (array/get values 0) 9) (= (array/get values 1) 8)))))
```

Use `order/by` to compare a projected key or `order/by-with` to supply a custom key comparator.
`order/reverse` reverses the result while preserving operand order, even when the two arguments have different types.
`order/then` calls its second comparator only on ties.
Building a comparator leaves calls to the projection and comparison functions until invocation.
When you invoke a chained comparator, allow the host calls of both comparators even if the second runs only on ties.
Reuse the same comparison for sorting, binary search and [sorted stream comparison](ordered.md#sorted-stream-comparison).

```dx
(import std/array)
(import std/order)

(struct Job [(priority i32/T) (name text/T)])

(fn schedule [] (-> Job Job order/T)
  (order/then
    (order/reverse (order/by (lambda [job] (get job priority))))
    (order/by (lambda [job] (get job name)))))

(test "highest priority first with names in ascending order"
  (let/* [
    (jobs (array/literal _ (new Job 1 "A") (new Job 2 "C") (new Job 2 "B")))
    (cmp (schedule))
    (sorted (array/sorted-with jobs cmp))
    ([lo hi] (array/equal-range-with sorted (new Job 2 "B") cmp))]
    (and (= lo 0) (= hi 1)
      (match sorted
        ((:array {name "B"} {name "C"} {name "A"}) true)
        (_ false)))))
```

A projected comparator calls the projection once per operand on each comparison, left before right.
For expensive keys, prefer a sort that caches the keys.

Use `(array/sorted-by items key)` to sort by a derived key.
Only the key type needs `order/Ord`.
For example, `(array/sorted-by people (lambda [p] (get p name)))` orders records by their text names.
The function calls `key` exactly once per element, from left to right, before comparing keys.
Equal keys keep their input order.
The result is a fresh array containing the original elements.

Search those records with the same projection.
For example, `(array/equal-range-by people "Ada" (lambda [p] (get p name)))` returns a half-open index range containing everyone named Ada.
For an absent key both indices give its insertion point.
Use `array/lower-bound-by` or `array/upper-bound-by` with the same arguments for either endpoint.
The input must already be sorted by that projection.
Only the key type requires `order/Ord`.
Each endpoint search calls the projection once per probe, at most ⌈log₂(n + 1)⌉ times.

Use `(array/equal-range-with items key compare)` to search in a custom order.
The comparator takes an array item first and a search key second.
Neither type needs `order/Ord`.
For a fixed key the results must progress from `Less` through `Equal` to `Greater`, with any of those groups allowed to be empty.
Use `array/lower-bound-with` for the start or `array/upper-bound-with` for the exclusive end.
Each endpoint takes at most ⌈log₂(n + 1)⌉ comparisons.
Both endpoints give the insertion point when the key is absent.

For example, search records in descending rank order using just an integer key.

```dx
(import std/array)
(import std/order)

(struct Entry [(rank i32/T)])

(test "descending search"
  (let/* [
    (items (array/literal _ (new Entry 8) (new Entry 5) (new Entry 5) (new Entry 2)))
    (compare (lambda [row key] (order/compare key (get row rank))))
    ([start end] (array/equal-range-with items 5 compare))]
    (and (= start 1) (= end 3)
      (= (array/lower-bound-with items 6 compare) 1))))
```

Booleans implement `order/Ord` with `false` before `true`.
For example, `(array/sorted-by jobs (lambda [job] (get job done)))` puts unfinished jobs first and preserves input order within each group.
A derived record comparison instead uses the next field to break a tie.
See the [boolean ordering tests](../../../../../tests/bool-order.test.dx).

Text implements `order/Ord` by comparing unsigned UTF-16 code units from left to right.
The first differing unit determines the order, and a proper prefix comes first.
Strings compare equal exactly when `text/=` returns true.

Use a partial element type when an item needs some information from its context.
Each `_` stands for an independent missing type.
Here the literal supplies the error type and the first success supplies the payload type.

```dx
(import std/result :as r)

(test "an array of successes has a known error type"
  (let items (array/literal (r/T _ text/T) (variant r/T Ok 42))
    (= (r/value-or (array/get items 0) 0) 42)))
```

The same rule applies to an inferred literal in `(let (items (array/T (r/T _ text/T))) (array/literal _ (variant r/T Ok 42)) ...)`.
It also works with `as` and explicit generic arguments.
A complete expected array type can supply the missing parts of an empty literal.
Written components must agree.
When an item conflicts with the inferred element type, the diagnostic counts items from one.
See the [partial array tests](../../../../../tests/partial-arrays.test.dx).

An earlier item can depend on a later one.
These examples infer the array types without a result annotation.

```dx
(import std/option :as o)

(test "a later item supplies the missing element type"
  (let/* [
    (items (array/literal _ (variant o/T None) (variant o/T Some 42)))
    (rows (array/literal _ (array/literal _) (array/literal _ 42)))]
    (and (= (o/value-or (array/get items 1) 0) 42)
      (= (array/length (array/get rows 0)) 0))))
```

The same rule handles complementary `Ok` and `Err` payloads, anonymous records, generic function values and unannotated lambdas.
The expected type still takes precedence.
Evaluation stays left to right, including when an earlier item returns or traps.
See the [executable examples](../../../../../tests/array-literals.test.dx).
An empty literal can use the type of another argument in a generic call or another field of a record.
Supply an explicit element type if no item or enclosing expression determines it.

Indices and counts use i32.
Out-of-bounds reads, writes and bulk ranges trap at runtime.
Import `std/array` for `array/maybe-get`, `array/clone`, `array/prepend`, `array/slice`, `array/init` and `array/map`.
Use `(array/prepend item xs)` to put one item before a shallow copy of `xs` in linear time.
For example, [argument parsing](../../../../../std/argument.dx) puts a typed default before its alternatives.
Use `(array/concat groups :limit n)` to copy the elements of several arrays into one fresh array in order.
A negative limit or a total above the limit returns `None` before allocating the result.
The limit counts elements and defaults to 2147483647.
[Command parsers](../../../../../std/command.dx) use this to combine argument declarations, including empty groups.
Use `(array/slice xs start end)` to copy the half-open range from `start` up to `end`.
An empty range at the end returns `Some` with an empty array.
Reversed or out-of-bounds indices return `None`.
Like `array/clone`, a slice has independent slots and shares any referenced elements.
Use `(array/init n (lambda [i] ...))` for per-index construction, including fresh mutable objects.
Use `(array/map xs transform)` to produce a fresh array in source order.
Each element is read just before its callback runs, so a callback can change a later element before it is visited.
`(array/fold xs initial step)` passes the accumulator first.
`(array/find xs predicate)` returns an option and stops at the first successful predicate.
Use `(array/find-index xs predicate)` for the zero-based position of that match or `None`.
Use `(array/find-map xs transform)` when the callback returns an option.
It runs once per visited element in order and stops at the first `Some`, returning that option unchanged.
For a sorted array, `(array/lower-bound xs key)` finds the first insertion position under the element type’s `order/Ord` implementation.
`array/upper-bound` finds the insertion position after equal elements.
`(array/equal-range xs key)` returns a `(pair/T i32/T i32/T)` containing both indices.
For example, in `[1, 3, 3, 7]` the range for 3 is [1, 3) and the range for 4 is [3, 3).
All three searches use O(log n) comparisons.
A clone has independent element slots and retains the original element references.
