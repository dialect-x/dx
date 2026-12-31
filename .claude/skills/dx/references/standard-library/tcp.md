# TCP, serving requests and processes

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import [std/tcp](../../../../../std/tcp.dx) for one synchronous request and reply on `127.0.0.1`.
Call `(tcp/exchange-loopback port bytes :timeout-ms 1000)` with a packed byte array.
The result type is `(result/T byte-array/T tcp/Error)`.
A successful reply owns its bytes across subsequent calls.

The [host grant](../commands/processes.md) selects one port.
The host sends the request, closes the write side and reads until EOF.
Both directions allow zero through 65,536 bytes.
The timeout defaults to 1,000 milliseconds and accepts 1 through 30,000.
One monotonic deadline covers connection establishment, writes and reads, including the final EOF.
A partial reply is discarded on failure.

Match `Denied`, `InvalidArgument`, `RequestLimit`, `ReplyLimit`, `Timeout` or `(Host n)` for an operating system error number.
After a timeout the peer may already have handled the request.
Only retry operations that are safe to repeat.

## Serving requests

Call `(tcp/serve-loopback port handler :count 2 :timeout-ms 5000)` to serve two clients in sequence.
The handler receives a fresh `byte-array/T` and returns `(result/T byte-array/T E)`.
It can return an empty array for a notification.
The optional `:ready` callback takes no arguments and runs once after the listener opens.
See the [JSON-RPC server](../../../../../examples/serve.dx) for a complete example.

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
The [JSON-RPC](../../../../../examples/serve.dx) and [HTTP](../../../../../examples/http-server.dx) commands both report that peer failure on stderr.
A final peer failure, a timeout during accept or an error from the handler still ends the call.
Even if the handler returns a `tcp/Error` of its own, that value stays inside `Handler`.

## Reading a request in chunks

Call `(tcp/serve-chunks-loopback port init step)` for a protocol that can identify a complete request before EOF.
The same `:ready`, `:count`, `:timeout-ms` and `:on-peer-error` options and `tcp/ServeError` result apply.
The [HTTP server](../../../../../examples/http-server.dx) passes `http/reader` as `init` so every accepted peer starts with fresh state.

The callback type `(tcp/Step S E)` takes the state and a fresh byte array and returns `(result/T (option/T byte-array/T) E)`.
Chunk boundaries have no protocol meaning.

- Return `(Ok (None))` to wait for another chunk.
- Return `(Ok (Some bytes))` to send one reply and close the peer immediately.
- Return `(Err error)` to stop serving and report a handler error.

When a client waits for an acknowledgement before sending the rest of its request, call `(tcp/send-interim bytes)` inside the step.
Send a nonempty response and check the result before returning `(Ok (None))` for another read.
Interim writes and the final response share the byte limit and exchange deadline.
The [WebSocket listener](../../../../../tools/service/rest.dx) sends the upgrade and any pongs this way.

An empty input chunk signals EOF.
Asking for another chunk at EOF returns `(Transport (InvalidArgument))`.
To keep serving after a malformed request, return a protocol error reply such as HTTP 400.
A single response can span several writes.

Each chunk contains up to 65,536 bytes.
The total per direction is limited to 1,064,960 bytes, enough for the HTTP reader’s 16 KiB head and 1 MiB body.
The entire exchange shares one deadline even if the peer keeps sending bytes.
The HTTP example still requires fixed-length framing and does not implement HTTP chunked transfer coding.

## Processes

Use [process/run and process/shell](../commands/processes.md#child-processes) for synchronous host commands.
Use [process/capture-input](../commands/processes.md#capturing-stdout) to send binary stdin and collect bounded stdout.
A process grant gives the chosen executable access to the host as the current user.
