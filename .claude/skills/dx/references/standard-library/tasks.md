# Serial work, task groups and deadlines

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use [`std/serial`](../../../../../std/serial.dx) to feed one worker from a bounded channel.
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

(fn pump [(state (serial/T i32/T)) (input i32/T) (expected i32/T) (end i32/T)] bool/T
  (if (< input end)
    (match (serial/submit state input)
      ((Accepted _ next) (pump next (+ input 1) expected end))
      ((Full rejected) (process-one state rejected expected end))
      ((Closed _) false))
    (process-one (serial/close state) input expected end)))

(fn process-one [(state (serial/T i32/T)) (input i32/T) (expected i32/T) (end i32/T)] bool/T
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

See the [serial queue tests](../../../../../tests/serial.test.dx) for duplicate payloads, cancellation and late acknowledgements.

## Bounded task groups

Use [`std/task-group`](../../../../../std/task-group.dx) to coordinate workers that may finish in any order.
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

The [schedule tests](../../../../../tests/task-group.test.dx) cover completion order, cancellation races, duplicate replies and slot reuse.

### Task group deadlines

Pass `:timeout` to `create` for one budget shared across all workers.
A negative duration is invalid and zero creates an already timed out group.
Omit the argument to run without a deadline.

Keep one monotonic start reading and supply total elapsed time on each check.
A host adapter can pass `(clock/since start)` from `std/clock` with `--allow-clock`.
The group itself never reads a clock or wakes a worker.
Use the [supervisor tests](https://github.com/dialect-x/app/blob/main/app/supervise.test.dx) to follow admission, pacing and cleanup in dX.
See [supervising asynchronous jobs](https://github.com/dialect-x/app/blob/main/app/README.md#supervise-asynchronous-jobs) for a host that wakes on a timer and delivers stop requests through abort signals.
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
