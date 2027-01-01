# Emitting modules and executable functions

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Use `module` to compile a library for a host or another Wasm module.
It takes no names or `--from` and adds no WASI command wrapper.
The entry file exports its public functions by default.
Use `(module/exports explicit)` to expose only declared exports.

```sh
printf '%s\n' '(export/fn answer [] i32/T 42)' | wasmtime run dx.wasm module | wasm-tools print -
```

Run `tests/run-wasm.sh --modules --compiler dx.wasm` to exercise module linking, aliases and exports without functions.
Add scalar expectations to the [Wasmtime script](../../../../../tests/fixtures/module-scalar.wast).
For shared references, use the [client template](../../../../../tests/fixtures/module-reference.wast) with `<producer>` in place of the heap type returned by export `producer`.
The [generator](../../../../../tests/fixtures/module-client.dx) preserves entire recursion groups because two functions with identical parameter and result lists can have different ABI markers.

## Emitting an executable function

Pass one or more distinct public function names to `emit`.
The command checks the local graph and writes a binary module to stdout only after every reachable function lowers successfully.
Inspect the output with `wasm-tools print -` or pipe it directly to a runtime.

```sh
printf '%s\n' '(export/fn double [(x i32/T)] i32/T (* x 2))' |
  ./dx run compiler/lookup.dx emit double |
  node -e 'const bytes = require("node:fs").readFileSync(0)
    const module = new WebAssembly.Module(bytes)
    console.log(new WebAssembly.Instance(module).exports.double(21))'
```

This prints `42`.
Use `--entry` and a read grant as for graph checks.
Each requested name becomes an export in request order.
Select monomorphic entries.
Missing, private and duplicate names fail the whole request.
Exported functions share one queue of reachable helpers and one table of literals.
Reachable generic helpers specialize at concrete calls, including nested arrays and named types.
Check `signature/expands` for the expanding recursion guard shared by function specialization and heap layout.
It uses reference identity to recognize a previous argument inside a wrapper.
When optimizing `inference/substitute`, keep freshly constructed types distinct even if they have no arguments.
Check both recursive resets and the three-slot specialization model in `compiler/program.test.dx`.
Follow `instance/check` for the local graph and `instance/expanding` for the ancestry check shared with emission.
Keep the checked signature and optional expression together in `body/Function`.
Both `program` and `instance` consume it so the specialization checker can inspect a function without importing the program checker.
Check `./dx check compiler/program.dx` as well as `./dx check compiler/lookup.dx` after moving a shared type.
Keep both branches and unused lambda bodies in `demand/references` even when the emitter can discard them.
For a standard generic function or native reference, mark its declaration with `function/target-bit` in the caller’s `generic-targets`.
Set all bits for local generic references and use `body/method-op` for checked methods because later specialization can select any implementation.
The specialization graph compares partial masks only with checked standard generic declarations.
Include standard functions with explicit effect permissions, even when the entry is local.
Keep every generic function and every caller with a saturated mask whenever the graph contains any generic declaration.
A collision requires the full walk with declaration identity checks.
For editor isolation, `instance/independent` can skip that walk unless all bits are set.
Check saturated masks with `demand/references` because a caller of standard helpers alone can set every bit.
Exercise same-offset local and standard targets and the saturated case in `compiler/revision.test.dx`.
Exercise the direct, native and method paths with `./dx test --filter "non-generic caller" compiler/diagnostic.test.dx`.
Normalize substituted receivers before resolving trait methods so aliases and substitutions retain the same dispatch as emitted calls.
The types `i32/T`, `bool/T` and `unit/T` use Wasm `i32` storage.
Exported functions accept any nonzero integer as true and ignore the host value of a unit argument.

To compile the reader and its diagnostics together, run the following command.

```sh
./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx emit read location diagnostic format-error | wasm-tools print -
```

Use `checkReader` in the comparison suite to pass packed UTF-16 input and inspect the result through exported accessors.
The fixture exposes selected private helpers and their signature types in a test copy.
Inspect `separator` and `atom-end` there and `line-end` in `std/text` for text scanning.
Use `delimiter` to see integer array construction and UTF-16 conversion.
Use `maybe-i32` to inspect a floating-point input and the nominal marker for the returned option.
Use `field-context` or `open-group` to inspect the pending forms and reusable group frames.
When changing `Pending` or `Frame`, update the constructors in `checkReader` and run `tests/commands.sh --compiler FILE.wasm forms-emission`.
The emitter checks each imported standard function once per module and shares its typed body across specializations.
Use `advance` to inspect a recursive function returning a nonrecursive record.
Read its result with `struct.get` using `(type $position (struct (field i32) (field i32)))` as in `checkReader`.
The two fields hold the line and column.
Use `location` and `diagnostic` to exercise `text/format` with text and integer fields.
The generated module measures and writes decimal digits without allocating a temporary string for each number.
Use `format-error` to inspect enum payload casts after tag checks.
The `failure` helper in `checkReader` constructs each reader error in a separate module and passes it to the compiled formatter.
Supply text from another WasmGC module with a `(ref $text)` result and `(type $text (array (mut i16)))`.
See `checkTextEmission` in [the comparison suite](../../../../../tests/signatures.mjs) for a runnable adapter.

To inspect the recursive layout of a syntax tree, emit `read` from `std/reader.dx`.
The record, enum cases and array of children share a recursion group.

To follow a callback across a generic call, emit `valid-path` from `compiler/module.dx`.
Look for the declared function reference, the closure struct and the call through the predicate in `array/any`.
For a complete import graph, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/source.dx emit load | wasm-tools validate -`.
See `checkSource` in the comparison suite for an in-memory file provider and a consumer of the generated program.
The exported Wasm function takes the entry path, a loader closure and the standard library flag.

For diagnostics check stderr, a nonzero exit status and empty stdout.
See [migration tests](../migration/output.md) for coverage.
