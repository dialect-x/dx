# Random values, generators and shrinking

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Import [std/random](../../../../../std/random.dx) for deterministic SplitMix64 streams in tests and simulations.
Keep the state returned with each draw.
Reusing the input state repeats that draw.
Use a cryptographic source elsewhere for secrets.

| Expression | Result |
| --- | --- |
| `(random/seed 42)` | An immutable `random/T` with a sign-extended i32 seed |
| `(random/of-i64 word)` | A stream initialized with all 64 bits |
| `(random/next source)` | A pair containing a signed i64 word and the next state |
| `(random/integer source min max)` | `Some` of a pair containing an i32 in the inclusive range and the next state, or `None` if `min > max`. Omitted endpoints default to the signed i32 limits. |
| `(random/below source bound)` | `Some` of a pair containing an i32 in `[0, bound)` and the next state, or `None` for a nonpositive bound |

A step adds `0x9e3779b97f4a7c15` modulo 2⁶⁴ before mixing.
A bounded draw uses the low 32 bits as an unsigned integer and rejects values below 2³² modulo the range width, then adds the minimum to the sampled offset.
A full-width draw accepts every word.
The remaining range has exactly the same number of representatives for each result.
A bounded draw can therefore consume several words.
Always use the returned state.

Import `std/text` and save `(text/of source)` to record the signed decimal state without drawing a word.
If `(text/parse-i64 saved)` returns `(Some word)`, resume with `(random/of-i64 word)`.
The [evaluator](../commands/previews.md#text-and-formatted-values) quotes the same state alongside each draw.

## Sampling and shuffling

Use `random/maybe-choose` to select one array element or `random/maybe-sample` to draw several positions without replacement.
Both return `Some [value rest]` on success.
An empty input has no single choice.
A negative count or a count above the array length yields `None`.
A zero count always succeeds with a fresh empty array.
Equal values in different positions remain separate choices.

```dx
(import std/array)
(import std/equal)
(import std/random)

(test "a sample agrees with the start of a shuffle" [seed]
  (let/* [
    (deck (array/literal _ "A" "B" "C" "D"))
    (source (random/seed seed))
    ([full _] (random/shuffled source deck))]
    (match (random/maybe-sample source deck 2)
      ((Some [hand _])
        (equal/same hand (array/literal _ (array/get full 0) (array/get full 1))))
      (_ false))))
```

`random/shuffled` returns a shallow copy and the next state.
`random/shuffle` mutates the supplied array and returns only the next state.
The shuffle visits positions from left to right and swaps each with a uniformly chosen position in the remaining suffix.
Sampling stops once the requested prefix is complete and leaves the input unchanged.
Small samples track only displaced positions.
A forced choice consumes no random words, so selecting a singleton preserves the state and sampling all but one item leaves the same state as a full shuffle.

See [seeded tests](../commands/tests.md#seeded-tests) for the runner and [reference checks](../../../../../tests/wasm/random/check.dx) for independent word and retry comparisons.

## Typed generators

Import [std/gen](../../../../../std/gen.dx) to build a reusable `(gen/T A)` that samples values of type `A`.
Give `gen/sample` a generator and an i32 seed.
The same seed replays the sample when the callbacks are deterministic.

```dx
(import std/gen)
(import std/array)

(test "sorting preserves length" [seed]
  (let items (gen/sample (gen/array (gen/integer -10 10) 64) seed)
    (= (array/length (array/sorted items)) (array/length items))))
```

| Generator | Output |
| --- | --- |
| `(gen/integer)` | Any signed i32 |
| `(gen/integer -10 10)` | An i32 between -10 and 10 inclusive. Either endpoint can be omitted with labels. |
| `(gen/below 6)` | An i32 from 0 through 5 |
| `(gen/choose items)` | One element from a nonempty array |
| `(gen/without-replacement items 3)` | A fresh array of three elements drawn from distinct positions |
| `(gen/map g f)` | Apply `f` to the value of one draw from `g` |
| `(gen/both a b)` | A pair of draws, left first |
| `(gen/array g 64)` | A fresh array of 0 through 63 elements. Draw the length first, then each item in order. |
| `(gen/repeat g 4)` | A fresh array of exactly four draws. A count of zero consumes no words. |

With bounds supplied at runtime, use `(gen/try-draw generator source)` with a `random/T`.
The result is `Ok [item rest]` or `Err error`.
Pass `rest` to the next draw.
Nonpositive exclusive bounds produce `InvalidBound`, reversed inclusive endpoints produce `InvalidRange` and negative repeat counts produce `NegativeLength`.
Both choice generators take a shallow snapshot of the input slots at construction.
For repeated independent draws with replacement, use `(gen/repeat (gen/choose items) 3)`.
Choosing from an empty array yields `EmptyChoice`.
A sample larger than the input yields `InsufficientItems requested available`.
Composition preserves errors even inside a zero-length repeat.
Invalid generators run no callbacks.
`gen/sample` traps for invalid configurations, so reserve it for known valid bounds.
Array lengths must fit in available memory.

See the [state and replay tests](../../../../../tests/gen.test.dx) and the [binary search property](../../../../../tests/random.test.dx).

### Shrinking failing inputs

Use [std/shrink](../../../../../std/shrink.dx) to find a simpler example when a seeded property returns false.
For example, packing integers into bytes preserves only the low eight bits.
This test checks the round trip for valid byte values.

```dx
(import std/array)
(import std/byte-array)
(import std/equal)
(import std/gen)
(import std/iter)
(import std/shrink)
(import std/text)

(fn/private round-trip [(items (array/T i32/T))] (array/T i32/T)
  (array/of-iter (iter/of-byte-array (byte-array/of-array items))))

(fn/private lossless [(items (array/T i32/T))] bool/T
  (equal/same (round-trip items) items))

(test "byte round trip" [seed]
  (let/* [
    (g (gen/array (gen/integer 0 255) 16))
    (report (shrink/sample g seed (shrink/array shrink/integer) lossless))
    (items (get report value))]
    (equal/same (round-trip items) items)))
```

Change the upper endpoint to 1024 and replay with `./dx test --seed 0 --cases 1 FILE`.
The final equality prints the reduced input `[256]` and its round trip `[0]`.
Use `(get report passed)` when the boolean alone suffices.
The report also exposes `original` and `attempts`.
For an existing input, use `(shrink/check input simplify holds :budget 100)`.

The first property call checks the original input.
Only failures start a search.
Each subsequent call counts toward the budget, which defaults to 256.
The search restarts at the first failing candidate and returns the last failure when candidates run out or the budget expires.
This greedy strategy can miss a smaller failure.
A trap stops the test immediately.
Keep callbacks deterministic and leave input values unchanged.

A `(shrink/T A)` takes an `A` and returns a lazy `(iter/T A)` of candidates.
Choose candidates that preserve the generator's constraints.
Use `shrink/integer` for ranges containing zero or `(shrink/toward 10)` for a range starting at 10.
Use `shrink/array` to remove chunks before shrinking individual elements and `shrink/fixed` to preserve length.
For five elements the deletion sizes are five, two and one.
Each size visits whole chunks from left to right, so the two-element cuts leave the last element in place.
Both shrinkers return fresh arrays with shared elements.
For custom shrinkers, make each iterator step terminate even if the candidate sequence is infinite.

### Shrinking operation traces

Use `shrink/trace` when a failure depends on earlier operations.
Supply an array of operations, a fresh state factory, a single transition and an operation shrinker.
Return `Next` with the next state, `Invalid` for a missing prerequisite or `Fail` with a stable failure kind.
Choose a kind implementing `equal/Eq` that distinguishes defects without including incidental details like the operation index.

This example checks a store that promises to read back a full integer but only retains eight bits.
A negative operation reads the stored value.
Reading before writing makes a trace invalid.

```dx
(import std/array)
(import std/equal)
(import std/shrink)
(import std/text)

(fn empty [] i32/T -1)

(fn step [(stored i32/T) (op i32/T)] (shrink/Step i32/T text/T)
  (if (>= op 0) (variant _ Next op)
    (if (< stored 0) (variant _ Invalid)
      (if (= stored (i32/& stored 255)) (variant _ Next stored)
        (variant _ Fail "byte loss")))))

(test "isolate the smallest lossy write and its read"
  (let/* [
    (ops (array/literal _ 7 1024 -1 4))
    (report (shrink/trace ops empty step shrink/integer))]
    (and
      (equal/same (get report value) (array/literal _ 256 -1))
      (match (shrink/replay (get report value) empty step)
        ((Failed 1 "byte loss") true)
        (_ false)))))
```

`shrink/replay` returns `Passed`, `Invalid` with the zero-based index or `Failed` with the index and kind.
It stops at the first invalid operation or failure.
Only an original failure starts a search.
The report contains `original`, `value`, the `outcome` of that value and the number of additional replay `attempts`.
A positive budget removes the unreached suffix and tries chunk deletions before simplifying individual operations.
Use `shrink/unchanged` for deletion alone.
Passing traces, invalid traces and failures of a different kind count against the budget but never replace the current failure.
The default budget is 256 replays.
A nonpositive budget keeps the entire input.
Create fresh mutable state for each replay and leave the shared operations unchanged.
When cross-checking a trace, replay each operation in the reference model and include a successful read followed by a later failure.
