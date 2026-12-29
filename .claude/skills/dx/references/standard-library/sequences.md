# Pairs, vectors and queues

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `(pair/make key value)` for a `(pair/T K V)` with immutable `first` and `second` fields.
`(list/zip-with left right combine)` accepts lists of types `(list/T A)` and `(list/T B)` and a callback of type `(-> A B C)`.
It returns a `(list/T C)`, calling the callback once per pair from head to tail and stopping when either list ends.
The traversal uses bounded call-stack space.
`(list/zip left right)` uses the same traversal to produce pairs.
`(list/unzip entries)` splits a list of heterogeneous pairs into two lists in input order.
Use `(let [keys values] (list/unzip entries) body)` to bind the lists.
[Pair library](../../../../../std/pair.dx) · [List library](../../../../../std/list.dx)

Import `std/vector` for an opaque growable `(vector/T Item)`.
Start with `(vector/create)` for an empty vector or `(vector/single item)` for a fresh vector with one element.
Use `(vector/with-capacity capacity fill)` when you can estimate the number of appends.
The vector starts empty and can accept `capacity` elements before growing.
A negative capacity traps.
Unused slots hold `fill` and can keep a reference alive until overwritten.
Reads, cursors and snapshots see only appended elements.
Append in place with `(vector/push xs item)`.
Use `(vector/append xs ys)` to append the elements of `ys` in order.
Appending `xs` to itself duplicates its original elements once.
Use `(vector/append-range xs items start end)` to copy the array slots in `[start, end)` while sharing the elements.
Invalid bounds or an overflowing size trap before the vector changes.
Capacity grows geometrically.
`vector/length` counts appended items.
Use `vector/get` for a zero-based index known to be in range.
It traps for negative indices or indices at or beyond the length, even when the vector has spare capacity.
Use `vector/maybe-get` to return `None` for an invalid index.
Import `std/array` to collect a snapshot.
`array/of-vector` copies the occupied slots into a fresh fixed-length array.
The snapshot shares its elements with the vector and can be edited independently.

Use `(array/map-vector xs transform)` to transform the original elements in order into a fresh array without taking a snapshot first.
Use `(array/try-map-vector xs transform)` when the callback can return an error.
It stops at the first error and grows the output only as calls succeed.
Both operations ignore additions made during the traversal.

```dx
(import std/array)
(import std/text)
(import std/vector)

(test "map the original vector elements"
  (let xs (vector/single 6)
    (do
      (vector/push xs 7)
      (match (array/map-vector xs text/of-i32)
        ((:array "6" "7") true)
        (_ false)))))
```

Use `(vector/copy-into xs out start)` to copy the appended items into an existing array.
Use `(vector/pack-into xs bytes start)` to write the low eight bits of each `i32/T` into a byte array.
For example, packing `-1` and `256` writes bytes `255` and `0`.
Both operations trap before writing if the full range does not fit.
An empty vector can start at the end of the destination.
The [Wasm writer](../../../../../compiler/binary.dx) packs each finished function this way.

Use `(vector/map-range-into xs start end out at transform)` to fill an existing array from a range of the vector.
The source runs from `start` up to but excluding `end` and the first result goes to slot `at`.
Both ranges are checked before the first call.
An empty range may start at the end of either collection.
Use `vector/try-map-range-into` for a callback that returns a result.
The first error stops the mapping and leaves the slots already written in place.

Use `(vector/for-each xs visit)` for actions and `(vector/fold xs initial step)` to accumulate a result.
Both visit the elements present at entry in insertion order.
A callback can append to the vector.
Those additions are visible to the next traversal.

Use `vector/try-for-each` for actions that return `(result/T unit/T E)`.
It visits the same original range and returns the first error without visiting later elements.
An empty vector succeeds without calling the action.

```dx
(import std/result)
(import std/set)
(import std/vector)

(test "stop at the first duplicate job"
  (let/* [
    (jobs (vector/single 13))
    (seen ((set/create i32/T)))]
    (do
      (vector/push jobs 16)
      (vector/push jobs 13)
      (vector/push jobs 16)
      (match (vector/try-for-each jobs (lambda [job] (result/T unit/T i32/T)
        (if (set/insert seen job) (variant _ Ok ()) (raise job))))
        ((Err 13) true)
        (_ false)))))
```

Use `vector/any` or `vector/all` to test a condition and stop as soon as the answer is known.
On an empty vector, `any` returns false and `all` returns true.
Use `vector/find` for the first matching item, `vector/find-index` for its zero-based position or `vector/find-map` for the first successful conversion.
All three return `None` on a miss.
Each search visits only the elements present at the start, even if a callback grows the vector.

```dx
(import std/vector)

(test "find the first negative reading"
  (let/* [
    (readings ((vector/create i32/T)))
    (more ((vector/create i32/T)))]
    (do
      (vector/push readings 5)
      (vector/push more -2)
      (vector/append readings more)
      (match (vector/find-index readings (lambda [n] (< n 0)))
        ((Some 1) true)
        (_ false)))))
```

Vectors support `equal/same` and `order/compare` when the element type implements the corresponding trait.
Equality checks lengths first.
Ordering compares elements from index zero and sorts a proper prefix first.
Both stop at the first difference and use the lengths at entry.
Spare capacity and elements appended during comparison are ignored.

Import `std/queue` for a persistent FIFO queue.
Use `(queue/of-iter cursor)` to collect the remaining items in pull order.
It exhausts the cursor and retains each element’s identity.
Start with `(queue/empty)` and keep the new queue returned by `(queue/push q value)`.
Use `(queue/of-list xs)` to start with the elements of `xs` in list order.
It shares the immutable list in constant time.
The oldest element is available through `(queue/peek q)`.
Calling `(queue/pop q)` returns an option containing a pair of the oldest element and the remaining queue.
Both operations return `None` on an empty queue.
`queue/fold` and `queue/try-fold` visit items in arrival order and preserve the queue.
The fallible fold stops on the first error.
Push and peek take constant time.
Along one sequence of updates, pop takes amortized constant time.
Branching from an older queue preserves its contents and can repeat a rear-list reversal.

Use `(equal/same a b)` on queues when the element type implements `equal/Eq` and `(order/compare a b)` when it implements `order/Ord`.
Both visit elements in FIFO order, regardless of how the queues were built.
They call the element method once per compared pair and stop at the first difference.
For ordering, a proper prefix sorts first.

## Priority queues

Import [`std/priority-queue`](../../../../../std/priority-queue.dx) as `pq` to take items by priority as they arrive.
`((pq/create i32/T))` starts an empty mutable queue with the least integer first.
`(pq/of-array items)` builds the heap in linear time and leaves the input slots unchanged.
Use `(pq/create-with compare)` or `(pq/of-array-with items compare)` for a [custom order](ordering.md).
Pass `(order/reverse order/compare)` to take the largest value first.
Add a sequence number to the comparison with `order/then` if equal priorities must come out in arrival order.
Keep the ordering of queued items stable and leave the queue alone during comparisons.

Use `pq/push` to insert one item and `pq/pop` to remove the current first item.
Both take logarithmic time, amortized for insertion because the backing array grows.
`pq/peek` reads the first item without removing it and `pq/size` counts items in constant time.
Both `pq/peek` and `pq/pop` return `None` when the queue is empty.

To keep the three largest scores, fill a queue with the first three and call `pq/push-pop` with each new score.
This returns the least of the incoming and queued items and keeps the queue size fixed.
It returns the incoming item if the queue is empty or the item ties for first.

```dx
(import std/array)
(import std/priority-queue :as pq)

(test "keep the three largest scores"
  (let q (pq/of-array (array/literal _ 8 2 7))
    (do
      (pq/push-pop q 9)
      (pq/push-pop q 4)
      (pq/push-pop q 8)
      (match (array/of-iter (pq/drain q))
        ((:array 8 8 9) true)
        (_ false)))))
```

`(pq/drain q)` returns a lazy iterator that pops the current first item on each pull.
Use `(iter/take (pq/drain q) n)` to consume up to `n` items.
Pushes and pops through the same queue affect later pulls.
After an empty pull the iterator stays exhausted even if you push more items.
