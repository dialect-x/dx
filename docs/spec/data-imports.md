# Import JSON settings

[Specification](../../spec.md#data-modules) · [Namespaces and aliases](../../.claude/skills/dx/references/language/namespaces.md) · [CSV columns](csv-imports.md) · [Glossary](../glossary.md#content-mapper)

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

## Check a settings file directly

Run `./dx check settings.json` to validate the object before importing it.
For the one-line example above, `./dx type settings.json 1 19` reports `(-> i32/T)` for the `port` getter.
`./dx definition settings.json 1 19` points to the opening quote of its key.
Select the same getter by name with `./dx type --with-definition settings.json --select '(atom port)'`.
The selector matches the decoded key, so `"p\u006frt"` also matches.
The reported span includes both quotes and all original escapes.
Only keys are searchable symbols, even in `{"1": 1}`.
The [reference search](../../.claude/skills/dx/references/commands/types.md) lists the key itself in this file.
Run it on `cfg/port` in an importing file to list uses there.

A checker session can receive edits to the JSON text with [`check-source`](../../.claude/skills/dx/references/commands/check.md).
Structural patches require dX source.
For general JSON inspection, [`dx select`](../../.claude/skills/dx/references/commands/select.md) presents a separate read-only S-expression view with its own positions.

Run `./dx build --module settings.json -o settings.wasm` to use the settings from a Wasm host.
This exports **every** key as a function under its decoded name, including unused values.
To expose only selected values, import the file in a dX module and export the functions your host needs.
A settings file is data and cannot run as a command.

To pass a record or a table from the Wasm build of `settings.json` into another module, compile its dX client with `(import "settings.json" :as cfg)` in the same directory.
Both builds must agree on the [file identity](../../verify/abi.md#nominal-record-identity) and record declaration.

## Values and names

The [content mapper](../../compiler/content.dx) turns each member of a top-level JSON object into a public zero-argument function.
Each decoded key must be distinct and valid as a public function name in a namespace.
Use one or more ASCII letters, digits, hyphens or underscores.
The operators `+`, `-`, `*`, `=` and `!=` are also valid.
A key like `"if"` works as `(cfg/if)` because the function belongs to the settings namespace.
Keys containing `/` are invalid.
A key such as `"server.port"` needs a different spelling such as `"server-port"`.
The compiler checks every member even when callers use only some of them.

| JSON value | Expression | Type |
| --- | --- | --- |
| `true` or `false` | `(cfg/debug)` | `bool/T` |
| Integer from `-2147483648` through `2147483647` | `(cfg/port)` | `i32/T` |
| Number with a fraction or exponent | `(cfg/scale)` for `"scale": 1e2` | `f64/T` |
| String | `(cfg/label)` | `text/T` |

The spelling selects the numeric type.
For example, `100` is an integer while `100.0` and `1e2` are doubles.
A double rounds to the nearest binary64 value with ties to even and keeps the sign of `-0.0`.
An integer outside the signed 32-bit range or a double that rounds to infinity produces a diagnostic at the number.

Use `[1.0, 2e0]` for a floating-point array.
The mixed array `[1, 2.0]` fails at the second element.

A nonempty array of any one of these types maps to an immutable array.
For example, save this as `settings.json`.

```json
{"ports": [80, 443], "flags": [true, false], "labels": ["0012", "🍋"]}
```

```dx
(import "settings.json" :as cfg)

(fn secure-port [] i32/T
  (immutable-array/get (cfg/ports) 1))
```

The example returns `443`.
The first item determines the type of every element.

| Expression | Type |
| --- | --- |
| `(cfg/ports)` | `(immutable-array/T i32/T)` |
| `(cfg/flags)` | `(immutable-array/T bool/T)` |
| `(cfg/labels)` | `(immutable-array/T text/T)` |

Each array has one backing value shared by all calls and aliases for that key.
Two distinct keys have separate arrays even when their values compare equal.
The compiler reports an empty array at the opening bracket and a mismatched element at its original token.
An array can contain up to 10,000 items, the same limit as a WasmGC fixed array initializer.

## Nested arrays

A top-level setting can contain an array of scalar arrays.
For example, `{"batches":[[],[1,2],[],[3]]}` gives `(cfg/batches)` the type `(immutable-array/T (immutable-array/T i32/T))`.
Use `(immutable-array/get (immutable-array/get (cfg/batches) 1) 0)` to read the first value in the second row.

The first nonempty row establishes one scalar type for every cell.
Rows can have different lengths, including zero, but at least one cell must exist.
Both the number of rows and the number of cells in any one row are limited to 10,000.
A type mismatch points to the incompatible cell in the original JSON.

The compiler puts each row in a separate entry of a [private element segment](external.md#private-element-segments).
The first getter call creates the outer immutable array and drops the segment.
Later calls return the same array.

## Single records

Group related settings in an object with scalar or array fields.
For example, save this as `settings.json`.

```json
{"server": {"port": 443, "tls": true, "label": "HTTPS"}}
```

The key `server` declares a getter and the public record type `Record-server`.
Use the import alias for both.

```dx
(import "settings.json" :as cfg)

(fn/private secure [(server cfg/Record-server)] bool/T
  (and (get server tls) (= (get server port) 443)))

(fn ready [] bool/T
  (secure (cfg/server)))
```

The getter returns one immutable record shared by all calls and aliases in the same module instance.
A second key such as `backup` declares its own type `Record-backup`, even if the fields match.
A definition query on `port` in `(get server port)` takes you to the original quoted field.

A record has 1 to 10,000 distinct fields.
Each field holds a string, boolean, signed 32-bit integer, finite double or nonempty array of one of those scalar types.
For example, `{"network":{"ports":[80,443]}}` gives `(get (cfg/network) ports)` the type `(immutable-array/T i32/T)`.
All aliases share the same immutable array.
The compiler points to the opening bracket of an empty array or the first element whose type differs.
The decoded name must be one dX symbol such as `port-id`.
A number, a keyword such as `:port` or a name with a space cannot serve as a field name.
The compiler treats `"p\u006frt"` and `"port"` as the same name.

## Arrays of objects

Use an array of objects for a table whose fields have different types.
For example, save these two rows as `settings.json`.

```json
{
  "servers": [
    {"label": "HTTP", "port": 80, "tls": false},
    {"tls": true, "label": "HTTPS", "port": 443}
  ]
}
```

The first row declares the fields of `cfg/Row-servers`.
The getter `(cfg/servers)` returns an `(immutable-array/T cfg/Row-servers)` in input order.

```dx
(import "settings.json" :as cfg)

(fn/private port [(server cfg/Row-servers)] i32/T
  (get server port))

(fn secure-port [] i32/T
  (port (immutable-array/get (cfg/servers) 1)))
```

This returns `443` even though the second row lists its fields in a different order.
The compiler matches decoded names, so `"p\u006frt"` and `"port"` name the same field.
The [record field rules](#single-records) apply to the first row.
For example, `{"routes":[{"ports":[80,443]},{"ports":[]},{"ports":[8443]}]}` declares `ports` as `(immutable-array/T i32/T)`.
The first array must be nonempty to establish its element type.
Later arrays in the same field can have different lengths, including zero.
An incompatible element points to its own token in the row that contains it.

Each array key declares a distinct record type named `Row-` followed by the exact key.
Two imports of the same file share that type and the array for that key.
The record fields are immutable.
The first call builds the array from a [private element segment](external.md#private-element-segments) and releases the segment.

Every later row must supply exactly the same fields with the same types.
A duplicate or unexpected field points to its key, a type mismatch to its value and a missing field to the closing brace.
A definition query on `port` in `(get server port)` leads to the quoted field in the first row.
In the JSON file, semantic selectors match the top-level keys and the field names in every row.
For the example above, `./dx type --with-definition settings.json --select '(atom port)'` lists both occurrences with type `i32/T`.
Each occurrence keeps its own quoted range and points to `settings.json:3:23`.
Use `./dx references settings.json 4 37` on the second row to list both keys.
A field named `port` in a different table or a top-level getter with the same name has its own definition.

## Other values

The root object can hold scalars, records and arrays of scalars, scalar arrays or records.
Nested arrays inside records, deeper arrays, objects inside records and `null` are unsupported.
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
