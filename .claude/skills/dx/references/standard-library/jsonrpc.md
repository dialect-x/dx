# JSON-RPC requests and responses

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Request, response, ID, parameter and error types implement [typed JSON encoding](json.md#typed-json-encoding).
Their encoders preserve the protocol distinction between an omitted field and explicit null.
For example, `json/of` can encode an array of requests for a batch.

Import `std/jsonrpc` as `rpc` for the [JSON-RPC 2.0](https://www.jsonrpc.org/specification) client and server library.
The [implementation](../../../../../std/jsonrpc.dx) has no host dependencies.
Give `rpc/handle` one complete message as text and a handler.
The [echo command](../../../../../support/app/jsonrpc.dx) handles the transport separately using one message per line.
The [TCP service](../../../../../support/app/serve.dx) and [HTTP router](../../../../../support/app/shared/http-route.dx) use the same [handler](../../../../../support/app/shared/rpc.dx).

Send one UTF-8 document or batch to `POST /rpc` with `Content-Type: application/json`.
The [shared check](../../../../../support/app/shared/json-http.dx) accepts a UTF-8 charset parameter and ignores other well-formed parameters.
Missing or unsupported media types and unsupported charsets produce 415.
Repeated or malformed Content-Type fields produce 400.
The HTTP example returns 200 with JSON for protocol results and errors, including malformed JSON.
Notifications and notification-only batches produce 204 without a body.
Invalid UTF-8 produces 400 and other methods produce 405 with `Allow: POST`.

```lisp
(import std/json)
(import std/jsonrpc :as rpc)
(import std/option)
(import std/result)

(fn describe [(request rpc/Request)] (result/T json/T rpc/Error)
  (variant result/T Ok (variant json/T String (get request method))))

(fn respond [(message text/T)] (result/T (option/T text/T) json/WriteError)
  (rpc/handle message describe))
```

`rpc/Handler` accepts one `rpc/Request` and returns `(result/T json/T rpc/Error)`.
An `rpc/Error` has an i32 code, text message and optional JSON data.
Keep the `rpc.` method prefix for protocol extensions.
The reader preserves method spelling and the handler decides which methods are available.

A valid notification reaches the handler but produces no response, even on a handler error.
For batches, the handler runs in input order.
Replies omit notifications.
A batch with no replies yields `Ok None`.
An empty batch yields a single invalid-request response.
Malformed JSON and invalid requests produce wire errors with codes −32700 and −32600 respectively and a null ID.
Only serialization failures such as a cyclic handler result produce `Err` from `rpc/handle`.

## Reading and writing individual messages

`(rpc/read-request value)` takes a `json/T` and returns `(result/T rpc/Request rpc/RequestError)`.
It accepts an object with `"jsonrpc":"2.0"` and a string method.
A repeated protocol field is rejected, including a duplicate spelled with JSON escapes.
Other top-level fields are ignored.

| Request field | Type | Meaning |
|---|---|---|
| `method` | `text/T` | Case-sensitive method name |
| `params` | `(option/T rpc/Params)` | Omitted, `Positional` JSON array or `Named` array of JSON members |
| `id` | `(option/T rpc/Id)` | Omitted, `Null`, `String` or `Number` with the original numeric token |

Match `ExpectedObject`, `InvalidVersion`, `InvalidMethod`, `InvalidParams`, `InvalidId` or `(Duplicate key)` on rejection.
Only an omitted ID makes `(rpc/is-notification request)` true.
An explicit null ID requires a reply.

Construct a notification with `(new rpc/Request {method "ping"})`.
To request a reply with a null ID, use `(new rpc/Request {method "ping" id (variant rpc/Id Null)})`.
The `params`, `id` and error `data` fields use [optional field syntax](../types/fields.md#optional-fields).
For example, `(new rpc/Error {code -32601 message "Method not found"})` omits the data member.

Use `rpc/write-request` to serialize a request.
`(rpc/reply request outcome)` returns an optional `rpc/Response` with the original ID and a typed outcome.
`rpc/write-response` serializes exactly one of `result` or `error`.
Both writers return `(result/T text/T json/WriteError)`.
Numeric IDs never pass through a floating-point conversion.

## Reading responses

`(rpc/read-response value)` takes a `json/T` and returns `(result/T rpc/Response rpc/ResponseError)`.
An outer `Err` describes a malformed response.
For a valid response inspect `(get response outcome)`.
It contains `Ok` with a JSON value, including JSON null, or `Err` with a remote `rpc/Error`.
The response ID is required, including when it is null.

The reader checks for exactly one of `result` and `error`, rejects duplicate protocol fields and ignores extensions.
A remote error requires a signed i32 integer token and a string message.
Decimal points, exponents and out-of-range codes produce `InvalidCode`.
Omitted `data` becomes `None` and explicit null becomes `Some` containing JSON null.

`(rpc/read-batch value)` requires a nonempty JSON array.
It returns the decoded responses in wire order, or a `rpc/BatchError` of `ExpectedArray`, `EmptyBatch` or `(InvalidItem index error)`.
The zero-based index identifies the first malformed response.
Neither reader changes pending requests.

## Read either direction on one connection

Use `(rpc/read-message value)` when the same peer can send requests, notifications and responses.
It takes one parsed JSON object and returns `(result/T rpc/Message rpc/MessageError)`.
A top-level `method` selects `read-request`.
All other objects go to `read-response`.
Match `(Request call)` or `(Response reply)` on success.

```dx
(import std/json)
(import std/jsonrpc :as rpc)

(test "a notification can arrive while a call is pending"
  (let/* [
    (pending ((rpc/pending text/T)))
    (id (variant rpc/Id String "007"))
    (request (new rpc/Request {method "lookup" id id}))
    (update (json/of (new rpc/Request {method "update"})))
    (answer (json/of (new rpc/Response id (variant _ Ok (variant _ Null)))))]
    (and
      (match (rpc/track pending request "job") ((Ok _) true) (_ false))
      (match (rpc/read-message update)
        ((Ok (Request call)) (rpc/is-notification call))
        (_ false))
      (= (rpc/pending-count pending) 1)
      (match (rpc/read-message answer)
        ((Ok (Response reply)) (match (rpc/complete pending reply) ((Some "job") true) (_ false)))
        (_ false))
      (= (rpc/pending-count pending) 0))))
```

A `method` alongside `result` or `error` produces `Ambiguous` before either reader runs.
Even a null value counts as present.
A non-object, including a batch, produces `ExpectedObject`.
Otherwise `(InvalidRequest cause)` and `(InvalidResponse cause)` preserve the selected reader’s diagnostic.
Call [`json/check-unique`](json.md) first if your protocol rejects duplicate keys throughout a document.

## Matching replies to requests

Create one `((rpc/pending Context))` per connection.
`Context` is any caller-chosen type, such as a record holding the original operation.
`rpc/pending-count` reports the number outstanding.
The tracker performs no I/O.

- `(rpc/track pending request context)` registers the context for the request ID.
  A notification, invalid numeric token or duplicate outstanding ID returns `Err` with `Notification`, `InvalidId` or `DuplicateId` and leaves the tracker unchanged.
- `(rpc/complete pending response)` returns `Some context` for a matching success or remote error and removes that entry.
  Unknown and already completed IDs return `None`.
- `(rpc/cancel pending id)` removes a registration and returns the same optional context.
  Use it when sending fails or a call times out.
  Cancellation is local to the tracker.

IDs compare by variant and exact payload.
The string `"1"` and numeric tokens `1`, `1.0` and `1e0` are distinct.
Prefer unique string IDs for interoperability.
A null ID can also occur on a protocol error with no identifiable request.
Avoid reusing an ID while a delayed reply could still arrive.
