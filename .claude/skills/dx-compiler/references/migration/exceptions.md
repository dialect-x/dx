# Entry points, exceptions and try expressions

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Run `node tests/check-session.mjs --compiler FILE.wasm --annotations` after editing the host-access guide.
It checks every dX block containing `:effects [` in the language guide, including examples without named tests.

Run `effect/contracts` at `program/check-definition` so test bodies and lazily loaded functions receive the same checks.
Use `resolve-body` within an argument proof to avoid starting the same proof recursively.
Keep callback invocation separate from the caller’s permission set and the cost of evaluating the argument.
For captured lambdas, queue each body with its defining scope once per proof.
The same source expression can capture different targets and repeated calls to the same closure can otherwise cause exponential work.
Run `node verify/effect.mjs --model contracts --mutate` and the standalone annotation session after changes.
When allowing a new use of a constrained helper, verify that no unchecked caller can supply an ordinary callback through a native reference, trait or export.

Resolve host names in the declaring namespace and retain declaration identities on `signature/Type` through substitution.
Render those identities in the caller’s namespace and test with a same-spelling import that points to the same host field.
An absent bound permits arbitrary host access while an empty bound forbids it.
Seed an abstract callback with its permissions and retain narrower known targets at concrete calls.
Run `node verify/effect.mjs --model permissions --mutate` after changing this distinction.
For native callbacks, run `node verify/effect.mjs --model native --mutate` and exercise `ref/values` with more than one result.
When widening a typed reference, keep the operand’s exact type for emission and expose the widened type to later checks.
Test an erased argument, a typed local and a constant initializer because they share the ascription path.

For a direct `throw`, match the declaration of the caught tag and map each payload position to the handler binder at the same index.
The final `catch/ref` binder holds the exception.
Check every operand before using a known callback because evaluating another argument could throw the same tag first.
For a `let` or `let/*` inside an operand, include the body and every initializer, even those after the binding that supplies the result.
Check every step of a `do` for the same reason.
Run `node verify/effect.mjs --model payloadBindings --model payloadSteps --mutate` to exercise both kinds of earlier delivery.
Check every enum payload and record initializer for the same reason, including omitted or supplied option fields, mutable fields and fields the handler ignores.
Bind the known value of the entire operand so handler patterns project immutable fields just like local patterns.
For an operand that reads a field, check the entire receiver, including initializers for unselected fields.
For an array read, check both the receiver and index and visit every literal or repetition input.
Keep the [delivery models](../../../../../verify/delivery.dx) independent of compiler internals.
Run `./dx test verify/delivery.test.dx` for distinct sources, report counts and witness inputs before the corresponding mutation checks.
Run `node verify/effect.mjs --model indexedThrows --model initializedThrows --mutate` for earlier deliveries during array reads.
Run `node verify/effect.mjs --model projectedThrows --mutate` to exercise a throw from the receiver of an ignored slot.
Run `node verify/effect.mjs --model caughtCallbacks --model caughtRecords --model caughtCases --model caughtOptionFields --mutate` and the caught callback tests in `compiler/pipeline.test.dx` after changing this rule.
Use a separate ignored operand for the earlier throw so an unknown result from a computed callback cannot mask a broken guard.

For `if` or `select` inside a throw operand, merge the two possible values and check all three expressions for earlier throws.
Exercise both losing operands of the eager choice with `node verify/effect.mjs --model choiceThrows --model leftThrows --model rightThrows --mutate`.
After widening the supported payload expressions, test deeply nested choices through both the delivery check and callback resolution.
Run `./dx test --filter 'deep callback choices' compiler/pipeline.test.dx` and keep the target unions in their original order.

For a protected `if`, check every predicate and completing branch before trusting a visible throw.
Combine possible arguments at each position for each local tag before binding the handler pattern.
Discard all collected deliveries if another operand or branch could throw an unknown payload.
Distinct imported tags can alias at runtime, so inspect the effect report for unresolved calls even if the bound already fails on a tag import.
Run `node verify/effect.mjs --model taggedThrows --mutate` for mixed arities and `tests/run-wasm.sh exceptions` for shared imported tags.
Run `node verify/effect.mjs --model conditionalThrows --model interruptedThrows --mutate` for both delivered and interrupted payloads.
For a protected `match`, check its input and every guard before collecting deliveries.
Bind the pattern variables before resolving a payload from an arm.
Run `node verify/effect.mjs --model matchedThrows --model throwingSubjects --model throwingGuards --mutate` and check the guarded match tests in `compiler/pipeline.test.dx`.

Include every reachable initializer and discarded step when collecting throws in a protected `let` or `do`.
A `do` retains checked steps after the first definite exit, even though the handler cannot see their throws.
Run `node verify/effect.mjs --model bindingThrows --model sequenceThrows --mutate` to compare a visible earlier throw with a call that can hide one.

For a callback or aggregate returned by `try`, combine normal completion and all completing handlers.
Check both direct and saved results with `node verify/effect.mjs --model tryResults --model tryAggregates --mutate`.
Check that explicit returns, throws and rethrows contribute no fallthrough target.
Use `--model tryResults --model matches --mutate` to verify that each mutation changes the intended set of arms.
