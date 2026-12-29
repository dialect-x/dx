# Namespaces, libraries and aliases

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A namespace owns its declarations, private helpers and imports.
A library can supply many namespaces.
A Wasm module is the artifact emitted by the compiler.

Use `(import "settings.json" :as cfg)` to read [typed JSON settings](../../../../../docs/spec/data-imports.md) at compile time.
If the file contains `{"port": 4242}`, call `(cfg/port)` for an `i32/T`.
With `{"server": {"port": 80}}`, `(cfg/server)` returns a [record](../../../../../docs/spec/data-imports.md#single-records) of type `cfg/Record-server`.
Read the number with `(get (cfg/server) port)`.
With `{"ports": [80, 443]}`, `(cfg/ports)` returns a shared `(immutable-array/T i32/T)`.
A top-level array can also contain [rows of scalars](../../../../../docs/spec/data-imports.md#nested-arrays) with different lengths.
For example, `{"ports":[[],[80,443]]}` maps to `(immutable-array/T (immutable-array/T i32/T))`.
A nonempty array can contain scalars of one type or [objects with matching fields](../../../../../docs/spec/data-imports.md#arrays-of-objects).
For `{"servers": [{"port": 80}]}`, the getter returns an `(immutable-array/T cfg/Row-servers)`.
Read a field with `(get (immutable-array/get (cfg/servers) 0) port)`.

Use `(import "labels.csv" :as fruit)` to load [CSV columns](../../../../../docs/spec/csv-imports.md).
If the first row is `code,label`, `(fruit/code)` returns an `(immutable-array/T text/T)` with one value per data row.

Write `(namespace app/math :as m ...)` at file scope to define a namespace and import it in the same place.
Without `:as m`, the last path segment gives the local name `math`.
Define functions and types with local names.
Call exported functions and name exported types through the prefix from outside.
The body has its own scope and must import its dependencies.
It cannot capture the enclosing file's declarations.

```dx
(namespace app/math :as m
  (export/fn twice [(x i32/T)] i32/T (+ x x))
  (export/fn answer [] i32/T (twice 21)))

(test "call an inline namespace" (= (m/answer) 42))
```

To extract this namespace, move just its body into `app/math.dx` under the project root and replace the wrapper with `(import app/math :as m)`.
Keep the test and other callers unchanged.
The compiler uses the same owner, visibility, type identities and qualified exports in either form.
Source queries and source maps follow the physical file.
Put client tests outside the wrapper.
Keep shared state local with [`global`](../../../../../docs/spec/globals.md#private-globals) and expose functions that operate on it.
As with imported files, tests inside the namespace do not become tests of the importing file.

Declare inline namespaces at the top level of a physical file.
Use a slash-separated path for a hierarchy.
Nested wrappers are unsupported.
The compiler registers a file's inline namespaces before resolving its imports, so siblings may import each other by path.
A registered path takes precedence over disk lookup.
The compiler does not probe for an unused same-named file.
A second definition or an attempt to replace an already loaded namespace fails.
Avoid defining the same path in separate files.
The `std` prefix is reserved.

The resolver visits each path once, including cyclic imports.
Multiple clients can give one namespace different aliases.
Its implicit Wasm library exports keep canonical names such as `app/math/twice`.
Two namespaces can each have a private function with the same name.
Conflicting local import labels and duplicate function names within one namespace are errors.
See [namespace resolution](../../../../../compiler/module.dx) and [private names](../../../../../compiler/symbol.dx).

The [name checker](../../../../../compiler/name.dx) checks a public function in an imported file by its qualified name.
For example, an importer can call `(answer/get)` even though `get` names a built-in form.
The same function can fail when you check `answer.dx` as a standalone entry.
Choose a name such as `value` if the file also serves as an entry.
Private helpers use their local names, so use `unit-kind` instead of the module declaration `tag` when classifying code units.

Bundled standard-library names take precedence.
Unreachable sources are skipped.
Imported files accept declarations and imports.

## Source exports

Declarations are private to their namespace by default.
Write `export/fn` on a function that a dX caller can use.
Keep helpers as `fn`, including a command's `main`.

```dx
(namespace price
  (fn cents [(n i32/T)] i32/T (* n 100))

  ; Adds the handling fee to a whole number of dollars.
  (export/fn total [(dollars i32/T)] i32/T (+ (cents dollars) 25)))

(test "a caller uses the published price" (= (price/total 3) 325))
```

The caller can use `price/total`.
Only the owner can call `cents`.
The same rule applies when the namespace lives in `price.dx`.

Use `(export (fn ...))` to wrap one declaration or `export/*` to publish a group of declarations.
The group publishes only its children and introduces no new scope.
A test inside the group remains a test.
For a separate list of names, put `(export total)` before or after a declaration in the same namespace.
The name must identify exactly one declaration.
If a type and a function have the same name, publish the intended declaration directly.
An unknown name or a repeated export is an error.

```dx
(namespace distance
  (export/*
    ; Names a distance measured in metres.
    (type/alias Metres i32/T)

    ; Doubles a distance.
    (fn twice [(n Metres)] Metres (+ n n)))

  ; Returns a standard lap length.
  (fn lap [] Metres 400)
  (export lap))

(test "an exported alias works in a caller's annotation"
  (= (distance/twice (as distance/Metres (distance/lap))) 800))
```

Use `export/type` as shorthand for an exported `type/alias`.
Other declarations take the `export/` prefix on their usual name, such as `export/struct`, `export/enum`, `export/trait` and `export/global`.
A public signature must use publicly accessible types.
Choose `export/struct/opaque` or `export/enum/opaque` to share a type while keeping its representation private.

A library's [`expose` list](#local-libraries) selects the modules reachable by another package.
Each selected module controls its own declarations.
To offer a smaller [component interface](../../../../../docs/guide/library.md), implement its public functions in `wasm.dx` and generate or check the WIT world.
Ordinary dX exports in other modules stay out of that world.
For a core Wasm module, see [quoted host labels](../wasm-interop/exports.md) and [explicit module exports](functions.md).

## Local libraries

Place a data-only `lib.dx` next to the entry file.
A script without one keeps its ordinary file imports.
The compiler checks this directory only.

Use [`dx check lib.dx`](../../../../../docs/spec/dependencies.md#checking-a-library-declaration) to validate the declaration without loading its dependencies.
Only a leading `(library ...)` form makes `lib.dx` a manifest.

For example, start with two sibling checkouts.
In `numbers/lib.dx`, expose one namespace.

```lisp
(library "numbers"
  (source "src")
  (expose math))
```

Put the implementation in `numbers/src/math.dx`.

```lisp
(export/fn twice [(x i32/T)] i32/T (+ x x))
```

In `calculator/lib.dx`, choose the prefix `numbers` and point it at the directory containing the provider manifest.

```lisp
(library "calculator"
  (depend numbers (path "../numbers")))
```

Save the client as `calculator/math.test.dx` and run `./dx test calculator/math.test.dx` from the directory containing both checkouts.

```lisp
(import numbers/math :as m)

(test "double across libraries" (= (m/twice 21) 42))
```

- The source root defaults to the manifest directory.
  Use a relative subdirectory without `..` for `source`.
  A dependency path is relative to its declaring manifest and may name a sibling.
- A dependency prefix owns its entire namespace subtree.
  An import through it must appear in the provider's `expose` list.
  The final segment gives the default local name.
  Use `:as` to change it.
  The prefix `std` is reserved.
- A provider can import its own unexposed helpers.
  For example, `(import detail)` in `math.dx` reads `numbers/src/detail.dx`.
  Ordinary declaration privacy still applies inside exposed namespaces.
- Each library declares its own dependencies.
  Use [`dx deps`](../commands/dependencies.md) to inspect all resolved names and paths.
  Callers do not inherit the provider’s nicknames.
  A library cannot expose a path that starts with one of its dependency prefixes.
- The compiler reads each declared manifest once and loads namespace files on demand.
  It never fetches sources or executes manifest code.
  Use trusted source directories.
  Paths are normalized lexically and symlinks are not resolved for identity.

### Pinned Git dependencies

The root manifest can replace `(path "../numbers")` with `(git "../numbers" "FULL_COMMIT_ID")` in the same `depend` form.
Use a full lowercase SHA-1 or SHA-256 commit ID.
The nickname, namespace exposure rules and caller expressions stay the same.
Pinned libraries can depend on other pinned libraries.
The root project declares each additional repository with `(allow-git "../shared")` unless it already names the repository in a direct Git dependency.
This grants no import nickname.
A path inside a pinned package selects a package in the same Git tree.
Editable libraries can depend on other editable libraries and [reuse a direct pin of the root](../commands/dependencies.md#sharing-a-pin-with-an-editable-library).
Only the root can declare `allow-git`.
See [fetching a pin](../commands/dependencies.md#fetching-pinned-git-libraries).

### Shared dependencies

Suppose `factory` imports `model/item` and `query` imports `data/item`.
If both dependency paths resolve to the same directory, the two libraries share one `item/T`, even if it is opaque.
A caller can pass `(factory/make)` to `query/read` without declaring the shared dependency itself.
To import `item` directly the caller needs its own dependency declaration.

In a manifest build the compiler qualifies namespace paths with the declared library name, including local namespaces of the entry library.
For example, the default Wasm library export for the function above is `numbers/math/twice` even if a caller imports it as `n/math`.
Explicit Wasm export names are unchanged.

Use one nickname per dependency directory in each manifest.
Two distinct directories declaring the same library name are an error.
The diagnostic gives both dependency chains and manifest paths.
Cycles between libraries are rejected with the chain of names.
Namespace imports within a library can still be cyclic.

## Type aliases

Declare a transparent type alias with `(type/alias Count i32/T)`.
A function can accept `Count` and return its argument as `i32/T` without a conversion.
Targets can also be compound types, for example `(type/alias Counts (array/T Count))`, or refer to a type declared later in the same file.
Alias chains must end in a valid type.
Declare a parameterized alias with `(type/alias (Items A) (array/T A))`, then use `(Items i32/T)` as an array type.
For example, `(fn (first A) [(xs (Items A))] A (array/get xs 0))` infers `A` from an array argument.
Alias arguments can repeat or change order in the target.
Each argument resolves in the caller’s scope and the target resolves in the declaring module.
Generic parameters shadow bare type names.
Aliases for specialized records and enums can be used directly with `new` and `variant`.

For an alias cycle, the CLI prints the file, one-based line and column of the closing reference, followed by the cycle in dependency order.
Module aliases in the source resolve to their declaring module paths in the cycle.
For example, a closing reference spelled `r/B` can report `pkg/right/B -> pkg/left/A -> pkg/right/B`.
Compiling parsed forms returns `CyclicTypeAlias(path)`.
A recursive nominal type may use an alias for itself in its fields or payloads.

Each module declares its aliases with local names.
After `(import data/numbers :as n)`, use `n/Count` wherever a dX value-type annotation accepts the underlying type.
A public alias can expose an opaque type and preserves its construction and field-access restrictions.
Its target must be visible in a public signature.
Use `type/alias` for a file-local alias.
For example, `(type/alias (Local A) (Box A))` can name a private record and serve as the return type of a private helper.
Public signatures must spell the type using publicly accessible names.

Host imports, indirect calls, globals and exception tags accept aliases in their value-type annotations.
For example, a module can declare `(import/fn widen "env" "widen" [n/Count] n/Wide)` when the imported types resolve to i32 and i64.
Signature checking uses the underlying types.
A single-result function or indirect call can use a unit alias for an empty Wasm result.
For multiple native results, `import/values` and `table/call-values` accept aliases for right-nested pairs of supported Wasm value types.

An imported module declares records, opaque records and enums with local names.
For example, `std/pair` declares `(export/struct (T A B) [(first A) (second B)])`.
Clients can construct `(pair/T i32/T bool/T)` and read its fields.
Clients of `std/map` use `(map/T K V)` through functions such as `map/get` because its record is opaque.
For example, `std/option` declares `(export/enum (T Item) (None) (Some Item))`.
Its own functions use `(T i32/T)`, and clients use `(option/T i32/T)`.
A generic parameter named `T` shadows the bare enum name within its declaration.
Use `T` for the primary type when its name would repeat the module name.
For example, `(result/T i32/T text/T)` carries an i32 success or a text error.
Other types in the same module use descriptive names.
