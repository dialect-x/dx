# Checking array/prepend in emitted Wasm

[Verification](README.md) · [Library proofs](../docs/spec/proofs.md) · [Array operations](../.claude/skills/dx/references/standard-library/arrays.md)

The [dX checker](array-law.dx) follows the instructions in a compiled client of [array/prepend](../std/array.dx).
For an input array of length `n` and an item `x`, the result is a fresh array of length `n + 1`.
Slot zero contains `x` and each slot `i + 1` contains the original slot `i` for `0 ≤ i < n`.
The operation leaves the input unchanged and preserves the identity of referenced elements.

## Run the check

Run `tests/commands.sh array-law` to compile, validate and check six clients and five negative controls.
Use `bash tests/commands/array-law.sh --optimized` with Binaryen 132 for an additional pass over the optimized clients.
The [driver](../tests/commands/array-law.sh) exercises i32, i64, f32, f64, text and nullable text.

To check a single client, save this as `client.dx`.

```dx
(import std/array)

; Puts a new first item before the original text references.
(fn check [(item text/T) (items (array/T text/T))] (array/T text/T)
  (array/prepend item items))

(test "prepend preserves the existing reference"
  (let/* [
    (items (array/literal text/T "second"))
    (result (check "first" items))]
    (and (= (array/length result) 2)
      (ref/same (array/get items 0) (array/get result 1)))))
```

```sh
./dx build --module client.dx -o client.wasm
wasm-tools validate client.wasm
./dx run verify/array-law.dx <client.wasm
```

## Argument

The checker assumes a validated, import-free module with one exported function named `check`.
It checks that the first parameter has the unpacked element type of the mutable array supplied as the second parameter.
The input and result must be non-null references to the same array type.
A two-function module must forward the arguments directly to the implementation by a tail call with the same signature.

The symbolic stack and local slots distinguish the original item, input array, length, constants zero and one, successor length and output array.
Locals can be reassigned after a read without changing values already on the stack.
Each accepted instruction preserves these meanings.

1. The only accepted addition computes `n + 1` in either operand order.
2. The only allocation creates an array of that length filled with `x`.
   Its identity differs from every preexisting array.
3. The only accepted write copies `n` elements from input offset zero to output offset one.
   The source interval is `[0, n)` and the destination interval is `[1, n + 1)`.
   Both are in bounds, including when `n` is zero.
   The first slot retains its initial value.
4. A successful check requires the copy and a final stack containing only the fresh reference.

The argument assumes the successor length fits in an unsigned Wasm i32, allocation succeeds and the engine implements WasmGC array and local operations correctly.
It trusts the [binary reader](../std/wasm.dx) and [module decoder](integer/fixture.dx).
It establishes the law for each accepted binary and covers every input satisfying those assumptions.
A different specialization or compiler build needs its own check.

## Limits and controls

The checker accepts a small instruction subset and bounds the implementation to 128 body bytes and 16 additional locals.
The command reads up to 64 KiB from stdin.
An unsupported instruction, signature or module shape leaves the law unverified.
For example, the exported Boolean client converts every nonzero i32 argument to one.
The arbitrary raw i32 input used here cannot justify treating that conversion as an identity.

The [binary tests](array-law.test.dx) change slot storage, allocation length, copy operands and the returned reference.
The command tests also reject a constant head, a returned input, a write to the input and a copy overwriting the new head.
