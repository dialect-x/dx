# POSIX paths and patterns

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import `std/path` for pure operations on text.
Only `/` separates components.
Backslashes and Unicode names are ordinary component text.
File names, extensions and parent paths preserve the original [UTF-16 units](text.md), including isolated surrogates.
Normalization, resolution and relative path calculations interpret `.` and `..` without reading the filesystem or following symbolic links.

| Operation | Result |
| --- | --- |
| `(path/normalize path)` | Remove repeated separators, trailing separators and `.`. Each `..` cancels the previous ordinary component. Keep excess `..` in relative paths and stop at root in absolute paths. Empty results become `"."` or `"/"` respectively. |
| `(path/resolve base child)` | Join the child to the base directory and normalize the result. An absolute child replaces the base. Two relative operands produce a relative path. |
| `(path/maybe-relative base target)` | Return `Some` of the relative path from the base directory to the target or `None` if the relationship is unknown. |
| `(path/relative-from base)` | Prepare the base once and return a function that takes a target and returns the same option as `maybe-relative`. |
| `(path/join base child)` | An absolute child replaces the base. An empty operand returns the other operand. Otherwise, append the child with a slash if the base needs one. |
| `(path/parent path)` | Skip trailing separators and remove the last component and its preceding separators. A single relative component or empty path yields `"."`. A root or immediate child of root yields `"/"`. |
| `(path/file-name path)` | Return `Some` of the final component after skipping trailing separators. An empty path or a string of slashes yields `None`. |
| `(path/extension path)` | Return the suffix after the final dot of the last component, excluding the dot. A leading dot alone or an empty suffix yields `None`. |

For example, `archive.tar.gz` has extension `gz`, `.env` has no extension and `.env.local` has extension `local`.
The operation preserves case and ignores dots in parent directories.

For example, `(path/parent "src//lib/λ.dx/")` yields `"src//lib"` and `(path/join "src" "../lib")` yields `"src/../lib"`.

```dx
(import std/path)
(import std/text)

(test "a source path resolves relative to its manifest directory"
  (and
    (text/= (path/resolve "project/lib" "../src/./main.dx") "project/src/main.dx")
    (text/= (path/resolve "project/lib" "/shared/main.dx") "/shared/main.dx")))
```

Relative paths compare normalized components and use `.` when the paths are equal.
Both inputs must be absolute or both must be relative.
A relative base with more unresolved parents than the target would require a directory name the caller has not supplied.
For example, going from `../src` to `lib` requires knowing the current directory’s name.

```dx
(import std/path)
(import std/text)

(test "a prepared base can resolve siblings but cannot name an unknown parent directory"
  (let from (path/relative-from "../src")
    (and
      (match (from "../test/main.dx") ((Some name) (text/= name "../test/main.dx")) (_ false))
      (match (from "lib") ((None) true) (_ false))
      (match (path/maybe-relative "/src" "/src/./") ((Some name) (text/= name ".")) (_ false)))))
```

## Path patterns

Compile once with `(glob/try-compile pattern)` and reuse the resulting `glob/T` with `(glob/matches compiled path)`.
Matching is case-sensitive and covers the entire slash-separated path.
The matcher preserves empty components and treats leading dots like any other character.
Keep normalization, directory traversal and hidden-file rules in the caller.

| Pattern | Meaning |
|---|---|
| `?` | One Unicode scalar other than slash |
| `*` | Zero or more scalars within one component |
| `**` as a complete component | Zero or more whole components |
| `\?`, `\*` and `\\` | Literal question mark, star and backslash |

Other characters are literal.
An unsupported or trailing backslash gives `(Err (InvalidEscape offset))` at the zero-based UTF-16 position of the backslash.
An unpaired surrogate gives `(Err (InvalidText offset))` at its UTF-16 position.
The first error wins, so a backslash followed by an unpaired surrogate is an invalid escape.
A path with an unpaired surrogate never matches, even under `**`.

```dx
(import std/glob)

(test "recursive patterns match direct and nested files"
  (match (glob/try-compile "src/**/?.dx")
    ((Ok pattern)
      (and
        (glob/matches pattern "src/a.dx")
        (glob/matches pattern "src/lib/🙂.dx")
        (! (glob/matches pattern "src/lib/ab.dx"))))
    (_ false)))
```
