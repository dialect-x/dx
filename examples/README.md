# Offline examples

From the compiler checkout, run `./dx example --list` to see which projects you can copy.
Use `./dx example NAME DIRECTORY` with a new directory to edit one in isolation.
The [installation guide](../docs/guide/installation.md#copy-an-example-to-edit) shows how to do the same with an installed command.

| Start with | Try |
| --- | --- |
| [Hello](hello.dx) | Run `./dx run examples/hello.dx "Hello!"` from this checkout. |
| [Greet](greet/main.dx) | [Build a first command](../docs/guide/cli.md#start-a-command-project) with typed arguments and tests. |
| [Tasks](tasks/main.dx) | [Run two project tasks](../docs/guide/scripts.md#run-project-tasks) and propagate a failed pipeline stage. |
| [Catalog](catalog/greet.dx) | Copy it with `./dx example catalog demo` and [reach one catalog](../docs/guide/service.md) as CLI, JSON-RPC, MCP, HTTP and WebSocket. |
| [CSV](csv-json.dx) and [JSON](json-csv.dx) | [Convert records](../docs/guide/filters.md#convert-csv-to-json-lines) with the built-in commands. |
| [Dusk Ferry](dusk/play.md) | [Record a voyage](#record-a-ferry-voyage) or play in a browser. |
| [Frame](../host/README.md#offline-scene-player) | Copy the browser host with `./dx example frame player` and supply your own scene. |
| [Service](#relay-file-changes-to-local-workers) | [Notify a test runner](../docs/guide/rpc.md#run-a-check-before-acknowledging) about a changed file. |
| [Extension](extension.dx) | [Edit several documents](../docs/guide/wasm.md#edit-several-documents) in one host process. |
| [Limits](limits/span.dx) | [Switch between two providers](../docs/guide/library.md#try-both-implementations) for one client. |
| [Shapes](shapes/lib.dx) | [Pass nested records](../docs/guide/record-exchange.md) between dX, Rust and WebAssembly text. |
| [Market](market/lib.dx) | [Share a type](../docs/guide/shared-types.md) between interfaces. |
| [Shipping](shipping/lib.dx) | [Compare results](../docs/guide/typed-errors.md) with dX, WebAssembly and native C providers. |

See [dialect-x/app](https://github.com/dialect-x/app) for standalone programs and their tests.

## Record a ferry voyage

[Play in a browser](dusk/play.md) or steer between five lanterns with one of two pilots.
The [simulation](navigation/voyage.dx) advances at 60 ticks per second and ends after 1,500 ticks.
To light a lantern, spend 24 consecutive ticks within seven pixels of it at a speed of at most a quarter pixel per tick.
A last delivery on tick 1,500 counts.
Use `./dx test examples/navigation` to check the pilots and simulation without the renderer.

Use a [gliding pilot](dusk/wasm.dx) or a [braking pilot](dusk/brake.dx) to record a trip.
Both implement the same [WIT interface](dusk/wit/lib.wit).
The pilot sees only the position, speed and destination in sixteenths of a pixel.
It returns −1 for left, 0 to coast or 1 for right.
The boat rejects any other decision without changing state.

Run the following in Bash from the repository root with Wasmtime and `wasm-tools`.
Use trusted modules.
The fuel and memory limits apply to the entire run, including the command that produces the recording.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  ./dx deps --workspace . --wit --target glide --check-contract --adapters examples/dusk
  ./dx build --workspace . --module examples/dusk/ferry.dx -o "$work/ferry.wasm"
  ./dx build --workspace . --module examples/dusk/adapter.dx -o "$work/glide.wasm"
  ./dx build --workspace . --module examples/dusk/brake.dx -o "$work/brake.wasm"
  ./dx build --workspace . examples/dusk/record.dx -o "$work/record.wasm"
  ./dx build --workspace . examples/dusk/replay.dx -o "$work/replay.wasm"
  cd "$work"
  run=(wasmtime run -W gc=y,function-references=y,tail-call=y,fuel=50000000,max-memory-size=4194304)
  for pilot in glide brake; do
    "${run[@]}" --preload ferry=ferry.wasm --preload "pilot=$pilot.wasm" record.wasm > "$pilot.txt"
    "${run[@]}" --preload ferry=ferry.wasm replay.wasm < "$pilot.txt" > "$pilot.log"
    tail -n 1 "$pilot.log"
  done
)
```

The [recording](dusk/record.dx) contains one character per tick.
The [replay command](dusk/replay.dx) takes `L`, `.` and `R` with an optional final LF or CRLF.
It needs only the ferry module.
It writes the initial state and one row per accepted tick.
Each row gives the tick, position, velocity, lit lanterns, consecutive docking ticks, target and status.
Status 0 means sailing, 1 means complete and 2 means out of time.
An invalid character or a tick after the voyage ends rejects the recording without printing a partial trace.

The first boat glides into port at `625 2944 0 5 0 0 1`.
The second arrives four ticks later at `629 3076 0 5 0 0 1`.
From the [compiler checkout](../README.md), run `tests/commands.sh dusk` to check both component builds, a missed deadline, a rejected decision and a pilot that never returns.

## Relay file changes to local workers

The [change feed](change-feed.dx) lets a file watcher notify a linter and a test runner over loopback HTTP.
Use the [dX client](../docs/guide/rpc.md#relay-file-changes-to-local-workers) to read a delivery as JSON and acknowledge it by ID or follow the HTTP examples below.
Use [check-change](../docs/guide/rpc.md#run-a-check-before-acknowledging) to run a fixed command and keep a failing test queued while you edit it.
Each worker starts with its own one-slot [subscription](../.claude/skills/dx/references/standard-library/channels.md#broadcasting-events).
Use it with trusted local clients because anyone who can reach the port can read, acknowledge or cancel either subscription.

```sh
./dx run --allow-listen 127.0.0.1:9000 examples/change-feed.dx 9000 --count 8 --timeout 30000
```

Once the server prints `listening on 127.0.0.1:9000`, run these eight requests in another terminal.

```sh
feed_url=http://127.0.0.1:9000
change_feed_request() {
  curl --silent --show-error --noproxy '*' --include --write-out '\n' "$@"
}
change_feed_request --data-raw src/first.dx "$feed_url/changes"
change_feed_request "$feed_url/lint"
change_feed_request --request POST --header 'Change-Id: /lint/1' "$feed_url/lint"
change_feed_request --data-raw src/second.dx "$feed_url/changes"
change_feed_request "$feed_url/test"
change_feed_request --request DELETE --header 'Change-Id: /test/1' "$feed_url/test"
change_feed_request --data-raw src/second.dx "$feed_url/changes"
change_feed_request "$feed_url/lint"
```

The first publication returns 202 and the linter reads `src/first.dx`.
It acknowledges the change by sending the `Change-Id` header from that response.
The second publication returns 503 with `Change-Blocked-By: /test` because the test worker has yet to acknowledge the first change.
The test worker reads its pending change and cancels its subscription with that delivery’s identifier.
The watcher retries and the linter reads `src/second.dx`.
The server exits after the eighth request.

| Request | Result |
| --- | --- |
| `POST /changes` | 202 queues the label for every active worker while 503 rejects it for all if any queue is full or no workers are active. |
| `GET /lint` or `GET /test` | 200 returns the pending label and its `Change-Id`, 204 means empty and 404 means canceled. |
| `POST /lint` or `POST /test` | 204 removes the delivery matching `Change-Id`, 409 means no match and 404 means canceled. |
| `DELETE /lint` or `DELETE /test` with `Change-Id` | 204 cancels the subscription holding that delivery, 409 means no match and 404 means canceled. |
| `DELETE /lint` or `DELETE /test` without `Change-Id` | 204 cancels the current subscription unconditionally, including its queued label, or leaves it absent. |
| `PUT /lint` or `PUT /test` | 204 joins for future changes or preserves the current subscription and its backlog. |

Send a nonempty UTF-8 label of at most 1,024 bytes to `/changes` and leave worker request bodies empty.
The server never opens or resolves a path.
The publisher owns retries after a 503 response.

A 503 caused by full queues lists the affected routes in one `Change-Blocked-By` header.
The only values are `/lint`, `/test` and `/lint, /test` in that fixed order.
The header contains no label or delivery identifier.
A 503 with no subscribers or an exhausted delivery counter omits the header.
The list describes the failed attempt and can become stale.
A supervisor considering cancellation should first inspect the worker with GET and decide whether to cancel that delivery using its current `Change-Id`.

A worker can repeat a GET after a lost reply.
The same label and identifier stay queued until acknowledgement or cancellation.
Send the `Change-Id` back to the same endpoint with POST to acknowledge the label or DELETE to leave instead.
For active subscriptions, an empty or repeated header returns 400 and POST requires the header.
A stale identifier cannot discard a newer delivery.
Identifiers are local to the running feed and can repeat after a restart.

If the reply to a DELETE with `Change-Id` is lost, retry with the same identifier.
A canceled worker returns 404 and a rejoined worker returns 409, even with an empty queue or a repeated label.
Reserve DELETE without `Change-Id` for a supervisor that intends to remove whichever subscription is current.

An incomplete request leaves the queues unchanged.
A complete request commits before the server sends its reply.
If a worker loses an acknowledgement reply, it can retry with the same identifier or poll again.
If the publisher loses its reply, retrying can duplicate a change.

The [request handler](shared/change-feed.dx) needs no host imports.
Run `./dx test examples/change-feed.test.dx` without a socket grant or use `tests/commands.sh --native listener` in a compiler checkout for the loopback exchange.
