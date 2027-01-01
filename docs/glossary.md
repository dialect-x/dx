# dX glossary

[Documentation](index.md) · [A–C](#a-to-c) · [D–H](#d-to-h) · [I–P](#i-to-p) · [Q–S](#q-to-s) · [T–W](#t-to-w)

## A to C

### ABI

An [application binary interface](../.claude/skills/dx/references/wasm-interop/exports.md) specifies how values such as a boolean or a pair cross a compiled function boundary.

### Adapter

The [compiler adapter](../compiler/adapter.dx) exposes dX compilation and editor queries [in memory](guide/embedding.md).
In the [emitter](../compiler/emit.dx), an adapter also names a wrapper that lets a named function use the closure calling convention.

### Alias

A [type alias](../.claude/skills/dx/references/language/namespaces.md#type-aliases) gives an existing type another name while preserving its identity.
An import alias changes how a module is named locally.

### Argument label

A [label](../.claude/skills/dx/references/language/arguments.md) such as `:offset` selects a parameter by name.
Arguments still evaluate in written order.

### Array

An [array](../.claude/skills/dx/references/standard-library/arrays.md) has a fixed number of slots.
The element type determines what each slot can store and the array type determines whether it can be updated.
The [prepend proof](../verify/array-law.md) shows how a new array can share elements while keeping its own slots.

### Associated type

An [associated type](../.claude/skills/dx/references/types/traits.md#associated-types) names a type chosen by a trait implementation, such as a collection’s item type.

### Atom

An atom is a single ungrouped token such as a name or a number in a [reader form](../std/reader.dx).
The [selector](../.claude/skills/dx/references/commands/select.md) `(atom total)` matches the token `total`.

### Binding

A [binding](../compiler/binding.dx) associates a name with a declaration or local value in a particular scope.
Two uses with the same spelling can refer to different bindings.

### Bitset

A [bitset](../std/bitset.dx) stores membership for a fixed range of nonnegative indices using one bit per index.
Use [`iter/of-bitset`](../.claude/skills/dx/references/standard-library/maps.md#bit-sets-and-equality) to visit the present indices in ascending order.

### Bootstrap

A [bootstrap](../.claude/skills/dx-compiler/references/migration/bootstrap.md) uses an existing compiler to build the compiler from source.
The [bootstrap checks](../tests/bootstrap.mjs) compare the command and adapter after rebuilding.

### Callback

A callback is a [function value](../.claude/skills/dx/references/types/functions.md) passed to another function for invocation.
In dX it can be a closure or a [native function reference](#fnref).

### Callback row

A [callback row](../.claude/skills/dx/references/language/helper-bounds.md#named-rows) describes which callback arguments can contribute host effects to a call.
For example, `(call f)` delegates the effects of invoking the parameter `f`.
A [returned helper](spec/helper-positions.md#rows-on-returned-helpers) binds its own callback positions at each invocation.
The [signature](../compiler/signature.dx) records the dependencies and [`effect/infer-rows`](../compiler/effect.dx) infers them for checked functions.

### Case

A [case](../.claude/skills/dx/references/types/enums.md) is one alternative of an enum, such as `Some` in `option/T`.
A case can carry values called its payload.

### Closure

A [closure](../.claude/skills/dx/references/types/functions.md) pairs executable code with an environment holding captured values.
Two closures can share code while retaining different captures.

### Command

A [command](../.claude/skills/dx/references/commands/targets.md) is an executable program with an entry point.
A named command target in `lib.dx` selects the source file to build or run.

### Command parser

A [command parser](../.claude/skills/dx/references/commands/supplied-arguments.md) combines argument declarations with a function that turns validated input into a typed value.
[std/command](../std/command.dx) parses supplied words and [std/cli](../std/cli.dx) reads process arguments.

### Compile expression

A [compile expression](spec/compile.md) asks the compiler to evaluate a closed computation when building the program.
The result becomes a typed constant and code needed only for that computation can disappear from the final module.

### Component

A [component](../.claude/skills/dx/references/wasm-interop/components.md) exposes a typed interface to a host through the WebAssembly Component Model.
A [named component target](../.claude/skills/dx/references/commands/targets.md#named-components) ties a dX entry file to that interface.

### Content mapper

A content mapper turns a file into typed declarations while retaining locations in the original text.
The [built-in mappers](../compiler/content.dx) expose [JSON settings](spec/data-imports.md) and [CSV columns](spec/csv-imports.md) through zero-argument functions.
A [JSON record](spec/data-imports.md#single-records) or the first row of an [array of objects](spec/data-imports.md#arrays-of-objects) also declares a type.

### Continuation

A [continuation](../.claude/skills/dx/references/wasm-interop/continuations.md) holds suspended computation.
Resuming a one-shot continuation consumes it.

### Coverage

The [coverage checker](../compiler/coverage.dx) determines which inputs a pattern can still match after earlier arms and which cases remain unhandled.

## D to H

### Demand

[Demand analysis](../compiler/demand.dx) tracks how a value is used, including whether a callback can run or its result is discarded.
During inference, [`signature/Demand`](../compiler/signature.dx) records what evidence would allow a failed type check to be retried.

### Derivation

A [derivation](../compiler/derive.dx) generates an implementation from a type declaration, such as equality on a record from equality on its fields.

### Diagnostic

A [diagnostic](../.claude/skills/dx/references/language/diagnostics.md) describes a problem and points to the relevant source location.

### Effect

An [effect](../spec.md#typed-effects) here describes potential access to the host.
The [effect checker](../compiler/effect.dx) follows reachable calls, including calls through known callbacks.

### Effect bound

An [effect bound](../.claude/skills/dx/references/language/host-access.md) limits the host calls a function may make.
The bound `:effects []` requires host-independent execution.

### Emitter

The [emitter](../compiler/emit.dx) lowers checked expressions to Wasm instructions and passes them to the [binary writer](../compiler/binary.dx).

### Entry file

The [entry file](../compiler/source.dx) is the source file where checking or building begins.
Its imports determine which other modules the loader needs.

### Enum

An [enum](../.claude/skills/dx/references/types/enums.md) defines a type whose values belong to one of a set of named cases.
Use `variant` to construct a value and `match` to inspect it.

### Fixed point

A compiler reaches a [fixed point](../spec.md#self-hosting) when another self-build with the same inputs reproduces the same Wasm bytes.

### FnRef

[`FnRef`](../.claude/skills/dx/references/wasm-interop/callbacks.md) is a typed Wasm function reference.
Use `ref/func` to take a named function’s reference and `apply` to invoke it.

### Form

A [form](../std/reader.dx) is one element of the parsed source, such as an atom, string or group.
An [S-expression](#s-expression) can contain nested forms.

### Generic function

A [generic function](../.claude/skills/dx/references/types/generic.md) declares type parameters so the same body can operate on several types.

### Global

A [global](spec/globals.md) is a typed cell initialized when a Wasm module is instantiated.
Use `mut` for a writable cell and [`global`](spec/globals.md#private-globals) to restrict its dX name to the declaring namespace.

### Grant

A [grant](../.claude/skills/dx/references/commands/grants.md) gives a running command permission to use a host resource.
Declaring an effect bound does not grant runtime access.

### Host

The host instantiates a Wasm module and provides its [imports](../.claude/skills/dx/references/wasm-interop/imports.md), such as functions for reading files or writing output.

### Host row

A [named host row](../.claude/skills/dx/references/language/helper-bounds.md#named-rows) groups the effects of one or more callback arguments under a name that can also appear in a result contract.

## I to P

### Import

An [import](../.claude/skills/dx/references/language/namespaces.md) makes definitions from another dX module available through a local name.
A quoted import exposes [JSON settings](spec/data-imports.md) or [CSV columns](spec/csv-imports.md) through a local alias.
A [host import](../.claude/skills/dx/references/wasm-interop/imports.md) declares a value or operation the Wasm host must provide.

### Inference

[Type inference](../compiler/inference.dx) fills in omitted types using constraints from expressions, arguments and expected results.

### Instance

A [compiler instance](../compiler/instance.dx) pairs a function declaration with concrete type arguments and records the specialization that requested it.
A Wasm instance is a loaded module with its own runtime state.

### Iterator

An [iterator](../.claude/skills/dx/references/standard-library/iterators.md) produces successive values on demand.
Use [`std/iter`](../std/iter.dx) to compose steps or collect a result.

### JSON Pointer

A [JSON Pointer](../.claude/skills/dx/references/standard-library/json-pointer.md) identifies a value by a sequence of object keys or array indices.
The [resolver](../std/json-pointer.dx) interprets `/servers/0/port` by following `servers`, then `0` and then `port`.
Use [`json-pointer/of-tokens`](../.claude/skills/dx/references/standard-library/json-pointer.md#build-a-pointer) to build a pointer from the path of a validation issue.

### Lambda

A [lambda](../.claude/skills/dx/references/types/lambdas.md) is an anonymous function expression such as `(lambda [n] (+ n 1))`.
It can capture values from the scope where it is defined.

### Layout

A [layout](../compiler/layout.dx) describes how a dX type is represented by Wasm values and heap types.

### Library

A [library](../.claude/skills/dx/references/language/namespaces.md#local-libraries) groups modules under a `lib.dx` manifest that declares what consumers can import.

### Lint rule

A [lint rule](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/incubator/tooling/analysis/README.md) uses checked program facts to flag likely mistakes without running the program.
[`dx lint`](spec/bindings.md) reports unread names by default and can trace mismatched units and repeated encodings through calls.

### Lockfile

[`dx.lock`](../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries) records the pinned dependencies used to reproduce a library build.

### Lowering

[Lowering](../.claude/skills/dx-compiler/references/backend/lowering.md) translates a checked construct such as a pattern match into simpler operations the target can execute.

### Manifest

A [manifest](../std/manifest.dx) is a `lib.dx` file that describes a library, its dependencies and any named targets.

### Markdown fence

A Markdown fence delimits a code block with a run of backticks or tildes.
[`std/markdown`](../.claude/skills/dx/references/standard-library/markdown.md#fenced-code) reports the original body range for each closed fence.
Use [Markdown queries](../.claude/skills/dx/references/commands/markdown.md) to select fences inside a section.

### Method effect

A [method effect](../.claude/skills/dx/references/language/queries.md#static-method-effects) depends on the static method selected by a bounded type parameter.
For example, `(call (method/ref d/T value A))` permits the host calls of the default implementation for `A`.
The [checker](../compiler/effect.dx) compares the declaring trait, method name, receiver binder and ordered type arguments.
For a [generic method](guide/method-effects.md), the grant names one specialization such as `(prepare i32/T text/T)`.

### Model

A [verification model](../verify/effects.md#select-models) generates programs and predicts their behavior independently of the compiler under test.

### Module

A dX source module provides [namespaced definitions](../.claude/skills/dx/references/language/namespaces.md).
A [Wasm module](guide/wasm.md) is a compiled binary with imports and exports.

### Mutation witness

A [mutation witness](../verify/mutations.md) is a test case that detects a deliberately introduced error in the implementation.

### Namespace

A [namespace](../.claude/skills/dx/references/language/namespaces.md) is the scope used to resolve qualified names.
After `(import std/list)`, the prefix in `list/head` selects the list module.
A [source export](../.claude/skills/dx/references/language/namespaces.md#source-exports) makes a declaration visible outside its namespace.
A WIT world defines the separate [component interface](guide/library.md).

### Nominal type

A nominal type is identified by its declaration and type arguments.
The [identity encoding](../compiler/identity.dx) distinguishes types that would otherwise have identical Wasm storage.

### Nullable reference

A [nullable reference](../.claude/skills/dx/references/types/nullable.md) can hold either a reference of the given type or null.
Use a `non-null` pattern to obtain the required reference.

### Option

[`option/T`](../std/option.dx) represents a value that may be absent using the cases `Some` and `None`.
[Check the outer tag](../.claude/skills/dx/references/standard-library/results.md#checking-a-tag) with `option/is-some` or `option/is-none`.
Use [`option/try-map`](../.claude/skills/dx/references/standard-library/results.md#mapping-a-payload) to distinguish missing input from a failed transformation.

### Packed field

A [packed field](../.claude/skills/dx/references/types/fields.md#packed-fields) stores an integer in a narrower slot, such as 8 or 16 bits.

### Pattern

A [pattern](../.claude/skills/dx/references/types/match.md) describes the values that can match an arm and the parts to bind for use in its body.

### Pipeline

In source, a [pipeline](../.claude/skills/dx/references/language/pipelines.md) passes a value through successive first-argument calls.
The [compiler pipeline](../compiler/pipeline.dx) coordinates the stages that check a program.

### Propagation

[Propagation](../.claude/skills/dx/references/types/propagation.md) unwraps a successful value or returns early from the enclosing function on absence or failure.
Use `try/option` or `try/result` according to the result type.

### Provider

A [host provider](spec/providers.md) implements a versioned interface for a particular platform and ABI.
The [resolver](../tools/provider.dx) checks compatibility and required permissions before execution.

## Q to S

### Reachability

[Reachability](../.claude/skills/dx-compiler/references/backend/recovery.md#command-size-and-reachability) describes which definitions a program can need starting from its entry points and exports.

### Reader

The [source reader](../std/reader.dx) parses text into forms with source positions.
The [Wasm reader](../.claude/skills/dx/references/wasm-reader.md) decodes binary sections, types and instructions.
Use [dx size](../.claude/skills/dx/references/commands/wasm.md#measuring-wasm-sections) to inspect section sizes.

### Record

A [record](../.claude/skills/dx/references/types/records.md) is a named type with fields declared by `struct`.
Use `new` to construct a value and `get` to read a field.

### Recovery

[Wasm recovery](../.claude/skills/dx/references/wasm-reader/functions.md) reconstructs dX source from supported binary types and instructions.
The [Wasm reader](../std/wasm.dx) produces the source and the [recovery tests](../tests/gc-recovery.mjs) rebuild it to compare behavior.

### Recursion group

A [recursion group](../.claude/skills/dx/references/types/recursion.md#explicit-wasmgc-recursion-groups) declares WasmGC types together so they can refer to one another.

### Reserved name

The [name checker](../compiler/name.dx) reserves spellings used by module declarations, built-in forms and operations.
When a [namespace](../.claude/skills/dx/references/language/namespaces.md) is imported, its public function names are checked with their prefix.

### Result

[`result/T`](../std/result.dx) represents success with `Ok` or failure with `Err`, each carrying its own payload type.
[Check the outcome](../.claude/skills/dx/references/standard-library/results.md#checking-a-tag) with `result/is-ok` or `result/is-err`.

### Revision

A [revision](../compiler/revision.dx) describes a version of source used by a compiler session.
Queries that refer to the same offsets need the same revision.

### Rewrite

A [rewrite](../.claude/skills/dx/references/commands/rewrite.md) copies the original match or selected children into a replacement form.
For example, `(rewrite (form pair) (pair (:use 2) (:use 1)))` swaps the first two arguments of a two-argument call.
The [range](../.claude/skills/dx/references/commands/rewrite.md#keep-a-run-of-arguments) `(:use 1 .. -1)` copies the arguments of a call that takes at least one, preserving the text between them.

### S-expression

An S-expression is an atom or a delimited group of expressions.
For example, `(+ 20 22)` is a [group](../.claude/skills/dx/references/language/syntax.md#reader) with three children.

### Seed

The [seed](../tools/seed.sh) is a trusted, already compiled dX command that starts a self-build.

### Selector

A [selector](../.claude/skills/dx/references/commands/select.md) is a structural query over forms.
For example, `(form fn main)` finds the declaration of `main` and `(exact (main))` finds calls with no arguments.
A [prepared input](../.claude/skills/dx/references/commands/selectors.md#prepared-inputs) lets several selectors share one source revision or generated view.

### Session

A [session](../.claude/skills/dx/references/workflow.md#editing-an-existing-module) keeps the compiler running across requests so it can reuse unchanged work.

### Signature

A [function signature](../compiler/signature.dx) describes type parameters, inputs, result and any declared bounds.

### SIMD

[Single instruction, multiple data](../.claude/skills/dx/references/numerics/simd.md) operations act on several lanes of a vector with one instruction.

### Snapshot

A [snapshot](guide/embedding.md) holds a particular view of the workspace that can be queried or used as the starting point for edits.

### Source map

A [source map](../.claude/skills/dx/references/commands/wasm.md) relates offsets in generated Wasm to positions in the source that produced it.

### Span

A [source span](../tools/span.dx) identifies a range by its start and end offsets in the source text.

### Specialization

[Specialization](../compiler/instance.dx) selects concrete type arguments for a generic function so its body can be compiled for those types.

### Splice

A [splice](../.claude/skills/dx/references/commands/rewrite.md#insert-sibling-forms) replaces a structural match with a sequence of sibling forms.
The [selector](../std/selector.dx) fills `(:use)` with the original source of each match.

## T to W

### Target

A [target](../.claude/skills/dx/references/commands/targets.md) is a named build entry in a library manifest, such as a command or component.

### Trait

A [trait](../.claude/skills/dx/references/types/traits.md) describes methods and associated types that an implementation provides for a receiver type.

### Trait view

A [trait view](../.claude/skills/dx/references/types/views.md) packages a receiver with the operations needed to call through a trait interface.

### Tree shaking

[Tree shaking](../spec.md#tree-shaking-and-initialization) omits unreachable definitions from a compiled program while preserving required initialization.

### Type ascription

A [type ascription](../.claude/skills/dx/references/types/partial.md#partial-type-ascriptions) such as `(as i32/T value)` states the type of an expression without naming a local.
The type comes first and the value is unchanged at runtime.

### Unicode normalization

[Normalization](../.claude/skills/dx/references/standard-library/unicode.md#unicode-normalization) brings equivalent Unicode sequences into a common form.
[`std/unicode`](../std/unicode.dx) supports NFD, NFC, NFKD and NFKC.

### UTF-16 offset

A [source offset](../std/text.dx) counts UTF-16 code units from zero.
A character outside the basic multilingual plane occupies two units.
Use [`utf16/is-well-formed`](../.claude/skills/dx/references/standard-library/packed.md#utf-16-code-units) to check whether a slice contains an unpaired surrogate.
An [editor boundary](../verify/editor-boundary.md) is an in-range offset outside the interior of a surrogate pair or CRLF.
The [prefix proof](../verify/text-prefix.md) checks that a length limit never splits a surrogate pair, even [across builder fragments](../verify/builder-prefix.md).

### UTF-8 decoder

The [streaming decoder](../.claude/skills/dx/references/commands/streams.md#decoding-utf-8-chunks) carries incomplete byte sequences across chunks.
[`std/utf8`](../std/utf8.dx) checks for a truncated sequence when input ends.

### Variant

A [variant](../.claude/skills/dx/references/types/enums.md) is a value constructed by choosing an enum case and supplying its payload.

### WASI

The [WebAssembly System Interface](../.claude/skills/dx-compiler/references/lookup/command.md) defines host interfaces used by commands for services such as file access.

### WasmGC

[WebAssembly garbage collection](../.claude/skills/dx-compiler/references/backend/lowering.md) provides managed references, structs and arrays used by dX to represent values.

### WIT

[WIT](../wit/README.md) describes the interfaces that a WebAssembly component imports and exports.
Use [`dx deps --wit`](spec/components.md#indexing-a-wit-package) to list a package’s named interfaces and worlds without building a guest.
[`std/wit-id`](../std/wit-id.dx) checks the versioned names used by [component targets](spec/components.md).

### Workspace

A [workspace](../compiler/adapter.dx) supplies the source files and library roots for a group of compiler operations.
