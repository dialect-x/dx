# Declarations, signatures and import graphs

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Run `./dx run compiler/lookup.dx fn map < std/array.dx` to locate the name token of a generic function.
The result is `<stdin>:line:column` with one-based scalar columns.
The other kinds are `type`, `trait` and `global`.
Use a qualified name to follow an inline namespace alias.
Use `--from PATH` with the namespace’s declared path to query its own scope, including private declarations.

Supply multiple names for the same query kind to load and index the program once.
Results print one per line in request order, including repeats.
The first failure exits with status 1 and leaves stdout empty.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body open-group read numeric maybe-i32
```

With `--entry FILE`, lookup follows local imports under a directory grant.
For example, query the compiler’s own sources from the repository root.

```sh
./dx run --read-dir compiler compiler/lookup.dx --entry lookup.dx fn symbol/lookup
./dx run --read-dir compiler compiler/lookup.dx --entry lookup.dx --from source fn module/collect
```

Use a relative entry path under the grant.
The entry’s parent is the source root.
Every import `a/b` refers to `a/b.dx` there, even from a nested module.
A file registers its inline namespaces before any of its imports are followed.
`--from` accepts a loaded module path without the extension.
Locations use the containing file’s grant-relative path.
The entry’s own namespace is its filename without `.dx`.
With no `--entry`, lookup only reads stdin.

Add `--std` with `--entry` to resolve `std/` paths under the granted directory, including standard library cycles.
When the entry itself begins with `std/`, its owner keeps that prefix.
Without this flag the loader skips standard library imports.
The index ignores manifests and generated declarations.
Use `./dx definition FILE LINE COLUMN` for a checked reference at a use site.

## Checking a written signature

Use `signature` in place of `fn` to check one header and print its arrow type in the function’s declaring scope.
These examples exercise a higher-order generic function and the dX signature checker itself.

```sh
./dx run compiler/lookup.dx signature map < std/array.dx
./dx run --read-dir . compiler/lookup.dx --std --entry compiler/function.dx signature check
```

The first prints `(-> (array/T A) (-> A B) (array/T B))`.
The second prints `(-> symbol/T symbol/Definition (result/T T signature/Error))`.
A signature query checks ordinary parameter names, type arguments, visibility and alias expansion.
It accepts repeated discard parameters.
It requires explicit annotations and simple binders.
It resolves function type parameter bounds such as `(K hash/Hash)` and inherited requirements.
The printed arrow omits the bounds.
It does not check the function body.
Run `./dx check FILE` for full validation.

For a repeated alias such as `(F (F T))`, [signature resolution](../../../../../compiler/signature.dx) can reuse the inner declaration and bind the outer argument afresh.
Check both written references and the fixed names in the alias body when changing this path.
Use `./dx test --filter 'repeated unary aliases' compiler/signature.test.dx` for declaration order, visibility, cycle errors and reference restrictions.
Compare [partial annotations](../../../dx/references/types/partial.md) through the editor as well as a regular build.

[Declaration checking](../../../../../compiler/program.dx) can validate a composition of earlier public unary aliases in the same unit without expanding it.
The chain must end at the declaration’s own parameter and every written argument must be valid, even under an alias that discards it.
Keep this shortcut out of cursor and recording passes so every source reference remains visible.
Use `./dx test --filter 'composed alias declarations' compiler/program.test.dx` and compare `./dx test --filter deep compiler/program.test.dx` against a control.
Include reversed declarations as a timing control because inspecting the expanded type can duplicate work.

A single-result `import/fn` has a signature with positional parameters.
Asking for its body is an error.
Emitting a function that calls it includes the host import and adapts boolean and unit results.
For `import/values`, trace `function/import-results` through `signature/pair-results` and `host-call` in `compiler/emit.dx`.
Use the `link` group for separately compiled providers and consumers.
Inspect `host-binding` for the native import and `direct-host` for the decision to reuse it.
The host adapter normalizes booleans before packing results or returning them through the native entry.
For an unchanged native signature, compare the function itself across re-exports, table entries and references.
Use `binary/FunctionSlot` to distinguish provisional host slots from local slots that move past the final imports.
Trace `emit/import-order` and `binary/write-imports` to see how host calls, references, names and exports acquire their final indices.
Test with getters that return different functions for the same field and call them in reverse declaration order.
Run the `order` group in `tests/command-exports.mjs` alongside `link` to check that pruning preserves the remaining lookups.
Test an incompatible import without a call site in a plain module and check unused imports separately in a command.
Check reference identity across re-exports and both reference forms in `tests/command-exports.mjs`.
Also check their static types because `ref/func` erases the native signature and `ref/values` preserves it.

## Checking a local import graph

```sh
printf '%s\n' '(fn f [] i32/T 1)' | ./dx run compiler/lookup.dx check
./dx run --read-dir . compiler/lookup.dx --std --entry compiler/lookup.dx check
```

Pass no names or `--from`.
The first command prints `f (-> i32/T)`.
The second checks the lookup command and its local dependencies, including unused private functions and inline namespaces.
It prints qualified names and arrow types in loader and declaration order only after the graph passes.
For [JSON](../../../../../docs/spec/data-imports.md) and [CSV](../../../../../docs/spec/csv-imports.md) imports the listing and Wasm debug names use the quoted path as the qualifier, as in `"settings.json"/port`.

When a caller masks a broken import, follow `program/check-units` and `postorder`.
After a failure the checker visits unchecked dependencies before reporting a caller error.
Preserve loader order for function listings.
Use `program/ordered-declarations` to collect host imports, data segments and element segments from dependencies before their importers.
Check overlapping writes across namespaces and use both named passive segments after instantiation.
Test a broken dependency alongside an invalid call, then fix the dependency and verify that the call error reappears.

For a single entry expression, `program/check` checks the body against `i32/T` and records its synthetic definition in `Checked.expression`.
Raw `emit main` uses that definition directly.
Keep it out of the symbol index so `(main)` cannot resolve to its own wrapper.
Give synthetic tokens empty spans so type and definition queries only see written source.
Exercise both raw emission and file loading with imports when changing this path.

`symbol/collect` checks function, type, trait and Wasm binding names before indexing them.
Keep the identifier token from the generic header or mutable binder for diagnostics.
When adding an instruction, check its reserved spelling in `compiler/name.dx` and test both a supported shape and a nearby unimplemented shape.
Test symbolic operators through a public namespace as well as directly in the entry file.
An invalid character in an entry name can hide a missing check on the qualified name of an operator.
The scalar, vector and atomic memory instruction table in `compiler/memory-op.dx` supplies both the validator and the body checker.

Use `name/primitive` for built-in types without arguments.
Check other built-in names at declaration time too.
For example, an unused alias named `array/T` must fail even when no annotation attempts to instantiate the array constructor.

Check unused types through `check-type` in `compiler/program.dx`.
For declaration errors, include an unused imported declaration in `compiler/program.test.dx` and assert the defining file and token.
A constructor or call in the test can mask missing checks by resolving the declaration on demand.
Imported standard modules supply declarations without checking their bodies.
Set a standard module as the entry to check its own functions.
Run `./dx check --compiler FILE.wasm std/result.dx` to exercise the launcher’s namespace selection.
The [release workflow](../../../../../.github/workflows/compiler-release.yml) checks every standard module through this path.
A successful program using an import only proves that its reachable definitions compiled.

Use `./dx check FILE` for full program validation.
This migration query checks function signatures and bodies within the supported subset.
It does not independently validate every unused type or trait declaration.
