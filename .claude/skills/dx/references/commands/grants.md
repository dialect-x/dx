# Restricting resources and querying host access

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

On Linux x86-64, `dx inspect` and `dx run` on a built `.wasm` command use the same restricted linker.
Install a C compiler and use the Wasmtime v48.0.11 C SDK with `lib/libwasmtime.so` at `$WASMTIME_C_API` or `${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11`.
The launcher compiles the small host into a temporary directory per invocation.
A pure module with a `() -> ()` export named `_start` needs no grants.

```sh
./dx build tests/fixtures/cli/capability.dx -o demo.wasm
./dx inspect demo.wasm  # reports both denials and exits 1
./dx inspect --allow-wasi wasi:random/random@0.2.0 --allow-ffi sqlite3:sqlite3_libversion_number demo.wasm
./dx run --allow-wasi wasi:random/random@0.2.0 --allow-ffi sqlite3:sqlite3_libversion_number demo.wasm
```

The [example](../../../../../tests/fixtures/cli/capability.dx) requests a random value and checks that the installed SQLite version is at least 3.0.0.
Success is silent.
The registry also supports the monotonic clock.

| Grant | Core Wasm import | Result |
|---|---|---|
| `--allow-wasi wasi:random/random@0.2.0` | `wasi:random/random@0.2.0` / `get-random-u64` | Zero arguments, `i64` bits from Linux `getrandom` |
| `--allow-wasi wasi:clocks/monotonic-clock@0.2.0` | `wasi:clocks/monotonic-clock@0.2.0` / `now` | Zero arguments, `i64` nanoseconds from Linux `CLOCK_MONOTONIC` |
| `--allow-ffi sqlite3:sqlite3_libversion_number` | `ffi:sqlite3` / `sqlite3_libversion_number` | Zero arguments, `i32` SQLite version number |

The first adapter implements one scalar operation from the [WASI random interface](https://github.com/WebAssembly/wasi-random/blob/v0.2.0/wit/random.wit) for core WasmGC.
It does not implement component loading.
The [SQLite function](https://www.sqlite.org/c3ref/libversion.html) uses the system `libsqlite3.so.0` in `/usr/lib` or `/usr/lib/x86_64-linux-gnu`.
Prefer an exact symbol.
`--allow-ffi sqlite3` grants every registered SQLite binding, including future additions.
No guest-selected paths or symbols are accepted.

Place repeatable flags before the file.
Both spaces and `=` work.
`--deny-wasi` and `--deny-ffi` override allows in their own namespace in either order.
Unknown selectors, wildcards and extra arguments are errors.
There is no policy file yet.
Inspection prints each import decision.
A grant still requires successful signature validation.
Check the exit status.
Inspection neither loads SQLite nor runs guest initialization.
Execution validates the whole module and its import types before loading SQLite, instantiating the guest or calling `_start`.

**Use native bindings only with trusted code.**
Libraries run with host privileges.
The restricted linker supplies no Preview 1 imports, filesystem, sockets, process access, arguments, environment or standard streams.
It sets no execution budget.
Source scripts run via `dx run FILE.dx` and packaged native commands still use the existing Preview 1 command host and its separate resource flags.

## Monotonic clock

For source commands, pass `--allow-clock` before the entry file.
A reachable read without the grant fails before execution, including on a cache hit.
Unused clock functions and [pure durations](../standard-library/time.md#durations-and-monotonic-time) need no grant.

On Apple Silicon macOS, Linux amd64 and Linux ARM64, the default compiler can run scripts that need only WASI Preview 1 and the clock without Node.
For example, run `./dx run --allow-clock bench/prefix.dx` in a checkout.
On macOS and Linux ARM64, Wasmtime supplies clock reads for ordinary and [mapped runs](../../../../../docs/spec/mapping.md).
To combine the clock with a directory grant or a [child process](processes.md#child-processes) on Apple Silicon or Linux ARM64, install the [native build tools](../../../../../docs/guide/scripts.md#native-build-tools).
The same SDK supports [loopback TCP](processes.md) with v0.36.0 or later.

Native builds for Apple Silicon, Linux ARM64 and Linux amd64 record this permission at packaging time.
The embedded host cannot combine the clock adapter with stack switching.
The installed Linux clock-only runner needs the Wasmtime C SDK at installation time.
For additional grants or native builds, keep the SDK and C compiler available.

```sh
./dx run --allow-clock --allow-run /bin/echo tests/fixtures/cli/time.dx /bin/echo hello
./dx build --allow-clock --allow-run /bin/echo tests/fixtures/cli/time.dx --format native -o timed
./timed --max 250ms /bin/echo hello
```

The [example](../../../../../tests/fixtures/cli/time.dx) forwards the child's output and reports the exact elapsed duration on stderr.
The process grant is independent of the clock grant.
The optional `--max` or `-m` checks elapsed time after the child finishes.
It never interrupts the child.
A successful run that exceeds the limit exits 1.
Child failures keep their exit status.
The parser checks every limit before reading the clock or launching the child.
For example, `--max=-1ns --max=1s` exits 2 at the first limit.
Among valid limits the last one wins.

Portable builds carry the import without permissions.
The [restricted runner](grants.md) accepts the scalar `now` operation from the [WASI monotonic clock interface](https://github.com/WebAssembly/wasi-clocks/blob/v0.2.0/wit/monotonic-clock.wit).
For a clock-only command use `./dx run --allow-wasi wasi:clocks/monotonic-clock@0.2.0 clock.wasm`.
This runner does not supply the streams or process imports used by the timing example.
The source and native flags control this specific adapter.
Their existing Preview 1 host remains available.

## Querying host access

Run `./dx effects FILE NAME` with the self-hosted compiler to trace what a function can reach before tree shaking.
Use a local name or a qualified name visible from the entry file.
The compiler checks the program first, including any explicit bounds.
It neither emits Wasm nor runs the program.

```sh
./dx effects examples/serve.dx respond
./dx effects examples/hello.dx main
./dx effects examples/hello.dx cli/println
```

The request handler returns `(effects)`, meaning the checker found no host dependency.
This still allows local mutation, traps and nontermination.
The greeting command reaches several imports, including this row.

```sexp
(import/fn "wasi_snapshot_preview1" "proc_exit" (path "main" "cli/println" "cli/exit"))
```

Pass several names to check the program once and compare entry points.
The result contains one `(report "name" (effects ...))` per request inside a single `(reports ...)` tree.
Repeated names stay in request order.
An unknown or inaccessible name fails the entire request without writing a partial report.

```sh
./dx effects std/iter.dx next fold
./dx effects examples/serve.dx main respond | ./dx select --forms '(enclosing (form report) (form import/fn))' -
```

The second command selects the report for `main` because only that entry point reaches host functions.

Use `--select QUERY` to inspect functions without listing their names.
The compiler matches written top-level `fn`, `export/fn`, `import/fn` and `import/values` declarations in the entry file.
It skips nested forms, including functions inside inline namespaces.
A selector for atoms or a matching top-level declaration of another kind produces a diagnostic.

```sh
./dx effects std/iter.dx --select '(form export/fn)'
./dx effects std/iter.dx --select '(any (form export/fn fold) (form export/fn next))'
./dx effects examples/serve.dx --select '(any (form export/fn) (form fn))'
```

Selector results always use the `(reports ...)` tree.
Each selected declaration appears once in source order, including generic functions.
An empty selection returns `(reports)` after checking the program.

Parse the full report with `sexp/try-read`.
The children of `effects` are sorted by their printed form.

- Each `import/fn`, `import/values`, `import/global`, `import/memory`, `import/table` or `import/tag` row gives the module, field and one shortest call path for that combination.
- A `callback` row names an invoked parameter of the queried function, including a callback unpacked from an option.
  A parameter declared with `:effects []` inside its arrow contributes no row because callers must prove host independence.
  The report uses the parameter name even when a pattern gives the payload a different name.
  A callback from a standard result parameter carries `(case "Ok")` or `(case "Err")` before its path.
  Each case retains its own shortest path even when both callbacks bind the same effect row.
  For example, `(callback "task" (case "Err") (path "run" "recover"))` means `run` passes its error callback to `recover`, which invokes it.
  A fixed bound contributes its permitted imports when invoked and a pure fallback adds no host calls.
  For a callback reached through immutable record fields, each field name follows the parameter in selection order.
  A result field appends its case after the last field name, as in `(callback "request" "task" "action" (case "Err") (path "run"))`.
  Known closures and native callbacks keep their targets through `ref/nullable`, `ref/require-non-null` and `non-null` patterns.
  A null reference adds no callback target.
  If one branch supplies an unknown callback, the report retains the unresolved call alongside any known targets.
  Without a declared bound, a mutable or hidden field leaves the indirect call unresolved.
  For example, `(callback "box" "inner" "run" (path "invoke"))` means `invoke` calls `(get (get box inner) run)`.
  For example, `./dx effects std/iter.dx fold` reports `(callback "items" "pull" (path "fold" "next"))` and `(callback "step" (path "fold"))`.
  A query from outside `std/iter` cannot see the opaque iterator’s fields and reports the indirect call through `next` as unresolved.
  Query a caller to follow a concrete argument.
- A `method/ref` row identifies the trait, static method and type parameter of a [method effect](../language/queries.md#static-method-effects).
  For example, `(method/ref "d/T" "value" "A" (path "fresh" "d/value"))` records an open default implementation.
  Query a concrete caller to see the selected implementation’s imports.
- An `unresolved` row gives the reason and path where analysis stopped.
  Querying `cli/println` directly leaves the generic `display` method unresolved, while `main` supplies a concrete type.

A report can combine these findings.
Only an empty report establishes host independence under the checker’s rules.
Use `dx inspect FILE.wasm` for runtime requirements after compilation.

Send `effects NAME [NAME ...]` or `effects --select QUERY` to `./dx check --stdio FILE` for repeated queries.
The reply carries the report as a string, for example `{"ok":true,"effects":"(effects)"}`.
An unknown name or invalid program produces a diagnostic and leaves the session open.
