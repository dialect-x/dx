# Options and results

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

## Checking a tag

Use `option/is-some` or `option/is-none` to check presence and `result/is-ok` or `result/is-err` to check the outcome of an operation.
Only the outer tag matters.
Match the value when you need its payload.

```dx
(import std/option)
(import std/result)

(test "a successful lookup can contain a missing value"
  (let/* [
    (missing (variant (option/T i32/T) None))
    (cached (variant option/T Some missing))
    (reply (variant (result/T (option/T i32/T) text/T) Ok missing))]
    (and
      (option/is-some cached)
      (option/is-none missing)
      (result/is-ok reply)
      (! (result/is-err reply)))))
```

## Choosing a default

Use `option/value-or` and `result/value-or` for a default you already have.
Both arguments are evaluated on every call.
Use `value-or-else` when computing the default takes work or has effects.
The option callback takes no arguments.
The result callback receives the error and returns a plain success value.
Use `result/or-else` when recovery can itself fail.

```dx
(import std/option)
(import std/result)

(fn port [(configured (option/T (result/T i32/T bool/T)))] i32/T
  (result/value-or-else
    (option/value-or-else configured (lambda [] (variant _ Ok 8080)))
    (lambda [retry] (if retry 8000 0))))

(test "missing and invalid settings use different defaults"
  (and
    (= (port (variant _ None)) 8080)
    (= (port (variant _ Some (variant _ Err true))) 8000)
    (= (port (variant _ Some (variant _ Ok 9000))) 9000)))
```

Only the callback body is lazy.
Put the work inside the lambda.
In `(option/value-or-else input (make-fallback))`, the call to `make-fallback` always runs after evaluating `input`.
The returned function runs once for `None` and never for `Some`.

Use `option/or-else` when the next lookup can also miss.
Its fallback has type `(-> (option/T Item))`.
A present value keeps the original option, including when the payload is false, zero or itself absent.
A miss calls the fallback once and returns its option.
Use `option/value-or` at the end to choose a plain default.

```dx
(import std/map)
(import std/option)

(fn port [(override (option/T i32/T)) (settings (map/T text/T i32/T))] i32/T
  (option/value-or
    (option/or-else override (lambda [] (map/get settings "port")))
    8080))

(test "an explicit port takes priority over the configuration"
  (let settings ((map/create text/T i32/T))
    (and
      (= (port (variant _ None) settings) 8080)
      (do (map/put settings "port" 9000)
        (= (port (variant _ None) settings) 9000))
      (= (port (variant _ Some 0) settings) 0))))
```

## Mapping a payload

Use `option/map` for a callback returning a plain value and `option/and-then` for one returning an option.
Both propagate `None` without calling the callback.

Use `option/try-map` when an optional input can be invalid.
It returns `Ok None` for a missing input and calls the transform once for a present one.
A successful reply becomes `Ok (Some value)` and an error keeps its payload.
The [log filter](https://github.com/dialect-x/app/blob/main/app/log-filter.dx) uses this distinction for its optional timestamp bounds.

```dx
(import std/option)
(import std/result)
(import std/timestamp)

(fn parse [(input (option/T text/T))] (result/T (option/T timestamp/T) timestamp/Error)
  (option/try-map input timestamp/try-parse))

(test "an optional timestamp can be missing, valid or malformed"
  (and
    (match (parse (variant _ None)) ((Ok (None)) true) (_ false))
    (match (parse (variant _ Some "1970-01-01T00:00:00Z")) ((Ok (Some _)) true) (_ false))
    (result/is-err (parse (variant _ Some "yesterday")))))
```

Use `result/map` to change the success type and preserve the error payload.
The callback can infer its parameter from the input result, as in `(result/map value (lambda [x] (> x 0)))`.

## Converting between options and results

Import `std/result` for `(result/T T E)`.
Construct an `Ok T` or an `Err E` with `variant`.
`result/value-or` returns the success payload or the supplied fallback.
`option/of-result` converts success to `Some` and an error to `None`.
Import `std/option` to call `option/of-result`.
In the other direction, `(result/of-option value error)` returns `Ok` for `Some` and `Err error` for `None`.
Both arguments are evaluated on every call.
For a lazy error and early return, use [`(try/option value :error expression)`](../types/propagation.md#returning-an-error-for-a-missing-option).

## Transposing nested options and results

Use `option/transpose` to move the result outside an optional value.
For example, a pull from a fallible iterator returns an option of a result.
Transposing it lets `try/result` propagate an error while ordinary exhaustion remains `Ok None`.
Use `result/transpose` to reverse the conversion.
Both functions preserve the original item or error, including reference identity.

| Option of a result | Result of an option |
| --- | --- |
| `None` | `Ok None` |
| `Some (Ok item)` | `Ok (Some item)` |
| `Some (Err error)` | `Err error` |

```dx
(import std/array)
(import std/iter)
(import std/option)
(import std/result)

(test "a failed pull is different from the end of input"
  (let/* [
    (error (variant (result/T i32/T text/T) Err "invalid number"))
    (items (iter/of-array (array/literal _ error)))]
    (and
      (match (option/transpose (iter/next items)) ((Err "invalid number") true) (_ false))
      (match (option/transpose (iter/next items)) ((Ok (None)) true) (_ false)))))
```

## Collecting results

Use `(array/try-init length make)` to build an array from a fallible function of the zero-based index.
Like `array/init`, it traps on a negative length.
It visits each index once in ascending order and stops at the first error.
It grows the output as calls succeed, so a failure at index one only needs space for a short prefix even when the requested length is large.

Use `(array/try-map items transform)` when each transformation can return an error.
It reads each element immediately before calling `transform`, from left to right, and returns the first `Err` immediately.
Both fallible maps grow the output only after a successful call.
If all calls succeed, the result is `Ok` with a fresh array of their values in order.
Empty input succeeds without invoking the callback.
For example, `(array/try-map paths (lambda [path] (cli/read-file-text path)))` stops opening files as soon as a read or UTF-8 decode fails.

Use `(array/try-map-indexed items transform)` when an error should identify the failing element.
The callback receives the zero-based index followed by the element.
Each slot is read just before its call, so writes to later slots are visible.
The [JSON decoder](../../../../../std/json.dx) and [JSON-RPC batch reader](../../../../../std/jsonrpc.dx) use the index to locate malformed input.

```dx
(import std/array)
(import std/result)
(import std/text)

(test "invalid columns report the first failing position"
  (let fields (array/literal _ "42" "?" "bad")
    (match (array/try-map-indexed fields (lambda [index field]
      (result/of-option (text/parse-i32 field) index)))
      ((Err 1) true)
      (_ false))))
```

Use `(result/collect items)` to convert an `(array/T (result/T Item E))` to a `(result/T (array/T Item) E)`.
Success preserves input order and includes duplicates.
An empty input succeeds with an empty array.
The first error in index order is returned.
For example, `(result/collect (array/map args parse))` collects the results of parsing command-line arguments.
The map evaluates every argument before collection starts.

## Chaining and recovering

Use `(result/map-error value transform)` to convert a `(result/T T E)` into a `(result/T T F)`.
The callback has type `(-> E F)` and runs only on `Err`.
Use `(result/and-then value next)` to continue on `Ok` with a callback of type `(-> T (result/T U E))`.
It returns the callback’s result directly and forwards an existing error.
Use `(result/or-else value recover)` for a handler of type `(-> E (result/T T F))`.
An `Ok` keeps its payload in a fresh result, even if the error type stays the same.
An `Err` calls the handler once and returns its result, including any error raised by the handler.
All three functions infer their type parameters from the value and callback.

A handler can recover a value or report a different kind of error.
Here the caller receives a text error even though the input carries a numeric code.

```dx
(import std/result)

(fn recover [(value (result/T i32/T i32/T)) (limit i32/T)] (result/T i32/T text/T)
  (result/or-else value
    (lambda [code]
      (if (> code limit) (variant _ Err "over limit") (variant _ Ok code)))))

(test "recovery translates failures and preserves successes"
  (and
    (= (result/value-or (recover (variant _ Ok 42) 3) 0) 42)
    (= (result/value-or (recover (variant _ Err 2) 3) 0) 2)
    (match (recover (variant _ Err 4) 3)
      ((Err msg) (text/= msg "over limit"))
      (_ false))))
```

## Returning an error early

Use `(raise error)` to exit the nearest function or lambda with an `Err`.
The declared return type supplies the success and error types.
For example, `(fn fail [] (result/T i32/T text/T) (raise "missing"))` returns an error that a caller can match.

Use `(try/result value)` inside a function or lambda returning the standard `result/T`.
It evaluates the operand once and unwraps `Ok`.
On `Err`, the nearest function or lambda returns immediately with the same error payload.
Its error type must match exactly.
To translate the error, use [`(try/result value :map-error mapper)`](../types/errors.md#translating-errors-during-propagation).
The success types can differ, as in this function that decodes bytes and returns a length.

```lisp
(import std/utf8)
(fn decoded-length [(data byte-array/T)] (result/T i32/T i32/T)
  (let text-value (try/result (utf8/decode data))
    (variant (result/T i32/T i32/T) Ok (text/code-unit-length text-value))))
```

The compiler lowers propagation to an ordinary Wasm return on the error branch.
[Propagation](../../../../../compiler/propagation.dx)
