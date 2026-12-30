# Building a WASI component

[Documentation](../index.md#walkthroughs) · [Component reference](../spec/components.md) · [Glossary](../glossary.md)

Build a command that counts the words on standard input.
The result is a WebAssembly component that runs in Wasmtime without dX.
Use [an installed dX command](installation.md) or start in a dX checkout.
Put `wasm-tools` and `wasmtime` on your `PATH`.

## Start a project

Make an empty project and keep the same shell open for the remaining steps.

```sh
if [ -x ./dx ]; then dx=$PWD/dx; else dx=$(command -v dx); fi
cd "$(mktemp -d)"
mkdir -p wit wasi/io wasi/cli
```

The following two files describe just the WASI 0.2.6 interfaces the program needs.
The first defines the stream resources, the blocking operations and their errors.

Create `wasi/io/io.wit`:

```wit
package wasi:io@0.2.6;

interface error {
  resource error {
    to-debug-string: func() -> string;
  }
}

interface streams {
  use error.{error};

  variant stream-error {
    last-operation-failed(error),
    closed,
  }

  resource input-stream {
    blocking-read: func(len: u64) -> result<list<u8>, stream-error>;
  }

  resource output-stream {
    blocking-write-and-flush: func(contents: list<u8>) -> result<_, stream-error>;
  }
}
```

The second connects the command to the input and output streams supplied by the host.

Create `wasi/cli/cli.wit`:

```wit
package wasi:cli@0.2.6;

interface stdin {
  use wasi:io/streams@0.2.6.{input-stream};
  get-stdin: func() -> input-stream;
}

interface stdout {
  use wasi:io/streams@0.2.6.{output-stream};
  get-stdout: func() -> output-stream;
}

interface run {
  run: func() -> result;
}
```

## Write and test the logic

Keep the part that does not need WASI in its own module so that you can test it directly.
A stream can split a word between two chunks, so the state remembers whether the last byte was part of a word.

Create `word.dx`:

```lisp
; @module
; Counts words separated by ASCII whitespace.

(import std/byte-array)

; Holds the number of words so far and whether the last byte was part of a word.
(export/struct State [(total i32/T) (inside bool/T)])

; Describes a stream before its first byte.
(export/fn initial [] State
  (new State 0 false))

(fn is-space [(byte i32/T)] bool/T
  (or (= byte 32) (and (>= byte 9) (<= byte 13))))

(fn add-from [(state State) (bytes byte-array/T) (index i32/T)] State
  (if (= index (byte-array/length bytes)) state
    (let/* [
      (inside (! (is-space (byte-array/get bytes index))))
      (started (and inside (! (get state inside))))
      (total (if started (+ (get state total) 1) (get state total)))]
      (add-from (new State total inside) bytes (+ index 1)))))

; Continues the count with the next chunk of a stream.
(export/fn add [(state State) (bytes byte-array/T)] State
  (add-from state bytes 0))
```

Create `word.test.dx`:

```lisp
(import std/array)
(import std/byte-array)
(import std/result)
(import std/utf8)
(import word)

(fn count [(chunks (array/T text/T))] i32/T
  (get (array/fold chunks (word/initial) (lambda [state chunk]
    (word/add state (match (utf8/encode chunk) ((Ok bytes) bytes) (_ (trap)))))) total))

(test "words are separated by any run of whitespace"
  (and (= (count (array/literal _ "")) 0) (= (count (array/literal _ " one\t two\n")) 2)))

(test "a word can continue in the next chunk"
  (and (= (count (array/literal _ "on" "e two")) 2) (= (count (array/literal _ "one" " two")) 2)))
```

Run the tests.

```sh
"$dx" test word.test.dx
```

```text
ok word.test.dx · words are separated by any run of whitespace
ok word.test.dx · a word can continue in the next chunk
2 passed, 0 failed, 0 file errors
```

## Describe the component

A WIT world lists what a component imports from its host and what it exports.
This command reads standard input, writes standard output and exports the function that starts a WASI command.

Create `wit/command.wit`:

```wit
package example:word-count@0.1.0;

world command {
  import wasi:cli/stdin@0.2.6;
  import wasi:cli/stdout@0.2.6;
  export wasi:cli/run@0.2.6;
}
```

The library manifest connects the world to a source file and names the WIT packages it depends on.

Create `lib.dx`:

```lisp
; Counts words as a standalone WASI component.
(library "word-count"
  (target command (component "adapter.dx")
    (world "example:word-count/command@0.1.0" (path "wit")
      (depend (path "wasi/io"))
      (depend (path "wasi/cli")))))
```

## Generate the adapters

Components exchange strings, lists and resources through a fixed binary layout.
Generate the dX modules that convert these values, naming `main` as the module that you will write.

```sh
"$dx" deps --wit --target command --write-adapters main >/dev/null
ls *.dx
```

```text
adapter.dx
incoming.dx
lib.dx
wit-type.dx
word.dx
word.test.dx
```

| File | Contents |
| --- | --- |
| `adapter.dx` | The component entry, which calls the functions in `main.dx` |
| `incoming.dx` | A typed dX function for each import |
| `wit-type.dx` | The dX types for WIT resources, variants and records |

Do not edit these files.
Run the command again after changing the world.

## Write the program

The export `run` of the interface `run` becomes the dX function `run--run`.
Imported functions follow the same pattern, so `get-stdin` in the interface `stdin` is `incoming/stdin--get-stdin`.

Streams and stream errors are resources, which the host keeps until your program drops them.
Each resource type has a function such as `wit-type/drop--input-stream`.
Using a resource after dropping it traps.

Create `main.dx`:

```lisp
; @module
; Counts the words on standard input.

(import incoming)
(import std/result)
(import std/text)
(import std/utf8)
(import wit-type)
(import word)

(fn count-stream [(stream wit-type/resource--input-stream) (state word/State)] (result/T i32/T unit/T)
  (match (incoming/streams--input-stream--blocking-read stream (i64/from-i32 65536))
    ((Ok bytes) (count-stream stream (word/add state bytes)))
    ((Err (case-closed)) (variant _ Ok (get state total)))
    ((Err (case-last-operation-failed why))
      (do
        (wit-type/drop--error why)
        (variant _ Err ())))))

(fn print [(line text/T)] (result/T unit/T unit/T)
  (let/* [
    (bytes (try/result (utf8/encode line) :map-error (lambda [_] ())))
    (out (incoming/stdout--get-stdout))
    (written (incoming/streams--output-stream--blocking-write-and-flush out bytes))]
    (do
      (wit-type/drop--output-stream out)
      (result/map-error written (lambda [_] ())))))

; Prints the number of words and fails if a stream does.
(export/fn run--run [] (result/T unit/T unit/T)
  (let/* [
    (stream (incoming/stdin--get-stdin))
    (total (count-stream stream (word/initial)))]
    (do
      (wit-type/drop--input-stream stream)
      (print (text/format (try/result total) "\n")))))
```

## Build and run it

```sh
"$dx" build --target command -o word-count.wasm
echo 'one two  three' | wasmtime run -W gc=y,tail-call=y,function-references=y word-count.wasm
```

```text
3
```

The three `-W` options enable the WebAssembly features that dX code uses.
The component can read its input and write its output, but it cannot open files or connect to a network because its world does not import those interfaces.

Use `wasm-tools` to see the imports that remain.

```sh
wasm-tools component wit word-count.wasm | grep -E '^  (import|export)'
```

```text
  import wasi:io/error@0.2.6;
  import wasi:io/streams@0.2.6;
  import wasi:cli/stdin@0.2.6;
  import wasi:cli/stdout@0.2.6;
  export wasi:cli/run@0.2.6;
```

## Keep the adapters current

If you check the generated files into version control, verify them in your tests.
This command prints nothing when they match the world and fails otherwise.

```sh
"$dx" deps --wit --target command --check-adapters main
```

## Continue from here

- [Transfer a widget and its provider](deployment.md) to a second project and verify the deployment offline.
- The [line counter](https://github.com/dialect-x/app/blob/main/app/line-count/main.dx) reads files and command-line arguments.
- The [HTTP service](../spec/components.md#wasi-http-service) and [HTTP client](../spec/components.md#wasi-http-client) use the same steps with the WASI HTTP package.
- [Exported resources](../spec/components.md#exported-resources) let another component hold a dX value.
- [Chunked streams](../spec/components.md#chunked-streams) handle output longer than WASI accepts in one write.
