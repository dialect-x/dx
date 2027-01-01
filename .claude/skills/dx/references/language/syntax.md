# Source files, documentation and the reader

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use the [live spec](../../../../../spec.md) for the current milestone.
dX source uses S-expressions and the `.dx` extension.
Save it as UTF-8 without a byte order mark.
If the compiler reports `U+FEFF` at the start of a file, save that file as UTF-8 without a BOM in your editor.
Formatting and delimiter repair preserve the mark.
Check a file with `./dx check FILE` or run a command with `./dx run FILE`.
See [local libraries](namespaces.md#local-libraries) for resolving imports across projects.

Indent dX source with two spaces per level.
Put each continued child form one level deeper than its parent’s line.
Run `./dx fmt FILE...` to format files or `./dx fmt --check .` to check a directory tree.

## Documentation comments

Preview a reference page with `./dx run support/manual.dx std/comment < std/comment.dx > comment.html`.
The [generator](../../../../../support/README.md#generating-an-api-page) displays public signatures and escapes text and code.

Start a module overview with exactly `; @module` on the first line.
Follow it with a summary of the module's purpose and any shared conventions or examples.
Derive the namespace and declarations from source so moving the file requires no heading edits.
Use a bare semicolon between paragraphs and an empty source line to end the overview.
In existing modules without an overview, an ordinary first comment still documents the following form.

```lisp
; @module
; Formats measurements for display.
;
; Rounds only after converting units.

(import std/text)
```

Run `./dx test std/comment.dx` to exercise a header's fenced `@example` in its own module.
Use `tools/check-docs.sh` to check summaries and tag usage.
Append one or more relative module paths for a focused check or `--list` for the repository inventory.

A block of single-semicolon comments immediately before a form documents that form.
A blank source line breaks the association.
Use a line containing just `;` to separate Markdown paragraphs within a block.
A comment after the closing delimiter on the same line is a tail comment on that form.
A tail comment can stand alone for a short declaration.

```dx
(import std/array)
(import std/option)

; Looks up an item by index.
;
; Negative indices count as out of bounds.
; @param index Zero-based position in `items`.
; @returns `None` when the position is outside the array.
(export/fn (lookup T) [(items (array/T T)) (index i32/T)] (option/T T)
  (array/maybe-get items index))

(export/struct Point [(x i32/T) (y i32/T)]) ; A point in pixel coordinates.

(test "lookup treats a negative index as out of bounds"
  (= (option/value-or (lookup (array/literal _ 42) -1) 0) 0))
```

Start with what the declaration does.
Use Markdown for identifiers, links and examples.
Borrow the `@param` and `@returns` tags from JSDoc when callers need more detail.
Write each tag on its own line after the summary.
Use the exact name from the function signature after `@param`.
Describe destructured inputs in prose because their individual bindings are local to the function.
Document each parameter at most once and use one `@returns` description for all outcomes.
Keep types in the signature and describe units, bounds, ownership or failure behavior in the comment.
Inside a fenced Markdown example, lines beginning with `@param` or `@returns` belong to the example.
Keep side effects in prose.
The [documentation checker](../../../../../support/check-docs.dx) checks top-level declarations in maintained modules.
The reader ignores comments during compilation.
Use [`@example`](../commands/tests.md#testing-source-examples) for a fenced example that should run during testing.

## Reader

[The reader](../../../../../std/reader.dx) returns all top-level forms in source order.
The seven form kinds are null (`null`), boolean (`true`, `false`), number (`-2.5`, `1e3`), string (`"Ada"`), keyword (`:name`), symbol (`+`, `http/get`) and list (`(f a b)`).

- Parentheses group forms.
  Whitespace and commas separate them.
  A semicolon outside a string starts a comment through the end of the line.
- Strings and decimal numbers use JSON syntax.
  The reader keeps both the written digits and the IEEE 754 double value.
  Integer positions accept `1.0` and `10e-1` because both denote exactly one.
  They reject `1e-400` and `1.00000000000000001` even though rounding to binary64 gives zero and one respectively.
- A lowercase `0x` prefix followed by one or more ASCII hexadecimal digits denotes a 32-bit integer bit pattern.
  Digits accept either case and any number of leading zeroes.
  For example, `0x2A` is `42` and `0xffffffff` is `-1` in an `i32/T` expression.
  A complete hexadecimal token above `0xffffffff` is a read error.
  Use `(i64/literal "0xFFFFFFFFFFFFFFFF")` for a 64-bit pattern.
- Other tokens such as `01`, `1e+`, `0X10`, `-0x1`, `0x`, `0xG` and `0xA_B` remain symbols.
  A leading colon with a nonempty remainder creates a keyword.
  A bare colon is a read error.
- Slashes are ordinary symbol characters.
  The keyword `:name`, the symbol `name` and the string `"name"` produce distinct forms.
- Brackets and braces expand during reading.
  `[a b]` becomes `(list a b)` and `{:a 1}` becomes `(map :a 1)`.
  Directly after `new`, its record type or the base expression of `with`, braces introduce named fields, so `(new Box {value 9})` constructs by name and `(new Box (map f xs))` evaluates an ordinary positional argument.
  In a field label position, [shorthand](../types/fields.md#field-shorthand) expands `:value` into `value value` and keeps the written token as the source location for both symbols.
- Syntax errors carry zero-based offsets in UTF-16 code units.
  An unexpected closing delimiter points to the closer.
  An unclosed group points to its opener.

Each output line is a JSON event.
A list starts with `["list"]` and finishes with `["end"]`.
Number events carry the hexadecimal binary64 bit pattern so signed zero and overflow compare exactly.
