# Wasm imports, exports, tables and memory

dX emits retained host imports in declaration order across functions, globals, tags, tables and memories.
Dependencies contribute their imports before their callers and a shared dependency contributes them once.
Each kind has an independent Wasm index space.
A JavaScript host getter can observe the lookup order, even when several declarations request the same module and field.

A command checks every `import/fn` and `import/values` declaration, then drops unused function imports.
A reference inside an unreachable function does not require the host to provide that function.
Live initializers, active and passive table entries, exported aliases and live callbacks can keep imports reachable.
Host getters for removed imports do not run.
Use an explicit `start` function for required startup effects.
Library builds retain all declared imports.

## Function priorities

A function can suggest compilation order and expected execution frequency to engines that implement [WebAssembly compilation hints](https://github.com/WebAssembly/compilation-hints/blob/main/proposals/compilation-hints/Overview.md#compilation-priority).
Write `:priority [compilation]` or `:priority [compilation optimization]` after the result type and any `:effects` clause.
Use unsigned decimal integers from 0 through 4294967295 without leading zeros.

```dx
(fn/private adjust [(value i32/T)] i32/T :effects [] :priority [1 10]
  (+ value 1))

(fn run [] i32/T :priority [0]
  (adjust 41))
```

Lower compilation values request earlier compilation.
Lower optimization values suggest hotter code.
Omit the second value when you have no estimate.
The program returns 42 even on an engine that ignores the hint.

Each emitted specialization receives the function’s priority.
A priority never makes a function reachable.
The self-hosted compiler omits the custom section when no annotated functions remain.

## Call frequency

Wrap a call in `(call/frequency byte (function arguments ...))` to give the engine a frequency estimate relative to the enclosing function.
The [instruction frequency encoding](https://github.com/WebAssembly/compilation-hints/blob/main/proposals/compilation-hints/Overview.md#instruction-frequencies) uses a logarithmic scale.
A value of 32 means about once per invocation, 31 means half as often and 33 means twice as often.
The self-hosted compiler accepts a raw decimal byte from 0 through 255 for round trips.

```dx
(fn/private inc [(n i32/T)] i32/T (+ n 1))

(fn run [] i32/T :priority [2]
  (call/frequency 32 (inc (call/frequency 32 (inc 40)))))
```

The inner call executes first and the outer call can use a tail call.
Both still count toward effect checking, including when the frequency byte is zero.
A call removed by optimization leaves no hint.
The annotation also accepts a local closure call, `apply`, `table/call` or `table/call-values`.
For example, `(call/frequency 16 (apply callback x))` marks the invocation after evaluating the callback and arguments in their usual order.
Each annotated invocation keeps its own hint even in a long chain of callback applications.
Primitive operators cannot carry this annotation.

## Predicted call targets

Use `call/targets` to describe the functions that an indirect invocation is likely to reach.
Each entry pairs a function name with a whole percentage from 0 through 100.
The total can be less than 100 when some targets are unknown.

```dx
(table t funcref 2)
(elements t 0 [inc dec])
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(fn/private dec [(x i32/T)] i32/T (- x 1))
(fn run [(slot i32/T)] i32/T
  (call/targets [(inc 75) (dec 25)] :frequency 32
    (table/call t slot [i32/T] i32/T 41)))
```

Slot zero returns 42 and slot one returns 40.
The percentage describes a function, so swapping the table entries changes which slot selects that function.
The runtime always dispatches through the actual slot or reference.

Use a nonempty list of distinct monomorphic declarations with the invocation’s exact signature.
The self-hosted compiler accepts calls through `FnRef`, `table/call` and `table/call-values`.
A direct call or an ordinary closure cannot carry target predictions.
For a combined hint, put the optional `:frequency` byte after the list.
It estimates the total frequency of the invocation independently of the target percentages.

Predictions introduce no executable calls or host permissions.
The compiler drops a target that would otherwise be absent from the module.
It preserves the remaining percentages without rescaling them.
If no targets survive, the optional frequency can still appear on the call.

## Conditional frequency

Use `(if :frequency 16 condition yes no)` to estimate how often the conditional executes.
Use `(if/likely :frequency 16 condition yes no)` when the condition is usually true on those visits.
Use `if/unlikely` when it is usually false.
The [frequency byte](#call-frequency) and the branch direction occupy separate sections at the same instruction offset.
A folded conditional leaves neither hint.

## Loop frequency

Use `(while :frequency 32 condition body)` to attach a raw frequency byte to the Wasm loop instruction.
For a named loop, place the label first as in `(while :outer :frequency 32 condition body)`.
The annotation uses the [call frequency encoding](#call-frequency) and leaves the condition, branch targets and effects unchanged.
The shorter form `(while :frequency true (break :frequency))` still names a loop `frequency`.

## Versioned component interfaces

Follow the [motion example](../../../../wit/README.md#motion) for a pure scalar export.
Use a [named component](commands.md#named-components) for the complete build.
For manual assembly build a core module with the self-hosted compiler and select the exact package version and world when embedding WIT.
Use `wasm-tools component new` to check the export signature and construct the component.
Validate it and execute the resulting component through Wasmtime.
Keep component tooling separate from ordinary module and command builds.
Use `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" component` for the host comparison.
Check the same group in a clean release tree with `node tests/bootstrap.mjs "$(node tools/local-compiler.mjs)" --commands-only component`.

For a scalar function imported directly by a WIT world, see the [viewport host](../../../../host/README.md#viewport).
Use `"$root"` as the core import module and the WIT function name as the field.
Check granted and denied calls with `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" --native component-host`.
When adding a host source directory, include it in the clean bootstrap copy and verify with `--commands-only component-host`.

For UTF-8 string inputs and results, follow the [label component](../../../../wit/README.md#label).
Reserve separate byte ranges for live arguments and check each length against the remaining capacity before adding it to an offset.
For a string result, keep the descriptor and its bytes live until the runtime calls the post-return hook.
Use `(export/values "cabi_post_initial" release)` to give the hook one descriptor argument and zero Wasm results.
Check for `post-return` in the component with `wasm-tools print` and retain a lifted value across the next call in the host.
Initialize C result slots with `{0}` before each call and delete each owned result once.
Use `component-string` for Wasmtime calls and core boundary checks.
Add `--native` to exercise repeated calls on one instance and isolate each expected trap in a fresh store.
Check the trap reason so a failed instance cannot satisfy a later input rejection test.

## Embedded text extension

Build [extension.dx](../../../../app/extension.dx) with `./dx build --module` using the self-hosted compiler.
The [example host](../../../../app/extension-host.c) runs one request per process.
It accepts a core Wasm module up to 1 MiB with no imports and exactly two exports.

| Export | Contract |
| --- | --- |
| `memory` | Unshared Wasm32 memory with one fixed 64 KiB page |
| `transform` | Receives an i32 input byte count and returns an i32 output byte count |

Read the input from offset zero and write the output at the same offset.
A zero byte is ordinary text.
The example decodes the complete input before overwriting it and returns −1 for an invalid length or −2 for invalid text.
The host rejects lengths outside 0 through 65,536 and checks both byte sequences as UTF-8 before using them.
It emits no partial document on a guest failure.

Check the interface before instantiation because a start function can run during that step.
The host allows one instance, one memory and no tables.
The store limit of 16 MiB accommodates GC allocations separately from the fixed I/O page.
A single budget of 100 million Wasmtime fuel units covers startup and the exported call.
Fuel measures guest execution only.
Use separate process limits and deadlines for compilation, total resident memory and blocking I/O when handling untrusted workloads.

Run `tests/commands.sh --native extension` with the [native build tools](../../../../README.md#native-build-tools) and wasm-tools.
The tests include a module with no effect annotation, invalid signatures, malformed UTF-8 and loops during startup and transformation.

## One-shot continuations

Use `(cont/new callback)` with a typed Wasm function reference.
For a callback of type `(FnRef P ... R)`, the inferred type is `(cont/T P ... R)`.
An expected [named continuation](types.md#named-continuations) selects that declared type when its callback matches.
The final slot describes the result.
A zero-argument continuation has type `(cont/T R)`.
A [null-only continuation](types.md#null-only-continuation-references) carries no signature.
Supply one by widening the value, for example with `(as (Nullable (cont/T i32/T)) x)`.
Binding or resuming that null traps.
An [erased continuation](types.md#erased-continuation-references) can cross an import boundary without exposing its signature.
For example, `(table saved (Nullable contref/T) 2)` stores continuations of different signatures and starts with two null entries.
Reading an entry never grants permission to resume it.
An expected continuation type supplies the corresponding function signature to `cont/new`, so it can specialize a generic `ref/func` or `ref/values` callback.
A partial signature works too.
For example, a parameter of type `(cont/T [(option/T i32/T) B])` can accept `(cont/new (ref/values empty-two))` from the [two-result example](types.md#partially-known-callback-results).
The first slot determines the callback’s element type and the second determines `B`.
This inference also works through `ref/nullable` around the callback.

Use `[]` in the final slot of `FnRef` or `cont/T` for a native signature with zero results.
For example, `(FnRef i32/T [])` takes an integer and leaves no value on the Wasm stack.
Taking `ref/values` of a function returning `unit/T` selects that entry.
Taking `ref/func` of the same local function selects the ordinary entry with one dX unit value.
These signatures are distinct.

```dx
(global (mut count) i32/T 0)
(fn/private store [(n i32/T)] unit/T (global/set count n))

(fn answer [] i32/T
  (let/* [
    ((save (FnRef i32/T [])) (ref/values store))
    ((job (cont/T [])) (cont/bind (cont/new save) 42))]
    (do (cont/resume job) (global/get count))))
```

Applying a zero-result callback or resuming its continuation produces `unit/T` in dX.
A suspension handler also returns `unit/T` or exits.
The captured continuation keeps its native result count.

For two or more native results, list the types in brackets in the last slot.
Write a single result as a bare type.
Import `std/pair` to use multiple results in dX.
Applying the callback or resuming a matching continuation produces a right-nested pair in declaration order.
A pattern such as `[first _]` on a direct suspension, switch or resume without handlers can drop all remaining native slots without allocating pairs.
A binding such as `[first rest]` packs the remaining slots into `rest` when there are several.
If the second and final slot is already a pair, `rest` refers to that same pair.
A handler can return the same pair type.
Immediate destructuring consumes the fields directly when each handler exits, resumes directly or constructs a fresh pair.
If any handler returns an existing pair, the compiler preserves that reference.

```dx
(import std/pair)
(fn/private split [(n i32/T)] (pair/T i32/T i64/T)
  (pair/make n (i64/literal "2")))
(fn/private sum [(f (FnRef i32/T [i32/T i64/T]))] i32/T
  (let [x y] (apply f 40)
    (+ x (i64/low-bits y))))
(fn run [] i32/T (sum (ref/values split)))
```

Here `(ref/func split)` returns one pair reference.
Only `(ref/values split)` has the two-result signature required by `sum`.

For a callback returning an ordinary integer, pass its typed function reference directly.

```dx
(fn/private step [(n i32/T)] i32/T (+ n 1))
(fn answer [] i32/T
  (let k (cont/new (ref/func step))
    (cont/resume k 41)))
```

`cont/resume` evaluates the continuation once, then each argument from left to right.
It consumes the continuation and returns the callback result.
All references to that continuation share its one-shot state.
A second resume traps.
Construction from a null typed function reference and resumption of a null continuation also trap.
Use Wasmtime with `-W stack-switching=y` when running a compiled module directly.
Plain `./dx run` enables this feature.
Wasmtime 48.0.11 can run the scalar example above.
It rejects some valid modules that keep GC references across a stack switch.
Examples include a record parameter and a handler that stores its captured continuation in a record for later use.
The pinned C SDK lacks runtime support, so native packaging and `--read-dir` execution require a module that validates with stack switching disabled.

### Typed continuation tables

Use a typed table to keep the parameter and result types available after a read.
A nullable table starts with empty slots.
For example, this function stores a continuation and resumes it with one integer argument.

```dx
(type/alias Job (cont/T i32/T i32/T))
(table jobs (Nullable Job) 2)
(fn/private step [(n i32/T)] i32/T (+ n 1))
(fn run [] i32/T
  (do
    (table/set jobs 0 (cont/new (ref/func step)))
    (table/copy jobs jobs 1 0 1)
    (cont/resume (table/get jobs 1) 41)))
```

The result is 42.
Resuming the value in slot 0 afterward traps because both slots refer to the same consumed continuation.
A copy into a compatible `contref/T` table erases the signature.
Copying back into a typed table fails static checking.
Use `cont/resume` on a typed read because `table/call` requires a function table.

### Continuation argument inference

When `cont/resume` immediately consumes `cont/new`, a generic `ref/func` or `ref/values` callback can use the positional arguments and expected result for inference.
Trailing `:on` clauses are checked separately.
Here `21` fixes `A` to `i32/T`, so the continuation returns two i32 values.

```dx
(import std/pair)
(fn/private (duplicate A) [(x A)] (pair/T A A)
  (pair/make x x))
(fn answer [] i32/T
  (let [a b] (cont/resume (cont/new (ref/values duplicate)) 21)
    (+ a b)))
```

Wasm modules can exchange continuations through function imports and exports.
For example, `(import/fn pass "host" "pass" [(cont/T i32/T i32/T)] (Nullable (cont/T i32/T i32/T)))` accepts a non-null continuation and returns a possibly null one.
Passing a continuation between instances does not reset it.
A global can hold a continuation, for example `(global (mut slot) (Nullable (cont/T i32/T)) (ref/null (cont/T i32/T)))`.
Create the continuation at runtime before storing it with `global/set`.

Use `(cont/bind k arg ...)` to supply a prefix of the arguments.
For example, if `k` has type `(cont/T bool/T i64/T text/T)`, then `(cont/bind k true)` has type `(cont/T i64/T text/T)`.
Binding evaluates `k` first, then each argument in order.
The callback runs when the resulting continuation is resumed.
Binding consumes the input even when the prefix is empty.
With no expected type, an empty bind keeps the original continuation type, including a [named callback](types.md#named-native-callbacks).
Binding one or more arguments infers an ordinary `cont/T` with the remaining parameters and the original results.
Binding or resuming a consumed continuation traps.

A result annotation or `as` can select a different compatible signature for the new continuation.
Each remaining parameter must accept every value allowed by the new parameter type.
Each original result must fit the corresponding new result type.
The parameter and result counts must match.

```dx
(fn bind-count [(k (cont/T i32/T non-null-funcref (FnRef i32/T)))]
  (cont/T (FnRef i32/T) non-null-funcref)
  (cont/bind k 41))
```

The caller of `bind-count` gets a continuation that requires a specific callback and returns a function reference with an erased signature.
The same conversion works with an empty prefix when the original continuation has only the callback parameter.
Assigning the original continuation directly still requires a matching continuation type.

When binding a fresh continuation, the supplied prefix and the expected type of the remaining continuation can specialize a generic callback together.
Here `40` determines `A`, and the remaining input type determines `B`.
The callback still receives both values when resumed.

```dx
(import std/pair)
(fn/private (both A B) [(x A) (y B)] (pair/T A B)
  (pair/make x y))
(fn/private begin-job [] (cont/T i64/T [i32/T i64/T])
  (cont/bind (cont/new (ref/values both)) 40))
(fn answer [] i32/T
  (let [x y] (cont/resume (begin-job) (i64/literal "2"))
    (+ x (i64/low-bits y))))
```

An empty prefix can use the entire expected signature.
A full prefix can determine every parameter from the supplied values.
If a type parameter remains unknown, add a continuation annotation.

### Suspending at a tag

Declare the payload with `tag` and pass matching arguments to `cont/suspend`.
A resume can end with one or more `(:on tag [payload ... rest] body)` clauses.
The first matching clause runs.
Its binders receive the payload in declaration order followed by the suspended continuation.
In the self-hosted compiler, each payload position accepts a [handler pattern](#handler-patterns).
The final continuation position takes a name, `_` or a [typed binding](#typing-a-captured-continuation).
Use `_` to discard a binding.

```dx
(tag yield [i32/T])
(fn/private work [] i32/T
  (do (cont/suspend yield 40) 2))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on yield [n rest] (+ n (cont/resume rest)))))
```

Here the handler receives `40`.
Resuming `rest` continues after the suspension and returns `2`, so `answer` returns `42`.
The handler may finish immediately or return the continuation from its enclosing function for later use.
Its body must produce the resumed computation’s result type or exit.
A normal return skips the clause.
Unmatched tags pass to an enclosing resume handler.
Resuming the captured continuation installs any handlers specified on that new resume.

### Typing a captured continuation

A bare name infers the tag replies as inputs and the resumed computation’s native results as outputs.
Use `(name Type)` to require a non-null continuation with a compatible signature.
An annotation can narrow the reply types or widen the result types while retaining every slot.
This also applies to `(_ Type)` when discarding the continuation.

```dx
(tag request [] non-null-funcref)
(fn/private answer [] i32/T 42)
(fn/private work [] i32/T
  (apply (ref/cast (FnRef i32/T) (cont/suspend request))))

(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on request [(rest (cont/T (FnRef i32/T) i32/T))]
      (cont/resume rest (ref/func answer)))))
```

Here the tag accepts any non-null function reference.
The handler can resume `rest` only with a callback that takes no arguments and returns an i32.
The callback returns 42 when `work` invokes it.

### Replying to a suspension

Write the reply type after the payload list.
It can be any type accepted in a Wasm tag payload.
For example, `(tag ask [i32/T] i64/T)` sends an i32 request to the handler.
The captured continuation takes one i64 argument.
That argument becomes the value of `cont/suspend` when execution continues.

```dx
(tag ask [i32/T] i64/T)
(fn/private work [] i32/T
  (+ 1 (i64/low-bits (cont/suspend ask 40))))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 1))))))
```

Here `rest` has type `(cont/T i64/T i32/T)`.
The handler sends back 41 and the resumed function returns 42.
To share the tag across Wasm instances, export it with `(export "ask" (tag ask))` and import it with `(import/tag ask "worker" "ask" [i32/T] i64/T)`.
Exception operations such as `throw` and `catch` require a tag without a reply type.

For two or more replies, put the types in brackets after the payload list.
Each type becomes a separate parameter of the captured continuation.
Import `std/pair` where you suspend.
A direct pattern consumes native results in order, including ignored fields.
Returning the reply as a value builds a right-nested pair.
For three replies, the pattern is `[a [b c]]`.

```dx
(import std/pair)
(tag ask [i32/T] [i64/T i32/T])
(fn work [] i32/T
  (let [a b] (cont/suspend ask 40)
    (- (i64/low-bits a) b)))
(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 4)) 2))))
```

Here the handler sends 44 and 2, and `work` returns 42.
The matching import is `(import/tag ask "worker" "ask" [i32/T] [i64/T i32/T])`.
Omit the reply for zero values and write a single type without brackets for one.
A `:switch` handler requires an empty payload.

### Raising an exception at the suspension point

Use `(cont/resume-throw k failed code)` to raise the exception tag `failed` with its declared payload inside the suspended computation.
A `try` around the original suspension can catch that exception.
To forward a previously caught exception with its original tag and payload, use `(cont/resume-throw-ref k original)`.

Both forms consume `k`.
They return the same result as normal resumption and accept trailing `(:on ...)` handlers for further suspensions.
The tagged form checks its operands against the exception tag’s payload.
The reference form accepts `exception` or `(Nullable exception)`.
Passing null traps at the instruction.
An ordinary parameter declared as `exception` still requires a non-null reference.
For portable builds using `cont/resume-throw-ref`, wasm-tools 1.264.0 assembles the emitted `resume_throw_ref` instruction.
Version 1.240.0 rejects it.

### Switching between continuations

Install a switch handler on a resume with `(:on tag :switch)`.
The tag takes no payload.
Its reply types must match the resumed continuation’s final results in number and order.
For example, `(tag done [])` matches `(cont/T [])`, while `(tag done [] [i32/T i64/T])` matches `(cont/T [i32/T i64/T])`.
The clause can appear alongside ordinary suspension handlers.

```dx
(tag handoff [] i32/T)
(fn/private peer [(back (cont/T i64/T i32/T))] i32/T
  (cont/resume back (i64/literal "40")))
(fn/private work [] i32/T
  (+ 2 (i64/low-bits (cont/switch (cont/new (ref/func peer)) handoff))))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))
```

`cont/switch` evaluates the target first, then its explicit arguments from left to right.
The peer receives those arguments followed by the captured outgoing continuation.
In the example, resuming `back` makes the switch expression evaluate to 40 and `answer` returns 42.
If the peer returns directly, its result goes to the enclosing resume.
The statements following the switch then remain suspended.

The parameter types of `back` determine the result of the switch expression independently of the final results.
For example, `(cont/T i32/T [i32/T i64/T])` sends one i32 back to the switch and eventually returns two results.
Zero parameters yield `unit/T`.
One yields that value.
Import `std/pair` for multiple values.
For example, three parameters of types A, B and C give `(pair/T A (pair/T B C))` and can be destructured with `[a [b c]]`.

Bind the result directly with `(let [a [b c]] (cont/switch peer handoff) body)` to receive all three values without allocating pairs.
With `[a rest]` the compiler constructs the inner pair for `rest`.
With `[a _]` it drops the last two replies.
Even `[_ _]` still evaluates the switch once.

The [switch fixtures](../../../../tests/run-wasm.sh) validate a non-null typed function reference as a reply.
Wasmtime 48.0.11 panics on this signature even in a handwritten Wasm module.
Keep this case validation-only until the runtime can execute it.

Use wasm-tools 1.264.0 for portable builds containing `cont/switch`.
Version 1.240.0 encodes the instruction as 0xe5, which current Wasmtime decodes as `resume_throw_ref`.
dX checks for the current switch encoding, 0xe6, before writing a command binary.

## Exported functions

Use `(export "名前" answer)` at module level to add a Wasm name for a monomorphic function.
Targets may be declared later.
A file can export its own private helper, or re-export a reachable public function.
A private helper exposed to the host must have a public signature.
Multiple names may refer to the same Wasm function index.
An explicit label must be unique among the exports of the linked module.
Only library builds add implicit function exports.
Labels are exact UTF-8 strings and can be empty or contain NUL.
Within dX, calls still use the original function name.

```lisp
(export "倍" twice)
(fn/private twice [(n i32/T)] i32/T (+ n n))
```

After instantiation, `instance.exports["倍"](21)` returns 42.

### Boolean and unit arguments

When the host calls `(fn identity [(x bool/T)] bool/T x)`, Wasm supplies an i32.
The entry converts zero to false and every other i32 to true.
For example, `identity(-1)` returns 1.
A `unit/T` parameter always receives `()`, represented by zero, regardless of the supplied i32.
Other parameters retain their bits and position.

Implicit exports, explicit aliases and `ref/func` references to a function share one entry, including references in globals and tables.
The entry tail-calls the original body.
Ordinary direct calls inside dX bypass this conversion.
Re-exporting a host import with boolean parameters also normalizes the arguments before forwarding the call.
This rule covers scalar parameters.
Hosts writing shared fields or array elements must still store valid representations.

### Native results

Use `(export/values "label" target)` to expose a monomorphic pair-producing function with multiple native Wasm results.
Import `std/pair` and give the target a `(pair/T A B)` result whose fields are [supported import values](#host-function-imports) or local enum references.
A same-module `fn/private` can be the target.
The native entry returns each `first` followed by the final `second`.
It applies the same scalar argument conversions.
All `export/values` labels and `ref/values` references for the target share that entry.
A direct tail call can forward all native results.
JavaScript receives an array in declaration order.
An i64 element is a BigInt, and a funcref element is a Wasm function or null.
Inside dX the target still returns its pair object.

A native entry follows the right side of each pair.
For a pair of pairs, JavaScript receives `[leftPair, c, d]`.
Inside dX, a block feeding `[[a b] [c d]]` can pass four separate values when both pairs are fresh.
Binding `[[a b] keep]` preserves the identity of the right pair.

A native entry can return the fields of fresh right-nested pairs directly.
Use positional `new pair/T` or `pair/make` for each level.
The standalone compiler can carry the separate results through `let`, `let/*`, `do`, explicit returns and final conditionals.
Nested conditions keep their branch hints and only the selected arm executes.
Initializers run once in source order.
An early return or trap skips the remaining initializers.
An existing pair is evaluated once and its fields are read in order.
A direct or indirect tail call can forward the full result list without unpacking it.

When a positional pattern immediately binds or ignores every slot, the standalone compiler can call the native entry of a nongeneric dX function directly.
A private helper can use this convention without adding a public export.
A pattern such as `[n bytes]` can also bind the results of an `if` directly.
The binding body can return a different number of results in a different order.
Guards still run after their pattern matches and a failed guard continues to the next arm.
Keeping the whole pair or a nested pair as a value preserves the ordinary pair representation.

A two-result `export/values` function can return an enum reference in either component of `pair/T`.
For example, a function returning `(pair/T i32/T (queue/T i32/T))` hands the host an integer and the remaining queue.
The host can pass that queue to another dX export.
A `Nullable` enum component carries either its reference or Wasm null.

### Host function imports

Declare `import/fn` and `import/values` using a local name in the package that owns the binding.
If `devices/sensor` declares `read`, a client using `(import devices/sensor :as s)` can call `(s/read)`, take `(ref/func s/read)`, or re-export it with `(export "current" s/read)`.
The host supplies the module and field strings written in the original declaration.

Declare a Wasm function supplied by the host with `(import/fn observe "env" "sample" [i32/T] i32/T)`.
Calls use the local dX name, for example `(observe 42)`.
The bracketed list gives the parameter types in order.
Parameters and the single result can each be `bool/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `v128/T` or `funcref`.
A funcref crosses the JavaScript boundary as a Wasm function or null.
Zero parameters are allowed.
Declare a callback such as `(import/fn send "env" "send" [i32/T] unit/T)` when the Wasm function has no results.
Calling `(send 42)` yields `()` in dX.
Re-exporting `send` preserves its zero-result Wasm signature.
A JavaScript host exchanges i64 values as BigInt.
A Wasm provider must match every parameter and the result type.
Module and field names are UTF-8 strings.
Each instantiation must supply a matching function.
Use `(export "sample" observe)` to expose an imported function to a module's clients.
An imported binding has no implicit export.

Append `:wasm/type` to an import when the provider uses a [named callback](types.md#named-native-callbacks) in a WasmGC recursion group.
The provider must match the complete group in binary order.

```dx
(struct Box [(read Read)])
(fn/type Read (FnRef (Nullable extern/T)))
(wasm/rec [Box Read])
(import/fn read "lib" "read" [] (Nullable extern/T) :wasm/type Read)

; Calls the grouped host function.
(fn run [] (Nullable extern/T) :effects [read]
  (read))
```

Use `import/fn` with `unit/T` for an empty native result list and `import/values` with a pair for multiple results.
The annotation preserves the host effect and the ordinary identity checks on each imported parameter and result.

Append `:wasm/exact` to `import/fn` or `import/values` to require the provider’s exact dynamic function type.
Place it after `:wasm/type Name` when specifying a named callback.
For example, `(import/fn step "host" "step" [i32/T] i32/T :wasm/type Step :wasm/exact)` rejects a subtype of `Step` even if the parameters and result match.
An ordinary import of `Step` accepts that subtype.
This marker affects linking and leaves the dX type of a reference to the import unchanged.
Execution requires an engine with Wasm custom descriptors.
When Wasmtime lacks the proposal, the launcher can validate these builds with `wasm-tools`.
Use `wasm-tools validate --features custom-descriptors FILE.wasm` to check the experimental encoding independently.
The launcher does not enable experimental runtime flags.
On V8 releases with the proposal behind a flag, run the embedding script with `node --experimental-wasm-custom-descriptors`.

Declare a host predicate as `(import/fn requested "search" "requested" [text/T] bool/T)`.
Use the result directly in a condition or pass the predicate to a higher-order function, as in [search](../../../../tools/search.dx).
A boolean occupies one Wasm i32.
dX supplies boolean arguments as 0 or 1.
Every boolean result from this import is normalized to 0 for zero and 1 for any other i32.
The host is called once.
Direct calls, closures, function references, table entries and explicit re-exports all use the same adapter.

Wasm providers must match the dX signature marker for `bool/T` parameters and results, including functions with zero or multiple results.
A plain Wasm function with an `i32/T` in its place fails linking.
Use an integer declaration and explicit conversion for that provider.
A JavaScript host can return a boolean or an integer.
Void imports still use an empty result vector.
Run `node verify/native-callbacks.mjs` and `node verify/generic-records.mjs` to check both host kinds and negative links.

Use `i31/T` or `(Nullable i31/T)` for an imported parameter or result carrying a WasmGC i31 reference.
For example, `(import/fn lookup "env" "lookup" [i31/T] (Nullable i31/T))` accepts a present key and can return null.
dX preserves the declared nullability in the Wasm function type.

Use `(export/values "notify" notify)` for a dX unit-returning function that must expose zero Wasm results.
Labels targeting the same function share one native entry.
Direct tail calls from that entry to unit-returning imports and local helpers preserve the empty result vector.
A unit-returning host import can be re-exported directly.

A function imported with `(import/fn make "provider" "make" [i32/T] (pair/T i32/T i64/T))` returns one WasmGC object.
Ordinary calls and `export` preserve its identity.
Use `(export/values "split" make)` or `(ref/values make)` to unpack the object into two Wasm results.
Both fields must be eligible Wasm ABI values.
For example, `(pair/T bool/T i32/T)` can cross as one object or as a boolean followed by an integer.

With `std/pair` loaded, use `(import/values split "numbers" "split" [i32/T] (pair/T i64/T f32/T))` for a Wasm function with two results.
Parameters and both results share the single-result value rules.
They accept bool, i32, i64, f32, f64, v128, erased and typed functions, abstract GC references, exception references, text, bytes, typed arrays and package records and enums with stable identity.
A direct slot also accepts a record or declared array with `:wasm/structural`.
A result field cannot be unit.
Calling `(split n)` evaluates the provider once.
Use `(let [a b] (split n) body)` to bind the two native results.
The compiler skips allocating the pair when an immediate positional pattern binds or ignores every slot of a named import call.
The standalone compiler keeps the ordinary pair representation when a caller retains the result or a nested pair.
A wildcard drops that result.
Even `[_ _]` preserves the call and any trap.
Boolean results are normalized before binding.
A client that keeps the pair can use `get` or pass it to a generic function.
Both `(export "alias" split)` and `(export/values "alias" split)` expose the two-result entry.
With boolean parameters or results they share the same normalizing entry as `ref/func` and `ref/values`.
For an `import/values` target, `ref/func` has the erased type `non-null-funcref`.
Use `ref/values` for a typed `FnRef` that you can call with `apply`.

For three or more native results, nest pairs on the right.
The same convention applies to `import/values`, `export/values`, `ref/values` and `table/call-values`.
A pair in a left field stays a single reference subject to the usual ABI checks.
An ordinary dX function still returns its pair object.

```dx
(import std/pair)
(type/alias Reply (pair/T i64/T (pair/T bool/T f64/T)))
(import/values read "host" "read" [] Reply)
(fn ready [] bool/T
  (let [_ [ok _]] (read) ok))
(export/values "poll" read)
```

A JavaScript provider returning `[41n, -7, 1.5]` makes `ready` return true and `poll` return `[41n, 1, 1.5]`.
A pattern like `[n tail]` binds `tail` to the pair of remaining values.
With `(type/alias Slots (array/T (Nullable (FnRef i32/T i32/T))))`, a result of `(pair/T Slots (Nullable (array/T bool/T)))` returns a mutable callback array followed by an optional flag array.
The caller observes the original objects.
Changing a callback parameter to bool, a flag element to i32 or the first result to a nullable array in the provider prevents linking.

A module can import a function taking or returning `exception` or `(Nullable exception)`.
Keep those values inside Wasm.
For example, store a caught exception with `(global/set saved (ref/nullable e))` in `(global (mut saved) (Nullable exception) (ref/null exception))`.
Use `rethrow` on the non-null value to propagate the original exception.

Use `bool/T` in any parameter or result field of `import/values`.
Each boolean must occupy the same position in both signatures.
For `(import/values lookup "db" "lookup" [] (pair/T bool/T i32/T))`, a host returning `[-7, 42]` produces the dX pair `(pair/make true 42)`.
Re-exporting the import returns `[1, 42]` to JavaScript.
For example, a consumer can receive a numeric pair from a predicate-controlled operation.

```dx
(import std/pair)
(import/values pick "numbers" "pick" [bool/T i32/T] (pair/T i32/T i64/T))
(fn first [(active bool/T)] i32/T
  (get (pick active 17) first))
```

### Exact record and array references

Write `(:wasm/exact Row)` to accept only the dynamic type `Row`.
The inner type must be a non-null record, array or [native function](#exact-function-references).
Use `(Nullable (:wasm/exact Row))` to allow null.
Exact references can occur in parameters, results, locals and nested signatures.

```dx
(struct Row [(n i32/T)] :wasm/open :wasm/structural)
(struct Child [(n i32/T)] :wasm/parent Row :wasm/structural)
(type/alias Strict (:wasm/exact Row))

(fn make [(n i32/T)] Strict
  (as Strict (new Row n)))

(fn take [(x any/T)] Strict
  (ref/cast Strict x))

(fn read [(x Strict)] i32/T
  (get x n))

(fn rank [(x any/T)] i32/T
  (match x
    ((:is Strict _) 1)
    ((:is Row _) 2)
    (_ 0)))
```

A `Child` passes the ordinary `Row` check and fails the exact check even when both declarations have the same fields.
A successful `(ref/cast :wasm/exact Row x)` preserves identity and returns the same type as `(ref/cast Strict x)`.
The target still needs a [runtime identity](types.md#reference-patterns-and-checked-casts).
An exact reference widens to its ordinary type.
Use `as` to widen a child to a declared parent.
Once widened, an ordinary reference needs a fresh check to supply an exact slot.
A different sibling in a recursion group cannot supply that slot.
The GC bottom type `none/T` fits an exact record or array slot and `nofunc/T` fits an exact native function slot.

A direct allocation can supply its own exact type without a runtime cast.
Write an explicit `as` as in `make` above or annotate the binding as in `(let (r Strict) (new Row 1) r)`.
This works for `new`, record copies with `with` and array constructors including literals, repeats and segment loads.
The allocation must create the declared heap itself.
An ordinary binding, call result or read of an ordinary global still needs a check.
A function result annotation alone leaves ordinary constructors unchanged.

An exact array qualifies the array itself.
For example, `(:wasm/exact (array/T Row))` still stores ordinary rows and `(array/T Strict)` stores only exact rows.
Element mutability and packed widths stay unchanged.
An [immutable global](#module-globals), a [table or a segment](#exact-table-elements) can keep an exact record or array reference.
Execution requires [custom descriptors support](#host-function-imports).

### Exact function references

Write `(:wasm/exact Step)` to require the exact dynamic function type `Step` as a parameter, result, local, record field or array element.
Use a named `fn/type` or a structural `FnRef` as the non-null inner type.
Wrap the entire reference in `Nullable` when null is permitted.
The same type can appear inside a callback signature or among multiple native results.
An array of `(Nullable (:wasm/exact Step))` preserves the exact callback type on each read.
Use `(ref/null (:wasm/exact Step))` to clear a slot.

```dx
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(type/alias Strict (:wasm/exact Step))

(fn check [(value funcref)] Strict
  (ref/cast Strict value))

(fn use [(step Strict)] i32/T :effects [(call step)]
  (apply step 41))

(fn widen [(step Strict)] Step
  step)
```

An exact type or its alias can be the target of `ref/test`, `ref/cast` and a checked pattern such as `(:is Strict f)`.
Here `(ref/cast Strict value)` has the same effect as `(ref/cast :wasm/exact Step value)`.
The cast checks the value once and preserves the function's identity.
In a match, put `(:is Strict f)` before `(:is Step f)` to handle exact matches separately from proper subtypes.
An exact reference widens to its ordinary type and can be passed to an ordinary callback parameter.
An ordinary `Step`, a proper subtype and a different sibling of the same recursion group cannot supply `Strict` without a successful dynamic check.
This also applies to a `ref/func`, a `ref/values` or a global read, even when the declaration has a trailing `:wasm/exact` linking requirement.
Keep the existing trailing marker on [exact globals](#module-globals).
Direct exact function table and segment element annotations are unsupported.
Execution requires the same experimental runtime support as exact function imports.

### Internal references

Use [`any/T`](types.md#general-internal-references) for a non-null Wasm internal reference and `(Nullable any/T)` for `anyref`.
A host can pass an object through an `anyref` import or export without giving it an equality type.
The compiler keeps `extern/T` in a separate hierarchy and rejects direct casts between them.
The [recovery tests](../../../../tests/cli-recovery.mjs) pass values through an imported function, a record and a table.

### Converting host references

The self-hosted compiler maps `any/of-extern` to `any.convert_extern` and `extern/of-any` to `extern.convert_any`.
Each preserves the input’s nullability.
For example, `(any/of-extern (ref/null extern/T))` has type `(Nullable any/T)`.
A non-null input yields a non-null result.
`extern/of-any` also accepts values that widen to `any/T`, including arrays and records.

Use `(import std/extern :as host)` to write `host/T` and `host/of-any`.
A round trip preserves the identity of a Wasm array or host object.
To recover an array from a handle, convert the handle with `any/of-extern` and check the resulting reference with `ref/test` before casting.
An external handle can denote an object outside the equality hierarchy.
See the [round-trip tests](../../../../tests/standalone/any.test.dx).

### Opaque host references

Use `extern/T` for a non-null host value, such as a handle supplied by JavaScript.
It lowers to `(ref extern)`.
Use `(Nullable extern/T)` for `externref`, also spelled `(ref null extern)` in Wasm.
Use [`(Nullable noextern/T)`](types.md#null-only-external-references) for a host slot that accepts only null.
JavaScript `undefined` fails this check.
Supply an imported `nullexternref` table from a Wasm provider with the matching element type.

```dx
(import/fn echo "host" "echo" [extern/T] extern/T)
(fn relay [(handle extern/T)] extern/T
  (echo handle))
```

If the host implements `echo` as `value => value`, calling `relay(object)` returns the same object.
Passing null to `relay` or returning null from `echo` raises a JavaScript `TypeError`.

A nullable global can start with `(global (mut saved) (Nullable extern/T) (ref/null extern/T))`.
Use `ref/nullable` to widen a handle, `ref/is-null` to test for null and `ref/require-non-null` to unwrap it.
Unwrapping null traps.
Arrays can store either type.

A handle grants no built-in operations on the underlying object.
Import a host function to inspect or compare handles.
The compiler rejects `ref/same`, `eq/of-ref` and GC casts on them.
Run `tests/run-wasm.sh extern-refs arrays` to check the host boundary and array type identity.

### Packed references across modules

dX emits `text/T` as a reference to `(array (mut i16))` and `byte-array/T` as a reference to `(array (mut i8))`.
The self-hosted compiler uses the same heap type for `u16-array/T` and `text/T`.
A Wasm cast or linked function can treat one as the other without copying.
Never write through an alias of a text value because equal literals can share storage.
Use `immutable-byte-array/T` for `(array i8)` and `immutable-u16-array/T` for `(array i16)`.
Width and mutability both affect matching, even for empty arrays.
A host can mutate shared bytes.
It must preserve shared text.

Both types work in function imports, two-result entries, indirect calls, globals and exception tags.
Use `(Nullable byte-array/T)` to distinguish an absent payload from an empty buffer.
For example, `(import/values split "p" "split" [byte-array/T] (pair/T (Nullable text/T) byte-array/T))` preserves the two references in order.
A mutable array of text references, `(array/T text/T)`, has a different layout from a single packed string.
Run `tests/run-wasm.sh packed-refs` to check linking, identity, mutation and casts.

A Wasm function import can take and return dX text.
For example, `(import/fn echo "provider" "echo" [text/T] text/T)` shares a non-null reference to a packed UTF-16 array across modules.
Both fields of a two-result function can be text.
Use `(import/values split "provider" "split" [text/T i32/T] (pair/T text/T text/T))` to receive two slices in order.
A slice that splits a surrogate pair traps.
Host producers must supply well-formed UTF-16 and preserve the contents of shared text.
A tag declared with `(tag problem [text/T])` can carry the same reference across modules.
Import the shared tag with the same payload signature and bind the text in a catch arm.

### Module globals

Global initializers are constant expressions.
Put required startup effects in a function named by `start`.
Commands retain global imports, exported globals, globals read or written by live code and globals used by active segment offsets.
An initializer keeps the immutable globals it still reads after constant folding.
Unused local globals disappear along with their text data and initialization instructions.
A retained callback global keeps its function and any required host adapter.
A cycle between a callback and a global disappears if nothing reachable uses either one.
Direct calls alone do not retain a callback adapter requested by an unreachable function.
Libraries retain all declared globals.

Use `global/get` to read an earlier immutable global in the same namespace or an immutable global from a direct import.
For example, after `(import config :as c)`, write `(global limit i32/T (+ (global/get c/base) 1))`.
The compiler emits the dependency first even if its definition appears later in an inline namespace.
Imports may be cyclic, but global initializers must have an acyclic dependency order.

A global can store a [concrete record or array](#concrete-record-and-array-tables).
A record initializer may use `new` with constant fields, including nested records and reads of earlier immutable globals.
Boolean fields and array elements can read earlier immutable globals initialized with `true`, `false` or a chain of copies of those literals.
The compiler folds these reads into the initializer.
A boolean from a host import can require normalization even after copying it into an immutable local global.
Read it in a function such as the [startup function](#module-startup) when filling a record or array.
Wasm allocates the record once per module instance.
Copying the reference into a second global preserves identity.

```dx
(struct Counter [(mut value i32/T) (step i32/T)])
(global root Counter (new Counter {step 2 value 40}))
(global alias Counter (global/get root))

(fn run [] i32/T
  (let counter (global/get root)
    (do
      (set counter value (+ (get counter value) (get counter step)))
      (get (global/get alias) value))))
```

Successive calls return 42 and 44.
A fresh instance starts again at 42.

An immutable global keeps the same reference even when the record has mutable fields.
Use `as` to expose a second view through a declared ancestor.
The ancestor can use different field names.

```dx
(struct Count [(mut value i32/T)] :wasm/open)
(struct Batch [(mut total i32/T) (size i32/T)] :wasm/parent Count)

(global batch Batch (new Batch 40 2))
(global count (Nullable Count) (as (Nullable Count) (global/get batch)))

(test "a parent global shares the child record"
  (let/* [
    (parent (ref/require-non-null (global/get count)))
    (child (global/get batch))]
    (do
      (set parent value (+ 40 (get child size)))
      (= (get child total) 42))))
```

Use `array/literal`, `array/repeat` or `array/new-default` to allocate an array in a global initializer.
The values and length must be constant expressions.
The same rules apply to immutable arrays and packed byte and 16-bit arrays where the operation exists.
A global literal accepts up to 10,000 elements, including zero.
Larger literals require runtime initialization.

```dx
(global values (array/T i32/T) (array/literal i32/T 40))
(global rows (array/T (array/T i32/T)) (array/repeat (global/get values) 2))

(fn run [] i32/T
  (let rows (global/get rows)
    (do
      (array/set (array/get rows 0) 0 42)
      (array/get (array/get rows 1) 0))))
```

The result is 42 because both rows refer to the same array.
Use distinct nested literals when each row needs its own storage.

Start a nullable global with a typed null or read an earlier immutable global.
An imported immutable global can also supply a table default.
Mutating a field changes the shared object, while replacing a global leaves other references intact.

```dx
(struct Cell [(mut value i32/T)])
(global (mut current) (Nullable Cell) (ref/null Cell))

(fn run [] i32/T
  (do
    (global/set current (ref/nullable (new Cell 7)))
    (let saved (ref/require-non-null (global/get current))
      (do
        (global/set current (ref/null Cell))
        (set saved value 42)
        (get saved value)))))
```

The function returns 42 and leaves the global empty.
Use `(as structref (global/get seed))` for a non-null record or `(as arrayref (global/get items))` for a non-null array.
These widenings need no runtime instruction.
A nullable input requires a nullable destination.

Widen a constant reference with `eq/of-ref` in a global initializer.
For example, `(global (mut state) eq/T (eq/of-ref (i31/from-i32 0)))` starts with zero and can later hold a struct or array.
Widening an absent value retains nullability, as in `(global absent (Nullable eq/T) (eq/of-ref (ref/null i31/T)))`.
An earlier immutable global can supply the operand through `global/get`.

An i31 global may use `i31/from-i32` on a literal, supported i32 constant arithmetic, or a read from an earlier immutable i32 global.
Use `(ref/null i31/T)` for absence and `ref/nullable` for a present value in a `(Nullable i31/T)` global.
A mutable global can subsequently switch between those values with `global/set`.

The standalone compiler accepts `bool/T` globals initialized from `true`, `false` or an immutable boolean global.
For example, this flag records whether a command has run in the current instance.

```dx
(global (mut started) bool/T false)

; Reports whether main has run in this instance.
(fn has-started [] bool/T (global/get started))

; Marks this instance as started.
(fn main [] unit/T (global/set started true))
```

At the Wasm boundary a boolean global is an i32 cell.
A host can supply any i32, including through a mutable import or export.
A function reading the cell interprets zero as false and every other value as true.
Reads leave the cell unchanged and dX writes store zero or one.
An initializer copying an immutable host cell preserves its raw bits, so the host can observe those bits in an exported copy.
Within dX, a boolean global and an integer global have distinct types.

An i32 initializer accepts nested binary `+`, `-` and `*`.
For example, `(global limit i32/T (+ (* (global/get pages) 16) 4))` computes a fresh value for each instance.
Use signed i32 literals or immutable i32 globals.
Each operation wraps to 32 bits.

An i64 global initializer accepts `i64/+`, `i64/-` and `i64/*` over exact `i64/literal` values and immutable i64 globals.
For example, `(global next i64/T (i64/+ (global/get seed) (i64/literal "1")))` wraps to the minimum signed i64 when the instance supplies the maximum signed seed.

Use `(global copy f64/T (global/get seed))` to initialize a distinct global from the current instance’s `seed`.
The source must be immutable and match the destination type or support implicit widening.
Imported sources are in scope before local definitions.
Local sources become visible after their own initializer.
This works for i32, i64, f32, f64 and funcref and for booleans in the standalone compiler.
A mutable source produces `MutableGlobalInitializer` with the source name.

A `funcref` global accepts `(ref/null-func)` or `(ref/func name)` as its initializer.
For a [null-only callback](types.md#null-only-function-references), use `(global absent (Nullable nofunc/T) (ref/null nofunc/T))`.
The wider `(ref/null-func)` has static type `funcref` and cannot initialize that narrower slot.
For example, `(global (mut handler) funcref (ref/func handle))` stores the current instance’s function.
Export it with `(export "handler" (global handler))`, then import it in a client with `(import/global (mut callback) "env" "handler" funcref)`.
Writing `(global/set callback (ref/null-func))` clears the same cell in both instances.
Access its current function or null from JavaScript via `.value`.

An immutable global can hold an [exact record or array](#exact-record-and-array-references), including a nullable one.
Use the exact type on both an import and its local copy.

```dx
(struct Row [(n i32/T)] :wasm/open :wasm/structural)
(type/alias Strict (:wasm/exact Row))

(import/global shared "env" "shared" Strict)
(global copy Strict (global/get shared))
(global saved Strict (as Strict (new Row 42)))
(global absent (Nullable Strict) (ref/null Strict))

(fn read [] Strict (global/get copy))
```

Both `shared` and `copy` refer to the same object.
Reading either global preserves its exact type.
An ordinary provider or a provider of a proper subtype fails to link even if its current value has the expected fields.
After widening to an ordinary global, copying the value back into an exact global is invalid.
An exact global cannot be reassigned.
The referenced record or array still permits updates to mutable fields or elements.

Append `:wasm/exact` to an immutable non-null `FnRef` global to retain the exact dynamic function type across a module boundary.
For example, `(import/global shared "env" "shared" Step :wasm/exact)` requires a global with the exact named function type `Step`.
Copy it with `(global saved Step (global/get shared) :wasm/exact)` or use `(global saved Step (ref/func step) :wasm/exact)` with a local function or [exact function import](#host-function-imports) of type `Step`.
For a native result list, use `ref/values` with the matching `FnRef` signature.
An ordinary import, an ordinary global and a function of a proper subtype cannot initialize this exact global, even through `as`.
A read with `global/get` has the ordinary dX callback type.
This marker does not narrow the type of other references.

Declare an immutable i32 global with `(global limit i32/T 42)` or a mutable one with `(global (mut count) i32/T 0)`.
Read either with `(global/get name)`.
A write such as `(global/set count (+ (global/get count) 1))` evaluates the right-hand side once, stores the i32 result and returns dX unit.
Each instance allocates its own locally defined globals and can write them during startup.
A trap during right-hand-side evaluation leaves that store unexecuted.

Use `(import/global limit "env" "limit" i32/T)` to read an external constant.
Use `(import/global (mut count) "state" "count" i32/T)` to read and write the provider's cell.
A client can re-export either binding with the usual global export form.
Module and field labels accept Unicode.
The compiler assigns global imports indices before local globals and retains unused imports.
A local initializer can read an immutable import even when the import appears later in the file.

For an i64 global, initialize it with the exact literal form, for example `(global (mut count) i64/T (i64/literal "9007199254740993"))`.
Increment it with `(global/set count (i64/+ (global/get count) (i64/literal "1")))`.
Use `i64/T` in the corresponding import.
A JavaScript host reads the exported cell’s value as a BigInt.

For floating-point globals, use a matching literal initializer.
For example, `(global (mut gain) f32/T (f32/literal "0.1"))` rounds the decimal text directly to f32.
A declaration such as `(global baseline f64/T (f64/literal -0))` preserves binary64 negative zero.
Use `(import/global (mut gain) "audio" "gain" f32/T)` to share the first cell.
For exact IEEE bits, a global initializer accepts `(f32/from-bits word)` or `(f64/from-bits high low)` with signed i32 literals.
These forms preserve signaling NaNs and their payloads.
A complete type ascription can wrap the initializer or a literal word.
For example, `(as f32/T (f32/from-bits (as i32/T 2139095041)))` preserves the same bits as `(f32/from-bits 2139095041)`.
The word must still be a literal.

A private alias can annotate a global initializer or an active segment offset in its own namespace.
For example, after `(type/alias/private Index i32/T)`, write `(data heap (as Index 4) [42])` for a Wasm32 memory.
The offset type must match the target even if the address fits both widths.

Function bodies can refer to globals declared later.
Each package declares globals under local names.
After `(import app/state :as s)`, read its counter with `(global/get s/count)`, write it with `(global/set s/count 1)` and expose it with `(export "count" (global s/count))`.
Immutable reads in initializers and active segment offsets use the same lookup.
The rule also covers globals introduced by `import/global`.
Use `(export "count" (global count))` to expose a `WebAssembly.Global` to the host.
Multiple labels can expose the same cell.
An export preserves its mutability and can satisfy a matching global import in another Wasm module.
Explicit global labels must be unique among all Wasm exports.
The compiler places user globals before its text-literal globals.

### Module startup

`(start initialize)` runs a monomorphic zero-argument dX function returning `unit/T` once per Wasm instance.
The target can be a public function or a private helper in the declaring file.
Reachable modules may collectively declare one start function.
Initialization materializes text literals first, then calls the target.
A zero-argument host import returning unit can also serve as the start function.
A startup trap prevents instantiation.

## Typed callbacks

Use the expected signature to specialize a generic function.
For example, all four references below share one native entry.

```dx
(type/alias Step (FnRef i32/T i32/T))
(fn (identity A) [(x A)] A x)
(global seed Step (ref/func identity))
(table slots Step 2 :init (ref/func identity))
(elements slots 1 [identity])
(fn factory [] Step (ref/func identity))
```

When `ref/func` or `ref/values` is the immediate callee of `apply`, the operands and expected result can specialize a generic declaration.
A later argument can determine an earlier callback’s input type.
The compiler emits the same native reference call as with an explicit `FnRef` signature.
A local binding of the same name shadows ordinary calls, while both reference forms name the declaration.

```dx
(fn (identity A) [(x A)] A x)

(test "native apply infers the input and result"
  (= (apply (ref/func identity) 42) 42))
```

For `ref/values`, match the expected native results against the function’s dX return type.
An empty list implies `unit/T`.
Two or more slots imply a right-nested pair.
With the self-hosted compiler, `(let [a [_ c]] (apply f n) (+ a c))` binds the first and third native results directly and drops the second.
The call still runs once even when every result is ignored.
Use `[a rest]` when you want to retain the last two values as a pair.
A type argument can come entirely from [one known result slot](types.md#partially-known-callback-results), even inside a choice of callbacks.
Every occurrence of a repeated parameter must agree.

```dx
(import std/pair)
(fn/private (duplicate A) [(x A)] (pair/T A A)
  (pair/make x x))
(type/alias Copy (FnRef i32/T [i32/T i32/T]))
(global seed Copy (ref/values duplicate))
(table slots Copy 2 :init (ref/values duplicate))
(elements slots 1 [(ref/values duplicate)])

(test "the table and immediate call both specialize duplicate"
  (let/* [
    ([a b] (apply (table/get slots 1) 21))
    ([x y] (apply (ref/values duplicate) true))]
    (and (= (+ a b) 42) x y)))
```

For a generic reference stored without an expected signature, supply one with `(as Step (ref/func identity))`.
A bare `funcref` does not determine the type arguments.
Every type parameter must be inferred and satisfy its trait bounds.
In a nullable expression use `(ref/nullable (ref/func identity))` with an expected `(Nullable Step)`.

Use `(FnRef i32/T i64/T)` for a non-null native reference to a function taking an i32 and returning an i64.
The last type is the result, so `(FnRef i32/T)` takes no arguments.
Obtain a reference with `(ref/func name)`.
With a parameter named `f`, write `(f x)` or `(apply f x)`.
dX checks the full source signature, evaluates the callee once before the arguments and emits `return_call_ref` in tail position.

A text global accepts a literal, an immutable import or an earlier immutable global of the same type.
Import a mutable text global to share the cell, or re-export an immutable global to preserve its identity.
Literal contents are available to the user start function.
The compiler uses non-null text references and preserves the declared mutability across module boundaries.

An `import/fn` can take or return arrays with the same element types as [checked array casts](types.md#reference-patterns-and-checked-casts).
Use `(immutable-array/T i32/T)` for Wasm `(array i32)` and `(array/T i32/T)` for `(array (mut i32))`.
The two heap types are distinct even when every stored value is identical.
These include abstract references, erased functions and native callbacks with stable signatures.
Array layers and reference elements can each be nullable.
For example, `(array/T (Nullable (FnRef i32/T i32/T)))` accepts null slots but requires a present array.
Numeric and v128 arrays use their ordinary Wasm array types.
A boolean array uses `(rec (type (array (mut i32))) (type (func)))`.
A unit array uses the same layout with a sibling `(type (func (param i32)))`.
A typed consumer can exchange the original array and mutate it across the import boundary when its slots are mutable.

An explicitly [structural record or declared array](types.md#records) can occupy a direct parameter or result of `import/fn`, `import/values` or an indirect table call.
Its checked immutable layout supplies the runtime identity.
This includes the parent, packing, descriptor links and position in the recursion group.
If the group has a trailing [compact identity marker](types.md#compact-identity-markers), the provider must match that signature too.
A record field referencing a read-only packed array preserves its element width, exactness and nullability.
A nullable or exact qualifier still applies to the slot.
Wrapping the type in a separate array still requires a stable element identity.

```dx
(struct Sample [(n i32/T)] :wasm/structural)

; Receives a sample from a provider with the same Wasm layout.
(import/fn next-sample "sensor" "next" [] Sample)

; Sends the supplied record back without copying its field.
(import/fn store-sample "sensor" "store" [Sample] unit/T)

; Forwards the next sample to storage.
(fn update [] unit/T (store-sample (next-sample)))
```

A Wasm function import can also take or return a nongeneric package record or enum, or a mutable array of those values.
Nested arrays preserve both their element identity and their nullability.
A generic package record or enum with stable type arguments can also cross this boundary.
This includes nullable package records, arrays and nested applications of named package types.
A callback returning `(option/T bool/T)` links only when its provider supplies the corresponding Wasm signature, including the boolean specialization.
For example, after `(import geometry :as g)`, declare `(import/fn origin "host" "origin" [] g/Point)` to receive a single WasmGC reference.
Independently compiled modules agree when the declared package, type name and Wasm layout agree.
Use `(Nullable g/Point)` for an optional reference.

A package application containing a callback, closure or continuation with stable parameter and result types preserves that signature in its identity.
For example, a box of `(FnRef bool/T i32/T)` is distinct from a box of `(FnRef i32/T bool/T)`.
Standalone native callbacks and closures distinguish boolean and unit parameters and results across Wasm modules.
A direct function export can be passed to a matching callback parameter even if its defining module never uses `ref/func` on it.
For Wasm producers, such a native signature occupies a recursion group with marker function types.
Each marker parameter records one source position, including the result.
The encoding uses i64 for boolean, f32 for unit and i32 for an ordinary position.
Each group of up to 128 positions takes one marker function type.
Handwritten Wasm implementations return 0 or 1 for a boolean and 0 for the ordinary dX unit result.
An entry-local nominal type inside a generic argument also lacks a cross-module identity.

An array of closures can cross a module boundary when the closure signature has stable runtime identity.
An import of `(array/T (-> i32/T i32/T))` rejects a provider returning `(array/T (-> bool/T i32/T))`.
This also applies to individual arrays in a multi-value return.
A [checked native callback](types.md#reference-patterns-and-checked-casts) can take or return a closure directly, including a closure with captured values.
For a direct `import/fn` declaration, use `eq/T` for an erased closure and check its signature with `:is` before calling it.
Bare closure types are excluded from direct host imports.

A recursive signature can belong to the same Wasm recursion group as a record.
For example, `(struct Node [(visit (FnRef Node Node))])` makes the record and its callback depend on each other.
A direct `Node` to `Node` export and a matching import both need that group’s explicit function type, even if neither module takes a `ref/func` of the function.
A standalone Wasm function type with the same parameter and result has a different identity.
See [checked callback casts](types.md#reference-patterns-and-checked-casts).

A native signature can include records, arrays, enums, closures and other native references.
For example, `(struct Box [(n i32/T) (read (FnRef Box (array/T i32/T)))])` stores a callback taking the box itself and returning an array.
Call it with `(apply (get box read) box)`.
The callback’s target must accept the declared nominal type, even when another record has identical fields.
A dX function returning unit supplies its ordinary i32 unit value.
Wrap a host import returning zero or multiple Wasm results in a dX function to obtain that function’s dX calling convention.

A host function can exchange typed callbacks.
For example, after `(type/alias F (FnRef i32/T i32/T))`, declare `(import/fn choose "provider" "choose" [F i32/T] F)`.
Call the returned function with `(apply (choose (ref/func twice) 0) 20)`.
The imported function itself can be used as a value of type `(FnRef F i32/T F)`.
When two modules declare matching recursive records, their callbacks can cross the import boundary even if unrelated declarations or the order of the records differ.

A two-result Wasm function can accept a typed callback and return two callbacks with different signatures.
For example, with `Step` defined as `(FnRef i32/T i32/T)` and `Wide` as `(FnRef i32/T i64/T)`, use `(import/values choose "p" "choose" [Step] (pair/T Step Wide))`.
Destructure the pair to call each function with its declared type.
The same parameter and result annotations work with `table/call-values` on a `funcref` table.
A re-export preserves the imported function’s identity.

A mutable global can hold an optional typed callback.
With `F` defined as `(FnRef i32/T i32/T)` and `Slot` as `(Nullable F)`, `(global (mut selected) Slot (ref/null F))` starts empty.
Use `(ref/func inc)` to start with a callback.
A consumer can import the same cell or declare `(import/fn exchange "p" "exchange" [Slot] Slot)` to pass a replacement and receive the previous callback.
Matching a returned or stored value recovers its signature.

Declare a callback global with `(global seed (FnRef i32/T i32/T) (ref/func inc))`.
A mutable callback cell uses `(global (mut selected) (FnRef i32/T i32/T) (global/get seed))`.
Reads preserve the callback signature for `apply`, and writes check both parameter and result types.
An immutable imported callback global can initialize a typed table.
Re-exporting an imported global shares the original cell across instances.

## Exception reference tables

A Wasm32 table can save a caught [exception](#exception-tags) for another function or module to rethrow.
The original tag and payload travel with the reference.
An empty nullable slot holds null, which traps if rethrown.

```dx
(tag problem [i32/T])
(table saved (Nullable exception) 1)

(fn save [(code i32/T)] unit/T
  (try (throw problem code)
    (catch/all [caught]
      (table/set saved 0 (ref/nullable caught)))))

(test "a saved exception retains its tag and code"
  (do
    (save 42)
    (try (rethrow (table/get saved 0))
      (catch problem [code] (= code 42)))))
```

Use `(ref/null exception)` to clear a nullable entry.
A local non-null `exception` table needs an initializer such as an immutable imported exception global.
Copies can widen a non-null entry to a nullable slot.
Table imports require the same nullability.
Exception references cannot be copied into `eq/T` tables or used as callbacks.

## Concrete record and array tables

Use a concrete type when every entry has the same record type or array element layout.
A nullable table starts with empty slots.
Wrap a present record with `ref/nullable` on insertion and check for null or require a present value on lookup.

```dx
(struct Cell [(mut value i32/T)])
(table cells (Nullable Cell) 2)

(fn run [] i32/T
  (do
    (table/set cells 0 (ref/nullable (new Cell 7)))
    (table/copy cells cells 1 0 1)
    (set (ref/require-non-null (table/get cells 1)) value 42)
    (get (ref/require-non-null (table/get cells 0)) value)))
```

The function returns 42 because both slots refer to the same mutable record.
Two dX record declarations remain distinct even when their fields match.
A table of `(Nullable (array/T i32/T))` accepts mutable i32 arrays and rejects immutable ones.
Use `table/copy` to widen entries into a compatible abstract table while preserving nullability.

## Equality reference tables

Use `eq/T` to keep packed integers, records and arrays in one Wasm32 table.
Wrap each value with `eq/of-ref`.
A nullable table also accepts null.
Copying entries preserves object identity even if the original slots later change.

```dx
(struct Box [(number i32/T)])
(table live eq/T 3 :init (eq/of-ref (i31/from-i32 0)))
(table saved (Nullable eq/T) 3)

(test "a table copy keeps the same record and array"
  (let/* [
    (box (new Box 1))
    (items (array/literal i32/T 2))]
    (do
      (table/set live 0 (eq/of-ref box))
      (table/set live 1 (eq/of-ref items))
      (table/copy saved live 0 0 3)
      (table/set live 0 (eq/of-ref (i31/from-i32 -1)))
      (array/set items 0 42)
      (and
        (ref/same (ref/require-non-null (table/get saved 0)) (eq/of-ref box))
        (ref/same (ref/require-non-null (table/get saved 1)) (eq/of-ref items))
        (= (array/get (ref/cast (array/T i32/T) (table/get saved 1)) 0) 42)
        (ref/same (ref/require-non-null (table/get saved 2)) (eq/of-ref (i31/from-i32 0)))))))
```

Use `structref` or `arrayref` for a table restricted to that heap.
A non-null local table needs an initializer.
For example, an immutable imported `structref` global named `seed` can initialize `(table records structref 1 :init (global/get seed))`.
A segment or table can copy narrower references into an equality table if nullability permits.
Importing a mutable table requires an exact element type, including nullability.
Only function tables support indirect calls.

### Exact table elements

An exact record or array element keeps its declared heap on every read.
A nullable local table starts with nulls unless it supplies an initializer.
Use the [exact allocation](#exact-record-and-array-references) form for a fresh value.

```dx
(struct Row [(n i32/T)] :wasm/open)
(type/alias Strict (:wasm/exact Row))
(import/table incoming "host" "rows" Strict 1)
(table saved (Nullable Strict) 2)
(passive-elements initial Strict [(as Strict (new Row 42))])

(fn load [] Strict
  (do
    (table/copy saved incoming 0 0 1)
    (table/init saved initial 1 0 1)
    (ref/require-non-null (table/get saved 1))))
```

A write, fill, growth or transfer can widen an exact value to an ordinary parent or add nullability.
An ordinary reference and an exact child cannot supply an exact parent slot.
An imported table is writable, so its provider must match the element type including exactness and nullability.

### Allocating table entries

Use a record or array constructor in `:init` to share one object across the initial slots of a table.
Each instance allocates a fresh default.
Write a constructor in each segment entry that needs its own object.

```dx
(struct Cell [(mut value i32/T)])
(table cells Cell 4 :init (new Cell 7))
(elements cells 2 [(new Cell 7) (new Cell 7)])

(fn run [] i32/T
  (do
    (set (table/get cells 1) value 42)
    (set (table/get cells 2) value 21)
    (- (get (table/get cells 0) value) (get (table/get cells 3) value))))
```

The result is 35 because slots 0 and 1 share a cell while slots 2 and 3 hold separate cells.
A default can read immutable imported globals.
Active and passive segments can also read immutable local globals.
The same restrictions apply to nested fields, array lengths and repeated values.
Each array literal in an initializer can contain at most 10,000 elements.

## Packed integer tables

A Wasm32 table can store signed 31-bit integers as references.
A nullable table starts with null entries by default.
Packed zero is a present value.
Use `ref/nullable` to place a packed integer in a nullable slot.

```dx
(table cells (Nullable i31/T) 2 3)
(elements cells 1 [(ref/nullable (i31/from-i32 0))])

(test "a packed table keeps null distinct from zero"
  (and (ref/is-null (table/get cells 0))
    (= (i32/from-i31 (ref/require-non-null (table/get cells 1))) 0)
    (= (table/grow cells (ref/nullable (i31/from-i32 -7)) 1) 2)
    (= (i32/from-i31 (ref/require-non-null (table/get cells 2))) -7)))
```

A non-null local table needs an initializer, as in `(table fixed i31/T 2 :init (i31/from-i32 -1))`.
Table initializers may read immutable imported globals.
Element segments may also read immutable local globals.
Give passive segments a type, as in `(passive-elements zeros i31/T [(i31/from-i32 0)])`.
Copies and segment initialization can widen from `i31/T` to `(Nullable i31/T)`.
A nullable source cannot populate a non-null destination.
Indirect calls require a function table.

## External reference tables

Use a Wasm32 table to share indexed [opaque handles](#opaque-host-references) with a host.
A local `(table slots (Nullable extern/T) 2 4)` starts with two null entries and grows to at most four.
Import a table to share its existing contents.

```dx
(import/table slots "host" "slots" (Nullable extern/T) 2 4)
(export "view" (table slots))
(fn read [(i i32/T)] (Nullable extern/T)
  (table/get slots i))
(fn clear [(i i32/T)] unit/T
  (table/set slots i (ref/null extern/T)))
```

JavaScript can supply `new WebAssembly.Table({element: 'externref', initial: 2, maximum: 4}, null)`.
The exported view shares the same table.
Reads and writes outside its current size trap.
Use `table/size`, `table/grow`, `table/fill` and `table/copy` as for function tables.
A failed grow returns −1.
Neither indirect calls nor function entries are valid on an external table.

The compiler requires an initial handle for a local non-null table.
A global used as a table default must be immutable and imported.
An element segment runs later and can also read an immutable local global.
For example, given `(import/global seed "host" "seed" extern/T)`, declare `(table fixed extern/T 2 :init (global/get seed))`.
Use `(ref/nullable (global/get seed))` to initialize a nullable slot from that handle.

Active segments take their entry type from the table.
Give passive segments an explicit type, as in `(passive-elements reset (Nullable extern/T) [(ref/null extern/T)])`.
Use `(table/init slots reset 0 0 1)` to reset the first slot.
Bulk transfers can copy non-null handles into nullable slots.
Copying nullable entries into a non-null destination fails type checking.
See the [host table tests](../../../../tests/extern-references.mjs).

## Function tables and element segments

Declare a local Wasm32 function table with `(table callbacks funcref 2 8)` and read its size with `(table/size callbacks)`.
The minimum and optional maximum count entries.
With the default `i32/T` index type each bound must be an integer from 0 through 4294967295.
The maximum must be at least the minimum.
A host can impose a lower allocation limit.
Each entry initially contains a null function reference unless the declaration ends with `:init (ref/func name)`.
A named initializer fills the initial entries before active element segments run.
Use `:init (global/get seed)` for a host-supplied default from an immutable imported `funcref` global.
Each instance can supply null or a Wasm function.
Assemble it with `wasm-tools parse`.
Multiple tables can be declared in one module.
Use `(export "handlers" (table callbacks))` to expose a table under a host-facing name.
The host can grow the exported table up to its declared maximum, and dX observes its new size.
To share a table across Wasm instances, use `(import/table callbacks "env" "handlers" funcref 2 8)`.
The import accepts a matching function table with at least two current entries and a maximum of at most eight.
Omitting the maximum accepts unbounded tables as well.
An imported table can be exported under another label.
The compiler applies active segments to imported tables before user startup.
An importer can overwrite slots initialized by a dependency.
Changes to a shared table are visible to every instance that imports it.

Put the index type before the element type to select 64-bit addressing.
For example, `(import/table slots "host" "slots" i64/T funcref 1 4)` requires a 64-bit table.
The table index type determines the slot and size types, including the result of `table/grow`.
Use an `i64/literal` bit pattern for a limit above 9007199254740991.
For instance, `(i64/literal "-1")` denotes the maximum unsigned 64-bit bound.

```dx
(fn/private step [(value i32/T)] i32/T (+ value 1))
(table slots i64/T funcref 2)
(elements slots (i64/literal "1") [step])

(test "a wide slot can dispatch a callback with narrow arguments"
  (= (table/call slots (i64/literal "1") [i32/T] i32/T 41) 42))
```

The two offsets in `table/copy` use their respective table index types.
The count is `i64/T` when both tables have 64-bit indices and `i32/T` otherwise.
For `table/init` only the destination offset uses the table index type.
Both the source offset and count are `i32/T`.

Declare tables, host table bindings and named passive element segments under local names.
After `(import app/callbacks :as cb)`, use `(table/size cb/slots)`, `(export "handlers" (table cb/slots))` or `(elements/drop cb/initial)`.
In `(table/copy dst/slots src/slots 0 0 1)` both names refer to tables.
In `(table/init dst/slots src/initial 0 0 1)` the second name refers to a passive element segment.

Populate a table before the start function with `(elements callbacks 1 [first second])`.
Use a constant offset matching the table index type, such as an immutable global or `(+ (global/get base) 4)` for a 32-bit table.
For example, `(elements cb/slots (global/get base) [handler])` uses the caller’s global and callback with the imported table.
When two imports share a host table, a later segment can overwrite entries installed through either import.
List named functions in slot order.
Write `(elements callbacks 1 [first])` for a named entry and `:init (ref/func first)` for a table initializer.
The compiler keeps the initial entries of a table exported only to the host.
A typed table or typed passive segment supplies the signature for generic entries.
Imports and private functions visible in the declaring module can be used.
An empty list at the table’s end is valid.
To install entries later, declare `(passive-elements handlers [first second])` and use `(table/init callbacks handlers dst src count)`.
The compiler can reuse the segment to fill tables and arrays.
For example, `(array/from-elements funcref handlers 0 2)` copies two entries into a fresh array that also accepts nulls.
Omitting the element type preserves the segment’s declared or inferred element type.
A list of named functions defaults to `non-null-funcref` while a null entry or global read defaults to `funcref`.
Use `(array/init-elements handlers buffer dst src count)` to update an existing array.
Both source and destination ranges are checked before the first write.
`(elements/drop handlers)` discards its entries for that instance and leaves installed entries in the table.

A function entry can read an immutable local or imported global.
For example, `(elements callbacks 0 [(global/get seed)])` installs the current instance’s seed in slot zero.
The table type determines which references are allowed.
An unannotated passive segment containing a global read defaults to `funcref`.
Write `(passive-elements saved non-null-funcref [(global/get seed)])` to require a non-null reference, or give the segment a specific `FnRef` type.

Read a table entry with `(table/get callbacks slot)`.
It returns a `funcref` that you can pass, return, capture or store.
Use `(ref/is-null ref)` to test whether the entry is empty.
Write an entry with `(table/set callbacks slot ref)`.
To clear it, pass `(ref/null-func)` as the value.
The slot runs before the value, and a successful write returns unit.
Out-of-bounds reads and writes trap.

Use `(ref/func name)` to reference a named function.
Public functions, private functions in the current module and host imports can all supply a reference.
For example, `(table/set callbacks 0 (ref/func handle))` installs the current instance’s `handle` function.
The compiler emits a declarative element segment for the reference, so the program can obtain a callback even without a table.
A generic target requires an expected `FnRef` signature.

Use `(table/fill callbacks start value count)` to set a range to one function reference.
Pass `(ref/null-func)` to clear the range.
Bounds are checked before the first write.
To append entries use `(table/grow callbacks value count)`.
The result is the previous size or −1 if growth failed.
A zero count returns the current size.

Use `(ref/values f)` to take the native entry of a function returning `unit/T` (zero Wasm results) or an ABI-compatible `pair/T` (two or more Wasm results in field order).
It yields a non-null function reference and can appear in an element list or a `funcref` global or table initializer.
A native reference can also initialize a matching typed global or table, such as `(FnRef i32/T [])` or `(FnRef i32/T [i32/T i64/T])`.
Use `table/call-values` with the corresponding pair result for a typed multi-result entry.
For example, a table of `(FnRef i32/T [i32/T bool/T])` takes `[i32/T]` and returns `(pair/T i32/T bool/T)` at the call site.
Use `table/call` with `unit/T` for an entry with zero native results.
For example, `(elements slots 0 [(ref/values notify)])` lets `(table/call slots 0 [] unit/T)` invoke a local procedure.
An `export/values` export of the same function shares its identity.
A function referenced only from a table also receives a native entry.

```dx
(import std/pair)
(fn/private parts [(n i32/T)] (pair/T i32/T i32/T) (pair/make n 7))
(table slots funcref 1)
(elements slots 0 [(ref/values parts)])
(export/values "parts" parts)
```

Invoke a table entry with `(table/call callbacks slot [i32/T i64/T] i64/T x y)`.
Use `[]` for zero parameters.
Boolean, numeric, vector, text and funcref types each denote one Wasm value.
For example, `(table/call callbacks slot [i32/T bool/T] bool/T n active)` calls a predicate.
The compiler checks the written signature against a typed table, including a nullable `FnRef`.
For a table of [named callbacks](types.md#named-native-callbacks), the table supplies the default type used by `call_indirect`.
For example, `(table/call readers 0 [] (Nullable extern/T))` uses the grouped type `Read` if the table was declared as `(table readers Read 1 :init (ref/func read))`.
The self-hosted checker locates an incorrect parameter count at the parameter list.
For equal counts it reports the first mismatched parameter or result at the call site, even when a type comes from an alias.
For `funcref` or `non-null-funcref`, each call supplies its own signature.
Place `:wasm/type Name` after the written result and before the arguments to specify the exact type for `table/call` or `table/call-values`.
For example, `(table/call slots i [i32/T] i32/T :wasm/type Step 40)` checks that `Step` has one i32 parameter and one i32 result.
On a typed table the annotation can name the element type, an ancestor or a descendant.
The written parameter and result types must match that annotation.
A call requesting a child type traps if the slot only holds a parent function.
On an erased table the ordinary parameter and result restrictions still apply.
A call traps if the chosen slot holds an ordinary function with the same signature but a different Wasm type identity.
See the [mixed table example](../../../../tests/native-results.test.dx) for a scalar and a three-result call through the same table.
dX normalizes boolean results used in expressions.
Tail calls forward results directly, so hand-written Wasm entries must return 0 or 1 for booleans.
On an erased table a `unit/T` result denotes a Wasm function with zero results unless an explicit signature declares a single unit slot.
For example, `(table/call callbacks slot [] unit/T)` runs a host callback and produces dX unit.
The slot evaluates before the arguments.
A runtime signature mismatch, null entry or out-of-range slot traps after the arguments run.
Single-result tail calls through tables use bounded Wasm call-stack space.
In an ordinary dX function, a zero-result call supplies the dX unit value on return.
In the native zero-result entry, a tail call uses `return_call_indirect`.

Use a literal `FnRef` in the `:wasm/type` position to request the anonymous Wasm signature explicitly.
This works with `table/call` and `table/call-values` on both erased and typed function tables.
A generator can use the same dispatch expression with either table declaration.

```dx
(fn/private next [(n i32/T)] i32/T (+ n 1))

(table typed (Nullable (FnRef i32/T i32/T)) 1)
(table erased funcref 1)
(elements typed 0 [next])
(elements erased 0 [next])

(test "a literal callback selects the same native signature on typed and erased tables"
  (and
    (= (table/call typed 0 [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41) 42)
    (= (table/call erased 0 [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41) 42)))
```

The written parameters and result must agree with the literal, including the distinction between `(FnRef [])` and `(FnRef unit/T)`.
The requested callback and any typed table element need stable runtime identities and must exclude storage that requires a checked constructor.
An alias of an anonymous callback cannot request this form of dispatch.
The call still has unknown effects and still checks the actual slot at runtime.
For example, a named open callback and an anonymous final callback have distinct Wasm identities even when the displayed parameters and results agree.

A `funcref` table can dispatch a function that receives or returns typed callbacks.
For example, a nullable callback can pass through a table entry without losing its signature.

```dx
(type/alias Step (FnRef i32/T i32/T))
(type/alias Maybe (Nullable Step))
(import/table slots "host" "slots" funcref 2)

(fn run [] i32/T
  (apply (table/call slots 0 [] Step) 41))

(fn echo [(cb Maybe)] Maybe
  (table/call slots 1 [Maybe] Maybe cb))
```

Slot 0 must return a non-null `Step`.
Slot 1 accepts and returns a nullable `Step`.
A mismatched signature traps before entering the target.
A zero-result entry may also take a callback.
The annotation `unit/T` on an erased table selects zero results, while a typed `(FnRef Step unit/T)` table uses the ordinary dX unit result.
Exception references can also pass through `table/call`, with or without `Nullable`.

A `funcref` table accepts `(table/call callbacks slot [bool/T] unit/T active)` for a zero-result entry and `(table/call-values callbacks slot [bool/T i32/T] (pair/T i32/T i64/T) active 17)` for a two-result entry.
A mismatch between `bool/T` and `i32/T` in either signature traps at the indirect call.
dX normalizes each boolean result before binding it or constructing a pair.
A native tail call through a table forwards all results directly, so a Wasm function installed directly into that table must return 0 or 1 for each boolean field.

Use `(table/call-values callbacks slot [i32/T] (pair/T i32/T i64/T) n)` with `std/pair` to call a table entry that returns two native Wasm values.
Additional results use the same right-nested layout as `import/values`.
The standalone compiler binds the native results without allocating a pair when the pattern covers every slot, as in `[first second]` or `[first [_ last]]`.
A pattern such as `[first rest]` on three results keeps the last two as a pair.
Ignoring every slot still executes the call and propagates traps.
dX evaluates the table index before the arguments and reads the entry after them.
An argument that replaces the entry therefore changes which function runs.
A tail call in the corresponding native `export/values` entry forwards all results directly with `return_call_indirect`.
The order and types in the pair annotation must match the Wasm results.

Use `(table/copy dst src dst-offset src-offset count)` to copy entries between tables or within one table.
The three i32 values are unsigned, and overlapping ranges preserve the original source entries.
A range past either table’s end traps before any write.
A zero count permits an offset at the end.

Declare a signature-specific table with `(table callbacks (FnRef i32/T i32/T) 2 :init (ref/func handler))`.
A type alias works in the same position.
`(apply (table/get callbacks slot) x)` calls the selected function using the table’s signature.
An explicit `(table/call callbacks slot [i32/T] i32/T x)` must match that signature, including the distinction between `bool/T` and `i32/T`.
Imports can declare the same element type.

With `F` defined as `(FnRef i32/T i32/T)`, `(table slots (Nullable F) 3)` creates three null slots.
Install a callback with `(table/set slots 0 (ref/func inc))` and clear it with `(table/set slots 0 (ref/null F))`.
Match the result of `table/get` to handle an empty slot.
A direct `table/call` checks the declared signature and traps on a null entry.
Active and typed passive element segments accept function names and `(ref/null F)`.
Copying from a matching non-null table to a nullable one is valid.
A mutable table import must match both signature and nullability.

Active element segments default to the target table’s element type.
To preserve a more specific type, put it between the offset and the list of entries.
Each entry must fit the segment type and that type must fit the table even when the segment is empty.

```dx
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(fn/type Increment (FnRef i32/T i32/T) :wasm/parent Step)

(fn/private inc [(x i32/T)] i32/T :wasm/type Increment
  (+ x 1))

(table steps (Nullable Step) 2)
(elements steps 0 Increment [inc])

(test "an active child segment populates a parent table"
  (= (table/call steps 0 [i32/T] i32/T :wasm/type Step 41) 42))
```

Declare a typed passive segment with `(passive-elements initial (FnRef i32/T i32/T) [handler])` and load it with `table/init`.
Each named function must match.
A typed segment or table can supply entries to a table of the same type, a declared ancestor or a general function reference type.
A general source cannot supply entries to a signature-specific destination, even for a zero-length transfer.
For example, a source of type `funcref` might contain a function with a different signature.
The compiler points to the source table or segment and reports the destination’s required element type alongside the source type.
The same check applies when creating or initializing an array from an element segment.

Use `(table slots non-null-funcref 2 :init (ref/func handler))` for a table whose entries always hold functions.
A local table requires a non-null initializer even at size zero.
An immutable imported `non-null-funcref` global can supply the initializer.
A module can also import or export the table itself.

Reading a non-null table yields `non-null-funcref`.
Set, fill and grow require non-null values.
Use `(ref/require-non-null value)` to check a nullable `funcref` at runtime.
Copying into a non-null table requires a non-null source table.
An active or passive element segment used to initialize a non-null table must supply non-null references.
Copying from a non-null table into a nullable table is allowed.

## Memory and data segments

Declare a Wasm32 linear memory with `(memory heap initial)` or `(memory heap initial maximum)`.
The default page size is 64 KiB, with up to 65,536 pages.
A module can use several memories.
Import package memories and passive data segments under the same source qualifier as other members.
`(memory/size heap)` returns its current size in pages as an i32.
The compiler accepts explicit `i32/T` and `i64/T` address types.

Use `:page-size 1` for one-byte pages or `:page-size 65536` for explicit 64 KiB pages on a declaration or import.
For example, `(memory heap 1 2 :page-size 1)` has one addressable byte before growth and two after growing by one page.
The page-size option and `:shared` can appear in either order.
With one-byte pages the maximum page count is 2³²−1 for Memory32 and 2⁶⁴−1 for Memory64.
For a Memory64 limit above 2⁵³−1, use the exact i64 bit pattern, for example `(i64/literal "-1")` for 2⁶⁴−1.

Use `(export "bytes" (memory heap))` to give a host access to the memory.
An alias such as `(export "view" (memory heap))` exposes the same object.
In JavaScript, `new Uint8Array(instance.exports.bytes.buffer)` reads and writes the bytes used by dX.
Recreate the view after the memory grows.

To accept a host memory, write `(import/memory heap "env" "bytes" 1 3)`.
Supply a JavaScript `WebAssembly.Memory` as `env.bytes` when instantiating.
Its current size must meet the minimum.
If the import specifies a maximum, the supplied memory needs a maximum no larger than that bound.
Re-exporting `heap` returns the same object.
The compiler supports memory imports and re-exports through a namespace alias.

Use `(data heap 16 [0 127 255])` for initial bytes.
A dependency initializes its bytes before the importing namespace writes to the same memory.
The declaration may precede `heap`.
The offset is an unsigned Wasm32 byte address computed from literals and immutable i32 globals.
The compiler accepts byte values and UTF-8 text in active and passive segments, including mixed lists such as `[0 "é" 255]`.
Use binary `+`, `-` or `*` for offsets such as `(+ (* (global/get index) 4) 8)`.
Wasm wraps each operation to 32 bits before checking the final range.
A bare literal offset must be nonnegative.
An arithmetic operand may also be a signed i32 literal.
Overlapping declarations apply in order before the start function.
An out-of-bounds segment traps when the host instantiates the module.

Inside an active or passive data list, use `(:i8 values ...)`, `(:i16 values ...)`, `(:i32 values ...)` or `(:i64 values ...)` to pack integer literals in little-endian order.
Each element may range from the signed minimum through the unsigned maximum for its width.
A bare byte still ranges from 0 through 255.
Runs concatenate with surrounding elements in source order, without alignment padding.
An empty run contributes zero bytes.
For example, `[7 (:i16 4660 -2) 9]` yields `07 34 12 fe ff 09`.
Wasm binaries store the resulting bytes, so declaration recovery renders a byte list.

In an i64 run, quote decimal integers to use the full range −2⁶³ through 2⁶⁴−1.
For example, `(:i64 "9007199254740993" "18446744073709551615")` writes two eight-byte words.
Unquoted whole numbers are accepted from −(2⁵³−1) through 2⁵³−1.
The compiler rejects larger unquoted values because the numeric reader uses binary64.

Use `(:f32 "0.2" "-0")` or `(:f64 0.2 -0)` for IEEE 754 data.
The f32 parser rounds the quoted decimal directly to binary32.
A finite decimal that overflows the destination width is rejected.
Both widths accept `inf`, `-inf`, `nan` and signed NaNs with an explicit nonzero hexadecimal fraction, such as `-nan:0x1`.
Plain `nan` sets the quiet bit.
Explicit fractions retain every bit, including the quiet bit as supplied.

The compiler supports all six scalar runs and their corresponding lane groups.
A lane group always occupies 16 bytes and needs no vector operations in the consuming code.
A SIMD group uses a lane shape as its keyword.
The supported shapes are `:i8x16`, `:i16x8`, `:i32x4`, `:i64x2`, `:f32x4` and `:f64x2`.
Each group takes exactly one vector’s lanes, with the same literal rules as its scalar run.
In `(passive-data seed ["é" (:i32x4 1 2 3 4)])`, the UTF-8 bytes `c3 a9` precede the 16 lane bytes.
A text element contributes no terminator or padding.
Bare bytes can supply arbitrary binary contents.

Use `(passive-data seed [1 2 3])` to keep bytes for later copying.
`(memory/init heap seed destination source count)` copies from the segment into memory.
Use `(data/drop seed)` when the instance no longer needs the bytes.
The segment starts out available in each new instance and has length zero after a drop.
Dropping it again is harmless.
The self-hosted compiler checks every declaration and omits passive segments that no reachable instruction uses.
Dropping a segment through one namespace alias empties it for every alias in that instance.
Other segments with the same bytes and byte-array literals remain available.
A named active segment such as `(data used heap 0 [70])` has already been dropped when the start function runs.
The compiler accepts namespace aliases for memory and segment operands.

`(memory/grow heap delta)` returns the previous page count or −1 if the memory cannot grow.
The delta counts pages as unsigned and matches the declared address width.
For a memory declared with limits 1 and 3, growing by 2 returns 1.
Growing by another page then returns −1, and `memory/size` still reports 3.

Use `(memory/store-byte heap address value)` to write the low eight bits and `(memory/load-byte heap address)` to read them as an unsigned i32.
For example, storing −1 and reading the same byte yields 255.
A store returns unit.
The address is a byte offset, and out-of-bounds accesses trap.
Use `memory/load-byte-signed` for a signed byte.
For little-endian 16-bit fields use `memory/store-i16`, then `memory/load-i16` or `memory/load-u16` to choose the extension to i32.
For an i64 result, use `memory/load-i16-as-i64` or `memory/load-u16-as-i64`.
Use `memory/store-i64-as-i16` to truncate an i64 at the store.
These three forms also accept field widths 8 and 32 in their names.

Use `memory/load-i32` and `memory/store-i32` with the same byte offsets for four-byte little-endian values.
Unaligned addresses are valid.
For a one-page memory, 65,532 is the last valid starting address for either operation.

Use `memory/load-i64` and `memory/store-i64` for eight-byte values.
Both use the declared address width.
For example, `(memory/store-i64 heap 1 (i64/literal "-2"))` writes a negative i64 at an unaligned address.
An i64 load at that address recovers −2.

For floating-point memory use paired operations such as `(memory/store-f32 heap 3 value)` and `(memory/load-f32 heap 3)`.
Use `f64/T` in both names for double precision.
A same-precision load and store preserves the complete bit pattern, including NaN payloads.
Both use the declared address width.

Use `(memory/copy dst/heap src/heap destination source count)` across packages or supply the same memory twice for overlapping ranges.
Fill a range with `(memory/fill heap destination value count)`.
For example, filling with −1 writes 255 to each byte.
Both return unit and validate the complete range before writing.

Use `(byte-array/from-data segment offset length)` to copy a passive data slice into fresh packed storage.
To fill an existing buffer use `(byte-array/init-data segment buffer destination-offset source-offset length)`.
Use the imported module’s alias for a segment declared in another file.

For numeric storage, use `(array/from-data Element segment byte-offset count)` or `(array/init-data segment target destination-index byte-offset count)`.
The source offset counts bytes while the destination index and count measure elements.
For example, `(array/from-data i32/T seed 1 2)` reads bytes 1 through 8 as two little-endian integers.
The standalone compiler accepts i32, i64, f32, f64 and v128 elements and aliases of these types.
An out-of-bounds copy traps before changing any element.
Dropping the segment makes its source length zero for both memory and array operations in that instance.
Existing arrays keep their contents.

Use `(memory/load-i32 heap :offset 8 :align 2 address)` or `(memory/store-i32 heap :offset 8 :align 2 address value)`.
Both immediate options are optional and can appear in either order.
Memory32 accepts an unsigned 32-bit offset.
Memory64 accepts a plain nonnegative integer through 2⁵³−1 or an exact `i64/literal` whose bits supply the unsigned offset.
For example, `:offset (i64/literal "-1")` encodes 2⁶⁴−1.
The compiler checks the decimal spelling before converting the offset.
For example, `:offset 10e-1` means one byte and `:offset 1e-400` is invalid.
Adding a dynamic address to the maximum offset traps if the sum overflows the address width.
For i32 loads and stores the alignment can be 1, 2 or 4 bytes.
The default offset is zero and the default alignment is four bytes.
Wasm checks the effective address including the static offset.

The compiler accepts these options for all scalar Wasm32 loads and stores.
Supply each option at most once between the memory name and the address.
Full-width i64, f32 and f64 loads and stores default to their natural alignment.
Allowed alignments are powers of two up to the number of bytes accessed.
A packed `memory/load-i32-as-i64` accepts alignments up to four bytes, while a full `memory/load-i64` accepts eight.
Ordinary unaligned addresses are valid even with natural alignment specified.

Byte and halfword accesses accept the same static offset and alignment options as `memory/load-i32`.
The maximum alignment is the access width in bytes.
For example, `(memory/load-i16 heap :offset 3 :align 1 p)` sign-extends the two bytes at effective address `p + 3`.
The body reader distinguishes signed and unsigned loads, and declaration recovery preserves each load’s extension and each store’s width.

### Vector memory options

All vector loads and stores accept `:offset` and `:align` after the memory name.
For example, `(memory/load16-lane heap :offset 3 :align 1 p v 7)` reads two bytes at `p + 3` into the last lane of `v`.
The index remains the final argument.
A full `memory/store-v128` accepts alignment 16.
Widening loads read eight bytes.
Splats, zero-extending loads and lane operations use the field width, so a 16-bit load allows alignment 1 or 2.
An alignment hint does not round the effective address.

## Shared memory and memory64

Declare shared memory with `(memory heap 1 2 :shared)` or import it with `(import/memory heap "env" "heap" 1 2 :shared)`.
Both require a maximum page count.
Memory64 accepts the same marker, as in `(memory heap i64/T 1 2 :shared)`.
Each instance importing the same host memory observes the same cells.
`dx run` enables shared memory.
When invoking Wasmtime directly use `-W threads=y,shared-memory=y`.
Add `custom-page-sizes=y` to the same flag when a memory declares an explicit page size.

Atomic memory operations take optional `:offset` and `:align` immediates after the memory name in either order.
Offset rules match scalar accesses.
Omit alignment or give exactly the field width in bytes.
The compiler rejects smaller and larger alignments.
For example, `(memory/atomic-load-u32-as-i64 heap :offset 4 :align 4 p)` reads four bytes and returns i64.
Notify and wait32 require four-byte alignment.
Wait64 requires eight.
The effective address must be naturally aligned at runtime.

Use `(memory/atomic-store-i32 heap address value)` and `(memory/atomic-load-i32 heap address)` for a four-byte cell.
The corresponding `-i64` forms operate on eight bytes.
Addresses use the memory’s declared width.
Atomic accesses require natural alignment.
A four-byte cell starts at a multiple of four and an eight-byte cell at a multiple of eight.
Misaligned and out-of-bounds accesses trap.

Use `(memory/atomic-add-i32 heap address delta)` to add to a four-byte cell and return its previous value.
Addition wraps at the cell width.
`(memory/atomic-compare-exchange-i32 heap address expected replacement)` returns the previous value on every call and stores the replacement only if the previous value equals `expected`.
Both operations have `-i64` forms for eight-byte cells and use the declared memory address type.

Use `memory/atomic-sub-i32`, `memory/atomic-and-i32`, `memory/atomic-or-i32`, `memory/atomic-xor-i32`, or `memory/atomic-exchange-i32` with a memory, address and operand.
Each returns the old cell value.
Subtraction wraps at the cell width.
Bitwise operations update individual bits.
Exchange always stores the operand.
All five have corresponding `-i64` forms.
For example, if a cell contains 6, `(memory/atomic-xor-i32 heap address 3)` returns 6 and leaves 5 in memory.

For packed atomic cells, prefix the ordinary unsigned load or truncating store with `atomic-`.
Use `memory/atomic-load-byte` or `memory/atomic-load-u16` for an i32 result, paired with `memory/atomic-store-byte` or `memory/atomic-store-i16`.
For an i64 result use `memory/atomic-load-u8-as-i64`, `memory/atomic-load-u16-as-i64` or `memory/atomic-load-u32-as-i64`.
Their stores are `memory/atomic-store-i64-as-i8`, `memory/atomic-store-i64-as-i16` and `memory/atomic-store-i64-as-i32`.
Loads zero-extend and stores keep the low bits.
Alignment follows the stored width, so a two-byte cell needs an even address even when it returns i64.

Packed atomic updates use `memory/atomic-OP-uWIDTH-as-iBITS`.
The supported width/result pairs are 8/32, 16/32, 8/64, 16/64 and 32/64.
Use `add`, `sub`, `and`, `or`, `xor`, `exchange` or `compare-exchange` for OP.
Each operation returns the old cell zero-extended to the result width.
All operands use that result type, and the update uses their low cell-width bits.
For example, when a byte contains 17, `(memory/atomic-compare-exchange-u8-as-i32 heap p 273 511)` returns 17 and stores 255.
A failed comparison also returns the old cell value.

Use `(memory/atomic-wait-i32 heap address expected timeout)` or `memory/atomic-wait-i64` on shared memory.
The timeout is an i64 count of nanoseconds.
A negative timeout waits indefinitely.
The i32 result is 0 for a wakeup, 1 for a mismatched value or 2 for a timeout.
Use `(memory/atomic-notify heap address count)` to wake up to an unsigned i32 count of waiters and return the number awakened.
Both waits require natural alignment and notify requires four-byte alignment.
`(atomic/fence)` emits a sequentially consistent fence and returns unit.

Declare a 64-bit linear memory with `(memory heap i64/T 1 3)`, or import one with `(import/memory heap "env" "bytes" i64/T 1 3)`.
With the default page size, counts use 64 KiB units and may range up to 2⁴⁸ for Memory64.
An omitted address type defaults to i32.
The memory determines the type of byte addresses, page counts returned by `memory/size` and `memory/grow` and the growth delta.
For an active segment use an i64 offset such as `(data heap (i64/literal "7") [42])`.

For `memory/fill`, the destination and length use the memory’s address type and the byte value is i32.
For `memory/init`, the destination uses that address type while the passive segment offset and length are i32.
For `memory/copy`, each address matches its own memory.
The length is i64 when both memories use i64 and i32 otherwise.

## Exception tags

Use a typed callback in an exception payload with `(tag retry [(FnRef i32/T i32/T)])`.
After `(throw retry (ref/func step))`, a matching arm such as `(catch retry [resume] (resume 41))` can invoke the callback directly.
The effect checker follows the reference through `catch` and `catch/ref` when the protected expression is a direct throw and the operands are simple values such as literals, local variables and function references.
The checker also follows immutable fields and enum payloads constructed from these values, including optional fields.
An operand can read a callback through nested fields, as in `(throw retry (get (get request job) work))`.
The receiver must also be safe to evaluate before the throw.
The checker can follow arithmetic and comparisons such as `(if (= n 0) (throw retry a) (throw retry b))`.
It checks every operand for calls that might throw the same tag with a different callback.
A Wasm trap such as integer division by zero bypasses the handler.
For an immutable array, `(throw retry (array/get jobs 1))` can retain the callback at index 1.
An unknown index combines all possible callbacks in a known immutable array.
The checker also examines the index and every array initializer for earlier throws.
When an `if` or `match` chooses between throws, the checker combines possible callbacks at each position for each local tag separately.
A local tag stays distinct even when another module declares the same name.
Two imported tags can share one runtime tag, so the checker trusts an imported callback only when all possible imported throws use the handler’s declaration.
A matching arm can pass a callback bound by its pattern.
A branch that completes with a simple value can also supply the result of the `try`.
A call in a predicate, match input, guard, completing branch or operand can throw first and supply different callbacks to the handler.
This includes calls in fields and payloads the handler ignores.
The checker leaves the target unresolved in that case.

When a `try` expression returns a callback, a record, an enum or an immutable callback array, the checker combines possible targets from the protected expression and its handlers.
A `throw` or `rethrow` contributes no normal result.
Both modules must share the same tag instance to catch throws across an import.
A callback stored in an enum payload can also be called from a pattern guard and its selected body.
Exception payloads also accept v128 vectors and nullable or non-null untyped function references.

Use `(tag problem [i32/T i64/T])`, `(throw problem code detail)` and `(export "problem" (tag problem))` for native Wasm exceptions.
Use `(import/tag problem "provider" "event" [i32/T i64/T])` for a tag supplied by the Wasm host.
Re-exporting or throwing the imported tag preserves its identity.
A new tag with the same payload types will not catch that exception.
The compiler rejects `bool/T`, `unit/T` and dX closure types as exception payloads.
Tags use module aliases in other files.
Catch a native tag with `(try body (catch problem [code detail] handler))`.
Bindings follow the tag signature and exist only in the handler.
For tagged recovery with rethrow, use `(catch/ref problem [code detail caught] handler)`.
The exception binding follows all payload bindings.
List additional catch arms in priority order.
Use a final `(catch/all handler)` as the fallback for unmatched exceptions.
Use `(catch/all [caught] handler)` when the handler needs the original reference of type `exception`.
Calling `(rethrow caught)` preserves its identity.
If the operand returns from the function, execution exits before the rethrow and the surrounding handlers do not run.
The self-hosted compiler accepts [null-only exception references](types.md#null-only-exception-references) as operands of `rethrow`.
Evaluating `(rethrow (ref/null noexn/T))` traps before a handler can catch an exception.
Wasm traps still propagate.
The first matching tag wins, even if different imports share a tag.
A throw from a handler propagates outward past its siblings.
Use `raise` for a function returning the standard result type.

### Named tag signatures

A tag can use the signature of a [declared function type](types.md#named-native-callbacks).
Write `:wasm/type` followed by its name in place of the payload and reply annotations.
The function parameters become the payload and its results become the replies.
An exception tag requires an empty result list.

```dx
(fn/type Read (FnRef i32/T []))
(fn/type Write (FnRef i32/T []))
(wasm/rec [Read Write])
(tag changed :wasm/type Write)

(test "a named exception tag passes the value to its handler"
  (= (try (throw changed 42) (catch changed [n] n)) 42))
```

A client with the same group can use `(import/tag changed "provider" "event" :wasm/type Write)`.
The provider must export the tag with `(export "event" (tag changed))`.
Using `Read` instead selects the wrong group position even though the payloads match.
Two local tags declared with `Write` still have distinct identities.

A [suspension](#suspending-at-a-tag) can return multiple native replies from a named signature.
For example, `(fn/type Request (FnRef i32/T [i32/T i64/T]))` and `(tag ask :wasm/type Request)` declare a request with one payload and two replies.

### Handler patterns

In the self-hosted compiler, use a record or pair pattern for a payload in `catch`, `catch/ref` or `:on`.
Each pattern occupies one position in the tag signature.
A binding count error points to the bracketed list and includes the final exception in `catch/ref` or the suspended continuation in `:on`.
For a tag with two payload values, `catch` takes two bindings while `catch/ref` and `:on` take three.
Omit the entire list in `catch/all` to discard the exception.
The pattern must match every value of that type.
Use `:as` to keep the original value alongside the fields read on entry.

```dx
(struct Request [(code i32/T)])
(tag retry [Request])

(fn recover [(request Request)] i32/T
  (try (throw retry request)
    (catch/ref retry [{:code} caught]
      (if (< code 0) (rethrow caught) code))))
```

The last binding in `catch/ref` receives the original exception and must be a name or `_`.
All names in a handler must be distinct, including nested fields and the trailing reference.
The names are local to that handler.

The checker also follows callbacks in immutable fields of a record passed to a direct `throw`.
The record can be a local variable or a constructor whose fields contain simple values or other such records.
A call in any initializer can throw first, including an initializer for a field the handler ignores.
A mutable callback field can change before the handler reads it.

```dx
; Pairs a callback with the decision to run it.
(struct Step [(apply-step (-> i32/T i32/T)) (enabled bool/T)])

; Carries a step to the nearest retry handler.
(tag retry [Step])

(fn/private advance [(offset i32/T)] i32/T :effects []
  (try
    (throw retry (new Step (lambda [(n i32/T)] i32/T (+ n offset)) true))
    (catch/ref retry [{:apply-step :enabled} _]
      (if enabled (apply-step 41) 0))))

(test "a caught record preserves a closure and its captured offset"
  (= (advance 1) 42))
```

### Rethrowing exceptions

```dx
(tag retry [i32/T])
(tag stop [])

(test "rethrow skips sibling handlers"
  (=
    (try
      (try (throw retry 42)
        (catch stop [] 0)
        (catch/ref retry [_ caught] (rethrow caught))
        (catch/all 1))
      (catch retry [n] n))
    42))
```

`rethrow` accepts both `exception` and `(Nullable exception)`.
A null operand traps.
A non-null operand raises the captured exception with its original identity.
