# Static HTML fragments

This library exposes the `view` namespace.
Declare `(depend html (path "../html"))` in a sibling library's `dx.lib` and use `(import html/view)`.

```lisp
(import html/view)
(import std/array)

(fn heading [(title text/T)] text/T
  (view/render (view/element (variant _ Heading)
    (array/literal _ (view/text title)))))
```

Calling `(heading "Maps & sets")` produces `<h1>Maps &amp; sets</h1>`.
Pass plain text to `view/text` and compose fragments with `view/element`.
Each element snapshots its children and eagerly assembles their markup.
The tag vocabulary covers basic document structure and formatting.
Callers choose valid nesting.

Use the output in an ordinary HTML content position.
Attribute values, URLs, scripts and styles require different handling.
The library provides no raw markup escape hatch, browser runtime or event system.

Run `dx test .` in this directory with the dX launcher on your path.
