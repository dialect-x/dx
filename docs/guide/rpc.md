# JSON-RPC and HTTP

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

## Send a request on standard input

The [JSON-RPC command](../../examples/jsonrpc.dx) reads one message per line.
The [protocol library](../../.claude/skills/dx/references/standard-library/jsonrpc.md) can also handle complete messages from other transports.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"echo","params":["hello"],"id":1}' | ./dx run examples/jsonrpc.dx
```

## Query and edit an unsaved buffer

An editor can send unsaved source to `dx/select` without granting filesystem access.
Pass the selector and source as two positional strings.
Each match is a half-open pair of UTF-16 offsets into the original source.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/select","params":["(atom x)","(add x x)"],"id":1}' | ./dx run examples/jsonrpc.dx
# {"jsonrpc":"2.0","id":1,"result":[[5,6],[7,8]]}
```

Pass an array of selectors in the first position to parse a buffer once for several queries.
The result contains one array per selector in request order, including empty and repeated matches.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/select","params":[["(atom x)","(atom y)"],"(add x x)"],"id":3}' | ./dx run examples/jsonrpc.dx
# {"jsonrpc":"2.0","id":3,"result":[[[5,6],[7,8]],[]]}
```

Use `dx/replace` with a third string containing one literal replacement form to preview a patch.
The service checks that the edits do not overlap or merge with neighboring tokens.
It returns the replacement once and leaves the document untouched.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/replace","params":["(atom x)","(add x x)","value"],"id":2}' | ./dx run examples/jsonrpc.dx
# {"jsonrpc":"2.0","id":2,"result":{"spans":[[5,6],[7,8]],"replacement":"value"}}
```

Apply the returned spans from right to left to obtain `(add value value)`.
Discard the preview if the source has changed since the request.

Use `dx/patch` to preview simultaneous edits on an unsaved buffer.
A `remove` clause contributes an empty string to `replacements`.
Each edit contains the original start, exclusive end and zero-based index into `replacements`.
Apply the edits from right to left to swap the two tokens without an intermediate name.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/patch","params":["(patch (replace (atom y) x) (replace (atom x) y))","(f x y)"],"id":4}' | ./dx run examples/jsonrpc.dx
# {"jsonrpc":"2.0","id":4,"result":{"replacements":["x","y"],"edits":[[3,4,1],[5,6,0]]}}
```

A `rewrite` clause can use the matched form with `(:use)` and its children with signed indices such as `(:use -1)` for the last child.
Each placeholder reads the original match.
The first match uses the clause’s original slot in `replacements`.
Each later match appends its own string in source order.
An unmatched rewrite leaves its slot empty.

```sh
printf '%s\n' '{"jsonrpc":"2.0","method":"dx/patch","params":["(patch (rewrite (form neg) (- 0 (:use -1))) (replace (atom y) z))","(neg x) y (neg 4)"],"id":5}' | ./dx run examples/jsonrpc.dx
# {"jsonrpc":"2.0","id":5,"result":{"replacements":["(- 0 x)","z","(- 0 4)"],"edits":[[0,7,0],[8,9,1],[10,17,2]]}}
```

The patch expression can contain up to 32 clauses and 4,096 UTF-16 units including trivia.
The example limits selectors to 1,024 UTF-16 units.
An array can contain up to 32 selectors totaling at most 4,096 units and returning at most 65,536 matches.
The source, replacement and resulting document may each contain up to 65,536 UTF-16 units.
Malformed inputs and oversized arguments return error `-32602`.
Transport byte limits apply separately.

## Connect over TCP

The [JSON-RPC server](../../examples/serve.dx) handles the same messages over TCP.
Use the [native build tools](scripts.md#native-build-tools) on Linux amd64, Linux ARM64 or Apple Silicon macOS.
On ARM64 use v0.36.0 or later.
Start the server in one terminal.

```sh
./dx run --allow-listen 127.0.0.1:9000 examples/serve.dx 9000 --timeout 30000
```

When the server prints `listening on 127.0.0.1:9000`, run the [client](../../examples/request.dx) in a second terminal.

```sh
./dx run --allow-connect 127.0.0.1:9000 examples/request.dx 9000 hello
```

The client prints `hello` and the server exits after one request.
Use `--count 2` on the server to allow a second connection.
A client that times out or disconnects mid-request uses one slot.
When another slot remains the server reports the failure on stderr and accepts a new request with a fresh deadline.
A timeout while waiting for a connection still stops the server.
Use `--count 3` after the server’s port to serve three connections in sequence.
The flags before the source name grant separate permissions to listen and connect.
The port after the source name tells the application which endpoint to use.
See [TCP grants and limits](../../.claude/skills/dx/references/commands/processes.md).

## Serve a static directory

Use `dx serve` to preview a local website without installing another HTTP server.
The command listens on `127.0.0.1` and reads files from the chosen directory.

```sh
dx serve
dx serve --port 8080 _site
```

The default directory is the current folder and the default port is 8000.
A directory URL serves `index.html` when that file exists.
A directory URL without a trailing slash redirects to the same path with the slash.
The server accepts `GET` and `HEAD` and streams files larger than 1 MiB.
Press Ctrl-C to stop it.

## Serve an HTTP request

The [HTTP server](../../examples/http-server.dx) handles JSON-RPC at `POST /rpc`, normalizes form fields at `/query` and echoes binary request bodies on other paths.
It uses the same [HTTP reader and writer](../../.claude/skills/dx/references/standard-library/http.md#http-requests) as the [stdin example](../../examples/http.dx).
Run `./dx test examples/http-server.test.dx` to exercise the router without opening a socket.
Use `./dx effects examples/http-server.dx router/route` to check that routing needs no host permissions.

Replay one request from stdin without a network grant.
The response body is `tag=one+two&tag=dX`.

```sh
printf 'GET /query?tag=one%%20two&tag=dX HTTP/1.1\r\nHost: localhost\r\n\r\n' | ./dx run examples/http.dx --mode replay
```

Start the server and run the second command in another terminal after the readiness message.

```sh
./dx run --allow-listen 127.0.0.1:9000 examples/http-server.dx 9000 --timeout 30000
curl --http1.1 --data-binary 'hello' http://127.0.0.1:9000/echo
```

The server returns `hello` and closes the connection.
With `--count 3`, the HTTP server accepts up to three connections.
A timeout or reset on an accepted connection consumes one slot and the server reports the failure on stderr before accepting the next peer.
A timeout waiting for a connection ends the command.
This example accepts one fixed-length HTTP/1.1 request per connection and rejects transfer coding.
It returns 417 for requests with an Expect field.

## Decode query parameters

The `/query` endpoint and the [query command](https://github.com/dialect-x/app/blob/main/app/query.dx) share the same [form codec](../../.claude/skills/dx/references/standard-library/http.md).
Repeated keys keep their input order.
Run the next command in the [application checkout](https://github.com/dialect-x/app) with an installed `dx`.

```sh
dx run app/query.dx 'tag=dX&tag=a%2bb&title=one%20two&empty'
# tag=dX&tag=a%2Bb&title=one+two&empty=
```

## Call the server from a typed client

The [typed client](../../examples/request.dx) can also call the HTTP server.
Start the server again and run this command from a second terminal.

```sh
./dx run --allow-connect 127.0.0.1:9000 examples/request.dx 9000 'hello 🙂' --http
# hello 🙂
```

The [client](../../examples/shared/http-client.dx) uses [`http/exchange`](../../.claude/skills/dx/references/standard-library/http.md#http-responses) to check HTTP framing.
The command checks the status before decoding the JSON-RPC reply.
Both ends require one `Content-Type: application/json` field and UTF-8 data.
The loopback exchange allows 65,536 bytes in each direction including headers.

To call the same [JSON-RPC handler](../../examples/shared/rpc.dx) over HTTP, start the server again and send a request.

```sh
curl --json '{"jsonrpc":"2.0","method":"echo","params":["hello"],"id":1}' http://127.0.0.1:9000/rpc
# {"jsonrpc":"2.0","id":1,"result":["hello"]}
```

## Relay file changes to local workers

Use `dx example service` with v0.36.0 or later to copy an editable change feed, client and tests.
Start in a new directory with the dX command on `PATH`.
Only trusted local clients should have access to this port.
The feed stores labels in memory and never opens the named files.

```sh
dx example service relay
cd relay
dx test
dx build --allow-listen 127.0.0.1:9000 change-feed.dx --format native -o server
dx build --allow-connect 127.0.0.1:9000 change.dx --format native -o worker
```

Run the [server](../../examples/change-feed.dx) with a budget of eleven connections.
Prepare the second terminal in `relay` first.

```sh
./server 9000 --count 11 --timeout 30000
```

After `listening on 127.0.0.1:9000` appears, run these commands in the second terminal.
Each worker has one slot.
Reading a delivery leaves it queued until that worker acknowledges it or cancels the subscription.

```sh
change() { ./worker --port 9000 "$@"; }
change publish src/first.dx
change next lint
# {"id":"/lint/1","label":"src/first.dx"}
change ack /lint/1
change publish src/second.dx || test "$?" = 3
# blocked by /test
change next test
# {"id":"/test/1","label":"src/first.dx"}
change cancel /test/1
change publish src/second.dx
change next lint
# {"id":"/lint/2","label":"src/second.dx"}
change ack /lint/2
change join test
change next test
# null
```

The [client](../../examples/change.dx) exits with status 3 and lists the full queues on stderr when a publication would overwrite a delivery.
No worker receives the rejected label.
The publisher can retry after the blocking worker accepts or cancels its delivery.
Joining subscribes to future changes and preserves any pending delivery on an existing subscription.
`next` returns one JSON object or `null` for an empty queue.
Use the returned `id` for `ack` or `cancel` and discard old IDs on server restart.
A timeout after sending a request leaves the outcome uncertain.
Read the queue again before deciding whether to retry.

For the script client, replace `./worker` with `dx run --allow-connect 127.0.0.1:9000 change.dx`.
The [HTTP protocol](../../examples/README.md#relay-file-changes-to-local-workers) also works with other clients.

### Run a check before acknowledging

Reuse the `server` and `worker` from the previous example.
The [check command](../../examples/check-change.dx) reads one delivery, runs a fixed program and acknowledges that delivery only after a successful exit and both output writes.
An empty queue skips the command.
Use one consumer per subscription because reading a delivery leaves it available to other readers.

In the first terminal, start a fresh server in `relay` and wait for the listening message.

```sh
./server 9000 --count 7 --timeout 30000
```

Run this block in the second terminal in `relay` with an absolute path to `dx` on `PATH`.
Use an editable copy without an existing `receipt.test.dx`.
The operator chooses the executable, its arguments and the environment.
The feed label never becomes a path, an argument or input to the child.
Use only trusted checkouts and programs because [children have host access](../../.claude/skills/dx/references/commands/processes.md#child-processes).

```sh
tool=$(command -v dx)
run_check() {
  queue=$1
  shift
  dx run --allow-connect 127.0.0.1:9000 --allow-run "$tool" --env PATH --env HOME \
    check-change.dx --port 9000 --job-timeout 10000 "$queue" -- "$tool" "$@"
}
printf '%s\n' '(test "total" (= (+ 2 3) 4))' > receipt.test.dx
./worker --port 9000 publish receipt.test.dx
run_check test test receipt.test.dx || test "$?" = 1
./worker --port 9000 next test
# {"id":"/test/1","label":"receipt.test.dx"}
printf '%s\n' '(test "total" (= (+ 2 3) 5))' >| receipt.test.dx
run_check test test receipt.test.dx
run_check lint fmt --check receipt.test.dx
```

The first check reports a failing test.
The same delivery remains pending while you fix it.
The test and formatting checks then acknowledge their own copies.

The HTTP timeout applies to each exchange.
The [child deadline](../../.claude/skills/dx/references/commands/processes.md#limiting-a-childs-lifetime) defaults to 10 seconds.
Each output stream can hold up to 1 MiB.
Exceeding the time or byte limit discards both streams and leaves the delivery pending.

| Exit | Result |
| ---: | --- |
| 0 | The command succeeded and the server confirmed the acknowledgement. |
| 1 | Polling, execution or output failed before acknowledgement. |
| 2 | The arguments were invalid. |
| 3 | The queue was empty. |
| 4 | The command succeeded but acknowledgement was unconfirmed. |

On exit 4, inspect `next` before doing more work.
If the original ID is still pending, acknowledge it with `ack` after verifying the result.
A new ID belongs to another delivery, even when its label is identical.
