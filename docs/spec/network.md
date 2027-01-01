# Loopback TCP, message framing and extensions

[Specification](../../spec.md) · [Services and data](index.md#services-and-data) · [Glossary](../glossary.md)

## Loopback TCP

On Linux amd64, Linux ARM64 and Apple Silicon macOS the embedded host supports [separate loopback grants](../../.claude/skills/dx/references/commands/processes.md) for connecting and listening.
The [TCP adapter](../../std/tcp.dx) transfers chunks of up to 64 KiB without exposing socket handles.
The EOF-delimited client and server limit each message to 64 KiB.
The [chunked input API](../../.claude/skills/dx/references/standard-library/tcp.md#reading-a-request-in-chunks) permits up to 1 MiB plus 16 KiB per direction.
Its handler can reply before EOF and the host closes the connection after the last reply chunk.
A handler can use `tcp/send-interim` to acknowledge a protocol upgrade before reading a second message from the same peer.
The host counts those bytes against the same reply limit and leaves the exchange deadline unchanged.
The [server](../../examples/serve.dx) accepts a bounded number of requests in sequence and reuses the [shared JSON-RPC handler](../../examples/shared/rpc.dx).
Each accept has a timeout and the accepted peer has a separate exchange deadline.
A client that leaves before the host accepts its connection uses no slot and the host keeps waiting until the same deadline.
Any other accept failure ends the listener.
A timed-out or disconnected peer spends its slot and can yield to the next peer when the application opts in.
The JSON-RPC and HTTP servers both report the failure on stderr and continue if a slot remains.
A timeout on the last connection or a handler error ends the call.
The [release project](../../tests/release-project.sh) tests a native HTTP server, a script client and listener timeouts on all three platforms.
Run `tests/commands.sh --native tcp listener` to exercise both dX commands, denied ports, timeouts, size checks and port reuse after failures.
Use `tests/commands.sh --native service` for the [service commands](../guide/service.md), including an independent client that waits for the WebSocket upgrade and the pong between text fragments.
The [same checks](../../tests/commands/service.sh) run against the extracted launcher with the native host.
They cover a loose file, a copied project and a Git dependency after disconnecting its origin.
The locked project keeps its manifest and lock unchanged and both Git and Node are blocked when the service starts.

## HTTP message framing

The [incremental HTTP reader](../../.claude/skills/dx/references/standard-library/http.md#http-requests) consumes a bounded HTTP/1.1 request without host access.
It preserves field order and reports the first unconsumed offset in the final chunk.
It accepts one decimal content length or no body and rejects repeated lengths and transfer coding.
The request head allows up to 128 fields and 16 KiB in total.
The server rejects Expect with a final 417 response before waiting for a request body.
The [response writer](../../.claude/skills/dx/references/standard-library/http.md#http-responses) encodes one final reply with a calculated length and connection close.
It checks the supplied fields, suppresses payloads for HEAD and rejects content for 204, 205 and 304.
The [client exchange](../../.claude/skills/dx/references/standard-library/http.md#http-responses) validates a request before invoking the supplied byte transport once.
It uses the original method when decoding the reply and preserves any valid status.
Run `./dx test tests/http.test.dx` for split points, framing, limits and transport errors.
Run `tests/commands.sh http` to check the [inspector and binary echo command](../../examples/http.dx) with an open input pipe.
The [loopback HTTP server](../../examples/http-server.dx) reuses the same echo function with one reader per connection.
Run `tests/commands.sh --native listener` to exercise a 1 MiB HTTP request and reply, premature EOF and an exchange that times out while data is still arriving.

## URL, UUID and hexadecimal codecs

[URL components and query fields](../../.claude/skills/dx/references/standard-library/http.md) use strict UTF-8 decoding and preserve source offsets on failure.
The [query command](https://github.com/dialect-x/app/blob/main/app/query.dx) and the HTTP server’s `/query` endpoint share form normalization.
The [UUID command](https://github.com/dialect-x/app/blob/main/app/uuid.dx) formats UUIDs in canonical or compact form.
[Hexadecimal encoding](../../.claude/skills/dx/references/standard-library/bytes.md#hexadecimal-bytes) also supplies the compiler’s SHA-256 formatting.
Run the [application command checks](https://github.com/dialect-x/app/blob/main/tests/codec.sh) for command examples and `tests/commands.sh --native listener` for the endpoint.

## Embedded text extension

The [text extension](../../examples/extension.dx) applies a host-independent edit to a UTF-8 document.
The [example host](../../examples/extension-host.c) checks the import-free interface before instantiation and enforces the [buffer and execution limits](../../.claude/skills/dx/references/wasm-interop/components.md#embedded-text-extension).
Without options it reads one document through EOF and reports a failure on standard error with status 1.

In a current checkout, [`--stdio`](../guide/wasm.md#edit-several-documents) compiles and inspects the module once before reading any documents.
Every request gets a new store, instance, memory, globals and fuel budget.
The host copies the complete result before releasing the store.
It flushes a numbered reply after every document and retains no earlier result.

Each request starts with one to seven decimal digits and LF followed by the specified number of bytes.
A zero count sends an empty document.
The input and result each admit at most 65,536 valid UTF-8 bytes.
For lengths from 65,537 through 1,048,576 bytes the host consumes the payload, reports the error and continues with the next request.
An invalid header, a length over 1 MiB or a truncated payload ends the session with the one-based document number on standard error and status 1.

A successful reply is `N ok SIZE` and LF followed by exactly `SIZE` bytes.
A document failure is `N error MESSAGE` and LF with no payload.
In both cases `N` counts from 1.
A complete session ends at EOF between documents with status 0 even if an individual document failed.

A session handles `SIGUSR1` by incrementing the Wasmtime engine epoch.
Each new store sets a deadline one epoch ahead before running any start function.
A guest that reaches an expired deadline reports `Extension cancelled`.
An earlier signal received while the host was idle cannot cancel a later request.
The signal leaves frame reads, writes and compilation alone.
The fuel limit applies even without a signal.

Run `tests/commands.sh extension` to check the [copied guest](../../examples/extension.test.dx) and its declared effects.
The [installation checks](../../tests/release-loop.sh) build the guest after unpacking the tools and after a managed upgrade.
With `--native` they also compile the copied C host and verify recovery after invalid UTF-8.
Run `tests/commands.sh --native extension` to compare separate processes and one session, including [state after traps](../../tests/fixtures/extension-state.wat).
