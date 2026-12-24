# Source diagnostics

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Function and lambda result errors, call argument type errors and match errors involving missing cases, guard types or incompatible alternative bindings display nominal types using the imports in the file where the error occurs.
Locally declared types use their bare names.
This applies to the components of compound types as well.
When several prefixes import the same module, diagnostics prefer the default prefix if present, then the alphabetically first alias.
A type from a transitive dependency with no direct import keeps its resolved name.

A malformed escape in a closed string literal points to the offending character.
An unterminated string points to its opening quote.
The CLI renders string errors with one-based Unicode scalar columns.

When a generic call lacks a trait implementation, the compiler points to the callee and names the type and required trait.
For nested requirements, read the failure from the innermost type out to the call’s argument type.
With imports named `e`, `p` and `xs`, the diagnostic for a list of pairs can look like this.

```text
main.dx:6:4: 'e/same' requires Key to implement e/Eq
  required by e/Eq for (p/T i32/T Key)
  required by e/Eq for (xs/T (p/T i32/T Key))
```

An unconstrained type argument reports its parameter name at the callee token.
Both diagnostics preserve the written callee, including an import alias.
A named function used as a closure is checked at its own name.
In `(method Trait name receiver ...)`, a missing implementation or incorrect arity points to `name`.
In both `method` calls and `impl` declarations, an unknown trait points to its written name in the declaring file, preserving the import alias.
An unknown method or a name inherited ambiguously from unrelated parents points to the method name.
A mistyped argument points to its expression, counting the receiver as argument one.

An unbound name in value or call position reports the file, one-based line and column and the name as written.
Ordinary and explicit generic calls preserve the import alias in that diagnostic.
For example, the final `x` in `(do (let x 1 x) x)` is outside the binding.
Columns count Unicode scalar values and CRLF counts as one line break.
A filesystem import reports its own file path.

When an argument’s type disagrees with a known parameter type, the CLI points to the start of that argument.
It reports the callee’s written name, the one-based argument number and the expected and supplied types.
This covers named functions, local closures, native function references, scalar operations and binary operators.
In `(+ 1 (* 2 false))` the diagnostic points at `false` in `*`.
In `(+ 1 (= 2 3))` the comparison is valid, so the diagnostic points at the opening parenthesis of the second argument to `+`.
In `(apply callback a b)`, `a` is argument 1.

Each call checks operands in source order and uses evidence from earlier operands to infer later ones.

Constructors evaluate fields from left to right.
An annotation, the surrounding expression or another payload can determine a missing type.
For example, in `(variant Node Wrap (variant Leaf Empty) 42)` the integer can determine the type argument of `Leaf` if `Wrap` takes `(Leaf A)` and `A`.
The WasmGC suite constructs 160 nested records and enum values, including cases where every generic argument is inferred.
The self-hosted compiler also handles 4,096 consecutive enum constructors with a mix of explicit types, inferred heads and immediate applications of `variant/fn`.
The [same depth test](../../../../../tests/commands/constructor-depth.sh) builds 4,096 pairs of alternating enum and record constructors.
Named record fields evaluate in written order even when the record stores them in a different order.
An early return in a payload skips all later payloads.

Record reads and writes preserve evaluation order.
A `set` evaluates its receiver before the new value.
An early return in the receiver skips the write and the new value’s effects, while the compiler still checks the new value’s type.

Calls through a closure or native function reference use the same expression work stack as named calls.
This covers both `(f x)` and `(apply f x)`.
The callee runs once before its arguments.
An early return skips the remaining runtime work, while the compiler checks each argument against the signature.
A call in tail position emits `return_call_ref`.
The WasmGC suite exercises 4,000 nested applications.
