# Static HTML fragments and documents

This library exposes the `view` namespace.
Declare `(depend html (path "../html"))` in a sibling library's `lib.dx` and use `(import html/view)`.

```lisp
(import html/view)
(import std/array)

(fn heading [(title text/T)] text/T
  (view/render (view/heading 1 (array/literal _ (view/text title)))))
```

Calling `(heading "Maps & sets")` produces `<h1>Maps &amp; sets</h1>`.
Pass plain text to `view/text` and compose fragments with `view/element`.
Each element snapshots its children and eagerly assembles their markup.
Use `view/heading` for computed levels, which clamp to 1 through 6.
The tag vocabulary includes `Article`, `Section`, `Nav` and `Aside` for document structure and `Small` for metadata.
Callers choose valid nesting.

Use `view/anchor` for a block target and `view/link` for a link to the same identifier on that page.
Give each target a unique identifier.
Letters and digits in ASCII plus `-`, `.`, `_` and `~` remain unchanged.
Other UTF-8 bytes become a colon followed by two uppercase hex digits so both the link and target use the same literal token.
The empty identifier becomes `:` and an encoding failure produces `::`.

```lisp
(import html/view)
(import std/array)

(fn guide [] text/T
  (let/* [
    (title (view/heading 1 (array/literal _ (view/text "Maps & sets"))))
    (ref (view/link "L12" (view/text "Line 12")))
    (target (view/anchor "L12" (view/element (variant _ Pre)
      (array/literal _ (view/text "(< count 10)")))))
    (body (view/element (variant _ Article) (array/literal _ title ref target)))]
    (view/document "Maps & sets" body)))
```

Use `view/document` for a complete English HTML page with an escaped title, a main landmark and embedded responsive styles.
Use `view/render` for an ordinary HTML content position.
Other contexts such as URLs, scripts and styles require different handling.
The library provides no raw markup escape hatch, browser runtime or event system.

Run `dx test .` in this directory with the dX launcher on your path.
