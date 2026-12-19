# Lists and lazy iterators

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Delayed payloads and list tails

The [dX list callback models](list-callback.dx) use an array of captured arguments to predict which stored callbacks run.
The nine models check 703 generated programs over 916 executions.
Their [tests](list-callback.test.dx) distinguish possible calls in the diagnostic path from the exact arguments passed to the host on each input.

Run `node verify/effect.mjs --model delayedPayloads --mutate` for 176 programs returning lists or pairs of closures.
Compare direct constructors with `list/prepend` and a helper that swaps two arguments and copies one through an immutable binding.
Compare the setup call with the ordered inputs observed when the caller discards the result, invokes either slot or calls the same head twice.

Run `node verify/effect.mjs --model listTails --mutate` for 68 programs reading callbacks through `list/head` and `list/tail`.
The longer lists select the first, middle or last callback after merging two calls to the same factory.
Execute both branches to distinguish equal-depth lists that differ in the selected callback.
Check both invocation orders, repeated calls and the exact sequence of host inputs.

## Slicing, concatenation and reversal

Run `node verify/effect.mjs --model listSlices --mutate` for 142 programs using `list/take` and `list/drop`.
Compare each callback and the position just past the end with a slice of the original sequence.
Exercise negative, zero, positive and oversized counts, including the largest signed 32-bit integer.
For dynamic counts compare the exact host inputs across five executions of each program, including setup before an empty slice.
The mutation changes a strict comparison at the boundary and must allow a forbidden host call to execute.

Run `node verify/effect.mjs --model listConcat --mutate` for 78 selections from nested lists.
Compare `list/concat`, an append chain and a fold with reordered arguments against the original groups in order.
Include empty groups, repeated references to the same group and reads just past the end.
The mutation ignores the lambda’s argument order and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model listReverse --mutate` for 72 selections from reversed lists.
Compare the standard helper and folds with named and inline steps against an independent index into the original sequence.
Keep the inline case explicit so the mutation that drops callback targets still exercises it when the library uses a direct loop.
Read every position and one past the end, checking the returned value and the exact arguments sent to the host.

## Folds, filters, predicates and search

Run `node verify/effect.mjs --model listFolds --mutate` for 48 traversals over lists of callbacks.
Compare named, inline and locally bound steps, a step that ignores the callback, an inline visitor and a transform captured by a fold.
Accumulate mapped single-digit values in base ten to detect reordering.
Check empty and mixed lists against both the result and the sequence of host arguments.

Run `node verify/effect.mjs --model listFilter --mutate` for 87 programs that select callbacks after filtering.
Compare named and inline predicates against the original sequence or an empty list.
Track calls during construction, calls inside the predicate and invocation of the surviving callback separately.
Check agreeing alternatives, conflicting alternatives and an early return that bypasses a final literal.
The mutation treats a true predicate as false and must expose a forbidden host call at runtime.

Run `node verify/effect.mjs --model listPredicates --mutate` for 24 programs using `list/any`, `list/all` and `list/filter`.
Run each at three thresholds to compare short circuits with full traversal.
Check the static permission against all possible calls and each execution against its own host inputs.

Run `node verify/effect.mjs --model listSearch --mutate` for 32 searches and 128 executions.
Select by position to exercise each possible result without calling the element inside the predicate.
Select by threshold to check the host calls made during search and optionally call the selected element again.

## Lazy and saved iterator pulls

The [dX iterator models](iterator-pull.dx) predict each pull with two independent cursors.
Their [tests](iterator-pull.test.dx) check exhaustion, shadowed callback bindings and ties between a read during setup and a read during consumption.

Run `node verify/effect.mjs --model lazyPulls --mutate` for 80 programs with two independent iterators.
Each program passes named or inline transforms to `iter/map` and optionally calls the host during setup.
The model discards both iterators, pulls one, interleaves them or pulls both past exhaustion.
It checks the path to the import and the ordered arguments received by the host.
Each observed value and exhausted pull contributes a digit to the result.
Replacing the stored closure with an already checked target must expose a forbidden host call in Wasm.

Run `node verify/effect.mjs --model savedPulls --mutate` for 160 programs that bind a transform before passing it to a lazy iterator.
A second binding shadows the captured input before the iterator is created.
Exercise an unused copy, a shared callback, a recursive step and two wrappers that reorder the arguments.
Check the ordered host inputs during setup and consumption as well as the path reported for each bound.
Discarding the saved environment in a factory summary must let a rejected program reach the host.

Run `node verify/effect.mjs --model nestedPulls --mutate` for 240 programs using `iter/scan` and `iter/zip-with`.
Each program creates two streams and passes named, inline or locally saved steps through another closure.
Check both the factory and its caller because setup and consumption can reach the same import.
The Wasm host records both inputs and returns their sum plus one.
Compare the ordered input pairs and each pull result, including exhaustion and independent accumulator state.
Removing only the nested capture from a factory summary must expose a forbidden host call.
