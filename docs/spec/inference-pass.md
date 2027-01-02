# Checking expressions and planning arguments

[Specification](../../spec.md) · [Type checking](index.md#type-checking) · [Glossary](../glossary.md)

The [function checker](../../compiler/function.dx) uses [type resolution](../../compiler/signature.dx) to check written signatures, including generic parameters, callbacks, arrays, named types and aliases.
It keeps the original use and declaration tokens and expands aliases in their defining scope.
It checks the requested header only.
Scalar and vector defaults share the literal reader used by ordinary expressions.
A continuation signature shares its input and native result syntax with `FnRef` and has a distinct heap type.
Run `./dx test compiler` and `tests/commands.sh signature-queries tree-tools type-query span-pages` for compiler and editor checks.

The [body checker](../../compiler/body.dx) builds a typed expression tree for one explicitly annotated function.
It retains binder and declaration identity through shadowing, imports and aliases.
It handles literals, references, conditionals, sequential bindings, a subset of operators and calls to named functions and callbacks.
The [inference module](../../compiler/inference.dx) specializes generic calls independently, using positional arguments first and an expected result for remaining variables.
Explicit calls such as `((vector/create Form))` resolve written types in the caller’s scope.
Each `_` introduces a separate inference slot, including inside a larger type.
The checker counts each slot when it first receives a type.
A partial shape can guide later inference while its slot remains open.
A speculative match commits the count and bindings together only after the observable parts of the type agree.
Once every slot has a type, later arguments still undergo compatibility checks against the specialized signature.
Each function reference in the typed tree stores its definition and ordered type arguments.
A plain unannotated binding of a generic function retains its declaration through alias chains and shadowing.
Each [call or callback use](../../tests/generic-apply.test.dx) specializes the declaration independently and checks the resulting trait requirements.
A partially known callback signature can supply enough information to infer the remaining types, as in [the vector cursor test](../../tests/vector.test.dx).
An unused alias requires no concrete instance.
A written local type, even a single `_`, fixes one signature.
A partial function type on a generic declaration reference can draw missing types from a call or a callback use.
The checker combines the declaration’s repeated parameters with fixed parts of the annotation and validates the complete signature at the binding.
A generic callback can also supply a constructor to a sibling argument before its own type parameters are known.
For example, the predicate in `array/any` can identify an option while a sibling’s `Some` payload determines the item type.
Both argument orders preserve source evaluation order.
Lambdas can capture outer bindings, mix explicitly typed and inferred parameters and declare or infer the callback result.
Body annotations share the enclosing function’s generic binders and may use private types visible in that namespace.
The [array checker](../../compiler/array-type.dx) and body checker handle literals, repetition, length, reads, writes, filling and copies between arrays of the same element type.
An alias of `std/array` also qualifies the built-in array type and operations.

A [body query](../../.claude/skills/dx-compiler/references/lookup/body.md) checks the selected body against its declared result and uses only the signatures of functions it calls.

A nested call can use its enclosing result type or a later argument to resolve missing type arguments.
A callback may know a record or enum declaration before its type arguments are known.
The checker uses the fields or payloads to infer the remaining arguments.
An unhinted `if`, `match` or `catch/all` can defer a constructor, callback, empty array or explicitly partial call until a sibling supplies a type.
Enum cases can supply complementary type arguments even when no single case determines the full result.
A generic factory returning a record or enum can share its partially inferred result with sibling branches.
This includes aliases that reorder the arguments of the underlying type.
A bare result variable alone cannot identify a record or enum family.

An [array literal](../../tests/array-literals.test.dx) can delay a generic factory, anonymous record, callback or nested literal while looking for an element type.
An exit cannot determine the element type of a literal.
The checker retains the written order of the elements so an exit prevents later side effects.
A `do` sequence with an unconditional exit supplies no input type to a later callback.
The checker first checks an unreachable tail independently and retries with a hint only when it needs more type information.
See `stop-in-prefix` and `stop-in-arm` in [the partial local tests](../../tests/partial-locals.test.dx).
A strict scalar operation or eager `select` evaluates its operands in order up to the first exit.
Short-circuit `and` and `or` can skip a later exit.
When an argument exits before a named call, the declared result can still type a local binding or constrain an enclosing argument.
An operation stopped by an exiting operand keeps its own result type even when the operand has a written type.
For example, `(if (block :flag bool/T (return 1)) 2 3)` has the type of its branches.
A local bound to that result can appear in an integer addition but cannot stand in for a boolean condition.
A descriptor read checks the written reference type and preserves the descriptor's fields for later checks.
Patterns, record copies, `try/option` and `try/result` check an exiting operand against its written type.
The backend evaluates arguments up to the exit in written order and omits the call.

A [private function](../../tests/private-results.test.dx) can leave its result type or individual result arguments open with `_`.
The checker combines explicit returns and fallthrough in the defining scope before specializing generic calls.
A written result breaks a cycle of forward calls.
Public signatures still require complete results.
A lambda collects its own returns independently of the enclosing function.
A concrete `raise` or unmapped `try/result` can supply the missing error type of a success constructor.

Local annotations and `as` expressions can infer independent holes from the value and provide known parts of a callback, record or enum type to it.
The checker follows reordered aliases and checks the resolved type before erasing the ascription.
A [partial local annotation](../../tests/partial-locals.test.dx) can supply a nested argument of a generic call.
Repeated parameters can combine complementary fields through a reordered alias.
Global initializers and active segment offsets require complete ascriptions.
An offset annotation resolves in the segment’s namespace and must match the target address width.
Checking an annotation preserves the restrictions on negative offsets, literal words and immutable reads.

[Sibling lambdas](../../tests/lambda-results.test.dx) can exchange parameter and result information.
For example, one branch can name a parameter type while the other uses that parameter to determine the element type of an empty array.
[Nested choices](../../tests/callback-results.test.dx) can pass a partial callback result to an enclosing conditional, match or exception handler.
For example, one choice can determine the success type of a result while another determines its error type.
Named calls in later `let/*` initializers or the final expression can also constrain an earlier callback through a visible alias.
The checker looks through simple arithmetic, conditionals and sequences for this evidence.
The dX backend preserves `if/likely` and `if/unlikely` predictions on the emitted Wasm `if` instructions.
[Branch offsets](../../compiler/binary.test.dx) include the local declarations and the final widths of call indices.
An [array literal](../../tests/partial-arrays.test.dx) can combine a partially written element type with information from the enclosing array type and its elements.

An [immediately applied lambda](../../tests/immediate-apply.test.dx) infers inputs from its arguments, including discarded values and destructuring patterns.
Explicit inputs can guide those arguments while the enclosing result guides the body.
A [partial callback ascription](../../tests/partial-ascriptions.test.dx) can supply further constraints through an alias.
The checker can defer a local lambda until a call or callback parameter supplies its missing inputs.
It checks arguments in the caller’s scope and keeps the original lexical scope for the lambda.
Unannotated local parameter projections can specialize at direct calls, through `apply` and as callback arguments.
A direct projection evaluates every argument once in source order and keeps the selected value on the Wasm stack.
[Local compositions](../../tests/lambda-inputs.test.dx) can connect the result of one callback to the input of another.
For example, `(lambda [x f g] (g (f x)))` can infer the input of `g` from the result of `f` even when both callbacks are inline.
Repeated calls to the same parameter share a signature and each call evaluates separately.
A returned lambda can delay one or more stages while capturing earlier arguments.
A callback and its plain aliases share one closure per binding and concrete signature.
Storing or comparing the callback requires a single signature.
The same specialization machinery handles simple parameter forwarding to generic functions and constructors, including [array defaults](../../tests/array-defaults.test.dx) and [omitted fields](../../tests/optional-fields.test.dx).
Captured callbacks retain one signature.
Forwarding lambdas use the target’s labels and optional payload types to guide arguments in caller order.
Local helpers that forward parameters to array primitives can specialize across element types.
A copy helper shares the element type between source and destination even when the source is an empty literal.
A direct field getter or setter can specialize a partially annotated receiver at each use.
A setter takes its value from the other parameter and evaluates arguments in written order.
Each use still checks the concrete field type, visibility and mutability.

The [argument planner](../../compiler/call.dx) resolves direct calls with positional and labeled arguments.
The checker visits supplied arguments in written order and retries operands that need evidence from a sibling.
A fixed callback signature can clarify an earlier unresolved reference without replaying a completed argument.
Each typed argument retains its destination slot, label token if present and value in evaluation order.
[Defaults](../../compiler/default.dx) share declaration checking with record fields.
Omitted arguments use literal, empty-array or nullary enum defaults after specialization.
A direct optional argument supplies the payload and receives one `Some` wrapper.
Omission supplies `None`.
Calls via `apply` or function values require the full stored types.
