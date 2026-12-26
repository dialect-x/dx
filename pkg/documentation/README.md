# Documentation source reader

Expose this directory as a local library with `(depend doc (path "../documentation"))` in a sibling project's `lib.dx`.
For Markdown blocks and fenced source ranges, use [`std/markdown`](../../.claude/skills/dx/references/standard-library/markdown.md).
Use `doc/tag` to inspect documentation tags and `doc/declaration` to extract public signatures.

- `check/inspect-source` returns the optional header issue and an entry for every checked public form.
  Each entry contains the declaration line, form head and first issue if present.
  The checker skips Markdown fences and distinguishes documentation tags from annotations such as `@param-unit`.
- `declaration/entries` extracts public top-level functions, host function imports, memories, data types, aliases and traits from a dX module.
  Each entry retains zero-based UTF-16 offsets for the opening delimiter and name token, one-based declaration and comment lines, leading Markdown and tail text.
  Function signatures omit the body and opaque types show only their kind and name.
  The reader uses source syntax and does not perform a visibility or type check.
- `comment/for-each-public` in [`std/comment`](../../std/comment.dx) visits the complete form, name token and visible signature fields in source order.
  The token and field offsets refer to the original source so a reader can filter by name or Markdown before formatting the signature.
  Use `comment/compact-fields` to join the fields as in `dx help`, without the outer parentheses.
- `location/create` starts a line counter for one source.
  Pass nondecreasing UTF-16 offsets to `location/offset` to count preceding line endings, treating CRLF as a single break.
- `formatter/format-examples` in [`std/formatter`](../../std/formatter.dx) formats only closed `dx` and `lisp` bodies.
  It accepts incomplete code fragments and preserves prose, fence markers and other languages.
- `tag/collect` reads a Markdown body such as the `markdown` field of a `comment/Block`.
  It reports tags at the start of prose lines, including unknown names.
  The value excludes the name and one separator.
- `comment/examples` in [`std/comment`](../../std/comment.dx) reads an entire dX source file.
  It returns half-open line ranges for closed `dx` fences immediately following a standalone `@example` in a module or leading declaration comment.
  Slice the original lines to retain indentation and source coordinates.
- `comment/maybe-example-source` exposes these examples in the original module by replacing each leading semicolon with a space and normalizing line endings to LF.
  It returns `None` when the module has no marked examples.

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

Use `link/read-with` when the page has a different base, such as a [release page](../../docs/spec/self-checks.md).
The resolver receives each destination without its fragment and returns `Some` with a local path or `None` to skip the destination.
Each result keeps the original destination and line for diagnostics.

Use [`navigation/depths`](navigation.dx) to measure the shortest route from an index to each reachable page.
Supply a reader that returns a parsed page and a resolver that maps a path to a canonical page name or `None`.
The [link checker](../check-links.dx) resolves directories through their `README.md` and ignores destinations outside its inventory.

For plain ATX headings the reader lowercases the text, keeps letters, decimal digits, hyphens and underscores and replaces spaces with hyphens.
Repeated IDs receive the first unused numeric suffix starting at `-1`.
Use `link/has-line` with a source string and a fragment such as `L12` to check a line reference.

Run `dx test .` with the dX launcher on your path.
