# Names, exports and imports

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Use `(wasm/memory-name bytes index)` to read the memory name map.
Indices count imported memories first.
The result is `Ok None` for a missing or empty label.
Declaration recovery reserves function names first, then eligible memory names in memory-index order.
An unnamed memory, a later duplicate, or a memory with a reserved spelling uses `m` followed by its Wasm index.
A malformed memory name map restores these positional names throughout the module.
Loads, stores, size, growth, bulk operations, data segments and export aliases all use the chosen name.

Use `(wasm/table-name bytes index)` to read the table name map.
Imported tables precede defined tables in this index space.
Recovery reserves eligible table names after function and memory names, before naming parameters and other locals.
Generated table names use `t` followed by the Wasm index.
Element initializers, indirect calls, bulk operations and re-exported tables use the same spelling.

Use `wasm/global-name` and `wasm/tag-name` with the binary and the index in the corresponding Wasm index space.
Both return the same optional label and name-section errors as `wasm/memory-name`.
After reserving table names, recovery reserves global names and then tag names.
A conflicting or ineligible name uses `g` or `tag` followed by the index.
Initializer dependencies retain their global indices during selection and use the chosen labels in emitted source.
Exception tag aliases, throws and both tagged catch forms use the same label.

After tags, recovery reserves data names and then element names in segment order.
Active and passive data declarations use the chosen label.
Active table initializers use the table name.
A passive element declaration uses its segment label.
Bulk memory and table operations, GC array and byte operations and drops use the same labels as their declarations.
Missing, ineligible or conflicting labels fall back to `dN` for data and `eN` for elements, where `N` is the original segment index including preceding active segments.
A malformed map resets only that kind of segment to positional names.

Use `(wasm/function-name bytes index)` for an imported or defined function and `(wasm/local-name bytes function-index local-index)` for a parameter or a declared local.
Both return `(result/T (option/T text/T) wasm/NameSectionError)`.
The first defined function follows all imported functions.
Local numbering starts at zero in each function, with parameters first.
A missing entry or an empty name yields `Ok None`, even when the function has an export name.

For a whole module, `(wasm/function-names bytes)` reads all nonempty labels into a map from function index to text in a single pass.
Like the individual lookup it uses the last function name subsection, including when that subsection has no names.
The [function size report](../commands/wasm.md#measuring-wasm-sections) uses this map to avoid scanning debug data for every function.

The following lookups return the same result type.
All indices start at zero.

| Call | How to count |
| --- | --- |
| `(wasm/type-name bytes index)` | Count each member of a recursion group as a separate type. |
| `(wasm/field-name bytes type-index field-index)` | Use the struct’s type index and the field’s position within that struct. |
| `(wasm/label-name bytes function-index label-index)` | Count structured control labels in instruction order within the function. Branch depth is a separate quantity. |
| `(wasm/element-name bytes index)` | Count segments in the element section, including passive and declarative segments. |
| `(wasm/data-name bytes index)` | Count active and passive segments in data section order. |

Lookup interprets the bits of each `i32/T` index as unsigned.
Indices must increase in unsigned order in each map, including nested maps for locals, labels and fields.
Duplicate or descending indices produce `UnsortedIndex` at the offending index’s first byte.
Lookup checks the whole selected subsection before returning a match.
If a producer repeats the subsection, the last map supplies its names.
Lookup skips unrelated map contents and does not check whether the named declarations exist.

`wasm/declaration` writes a valid module name into recovered dX source.
Missing or malformed optional name metadata leaves the recovered module anonymous.
Use `wasm/module-name` directly when you need diagnostics about this metadata.

Use `(wasm/exports bytes)` to decode section 7.
Each `wasm/Export` contains the UTF-8 name as dX text, its `wasm/ExternalKind` and the unsigned index bits in an i32.
Entries retain declaration order.
Empty and absent export sections both yield an empty list.
The reader checks encoding and section boundaries.
Resolving the indices and validating uniqueness belong to module validation.

Use `(wasm/imports bytes)` to read function, global, memory, table and exception tag imports in declaration order.
Each entry contains the module name, field name and descriptor.
Function and tag descriptors preserve the unsigned type index bits in i32.
Numeric globals carry their value type and mutability.
An unsupported descriptor or value type returns a typed error at its module byte offset.

A memory descriptor carries the address width, sharing flag, unsigned minimum, optional maximum and optional custom page-size exponent.
Limits retain all 64 bits in i64.
An absent exponent means the default 64 KiB page.
An explicit zero means a one-byte page and 16 means an explicit 64 KiB page.
The reader follows the WebAssembly binary grammar.
Checking whether limits and page sizes are valid for a particular engine belongs to validation.

Table descriptors use `(Table ref limits)`.
A `wasm/RefType` carries nullability and a heap type.
The reader accepts the Wasm shorthand heap types and explicit nullable and non-null forms.
A concrete `(TypeIndex i)` retains all 32 unsigned index bits.
The custom-descriptors encoding yields `(Exact i)`.
Table limits retain the address width, sharing flag and unsigned bounds.

Global imports distinguish numeric, vector and reference values.
Match `(ReferenceGlobal ref mutable)` to inspect a reference or `(VectorGlobal mutable)` for v128.
An exact function import produces `(ExactFunction type-index)`.
Index resolution and proposal validation belong to the module validator.

Compact imports share a module name and can also share a descriptor.
`wasm/imports` expands both encodings in declaration order.
Use `wasm/import-name-ranges` to find the field names in the same expanded order.
Each `wasm/NameRange` starts at the first UTF-8 byte after the length prefix and ends just past the last byte.
Both offsets are relative to the start of the binary.
An empty field has equal offsets and an empty group contributes no ranges.
The range reader validates UTF-8 without allocating text for the names.
It checks the entire import section before returning ranges, including names and descriptors of empty groups.
All three readers report the same first error and absolute byte offset for malformed imports.

To inspect the original layout, use `wasm/import-groups`.
Its `Single`, `Fields` and `Shared` variants preserve group boundaries, empty groups and the common descriptor of an empty shared group.
A nonempty outer field name reports the byte offset of that name’s length prefix.
