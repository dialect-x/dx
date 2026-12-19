# Error locations and suggestions

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

Missing record and array patterns preserve reference tests such as `(non-null _)` and `(struct _)`.
A nested nullable record also retains the field constraints that distinguish the missing case.

A direct method call with no receiver reports the required argument count at the method name.
Inherited methods use the declaring trait’s signature.
Conditional type errors retain the written `if/likely` or `if/unlikely` spelling.

A command rejects `(start main)` when it names the command entry itself.
A plain module can use that function for startup.
A public trait implementation on a public receiver cannot require a private trait through a method helper.
The diagnostic points to the helper’s bound.

An opaque enum can be matched as a whole outside its declaring namespace.
A guarded wildcard alone leaves `_` uncovered, while a constructor pattern still reports the inaccessible enum.

An invalid `array/copy` reports the destination and source element types at the source operand.
Copies allow individual references to widen while preserving the type of every mutable array.

[Handler diagnostics](../../.claude/skills/dx/references/wasm-interop/exceptions.md#handler-patterns) report expected and actual binding counts at the written list.
They distinguish missing exception and continuation slots from duplicate names and invalid patterns.
An operand that exits before `rethrow` bypasses the throw.

Continuation argument errors retain the imported operation name, such as `c/resume`.
Implementation diagnostics and type queries distinguish a method parameter from a receiver parameter with the same name by adding a prime to the method parameter.
They reserve all written parameter names before choosing a suffix.

The checker validates argument counts before resolving names for table operations, `memory/size`, `memory/grow` and named function references.
Indirect calls count the arguments after the signature against its parameter list.
Parenthesized declaration names require type parameters.
Lambda parameters use square brackets and a malformed parameter list is diagnosed at its opening token.
Opaque constructor errors show the caller’s known type arguments and omit unresolved declaration parameters.

Named calls to compatible `import/fn` declarations use the host slot directly, including calls nested inside other operands.
The emitter keeps adapters for boolean normalization, ordinary function references that must return a unit value and packing native results into pairs.
It emits a counted loop for [derived enumeration](../../bench/README.md#derived-enumeration) above eight cases.
The [pipeline tests](../../compiler/pipeline.test.dx) check code size in modules and commands and verify that a type query leaves both outputs unchanged.

The standalone checker locates missing type arguments at the alias name and invalid trait modifiers at the declaration head.
When a constructor input cannot match the expected outer type, the diagnostic identifies the field or payload even if its type arguments are still unknown.

Case suggestions for `variant/fn` show the specialized enum when the callback result fixes its arguments.
For example, a callback returning `(option/T i32/T)` reports that full type while a standalone constructor with unresolved arguments reports `option/T`.
Opaque types keep their cases and fields hidden.

A closure signature needs a result type, including `unit/T` when it returns unit.
Use `[]` for a native function reference or continuation with no result values.
A missing result diagnostic names the written constructor, including a local alias for `cont/T`.

The checker diagnoses a wrong choice of `method`, `method/bind` or `method/static` before looking for an implementation on the inferred receiver.
The diagnostic names the method and suggests the correct call form.
An unknown method diagnostic includes the trait as spelled in the caller’s namespace.
An explicit receiver type in `method/static` does not count as a value argument.

[Local name diagnostics](../../.claude/skills/dx/references/commands/check.md) suggest one unambiguous spelling in lexical scope.
The compiler exposes the optional suggestion in the final field of `UnboundNameAt`.
The original symbol and its source location stay intact.

[Record field diagnostics](../../.claude/skills/dx/references/types/records.md) offer a unique one-edit suggestion in reads, writes, constructors, copies and patterns.
The final field of `UnknownFieldAt` carries the optional spelling.
The checker considers only writable fields for `set` and excludes labels already supplied in braces.
A write to an immutable field reports `ImmutableFieldAt` at the field label when source positions are available.

[Enum diagnostics](../../.claude/skills/dx/references/types/enums.md) suggest a visible case of the resolved enum for a unique one-edit match.
The optional suggestion is the final field of `UnknownCaseAt`.
Parameter and record defaults consider only cases without payloads.

Standalone diagnostics now suggest a unique visible local after a one-character edit or an adjacent swap.
A direct call considers callable bindings and a call with explicit type arguments considers only generic aliases.
An inner binding hides its outer namesake even if it cannot be called.

The standalone checker validates derived implementations even on unused records and enums.
It rejects empty lists of traits, unsupported derivations and overlaps with explicit implementations.
A nested failure reports the missing trait and the chain of instantiated containers and fields that require it.
The diagnostic uses the caller’s imports and retains the position of the failing call or field declaration.
Repeated requirements keep the first proof discovered for each parameter and trait.
Each inferred explanation shows up to 16 steps with a marker for omitted detail.

When a namespace fails validation, the standalone checker checks its remaining dependencies before reporting the caller error.
Imports are visited once in dependency order even across cycles.
Successful programs retain loader order.

Trait diagnostics use the caller's import aliases and the usual namespace for indirect standard traits.
Default method errors identify the target, method and trait and explain the failed requirement.
The `cli-diagnostics` fixtures check file locations, spelling suggestions and method diagnostics.

The compiler checks nested binding syntax before resolving a let initializer.
A duplicate binding points to the repeated name even when the initializer also contains an error.
An alias cycle reports the chain from the first repeated declaration back to itself.
