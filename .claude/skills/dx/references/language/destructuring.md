# Sequential bindings and destructuring

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use `let/*` for sequential local bindings.
Start the first binding on the line after the opening bracket.
This expression evaluates to 42.

```dx
(let/* [
  (x 20)
  (y (+ x 2))]
  (+ x y))
```

Each initializer runs once in source order and sees the preceding bindings.
A later binding may shadow an earlier one, and `(let/* [] body)` evaluates the body directly.
A pair binding uses the same pattern as `let`, for example `([left right] (pair/make 19 23))`.
To extract two values from an enum case, use `match` in the initializer and return `(pair/make left right)` from the successful arm.
Square brackets destructure the pair on the binding side.

Write each binding as `(binder value)` or `((binder type) value)`.
A binder can be a name, a pair pattern or a record pattern.
For an incomplete binding such as `(y)`, the compiler points to the binding and suggests `(name value)`.
For a binding such as `(42 1)`, it points to `42` and lists valid binders.
When multiple entries are malformed, the first in source order takes priority.
A missing body points to `let/*` itself.

Use `_` for a value you do not need.
A discard creates no variable to read or capture.
It can occur any number of times in a function or lambda parameter list, a pattern, `let` or `let/*`.
Discarded arguments still occupy their positions, participate in type inference and run in written order.
A discarded initializer can also have effects or exit early.
Type queries on a discard show the type of that position.

```dx
(fn keep-last [(_ i32/T) (_ bool/T) (value i32/T)] i32/T value)

(test "discards keep argument positions"
  (= (keep-last 7 true :value 42) 42))
```

See the [discard tests](../../../../../tests/discards.test.dx) for captured values, sequential bindings and early exits.

Annotate an entire pattern with `(let (pattern type) value body)`.
The annotation guides the initializer before the new names enter scope.
For example, `(let ([a b] (pair/T i32/T i32/T)) point (+ a b))` checks both coordinates.
In `let/*`, write the same binder inside its entry.
[Partial annotations](../types/partial.md) work for both pair and record patterns.

A bracketed local binder can nest on either side of a pair.
For example, `(let [item [left right]] packet (+ item (+ left right)))` binds three fields from one evaluation of `packet`.
Every bracket must correspond to a `pair/T`.
A named leaf may occur once per binder, while `_` may occur any number of times.
These rules also apply to each binding in `let/*`.
A later binding may reuse an earlier name.

Use `(:as pattern name)` in the self-hosted compiler to keep the original value alongside its parts.
The same syntax works in `let`, `let/*`, named function parameters and lambda parameters.
An annotation surrounds the entire alias, as in `((:as {:count} counter) Counter)`.

```dx
(struct Counter [(mut count i32/T)])

(fn increment [(input Counter)] i32/T
  (let (:as {count before} counter) input
    (do
      (set counter count (+ before 1))
      (- (get input count) before))))
```

The initializer runs once.
Here `counter` refers to the same record as `input` and `before` keeps the field value read at binding time.
An alias can also name a nested value, as in `[(:as {:count} counter) step]`.
Each binding must succeed for every value of its type.
Use `if/let` or `match` when the pattern can fail.

An immediate pair pattern can skip the allocation for each fresh pair it opens.
This works for `new pair/T`, `pair/make` and functions whose entire body constructs a pair from their two parameters unchanged and in order.
A pair bound to a name keeps its identity.
Initializers run in written order, including ignored fields.
Nested patterns read fields after all initializers finish.

```dx
(import std/pair)
(struct Cell [(mut x i32/T)])

(test "nested field reads see later mutations"
  (let cell (new Cell 1)
    (let [{:x} _] (pair/make cell (do (set cell x 42) 0))
      (= x 42))))
```

A duplicate binding points to the second occurrence in written order, including names shared across parameters.
In `{x n :n}` the shorthand binds `n` again.
In `{n x :n}` the same field is selected twice.
The first reports `duplicate binding 'n'` and the second reports `duplicate field 'n' in record pattern`.

Malformed destructuring patterns report `InvalidPatternAt` with the module, line, column and a suggested correction.
For `[a b c]`, the diagnostic points to `[` and shows the two-entry form `[left right]`.
For `[a :b]`, it points to `:b`.
For `{x}`, it points to `x` and suggests `{:x}` to bind the field as `x` or `{x name}` to bind it as `name`.
Parsed forms without source locations report `InvalidPattern`.

A pattern shape mismatch points to the opening delimiter of the failing pattern.
For example, if `Row.x` has type `i32/T`, then `(let {x [a b]} (new Row 2) a)` reports `pattern expects pair/T, got i32/T` at `[`.
A record pattern on the same integer reports `pattern expects a record, got i32/T` at `{`.
This applies to bindings, parameters and match arms.
When checking parsed forms without source locations, bindings still report `ExpectedPair` or `ExpectedRecord`.

A non-exhaustive match points to its `match` keyword and reports the type and an uncovered case.
For example, matching a nullable value with only a `(non-null x)` arm reports `null` as missing.

An unreachable match pattern reports its starting line and column.
For example, in `(match x (1 10) ((:or 2 1) 20) (_ 30))`, the diagnostic points to the second `1`.
For a nested `:or` in an enum payload or named record field, the diagnostic points to the redundant alternative, including when a previous arm covered it.
An earlier guarded arm leaves the same pattern available to a later arm.

A missing or extra name across or-pattern alternatives points to the alternative and identifies the name.
Source-aware clients receive `MissingPatternBindingAt` or `ExtraPatternBindingAt`.
When a shared binding changes type, `PatternBindingTypeAt` points to its name in the conflicting alternative and reports the expected and actual types.

A `:when` match guard must produce `bool/T` or terminate control flow.
A guard that produces another type reports its starting line and column and its inferred type.
Errors within the guard point to the inner expression.

When `if` arms infer incompatible types, the compiler points to the start of the alternative and reports both types.
For `select`, it points to the second candidate.
A terminating arm can join a normally returning arm.
Errors inside an arm retain their own source locations.

A non-boolean `if` condition reports its starting line and column, the expected `bool/T` and the inferred type.
Nested conditionals and both likelihood annotations use the same diagnostic.
The condition in `while` and `select` and each operand of `and` or `or` also carry their source positions.
In a labeled loop, the label is operand 1 and the condition is operand 2.
A missing or extra operand in `if`, `while` or `select` reports the supplied count at the keyword.

When one arm of an `if` produces a native callback and the other produces a nullable callback with the same signature, the inferred type retains that signature in either order.
For example, `(if enabled (ref/func inc) (ref/null (FnRef i32/T i32/T)))` can be matched immediately and its present callback invoked.
Two non-null callbacks with different signatures infer `non-null-funcref`.
When either of those types permits null, their common type is `funcref`.
The same rule applies to `select`.
Match a `funcref` with `null` and `(non-null f)`, including inside enum payloads.
The present binding has type `non-null-funcref` and can be stored in a non-null table.
Direct invocation requires a known signature.
