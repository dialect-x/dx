# Shared folds, combinations and permutations

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/fold` to write one traversal for mutable and immutable arrays, lists, vectors, queues, iterators and pairs whose two elements have the same type.
`fold/left` passes the accumulator first and returns the initial value for empty input.
`fold/count-if` counts matching items as an `i32/T`.
`fold/for-each` calls a visitor returning `unit/T`.
Each operation consumes the remaining items of an iterator.

```dx
(import std/fold)
(import std/list)
(import std/pair)

(fn (digits (T (fold/Foldable (Item i32/T)))) [(xs T)] i32/T
  (fold/left xs 0 (lambda [n x] (+ (* n 10) x))))

(test "one traversal works on arrays, pairs and lists"
  (and (= (digits (array/literal _ 4 2)) 42)
    (= (digits (pair/make 4 2)) 42)
    (= (digits (list/prepend 4 (list/prepend 2 (list/empty)))) 42)
    (= (fold/count-if (array/literal _ true false true) (lambda [b] b)) 2)))
```

Use `fold/reduce` when the first item should supply the initial accumulator.
Its callback takes the accumulated value and the next item, in that order, and returns another item of the same type.
Empty input returns `None`.
A singleton returns `Some` containing the original item without invoking the callback.
For example, reducing `50, 5, 3` by subtraction computes `(50 - 5) - 3`.

`fold/try-reduce` requires `fold/TryFold` and returns `(result/T (option/T Item) E)`.
An empty input gives `Ok None`, a successful reduction gives `Ok (Some value)` and a failed step gives `Err error`.
On failure an iterator has consumed the offending item and leaves the next one available.

```dx
(import std/fold)
(import std/iter)
(import std/option)
(import std/result)

(fn subtract [(balance i32/T) (cost i32/T)] (result/T i32/T i32/T)
  (if (> cost balance) (raise cost) (variant _ Ok (- balance cost))))

(test "stop at the first unaffordable item"
  (let amounts (iter/of-array (array/literal _ 50 8 45 3))
    (match (fold/try-reduce amounts subtract)
      ((Err 45) (match (iter/next amounts) ((Some 3) true) (_ false)))
      (_ false))))
```

`fold/min` and `fold/max` use the item type’s `order/min` and `order/max` methods.
For records without a natural order, pass a key function to `fold/min-by` or `fold/max-by`.
Only the key needs `order/Ord`.
Both keyed operations compute each key once and keep the first item on a tie.
All four operations return `None` for an empty collection.

```dx
(import std/fold)
(import std/option)
(import std/text)

(struct Task [(title text/T) (priority i32/T)])

(test "choose the first task with the highest priority"
  (let tasks (array/literal _ (new Task "email" 1) (new Task "build" 3) (new Task "test" 3))
    (match (fold/max-by tasks (lambda [task] (get task priority)))
      ((Some task) (text/= (get task title) "build"))
      (_ false))))
```

Use `fold/group-by` to collect related items or `fold/count-by` when only their frequencies matter.
Both functions compute the key once per item and return a map.
Only the key needs `hash/Hash`.
Each group has its own vector in traversal order.
Map iteration does not guarantee any order among keys.
Counts use `i32/T` and require storage proportional to the number of distinct keys.

```dx
(import std/fold)
(import std/map)
(import std/option)
(import std/text)
(import std/vector)

(struct Ticket [(team text/T) (number i32/T)])

(test "summarize tickets by team"
  (let/* [
    (tickets (array/literal _ (new Ticket "ops" 1) (new Ticket "web" 2) (new Ticket "ops" 3)))
    (groups (fold/group-by tickets (lambda [ticket] (get ticket team))))
    (counts (fold/count-by tickets (lambda [ticket] (get ticket team))))]
    (and (= (option/value-or (map/get counts "ops") 0) 2)
      (match (map/get groups "ops")
        ((Some items)
          (match (vector/maybe-get items 1)
            ((Some ticket) (= (get ticket number) 3))
            (_ false)))
        (_ false)))))
```

Use `fold/try-group-by` or `fold/try-count-by` on a `fold/TryFold` collection when the key function returns a result.
Success returns the complete map, including an empty map for empty input.
The first error replaces the whole summary.
An iterator has consumed the failing item and leaves later items available.

```dx
(import std/fold)
(import std/iter)
(import std/option)
(import std/result)

(test "stop counting at an invalid status"
  (let codes (iter/of-array (array/literal _ 200 404 -1 201))
    (match (fold/try-count-by codes (lambda [code]
      (if (< code 0) (raise code) (variant _ Ok (< code 400)))))
      ((Err -1) (match (iter/next codes) ((Some 201) true) (_ false)))
      (_ false))))
```

A pair visits `first` and then `second` directly.
The [repeated receiver argument](../types/implementations.md#repeated-receiver-arguments) in `(pair/T E E)` supplies a single item type for both visits.
A fallible fold skips the second visit if the first fails.

To support your own collection, implement `fold/Foldable` with an associated `Item` and a generic `fold` method.
Visit each item once in order, threading the accumulator through the callback.
The [custom pair example](../../../../../tests/fold.test.dx) uses boolean items with an integer accumulator.

For early termination, use `fold/try-left` or `fold/try-for-each`.
Both require `fold/TryFold`, which extends `fold/Foldable` and uses its `Item`.
The first `Err` stops traversal and preserves the error payload.
On an iterator the failing item has been consumed and the next one is still available.

Use `fold/find`, `fold/find-index` and `fold/find-map` to search any `fold/TryFold` collection.
The result is the matching item, its zero-based position or the first successful conversion wrapped in `Some`.
A miss returns `None`.
`fold/any` and `fold/all` stop as soon as the result is known.
These operations support arrays, lists, vectors, queues, iterators, homogeneous pairs and user-defined implementations.

```dx
(import std/fold)
(import std/iter)
(import std/option)
(import std/queue)

(fn (first-negative (S (fold/TryFold (Item i32/T)))) [(items S)] (option/T i32/T)
  (fold/find-index items (lambda [n] (< n 0))))

(test "a search preserves a queue and advances a cursor"
  (let/* [
    (pending (queue/of-iter (iter/of-array (array/literal _ 10 -5 7))))
    (cursor (iter/of-queue pending))]
    (and
      (match (first-negative pending) ((Some 1) true) (_ false))
      (match (queue/peek pending) ((Some 10) true) (_ false))
      (match (first-negative cursor) ((Some 1) true) (_ false))
      (match (iter/next cursor) ((Some 7) true) (_ false)))))
```

```dx
(import std/fold)
(import std/iter)
(import std/option)
(import std/result)

(fn add-positive [(sum i32/T) (x i32/T)] (result/T i32/T i32/T)
  (if (< x 0) (raise x) (variant result/T Ok (+ sum x))))

(test "a failed fold leaves the rest of the stream available"
  (let xs (iter/of-array (array/literal _ 1 -2 3))
    (match (fold/try-left xs 0 add-positive)
      ((Err bad) (and (= bad -2) (= (option/value-or (iter/next xs) 0) 3)))
      ((Ok _) false))))
```

The callback for `fold/try-for-each` returns `(result/T unit/T E)`.
If the collection type is already known, `array/try-fold`, `list/try-fold`, `vector/try-fold`, `queue/try-fold` and `iter/try-fold` also work directly.

Use `fold/try-values` when the collection itself contains results.
The step receives each unwrapped value and returns a result with the same error type as the input.
The first input error skips the step.
A step error stops the traversal before the next pull.
Both paths preserve the error payload.
Map different error types into a shared enum before folding.

```dx
(import std/csv)
(import std/fold)
(import std/iter)
(import std/result)

(fn fields [(chunks (array/T text/T))] (result/T i32/T i64/T)
  (fold/try-values (csv/rows (iter/of-array chunks)) 0
    (lambda [count row] (variant result/T Ok (+ count (array/length row))))))

(test "count fields across chunks or report the first CSV error"
  (and (= (result/value-or (fields (array/literal _ "a," "b\nc")) 0) 3)
    (match (fields (array/literal _ "ok\na" "\"b"))
      ((Err offset) (i64/= offset (i64/from-i32 4)))
      ((Ok _) false))))
```

## Combinations and permutations

Use `(iter/combinations items k)` to select groups of `k` elements in their original order.
Use `(iter/permutations items k)` to enumerate every ordering of each group.
Both visit index sequences in lexicographic order and use each position at most once per row.
Equal elements at distinct positions can yield identical rows.
Omitting `k` selects the entire array.
A size of zero yields one empty row, even for empty input.
A negative size or a size larger than the array length yields no rows.

```dx
(import std/array)
(import std/iter)

(test "choose pairs or assign two distinct roles"
  (let people (array/literal _ "Bo" "Ada" "Kit")
    (and
      (match (array/of-iter (iter/combinations people 2))
        ((:array (:array "Bo" "Ada") (:array "Bo" "Kit") (:array "Ada" "Kit")) true)
        (_ false))
      (match (array/of-iter (iter/take (iter/permutations people 2) 3))
        ((:array (:array "Bo" "Ada") (:array "Bo" "Kit") (:array "Ada" "Bo")) true)
        (_ false)))))
```

The cursor takes a shallow snapshot at construction.
Each pull creates a fresh array and shares the selected elements.
For an input of length n, the cursor uses O(n) storage and each row takes O(k) work.
Use `iter/take` to limit large searches.
Neither operation computes the number of results.
