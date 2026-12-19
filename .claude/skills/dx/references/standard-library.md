# Collections, text and errors

Use full, familiar names such as `head` and `tail`.
Keep portable operations in pure dX where the language can express them.
Edit the source in [std](../../../../std).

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
The [symbolic list laws](../../../../verify/README.md#list-constructor-laws) cover `head` and `tail` after `prepend`.

Use `iter/of-map` to visit `(pair/T K V)` entries and `iter/of-set` to visit members.
Each call takes a shallow snapshot in unspecified order, with O(n) space for n entries.
It requires no ordering bound.
Subsequent changes to the collection leave the cursor intact, and mutations to a referenced object remain visible through that reference.

For conversions, import the destination package.
`array/of-list` and `list/of-array` copy the elements in order.
Replacing an entry in an array leaves the list intact, and shared elements retain their identity.
`list/of-iter`, `array/of-iter`, `vector/of-iter`, `map/of-iter` and `set/of-iter` consume the cursor from its current position.
A vector preserves pull order and supports appending further items with `vector/push`.
A map collects `pair/T` entries, with the key first.
Later entries replace earlier values for equal keys.
A set collects each distinct item once.
Both hash collections require `hash/Hash` on the key or item.
`vector/copy-into` copies the occupied vector elements into an existing array at the supplied offset.

### Collecting a stream of results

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

## Type-directed defaults

Import `std/default` and call `(default/value)` where the expected type is known.
Write `((default/value i32/T))` to choose a type explicitly or use the bound `(Item default/T)` in generic code.
Pass `default/value` as a callback to construct a fallback only when needed.

```dx
(import std/default)
(import std/option)

(struct Retry [(attempts i32/T)])
(fn/private retry [] Retry (new Retry 3))
(impl default/T Retry (value retry))

(test "missing settings use the retry policy"
  (let missing (variant (option/T Retry) None)
    (= (get (option/value-or-else missing default/value) attempts) 3)))
```

Numbers start at positive zero, booleans at `false`, unit at `()` and text at `""`.
Options start at `None`.
Byte arrays, arrays, lists, vectors, queues, maps and sets start empty without constructing elements.
Map keys and set elements still require `hash/Hash`.
Pairs construct each component from its own default.
Allocate fresh storage for mutable values so changing one result leaves the next independent.

### Derived record defaults

The self-hosted compiler can construct a record with `:derive [default/T]`.
Use this when the field declarations already describe a useful starting value.

```lisp
(import std/default)
(import std/option)

(struct Settings [
  (attempts i32/T :default 3)
  (label (option/T text/T) :optional)
  (verbose bool/T)] :derive [default/T])

(fn settings [] Settings (default/value))
```

Each call constructs fields once in declaration order.
Here `attempts` starts at 3, `label` at `None` and `verbose` at `false`.
Only fields without `:default` or `:optional` require a `default/T` implementation.
This also applies to generic parameters and opaque records.

For `(struct (Index K V) [(entries (map/T K V))] :derive [default/T])`, an empty map needs `hash/Hash` on `K`.
Neither parameter needs `default/T`.
Adding a required `(current K)` field makes `K` require both hashing and a default.
These constraints follow the key through aliases and nested records even if the outer type lists its parameters in a different order.

A required field that would construct the same record again causes a compile error.
An absent option or empty collection can end the recursion.
Choose an enum’s initial case in a handwritten implementation.
See the [record default tests](../../../../tests/fixtures/default.dx).

## Enumerating cases

Import `std/enum` and derive `enum/Values` on an enum whose cases carry no payload.
`((enum/values Color))` returns a fresh array in declaration order.
Each call also creates fresh case objects.
When the result type determines the enum, write `(enum/values)`.

```dx
(import std/enum)

(enum Color (Red) (Blue) (Green) :derive [enum/Values])

(fn (count (A enum/Values)) [] i32/T
  (array/length ((enum/values A))))

(test "the second declared color is Blue"
  (and (= ((count Color)) 3)
    (match (array/get ((enum/values Color)) 1)
      ((Blue) true)
      (_ false))))
```

Use `(enum/alternatives fallback)` to get a fresh array of the values unequal to the fallback, in declaration order.
This requires both `enum/Values` and `equal/Eq`.
A single-case enum gives an empty array.

```dx
(import std/enum)
(import std/equal)

(enum Size (Small) (Medium) (Large) :derive [enum/Values equal/Eq])

(test "select the other sizes"
  (let others (enum/alternatives (variant Size Medium))
    (and (= (array/length others) 2)
      (equal/same (array/get others 0) (variant Size Small))
      (equal/same (array/get others 1) (variant Size Large)))))
```

The trait has one static method, `values`.
A generic enum can derive it without a bound on unused type parameters.
Deriving it on an opaque enum lets callers obtain every case even when the constructors are hidden.
Use a handwritten list when only some cases should be public.
See the [executable tests](../../../../tests/enum-values.test.dx) and [typed CLI choices](commands.md#typed-choices).

## Booleans

With `(import std/bool :as b)`, `b/=` and `b/!=` are functions over two `b/T` values.
`b/!` negates one value.
`(b/&& x y ...)` stops at the first false operand and `(b/|| x y ...)` stops at the first true operand.
Empty conjunction returns true and empty disjunction returns false.
The compiler checks the type of each operand, including skipped expressions.

## Pairs, vectors and queues

Use `(pair/make key value)` for a `(pair/T K V)` with immutable `first` and `second` fields.
`(list/zip-with left right combine)` accepts lists of types `(list/T A)` and `(list/T B)` and a callback of type `(-> A B C)`.
It returns a `(list/T C)`, calling the callback once per pair from head to tail and stopping when either list ends.
The traversal uses bounded call-stack space.
`(list/zip left right)` uses the same traversal to produce pairs.
`(list/unzip entries)` splits a list of heterogeneous pairs into two lists in input order.
Use `(let [keys values] (list/unzip entries) body)` to bind the lists.
[Pair library](../../../../std/pair.dx) · [List library](../../../../std/list.dx)

Import `std/vector` for an opaque growable `(vector/T Item)`.
Start with `(vector/create)` for an empty vector or `(vector/single item)` for a fresh vector with one element.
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

`(vector/fold xs initial step)` visits the elements present at entry in insertion order.
A callback can append to the vector.
Those additions are visible to the next fold.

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

## Bounded channels

Use [`std/channel`](../../../../std/channel.dx) for a FIFO buffer with explicit backpressure.
Each operation is a pure transition over a persistent queue.
Keep the returned state after a successful operation.
Earlier states remain usable and share item references.
The channel never waits, schedules a task or acquires host access.

`((channel/create Item) capacity)` returns `Some` with an open channel for a positive capacity and `None` otherwise.
The capacity limits the number of pending items and reserves no storage up front.
Inspect a snapshot with `channel/size`, `channel/capacity` and `channel/is-closed`.
`(channel/peek state)` returns the oldest item as `Some` in constant time without freeing a slot.
It returns `None` for both empty and drained channels.

| Operation | Result | Meaning |
| --- | --- | --- |
| `(channel/send state item)` | `(Sent next)` | The item joined the back of the queue. |
| | `(Full item)` | Keep the item and retry after a receive. |
| | `(Closed item)` | No further sends can succeed on this branch. |
| `(channel/receive state)` | `(Received item next)` | The oldest item left the queue. |
| | `(Empty)` | A producer may still send more items. |
| | `(Drained)` | The channel is closed and empty. |

`(channel/close state)` returns a closed snapshot, preserving all pending items.
Closing again returns that same snapshot.
Sending to a closed channel returns `Closed` even when the buffer is full.

This producer runs until the buffer fills.
The consumer then takes one item and lets the producer retry the rejected value.
After the final send the consumer drains the remaining items in order.

```dx
(import std/channel)

(fn/private drain [(state (channel/T i32/T)) (expected i32/T) (end i32/T)] bool/T
  (match (channel/receive state)
    ((Received item next)
      (if (= item expected) (drain next (+ expected 1) end) false))
    ((Drained) (= expected end))
    ((Empty) false)))

(fn/private produce [(state (channel/T i32/T)) (item i32/T) (expected i32/T) (end i32/T)] bool/T
  (if (= item end) (drain (channel/close state) expected end)
    (match (channel/send state item)
      ((Sent next) (produce next (+ item 1) expected end))
      ((Full pending)
        (match (channel/receive state)
          ((Received value next)
            (if (= value expected) (produce next pending (+ expected 1) end) false))
          (_ false)))
      ((Closed _) false))))

(test "a slow consumer receives every item once through three slots"
  (match ((channel/create i32/T) 3)
    ((Some state) (produce state 0 0 10000))
    ((None) false)))
```

Use `channel/receive-any` to poll several channels of the same item type.
The scan starts at index zero by default and wraps once through the array.
It returns `Pending` when no item is ready but a sender could still make progress.
It returns `Finished` when every input is drained or the array is empty.

A `Selected` result carries the index, item and replacement channel.
The caller owns the input array and the scan position.
For round-robin service, replace the selected entry and resume just after it.
Here each producer immediately refills its slot so all three are always ready.

```dx
(import std/array)
(import std/channel)

(fn/private refill [(state (channel/T i32/T)) (item i32/T)] (channel/T i32/T)
  (match (channel/send state item) ((Sent next) next) (_ (trap))))

(fn/private rotate [(inputs (array/T (channel/T i32/T))) (start i32/T) (expected i32/T)] bool/T
  (if (= expected 10000) true
    (match (channel/receive-any inputs :start start)
      ((Selected index item next)
        (if (!= item expected) false
          (do
            (array/set inputs index (refill next (+ item (array/length inputs))))
            (rotate inputs (+ index 1) (+ expected 1)))))
      (_ false))))

(test "round-robin selection serves continuously ready producers in turn"
  (match ((channel/create i32/T) 1)
    ((Some empty) (rotate (array/init 3 (lambda [i] (refill empty i))) 0 0))
    ((None) false)))
```

Run `./dx test tests/channel.test.dx` for the [exhaustive short schedules](../../../../tests/channel.test.dx).

## Broadcasting events

Use [`std/broadcast`](../../../../std/broadcast.dx) to give several readers independent queues for the same events.
A subscriber receives events published after it joins.
Every publication succeeds for all current subscribers or leaves every queue unchanged.
Subscribers share the event value, including any mutable references inside it.

Start with `((broadcast/create Item))`.
`subscribe` accepts a positive capacity and returns `(Subscribed key next)`, `InvalidCapacity` or `Closed`.
Keep the returned snapshot and use the key to receive or cancel.
Keys identify specific subscriptions even when two readers join separate branches of the same snapshot.

| Publication | Action |
| --- | --- |
| `(Published next)` | Keep the new snapshot. |
| `(Full item key)` | Make space on the first full queue in subscription order or cancel it, then retry the returned item. |
| `(NoSubscribers item)` | Decide whether to retain the item until someone subscribes. |
| `(Closed item)` | Stop publishing on this branch. |

A retry targets the subscribers present at the time of that retry.
`(broadcast/peek state key)` returns `Some` with the oldest queued item without freeing a slot.
It returns `None` if the subscription is absent or has no items.
`receive` returns `(Received item next)`, `Empty`, `Drained` or `Missing` for an absent handle.
`close` stops publication and subscription while allowing readers to drain their queues.
`cancel` removes the subscription and its backlog even after closing.
`size` counts retained subscriptions and `pending` returns the queued count for a handle or `None` if absent.
These operations use an ordered array of queues, so publishing and receiving take time linear in the number of subscribers plus queue work.
The caller supplies scheduling and retry policy.
The [loopback change feed](../../../../app/README.md#relay-file-changes-to-local-workers) uses `peek` to serve repeated reads after a lost reply.
The publisher gets HTTP 503 until each worker acknowledges the event or cancels its subscription.

```dx
(import std/broadcast :as bus)

(test "an editor can drain its last update after shutdown"
  (match (bus/subscribe ((bus/create text/T)) 1)
    ((Subscribed key state)
      (match (bus/publish state "saved")
        ((Published next)
          (let closed (bus/close next)
            (and
              (match (bus/peek closed key) ((Some "saved") true) (_ false))
              (match (bus/receive closed key)
                ((Received "saved" rest)
                  (match (bus/receive rest key) ((Drained) true) (_ false)))
                (_ false)))))
        (_ false)))
    (_ false)))
```

## Serial work

Use [`std/serial`](../../../../std/serial.dx) to feed one worker from a bounded channel.
`((serial/create Item) capacity)` accepts a positive waiting capacity.
One active job can run in addition to the waiting jobs counted by `serial/pending`.
Keep the latest snapshot in one place and route all events through it.
Replaying an older snapshot can start the same work twice.

- `serial/submit` returns `(Accepted ticket next)`, `(Full item)` or `(Closed item)`.
  Keep the ticket to cancel this particular submission.
- `serial/dispatch` returns `(Start lease item next)`, `Busy`, `Empty` or `Drained`.
  Give the worker its lease so it can identify the dispatch when it finishes.
- `serial/cancel` removes a waiting job in linear time and returns `(Removed item next)`.
  For active work it returns `(Stop lease next)` so the caller can ask the worker to stop.
  It returns `Missing` for an unknown or retired ticket.
- `serial/complete` acknowledges worker termination.
  Publish the result on `(Completed next)` and discard it on `(Cancelled next)`.
  Ignore `Stale` and keep the current snapshot if the lease belongs to another dispatch.
- `serial/close` stops admission and preserves all accepted work.
  Dispatch reports `Drained` once the worker and waiting queue are both empty.

Cancellation is cooperative.
Even if the worker ignores a stop request, the queue waits for its acknowledgement before starting another job.
Cancellation cannot undo effects that already occurred.

This producer retries each rejected number after processing one job.
The worker checks FIFO order and acknowledges every dispatch before the next one starts.

```dx
(import std/serial)

(fn/private pump [(state (serial/T i32/T)) (input i32/T) (expected i32/T) (end i32/T)] bool/T
  (if (< input end)
    (match (serial/submit state input)
      ((Accepted _ next) (pump next (+ input 1) expected end))
      ((Full rejected) (process-one state rejected expected end))
      ((Closed _) false))
    (process-one (serial/close state) input expected end)))

(fn/private process-one [(state (serial/T i32/T)) (input i32/T) (expected i32/T) (end i32/T)] bool/T
  (match (serial/dispatch state)
    ((Start lease item active)
      (match (serial/complete active lease)
        ((Completed next) (if (= item expected) (pump next input (+ expected 1) end) false))
        (_ false)))
    ((Drained) (= expected end))
    (_ false)))

(test "serial producer retries rejected work and drains on close"
  (match ((serial/create i32/T) 2)
    ((Some state) (pump state 0 0 1000))
    ((None) false)))
```

See the [serial queue tests](../../../../tests/serial.test.dx) for duplicate payloads, cancellation and late acknowledgements.

## Bounded task groups

Use [`std/task-group`](../../../../std/task-group.dx) to coordinate workers that may finish in any order.
`((task-group/create Error) limit)` returns an open group for a positive concurrency limit.
A caller owns the latest group snapshot, launches the workers and sends any stop requests.
Process events in order and store each replacement snapshot before delivering requests that could immediately produce a reply.

1. Call `admit` before launching work.
   On `(Admitted handle next)`, keep the handle with the worker.
   `Full` means retry after a completion and `Closed` ends admission permanently.
2. Call `complete` with the handle and a `(result/T unit/T Error)` when the worker exits, including a launch failure.
   Store successful values separately if needed.
   `slot` indexes a caller-owned worker table but only the original handle identifies a particular admission.
3. Call `close` after the last admission to drain normally or `cancel` to request early termination.
   Both `cancel` and `complete` can return `(Updated next)` or `(Stop handles next)`.
   Deliver a stop request to every listed worker and continue collecting acknowledgements.
   A `Stale` completion changes nothing.
4. Read `outcome` after each transition.
   Expect `Pending` while admission is open or `active` is positive.
   The first stop cause decides between `(Failed error)`, `Cancelled` and `TimedOut`.
   A normal drain yields `Succeeded`.

A worker that ignores cancellation keeps the group pending.
The following example acknowledges a second worker after the first fails and preserves the original error.

```dx
(import std/array)
(import std/result)
(import std/pair)
(import std/task-group :as group)

(test "a task group waits for cleanup and retains the first failure"
  (let/* [
    (open (match ((group/create i32/T) 2) ((Some state) state) (_ (trap))))
    ([first one] (match (group/admit open) ((Admitted id next) (pair/make id next)) (_ (trap))))
    ([second both] (match (group/admit one) ((Admitted id next) (pair/make id next)) (_ (trap))))]
    (match (group/complete both first (variant _ Err 42))
      ((Stop handles waiting)
        (and (= (array/length handles) 1)
          (ref/same (array/get handles 0) second)
          (match (group/outcome waiting) ((Pending) true) (_ false))
          (match (group/complete waiting second (variant _ Err 99))
            ((Updated final) (match (group/outcome final) ((Failed 42) true) (_ false)))
            (_ false))))
      (_ false))))
```

The [schedule tests](../../../../tests/task-group.test.dx) cover completion order, cancellation races, duplicate replies and slot reuse.

### Task group deadlines

Pass `:timeout` to `create` for one budget shared across all workers.
A negative duration is invalid and zero creates an already timed out group.
Omit the argument to run without a deadline.

Keep one monotonic start reading and supply total elapsed time on each check.
A host adapter can pass `(clock/since start)` from `std/clock` with `--allow-clock`.
The group itself never reads a clock or wakes a worker.
See [supervising asynchronous jobs](../../../../app/README.md#supervise-asynchronous-jobs) for a host that wakes on a timer and delivers stop requests through abort signals.
`maybe-remaining` returns `None` when no timer is needed or `(Some delay)` with a nonnegative duration.
A negative elapsed reading counts as zero.

At or beyond the budget, `check-deadline` stops admission and requests cancellation of the remaining workers once.
Keep the returned state and acknowledge every worker as usual.
If completion and expiry arrive together, process the deadline first to give it priority.
Completing the last worker of a closed group first preserves its final result.
An open group with no workers can still time out.

This simulated clock advances from four milliseconds to the five millisecond deadline.
Cleanup finishes later without changing the timeout into a success.

```dx
(import std/array)
(import std/duration :as d)
(import std/result)
(import std/task-group :as group)

(test "a simulated clock triggers a task group deadline"
  (let open (match ((group/create i32/T) 1 :timeout (d/of-milliseconds 5))
    ((Some state) state) (_ (trap)))
    (match (group/admit open)
      ((Admitted worker active)
        (let/* [
          (closed (group/close active))
          (early (match (group/check-deadline closed (d/of-milliseconds 4))
            ((Updated state) state) (_ (trap))))]
          (match (group/check-deadline early (d/of-milliseconds 5))
            ((Stop ids waiting)
              (and (= (array/length ids) 1) (ref/same worker (array/get ids 0))
                (match (group/outcome waiting) ((Pending) true) (_ false))
                (match (group/complete waiting worker (variant _ Ok ()))
                  ((Updated final) (match (group/outcome final) ((TimedOut) true) (_ false)))
                  (_ false))))
            (_ false))))
      (_ false))))
```

## Retrying transient failures

Use [`std/retry`](../../../../std/retry.dx) for an operation that is safe to repeat.
The policy never runs the operation, sleeps or reads a clock.
Keep the original error in the caller so it can be reported with the stop reason.

`(retry/create attempts initial cap)` returns the first attempt when the count is positive and the initial delay is between zero and the cap inclusive.
`retry/number` starts at one.
With four attempts, an initial delay of 10 ms and a cap of 25 ms, the waits are 10, 20 and 25 ms.
An initial delay of zero gives immediate retries up to the same attempt limit.

After a failure, pass the current attempt and a boolean indicating whether to retry to `retry/after-failure`.
Pass `:cancelled` and `:remaining` when applicable.
The decision is one of three forms.

- `(Ready next)` allows the next call immediately.
- `(Wait delay pending)` asks the host to wake after the delay.
  On wakeup call `retry/resume` with the pending value, total elapsed time since that failure and fresh cancellation and budget information.
  An early wakeup returns the same pending value with a shorter wait.
- `(Stop reason)` ends the operation.
  The checks run in order of cancellation, permanent failure, exhausted attempts and insufficient deadline budget.
  A wait must leave positive time for another call.

Use `duration/remaining` to subtract elapsed time from a budget without wrapping.
It treats negative inputs as zero.
This simulated read returns two transient errors before succeeding unless the first response is permanent.
Its clock advances by the requested delay and it can receive cancellation during the wait.

```dx
(import std/duration :as d)
(import std/retry)

(enum/private Outcome (Success i32/T) (Stopped i32/T retry/Reason))

(fn/private request [(attempt retry/T) (budget d/T) (first i32/T) (cancel bool/T)] Outcome
  (let/* [
    (n (retry/number attempt))
    (status (if (= n 1) first (if (= n 2) 503 200)))]
    (if (= status 200) (variant _ Success n)
      (match (retry/after-failure attempt (= status 503) :remaining budget)
        ((Stop reason) (variant _ Stopped status reason))
        ((Ready next) (request next budget first cancel))
        ((Wait delay pending)
          (let left (d/remaining budget delay)
            (match (retry/resume pending delay :remaining left :cancelled cancel)
              ((Ready next) (request next left first cancel))
              ((Stop reason) (variant _ Stopped status reason))
              ((Wait _ _) (trap)))))))))

(test "a simulated read retries only while another attempt can succeed"
  (let/* [
    (state (match (retry/create 3 (d/of-milliseconds 10) (d/of-milliseconds 25))
      ((Some value) value) (_ (trap))))
    (budget (d/of-milliseconds 31))]
    (and
      (match (request state budget 503 false) ((Success 3) true) (_ false))
      (match (request state budget 400 false) ((Stopped 400 (Permanent)) true) (_ false))
      (match (request state budget 503 true) ((Stopped 503 (Cancelled)) true) (_ false))
      (match (request state (d/of-milliseconds 30) 503 false)
        ((Stopped 503 (Deadline)) true) (_ false)))))
```

## Token bucket rate limits

Use [`std/token-bucket`](../../../../std/token-bucket.dx) to limit how quickly work can start.
`(bucket/create capacity refill period)` starts full and earns `refill` tokens per `period`, continuously up to `capacity`.
All three arguments must be positive and the time to refill an empty bucket must fit a signed nanosecond duration.
For example, a capacity of five and a refill of three per second allow five immediate requests and one more after 333,333,334 nanoseconds.

Call `(bucket/take state elapsed :cost n)` with the total time since creation.
The cost defaults to one.
Retain the returned snapshot even when a request has to wait.
A repeated observation at the same time earns no additional credit.

| Decision | Action |
| --- | --- |
| `(Granted next)` | Start the work and retain the charged bucket. |
| `(Wait delay next)` | Try again after the delay if the deadline allows it. |
| `(InvalidCost)` | Supply a positive cost no greater than capacity. |
| `(Regressed)` | Check that readings use one monotonic origin. |

Waiting reserves no tokens.
Another request can consume the available credit before a waiter wakes.
Recheck against the latest snapshot after every wakeup.
Compare the delay with `duration/remaining` before scheduling a timer to avoid adding a delay to a large timestamp.

This simulated client drains an initial burst and requests two more tokens at a rate of three per ten milliseconds.
It starts the work only if the earliest possible retry falls strictly before its deadline.

```dx
(import std/duration :as d)
(import std/token-bucket :as bucket)

(fn/private can-start [(state bucket/T) (deadline d/T)] bool/T
  (let now (d/of-milliseconds 4)
    (match (bucket/take state now :cost 2)
      ((Wait delay next)
        (and (i64/< (d/nanoseconds delay) (d/nanoseconds (d/remaining deadline now)))
          (match (bucket/take next (d/+ now delay) :cost 2)
            ((Granted _) true)
            (_ false))))
      (_ false))))

(test "a weighted request starts only when its wait fits the deadline"
  (let/* [
    (full (match (bucket/create 3 3 (d/of-milliseconds 10)) ((Some state) state) (_ (trap))))
    (empty (match (bucket/take full (d/of-milliseconds 0) :cost 3) ((Granted state) state) (_ (trap))))]
    (and (can-start empty (d/of-nanoseconds (i64/literal "6666668")))
      (! (can-start empty (d/of-nanoseconds (i64/literal "6666667")))))))
```

## Persistent ordered collections

Use `std/rb-tree` for an ordered key and value index and `std/bag` for a collection of items with duplicate counts.
Both use `order/Ord` to identify equivalent keys.
Every update returns a new collection and shares unchanged branches.
Keep earlier values for snapshots or branch from any previous version.
Sharing extends to the keys and values themselves, so keep their ordering stable.

```dx
(import std/rb-tree :as tree)
(import std/bag)

(test "one snapshot keeps a key after another removes it"
  (let/* [
    (before (tree/put ((tree/empty text/T i32/T)) "pear" 4))
    (after (tree/remove before "pear"))]
    (and (tree/contains before "pear") (! (tree/contains after "pear")))))

(test "duplicate items occupy separate positions"
  (let/* [
    (one (bag/add ((bag/empty i32/T)) 7))
    (items (bag/add (bag/add one 3) 3))]
    (and
      (= (bag/rank items 7) 2)
      (= (bag/count-range items 3 7) 2)
      (match (bag/maybe-at items 1) ((Some 3) true) (_ false)))))
```

`rb-tree/put` sets one copy of a value and `rb-tree/remove` removes the entire entry.
`rb-tree/of-iter` takes key and value pairs and keeps the last value for each key.
Use `rb-tree/maybe-put-count` to set a multiplicity explicitly.
Zero removes the entry.
`bag/add` and `bag/remove` change the count by one.
`bag/maybe-add` and `bag/maybe-remove` take `:copies` and removal stops at zero.
The checked operations return `None` for negative counts or totals above 2147483647.
Unchecked insertion traps on overflow.

`size` counts all occurrences in constant time.
Lookup, updates, rank, zero-based selection and half-open range counts take logarithmic time in the number of distinct keys.
`rb-tree/entries` lists one pair per distinct key and `rb-tree/entries-range` visits just the requested key interval and its search paths.
`bag/entries` lists item and count pairs.
Both return fresh arrays in ascending order.
`rb-tree/is-valid` checks the ordering, balancing and cached sizes in one traversal.
See the [sliding window example](../../../../app/median.dx) for a queue and bag updated together.

## Sorted array snapshots

Use `std/sorted-array` for repeated lookups on a read-heavy collection with a derived key.
`of-array` computes each key once in input order and keeps equal keys in that order.
`of-array-with` also accepts a comparator on keys, such as `(order/reverse order/compare)`.
The index owns its array slots and shares the items and keys.
Keep them stable while snapshots are in use.

```dx
(import std/sorted-array :as index)

(struct Stock [(sku text/T) (units i32/T)])

(test "receive stock without changing the earlier inventory"
  (let/* [
    (rows (array/literal _ (new Stock "A" 2) (new Stock "B" 5)))
    (before (index/of-array rows (lambda [row] (get row sku))))
    (delivery (new Stock "A" 3))
    (after (index/try-upsert before delivery (lambda [old incoming]
      (with old {units (+ (get old units) (get incoming units))}))))]
    (and
      (match (index/maybe-get before "A") ((Some {units 2}) true) (_ false))
      (match (index/maybe-at before 1) ((Some {sku "B"}) true) (_ false))
      (match after
        ((Ok updated) (match (index/maybe-get updated "A") ((Some {units 5}) true) (_ false)))
        (_ false)))))
```

`maybe-get` finds the first item with a matching key.
`maybe-at` reads the item at a zero-based position in constant time without calling either the projection or comparator.
It returns `None` outside the snapshot.
`lower-bound`, `upper-bound` and `equal-range` return indices in comparator order.
Searches take logarithmic time and use cached keys.
`size` includes duplicates and `values` returns a fresh array in sorted order.

`insert` places a new item after all equal keys.
`insert-if-absent` returns the original snapshot for an existing key.
`try-upsert` inserts a missing item or calls the merge function on the first match and the incoming item.
It returns `Err KeyChanged` if the merged key compares unequal to the incoming key.
Each change copies the array slots in linear time.
For frequent updates, consider the [persistent tree](#persistent-ordered-collections).

## Sparse ranges

Use `std/range-set` for intervals over any stable `order/Ord` keys.
Each `(range-set/Range Key)` includes its start and excludes its end.
`range-set/single` and `range-set/of-array` skip reversed and empty intervals.
Overlaps and touching intervals merge into one range.
`range-set/size` counts the normalized ranges and `range-set/ranges` returns a fresh array in order.
`range-set/maybe-at` reads a single interval by zero-based position in constant time and returns `None` outside the set.
Membership uses binary search.
Union, intersection and difference each scan both sets of endpoints once and preserve the inputs.

```dx
(import std/range-set :as r)

(test "subtract a meeting from the available hours"
  (let/* [
    (hours (r/of-array (array/literal _ (new r/Range 9 12) (new r/Range 12 17))))
    (free (r/difference hours (r/single 11 13)))]
    (and
      (match (r/maybe-at free 1) ((Some {start 13 end 17}) true) (_ false))
      (r/contains hours 11)
      (! (r/contains free 11))
      (r/contains free 13)
      (match (r/ranges free)
        ((:array {start 9 end 11} {start 13 end 17}) true)
        (_ false)))))
```

### Labeling ranges

Use `std/range-map` for source labels, schedules or other values that apply over half-open intervals.
`put` replaces the covered values and joins touching ranges whose values compare equal.
`remove` clears an interval.
Both operations preserve the old map, split ranges at the edit boundaries and ignore empty or reversed edits.
Keep key ordering and value equality stable across snapshots.
A lookup takes logarithmic time and an edit touching *k* ranges takes O((*k* + 1) log(*n* + 1)) time for *n* stored ranges.

Use `get` for the value at a point and `maybe-range` for its full stored interval.
Both return `None` in gaps.
Use `maybe-at` to read a range by zero-based position in logarithmic time.
It returns `None` for an index outside the map.
`size` counts intervals and `ranges` returns them in a fresh array in key order.

```dx
(import std/range-map :as label)

(test "a token overrides part of a line"
  (let/* [
    (line (label/put ((label/empty i32/T text/T)) 0 12 "code"))
    (marked (label/put line 4 8 "name"))]
    (and
      (= (label/size marked) 3)
      (match (label/maybe-at marked 1)
        ((Some {start 4 end 8 value "name"}) true)
        (_ false))
      (match (label/get line 4) ((Some "code") true) (_ false))
      (match (label/maybe-range marked 8)
        ((Some {start 8 end 12 value "code"}) true)
        (_ false)))))
```

## Sorted stream comparison

Use `diff/sorted` on two ascending iterators or `diff/sorted-with` with a comparator of type `(-> A B order/T)` when the element types or ordering differ.
Both streams must already follow the same key order.
Pulling the result buffers at most one item from each stream.
Equal keys pair in encounter order and each extra occurrence appears separately.
The diff owns both iterators, so consuming either source independently can skip values.

```dx
(import std/array)
(import std/diff)
(import std/iter)

(test "compare two sorted inventories"
  (let/* [
    (before (iter/of-array (array/literal _ "a" "a" "b")))
    (after (iter/of-array (array/literal _ "a" "b" "c")))]
    (match (array/of-iter (diff/sorted before after))
      ((:array (Both "a" "a") (Left "a") (Both "b" "b") (Right "c")) true)
      (_ false))))
```

## UUIDs

Use `uuid/try-parse` for exactly 8-4-4-4-12 hexadecimal digits separated by hyphens.
It accepts uppercase and lowercase input and preserves all 128 bits.
Display produces lowercase canonical text.
The [UUID command](../../../../app/uuid.dx) shows how to print a compact identifier with `hex/encode`.
UUIDs support equality, hashing and unsigned network-byte ordering.

```dx
(import std/uuid)
(import std/text)

(test "UUIDs normalize case without changing bits"
  (match (uuid/try-parse "01234567-89AB-4CDE-8012-3456789ABCDE")
    ((Ok id)
      (and (= (uuid/version id) 4)
        (match (uuid/variant-kind id) ((Standard) true) (_ false))
        (text/= (text/of id) "01234567-89ab-4cde-8012-3456789abcde")))
    (_ false)))
```

`uuid/of-bytes` reads exactly 16 bytes in network order.
`uuid/bytes` returns a fresh buffer.
`uuid/v4` takes 16 fresh random bytes from the caller and sets the version and variant bits in a copy.
It has no built-in randomness source.
Only interpret the version nibble for the standard variant.

## Semantic versions

`(semver/try-parse source)` validates a complete [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html) string and returns `(result/T semver/T semver/Error)`.
Supply three decimal components with optional prerelease and build suffixes.
Strip any tag prefix or surrounding whitespace explicitly before parsing.
The parser rejects leading zeros in core numbers and all-digit prerelease identifiers.
It accepts leading zeros in build identifiers.

Use `semver/major`, `semver/minor` and `semver/patch` for the decimal digits as text, including values wider than machine integers.
`semver/prerelease` and `semver/build` each return optional dot-separated text without the initial delimiter.
`text/of` preserves the complete spelling.
`semver/compare` returns an `order/T` for precedence only.
Use the displayed text for exact identity when builds matter.

```dx
(import std/semver)

(test "build labels do not change precedence"
  (match (semver/try-parse "2.1.0+build.007")
    ((Ok a)
      (match (semver/try-parse "2.1.0")
        ((Ok b) (match (semver/compare a b) ((Equal) true) (_ false)))
        (_ false)))
    (_ false)))
```

Each error carries a zero-based UTF-16 offset.
`ExpectedNumber`, `ExpectedDot` and `ExpectedIdentifier` point where a required part was missing.
`LeadingZero` points at the start of the number and `UnexpectedCharacter` at the unconsumed character.
Use `text/of` on the error for a diagnostic as in [latest](../../../../app/latest.dx).

## Dates and instants

A `date/T` is a Gregorian calendar day in years 0000 through 9999.
Construct it with `date/maybe-create year month day` or parse exactly `YYYY-MM-DD` with `date/try-parse`.
Invalid days never roll into the next month.
Use `date/epoch-day` and `date/maybe-of-epoch-day` for signed day numbers relative to 1970-01-01.

A `timestamp/T` is an instant independent of the source offset.
Both types support equality, hashing, chronological ordering and display.
Use `timestamp/try-parse` for the supported subset of [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339.html).
Specify seconds and an explicit `Z` or `±HH:MM` offset.
Lowercase `t` and `z` work and `-00:00` identifies the same instant as `Z`.
Fractions have one through nine digits when present.
Leap seconds and offsets that take the UTC year outside 0000 through 9999 fail.

```dx
(import std/date)
(import std/timestamp)
(import std/text)

(test "the day before the epoch has a negative number"
  (match (date/try-parse "1969-12-31")
    ((Ok day) (= (date/epoch-day day) -1))
    (_ false)))

(test "normalizing an offset retains nanoseconds"
  (match (timestamp/try-parse "1970-01-01T00:59:59.999999999+01:00")
    ((Ok t) (text/= (timestamp/format t) "1969-12-31T23:59:59.999999999Z"))
    (_ false)))
```

Use `timestamp/maybe-of-unix-seconds seconds :nanosecond n` with whole signed 64-bit seconds and a fraction in 0 through 999999999.
The inverse operations are `timestamp/unix-seconds` rounded down and `timestamp/nanosecond`.
Canonical output uses UTC with a `Z` suffix and omits trailing fractional zeros.

### Time zones

Pass bytes from one [TZif](https://www.rfc-editor.org/rfc/rfc9636.html) file to `tzif/try-parse`.
Use `tzif/offset-seconds zone (timestamp/unix-seconds t)` to get seconds east of UTC at that instant.
Pass the offset to `timestamp/maybe-format-offset` to display local time.
It returns `None` for offsets beyond ±25:59:59 or a local date outside the supported years.
Historical offsets can include seconds and therefore produce display text outside the minute-based input grammar.

The reader uses the 64-bit block of versions 2 through 4 and rejects leap-second tables.
It uses type zero before the first transition and applies changes at the specified instant.
An empty footer leaves the last offset in effect.
`tz-rule/try-parse` accepts fixed offsets and paired month, week and weekday rules with wall-clock transition times.
Julian rules, implicit transition dates and time basis suffixes are unsupported.

The [zone command](../../../../app/zone.dx) uses `cli/read-stdin-bytes` with a 1 MiB limit.
The helper distinguishes `InputLimit` from `Io` and never returns a partial buffer on failure.
The [log filter](../../../../app/log-filter.dx) processes one line at a time.
It stops at malformed input and leaves previously printed lines on stdout.

### Local and zoned date-times

Use `datetime/T` for a calendar date and clock reading before choosing a zone.
`datetime/try-parse` accepts `YYYY-MM-DDTHH:MM:SS` with optional fractional seconds and rejects offsets and zone annotations.
`datetime/local-seconds` counts whole seconds from local midnight on 1970-01-01 with 86,400 seconds per day.
Use `tzif/resolve` to classify that value as `Unique`, `Repeated`, `Skipped` or `OutOfRange`.

```dx
(import std/datetime)
(import std/text)

(test "a local appointment keeps its clock reading"
  (match (datetime/try-parse "2024-02-28T09:30:00")
    ((Ok t)
      (match (datetime/maybe-add-days t 1)
        ((Some next) (text/= (text/of next) "2024-02-29T09:30:00"))
        (_ false)))
    (_ false)))
```

`zoned/try-resolve rules wall` returns a UTC instant or a typed error.
The default rejects skipped or repeated times.
Pass `:policy (variant zoned/Policy Earlier)` or `:policy (variant zoned/Policy Later)` to select an occurrence.
In a gap these shift the clock reading backward or forward by the size of the jump.

Pair a caller-supplied identifier and its TZif rules with `(new zoned/Zone name rules)`.
The caller is responsible for matching the name to the file.
Use `zoned/try-of-datetime zone wall` or `zoned/maybe-of-timestamp zone instant` to construct a `zoned/T`.
Use `zoned/try-add-days` for calendar arithmetic and `zoned/maybe-add-elapsed` for an exact duration.
Adding a day to noon keeps noon when it exists, even if the clocks change overnight.
Adding 24 hours can instead land at 11:00 or 13:00.
Zero days preserves a chosen occurrence of a repeated time.

### Refreshing time zone data

Run `node tools/tzdata.mjs` from the repository root to download the pinned [IANA release](https://www.iana.org/time-zones), verify its SHA-256 and compile the named sources with `zic -b slim`.
The command prints the versioned directory under `lib/tzdata`.
Use `--output DIR` to change the parent directory or `--archive FILE` to install a previously downloaded pinned archive offline.
Compiled files are local build products and applications choose which files to supply.
The release pin identifies the source archive and the installed zic version can affect binary layout.

Use `node tools/tzdata.mjs --check` in a periodic job.
It exits 0 for a matching version and 1 for a different release.
Run `node tools/tzdata.mjs --update` to download the current release over HTTPS, compile it and record the new version and digest in `tools/tzdata.json`.
Review the pin change and run `python3 tests/tzdata.py` to compare the installed zones with an independent reader before publishing.
Existing version directories remain available.

## Durations and monotonic time

`std/duration` is pure.
A `duration/T` stores signed 64-bit nanoseconds and supports equality, hashing and ordering.
Duration keys compare at nanosecond precision, so `1ms` and `1000000ns` address the same entry.
Construct it with `duration/of-nanoseconds` from `i64/T` or `duration/of-milliseconds` from `i32/T`.
Use `duration/+` and `duration/-` to combine durations.
Arithmetic wraps like `i64/T`.
The accessors `nanoseconds`, `microseconds`, `milliseconds` and `seconds` return `i64/T` and truncate toward zero.

```dx
(import std/duration :as d)

(test "subtract before rounding"
  (let/* [
    (budget (d/of-milliseconds 10))
    (used (d/of-nanoseconds (i64/literal "1500500")))]
    (i64/= (d/microseconds (d/- budget used)) (i64/from-i32 8499))))
```

The `text/Display` implementation chooses the largest of `ns`, `us`, `ms` and `s` with at least one whole unit.
Zero prints as `0 ns`.
Fractions keep every significant nanosecond and omit trailing zeros.
Pass a duration directly to `cli/println` or use `text/of`.

`duration/parse` returns `(option/T duration/T)`.
Write an optional minus sign, decimal digits, an optional fraction and one of those four units.
A single space before the unit is optional.
Fractional digits are limited to 0, 3, 6 and 9 respectively.
Inputs with extra precision, missing units or values outside signed 64-bit nanoseconds return `None`.

```dx
(import std/duration)
(import std/text)

(test "duration text preserves nanoseconds"
  (match (duration/parse "-0.001000001s")
    ((Some d) (text/= (text/of d) "-1.000001 ms"))
    ((None) false)))
```

`(clock/now)` reads an opaque `clock/T` instant.
Use `(clock/between start end)` for the signed difference between two readings from the same clock.
`(clock/since start)` reads once and subtracts the start.
Equal readings are valid.
The origin has no calendar meaning.
Pass a duration to pure logic so tests can supply it without a host clock.
See [clock grants](commands.md#monotonic-clock) and the [timing command](../../../../app/time.dx).

## Reproducible random values

Import [std/random](../../../../std/random.dx) for deterministic SplitMix64 streams in tests and simulations.
Keep the state returned with each draw.
Reusing the input state repeats that draw.
Use a cryptographic source elsewhere for secrets.

| Expression | Result |
| --- | --- |
| `(random/seed 42)` | An immutable `random/T` with a sign-extended i32 seed |
| `(random/of-i64 word)` | A stream initialized with all 64 bits |
| `(random/next source)` | A pair containing a signed i64 word and the next state |
| `(random/integer source min max)` | `Some` of a pair containing an i32 in the inclusive range and the next state, or `None` if `min > max`. Omitted endpoints default to the signed i32 limits. |
| `(random/below source bound)` | `Some` of a pair containing an i32 in `[0, bound)` and the next state, or `None` for a nonpositive bound |

A step adds `0x9e3779b97f4a7c15` modulo 2⁶⁴ before mixing.
A bounded draw uses the low 32 bits as an unsigned integer and rejects values below 2³² modulo the range width, then adds the minimum to the sampled offset.
A full-width draw accepts every word.
The remaining range has exactly the same number of representatives for each result.
A bounded draw can therefore consume several words.
Always use the returned state.

### Sampling and shuffling

Use `random/maybe-choose` to select one array element or `random/maybe-sample` to draw several positions without replacement.
Both return `Some [value rest]` on success.
An empty input has no single choice.
A negative count or a count above the array length yields `None`.
A zero count always succeeds with a fresh empty array.
Equal values in different positions remain separate choices.

```dx
(import std/array)
(import std/equal)
(import std/random)

(test "a sample agrees with the start of a shuffle" [seed]
  (let/* [
    (deck (array/literal _ "A" "B" "C" "D"))
    (source (random/seed seed))
    ([full _] (random/shuffled source deck))]
    (match (random/maybe-sample source deck 2)
      ((Some [hand _])
        (equal/same hand (array/literal _ (array/get full 0) (array/get full 1))))
      (_ false))))
```

`random/shuffled` returns a shallow copy and the next state.
`random/shuffle` mutates the supplied array and returns only the next state.
The shuffle visits positions from left to right and swaps each with a uniformly chosen position in the remaining suffix.
Sampling stops once the requested prefix is complete and leaves the input unchanged.
Small samples track only displaced positions.
A forced choice consumes no random words, so selecting a singleton preserves the state and sampling all but one item leaves the same state as a full shuffle.

See [seeded tests](commands.md#seeded-tests) for the runner and [reference checks](../../../../tests/random.mjs) for independent word and retry comparisons.

## Typed generators

Import [std/gen](../../../../std/gen.dx) to build a reusable `(gen/T A)` that samples values of type `A`.
Give `gen/sample` a generator and an i32 seed.
The same seed replays the sample when the callbacks are deterministic.

```dx
(import std/gen)
(import std/array)

(test "sorting preserves length" [seed]
  (let items (gen/sample (gen/array (gen/integer -10 10) 64) seed)
    (= (array/length (array/sorted items)) (array/length items))))
```

| Generator | Output |
| --- | --- |
| `(gen/integer)` | Any signed i32 |
| `(gen/integer -10 10)` | An i32 between -10 and 10 inclusive. Either endpoint can be omitted with labels. |
| `(gen/below 6)` | An i32 from 0 through 5 |
| `(gen/choose items)` | One element from a nonempty array |
| `(gen/without-replacement items 3)` | A fresh array of three elements drawn from distinct positions |
| `(gen/map g f)` | Apply `f` to the value of one draw from `g` |
| `(gen/both a b)` | A pair of draws, left first |
| `(gen/array g 64)` | A fresh array of 0 through 63 elements. Draw the length first, then each item in order. |
| `(gen/repeat g 4)` | A fresh array of exactly four draws. A count of zero consumes no words. |

With bounds supplied at runtime, use `(gen/try-draw generator source)` with a `random/T`.
The result is `Ok [item rest]` or `Err error`.
Pass `rest` to the next draw.
Nonpositive exclusive bounds produce `InvalidBound`, reversed inclusive endpoints produce `InvalidRange` and negative repeat counts produce `NegativeLength`.
Both choice generators take a shallow snapshot of the input slots at construction.
For repeated independent draws with replacement, use `(gen/repeat (gen/choose items) 3)`.
Choosing from an empty array yields `EmptyChoice`.
A sample larger than the input yields `InsufficientItems requested available`.
Composition preserves errors even inside a zero-length repeat.
Invalid generators run no callbacks.
`gen/sample` traps for invalid configurations, so reserve it for known valid bounds.
Array lengths must fit in available memory.

See the [state and replay tests](../../../../tests/gen.test.dx) and the [binary search property](../../../../tests/random.test.dx).

### Shrinking failing inputs

Use [std/shrink](../../../../std/shrink.dx) to find a simpler example when a seeded property returns false.
For example, packing integers into bytes preserves only the low eight bits.
This test checks the round trip for valid byte values.

```dx
(import std/array)
(import std/byte-array)
(import std/equal)
(import std/gen)
(import std/iter)
(import std/shrink)
(import std/text)

(fn/private round-trip [(items (array/T i32/T))] (array/T i32/T)
  (array/of-iter (iter/of-byte-array (byte-array/of-array items))))

(fn/private lossless [(items (array/T i32/T))] bool/T
  (equal/same (round-trip items) items))

(test "byte round trip" [seed]
  (let/* [
    (g (gen/array (gen/integer 0 255) 16))
    (report (shrink/sample g seed (shrink/array shrink/integer) lossless))
    (items (get report value))]
    (equal/same (round-trip items) items)))
```

Change the upper endpoint to 1024 and replay with `./dx test --seed 0 --cases 1 FILE`.
The final equality prints the reduced input `[256]` and its round trip `[0]`.
Use `(get report passed)` when the boolean alone suffices.
The report also exposes `original` and `attempts`.
For an existing input, use `(shrink/check input simplify holds :budget 100)`.

The first property call checks the original input.
Only failures start a search.
Each subsequent call counts toward the budget, which defaults to 256.
The search restarts at the first failing candidate and returns the last failure when candidates run out or the budget expires.
This greedy strategy can miss a smaller failure.
A trap stops the test immediately.
Keep callbacks deterministic and leave input values unchanged.

A `(shrink/T A)` takes an `A` and returns a lazy `(iter/T A)` of candidates.
Choose candidates that preserve the generator's constraints.
Use `shrink/integer` for ranges containing zero or `(shrink/toward 10)` for a range starting at 10.
Use `shrink/array` to remove chunks before shrinking individual elements and `shrink/fixed` to preserve length.
For custom shrinkers, make each iterator step terminate even if the candidate sequence is infinite.

### Shrinking operation traces

Use `shrink/trace` when a failure depends on earlier operations.
Supply an array of operations, a fresh state factory, a single transition and an operation shrinker.
Return `Next` with the next state, `Invalid` for a missing prerequisite or `Fail` with a stable failure kind.
Choose a kind implementing `equal/Eq` that distinguishes defects without including incidental details like the operation index.

This example checks a store that promises to read back a full integer but only retains eight bits.
A negative operation reads the stored value.
Reading before writing makes a trace invalid.

```dx
(import std/array)
(import std/equal)
(import std/shrink)
(import std/text)

(fn empty [] i32/T -1)

(fn step [(stored i32/T) (op i32/T)] (shrink/Step i32/T text/T)
  (if (>= op 0) (variant _ Next op)
    (if (< stored 0) (variant _ Invalid)
      (if (= stored (i32/& stored 255)) (variant _ Next stored)
        (variant _ Fail "byte loss")))))

(test "isolate the smallest lossy write and its read"
  (let/* [
    (ops (array/literal _ 7 1024 -1 4))
    (report (shrink/trace ops empty step shrink/integer))]
    (and
      (equal/same (get report value) (array/literal _ 256 -1))
      (match (shrink/replay (get report value) empty step)
        ((Failed 1 "byte loss") true)
        (_ false)))))
```

`shrink/replay` returns `Passed`, `Invalid` with the zero-based index or `Failed` with the index and kind.
It stops at the first invalid operation or failure.
Only an original failure starts a search.
The report contains `original`, `value`, the `outcome` of that value and the number of additional replay `attempts`.
A positive budget removes the unreached suffix and tries chunk deletions before simplifying individual operations.
Use `shrink/unchanged` for deletion alone.
Passing traces, invalid traces and failures of a different kind count against the budget but never replace the current failure.
The default budget is 256 replays.
A nonpositive budget keeps the entire input.
Create fresh mutable state for each replay and leave the shared operations unchanged.
When cross-checking a trace, replay each operation in the reference model and include a successful read followed by a later failure.

## Arrays

`(array/T T)` is a mutable fixed-length WasmGC array.
Element types are invariant, including i32 and bool.
The array primitives are available directly:

| Expression | Result |
|---|---|
| `(array/literal T item ...)` | Fresh array containing the supplied elements in order. |
| `(array/literal _ item ...)` | Use the expected array element type, even for zero items. Without an expected type, use as many items as necessary to infer the element type. Check the rest against it. |
| `(array/from-data Element segment byte-offset element-count)` | Load i32, i64, f32, f64 or v128 elements in little-endian order. Source offsets count bytes. One vector consumes 16 bytes. |
| `(array/init-data segment destination destination-index byte-offset element-count)` | Copy data into a numeric or vector array. The destination index counts elements. |
| `(array/from-elements segment offset count)` | Fresh array of the segment’s element type. Typed callback segments preserve signature and nullability. |
| `(array/from-elements Element segment offset count)` | Allocate with an explicit element type. For example, use `funcref` to allow nulls in an array initialized from non-null functions. |
| `(array/init-elements segment array destination-index source-index count)` | Copy references into an array whose element type accepts the segment entries. Non-null callbacks can fill nullable slots of the same signature. |
| `(array/new-default Element length)` | Fresh zero-initialized array for numeric, bool, unit, funcref or nullable GC elements. |
| `(array/repeat value length)` | Fresh array initialized with one evaluated value. Reference elements initially alias the same object. |
| `(array/length items)`, `(array/get items index)` | i32 length or the element at the zero-based index. |
| `(array/set items index value)` | Writes one element and returns unit. |
| `(array/fill items start value count)` | Fills a range with a value assignable to the element type and returns unit. |
| `(array/copy dest dest-start source source-start count)` | Copies a range when the source element type is assignable to the destination element type. Supports overlap in either direction and returns unit. |

Use `_` for the element type of `array/new-default`, `array/from-data` or `array/from-elements` when the surrounding expression determines it.
For example, `(fn zeros [(n i32/T)] (array/T i64/T) (array/new-default _ n))` allocates zeroed i64 slots.
The length runs once.
A zero length still requires a defaultable element type.

The two forms of `array/from-elements` choose the destination type differently.
Writing `(array/from-elements hooks 0 1)` keeps the segment’s element type.
Writing `(array/from-elements _ hooks 0 1)` asks for the surrounding array’s element type, which can widen a non-null function to a nullable slot.
Every entry must fit that type, even when copying zero entries.
See the [allocation tests](../../../../tests/standalone/allocation.test.dx).

Recursive arrays hold references to arrays of their own type.
Choose the slot rules independently of whether the array reference itself is nullable.
All four types are built in.

| Type | Slots | Element type |
| --- | --- | --- |
| `recursive-array/T` | Mutable | `(Nullable recursive-array/T)` |
| `recursive-array/Required` | Mutable | `recursive-array/Required` |
| `immutable-recursive-array/T` | Immutable | `(Nullable immutable-recursive-array/T)` |
| `immutable-recursive-array/Required` | Immutable | `immutable-recursive-array/Required` |

Use `recursive-array/T` for a mutable array that can start with empty slots.
Allocate null slots with `(recursive-array/new-default length)`, repeat one nullable reference with `(recursive-array/repeat value length)` or supply each slot with `(recursive-array/literal value ...)`.
Use `ref/nullable` to store a non-null reference and `(ref/null recursive-array/T)` to clear a slot.
Read and update it with the ordinary `array/length`, `array/get`, `array/set`, `array/fill` and `array/copy` operations.

```dx
(test "a recursive array can point to itself"
  (let root (recursive-array/new-default 1)
    (do
      (array/set root 0 (ref/nullable root))
      (ref/same root (ref/require-non-null (array/get root 0))))))
```

For required slots use `literal/required` or `repeat/required` in the corresponding namespace.
A zero-element literal provides a leaf without needing any prior array.
Default allocation requires nullable slots even for a length of zero.
Use `array/get` and `array/length` for all four types.
Immutable arrays reject writes, fills, copies into their slots and named suffix captures.

```dx
(test "an immutable branch can share two references to a leaf"
  (let/* [
    (leaf (immutable-recursive-array/literal/required))
    (branch (immutable-recursive-array/repeat/required leaf 2))]
    (and (= (array/length leaf) 0)
      (ref/same (array/get branch 0) (array/get branch 1)))))
```

Use `from-elements` or `from-elements/required` in the corresponding namespace to allocate from a passive element segment.
Both take the segment name, source offset and element count.
The constructor fixes the destination heap type, so it takes no element annotation.
The segment’s declared type must fit the slots even when copying zero elements.
Use `array/init-elements` to replace existing mutable slots.

```dx
(passive-elements blanks (Nullable recursive-array/T) [(ref/null recursive-array/T)])

(test "a passive segment can clear a self-reference"
  (let root (recursive-array/from-elements blanks 0 1)
    (do
      (array/set root 0 (ref/nullable root))
      (array/init-elements blanks root 0 0 1)
      (ref/is-null (array/get root 0)))))
```

Dropping a segment with `elements/drop` leaves existing arrays intact and makes the segment behave as an empty source.
An out-of-bounds range traps.

An outer `(array/T (Nullable recursive-array/T))` has the same slot type and a different heap type.
You can copy elements between the two arrays but cannot pass one in place of the other.

The self-hosted compiler also supports `(immutable-array/T T)`.
Its slots cannot be reassigned, though a stored reference can still point to a mutable object.
Use `immutable-array/literal`, `immutable-array/repeat`, `immutable-array/new-default`, `immutable-array/from-data` and `immutable-array/from-elements` with the same arguments as their mutable counterparts.
An immutable literal accepts up to 10,000 elements because larger mutable literals rely on writes after allocation.
An import such as `(import std/immutable-array :as fixed)` gives access to the same constructors, `fixed/T`, `fixed/length` and `fixed/get`.

Use `fixed/maybe-get` when the index might be negative or outside the array.
It returns `None` in both cases.
`fixed/fold` passes the accumulator first and visits elements in ascending index order.
`fixed/try-fold` stops at the first error.
Both also work through the [shared fold traits](#shared-folds).

`iter/of-immutable-array` traverses the original slots lazily.
`array/of-immutable-array` makes a mutable copy with independent slots and shares referenced objects.

```dx
(import std/immutable-array :as fixed)
(import std/array)
(import std/option)

(fn digits [(items (fixed/T i32/T))] i32/T
  (fixed/fold items 0 (lambda [acc n] (+ (* acc 10) n))))

(test "changing a mutable copy preserves the original digits"
  (let/* [
    (items (fixed/literal i32/T 4 2))
    (copy (array/of-immutable-array items))]
    (do
      (array/set copy 0 9)
      (and
        (= (digits items) 42)
        (= (option/value-or (fixed/maybe-get items 0) 0) 4)
        (= (array/get copy 0) 9)))))
```

Read either layout with `array/get` and `array/length`.
Use `array/copy` to copy a range from either layout into a mutable destination.
Exact array patterns and prefixes with an ignored `:rest` work on both layouts.
A named suffix currently requires a mutable array.
See [immutable array tests](../../../../tests/standalone/immutable-array.test.dx) for identity, casts and copying.

Command builds can skip allocating a discarded `array/literal` or `byte-array/literal`.
They can also use a literal’s length directly or select an element at a known in-bounds index.
For example, `(array/get (array/literal i32/T (read) (change)) 0)` saves the value of `read` before calling `change`.
A trap in `change` still prevents the expression from returning.
Packed byte reads keep their signed or unsigned interpretation.
Dynamic and out-of-bounds reads retain Wasm bounds checks.

An expected `(array/T E)` supplies `E` to the initializer of `array/repeat`.
For example, a field of type `(array/T (option/T i32/T))` accepts `(array/repeat (variant _ None) 8)`.
Without context, name the enum explicitly as `(variant (option/T i32/T) None)`.
The initializer runs once before the length, even for an empty array.

A range copy can widen each reference.
For example, copy `byte-array/T` entries into `arrayref` slots or `i31/T` entries into nullable `eq/T` slots.
A nullable source requires a nullable destination.
Mutable arrays keep their original types, including when an entry is itself an array.
The [reference copy tests](../../../../tests/reference-arrays.test.dx) check object identity after replacing a source entry.

```dx
(test "copying an i31 into nullable equality slots"
  (let/* [
    (src (array/literal i31/T (i31/from-i32 42)))
    (dst (array/new-default (Nullable eq/T) 2))]
    (do
      (array/copy dst 1 src 0 1)
      (and (ref/is-null (array/get dst 0))
        (= (i32/from-i31 (ref/cast i31/T (array/get dst 1))) 42)))))
```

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
The merge sort uses O(n) auxiliary storage and O(n log n) comparisons.
Its output can be passed directly to `array/lower-bound`.

Use `(array/sort-with items compare)` in place or `(array/sorted-with items compare)` for a fresh shallow copy.
Both preserve the input order of ties.
The comparator takes two items and returns `Less`, `Equal` or `Greater` from `std/order`.
Keep the ordering consistent and leave the array and sort keys unchanged during comparisons.
Items need no `order/Ord` implementation, so a [bound method](../../../../tests/fixtures/bound-method.dx) can choose the ordering for each call.

Use `order/by` to compare a projected key or `order/by-with` to supply a custom key comparator.
`order/reverse` reverses the result while preserving operand order, even when the two arguments have different types.
`order/then` calls its second comparator only on ties.
Reuse the same comparison for sorting, binary search and [sorted stream comparison](#sorted-stream-comparison).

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
See the [boolean ordering tests](../../../../tests/bool-order.test.dx).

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
See the [partial array tests](../../../../tests/partial-arrays.test.dx).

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
See the [executable examples](../../../../tests/array-literals.test.dx).
An empty literal can use the type of another argument in a generic call or another field of a record.
Supply an explicit element type if no item or enclosing expression determines it.

Indices and counts use i32.
Out-of-bounds reads, writes and bulk ranges trap at runtime.
Import `std/array` for `array/maybe-get`, `array/clone`, `array/slice`, `array/init` and `array/map`.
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

### Host transfers

Import `std/transfer` and write `(export "memory" (memory transfer/page))` to share one fixed 64 KiB page with the host.
Transfers start at byte zero in the page.
The offset and count refer to elements of the dX buffer.
Copy the data out before reusing the page.

Use `transfer/byte-buffer` and `transfer/read-bytes` to receive up to 65,536 bytes per page.
Use `transfer/word-buffer` and `transfer/read-words` for up to 16,384 signed 32-bit words in little-endian order.
Use `transfer/read-units` to receive up to 32,768 little-endian UTF-16 units into a `u16-array/T`.
For output, pair `transfer/byte-count` with `transfer/write-bytes` or `transfer/unit-count` with `transfer/write-text`.
Text uses little-endian UTF-16 and a page holds up to 32,768 code units, including a possible trailing high surrogate.

For a complete text input, allocate `transfer/text-buffer` with its total length in UTF-16 code units.
Call `transfer/read-text` for each page and then `transfer/seal-text` to share the packed storage as text without copying.
Sealing preserves unpaired surrogates and makes later writes through the input handle trap.
To require valid UTF-16, call `utf16/scalar-count` on `(ref/cast u16-array/T source)` after sealing so a pair can span two pages.

### Packed 16-bit arrays

Use `u16-array/T` for mutable 16-bit slots in the self-hosted compiler.
Import `std/u16-array` for the library helpers.
An alias such as `(import std/u16-array :as units)` names both the library and its built-in operations.
The built-in operations also work directly under `u16-array` without an import.
Construct an array with `(units/literal 1 65535)` or `(units/repeat 0 count)`.
Read with `units/get` for zero extension or `units/get-signed` for sign extension to `i32/T`.
Both operations read the same bits.

`units/set` and `units/fill` store the low 16 bits.
`units/length` counts slots and `units/copy` supports overlapping ranges of the same storage width.
For `(units/from-data segment offset count)` and `(units/init-data segment target start offset count)`, the segment offset counts bytes while the target index and count refer to 16-bit slots.
Data is little-endian.

For mutable buffers, `units/maybe-get` returns an unsigned value in `Some` or `None` for an invalid index.
Use `(units/clone xs)` for an independent copy of the whole buffer.
Use `(units/slice xs start end)` for an optional copy of the half-open range of slots from `start` to `end`.
Equal bounds within the buffer or at its end give an empty buffer.
Negative, reversed or past-end bounds give `None`.

The checker distinguishes arrays from text.
[Wasm casts](wasm-interop.md#packed-references-across-modules) see the same layout for both.
See the [packed array tests](../../../../tests/standalone/u16-array.test.dx) for examples.

### UTF-16 code units

Import `std/utf16` to convert between text and mutable `u16-array/T` buffers.
The [UTF-16 tests](../../../../tests/standalone/utf16.test.dx) cover valid pairs, isolated surrogates and independent copies.

- `utf16/encode` returns a fresh buffer of code units.
- `utf16/decode` returns a text snapshot of the whole buffer.
- `utf16/decode-range` reads a half-open slot range.
- `utf16/scalar-count` counts Unicode scalars without copying the buffer.

Each operation returns a result with the first unpaired surrogate’s zero-based slot index on failure.
For a range, invalid bounds take precedence and the first invalid bound is returned.
Indices refer to the original buffer, even when a pair straddles a range boundary.
An empty range succeeds anywhere within the bounds.
A leading U+FEFF is a character like any other.
Use [raw 16-bit arrays](#packed-16-bit-arrays) for data that may contain arbitrary bit patterns.

### UTF-16 bytes and streams

Pass `(variant utf16/Order Little)` or `(variant utf16/Order Big)` to select byte order.
Neither operation inserts, strips or interprets a byte-order mark.

- `(utf16/encode-bytes value order)` returns bytes or the first code unit index that cannot be encoded.
- `(utf16/decode-bytes data order)` returns text or the byte offset of the first malformed or incomplete sequence.

Use `(utf16/decoder order)` for a stream and call `(utf16/decode-chunk decoder chunk)` for each fragment.
A successful call returns complete scalars and retains at most a high surrogate and one byte.
The decoder never retains the caller’s buffer.
An empty fragment leaves the decoder unchanged.
Use `utf16/clone` to branch from a partial input.

On failure, `ChunkError.prefix` contains the valid text from that call and `ChunkError.offset` is the absolute 64-bit byte offset of the malformed sequence.
Further calls return the same error offset with an empty prefix.
Call `utf16/finish` after the last chunk to detect a dangling byte or high surrogate.

### Immutable packed arrays

Use `immutable-byte-array/T` for immutable 8-bit slots or `immutable-u16-array/T` for immutable 16-bit slots.
Both intrinsic namespaces provide `literal`, `repeat`, `from-data`, `length`, `get` and `get-signed`.
Import one with `(import std/immutable-byte-array :as octets)` or use the full name.
A literal accepts up to 10,000 elements.
For larger inputs use a passive data segment.

The ordinary `byte-array` and `u16-array` read operations also accept immutable inputs of the same width.
For example, `(byte-array/get-signed (immutable-byte-array/literal 255) 0)` returns `-1`.
Use `byte-array/copy` or `u16-array/copy` to copy slots into a mutable destination of the same width.
A reference cast cannot make immutable slots writable.
See the [cast and copy tests](../../../../tests/standalone/immutable-packed-array.test.dx).

### Array traversal

`(array/filter items keep)` returns a fresh array of the elements for which `keep` returns true.
It preserves order, duplicate elements and reference identity.
The predicate runs once per slot from left to right.
It sees changes to later slots.
`(array/filter-indexed items keep)` also passes the original zero-based index before the element.
Use `iter/filter` when consumption should be lazy.

`(array/filter-map items transform)` calls `transform` once per slot in index order.
It collects the contents of `Some` and skips `None` in a single traversal.
For example, `(array/filter-map (array/literal _ "42" "?" "-7") text/parse-i32)` yields an array containing `42` and `-7`.
Use `iter/filter-map` for a lazy stream.

Use `array/for-each` for a unit-returning callback and `array/try-for-each` for a callback returning `(result/T unit/T E)`.
Both read slots in ascending order, so a change to a later slot is visible when the traversal reaches it.
`array/try-fold` takes the accumulator first in its callback.
Both fallible operations stop at the first error and return it unchanged.

`array/any` stops on the first true predicate.
`array/all` stops on the first false predicate.
For empty input they return false and true respectively, without calling the predicate.
See the [traversal tests](../../../../tests/array-traversal.test.dx) and [array callback inference](types.md#partially-known-callback-results).

```dx
(import std/array)
(import std/result :as r)

(test "stop at the first negative amount"
  (let total (array/try-fold (array/literal _ 10 -2 -3) 0
    (lambda [sum n]
      (if (< n 0) (raise n) (variant r/T Ok (+ sum n)))))
    (match total ((Err -2) true) (_ false))))
```

## Shared folds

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
The [repeated receiver argument](types.md#repeated-receiver-arguments) in `(pair/T E E)` supplies a single item type for both visits.
A fallible fold skips the second visit if the first fails.

To support your own collection, implement `fold/Foldable` with an associated `Item` and a generic `fold` method.
Visit each item once in order, threading the accumulator through the callback.
The [custom pair example](../../../../tests/fold.test.dx) uses boolean items with an integer accumulator.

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

## Iterators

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

Use `(iter/windows items size)` for overlapping runs of exactly `size` items.
For example, `(iter/windows (iter/range 1 5) 3)` yields the arrays `[1 2 3]` and `[2 3 4]`.
The first pull fills the window and each later pull advances by one item.
A short input is consumed without yielding a window.
A nonpositive size leaves the source untouched.
Each result has independent array slots, so overwriting one cannot affect later windows.
The items themselves can still refer to shared objects.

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
To build a pull iterator from state, use `(iter/unfold initial step)`.
Each pull invokes `step` with the current state.
Returning `Some (pair/make item next-state)` yields one item and saves the next state.
Returning `None` exhausts the cursor.
Construction and subsequent pulls on an exhausted cursor make no calls to `step`.
With the self-hosted compiler, a [packed cursor](types.md#iterating-from-a-packed-cursor) can supply both the initial state and the step method.
When each step leaves its input unchanged, two calls to `iter/unfold` can start independent traversals from the same value.

Use `(iter/try-unfold initial step)` when a transition can fail.
The step returns `(result/T (option/T (pair/T Item State)) E)`.
An `Ok` containing a pair yields the item as `Ok` and saves the successor for the next pull.
An `Ok` containing `None` ends the stream immediately.
An `Err` yields the original error once and ends the stream.
To stop a reduction at the first source error, use `try/result` on each item in the callback passed to `iter/try-fold`.
See the [fallible iterator tests](../../../../tests/unfold.test.dx) for both outcomes.

### Adapting a mutable cursor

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
See the [cursor tests](../../../../tests/cursor.test.dx).

### Lookahead

Import `std/lookahead` for single-item lookahead.
`(lookahead/of-iter items)` creates a `(lookahead/T Item)` at the source’s current position.
Its first `peek` pulls from the source and caches the option.
Subsequent peeks return that same option.
`lookahead/next` returns the buffered item once, or pulls one item if needed.
Both operations return `None` after exhaustion.
If the source yields A, B, C, peeking A and then pulling directly from the source yields B to the direct caller.
The next two wrapper reads yield A and C.

Use `(lookahead/take-while cursor accept)` for a lazy iterator over the matching prefix.
Creating it leaves the cursor untouched.
Each pull starts at the shared cursor’s current position.
After the first rejection or end of input, the iterator stays exhausted even if another caller advances the cursor.

Use `(lookahead/skip-while cursor accept)` to consume a matching prefix and return unit.
The predicate runs once per inspected item until it rejects one or the cursor ends.
The first rejected item remains buffered.
For example, `(lookahead/skip-while tokens (lambda [ch] (or (= ch 32) (= ch 9))))` skips spaces and tabs.

Use `(lookahead/next-if cursor predicate)` to consume a matching token.
For example, `(lookahead/next-if tokens (lambda [ch] (and (<= 48 ch) (<= ch 57))))` yields `Some ch` for an ASCII decimal digit.
A comma yields `None` and stays buffered, so the caller can match it with a second predicate.
The predicate runs once per attempt on a present item and never on exhaustion.
If the predicate itself advances the cursor, the outer call preserves the new cursor position.

Use `(iter/range start end)` for a lazy sequence of signed i32 values.
For example, `(array/of-iter (iter/range -2 2))` collects `-2, -1, 0, 1`.
Equal or reversed bounds yield no items.
A cursor stores its current index and exclusive upper bound, so taking a prefix needs constant cursor storage regardless of the interval’s length.

Use `(iter/of-text value)` to visit Unicode scalar values in order.
For example, `"A🙂"` yields 65 and 128578.
A cursor reads one scalar per pull and traps if it reaches an unpaired surrogate in host-supplied text.
For indexed access, `(text/scalar-at value offset)` takes a UTF-16 code-unit offset and returns an option.
A negative or past-end offset, the second half of a surrogate pair, or an unpaired surrogate yields `None`.

`(text/of-iter items)` returns `(result/T text/T i32/T)`.
It accepts scalars from U+0000 through U+10FFFF excluding surrogate values.
A failure consumes the invalid item and returns its zero-based position since collection began.
One supplementary scalar counts as one item.

Use `(iter/of-byte-array data)` to visit packed bytes in index order.
It returns an `(iter/T i32/T)` and reads each byte as an unsigned value from 0 through 255.
Each cursor starts at index zero and shares the underlying storage.
For a byte parser, `(lookahead/of-iter (iter/of-byte-array data))` buffers one byte at a time.
Writing to a slot after a peek leaves the buffered byte intact.

Use `iter/of-vector` to traverse a vector in insertion order.
Each cursor records its own position and the length at creation in constant time and space.
Pulling reads the next item from the vector.
Appends never extend an existing cursor, even if the backing array grows.
Mutations to a shared element are visible through either reference.

```dx
(import std/iter)
(import std/vector)
(import std/equal)

(test "a vector cursor stops at the original length"
  (let/* [
    (xs (vector/of-iter (iter/range 1 4)))
    (items (iter/of-vector xs))]
    (do (vector/push xs 4)
      (equal/same (vector/of-iter items)
        (vector/of-iter (iter/range 1 4))))))
```

Use `(iter/of-array items)` to visit an array in increasing index order.
Each cursor has its own position and reads the current array slot at pull time.
A write to an unread slot is visible on a later pull.

Use `(iter/for-each items visit)` to run a callback of type `(-> Item unit/T)` on each remaining item.
For a callback returning `(result/T unit/T E)`, use `iter/try-for-each`.
It returns `Ok ()` on exhaustion (including an empty cursor) or the first callback error.
The failing item is consumed.
Later items remain available from the cursor.
See the [integer-reading script](../../../../app/read-integers.dx) for an example using a record as the error type.

Use `(iter/enumerate source)` for an iterator of `(pair/T i32/T Item)`.
The first item pulled through this iterator gets index zero, even if the source has already yielded items.
Each subsequent item advances the index using ordinary i32 addition.
It assigns one index per Unicode scalar when used with `iter/of-text`.
Taking a prefix leaves the rest of the source available.

Use `(iter/zip left right)` for a lazy cursor of pairs or `(iter/zip-with left right combine)` for a cursor of combined values.
Construction leaves both inputs untouched.
Each pull reads left first, then right, and calls `combine` once if both yielded.
If left ends, right stays in place.
If right ends, the last unpaired left value has already been consumed.
Either event exhausts the zipped cursor, so repeated pulls leave the inputs in place.

`(iter/scan items initial step)` yields the accumulator after each input.
For example, `(iter/scan (iter/range 1 4) 10 (lambda [sum n] (+ sum n)))` yields 11, 13 and 16.
An empty source yields nothing.
Each scan keeps its own accumulator and pulls from the source’s current position.
The callback takes the accumulator first and the input item second.
Their types can differ.

`(iter/fold cursor initial step)` consumes the remaining items from the current position.
The step receives the accumulator followed by the item.
An exhausted cursor returns the initial value.
`(iter/find cursor keep)` returns the first matching item as `Some` and leaves the cursor immediately after it.
An unsuccessful search exhausts the cursor and returns `None`.
`iter/find-index` consumes the same prefix and returns the matching position.
Each call counts from zero at the cursor’s current position with the same i32 addition as `iter/enumerate`.

Use `(iter/any cursor predicate)` to ask whether any remaining item matches and `(iter/all cursor predicate)` to ask whether every remaining item matches.
The predicate runs once per item visited.
For example, on a cursor over `2, 5, 8`, `(iter/any cursor (lambda [x] (> x 3)))` returns `true` after visiting 5.
The next pull yields 8.
An empty cursor gives `false` for `any` and `true` for `all` without calling the predicate.

Use `(iter/try-fold cursor initial step)` when a fold can fail.
The step takes the accumulator and the next item and returns `(result/T Acc E)`.
An empty cursor yields `Ok initial`.
On the first `Err`, the fold returns the error and leaves the cursor immediately after the item that caused it.
A later `iter/next` resumes there.

`(iter/take cursor count)` creates a lazy cursor that yields at most `count` items.
A zero or negative count leaves the source untouched.
`(list/of-iter cursor)` collects the remaining items in pull order.
For example, `(list/of-iter (iter/take cursor 3))` collects up to three items and leaves the next item available from `cursor`.

Both `(iter/map cursor transform)` and `(iter/filter cursor keep)` are lazy.
Constructing either adapter leaves the source untouched.
A pull through a map transforms one available item.
A pull through a filter tests successive items until it finds a match or reaches the end.
The adapters consume the supplied cursor, so direct pulls from it affect what the adapter sees next.

Use `iter/distinct` to keep the first occurrence of each hashable item in source order.
Use `iter/distinct-by` with a key function to keep one item per hashable key.
Both are lazy and retain one key per distinct value encountered so far.
Take care with unbounded inputs because a pull may scan arbitrarily many duplicates.

```dx
(import std/array)
(import std/iter)
(import std/text)

(test "distinct word lengths retain the first word for each length"
  (let words (iter/of-array (array/literal text/T "one" "two" "four" "six"))
    (match (array/of-iter (iter/distinct-by words (lambda [word] (text/code-unit-length word))))
      ((:array "one" "four") true)
      (_ false))))
```

Use `(array/of-iter cursor)` to collect the remaining items into a fresh fixed-length array in pull order.
It consumes the cursor once, including any lazy map or filter, and an exhausted cursor yields an empty array.
For example, `(array/of-iter (iter/take cursor 3))` leaves the fourth item available from the original cursor.

## Shared key lookup

Use `(lookup/get source key)` when a caller can accept several kinds of key-value collection.
The source determines both the key type and the value type through [lookup/Lookup](../../../../std/lookup.dx).
A map uses its existing hash table and requires `hash/Hash`.
An array, list or vector of pairs needs only `equal/Eq` on the key.
It scans in order and stops at the first match.
Lookup leaves each collection intact.

```dx
(import std/list)
(import std/lookup)
(import std/map)
(import std/pair)

(fn (port (S (lookup/Lookup (Key text/T) (Value i32/T)))) [(settings S)] i32/T
  (match (lookup/get settings "port")
    ((Some value) value)
    ((None) 8080)))

(test "read settings from ordered entries or a map"
  (let/* [
    (entries (array/literal _ (pair/make "port" 9000) (pair/make "port" 9001)))
    (defaults ((map/create text/T i32/T)))]
    (and (= (port entries) 9000)
      (= (port (list/of-array entries)) 9000)
      (= (port defaults) 8080))))
```

The outer option records whether the key exists.
With optional values, `(Some (None))` means the key exists and stores `None`.
See the [lookup tests](../../../../tests/lookup.test.dx) for custom keys and nested options.

### Layered lookup

Use `lookup/of` to give different sources the same read-only [trait view](types.md#generic-trait-views).
It infers both parameters of `(lookup/T K V)`.
Put the views in an array, list or vector, highest priority first.
Use a vector when more sources can be appended after the group is created.
Each lookup sees the layers present at its start.
The collection itself supports `lookup/get`, so a group can also be a layer.

```dx
(import std/lookup)
(import std/map)
(import std/option)
(import std/pair)

(test "overrides stay live after the layers are assembled"
  (let/* [
    (overrides ((map/create text/T i32/T)))
    (defaults (array/literal _ (pair/make "port" 8080)))
    (settings (array/literal _ (lookup/of overrides) (lookup/of defaults)))]
    (and
      (= (option/value-or (lookup/get settings "port") 0) 8080)
      (do
        (map/put overrides "port" 9000)
        (= (option/value-or (lookup/get settings "port") 0) 9000)))))
```

Only a missing key advances the search.
A stored `None` shadows later defaults.
An empty group returns `None` for every key.
All layers must agree on key and value types.
For a single source, call `lookup/get` directly.

## Maps, sets and ordering

Use `(hash/of key)` for an i32 hash code.
The `hash/Hash` trait extends `equal/Eq`.
Equal keys must yield equal hashes, and their equality and hash must stay stable while stored.
Distinct keys may share a hash.
Booleans hash to zero for `false` and one for `true`.
Text hashes its UTF-16 code units, and i32 uses its own bits.
The i64 hash mixes both halves of the integer and folds high bits into the bucket index.
Use `i64/T` keys directly for file offsets or timestamps, including values beyond the exact integer range of f64.
See the [collision and growth tests](../../../../tests/i64-hash.test.dx).
Pairs hash their fields in order when both field types implement `hash/Hash`.
For example, `(pair/T text/T i32/T)` can be a map key or a set member.
A custom key supplies equality and a `hash` method.
[Hash trait](../../../../std/hash.dx)

Import `std/map` for a mutable `(map/T K V)` keyed by any type implementing `hash/Hash`.
`((map/create text/T i64/T))` makes an empty `(map/T text/T i64/T)`.
`map/put` inserts or replaces, `map/get` returns an option, `map/contains` tests membership, `map/size` counts distinct keys and `map/remove` returns true if it removed a key.
Use `(map/get-or table key fallback)` to read a value with a ready default.
It returns a stored null unchanged and leaves a missing key absent.
As with any ordinary argument, dX evaluates `fallback` before lookup, even on a hit.
Use `(map/take table key)` to remove a key and retrieve its value in one lookup.
It returns `Some value` or `None` if the key was absent.
With a nullable value type, both `map/get` and `map/take` return `Some` for a stored null.
Text keys compare by UTF-16 code units.
The table grows automatically.
After a change to the map layout, rebuild any Wasm modules that exchange maps or values containing them, including sets.
[Map library](../../../../std/map.dx)

Use `(map/update-or-insert table key initial change)` to accumulate a value.
A missing key receives `initial`.
For an existing key, including one mapped to null, the map calls `change` once with the old value.
The callback can update the same map.
Its return value becomes the final mapping even if the callback deleted or replaced the key.
Other changes made by the callback remain visible.
As with any ordinary argument, dX evaluates `initial` before the call.

The [group counters](../../../../std/fold.dx) and [file summary](../../../../app/file-summary.dx) create the increment function once before the traversal.

```dx
(import std/map)

(test "the first visit counts as one"
  (let/* [
    (visits ((map/create text/T i32/T)))
    (increment (lambda [(n i32/T)] (+ n 1)))]
    (do
      (map/update-or-insert visits "index" 1 increment)
      (map/update-or-insert visits "index" 1 increment)
      (= (map/get-or visits "index" 0) 2))))
```

Use `(map/push table key item)` to group items as they arrive.
A missing key gets a fresh vector and an existing vector grows in place.
Use [`fold/group-by`](../../../../std/fold.dx) to group a whole collection by a key function.

```dx
(import std/map)
(import std/vector)

(test "grouping keeps the original vector"
  (let/* [
    (bins ((map/create text/T (vector/T i32/T))))
    (sizes (vector/single 12))]
    (do
      (map/put bins "large" sizes)
      (map/push bins "small" 3)
      (map/push bins "large" 15)
      (and (= (vector/get sizes 1) 15)
        (match (map/get bins "small")
          ((Some items) (= (vector/get items 0) 3))
          (_ false))))))
```

For a record key, base both operations on the same identifying fields.
This example lets separately constructed user IDs address the same entry.

```lisp
(import std/equal)
(import std/hash)
(import std/map)

(struct UserId [(number i32/T)])
(fn/private same [(a UserId) (b UserId)] bool/T (= (get a number) (get b number)))
(fn/private code [(id UserId)] i32/T (hash/of (get id number)))
(impl equal/Eq UserId (equal same))
(impl hash/Hash UserId (hash code))

(fn users [] (map/T UserId text/T)
  (let table ((map/create UserId text/T))
    (do (map/put table (new UserId 42) "Ada") table)))
```

Use `(map/keys table)` for a fresh `(array/T K)` of the live keys sorted using `order/Ord`.
Overwriting a value keeps one key.
Removing a key excludes it from later snapshots.
Editing the returned array or mutating the table after the call leaves the other independent.

Use `(map/entries table)` for a snapshot of key and value pairs sorted by ascending key.
Only keys need `order/Ord`.
The [file summary example](../../../../app/file-summary.dx) destructures each pair to produce CSV rows without looking up the values again.

Use `(map/entries-unsorted table)` for a fresh `(array/T (pair/T K V))` containing each key and its current value.
Enumeration visits each entry once and requires no ordering.
A later insert, replacement or removal leaves the returned array and pairs intact.
When a stored value is a mutable object, the pair holds the same object.

Import `std/set` for a mutable `(set/T Item)`.
For example, `((set/create i32/T))` makes an empty integer set.
Members use `hash/Hash` for lookup and its inherited `equal/Eq` for equality.
Both `set/insert` and `set/remove` return true exactly when membership changes.
Use `set/contains` for membership and `set/size` for the number of distinct values.
`(set/values items)` returns a fresh array sorted using `order/Ord`.
Use `set/values-unsorted` to enumerate any element type.
Editing that array leaves the set intact.

Use `(map/preview table limit)` or `(set/preview items limit)` for a bounded prefix in the same order as `map/entries-unsorted` or `set/values-unsorted`.
The snapshot includes at most `limit` pairs or members without hashing or comparing keys.
A nonpositive limit returns an empty array.
The scan stops after at most `max(64, limit)` buckets, so a sparse table can yield fewer entries or none.
Subtract the array length from `map/size` or `set/size` to count the omitted entries.

```dx
(import std/map)
(import std/set)

(test "a preview leaves the remaining entries in place"
  (let/* [
    (scores ((map/create text/T i32/T)))
    (players ((set/create text/T)))]
    (do
      (map/put scores "Ada" 7)
      (set/insert players "Ada")
      (set/insert players "Ben")
      (and
        (match (map/preview scores 1) ((:array ["Ada" 7]) true) (_ false))
        (= 1 (- (set/size players) (array/length (set/preview players 1))))))))
```

Use `(equal/same xs ys)` on two lists when their element type implements `equal/Eq`.
Matching heads call element equality once before the tails are compared.
A mismatched head or an unmatched trailing element ends the comparison.
For elements implementing `order/Ord`, `(order/compare xs ys)` gives lexicographic order.
The first unequal heads determine the result, and a proper prefix sorts first.
Both traversals use bounded call-stack space for list length.

`(set/union left right)` keeps members present in either input.
`set/intersection` keeps members present in both.
`(set/difference left right)` keeps members of the left input that are absent from the right.
Each returns a fresh set, even when both inputs refer to the same set.

`(set/is-subset left right)` returns true when every member of `left` occurs in `right`, including when the sets are equal.
`(set/T Item)` implements `equal/Eq` when `Item` implements `hash/Hash`.
Import `std/equal` and call `(equal/same left right)` to compare current membership across distinct set instances, regardless of insertion order.

Use `map/keys-unsorted` when any enumeration order suffices.
It returns a fresh array even for keys with no ordering implementation.

Pairs and options implement `order/Ord` when their components do.
Pairs compare their first fields, then their second fields on a tie.
Options order `None` before `Some` and compare payloads when both are present.
Use `(pair/make priority optional-name)` as a composite key for `array/sorted-by`.

Import `std/order` to compare signed integers, text or other types implementing `order/Ord`.
Ord extends `equal/Eq`, so a custom ordered type also supplies equality.
Match the result of `(order/compare x y)` with `((Less) ...)`, `((Equal) ...)` and `((Greater) ...)`.
See [order.dx](../../../../std/order.dx) for the trait signature and two implementations.

### Bit sets and equality

Import `std/bitset` for a fixed-capacity mutable set of nonnegative i32 indices.
`(bitset/create capacity)` returns `Some` of an empty set or `None` for a negative capacity.
`bitset/capacity` returns the exclusive upper bound.
`bitset/contains` tests membership.
`bitset/insert` and `bitset/remove` return true when membership changes.
All three operations return false for out-of-range indices.
`bitset/count` returns the current number of members as i32.
It scans one word per 32 capacity slots.
Values sharing the same set see its updates.
[dX implementation](../../../../std/bitset.dx)

Import `std/equal` to compare values with `(equal/same left right)`.
Implement `equal/Eq` for a custom type by supplying an `equal` method of type `[Self Self] -> bool/T`.
Built-in implementations cover i31, i32, i64, bool, text and mutable byte arrays.
An i31 key compares by its 31 payload bits.
Its hash, ordering and decimal display use the signed value, so keys in a map sort from −1073741824 through 1073741823.
Pairs, options and results implement structural equality when every payload type implements `equal/Eq`.
Option and result compare payloads only for matching constructors.
Text comparison checks UTF-16 code units in order.

## Stored text prefixes

Use `std/radix-trie` to find stored keys that start a query, such as routing prefixes or tokens.
For example, a query for `"/api/v2/list"` can match the stored key `"/api/"`.
A query for `"/ap"` cannot match that longer key.
For a few keys, a linear scan with `text/starts-with` can be faster.

```dx
(import std/iter)
(import std/radix-trie :as trie)

(test "choose the most specific route"
  (let routes (trie/of-iter (iter/of-array (array/literal _ "/" "/api/" "/api/v2/")))
    (and
      (! (trie/contains routes "/api/v2/list"))
      (match (trie/maybe-longest-prefix routes "/api/v2/list")
        ((Some "/api/v2/") true)
        (_ false))
      (match (trie/prefixes routes "GET /api/v2/list" :offset 4)
        ((:array "/" "/api/" "/api/v2/") true)
        (_ false)))))
```

Start with `trie/create` or consume a stream of keys with `trie/of-iter`.
`trie/insert` mutates the index and returns true only when `trie/size` increases.
`trie/contains` tests exact membership.
`trie/maybe-shortest-prefix` and `trie/maybe-longest-prefix` return a stored key or `None`.
`trie/prefixes` returns a fresh array ordered from shortest to longest.
The empty key matches every valid starting position, including the end of the query.

All four queries accept an optional zero-based UTF-16 offset.
Matching starts at that position and exact membership checks the whole suffix.
An offset outside the text or inside a surrogate pair produces no match.
Matching is case-sensitive and performs no normalization.
The [lookup benchmark](../../../../bench/README.md#stored-prefix-lookup) compares repeated longest-prefix queries with a linear scan.

## Reading source revisions

Use [`reader/read`](../../../../std/reader.dx) for a single parse.
Use `reader/snapshot` when editing the same source repeatedly.
Pass the last successful snapshot to the next call and inspect the result with `reader/document`.
The document contains the root forms and the written occurrences in closing order, with offsets in UTF-16 code units.
Treat the arrays and all nested forms as read-only because multiple snapshots can share them.
A failed read leaves the old snapshot usable.

```dx
(import std/reader)

(test "a repaired revision can reuse the last complete parse"
  (match (reader/snapshot "(a)(b)(c)")
    ((Ok old)
      (and
        (match (reader/snapshot "(a)(b (c)" :previous (variant _ Some old))
          ((Err (Unclosed 3 41)) true)
          (_ false))
        (match (reader/snapshot "(a)(d)(c)" :previous (variant _ Some old))
          ((Ok updated)
            (match (get (reader/document updated) written)
              ((:array _ _ {start 4 value (Symbol "d")} _ _ _) true)
              (_ false)))
          (_ false))))
    (_ false)))
```

## Source formatting

Use `formatter/try-format` to normalize a dX source string without file access.
It aligns continuations with the opening line, puts sequential bindings and their body on separate lines and orders declaration modifiers.
It keeps shebangs, comments, strings and existing line endings.
Inserted lines use the first line ending in the source or LF when the source has none.

Use `formatter/try-repair` to insert missing closing delimiters without reformatting.
Readable input passes through unchanged.
The reader verifies the proposed text before returning it.
Review the [repair rules](commands.md#repairing-missing-closers) before applying a change.

```dx
(import std/formatter)
(import std/result)
(import std/text)

(test "close an expression before its comment"
  (match (formatter/try-repair "(+ 1 2 ; sum")
    ((Ok source) (text/= source "(+ 1 2) ; sum"))
    (_ false)))

(test "format a compact sequential binding"
  (match (formatter/try-format "(let/* [(x 1)] x)")
    ((Ok source) (text/= source "(let/* [\n  (x 1)]\n  x)"))
    (_ false)))
```

An error carries a zero-based UTF-16 `offset` and a `message`.
Use `reader/diagnostic` with the original source to display a file name, line and Unicode scalar column.
Pass `:strict false` for partial documentation examples that can contain unmatched delimiters.
Formatting checks delimiter balance and quote termination but leaves escape validation and typing to the compiler.

## Source positions

For one column lookup, `(line-index/column-at source offset)` scans back to the start of the line and returns its one-based Unicode scalar column.
For repeated queries on one text, build an index with `line-index/create` from [`std/line-index`](../../../../std/line-index.dx).
Use `line-index/position` to convert a UTF-16 offset to a one-based line and Unicode scalar column.
Use `line-index/maybe-offset` for the reverse operation.
Use `line-index/utf16-position` for source maps, where lines and columns start at zero and columns count UTF-16 code units.
Use `line-index/maybe-utf16-offset` for editor positions at character boundaries within a line.
It rejects positions inside CRLF or a surrogate pair and columns past the end of the line.
In foreign text each unpaired surrogate occupies one column.

Pass an array of [text changes](../../../../std/text-change.dx) to `text-change/try-apply` to update a document.
Each `Edit` replaces a half-open range between two zero-based `line-index/Position` values in the current text.
A `Replace` changes the entire document.
Edits preserve isolated surrogate units outside the changed range.
When an edit joins two units into a pair, a subsequent edit must leave the pair intact or replace both units together.
The first invalid edit returns its zero-based array index without publishing partial text.
For example, the offset after a single emoji on the second line of `"a\r\n🙂"` is 5.
The diagnostic position is line 2, column 2 and the source map position is line 1, column 2.

## Module comments

Use `comment/maybe-header` from `std/comment` to read a detached [module overview](language.md#documentation-comments).
The `markdown` field retains tags, fences and indentation after stripping the marker and one optional space from each comment.
The `end` field points just past the last comment line in UTF-16 units.
Use `comment/maybe-replace-header` to update an existing overview.
It comments every replacement line and preserves the remaining source.
An unchanged body preserves the exact original text.
A missing or attached header returns `None`.

Use `comment/declarations` to get top-level forms in source order.
Each `Declaration` includes its delimiters in the half-open UTF-16 range `[start, end)`.
The optional `leading` and `tail` blocks start on the first semicolon and exclude the last line ending.
The scanner skips quoted delimiters and comments inside forms and stops at malformed top-level input.
Use the compiler to validate syntax.

Use `comment/fields` with the opening delimiter's UTF-16 offset to inspect the direct children of a grouped form.
Each field spans a single atom, quoted string or nested group.
The source reader skips separators and comments and returns an empty array for a mismatched group or invalid opening offset.
Use `(comment/fields source start :limit 3)` to inspect a function's head, name and parameter list without rescanning the body.
A limited read stops at the last requested child and leaves the suffix unchecked.
Use the default when you need the entire group checked.

Pass the opening semicolon's offset to `comment/maybe-replace-block`.
It preserves the exact surrounding text, reuses indentation and keeps each existing line separator.
An unrelated offset or multiline tail replacement returns `None`.
Read fresh ranges after an edit.

```dx
(import std/comment)

(test "rewrite a tail note without affecting the form"
  (match (comment/maybe-replace-block "(x) ; Short." 4 "Longer.")
    ((Some "(x) ; Longer.") true)
    (_ false)))
```

The separate [documentation library](../../../../pkg/documentation) locates Markdown fences, tags and executable examples.

## Text

Use `text/one-edit-apart` for spelling hints.
It accepts exactly one insertion, deletion, substitution or adjacent swap of Unicode scalars.
For example, `(text/one-edit-apart "a🍋b" "ab🍋")` is true.
Equal strings return false and the comparison does no normalization or case folding.
It scans in linear time with constant auxiliary space.

Use `text/levenshtein` for the minimum number of scalar insertions, deletions and substitutions.
For example, `(text/levenshtein "a🍋b" "ab🍋")` returns 2 because swapping two scalars requires two edits.
The algorithm stores one row of distances and the scalars of the input with fewer UTF-16 units.
Its worst-case running time grows with the product of the input lengths.

Import `std/text` for `text/Builder`.
Create one with `(text/builder)`, append fragments with `(text/append out fragment)` and call `(text/of-builder out)` for the accumulated immutable text.
Use `(text/builder-length out)` for the UTF-16 code-unit count without taking a snapshot.
A snapshot preserves every UTF-16 unit, including an unpaired surrogate at a fragment boundary.
Later appends leave previous snapshots unchanged.
An append that would exceed 2,147,483,647 code units traps before modifying the builder.
Appending empty text has no effect.

JSON-style string literals have source type `text/T`.
Text is immutable.
The compiler stores each distinct live decoded literal once per module instance as a non-null WasmGC reference to a packed i16 array.

`(text/code-unit-length "A🙂")` returns 3.
`(text/code-unit-at "A🙂" 1)` returns 55357, the unsigned value of the leading surrogate.
Indices and results use i32.
Negative and past-end indices trap.
Reader offsets use these same UTF-16 units.

`(text/slice value start end)` copies a half-open range of UTF-16 units.
`(text/from-code-units units start end)` copies the same range from an `(array/T i32/T)` into independent text.
Both trap on invalid bounds or an unpaired surrogate within the selected range.
Before slicing an untrusted fixed-width text field, verify that the cut falls on a scalar boundary.
Test a supplementary character spanning the expected delimiter position.
To test arbitrary stream boundaries, split encoded bytes with `byte-array/slice` and feed them to `utf8/try-chunks`.
Construction also traps on a selected unit outside 0 through 65535.
An empty range yields empty text.
Later writes to the input array leave the text intact.

Use `text/slice-code-units` from `std/text` when a scanner or editor must retain every UTF-16 unit from a host.
It copies the same half-open range as `text/slice` and traps on invalid bounds.
It preserves isolated surrogates and permits either end of the range to cut a pair.
For example, `(text/slice-code-units "A🙂" 1 2)` contains just the leading surrogate.

To exercise malformed host text directly in dX, use a fresh packed buffer such as `(ref/cast text/T (u16-array/literal 55296))` in a [reader test](../../../../tests/reader.test.dx).
For host integration tests, pass an unpaired surrogate through `foreignText(work)` from [the UTF-8 tests](../../../../tests/utf8.mjs).

Commands can compute a literal's length, an in-bounds read with a literal index and equality between two literals during compilation.
This also works through immutable local aliases and captures.
A dynamic index still reads the actual text.
Invalid indices still trap at runtime.
A [literal text match](types.md#enums-and-matching) can also omit comparisons.
When no remaining code needs the text, the command omits its data and initialization.

```dx
(test "text operations use UTF-16 code units"
  (let s "A🙂"
    (and (= (text/code-unit-length s) 3)
      (= (text/code-unit-at s 1) 55357)
      (= (text/code-unit-at s 2) 56898)
      (text/= s "A\ud83d\ude42"))))
```

`(text/try-lines chunks)` transforms an `(iter/T (result/T text/T E))` into a lazy cursor of lines with the same error type.
Empty chunks are ignored.
LF, CR and CRLF terminate lines, including when an empty chunk separates CR from LF.
Line readers preserve every other UTF-16 unit, including surrogate pairs split between chunks.
Input errors discard any partial line and terminate the cursor after yielding the original error once.
For stdin, `(cli/stdin-lines)` composes this operation with `cli/stdin-chunks`.

Use `(text/lines source)` to split text at LF, CRLF or CR.
Each terminator ends one line, including an empty one.
Empty input yields an empty array.
A final unterminated line is included.

Use `(text/dedent source)` to remove the longest exact sequence of leading spaces and tabs common to all nonblank lines.
A tab matches only another tab.
Use `(text/indent source prefix)` to prepend literal text to each nonblank line.
Both operations preserve CR, LF, CRLF and the absence of a final newline.
Lines made entirely of spaces and tabs stay unchanged and do not constrain the common margin.
Other Unicode whitespace counts as content.
The [reindent command](../../../../app/reindent.dx) combines these operations on UTF-8 stdin.

```dx
(import std/text)

(test "quote a block without losing its relative indentation"
  (text/= (text/indent (text/dedent "    a\r\n      b\n\n") "> ")
    "> a\r\n>   b\n\n"))
```

Use `(text/split-once source separator)` to obtain an `(option/T (pair/T text/T text/T))`.
A match keeps everything before and after the first separator, including empty fields.
An empty separator matches the start and gives `Some` containing `""` and the whole source.
An absent separator gives `None`.

Use `(text/split source separator)` for a fresh `(array/T text/T)` of fields.
Nonempty separators preserve empty fields and match without overlap.
An empty separator splits by Unicode scalar value and keeps each unpaired surrogate in a separate field.
For example, splitting `"A🙂"` on `""` gives two fields.
Use `(text/join fields separator)` to put a separator between successive fields.
Joining the split fields with the original separator reconstructs the input.
Literal splitting, replacement and joining preserve the UTF-16 units outside each match, even if a host supplies only half of a surrogate pair as the separator.

Use `(text/replace source search replacement)` to substitute nonoverlapping literal matches from left to right.
An empty search returns the original text and an empty replacement deletes each match.
For example, `(text/replace "aaaaa" "aa" "x")` returns `"xxa"`.
See the [file editing command](../../../../app/replace.dx) for preview and write modes.

Import `std/text` for `text/starts-with`, `text/ends-with`, `text/contains` and `text/index-of`.
Each takes the source followed by the search text.
`index-of` returns the first UTF-16 code-unit offset as `Some`, or `None` for a miss.
An empty search matches at zero.
Comparisons are exact and case-sensitive.
Substring search uses a prefix table and takes linear time in the combined input length.

Import `std/text` and use `(text/format "line " line ", column " column)` to assemble one text value.
The form evaluates each argument once, left to right, and renders it before evaluating the next one.
Text passes through directly.
Other values must implement `text/Display`.
A missing implementation points at the offending argument.
There is no implicit separator or newline.
`(text/format)` returns empty text.
This is a variadic call form.
Use `text/of` as a unary callback.
The [integer reader](../../../../app/read-integers.dx) uses formatting for its error messages.

Use `(text/of value)` for display text.
Both integer widths use signed decimal.
Booleans use `"true"` and `"false"`.
A text value passes through directly.
A type can supply its own representation.
For example, after `(struct Count [(value i32/T)])`, define `(fn/private describe [(n Count)] text/T (text/of (get n value)))` and `(impl text/Display Count (display describe))`.
Then `(text/of (new Count 42))` returns `"42"`.

Unit displays as `()`.
A pair displays as `(Pair 42 true)` when its components are 42 and true.
Both component types must implement `text/Display`.

Import `std/display` to keep different displayable types in one collection.
For example, `(cli/println (array/literal display/T (display/of true) (display/of 42) (display/of "λ")))` prints `[true 42 λ]`.
Packing evaluates the argument once and captures the value.
Each call to `text/of` or `cli/println` renders it again.
A packed mutable record reflects its current fields.
[dX implementation](../../../../std/display.dx)

Arrays display their elements once each in index order.
For example, `(text/of (array/literal i32/T 3 7))` produces `"[3 7]"`.
Empty arrays display as `[]`, and nested arrays retain each level of brackets.

Lists and vectors display as `(list 1 2)` and `(vector 1 2)`.
Empty values display as `(list)` and `(vector)`.
Each element needs `text/Display` and renders once in order.
If a formatter pushes another element onto the vector, it appears on the next display.

```dx
(import std/list)
(import std/vector)
(import std/text)

(test "display lists inside a vector"
  (let rows ((vector/create (list/T i32/T)))
    (do (vector/push rows (list/prepend 42 (list/empty)))
      (vector/push rows (list/empty))
      (text/= (text/of rows) "(vector (list 42) (list))"))))
```

Optional values display as `None` or `(Some value)`.
Results display as `(Ok value)` or `(Err error)`.
Each payload type must implement `text/Display`.
Display calls the formatter only for the payload present at runtime.
Text payloads appear verbatim, including spaces and newlines.

Use `(text/words source)` to pull tokens separated by ASCII whitespace as an `(iter/T text/Word)`.
Each word has a `value` field containing its text and zero-based `start` and exclusive `end` fields measured in Unicode scalar values from the start of the input.
Each tab counts as one scalar.
An unpaired UTF-16 unit stays in the word and counts as one position.
Adjacent ASCII whitespace produces no empty tokens.
For example, `"🙂  x"` yields spans [0, 1) and [3, 4).
`text/slice` takes UTF-16 offsets, so use the word’s `value` field for its spelling.

Use [std/character](../../../../std/character.dx) to classify an integer without constructing text.
`character/is-scalar` accepts values from 0 through U+10FFFF except surrogates.
`character/is-whitespace` checks the Unicode 17.0.0 [White_Space property](https://www.unicode.org/Public/17.0.0/ucd/PropList.txt).
It includes U+0085 and nonbreaking spaces and excludes U+FEFF and U+200B.

`character/is-letter` checks the five Unicode [letter categories](https://www.unicode.org/reports/tr44/tr44-36.html#General_Category_Values).
`character/is-digit` recognizes decimal digits in any script, including Arabic-Indic and fullwidth digits.
It excludes superscripts, fractions and letters used as numerals.
Use `ascii/is-digit` when a format requires ASCII decimal digits.
All four character predicates return false for unpaired surrogates and integers outside the Unicode range.

```dx
(import std/ascii)
(import std/character)

(test "Unicode decimal digits include Arabic-Indic digits and exclude superscripts"
  (and
    (character/is-letter (text/code-unit-at "λ" 0))
    (character/is-digit (text/code-unit-at "٣" 0))
    (! (ascii/is-digit (text/code-unit-at "٣" 0)))
    (! (character/is-digit (text/code-unit-at "³" 0)))))
```

Use [std/grapheme](../../../../std/grapheme.dx) to iterate [default extended grapheme clusters](https://www.unicode.org/reports/tr29/tr29-47.html#Grapheme_Cluster_Boundary_Rules).
`grapheme/boundaries` yields UTF-16 offsets including zero and the end of the text.
Empty text has one boundary and no clusters.
`grapheme/clusters` yields each original spelling in `value` and its half-open UTF-16 range in `start` and `end`.
It preserves decomposed spellings and gives each unpaired surrogate a cluster of its own.

```dx
(import std/array)
(import std/grapheme)
(import std/iter)

(test "Grapheme boundaries count UTF-16 units in the original text"
  (let s "e\u0301🇨🇿👩\u200d💻"
    (and
      (match (array/of-iter (grapheme/boundaries s))
        ((:array 0 2 6 11) true)
        (_ false))
      (match (iter/next (grapheme/clusters s))
        ((Some {value "e\u0301" start 0 end 2}) true)
        (_ false)))))
```

Use `text/trim-start`, `text/trim-end` and `text/trim` for Unicode whitespace at the edges of a string.
They preserve interior whitespace and unpaired UTF-16 units.
Use the corresponding `ascii` functions when a protocol specifies ASCII whitespace.

```dx
(import std/character)
(import std/text)

(test "Unicode trimming keeps nonbreaking spaces inside a name"
  (and
    (character/is-scalar 128578)
    (! (character/is-scalar 55296))
    (character/is-whitespace 133)
    (text/= (text/trim "\u3000Ada\u00a0Lovelace\u0085") "Ada\u00a0Lovelace")
    (text/= (text/trim-start "\u202fλ ") "λ ")
    (text/= (text/trim-end " λ\u2003") " λ")))
```

Use [std/unicode](../../../../std/unicode.dx) for locale-independent full case conversion and folding with Unicode 17.0.0.
Use `unicode/uppercase` and `unicode/lowercase` for display.
Both preserve unpaired UTF-16 units and can change the length of valid text.
Lowercasing looks through case-ignorable characters to decide whether a Greek sigma ends a word.
Use [std/ascii](../../../../std/ascii.dx) when a protocol restricts case conversion to ASCII.

`unicode/fold-case` produces a comparison key and `unicode/equal-ignore-case` compares two keys computed from the inputs.
Folding can expand a scalar into several characters, so offsets in a key need not correspond to source offsets.
Canonically equivalent inputs can still differ because folding does no normalization.

Use `unicode/nfd` for canonical decomposition with stable combining-mark order.
Use `unicode/nfc` to compose the decomposed text where Unicode permits it.
Both preserve compatibility distinctions such as the ligature `ﬃ`.

Use `unicode/nfkd` to expand compatibility characters and `unicode/nfkc` to recompose the result canonically.
These operations can erase meaningful distinctions such as superscript formatting.
All four forms handle Hangul syllables and preserve unpaired UTF-16 units.

Test for normalized input with `unicode/is-nfd`, `unicode/is-nfc`, `unicode/is-nfkd` or `unicode/is-nfkc`.
Each predicate gives the same answer as comparing the source with its normalized form.
Only ambiguous composition checks need to build normalized text.

```dx
(import std/unicode)

(test "normalization depends on the requested form"
  (and (unicode/is-nfc "Å") (! (unicode/is-nfd "Å"))
    (unicode/is-nfd "ﬃ") (! (unicode/is-nfkc "ﬃ"))))

(test "compatibility expansion precedes composition"
  (and (text/= (unicode/nfkd "ﬃ Ａ\u030a") "ffi A\u030a")
    (text/= (unicode/nfkc "ﬃ Ａ\u030a") "ffi Å")))

(test "canonical composition reconciles different spellings"
  (text/= (unicode/nfc "e\u0301") (unicode/nfc "é")))

(test "case conversion preserves the distinction between lowercase and case folds"
  (and (text/= (unicode/uppercase "Straße") "STRASSE")
    (text/= (unicode/lowercase "ΟΣ") "ος")
    (text/= (unicode/fold-case "ΟΣ") "οσ")))

(test "full case folding expands sharp s"
  (unicode/equal-ignore-case "Straße" "STRASSE"))
```

The character predicates in [std/ascii](../../../../std/ascii.dx) accept i32 character codes.
`ascii/is-whitespace` recognizes space and codes 9 through 13.
`ascii/is-digit` recognizes the ten ASCII decimal digits.
Both return false for values outside ASCII.

Use `ascii/trim-start`, `ascii/trim-end` or `ascii/trim` to remove that whitespace from the start, end or both ends of text.
Interior whitespace and non-ASCII spaces stay intact.
Trimming and ASCII case conversion preserve unpaired UTF-16 units received from a host.

Use `ascii/lowercase` and `ascii/uppercase` on text to convert only the English letters A through Z and a through z.
Use `ascii/equal-ignore-case` for a direct comparison without constructing new strings.
Non-ASCII characters remain distinct, including accented letters with different case.

```dx
(import std/ascii)
(import std/text)

(test "trim ASCII whitespace but retain a nonbreaking space"
  (and
    (text/= (ascii/trim-start " \tname ") "name ")
    (text/= (ascii/trim-end " name\r\n") " name")
    (text/= (ascii/trim " \t\u00a0a  b\n") "\u00a0a  b")))

(test "ASCII protocol comparison preserves Unicode distinctions"
  (and (ascii/equal-ignore-case "Host" "hOST")
    (! (ascii/equal-ignore-case "É" "é"))
    (text/= (ascii/lowercase "Résumé") "résumé")
    (text/= (ascii/uppercase "façade") "FAçADE")))
```

Import `std/text` to format a signed integer.
For example, `(text/of-i32 -42)` returns `"-42"`.
Use `text/parse-i32` or `text/parse-i64` to read signed decimal text into an option of that width.
Both accept an optional minus followed by ASCII digits.
Use `text/parse-u64` for digits without a sign through 18446744073709551615.
It returns the corresponding bit pattern as an `i64/T`, so use unsigned comparisons when the high bit can be set.
For example, `"-0042"` yields `Some -42`, while `"+42"` and `"2147483648"` yield `None`.
`text/of-i64` formats the full signed i64 range using the same spelling.
For example, `(text/of-i64 (i64/literal "9007199254740993"))` returns `"9007199254740993"`.
[Implementation](../../../../std/text.dx)

Use [`text/of-f32` and `text/of-f64`](numerics.md#floating-point-values) for shortest round-trip decimal output.
Both widths implement `text/Display`.
Read finite values with `f32/of-text` or `f64/of-text` from the corresponding namespace.

### Derived display

Import `std/text` in the declaring module and add `:derive [text/Display]`.
An alias such as `(import std/text :as t)` changes the spelling to `:derive [t/Display]`.

```dx
(import std/text)

(struct Point [(x i32/T) (y i32/T)] :derive [text/Display])
(enum Event (Stop) (Move Point) :derive [text/Display])

(test "a derived display renders nested values"
  (text/= (text/of (variant Event Move (new Point 40 2)))
    "(Move (Point {x 40 y 2}))"))
```

Records use the source name even for private types.
A case with no payload displays as its name alone, such as `Stop`.
Each field or payload uses its own formatter once in declaration order.
The compiler infers the bounds those formatters need.
Unused type parameters need no display implementation.

Deriving display exposes every field, including on opaque types.
Write a custom implementation to redact values or handle cycles.
Text appears verbatim, so use a dedicated encoder for data that must round-trip.

### Packed bytes

Use `byte-array/literal` to allocate a fresh byte buffer from any number of i32 expressions.
Each expression runs once, left to right.

```dx
(test "byte literals keep the low eight bits"
  (let buffer (byte-array/literal 511 256 -128)
    (and (= (byte-array/get buffer 0) 255)
      (= (byte-array/get-signed buffer 0) -1)
      (= (byte-array/get buffer 1) 0)
      (= (byte-array/get-signed buffer 2) -128)
      (= (byte-array/length (byte-array/literal)) 0))))
```

`byte-array/T` is a mutable WasmGC array with one i8 storage element per byte.
`(byte-array/repeat value length)` initializes all elements.
`(byte-array/set data index value)` and `(byte-array/fill data start value count)` store the low eight bits of the i32 value.
`byte-array/get` returns an i32 from 0 to 255 and `byte-array/get-signed` returns an i32 from −128 to 127.
`byte-array/length` counts bytes.
`(byte-array/copy dest to src from count)` permits overlapping ranges.
Invalid primitive accesses trap.
Ordinary `(array/T i32/T)` and `byte-array/T` have separate source and heap types.

Import `std/equal` to compare two mutable byte arrays by their current contents.
`(equal/same left right)` checks the lengths and stops at the first different byte.
Use `(ref/same left right)` to check whether two names refer to the same buffer.

```lisp
(import std/byte-array)
(let data (byte-array/create 2)
  (do (byte-array/set data 0 255)
    (option/value-or (byte-array/maybe-get data 0) 0)))
```

`(byte-array/of-array items)` copies the low eight bits of each i32 into a fresh buffer.
Later mutations of either input or output are independent.
For checked input, the [UTF-8 decoder](../../../../app/utf8-decode.dx) uses `cli/rest-integers` to reject values outside 0 through 255 before packing.

`byte-array/create` zero-fills the buffer.
`byte-array/maybe-get` returns `None` for an invalid index.
`(byte-array/slice data start end)` copies the half-open range and returns `None` for an invalid range.
`byte-array/clone` copies the whole buffer.
[dX library](../../../../std/byte-array.dx)

Use the `-le` suffix for little-endian fields or `-be` for big-endian fields in network byte order.
All the following field operations support both suffixes with the same types and bounds checks.

For a GC-backed `byte-array/T` buffer, import `std/byte-array` and call `byte-array/read-u16-le`, `byte-array/read-i16-le`, or `byte-array/read-i32-le` with the buffer and a byte offset.
Each returns `(option/T i32/T)`.
Offsets can be unaligned.
A negative offset or an incomplete field returns `None`.
After checking a complete block, use `byte-array/get-i32-le` or `byte-array/get-i32-be` to read a signed 32-bit word without allocating an option.
These getters accept unaligned offsets and trap if any of the four bytes is out of bounds.
Write a field with `(byte-array/write-i16-le data offset value)` or `(byte-array/write-i32-le data offset value)`.
Both take an i32 value and return a bool.
The 16-bit write stores the low 16 bits, which either 16-bit reader can interpret.
For an eight-byte field, `byte-array/read-i64-le` returns `(option/T i64/T)` and `byte-array/write-i64-le` accepts an i64.
Both preserve all 64 bits.
A write returns `true` when the whole field fits.
On an invalid range it returns `false` and leaves every byte untouched.

### Hexadecimal bytes

Use `hex/encode` for two lowercase digits per byte or pass `:uppercase true`.
The decoder accepts either case and rejects separators, prefixes and whitespace.
`hex/maybe-digit` recognizes one ASCII hexadecimal digit by UTF-16 code unit.

```dx
(import std/hex)
(import std/text)

(test "hex preserves leading zero bytes"
  (match (hex/decode "000faC")
    ((Ok data) (text/= (hex/encode data :uppercase true) "000FAC"))
    (_ false)))
```

For streams, create a `hex/decoder` and pass it to `hex/decode-chunk` with each piece of text.
The decoder keeps an unmatched high digit and emits complete bytes.
On error the `prefix` field contains the complete bytes from that chunk.
The `error` field identifies the first invalid character by zero-based UTF-16 offset across chunks.
Call `hex/finish-decode` to detect an odd digit count at EOF.
It resets the decoder on success.
A failed decoder retains the error and subsequent chunks yield an empty prefix.

### Checksums and compressed data

Call `crc32/checksum` or `adler32/checksum` for a byte array.
For chunks, pass the previous result to `update`, starting with 0 for IEEE CRC-32 and 1 for Adler-32.
The result holds the unsigned checksum bits in an `i32/T`.
Both modules expose `update-range previous data start end` for a half-open slice and return `None` for invalid bounds.
Use `byte-array/concat chunks :limit n` to join buffers after checking their total length.

```dx
(import std/byte-array)
(import std/crc32)
(import std/deflate)

(test "an empty final block fits a zero-byte budget"
  (match (deflate/decode (byte-array/literal 3 0) 0)
    ((Ok data) (= (crc32/checksum data) 0))
    (_ false)))
```

Use `deflate/encode`, `gzip/encode` or `zlib/encode` with a byte array and a maximum encoded length.
The limit includes headers and checksums.
A negative limit yields `InvalidLimit` and insufficient space yields `OutputLimit`.
The writer chooses between fixed Huffman coding and stored blocks, preferring stored blocks on a tie.
Gzip emits a single member with no filename and a zero timestamp.

```dx
(import std/gzip)

(test "a minimal gzip member fits in twenty bytes"
  (match (gzip/encode (byte-array/literal) 20)
    ((Ok member) (= (byte-array/length member) 20))
    (_ false)))
```

Call `deflate/decode`, `zlib/decode` or `gzip/decode` with compressed bytes and a nonnegative output byte limit.
Each returns a result containing all decoded bytes or a format-specific error.
The limit applies to the combined output of all gzip members.
It bounds the result size, and temporary buffers can require additional memory.
All three reject trailing bytes including padding.

For an embedded raw stream use `deflate/decode-prefix data start end limit`.
Its result contains `data` and the absolute byte offset `next` where the enclosing format resumes.
Use `deflate/decode-range` with the same arguments to require exact consumption.
Both accept `:window` from 1 through 32768 to bound back-reference distances.
The decoder rejects dynamic alphabets declaring reserved distance symbols 30 or 31.
The zlib reader enforces the advertised window and reports `DictionaryRequired` with the dictionary identifier when a preset dictionary is requested.

### ZIP archives

Use `std/zip` for a collection of named byte arrays in memory.
Pass an array of `zip/Entry` values and the maximum archive size to `zip/encode`.
The budget includes both headers for each entry, both copies of its UTF-8 name and the end record.
Output is deterministic in input order with fixed permissions and a timestamp of 1980-01-01 at midnight.
The writer uses raw DEFLATE only when smaller than the source.
Pass `:compress false` to store all bytes directly.

```dx
(import std/zip)

(test "a ZIP keeps the name and bytes of a local document"
  (let files (array/literal _ (new zip/Entry "note/hello.txt" (byte-array/literal 100 88)))
    (match (zip/encode files 256)
      ((Ok archive)
        (match (zip/decode archive 2 :max-entries 1)
          ((Ok (:array {name "note/hello.txt" data (:bytes 100 88)})) true)
          (_ false)))
      (_ false))))
```

Pass the maximum total uncompressed size to `zip/decode`.
The optional `:max-entries` defaults to 4,096 and counts empty directories.
The reader checks the directory, local headers and declared sizes before expanding entries.
It verifies the actual bytes against each length and CRC-32 and returns all entries in central directory order.
The byte limits cover output and separate work buffers require additional memory.
Bound the size of the input separately when reading files or streams.

The supported [ZIP format](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) uses a single disk, classic offsets and at most 65,534 entries.
The reader handles stored and DEFLATE data, optional signed or unsigned data descriptors, comments and ordinary extra fields.
Metadata is discarded when reading.
ZIP64, encryption, split archives, executable prefixes and Unix symlink records are unsupported.

Use unique relative paths separated by `/`.
A trailing slash denotes an empty directory entry.
The reader accepts ASCII names and names marked as UTF-8.
The library rejects empty segments, `.`, `..`, backslashes, colons and ASCII control characters.
Names are compared exactly, without case folding or Unicode normalization.
The library performs no filesystem operations.
When mapping names to local files, apply the destination's rules for collisions and links separately.

### SHA-256

`sha256/digest` takes a byte array and returns a new 32-byte digest.
`sha256/hex` hashes the same input and returns 64 lowercase hexadecimal digits.
Both leave the input unchanged.
Encode text explicitly so the digest covers the intended bytes.

```dx
(import std/sha256)
(import std/text)
(import std/utf8)

(test "hash UTF-8 bytes"
  (match (utf8/encode "abc")
    ((Ok bytes)
      (text/= (sha256/hex bytes) "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"))
    (_ false)))
```

### Base64

`base64/maybe-digit` takes one UTF-16 code unit and returns its value from 0 through 63 in `Some`, or `None` for padding or any other character outside the alphabet.

`base64/encode` converts `byte-array/T` to text using the standard alphabet with `+` and `/`.
It pads the final group with `=` as needed and adds no line breaks.
`base64/decode` returns `(result/T byte-array/T base64/Error)`.
It requires canonical padding and rejects whitespace, the URL-safe alphabet and nonzero unused bits.

```dx
(import std/base64)

(test "binary data survives Base64"
  (let encoded (base64/encode (byte-array/literal 0 255))
    (and (text/= encoded "AP8=")
      (match (base64/decode encoded)
        ((Ok data) (and (= (byte-array/get data 0) 0) (= (byte-array/get data 1) 255)))
        ((Err _) false)))))
```

Errors carry a zero-based `i64/T` offset in UTF-16 code units from the start of the input.
`InvalidCharacter` points to an unknown digit.
`InvalidPadding` points to a misplaced `=`, a missing second `=` replaced by another character, or the first character after padding.
`UnexpectedEnd` gives the input length when another character was required.
`NonzeroBits` points to the digit containing bits that padding would discard.

To encode a stream, create a `base64/encoder`, concatenate the text returned by each `base64/encode-chunk` call and append `base64/finish-encode`.
The encoder copies up to two pending bytes so callers can reuse the input buffer.
Finishing pads the final group and resets the encoder.

```dx
(import std/base64)

(test "Base64 padding waits for the final chunk"
  (let state (base64/encoder)
    (and (text/= (base64/encode-chunk state (byte-array/literal 102)) "")
      (text/= (base64/encode-chunk state (byte-array/literal 111 111 98)) "Zm9v")
      (text/= (base64/finish-encode state) "Yg=="))))
```

For incremental decoding, pass each piece of text to `base64/decode-chunk` with the same `base64/decoder`.
The decoder holds at most one incomplete group, even when the two padding characters arrive separately.
Empty chunks are allowed.
Call `base64/finish-decode` at end of input to check for an incomplete group.
Success resets the state and offset for another stream.

Each successful chunk returns the bytes from complete groups.
On failure, `base64/ChunkError` contains the `error` and a `prefix` of complete groups from that call.
Earlier chunks are never repeated.
Further calls return the original error with an empty prefix.
Create a new decoder after a failure.

```dx
(import std/base64)

(test "two padding characters can arrive separately"
  (let d (base64/decoder)
    (and
      (match (base64/decode-chunk d "Zg=")
        ((Ok data) (= (byte-array/length data) 0))
        (_ false))
      (match (base64/decode-chunk d "=")
        ((Ok data) (= (byte-array/get data 0) 102))
        (_ false))
      (match (base64/finish-decode d) ((Ok _) true) (_ false)))))
```

See the [stdin command](../../../../app/base64.dx).
Run `tests/run-wasm.sh base64` to compare against an independent implementation and `tests/commands.sh formats` for the script and compiled command.

### Wasm source map segments

Import [std/source-map](../../../../std/source-map.dx) to build the `mappings` field of a Wasm source map.
Start with `source-map/create`.
Pass absolute positions to `try-map` in nondecreasing order of byte offset from the start of the module.
The other three numbers are the index in the map’s `sources` array, the line and the UTF-16 column.
All start at zero.

```dx
(import std/source-map :as sm)
(import std/result)

(test "map bytes 16 through 19 to the start of the second line"
  (let m (sm/create)
    (and
      (result/is-ok (sm/try-map m 16 0 1 0))
      (result/is-ok (sm/try-unmap m 20))
      (text/= (sm/mappings m) "gBACA,I"))))
```

`try-unmap` begins a gap.
The next mapped segment still encodes its original position relative to the preceding mapped segment.
Both operations return `(result/T unit/T sm/Error)`.
A negative or decreasing byte offset gives `InvalidOffset` with the previous and requested offsets.
Negative source coordinates give `InvalidLocation` with the requested source index, line and column.
Both failures leave the encoder unchanged.

`mappings` returns a text snapshot.
The [build tool](../../../../tools/source-map.dx) uses this encoder for [source maps](commands.md#source-maps).
The host supplies the source paths and writes the JSON sidecar.

Use `sm/try-decode` to build a reusable `sm/Index` from the mappings string.
`sm/maybe-lookup` uses binary search and returns the last segment at or before the requested byte.
An unmapped segment ends the previous mapping.
Before the first segment, in a gap or on an empty map the result is `None`.

```dx
(import std/source-map :as sm)

(test "look up a byte in a mapped range and the first byte after it"
  (match (sm/try-decode "gBACA,I")
    ((Ok index)
      (and
        (match (sm/maybe-lookup index 19)
          ((Some {source 0 line 1 column 0}) true)
          (_ false))
        (match (sm/maybe-lookup index 20) ((None) true) (_ false))))
    ((Err _) false)))
```

The decoder accepts the single generated line and one-field or four-field segments that dX emits.
Coordinates range from 0 through 2147483647.
`sm/DecodeError` gives the zero-based UTF-16 offset in the mappings string for a bad digit, incomplete or redundant encoding, overflow, decreasing byte offset or extra field.
Resolve the source index against the sidecar’s `sources` array.
See [the lookup command](commands.md#looking-up-a-backtrace).

### LEB128

Import [std/leb128](../../../../std/leb128.dx).
Each reader takes `data at limit` and returns a result with either a record containing `value` and the next offset `end`, or a `leb128/Error`.
Unsigned values use all bits of the carrier, so `-1` represents the largest unsigned value.
Signed reads extend the sign to 64 bits.

| Reader | Success record | Value | Maximum bytes | Allowed final byte at maximum length |
| --- | --- | --- | --- | --- |
| `read-u32` | `leb128/U32` | `i32/T` | 5 | 0–15 |
| `read-u64` | `leb128/Word64` | `i64/T` | 10 | 0–1 |
| `read-s32` | `leb128/Word64` | `i64/T` | 5 | 0–7 or 120–127 |
| `read-s33` | `leb128/Word64` | `i64/T` | 5 | 0–15 or 112–127 |
| `read-s64` | `leb128/Word64` | `i64/T` | 10 | 0 or 127 |

Reads accept padding within the width.
A continuation bit in the last permitted byte yields `TooLong`.
An invalid terminating byte yields `Overflow`.
Both carry the offending byte's absolute offset.

For each of `u32`, `u64` and `s64`, use the corresponding suffix in these calls.

| Call | Result |
| --- | --- |
| `(leb128/size-u32 value)` | Shortest encoded length. |
| `(leb128/encode-u32 value)` | Fresh `byte-array/T` containing that encoding. |
| `(leb128/write-u32 data at limit value)` | `(result/T i32/T leb128/Error)` containing the next byte offset. A failed write leaves the buffer unchanged. |

Use the signed 64-bit writer for sign-extended s32 and s33 values.
Check the narrower range before writing.
Offsets are absolute and `limit` is exclusive.
Supply `0 <= at <= limit <= (byte-array/length data)`.
A bad range returns `InvalidRange at limit`.
Missing input or output space returns `UnexpectedEnd limit`.

```dx
(import std/leb128)

(test "three-byte integer"
  (let data (leb128/encode-u32 624485)
    (match (leb128/read-u32 data 0 (byte-array/length data))
      ((Ok n) (and (= (get n value) 624485) (= (get n end) 3)))
      (_ false))))
```

See the [consecutive fields example](../../../../tests/leb128.test.dx) and [independent byte vectors](../../../../tests/leb128.mjs).

### UTF-8

Import `std/utf8` to convert between UTF-16 text and packed `byte-array/T`.
`(utf8/encoded-length value)` returns `(result/T i64/T i32/T)` without allocating an output buffer.
The byte count can exceed the signed i32 length of a single packed array.
`(utf8/encode value)` returns `(result/T byte-array/T i32/T)` and traps if the byte count exceeds the signed i32 range.
`(utf8/decode data)` returns `(result/T text/T i32/T)`.
`(utf8/scalar-count data)` validates the same bytes and returns `(result/T i32/T i32/T)` without building text.
For example, the UTF-8 encoding of `"a🙂"` contains five bytes and two Unicode scalars.

```dx
(import std/utf8)

(test "UTF-8 byte counts include the full supplementary scalar"
  (match (utf8/encoded-length "a🙂")
    ((Ok bytes) (i64/= bytes (i64/from-i32 5)))
    (_ false)))
```

Encoding and measuring text report the zero-based UTF-16 offset of the first unpaired surrogate.
dX text constructors already enforce surrogate pairing, but a Wasm host can supply malformed text.
Strict decoding and counting scalars report the zero-based byte offset of the first malformed sequence, including a truncated final sequence.
Use `utf8/decode-lossy` when replacement characters are acceptable.
It replaces each maximal subpart of a malformed sequence with one U+FFFD and resumes at the next byte.
Both decoders preserve a leading U+FEFF and embedded NULs.

```dx
(import std/text)
(import std/utf8)

(test "lossy decoding keeps the character after a truncated prefix"
  (text/= (utf8/decode-lossy (byte-array/literal 226 130 65)) "�A"))
```

```lisp
(import std/utf8)
(match (utf8/encode "🙂")
  ((Ok data) (byte-array/length data))
  ((Err at) at))
```

This expression returns 4.
Both directions validate and size the result before allocating its storage.
[dX implementation](../../../../std/utf8.dx)

### Streaming UTF-8

Use `(utf8/try-chunks source)` to decode an `(iter/T (result/T byte-array/T E))`.
Empty buffers may appear anywhere, even inside a scalar.
Only iterator exhaustion signals EOF.
For a synchronous reader, `(utf8/read-chunks read)` takes a callback of type `(-> (result/T byte-array/T E))`.
Here an empty successful read signals EOF.
The caller owns and closes the input.

Both return `(iter/T (result/T text/T (utf8/ReadError E)))`.
Construction is lazy.
A pull reads until it has nonempty text, an error or EOF.
A malformed sequence yields any valid prefix first, then one `InvalidUtf8` with the absolute i64 byte offset of the first invalid sequence.
A truncated final scalar reports its starting offset.
A source failure yields `Io` with the original error, even during a split scalar.
After an error or EOF, further pulls return `None` without reading.
See the [stream tests](../../../../tests/utf8-stream.test.dx).

## Option and result

Use `option/value-or` and `result/value-or` for a default you already have.
Both arguments are evaluated on every call.
Use `value-or-else` when computing the default takes work or has effects.
The option callback takes no arguments.
The result callback receives the error and returns a plain success value.
Use `result/or-else` when recovery can itself fail.

```dx
(import std/option)
(import std/result)

(fn port [(configured (option/T (result/T i32/T bool/T)))] i32/T
  (result/value-or-else
    (option/value-or-else configured (lambda [] (variant _ Ok 8080)))
    (lambda [retry] (if retry 8000 0))))

(test "missing and invalid settings use different defaults"
  (and
    (= (port (variant _ None)) 8080)
    (= (port (variant _ Some (variant _ Err true))) 8000)
    (= (port (variant _ Some (variant _ Ok 9000))) 9000)))
```

Only the callback body is lazy.
Put the work inside the lambda.
In `(option/value-or-else input (make-fallback))`, the call to `make-fallback` always runs after evaluating `input`.
The returned function runs once for `None` and never for `Some`.

Use `option/or-else` when the next lookup can also miss.
Its fallback has type `(-> (option/T Item))`.
A present value keeps the original option, including when the payload is false, zero or itself absent.
A miss calls the fallback once and returns its option.
Use `option/value-or` at the end to choose a plain default.

```dx
(import std/map)
(import std/option)

(fn port [(override (option/T i32/T)) (settings (map/T text/T i32/T))] i32/T
  (option/value-or
    (option/or-else override (lambda [] (map/get settings "port")))
    8080))

(test "an explicit port takes priority over the configuration"
  (let settings ((map/create text/T i32/T))
    (and
      (= (port (variant _ None) settings) 8080)
      (do (map/put settings "port" 9000)
        (= (port (variant _ None) settings) 9000))
      (= (port (variant _ Some 0) settings) 0))))
```

Use `option/map` for a callback returning a plain value and `option/and-then` for one returning an option.
Both propagate `None` without calling the callback.

Use `result/map` to change the success type and preserve the error payload.
The callback can infer its parameter from the input result, as in `(result/map value (lambda [x] (> x 0)))`.

Import `std/result` for `(result/T T E)`.
Construct an `Ok T` or an `Err E` with `variant`.
Use `result/is-ok` to test for success when you do not need the payload.
`result/value-or` returns the success payload or the supplied fallback.
`option/of-result` converts success to `Some` and an error to `None`.
Import `std/option` to call `option/of-result`.
In the other direction, `(result/of-option value error)` returns `Ok` for `Some` and `Err error` for `None`.
Both arguments are evaluated on every call.
For a lazy error and early return, use [`(try/option value :error expression)`](types.md#returning-an-error-for-a-missing-option).

Use `(array/try-init length make)` to build an array from a fallible function of the zero-based index.
Like `array/init`, it traps on a negative length.
It visits each index once in ascending order and stops at the first error.

Use `(array/try-map items transform)` when each transformation can return an error.
It calls `transform` once per visited element, from left to right, and returns the first `Err` immediately.
If all calls succeed, the result is `Ok` with a fresh array of their values in order.
Empty input succeeds without invoking the callback.
For example, `(array/try-map paths (lambda [path] (cli/read-file-text path)))` stops opening files as soon as a read or UTF-8 decode fails.

Use `(result/collect items)` to convert an `(array/T (result/T Item E))` to a `(result/T (array/T Item) E)`.
Success preserves input order and includes duplicates.
An empty input succeeds with an empty array.
The first error in index order is returned.
For example, `(result/collect (array/map args parse))` collects the results of parsing command-line arguments.
The map evaluates every argument before collection starts.

Use `(result/map-error value transform)` to convert a `(result/T T E)` into a `(result/T T F)`.
The callback has type `(-> E F)` and runs only on `Err`.
Use `(result/and-then value next)` to continue on `Ok` with a callback of type `(-> T (result/T U E))`.
It returns the callback’s result directly and forwards an existing error.
Use `(result/or-else value recover)` for a handler of type `(-> E (result/T T F))`.
An `Ok` keeps its payload in a fresh result, even if the error type stays the same.
An `Err` calls the handler once and returns its result, including any error raised by the handler.
All three functions infer their type parameters from the value and callback.

A handler can recover a value or report a different kind of error.
Here the caller receives a text error even though the input carries a numeric code.

```dx
(import std/result)

(fn recover [(value (result/T i32/T i32/T)) (limit i32/T)] (result/T i32/T text/T)
  (result/or-else value
    (lambda [code]
      (if (> code limit) (variant _ Err "over limit") (variant _ Ok code)))))

(test "recovery translates failures and preserves successes"
  (and
    (= (result/value-or (recover (variant _ Ok 42) 3) 0) 42)
    (= (result/value-or (recover (variant _ Err 2) 3) 0) 2)
    (match (recover (variant _ Err 4) 3)
      ((Err msg) (text/= msg "over limit"))
      (_ false))))
```

Use `(raise error)` to exit the nearest function or lambda with an `Err`.
The declared return type supplies the success and error types.
For example, `(fn fail [] (result/T i32/T text/T) (raise "missing"))` returns an error that a caller can match.

Use `(try/result value)` inside a function or lambda returning the standard `result/T`.
It evaluates the operand once and unwraps `Ok`.
On `Err`, the nearest function or lambda returns immediately with the same error payload.
Its error type must match exactly.
To translate the error, use [`(try/result value :map-error mapper)`](types.md#translating-errors-during-propagation).
The success types can differ, as in this function that decodes bytes and returns a length.

```lisp
(import std/utf8)
(fn decoded-length [(data byte-array/T)] (result/T i32/T i32/T)
  (let text-value (try/result (utf8/decode data))
    (variant (result/T i32/T i32/T) Ok (text/code-unit-length text-value))))
```

The compiler lowers propagation to an ordinary Wasm return on the error branch.
[Propagation](../../../../compiler/propagation.dx)

## POSIX paths

Import `std/path` for pure operations on text.
Only `/` separates components.
Backslashes and Unicode names are ordinary component text.
Normalization, resolution and relative path calculations interpret `.` and `..` without reading the filesystem or following symbolic links.

| Operation | Result |
| --- | --- |
| `(path/normalize path)` | Remove repeated separators, trailing separators and `.`. Each `..` cancels the previous ordinary component. Keep excess `..` in relative paths and stop at root in absolute paths. Empty results become `"."` or `"/"` respectively. |
| `(path/resolve base child)` | Join the child to the base directory and normalize the result. An absolute child replaces the base. Two relative operands produce a relative path. |
| `(path/maybe-relative base target)` | Return `Some` of the relative path from the base directory to the target or `None` if the relationship is unknown. |
| `(path/relative-from base)` | Prepare the base once and return a function that takes a target and returns the same option as `maybe-relative`. |
| `(path/join base child)` | An absolute child replaces the base. An empty operand returns the other operand. Otherwise, append the child with a slash if the base needs one. |
| `(path/parent path)` | Skip trailing separators and remove the last component and its preceding separators. A single relative component or empty path yields `"."`. A root or immediate child of root yields `"/"`. |
| `(path/file-name path)` | Return `Some` of the final component after skipping trailing separators. An empty path or a string of slashes yields `None`. |
| `(path/extension path)` | Return the suffix after the final dot of the last component, excluding the dot. A leading dot alone or an empty suffix yields `None`. |

For example, `archive.tar.gz` has extension `gz`, `.env` has no extension and `.env.local` has extension `local`.
The operation preserves case and ignores dots in parent directories.

For example, `(path/parent "src//lib/λ.dx/")` yields `"src//lib"` and `(path/join "src" "../lib")` yields `"src/../lib"`.

```dx
(import std/path)
(import std/text)

(test "a source path resolves relative to its manifest directory"
  (and
    (text/= (path/resolve "project/lib" "../src/./main.dx") "project/src/main.dx")
    (text/= (path/resolve "project/lib" "/shared/main.dx") "/shared/main.dx")))
```

Relative paths compare normalized components and use `.` when the paths are equal.
Both inputs must be absolute or both must be relative.
A relative base with more unresolved parents than the target would require a directory name the caller has not supplied.
For example, going from `../src` to `lib` requires knowing the current directory’s name.

```dx
(import std/path)
(import std/text)

(test "a prepared base can resolve siblings but cannot name an unknown parent directory"
  (let from (path/relative-from "../src")
    (and
      (match (from "../test/main.dx") ((Some name) (text/= name "../test/main.dx")) (_ false))
      (match (from "lib") ((None) true) (_ false))
      (match (path/maybe-relative "/src" "/src/./") ((Some name) (text/= name ".")) (_ false)))))
```

### Path patterns

Compile once with `(glob/try-compile pattern)` and reuse the resulting `glob/T` with `(glob/matches compiled path)`.
Matching is case-sensitive and covers the entire slash-separated path.
The matcher preserves empty components and treats leading dots like any other character.
Keep normalization, directory traversal and hidden-file rules in the caller.

| Pattern | Meaning |
|---|---|
| `?` | One Unicode scalar other than slash |
| `*` | Zero or more scalars within one component |
| `**` as a complete component | Zero or more whole components |
| `\?`, `\*` and `\\` | Literal question mark, star and backslash |

Other characters are literal.
An unsupported or trailing backslash gives `(Err (InvalidEscape offset))` at the zero-based UTF-16 position of the backslash.

```dx
(import std/glob)

(test "recursive patterns match direct and nested files"
  (match (glob/try-compile "src/**/?.dx")
    ((Ok pattern)
      (and
        (glob/matches pattern "src/a.dx")
        (glob/matches pattern "src/lib/🙂.dx")
        (! (glob/matches pattern "src/lib/ab.dx"))))
    (_ false)))
```

## CSV

Import `std/csv`.
A `csv/Row` is an alias for `(array/T text/T)`.
Use `(csv/write-row fields)` to produce text without a record terminator.
The writer quotes fields containing comma, double quote, CR or LF and doubles each embedded quote.
A zero-field row produces empty text.
A single empty field produces two quote characters.
Append LF or CRLF to delimit each record, including a zero-field row.
See [csv-row.dx](../../../../app/csv-row.dx).

`(csv/rows chunks)` consumes an `(iter/T text/T)` and returns an `(iter/T (result/T csv/Row i64/T))`.
Each input chunk must be valid Unicode text.
For a complete document use `(csv/rows (iter/of-array (array/literal text/T document)))`.

Use `(csv/try-rows (cli/stdin-chunks))` to stream CSV from stdin.
Given a cursor of `(result/T text/T E)`, `csv/try-rows` yields `(result/T csv/Row (csv/ReadError E))`.
Match `(Syntax position at)` for a zero-based UTF-16 offset from the start of the stream or `(Input position cause)` for the original source failure.
A source error discards the unfinished row and stops the cursor.
A clean EOF completes a final unquoted field.

Both errors carry a `csv/Position` with a one-based `record` and `field`.
`text/format` prints a position as `record 2, field 3` for the third field in the second record.
A header counts as the first record and a blank record advances the record number.
A newline inside a quoted field changes neither number.
An error after a record separator points to field one of the next record.
The [CSV filter](../../../../app/csv-columns.dx) selects zero-based columns but reports these one-based locations alongside the syntax offset or the original zero-based UTF-8 byte offset.

The first pull starts reading.
The cursor retains unused text from the current chunk and accepts empty chunks.
CR, LF and CRLF separate records outside quoted fields, including CRLF split across chunks.
Quoted fields preserve these characters.
A blank record has zero fields.
A trailing comma adds an empty field.
Empty input has no records.
A final nonempty record needs no terminator.

A quote must open at the beginning of a field.
After a closing quote the reader accepts a doubled quote, comma, record terminator or end of input.
The first malformed record yields one `Err` with the zero-based UTF-16 offset across all chunks.
An unterminated quote reports the end offset.
Previously yielded rows remain available and later pulls return `None`.

## XML

Use [std/xml](../../../../std/xml.dx) to read one complete document from decoded text.
`xml/tokenize` returns `(result/T (array/T xml/Token) xml/Error)`.
It checks matching tags, a single root, namespace bindings and uniqueness of attributes by expanded name.
It uses [XML 1.0](https://www.w3.org/TR/xml/) character rules for all `1.x` declarations.
The encoding field is metadata because the caller already supplied text.
DTDs and undeclared entities fail without any file or network access.

```dx
(import std/xml)

(test "XML preserves mixed content and resolves the default namespace"
  (match (xml/tokenize "<p xmlns='urn:note'>a &amp; b<br/>c</p>")
    ((Ok (:array {kind (Start {local "p" uri "urn:note"} _ false)}
      {kind (Text "a & b")} {kind (Start {local "br" uri "urn:note"} _ true)}
      {kind (Text "c")} {kind (End {local "p"})})) true)
    (_ false)))
```

A `Start` carries a name, an ordered array of attributes and a flag for the empty tag syntax.
An empty tag has no separate `End`.
Names expose `written`, `prefix`, `local` and `uri`.
Compare `uri` and `local` to match a name regardless of the chosen prefix.
The [default namespace](https://www.w3.org/TR/xml-names/#defaulting) applies to elements and leaves unprefixed ordinary attributes without a namespace.
Namespace declarations remain in the attribute array.

`Text`, `Cdata`, `Comment`, `Instruction` and `Declaration` retain their places in the document.
The tokenizer skips an initial byte order mark.
Text and attribute values decode the five predefined entities and numeric character references.
Literal CRLF and CR become LF and literal whitespace in attributes becomes spaces.
Use `text/slice` with a token or attribute's `start` and exclusive `end` to recover its exact spelling.
These offsets and the error's `offset` count UTF-16 code units from zero in the original input.

### Selecting XML elements

Use `(xml/select source path)` to read matching elements in document order.
The first `xml/ExpandedName` in the path matches the root and each later step matches a direct child.
Give each step its namespace URI and local name.
Omitting `uri` in a named constructor such as `(new {local "testsuite"})` uses `""` for no namespace.
The prefix in the source can change between elements.
An empty path selects nothing.

For example, read the titles of feed entries while skipping the feed's own title.

```dx
(import std/text)
(import std/xml)

(test "entry titles keep mixed text and ignore the feed title"
  (let/* [
    (uri "http://www.w3.org/2005/Atom")
    (path (array/literal xml/ExpandedName
      (new {:uri local "feed"}) (new {:uri local "entry"}) (new {:uri local "title"})))
    (source (text/format "<feed xmlns='" uri "'><title>Project</title>"
      "<entry><title type='xhtml'><div xmlns='http://www.w3.org/1999/xhtml'>Ready <b>now</b></div></title></entry>"
      "<entry><title>Q&amp;A</title></entry></feed>"))]
    (match (xml/select source path)
      ((Ok (:array {text "Ready now"} {text "Q&A"})) true)
      (_ false))))
```

The result is `(result/T (array/T xml/Element) xml/Error)`.
Each element has a resolved `name`, ordered `attributes` and the original `start` and exclusive `end` offsets covering the entire element.
Its `text` joins decoded text and CDATA from the element and its descendants without adding separators.
Comments and processing instructions contribute no text.
The tokenizer checks the complete document in one pass, so an error after the last match still returns `Err`.

## JSON

Use `(json/quote value)` from `std/json` to encode text as a complete JSON string literal, including the surrounding quotes.
Ordinary Unicode text stays readable.
Quotes, backslashes and U+0000 through U+001F are escaped.
An isolated surrogate from a Wasm host becomes a lowercase four-digit Unicode escape.
[Example script](../../../../app/quote-args.dx)

`(json/read-string source)` returns `(result/T text/T i32/T)`.
Surrounding space, tab, CR and LF are allowed.
The reader decodes escaped punctuation, controls and four-digit Unicode escapes.
It requires decoded surrogates to pair.
Errors identify the zero-based UTF-16 offset.
A truncated escape points to the end of the input and an unmatched high surrogate points to its start.

Use `json/try-read-string-at` to scan one token starting at its opening quote.
It returns the decoded text and the UTF-16 offset immediately after the closing quote.
An error offset is relative to the original input.

```dx
(import std/json)
(import std/text)

(test "a JSON string scanner leaves the separator for its caller"
  (let input "  \"λ\\n🙂\",next"
    (match (json/try-read-string-at input 2)
      ((Ok [value end]) (and (text/= value "λ\n🙂") (= end 9) (= (text/code-unit-at input end) 44)))
      (_ false))))
```

`(json/read-number source)` returns `(result/T text/T i32/T)`.
For example, reading `" -0.0500E+03 "` yields `Ok` with `"-0.0500E+03"`.
Numbers can exceed machine precision and range.
A leading zero followed by another integer digit, a missing fraction or exponent digit, or trailing content yields the offset where the grammar first fails.

`(json/read source)` returns `(result/T json/T i32/T)`.
Match the payload using these variants.

| Variant | Payload |
| --- | --- |
| `Null` | None |
| `Bool` | `bool/T` |
| `String` | Decoded `text/T` |
| `Number` | Original number token as `text/T` |
| `Array` | `(array/T json/T)` in source order |
| `Object` | `(array/T json/Member)` in source order, including duplicate keys |

Use `(json/field value key)` for a single lookup.
It returns `(option/T json/T)` and scans members in source order.
The first matching decoded key wins.
Matching is case-sensitive.
A member with JSON null yields `Some` containing `Null`.
A missing key or a non-object yields `None`.
The [JSON Lines example](../../../../app/json-field.dx) writes matching values one per line and stops at the first malformed input record.

Read a member with `(get member key)` and `(get member value)`.
Keys follow the same escape and surrogate rules as string values.
Trailing commas, missing separators and extra content produce UTF-16 error offsets.

`(json/write value)` returns `(result/T text/T json/WriteError)`.
The output uses compact separators and the same string escaping as `json/quote` for both keys and values.
Every `Number` payload must be a single number token with no surrounding whitespace.
`(InvalidNumber at)` identifies the zero-based UTF-16 offset within that payload.
`(Cycle)` reports a container that refers back to itself through its children.
Reusing the same container in separate branches writes its contents at each occurrence.

### Typed JSON encoding

Use `(json/write value)` for any value implementing `json/Encode`, including an existing `json/T` tree.
Use `(json/of value)` when you need the tree itself, for example to embed a typed value inside another JSON object.
A text argument to `json/write` becomes a quoted JSON string.

```dx
(import std/json)
(import std/text)

(struct (Page Item) [(total i32/T) (items (array/T Item))] :derive [json/Encode])

(test "encode a page of two names"
  (let page (new Page 2 (array/literal text/T "Ada" "Max"))
    (match (json/write page)
      ((Ok output) (text/= output "{\"total\":2,\"items\":[\"Ada\",\"Max\"]}"))
      (_ false))))
```

| dX input | JSON value |
|---|---|
| `text/T`, `bool/T` | String or boolean |
| `uuid/T` | Lowercase hyphenated string |
| `date/T`, `datetime/T` | Calendar date or local date-time string without an offset |
| `timestamp/T` | UTC timestamp string with a `Z` suffix |
| `i32/T`, `i64/T` | Exact decimal number token |
| `f32/T`, `f64/T` | Shortest round-trip decimal token for finite values, including `-0` |
| `unit/T`, `None` | Null |
| `Some item` | The encoded item |
| Arrays, lists and vectors | Array of encoded elements in iteration order |
| `(map/T text/T V)` | Object with keys in ascending text order |
| `json/T` | The original tree |
| Enum with `:derive [json/Encode]` | Constructor name as a string, or an array of the name followed by its fields |
| Record with `:derive [json/Encode]` | Object with one member per field in declaration order |

For NaN or infinity, `json/of` creates a `Number` with the display spelling.
The JSON writer rejects that token with `InvalidNumber`, including inside a record or collection.

Derived records include every field, including defaults and absent optional fields.
A field holding `None` becomes a key with value `null`.
The compiler infers bounds from the field encoders.
In the example `Item` needs `json/Encode`.
A type parameter used only as a marker needs no encoder.

Write an implementation to rename or omit keys, select the representation of an enum, or hide part of a record.
Deriving on an opaque record intentionally exposes its fields in the JSON output.

```dx
(import std/json :as j)
(import std/text)

(struct User [(name text/T) (internal-id i32/T)])

(fn/private encode-user [(u User)] j/T
  (variant j/T Object
    (array/literal j/Member
      (new j/Member "displayName" (j/of (get u name))))))

(impl j/Encode User (encode encode-user))

(test "choose the public representation"
  (match (j/write (new User "Ada" 42))
    ((Ok output) (text/= output "{\"displayName\":\"Ada\"}"))
    (_ false)))
```

Use structural encoding on finite values.
The writer detects cycles in an existing JSON tree.
A cyclic source graph needs a custom encoder that stops traversal, for example by emitting identifiers for repeated references.
The writer validates number tokens even when an encoder supplies them directly.

### Formatting JSON source

Use `json/try-format` to change whitespace while keeping duplicate keys, member order, numeric spellings and string escapes intact.
It validates with `json/read` and returns the same zero-based UTF-16 offset on malformed input.
The formatter uses LF and two spaces per level with no trailing newline.
Indentation stops growing after 64 levels to bound output growth on deep inputs.
Empty arrays and objects stay on one line.

```dx
(import std/json)
(import std/text)

(test "preserve duplicate keys and numeric precision"
  (match (json/try-format "{\"x\":-0,\"x\":1.00e+02}")
    ((Ok output) (text/= output "{\n  \"x\": -0,\n  \"x\": 1.00e+02\n}"))
    (_ false)))
```

The [directory formatter](../../../../app/README.md#format-a-directory-of-json-files) adds one final newline for files.

### Typed JSON decoding

Use `((json/read-as Type) source)` to parse a complete document and decode it into a type implementing `json/Decode`.
When the expected type is known, write `(json/read-as source)`.
The result is `(result/T Type json/ReadError)`.

- `(Syntax offset)` gives the zero-based UTF-16 offset of a syntax error.
  The reader checks the entire document before running the decoder.
- `(Decode cause)` carries the original `json/DecodeError` including nested fields and indices.

Use `text/of` to display either error or match them separately as in [the payments command](../../../../app/json-total.dx).

Use `uuid/T`, `date/T`, `datetime/T` and `timestamp/T` directly in derived records.
Each decoder requires a JSON string and applies the type’s usual parser after JSON escape processing.
A local date-time rejects offsets while a timestamp requires one.
A parser failure becomes `Validation` at the existing field or array path.
Offsets inside parser messages refer to the decoded string.

```dx
(import std/json)
(import std/text)
(import std/timestamp)
(import std/uuid)

(struct Event [(id uuid/T) (at timestamp/T)] :derive [json/Decode json/Encode])

(test "an event normalizes its UUID and UTC instant"
  (let source "{\"id\":\"01234567-89AB-4CDE-8012-3456789ABCDE\",\"at\":\"2024-03-01T00:30:00+01:00\"}"
    (match ((json/read-as Event) source)
      ((Ok event)
        (match (json/write event)
          ((Ok line) (text/= line "{\"id\":\"01234567-89ab-4cde-8012-3456789abcde\",\"at\":\"2024-02-29T23:30:00Z\"}"))
          (_ false)))
      (_ false))))
```

Use `(json/decode-parsed value try-parse)` to give another string-backed type the same behavior.
The parser returns a result whose error implements `text/Display`.
Its displayed message becomes part of the diagnostic, so avoid including sensitive inputs.
Pass `(as (json/Decoder Event) json/decode)` to `json/try-lines` to read typed records as in [latest-event](../../../../app/latest-event.dx).

For a custom decoder use `(json/read-with source decoder)` on one document or `(json/try-lines chunks decoder)` on a stream such as `(cli/stdin-chunks)`.
The iterator accepts LF, CR and CRLF across chunks and reads a final unterminated line.
A blank line is a syntax error.
Iteration stops after yielding the first error.
Match `(Input line cause)` for an upstream failure or `(Decode line cause)` for a decoder error.
Both keep the original cause and count lines from one.
A syntax error yields `(Syntax position)` with a `json/LinePosition`.
Its `line` and Unicode scalar `column` start at one and its `offset` counts UTF-16 units from zero in the original line.
For example, the closing brace in `{"🙂🍋":}` is at column 7 and offset 8.
To display an offset from `json/read` or `json/read-with` on a single line, use `(json/line-position number source offset)`.

`(json/decode-fields keys decoder)` requires an object and applies the decoder to each requested field in order.
It preserves repeated selections, uses the first occurrence of each key and passes explicit nulls to the decoder.
Missing keys fail even with a nullable decoder.
See the [streaming CSV example](../../../../app/json-csv.dx).

```dx
(import std/array)
(import std/iter)
(import std/json)
(import std/result)

(test "a missing key stops the stream at its first bad record"
  (let/* [
    (chunks (iter/of-array (array/literal (result/T text/T i32/T)
      (variant _ Ok "{\"id\":42}\n{}\n{\"id\":43}"))))
    (decode (json/decode-fields (array/literal _ "id") json/decode-i32))]
    (match (array/of-iter (json/try-lines chunks decode))
      ((:array (Ok (:array 42)) (Err (Decode line (MissingField "id"))))
        (i64/= line (i64/literal "2")))
      (_ false))))
```

If you already have a `json/T` tree, call `((json/decode Type) value)` or let the expected result type select the decoder with `(json/decode value)`.
The [static trait method](types.md#static-trait-methods) behind this call is `(method/static json/Decode decode Type value)`.

```dx
(import std/json)
(import std/option)
(import std/text)

(struct (Page A) [(items (array/T A))] :derive [json/Decode json/Encode])
(struct Task [(name text/T) (owner (option/T text/T))] :derive [json/Decode json/Encode])

(test "decode a page of tasks"
  (match ((json/read-as (Page Task)) "{\"items\":[{\"name\":\"test\",\"owner\":null}]}")
    ((Ok page) (text/= (get (array/get (get page items) 0) name) "test"))
    (_ false)))
```

Built-in decoders cover text, booleans, signed i32 and i64 integers, finite f32 and f64 values, unit (JSON null) and raw `json/T` values.
Arrays, lists and vectors require a JSON array and decode items in order.
An option maps null to `None`.
A nested option or an option of unit cannot distinguish multiple representations of null.

A record deriving `json/Decode` requires an object even when it has no fields.
It reads the first occurrence of each key in declaration order, ignores extra keys and stops at the first error.
Every declared key is required, including fields with constructor defaults or `:optional`.
Use an explicit decoder to supply missing values, check invariants or choose a different enum representation.
Packed fields require an explicit decoder to avoid truncating unchecked input.
Deriving on an opaque type lets clients construct it from matching JSON.
Derive only when that is appropriate.

### JSON objects as maps

Use `(map/T text/T V)` for objects whose keys are data.
Each value needs the requested JSON trait.
Writing snapshots the entries and sorts them by their keys in UTF-16 code unit order.
The values need no ordering.
A map with another key type requires an explicit representation.

```dx
(import std/json)
(import std/map)
(import std/text)

(test "a map writes its keys in order"
  (match ((json/read-as (map/T text/T i32/T)) "{\"z\":3,\"a\":1}")
    ((Ok table)
      (match (json/write table)
        ((Ok output) (text/= output "{\"a\":1,\"z\":3}"))
        (_ false)))
    (_ false)))
```

Decoding visits members in source order.
A repeated decoded key fails at that field with `(Validation "duplicate key")`.
Value errors also carry the field name.
Use `json/read` to preserve repeated members and the original order.
See [map codec tests](../../../../tests/json-map.test.dx).

### JSON for enums

An enum can derive either JSON trait or both.
The spelling is case-sensitive and excludes the namespace.
Renaming a constructor changes its wire format.
For a different spelling, write the implementations explicitly.

```dx
(import std/json)
(import std/text)

(enum State (Ready) (InProgress) (Done) :derive [json/Encode json/Decode])

(test "the wire name is the constructor name"
  (match ((json/decode State) (json/of "InProgress"))
    ((Ok state)
      (match (json/of state)
        ((String name) (text/= name "InProgress"))
        (_ false)))
    (_ false)))
```

For a constructor with fields, the first array element is the constructor name.
The remaining elements are the fields in declaration order.
A constructor without fields stays a string even in a mixed enum.
The compiler infers bounds from the payload types, including recursive ones.
Unused type parameters need no codec.

```dx
(import std/json)
(import std/text)

(enum (Update A) (Ready) (Set A bool/T) :derive [json/Encode json/Decode])

(test "an update carries a value and a flag"
  (let source "[\"Set\",42,true]"
    (match ((json/read-as (Update i32/T)) source)
      ((Ok update)
        (match (json/write update)
          ((Ok output) (text/= output source))
          (_ false)))
      (_ false))))
```

An unknown name produces `(UnknownConstructor name)`.
Enums without payloads require a string.
For mixed enums, `json/decode-tag` reads a string or the string at index zero of an array.
After selecting a constructor, `json/check-tag-arity` checks its representation and exact payload count before any field decoder runs.
For example, `"Ready"` is valid and `["Ready"]` is rejected.
A wrong array length produces a `Validation` error.

Use `(json/decode-index value index decoder)` to decode one element.
Missing elements and decoder failures carry `AtIndex` with the original zero-based index.
In the example above the flag is at `$[2]`.
See the [executable codec tests](../../../../tests/json-derive.test.dx) for nested errors and independent encoding and decoding.

### Custom JSON decoders

Parse source with `json/read` first.
A syntax error reports a position in the input.
After parsing, a `(json/Decoder Item)` is an ordinary function from `json/T` to `(result/T Item json/DecodeError)`.
Use `try/result` to combine fields in a record constructor.

```dx
(import std/json)
(import std/result)
(import std/text)

(struct Task [(name text/T) (done bool/T)])

(fn task [(value json/T)] (result/T Task json/DecodeError)
  (let/* [
    (name (try/result (json/decode-field value "name" json/decode-text)))
    (done (try/result (json/decode-field value "done" json/decode-bool)))]
    (variant result/T Ok (new Task name done))))

(impl json/Decode Task (decode task))

(test "locate a malformed task"
  (match (json/read "{\"tasks\":[{\"name\":\"first\",\"done\":true},{\"name\":\"second\",\"done\":1}]}")
    ((Ok root)
      (match ((json/decode-field (array/T Task)) root "tasks" json/decode)
        ((Err (AtField outer (AtIndex 1 (AtField inner (UnexpectedKind (Bool) (Number))))))
          (and (text/= outer "tasks") (text/= inner "done")))
        (_ false)))
    (_ false)))
```

A configuration decoder can supply defaults without hiding invalid settings.

```dx
(import std/default)
(import std/json)

(test "an omitted setting uses its type's default"
  (match (json/read "{}")
    ((Ok config)
      (match (json/decode-field-or-else config "verbose" json/decode-bool default/value)
        ((Ok false) true)
        (_ false)))
    (_ false)))
```

- `decode-text` and `decode-bool` require a JSON string and boolean respectively.
  `UnexpectedKind` carries the expected and actual `json/Kind` in that order.
  Use `json/kind` to inspect a value.
- `decode-f32` and `decode-f64` accept complete JSON number tokens, including fractions and exponents.
  They round directly to the requested width with ties to even and preserve negative zero.
  Overflow or malformed tokens produce `(InvalidFloat width token)` with `Binary32` or `Binary64` and the original spelling, including when callers construct `Number` directly.
  Strings remain strings.
  Records with either width can derive both JSON traits.
- `decode-i32` and `decode-i64` accept decimal integer tokens within the signed range, including `-0`.
  Fractions, exponents, overflow and malformed tokens produce `(InvalidInteger target token)` with the target width (`I32` or `I64`) and original spelling.
  A quoted number is a string and yields `UnexpectedKind`.
- `(json/decode-object value)` returns the original member array, including duplicates, or an unexpected-kind error.
- `(json/decode-field value key decode)` requires an object and selects the first matching decoded key, like `json/field`.
  An absent key returns `MissingField key`.
  A present key passes its value to the decoder and wraps any error in `AtField key error`.
  Other keys are ignored.
- `(json/decode-field-or-else value key decode fallback)` calls `fallback` once if the object lacks the key.
  Pass `default/value` for a type-directed fallback or a zero-argument function for an application setting.
  Explicit null goes through `decode` and a nested missing field keeps its error path.
- `(json/decode-nullable decode)` maps explicit null to `None` and successful non-null values to `Some`.
  A missing field still fails.
- `(json/decode-array decode)` builds a decoder for an array.
  It stops at the first error and wraps it in `AtIndex index error` with a zero-based index.
  Read nested errors from the root toward the failing value.

Use `(variant json/DecodeError Validation reason)` when the JSON representation is valid but the value violates a domain rule.
Decode the underlying type first so kind and integer errors remain distinct.
The reason stays available as text for pattern matching.
Display quotes it as a JSON string and retains the enclosing field and index path.

```dx
(import std/json)
(import std/result)
(import std/text)

(struct Byte [(value i32/T :packed 8)])
(struct Pixel [(red Byte)] :derive [json/Decode])

(fn byte [(value json/T)] (result/T Byte json/DecodeError)
  (let n (try/result (json/decode-i32 value))
    (if (or (< n 0) (> n 255))
      (raise (variant json/DecodeError Validation "expected 0..255"))
      (variant _ Ok (new Byte n)))))

(impl json/Decode Byte (decode byte))

(test "validate before packing a byte"
  (match (json/read "{\"red\":256}")
    ((Ok value)
      (match ((json/decode Pixel) value)
        ((Err error) (text/= (text/of error) "$[\"red\"]: validation failed: \"expected 0..255\""))
        (_ false)))
    (_ false)))
```

`json/DecodeError` implements `text/Display`.
Pass it directly to `text/format`, `text/of` or `cli/eprintln`.
Paths start at `$`.
Each field, including a missing one, uses a JSON-quoted key in brackets.
Array indices use bare numbers.
For example, `$["0"][2]` points to the third item under the key `"0"`.
Integer diagnostics quote the original token so an invalid spelling remains visible.

```dx
(import std/json)
(import std/text)

(test "display a field error"
  (match (json/read "{\"count\":1.0}")
    ((Ok value)
      (match (json/decode-field value "count" json/decode-i32)
        ((Err error)
          (text/= (text/of error) "$[\"count\"]: expected a signed 32-bit integer, got \"1.0\""))
        (_ false)))
    (_ false)))
```

The [JSON Lines totals command](../../../../app/json-total.dx) adds the one-based line number.
Syntax errors show a one-based Unicode scalar column and decoding errors show a path.
The command stops on the first failure and preserves output from earlier lines.

## Typed validation

Use `std/validation` to check application rules on typed inputs from any source.
The [configuration command](../../../../app/check-config.dx) uses [JSON decoding](#typed-json-decoding) for structure and validation for acceptable hosts and ports.

```dx
(import std/validation :as v)

(struct Config [(ports (array/T i32/T))])

(fn ports [] (v/T Config)
  (v/field "ports" (lambda [config] (get config ports))
    (v/each (v/between 1 65535 "invalid port"))))

(test "identify the rejected port"
  (let/* [
    (check (ports))
    (value (new Config (array/literal _ 443 0)))]
    (and
      (! (v/accepts check value))
      (match (v/try-check check value)
        ((Err {issues (:array {path (:array (Field "ports") (Index 1)) reason "invalid port"})}) true)
        (_ false)))))
```

Build a `(v/T A)` with `(v/rule reason predicate)` or `(v/between low high reason)` for inclusive ordered bounds.
`v/field` projects a record field and records its supplied name.
`v/each` stops at the first failing array element.
`v/optional` accepts `None` and checks the payload of `Some`.
Use deterministic callbacks that leave their inputs unchanged.

`v/all` and `v/any` snapshot an array of rules and evaluate in order.
The first failure stops `all` and the first success stops `any`.
An empty `all` accepts every value and an empty `any` fails.
When an alternative succeeds, earlier failures from that choice disappear.

Use `v/collect` for independent requirements and `v/collect-each` for independent array elements.
They require every check to succeed and retain issues in rule and index order.
Like `v/all`, `v/collect` snapshots the supplied rules.
Group dependent checks with `v/all` inside a collection when a later predicate requires a previous one to pass.

```dx
(import std/validation :as v)

(test "report two bad ports and keep the original indices"
  (let check (v/collect-each (v/between 1 65535 "invalid port"))
    (match (v/try-check check (array/literal _ 0 443 70000) :limit 2)
      ((Err {issues (:array {path (:array (Index 0))} {path (:array (Index 2))}) truncated false}) true)
      (_ false))))
```

`v/accepts` returns a boolean.
`v/try-check` returns the original value on success or a `v/Error` on failure.
The error retains up to eight issues across all nested checks by default.
Pass `:limit 2` to keep only the first two.
A nonpositive limit suppresses all issues.
The `truncated` field indicates whether any issues were omitted.
Filling the last slot leaves `truncated` false until another issue is omitted.
A collecting group can stop on its first failure after truncation.
Alternatives still run until one succeeds or all have failed.
Field names are quoted in the displayed path and reasons appear verbatim.
Keep sensitive data out of reasons.

Use `v/root-error` for a single problem with the entire input, such as a file read failure.

Use `(text/= (v/diagnostics rule value) "")` as a [test assertion](commands.md#running-tests).
The helper returns empty text on success and a JSON report on failure.
It accepts the same `:limit` as `v/try-check`.

Pass a `v/Error` to `json/write` for a report with `issues` and `truncated`.
Each issue includes a `reason` and a `path` containing strings for fields and numbers for indices.
`v/of-json-error` converts a `json/DecodeError` to a single issue, retaining missing field names and omitting rejected tokens.
Custom reasons remain visible.

The configuration command accepts `--json` to write an empty report to stdout on success or an error report to stderr with exit status 1 on failure.
Input and syntax failures use an empty path.
Decoding stops on the first structural error before independent checks begin.

## Structured diagnostics

Use `std/diagnostic` to process a lazy stream of `Success` and `Failed` outcomes independently of the output destination.
A failure carries a path and a [validation error](#typed-validation).
Pass a callback to `diagnostic/process` to collect or render its events.
Each failure is emitted before progress for that operation.
The returned `Counts` contains `processed` and `failed` totals.
Use `diagnostic/advance` to update a count snapshot manually.

```dx
(import std/diagnostic :as d)
(import std/iter)
(import std/validation :as v)
(import std/vector)

(test "two operations produce one failure and a final count"
  (let/* [
    (input (array/literal d/Outcome
      (variant _ Success)
      (variant _ Failed "a.json" (v/root-error "invalid JSON"))))
    (out ((vector/create d/T)))
    (counts (d/process "scan" (iter/of-array input)
      (lambda [event] (vector/push out event)) :every 10))]
    (and
      (= (get counts processed) 2)
      (= (get counts failed) 1)
      (= (vector/length out) 2))))
```

Progress is disabled by default.
A positive `:every` emits a progress event at each multiple and one final count unless the last multiple already reported it.
An empty phase emits a zero count when progress is enabled.
Use `:stop true` for operations such as file replacement that must leave the next item unread after a failure.

Use `text/of` for terminal output or `json/write` for lossless structured events.
The [directory commands](../../../../app/README.md#directory-diagnostics-and-progress) send both formats to stderr.

## JSON-RPC

Request, response, ID, parameter and error types implement [typed JSON encoding](#typed-json-encoding).
Their encoders preserve the protocol distinction between an omitted field and explicit null.
For example, `json/of` can encode an array of requests for a batch.

Import `std/jsonrpc` as `rpc` for the [JSON-RPC 2.0](https://www.jsonrpc.org/specification) client and server library.
The [implementation](../../../../std/jsonrpc.dx) has no host dependencies.
Give `rpc/handle` one complete message as text and a handler.
The [echo command](../../../../app/jsonrpc.dx) handles the transport separately using one message per line.
The [TCP service](../../../../app/serve.dx) and [HTTP router](../../../../app/shared/http-route.dx) use the same [handler](../../../../app/shared/rpc.dx).

Send one UTF-8 document or batch to `POST /rpc` with `Content-Type: application/json`.
The [shared check](../../../../app/shared/json-http.dx) accepts a UTF-8 charset parameter and ignores other well-formed parameters.
Missing or unsupported media types and unsupported charsets produce 415.
Repeated or malformed Content-Type fields produce 400.
The HTTP example returns 200 with JSON for protocol results and errors, including malformed JSON.
Notifications and notification-only batches produce 204 without a body.
Invalid UTF-8 produces 400 and other methods produce 405 with `Allow: POST`.

```lisp
(import std/json)
(import std/jsonrpc :as rpc)
(import std/option)
(import std/result)

(fn describe [(request rpc/Request)] (result/T json/T rpc/Error)
  (variant result/T Ok (variant json/T String (get request method))))

(fn respond [(message text/T)] (result/T (option/T text/T) json/WriteError)
  (rpc/handle message describe))
```

`rpc/Handler` accepts one `rpc/Request` and returns `(result/T json/T rpc/Error)`.
An `rpc/Error` has an i32 code, text message and optional JSON data.
Keep the `rpc.` method prefix for protocol extensions.
The reader preserves method spelling and the handler decides which methods are available.

A valid notification reaches the handler but produces no response, even on a handler error.
For batches, the handler runs in input order.
Replies omit notifications.
A batch with no replies yields `Ok None`.
An empty batch yields a single invalid-request response.
Malformed JSON and invalid requests produce wire errors with codes −32700 and −32600 respectively and a null ID.
Only serialization failures such as a cyclic handler result produce `Err` from `rpc/handle`.

### Reading and writing individual messages

`(rpc/read-request value)` takes a `json/T` and returns `(result/T rpc/Request rpc/RequestError)`.
It accepts an object with `"jsonrpc":"2.0"` and a string method.
A repeated protocol field is rejected, including a duplicate spelled with JSON escapes.
Other top-level fields are ignored.

| Request field | Type | Meaning |
|---|---|---|
| `method` | `text/T` | Case-sensitive method name |
| `params` | `(option/T rpc/Params)` | Omitted, `Positional` JSON array or `Named` array of JSON members |
| `id` | `(option/T rpc/Id)` | Omitted, `Null`, `String` or `Number` with the original numeric token |

Match `ExpectedObject`, `InvalidVersion`, `InvalidMethod`, `InvalidParams`, `InvalidId` or `(Duplicate key)` on rejection.
Only an omitted ID makes `(rpc/is-notification request)` true.
An explicit null ID requires a reply.

Construct a notification with `(new rpc/Request {method "ping"})`.
To request a reply with a null ID, use `(new rpc/Request {method "ping" id (variant rpc/Id Null)})`.
The `params`, `id` and error `data` fields use [optional field syntax](types.md#optional-fields).
For example, `(new rpc/Error {code -32601 message "Method not found"})` omits the data member.

Use `rpc/write-request` to serialize a request.
`(rpc/reply request outcome)` returns an optional `rpc/Response` with the original ID and a typed outcome.
`rpc/write-response` serializes exactly one of `result` or `error`.
Both writers return `(result/T text/T json/WriteError)`.
Numeric IDs never pass through a floating-point conversion.

### Reading responses

`(rpc/read-response value)` takes a `json/T` and returns `(result/T rpc/Response rpc/ResponseError)`.
An outer `Err` describes a malformed response.
For a valid response inspect `(get response outcome)`.
It contains `Ok` with a JSON value, including JSON null, or `Err` with a remote `rpc/Error`.
The response ID is required, including when it is null.

The reader checks for exactly one of `result` and `error`, rejects duplicate protocol fields and ignores extensions.
A remote error requires a signed i32 integer token and a string message.
Decimal points, exponents and out-of-range codes produce `InvalidCode`.
Omitted `data` becomes `None` and explicit null becomes `Some` containing JSON null.

`(rpc/read-batch value)` requires a nonempty JSON array.
It returns the decoded responses in wire order, or a `rpc/BatchError` of `ExpectedArray`, `EmptyBatch` or `(InvalidItem index error)`.
The zero-based index identifies the first malformed response.
Neither reader changes pending requests.

### Matching replies to requests

Create one `((rpc/pending Context))` per connection.
`Context` is any caller-chosen type, such as a record holding the original operation.
`rpc/pending-count` reports the number outstanding.
The tracker performs no I/O.

- `(rpc/track pending request context)` registers the context for the request ID.
  A notification, invalid numeric token or duplicate outstanding ID returns `Err` with `Notification`, `InvalidId` or `DuplicateId` and leaves the tracker unchanged.
- `(rpc/complete pending response)` returns `Some context` for a matching success or remote error and removes that entry.
  Unknown and already completed IDs return `None`.
- `(rpc/cancel pending id)` removes a registration and returns the same optional context.
  Use it when sending fails or a call times out.
  Cancellation is local to the tracker.

IDs compare by variant and exact payload.
The string `"1"` and numeric tokens `1`, `1.0` and `1e0` are distinct.
Prefer unique string IDs for interoperability.
A null ID can also occur on a protocol error with no identifiable request.
Avoid reusing an ID while a delayed reply could still arrive.

## WebSocket frame headers

Import `std/websocket :as ws`.
Call `(ws/read-header (variant ws/Role Server) data (i64/from-i32 65536))` to inspect the start of a `byte-array/T` buffer at a server accepting frames up to 64 KiB.
The role names the receiver.
A server requires a masked frame and a client requires an unmasked frame.

Match the returned `(result/T ws/Header ws/HeaderError)` as follows.

- `(Ok h)` gives `size` in bytes (i32), `length` in payload bytes (i64), `final` (bool), `opcode` and `mask`.
  The payload starts at `size`.
  It can be absent, partial or followed by more frames.
  A present mask holds the four key bytes as an i32 in network order, including when all four bytes are zero.
- `(Err (Incomplete n))` means the next parsing step needs n bytes total from the frame start.
  Retain the prefix and retry.
  A header occupies at most 14 bytes.
- `(Err (InvalidLimit))` means the caller supplied a negative limit.
  `(Err (TooLarge length))` reports a declared length above the limit, even before a masking key arrives.
  Check this limit before reserving space for a payload.

The reader follows [RFC 6455 §5](https://www.rfc-editor.org/rfc/rfc6455.html#section-5) with no extensions.
Opcodes are `Continuation`, `Text`, `Binary`, `Close`, `Ping` and `Pong`.
Wire errors are `ReservedBits`, `UnknownOpcode code`, `WrongMask`, `FragmentedControl`, `OversizedControl`, `InvalidCloseLength` (one byte), `InvalidLength` (high bit set) and `NonMinimalLength`.
The reader leaves the input untouched.
It checks one header only.
Use `ws/advance` to check continuation ordering.
Text validity and the close handshake require further processing.

### Writing and masking frames

`(ws/write-header sender final opcode length)` returns `(result/T byte-array/T ws/HeaderError)`.
Supply `(variant ws/Sender FromServer)` for unmasked output or `(variant ws/Sender FromClient key)` for masked output.
The client adapter supplies a fresh unpredictable i32 key for each frame as required by [RFC 6455 §5.3](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.3).
The codec has no randomness or I/O imports.

The writer returns just the header, using the shortest length encoding.
The i64 length counts payload bytes.
Negative lengths yield `InvalidLength`.
Both directions reject fragmented or oversized control frames and a one-byte Close payload.

For masked frames, start at position zero.
`(ws/mask-chunk key position chunk)` returns a `ws/Masked` value.
Its `data` field contains fresh bytes and `next` is the next key index modulo four.
Keep the same key and pass `next` to the next chunk of this frame.
Empty chunks preserve the position.
Reset at every frame, including continuations.
The same operation unmasks incoming bytes.
Unmasked payloads pass through unchanged.

### Tracking fragmented messages

Use `(ws/messages limit)` once per receiving direction.
It returns `(result/T ws/Messages ws/MessageError)`.
The inclusive i64 limit counts payload bytes across one data message, independently of the per-frame limit passed to `ws/read-header`.
Zero allows empty messages.
A negative limit yields `InvalidMessageLimit`.

Pass each validated header to `(ws/advance state header)`.
On `Ok step`, process `(get step part)` and use `(get step next)` for the next frame.
This operation reads no payload and leaves the previous state intact.

- `(Data kind total final)` preserves `TextMessage` or `BinaryMessage` across continuations.
  The i64 total includes the current frame.
  A final part completes the message and resets the count for the next one.
- `(Control (Ping))` and `(Control (Pong))` preserve the current message and consume none of its allowance.
- `(Control (Close))` discards any pending message and ends this direction.
  Further frames yield `AfterClose`.

For example, a nonfinal text frame of three bytes, a Ping and a final continuation of two bytes produce `(Data (TextMessage) 3 false)`, `(Control (Ping))` and `(Data (TextMessage) 5 true)`.
See [RFC 6455 §5.4](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.4).

`UnexpectedContinuation` means no message was open.
`ExpectedContinuation` rejects a second data message while one is open.
`(MessageTooLarge used length)` reports the prior count and incoming size separately so even a sum beyond signed i64 is representable.
A manually constructed header with a negative length yields `NegativeLength`.
A protocol error should end processing of the offending stream.

### Receiving payload chunks

1. Create a receiver with `(ws/receiver message-limit)`.
   It returns `(result/T ws/Receiver ws/MessageError)`.
   Keep one receiver per direction.
2. Pass each header from `ws/read-header` to `(ws/begin-frame state header)`.
   This checks ordering and cumulative size with `ws/advance`.
   It returns the receiver for the payload or a `ReceiveError`.
3. Call `(ws/receive state bytes)` with at most the remaining bytes in the frame.
   For an empty frame, pass an empty buffer once.
   On `Ok chunk`, carry `(get chunk next)` forward.
   A zero i64 `remaining` means the frame is complete.
   Only then begin another header.
4. At EOF, `(ws/finish state)` checks for an unfinished frame or message.
   This checks framing only.
   A complete close handshake has separate requirements.

For data frames, match `(get chunk payload)` on `(TextChunk text end)` or `(BinaryChunk bytes end)`.
The flag marks the last chunk of the whole message.
A text chunk can be empty while a UTF-8 scalar is pending.
The receiver unmasks before decoding.
Mask position resets for each frame.
Unmasked binary chunks reuse the input buffer.
Clone those bytes before reusing that storage.

For control frames, `PendingControl` means more bytes are needed.
The receiver buffers up to 125 bytes, then delivers exactly one `(PingData bytes)`, `(PongData bytes)` or `(CloseData payload)`.
Ping and Pong leave a partial text scalar intact.
A new header with an oversized control length is rejected by `read-header`.
The receiver also checks this bound for manually constructed headers and reports `OversizedControlPayload`.

The receiver preserves its previous state.
`utf8/clone` makes an independent decoder snapshot so even a failed decode cannot change an earlier receiver.
Errors include `(Order error)`, `ExpectedHeader`, `(IncompleteFrame remaining)`, `IncompleteMessage`, `(ExcessPayload remaining supplied)` and `(InvalidText offset)`.
The text offset is the zero-based i64 byte index of the invalid or truncated scalar in the message.
Discard the message on error, including previously emitted text.

### Close payloads

Call `(ws/read-close data)` with a complete unmasked Close body, excluding the header.
It returns `(result/T ws/ClosePayload ws/CloseError)`.
Match `NoStatus` for an empty body or `(Status code reason)` for a two-byte big-endian code and a possibly empty UTF-8 reason.
For example, bytes `03 e8` mean `(Status 1000 "")`.
An empty body has a different meaning.
When using `ws/receive`, the receiver does this decoding and wraps any error in `(InvalidClose error)`.

`(ws/write-close (variant ws/ClosePayload Status 1000 "done"))` returns the unmasked bytes in `Ok`.
Use the resulting byte count with `ws/write-header` and apply the client mask if needed.
`(variant ws/ClosePayload NoStatus)` encodes as zero bytes.
A reason may occupy at most 123 UTF-8 bytes.
The writer rejects oversized reasons without truncation.

The base codec accepts 1000–1003, 1007–1014 and 3000–4999.
The last range includes application and private codes.
The codec does not check ownership of individual registrations or endpoint-specific policy.
It excludes reserved local indicators such as 1005, 1006 and 1015.
See [RFC 6455 §5.5.1](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.5.1), [§7.4](https://www.rfc-editor.org/rfc/rfc6455.html#section-7.4) and the [IANA registry](https://www.iana.org/assignments/websocket/websocket.xhtml#close-code-number).

Errors are `(BadSize bytes)` for one byte or over 125, `(BadCode code)`, `(BadUtf8 byte-offset)` measured from the start of the Close body including the code, `(BadText unit-offset)` measured in UTF-16 units of a malformed host-supplied reason and `ReasonTooLong`.
Use the closing handshake below to coordinate replies and transport shutdown.

### Closing handshake

Use `(ws/closing role)` once per open connection.
Call `(ws/close-step state event)` for each event and carry the returned step's `next` state forward.
The result is `(result/T ws/CloseStep ws/CloseError)`.
A rejected local payload leaves the current state usable.
The transition performs no I/O.

- Send `RequestClose payload` to initiate shutdown.
  Supply `PeerClose payload` only after receiving a validated `CloseData`.
  A peer-first reply echoes the status code without its reason.
  For no status or client-only code 1010 the reply is empty.
  A server cannot request code 1010.
- When `stop-writes` is true, stop accepting application data.
  A `SendClose bytes` action supplies the unmasked body.
  Build the header, mask for a client and report `CloseSent` only after writing the whole frame.
  Report `SendFailed` on failure.
  Repeated requests and simultaneous peer shutdown cannot produce a second send.
- The adapter supplies `Eof` and `Timeout`.
  Once both Close frames are confirmed the server releases immediately.
  The client waits for EOF or its shutdown deadline and then releases.
  Both cases yield `Release (Complete peer)`.
  Before both frames are confirmed, transport loss, failed send and deadline expiry produce `Release (Aborted failure peer-option)`.
  The failure is `UnexpectedEof`, `WriteFailed` or `TimedOut`.
  The first received status is preserved, including an explicit `NoStatus`.
- On `Release`, dispose of transport resources once.
  Later events yield `NoAction`.
  Adapters own deadlines and cancellation.
  See [RFC 6455 §5.5.1](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.5.1).

## Trees and graphs

For a [directory walk](commands.md#walking-a-directory), use `directory/walk` with a listing function and optional descent predicate.
Pass that stream to `directory/read-files` to associate each typed read result with its path and retain listing errors.

`(iter/of-tree root children)` returns a lazy preorder traversal.
The callback takes one item and returns a fresh `(iter/T Item)` of its children.
Pulling the root does no expansion.
Each later pull expands the previously yielded node, then takes the next item from the stack of sibling cursors.
Sibling order follows the child iterator.
The traversal keeps one cursor per active level.
Shared nodes are revisited.
Use a graph for cyclic data.

### Typed parser combinators

Import `std/parser` as `p`.
A `(p/T A)` reads text and produces an `A`.
Build a grammar once and reuse it with `p/run`, which requires complete input and returns `(result/T A p/Error)`.
Errors carry a zero-based UTF-16 `offset`, an `expected` label and a `fatal` flag.

Use `p/pair` for unlike fields and destructure the nested result in one lambda.
Use `p/left`, `p/right` and `p/between` to discard punctuation.
Here the key is text, the digit is a Unicode scalar and the marker is optional text.

```dx
(import std/ascii)
(import std/parser :as p)

(struct Field [(key text/T) (value i32/T) (marked bool/T)])

(test "read a marked field"
  (let/* [
    (key (p/take-while1 "key" (lambda [c] (and (>= c 97) (<= c 122)))))
    (value (p/right (p/literal "=") (p/satisfy "digit" ascii/is-digit)))
    (fields (p/pair key (p/pair value (p/optional (p/literal "!")))))
    (field (p/map fields (lambda [[name [digit flag]]]
      (new Field name (- digit 48) (match flag ((Some _) true) (_ false))))))]
    (match (p/run field "size=4!")
      ((Ok {key "size" value 4 marked true}) true)
      (_ false))))
```

Use `p/combine` to pass two results straight to a constructor without building an intermediate pair.
For example, [the tagged tree reader](../../../../std/sexp.dx) joins a tag and an array of children with `(p/combine (p/right ws tag) (p/many child) (variant/fn T Node))`.
Use `p/recursive` to build a grammar once with a reference to itself or `p/defer` for delayed construction on each visit.
Each use of a recursive reference, deferred parser or dynamically selected parser shares a limit of 128 nested calls.
The guard runs before the next dynamic builder and sequential items reuse the same budget.

Use `p/and-then` when the next parser depends on a value just read.
The callback runs only after success and the selected parser starts at the next unread scalar.
An ordinary failure still allows backtracking to the start of the whole sequence.
Here a colon commits to a payload of the declared length.

```dx
(import std/parser :as p)

(test "two length-prefixed fields"
  (let/* [
    (length (p/left (p/natural 64) (p/literal ":")))
    (field (p/and-then length (lambda [n] (p/commit (p/take n)))))
    (count (p/left (p/natural 8) (p/literal ";")))
    (batch (p/and-then count (lambda [n] (p/repeat field n))))]
    (match (p/run batch "2;1:🍋3:a:b")
      ((Ok (:array "🍋" "a:b")) true)
      (_ false))))
```

`p/natural` reads ASCII decimal digits including leading zeros and fails at the first digit above the inclusive limit, which defaults to 2147483647.
`p/take` counts Unicode scalars, so a supplementary character counts as one even though it advances the UTF-16 offset by two.
`p/repeat` takes an item parser and an exact count and requires each item to consume input.
Both accept zero and avoid preallocating from an untrusted count.
Negative limits and counts are fatal configuration errors.

Use `p/take-bounded` to read adjacent fields without a delimiter.
Both bounds count matching Unicode scalars, including supplementary characters as one each.
The parser stops at the maximum even if more input would match.
If fewer than the minimum match, the error points to the first missing scalar.
Negative or reversed bounds are fatal.

```dx
(import std/ascii)
(import std/parser :as p)
(import std/pair)

(test "separate a two-letter prefix and four decimal digits"
  (let code (p/pair
    (p/take-bounded 2 2 "uppercase letter" (lambda [c] (and (>= c 65) (<= c 90))))
    (p/take-bounded 4 4 "digit" ascii/is-digit))
    (and
      (match (p/run code "AB0012") ((Ok ["AB" "0012"]) true) (_ false))
      (match (p/run code "AB001") ((Err {offset 5 expected "digit" fatal false}) true) (_ false)))))
```

`p/or-else` retries at the original offset and reports the farther failure, favoring the first on ties.
Use `p/commit` around the rest of a production once its opening token has matched.
Fatal failures propagate through alternatives, optional parsing and repetition.
`p/many` and `p/separated` collect homogeneous arrays and reject successful items or separators that consume no input.
A separator requires another item.
`p/peek` checks without consuming, `p/capture` keeps the consumed text and `p/verify` checks the result against a predicate.

Use `p/longest` for overlapping tokens such as `=` and `==`.
It tries both branches at the same offset unless the first fails fatally, so keep callbacks free of side effects.
A fatal error in either branch wins even over a success.
Otherwise the longer success wins, or the farther error if both fail.
Ties favor the first branch.

Use `p/label` to replace a recoverable expectation at the starting offset.
A deeper mismatch keeps its original expectation.
To name a required token, put the label inside `p/commit` so that it takes effect before the failure becomes fatal.

```dx
(import std/parser :as p)

(test "recognize overlapping operators and explain missing ones"
  (let op (p/label (p/longest (p/literal "=") (p/literal "==")) "an assignment or equality operator")
    (and
      (match (p/run op "==") ((Ok "==") true) (_ false))
      (match (p/run op "?")
        ((Err {offset 0 expected "an assignment or equality operator" fatal false}) true)
        (_ false)))))
```

Use `(p/located parser)` to retain the decoded value and its original spelling without copying the input.
The result `(p/Located A)` holds `value`, `start` and `end`.
Offsets count UTF-16 code units from zero and exclude the end position.
Wrapping a lookahead gives an empty range because it consumes nothing.
Putting `p/located` inside `p/peek` instead keeps the range the inner parser would consume.

```dx
(import std/parser :as p)
(import std/text)

(test "keep the numeric value and the original digits"
  (let source "🙂=007"
    (match (p/run (p/right (p/literal "🙂=") (p/located (p/natural))) source)
      ((Ok {value 7 start a end b}) (text/= (text/slice source a b) "007"))
      (_ false))))
```

Wrap an existing scanner with `(p/token "number" json/try-read-number-at)` or `(p/token "string" json/try-read-string-at)`.
A scanner takes the original source and absolute offset and returns either a value paired with the next offset or a failure offset.
The wrapper checks that the scanned span contains complete Unicode scalars.
The JSON scanners start directly on the token and leave whitespace and delimiters to the surrounding grammar.

### S-expression adapters

Import `std/sexp`.
A `sexp/T` is a quoted `(String text)` or a tagged `(Node tag items)` with an array of children.
This data representation deliberately covers a subset of dX syntax.
Use `sexp/try-read` to parse one tree with optional surrounding whitespace and JSON string escapes.
Use `sexp/try-read-many` to parse zero or more whitespace-separated trees in order, including multiline records.
Once a non-whitespace character starts a record, a malformed record fails the entire batch with a fatal error.
Use `sexp/try-read-located` or `sexp/try-read-many-located` for a `(parser/Located sexp/T)` per top-level value.
Each range includes the original quotes or parentheses and excludes surrounding whitespace.
Nested values remain ordinary trees.
A malformed record rejects the batch with an offset into the original input.
Separate each child from the preceding tag or child with whitespace.
The reader accepts up to 128 child edges and reports a `parser/Error` on failure.
Use `sexp/children` for immediate children and `sexp/walk` for preorder.
`sexp/write` returns `(result/T text/T sexp/Error)`.
A tag starts with an ASCII letter or underscore and continues with those characters, digits, hyphens or slashes.
The names true, false and null are reserved.
An invalid tag yields `InvalidTag tag`.
Put external keys and values in string leaves to preserve quoting.

`sexp/of-json` maps a `json/T` to `(result/T sexp/T sexp/Error)`.
Objects preserve member order and duplicates.
Numbers keep their exact token spelling as a quoted leaf.
For example, `{"x":1.0,"x":[null,true]}` becomes `(object (field "x" (number "1.0")) (field "x" (array (nil) (bool "true"))))`.
Both conversion and writing return `TooDeep` if the output tree exceeds depth 128, counting the root at zero and including field nodes and leaves.
The lazy walker itself has no depth limit or cycle detection.

`sexp/json-view` takes JSON text and returns the printed S-expression without a trailing newline.
It returns `(result/T text/T text/T)` with a UTF-16 offset for invalid JSON or a diagnostic if the tree exceeds the depth limit.
The [JSON command](../../../../tools/json-sexp.dx) and `dx select` share this conversion.

### Directed graphs

Import `std/digraph`.
Use `((digraph/create text/T))` to create a mutable `(digraph/T text/T)`.
Keys must implement `hash/Hash` and remain stable while stored.
Keep node records separately when they carry mutable data.

- `digraph/add-node` registers an isolated node.
  `digraph/connect` adds a directed edge and registers both endpoints.
  Both return true for a new insertion.
  Self-links are allowed.
- `digraph/size` counts nodes.
  `digraph/contains` checks membership.
  `digraph/out-degree` counts distinct destinations without copying the neighbors and returns zero for missing keys.
  `digraph/neighbors` and `digraph/predecessors` return fresh arrays of outgoing and incoming neighbors in insertion order.
  A missing key has no neighbors.
- `digraph/breadth-first` and `digraph/reverse-breadth-first` return iterators starting at the supplied node.
  A missing start yields nothing.
  The cursor marks nodes when enqueued, visiting each reachable key once even with cycles or shared children.
  Each pull reads the current adjacency of the returned node.
  Finish a traversal before mutating the graph for a consistent view.
- `digraph/breadth-first-many` and `digraph/reverse-breadth-first-many` start from an array of keys.
  They visit distinct existing starts in input order and then follow edges by minimum distance from any start.
  Empty input or entirely missing keys produce an empty traversal.
- `digraph/strongly-connected-components` builds a snapshot in linear time using explicit stacks.
  `digraph/component-count` includes isolated nodes and returns zero for an empty graph.
  `digraph/same-component` tests mutual reachability in expected constant time and returns false if either key was missing.
  Rebuild the snapshot to include later changes.
  `digraph/component-filter` takes a snapshot and an array of starts and returns a predicate for keys in any selected component.
  Missing starts have no effect and missing keys fail the predicate.
  Building the predicate takes time proportional to the number of components plus the number of starts.
  Each call takes expected constant time and later edits to the starts leave the selection unchanged.
- `digraph/is-strongly-connected` checks whether every node can reach every other node.
  It returns false for an empty graph and true for a single node.
  It traverses outgoing and incoming edges from the same start in linear time.
  Run `tests/run-wasm.sh trees` to compare all 512 three-node graphs against transitive closure.

The [import report](../../../../compiler/dependency.dx) uses outgoing edges for dependencies and incoming edges for affected modules.
Its `--component` option filters either traversal by mutual reachability.

```dx
(import std/digraph)

(test "a one-way import stays outside both selected components"
  (let/* [
    (graph ((digraph/create text/T)))
    (_ (digraph/connect graph "app" "ui"))
    (_ (digraph/connect graph "ui" "app"))
    (_ (digraph/connect graph "ui" "adapter"))
    (_ (digraph/connect graph "adapter" "data"))
    (groups (digraph/strongly-connected-components graph))
    (selected (digraph/component-filter groups (array/literal text/T "app" "data")))]
    (and (selected "ui") (selected "data") (! (selected "adapter")))))
```

## URL components and query fields

Use `url/split-target` on a validated HTTP request target before decoding.
It keeps an escaped question mark inside the path and distinguishes an absent query from an empty one.
Split a path into segments before calling `url/decode-component` so an encoded slash stays in its segment.
`url/encode-component` leaves ASCII letters, digits and `-._~` unchanged and percent-encodes other UTF-8 bytes.
Component decoding preserves a literal plus sign.

`url/read-query` takes the raw form data without a leading question mark.
It separates fields at ampersands and splits each field at its first equals sign before decoding.
It preserves repeated names and their order, skips empty segments and assigns a bare name an empty value.
In form data a plus sign represents a space and `%2B` represents a plus sign.
Malformed escapes and invalid UTF-8 return errors with zero-based offsets in the original UTF-16 input.

```dx
(import std/url)
(import std/text)

(test "form normalization preserves duplicate fields"
  (match (url/read-query "tag=dX&tag=a%2bb&title=one%20two&empty")
    ((Ok fields)
      (match (url/write-query fields)
        ((Ok s) (text/= s "tag=dX&tag=a%2Bb&title=one+two&empty="))
        (_ false)))
    (_ false)))
```

The [query command](../../../../app/query.dx) and the [server’s /query handler](../../../../app/shared/http-route.dx) use the same normalization function.

## HTTP requests

Import [std/http](../../../../std/http.dx) to read one HTTP/1.1 request from byte chunks.
Create an `http/reader` for each request and call `http/feed` with the reader and the next byte array.
The reader copies input as it consumes it, so a producer can reuse its buffer.

- `(Ok (More))` consumes the entire chunk and asks for more.
- `(Ok (Complete request next))` returns the request and the first unconsumed byte offset in this chunk.
  Pass the suffix starting at `next` to a new reader for the next request.
- `(Err error)` ends parsing.
  Stop reading the stream on malformed or ambiguous input.

Use `(http/header-values message "X-Id")` to collect matching field values in wire order.
The `http/Headers` trait supplies an ordered array of fields for both `http/Request` and `http/Response`.
The lookup ignores ASCII case in names and returns an empty array for an absent field.
Duplicate and empty values stay separate.
The request retains the original spelling of the method, target and field names.

Use `http/content-type` for a single media type.
It returns `(result/T http/MediaType http/MediaTypeError)`.
The type/subtype and parameter names are lowercase.
Values retain their case after removing quotes and decoding backslash escapes.
The parser accepts up to 128 parameters in a field of up to 16 KiB.
It distinguishes `Missing`, `Repeated`, `Malformed`, `(RepeatedParameter name)` and `Limit`.
A comma-separated list or a parameter without a value is malformed.

```dx
(import std/http)

(test "read a response media type"
  (let fields (array/literal http/Header
    (new http/Header "content-type" "Application/JSON; Charset=\"UTF-8\""))
    (match (http/content-type (new http/Response 200 fields (byte-array/literal)))
      ((Ok {name "application/json" parameters (:array {name "charset" value "UTF-8"})}) true)
      (_ false))))
```

Call `http/finish` at EOF to detect an `Incomplete` request.
It succeeds after completion.
Feeding a finished or failed reader returns `Closed`.

The reader accepts a strict subset of [HTTP/1.1 message syntax](https://www.rfc-editor.org/rfc/rfc9112.html#section-2).
Use CRLF, ASCII headers and an origin-form path with an optional query.
The target preserves percent escapes.
CONNECT, absolute URLs, asterisk targets and fragments are unsupported.
Supply one Host containing letters, digits, dots or hyphens with an optional decimal port through 65535.
IPv6 literals are unsupported.
Applications must still validate the destination and routing policy.

The 16 KiB head limit includes the request line and final blank line.
A separate limit of 128 fields including Host bounds the number of header objects.
Exceeding either limit returns `HeaderLimit`.
The reader rejects `Expect` at the end of the head with `UnsupportedExpectation`.
The example sends [417 Expectation Failed](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.1.1) immediately so the client can retry without waiting for an interim reply.
Headers retain their order and original spelling with spaces and tabs trimmed around values.
A single decimal Content-Length bounds the binary body to 1 MiB.
An absent length means zero.
The reader rejects all Transfer-Encoding fields, duplicate lengths and comma-separated lengths.

Use `http/write-request` to encode a typed request for a single exchange.
Supply exactly one Host field and omit framing fields.
The writer preserves the supplied header order, adds Connection and Content-Length and copies the binary body.
It accepts up to 126 supplied fields and rejects Expect, reserved framing fields and malformed methods, targets or authorities with `http/WriteError`.

```dx
(import std/http)

(test "write and read one HTTP request"
  (let fields (array/literal http/Header (new http/Header "Host" "localhost:9000"))
    (match (http/write-request (new http/Request "POST" "/echo" fields (byte-array/literal 0 255)))
      ((Ok data)
        (match (http/feed (http/reader) data)
          ((Ok (Complete {method "POST" target "/echo" body (:bytes 0 255)} used))
            (= used (byte-array/length data)))
          (_ false)))
      (_ false))))
```

Try the [first-request inspector](../../../../app/http.dx) with a binary-safe input pipe.

```sh
printf 'POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\nabc' | ./dx run app/http.dx
```

It prints `POST /upload 3 bytes` as soon as the third byte arrives.
The [loopback HTTP server](../../../../app/http-server.dx) feeds the same reader from [TCP chunks](#reading-a-request-in-chunks).

## HTTP responses

Call `(http/write-response method status body :headers fields)` for one final HTTP/1.1 reply.
The result is `(result/T byte-array/T http/WriteError)`.
The writer copies the body, preserves header order and adds `Connection: close`.
The caller must close the transport after sending the reply.

```dx
(import std/http)
(import std/text)
(import std/utf8)

(test "HEAD reports the GET size without sending the body"
  (match (http/write-response "HEAD" 200 (byte-array/literal 65 66)
    :headers (array/literal http/Header (new http/Header "Content-Type" "text/plain")))
    ((Ok data)
      (match (utf8/decode data)
        ((Ok s) (text/= s "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n"))
        (_ false)))
    (_ false)))
```

Use a method token other than CONNECT and a status from 200 through 599.
The [content length](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6) counts bytes in the supplied representation.
Pass an empty body for 204, 205 and 304.
The writer omits Content-Length for 204 and 304 and sends zero for 205.
The complete head can occupy up to 16 KiB and the representation up to 1 MiB.
The 128-field limit includes Connection and any generated Content-Length field.

Omit `:headers` for no extra fields.
Field names must be nonempty HTTP tokens and values can contain printable ASCII and horizontal tabs.
`InvalidField` identifies the first malformed field by zero-based index.
`ReservedField` identifies a caller-supplied Content-Length, Transfer-Encoding, Connection, Keep-Alive, Proxy-Connection, Trailer or Upgrade field regardless of case.

Call `(http/read-response method bytes)` on one complete HTTP/1.1 reply.
The result is `(result/T http/Response http/Error)`.
The response contains the numeric status, ordered headers and a copy of the binary body.
Pass the original method because HEAD can advertise a length without transmitting a body.

```dx
(import std/http)

(test "read a complete binary response"
  (match (http/write-response "POST" 200 (byte-array/literal 0 255))
    ((Ok data)
      (match (http/read-response "POST" data)
        ((Ok {status 200 body (:bytes 0 255)}) true)
        (_ false)))
    (_ false)))
```

The reader accepts one final status from 200 through 599 and applies the writer’s head, field and length limits.
It rejects CONNECT, transfer coding and repeated Content-Length fields.
Ordinary replies need one decimal Content-Length.
HEAD and 304 can omit it or advertise a length without sending bytes.
A 204 must omit the field and a 205 must declare zero.
A short reply yields `Incomplete` and any bytes after the expected body yield `TrailingBytes`.
The [JSON-RPC client](../../../../app/request.dx) uses `--http` to check framing, status and the JSON media type before decoding the reply.

Run the [stream example](../../../../app/http.dx) with `--mode echo` to send the first request body back as binary data.

```sh
printf 'POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\nabc' | ./dx run app/http.dx --mode echo
```

Use `--mode replay` to send the first complete request through the loopback server’s router without granting network access.
The command writes the raw response and exits successfully even for an application error such as HTTP 400.
Malformed or incomplete HTTP input instead produces a diagnostic on stderr and exit status 1.

```sh
printf 'GET /query?a=x%%20y&a=z HTTP/1.1\r\nHost: localhost\r\n\r\n' | ./dx run app/http.dx --mode replay
```

The response body is `a=x+y&a=z`.
With no mode or with `--mode summary`, the command prints the method, target and body size.

## TCP

Import [std/tcp](../../../../std/tcp.dx) for one synchronous request and reply on `127.0.0.1`.
Call `(tcp/exchange-loopback port bytes :timeout-ms 1000)` with a packed byte array.
The result type is `(result/T byte-array/T tcp/Error)`.
A successful reply owns its bytes across subsequent calls.

The [host grant](commands.md#loopback-tcp) selects one port.
The host sends the request, closes the write side and reads until EOF.
Both directions allow zero through 65,536 bytes.
The timeout defaults to 1,000 milliseconds and accepts 1 through 30,000.
One monotonic deadline covers connection establishment, writes and reads, including the final EOF.
A partial reply is discarded on failure.

Match `Denied`, `InvalidArgument`, `RequestLimit`, `ReplyLimit`, `Timeout` or `(Host n)` for an operating system error number.
After a timeout the peer may already have handled the request.
Only retry operations that are safe to repeat.

### Serving requests

Call `(tcp/serve-loopback port handler :count 2 :timeout-ms 5000)` to serve two clients in sequence.
The handler receives a fresh `byte-array/T` and returns `(result/T byte-array/T E)`.
It can return an empty array for a notification.
The optional `:ready` callback takes no arguments and runs once after the listener opens.
See the [JSON-RPC server](../../../../app/serve.dx) for a complete example.

The default count is one and the maximum is 1,024 per invocation.
Each accept gets its own timeout and each accepted exchange gets a fresh budget covering the read, handler and reply.
The host checks the deadline when the handler returns.
A blocked or nonterminating dX handler still needs an external execution limit.
The same 65,536-byte bound applies in both directions.

The result is `(result/T unit/T (tcp/ServeError E))`.
By default the first failure stops the server and releases the listener and peer.
Match `(Handler error)` to recover the application error or `(Transport error)` to inspect a `tcp/Error`.
Only one listener can be active per command instance.

Pass `:on-peer-error` to continue serving after a timeout or disconnect while reading or replying.
The callback receives a `tcp/Error` of `Timeout` or `Disconnected` and the number of connections left to accept.
It runs after closing the failed peer and only when at least one slot remains.
The next peer gets fresh state and a fresh deadline.
The failed connection consumes its slot and its handler is never retried.
A final peer failure, a timeout during accept or an error from the handler still ends the call.
Even if the handler returns a `tcp/Error` of its own, that value stays inside `Handler`.

### Reading a request in chunks

Call `(tcp/serve-chunks-loopback port init step)` for a protocol that can identify a complete request before EOF.
The same `:ready`, `:count`, `:timeout-ms` and `:on-peer-error` options and `tcp/ServeError` result apply.
The [HTTP server](../../../../app/http-server.dx) passes `http/reader` as `init` so every accepted peer starts with fresh state.

The callback type `(tcp/Step S E)` takes the state and a fresh byte array and returns `(result/T (option/T byte-array/T) E)`.
Chunk boundaries have no protocol meaning.

- Return `(Ok (None))` to wait for another chunk.
- Return `(Ok (Some bytes))` to send one reply and close the peer immediately.
- Return `(Err error)` to stop serving and report a handler error.

An empty input chunk signals EOF.
Asking for another chunk at EOF returns `(Transport (InvalidArgument))`.
To keep serving after a malformed request, return a protocol error reply such as HTTP 400.
A single response can span several writes.

Each chunk contains up to 65,536 bytes.
The total per direction is limited to 1,064,960 bytes, enough for the HTTP reader’s 16 KiB head and 1 MiB body.
The entire exchange shares one deadline even if the peer keeps sending bytes.
The HTTP example still requires fixed-length framing and does not implement HTTP chunked transfer coding.

## Processes

Use [process/run and process/shell](commands.md#child-processes) for synchronous host commands.
A process grant gives the chosen executable access to the host as the current user.
