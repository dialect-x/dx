# Continuations

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

In a decoded function body, `(ContNew type)` names the continuation type and `(ContBind source target)` carries both continuation type indices.
`(Suspend tag)` carries a tag index.
`(Switch type tag)` carries one of each.
Resume instructions appear as `(Resume type handlers)`, `(ResumeThrow type tag handlers)` and `(ResumeThrowRef type handlers)`.
Each handler is either `(OnLabel tag depth)` or `(OnSwitch tag)`.
The reader preserves handler order and reports `InvalidResumeHandler` at an unknown handler kind byte.

Declaration recovery supports `cont.new`, `cont.bind` and `resume` with or without handlers.
It emits [one-shot continuation operations](../wasm-interop/continuations.md).
A continuation root can name an earlier function in a singleton group or [share a recursion group with its callback](recursive-callbacks.md).
An open, derived or self-recursive function retains its [declared callback type](groups.md).
The reader uses `cont/T` for a final standalone root with an anonymous callback.
Otherwise it [declares a name](../types/native.md#named-continuations) such as `(cont/type Job Step)` or `(cont/type Job (FnRef i32/T i32/T) :wasm/open)`.
Two standalone roots share a name when they have the same finality and equivalent callbacks, even if their type indices differ.
A name used only inside the recovered module gets a private declaration.
Construction selects a named target explicitly with `(as Job (cont/new worker))`.
A worker can have a declared subtype of the callback.
This relationship alone does not make a continuation over the child a subtype of the one over the parent.

```dx
(fn/type/private Step (FnRef (FnRef i32/T) i32/T) :wasm/open)
(fn/type/private Ignore (FnRef non-null-funcref i32/T) :wasm/parent Step)
(cont/type/private Job Step)

(fn/private argument [] i32/T 7)
(fn/private ignore [(f non-null-funcref)] i32/T :wasm/type Ignore 42)

; Resumes the declared child through its parent’s continuation.
(fn answer [] i32/T
  (let worker (as (Nullable Step) (ref/func ignore))
    (cont/resume (as Job (cont/new worker)) (ref/func argument))))
```

A standalone continuation can extend an earlier open continuation with [`:wasm/parent`](../types/native.md#named-continuations).
Its callback must be equivalent to the parent’s callback or have a declared chain to it.
Recovery preserves each parent and widens a child explicitly when the consumer expects an ancestor.
For example, the inner ascription constructs a `Task` and the outer one passes it to `run` as a `Job`.

```dx
(fn/type/private Work (FnRef i32/T) :wasm/open)
(fn/type/private Answer (FnRef i32/T) :wasm/parent Work)
(cont/type/private Job Work :wasm/open)
(cont/type/private Task Answer :wasm/parent Job)

(fn/private work [] i32/T :wasm/type Answer 42)
(fn/private run [(job Job)] i32/T (cont/resume job))

; Resumes a final child through the open parent.
(fn answer [] i32/T
  (run (as Job (as Task (cont/new (ref/func work))))))
```

A single callback result uses its bare type.
For multiple results, recovery writes an ordered list such as `[i32/T i64/T]`, selects named targets with `ref/values` and binds all fields from one resume.
For zero results, recovery writes `[]` in the result slot, uses `ref/values` for a named function and retains the resume for its effects without pushing a value.
Binding consumes a prefix of the parameters.
The reader writes `(cont/bind k arg ...)` when the target retains the remaining parameters and results.
If the target narrows a remaining input or widens a result, the reader writes the [destination signature](../wasm-interop/continuations.md#continuation-argument-inference) explicitly.
For example, `(as (cont/T non-null-funcref) (cont/bind k 42))` erases the signature of a returned callback.
The reader rejects changes in the opposite direction and mismatched result counts.
An empty prefix still consumes the source continuation.
The reader selects the destination explicitly when binding changes the continuation’s identity, even if all parameters and results stay the same.

Wasm pushes arguments before the continuation.
dX evaluates the continuation first.
Bind computations in instruction order before emitting the dX call, including a potentially trapping `cont.new` whose result is dropped.
A typed null callback traps at construction.
For a dynamic null-only function reference, the reader recovers the signature from the continuation type.
For example, a parameter `f` of type `(Nullable nofunc/T)` can become `(cont/new (as (Nullable (FnRef [])) f))`.
The operand still runs once before the trap, so an out-of-bounds table access fails first.
An erased function reference requires an explicit cast in the original module.
A typed null continuation traps on binding or resumption.
The self-hosted reader preserves [`nullcontref`](../types/nullable.md#null-only-continuation-references) as `(Nullable nocont/T)` in signatures, tables and globals.
When a continuation instruction consumes a null-only table read, recovery preserves the read and supplies the signature from the instruction.
The reader preserves [erased continuation references](../types/nullable.md#erased-continuation-references) in signatures, globals and tables.
An immutable typed continuation global may initialize an erased global or an erased table with compatible nullability.
The import keeps its original signature.
A [typed continuation table](../wasm-interop/continuations.md#typed-continuation-tables) retains the parameter list and native result count of its entries.
The reader checks compatible signatures and nullability on writes, copies and element transfers.
A child-typed null can initialize a nullable parent global, a table default or an entry in a segment declared at the parent type.
The recovered initializer uses the declared storage type.
A read of an immutable child global can initialize a parent global or a parent entry.
The reader emits an explicit `as` at the read when the two continuation names differ.
An active `elements` segment keeps its narrower type when it initializes a parent table.
The reader checks the source against the segment and the segment against the table independently.
A read-only record or array field can narrow its continuation type to a declared child.
A mutable field must keep its original type.
The [continuation suite](../../../../../tests/wasm/continuation-link-recovery/run.sh) links original and recovered providers and consumers in both directions.

Recover [`switch`](../wasm-interop/suspension.md#switching-between-continuations) as `cont/switch`.
The peer’s final parameter is the outgoing continuation, supplied by Wasm.
Pop only the preceding arguments after consuming the peer.
The payload-free tag, peer and outgoing continuation must agree on the entire final result list, including the empty list.
The outgoing continuation’s parameters supply the replies when the peer resumes it.
Bind multiple replies in declaration order as a nested pair pattern.
A zero-reply switch still executes.
Resolve the outgoing continuation through earlier types or through its named callback in the same group.

Recover [exceptional resumption](../wasm-interop/suspension.md#raising-an-exception-at-the-suspension-point) as `cont/resume-throw` or `cont/resume-throw-ref`.
The exception replaces the normal reply arguments.
For `resume_throw`, resolve an exception tag with no reply and check its entire payload in order.
For `resume_throw_ref`, consume one exception reference, preserving the null trap.
The [exception fixture](../../../../../tests/wasm/continuation-bind-recovery/inject.wat) catches either form inside a suspended computation and suspends again before the handler resumes it.
Both forms use the continuation’s final result type and preserve the ordered handlers for later suspensions.
An uncaught exception propagates to the caller.

A label handler becomes an `:on` clause that transfers the tag payload followed by the captured continuation to the specified label.
By default the continuation takes each reply in declaration order and returns the resumed result.
When the label narrows a reply type or widens a result type, the reader writes a [typed continuation binder](../wasm-interop/suspension.md#typing-a-captured-continuation) such as `(caught (cont/T (FnRef []) []))`.
Only the fresh capture can change signature this way.
The reader checks the other payload values separately and wraps the capture in `(ref/nullable caught)` for a nullable destination.
A bad depth reports `UnknownLabel`.
An incompatible label signature reports `BranchTypeMismatch`.
Handler order matters when a tag appears more than once.
A switch handler becomes `(:on tag :switch)` when the payload is empty and the tag reply matches the resumed result.

A payload-free handler transfers the continuation directly.
With payloads the reader constructs nested pairs and destructures the block result immediately.
An i32 and i64 payload followed by a continuation, for example, binds as `[first [second rest]]`.
The [handler tests](../../../../../tests/wasm/continuation-link-recovery/workers.sh) check the native three-result block, inspect its handler for pair allocations and run the recovered handler against the original worker.

A reachable `suspend` becomes [`cont/suspend`](../wasm-interop/suspension.md).
Declaration recovery resolves local and imported tags, checks the payload operands in declaration order and places the replies on the stack in declaration order.
The payload and replies may themselves contain typed continuations.
A tag such as `(tag spawn [(cont/T [])] (Nullable (cont/T [])))` sends a non-null job to the handler and accepts a nullable job on resumption.
A tag can use a standalone function signature or the selected member of a [function group](groups.md).
A tag may refer to a continuation in a singleton group or in a [recursive pair](recursive-callbacks.md).
Multiple replies use one nested pair binding so the suspension executes once.
Execute the suspension even when the tag has no reply or the next instruction drops it.
A missing tag or unsupported signature reports `UnsupportedSuspend` with the tag index.
Missing or mistyped payloads report the instruction position.

The [suspension fixture](../../../../../tests/wasm/continuation-link-recovery/workers.sh) links each worker with a separately assembled handler.
One handler combines an i32 and an i64 into an i64 reply.
The other resumes without a reply.
Calling the worker directly checks that an unhandled tag traps.

Direct function parameters and results can carry a continuation.
Recovery uses the continuation’s signature to write `(cont/T ...)` and preserves the reference’s nullability at each call.
This includes function imports and exports.
The round-trip tests link the original and rebuilt providers against both clients in Wasmtime.
Passing a continuation through a helper preserves its one-shot state.
A callback can itself take and return a continuation.
For example, a callback that passes through a nullable continuation has type `(FnRef (Nullable (cont/T i32/T i32/T)) (Nullable (cont/T i32/T i32/T)))`.
Resuming either alias consumes the same continuation.

Typed continuation locals, block results and typed `select` preserve the original continuation, including its consumed state.
Assigning a non-null continuation to a nullable slot widens the reference.
Nullable locals start at `(ref/null (cont/T ...))`.
A typed null must match the continuation signature.
The bottom heap type `nocont` also fits.
Reads of uninitialized non-null locals report `UninitializedLocal`.

Global declarations preserve continuation type, nullability and mutability.
A continuation held in a global or table can take a record or return a mutable array declared in an earlier singleton group.
For example, selecting a global of type `(Nullable (cont/T Point i32/T))` retains the declaration of `Point` even when no function is selected.
The [linking tests](../../../../../tests/wasm/continuation-link-recovery/run.sh) exchange a mutable global between original and rebuilt modules and resume its continuation with a record.
A local initializer may read an earlier immutable global of a compatible type or supply a matching typed null for a nullable global.
A selected export pulls in its initializer dependencies.
A read of a mutable global captures the reference before any later store.
Overwriting the global leaves the saved reference usable.
Resuming a copy consumes the same continuation still held by any other alias.

A continuation assigned once and consumed inside the same block needs no mutable cell.
A continuation read after the arm that assigned it still uses a cell.
The [execution tests](../../../../../tests/wasm/continuation-bind-recovery/globals.sh) resume both forms in Wasmtime and check that the rebuilt functions need no GC array.

Run `tests/run-wasm.sh continuation-bind-recovery` for [selected and whole-module round trips](../../../../../tests/wasm/continuation-bind-recovery/operands.sh).
Add `continuation-link-recovery` for [linked providers and consumers](../../../../../tests/wasm/continuation-link-recovery/run.sh).
The fixture validates the original and rebuilt binaries with wasm-tools and compares results and traps in Wasmtime with stack switching enabled.
Use `wasm-bodies` for instruction decoding.
