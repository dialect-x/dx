# Loopback TCP, message framing and extensions

[Specification](../../spec.md) · [Services and data](index.md#services-and-data) · [Glossary](../glossary.md)

## Loopback TCP

The Linux x86-64 embedded host supports [separate loopback grants](../../.claude/skills/dx/references/commands/processes.md) for connecting and listening.
The [TCP adapter](../../std/tcp.dx) transfers chunks of up to 64 KiB without exposing socket handles.
The EOF-delimited client and server limit each message to 64 KiB.
The [chunked input API](../../.claude/skills/dx/references/standard-library/tcp.md#reading-a-request-in-chunks) permits up to 1 MiB plus 16 KiB per direction.
Its handler can reply before EOF and the host closes the connection after the last reply chunk.
The [server](../../app/serve.dx) accepts a bounded number of requests in sequence and reuses the [shared JSON-RPC handler](../../app/shared/rpc.dx).
Each accept has a timeout and the accepted peer has a separate exchange deadline.
An accept failure ends the listener.
A timed-out or disconnected peer spends its slot and can yield to the next peer when the application opts in.
Run `tests/commands.sh --native tcp listener` to exercise both dX commands, denied ports, timeouts, size checks and port reuse after failures.

## HTTP message framing

The [incremental HTTP reader](../../.claude/skills/dx/references/standard-library/http.md#http-requests) consumes a bounded HTTP/1.1 request without host access.
It preserves field order and reports the first unconsumed offset in the final chunk.
It accepts one decimal content length or no body and rejects repeated lengths and transfer coding.
The request head allows up to 128 fields and 16 KiB in total.
The server rejects Expect with a final 417 response before waiting for a request body.
The [response writer](../../.claude/skills/dx/references/standard-library/http.md#http-responses) encodes one final reply with a calculated length and connection close.
It checks the supplied fields, suppresses payloads for HEAD and rejects content for 204, 205 and 304.
Run `./dx test tests/http.test.dx` for split points, framing and limits.
Run `tests/commands.sh http` to check the [inspector and binary echo command](../../app/http.dx) with an open input pipe.
The [loopback HTTP server](../../app/http-server.dx) reuses the same echo function with one reader per connection.
Run `tests/commands.sh --native listener` to exercise a 1 MiB HTTP request and reply, premature EOF and an exchange that times out while data is still arriving.

## URL, UUID and hexadecimal codecs

[URL components and query fields](../../.claude/skills/dx/references/standard-library/http.md) use strict UTF-8 decoding and preserve source offsets on failure.
The [query command](../../app/query.dx) and the HTTP server’s `/query` endpoint share form normalization.
The [UUID command](../../app/uuid.dx) formats UUIDs in canonical or compact form.
[Hexadecimal encoding](../../.claude/skills/dx/references/standard-library/bytes.md#hexadecimal-bytes) also supplies the compiler’s SHA-256 formatting.
Run `tests/commands.sh codec` for command examples and `tests/commands.sh --native listener` for the endpoint.

## Embedded text extension

The [text extension](../../app/extension.dx) applies a host-independent edit to a UTF-8 document.
The [example host](../../app/extension-host.c) checks the import-free interface before instantiation and enforces the [buffer and execution limits](../../.claude/skills/dx/references/wasm-interop/components.md#embedded-text-extension).
Run `tests/commands.sh --native extension` to exercise the host with dX and independently assembled Wasm modules.
