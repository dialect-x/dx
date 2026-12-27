# Query Markdown

[Documentation](../../../../../docs/index.md) · [Structural queries](select.md) · [Markdown reader](../standard-library/markdown.md) · [Glossary](../../../../../docs/glossary.md)

Use `dx select` to list headings or find examples within one section.
From the dX checkout, try these commands.

```sh
./dx select --forms '(nth (form heading) 1)' README.md
./dx select --forms '(inside (form heading "Writing tests") (form fence "dx"))' README.md
./dx select --forms '(inside (file "SKILL.md") (nth (form heading) 1))' .claude/skills
```

The first query prints each title as a quoted string.
The second returns the dX examples under **Writing tests**, including its subsections.
The last lists headings in every visible file named `SKILL.md` below the supplied directory.
Pass a file ending in lowercase `.md` or use an exact basename filter.
An unfiltered directory search skips Markdown.

## View structure

This document fragment has a heading, a paragraph and a code block.

```md
# Hello
Use `demo`.
~~~dx
(demo)
~~~
```

The selector sees the following [S-expression](../standard-library/parsing.md).

```sexp
(markdown (heading "Hello" "1" "1" (paragraph "2" "Use " (code "demo") ".") (fence "dx" "3" "(demo)\n")))
```

- `heading` starts with the displayed title, level and opening line.
  Each heading contains the following blocks and deeper headings up to the next heading of equal or shallower level.
  Repeated titles stay distinct.
- `paragraph` starts with its opening line.
  Plain text and inline `code` follow in order.
- `fence` holds the language, opening line and literal body with normalized line endings.
  A missing closer leaves the remaining lines in the body.
  A query for `(form demo)` cannot match text inside the fence.

All leaves are strings.
Line numbers start at one in the original file.
The [data view](search.md#inspecting-data-files) is read-only.
A path ending in `#sexp` reports offsets in the generated view.
Use [`markdown/code-blocks`](../standard-library/markdown.md#fenced-code) for original ranges in the document.

## Read complete shell examples

Select field 3 of a `fence` to get its body as a quoted string.
This query returns the four scripts in the [quantity discount walkthrough](../../../../../docs/guide/inspection.md#test-a-module-before-saving-it) in document order.

```sh
./dx select --forms '(nth (inside (form heading "Test a module before saving it") (form fence "sh")) 3)' docs/guide/inspection.md
```

A shell script can write a dX file with an `@example` comment inside a here-document.
The backticks after the comment marker stay in the script.
To extract every shell example from an editor buffer, pipe the Markdown to `./dx select --forms '(nth (form fence "sh") 3)' --stdin-file guide.md`.

## In a script

```dx
(import std/selector)
(import std/sexp)
(import std/text)

(test "select a dX fence inside a section"
  (let/* [
    (source "# Hello\n~~~dx\n(demo)\n~~~\n# Other\n~~~dx\n(skip)\n~~~")
    (view (sexp/markdown-view source))
    (pattern "(inside (form heading \"Hello\") (form fence \"dx\"))")]
    (match (selector/try-parse pattern)
      ((Ok query)
        (match (selector/try-select-source query "guide.md#sexp" view)
          ((Ok (:array form))
            (text/= (text/slice-code-units view (get form start) (get form end))
              "(fence \"dx\" \"2\" \"(demo)\\n\")"))
          (_ false)))
      (_ false))))
```

For multiple [queries](selectors.md), parse the view once with `selector/try-read` and reuse the document.
