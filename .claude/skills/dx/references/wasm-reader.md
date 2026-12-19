# Reading and recovering Wasm

[Documentation](../../../../docs/index.md) · [Glossary](../../../../docs/glossary.md)

## Inspect a module

- [Components, custom sections and feature metadata](wasm-reader/metadata.md)
- [Section boundaries and metadata](wasm-reader/sections.md)
- [Continuations](wasm-reader/continuations.md)
- [Names, exports and imports](wasm-reader/names.md)
- [Types, functions and code bodies](wasm-reader/bodies.md)
- [Struct and array instructions](wasm-reader/aggregates.md)

## Work with recursive types

- [Function groups, records and private casts](wasm-reader/groups.md)
- [Arrays of private records](wasm-reader/groups.md#private-record-casts)
- [Recursive functions, callbacks and continuations](wasm-reader/recursive-callbacks.md)
- [Custom descriptor records](wasm-reader/descriptors.md)
- [Mutually recursive records and arrays](wasm-reader/recursive-data.md)

## Recover executable code

- [SIMD operations and recovery tests](wasm-reader/simd.md)
- [Recovering a function](wasm-reader/functions.md)
- [Exception handlers and dynamic tests](wasm-reader/handlers.md)
- [Parameters, results and typed selection](wasm-reader/values.md)
- [Returns, globals and local variables](wasm-reader/locals.md)
- [Blocks, loops and conditionals](wasm-reader/control.md)
- [Globals, reference tables and active segments](wasm-reader/tables.md)
- [Function tables](wasm-reader/function-tables.md)
- [Atomic operations, linear memory and data](wasm-reader/memory.md)
- [References, callbacks and signature limits](wasm-reader/callbacks.md)
- [Reference conversions, tests and casts](wasm-reader/casts.md)
- [Element segments and known function calls](wasm-reader/elements.md)
