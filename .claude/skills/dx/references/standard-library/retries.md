# Retries and rate limits

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use [`std/retry`](../../../../../std/retry.dx) for an operation that is safe to repeat.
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

Use [`std/token-bucket`](../../../../../std/token-bucket.dx) to limit how quickly work can start.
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
