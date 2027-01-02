# Locating declarations, patterns and bindings

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

For a native tag, table, global or linear memory, place the cursor on its declared name, a use or its target inside an export.
The self-hosted compiler shows the signature without the name, initializer or host import strings.
Imported types use the names visible in the current namespace.
Use `dx definition` at the same position to follow the declaration.

| Declaration | Result of `dx type` |
|---|---|
| `(tag stop [])` | `(tag [])` |
| `(tag ask [i32/T] i64/T)` | `(tag [i32/T] i64/T)` |
| `(tag ask [i32/T] [i32/T i64/T])` | `(tag [i32/T] [i32/T i64/T])` |
| `(table entries funcref 1 4)` | `(table funcref 1 4)` |
| `(global (mut count) i32/T 0)` | `(global (mut i32/T))` |
| `(import/global limit "env" "limit" i32/T)` | `(global i32/T)` |
| `(memory heap 1)` | `(memory i32/T 1)` |
| `(memory heap i64/T 2 8 :shared :page-size 1)` | `(memory i64/T 2 8 :page-size 1 :shared)` |

A [memory signature](../wasm-interop/memory.md) shows the address width even when the declaration uses the default.
It preserves an explicit page size and prints limits above 2⁵³−1 as exact `i64/literal` bit patterns.
In `(memory/init heap seed 0 0 1)`, query `heap` for the memory signature or follow `seed` to the data segment.
The same memory signature is available on the target of an active `data` segment.

Place the cursor on a written `_` in a private result, local binding, lambda annotation or array constructor to inspect the inferred type.
For example, the `_` in `(fn zeros [] (array/T i64/T) (array/new-default _ 2))` reports `i64/T`.

For example, try these positions in [the file finder](../../../../../tools/find-files.dx).

| Line | Column | Identifier | Output |
|---|---|---|---|
| 9 | 14 | `show` | `(-> (result/T directory/Visit directory/WalkError) unit/T)` |
| 11 | 7 | `Err` | `(-> directory/WalkError (result/T directory/Visit directory/WalkError))` |
| 11 | 13 | `problem` | `directory/WalkError` |
| 13 | 39 | `path` | `text/T` |
| 36 | 6 | `main` | `(-> unit/T)` |

Local bindings include parameters, captures, destructuring and match variables.
A local callback shadows a named function.
Query a named function at its declaration, direct call or use as a value.
This includes private functions and host imports.
Generic declarations retain their symbolic parameters.
A call shows the inferred signature in declaration order, including parameters with defaults.
A target inside `ref/func` reports its native `FnRef` type.
Imported nominal types use the caller's qualifier.

Query a field at its declaration, named constructor label, record pattern, `get`, `set` or `with`.
A label reports the stored field type.
A constructor shorthand such as `:item` refers to the supplied local.
For an optional field, the local can be `bool/T` while the field stores `(option/T bool/T)`.

Use `dx type` on the type name in `new`, `variant` or `variant/fn` to see the constructed type with inferred arguments.
For example, when `(variant o/T None)` supplies an optional integer, `o/T` reports `(o/T i32/T)` and `None` reports `(-> (o/T i32/T))`.
Use `dx definition` on a written alias to follow its own declaration.

Query an enum case at its declaration, in a `variant` or `variant/fn` expression, or inside a match pattern.
The signature lists payload types in order followed by the enum result.
A case with no payload has a zero-argument signature such as `(-> (o/T i32/T))`.
Declarations show symbolic parameters.
In a field or parameter default such as `(variant _ Quick)`, query `_` for the declared enum type and `Quick` for its zero-argument constructor signature.
Nested patterns and each `:or` alternative show the type at that position.

Query a trait method at its declaration, the method label in an `impl`, or a call.
The declaration keeps `Self` and the trait's associated types symbolic.
The implementation substitutes its receiver and item definitions.
A call also includes the inferred method arguments.
For example, in [std/fold.dx](../../../../../std/fold.dx) the `fold` labels give these signatures.
The second command lists each implementation and starts with the one for arrays.

| Command | Type |
|---|---|
| `./dx type std/fold.dx --select '(inside (form export/trait Foldable) (atom fold))'` | `(-> Self Acc (-> Acc (type/of Foldable Item Self) Acc) Acc)` |
| `./dx type std/fold.dx --select '(inside (form impl Foldable) (atom fold))'` | `(-> (array/T E) Acc (-> Acc E Acc) Acc)` |

Query the associated type name in `(type Item)` or `(type Item E)` to inspect the projection or its definition.
When a method parameter and receiver parameter share a name, the displayed method parameter gains an apostrophe, such as `A'`.
If the method already declares `A'`, the colliding `A` appears as `A''`.
These names affect only the displayed signature.
Static signatures list only value arguments and the result.

Query the `_` in `(array/literal _)` to inspect the inferred element type.
For a partial element annotation such as `(array/literal (pair/T _ _) ...)`, each underscore reports its own component.
See [compound argument inference](../types/partial.md) for an example where a surrounding call determines the element type.

The whole module must check successfully.
A source error or a position with no type exits with status 1.
Invalid arguments exit with status 2.
Literals and arbitrary expressions are outside this query.

Use `dx type`, `dx definition` or `dx references` on the function name in `start`, `export` or `export/values`.
For example, in `(export "identity" m/identity)`, select `m/identity`.
The quoted host label has no dX binding.
For `export/values`, the type query shows the dX function signature before host adaptation.

Use `./dx definition FILE LINE COLUMN` on a local variable, function reference, record field, enum case, named type, trait or trait member.
It prints the absolute path, line and column of the declared name as `PATH:LINE:COLUMN`.
For example, `./dx definition tools/find-files.dx --select '(atom repository-path/files)'` leads to `files` in `tools/repository-path.dx`.
With `--select`, the command prints a JSON array with the span and definition of each match.
The same one-based coordinates apply to both commands.
Imported aliases, generic functions, inline namespaces and source-backed standard library functions work.
A primitive instruction or a position without a target exits with status 1.

Local references lead to the parameter, `let`, `let/*` or pattern that binds the name.
A binding initializer sees the preceding scope.
A closure keeps the bindings visible where it was defined.
A call through an alias points to that alias, even when the compiler inlines the call.
An explicit `ref/func` or `ref/values` names the top-level declaration even when a local has the same spelling.
Try `./dx definition tools/find-files.dx --select '(inside (form fn show) (atom step))'` for the parameter `step` and replace `step` with `problem` for the pattern variable.

Field labels in `get`, `set`, named `new`, `with` and record patterns lead to the field on the checked record type.
In `{value value}` the first name leads to the field and the second to the local.
[Shorthand](../types/fields.md#field-shorthand) such as `:value` leads to the field.
When a pattern binds `:value`, a later use of the local leads back to the colon in that pattern.

Enum case names in `variant`, `variant/fn`, defaults and match arms lead to their original declaration.
Try these selectors with `./dx definition tools/find-files.dx --select QUERY`.

| Query | Reference | Declaration |
|---|---|---|
| `(inside (form fn show) (atom Err))` | `Err` | Result case in [std/result.dx](../../../../../std/result.dx) |
| `(inside (form fn show) (atom path))` | `path` on `problem`, then on `item` | `WalkError` and `Visit` fields in [std/directory.dx](../../../../../std/directory.dx) |

Use `dx definition` on the label in `(leave :done value)` to find the nearest enclosing `block` named `:done`.
A loop with the same label does not hide the block.
Use `dx type` at either label to inspect the block result.

Type annotations lead to the written struct, enum, type alias or generic parameter.
Each name in a nested type has its own target.
A type parameter shadows a same-named declaration.
Built-in types such as `i32/T` have no dX declaration and return a miss.

Follow an alias one step at a time.
In the file finder, `./dx definition tools/find-files.dx --select '(inside (form fn show) (atom directory/Step))'` leads to the `Step` alias in [std/directory.dx](../../../../../std/directory.dx).
Query its right-hand side with `./dx definition std/directory.dx --select '(inside (form export/type Step) (atom result/T))'` for the result enum and replace `result/T` with `Visit` or `WalkError` for the two records.

Trait names in bounds, `:extends`, `:derive`, `impl`, method calls and `type/of` lead to the named trait.
Inside a trait, `Self` leads to that trait.
Method and associated type names lead to the contract that declares them, including inherited members.
A function named in an `impl` or after `:default` leads to the function itself.

Try `./dx definition std/fold.dx --select '(inside (form impl Foldable) (atom NAME))'` on the implementations in [std/fold.dx](../../../../../std/fold.dx).
The first match for each name belongs to the array implementation.

| Name | Declaration |
|---|---|
| `Foldable` | Trait |
| `Item` | Associated type in the trait |
| `fold` | Method contract in the trait |
| `array/fold` | Implementation function in [std/array.dx](../../../../../std/array.dx) |

For repeated queries, send `type LINE COLUMN` or `definition LINE COLUMN` lines to `./dx check --stdio FILE`.
The self-hosted checker also accepts `type --offset N` and `definition --offset N`.
Use `type --offsets N ...` or `definition --offsets N ...` to receive a `types` or `definitions` array in one reply.
Use `type --with-definition --offsets N ...` or `type --with-definition --select QUERY` for paired answers in `matches`.
Send `type --select (atom files)` or `definition --select (atom files)` without shell quotes to receive a `matches` array.
Send `references --select (inside (form iter/filter) (atom files))` to restrict the matches to one binding.
A definition reply contains `{"ok":true,"definition":"/path/to/file.dx:17:5"}` or a null definition for a miss.
Type replies have the form `{"ok":true,"type":"i32/T"}` or `{"ok":true,"type":null}` for a miss.
Invalid requests and compiler errors return `{"ok":false,"diagnostic":"..."}`.
The self-hosted session retains checked bodies and source reports across checks and position requests until the entry or a dependency changes.
A failed pass leaves no partial answers for later queries.
A subsequent edit can recover in the same process.
Test with `tests/commands.sh type-query check-edits project-edits`.
