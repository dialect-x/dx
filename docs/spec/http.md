# HTTP and JSON-RPC

[Specification](../../spec.md) · [Services and data](index.md#services-and-data) · [Glossary](../glossary.md)

The [HTTP listener](../../support/app/http-server.dx) now continues after an accepted peer times out or disconnects while other slots remain.
Both [TCP server functions](../../.claude/skills/dx/references/standard-library/tcp.md#serving-requests) expose opt-in recovery through `:on-peer-error`.
[Loopback tests](../../tests/listener.mjs) cover interrupted reads, late replies, connection resets, callback permissions and port reuse in one guest instance.

The [HTTP header API](../../.claude/skills/dx/references/standard-library/http.md#http-requests) uses `http/Headers` for requests and responses.
The [JSON media-type check](../../support/app/shared/json-http.dx) instantiates the same generic function on both sides of the exchange.
[Client tests](../../tests/tcp.mjs) separate framing errors, unexpected status, media-type failures and invalid JSON.

The [request writer](../../.claude/skills/dx/references/standard-library/http.md#http-requests) validates typed requests and calculates framing before sending any bytes.
Both writers use `http/WriteError`.
The JSON-RPC client supplies Host and Content-Type while the loopback adapter enforces the separate 65,536-byte transport budget.

The [response reader](../../.claude/skills/dx/references/standard-library/http.md#http-responses) accepts one complete fixed-length HTTP/1.1 reply.
The reader and writer count generated fields toward the same 128-field limit.
The [typed client](../../support/app/request.dx) now accepts `--http` for a JSON-RPC call over the bounded loopback exchange.
[Transport checks](../../tests/tcp.mjs) verify the byte count of a Unicode request and reject malformed replies before JSON decoding.

The [HTTP server](../../support/app/http-server.dx) now exposes `POST /rpc` using the [same handler](../../support/app/shared/rpc.dx) as the line command and TCP service.
The [router tests](../../support/app/http-server.test.dx) preserve numeric IDs, notification semantics and UTF-8 byte lengths.
The [listener checks](../../tests/listener.mjs) compare replay and loopback bytes for nine requests using one compiled replay command.

[HTTP replay](../../support/app/http.dx) runs the server router on the first request from stdin without a socket grant.
Use `--mode summary` for the default description, `--mode echo` for binary echo or `--mode replay` for the full router.
[Stream checks](../../tests/commands/http.sh) with `tests/commands.sh http` separate malformed requests from application errors and verify completion before EOF.
[Listener checks](../../tests/listener.mjs) compare the raw response bytes for identical requests over stdin and TCP.

The [HTTP router](../../support/app/shared/http-route.dx) now accepts a complete request independently of TCP framing and returns a complete encoded response.
[Application tests](../../support/app/http-server.test.dx) exercise query normalization, malformed input, HEAD responses and escaped delimiters without a listener.
The self-host suite checks that the inferred host effect set of `route` is empty.

## JSON-RPC

The [JSON-RPC handler](../../support/app/shared/rpc.dx) can reuse one document index across an array of selectors.
It bounds query count, total selector length and total matches before returning results in request order.
Run `tests/commands.sh selector-rpc` for [JSON-RPC selector comparisons](../../tests/commands/selector-rpc.sh) without Node.
The [dX queries](../../tests/fixtures/rpc-query.dx) check individual and batched UTF-16 spans, repeated selectors and the first successful request after a rejected batch.

The [patch preview](../../support/app/shared/rpc.dx) accepts `dx/replace` with a selector, source and literal replacement form.
It returns original UTF-16 spans and one replacement string after checking the edited syntax and output length.
For simultaneous changes, `dx/patch` accepts a patch expression and the original document.
It returns a `replacements` array and source-ordered `[start, end, index]` triples in `edits`.
Each index selects a replacement string for that original half-open UTF-16 range.
The first slots follow rule order and retain literal replacements even for unmatched rules.
Removals, unmatched rewrites and unmatched splices use empty strings.
A [rewrite or splice](../../.claude/skills/dx/references/commands/patch-api.md#preview-an-unsaved-buffer) places its first rendered replacement in its rule’s slot and appends each additional result in source order.
The handler bounds rule count, selector length, expression size, total matches and edited length before returning a preview.
The [dX replacement checks](../../tests/fixtures/rpc-replace.dx) cover comments around the replacement, literal `(:use 1)` forms and oversized results.
The [replay client](../../tests/fixtures/rpc-edit.dx) applies service spans backwards and checks the result against `dx select --write`.
[Batch comparisons](../../tests/fixtures/rpc-patch.dx) verify each replacement index, including slots for rules that match nothing.
The service must preserve comments and line endings when a splice reuses a range of children.

The [JSON-RPC handler](../../support/app/shared/rpc.dx) now answers `dx/select` queries on supplied source over standard streams, loopback TCP and HTTP.
The reply contains only match spans so nested matches never duplicate source text.
