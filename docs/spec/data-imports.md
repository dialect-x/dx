# Import JSON settings

[Specification](../../spec.md#data-modules) · [Namespaces and aliases](../../.claude/skills/dx/references/language/namespaces.md) · [Glossary](../glossary.md#content-mapper)

Save this object as `settings.json` beside `main.dx`.

```json
{"debug": true, "port": 4242, "label": "Development"}
```

In `main.dx`, quote the path and give it a local name.

```dx
(import "settings.json" :as cfg)

(fn answer [] i32/T
  (if (cfg/debug) (cfg/port) 0))
```

Run `./dx check main.dx` or `./dx build --module main.dx -o main.wasm`.
The exported `answer` function returns `4242`.
Change the number to a JSON string and the compiler reports the type mismatch at the call in `main.dx`.
Use `./dx definition main.dx 4 20` to jump to the key for `port`.

## Values and names

The [content mapper](../../compiler/content.dx) turns each member of a top-level JSON object into a public zero-argument function in memory.
Each key must be a distinct, valid dX function name after JSON escape decoding.
A key such as `"server.port"` needs a different spelling such as `"server-port"`.
The compiler checks every member even when callers use only some of them.

| JSON value | Expression | Type |
| --- | --- | --- |
| `true` or `false` | `(cfg/debug)` | `bool/T` |
| Integer from `-2147483648` through `2147483647` | `(cfg/port)` | `i32/T` |
| String | `(cfg/label)` | `text/T` |

Fractions, exponents, arrays, nested objects and `null` are unsupported.
Use [`std/json`](json.md) when the shape is dynamic or the program should read the data at runtime.

The compiler treats string contents as literal text.
An import runs no external program and generates no source file on disk.
Calls to the resulting functions have no host effects.
The compiler can discard unused functions and their constants during emission.
Treat any value you use as part of the compiled program.

## Paths and edits

Use a relative path ending in lowercase `.json` and an explicit `:as` alias.
Paths use forward slashes and exclude empty components, `.`, `..`, colons, line breaks and the reserved `std/` prefix.
An unquoted `(import settings.json :as cfg)` still loads a dX namespace from `settings.json.dx`.

A loose file uses the entry directory as its root.
A [local library](dependencies.md) uses its own source directory.
The file is private to that library even if it exposes a namespace of the same name.
Another library can call a function in an exposed namespace that reads the setting.
For a [pinned Git library](../../.claude/skills/dx/references/commands/dependencies.md#fetching-pinned-git-libraries), `dx fetch` includes settings imported from its exposed namespaces and their local dependencies.
Commit the data file with the importing source.
The lockfile covers its exact bytes even when the caller uses only another namespace.

Definitions refer to the original quoted keys.
Diagnostics and source maps use the original data file and the same position conventions as dX sources.
Edits to that file invalidate the corresponding compiler inputs.
[Embedded callers](../guide/embedding.md) supply the JSON text under its path alongside their dX files.

Run `./dx test tests/settings.test.dx` for a [working example](../../tests/settings.test.dx) with [escaped JSON strings](../../tests/fixtures/settings.json).
The [compiler tests](../../compiler/content.test.dx) cover malformed inputs, name collisions, editor queries and reuse of previous snapshots.
