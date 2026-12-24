# Field and payload permissions

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

A record field can require a closure or native reference with a declared host bound.
For example, `(struct Hooks [(run (-> i32/T :effects [read]))])` permits `read` when invoking `run`.
Every explicit initializer in `new` and replacement in `with` must satisfy the field bound even when the record is discarded.
A field read or pattern binding carries that upper bound across dX calls and namespace imports.
The body of a directly stored lambda is checked separately from construction.
The delayed position follows the final value of a `let` or `do`, either choice of `if` or `select` and each `match` arm.
Binding initializers, earlier expressions, conditions, match subjects and guards remain immediate.
These rules also apply inside consecutive standard options, either callback case of a standard result and a result wrapped in standard options.
Computing an initializer still counts toward the enclosing function’s effects.
The checker can conservatively count a lambda bound to a local before storage.

Consecutive standard options can wrap a checked field callback, including through an import alias.
A required option field takes an explicit option.
With `:optional`, named construction accepts the payload and omission supplies `None`.
With `:default (variant _ None)`, named construction accepts a full option and omission supplies `None`.
Positional construction and `with` always take the stored option, so a copy can clear the field with `(variant _ None)`.
Checking a present payload uses the field’s permission list even when the record is discarded.
Evaluating an expression that produces `None` still contributes its own effects.
An invocation through a field uses the declared upper bound even if a particular initializer omitted it.

A mutable field such as `(mut run (-> i32/T :effects [read]))` checks the same bound at every `set`.
The proof applies even through aliases and in helpers whose callers never read the field.
The receiver and replacement expressions contribute their immediate effects at assignment.
Storing a lambda directly defers its body until invocation.
A mutable option field takes the entire option on assignment, including when declared `:optional`.
A read uses the declared bound because another reference may have replaced the initial value.
A callback bound to a local before a write retains the value read at that point.

Checked fields exclude defaults other than absence and derived construction.

A result field requires an explicit initializer.
A directly stored callback in `Ok` or `Err` defers its body even when an `if` selects the case.
The condition and expressions producing the data payload still contribute their immediate effects.
Reads and destructuring preserve the declared case for subsequent `try/result` propagation.

An enum case can require callback permissions independently at each payload position.
For example, `(enum Event (Run i32/T (-> i32/T :effects [read])) (Idle))` requires the second payload of `Run` to use at most `read`.
A slot accepts a closure or native reference directly, inside consecutive standard options or in one case of a standard result.
The declaration determines which slots need proofs before generic substitution.
Direct `variant` construction and immediate `apply` of `variant/fn` check the arguments even if the result is discarded.
A directly stored lambda can capture values without invoking the host at construction.
Matching a possible case supplies the declared bound even when the input comes from a parameter.
The diagnostic identifies the case and its one-based payload position.

A constructor with checked slots can be passed directly to a helper parameter that guarantees every callback the constructor requires.
For example, a helper that supplies only host-independent callbacks can use a constructor permitting `read`.
An unrestricted function value would lose the proof and is rejected.
A plain local binding of `variant/fn` and subsequent aliases retain the case’s callback requirements.
Each call by name or through `apply` checks its own arguments.
A generic alias can specialize independently at each use while keeping the same restrictions on the declared slots.
Forwarding to a matching helper preserves these checks.
Storing a checked lambda directly through a constructor alias defers its body just as direct construction does.
Expressions that compute its arguments still run at the call site.

Records with checked fields and enums with checked payloads cannot cross a Wasm function boundary through an import or export.
This restriction includes nested records, enum payloads and type arguments.
The checker also excludes these types from globals, tables, tags and concrete cast targets.

A constrained helper can be imported and called through a local name in dX.
It cannot be used as an unrestricted function value, native reference, trait implementation or Wasm export.
These checks prevent the requirement from being erased where callers cannot be checked.
The [callback parameter tests](../../tests/commands/callback-parameters.sh) compare the emitted bytes with an equivalent program without annotations.
