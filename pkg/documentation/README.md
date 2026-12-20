# Documentation source reader

Expose this directory as a local library with `(depend doc (path "../documentation"))` in a sibling project's `dx.lib`.
Import `doc/markdown` to separate top-level backtick and tilde fences from prose.
Use `doc/tag` to inspect documentation tags and `doc/declaration` to extract public signatures.

- `check/inspect-source` returns the optional header issue and an entry for every checked public form.
  Each entry contains the declaration line, form head and first issue if present.
  The checker skips Markdown fences and distinguishes documentation tags from annotations such as `@param-unit`.
- `declaration/entries` extracts public top-level functions, host function imports, memories, data types, aliases and traits from a dX module.
  Each entry retains zero-based UTF-16 offsets for the opening delimiter and name token, one-based declaration and comment lines, leading Markdown and tail text.
  Function signatures omit the body and opaque types show only their kind and name.
  The reader uses source syntax and does not perform a visibility or type check.
- `markdown/parts` returns prose lines and fenced regions in order.
  A fence records its first info word and the lines of its delimiters.
  An unfinished fence has no closing line.
- `markdown/code-blocks` returns only closed fences with a one-based opening line and a half-open UTF-16 body range.
  Slice the original text from `start` to `end` to keep indentation and line endings.
- `markdown/for-each-example` visits closed `dx` bodies containing a literal substring.
  Its callback receives the original one-based dX fence number and the matching code block.
- `markdown/format-examples` formats only closed `dx` and `lisp` bodies.
  It accepts incomplete code fragments and preserves prose, fence markers and other languages.
- `tag/collect` reads a Markdown body such as the `markdown` field of a `comment/Block`.
  It reports tags at the start of prose lines, including unknown names.
  The value excludes the name and one separator.
- `tag/examples` reads an entire dX source file.
  It returns half-open line ranges for closed `dx` fences immediately following a standalone `@example` in a module or leading declaration comment.
  Slice the original lines to retain indentation and source coordinates.
- `tag/example-source` exposes these examples in the original module by replacing each leading semicolon with a space and normalizing line endings to LF.
  It returns `None` when the module has no marked examples.

Line numbers start at one.
CR, LF and CRLF each count as one line ending.
The reader handles top-level fences with up to three leading spaces.
Unicode separators in the info string delimit words without starting a new source line.
It leaves nested containers, emphasis, links, backslash escapes and HTML uninterpreted.

## Markdown blocks

Use `markdown/blocks` to read a guide or the Markdown body of a comment.
Each block carries its one-based opening line relative to that input.

- `Paragraph` holds inline content from consecutive prose lines.
  Blank lines separate paragraphs and soft line breaks become spaces.
  Pass `:keep-breaks true` to preserve each soft break as LF for source line diagnostics.
- `Heading` carries an ATX level from one to six and inline content.
  Use up to three spaces before the opening hashes and whitespace before an optional closing run.
- `Pre` carries the language and literal code without the fence markers.
  It removes up to the opening fence's indentation from each body line, normalizes line endings to LF and preserves a missing final newline in unfinished fences.

Inline content is an array of `Plain` and `Code` spans.
Backtick runs of the same length delimit a code span, so a longer run can quote a shorter one.
Unmatched runs remain plain text.
A span with a space at both ends loses one space at each end unless all its contents are spaces.
Escape both text and code when generating HTML.

## Reading a section

Use [`link/outline`](link.dx) to list headings in source order.
Each entry carries its one-based line, zero-based UTF-16 start, level, title and unique fragment without the leading `#`.
The title includes the contents of code spans without their backticks.
Use `markdown/for-each-heading` to visit the inline spans directly.

Use `link/find-headings` to match a literal substring of a title or fragment under Unicode full case folding.
Pass `:contains` to require another case-folded substring in the original Markdown, including the heading line, fenced examples and link destinations.
The first heading starts the first searchable span.
Each span ends just before the next heading at any level, so a match belongs to one heading.
A blank filter matches everything.
The optional `:within` fragment limits the search to one section, including the heading itself.
The search keeps the original lines and suffixes, so a match for a duplicate heading still points to the right section.
An unknown section returns `None` and a search with no matches returns `Some` with an empty array.

Pass a source string and a fragment to `link/section` to read the [original Markdown](../README.md#reading-one-markdown-section).
The result starts at the beginning of the heading line and stops before the next heading at the same level or closer to the root.
It includes intervening blank lines and preserves a missing final newline.
An unknown fragment returns `None`.

## Local links

Use `link/read` with a page path and its Markdown text to collect heading IDs and outgoing links in source order.
The reader recognizes single-line `[label](path#fragment)` links with bare destinations, including `#fragment` on the same page.
It resolves paths relative to the page and leaves the filesystem check to the caller.
Code spans can appear inside a label.
Fences, code spans and external URLs contribute no links.
The `image` field distinguishes image destinations from links that a reader can follow.

Use [`navigation/depths`](navigation.dx) to measure the shortest route from an index to each reachable page.
Supply a reader that returns a parsed page and a resolver that maps a path to a canonical page name or `None`.
The [link checker](../check-links.dx) resolves directories through their `README.md` and ignores destinations outside its inventory.

For plain ATX headings the reader lowercases the text, keeps letters, decimal digits, hyphens and underscores and replaces spaces with hyphens.
Repeated IDs receive the first unused numeric suffix starting at `-1`.
Use `link/has-line` with a source string and a fragment such as `L12` to check a line reference.

Run `dx test .` with the dX launcher on your path.
