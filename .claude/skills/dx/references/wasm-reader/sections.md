# Section boundaries and metadata

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The Wasm binary reader is written in dX and ships as `std/wasm`.
Call `(wasm/sections bytes)` to check a core Wasm version 1 header and list sections in file order.
A `wasm/Section` records the ID, header offset, payload offset and byte length.
It indexes the section boundaries so callers can interpret individual payloads separately.
A typed failure carries a byte offset.

Use `(wasm/source-map-url bytes)` to read the first `sourceMappingURL` custom section.
The result type is `(result/T (option/T text/T) wasm/NameSectionError)`.
A missing section yields `Ok None`.
A present section contains exactly one length-prefixed UTF-8 string, so an empty string yields `Ok (Some "")`.
Malformed lengths, invalid UTF-8 and trailing payload bytes report absolute offsets in the binary.
The returned URL retains its original spelling.
[ECMA-426 WebAssembly source map URLs](https://tc39.es/ecma426/#sec-WebAssemblyExtractSourceMapURL)

Declare `(module/name "daily counts")` at the top level of the entry file to name the linked binary.
The declaration accepts one nonempty string per file, including spaces, quotes and Unicode text.
You can run the file as a script or build it with `./dx build`.

Use `(wasm/module-name bytes)` to read the module’s debug name as `(result/T (option/T text/T) wasm/NameSectionError)`.
The reader retains the last nonempty module name in file order.
Missing and empty names yield `None` when no nonempty name was seen.
Other name subsections are skipped by length.
Malformed framing, invalid UTF-8 in a decoded name and extra bytes within a module-name payload report absolute byte offsets.

In the type section, match `(Continuation index)` to inspect a stack-switching continuation declaration.
The reader takes an indexed heap type as a signed 33-bit immediate and returns its unsigned index bits in `i32/T`.
Use `wasm/function-type-at` on that index to resolve the signature.
The continuation declaration itself has a distinct type index.

In function bodies, `(F32Const bits)` carries one i32 word and `(F64Const bits)` carries one i64 word in little-endian Wasm order.
Match `(I32ReinterpretF32)` or `(I64ReinterpretF64)` to read those bits on the operand stack.
A truncated literal gives `Read (UnexpectedEnd offset)` at the declared body end.

For native wide arithmetic, match `(I64Add128 at)`, `(I64Sub128 at)`, `(I64MulWideS at)` or `(I64MulWideU at)`.
The offset points to the first byte of the instruction (0xfc) in the supplied buffer.
Add and subtract consume four i64 words, and each multiplication consumes two.
Each pushes the low result word followed by the high word.
A stored pair uses `(StructNew type-index)` and field reads use `(StructGet type-index field-index)`.
The reader preserves both unsigned indices.
For the four arithmetic instructions, expression recovery destructures one call to the corresponding i64 intrinsic and puts the two words on the recovered stack in Wasm order.
A native result or a direct destructuring pattern can use both words without allocating a pair.
Standalone declarations import `std/pair`.
Include that import when compiling an expression fragment yourself.
General struct construction and field access still require declaration recovery support.
