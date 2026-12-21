# Expressions and pattern loops

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

| Expression | Type rule | Lowering |
|---|---|---|
| [`(compile expr)`](../../../../../docs/spec/compile.md) | A closed expression in a function, test or global initializer returns `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T` or [up to 128 UTF-16 code units of `text/T`](../../../../../docs/spec/compile.md#text-values). | The build evaluates `expr` in isolation and inserts a constant. |
| Bare numeric literal | Its parsed value is integral and in the signed i32 range. | `i32.const` |
| `(f64/literal -1.5)` | Accepts a numeric literal and produces its binary64 value, including signed zero. | `f64.const` |
| `(f64/= x y)` | IEEE equality of two f64 values, returning bool. | `f64.eq` |
| `(i32/truncate-saturating-f64 x)` | Truncates toward zero, clamps to signed i32 bounds and maps NaN to zero. | `i32.trunc_sat_f64_s` |
| `(f64/from-i32 x)` | Converts a signed i32 exactly to f64. | `f64.convert_i32_s` |
| `(i32/& a b)`, `(i32/| a b)`, `(i32/^ a b)` | Bitwise operations on two i32 values. Both operands execute. | `i32.and`, `i32.or`, `i32.xor` |
| `(i32/<< x n)`, `(i32/>> x n)`, `(i32/>>> x n)` | Shift by the low five bits of `n`. Right shift copies the sign bit. Unsigned right shift fills with zeros. | `i32.shl`, `i32.shr_s`, `i32.shr_u` |
| `(i32/rotate-left x n)`, `(i32/rotate-right x n)` | Rotate a 32-bit word by the low five bits of `n`. | `i32.rotl`, `i32.rotr` |
| `(i32// a b)`, `(i32/% a b)` | Signed i32 quotient (truncated toward zero) and remainder. Both trap on a zero divisor. Dividing the minimum i32 by −1 traps for the quotient and yields zero for the remainder. | `i32.div_s`, `i32.rem_s` |
| `(f64/high-bits x)`, `(f64/low-bits x)` | Return the specified 32-bit word of an f64 as i32, preserving the sign bit and NaN payload. | `i64.reinterpret_f64`, `i32.wrap_i64` |
| `(f64/from-bits high low)` | Two i32 words supply the upper and lower halves of the IEEE 754 representation. Produces f64. | `f64.reinterpret_i64` |
| `true`, `false` | bool | i32 constants 1 and 0 |
| Parameter name | Declared type | `local.get` by parameter index |
| `(+ a b)`, `(- a b)`, `(* a b)` | Two i32 operands produce i32. Arithmetic wraps. | `i32.add`, `i32.sub`, `i32.mul` |
| `(< a b)` | Two i32 operands produce bool. | `i32.lt_s` |
| `(if cond yes no)` | A bool condition selects between two branches of the same type. | Result-valued Wasm `if` |
| `(name arg ...)` | Arity and argument types match the declaration. | Direct `call` by function index |

Use `(! value)` to negate a boolean, as in `(! (set/contains names "temp"))`.
It takes one `bool/T` and returns `bool/T`.

Use `(select when-true when-false condition)` for eager selection.
Both candidates have the same type.
Their evaluation precedes the condition.
Use `if` when only the chosen branch should run.

In `if`, `if/likely` and `if/unlikely`, direct enum constructors can infer missing type arguments across branches, including the leaves of nested conditionals.
For example, `(if flag (variant option/T None) (variant option/T Some 42))` infers `(option/T i32/T)`.
Only the chosen branch evaluates its payload.

A generic enum constructor in a `select` can take missing type arguments from the other candidate.
For example, `(select (variant result/T Ok 42) (variant result/T Err false) flag)` infers `(result/T i32/T bool/T)`.
If both candidates are `(variant option/T None)`, supply an expected option type or annotate one constructor, as in `(variant (option/T i32/T) None)`.

Use `(block :done Type body)` to name an expression that can finish early with `(leave :done value)`.
Omit `Type` when exit values and fallthrough determine the result.
A `leave` with `(variant option/T None)` can use the item type from `(variant option/T Some 42)` in another exit or in the final expression.
Two exits can also supply complementary arguments, as with `(variant result/T Ok 42)` and `(variant result/T Err false)`.
An operand that returns from the function before reaching its `leave` contributes no block result.
Use the annotation to give ambiguous constructors a concrete type.
When the block returns the function result directly, both fallthrough and a matching `leave` can forward a tail call.
This includes compatible native results from `export/values`.
The destination block determines whether work remains, even when `leave` interrupts an operand.
A call inside a protected `try` expression keeps its handler.

When a named block feeds a pair pattern directly, the compiler can pass the fields as native Wasm results.
Each `leave` and any normal fallthrough must construct the pairs opened by the pattern with `new` or a simple forwarding constructor such as `pair/make`.
For example, `[a [b c]]` receives three results.
With `[a rest]`, the inner pair keeps its identity as `rest`.
Fields evaluate in source order even when a binder is `_`.
If an exit supplies an existing pair where the pattern opens it, the whole block uses ordinary destructuring.

```dx
(import std/pair)
(fn digits [(reverse bool/T)] i32/T
  (let [a b]
    (block :done (pair/T i32/T i32/T)
      (if reverse
        (leave :done (new pair/T 2 4))
        (leave :done (new pair/T 4 2))))
    (+ (* a 10) b)))

(test "block exits preserve field order"
  (and (= (digits false) 42) (= (digits true) 24)))

(test "nested block results retain field order"
  (let [a [b c]]
    (block :done
      (leave :done (new pair/T 1 (new pair/T 2 3))))
    (= (+ (* 100 a) (+ (* 10 b) c)) 123)))
```

Use `(while :outer condition body)` when a nested loop needs to `(break :outer)` or `(continue :outer)`.
The optional [loop frequency](../wasm-interop/hints.md#loop-frequency) follows the label and precedes the condition.
An unlabeled transfer targets the innermost loop.
Loop names have lexical scope in the body and can be shadowed.
The condition runs outside the new label’s scope.
A `continue` evaluates the target loop’s condition again.
A `break` resumes after that loop.
A value `block` with the same name only receives `leave`.

```dx
(test "continue skips the rest of the outer body"
  (let count (array/literal _ 0)
    (do
      (while :outer (< (array/get count 0) 3)
        (do
          (array/set count 0 (+ (array/get count 0) 1))
          (while true (continue :outer))
          (trap)))
      (= (array/get count 0) 3))))
```

## Pattern loops

Use `(while/let pattern value body)` in the self-hosted compiler to repeat a read until the result stops matching.
Create the cursor outside the loop so each iteration advances the same cursor.

```dx
(import std/cli)
(import std/iter)
(import std/text)

(fn main [] unit/T
  (let cursor (iter/range 0 5)
    (while/let (Some n) (iter/next cursor) :when (< n 3)
      (cli/println (text/format n)))))
```

This prints 0, 1 and 2 on separate lines.
Each iteration evaluates the subject once, including the final read of 3.
An optional `:when` guard runs after the pattern matches.
A mismatch or false guard ends the loop and leaves the last value consumed.
Pattern bindings are local to the guard and body.
The body must produce `unit/T` or transfer control.

Use `(while/let :outer pattern value body)` to target the loop from nested code.
The label is visible in the guard and body.
A `continue` starts another read and a `break` stops immediately.
