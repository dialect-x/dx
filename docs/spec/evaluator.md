# Expression evaluation and value previews

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md)

On Linux amd64, Linux ARM64 and Apple Silicon macOS the [launcher](../../dx) sends a single expression to the standalone compiler.
Explicit standard imports and [interactive sessions](#interactive-sessions) with the bundled compiler use the same standard library loader as type queries.
The launcher gives the expression itself no directory grants.
The [evaluator](../../compiler/evaluation.dx) checks the inferred type, preview shape and Wasm import section before releasing a module for direct evaluation.

On Bash 5 or newer the launcher starts a coprocess and saves both pipe descriptors before letting the compiler run.
It closes both pipes before waiting for the compiler, even when an older compiler returns an unsupported header.
Earlier Bash versions use a named reply pipe in the request's temporary directory.

Without the native test host the [portable evaluator](../../tools/eval-command.sh) keeps one compiler process for a stream of expressions.
The [session reader](../../tools/session-line.dx) delivers a request on CR, LF or CRLF and preserves embedded NUL and backslashes.
The launcher reads one counted module, invokes Wasmtime and sends its scalar, displayed value or trap back to the compiler before reading the next request.
It never passes the compiler's pipes or standard library grant to the expression.

In a [checkout with only the compiler seed](../guide/compiler.md#test-and-evaluate-in-a-checkout), the portable evaluator advertises the available display sources.
It builds the reader for a value stream and compiles the requested helpers in a private directory with the selected compiler.
Each helper stays available for the rest of that session.
The [checkout checks](../../tests/checkout-portable.sh) break one display helper, evaluate another type and verify the diagnostic and recovery for the affected type.

For a timed portable preview the [display helper](../../tools/value-call.dx) writes a byte before the imported call and another on return.
The host starts the timer after the first byte and discards both markers.
This avoids arming a Wasmtime deadline while preloading a module with a reference global.
Compilation, module loading and formatting are outside the timed interval.

For integers, booleans and unit results the compiler uses the reply pipe to format the result.
It writes the module length and bytes to stdout and waits for a signed integer.
The launcher invokes `value` once with Wasmtime and returns the integer to the same compiler for display.
Unit expressions return a Wasm integer that the compiler displays as `()` only after the call succeeds.
A trap closes the pipe without a value and the launcher reports the failure.
The launcher consults the faulting instruction to distinguish division from remainder by zero.

## Portable display helpers

The [helper list](../../tools/eval-helpers.txt) contains one name per line in alphabetical order.
Both bootstrap and packaging compile each `tools/eval-NAME.dx` into `lib/eval-NAME.wasm`.
The launcher advertises only listed, readable regular files in `DX_EVAL_HELPERS` and skips symbolic links.
The native bootstrap test compares each helper with its packaged binary and checks the `expr.value` import.
For a matching top-level type and preview shape the compiler writes a `helper NAME LIMIT` line and the checked module.
For formatted values, text arrays, nested arrays, growable vectors, lists, pairs, options and results the compiler appends a second limit in UTF-16 code units.
For formatted values, nested arrays, growable vectors, lists, pairs, options and results it also appends the inferred type, which the launcher passes as one argument after the limits.
The launcher accepts only advertised names.
Wasmtime preloads the module as `expr` and the helper calls `expr.value` once.
The compiler selects an advertised helper after checking the result type and planning its display.
A direct helper needs only the `value` export, so the compiler skips the second pass that compiles accessors.
A mixed pair still needs a conversion wrapper as `value`.

The [formatted helper](../../tools/eval-formatted.dx) receives nullable text for a [standard formatted value](../../.claude/skills/dx/references/commands/previews.md#text-and-formatted-values).
The wrapper converts a present value once and preserves null separately from the string `"null"`.
The helper quotes the full text and appends the inferred type.
Inside recursive previews each visible formatted leaf uses a typed accessor with an empty effect bound.
Nested builders and zone names request two extra UTF-16 units to detect clipping across a surrogate pair.
When a matching helper is absent, the compiler builds the complete set of accessors for the general runtime.
Both paths check the expression's effects before emission.

The option helpers require the standard `None` and `Some` constructors in declaration order.
They display [unit](../../tools/eval-option-unit.dx), [booleans](../../tools/eval-option-bool.dx), [text](../../tools/eval-option-text.dx), [signed 31-bit references](../../tools/eval-option-i31.dx), [32-bit integers](../../tools/eval-option-i32.dx), [64-bit integers](../../tools/eval-option-i64.dx), [single precision floats](../../tools/eval-option-f32.dx) and [double precision floats](../../tools/eval-option-f64.dx).
The compiler follows generic substitutions when checking option and result payloads, including those inferred by `array/maybe-get` and `result/map`.
The [nullable text](../../tools/eval-option-nullable-text.dx) and [nullable 31-bit](../../tools/eval-option-nullable-i31.dx) helpers match the option constructor before inspecting its payload.
A missing option displays as `(None)` and a present null reference displays as `(Some null)`.
A unit option displays `(Some ())` or `(None)` according to its tag.
The [mutable](../../tools/eval-option-bytes.dx) and [immutable](../../tools/eval-option-immutable-bytes.dx) byte helpers distinguish `(None)` from `(Some [])`.
A present array shares the result formatter's 16 slots, so the first 15 bytes fit before the omitted count.
The stream reports truncation on the option without a top-level length.
A numeric payload uses the same signed integer or floating-point display as a standalone value.

The [text pair helper](../../tools/eval-text-pair.dx) displays `(pair/make "a" "b")` as `(Pair "a" "b")`.
The [mixed pair helper](../../tools/eval-pair-values.dx) covers the other combinations of `text/T`, `bool/T`, `unit/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
Either field can also be `(Nullable text/T)` or `(Nullable i31/T)`.
The compiler checks the original field types because the preview shape omits nullability.
It evaluates the pair once and widens both fields into a single structural record.
Kinds 4 and 5 carry nullable text and nullable signed 31-bit references in the reference slot.
For example, `(pair/make (ref/null text/T) (ref/nullable "null"))` displays as `(Pair null "null")`.
The compiler requests `pair-values` or `option-pair-values` for mixed fields.
Only the JavaScript evaluator can use a general preview when the required helper is missing.
Each field uses the same formatter as a result payload, preserving signed 64-bit integers and clipping text independently.
The [optional text pair helper](../../tools/eval-option-text-pair.dx) handles `text/split-once` and quotes each fragment with its own UTF-16 limit.
The [optional mixed pair helper](../../tools/eval-option-pair-values.dx) handles all other combinations supported by direct pairs.
The wrapper evaluates the option once and returns a null record for `None`.
For `Some` it widens both fields and uses the same [pair formatter](../../tools/constructor-preview.dx) as a direct pair.
The compiler requires the standard pair declaration with exactly two immutable fields named `first` and `second` in that order.
For a generic function such as `option/map`, the compiler resolves the substituted payload type before inspecting the pair declaration.
Each field must store its corresponding type parameter directly because the helper reads the pair by position.
Reordered fields use the general evaluator even when both values are text.

Direct result helpers accept [text successes with 32-bit integer errors](../../tools/eval-result-text-i32.dx) and [32-bit integer successes with text errors](../../tools/eval-result-i32-text.dx).
A [shared helper](../../tools/eval-result-payloads.dx) handles the remaining combinations of `text/T`, `bool/T`, `unit/T`, `i31/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
Either payload can also be `(Nullable text/T)`, `(Nullable i31/T)`, `byte-array/T` or `immutable-byte-array/T`.
The active field consumes one slot, leaving room for 15 hexadecimal bytes before the omitted count.
For example, `(utf8/encode "π")` displays as `(Ok [0xcf 0x80])`.
The stream reports truncation on the result and omits the top-level sequence length.
The compiler checks both declared payload types even when the expression always constructs the same variant.
The `result-payloads` wrapper evaluates the expression once and preserves the outer constructor.
The wrapper returns one immutable structural record with a success flag, a field kind and separate slots for a signed 64-bit integer, a double and a nullable reference.
The field kind distinguishes a null reference from a numeric zero, a boolean or a unit value.
Non-null text stays quoted, so `(Ok null)` and `(Ok "null")` are distinct.
The helper reads a present nullable 31-bit reference as a signed integer.
Non-nullable 31-bit references are sign-extended before conversion to 64 bits.
Integer payloads retain their full precision.
All result helpers require the standard constructor order of `Ok` followed by `Err`.
The compiler checks that each payload stores its type parameter directly and that both checked types match the helper.
The [constructor formatter](../../tools/constructor-preview.dx) preserves the inferred spelling, such as `result/T` for a direct import and `std/result/T` for a transitive one.
Text inside `Some`, `Ok` or `Err` follows the same quoting and truncation rules as a text array element.
A different constructor order or payload layout selects the general runtime before the expression runs.

The [single precision helper](../../tools/eval-f32.dx) promotes its result exactly to double precision before formatting it with `text/of-f64`.
This matches the general evaluator, where a single precision result such as `0.1` displays as `0.10000000149011612`.
The [double precision helper](../../tools/eval-f64.dx) uses the same formatter directly.
Both preserve `-0` and display non-finite results as `NaN`, `Infinity` or `-Infinity`.

The [31-bit helper](../../tools/eval-i31.dx) sign-extends the reference with `i32/from-i31` before displaying it.
The [nullable helper](../../tools/eval-nullable-i31.dx) distinguishes a null reference from a present zero.

The [text helper](../../tools/eval-text.dx) quotes the result with `json/quote`, preserving unmatched UTF-16 surrogates as escapes.
The [nullable text helper](../../tools/eval-nullable-text.dx) imports a function returning `(Nullable text/T)`.
A null reference displays as `null`, an empty string as `""` and the word null as `"null"`.

Mutable and immutable arrays have distinct Wasm signatures.
Their helpers share an [array formatter](../../tools/array-preview.dx) that reads only the visible elements and appends the count of omitted elements.
Packed byte and 16-bit arrays display unsigned values with two or four lowercase hexadecimal digits.
Arrays of `i31/T`, `i32/T` and `i64/T` display signed decimal values at full precision.
The [nested array helper](../../tools/eval-nested-array.dx) handles two-dimensional arrays of signed integers, nullable 31-bit references, booleans, floating-point values and unit values with either mutability at each level.
Each unit element displays as `()` and each absent 31-bit reference displays as `null`, distinct from the signed value `0`.
For growable vectors of scalars and two-dimensional scalar arrays the compiler verifies the complete type and effect bound before widening the result.
It applies `eq/of-ref` to the checked expression and exports the same function as `value` returning non-null `eq/T`.
This avoids generating and checking a second function, including for arrays evaluated without imports.
The compiler keeps the inferred type for display and leaves library functions unchanged.
The helper reads the result once and uses the checked type to distinguish booleans from 32-bit integers with the same Wasm representation.
Both floating-point widths use the scalar display rules for signed zero, infinities and NaN.
Each visible row costs one of the 16 slots even when empty and each visible element costs another.
The preview reports the outer length and marks truncation when it omits any row or element.
A trap while constructing an omitted row or element still fails the request.

For three or more dimensions or nullable rows the compiler generates a bounded snapshot.
The [recursive array helper](../../tools/eval-tree-array.dx) reads the logical length, filled slot count and collection label for each visible row.
An empty label selects array brackets.
A named row uses parentheses and keeps its label even when no items remain visible.
The wrapper decrements one shared counter before entering a row or reading a leaf.
At depth sixteen it records the row length without reading any children.
The renderer visits only filled slots and counts omitted siblings separately at each level.
Text leaves keep independent limits of 128 UTF-16 code units.
Nullable text and 31-bit leaves display absent values as `null`.

The recursive helper also accepts arrays of public records and enums with supported nested fields.
The compiler checks the concrete storage of every field in every constructor before selecting this helper.
The snapshot stores the constructor name or the public field labels in declaration order.
Each element spends a slot before its fields and each visible field spends another.
A missing slot marks a clipped suffix and a present slot can hold a nullable scalar.
When no field fits, the helper prints `{…}` or `(Name …)` and leaves a nullary constructor complete.
Both [mutable](../../tools/eval-nullable-i31-array.dx) and [immutable](../../tools/eval-immutable-nullable-i31-array.dx) arrays of `(Nullable i31/T)` display absent elements as `null`.
Arrays of `f32/T` and `f64/T` use the same precision and special values as scalar results.
Arrays of `bool/T` display `true` and `false`.
The [mutable](../../tools/eval-unit-array.dx) and [immutable](../../tools/eval-immutable-unit-array.dx) unit array helpers use the result length to display `()` for each visible slot.
The expression still evaluates every element, including any trap beyond the display limit.
The [nested text helper](../../tools/eval-nested-text-array.dx) accepts arrays of arrays of `text/T` or `(Nullable text/T)` with either mutability at both levels.
It uses the checked type to cast the single result and keeps packed 16-bit arrays on their own display path.
Rows and elements share the same 16 slots as nested integer arrays.
Each visible string gets its own 128 UTF-16 code units and shortening any one string marks the whole preview truncated.
A null element uses one slot and displays as `null`.

The [mutable](../../tools/eval-text-array.dx) and [immutable](../../tools/eval-immutable-text-array.dx) text array helpers quote each visible element independently.
A value longer than 128 UTF-16 units ends at the last complete character within the limit with an ellipsis after the closing quote.
An isolated surrogate is escaped even at the boundary.
Arrays of `(Nullable text/T)` use separate [mutable](../../tools/eval-nullable-text-array.dx) and [immutable](../../tools/eval-immutable-nullable-text-array.dx) helpers because their Wasm element types admit null references.
Each null occupies one array slot and displays as `null`, while present elements use the same quoting and length limit as other text elements.
The recursive helper displays nested packed byte arrays, 16-bit arrays and SIMD vectors.
The wrapper reads only the visible packed elements through unsigned accessors.
It records the original hexadecimal width alongside each value.
A nested SIMD vector is packed once in lane order, then displayed under the same budget as a byte array.
For example, a vector at the start of an array spends one slot for the vector and can display only its first fifteen bytes.

For other shapes a portable compiler invocation without `@native` writes a `preview` line and the same JSON record used in a resident session.
The [preview runtime](../../tools/eval-runtime.mjs) reads that record directly, rejects imports in the module and any text reader and displays the result without starting another compiler.
Only requests that have yet to reach execution can fall back to the general evaluator.

## Native member previews

On Linux amd64 the native evaluator uses the [member renderer](../../tools/eval-members.dx) for top-level line indexes, ordered bags and sorted arrays of scalar items.
The wrapper reads the size once and calls `maybe-at` for at most sixteen positions.
It preserves the full length even when a single bag item accounts for billions of occurrences.
Sorted array display leaves the cached keys and both callbacks untouched.

A [line index](../../std/line-index.dx) shows the UTF-16 start offset of each visible line.
The evaluator reads the line count with `line-index/size` and spends one slot per call to `line-index/maybe-at`.
It never reads the source text or the index’s lookup hints during display.

[Evaluator previews](../../.claude/skills/dx/references/commands/previews.md) use `sorted-array/size` and `sorted-array/maybe-at` to read a sorted snapshot.
Each visible item uses one of the 16 slots shared by the preview.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) previews hash maps and sets through `map/preview` and `set/preview`.
Each key, value or member costs one slot in the shared budget of 16.
The evaluator visits at most 64 buckets per table without hashing or comparing keys.
A sparse table can display fewer entries than fit and still reports the exact omitted count.
On Linux amd64 the native evaluator takes one snapshot for top-level maps and sets with scalar fields.
It displays up to eight map entries or sixteen set members.
Each text field has its own limit of 128 UTF-16 code units.
Streamed replies retain the original table size even when the snapshot is empty.

The native [member renderer](../../tools/eval-members.dx) handles sets, bitsets, radix tries and directed graphs with scalar keys.
The compiler supplies the collection name, the original size and up to sixteen members.
Each collection determines how far its bounded scan can go.
The generated wrapper uses built-in array operations, so a bitset preview needs only `--import std/bitset`.

Native recursive previews use the same bounded scans for nested or nullable maps, sets, directed graphs, bitsets and radix tries.
The wrapper records the full size before reading the snapshot and iterates only over the returned prefix.
For a map it requests half the remaining slot count rounded up, so a final key can fit without its value.
A sparse scan that returns no members still displays the full omitted count.
At the depth limit the wrapper reads only the size.

Ordered trees, range sets and range maps use positional access in recursive previews.
Each entry costs one slot per field and has no separate charge for the entry itself.
A field can contain another collection that exhausts the budget before the remaining fields are read.
Each clipped field displays as `…` and only later entries contribute to the omitted count.
For example, a map with three entries and one slot left can display as `(map [7 …] … 2 more)`.

A [directed graph](../../std/digraph.dx) uses the same bounded snapshot protocol to show node keys only.
Each key consumes a slot before its contents and the evaluator never follows edges.
The total counts distinct nodes, including isolated nodes and keys beyond the first 64 buckets.

A [radix trie](../../std/radix-trie.dx) uses `radix-trie/size` for the distinct key count and `radix-trie/preview` for a bounded snapshot.
Each stored key consumes one slot and follows the nested text limit.
The evaluator visits at most 64 nodes including the root and scans at most 64 buckets per branch through `map/preview-values`.
Unvisited keys contribute to the omitted count even when the snapshot is empty.

A [bitset](../../std/bitset.dx) tracks its member count on successful insertions and removals.
The [preview planner](../../compiler/preview.dx) reads that count and requests a bounded snapshot using the same accessors as a hash set.
Only the first 64 words contribute indices, so the omitted count includes members at index 2,048 or higher.

The [evaluator](../../compiler/evaluation.dx) reports imported errors at their library locations and generated display failures at the start of the expression.
[Session tests](../../tests/launcher.mjs) check that a failed type or value request leaves the next request usable.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) shows standard dates, local datetimes, UTC and zoned timestamps, durations, UUIDs, semantic versions, JSON Pointers and random generator states as quoted text while preserving the inferred type.
The [preview planner](../../compiler/preview.dx) calls the existing dX formatter inside a checked wrapper or an accessor for the selected leaf.
A nested value uses one display slot and an absent nullable value stays `null`.
Semantic versions and [JSON Pointers](../../std/json-pointer.dx) reuse their stored spellings.
A [random generator](../../std/random.dx) displays its signed decimal state without advancing the stream.
Reading that text with `text/parse-i64` and passing the word to `random/of-i64` reproduces the next draw.
For a nested zoned timestamp the [prefix formatter](../../std/zoned.dx) copies only a bounded portion of the zone identifier.
The [runtime](../../tools/eval-runtime.mjs) uses the compiler's text limit and one unit of lookahead to preserve an isolated high surrogate at the boundary.
[Compiler tests](../../compiler/pipeline.test.dx) check formatter effects and reject unrelated opaque types even when they implement `text/Display`.

A [text builder](../../std/text.dx) displays its current contents after the expression finishes, with the original `text/Builder` type.
The outermost builder uses `text/of-builder`.
A nested builder consumes one slot and uses `text/builder-prefix` to read only a bounded prefix with enough lookahead for a surrogate pair.
The preview never clears a builder or changes the order of appends.

## Interactive sessions

A single [expression type query](../../dx) can run directly in the standalone [dX command](../../compiler/lookup.dx).
For a single expression the launcher preserves the source as one argument and grants read access to the bundled standard directory only for explicit imports.
The [checkout tests](../../tests/local-compiler.mjs) check that a valid compiler cache skips Node and a broken dependency still fails.
Interactive type and value queries use Readline, `stty` and one standalone compiler.
The editor accepts Ctrl+C as a quoted character while editing so a deferred Bash signal cannot consume the next line.
It restores the terminal settings before evaluation and checks for an interrupt queued just after Enter.
The editor handles SIGINT across that transition and the terminal compiler ignores the signal.
Only the editor sends cancellation requests to the compiler.
Installed value sessions use the [native stream host](../../tools/test-host.c) when available and private pipes otherwise.
Use the compiler bundled with the archive for terminal sessions.
The checkout retains the [JavaScript session host](../../tools/eval.mjs) for older compilers without the terminal protocol.

For a type query with both standard input and output attached to a terminal, the launcher starts `eval-type -- --terminal` with the requested modules.
It waits for `DXTYPE1` before reading user input, so the checkout can fall back without losing a line.
The compiler uses the same multiline reader as `--lines` and sends one NUL-terminated reply per physical line.
A leading `+` carries a type or a command result, `-` carries a diagnostic and `?` requests a continuation.
A blank or cancelled expression returns an empty reply.
The launcher sends each line of a pasted edit separately and waits for its reply before sending the next.
Ctrl+C discards the current edit or drains an outstanding reply and sends `:cancel` to the same compiler.
EOF closes the input pipe and an unfinished group produces a diagnostic and exit status 1.
The [terminal checks](../../tests/eval-terminal.sh) exercise editing, history and interruption through a pseudoterminal.

For interactive values the native host starts `eval-once -- --terminal` and forwards the compiler's `DXVALUE1` greeting.
The compiler sends the same literal pools, helper names and Wasm modules as for plain piped input.
A `reply` header introduces a NUL-terminated terminal reply in place of a module or after execution.
In a value session `+` can also carry a value and its type.
If a required display helper is missing, the compiler reports a diagnostic and leaves the session ready for another expression.

The terminal editor waits for each reply before submitting more input, including pasted lines.
Only Ctrl+C can queue `:cancel` during a request.
The host keeps that pipe unbuffered so the watchdog can detect queued input without consuming the cancellation.
It checks for cancellation after receiving a module, before invoking the expression and at intervals of at most 10 milliseconds while the call is active.
The watchdog uses the earlier of the next interrupt check and any requested execution deadline.
Both paths advance the Wasmtime epoch to interrupt a running expression.
The editor drains the discarded reply and the cancellation acknowledgement before showing a fresh prompt.
Piped input can contain queued requests and never enables this interrupt check.

### Prompt commands

The [terminal parser](../../compiler/prompt.dx) recognizes a leading colon word on the first physical line of a request.
Arguments to `:type EXPR` and `:take N EXPR` keep their internal spacing and trailing characters.
Continuation lines belong to the same expression and keep the original mode.
An exact `:cancel` still clears pending input before parsing.
Other commands take effect only at an empty prompt.
Pipes and `--stdio` retain their own [input rules](#input-and-replies).

The [launcher](../../tools/eval-command.sh) gives the default interactive compiler read access to the installed standard directory so it can resolve a new import.
An explicit compiler selected by `--compiler` or `DX_COMPILER` needs a startup `--import std/NAME` or `--workspace DIR` for that grant.
Expression modules receive no directory grant.
`:import NAME` checks the entire proposed list before committing it and ignores duplicates.
`:imports` displays the list in insertion order.
`:reset` restores the startup list.

`:type` completes the usual type and effect checks without emitting or running an expression module.
`:take` checks the count against the [preview limit](../../compiler/preview.dx) of 16 before loading any modules.
The compiler reads one complete expression before wrapping it with `array/of-iter` and `iter/take`.
It adds `std/array` and `std/iter` for this request only.
The wrapper keeps the expression on separate lines so a final comment cannot consume the count and diagnostics refer to the original expression.
A request for zero evaluates the iterator expression without pulling from it.
A positive count bounds requests to the resulting iterator, even when the next item would trap.
An upstream filter can still run indefinitely while looking for a single match.
The usual interrupt and deadline apply.
In type mode the result is the array type and no items are requested.

The launcher handles three additional NUL-terminated reply forms.
`!` ends the session for `:quit`, `@NAME` looks up `:help NAME` and `/TERM` runs `dx help --search` for `:search TERM`.
After acknowledging `:quit` the compiler exits without reading queued input or waiting for the host to close its pipe.
The help process gets one quoted argument, closed session descriptors and empty input.
`:help` without an argument prints the [command list](../../.claude/skills/dx/references/commands/evaluate.md#explore-the-prompt).
The [release checks](../../tests/release-loop.sh) compare the replies from both compiler modes byte for byte.
The [prompt walkthrough](../../tests/commands/eval-prompt.sh) feeds the documented commands to the installed launcher through a pseudoterminal and compares every echoed command and reply.

## Collection and record previews

[Evaluator previews](../../compiler/preview.dx) read ordered bags with `bag/size` and `bag/maybe-at`.
Each occurrence consumes one of the 16 slots shared by the entire preview.
The [launcher checks](../../tests/launcher.mjs) cover nested bags and the exact omission count for 2,147,483,647 copies.

The [evaluator](../../tools/eval-runtime.mjs) shares a [dX-generated text reader](../../compiler/text-op.dx) across expressions in the same worker.
It reads full text results through one 64 KiB page and preserves every UTF-16 unit across page boundaries.
Expression instances stay fresh and nested previews still read at most 128 units.
Each compiled reply with a reachable text leaf carries the reader so evaluation can resume in a new worker after an interrupt.

The [evaluation planner](../../compiler/preview.dx) uses the public dX enum declaration to display options and results.
It shares constructor order, recursive references and the preview budget with other enums.
The [planner tests](../../compiler/pipeline.test.dx) exercise recursive aliases and the [launcher checks](../../tests/launcher.mjs) cover inactive branches and payloads hidden by the slot limit.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) shows persistent ordered trees in ascending key order.
The preview uses `rb-tree/size` and `rb-tree/maybe-at` so repeated keys contribute to the total without expanding the tree.
Keys and values each consume one of the 16 shared slots before their nested contents.

The native evaluator handles top-level ordered trees, range sets and range maps with scalar fields.
The generated wrapper reads each visible entry once with `maybe-at`.
It checks the remaining field budget before reading the end and value of the sixth map interval.
A missing field slot displays as `…` and marks the result as truncated.
A visible field containing a null reference occupies a slot and displays as `null`.
Only entries beyond the visible prefix contribute to the omitted count.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) previews public record fields in declaration order and enum payloads in constructor order.
Recursive values reuse the enclosing type’s accessors, including nested JSON values and reader forms.
Generated accessors share the 16-slot budget with nested containers.
Opaque record and enum layouts remain hidden.

The [native record helper](../../tools/eval-record.dx) displays a non-null public record when every field has one of the scalar types supported by the mixed pair helper.
For example, `dx eval --import std/line-index '(new line-index/Position 3 7)'` prints `{:line 3 :column 7} : line-index/Position`.
The compiler checks the storage type of every field, including fields beyond the 16-slot limit.
The wrapper evaluates the expression once, reads at most 16 fields in declaration order and appends a null marker for any omitted suffix.
Each visible text field has its own 128-code-unit limit.
Clipping either a field or the record sets `truncated`.
Nullable outer records use the recursive helper when all fields are supported.

The [native enum helper](../../tools/eval-enum.dx) displays non-null public enums when every constructor has only scalar payloads or no payloads.
The standard option and result types keep their specialized helpers and fallback rules.
The compiler checks inactive constructors and fields outside the preview budget using their concrete types.
A single match on the expression returns the constructor name followed by at most 16 widened payloads and a null marker for an omitted suffix.
The name consumes no slots, so a nullary constructor such as `(Cycle)` is complete.
The helper shares the record formatter's slot accounting, text limits and truncation flag.
Nullable outer enums use the recursive helper when every constructor is supported.

The [recursive display helper](../../tools/eval-tree.dx) handles nested public records, enums, arrays, standard pairs and linked lists with supported scalar leaves.
This includes `json/T`, the result of `json/read` and syntax trees from `reader/read-one`.
The planner retains the concrete type of each field and payload alongside its display shape.
Each generated visitor takes a checked value and the remaining slot count shared with its caller.
A reference back to an enclosing specialization calls its visitor again without generating more source.
Every recursive step spends a slot before descending, so a cycle produces a bounded preview.
The wrapper selects the active constructor once and skips omitted fields.
The wrapper matches a nullable child only after reserving its slot.
A visible null is stored as a scalar member and a present reference is visited with the same remaining budget.
The renderer reserves an absent slot for a clipped field.
Both recursive helpers accept a nullable root.
The wrapper matches the result once and builds a snapshot only for a present reference.
When the root is absent the helper writes `null : TYPE` in every mode.
The stream reader checks the full type suffix and returns the value `null` without length or truncation metadata.
A present empty array still reports length zero and a false truncation flag.

At the slot boundary a list visitor reads only the tag to distinguish an empty list from an omitted suffix.
It never walks the suffix to count missing items.
A pair visitor budgets the two fields independently, so a visible pair with no visible fields prints `(Pair … …)`.
An explicit flag distinguishes standard pairs from ordinary enum constructors named `Pair`, which use one ellipsis for the entire omitted suffix.

The [native vector helper](../../tools/eval-vector.dx) displays top-level growable vectors of signed integers, nullable 31-bit references, floating-point values, booleans, unit values, text and nullable text.
It evaluates the vector once and uses `vector/length` and `vector/get` to read at most 16 appended elements.
Each visible string gets up to 128 UTF-16 code units and clipping any string sets `truncated` even when every element fits.
The compiler checks the opaque storage declaration before passing the vector as `eq/T` and supplies the checked type to distinguish booleans from integers.
The recursive helper handles nullable vectors, nested vectors and vectors of compound values.
It reads `vector/length` once and calls `vector/maybe-get` only for visible elements.
For example, a vector of fourteen integers repeated twice in an array leaves one slot for the second vector and none for its elements.
The second vector displays as `(vector … 14 more)`.
Line indexes, bags and sorted arrays can also nest with these rows through their public `size` and `maybe-at` operations.
The reported length counts appended elements and the shared display budget applies to nested vector elements.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) displays standard lists in order as `(list item ...)`.
Each element shares the 16-slot budget with nested containers.
The evaluator checks the next tag for truncation and omits the total length so it never scans the remaining tail.
Native helpers handle top-level lists of [booleans](../../tools/eval-bool-list.dx), [unit values](../../tools/eval-unit-list.dx), [text](../../tools/eval-text-list.dx) and numeric values.
Lists support [signed 31-bit references](../../tools/eval-i31-list.dx), [nullable 31-bit references](../../tools/eval-nullable-i31-list.dx) and [nullable text](../../tools/eval-nullable-text-list.dx).
The compiler checks the declared element type because nullable and non-null references share a preview shape.
Numeric lists display signed [32-bit](../../tools/eval-i32-list.dx) and [64-bit](../../tools/eval-i64-list.dx) integers and [single](../../tools/eval-f32-list.dx) and [double](../../tools/eval-f64-list.dx) precision floats with the same formatting as individual values.
The compiler requires the standard declaration with `Empty` first and `Link` carrying the element and a list of that same element type.
The [shared renderer](../../tools/constructor-preview.dx) marks a list as truncated if either an item is omitted or an individual string exceeds its UTF-16 limit.

The evaluator displays `std/pair/T` as `(Pair first second)`.
For example, `dx eval --import std/rb-tree '(rb-tree/maybe-at (rb-tree/put (rb-tree/empty) 3 "three") 0)'` displays `(Some (Pair 3 "three"))`.
Try `dx eval --import std/text '(text/split-once "a=b" "=")'` to see `(Some (Pair "a" "b"))`.
Each field costs one slot and the preview finishes the first field before reading the second.

The evaluator displays standard results as `(Ok value)` or `(Err error)`.
Try `dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65 255))'` to see `(Err 1) : (std/result/T text/T i32/T)`.
The [preview planner](../../compiler/preview.dx) reads option and result constructors from their public enum declarations.
It checks every payload type and emits an accessor for each payload the preview can reach.
The host reads only the selected branch.

The evaluator displays standard options as `(Some value)` or `(None)`, including options nested in arrays.
Try `dx eval --import std/path '(path/maybe-relative "a" "b")'` to see `(Some "../b") : (std/option/T text/T)`.
A present payload costs one preview slot and an absent option never reads its payload.

## Project imports

With [`dx eval --workspace DIR`](../../.claude/skills/dx/references/commands/evaluate.md#try-a-project-module), the compiler receives the workspace and the installed standard library as separate directories.
Add `--project DIR` after `--workspace DIR` to choose a library inside the workspace.
The launcher resolves both paths from the caller's directory and checks that the physical project directory stays inside the workspace.
The evaluator reads its `lib.dx` and follows path dependencies inside the same grant.
The generated caller lives in memory, so a project module named `eval.dx` remains available.
Imports name loose files relative to the workspace or use the [library and its dependency aliases](dependencies.md#resolving-dependencies).
The evaluator accepts slash-separated names whose components begin with a lowercase ASCII letter and continue with lowercase letters, digits or hyphens.
The `std/` prefix always selects a single installed standard module.
The compiler checks the spelling before generating a declaration.
It checks visibility and the expression's empty effect bound before executing anything.

The first query reads the current manifest, lock and imported sources.
When any of them changes, the evaluator resolves the project again.
The same request uses one snapshot to infer the type and generate its display code.
The next request checks the project again even when the expression and the printed type stay identical.
A failed import leaves the active list unchanged.
A broken project can be repaired on disk while the session remains open.

### Trying a proposed package

In a development checkout, add `--candidate DIR` after the workspace and optional project.
Use a [prepared directory](dependencies.md#checking-the-proposal-offline) with a `lib.dx` and the matching `dx.lock` if the proposal includes Git dependencies.
The directory is relative to the caller and can live outside the workspace.
Only the compiler receives the extra directory.
It reads the two named files without following a final symbolic link.
The evaluator never falls back to the project lock when the proposal has none.

The project still determines the source directory, relative dependency paths and snapshot cache location under the proposed manifest.
The compiler watches the staged declaration and lock independently of project sources.
It compares bytes even after a same-size edit and remembers an absent lock so adding one also invalidates the result.
A failed read or resolution can be retried in the same session.
Use [the proposed dependency example](../../.claude/skills/dx/references/commands/evaluate.md#try-a-proposed-dependency) to try a call or inspect its type and documentation before accepting the change.

### Expressions in the editor

[Try Expression](../../plugins/vscode/README.md#try-an-expression) uses the [open module](../../compiler/editor-expression.dx) as the only explicit import.
For a loose file the editor keeps the import root established by its caller.
For a library it checks that the written import resolves to the active module through its manifest.
The generated caller sees only the module's public names.
The command accepts one expression, `:type`, `:take`, `:help` or `:search`.
The last two use the active module's public declarations.
The iterator preview supplies `std/iter` and `std/array` for this query.

The language server accepts `dx/prepareExpression` for an open document in a granted folder.
The request includes the `uri`, document `version` and `expression` of at most 8,192 UTF-16 code units.
The server reopens saved inputs for each request and prefers unsaved buffers.
A stale version or a change to a dependency during preparation invalidates the reply.
A successful lookup returns a `help` string and a type query returns a `type` string.

A value reply includes `type`, `shape`, the slot `limit` and a Base64 `wasm` module of at most 8 MiB before encoding.
Text values also need the supplied `reader` and `textLimit`.
The [worker](../../plugins/vscode/src/program.ts) rejects imports, calls `value` once and uses the [same renderer](../../tools/eval-preview.mjs) as the JavaScript command host.
The client terminates the worker on completion, cancellation or timeout.
Its ten-second deadline includes worker execution and display and starts after compilation.

### Browsing project modules

`:modules` lists one level under the [project source directory](dependencies.md#resolving-dependencies).
Type one of the displayed `:modules PREFIX/` commands to browse the next level.
The trailing slash is optional.
The prompt lists regular `.dx` files and subdirectories whose names match the import grammar.
It skips symlinks, the active manifest and the reserved standard namespace.
A direct dependency nickname takes precedence over a local file or directory with that name.
Under the nickname only exposed paths in its resolved manifest contribute choices.
The same path can offer both `:import x` and `:modules x/` when a module has descendants.
Browsing leaves the active imports unchanged.
The [import check](#prompt-commands) still validates the chosen module before accepting it.

`:modules std` looks up the standard module index even if the project cannot load.
Without a workspace, `:modules` also shows that index.

### Looking up an imported declaration

`:help MODULE` lists public names from a directly imported project module in declaration order.
`:help MODULE/NAME` displays the declaration's path, one-based line and column, signature and documentation.
The module can be its full import path or its local name in an expression.
When several imported paths share a prefix, the longest matching path wins.
A private declaration, unimported dependency or function body contributes no help text.

`:search TERM` compares the lowercase phrase with lowercase qualified names and documentation.
The results show the local names used at call sites and the first line of each description.
If no project member matches, the launcher searches the installed standard library.
Command help and explicit `std/` lookups remain available independently of project errors.
Lookups refresh the source and its imports without emitting or executing a program.
The terminal renders control characters in paths, signatures and documentation as visible escapes.

## Reusing checked expressions and imports

A resident evaluator keeps one expanded library graph while the imports and dependency contents stay unchanged.
For a workspace it saves the exact bytes of the sources, discovery inputs and locked files it read, including files outside the called module.
It records a missing `lib.dx` or `dx.lock` as an input so creating either file can invalidate the graph.
A check opens each path under its original directory grant and compares bytes even when the size and modification time match.
A documentation lookup reads current files independently and cannot validate a previously compiled call.

After a successful check the snapshot can retain the imported functions for new calls.
Only functions with the same definition in the same unchanged graph can reuse their bodies.
The evaluator excludes the generated entry and its display helpers.
Each new expression must pass type checking and its host effect bound.
After a successful walk under `:effects []`, the evaluator remembers direct calls to monomorphic standard functions that required no argument facts, derived methods or index mappings.
The next query can reuse that proof only for the same declaration under the same conditions.
The effect cache holds declarations from the validated library snapshot.
A rejected walk contributes no proofs.
Calling a returned closure still requires its own check.
When emitting a value, the compiler can reuse standard library bodies already checked for that proof.
A bounded table also remembers [which locals are read](revisions.md) for those exact bodies.
A hit requires the same checked expression object and constant folding mode.
An offset collision causes fresh analysis and emission cannot add new bodies to the snapshot.
The [revision tests](../../compiler/revision.test.dx) check that a new expression at the same offset leaves the saved analysis intact.
A check that records call target predictions drops the snapshot so later requests regenerate those hints.
Display accessors use the same source snapshot as type inference.

The planner validates the complete shape of an outer sequence, record, pair or enum before deciding whether to generate general accessors.
An available native helper can read the value directly or through a typed wrapper.
Each library snapshot remembers at most one native constructor wrapper for expressions up to 4,096 UTF-16 code units.
This covers scalar records and enums, recursive record and enum previews, mixed pairs, optional mixed pairs and results that use the shared field formatter.
Helpers that read the checked value directly already compile in one pass.
A short literal edit can enter the same compiler pass as the predicted wrapper when the generated name prefix, available helper and complete library snapshot still match.
The reader compares the input with the previous wrapper source before sharing syntax.
The compiler rebuilds the expression scope, infers the new result and requires both the same underlying type and the same displayed spelling.
A mismatch restarts inference without the predicted wrapper using the library already verified for that request.
Each edit still passes the type and effect checks before emission.

A piped value stream can resend the last checked module for identical source in the same session.
The stream fixes the compiler, import names and available helpers.
In an interactive session `:reset` clears the saved execution.
`:import`, `:type` and `:take` discard it before checking their input.
Even a failed check can replace the import snapshot, which would otherwise make an older module appear current.
Before reusing a module with imports, the compiler verifies the complete library snapshot again.
A changed or missing dependency, a rejected symlink or a discarded snapshot forces a fresh check.
Only successful compilations with at most 4,096 UTF-16 source units and 65,536 bytes of Wasm and associated literal data qualify.
The host still creates a fresh instance on every request and reports its own result or trap.

## Input and replies

Use `dx eval --import std/path '(path/resolve "src/lib" "../main.dx")'` to evaluate a pure standard library call.
Repeat `--import` for more namespaces or add `--type` to inspect the inferred type.

Use [`dx eval --type`](../../.claude/skills/dx/references/commands/evaluate.md) to inspect an expression without running it.
The compiler checks the body and returns the inferred type before planning display accessors or emitting Wasm.
Functions and opaque references can be inspected even when the evaluator cannot display their values.

The evaluator displays `i31/T` as a signed integer after truncating the source to 31 bits.
Nullable integer references, text and arrays display `null` when absent, including inside nested arrays.
An absent array has no length and the compiler still checks whether its element type can be displayed.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) displays `v128/T` as 16 hexadecimal bytes in lane order.
The native [SIMD helper](../../tools/eval-simd.dx) imports `expr.value` with a `v128/T` result, calls it once and extracts the lanes inside Wasm.
The compiler exports the expression directly in one pass.
The `simd` helper name distinguishes this signature from the previous `v128` helper that expected packed bytes.
Without a matching helper, the general evaluator packs the bytes inside Wasm before passing them to JavaScript.
Vectors nested in arrays use the same 16-slot preview budget as packed byte arrays.

`dx eval` displays unsigned hexadecimal elements for mutable and immutable byte and 16-bit arrays.
Packed values participate in the same 16-slot budget as nested ordinary arrays.

[`./dx eval`](../../.claude/skills/dx/references/commands/evaluate.md) uses a standalone compiler session without directory grants by default.
With explicit imports the compiler receives only the bundled standard library directory.
On Linux amd64 the current compiler reads piped `eval --type` and `eval` input with `utf8/read-lossy-chunks` and `text/try-lines`.
With `--stdio` the compiler reports one independent JSON answer per line.
Without it, the compiler accumulates unfinished expressions, accepts `:cancel` and prints each type or evaluated value as soon as it is ready.
It reports errors on stderr and resumes at the next line.
Unfinished input at EOF produces a diagnostic and exit status 1.
For `--compiler` and `DX_COMPILER`, the launcher accepts the packaged compiler or a byte-identical copy without an extra process.
On Linux amd64, [the host build](../../tools/test-host.sh) compiles the checkout's display helpers together while linking the executable.
The [batch reader](../../tools/unpack-builds.dx) validates all the frames before the build replaces any installed helper.
A packaged installation keeps the display helpers shipped with its compiler.
In a checkout, run `tools/test-host.sh --refresh` after changing the display sources.
If the checkout executable is stale, the launcher uses the portable Wasmtime session and builds the display helpers it needs from source before printing the values.

For native checkout value streams, the host build records a successful compatibility check in `lib/test-host.eval`.
It records the seed's SHA-256 digest and Wasmtime's device, inode, size and change time only if both identities remain stable during the check.
A byte-identical compiler can reuse that result with the same engine.
Missing or mismatched records and other unverified selections require a private blank line sent to `eval-once -- --lines` without imports or grants.
A successful `skip` reply identifies the multiline protocol, which also supports JSON streams.
An unsuccessful probe leaves the original input untouched.
Portable installations can retry with the hosted evaluator and native installations without that evaluator report startup failure.

The internal `eval-once -- --lines` mode shares the multiline reader with type queries.
The compiler sends `skip` for each blank, pending or cancelled line and each diagnostic written to stderr.
The host prints completed values as `VALUE : TYPE` and translates an unfinished expression at EOF to exit status 1.

The internal `eval-once -- --stream` compiler mode keeps the checked standard library across requests.
Its host sends one expression line and waits for a complete reply before sending the next expression.
A failed check returns one JSON diagnostic.
Without `@native`, a general value returns `preview ` followed by the ordinary preview record.
For a scalar the compiler sends `scalar N` on a line followed by exactly N bytes of Wasm.
The host runs `value` once in a fresh instance and returns a line containing `value INTEGER` or `trap MESSAGE`.
The compiler formats the signed integer using the checked type or quotes the trap diagnostic and returns one JSON line.
For an available display helper the compiler sends `NAME N` followed by N bytes of Wasm.
It selects `text`, `nullable-text`, `i31`, `nullable-i31`, `f32` or `f64` only for the corresponding checked top-level type.
For `formatted` it appends both limits and the inferred type as tab-separated arguments.
A formatted root has no length or truncation flag.
For supported lists, pairs, options, results, arrays and vectors the compiler appends four tab-separated arguments to the header before the newline.
These are `--stream`, the element limit, the nested text limit and the checked type spelling.
Spaces within that spelling belong to the final argument.
The host returns `display ` followed by the helper's output or the same trap reply as for scalars.
The [constructor renderer](../../tools/constructor-preview.dx) prefixes its stream output with `true ` if any item was omitted or any quoted field exceeded the UTF-16 limit and `false ` otherwise.
The compiler checks that flag and includes it as the JSON boolean `truncated`.
Both halves of a text pair have the full nested text allowance and either can cause truncation.
The [array renderer](../../tools/array-preview.dx) reports truncation when elements were omitted or visible text was shortened.
It includes the original length in decimal after the flag, including 16 for a SIMD value and the logical length for a growable vector.
The compiler checks the length against the preview limit and returns it in the JSON `length` field.
Rendering visits only visible indices after the entire expression has run, so a trap in an omitted element still fails the request.
The compiler removes only the final checked type label and quotes the displayed value for the JSON reply.
A missing reply, wrong reply kind, invalid truncation flag, inconsistent length or mismatched type label terminates the stream with status 3.

On Linux amd64 the internal [native host](../../tools/test-host.c) accepts `--eval-stream COMMAND ...` with the compiler invocation as its argument list.
Pass one `--helper NAME FILE` per display helper before the compiler invocation.
The host advertises readable regular files by name through `DX_EVAL_HELPERS`, which the Wasmtime compiler invocation receives with `--env DX_EVAL_HELPERS`.
The native host prefixes that list with `@pool ` to accept a separate [literal pool](../../compiler/literal-pool.dx).
Without this marker every native expression module must be import-free.
The native stream and one-shot launcher include `@native` in the list to require a scalar result or a matching display helper.
The compiler checks the expression before reporting a missing helper and skips Wasm emission for that request.
The host loads each helper at first use and collects its complete output before replying.
A separate Wasmtime engine can cache compiled display helpers across sessions.
The expression engine accepts only the compiled image returned directly by Wasmtime’s serializer in the same process.
It compiles expression modules without a persistent cache and instantiates each helper in the expression’s fresh store.
Set `DX_NATIVE_CACHE=0` to skip the helper cache.
An unavailable cache, invalid configuration or failed transfer falls back to compiling the original helper bytes in the expression engine.
It forwards compiler diagnostics unchanged and instantiates each native expression without a linker.
The only permitted import is the private `dx.text` memory of an expression with a separate pool.
Only the display helper receives WASI with a private output stream and no directory grants.
The host keeps the 16 most recently used native expression modules of at most 16 KiB each.
Larger modules have a separate slot that expires on the next different native module.
Reuse requires an exact match of the executable bytes and the presence or absence of a literal pool.
Each expression gets a fresh Wasmtime store and instance with its own literal data.
The trap handler checks the faulting opcode to distinguish division from remainder by zero.

For successive short requests, the [evaluator](../../compiler/evaluation.dx) compares the source outside string contents and numeric literals to predict when pooling may help.
This includes quoted `i64/literal` and `f32/literal` operands, decimal `f64/literal` operands and integer words supplied to `f32/from-bits` or `f64/from-bits`.
For short requests the evaluator uses the [written occurrences](reader.md) from the single-expression check to mask these literals.
It retains the masked source only with the last eligible module, so predicting a match requires no extra parse of either expression.
The compiler still checks and emits every changed expression.
Only eligible numeric operands that survive folding and instruction selection in the entry module can move into the pool.
Global initializers and library functions keep their immediate constants.
In a pooled entry expression, packed byte literals and `array/literal i32/T` with up to 16 elements keep their numeric operands eligible for reuse.
This lets an edit change repeated integers into distinct values without changing the executable.
Longer literals keep the ordinary compact encoding to avoid a separate load for every element.
The emitter writes the raw words of each floating-point operand and uses `f32.load` or `f64.load` to preserve signed zero and NaN payloads.
The host compares the complete executable bytes before reusing code, even when two expressions differ only in literals.

A pooled request starts with `DXPOOL1 N` and a newline followed by exactly N bytes before the scalar or helper header.
The pool contains little-endian 32-bit byte offsets, numeric operands in emission order and UTF-16LE text.
Each 64-bit operand uses two consecutive words with the low word first.
The last offset marks the end of the text.
A numeric-only pool has a single offset and needs no text loader.
The host accepts positive even sizes up to 2 MiB and copies the data into fresh private pages for this request only.
Expressions with their own memory, oversized pools and general previews keep their ordinary representation.

The native host finishes one reply before reading the next expression and never replays a request after a runtime failure.
If a helper is unavailable, the caller receives `missing native display helper` on stderr for plain input or as a JSON diagnostic for `--stdio`.
The session accepts further requests after this diagnostic or an expression trap.
The host also translates a general preview record from an older compiler into the same diagnostic without executing it.
CR and LF each end an input line, with a following LF consumed as part of the preceding CRLF.

On Linux amd64 the [launcher](../../dx) selects the native value stream for piped `dx eval` and `dx eval --stdio` with a current compiler and native evaluation host.
A checkout verifies the native host sources and executable identity while preparing the compiler.
The [host check](../../tools/test-host.sh) omits the test reporters, which evaluation never runs.
An unavailable host or a failed identity check leaves the input untouched for the hosted session.
Once the native host accepts input, its status is final even if the first expression failed.

In a hosted session the launcher sends `eval` or `eval --type`, an optional `--import` with comma-separated standard names and a JSON string containing the accumulated input.
Only `reader/Unclosed` requests another line in an interactive or plain piped session.
The evaluator keeps `--stdio` requests independent and treats an open group as a failed request.
The compiler checks one form under `:effects []` with an inferred private result and returns its type.
Only value requests also return Wasm bytes.
The launcher checks for imports and runs each result in a fresh instance.
The optional [execution deadline](../../.claude/skills/dx/references/commands/evaluate.md#execution-deadlines) covers only the call into the expression.
Hosted terminal sessions use a replaceable execution worker so Ctrl+C can stop a loop without closing the compiler.

[Evaluation previews](../../.claude/skills/dx/references/commands/previews.md) now read packed arrays through unsigned WasmGC accessors.
The [launcher checks](../../tests/launcher.mjs) cover empty results, truncation at the depth boundary and a fresh budget for the next request.
The [pipeline checks](../../compiler/pipeline.test.dx) verify the packed type and accessor depth.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) previews nested arrays, pairs, options and results with a shared budget of 16 slots.
The reply reports truncation throughout the tree and includes `length` for the [outer collections listed in the JSON guide](../../.claude/skills/dx/references/commands/previews.md#json-and-preview-limits).
Bag and tree lengths count occurrences including duplicates.
The [launcher tests](../../tests/launcher.mjs) check the accessor budget on deep types and trap on extra reads at either level of a nested array.

[`dx eval`](../../.claude/skills/dx/references/commands/previews.md) previews up to 16 scalar or text array elements and reports the original length and any truncation.
It evaluates the expression once and uses [specialized accessors](../../.claude/skills/dx-compiler/references/tooling/evaluation.md) to read the visible prefix.

[`dx eval --timeout MS`](../../.claude/skills/dx/references/commands/evaluate.md#execution-deadlines) bounds execution independently for each expression.
The [launcher tests](../../tests/launcher.mjs) verify that deadlines and terminal interrupts leave the next request usable.
The [benchmark](../../bench/eval.sh) accepts the same timeout flag.

For one-shot integer, boolean and unit results the launcher applies the Wasmtime timeout to the guest invocation.
For display helpers the [native host](../../tools/test-host.c) instantiates the expression without WASI and links the helper to a timed import of `expr.value`.
The one-shot display process returns status 124 on expiration and the launcher reports the deadline with status 1.

Native timed streams keep one compiler and one watchdog thread for the session.
The host gives each expression a fresh Wasmtime store and arms the watchdog only during the call to `value`.
The watchdog uses a monotonic clock and advances the Wasmtime engine epoch on expiration.
The host disarms the deadline before formatting the result or reading another request.
A timeout follows the ordinary expression trap protocol, so `--stdio` returns one diagnostic and plain input reports the error on stderr.
Later requests can reuse the compiled module with a fresh deadline.
The [session tests](../../tests/test-host.mjs) wait for individual replies and check compiler reuse across repeated timeouts and idle intervals.
Portable installations without the native host can use the [preview runtime](../../tools/eval-runtime.mjs) with the same deadline.

[`dx eval`](../../.claude/skills/dx/references/commands/evaluate.md) reads multiline expressions, preserves diagnostic locations and supports cancellation of unfinished input.
The [reader tests](../../tests/reader.test.dx) distinguish incomplete groups from extra roots, invalid closers and unfinished strings.
The launcher tests exercise pasted input, cancellation, EOF and strict JSON request boundaries.

The standalone [evaluator](../../tools/eval.mjs) displays typed scalar, text and array results in single requests and resident sessions.
The [launcher checks](../../tests/launcher.mjs) exercise isolation, precision and recovery after errors and traps.
Compare fresh and resident latency with [the evaluation benchmark](../../bench/workloads.md#expression-evaluation).
