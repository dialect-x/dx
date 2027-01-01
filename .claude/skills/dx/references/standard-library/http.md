# URLs, HTTP requests and responses

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `url/split-target` on a validated HTTP request target before decoding.
It keeps an escaped question mark inside the path and distinguishes an absent query from an empty one.
Split a path into segments before calling `url/decode-component` so an encoded slash stays in its segment.
`url/encode-component` leaves ASCII letters, digits and `-._~` unchanged and percent-encodes other UTF-8 bytes.
Component decoding preserves a literal plus sign.
In the development command, use `dx lint --rule encoding --explain FILE` to [trace a component that was escaped twice](../../../../../docs/guide/cli.md#encode-a-url-component-once) through `try/result`.

`url/read-query` takes the raw form data without a leading question mark.
It separates fields at ampersands and splits each field at its first equals sign before decoding.
It preserves repeated names and their order, skips empty segments and assigns a bare name an empty value.
In form data a plus sign represents a space and `%2B` represents a plus sign.
The reader validates the raw UTF-16 of each field before decoding its name and value.
An error in an earlier field takes precedence over malformed text in a later one.
Malformed escapes and invalid UTF-8 return errors with zero-based offsets in the original UTF-16 input.

```dx
(import std/url)
(import std/text)

(test "form normalization preserves duplicate fields"
  (match (url/read-query "tag=dX&tag=a%2bb&title=one%20two&empty")
    ((Ok fields)
      (match (url/write-query fields)
        ((Ok s) (text/= s "tag=dX&tag=a%2Bb&title=one+two&empty="))
        (_ false)))
    (_ false)))
```

The [query command](https://github.com/dialect-x/app/blob/main/app/query.dx) and the [server’s /query handler](../../../../../examples/shared/http-route.dx) use the same normalization function.

## HTTP requests

Import [std/http](../../../../../std/http.dx) to read one HTTP/1.1 request from byte chunks.
Create an `http/reader` for each request and call `http/feed` with the reader and the next byte array.
The reader copies input as it consumes it, so a producer can reuse its buffer.

- `(Ok (More))` consumes the entire chunk and asks for more.
- `(Ok (Complete request next))` returns the request and the first unconsumed byte offset in this chunk.
  Pass the suffix starting at `next` to a new reader for the next request.
- `(Err error)` ends parsing.
  Stop reading the stream on malformed or ambiguous input.

Use `(http/header-values message "X-Id")` to collect matching field values in wire order.
The `http/Headers` trait supplies an ordered array of fields for both `http/Request` and `http/Response`.
The lookup ignores ASCII case in names and returns an empty array for an absent field.
Duplicate and empty values stay separate.
The request retains the original spelling of the method, target and field names.

Use `http/content-type` for a single media type.
It returns `(result/T http/MediaType http/MediaTypeError)`.
The type/subtype and parameter names are lowercase.
Values retain their case after removing quotes and decoding backslash escapes.
The parser accepts up to 128 parameters in a field of up to 16 KiB.
It distinguishes `Missing`, `Repeated`, `Malformed`, `(RepeatedParameter name)` and `Limit`.
A comma-separated list or a parameter without a value is malformed.

```dx
(import std/http)

(test "read a response media type"
  (let fields (array/literal http/Header
    (new http/Header "content-type" "Application/JSON; Charset=\"UTF-8\""))
    (match (http/content-type (new http/Response 200 fields (byte-array/literal)))
      ((Ok {name "application/json" parameters (:array {name "charset" value "UTF-8"})}) true)
      (_ false))))
```

Call `http/finish` at EOF to detect an `Incomplete` request.
It succeeds after completion.
Feeding a finished or failed reader returns `Closed`.

The reader accepts a strict subset of [HTTP/1.1 message syntax](https://www.rfc-editor.org/rfc/rfc9112.html#section-2).
Use CRLF, ASCII headers and an origin-form path with an optional query.
The target preserves percent escapes.
CONNECT, absolute URLs, asterisk targets and fragments are unsupported.
Supply one Host containing letters, digits, dots or hyphens with an optional decimal port through 65535.
IPv6 literals are unsupported.
Applications must still validate the destination and routing policy.

The 16 KiB head limit includes the request line and final blank line.
A separate limit of 128 fields including Host bounds the number of header objects.
Exceeding either limit returns `HeaderLimit`.
The reader rejects `Expect` at the end of the head with `UnsupportedExpectation`.
The example sends [417 Expectation Failed](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.1.1) immediately so the client can retry without waiting for an interim reply.
Headers retain their order and original spelling with spaces and tabs trimmed around values.
A single decimal Content-Length bounds the binary body to 1 MiB.
An absent length means zero.
The reader rejects all Transfer-Encoding fields, duplicate lengths and comma-separated lengths.

Use `http/write-request` to encode a typed request for a single exchange.
Supply exactly one Host field and omit framing fields.
The writer preserves the supplied header order, adds Connection and Content-Length and copies the binary body.
It accepts up to 126 supplied fields and rejects Expect, reserved framing fields and malformed methods, targets or authorities with `http/WriteError`.

```dx
(import std/http)

(test "write and read one HTTP request"
  (let fields (array/literal http/Header (new http/Header "Host" "localhost:9000"))
    (match (http/write-request (new http/Request "POST" "/echo" fields (byte-array/literal 0 255)))
      ((Ok data)
        (match (http/feed (http/reader) data)
          ((Ok (Complete {method "POST" target "/echo" body (:bytes 0 255)} used))
            (= used (byte-array/length data)))
          (_ false)))
      (_ false))))
```

Try the [first-request inspector](../../../../../examples/http.dx) with a binary-safe input pipe.

```sh
printf 'POST /upload HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\nabc' | ./dx run examples/http.dx
```

It prints `POST /upload 3 bytes` as soon as the third byte arrives.
The [loopback HTTP server](../../../../../examples/http-server.dx) feeds the same reader from [TCP chunks](tcp.md#reading-a-request-in-chunks).

## HTTP responses

Call `(http/write-response method status body :headers fields)` for one final HTTP/1.1 reply.
The result is `(result/T byte-array/T http/WriteError)`.
The writer copies the body, preserves header order and adds `Connection: close`.
The caller must close the transport after sending the reply.

```dx
(import std/http)
(import std/text)
(import std/utf8)

(test "HEAD reports the GET size without sending the body"
  (match (http/write-response "HEAD" 200 (byte-array/literal 65 66)
    :headers (array/literal http/Header (new http/Header "Content-Type" "text/plain")))
    ((Ok data)
      (match (utf8/decode data)
        ((Ok s) (text/= s "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n"))
        (_ false)))
    (_ false)))
```

Use a method token other than CONNECT and a status from 200 through 599.
The [content length](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6) counts bytes in the supplied representation.
Pass an empty body for 204, 205 and 304.
The writer omits Content-Length for 204 and 304 and sends zero for 205.
The complete head can occupy up to 16 KiB and the representation up to 1 MiB.
The 128-field limit includes Connection and any generated Content-Length field.

Omit `:headers` for no extra fields.
Field names must be nonempty HTTP tokens and values can contain printable ASCII and horizontal tabs.
`InvalidField` identifies the first malformed field by zero-based index.
`ReservedField` identifies a caller-supplied Content-Length, Transfer-Encoding, Connection, Keep-Alive, Proxy-Connection, Trailer or Upgrade field regardless of case.

Call `(http/read-response method bytes)` on one complete HTTP/1.1 reply.
The result is `(result/T http/Response http/Error)`.
The response contains the numeric status, ordered headers and a copy of the binary body.
Pass the original method because HEAD can advertise a length without transmitting a body.

```dx
(import std/http)

(test "read a complete binary response"
  (match (http/write-response "POST" 200 (byte-array/literal 0 255))
    ((Ok data)
      (match (http/read-response "POST" data)
        ((Ok {status 200 body (:bytes 0 255)}) true)
        (_ false)))
    (_ false)))
```

The reader accepts one final status from 200 through 599 and applies the writer’s head, field and length limits.
It rejects CONNECT, transfer coding and repeated Content-Length fields.
Ordinary replies need one decimal Content-Length.
HEAD and 304 can omit it or advertise a length without sending bytes.
A 204 must omit the field and a 205 must declare zero.
A short reply yields `Incomplete` and any bytes after the expected body yield `TrailingBytes`.
Call `(http/exchange request transfer)` to send a typed request and read a single final reply.
The callback receives the encoded bytes once and returns `(result/T byte-array/T E)`.
The result type is `(result/T http/Response (http/ExchangeError E))`.
An `Encode` error prevents the call, `Transport` preserves the callback error and `Decode` reports a malformed response.
The caller decides how to handle HTTP status codes and whether to retry.
The [example client](../../../../../examples/shared/http-client.dx) supplies `tcp/exchange-loopback` as its transport.
Tests can pass an in-memory function.

```dx
(import std/http)

(test "a valid busy response reaches the caller"
  (let/* [
    (fields (array/literal _ (new http/Header "Host" "local")))
    (request (new http/Request "GET" "/status" fields (byte-array/literal)))]
    (match (http/exchange request (lambda [_] (http/write-response "GET" 503 (byte-array/literal))))
      ((Ok {status 503}) true)
      (_ false))))
```

The [JSON-RPC client](../../../../../examples/request.dx) uses `--http` to check framing, status and the JSON media type before decoding the reply.

Run the [stream example](../../../../../examples/http.dx) with `--mode echo` to send the first request body back as binary data.

```sh
printf 'POST / HTTP/1.1\r\nHost: localhost\r\nContent-Length: 3\r\n\r\nabc' | ./dx run examples/http.dx --mode echo
```

Use `--mode replay` to send the first complete request through the loopback server’s router without granting network access.
The command writes the raw response and exits successfully even for an application error such as HTTP 400.
Malformed or incomplete HTTP input instead produces a diagnostic on stderr and exit status 1.

```sh
printf 'GET /query?a=x%%20y&a=z HTTP/1.1\r\nHost: localhost\r\n\r\n' | ./dx run examples/http.dx --mode replay
```

The response body is `a=x+y&a=z`.
With no mode or with `--mode summary`, the command prints the method, target and body size.
