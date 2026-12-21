# Constructors, coverage and literal patterns

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

An enum declares one or more named constructors with positional payload types.
A type may reference itself or a later declaration.
`(variant IntList Cons 2 (variant IntList Nil))` constructs a one-element list.
Constructor names are scoped to their enum.
Different declared enums remain distinct even if their constructors have identical shapes.

Write `((Some n) :when (> n 0) n)` for a guarded enum arm.
The guard sees pattern bindings, runs once after a successful pattern test and falls through on false.
Supply unguarded arms for exhaustive coverage.
A guarded wildcard can precede another arm.
Use `(option/filter value keep)` to keep a present value that satisfies a predicate.

A match evaluates the input once.
Test constructors and their payloads in source order.
The first matching arm runs.
Cover every possible combination explicitly or use a final wildcard arm for the remainder.
For example, `(match option ((Some x) x) (_ 0))` returns zero for `None`.
A wildcard may be the only arm.
An early unguarded wildcard or a redundant wildcard raises `UnreachablePattern`.
Bind payloads to fresh names within the arm or discard individual fields with `_`.
All arms that produce values must agree on the type.
Each variant lowers to a WasmGC struct subtype with an immutable tag and typed payload fields.

Use `(pattern :when condition body)` for boolean, i32 and i64 arms.
A false guard continues to the next arm.
A repeated literal remains reachable until an unguarded arm covers it.
An integer match needs an unguarded wildcard unless its ranges cover the domain.
Use `((i64/literal "9007199254740993") body)` for an exact i64 pattern and an ordinary number for i32.
A bare `0` has type `i32/T` even in an `i64/T` field.
Write `(i64/literal "0")` there, including inside `:or` alternatives.
With `(import std/i64 :as w)`, use `(w/literal "0")` for an exact pattern or `(:range (w/literal "-7") (w/literal "7"))` for an inclusive interval.

For a text subject use quoted literal arms and a final unguarded wildcard, as in `(match cmd ("run" :when ready 1) ("run" 2) (_ 0))`.
Literals match equal UTF-16 contents across allocations.
Use `text/=` for a standalone comparison.
Group alternatives as `((:or "run" "exec") body)`.
An exact i64 group uses `((:or (i64/literal "-1") (i64/literal "9007199254740993")) body)`.
Both forms check alternatives left to right and evaluate a matching arm’s guard once.

When the text subject is a literal or a known local alias of one, command builds can omit nonmatching arms and their host imports.
The compiler still checks every pattern, guard and body.
Matching guards run in order until one succeeds.
A false guard falls through even if the pattern is known to match.

For an i32 subject use literal arms and a final wildcard, as in `(match n (-1 a) (0 b) (_ c))`.
Group two or more distinct literals with `((:or -1 0 1) body)`.
A matching group evaluates its guard once.
A false guard continues to the next arm.
Equivalent numeric spellings cover the same value.
The [Wasm reader](../../../../../std/wasm.dx) uses this form to decode abstract heap types.

Use `(:range 48 57)` for the inclusive signed i32 interval from 48 through 57.
A range can appear as an arm, inside a top-level `:or`, or as an integer constructor field.
For i64, write both bounds as exact literals, as in `(:range (i64/literal "-9223372036854775808") (i64/literal "-1"))`.
Partially overlapping ranges select the first matching arm whose guard succeeds.
An unguarded set of ranges covering the entire signed domain is exhaustive.
Otherwise finish with an unguarded wildcard.

For a boolean subject use `(match flag (true a) (false b))`, in either arm order.
A final wildcard covers the remaining value.
A wildcard-only match still evaluates the subject.
The compiler reports the missing boolean literal for an incomplete match.

Match nullable constructor fields with `null` or [`(non-null pattern)`](nullable.md).
In `((Entry (non-null box)) body)` the body and any guard can use `box` at its underlying non-null type.
Use `(non-null _)` to discard the reference.
Several nullable fields form independent pattern positions.

A quoted string in an enum payload pattern matches by UTF-16 contents, as in `((Some "run") body)`.
A guarded literal can fall through to another arm matching the same string.
Cover the remaining strings with a binder or wildcard.
A wildcard on the enclosing constructor or match also covers them.

Match an i32 payload with an ordinary numeric literal, as in `((Some 0) empty-case)`.
Match an i64 payload with a signed decimal or unsigned hexadecimal string, as in `((Some (i64/literal "0x20000000000001")) large-case)`.
A later binder can handle every other integer.
Repeated equivalent literals are reachable only while earlier guards can fall through.

`(:as pattern name)` binds the whole matched value alongside the names in `pattern`.
Use it in an enum payload, a record field, or around an entire enum, record, reference or scalar arm.
In an integer match, `((:as (:range 48 57) ch) (- ch 48))` binds the digit character code.
A guarded scalar arm can use that same binding in both its guard and body.
For example, `(:as (non-null item) original)` binds `item` at its non-null type and `original` at the subject’s declared type.
`(:as _ value)` can capture an opaque enum without inspecting its cases.
Outside the declaring namespace, a guarded wildcard still needs an unguarded fallback.
The checker reports the missing pattern as `_` without naming any private cases.
For example, `{item (:as (Some x) opt)}` binds both `x` and its enclosing option.
The new name has the declared type of the field and follows the ordinary duplicate-name and guard rules.

A boolean subject accepts `(:or true false)` and `(:or false true)`.
Either group is exhaustive without a guard.
With a guard, a false result continues to the next arm.
A repeated literal in the group is unreachable.

An enum payload pattern may use `true` or `false` in a boolean field.
Cover both values, use a binder or discard the field with `_`.
The checker tracks combinations of boolean values across fields, including inside nested constructors.

A constructor pattern can appear in any enum-typed payload.
In `(match v ((Some (Ok x)) x) ((Some (Err _)) 0) ((None) 0))`, the two `Some` arms cover distinct inner constructors.
A name binds one field and must be unique across the entire pattern.
Use `_` to ignore a field of any type.
An arm that adds no values to those already covered is rejected.

A misspelled case in `variant`, `variant/fn` or a pattern can receive a [spelling suggestion](../commands/check.md).
For example, when a function returns `(option/T i32/T)`, writing `(variant _ Smoe 42)` suggests `Some`.
A nested pattern uses the enum of the current payload.
The checker considers only visible cases of the resolved enum and omits ties.
Parameter and record field defaults consider only cases without payloads.

Declare a file-local enum with `(enum/private State (Idle) (Busy i32/T))` or a generic one with `(enum/private (Tree T) (Empty) (Node T (Tree T)))`.
Inside the file, use the ordinary `variant` and `match` forms.
Each private enum has its own identity and constructor labels.
Public interfaces may use a type parameter with the same name.
In an applied type such as `(Tree T)`, the head always resolves to the nominal type constructor.

Declare a public enum with module-private cases using `(enum/opaque (T Item) (Empty) (Held Item))`.
Clients can name the type, pass it through functions and bind it as a whole inside another pattern.
Construction and constructor patterns require the declaring module, including nested patterns, alternatives and generic specializations.
A type alias preserves that ownership.
The hidden payload can contain file-private types.
