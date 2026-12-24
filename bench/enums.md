# Enum layout and code size

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Derived enum operations

Run `bench/enum-size.sh` with Wasmtime and wasm-tools on the search path.
The [dX driver](enum-size.dx) builds all 24 commands with one adapter, checks the exports and reads the type and code section lengths with `std/wasm`.

Each command exports one operation on dynamic enum inputs and an empty command entry.
The benchmark validates the generated WasmGC and measures bytes after stripping the name section.

### Recorded operation sizes

At `0378801d` on linux.local, the following sizes in bytes were identical for 1, 2, 8, 32 and 128 cases declared in the entry file.

| Operation | Type section | Code section | Command |
| --- | ---: | ---: | ---: |
| Equality | 40 | 46 | 125 |
| Hashing | 22 | 35 | 96 |
| Ordering | 68 | 83 | 193 |

### Representation and imports

Payload-free cases share a single struct type with an integer tag.
Equality compares the tags, hashing returns the tag and ordering compares the tags as integers.
These fixtures exclude the cost of constructing an array of every case.

An empty first case needs only its zero tag, even when later cases carry payloads.
The compiler emits `struct.new_default` for the selected type, saving the two bytes of `i32.const 0` while [allocating a fresh value](../tests/enum-equality.test.dx) each time.
A first case with a payload keeps its explicit tag and evaluates every argument.
A failed `try/option` reuses a compatible input or constructs a fresh `None` at the output type.

Imported payload-free enums use a sibling function type in their recursion group.
Its result types encode the case count in base four, least significant digit first.
This preserves the distinction between different case counts without adding fields to instances.
Changing the order of cases can change the meaning of a tag even when the count matches.
Run `verify/abi.sh nominal-enums` to exercise independent producers and consumers.

## Derived enumeration

The [enum benchmark](#derived-enum-operations) also measures a command that exports a function returning every case in declaration order.

### Recorded enumeration sizes

The baseline is the self-hosted compiler at `6b7bcbc`.
The table shows complete command sizes in bytes.

| Cases | `6b7bcbc` | `ef25f38d` | `0378801d` on linux.local |
| ---: | ---: | ---: | ---: |
| 8 | 135 | 135 | 133 |
| 9 | 140 | 138 | 136 |
| 32 | 257 | 138 | 136 |
| 128 | 802 | 140 | 138 |
| 10,001 | 143,606 | 142 | 140 |

### Array initialization

The compiler uses a fixed array literal for up to eight cases.
At nine cases a loop becomes smaller.
It seeds every slot with case zero and replaces the remaining slots with fresh values in reverse index order.
Only the array length and starting index constants grow with the case count.
The old emitter expanded large literals into individual stores above the 10,000-element limit for `array.new_fixed`.
Run `tests/run-wasm.sh --compiler FILE.wasm derivations derivation-command` to inspect every tag and compare identities across two calls at 10,001 cases.
