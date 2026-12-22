# Compile dX in memory

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

Build [the compiler module](../../compiler/adapter.dx) once from a source checkout.
The resulting WasmGC module has no host imports.
It shares a fixed 64 KiB transfer page with the [JavaScript binding](../../tools/in-memory.mjs).
Build the module and use the binding from the same checkout.
A JavaScript host can supply source text and request functions by name without starting a process for each compilation.

```sh
./dx build --module compiler/adapter.dx -o compiler.wasm
```

Run this example as an ES module from the checkout root.
It prints `42`.

```js
import {readFileSync} from 'node:fs'
import {createCompiler} from './tools/in-memory.mjs'

const compiler = createCompiler(new WebAssembly.Module(readFileSync('compiler.wasm')))
const files = {'math.dx': '(fn double [(x i32/T)] i32/T (+ x x))'}
const {bytes, error} = compiler.compile(files, 'math.dx', 'double')
if (error) throw new Error(error)
const {instance} = await WebAssembly.instantiate(bytes)
console.log(instance.exports.double(21))
```

Use `compiler.compile(files, 'math.dx')` to build the same interface as `./dx build --module math.dx`.
For [selected functions](wasm.md#build-selected-functions) the [JavaScript adapter](../../tools/in-memory.mjs) accepts one name or a nonempty ordered array of names.
Pass a second argument to `createCompiler` to supply the standard library as a source object keyed by paths such as `std/array.dx`.
Use `compiler.buildCommand(files, 'app.dx')` for a WASI command with a `main` function.
The compiler returns bytes without running the command or granting it access to any host resources.
The runtime supplies the command’s arguments, imports and permissions.

## Evaluate build-time values

By default the compiler checks [`(compile expr)`](../spec/compile.md) and reports a missing evaluator if a build needs a value.
Pass a synchronous `evaluateScalar` function to opt in.
The bundled Node binding can run a separate Wasmtime process for each value.

```js
import {readFileSync} from 'node:fs'
import {createCompiler} from './tools/in-memory.mjs'
import {evaluateScalar} from './tools/compile-evaluator.mjs'

const module = new WebAssembly.Module(readFileSync('compiler.wasm'))
const compiler = createCompiler(module, undefined, {evaluateScalar})
const project = compiler.snapshot({'value.dx': '(fn value [] i32/T (compile (* 6 7)))'})
const {bytes, error} = project.compile('value.dx')
if (error) throw new Error(error)
const {instance} = await WebAssembly.instantiate(bytes)
console.log(instance.exports.value())
```

A custom callback receives `(kind, bytes, request)`.
The bytes are a private copy of a module with one export named `value`.
The request includes an opaque `id`, a `snapshot` digest, the source `path`, one-based `line` and `column` and the expected `kind`.
Return `{value: "42"}` for an integer or `{error: "evaluation cancelled"}` for a failure.
Use canonical signed decimal strings for `i32` and `i64`, including values outside JavaScript’s safe integer range.
For `bool`, supply `"0"` or `"1"`.
For [`text`](../spec/compile.md#text-values), return a string containing a bracketed list of up to 128 unsigned decimal UTF-16 code units.
For example, `{value: "[100,88]"}` gives `"dX"` and `{value: "[]"}` gives the empty string.
Use commas without whitespace, signs or leading zeros.
This representation preserves every code unit, including an isolated surrogate.
A [floating-point computation](../spec/compile.md#floating-point-values) exports its exact bits as `i32` for `f32/T` or `i64` for `f64/T`.
Return the signed integer directly so a conversion through a host float cannot change the bits.
A custom host is responsible for isolation, resource limits and returning the result of the requested computation.

Each build starts a new exchange.
The binding retries against the same source snapshot and supplies each answer only for its matching request.
A plain module built with host answers stays out of the shared output cache.
See [raw request handling](../spec/embedding.md#build-time-exchange) for the Wasm interface.

## Keep a project in memory

For repeated builds, `const project = compiler.snapshot(files)` keeps a fixed copy of the sources.
For [JSON settings](../spec/data-imports.md) or [CSV columns](../spec/csv-imports.md), include a path such as `settings.json` or `labels.csv` with the original text in `files`.
Call `project.compile('math.dx', 'double')` or `project.buildCommand('app.dx')` to build from that copy.
Call `project.withChanges(path, changes)` to derive a new snapshot without resending the other files.
Each change supplies `text` and an optional half-open `range` with `start` and `end` positions.
Both positions use zero-based `line` and `character` values measured in UTF-16 code units within the line.
Omitting the range replaces the entire document.
Each range refers to the result of the preceding change.
Related snapshots share the parsed documents of the last successfully loaded project.
When edits change only function bodies, editor queries and plain module builds can reuse checked functions in unaffected namespaces across files.
A call such as `project.compile('math.dx')` reloads the entry and its imports before reusing the last successful plain module.
Related snapshots share this one result and each call returns an independent byte array.
Compiling selected functions or building a command still starts a fresh checking pass.
Opening a different entry can evict those documents without affecting the results of earlier snapshots.
An unknown file or an invalid range throws a `RangeError` and leaves the original snapshot intact.

```js
const project = compiler.snapshot(files)
const updated = project.withChanges('math.dx', [
  {range: {start: {line: 0, character: 0}, end: {line: 0, character: 0}}, text: '; Doubles a number.\n'},
])
console.log(updated.definitionAt('math.dx', 2, 5))
```

Source errors return a diagnostic in `error`.
A successful call returns the Wasm binary in `bytes` as a `Uint8Array` that remains valid across later requests.
The compiled program can have its own host imports.

## Query a checked snapshot

Use the same snapshot to check a program or look up a symbol without generating Wasm.
For the source above, column 5 is the start of `double`.

| Call | Reply |
| --- | --- |
| `project.check('math.dx')` | `{ok: true}` |
| `project.effects('math.dx', 'double')` | `{ok: true, effects: '(effects)'}` |
| `project.typeAt('math.dx', 1, 5)` | `{ok: true, type: '(-> i32/T i32/T)'}` |
| `project.definitionAt('math.dx', 1, 5)` | `{ok: true, definition: 'math.dx:1:5'}` |
| `project.typeAtOffset('math.dx', 4)` | `{ok: true, type: '(-> i32/T i32/T)'}` |
| `project.definitionAtOffset('math.dx', 4)` | `{ok: true, definition: 'math.dx:1:5'}` |
| `project.typesAtOffsets('math.dx', [4, 0])` | `{ok: true, types: ['(-> i32/T i32/T)', null]}` |
| `project.definitionsAtOffsets('math.dx', [4, 0])` | `{ok: true, definitions: ['math.dx:1:5', null]}` |
| `project.selectTypes('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, type: '(-> i32/T i32/T)'}]}` |
| `project.selectDefinitions('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, definition: 'math.dx:1:5'}]}` |
| `project.detailsAtOffsets('math.dx', [4])` | `{ok: true, matches: [{type: '(-> i32/T i32/T)', definition: 'math.dx:1:5'}]}` |
| `project.selectDetails('math.dx', '(atom double)')` | `{ok: true, matches: [{start: 4, end: 10, type: '(-> i32/T i32/T)', definition: 'math.dx:1:5'}]}` |

Use `project.effects(path, names)` to inspect host dependencies for one name or a nonempty array of names.
Multiple names produce a `(reports ...)` form in request order.
Use `project.selectEffects('math.dx', '(form fn)')` to get a `(reports ...)` form in source order, even for a single match or an empty selection.
Both methods return the same S-expressions as [`./dx effects`](../../.claude/skills/dx/references/commands/grants.md#querying-host-access) without running the program.

Use `detailsAtOffsets` or `selectDetails` when an editor needs both the inferred type and the declaration.
Both methods return immutable rows with workspace-relative locations.
Each field can be `null` independently.
An invalid offset rejects the whole request and leaves the snapshot available for the next query.

## Preview edits

To preview an edit to an unsaved buffer, pass a position or a selector and a replacement name.

```js
const project = compiler.snapshot(files)
const preview = project.renameAt('math.dx', 1, 14, 'n')
// {ok: true, source: '(fn double [(n i32/T)] i32/T (+ n n))'}
```

The same preview is available through `project.renameAtOffset('math.dx', 13, 'n')` or `project.renameSelected('math.dx', '(inside (form x) (atom x))', 'n')`.
The original snapshot stays unchanged.
Use the returned source only if the editor still has the revision that supplied the anchor.

Lines and columns start at one and columns count Unicode scalar values.
Offsets start at zero and count UTF-16 code units in the original source, just like JavaScript string indices.
A position with no answer returns `null` in the requested field.
Failures return `{ok: false, diagnostic}`.
Use `check` to validate the whole program since a symbol can resolve even with an invalid export.
Each snapshot keeps up to 64 recent replies including diagnostics and at most one full rename preview.
When you move the cursor within an entry, the compiler reuses the loaded sources and resolved declarations.
A successful check or position query retains checked bodies and source reports for the active graph.
Further type, definition and reference requests reuse them even when the cursor moves to a new position.
Rename previews also check the proposed source against the snapshot’s dependencies.
Changing the entry or standard library setting on a cache miss replaces the prepared graph.
For a single request, pass the sources first as in `compiler.check(files, 'math.dx')`.
