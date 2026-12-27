# Bounded channels and broadcasting

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use [`std/channel`](../../../../../std/channel.dx) for a FIFO buffer with explicit backpressure.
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
It [skips empty inputs](../../../../../bench/workloads.md#channel-selection) without constructing a receive result for each one.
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

Run `./dx test tests/channel.test.dx` for the [exhaustive short schedules](../../../../../tests/channel.test.dx).

## Broadcasting events

Use [`std/broadcast`](../../../../../std/broadcast.dx) to give several readers independent queues for the same events.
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
Use `(broadcast/blocks-publication state key)` to check each known subscription without publishing or removing an event.
On an open broadcaster it returns true for every full queue, including any after the first one reported by `Full`.
An absent subscription or a closed broadcaster returns false, even if a closed queue still has events to drain.
`(broadcast/peek state key)` returns `Some` with the oldest queued item without freeing a slot.
It returns `None` if the subscription is absent or has no items.
`receive` returns `(Received item next)`, `Empty`, `Drained` or `Missing` for an absent handle.
`close` stops publication and subscription while allowing readers to drain their queues.
`cancel` removes the subscription and its backlog even after closing.
`size` counts retained subscriptions and `pending` returns the queued count for a handle or `None` if absent.
These operations use an ordered array of queues, so publishing and receiving take time linear in the number of subscribers plus queue work.
The caller supplies scheduling and retry policy.
The [loopback change feed](../../../../../app/README.md#relay-file-changes-to-local-workers) uses `peek` to serve repeated reads after a lost reply.
The publisher gets HTTP 503 until each worker acknowledges the event or cancels its subscription.
For full queues the feed uses `blocks-publication` to name the affected worker routes in `Change-Blocked-By`.
A worker echoes its delivery’s `Change-Id` when canceling so a delayed retry cannot remove a replacement subscription.

```dx
(import std/broadcast :as bus)

(test "an editor can drain its last update after shutdown"
  (match (bus/subscribe ((bus/create text/T)) 1)
    ((Subscribed key state)
      (match (bus/publish state "saved")
        ((Published next)
          (let closed (bus/close next)
            (and
              (bus/blocks-publication next key)
              (! (bus/blocks-publication closed key))
              (match (bus/peek closed key) ((Some "saved") true) (_ false))
              (match (bus/receive closed key)
                ((Received "saved" rest)
                  (match (bus/receive rest key) ((Drained) true) (_ false)))
                (_ false)))))
        (_ false)))
    (_ false)))
```
