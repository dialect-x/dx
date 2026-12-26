# Collections and streams of results

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use full, familiar names such as `head` and `tail`.
Keep portable operations in pure dX where the language can express them.
Edit the source in [std](../../../../../std).

```lisp
(import std/list)
(import std/option)
(option/value-or (list/head (list/prepend 42 (list/empty))) 0)
```

Use `maybe-` for optional variants of indexed access.
`array/maybe-get`, `byte-array/maybe-get` and `vector/maybe-get` return `None` for negative or out-of-range indices.
Use `try-` when a variant accepts a fallible callback or input stream, as in `iter/try-fold` and `csv/try-rows`.
Keep ordinary names where absence or failure is inherent, including `list/head`, `map/get`, `iter/find` and `json/read`.

`std/list` imports `std/option`.
`head` returns an option and `tail` of an empty list is empty.
Importing a bundled module loads its definitions and dependencies once.
Calls use qualified symbols such as `list/head`.
Generic library functions are specialized on demand.

Use `(list/length items)` to count the links in one pass.
When you only need a comparison, `(list/compare-length items count)` returns `order/T` and stops as soon as the answer is known.
It follows at most `count` links for nonnegative counts.
Every list compares `Greater` than a negative count.
Neither operation needs an ordering on the elements.

```dx
(import std/list)
(import std/order)

(test "check whether a row has exactly two fields"
  (let row (list/of-array (array/literal _ "name" "value"))
    (match (list/compare-length row 2)
      ((Equal) true)
      (_ false))))
```

Use `(list/take items count)` to copy the first items in order and `(list/drop items count)` to share the rest of the list.
A negative count behaves like zero.
Counts larger than the length stop at the end.
`(list/map items transform)` returns the transformed list in source order and infers both element types from its arguments.

Use `(list/append left right)` to join two lists.
For two nonempty inputs it copies the left prefix and shares the right list.
If one input is empty, the result is the other input.

Use `list/concat` to join a list of lists or `list/flat-map` to expand each item into a list.
Both skip empty groups and share the last nonempty group as the result tail.
The transform runs once per item from left to right.
Joining from the right keeps the work linear in the number of groups and their combined lengths.

```dx
(import std/list)
(import std/equal)

(test "expand rows into field names"
  (let/* [
    (rows (list/of-array (array/literal _ true false true)))
    (names (list/of-array (array/literal _ "city" "country")))
    (fields (list/flat-map rows (lambda [present] (if present names (list/empty)))))]
    (equal/same fields (list/append names names))))
```

Use `(list/filter-map items transform)` when the callback returns `(option/T B)`.
The result is a list of the values inside `Some`, in input order.
The callback runs once per input, including those yielding `None`.
Use `(list/find-map items transform)` to return the first `Some` and stop visiting elements.
It returns `None` when all inputs are skipped.
Both functions accept an empty list and can change the element type.

Use `(list/partition items keep)` to get a pair of lists.
The first contains the elements for which `keep` returned true and the second contains the remaining elements.
Both preserve input order.
The predicate runs once per element from head to tail.
Empty input produces two empty lists.
Destructure the result with `(let [matched remaining] (list/partition items keep) body)`.

Use `(list/for-each items visit)` for a unit-valued action on each item from head to tail.
Use `list/try-for-each` when the action returns `(result/T unit/T E)`.
It stops at the first failure and returns the original error.
An empty list succeeds without calling either visitor.

```dx
(import std/list)
(import std/result)

(test "report the first negative count"
  (let counts (list/of-array (array/literal _ 2 -3 -4))
    (match (list/try-for-each counts
      (lambda [n] (if (< n 0) (raise n) (variant _ Ok ()))))
      ((Err n) (= n -3))
      (_ false))))
```

`(list/fold items initial step)` visits elements from head to tail and calls `(step accumulator item)`.
Empty input returns the initial value.
`(list/filter items keep)` preserves order.
`(list/find items keep)` stops at the first match and returns an option.
Both call their predicate from head to tail.
Use `list/find-index` for the zero-based position of the first match or `None`.
`list/any` stops at the first match and `list/all` stops at the first failure.
On an empty list they return false and true respectively.
These operations, `list/fold`, `list/reverse` and `list/map` use bounded Wasm call-stack space for traversal.
Map visits elements in source order and allocates a reversed intermediate list before restoring the result order.

Prepending preserves both the item and the original tail by identity.
The [symbolic list laws](../../../../../verify/laws.md#list-constructor-laws) cover `head` and `tail` after `prepend`.

Use `iter/of-map` to visit `(pair/T K V)` entries and `iter/of-set` to visit members.
Each call takes a shallow snapshot in unspecified order, with O(n) space for n entries.
It requires no ordering bound.
Subsequent changes to the collection leave the cursor intact, and mutations to a referenced object remain visible through that reference.

For conversions, import the destination package.
`array/of-list` and `list/of-array` copy the elements in order.
`array/of-vector` and `list/of-vector` copy only the occupied elements in order.
Appending to the vector or replacing a slot in the array leaves the list intact.
Shared elements retain their identity.
`list/of-iter`, `array/of-iter`, `vector/of-iter`, `map/of-iter` and `set/of-iter` consume the cursor from its current position.
A vector preserves pull order and supports appending further items with `vector/push`.
A map collects `pair/T` entries, with the key first.
Later entries replace earlier values for equal keys.
A set collects each distinct item once.
Both hash collections require `hash/Hash` on the key or item.
`vector/copy-into` copies the occupied vector elements into an existing array at the supplied offset.

## Collecting a stream of results

Use `array/try-of-iter`, `list/try-of-iter`, `vector/try-of-iter`, `queue/try-of-iter`, `map/try-of-iter` or `set/try-of-iter` for a stream whose items are results.
Each collector unwraps successful values and follows the same ordering and duplicate rules as its `of-iter` counterpart.
An empty stream produces an empty collection inside `Ok`.
The first `Err` ends collection without exposing a partial result.
The error payload retains its identity and the next item remains available if the source allows more pulls.

For example, collect CSV rows when the whole document fits in memory.

```dx
(import std/array)
(import std/csv)
(import std/iter)
(import std/result)
(import std/text)

(test "collect rows split across chunks"
  (let chunks (iter/of-array (array/literal _ "a,b\nc," "d"))
    (match (array/try-of-iter (csv/rows chunks))
      ((Ok rows)
        (and (= (array/length rows) 2)
          (text/= (array/get (array/get rows 1) 1) "d")))
      ((Err _) false))))
```

To compute a summary without storing the stream, use `(iter/fold-results items initial step)`.
The step receives the accumulator and an unwrapped value and returns the next accumulator.
Use `fold/try-values` when the step can also fail.
