# Building a Wasm module

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

Build a function for a Wasm host, call it from Node and recover its source.
The original and rebuilt functions each return `42`.
The subshell removes its temporary files on exit.
Recovery and checking use the same compiler selection as the launcher.

```sh
(
  set -e
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  echo '(export/fn answer [] i32/T (+ 19 23))' > "$scratch/answer.dx"
  ./dx build --module "$scratch/answer.dx"
  ./dx recover "$scratch/answer.wasm" answer > "$scratch/recovered.dx"
  ./dx build --module "$scratch/recovered.dx"
  for file in "$scratch/answer.wasm" "$scratch/recovered.wasm"; do
    node -e "WebAssembly.instantiate(require('fs').readFileSync(process.argv[1])).then(({instance}) => console.log(instance.exports.answer()))" "$file"
  done
)
```

## Pipe source and binary data

For a module `counter.dx` exporting `increment` and `read`, pipe the build directly into recovery.

```sh
./dx build --module counter.dx -o - | ./dx recover - increment read
```

You can also pipe dX source into a module build.
This Bash pipeline compiles, recovers and rebuilds a module without intermediate files.

```bash
set -o pipefail
echo '(export/fn answer [] i32/T 42)' |
  ./dx build --module - |
  ./dx recover - answer |
  ./dx build --module - -o rebuilt.wasm
```

With source on stdin, the module defaults to stdout and can import `std/` directly.
Use `./dx build --workspace . --module -` to resolve local imports from the current directory.
Diagnostics identify the piped source as `<stdin>`.
An empty stream fails the build so a failed recovery cannot silently produce an empty module.

You can also pipe source into `check`, `type`, `definition`, `references`, `rename`, `effects`, `calls` and `bindings`.
For example, rename a parameter and check the edited program without writing a file.

```sh
printf '%s\n' '(fn root [(x i32/T)] i32/T (+ x 1))' |
  ./dx rename - --select '(inside (form +) (atom x))' amount |
  ./dx check -
```

Use `--workspace DIR` before `-` to allow imports from that directory.
Use a file for a resident `--stdio` session because requests use stdin.

## Recover dX and WebAssembly text

Use `-o -` for stdout and `dx recover -` for binary stdin.
For a text pipeline use `./dx build --module counter.dx --format wat -o - | ./dx recover --wat -`.

You can also recover WebAssembly text with `./dx recover counter.wat increment read > counter.dx`.
For `.wat` files, dX runs `wasm-tools parse` and recovers the assembled module.
WAT source comments do not survive assembly.
Binary `.wasm` input works without `wasm-tools`.

The recovered source follows the same two-space indentation and multiline `let/*` conventions as `dx fmt`.
Pass just the filename to recover all exports in binary order and every supported local function, including unreferenced private bodies.
Supply export names after the file to select a subset in the given order.
For example, `./dx recover counter.wasm increment read` preserves the counter shared by both functions.
The selection can also include i32 and i64 globals, linear memories, nullable function tables and exception tags.
For example, selecting both a function and its exported memory lets the host inspect bytes written by the function.
It writes a diagnostic to stderr and exits with a nonzero status when recovery fails.
See the [Wasm reader reference](../../.claude/skills/dx/references/wasm-reader.md) for supported signatures and instructions.

## Pass numeric values to JavaScript

For an exact 64-bit integer, write `(i64/literal "9007199254740993")`.
An exported function returning i64 delivers a BigInt to a JavaScript caller.
For binary32, `(f32/literal "0.1")` rounds the decimal directly to f32.

## Resolve local imports

This example creates a project whose exported `answer` returns 42.

```sh
project=$(mktemp -d)
mkdir -p "$project/app"
echo '(export/fn twice [(x i32/T)] i32/T (+ x x))' > "$project/app/math.dx"
echo '(import app/math) (export/fn answer [] i32/T (math/twice 21))' > "$project/main.dx"
./dx build --module "$project/main.dx" -o "$project/main.wasm"
```

Imports resolve from the entry file’s directory.
With [local libraries](../../.claude/skills/dx/references/language/namespaces.md#local-libraries), each library resolves its own imports.
Two libraries can use different nicknames for one dependency and exchange values of its types.
A reader error points to the failing file, line and column.
Bundled standard-library modules are available automatically when imported.

## Build selected functions

A plain `./dx build --module` keeps [declared imports](../spec/wasm-imports.md) from the entry and its dependencies, even when the only exported function has `:effects []`.
A host can observe each import lookup during instantiation.

Use the compiler's [`emit` query](../../.claude/skills/dx-compiler/references/lookup/emission.md#emitting-an-executable-function) to choose public functions by name.
It exports the requested functions in order and omits unused function imports.
Startup code and active segments can still require host functions.
Declared memory, table, global and tag imports remain.
Use a plain build for the full interface, including explicit export labels.

From a source checkout, this example builds just the [search helper](../../tools/search.dx) that finds bytes needing JSON escapes.
It uses the memory from `std/cli` without requiring any WASI functions.

```bash
set -o pipefail
./dx run --read-dir . compiler/lookup.dx --std --entry tools/search.dx emit next-escape |
  node -e 'const bytes = require("node:fs").readFileSync(0)
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    new Uint8Array(api.memory.buffer).set([65, 66, 10])
    console.log(api["next-escape"](0, 3))'
```

The result is `2`, the offset of the newline after `AB`.
The [in-memory compiler](embedding.md) accepts the same selection as a name or an ordered array of names.

## Embed a text extension

The [dX extension](../../examples/extension.dx) turns `->` into `→` in a UTF-8 document.
The [example host](../../examples/extension-host.c) passes the document through one fixed page of Wasm memory.
The extension receives no file handles, network access or other host imports.

Use [`dx example extension edit`](installation.md#copy-an-example-to-edit) with dX v0.24.0 or later to copy the guest, tests and host to a new directory.
From a checkout, try the same files with the standalone compiler and the [native build tools](scripts.md#native-build-tools) on Apple Silicon macOS, Linux amd64 or Linux ARM64.

```sh
(
  set -e
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  ./dx build --module examples/extension.dx -o "$scratch/edit.wasm"
  cc -O2 -pthread -I"$sdk/include" examples/extension-host.c "-L$sdk/lib" -lwasmtime \
    -Wl,-rpath,"$sdk/lib" -o "$scratch/host"
  printf 'draft -> review -> publish\n' | "$scratch/host" "$scratch/edit.wasm"
  printf '5\na->b\n1\n\3775\nc->d\n' | "$scratch/host" --stdio "$scratch/edit.wasm"
)
```

The first command prints `draft → review → publish`.
Both input and output must fit in 65,536 bytes.
Each replacement needs one extra byte.

The compiler checks `:effects []` on the dX entry point.
The host independently checks the compiled interface before instantiation and meters execution from startup through the call.
### Edit several documents

The second command sends three documents to one host.
The first and third contain arrows and end in newlines.
The middle document is a single invalid byte.
The host reports the error for document 2 and processes document 3 with a fresh memory and execution budget.

```text
1 ok 6
a→b
2 error Invalid UTF-8 input
3 ok 6
c→d
```

For each document write its decimal UTF-8 byte count, a line feed and exactly that many bytes.
The line feed in `a->b\n` counts toward the five input bytes.
The arrow in the result occupies three bytes.

Read the reply header through its line feed.
After `N ok SIZE`, read exactly `SIZE` bytes, including any zero bytes and line endings.
After `N error MESSAGE`, the header is the entire reply.
Wait for a reply before sending the next request on a pair of pipes so neither side fills its output buffer.
Close the input between documents to end the [session](../spec/network.md#embedded-text-extension).

To cancel a running edit, send `kill -USR1 "$pid"` to the process running `--stdio`.
If the signal interrupts guest code, the reply is `N error Extension cancelled`.
Read the reply before sending another document because the edit may already have finished.
An interrupt leaves the host available for the next document.
[Compare startup, batch time and peak memory](../../bench/launch.md#editing-several-documents) before choosing a session for your workload.

See the [extension contract and limits](../../.claude/skills/dx/references/wasm-interop/components.md#embedded-text-extension) before adapting this example.
