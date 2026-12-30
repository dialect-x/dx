# Typed validation and structured diagnostics

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `std/validation` to check application rules on typed inputs from any source.
The [configuration command](https://github.com/dialect-x/app/blob/main/app/check-config.dx) uses [JSON decoding](decoding.md) for structure and validation for acceptable hosts and ports.

```dx
(import std/validation :as v)

(struct Config [(ports (array/T i32/T))])

(fn ports [] (v/T Config)
  (v/field "ports" (lambda [config] (get config ports))
    (v/each (v/between 1 65535 "invalid port"))))

(test "identify the rejected port"
  (let/* [
    (check (ports))
    (value (new Config (array/literal _ 443 0)))]
    (and
      (! (v/accepts check value))
      (match (v/try-check check value)
        ((Err {issues (:array {path (:array (Field "ports") (Index 1)) reason "invalid port"})}) true)
        (_ false)))))
```

Build a `(v/T A)` with `(v/rule reason predicate)` or `(v/between low high reason)` for inclusive ordered bounds.
`v/field` projects a record field and records its supplied name.
`v/each` stops at the first failing array element.
`v/optional` accepts `None` and checks the payload of `Some`.
Use deterministic callbacks that leave their inputs unchanged.

`v/all` and `v/any` snapshot an array of rules and evaluate in order.
The first failure stops `all` and the first success stops `any`.
An empty `all` accepts every value and an empty `any` fails.
When an alternative succeeds, earlier failures from that choice disappear.

Use `v/collect` for independent requirements and `v/collect-each` for independent array elements.
They require every check to succeed and retain issues in rule and index order.
Like `v/all`, `v/collect` snapshots the supplied rules.
Group dependent checks with `v/all` inside a collection when a later predicate requires a previous one to pass.

```dx
(import std/validation :as v)

(test "report two bad ports and keep the original indices"
  (let check (v/collect-each (v/between 1 65535 "invalid port"))
    (match (v/try-check check (array/literal _ 0 443 70000) :limit 2)
      ((Err {issues (:array {path (:array (Index 0))} {path (:array (Index 2))}) truncated false}) true)
      (_ false))))
```

`v/accepts` returns a boolean.
`v/try-check` returns the original value on success or a `v/Error` on failure.
The error retains up to eight issues across all nested checks by default.
Pass `:limit 2` to keep only the first two.
A nonpositive limit suppresses all issues.
The `truncated` field indicates whether any issues were omitted.
Filling the last slot leaves `truncated` false until another issue is omitted.
A collecting group can stop on its first failure after truncation.
Alternatives still run until one succeeds or all have failed.
Field names are quoted in the displayed path and reasons appear verbatim.
Keep sensitive data out of reasons.

Use `v/root-error` for a single problem with the entire input, such as a file read failure.

Use `(text/= (v/diagnostics rule value) "")` as a [test assertion](../commands/tests.md).
The helper returns empty text on success and a JSON report on failure.
It accepts the same `:limit` as `v/try-check`.

Pass a `v/Error` to `json/write` for a report with `issues` and `truncated`.
Each issue includes a `reason` and a `path` containing strings for fields and numbers for indices.
`v/of-json-error` converts a `json/DecodeError` to a single issue, retaining missing field names and omitting rejected tokens.
Custom reasons remain visible.
Pass `(get issue path)` to [`json-pointer/of-tokens`](json-pointer.md#build-a-pointer) to build a JSON Pointer, including the name of a missing field.

The configuration command accepts `--json` to write an empty report to stdout on success or an error report to stderr with exit status 1 on failure.
Input and syntax failures use an empty path.
Decoding stops on the first structural error before independent checks begin.

## Structured diagnostics

Use `std/diagnostic` to process a lazy stream of `Success` and `Failed` outcomes independently of the output destination.
A failure carries a path and a [validation error](validation.md).
Pass a callback to `diagnostic/process` to collect or render its events.
Each failure is emitted before progress for that operation.
The returned `Counts` contains `processed` and `failed` totals.
Use `diagnostic/advance` to update a count snapshot manually.

```dx
(import std/diagnostic :as d)
(import std/iter)
(import std/validation :as v)
(import std/vector)

(test "two operations produce one failure and a final count"
  (let/* [
    (input (array/literal d/Outcome
      (variant _ Success)
      (variant _ Failed "a.json" (v/root-error "invalid JSON"))))
    (out ((vector/create d/T)))
    (counts (d/process "scan" (iter/of-array input)
      (lambda [event] (vector/push out event)) :every 10))]
    (and
      (= (get counts processed) 2)
      (= (get counts failed) 1)
      (= (vector/length out) 2))))
```

Progress is disabled by default.
A positive `:every` emits a progress event at each multiple and one final count unless the last multiple already reported it.
An empty phase emits a zero count when progress is enabled.
Use `:stop true` for operations such as file replacement that must leave the next item unread after a failure.

Use `text/of` for terminal output or `json/write` for lossless structured events.
The [directory commands](https://github.com/dialect-x/app/blob/main/app/README.md#directory-diagnostics-and-progress) send both formats to stderr.
