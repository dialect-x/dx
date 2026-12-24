# Protocols and host access

[Specification](../../spec.md) · [Direction and open work](index.md#direction-and-open-work) · [Glossary](../glossary.md)

For built core Wasm commands, require explicit grants for each host interface and separate resource limits for files, network destinations and processes.
Native bindings have an independent host-controlled registry.
Inspect and validate the full import set before loading guest-requested libraries or starting a guest.
The [restricted runner](../../.claude/skills/dx/references/commands/grants.md) implements monotonic clock reads, scalar WASI randomness and SQLite version lookup.
Keep grants for this runner separate from the embedded script host.

Keep protocol rules and data transformations in pure dX modules.
A parser consumes data and returns values or typed errors.
A stateful protocol accepts events and returns actions for its caller.
Internal mutation is fine when it stays local.
Pass time, random bytes and other external inputs explicitly.
Exercise the same protocol tests without a network, clock, scheduler or filesystem.

Keep synchronous and asynchronous adapters thin.
They own I/O, scheduling, cancellation, backpressure and resource cleanup.
They pass events to the same protocol implementation.
A transport can supply framing, such as length headers for a pipe or message boundaries for a WebSocket.
Avoid baking a transport into a message codec.

dX commands currently import `wasi_snapshot_preview1` for stream and file I/O.
WasmGC provides the in-memory representation of dX values.
The host supplies network operations.
The current TCP adapter uses a numeric loopback address only.
Name resolution needs an explicit bridge to host services such as [WASI 0.2 hostname lookup](https://github.com/WebAssembly/wasi-sockets/blob/main/wit/ip-name-lookup.wit).
Keep lookup and address permissions independent.
A test that connects to a numeric loopback address should work with lookup disabled.

The proposed sequence starts with messages that work over existing streams.

1. **JSON-RPC 2.0.**
   The pure library handles requests, notifications, success and error replies and batches.
   The client correlates out-of-order replies with outstanding requests.
   The stdin example supplies newline framing.
2. **WebSocket.**
   The pure codec reads and writes frame headers, masks chunks, tracks fragmented messages, streams data and validates Close payloads.
   The closing handshake accepts transport events and returns actions without host access.
   The [frame checks](../../tests/wasm/websocket/frame.dx) compare independent wire bytes, partial headers, role-specific masking and size limits before allocation.
   The [message checks](../../tests/wasm/websocket/message.dx) split UTF-8 scalars across frames with interleaved controls.
   The [closing checks](../../tests/wasm/websocket/close.dx) verify status and reason bytes, simultaneous requests and terminal actions for both endpoints.
   Run `tests/run-wasm.sh websocket` for all three without Node.
   Have the client adapter supply a fresh unpredictable masking key per frame.
   Keep the HTTP upgrade and TLS transport separate.
3. **Network host.**
   The embedded host checks independent outbound and inbound grants for loopback TCP.
   Gate hostname resolution independently.
   Test cancellation and cleanup with deterministic host events.
   Keep the WasmGC target and document what the host must provide before promising network portability.
