# Writing dX programs

[Documentation](../../../../docs/index.md) · [Glossary](../../../../docs/glossary.md)

## Values and errors

Use [contextual variants](types/patterns.md#inferring-the-enum-name) when the enum is clear from the signature.
Pass a [constructor function](types/constructors.md) directly when a callback only wraps its input.
When changing inference, test both branch orders and payload evaluation order.
Keep the original case token through deferred checking so type queries and diagnostics agree.
Run `./dx test tests/contextual-variants.test.dx tests/variant-functions.test.dx` and `tests/commands.sh callback-edits type-query`.

Use [try/option](types/propagation.md) to propagate absence and [try/result](types/propagation.md#result-propagation-and-inference) to propagate errors.
When testing an early return, vary the enclosing payload type, count operand evaluations and observe that the next operation was skipped.
Verify both source diagnostics and raw compiler errors.

Use [field shorthand](types/fields.md#field-shorthand) for same-name fields in `new`, `with` and record patterns.
For syntax shared across patterns, test that record-only forms are rejected in positional pair patterns.
When expanding syntax in the reader, test both diagnostic locations and the `written` field of `reader/Document` so selectors see each written token once.

Use [partial type arguments](types/generic.md#partial-type-arguments) when a direct call or constructor leaves some parameters unconstrained.
Test nested holes with two different inferred types, an incompatible fixed component and an absent payload.
Check conflicts in a direct call and a bare constructor inside a branch.
Branch evidence can reject a field before final unification.
Compare the location through an imported alias with `tests/commands.sh callback-edits project-edits`.
A check after inference alone cannot supply the missing payload type.
For [constructor aliases](types/constructors.md#constructor-aliases), test contextual payloads both directly and inside a branch of `try/result`.
Propagated error types must reach the payload before checking it.
When merging branch evidence, test conflicting explicit types on a parameter absent from the payload.
Cover both ordinary branches and branches inside `try/result`.
Test inference independently of the written call syntax.
A partially specified call needs both explicit-call source offsets and ordinary inference from later operands.

Use [checked argument labels](language/arguments.md) for ambiguous adjacent values such as integer bounds.
Prefer a positional prefix followed by labels in the most readable order.
When changing call lowering, check reordered side effects and early exits with `./dx test tests/parameters.test.dx`.
Use [parameter defaults](language/arguments.md#parameter-defaults) for trailing parameters and [field defaults](types/fields.md#field-defaults) for named record construction.
Check that ordered omissions lower to the same Wasm as explicit literals.
For opaque enum defaults, check that omission succeeds across a namespace boundary while an explicit use of the hidden case fails.
Put a record before its enum and reorder two supplied fields around different defaults to distinguish operand order from storage order.
For generic defaults, test diagnostic locations separately for invalid declarations, omissions with missing type evidence and explicit literals.
Run `./dx test tests/array-defaults.test.dx` and `tests/commands.sh project-edits` after changing inference.
Use [optional parameters](language/arguments.md#optional-parameters) and [optional fields](types/fields.md#optional-fields) to distinguish omission from an explicit empty value.
When expanding aliases, test a type parameter that shadows a concrete name inside the alias.
Only substituted arguments should pick up caller bindings.
Check payloads before wrapping them in `Some` so nested constructors and callbacks receive the expected type.
Check the full signature through a function value as well as direct calls with omitted values.
When changing the call checker, test diagnostic columns on both implicit and explicit generic calls and verify parameter renames with `tests/commands.sh callback-edits`.

## Iteration and data

For [mutable cursors](standard-library/iterators.md#adapting-a-mutable-cursor), check lazy construction, shared position and repeated exhaustion after both success and error.
Run `./dx test tests/cursor.test.dx tests/utf8-stream.test.dx` and `tests/run-wasm.sh iterators csv text stdin utf8`.
Check empty buffers separately from EOF when adapting a reader to an iterator.
When changing iterator dispatch, compare a simple range fold and a real stream consumer for code size.

Use [iter/of-tree and std/digraph](standard-library/parsing.md) for traversal.
Prefer a child iterator for a tree and a graph when nodes have multiple parents or cycles.
Run `tests/run-wasm.sh trees iterators` and `tests/commands.sh tree-query tree-tools dependency-graph` when changing traversal or adapters.

For small datasets with reusable views, follow [test-group.dx](../../../../tools/test-group.dx).
Declare the row type, keep literal constructors together and expose a fresh iterator per query.
Put output in a separate command such as [test-report.dx](../../../../tools/test-report.dx).
Use [table selectors](commands/search.md) to inspect and edit literal cells.
Verify computed views with `dx run`.

## Command programs

For built `.wasm` files use [restricted Wasm commands](commands/grants.md).
Run `tests/commands.sh --native capabilities` after changing the linker.
Check loader activity for denied and incompatible modules as well as the allowed path.

For [directory traversal](commands/directories.md#walking-a-directory), inject a reader that counts calls.
Verify that stopping on a directory and pruning it both avoid opening it.
Run `./dx test tests/directory-walk.test.dx` and compare the finder with `dx search -l` on the controlled fixture in `tests/commands/directory.sh`.

For [directory listing](commands/directories.md), run `tests/run-wasm.sh directory` for page boundaries and descriptor cleanup and `tests/commands.sh --native directory` for real grants.
When adding a WASI import to a shared module, check host fixtures that instantiate unrelated commands using that module.

For [small commands](commands/cli.md), use `cli/parse-as` with `command/combine` for two fields, `command/combine3` for three or `command/combine4` for four.
Pass the typed arguments directly to a handler.
Test help and errors before reading stdin.
Use `command/optional-or` for positional defaults so help and handler agree.
Use `command/required-option` or `command/option-or` for a guaranteed text value.
Use `command/integer` to preserve omission and `command/integer-or` for an explicit fallback.
Run `tests/commands.sh arguments` for basic parsing, `integer-options`, `decimal-options`, `duration-options`, `text-options` or `choice-options` for typed fields, `repeated` for counts and repeated options and `subcommands` for typed routing.
Add `dependency-graph directory formats` for imports, file finding and CSV.

Keep argument position in `Kind` and parsing in `Conversion`.
Reference a converter from its declaration so unrelated commands can omit it.
Run `tests/commands.sh option-reachability` and [compare sizes](../../../../bench/size.md#cli-argument-conversion) for both users and non-users of the converter.
Test default rendering separately, as in the [decimal checks](../../../../tests/commands/decimal-options.sh).

Use [typed choices](commands/choices.md) for enum or record selections.
When every payload-free case is a valid choice, use [derived values](standard-library/defaults.md#enumerating-cases) and keep the CLI spellings explicit.
Use `(enum/alternatives fallback)` with `command/choice-or` for named options or `command/optional-choice-or` for positional arguments.
Check a middle fallback to verify that completion lists it first and retains the order of the other cases.
Pass the same declaration to the parser via `argument/choice-spec` and to `argument/choice` for the last value or `argument/selections` for every explicit occurrence.
Use [cli/parse-as](commands/cli.md) for typed single commands and [cli/run-with](commands/choices.md#subcommands) for typed subcommands.
Use `cli/run` when handlers need the parsed argument map or `cli/dispatch` for typed tags.
Declare shared options before the command array.
Include `(argument/version "1.0")` there to enable `--version` for every command.
Check omitted, empty and repeated values.
Test both argument orders and the `--` boundary.
Use `(array/literal _ ...)` where the surrounding type or sibling items supply the element type.
When deferring an operand, test source-order effects and an early exit with `./dx test tests/array-literals.test.dx`.
Keep parsing, help generation and [completion](commands/completion.md) pure in `std/argument`.
Verify the Bash adapter with `bash tests/completion.bash` including split equals signs and an empty final word.
Test with `tests/run-wasm.sh args` and check actual help, error streams and exit codes with `bash tests/test-report.sh`.
Use `tests/commands.sh test-report` to compare the command and adapter group names against the focused runner as well.
Use [process/capture](commands/processes.md#capturing-stdout) for bounded binary output.

Use [process/run](commands/processes.md#child-processes) with separate arguments for external tools.
Keep shell source fixed when passing untrusted values.
Test with `tests/run-wasm.sh process` and `tests/commands.sh --native clock process-host` on Linux and Apple Silicon macOS.

A script defines `(fn main [] unit/T ...)`.
Use `./dx run FILE` to run it or `./dx build FILE -o command.wasm` to distribute portable WasmGC.
The [command reference](commands.md) covers streams, arguments, directory grants and native packaging.

## Tests in dX

Write `(test "name" boolean-expression)` in a `*.test.dx` file.
Use [dx test](commands/tests.md) for library behavior, `./dx check FILE` for type errors and `node tests/dx-test.mjs` for runner changes.
Use `(= actual expected)`, `(text/= actual expected)` or `(equal/same actual expected)` as the final expression after setup for automatic value diagnostics.
Follow [the argument tests](../../../../tests/argument.test.dx).
Keep host integration tests for behavior that needs an external observer.
When changing discovery or caching, verify a filtered run after a dependency edit as well as a cold run.

Use [seeded tests](commands/tests.md#seeded-tests) to compare a fast algorithm against a simple reference over generated inputs.
Use [typed generators](standard-library/generation.md#typed-generators) for arrays and signed ranges.
Include fixed edge cases too.
When testing a new generator, verify its remaining state after rejection as well as the value returned.
Run `tests/run-wasm.sh random` for the independent stream check.

For [documentation tests](commands/tests.md#testing-markdown), put imports, helpers and named tests together in a fenced `dx` block.
Run `./dx test FILE.md` to check the actual text, including source locations.
For the guide suite, pass `./dx test README.md .claude/skills/dx/references/*.md .claude/skills/dx/references/*/*.md` because directory discovery skips Markdown.
In a guide that demonstrates a fence without running it, wrap the example in a longer Markdown fence.
Run `tests/commands.sh doc-test` after changes to fence scanning or block caching.
