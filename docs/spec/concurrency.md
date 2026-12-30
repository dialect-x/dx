# Channels, retries and deadlines

[Specification](../../spec.md) · [Services and data](index.md#services-and-data) · [Glossary](../glossary.md)

[Channels](../../std/channel.dx) and [broadcast subscriptions](../../std/broadcast.dx) offer `peek` to inspect the next item without removing it.
The [change feed](../../examples/shared/change-feed.dx) uses this to retry deliveries and rejects stale acknowledgements and cancellations carrying a `Change-Id` even when a worker rejoins and the label repeats.
The [loopback tests](../../tests/listener.mjs) check that reading a label keeps the publisher blocked until the worker confirms it.

The [Node supervisor](https://github.com/dialect-x/app/blob/main/app/supervise.mjs) honors shared signals even when a prior listener stops event propagation.
Cancellation during setup reaches [dX](https://github.com/dialect-x/app/blob/main/app/supervise.dx) before the first job starts and a tied deadline wins.

The [batch planner](https://github.com/dialect-x/app/blob/main/app/README.md#plan-a-batch-before-launching-jobs) uses an ordered index of completion times and input positions to simulate the supervisor.
It compares each duration with the remaining budget before adding it to the simulated time.
With positive launch spacing, a shared bucket holds one token and refills once per interval.
Only the first admitted waiter requests a token.
A worker completion during a wait frees its slot and the newly admitted job joins the back of the queue.
A refill at the deadline cannot start work.
The [planner tests](https://github.com/dialect-x/app/blob/main/app/batch-plan.test.dx) cover simultaneous completions and jobs whose finish time would overflow a signed 32-bit millisecond count.
The [batch checks](https://github.com/dialect-x/app/blob/main/tests/batch-plan.sh) exercise the launcher and standalone command.

The [dX supervisor](https://github.com/dialect-x/app/blob/main/app/supervise.dx) checks the deadline when claiming a job and before each paced launch or retry.
The [dX caller tests](https://github.com/dialect-x/app/blob/main/app/supervise.test.dx) check slot reuse, deadline ties and failure reporting after cleanup.
The typed `outcome` uses zero-based input indices while the Wasm `status` reserves zero for success and reports failures from one.
The [host adapter](https://github.com/dialect-x/app/blob/main/app/supervise.mjs) arms the timer before the first claim and clears it even if registration triggers cancellation.

The [loopback change feed](../../examples/README.md#relay-file-changes-to-local-workers) keeps each delivery queued through repeated reads.
For a publication blocked by full queues, it checks each subscription with `broadcast/blocks-publication` and reports only fixed worker routes in `Change-Blocked-By`.
A worker sends its current `Change-Id` with POST to acknowledge the change or DELETE to cancel the subscription.
A supervisor can cancel unconditionally by omitting that header on DELETE.
The [handler tests](../../examples/change-feed.test.dx) cover lost replies, stale acknowledgements and rejoining without replay.
The [listener checks](../../tests/listener.mjs) drive the same state across independent HTTP connections.
The [typed client](../../examples/shared/change-client.dx) requires a matching delivery ID even for cancellation.
It [validates delivery and queue headers](../../examples/change-client.test.dx) and leaves publication retries to the caller.
The [installed example](../guide/rpc.md#relay-file-changes-to-local-workers) handles the same responses as the native client.

[Run one check](../guide/rpc.md#run-a-check-before-acknowledging) with `work-once` and a callback that receives the delivery ID and label.
The client polls once and skips the callback on an empty queue.
A callback failure leaves the delivery pending.
After success the client acknowledges only that ID.
If the acknowledgement fails, the result preserves the completed ID in `Unconfirmed` and the caller can inspect the queue.
The client never retries automatically.
Two concurrent readers can run the same job.
The [worker command](../../examples/check-change.dx) uses a [bounded child](launcher.md#timed-process-capture) and supplies only operator-selected arguments with empty stdin.

[`std/broadcast`](../../.claude/skills/dx/references/standard-library/channels.md#broadcasting-events) publishes to independent bounded queues in one pure transition.
A full queue rejects the event for all subscribers so a retry cannot duplicate a partial delivery.
The [model tests](../../tests/broadcast.test.dx) compare reader histories against independent cursors on an append-only log.

[Serial work](../../.claude/skills/dx/references/standard-library/tasks.md) admits bounded waiting jobs and reserves one worker until termination.
Separate submission tickets and dispatch leases let callers remove queued work, request cancellation and ignore stale completions.
[Lifecycle tests](../../tests/serial.test.dx) cover shutdown, replayed snapshots and repeated payloads.

[Bounded channels](../../.claude/skills/dx/references/standard-library/channels.md) preserve rejected items and drain buffered values after closing.
Circular selection leaves the inputs intact and lets callers rotate fairly across ready producers.
[Model tests](../../tests/channel.test.dx) compare all eight-step send, receive and close schedules at capacities one through four against an array.

## Bounded work and scheduling

[Rate-limited batches](https://github.com/dialect-x/app/blob/main/app/README.md#pace-launches-and-retries) share one token bucket across fresh launches and retries.
Only the first waiter arms a refill timer and an early wakeup checks the remaining delay without spending credit.
[Host checks](https://github.com/dialect-x/app/blob/main/tests/supervise.mjs) cover simultaneous waiters, deadline ties, cancellation and failure while waiting.

[Token buckets](../../.claude/skills/dx/references/standard-library/retries.md#token-bucket-rate-limits) track fractional credit with integer arithmetic and return an exact whole-nanosecond wait.
A request can consume multiple tokens and a rejected request never reserves future capacity.
[Rate tests](../../tests/token-bucket.test.dx) compare short request schedules with a tick-by-tick model and check the largest representable refill time.

[Supervised retries](https://github.com/dialect-x/app/blob/main/app/README.md#retry-transient-failures) require an explicit classification and apply the shared batch deadline to every attempt.
Waiting jobs retain their slots and yield to cancellation even for immediate retries.
[Host tests](https://github.com/dialect-x/app/blob/main/tests/supervise.mjs) cover early wakeups, exhausted budgets, synchronous failure, sibling cancellation and cleanup.

[Retry policies](../../.claude/skills/dx/references/standard-library/retries.md) cap exponential delays before addition can overflow.
Each wakeup rechecks cancellation and requires enough time to start the next attempt before the deadline.
[Schedule tests](../../tests/retry.test.dx) cover every initial delay through each cap from zero to 64 nanoseconds and signed boundary cases.
Task groups and retry waits share the saturating `duration/remaining` calculation.

[Bounded batches](https://github.com/dialect-x/app/blob/main/app/README.md#supervise-asynchronous-jobs) claim jobs in input order from dX as worker slots become available.
Each admission binds an input position to a new handle so delayed completions cannot release a reused slot.
[Host checks](https://github.com/dialect-x/app/blob/main/tests/supervise.mjs) measure peak concurrency and verify caller cancellation, ordered results and cleanup with work still queued.

[Supervised host jobs](https://github.com/dialect-x/app/blob/main/app/README.md#supervise-asynchronous-jobs) use a single host timer and opaque WasmGC handles.
The dX supervisor checks elapsed time before admission, paced attempts, retries and completion so a delayed timer cannot turn a timeout into success.
The native `claim` result returns the input index, opaque job and stop requests from one clock reading.
The native `charge` result pairs the wait duration with any stop requests due at that instant.
[Host checks](https://github.com/dialect-x/app/blob/main/tests/supervise.mjs) exercise early and stale wakeups, synchronous launch failures and asynchronous cleanup with a real timer.

[Task group deadlines](../../.claude/skills/dx/references/standard-library/tasks.md#task-group-deadlines) use a shared duration budget and caller-supplied elapsed time.
A timeout requests cancellation once and waits for every acknowledgement before reporting `TimedOut`.
At a tie the caller chooses whether to process the deadline or the completion first.
[Clock integration](../../tests/commands/clock.sh) checks the final nanosecond and expiry with a controlled monotonic clock and verifies that pure checks need no host imports.
Run `tests/commands.sh clock` without Node to [inspect both import lists](../../tests/clock-imports.dx).
Wasmtime preloads a [six-read clock](../../tests/clock-source.dx) that crosses the signed 64-bit boundary.
The clock traps on a seventh read and the [driver](../../tests/clock-check.dx) checks that the sample consumed all six.

[Bounded task groups](../../.claude/skills/dx/references/standard-library/tasks.md#bounded-task-groups) track independently completing workers and report stop requests on the first failure or cancellation.
Final outcomes wait for every worker to terminate.
[Schedule tests](../../tests/task-group.test.dx) cover all three-worker completion orders and failure combinations with cancellation before, between or after completions.
