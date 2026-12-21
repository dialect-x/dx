# Reusing original forms in a patch

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `(rewrite SELECTOR TEMPLATE)` when each match supplies part of its own replacement.
Write one or more placeholders in the template, using `(:use)` for the whole match or `(:use INDEX ...)` for a child.
Use a [child range](#keep-a-run-of-arguments) for calls that take different numbers of arguments.
The selector sees the original document and each replacement uses the matched form's own source text.

## Wrap or unwrap

```sh
printf '%s\n' '(read a) (read b)' |
  ./dx select --source '(rewrite (form read) (checked (:use)) :expect 2)' -
# (checked (read a)) (checked (read b))

printf '%s\n' '(old a) (old (f   b))' |
  ./dx select --source '(rewrite (form old) (! (new (:use 1))))' -
# (! (new a)) (! (new (f   b)))

printf '%s\n' '(old a) (old (f   b))' |
  ./dx select --source '(rewrite (form old) (:use -1))' -
# a (f   b)
```

| Placeholder | Original text inserted |
| --- | --- |
| `(:use)` | The full match |
| `(:use 0)` | Its first child, including the head of a parenthesized call |
| `(:use -1)` | Its last child |
| `(:use 1 0)` | The first child of the second child |

Paths follow the [written positions used by `nth`](select.md).
Brackets and braces have no implicit child at index zero.
A shorthand field counts once.
The captured span keeps its internal whitespace, comments, escapes and line endings.
A comment between two children belongs to their enclosing form.

A missing child rejects the entire patch.
A selector can match nested calls to the same function, so inspect the proposed targets before using `--write`.
For example, a request to wrap both calls in `(f (f x))` fails because their ranges overlap.
The captured child must remain a complete form after expansion.
Writing `(g(:use 1))` for `(f x)` would merge `g` and `x`, so use `(g (:use 1))`.

## Reorder or repeat arguments

Use a separate placeholder for every part you want to keep.
The following edit reverses the arguments to each `pair` while preserving the spacing inside `(f   x)`.

```sh
printf '%s\n' '(pair a (f   x)) (pair b c)' |
  ./dx select --source '(rewrite (form pair) (pair (:use 2) (:use 1)) :expect 2)' -
# (pair (f   x) a) (pair c b)
```

The template `[(:use 1) (:use 1)]` copies the same child twice.
Rewrites copy syntax, so repeating an expression can run it twice and swapping arguments can change evaluation order.
Use a `let` binding when the expression must run only once.
Captured text is never interpreted again as a template.
The full edit must fit the output limit and every inserted form must still parse separately.

## Keep a run of arguments

Write `(:use FIRST .. LAST)` inside a template to copy consecutive children, including both endpoints.
For example, this edit adds a context argument to calls of different lengths.

```sh
printf '%s\n' '(log a) (log b   (f c))' |
  ./dx select --source '(rewrite (form log) (emit context (:use 1 .. -1)))' -
# (emit context a) (emit context b   (f c))
```

Both indices refer to written children of the same group.
A preceding path selects that group.
For example, `(:use 1 0 .. -1)` copies the contents of a nonempty bracketed first argument without its brackets.
Comments and spacing between the endpoints travel with the children.
Whitespace before the first child or after the last stays outside the capture.

If one call has no arguments, `(:use 1 .. -1)` has no first endpoint and the whole patch fails.
A reversed range also fails.
Use separate placeholders to [reorder children](#reorder-or-repeat-arguments).
Keep the range inside a group in a `rewrite`, which replaces the match with one expression.

## Insert sibling forms

Use `(splice SELECTOR [FORM ...])` to replace a match with one or more forms at the same level.
Write `(:use)` where the original match should go and include any spaces, comments or line breaks inside the brackets.
Only the outer brackets disappear.
A template may also contain just literal forms.

```sh
printf '%s\n' '(fn answer [] i32/T 42)' |
  ./dx select --check --source '(splice (form fn answer) [(:use)
(test "answer" (= (answer) 42))] :expect 1)' -
```

This keeps the declaration byte for byte and adds a test on the next line.
Use `:expect 1` to catch a missing or repeated declaration.
Insert before the match by moving `(:use)` to the end of the template.
Comments outside the match stay at their original side of the replacement.

A child range can become a sequence of arguments in the surrounding call.

```sh
printf '%s\n' '(send (args x   y))' |
  ./dx select --source '(splice (form args) [(:use 1 .. -1)])' -
# (send x   y)
```

An empty template, a missing child or a token merge at any boundary rejects the entire patch.
Use `remove` to delete the match.
Use the [patch API](patch-api.md) for the same operations on unsaved text.

## Combine edits

Mix `rewrite`, `splice`, `replace` and `remove` in one [simultaneous patch](patch.md).
Plain `replace` treats `(:use)` literally.
In a rewrite, comments and strings containing the characters `(:use)` have no special meaning.
Use `--check --source` with one file to type-check and print the complete revision.

```dx
(import std/selector)
(import std/result)

(fn revise [(source text/T)] (result/T selector/Batch text/T)
  (let/* [
    (rules (try/result (selector/try-parse-patch
      "(patch (rewrite (form old) (new (:use 1)) :expect 2) (remove (form stale)))")))
    (doc (try/result (selector/try-read "sample.dx" source)))]
    (selector/try-replace-many rules doc :limit 4096)))

(test "a rewrite inserts each call's own argument"
  (match (revise "(old a) (stale) (old (f   b))")
    ((Ok {source "(new a)  (new (f   b))"}) true)
    (_ false)))
```

The [selector library](../../../../../std/selector.dx) returns the expanded text on each edit.
An editor can request the same preview for an unsaved buffer through [`dx/patch`](patch-api.md#preview-an-unsaved-buffer).
