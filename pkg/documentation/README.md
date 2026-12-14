# Documentation source reader

Expose this directory as a local library with `(depend doc (path "../documentation"))` in a sibling project's `dx.lib`.
Import `doc/markdown` to separate top-level backtick and tilde fences from prose.
Use `doc/tag` to inspect a dX module or declaration.

- `markdown/parts` returns prose lines and fenced regions in order.
  A fence records its first info word and the lines of its delimiters.
  An unfinished fence has no closing line.
- `tag/collect` reads a Markdown body such as the `markdown` field of a `comment/Block`.
  It reports tags at the start of prose lines, including unknown names.
  The value excludes the name and one separator.
- `tag/examples` reads an entire dX source file.
  It returns half-open line ranges for closed `dx` fences immediately following a standalone `@example` in a module or leading declaration comment.
  Slice the original lines to retain indentation and source coordinates.

Line numbers start at one.
CR, LF and CRLF each count as one line ending.
The reader handles top-level fences with up to three leading spaces.
It leaves inline formatting and nested Markdown containers uninterpreted.

Run `dx test .` with the dX launcher on your path.
