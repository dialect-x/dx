# Reading Markdown

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md) · [Reader](../../../../../std/markdown.dx)

Import `std/markdown` to inspect source ranges, extract code or render headings and paragraphs.
Use `markdown/code-blocks` when the original spelling matters.
Use `markdown/blocks` for normalized content or [query a section](../commands/markdown.md) with `dx select`.

## Fenced code

```dx
(import std/markdown)
(import std/text)

(test "extract a code block with its original line endings"
  (let source "Notes 🍋\r\n~~~json sample\r\n  [1, 2]\r\n~~~"
    (match (markdown/code-blocks source)
      ((:array {line 2 language "json" :start :end})
        (text/= (text/slice-code-units source start end) "  [1, 2]\r\n"))
      (_ false))))
```

The `start` and `end` offsets count UTF-16 code units from zero.
The range includes everything between the two delimiter lines.
Only closed fences produce a `markdown/CodeBlock`.
The first word after the opening marker names the language.
A fence without an info string has the empty language.

Use `(markdown/for-each-code-block source "json" visit :containing "id")` to visit JSON blocks containing a literal substring.
The callback receives the one-based index and the block.
Numbering counts all closed fences of that language before applying the filter.
The language match is case-sensitive.
Omit `:containing` to visit every closed fence in that language.

Use `markdown/parts` to separate lines of prose from fenced regions in source order.
A `Fence` carries the first line, an optional last line and the language.
An unfinished fence has no closing line and consumes the remaining text.

Line numbers start at one.
CR, LF and CRLF each count as one line ending.
The reader handles top-level fences with up to three leading spaces.
Unicode separators in the info string delimit words without starting a new source line.
It leaves nested containers, emphasis, links, backslash escapes and HTML uninterpreted.

## Markdown blocks

Use `markdown/blocks` to read a guide or the Markdown body of a comment.
Use `markdown/for-each-block` to process each block as it becomes available without collecting an array.
Both functions take a complete input string and accept `:keep-breaks true`.
Each block carries its one-based opening line relative to that input.

- `Paragraph` holds inline content from consecutive prose lines.
  Blank lines separate paragraphs and soft line breaks become spaces.
  Pass `:keep-breaks true` to preserve each soft break as LF for source line diagnostics.
- `Heading` carries an ATX level from one to six and inline content.
  Use up to three spaces before the opening hashes and whitespace before an optional closing run.
- `Pre` carries the language and literal code without the fence markers.
  It removes up to the opening fence's indentation from each body line, normalizes line endings to LF and preserves a missing final newline in unfinished fences.

Inline content is an array of `Plain` and `Code` spans.
Use `markdown/inline-text` to join their text without the code delimiters.
Backtick runs of the same length delimit a code span, so a longer run can quote a shorter one.
A backslash before an opening run escapes its first backtick, while a backslash inside a code span is literal.
Unmatched runs remain plain text.
A span with a space at both ends loses one space at each end unless all its contents are spaces.
Escape both text and code when generating HTML.

Use `markdown/for-each-heading` to visit each ATX heading with its line, original line start, level and inline spans.
The line start includes indentation.
For section boundaries and unique fragments, see the [documentation package](https://github.com/dialect-x/pkg/blob/1b355beef9e670dfdec206e2613199f59b961fef37a57924f7d0c952ed1b1e86/stable/tooling/documentation/README.md#reading-a-section).
