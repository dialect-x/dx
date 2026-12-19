# Tail calls

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

`(trap)` takes no arguments and immediately traps when reached.
It has the internal bottom type and compiles to Wasm `unreachable`.
A non-returning `if` or `while` condition transfers control before either arm or the loop body runs.

`(return value)` evaluates its operand once and exits the innermost function or lambda.
Its operand type must equal that function’s declared result.
A return can be the entire body, or one arm of an expression such as `(if done (return answer) fallback)`.
For `if` and `match`, the arms that reach the end determine the expression’s type, regardless of order.
When every arm transfers control, the expression has the internal bottom type.
Later expressions are still type-checked.
A call in the returned operand’s tail position can transfer directly to its callee.

A direct call, closure application or method call can have a non-returning argument.
For `apply`, the closure expression runs first.
For `method`, the receiver determines the implementation.
Earlier arguments run once before an argument transfers control.
Later arguments are still type-checked and can supply generic type information.
If every occurrence of a type variable is in an exiting argument, provide it explicitly, for example `((identity i64/T) (return true))` inside a bool-returning function.

A direct call or closure application in tail position transfers control using `return_call` or `return_call_ref`.
Tail position includes both results of an `if`, each match arm, the body of a `let` and the last expression of a `do` when the enclosing expression is itself in tail position.
Conditions, initializers and call arguments complete before the enclosing operation continues.
