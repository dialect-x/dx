# Iterators and mutable cursors

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

`(iter/take-while items accept)` yields the matching prefix and consumes the first rejected item.
It stays exhausted after that.
Use `lookahead/take-while` when the next parser needs the rejected item.
`(iter/skip-while items accept)` skips the matching prefix, yields the first rejected item and forwards the rest without testing them.
Both begin on the first pull.

Use `(iter/skip items count)` to skip a prefix on the first pull.
The count starts at the cursor’s position at that pull.
A nonpositive count forwards every remaining item.
Skipping past the end gives an empty cursor.
For example, `(array/of-iter (iter/skip (iter/range 10 15) 2))` collects 12, 13 and 14.

Use `(iter/chunks items size)` to read up to `size` items into a fresh array on each pull.
The final batch can be shorter and an empty input yields no batches.
A nonpositive size yields nothing without advancing the source.
Construction reads nothing and a full batch leaves the next item available through the original cursor.
Storage grows with the items received, so a large size works with a short input.

This self-hosted script prints arguments in pairs and puts a final unpaired argument on its own line.

```dx
(import std/cli)
(import std/iter)
(import std/text)

(fn main [] unit/T
  (let batches (iter/chunks (iter/of-array (cli/args)) 2)
    (while/let (Some batch) (iter/next batches)
      (cli/println (text/join batch " ")))))
```

Use `(iter/runs-by items key)` to group adjacent items with equal keys.
A later occurrence starts a new run if another key intervenes.
Each pull returns a fresh nonempty array and buffers the first item of the next run with its key.
Continue through the grouping iterator to keep that buffered item.
The first pull waits for a key change or the end of the input, so every run must be finite.

```dx
(import std/array)
(import std/iter)

(test "adjacent signs form separate runs"
  (let numbers (iter/of-array (array/literal _ -3 -1 0 4 -2))
    (match (array/of-iter (iter/runs-by numbers (lambda [n] (< n 0))))
      ((:array (:array -3 -1) (:array 0 4) (:array -2)) true)
      (_ false))))
```

Use `iter/dedup-by` when you only need the first item of each run.
It emits that item immediately and remembers one key for comparison with the next item.
A later item with the same key survives if another key intervenes.
Use `iter/distinct-by` to suppress repetitions across the entire stream.
Asking for another item during an infinite run of equal keys will wait forever.

```dx
(import std/array)
(import std/iter)

(test "keep the first reading after each change of sign"
  (let numbers (iter/of-array (array/literal _ -3 -1 0 4 -2))
    (match (array/of-iter (iter/dedup-by numbers (lambda [n] (< n 0))))
      ((:array -3 0 -2) true)
      (_ false))))
```

Use `iter/pairwise` for adjacent pairs such as consecutive readings.
The first pull reads at most two items and later pulls read at most one.
Empty inputs and singletons yield no pairs.

```dx
(import std/array)
(import std/iter)

(test "neighboring pairs share the middle reading"
  (let readings (iter/of-array (array/literal _ 5 9 7))
    (match (array/of-iter (iter/pairwise readings))
      ((:array [5 9] [9 7]) true)
      (_ false))))
```

Use `(iter/windows items size)` for overlapping runs of exactly `size` items.
For example, `(iter/windows (iter/range 1 5) 3)` yields the arrays `[1 2 3]` and `[2 3 4]`.
The first pull fills the window and each later pull advances by one item.
A short input is consumed without yielding a window.
A nonpositive size leaves the source untouched.
Each result has independent array slots, so overwriting one cannot affect later windows.
The items themselves can still refer to shared objects.

Use `iter/intersperse` to put the same separator between successive items.
A pull that yields a separator has already consumed the following item.
Continue through the same iterator to retrieve it.
An empty input or a single item produces no separators.

```dx
(import std/array)
(import std/iter)

(test "insert separators between fields"
  (let fields (iter/of-array (array/literal _ "a" "" "c"))
    (match (array/of-iter (iter/intersperse fields ","))
      ((:array "a" "," "" "," "c") true)
      (_ false))))
```

Use `iter/zip-all` to pull one row at a time from an array of cursors of the same item type.
`iter/interleave` emits the items of each complete row one by one.
Both snapshot the array of cursors at construction and share the underlying stream positions.
An empty array yields no items.
The first pull of each round reads left to right and stops at the first exhausted cursor.
Earlier items in an incomplete round are consumed and discarded.
Later cursors remain untouched.

```dx
(import std/array)
(import std/iter)

(test "interleave complete rounds"
  (let streams (array/literal _ (iter/range 1 4) (iter/range 10 12) (iter/range 20 22))
    (match (array/of-iter (iter/interleave streams))
      ((:array 1 10 20 2 11 21) true)
      (_ false))))
```

Use `(iter/chain first second)` to visit what remains of two cursors in order.
Construction pulls from neither cursor.
A direct pull from either input advances the position shared with the chain.
Once an input returns `None`, the chain never pulls from it again.

Use `(iter/flat-map rows iter/of-array)` to visit the elements of successive arrays in order.
Construction leaves `rows` untouched.
Each pull reads from the current inner cursor until it yields a value or ends, advancing the outer cursor only when another inner cursor is needed.
Pulling a shared cursor directly advances the same position.
Consecutive empty inner cursors use bounded call-stack space.

Use `iter/find-map` to consume items until the transform returns `Some`.
It returns that option and leaves the remaining input in the cursor.
Use `iter/filter-map` for a lazy cursor over all successful results.
Each pull transforms only as many items as needed.
Both operations accept a result element type different from the input element type.

Import `std/iter` for pull iterators.
`(iter/of-list items)` creates an `(iter/T A)` positioned at the head of a `(list/T A)`.
Each `(iter/next cursor)` returns `Some` with the next element and advances the cursor.
At the end it returns `None` on every call.
Two cursors created from the same list advance independently.
Passing an existing cursor to another function shares its position.

Use `(iter/of-queue q)` for an independent cursor over a persistent queue in FIFO order.
Use `(iter/of-bitset bits)` to visit [set bits](maps.md#bit-sets-and-equality) from lowest to highest.
Each pull reads current membership above the last index it returned.
An insertion behind the cursor stays unseen, and after the first `None` even later insertions leave the cursor exhausted.
Create a new cursor to start over.

Use `(iter/of-pull source read)` when the source already advances in place and `read` returns an optional item.
Each pull calls `read` on the same source.
Construction makes no calls.
After the first `None`, the iterator drops its source and never calls `read` again.
Other consumers can continue to use their references to that source.
When wrapping a known iterator, the checker can [follow its callback](../../../../../docs/spec/stored.md#cursors-that-release-their-source) through the adapter under an empty host effect bound.

```dx
(import std/iter)
(import std/option)

(struct Tickets [(mut remaining i32/T)])

(fn issue [(tickets Tickets)] (option/T i32/T)
  (let n (get tickets remaining)
    (if (= n 0) (variant _ None)
      (do (set tickets remaining (- n 1)) (variant _ Some n)))))

(test "an exhausted iterator leaves later tickets available"
  (let/* [
    (tickets (new Tickets 1))
    (stream (iter/of-pull tickets issue))]
    (and
      (match (iter/next stream) ((Some 1) true) (_ false))
      (option/is-none (iter/next stream))
      (do (set tickets remaining 2) (option/is-none (iter/next stream)))
      (= (get tickets remaining) 2))))
```

To build a pull iterator from state, use `(iter/unfold initial step)`.
Each pull invokes `step` with the current state.
Returning `Some (pair/make item next-state)` yields one item and saves the next state.
Returning `None` exhausts the cursor.
Construction and subsequent pulls on an exhausted cursor make no calls to `step`.
With the self-hosted compiler, a [packed cursor](../types/views.md#iterating-from-a-packed-cursor) can supply both the initial state and the step method.
When each step leaves its input unchanged, two calls to `iter/unfold` can start independent traversals from the same value.

Use `(iter/try-unfold initial step)` when a transition can fail.
The step returns `(result/T (option/T (pair/T Item State)) E)`.
An `Ok` containing a pair yields the item as `Ok` and saves the successor for the next pull.
An `Ok` containing `None` ends the stream immediately.
An `Err` yields the original error once and ends the stream.
To stop a reduction at the first source error, use `try/result` on each item in the callback passed to `iter/try-fold`.
See the [fallible iterator tests](../../../../../tests/unfold.test.dx) for both outcomes.

## Adapting a mutable cursor

When a type already holds its current position, implement `iter/Cursor` and call `iter/of-cursor`.
The implementation defines `Item` and a `next` method returning `(option/T Item)`.
Each pull calls the method once.
Once it reaches the end, the method must keep returning `None`.
The cursor stays responsible for avoiding further reads after exhaustion.

```dx
(import std/iter)
(import std/option)

(struct Countdown [(mut remaining i32/T)])

(fn pull [(c Countdown)] (option/T i32/T)
  (let n (get c remaining)
    (if (= n 0) (variant option/T None)
      (do (set c remaining (- n 1)) (variant option/T Some n)))))

(impl iter/Cursor Countdown (type Item i32/T) (next pull))

(test "the adapter shares the cursor position"
  (let/* [
    (counter (new Countdown 3))
    (items (iter/of-cursor counter))]
    (and (= (get counter remaining) 3)
      (= (option/value-or (iter/next items) 0) 3)
      (= (iter/fold items 0 (lambda [n x] (+ n x))) 3)
      (= (get counter remaining) 0))))
```

Both `iter/T` and `lookahead/T` implement `iter/Cursor`.
Adapting a lookahead cursor preserves a previously peeked item.
CSV rows, text lines and words use this interface to avoid returning the same mutable cursor in a pair on every pull.
Use `iter/unfold` when each step computes a new state.
See the [cursor tests](../../../../../tests/cursor.test.dx).
