# dX syntax, expressions and namespaces

Use the [live spec](../../../../spec.md) for the current milestone.
dX source uses S-expressions and the `.dx` extension.
Check a file with `./dx check FILE` or run a command with `./dx run FILE`.
See [local libraries](#local-libraries) for resolving imports across projects.

Indent dX source with two spaces per level.
Put each continued child form one level deeper than its parent’s line.
Run `node tools/indent-dx.mjs` to format dX files or add `--check` to check them.

## Documentation comments

Preview a reference page with `./dx run pkg/manual.dx std/comment < std/comment.dx > comment.html`.
The [generator](../../../../pkg/README.md#generating-an-api-page) displays public signatures and escapes text and code.

Start a module overview with exactly `; @module` on the first line.
Follow it with a summary of the module's purpose and any shared conventions or examples.
Derive the namespace and declarations from source so moving the file requires no heading edits.
Use a bare semicolon between paragraphs and an empty source line to end the overview.
In existing modules without an overview, an ordinary first comment still documents the following form.

```lisp
; @module
; Formats measurements for display.
;
; Rounds only after converting units.

(import std/text)
```

Run `./dx test std/comment.dx` to exercise a header's fenced `@example` in its own module.
Use `tools/check-docs.sh` to check summaries and tag usage.
Append one or more relative module paths for a focused check or `--list` for the repository inventory.

A block of single-semicolon comments immediately before a form documents that form.
A blank source line breaks the association.
Use a line containing just `;` to separate Markdown paragraphs within a block.
A comment after the closing delimiter on the same line is a tail comment on that form.
A tail comment can stand alone for a short declaration.

```dx
(import std/array)
(import std/option)

; Looks up an item by index.
;
; Negative indices count as out of bounds.
; @param index Zero-based position in `items`.
; @returns `None` when the position is outside the array.
(fn (lookup T) [(items (array/T T)) (index i32/T)] (option/T T)
  (array/maybe-get items index))

(struct Point [(x i32/T) (y i32/T)]) ; A point in pixel coordinates.

(test "lookup treats a negative index as out of bounds"
  (= (option/value-or (lookup (array/literal _ 42) -1) 0) 0))
```

Start with what the declaration does.
Use Markdown for identifiers, links and examples.
Borrow the `@param` and `@returns` tags from JSDoc when callers need more detail.
Write each tag on its own line after the summary.
Use the exact name from the function signature after `@param`.
Describe destructured inputs in prose because their individual bindings are local to the function.
Document each parameter at most once and use one `@returns` description for all outcomes.
Keep types in the signature and describe units, bounds, ownership or failure behavior in the comment.
Inside a fenced Markdown example, lines beginning with `@param` or `@returns` belong to the example.
Keep side effects in prose.
The [documentation checker](../../../../pkg/check-docs.dx) checks top-level declarations in maintained modules.
The reader ignores comments during compilation.
Use [`@example`](commands.md#testing-source-examples) for a fenced example that should run during testing.

## Reader

[The reader](../../../../std/reader.dx) returns all top-level forms in source order.
The seven form kinds are null (`null`), boolean (`true`, `false`), number (`-2.5`, `1e3`), string (`"Ada"`), keyword (`:name`), symbol (`+`, `http/get`) and list (`(f a b)`).

- Parentheses group forms.
  Whitespace and commas separate them.
  A semicolon outside a string starts a comment through the end of the line.
- Strings and numbers use JSON syntax.
  The reader keeps both the written digits and the IEEE 754 double value.
  Integer positions accept `1.0` and `10e-1` because both denote exactly one.
  They reject `1e-400` and `1.00000000000000001` even though rounding to binary64 gives zero and one respectively.
  It reads a token such as `1x` as a symbol.
  A leading colon with a nonempty remainder creates a keyword.
  A bare colon is a read error.
- Slashes are ordinary symbol characters.
  The keyword `:name`, the symbol `name` and the string `"name"` produce distinct forms.
- Brackets and braces expand during reading.
  `[a b]` becomes `(list a b)` and `{:a 1}` becomes `(map :a 1)`.
  Directly after `new`, its record type or the base expression of `with`, braces introduce named fields, so `(new Box {value 9})` constructs by name and `(new Box (map f xs))` evaluates an ordinary positional argument.
  In a field label position, [shorthand](types.md#field-shorthand) expands `:value` into `value value` and keeps the written token as the source location for both symbols.
- Syntax errors carry zero-based offsets in UTF-16 code units.
  An unexpected closing delimiter points to the closer.
  An unclosed group points to its opener.

The reader recognizes JSON numbers.
Tokens such as `01`, `1e+` and `0x10` are symbols.
Each output line is a JSON event.
A list starts with `["list"]` and finishes with `["end"]`.
Number events carry the hexadecimal binary64 bit pattern so signed zero and overflow compare exactly.

## Functions and expressions

Use `dx build --module FILE.dx` to compile a WasmGC library.
A single expression is shorthand for an exported zero-argument `main` returning i32.
Alternatively, supply a module of `fn`, `struct` and `enum` declarations:

```lisp
(fn abs [(x i32/T)] i32/T (if (< x 0) (- 0 x) x))
```

A top-level `(module/name "daily counts")` gives the Wasm binary a debug name.
Each source file can supply one nonempty string.
Linking uses the entry file’s name.
Imports still resolve by path.

An entry file can declare `(module/exports explicit)` once to choose the Wasm library interface.
For example, `(fn answer [] i32/T 42) (export "answer" answer)` exposes one function in that mode.
Public source-module functions remain available to dX callers.
Only the entry file supplies host function labels.
It can export a private helper or name a public function through an import alias.
The compiler checks each dependency’s explicit exports in its own namespace.
A dependency’s function label neither reserves the same name in the entry file nor keeps an unused function alive.
Linked memories can still expose labels required by the host.
The entry file selects the policy for the build.
Command builds export a WASI `_start` that calls a local public `(fn main [] unit/T ...)` after module initialization.
Use a separate function for `start` in a command so the host does not run `main` twice.
A plain module can use `(start main)`.

Defining a function never runs its body.
A [global initializer](wasm-interop.md#module-globals) must be a constant expression even if the global is unused.
To run code once per instance, declare a [startup function](wasm-interop.md#module-startup) with `start`.
For example, a module that registers handlers should expose a registration function for the caller to invoke from startup or `main`.

Commands use explicit Wasm exports automatically.
The compiler checks every declaration before tree shaking.
Command builds then follow calls and closures from `main`, startup and explicit exports, keeping targets referenced by live initializers and function references.
The compiler omits unreachable bodies, closure environments, literal initialization and unused heap types.
A reachable type keeps its dependencies, including its complete recursion group and nominal identity.
Unused function imports and their boolean adapters are removed.
Commands also remove unused [local globals](wasm-interop.md#module-globals).
Non-function host imports remain in the binary.
Library compilation retains its existing policy.
See the [command size benchmark](../../../../bench/README.md#command-size).

A lambda’s result type comes from its annotation or its calling context.
If its body yields the wrong type, the diagnostic gives the expected and actual types and points to the body expression in its defining file.
For an explicit `return`, it points to the returned operand.
Named functions use the same locations, including private functions and generic functions in imported files.

A function declaration has a name, a bracketed list of `(parameter type)` pairs, a result type and one body expression.
By default, a library exports each public monomorphic function declared in the entry file under its local name.
Use `(fn/private twice [(x i32/T)] i32/T (+ x x))` for a file-local helper.
The same form accepts a generic header and trait bounds.
Ordinary function names use ASCII letters, digits, underscores, hyphens and slashes.
Modules also support the symbolic names described below.
Entry functions, private helpers and named Wasm bindings cannot reuse module declaration names such as `start` and `data`.
The same restriction covers special forms such as `if`, `get` and `try/result` and instructions such as `i32/count-ones`.
`start` and `data` remain available as fields and parameters.
Avoid special form names for local callbacks too.
For example, `(select x y flag)` performs eager selection even if a local value is named `select`.
A public function in a file imported as a namespace or in an inline namespace takes a local name without slashes.
Its qualified name must be available.
For example, `(namespace math (fn get [] i32/T 42))` makes `(math/get)` available to the caller.
Parameters are scoped to their own function.
Function names within a module and bound names within one signature must each be unique.
Discards may repeat.
All signatures are visible before checking any body, permitting forward calls and recursion.

An imported source module can declare `+`, `-`, `*`, `=` and `!=` as function names.
Write `(fn + [(a T) (b T)] T ...)` in the module and call it as `(math/+ x y)` after `(import pkg/math)`.
Inside the defining module, `(+ x y)` selects that declaration, including inside other arithmetic expressions.
Use `i32/+`, `i32/-` and `i32/*` for the primitive operations there.
Ordinary import aliases, private visibility, generic arguments and function references apply to these names.
Constant initializers require constant operations.

### Host-access bounds

Run [`dx effects FILE NAME`](commands.md#querying-host-access) on an unannotated function to see reachable imports and calls that still need a concrete target.

In the self-hosted compiler, put `:effects []` between the result type and the body of a named `fn` or `fn/private` to require host-independent execution.
To allow specific host calls, list the names of their `import/fn` or `import/values` declarations.
An empty list disallows all host calls.
An unannotated function can call the host and is checked transitively when a bounded caller uses it.

```dx
(import std/cli)
(import std/text)

(fn edit [(input text/T)] text/T :effects []
  (text/replace input "a" "b"))

(fn main [] unit/T
  (cli/print (edit "abc")))
```

Here `main` can print the result while `edit` must stay independent of the host.
Moving a file read into a helper called by `edit` fails both `dx check` and `dx build`.
The diagnostic points to `:effects` and shows a path such as `edit -> helper -> cli/read-file-text -> cli/read-file-text-at -> cli/open-file -> cli/path-open -> wasi_snapshot_preview1.path_open`.

For example, this command allows the monotonic clock import reached through `timer/now`.

```dx
(import std/clock :as timer)

(fn main [] unit/T :effects [timer/read-nanoseconds]
  (do (timer/now) ()))
```

Save it as `timer.dx` and run `./dx run --allow-clock timer.dx`.
The launcher still requires the runtime grant.
The bound names the imported operation, so listing the ordinary helper `timer/now` is an error.
Qualify names through the same namespace aliases used in the body.
Two declarations with the same external module and field are distinct.
Each declaration can appear only once in a bound.
Unused entries do not keep imports alive in a command.

The checker follows resolved calls across namespaces, immutable aliases and recursive groups.
A caller must allow the imports its callees actually reach, even when a callee declares a wider bound.
When a helper calls a callback parameter, passing a known function lets the checker follow that function through the helper.
An `if` expression can choose between callbacks at runtime.
Here `array/map` can call either `clean` or `keep` because the checker can verify both functions.

```dx
(import std/array)
(import std/text)

(fn clean [(s text/T)] text/T
  (text/replace s "a" "b"))

(fn keep [(s text/T)] text/T s)

(fn edit [(items (array/T text/T)) (flag bool/T)] (array/T text/T) :effects []
  (let transform (if flag clean keep)
    (array/map items transform)))
```

Replacing either branch with a file-reading callback fails the check because `flag` can take either value.
When the condition has a known final boolean, only the selected callback contributes its invocation effects.
For example, `(let f (if true local read) (f))` requires only the effects of `local`.
The same rule applies when passing the selected callback to a parameter with an effect bound.
Passing `read` directly to a host-independent parameter still fails, even if its body ignores the argument.

For direct calls inside an `if`, the effect checker can exclude an arm when the condition has a known final boolean.
For example, `(if (do (tick) false) (read) 3)` needs permission for `tick` alone.
Both arms still have to satisfy their types and callback contracts.
In `(select (read) 3 false)` both values run, so `read` requires permission.

A `match` expression can also select a callback.
The checker follows each arm’s result through local bindings and the last expression in a `do` sequence.
It checks the input, guards and earlier expressions for host calls even if the selected callback is never invoked.

Use `(select left right flag)` when both expressions should run before testing the flag.
For example, `(apply (select (make-left) (make-right) flag))` calls both constructors in order and then invokes one callback.
Discarding the selection still calls both constructors.
For `(apply (select local read true))`, evaluation obtains both function values and invokes only `local`.
Use `(apply (if flag (make-left) (make-right)))` to run only the selected constructor.
Both forms check the possible host access of either callback when invoked.

Each call is checked with its own callback arguments, including calls that forward them through another helper or reorder them by label.
A helper can accept a function without invoking it.

Put `:effects []` inside a required callback parameter’s arrow when the helper must only accept callbacks that can run without host access.
The outer `:effects []` checks the helper’s own body.

```dx
(fn/private (twice A) [(f (-> A A :effects [])) (x A)] A :effects []
  (f (f x)))

(fn add-offset [(offset i32/T)] i32/T :effects []
  (twice (lambda [n] (+ n offset)) 40))
```

Here `add-offset` returns 42 when the offset is 1.
The lambda captures an integer and needs no host permission.
A function that reads a clock would fail at the call to `twice`, even if its caller could read the clock.
The checker also rejects an unrestricted callback parameter whose target is unknown.
An argument expression can read a value from the host before constructing a callback if the caller has that permission.

To let a callback use specific imports, list them on its arrow.

```dx
(import/fn read "env" "read" [] i32/T)

(fn/private invoke [(f (-> i32/T :effects [read]))] i32/T :effects [read]
  (f))

(fn from-host [] i32/T :effects [read]
  (invoke read))

(fn local [] i32/T :effects []
  (invoke (lambda [] 42)))
```

The inner `[read]` limits what `f` can call.
The outer `[read]` accounts for invoking `f` in `invoke`.
The concrete call in `local` needs no host access.
A callback using another import fails even when the caller can use that import or the helper ignores the callback.
Import the same declaration to share a permission across files.
Declaring the same host module and field again creates a separate permission.

Use `FnRef` for a typed native callback and `ref/func` to supply a named function.

```dx
(import/fn read "env" "read" [] i32/T)

(fn/private invoke [(f (FnRef i32/T :effects [read]))] i32/T :effects [read]
  (apply f))

(fn local [] i32/T 42)

(fn run [(flag bool/T)] i32/T :effects [read]
  (invoke (if flag (ref/func local) (ref/func read))))
```

Both choices have the expected signature and fit the permission list.
Changing the callback bound to `:effects []` rejects the `read` choice.
For multiple native results, write the result slots before the bound as in `(FnRef [i32/T i32/T] :effects [fetch])` and pass `(ref/values fetch)`.
Keep the precise reference type until the checked call.
A runtime cast can recover a signature but cannot establish a host permission.

For a [nullable callback](#passing-a-nullable-callback), write the bound on the closure or native reference inside `Nullable`.
The alias can name the callback or the whole nullable type.

```dx
(type/alias Pure (-> i32/T :effects []))

(fn/private run [(f (Nullable Pure))] i32/T :effects []
  (match f
    ((non-null task) (task))
    (null 0)))

(fn/private answer [] i32/T 42)

(test "a nullable callback with a fixed bound accepts a local function or null"
  (and (= (run (ref/nullable answer)) 42)
    (= (run (ref/null (-> i32/T))) 0)))
```

Use `ref/nullable` to wrap a closure.
A matching native reference can also pass directly to a nullable `FnRef` parameter.
A null value contributes no callback effects.
An argument expression that constructs the value still needs its own permissions.

For a callback that can be absent, put the bound on the callback inside the standard option.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(fn/private use [(callback (option/T (-> i32/T :effects [read])) :optional)] i32/T :effects [read]
  (match callback
    ((Some f) (f))
    ((None) 0)))

(fn skip [] i32/T :effects [] (use))
(fn run [] i32/T :effects [read] (use :callback read))
```

Here `(apply use (variant option/T Some read))` matches the labeled call.
With `:default (variant _ None)` in place of `:optional`, you can still write `(use)`.
Supply a full option when giving an argument, as in `(use :callback (variant option/T Some read))`.
With neither modifier, the full option is required.
An omitted callback or a known `None` cannot invoke a host function.
Constructing the option can still perform host calls.
The checker verifies every possible payload even when the helper ignores its argument.

You can put the callback inside several standard options.
Each layer can represent a separate decision.
For example, omitting a hook can inherit a default while supplying `None` disables it.
A direct call with `:optional` supplies the outermost wrapper, so the caller passes the inner option.
An `apply` call takes the full nested value.

```dx
(import std/option :as o)

(type/alias Hook (o/T (o/T (-> i32/T :effects []))))

(fn/private choose [(hook Hook :optional)] i32/T :effects []
  (match hook
    ((None) 10)
    ((Some (None)) 0)
    ((Some (Some f)) (f))))

(test "a nested option distinguishes inherited, disabled and supplied hooks"
  (and (= (choose) 10)
    (= (choose :hook (variant _ None)) 0)
    (= (choose :hook (variant _ Some (lambda [] 42))) 42)))
```

A required `result/T` parameter can carry a bounded closure or native reference in either `Ok` or `Err`.
The other case can carry [data](#values-in-callback-rows) or another callback with a fixed bound or a named row.
The caller checks every possible callback even if the helper ignores the parameter.
Constructing the data case needs no callback proof, though its own host calls still count.

```dx
(import std/result :as r)

(type/alias (Task A) (r/T (-> A :effects []) i32/T))

(fn/private resolve [(task (Task i32/T))] i32/T :effects []
  (match task
    ((Ok run) (run))
    ((Err code) code)))

(test "a result carries a host-independent task or an error code"
  (and (= (resolve (variant _ Ok (lambda [] 42))) 42)
    (= (resolve (variant _ Err 5)) 5)))
```

You can wrap a result with fixed callback bounds in one or more standard options.
The same type can describe an argument, return value, record field or enum payload.
Each `Some` exposes one layer and only the selected result case supplies the callback.
The caller still checks every possible value before passing or storing it.

```dx
(import std/option :as o)
(import std/result :as r)

(type/alias Task (r/T (-> i32/T :effects []) (FnRef i32/T :effects [])))

(fn/private backup [] i32/T 7)

(fn/private choose [(task (o/T Task) :optional)] i32/T :effects []
  (match task
    ((None) 0)
    ((Some (Ok run)) (run))
    ((Some (Err recover)) (apply recover))))

(test "an optional result supplies the selected callback or no work"
  (and (= (choose) 0)
    (= (choose :task (variant _ Ok (lambda [] 42))) 42)
    (= (choose :task (variant _ Err (ref/func backup))) 7)))
```

A fixed callback contract can be shared by a producer and a consumer through a type alias.

```lisp
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)

(type/alias (Hook A) (-> A :effects [read]))
(type/alias (MaybeHook A) (o/T (Hook A)))

(struct Hooks [(mut run (Hook i32/T)) (fallback (MaybeHook i32/T) :optional)])
(enum Event (Run (Hook i32/T)) (Idle))

(fn make [] (MaybeHook i32/T) :effects []
  (variant _ Some read))

(fn/private use [(hook (o/T (Hook i32/T)) :optional)] i32/T :effects [read]
  (match hook
    ((Some f) (f))
    ((None) 0)))

(fn run [] i32/T :effects [read]
  (apply use (make)))
```

Here `make` returns the host function without calling it.
The result contract permits `read` when the consumer invokes the callback.
The same checks apply whether the alias names the callback or the whole option.
Constructing a record, copying it with `with`, assigning a field with `set` or constructing an enum checks the stored callback even if nobody calls it.
A generic field declared as `A` does not promise any host permissions just because the supplied callback has a bound.
A private function can infer a type argument in a result such as `(Hook _)` while retaining the permission list.
Use a fixed list of host imports or `:effects []` for these aliases.

A named function can also promise what its returned closure may call.

```dx
(import/fn read "env" "read" [] i32/T)

(fn make [(cached bool/T)] (-> i32/T :effects [read]) :effects []
  (if cached
    (return (lambda [] 42))
    (lambda [] (read))))

(fn run [(cached bool/T)] i32/T :effects [read]
  (apply (make cached)))
```

Creating either closure needs no host access.
Invoking the result requires permission for `read` even when a particular call selects the cached branch.
The checker verifies every return at the declaration, including when no consumer calls the closure.
The inner list bounds invocation and the outer list bounds construction.
A return inside a lambda exits only that lambda.
When a function returns a callback from the middle of a `do` or a binding sequence, the effect checker follows the returned value.
Work before the exit still counts.
The compiler type-checks the remaining expressions even when no path can reach them.
Use an explicit result bound when construction and invocation need separate checks.
Recursive calls can conservatively include effects from nested lambdas.

A returned callback can inherit the host effects of a parameter.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private (wrap A) [(f (-> A))] (-> A :effects [(call f)]) :effects []
  (lambda [] (f)))

(fn offline [] i32/T :effects []
  (let _ (wrap read) (apply (wrap local))))
(fn online [] i32/T :effects [read]
  (apply (wrap read)))
```

The inner `(call f)` permits the returned closure to call `f`.
The outer `:effects []` keeps construction independent of the host.
Discarding `(wrap read)` never invokes `read`.
Each use of `wrap` gets its own row.
A type query on `wrap` shows the same row on its input and result.
When a function returns a callback parameter directly or through a local alias, `dx type` can infer this relationship without a result annotation.
It combines the rows of known alternatives and omits the result row when any exit is unresolved.
A final lambda that calls a captured callback with all its own parameters unchanged and in order inherits the callback’s row.
This works through local aliases and the final expression of `do`.
A choice between forwarding lambdas combines their possible invocation effects.
The condition and any setup still run during construction.
For example, `(select (do (tick) (lambda [] (f))) (lambda [] (g)) flag)` always calls `tick` because `select` evaluates both operands.
Invoking the result calls only the selected callback.
The same result row is inferred for `(do (if flag (return (lambda [] (f))) ()) (lambda [] (g)))` as for `(if flag f g)`.
A call between the guard and the final expression still contributes to construction effects.
A binding can also return early, as in `(let h (if flag (return f) g) (lambda [] (h)))`.
Only the continuing arm binds `h` and runs the remaining initializers of a `let/*`.
For `(let h (match n (0 (return f)) (1 g) (_ k)) (lambda [] (h)))`, the possible values of `h` are `g` and `k`.
The returned callback can invoke any of the three targets.
When a later arm must return if reached, the checker still includes earlier arms that can continue.
It excludes subsequent arms from both the possible returns and the values bound to `h`.
Evaluating the subject and testing guards still contribute to construction effects.
An unresolved early exit prevents the checker from inferring a complete result row.

A returned closure can defer a match on a captured enum, including a result or an optional callback.

```dx
(import std/result)
(import/fn read "env" "read" [] i32/T)

(fn/private save [(task (result/T (-> i32/T) i32/T))] (-> i32/T)
  (lambda []
    (match task
      ((Ok run) (run))
      ((Err code) code))))

(fn discard [] unit/T :effects []
  (do (save (variant _ Ok read)) ()))

(fn execute [] i32/T :effects [read]
  (apply (save (variant _ Ok read))))
```

Here `dx type` shows `:effects []` on `save` and `:effects [(row 0)]` on the returned closure.
The same rule applies to `(lambda [] (match task ((Some run) (run)) ((None) 0)))` with an optional callback.
For a user-defined enum, arms such as `((Left f _) (f))` and `((Right _ f) (f))` select different callback slots even when their types agree.
The checker tracks those slots at calls while `dx type` keeps the ordinary enum signature.
An unknown callback still prevents verification of a pure invocation.

The arms can use nested constructor patterns such as `((Mail (Run f)) (f))`.
The checker follows known tags in arm order and keeps all possible targets when a nested payload is unknown.
If a factory returns either `None` or `Some (Some x)`, the guard and body of a `(Some (None))` arm cannot run.
The checker can exclude that arm even if an earlier guard reads an unknown input.
Similarly, `(Both (On) (On))` cannot match `(Both x (Off))` regardless of the value of `x`.
Only immutable fields can establish such a mismatch from an initializer.
Computed guards and mutable receiver paths can prevent this separation of construction and invocation effects.
The subject may also be the returned lambda’s own parameter when a factory directly returns the lambda, the lambda reads no factory parameters and the match returns a supported built-in value.

```dx
(import/fn read "env" "read" [] i32/T)
(enum Task (Ready (-> i32/T)) (Stopped i32/T))

(fn/private make [] (-> Task i32/T)
  (lambda [(task Task)]
    (match task
      ((Ready f) (f))
      ((Stopped code) code))))

(fn run [] i32/T :effects [read]
  (let use (make)
    (do
      (use (variant _ Stopped 0))
      (use (variant _ Ready read)))))
```

Only the second call to `use` needs `read`.
Replacing it with another stopped task permits `:effects []`.
An import called while constructing the argument or before returning the lambda still needs permission even when the caller discards the closure.

For `(lambda [] (do (f) (g)))` with [supported built-in results](#values-in-callback-rows), the returned closure requires both callback rows.
Discarding the closure calls neither callback.
Each invocation runs `f` and then `g` and returns the result of `g`.
The checker also follows nested calls over these values such as `(lambda [x] (f (g x)))`, arithmetic, `if` branches and matches on scalar values.
Introducing a local in `(lambda [x] (let y (g x) (f y)))` preserves the invocation row.
Saving a callback in a local only contributes its row when the closure invokes it.
Calling the callback in a local initializer contributes its row even if the result goes unread.
A sequence passing higher-order arguments must forward every parameter unchanged and in order to each call that returns one of these values.
Use an explicit result bound for more complex wrappers, including ones that reorder or replace callback arguments.
Otherwise the checker can conservatively count calls in those wrappers during construction too.

```text
(-> (-> A :effects [(row 0)]) (-> A :effects [(row 0)]) :effects [])
```

A factory can save a forwarding closure before returning it directly or inside an option.
For example, `(let h (lambda [] (f)) (variant _ Some h))` delays the call to `f` until the caller invokes the payload.
Immutable aliases preserve this behavior.
In `(let h (if flag (lambda [] (f)) (lambda [] (g))) h)`, the invocation row includes both callbacks.
Only the selected callback runs when called.
Setup in a saved `select` runs for both alternatives, while `if` runs setup only for the selected alternative.
In `(let h (do (tick) (lambda [] (f))) h)`, the factory calls `tick` once even if the caller discards the result.
Invoking the saved closure repeatedly calls `f` each time without repeating setup.
Calling an alias before returning also requires permission in the factory.
Passing the saved closure to another function or storing it in a record can make the checker require that permission conservatively.

The checker can infer the same dependency inside a standard option.
For example, `(variant _ Some (lambda [] (f)))` can return a callback that uses the row of `f`.
The row appears inside `option/T` on the callback arrow or native `FnRef`.
Matching the option does not call its payload.
Invoking the extracted function requires its host permissions.
A `None` branch can still perform setup before returning.

A factory can also return `(result/T (-> i32/T) (-> i32/T))` with a different invocation row for each case.
For example, `(do (setup) (if flag (variant _ Ok (lambda [] (read))) (variant _ Err (lambda [] (tick)))))` requires only `setup` when the caller discards the result.
Calling only the `Ok` callback adds `read` and calling only the `Err` callback adds `tick`.
A lambda that forwards its arguments to a callback parameter carries that parameter’s row.
This inference requires two unbounded callback types and identifiable targets on every final path.
A function can construct the result directly or forward it from another factory.
Either case can carry a closure or a native `FnRef`.
A closure can name a function or callback parameter directly or wrap it in a forwarding lambda.
Use `ref/func` for a named native target or `ref/values` for one returning several values.
A guarded early return can supply one case while the continuation supplies the other.
For example, `(do (if flag (do (setup) (return (variant _ Err tick))) ()) (variant _ Ok read))` requires permission for `setup` even when the caller discards the result.
Only the returning branch executes `setup`.

An immutable binding keeps the two invocation rows when it holds a pair of known callbacks.
A call in a match guard or body before the return also contributes to the factory’s own effects.
For example, `(do (match task ((Ok f) (f)) (_ 0)) task)` calls the success callback before returning the same result.
If a matched callback escapes into unchecked storage, the checker keeps the conservative construction check.

You can wrap the result in consecutive standard options.
Each `Some` keeps the two invocation effects separate.
Forward the inner result with `try/option` to remove exactly one layer.
An outer `None` returns immediately and skips later setup.
With `Some None`, the first unwrap succeeds and the inner `None` remains a value.

```dx
(import std/option :as o)
(import std/result :as r)

(fn/private choose [(n i32/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (o/T (r/T (-> i32/T) (-> i32/T))))
  (if (= n 0) (return (variant _ None))
    (variant _ Some (variant _ Some
      (if (= n 1) (variant _ Ok run) (variant _ Err (lambda [] (recover))))))))

(fn/private forward [(n i32/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (r/T (-> i32/T) (-> i32/T)))
  (try/option (choose n run recover)))

(fn/private resolve [(n i32/T)] i32/T :effects []
  (match (forward n (lambda [] 42) (lambda [] 7))
    ((Some (Ok task)) (task))
    ((Some (Err fallback)) (fallback))
    (_ 0)))

(test "an optional result keeps the two inferred callbacks independent"
  (and (= (resolve 0) 0) (= (resolve 1) 42) (= (resolve 2) 7)))
```

Use `apply` to invoke a native reference.
Here the success case returns a native function and the failure case forwards a closure parameter.

```dx
(import std/result)

(fn/private double [(x i32/T)] i32/T (+ x x))

(fn/private choose [(ready bool/T) (fallback (-> i32/T))]
  (result/T (FnRef i32/T i32/T) (-> i32/T))
  (if ready (variant _ Ok (ref/func double)) (variant _ Err fallback)))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (choose ready (lambda [] 7))
    ((Ok f) (apply f 21))
    ((Err f) (f))))

(test "native and closure callbacks can share a result"
  (and (= (run true) 42) (= (run false) 7)))
```

When both cases carry callbacks, a failure from `try/result` or a fallback from `try/option` contributes to the `Err` invocation row.
An intermediate success contributes to the final `Ok` row only if the factory returns it.
For example, `(do (try/result (variant (result/T i32/T (-> i32/T)) Err (lambda [] (tick)))) (variant _ Ok read))` passes the call to `tick` to the caller that invokes the error callback.
If a mapper calls that callback before returning it, the factory itself also needs permission for `tick`.
The checker can defer a forwarding lambda in a `try/result` error when the operand has a [data-only success type](#values-in-callback-rows) or two unbounded callback types with identifiable targets.
A nested `try/result` or `try/option` in the operand can propagate its own error callback.
If it fails, it skips the remaining operand setup and bypasses the outer `:map-error` function.
The error row includes each callback that can reach the caller, including the outer mapper’s replacement.
A failure inside a nested lambda returns from that lambda.
Explicit returns inside the operand and unresolved targets can retain a conservative construction check.

For example, suppose `choice` succeeds with `read` or fails with `tick`.
In `(let f (try/result choice) (do (f) (variant _ Ok f)))`, success calls `read` immediately and returns it for another call.
Both the factory and the returned success callback therefore require `read`.
Writing `(variant _ Ok (try/result choice))` leaves that call to the caller.
Writing `(variant _ Err (try/result choice))` sends both callbacks to the error case, so invoking its payload requires both permissions.

For a standard `result/T`, the checker can infer the row of a closure or native reference in either case when the opposite payload is a [supported built-in value](#values-in-callback-rows) or a combination of immutable records, enums and typed arrays of those values.
For example, given `(enum Error (Missing) (Status i32/T))`, a factory can use either `Error` or `(struct Failure [(cause Error)])` as its error type.
Adding `(Retry (-> i32/T))` prevents this inference even if the factory only constructs `Missing`.
Recursive enums can qualify when all payloads are visible to the factory and carry only data.
For a generic factory returning `(result/T (-> i32/T) (Error A))`, query the factory at a call site to see the specialized row.
If `Error` stores an `A`, an `i32/T` argument can permit inference while a function argument keeps the conservative construction check.
The declaration alone leaves `A` unresolved.
For example, `(if flag (variant _ Ok (lambda [] (f))) (variant _ Err (tick)))` requires permission for `tick` during construction.
The caller needs the permissions of `f` when invoking the extracted callback.
A type alias for the standard result works too.
If any branch supplies an unknown callback, the checker leaves the invocation row unspecified.

For example, `(variant _ Err (lambda [] (f)))` returns a callback that requires the permissions of `f` when invoked.
Discarding the result leaves `f` uncalled.
Writing `(raise (lambda [] (f)))` returns the same callback immediately from the current function or lambda.
In `(raise (do (tick) (lambda [] (f))))`, the function needs permission for `tick` even when its caller discards the result.
The error row includes callbacks supplied by `try/option` through `:error` as well as those returned directly.
In `(try/option v :error (do (tick) (lambda [] (f))))`, absence calls `tick` before returning the error.
The factory needs permission for `tick` even if the caller discards the result.
The caller needs permission for `f` when invoking the fallback.
A present value skips both calls.
The same rule applies when you bind the closure to a local before passing it as `:error`.
An explicit call to that local before the option check runs on both paths.
When `try/result` forwards an error unchanged, matching the returned error can recover the original callback from any propagation site.
For example, `(try/result (variant (result/T i32/T (-> i32/T)) Err (lambda [] (f))))` passes the call to `f` on to whoever invokes the returned callback.
Setup inside the operand still runs before propagation.
Only the error escapes early.
An intermediate success carries no obligation for the caller unless the function returns it.
A named `:map-error` function can return the original callback or replace it.
Calling the input during conversion requires permission even when the caller discards the result.
For example, if `convert` returns `read` without calling it, the caller needs permission for `read` when invoking the error callback.
An inline mapper can also return its input, a captured callback or a choice between them.
For example, `:map-error (lambda [f] (do (f) saved))` invokes `f` during conversion and leaves `saved` for the caller.
If the mapper returns an unknown target, the checker still reports an indirect call.

In `(let h (try/result (make flag f)) (variant _ Ok h))`, the returned callback keeps its invocation row.
The same rule applies to `try/option` when forwarding a callback in `Some` or converting absence to an eligible error with `:error`.
Calls in `:map-error` and `:error` need permission in the enclosing function even if its caller discards the result.
On failure the program skips later setup and never invokes the missing callback.

The self-hosted compiler also accepts a named row on the returned callback.

```lisp
(import/fn read "env" "read" [] i32/T)

(fn (defer A) [(f (-> A :effects [(row E)]))] (-> A :effects [(row E)])
  :effects []
  (lambda [] (f)))

(fn discard [] i32/T :effects []
  (let _ (defer read) 0))

(fn use [] i32/T :effects [read]
  (apply (defer read)))
```

The row on the result grants permission to the returned closure.
Moving `(f)` into the body of `defer` outside the lambda would violate its empty construction bound.
A result may depend on several inputs sharing a name and include fixed imports such as `:effects [log (row E)]`.
An optional callback result or a native `FnRef` can use the same rule.
Listing `(row E)` and `(call f)` together when `f` binds `E` would count the same parameter twice and is rejected.

For the individual `(call f)` form, name a callback parameter without a fixed bound.
A callback dependency can pass through consecutive standard options.
Multiple dependencies and fixed imports can share a list such as `:effects [log (call f) (call g)]`.
The caller must allow every listed effect when invoking the result, even if a particular branch skips a callback.
The bound describes host access only.
If the result itself returns another function, its identity can remain unknown.

For a native callback result use `FnRef`.
Here the first list describes the two Wasm results and the second names the permitted host import.

```dx
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))

(fn make [] (FnRef [i32/T i32/T] :effects [fetch]) :effects []
  (ref/values fetch))

(fn first [] i32/T :effects [fetch]
  (get (apply (make)) first))
```

An explicit type hint on the returned reference preserves the permission check.
After erasure, a cast or null check cannot establish a host permission.

A producer can return a callback inside one or more standard options.
Write the permission list on the callback inside the option.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(fn lookup [(enabled bool/T)] (option/T (-> i32/T :effects [read])) :effects []
  (if enabled
    (return (variant _ Some (lambda [] (read))))
    (variant _ None)))

(fn run [(enabled bool/T)] i32/T :effects [read]
  (match (lookup enabled)
    ((Some f) (f))
    ((None) 0)))
```

The checker verifies each possible `Some` even if the caller discards the option.
The `None` branch can still perform work that needs permission from the producer.
Forward the entire option to a required option parameter with the same or a broader allowance.
Matching and invoking a possible payload requires its declared permissions.

A function can return a callback that depends on an input inside either case of a standard result.
Write `(call f)` or a named row on the returned callback.
The other case can hold [data](#values-in-callback-rows) or a callback with its own bound.
The producer can return an error without calling `f`.
Forwarding the result with `try/result` preserves the dependency until invocation.

```dx
(import std/result :as r)

(fn/private defer [(f (-> i32/T)) (ready bool/T)] (r/T (-> i32/T :effects [(call f)]) i32/T)
  :effects []
  (if ready (variant _ Ok (lambda [] (f))) (variant _ Err 0)))

(fn/private forward [(g (-> i32/T)) (ready bool/T)] (r/T (-> i32/T :effects [(call g)]) i32/T)
  :effects []
  (variant _ Ok (try/result (defer g ready))))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (forward (lambda [] 42) ready)
    ((Ok task) (task))
    ((Err code) code)))

(test "a forwarded result keeps the callback on success"
  (and (= (run true) 42) (= (run false) 0)))
```

When both cases carry callbacks, each can depend on a different input.
Here `Ok` delegates to `run` and `Err` delegates to `recover`.
The checker verifies each case separately, including errors returned early by `try/result` or `try/option`.

```dx
(import std/result :as r)

(fn/private choose [(ready bool/T) (run (-> i32/T)) (recover (-> i32/T))]
  (r/T (-> i32/T :effects [(call run)]) (-> i32/T :effects [(call recover)]))
  :effects []
  (if ready (variant _ Ok run) (variant _ Err recover)))

(fn/private resolve [(ready bool/T)] i32/T :effects []
  (match (choose ready (lambda [] 42) (lambda [] 7))
    ((Ok task) (task))
    ((Err fallback) (fallback))))

(test "each case returns its own callback"
  (and (= (resolve true) 42) (= (resolve false) 7)))
```

You can enclose that result in consecutive standard options.
Each `try/option` unwraps one layer, leaving the two dependencies separate.
If an option is absent, there is no callback to invoke.
Setup still requires permission even when the caller discards the result.

```dx
(import std/option :as o)
(import std/result :as r)

(fn/private prepare [(ready bool/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (r/T (-> i32/T :effects [(call run)]) (-> i32/T :effects [(call recover)])))
  :effects []
  (if ready (return (variant _ Some (variant _ Ok run)))
    (variant _ Some (variant _ Err recover))))

(fn/private forward [(run (-> i32/T :effects [(row A)])) (recover (-> i32/T :effects [(row B)]))]
  (o/T (r/T (-> i32/T :effects [(row A)]) (-> i32/T :effects [(row B)])))
  :effects []
  (variant _ Some (try/option (prepare false run recover))))

(test "the error callback keeps its own permission through optional forwarding"
  (match (forward (lambda [] 42) (lambda [] 7))
    ((Some (Err fallback)) (= (fallback) 7))
    (_ false)))
```

Either result case can carry its callback inside one or more standard options.
Put the bound on the callback and match every option before invoking it.
A missing callback can select a different fallback from the other result case.

```dx
(import std/result :as r)
(import std/option :as o)

(fn/private schedule [(ready bool/T) (work (-> i32/T))]
  (r/T (o/T (-> i32/T :effects [(call work)])) i32/T)
  :effects []
  (if ready
    (variant _ Ok (variant _ Some work))
    (variant _ Ok (variant _ None))))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (schedule ready (lambda [] 42))
    ((Ok (Some work)) (work))
    ((Ok (None)) 0)
    ((Err code) code)))

(test "only a scheduled callback runs"
  (and (= (run true) 42) (= (run false) 0)))
```

A function can return a callback with fixed permissions in either or both cases of a standard result.
A fixed bound on one case can accompany an input dependency on the other.
For example, `(r/T (-> i32/T :effects [read]) (-> i32/T :effects [retry]))` allows only `read` through the success callback and only `retry` through the error callback.
The caller needs both permissions if it invokes whichever callback arrives.
A caller that invokes only the success callback needs just `read` in addition to any effects of constructing the result.
Put the permission list on the callback itself.
The producer checks explicit returns, the final value and any error callbacks supplied by `try/result`, `:map-error` or `try/option :error`.
A result can itself be optional and either case can hold an optional callback.
For example, storing `(o/T (r/T i32/T (o/T (-> i32/T :effects [read]))))` in a checked field does not call `read`.
Passing or forwarding the same value also checks the callback separately from any work done to construct it.
These checks apply even when nobody uses the result.
An inline error mapper runs during propagation.
If the mapper returns a callback, its body runs only when invoked.

```dx
(import std/result :as r)
(import std/option :as o)

(type/alias Lookup (r/T i32/T (-> i32/T :effects [])))

(fn/private lookup [(value (o/T i32/T))] Lookup :effects []
  (variant _ Ok (try/option value :error (lambda [] 42))))

(fn/private forward [(value (o/T i32/T))] Lookup :effects []
  (variant _ Ok (try/result (lookup value))))

(fn/private resolve [(value (o/T i32/T))] i32/T :effects []
  (match (forward value)
    ((Ok n) n)
    ((Err fallback) (fallback))))

(test "an early error preserves the fallback callback"
  (and (= (resolve (variant _ Some 5)) 5)
    (= (resolve (variant _ None)) 42)))
```

A record can keep a callback for later use.
The checker can follow an immutable field through an early return in a guard, even when the other path constructs a different record.
A lambda that only forwards the arguments to a captured function can defer that call until the field is invoked.
Code that runs before the record is returned still contributes to the factory's effects.

For a fixed permission list, put the bound on the field and supply its value explicitly.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (-> i32/T :effects [read]))])

(fn/private make [(offset i32/T)] Hooks :effects []
  (new Hooks (lambda [] (+ offset (read)))))

(fn/private invoke [(hooks Hooks)] i32/T :effects [read]
  (let {run f} hooks (f)))

(fn run [] i32/T :effects [read]
  (invoke (make 1)))
```

Here `make` captures the offset and `invoke` needs permission to call `read`.
Writing `(apply (get hooks run))` has the same requirement.
Replacing the field with `(with hooks {run read})` checks the new value even if nobody invokes it.
Keep records with checked fields inside dX and export an entry point such as `run`.

For a hook that may be absent, wrap its callback type in one or more standard options.
The following initializer checks the guard immediately and saves the call to `read` for later.

```dx
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(import/fn enabled "env" "enabled" [] bool/T)

(struct Settings [(hook (o/T (o/T (-> i32/T :effects [read]))))])

(fn/private configure [(flag bool/T)] Settings :effects [enabled]
  (new Settings
    (match flag
      (true :when (enabled) (variant _ Some (variant _ Some (lambda [] (read)))))
      (_ (variant _ None)))))
```

With a single option layer, `:optional` lets the caller omit the field.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (option/T (-> i32/T :effects [read])) :optional)])

(fn/private invoke [(hooks Hooks)] i32/T :effects [read]
  (match (get hooks run)
    ((Some f) (f))
    ((None) 0)))

(fn run [] i32/T :effects [read]
  (let/* [
    (empty (new Hooks {}))
    (active (new Hooks {run read}))
    (cleared (with active {run (variant _ None)}))]
    (+ (invoke empty) (+ (invoke active) (invoke cleared)))))
```

Here named construction wraps `read` in `Some`.
Use `:default (variant _ None)` instead of `:optional` to accept a full option by name.
A positional initializer or a replacement in `with` always takes the full option.
The checker verifies the callback even if the field is cleared before its first use.

Declare a mutable field when existing references should see a new hook.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(mut run (-> i32/T :effects [read]))])

(fn/private install [(hooks Hooks) (offset i32/T)] unit/T :effects []
  (set hooks run (lambda [] (+ offset (read)))))

(fn run [] i32/T :effects [read]
  (let hooks (new Hooks (lambda [] 0))
    (do
      (install hooks 3)
      (apply (get hooks run)))))
```

Here `install` stores a closure without calling the host.
Every assignment must satisfy the field’s bound, including writes through another reference.
An expression that calls the host to compute the receiver or replacement needs permission at the write site.
For an optional field, assign `(variant _ Some callback)` or clear it with `(variant _ None)`.
A local that already holds the previous callback keeps it after assignment.

A record field or enum payload can store a standard result with independent callback bounds in one or both cases.
The bound survives field reads, pattern matching and error propagation.
Choosing a callback requires permission for the setup calls at the write site.
Invoking the stored callback later requires its declared permissions.
This applies to a direct lambda, a lambda inside consecutive standard options and a lambda in either standard result case.
Conditions, match subjects, guards, binding initializers and earlier expressions in a `do` run at the write site.
The bound still applies when the caller discards the record or enum.

```dx
(import std/result :as r)

(type/alias Lookup (r/T i32/T (-> i32/T :effects [])))
(struct Cache [(mut entry Lookup)])
(enum Event (Loaded Lookup))

(fn/private resolve [(event Event)] i32/T :effects []
  (match event
    ((Loaded (Ok n)) n)
    ((Loaded (Err fallback)) (fallback))))

(test "a cached fallback survives a write through an alias"
  (let/* [
    (cache (new Cache (variant _ Ok 5)))
    (alias cache)
    (before (variant Event Loaded (get cache entry)))
    (_ (set alias entry (variant _ Err (lambda [] 42))))
    (after (variant Event Loaded (get cache entry)))]
    (and (= (resolve before) 5) (= (resolve after) 42))))
```

An enum can store a callback in one case and have no callback in another.
Declare the bound on the payload that carries it.

```dx
(import/fn read "env" "read" [] i32/T)

(enum Event
  (Run i32/T (-> i32/T :effects [read]))
  (Idle))

(fn/private make [(k (-> i32/T (-> i32/T :effects [read]) Event))] Event
  (k 3 read))

(fn/private handle [(event Event)] i32/T :effects [read]
  (match event
    ((Run offset f) (+ offset (f)))
    ((Idle) 0)))

(fn run [] i32/T :effects [read]
  (handle (make (variant/fn Event Run))))
```

Here the second payload of `Run` may call `read`.
The helper `make` must check what it supplies to the constructor.
For direct construction, write `(variant Event Run 3 read)` or `(apply (variant/fn Event Run) 3 read)`.
The checker verifies the payload even if the program never calls `handle`.
You can also use a `FnRef` or wrap either callback in consecutive `option/T` layers.
Keep these enums inside dX and expose entry points that take and return ordinary values.

A local constructor alias checks each supplied callback at its call site.
The first payload can have a different type on each call while the second retains the same permission list.

```dx
(import/fn read "env" "read" [] i32/T)

(enum (Event A) (Run A (-> i32/T :effects [read])))

(fn run [] i32/T :effects [read]
  (let/* [
    (make (variant/fn Event Run))
    (alias make)
    (_ (make true (lambda [] 0)))
    (event (apply alias 3 read))]
    (match event
      ((Run n f) (+ n (f))))))
```

You can forward `alias` to a matching helper.
A plain function annotation cannot remove its requirements.

Use these guarantees on parameters of `fn` or `fn/private`.
Call the helper directly by name or with `apply`.
You can import it from another dX file and give it a local name with `let` or `let/*`.
An inferred alias keeps the callback requirements and any generic parameters.

A local alias of a nongeneric helper can add a requirement to a callback slot.
Here `checked` accepts only host-independent callbacks while `invoke` can still call `read`.

```dx
(import/fn read "env" "read" [] i32/T)
(fn invoke [(f (-> i32/T))] i32/T (f))
(fn local [] i32/T 42)

(fn run [] i32/T :effects [read]
  (let/* [
    ((checked (-> (-> i32/T :effects []) i32/T)) invoke)
    (again checked)]
    (+ (apply again local) (invoke read))))
```

Changing `(apply again local)` to `(apply again read)` fails at `read`.
An explicit alias must keep every existing requirement and match the parameter and result types.
For generic helpers use an unannotated alias.
To pass the helper itself, repeat its callback requirements in the receiving parameter.

```dx
(fn local [] i32/T 42)

(fn/private invoke [(f (-> i32/T :effects []))] i32/T :effects []
  (f))

(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T :effects [(call k)]
  (apply k local))

(fn run [] i32/T :effects []
  (pass invoke))
```

Here `pass` promises to supply a host-independent callback to `k`.
It still declares `(call k)` because the helper can access the host independently of its callback.
An ordinary helper accepting any callback also fits.
Pass a helper by name or choose it inside the checked argument.

```dx
(fn local [] i32/T 42)

(fn/private checked [(f (-> i32/T :effects []))] i32/T
  (f))

(fn/private twice [(f (-> i32/T))] i32/T
  (+ (f) (f)))

(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T :effects [(call k)]
  (k local))

(fn run [(flag bool/T)] i32/T :effects []
  (pass (if flag checked twice)))
```

Here `run` returns 42 or 84.
Writing `(pass (match flag (true checked) (_ twice)))` gives the same result.
Each arm must fit the receiving slot even if the condition is constant.
The final expression in `do`, `let` or `let/*` can also supply the helper.
For example, `(pass (let alias checked (do 0 alias)))` passes the same helper as `(pass checked)`.
An earlier call such as `(log)` in `(pass (do (log) checked))` still counts toward the caller’s host access.
Keep constrained declarations out of Wasm exports.
An unrestricted function type would let an unchecked caller bypass the promise.

For a helper that can run callbacks with arbitrary host access, leave the callback arrow unrestricted.
Use `:effects [(call f)]` to declare that the helper can invoke its parameter `f` and depends on the effects of that callback.

```dx
(import std/array)
(import std/clock)

(fn (transform A B) [(items (array/T A)) (f (-> A B))] (array/T B) :effects [(call f)]
  (array/map items f))

(fn double [(n i32/T)] i32/T (+ n n))
(fn now [(_ i32/T)] i64/T (clock/read-nanoseconds))

(fn local [(items (array/T i32/T))] (array/T i32/T) :effects []
  (transform items double))

(fn times [(items (array/T i32/T))] (array/T i64/T) :effects [clock/read-nanoseconds]
  (transform items now))
```

Here `local` can promise host independence because `double` only adds integers.
Changing `times` to `:effects []` fails because `now` reads the clock.
Calling the clock directly inside `transform` would require its own entry, as in `:effects [clock/read-nanoseconds (call f)]`.

For example, `:effects [log (call f)]` allows the helper to log and invoke `f`.
A caller supplying a host-independent callback only needs to allow `log`.
A caller supplying `read` must also allow `read`.
The checker verifies the declared bound against the body.

In the self-hosted compiler, use a named row to group callback permissions in a signature.

```lisp
(fn combine [(left (-> i32/T :effects [(row E)])) (right (-> i32/T :effects [(row E)]))] i32/T
  :effects [(row E)]
  (+ (left) (right)))
```

Here `E` stands for the union of the host imports needed by the two callbacks.
Each call supplies a fresh set of imports.
Passing two local arithmetic functions needs no host access.
Passing a clock reader as either argument adds the clock import.
Calling the clock directly in `combine` would still need a separate permission.

Bind each name on a callback arrow with the row as its only effect entry.
The arrow can be a required parameter or the innermost payload of one or more standard options.
Write an explicit effect bound on the enclosing function.
A row name belongs to that signature and can be reused independently in another function.
Use different names to distinguish groups of callbacks.
Type queries show the underlying parameter positions so the same helper has the same inferred display with or without names.

For a helper that calls `log` and invokes its first parameter of type `(-> i32/T)`, `dx type` can infer the following relationship even without a written bound.

```text
(-> (-> i32/T :effects [(row 0)]) i32/T :effects [log (row 0)])
```

dX supports a limited form of row polymorphism for host access.
Each call substitutes the effects of its own callbacks.
You cannot declare independent effect variables or handle user-defined effects.

Both occurrences of `(row 0)` stand for the host imports needed by the callback at parameter position zero.
The number counts all parameters from the left and is local to this helper.
The outer list combines the callback’s imports with `log`.
When a helper passes one callback to another helper twice, the inferred row contains that dependency once.
Forwarding the second parameter into the first slot of another helper keeps `(row 1)` in the caller’s type.
A separate host import still needs its own permission.

If a helper invokes `(if flag f read)`, its bound needs both `(call f)` and `read`.
Passing that choice to a helper that ignores it requires neither permission for invocation.
The effects of computing `flag` still count.
With `select`, both callback expressions are evaluated before selection, so effects from constructing either callback also count.

When a parameter is itself a helper, write `(row 0)` on its outer arrow to allow the host effects of the callback it receives.
The helper can invoke that callback any number of times, including zero.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 7)
(fn twice [(f (-> i32/T))] i32/T :effects [(call f)]
  (+ (f) (f)))

(fn/private offline [(helper (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  :effects []
  (helper local))

(fn/private online [(helper (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  :effects [read]
  (helper read))

(fn run [] i32/T :effects [read]
  (+ (offline twice) (online twice)))

(fn inline [] i32/T :effects []
  (offline (lambda [f] (+ (f) (f)))))

(fn extracted [] i32/T :effects [read]
  (let repeat (lambda [(f (-> i32/T))] (+ (f) (f)))
    (+ (offline repeat) (online repeat))))

(fn mixed [] i32/T :effects [read]
  (let repeat (lambda [(f (-> i32/T))] (+ (f) (f)))
    (+ (offline repeat) (repeat read))))
```

The checker verifies `offline` and `online` using only the helper’s type.
It checks `twice` against that promise at both calls in `run`.
Adding a direct `(read)` to `twice` would break the promise even in `online`.
To allow that extra call, write `:effects [read (row 0)]` on the helper and include `read` in the calling function’s bound.

#### Mapping a known case

Passing a host callback to `result/map` needs no host permission when the input is definitely `Err`.
The same rule applies to `result/map-error` on `Ok` and `option/map` on `None`.

```dx
(import std/result)
(import/fn read "env" "read" [i32/T] i32/T)

(fn skipped [] (result/T i32/T i32/T) :effects []
  (result/map (variant _ Err 5) read))

(fn adjust [(task (result/T i32/T i32/T)) (f (-> i32/T i32/T))] (result/T i32/T i32/T)
  (result/map task f))

(fn wrapped [] (result/T i32/T i32/T) :effects []
  (adjust (variant _ Err 5) (lambda [x] (read x))))

(fn possible [(input (result/T i32/T i32/T))] (result/T i32/T i32/T) :effects [read]
  (result/map input read))
```

The helper’s general type still includes the callback row.
In `wrapped` the checker follows the inline callback through `adjust` to the match in `result/map`.
Changing `Err` to `Ok` requires permission for `read`.
A wrapper that stores or returns the callback can require a conservative check of its body.
At a call the checker can select one arm when the tag is known and no guard or payload pattern can reject the case.
It still checks explicit callback contracts and the effects of evaluating both arguments.
For example, replacing `read` in `skipped` with `(do (read 0) read)` requires permission for the immediate call.

#### Forwarding a captured callback

A returned closure can pass a captured callback through a chain of named helpers.
Each helper passes every parameter to the next helper until the last one calls its first parameter with the remaining data arguments.
Labels may change the written order as long as each argument still reaches its original slot.
The closure and its helpers can use `let` or `let/*` to copy the callback and its arguments before the call.

```dx
(import std/result)

(fn forward [(f (-> i32/T))] i32/T (let run f (run)))
(fn relay [(f (-> i32/T))] i32/T (forward f))

(fn delay [(x i32/T) (task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)])))]
  (-> i32/T :effects [(row F)]) :effects []
  (lambda []
    (let saved task
      (match saved
        ((Ok _) x)
        ((Err f) (relay f))))))

(test "a forwarded callback runs only for the selected case"
  (and (= (apply (delay 5 (variant _ Ok (lambda [] (trap))))) 5)
    (= (apply (delay 5 (variant _ Err (lambda [] 7)))) 7)))
```

Here `delay` constructs the closure without host access and the returned arrow depends only on `(row 1 Err)`.
Omit the inner `:effects [(row F)]` to infer the same dependency.
Copying the captured result into `saved` preserves its case.
When a closure matches a copy of its own argument, the checker uses the case passed at each invocation.
A written contract is an upper bound, so callers must allow the promised case even if the current implementation ignores it.
Setup before the lambda still counts toward construction.
The checker stops tracking the chain if it loops, performs extra work or receives computed arguments.

#### Passing a nullable callback

A nullable closure or native function reference can supply a callback row.
Use `(call f)` for the parameter or name the row on the callback inside `Nullable`.
A match on `non-null` and an assertion with `ref/require-non-null` retain the dependency.
The assertion can still trap on null.

```dx
(fn/private run [(f (Nullable (FnRef i32/T :effects [(row E)])))] i32/T
  :effects [(row E)]
  (match f
    ((non-null task) (apply task))
    (null 0)))

(fn/private answer [] i32/T 42)

(test "a nullable callback runs only when present"
  (and (= (run (ref/null (FnRef i32/T))) 0)
    (= (run (ref/nullable (ref/func answer))) 42)))
```

A standard option can wrap the nullable callback.
`None` and `Some null` supply no invocation effects but can run different fallback code.
The checker accounts for the host calls in each reachable fallback.

#### Passing a callback through an option

A helper can receive a closure through one or more layers of the standard `option/T`.
Write `(row 0)` for the first input or bind a name on the closure inside the option.
The following helper accepts both an absent callback and one that calls `read`.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(type/alias Helper
  (-> (option/T (-> i32/T :effects [(row E)])) i32/T :effects [(row E)]))

(fn/private invoke [(f (option/T (-> i32/T)))] i32/T
  (match f
    ((Some g) (g))
    ((None) 3)))

(fn/private offline [(k Helper)] i32/T :effects []
  (k (variant _ None)))

(fn/private online [(k Helper)] i32/T :effects [read]
  (k (variant _ Some read)))

(fn run [] i32/T :effects [read]
  (+ (offline invoke) (online invoke)))
```

Here `offline` contributes no host imports and `online` calls `read` once.
A host call made by the helper itself still needs a fixed permission even if the callback is absent.
A shared row name can cover direct closures and option payloads in the same helper.
The checker uses the standard option declaration, so an unrelated enum with a `Some` case cannot supply this row.

With nested options a single row belongs to the parameter, regardless of the number of wrappers.
A known `None` at any level contributes no invocation effects.
Evaluating the argument and running the fallback still count toward the host bound.

```dx
(import std/option)

(fn/private run [(hook (option/T (option/T (-> i32/T :effects [(row E)]))))] i32/T
  :effects [(row E)]
  (match hook
    ((Some (Some f)) (f))
    ((Some (None)) 1)
    ((None) 0)))

(test "nested options can distinguish disabled and unset hooks"
  (and (= (run (variant _ None)) 0)
    (= (run (variant _ Some (variant _ None))) 1)
    (= (run (variant _ Some (variant _ Some (lambda [] 42)))) 42)))
```

#### Passing a callback through a result

A helper can invoke the callback inside a standard `Ok` and use a data value from `Err` as a fallback.
Put the row name on the success callback in the helper type.
Use `(call task)` in the enclosing function to allow the effects of that parameter’s success callback.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) i32/T) i32/T :effects [(row E)]))

(fn/private invoke [(task (result/T (-> i32/T) i32/T))] i32/T
  (match task
    ((Ok run) (run))
    ((Err code) code)))

(fn/private dispatch [(handler Handler) (task (result/T (-> i32/T) i32/T))] i32/T
  :effects [(call task)]
  (handler task))

(fn example [] bool/T
  (and
    (= (dispatch invoke (variant _ Ok (lambda [] 42))) 42)
    (= (dispatch invoke (variant _ Err 7)) 7)))
```

The callback in slot zero of `invoke` contributes `(row 0)` to the inferred host effects.
For this signature a known `Err` contributes no callback calls.
When either case is possible, the bound must cover the callback and any imports needed to construct either case.
On a required function parameter, one case can bind a row while the other carries data or a callback with a fixed bound.
The caller must satisfy the fixed bound even when the function ignores that case.
Here only the success callback can contribute host calls because the fallback must be pure.

```dx
(import std/result)

(fn/private resolve [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [])))] i32/T
  :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err fallback) (fallback))))

(test "mixed result callbacks select the supplied case"
  (and
    (= (resolve (variant _ Ok (lambda [] 42))) 42)
    (= (resolve (variant _ Err (lambda [] 7))) 7)))
```

A parameter can wrap a result in one or more standard options.
With `:optional`, pass the inner value and the call supplies one outer `Some`.
With `:default (variant _ None)`, pass the complete option.
Omitting either argument supplies `None`.
A bare result with a named callback row still requires an argument.
One result case can bind a callback row when the other carries plain data.
`None` and the data case contribute no callback calls.
The caller still needs permission for any host calls used to construct the argument.

```dx
(import std/option)
(import std/result)

(fn/private run [(task (option/T (result/T (-> i32/T :effects [(row E)]) i32/T)) :optional)] i32/T
  :effects [(row E)]
  (match task
    ((Some (Ok f)) (f))
    ((Some (Err code)) code)
    ((None) 0)))

(test "only the present success case runs the callback"
  (and
    (= (run) 0)
    (= (run :task (variant _ Err 7)) 7)
    (= (run :task (variant _ Ok (lambda [] 42))) 42)))
```

A factory can place the row on its returned closure and keep construction host-independent.
For the unguarded match below, the compiler also infers both rows when you omit all three `:effects` clauses.
For a known `Some (Ok local)`, the checker follows the matching callback and excludes a host call confined to the wildcard fallback.
It keeps both possibilities when a guard or an unknown inner case prevents a decision.
Evaluating the supplied argument still happens immediately.
Discarding the closure skips its invocation effects.

```dx
(import std/option)
(import std/result)

(fn/private later [(task (option/T (result/T (-> i32/T :effects [(row E)]) i32/T)) :optional)]
  (-> i32/T :effects [(row E)]) :effects []
  (lambda []
    (match task
      ((Some (Ok f)) (f))
      (_ 0))))

(test "a returned closure runs its optional callback on demand"
  (and
    (= (apply (later)) 0)
    (= (apply (later :task (variant _ Ok (lambda [] 42)))) 42)
    (= (let _ (later :task (variant _ Ok (lambda [] (i32// 1 0)))) 7) 7)))
```

A fallback can instead live in `Err` when `Ok` carries data.

```dx
(import std/result)

(fn value-or-recover [(task (result/T i32/T (-> i32/T :effects [(row E)])))] i32/T
  :effects [(row E)]
  (match task
    ((Ok value) value)
    ((Err recover) (recover))))

(fn example [] bool/T
  (and
    (= (value-or-recover (variant _ Ok 7)) 7)
    (= (value-or-recover (variant _ Err (lambda [] 42))) 42)))
```

Here a known `Ok` contributes no invocation effects.
If computing its value calls a host function, the caller still needs permission for that call.
`dx type` displays `(row 0)` on the error callback and the enclosing function.
Aliases of the standard result work and a different enum with the same case names cannot supply this row.

A result can also carry a callback in both cases, including when a function or a helper receives the result inside standard options.
Bind the same row name on both arrows to grant both cases together.
The helper can call whichever callback it receives.

```dx
(import std/result)

(fn invoke [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row E)])))]
  i32/T :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err recover) (recover))))

(fn example [] bool/T
  (and
    (= (invoke (variant _ Ok (lambda [] 7))) 7)
    (= (invoke (variant _ Err (lambda [] 42))) 42)))
```

Both arrows display `(row 0)` because they belong to one parameter.
A known case contributes only its own callback’s permissions.
If either case can reach the call, the bound must cover both possibilities.
You can mix closures and native function references, including callbacks with different signatures.
For positional permissions, omit both names and use `(call task)` on the function or `(row 0)` in a helper contract.

#### Separate permissions for result cases

Use `(call task Ok)` or `(call task Err)` to permit just one callback in a function body or a returned callback.
The caller pays for the selected callback when the returned closure runs.
A case permission follows every `Some` layer of a function parameter or helper input.
In this example construction has no host effects and only a present `Ok` can invoke its callback.

```dx
(import std/option)
(import std/result)

(fn/private later [(task (option/T (result/T (-> i32/T) (-> i32/T))) :optional)]
  (-> i32/T :effects [(call task Ok)]) :effects []
  (lambda []
    (match task
      ((Some (Ok run)) (run))
      (_ 0))))

(test "only a present success callback runs after construction"
  (and
    (= (apply (later)) 0)
    (= (apply (later :task (variant _ Ok (lambda [] 42)))) 42)
    (= (apply (later :task (variant _ Err (lambda [] (trap))))) 0)))
```

Use different row names on the two callbacks to refer to the same cases by name.
A required parameter can use the same contract.

```dx
(import std/result)

(type/alias Task (result/T (-> i32/T) (-> i32/T)))

(fn delay [(task Task)] (-> i32/T :effects [(call task Err)]) :effects []
  (lambda []
    (match task
      ((Ok _) 0)
      ((Err recover) (recover)))))

(test "only the delayed error callback runs"
  (and
    (= (apply (delay (variant _ Ok (lambda [] (trap))))) 0)
    (= (apply (delay (variant _ Err (lambda [] 7)))) 7)))
```

Give the callbacks different row names to refer to their effects elsewhere in the signature.
The following function can call `run` and must leave `recover` uncalled.

```dx
(import std/result)

(fn success [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)])))]
  i32/T :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err recover) 0)))

(test "only the success callback runs"
  (and
    (= (success (variant _ Ok (lambda [] 7))) 7)
    (= (success (variant _ Err (lambda [] (trap)))) 0)))
```

Calling `recover` here requires `(row F)` or `(call task Err)`.
Grant both with `:effects [(row E) (row F)]` or use `:effects [(call task)]` for the whole parameter.
A pure caller may pass a host function in a discarded case.
Computing the argument must still respect the caller’s bound.

A [returned callback](#forwarding-a-captured-callback) can also depend on either case or both.
Each permission may appear once, so `(call task)` overlaps either case.

For the example above, `dx type` shows the following inferred signature.

```text
(-> (result/T (-> i32/T :effects [(row 0 Ok)]) (-> i32/T :effects [(row 0 Err)])) i32/T :effects [(row 0 Ok)])
```

The number selects the parameter and the tag selects its callback.
The outer row lists only `Ok` because the body discards the error callback.
Omitting all three `:effects` clauses gives the same inferred signature.
Use the same row name on both callbacks to tie their permissions together.
An explicit `(call task)` permits both callbacks while leaving their inferred input rows independent.
A function that invokes both callbacks on different paths shows `[(row 0 Ok) (row 0 Err)]` in its outer bound.
On a named function, use the row names bound by its parameters.

#### Checking a helper against one result case

A helper parameter can promise to invoke only the callback in a particular case.
The names inside its arrow belong to that arrow.

```dx
(import std/result)

(type/alias Task (result/T (-> i32/T) (-> i32/T)))
(type/alias OnSuccess
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row F)]))
    i32/T :effects [(row E)]))

(fn/private run [(handler OnSuccess) (task Task)] i32/T :effects [(call task)]
  (handler task))

(test "a helper skips the error callback"
  (= (run (lambda [t]
    (match t
      ((Ok f) (f))
      ((Err _) 5)))
    (variant _ Err (lambda [] (trap)))) 5))
```

The positional spelling of `OnSuccess` is `(-> Task i32/T :effects [(row 0 Ok)])`.
Use `(row 0 Err)` for the error callback or `(row 0)` for both.
Case tags require a standard result with two callbacks.
The checker verifies the handler even if the caller always supplies a known case.
A handler that invokes the error callback fails the check even when that callback is pure.

If the input wraps the result in standard options, the case still belongs to the same input position.
A missing payload contributes no callback effects.

```dx
(import std/option)
(import std/result)

(type/alias Task (option/T (result/T (-> i32/T) (-> i32/T))))
(type/alias OnSuccess (-> Task i32/T :effects [(row 0 Ok)]))

(fn/private run [(handler OnSuccess) (task Task)] i32/T :effects [(call task Ok)]
  (handler task))

(fn/private execute [(task Task)] i32/T :effects [(call task Ok)]
  (run (lambda [t]
    (match t
      ((Some (Ok f)) (f))
      (_ 0)))
    task))

(test "a helper calls only a present success callback"
  (and
    (= (execute (variant _ Some (variant _ Ok (lambda [] 42)))) 42)
    (= (execute (variant _ Some (variant _ Err (lambda [] (trap))))) 0)
    (= (execute (variant _ None)) 0)))
```

A helper can also take one fixed callback bound and one named row.
Here the fallback must be pure and the handler may invoke either callback.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects []))
    i32/T :effects [(row E)]))

(fn/private run [(handle Handler) (task (result/T (-> i32/T :effects [(row X)]) (-> i32/T :effects [])))] i32/T
  :effects [(row X)]
  (handle task))

(test "a mixed helper can invoke its pure fallback"
  (= (run (lambda [task]
    (match task
      ((Ok f) (f))
      ((Err fallback) (fallback))))
    (variant _ Err (lambda [] 7))) 7))
```

The positional spelling of `Handler` is `(-> (result/T (-> i32/T) (-> i32/T :effects [])) i32/T :effects [(row 0 Ok)])`.
Only the open case can supply a row.
If the fallback permits a host import, the handler needs its own permission to invoke that fallback.

The same rules apply when standard options wrap the result.
The caller must satisfy the fixed bound even if the receiver always ignores that case.
A supplied `:optional` argument adds one outer `Some`.
In this example the success callback must be host-independent and the error callback can defer its own imports until invocation.

```dx
(import std/option)
(import std/result)

(type/alias Pure (-> i32/T :effects []))

(fn/private delay [(task (option/T (result/T Pure (-> i32/T :effects [(row E)]))) :optional)]
  (-> i32/T :effects [(row E)]) :effects []
  (match task
    ((Some (Ok f)) f)
    ((Some (Err g)) g)
    ((None) (lambda [] 0))))

(test "a missing result supplies a pure fallback"
  (and
    (= (apply (delay)) 0)
    (= (apply (delay :task (variant _ Ok (lambda [] 7)))) 7)
    (= (apply (delay :task (variant _ Err (lambda [] 42)))) 42)))
```

#### Combining fixed and delegated callbacks

A helper can accept separate callbacks with different permissions.
Here the first callback must be host-independent.
The second supplies the row for each invocation.

```dx
(type/alias Base (-> i32/T :effects []))
(type/alias Combine
  (-> Base (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn/private sample [(combine Combine) (next (-> i32/T))] i32/T :effects [(call next)]
  (combine (lambda [] 40) next))

(test "a helper combines a fixed base with a delegated callback"
  (= (sample (lambda [base next] (+ (base) (next))) (lambda [] 2)) 42))
```

The positional spelling of `Combine` is `(-> Base (-> i32/T) i32/T :effects [(row 1)])`.
Only the second input can supply a row.
A fixed input can also use `FnRef` or permit named host imports.
If the helper invokes that input, its own bound must cover those imports.
The checker verifies the helper against the full fixed bound even when a particular caller supplies a host-independent function.

#### Sharing a host row with a result parameter

A required result parameter can share its callback’s row with other callbacks.
Put the row on the returned arrow to delay permission until the caller invokes the closure.

```dx
(import std/result :as r)

(fn/private schedule [
  (task (r/T (-> i32/T :effects [(row E)]) i32/T))
  (first (-> i32/T :effects [(row E)]))]
  (-> i32/T :effects [(row E)]) :effects []
  (lambda []
    (+ (first)
      (match task
        ((Ok run) (run))
        ((Err code) code)))))

(fn example [] bool/T
  (let/* [
    (start (lambda [] 2))
    (success (schedule (variant _ Ok (lambda [] 40)) start))
    (failure (schedule :first start :task (variant _ Err 5)))]
    (and (= (success) 42) (= (failure) 7))))
```

Constructing the closure needs no host access.
Invoking it allows the effects of `first` and any callback in `Ok`.
The equivalent individual permissions are `[(call task) (call first)]`.
Listing both `(call task)` and `(row E)` in the same bound repeats a permission and is rejected.

#### Native callbacks in helper rows

A helper can receive a typed native reference directly, inside consecutive standard options or in either case of a standard result.
Use `apply` to invoke it.
For a single result pass `(ref/func name)`.
For zero or multiple results pass `(ref/values name)` and write the result slots in brackets.

```dx
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))

(fn/private second [(f (FnRef [i32/T i32/T]))] i32/T
  (get (apply f) second))

(fn/private use [
  (k (-> (FnRef [i32/T i32/T] :effects [(row E)]) i32/T :effects [(row E)]))
  (f (FnRef [i32/T i32/T]))] i32/T :effects [(call f)]
  (k f))

(fn run [] i32/T :effects [fetch]
  (use second (ref/values fetch)))
```

Here `E` covers the native function at position zero, so `use` can delegate the host call to `fetch`.
Writing `(row 0)` on the outer arrow and removing the inner binder gives the same contract.
For a callback returning no Wasm values, write `(FnRef [])`.
The checker validates every result slot separately.

#### Values in callback rows

A required helper parameter can take closures, native references and values in any order.
The value inputs, helper result and each callback’s inputs and results can use type variables or the following built-in types.

- Scalars include `unit/T`, `bool/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
- Numeric helpers can also use `v128/T` vectors and `i31/T` tagged integers.
- Text and buffers include `text/T`, `byte-array/T`, `immutable-byte-array/T`, `u16-array/T` and `immutable-u16-array/T`.

Value positions can also contain immutable records, enums and typed arrays built from these types.
An array declared with `array/type` qualifies if every element is data.
This includes packed arrays and mutable arrays of data, such as `(array/type Points (array/T Point))`.
All four [recursive array types](standard-library.md#arrays) qualify because their elements can only refer to arrays of the same type or, for nullable slots, hold null.
A nullable reference qualifies when its non-null type qualifies as data.
For example, a helper can transform `(Nullable Point)` when every field of `Point` contains data.
A nullable callback remains a callback input.
The checker follows all type arguments, fields and case payloads in the namespace declaring the contract.
A hidden representation, mutable field, expanding specialization or nested function prevents this proof.

```dx
(struct Point [(x i32/T)])
(fn/private use [(k (-> Point (-> Point Point) Point :effects [(row 1)]))
  (p Point) (f (-> Point Point))] Point
  :effects [(call f)]
  (k p f))
(fn run [(n i32/T)] i32/T :effects []
  (get (use (lambda [p g] (g p)) (new Point n)
    (lambda [p] (new Point (+ (get p x) 1)))) x))
```

Here `(run 41)` returns `42`.
The helper `k` can invoke its second argument, so `use` accounts for calling `f`.

Mutable and immutable arrays can nest.
For example, `(array/T (immutable-array/T i32/T))` qualifies even through an imported type alias.
An array of functions, erased references or unresolved type variables does not qualify.
Writing an element is a local operation, but a host call that computes its new value still counts toward the bound.

A vector or tagged integer carries numeric data without carrying a callback.
Widening a tagged integer to `eq/T` or `any/T` loses that guarantee.

```dx
(fn/private transform [(x v128/T) (f (-> v128/T v128/T))] v128/T (f x))
(fn/private use [(k (-> v128/T (-> v128/T v128/T) v128/T :effects [(row 1)]))
  (x v128/T) (f (-> v128/T v128/T))] v128/T
  :effects [(call f)]
  (k x f))
(fn twice [(n i32/T)] i32/T :effects []
  (i32x4/extract-lane (use transform (i32x4/splat n) (lambda [x] (i32x4/+ x x))) 2))
```

Here `(twice 3)` returns `6`.
Only the scalar input and result cross the host boundary.
A vector load from imported memory still requires permission to access that memory.

#### Passing text and buffers

Both mutable and immutable packed arrays of bytes or 16-bit words qualify because their elements cannot hold callbacks.
A host effect bound does not prohibit mutation of a buffer.

```dx
(fn/private transform [(x text/T) (f (-> text/T text/T))] text/T (f x))
(fn/private render [(k (-> text/T (-> text/T text/T) text/T :effects [(row 1)]))
  (f (-> text/T text/T))] text/T
  :effects [(call f)]
  (k "hello" f))
(fn greeting [] text/T :effects [] (render transform (lambda [s] s)))
```

Here the text occupies slot zero and the transformation occupies slot one.
The same contract works with `byte-array/T` in place of `text/T` and a packed literal such as `(byte-array/literal 104 105)` in place of `"hello"`.

#### Generic helper contracts

```dx
(fn/private (invoke A) [(f (-> A))] A (f))
(fn/private (use A) [(k (-> (-> A) A :effects [(row 0)])) (f (-> A))] A
  :effects [(call f)]
  (k f))
(fn yes [] bool/T true)
(fn three [] i32/T 3)
(fn run [] i32/T :effects []
  (if (use invoke yes) ((use i32/T) invoke three) 0))
```

Here `(row 0)` refers to the first input of `k`.
The bound `(call f)` lets `use` inherit the effects of its own second parameter.
Each call specializes the value type and the host row independently.
A bare type variable cannot be a row position.
If a generic result contains a callback, invoking it still requires proof of its effects.

The self-hosted compiler also accepts a name in the helper’s own signature.

```lisp
(fn (use A) [
  (k (-> (-> A :effects [(row E)]) A :effects [(row E)]))
  (f (-> A :effects [(row E)]))]
  A :effects [(row E)]
  (k f))
```

Inside `k`, the inner `E` refers to position zero of `k`.
Outside `k`, the outer `E` refers to position one of `use`, which is `f`.
Renaming the two inner occurrences together leaves the outer row unchanged.
A helper with local binders cannot draw permissions from an enclosing row by name.
A name can span several callback inputs within the same arrow.
Listing that name alongside a numeric row for one of those positions would grant the same permission twice and is rejected.

Use a generic type alias to share the contract between parameters in the self-hosted compiler.

```lisp
(type/alias (Helper A) (-> (-> A :effects [(row E)]) A :effects [(row E)]))

(fn (invoke A) [(f (-> A))] A (f))
(fn (use A) [(k (Helper A)) (f (-> A))] A :effects [(call f)]
  (k f))

(fn local [] i32/T 42)
(fn run [] i32/T :effects [] (use invoke local))
```

Here `Helper A` permits the supplied function to invoke its callback.
Any additional host import must appear in the alias body.
An import in the alias always refers to the declaration visible where the alias was defined.
Another namespace can forward the contract with `(type/alias (T A) (api/Helper A))`.
Use `dx type` on the alias name to inspect the expanded arrow and `dx definition` to find the declaration.

Use helper contracts with callback positions directly on checked parameters.
A typed local binding can use the same alias for a parameter or narrow the permissions of the original function.
An alias for a [result or standard option](#host-access-bounds) can declare fixed permissions.
Write a dependency on an enclosing parameter directly in the function’s return type.
Use fixed contracts on record fields and enum payloads as well.
The compiler rejects contract aliases inside arbitrary generic containers.

Pass a named function, an inline lambda or a locally bound lambda.
Only the lambda’s own parameter `f` receives the callback permission.
A call to a captured function still needs to fit the fixed imports on the helper.

In `extracted`, the same local helper receives a host-independent callback in `offline` and a reading callback in `online`.
Every use of `repeat` must pass the check at its own argument position.
Local aliases work too.
Any host call that initializes the binding still counts even if the receiver ignores the helper.

In `mixed`, the checker follows the direct call to `repeat` with `read` bound to `f`.
The call through `offline` still uses the declared row and needs no host imports.
The order of the two calls does not matter.

You can choose a helper with `if`, `select` or `match` before passing it to a checked parameter.
For example, `(offline (if flag repeat (lambda [(f (-> i32/T))] (f))))` checks both helpers against the same row.
The caller still accounts for host calls in the condition, guards and expressions that prepare either helper.
You can also call the chosen helper directly.
In `(let g (if flag repeat once) (g read))`, the checker follows both possible calls with `read` as the callback.
Passing `repeat` to `offline` elsewhere does not change the callback at this call site.
An unrelated escape can still produce an unresolved indirect call.

If every possible helper leaves a callback parameter unread, passing a lambda there does not require permission for its body.
This also applies when the callback is wrapped in one standard option.
For an unread parameter `(f (option/T (-> i32/T)) :optional)`, the call `(skip :f (lambda [] (read)))` needs no access to `read`.
An explicit `(variant _ Some (lambda [] (read)))` passed to a required option works the same way.
The checker follows named dX functions across imports, local lambdas and choices between them.
It needs a checked body for each target and applies this proof to [supported data types](#values-in-callback-rows) and callbacks over those types.
For example, `(let skip (lambda [(f (-> i32/T))] 0) (skip (lambda [] (read))))` needs no access to `read`.
Passing `(do (read) (lambda [] 0))` still calls `read` while preparing the argument.
A reference to `f` inside a nested closure counts as a read.
The checker still enforces explicit callback contracts independently of this rule.

For example, the following call returns the original point without reading from the host.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Point [(x i32/T)])
(fn/private skip [(p Point) (f (-> Point Point))] Point p)
(fn run [(n i32/T)] i32/T :effects []
  (get (skip (new Point n) (lambda [p] (new Point (read)))) x))
```

Changing the body of `skip` to `(f p)` requires `run` to allow `read`.

List each callback the helper may invoke on its outer arrow.
Count every input from zero, including scalars.

```dx
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)

(fn/private sample [(combine (-> (-> i32/T) i32/T (-> i32/T) i32/T :effects [(row 0) (row 2)]))] i32/T
  :effects [read tick]
  (combine read 3 tick))

(fn total [] i32/T
  :effects [read tick]
  (sample (lambda [left n right] (+ n (+ (left) (right))))))
```

Here `(row 0)` covers `left` and `(row 2)` covers `right`.
Position one is the integer `n`, so `(row 1)` would be an error.
Removing `(row 2)` would forbid invoking `right` even though `sample` allows `tick`.
Write each position once in any order.
Type queries list fixed imports first and sort positions numerically.

A typed local alias can restrict which callbacks a helper may invoke.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0) (row 1)]))] i32/T
  (k local read))
(fn root [] i32/T :effects []
  (let (safe (-> (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0)]) i32/T)) use
    (safe (lambda [x y] (x)))))
```

Here `safe` requires a helper that can invoke only its first callback.
The checker accepts `root` because that callback is `local`.
Changing `(x)` to `(y)` violates the alias contract.
The original `use` still accepts helpers that invoke either callback.
Each alias can remove permissions from the previous bound but cannot add a callback position or host import.

#### Receiver and forwarding types

You can also pass a receiver to a function that supplies the helper.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [read (row 0)]))] i32/T
  (k local))
(fn/private pass [(run (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T))] i32/T
  (run (lambda [x] (x))))
(fn root [] i32/T :effects []
  (let (forward (-> (-> (-> (-> i32/T) i32/T :effects [read (row 0)]) i32/T) i32/T))
    pass
    (forward use)))
```

Here `pass` promises to supply a helper that can invoke its callback.
The receiver `use` accepts that helper because it allows both the callback and a direct read.
The helper supplied by `pass` only invokes `local`, so `root` needs no host access.
Changing `(k local)` to `(k read)` makes `root` require `read`.

The alias `forward` requires a receiver that also accepts helpers with direct access to `read`.
Removing `read` from the type of `k` would make `(forward use)` fail while `(pass use)` would still work.
Removing `(row 0)` from the alias would allow a receiver that rejects the helper supplied by `pass`.
The checker rejects that alias at its definition, even if no one calls it.

Use `type/alias` to name each level of a checked call chain.
Here the handler can call the success callback with its supplied effects, while the error callback must be pure.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects []))
    i32/T :effects [(row E)]))
(type/alias Receiver (-> Handler i32/T))
(type/alias Forward (-> Receiver i32/T))

(fn/private use [(handle Handler)] i32/T
  (handle (variant _ Err (lambda [] 7))))

(fn/private pass [(run Receiver)] i32/T
  (run (lambda [task]
    (match task
      ((Ok f) (f))
      ((Err fallback) (fallback))))))

(test "named receivers preserve a pure fallback through a forwarder"
  (let/* [
    ((run Receiver) use)
    ((forward Forward) pass)]
    (= (forward run) 7)))
```

These receiver types work on parameters and local aliases of declarations.
The checker rejects them as return values, record fields and enum payloads because those uses would lose the input checks.

A function can also take `pass` itself as an argument.
Here `relay` chooses the receiver and the caller chooses the forwarder.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [read (row 0)]))] i32/T
  (k local))
(fn/private pass [(run (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T))] i32/T
  (run (lambda [x] (x))))
(fn/private relay [(f (-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T))] i32/T
  (f use))
(fn root [] i32/T :effects []
  (relay pass))
(fn inline [] i32/T :effects []
  (relay (lambda [r] (r (lambda [x] (x))))))
```

If you add `read` to the helper bound inside `pass`, the declaration of `relay` can no longer guarantee that its receiver accepts every helper `pass` might supply.
The diagnostic reports `callback input 0.0`.
Follow the zero-based positions from the outside in, first to the receiver and then to the helper it accepts.

The named and inline versions both return `3` without host access.
Each time `relay` calls the lambda, the checker follows the receiver it supplies at that call.
If a second receiver invokes the helper with `read`, both versions need permission for `read`.
A host call made through a captured binding also counts when the lambda runs.
Creating a fresh forwarding lambda on a recursive call can still leave an unresolved indirect call.

You can choose a forwarder with `if`, `select` or `match`.
The first checked use can supply the missing lambda parameter types for a local choice.

```dx
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  (k local))
(fn/private relay [(f (-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T))] i32/T
  (f use))
(fn root [(twice bool/T)] i32/T :effects []
  (let chosen
    (if twice
      (lambda [r] (r (lambda [x] (+ (x) (x)))))
      (lambda [r] (r (lambda [x] (x)))))
    (relay chosen)))
```

Here `(root true)` returns `6` and `(root false)` returns `3`.
Calling `relay` checks both possible forwarders.
If `relay` ignores its argument, the caller still needs permission for host calls made while choosing or constructing the forwarder.
For example, a call in a match guard counts even if the selected lambda never runs.

Write the rows only on the helper’s outer arrow.
The repeated row inside the callback in query output shows the inferred relationship.
Use `(call f)` for a named function’s own callback parameter and `dx effects` to inspect concrete callers.

Type queries can also infer a host row for a closure or native reference wrapped in consecutive standard options.
The helper and its callback can return [supported built-in values](#values-in-callback-rows).
Both can also take and return nested enums, immutable records and typed arrays.
For example, `(struct (Event A) [(value (option/T A))])` qualifies at `(Event i32/T)`.
The checker follows every type argument, field and case payload to a supported built-in value.
A mutable field or an opaque representation outside its defining namespace prevents this inference.
The checker examines up to 128 distinct record, enum or declared array types per input, result, error type or generic argument.
Repeated uses of the same specialization count once.
For example, callbacks of type `(-> tcp/Error i32/T unit/T)` and `(-> (result/T i32/T bool/T) unit/T)` can share a row with their respective helpers.
A recursive link to the same specialization adds no new fields.
For example, `(list/T i32/T)` qualifies because the tail returns to the same list type and the head carries an integer.
A single closure-bearing case prevents this inference even if the caller uses another case.
The checker also declines the proof if recursion keeps wrapping a type argument in a new constructor.
The option can be required, marked `:optional` or defaulted to `(variant _ None)`.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)
(fn invoke [(n i32/T) (f (option/T (-> i32/T)) :optional)] i32/T
  (match f ((Some callback) (+ n (callback))) ((None) n)))
(fn local [] i32/T 2)
(fn pure [] i32/T :effects [] (+ (invoke 20) (invoke 20 :f local)))
(fn host [] i32/T :effects [read] (invoke 1 :f read))
```

Querying `invoke` shows `(-> i32/T (option/T (-> i32/T :effects [(row 1)])) i32/T :effects [(row 1)])`.
The row marks the inner callback and retains the position of the outer parameter.
For a native reference, use `(option/T (FnRef i32/T))` as the parameter type, invoke it with `(apply callback)` and pass `:f (ref/func local)`.
The query then marks the payload as `(FnRef i32/T :effects [(row 1)])`.
For a generic helper, query its name at a call site where the callback inputs, callback result and helper result resolve to supported data types.
For example, an optional `(option/T (-> A A))` can show a row at both `i32/T` and `bool/T` calls while the declaration stays unannotated.
An `(option/T A)` parameter cannot acquire a callback row just because a caller passes a function.

The omitted argument contributes no host calls.
Supplying `local` also keeps the call pure while supplying `read` requires permission for that import.

An optional transform can also return the same record type it receives.

```dx
(import std/option)
(struct Point [(x i32/T)])
(fn (change A) [(value A) (f (option/T (-> A A)) :optional)] A
  (match f ((Some g) (g value)) ((None) value)))
(fn shift [(p Point)] Point (new Point (+ (get p x) 1)))
(fn run [] i32/T :effects []
  (get (change (new Point 41) :f shift) x))
```

Here `run` returns `42`.
Omitting `:f shift` returns the original point and gives `41`.
Querying `change` at this call shows the same `(row 1)` on the callback and the helper.
If a record contains a function, the checker must still account for invoking that function separately.

Required native references and closures can contribute separate rows in the same signature.
A call through an unresolved callback or a mutable field can leave the arrow unannotated.
An unannotated arrow gives no guarantee of host independence.
When a helper ignores an unrestricted callback, `dx type` can show `:effects []` on the helper while leaving the callback arrow unannotated.
If the helper only calls a host import such as `read`, its own row shows `:effects [read]`.
Each call through a local alias of an imported helper specializes the row independently.

For a factory, read the outer arrow for creation and the inner arrow for invocation.
For example, `(-> (-> i32/T :effects [read]) :effects [open])` allows the factory to call `open` and the returned closure to call `read`.
Discarding the closure skips its invocation.
An empty outer row says nothing about the effects of a returned callback whose own arrow is unannotated.

For a generic helper that invokes a callback and calls a static trait method, query the helper name at the call site.
With supported built-in type arguments, `dx type` can include imports from the selected trait implementation.
For example, one specialization can show `:effects [(row 0)]` while another shows `:effects [read (row 0)]`.
The declaration can still show a plain arrow when it needs a type argument to resolve the method.

Each `(call f)` must name a distinct parameter whose type is a function such as `(-> A B)` or `(FnRef A B)`, optionally wrapped in consecutive `option/T` layers.
Aliases work as well.
An unconstrained type variable alone cannot establish that the payload is callable.
A local binding that shadows `f` receives no permission from the parameter.
When a bounded caller forwards its own callback it can declare the corresponding parameter in its own bound.
These annotations describe a named function’s body and leave the function type and Wasm signature unchanged.

When you read a callback from an immutable array literal, a literal index selects just that position.
A computed index includes all possible targets, even when you know the runtime value.
Calls made while building the array or evaluating the index always count.
Mutable array reads can leave an indirect call unresolved.

For an immutable array parameter, `dx effects` identifies the selected callback with its zero-based index.
For example, `second` below reports `(callback "xs" (index 1) (path "second"))`.
Its type shows `(row (immutable-array/get 0 1))`, where `0` identifies the first parameter and `1` selects the second element.
Write `(call (immutable-array/get xs 1))` in the helper’s bound to permit exactly that slot.
Use a literal index from `0` through `2147483646` and list each permitted slot once.
A computed index into an unknown array leaves the call unresolved even if the bound names several positions.
The permission covers invocation only and gives no guarantee about the array length.

```dx
(fn second [(xs (immutable-array/T (-> i32/T)))] i32/T
  :effects [(call (immutable-array/get xs 1))]
  (apply (immutable-array/get xs 1)))

(test "only the second callback runs"
  (= 42 (second (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42)))))
```

An immutable field can precede the index, as in `(row (immutable-array/get (get 0 items) 1))`.
If a helper returns a closure that invokes this callback, the row appears on the returned arrow.
Host calls made while constructing the closure belong to the helper itself.

```dx
(struct Box [(items (immutable-array/T (-> i32/T)))])
(fn save [(box Box)] (-> i32/T :effects [(call (immutable-array/get (get box items) 1))])
  :effects []
  (lambda [] (apply (immutable-array/get (get box items) 1))))

(test "a returned callback reads the selected slot"
  (let items (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42))
    (= 42 (apply (save (new Box items))))))
```

When a helper receives both the array and a literal index, the checker follows the index through unchanged parameter references.
Named arguments use their parameter positions even when written out of order.
An immutable copy such as `(let copy key (apply (immutable-array/get xs copy)))` preserves the same slot.
A new binding that shadows `key` uses its own initializer.
Two calls on the same array can therefore have different host effects.
Computing a new index such as `(+ key 0)` makes the checker consider every slot again.

```dx
(fn run [(xs (immutable-array/T (-> i32/T))) (key i32/T)] i32/T
  (apply (immutable-array/get xs key)))

(fn first [(xs (immutable-array/T (-> i32/T)))] i32/T
  :effects [(call (immutable-array/get xs 0))]
  (run :key 0 :xs xs))

(test "a forwarded literal selects only the first callback"
  (= 42 (first (immutable-array/literal (-> i32/T) (lambda [] 42) (lambda [] (trap))))))
```

A local lambda can also capture the array and take just the index.
When `if`, `select` or `match` chooses between these lambdas, the checker includes the selected slot from each possible array.
The condition and guards contribute their own effects.
If one alternative does not use an index parameter to select a callback, the checker can include every slot.
Calls made while setting up the closure still count even if the selected callback is pure.
If the lambda escapes through a returned record, the checker includes all possible slots.

```dx
(test "a local helper selects a callback from its captured array"
  (let/* [
    (items (immutable-array/literal (-> i32/T) (lambda [] (trap)) (lambda [] 42)))
    (pick (lambda [(key i32/T)] (apply (immutable-array/get items key))))]
    (= 42 (pick 1))))
```

A generic lookup can forward a literal index unchanged and return the selected callback inside `Some`.
An out-of-range lookup contributes no callback invocation through the missing slot.
The checker still accounts for calls written in match arms, including a fallback in the `None` arm.

```dx
(import std/immutable-array :as fixed)

(fn choose [(other (-> i32/T))] i32/T :effects []
  (let items (fixed/literal (-> i32/T) (lambda [] 42) other)
    (match (fixed/maybe-get items 0)
      ((Some f) (f))
      ((None) 0))))

(test "safe lookup leaves the unselected callback alone"
  (= (choose (lambda [] (trap))) 42))
```

`immutable-array/repeat` evaluates the initializer once, even for a length of zero.
Repeating a lambda stores the closure and leaves its body for a later call.
A literal length lets the checker rule out calls beyond the end of the array.
With a computed length it assumes the requested element may exist.

```dx
(import/fn read "env" "read" [] i32/T)

(fn first [] i32/T :effects []
  (let items (immutable-array/literal (-> i32/T) (lambda [] 42) (lambda [] (read)))
    (apply (immutable-array/get items 0))))
```

Here `first` can declare an empty bound because only the second callback calls `read`.
An out-of-range access traps before invoking a callback.
An empty host bound gives no guarantee against traps.

The same selection rules apply inside a returned lambda.
Here `choose` has an empty construction bound and the returned function inherits only the row of `first`.
Moving the array outside the lambda would move its initialization to construction time.

```dx
(fn choose [(first (-> i32/T)) (second (-> i32/T))] (-> i32/T) :effects []
  (lambda []
    (let items (immutable-array/literal (-> i32/T) first second)
      (apply (immutable-array/get items 0)))))

(test "the returned closure selects the first callback"
  (= (apply (choose (lambda [] 42) (lambda [] 0))) 42))
```

A helper can also invoke a callback stored in an immutable field of a record parameter.
Use `(call (get h run))` to name an immutable field without a declared bound.
For a field with its own bound, list its permitted imports instead.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T)) (other (-> i32/T))])

(fn invoke [(h Hooks)] i32/T :effects [(call (get h run))]
  (apply (get h run)))

(fn answer [] i32/T 42)
(fn local [] i32/T :effects [] (invoke (new Hooks answer read)))
(fn host [] i32/T :effects [read] (invoke (new Hooks read answer)))
```

Here `local` stores `read` in `other` and never calls it.
Changing the body of `invoke` to call `other` would require its own `(call (get h other))` entry.
List both entries if the helper may call either field.

Put the same permission on a returned callback when the field is read later.
Creating the closure below is pure.
Invoking it charges the caller for `run` alone, even if `other` holds a host import.

```dx
(struct Hooks [(run (-> i32/T)) (other (-> i32/T))])

(fn delay [(h Hooks)] (-> i32/T :effects [(call (get h run))]) :effects []
  (lambda [] (apply (get h run))))

(test "a delayed read selects the granted callback"
  (= (apply (delay (new Hooks (lambda [] 42) (lambda [] (trap))))) 42))
```

In `dx type`, the returned bound reads `(row (get 0 run))` because `h` is parameter zero.
Use the parameter name and `call` when writing this permission explicitly.
You can omit the bound on the returned arrow when the helper returns an immutable field or forwards its arguments to that field.
For example, both functions below infer the same dependency on `run`.

```dx
(struct Hooks [(run (-> i32/T))])

(fn extract [(h Hooks)] (-> i32/T) :effects []
  (get h run))

(fn delay [(h Hooks)] (-> i32/T) :effects []
  (lambda [] (apply (get h run))))

(test "both forms defer the selected callback"
  (let h (new Hooks (lambda [] 42))
    (and (= (apply (extract h)) 42) (= (apply (delay h)) 42))))
```

Every field along the path must be immutable.
If any branch returns an unknown callback, the checker leaves the returned arrow unannotated.

Each field can hold a function, a native function reference or either wrapped in consecutive `option/T` layers.
A field can also hold a standard result with a callback in either or both cases, directly or inside consecutive standard options.
An unqualified `(call (get box task))` covers both callbacks in that field.
A known data case or absent option contributes no callback calls.

```dx
(import std/result)

(struct Task [(action (result/T i32/T (-> i32/T)))])
(struct Request [(task Task)])

(fn/private run [(request Request)] i32/T
  :effects [(call (get (get request task) action))]
  (match (get (get request task) action)
    ((Ok value) value)
    ((Err recover) (recover))))

(test "a nested field can supply a recovery callback"
  (= (run (new Request (new Task (variant _ Err (lambda [] 7))))) 7))
```

Append `Ok` or `Err` to grant only the callback in that case.
The helper below can invoke the recovery callback.
Omitting the optional field in a named initializer supplies `None`.
Calling the success callback would fail the check even if every caller supplied a pure function.

```dx
(import std/option)
(import std/result)

(struct Box [(task (option/T (result/T (-> i32/T) (-> i32/T))) :optional)])

(fn/private recover [(box Box)] i32/T
  :effects [(call (get box task) Err)]
  (match (get box task)
    ((Some (Err retry)) (retry))
    (_ 0)))

(test "a case grant permits only recovery"
  (and
    (= (recover (new Box {})) 0)
    (= (recover (new Box {task (variant _ Ok (lambda [] (trap)))})) 0)
    (= (recover (new Box {task (variant _ Err (lambda [] 7))})) 7)))
```

The selected case must carry a callback.
Listing both cases individually is equivalent to granting the entire field.
The checker rejects repeated cases and overlaps with a whole-field grant.

For a nested callback, write a `get` for each field from the parameter to the callback.
Every field on the path must be immutable and visible in the declaring namespace.
The caller must still cover any host calls made by the supplied callback.

A caller can pass a known callback through an optional parameter.
The checker follows the payload of `option/T` into a direct `Some` binding, including when another helper forwards the option.

```dx
(import std/option)

(fn run [(ready (option/T (-> i32/T)) :optional)] i32/T :effects [(call ready)]
  (match ready
    ((Some notify) (notify))
    ((None) 0)))

(fn local [] i32/T 42)

(fn example [] i32/T :effects []
  (+ (run) (run :ready local)))
```

Write `(call ready)` using the parameter name, even though the pattern binds the callback as `notify`.
The report for `run` lists a dependency on `ready`.
The report for `example` is `(effects)` because the first call omits the callback and the second invokes a local function.
An explicit `None` and `Some` on an ordinary option parameter work the same way.
Passing a host import requires covering it in the caller’s bound.
An unknown payload still leaves an unresolved call.
The checker visits guards and other operations in every potentially reachable arm even when the callback is absent.

In the self-hosted compiler, a required callback and an optional callback can share a named row.

```lisp
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)

(fn run [
  (first (-> i32/T :effects [(row E)]))
  (hook (o/T (-> i32/T :effects [(row E)])) :optional)]
  i32/T :effects [(row E)]
  (+ (first) (match hook ((Some f) (f)) ((None) 0))))

(fn local [] i32/T 42)
(fn offline [] i32/T :effects [] (run local))
(fn online [] i32/T :effects [read] (run local :hook read))
```

Omitting `hook` leaves only the effects of `first`.
Using `:default (variant _ None)` also permits omission but requires the full option when supplied.
A local function value takes the full option positionally, as in `(let h run (h local (variant o/T Some read)))`.
A host call in the `None` arm still needs its own entry in the helper’s bound.
A returned closure can refer to the same row without granting permission to call either input during construction.

The checker follows immutable callback fields through local aliases and calls to named helpers.
When a recursive call swaps the callbacks, the checker follows the new field assignments too.
It uses the field’s declaration even when named initializers appear in a different order.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(first (-> i32/T)) (second (-> i32/T))])

(fn local [] i32/T 42)

(fn invoke [(hooks Hooks)] i32/T
  (apply (get hooks first)))

(fn run [] i32/T :effects []
  (let hooks (new Hooks {second read first local})
    (invoke hooks)))
```

Here `run` passes a record to `invoke`, which calls `local`.
Querying `run` returns `(effects)`.
Querying `invoke` on its own returns `(effects (callback "hooks" "first" (path "invoke")))`.
Selecting `second` instead would require `:effects [read]`.
Putting `(do (read) local)` in either initializer also requires `read` because construction evaluates both fields.
The checker also follows callbacks inside other records when every link is immutable.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (-> i32/T))])
(struct (Box A) [(value A)])

(fn (box A) [(item A)] (Box A) (new Box item))

(fn invoke [(outer (Box (Box Hooks)))] i32/T
  :effects [(call (get (get (get outer value) value) run))]
  (let inner (get outer value)
    (apply (get (get inner value) run))))

(fn run [(f (-> i32/T))] i32/T :effects [(call f)]
  (invoke (box (box (new Hooks f)))))

(fn sample [] i32/T :effects [read] (run read))
```

Querying `invoke` reports `(callback "outer" "value" "value" "run" (path "invoke"))`.
The local name `inner` does not appear in the report.
Here the two boxes have different concrete types, so the checker can follow both fields to `f`.
A mutable link can change through another reference, even if `run` never writes to it.
Calling through such a link or an unknown record leaves an unresolved call.
A finite path can select the same field more than once.
A recursive helper that keeps following the same link can leave a call unresolved.

A `match` can invoke a callback stored in a known enum case.
The checker follows the case and payload position through immutable records and named factories.
For nested constructors, it checks each payload by position and uses the first arm that is certain to match.
For `{task (Run f)}` it follows the immutable field named `task` regardless of the order of fields in the initializer or pattern.
A mutable field may have changed since construction, so its initial value cannot rule out a fallback.
For example, a known `(Mail (Run local))` can exclude a host fallback after a `(Mail (Run f))` pattern.
A literal `:when false` excludes the arm body from inferred host calls even if the input is unknown.
The arm still has to type-check.
For example, `(match flag (_ :when false (read)) (_ 3))` needs no permission for `read`.
A literal `:when true` still requires its pattern to match.
If the pattern accepts every input, the checker excludes all later arms from inferred host calls.
For example, `(match flag (true 1) (_ :when true 3) (_ (read)))` needs no permission for `read`.
A command drops the unused `read` import if this is its only reference.
A guard can run setup before returning a known boolean.
For example, `(match flag (_ :when (do (tick) false) (read)) (_ 3))` needs permission for `tick` alone.
The command still calls `tick` and omits `read` if it has no other use.
Negation with `!` or `bool/!` reverses a known guard result.
For example, `(match flag (_ :when (! (do (tick) false)) 3) (_ (read)))` also needs permission for `tick` alone.
A return in the setup can bypass the negation.
The effect checker counts calls in `and` and `or` through the first operand that prevents further evaluation.
For example, `(and flag (do (tick) false) (read))` needs permission for `tick` alone.
Every operand still has to satisfy its type and callback contracts.
The eager `select` checks host calls in both values.

A short-circuit expression can have a known result even when one operand is unknown.
For example, `(and flag (do (tick) false))` cannot select the arm body, but the guard calls `tick` when `flag` is true.
A trap or return in an evaluated operand still takes effect.
A guard with an unresolved result or an unknown nested case can keep the fallback reachable.
When the pattern itself cannot match, its guard never runs.
The checker keeps earlier uncertain arms and stops at the first arm that must run if reached.
If the input can only be `Left` or `Right`, separate unconditional arms for those cases exclude a later fallback.
A pattern that can reject the payload keeps the fallback possible for that case.
An alias or `:or` pattern in a later arm sees only cases that can reach it.
For example, after `((Left _) :when true local)`, only `Right` supplies `f` in `((:or (Left f) (Right f)) (f))`.
A computed guard can still reject a matching pattern.
Calls used to construct the message still count.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hook [(run (FnRef i32/T))])
(enum Convert (Skip) (Use Hook))
(struct Spec [(convert Convert)])

(fn local [] i32/T 42)

(fn invoke [(spec Spec)] i32/T
  (match (get spec convert)
    ((Skip) 0)
    ((Use {run f}) (apply f))))

(fn clean [] i32/T :effects []
  (invoke (new Spec (variant Convert Use (new Hook (ref/func local))))))

(fn host [] i32/T :effects [read]
  (invoke (new Spec (variant Convert Use (new Hook (ref/func read))))))
```

The same `invoke` helper calls `local` for `clean` and `read` for `host`.
Querying `invoke` without a caller leaves the callback unresolved.
The nested pattern binds `f` to the immutable `run` field before the guard and body are checked.
The checker also follows `:as` aliases and matches fields by declaration regardless of their written order.
Without a declared field bound, a mutable field or a missing callback source leaves the call unresolved.
A known `Skip` cannot supply a callback to `Use`.
The checker still visits all initializers, reachable guards and reachable arm bodies for other effects.

An `:or` pattern can bind the same callback name from different fields.
Here `First` selects `left` and `Second` selects `right`.
The guard calls only the selected callback.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)
(type/alias Hook (option/T (-> i32/T)))
(struct Hooks [(left Hook :optional) (right Hook :optional)])
(enum Action (First Hooks) (Second Hooks))

(fn local [] i32/T 42)

(fn invoke [(x Action)] i32/T
  (match x
    ((:or (First {left (Some f)}) (Second {right (Some f)})) :when (= (f) 42) 1)
    (_ 0)))

(fn clean [] i32/T :effects []
  (invoke (variant Action First (new Hooks {left local right read}))))
(fn host [] i32/T :effects [read]
  (invoke (variant Action Second (new Hooks {left local right read}))))
(fn skip [] i32/T :effects []
  (invoke (variant Action Second (new Hooks {left read}))))
```

The checker matches names even if their positions differ between alternatives.
An `:as` binding preserves the nested pattern and makes the matched value available alongside its parts.
When the constructor tags establish which `:or` alternative matches first, only its bindings supply callback targets.
For example, `(:or (Mail (Run f) _) (Mail _ (Run f)))` uses the left callback when both tasks are runnable.
When several alternatives remain possible, the report includes the union of their callback targets.
A guaranteed match rules out later alternatives even when an earlier alternative is uncertain.
A guard that can reject the selected binding keeps the next arm reachable.
Any unknown callback among them keeps the call unresolved.

You can bind the whole record when the alternatives use the same field.
Here `h` refers to either payload and the checker follows `run` through the field read.
Only `First` and `Second` can supply a callback.
The `Skip` case needs no host access.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Hook [(run (-> i32/T)) (unused (-> i32/T))])
(enum Action (First Hook) (Second Hook) (Skip))
(fn local [] i32/T 42)
(fn invoke [(x Action)] i32/T
  (match x
    ((:or (First h) (Second h)) (apply (get h run)))
    ((Skip) 0)))
(fn clean [(flag bool/T)] i32/T :effects []
  (invoke
    (if flag
      (variant Action First (new Hook local read))
      (variant Action Skip))))
(fn host [(flag bool/T)] i32/T :effects [read]
  (invoke
    (if flag
      (variant Action First (new Hook local read))
      (variant Action Second (new Hook read local)))))
```

If either possible payload has an unknown `run` callback, the checker cannot verify the call.
For example, if `First` carries an unknown record and `Second` supplies `read`, the report includes both an unresolved call and the import of `read`.
The same rule applies to a call in a guard.

A named function can return a callback directly.
Passing it through a generic identity function preserves the original dependency.
Here `keep` needs no host access and `run` needs permission to call `f`.

```dx
(fn (keep A) [(x A)] A :effects [] x)
(fn run [(f (-> i32/T))] i32/T :effects [(call f)]
  (apply (keep f)))

(fn answer [] i32/T :effects []
  (run (lambda [] 42)))
```

A generic function can also call a named factory and return its callback.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn/private (produce A) [(make (-> A))] A :effects [(call make)] (make))

(fn offline [] i32/T :effects []
  (let _ (produce host) (apply (produce safe))))
(fn online [(flag bool/T)] i32/T :effects [read]
  (apply (produce (if flag safe host))))

(fn/private wrap [(f (-> i32/T))] (-> i32/T)
  (produce (lambda [] f)))
(fn both [] i32/T :effects [read]
  (+ (apply (wrap local)) (apply (wrap read))))
```

Creating the callback in `offline` never invokes `read`.
The checker accounts for any calls made inside the factory even if the caller discards its result.
Invoking the result in `online` requires permission for both possible targets.
An unknown factory in either branch leaves the indirect call unresolved.

The zero-argument lambda in `wrap` returns the callback captured at each call site.
Only the second invocation in `both` reads from the host.
The checker also follows direct application such as `(apply (apply (lambda [] read)))`.
An early return can bypass the final expression, so the checker leaves that factory’s result unresolved unless a checked contract supplies the bound.

An inline mapper passed to a generic helper can invoke its callback argument or return it unchanged.
For example, `(result/map-error value (lambda [f] (do (f) saved)))` invokes the original error callback during conversion and returns the captured callback in `Err`.
The checker can use the argument supplied by the helper when every read of the mapper is a direct call.
You can save the mapper in a local binding and pass it through immutable aliases to `result/map-error` or `try/result` with `:map-error`.
Each call supplies its own input.
For example, passing the same identity mapper a local function and then a host import preserves two distinct returned targets.
If the mapper escapes, the checker cannot assume that later calls will receive the same argument.

A lambda can also return an enum containing callbacks.
For example, `(result/or-else value (lambda [f] (do (f) (variant _ Err saved))))` invokes `f` during recovery and returns `saved` in the new error.
The caller needs permission for `saved` when it invokes the error callback.
The same analysis works with `result/and-then` and with a user-defined generic helper.
Matching a case selects the callbacks at the corresponding payload positions.
The checker can lose precision for early returns and paths that revisit a recursive type.

A parameterized helper can choose which factory to call.
The checker follows a zero-argument factory through the helper’s parameters and aliases.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn safe [] (-> i32/T) local)
(fn host [] (-> i32/T) read)
(fn/private (use A) [(k (-> (-> A) (-> A) A :effects [(row 0) (row 1)])) (x (-> A)) (y (-> A))] A
  :effects [(call x) (call y)]
  (k x y))
(fn offline [] i32/T :effects []
  (apply (use (lambda [x y] (x)) safe host)))
(fn online [] i32/T :effects [read]
  (apply (use (lambda [x y] (y)) safe host)))
```

Both factories can run without host access.
Only `online` invokes the returned host function.
If a factory itself calls `read`, its invocation needs permission even when the caller discards the result.

A lambda passed to a generic helper can return a record with callbacks in immutable fields.
The checker follows nested records and enum payloads constructed inside the lambda.
For example, matching the field of a returned box containing `(variant Action Some (new Hook f))` preserves the target of `f` in the hook.
A mutable field anywhere along the selected path can make the call unresolved.
For example, if `visit` applies its second argument to its first, `(visit read (lambda [f] (new Pair f local)))` stores `read` in the first field and `local` in the second.
Named initializers preserve the same targets when written in a different order.
A mutable field can change through an alias, so the checker keeps an unbounded call through it unresolved.
The immutable sibling keeps its own target.

Returning `(get box task)` copies the current callback.
Returning `(lambda [] (apply (get box task)))` captures the box and reads its field when the closure runs.
If the caller replaces `task`, the copy still calls the old function and the closure calls the replacement.
Neither form invokes the callback during construction.
A checked field bound applies to every replacement.
Without one, the checker leaves invocation through a mutable field unresolved.

A field receiver can also perform host calls.
In `(lambda [] (apply (get (do (mark) box) run)))`, each invocation calls `mark` before the selected callback.
Discarding the closure calls neither.
Returning `(get (do (mark) box) run)` instead calls `mark` once during construction, even if the caller discards the callback.

A lambda can also return its record or enum argument unchanged or wrap it in a new value.
For example, `(visit (new Pair read local) (lambda [p] (new Box p)))` preserves both callbacks in the boxed pair.
Selecting a field inside the lambda works too.
With the same input, `(lambda [p] (get p right))` returns `local`.
The checker resolves the path separately for every call, including repeated uses of a saved lambda.

A final `match` inside the lambda can pick a callback from the supplied enum case.
For example, `(lambda [a] (match a ((Some p) (get p left)) ((Skip) local)))` returns the left callback for `Some` and the local function for `Skip`.
The checker also follows a local alias of the argument and record destructuring in the payload.
If several cases can reach the helper, the caller needs permission for every possible returned callback it invokes.
Guards, payload patterns that can fail and unknown inputs still require conservative checking.

A named factory can return a record with an immutable callback field.
The checker follows a final `new` through enclosing `let` bindings and calls to other named factories.
It resolves callback arguments separately at each call site.
For example, `iter/scan` allocates an accumulator and returns the iterator produced by `iter/map`.

```dx
(import std/iter)
(import/fn read "env" "read" [] i32/T)

(fn double [(x i32/T)] i32/T (+ x x))
(fn sample [(x i32/T)] i32/T (+ x (read)))

(fn sum [(f (-> i32/T i32/T))] i32/T :effects [(call f)]
  (let items (iter/map (iter/range 0 10) f)
    (iter/fold items 0 (lambda [total item] (+ total item)))))

(fn local [] i32/T :effects [] (sum double))
(fn host [] i32/T :effects [read] (sum sample))
```

Here `local` returns 90 without calling the host.
The transform in `host` calls `read` once per element.
A final `new` can store a lambda in an immutable field without running it.
The checker charges setup expressions to the factory and the lambda body to the caller that invokes the field.
For example, this function can return a stream without calling the host.

```dx
(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)

(fn build [] (iter/T i32/T) :effects []
  (iter/map (iter/range 0 2) read))
```

The first `(iter/next (build))` calls `read` with `0`.
An inline transform such as `(lambda [x] (read x))` works the same way when the factory uses it only inside the stored lambda.
You can save the transform in a local binding or pass it through an immutable alias.

A factory can also return a list with a deferred head using `(variant _ Link (lambda [] (k 3)) (list/empty))`.
The same rule applies to `(list/prepend (lambda [] (k 3)) (list/empty))` because the helper stores its first argument unchanged.
Discarding the list leaves `k` uncalled.
Matching the list and invoking its head requires the effects of `k`.
Calls that build the tail still run when constructing the list.
For a known finite list, invoking the callback returned by `(list/head (list/tail tasks))` requires only the second callback’s permissions.
You can repeat `list/tail` to reach later elements.
Calling a callback from an unknown tail can still produce an unresolved indirect call.

A step such as `(lambda [sum f] (+ sum (f)))` in `(list/fold tasks 0 step)` uses the effects of the callbacks it invokes.
An empty list never invokes the step.
A step that counts items without calling them needs no permission for the stored callbacks.
The same rules apply to `list/for-each`.

Reversing a known finite list preserves the permissions of each callback at its new position.
For example, if `tasks` contains a host import followed by a local function, invoking the head of `(list/reverse tasks)` only needs the local function’s permissions.
Invoking the next element still requires the import.
A fold that prepends each callback to its accumulator behaves the same way.
Calls that build the list still count even if you discard the result.

For known groups, `list/concat` preserves the same callback order and permissions as a chain of `list/append` calls.
Empty groups contribute no elements.
If a group of unknown length precedes the position you invoke, the checker may be unable to prove which callback runs.

The checker follows a transform such as `(list/map tasks (lambda [f] (f)))` through the fold that builds the result.
A predicate in `list/any`, `list/all` or `list/filter` can also invoke each callback it receives.
A permission must cover all calls that are possible across inputs, even when one execution stops early.

When `list/find` returns an optional callback, the predicate and the caller can invoke it independently.
Inspecting a position without calling the element and discarding the result needs no permission for that element.
Calling the selected function must cover all possible matches known to the checker.
The checker can follow a known finite tail but may reject an indirect call through an unknown tail.

```dx
(import std/iter)
(import/fn read "env" "read" [i32/T] i32/T)

(fn build [] (iter/T i32/T) :effects []
  (let/* [
    (source read)
    (step (lambda [(x i32/T)] (source x)))
    (alias step)]
    (iter/map (iter/range 0 2) alias)))
```

The closure keeps the original `source` even if a later binding shadows it.
Calling `(step 9)` during setup would require `read` in the bound on `build`.
A wrapper can copy the transform and reorder arguments when its final call forwards the transform to the factory.
The transform can also be captured inside a lambda passed to the factory.
For example, `iter/scan` saves a running total and applies the step when an item is available.

```dx
(import std/iter)
(import std/option)
(import/fn update "env" "update" [i32/T i32/T] i32/T)

(fn totals [] (iter/T i32/T) :effects []
  (iter/scan (iter/range 0 2) 5 (lambda [total item] (update total item))))

(fn first [] (option/T i32/T) :effects [update]
  (iter/next (totals)))
```

Here `first` calls `update` with `5` and `0`.
Computing the initial total with a host call would require permission on `totals`.
The checker still needs a conservative bound if the receiver can invoke the lambda during setup or the field is mutable.
An early return or a cycle of factory calls can leave a field unresolved.

When an `if` or a guarded `match` returns a record, the checker combines the possible callbacks for each immutable field separately.
For enums it keeps the possible callbacks separate by case.
A branch that produces `Skip` contributes no callback to the `Use` arm.
Here `clean` never invokes the import stored in `unused`, while `host` needs permission for both possible values of `run`.

```dx
(import/fn read "env" "read" [] i32/T)
(import/fn write "env" "write" [] i32/T)
(struct Hook [(run (-> i32/T)) (unused (-> i32/T))])
(enum Action (Use Hook) (Skip))
(fn local [] i32/T 42)
(fn invoke [(action Action)] i32/T
  (match action
    ((Use {run f}) (f))
    ((Skip) 0)))
(fn clean [(flag bool/T)] i32/T :effects []
  (invoke
    (if flag
      (variant Action Use (new Hook local read))
      (variant Action Skip))))
(fn host [(flag bool/T)] i32/T :effects [read write]
  (invoke
    (if flag
      (variant Action Use (new Hook read local))
      (variant Action Use (new Hook write local)))))
```

If another branch can produce `Use` with an unknown `Hook`, the checker cannot verify the call to `f`.
A mutable `run` field also leaves the call unresolved.

A helper can pass its callback through a chain of iterator factories.
This one sums the running totals of two consecutive ranges.

```dx
(import std/iter)
(import/fn read "env" "read" [] i32/T)

(fn joined [(step (-> i32/T i32/T i32/T))] i32/T :effects [(call step)]
  (let/* [
    (first (iter/range 1 3))
    (second (iter/range 3 5))
    (totals (iter/scan (iter/chain first second) 0 step))]
    (iter/fold totals 0 (lambda [sum item] (+ sum item)))))

(fn local [] i32/T :effects [] (joined (lambda [sum n] (+ sum n))))
(fn host [] i32/T :effects [read] (joined (lambda [sum n] (+ (+ sum n) (read)))))
```

The local sum is 20.
When `read` returns 1 on each of four calls, the running totals are 2, 5, 9 and 14 so the host-backed sum is 30.

For a concrete receiver, the checker follows the selected trait implementation, including an explicit default when there is no override.
It also tracks callbacks passed as method arguments.

```dx
(import std/text)

(trait Edit (edit [Self] text/T))
(impl Edit text/T (edit change))

(fn change [(s text/T)] text/T
  (text/replace s "a" "b"))

(fn run [(s text/T)] text/T :effects []
  (method Edit edit s))
```

Here the compiler checks `change` because the receiver is `text/T`.
If `change` reads a file, the error path starts with `run -> change`.
Concrete type arguments travel through generic calls, recursive helpers and named callbacks.
For example, a bounded caller can use `array/upper-bound` on integers because the checker can resolve the comparison for that call.
An annotation on a generic function itself must still hold for every allowed specialization.
A receiver whose implementation still depends on a type variable remains unresolved.

For a concrete record or enum, the checker follows derived equality, hashing and ordering through each field and case payload.
For example, comparing two points with integer coordinates needs no host access.

```dx
(import std/equal)

(struct Point [(x i32/T) (y i32/T)] :derive [equal/Eq])

(fn same-point [(a Point) (b Point)] bool/T :effects []
  (equal/same a b))
```

A custom field comparison that calls the host makes the derived comparison fail the check.
The compiler checks every field even when a mismatch in an earlier field could end a particular comparison.
A field can have host-independent equality and a hash function that calls the host.
The checker considers only the operations the program requests.

For a derived record default the checker follows the default methods of required fields without written defaults.
An optional field starts empty and a written literal or enum case bypasses the field type’s default method.
Derived display and JSON methods also inherit host access from the methods they call.
A derived enum value list only constructs cases, while an explicit implementation must pass the same checks as any other method.

The checker inspects branches before dead code elimination, even when they might never execute.
Without a declared callback result bound this includes nested lambda bodies.
It rejects unlisted host calls, access to imported resources, unresolved callback calls, indirect table calls, unresolved trait methods and continuation transfers.
A callback extracted from an enum payload or another data structure may still be unresolved.
Local mutation, traps and nontermination are allowed.
The bound covers the named function's body and its calls.
It neither restricts startup or other exports nor grants a capability at runtime.
Keep the host sandbox in place.

### Inferred private results

Write `_` for a private helper’s entire result type or for individual parts of that type.
Keep the parameters typed.
The compiler uses the body, including explicit returns, to determine the result.
A caller can appear earlier in the file.
Call arguments and expected results at use sites cannot supply missing information.

```dx
(fn/private twice [(x i32/T)] _ (increment (increment x)))
(fn/private increment [(x i32/T)] _ (+ x 1))

(test "forward calls use inferred results"
  (= (twice 40) 42))
```

The written part of a result annotation gives the body context.
Here `option/T` identifies the owner of both variants.
The payload of `Some` supplies the missing item type for both the early return and the final expression.

```dx
(import std/option)

(fn/private (keep-if A) [(keep bool/T) (item A)] (option/T _)
  (if keep (variant _ Some item) (return (variant _ None))))

(test "the item type comes from the helper body"
  (and (= (option/value-or (keep-if true 42) 0) 42)
    (option/value-or (keep-if false false) true)))
```

For an array result, an explicit return and the final expression can supply each other’s element type.
This works with both `_` and `(array/T _)` as the private result.
If every exit produces an empty array with an unknown element type, write the type on the result or one literal.

```dx
(fn/private (collect-if A) [(keep bool/T) (item A)] (array/T _)
  (if keep (return (array/literal _ item)) (array/literal _)))

(test "an early return determines the empty array type"
  (and (= (array/get (collect-if true 42) 0) 42)
    (= (array/length (collect-if false true)) 0)))
```

Each hole is independent.
In `(result/T _ _)`, a single `Ok` payload leaves the error type unknown.
Supply it explicitly, for example `(result/T _ text/T)`, or return an error in another branch.
Use `./dx type FILE LINE COLUMN` on a hole to see its individual type.

A [generic private helper](types.md#generic-functions) can use its type parameters and their trait bounds to infer the result.
Write a result type on public functions and explicitly exported helpers.
Give enough helpers in a recursive group explicit results to break each cycle.
A body such as `(trap)` provides no result evidence.

### First-argument pipelines

Use `|>` to read a chain of function calls in execution order.
A bare function name takes the previous result as its sole written argument.
A parenthesized stage inserts that result before its other arguments.
For example, `(|> items iter/distinct (iter/take 3) array/of-iter)` means `(array/of-iter (iter/take (iter/distinct items) 3))`.

```dx
(import std/array)
(import std/iter)

(test "keep the first three distinct values"
  (let values (array/literal i32/T 2 2 5 3 5 7)
    (match (|> values
      iter/of-array
      iter/distinct
      (iter/take 3)
      array/of-iter)
      ((:array 2 5 3) true)
      (_ false))))
```

The input runs once before the remaining arguments of the first call.
Each stage finishes before the next stage evaluates its arguments.
A return from the input skips the remaining calls.
Stages support named functions, local callbacks, named arguments and default parameters.
An inline `lambda` stage takes exactly one parameter.
The incoming value supplies its type unless the parameter has an annotation.
The body can capture surrounding bindings and a later stage can constrain the result.

```dx
(test "transform a value with a captured factor"
  (let factor 2
    (= (|> 20
      (+ 1)
      (lambda [x] (* x factor)))
      42)))
```

Use `apply` to call a function produced by the preceding expression.
The incoming function evaluates once before the arguments.
A bare `apply` calls a function with no arguments.
Use `dx type` on the `apply` keyword to inspect the checked function signature.

```dx
(fn/private adder [(n i32/T)] (-> i32/T i32/T)
  (lambda [x] (+ n x)))

(test "call the result of a pipeline stage"
  (and
    (= (|> 40 adder (apply 2)) 42)
    (= (|> (lambda [] 42) apply) 42)))
```

To supply type arguments, put the specialized function in the call’s first position.
For example, `(|> value ((id i32/T)))` calls `((id i32/T) value)`.
Use `_` to infer a type argument from the incoming value.

```dx
(import std/pair :as p)

(test "pair a number with an explicitly typed flag"
  (let pair (|> 42 ((p/make _ bool/T) :second true))
    (and (= (get pair first) 42) (get pair second))))
```

The ordinary i32 operators `+`, `-`, `*` and comparisons work as stages too.
Qualified binary arithmetic also works for i32, i64, f32 and f64 values.
[SIMD stages](numerics.md#simd-arithmetic-and-conversions) include splats, arithmetic, lane extraction and shuffles.
Array stages support `length` and `get` on mutable and immutable arrays, including packed arrays with `get-signed`.
Text stages support `text/slice`, `text/code-unit-at` and `text/code-unit-length`.
Use ordinary expression syntax for special forms and constructors such as `let` and `array/literal`.

```dx
(import std/array)
(import std/text)

(test "measure part of the second word"
  (= (|> (array/literal text/T "first" "second")
    (array/get 1)
    (text/slice 1 4)
    text/code-unit-length
    (i32/* 2)) 6))
```

Use `(get field)` to read a field and `(with {field value})` to update a copy of the incoming record.
Shorthand such as `{:count}` uses the local variable with the same name.
The receiver runs once before the replacement expressions.

```dx
(struct Counter [(count i32/T)])

(test "read a field from an updated copy"
  (let/* [
    (original (new Counter 1))
    (count 42)
    (updated (|> original (with {:count}) (get count)))]
    (and (= updated 42) (= (get original count) 1))))
```

Use `try/result` or `try/option` to pass a successful payload to the next stage.
A failure returns from the nearest function or lambda before any later arguments run.
Use `(try/result :map-error f)` to translate an error or `(try/option :error reason)` to turn a missing value into an error.
Only the failing stage evaluates its error expression.

```dx
(import std/array)
(import std/result)

(fn/private first-score [(scores (array/T i32/T))] (result/T i32/T text/T)
  (variant _ Ok (|> scores
    (array/maybe-get 0)
    (try/option :error "no scores")
    (+ 1))))

(test "propagate a missing score before adding the bonus"
  (and
    (match (first-score (array/literal i32/T 41)) ((Ok 42) true) (_ false))
    (match (first-score (array/literal i32/T)) ((Err "no scores") true) (_ false))))
```

A pipeline needs an input and at least one stage.
The general limit is 128 stages.
A pipeline of unary calls with known signatures can use up to 1,024 stages.
Named functions with one required parameter and known local callbacks can alternate and change the value type at each step.
Repeating a single unconstrained generic function of type `A -> A` also qualifies.
Both `f` and `(f)` count as unary stages.
Split longer pipelines with `let/*`.

### Expressions

| Expression | Type rule | Lowering |
|---|---|---|
| Bare numeric literal | Its parsed value is integral and in the signed i32 range. | `i32.const` |
| `(f64/literal -1.5)` | Accepts a numeric literal and produces its binary64 value, including signed zero. | `f64.const` |
| `(f64/= x y)` | IEEE equality of two f64 values, returning bool. | `f64.eq` |
| `(i32/truncate-saturating-f64 x)` | Truncates toward zero, clamps to signed i32 bounds and maps NaN to zero. | `i32.trunc_sat_f64_s` |
| `(f64/from-i32 x)` | Converts a signed i32 exactly to f64. | `f64.convert_i32_s` |
| `(i32/& a b)`, `(i32/| a b)`, `(i32/^ a b)` | Bitwise operations on two i32 values. Both operands execute. | `i32.and`, `i32.or`, `i32.xor` |
| `(i32/<< x n)`, `(i32/>> x n)`, `(i32/>>> x n)` | Shift by the low five bits of `n`. Right shift copies the sign bit. Unsigned right shift fills with zeros. | `i32.shl`, `i32.shr_s`, `i32.shr_u` |
| `(i32/rotate-left x n)`, `(i32/rotate-right x n)` | Rotate a 32-bit word by the low five bits of `n`. | `i32.rotl`, `i32.rotr` |
| `(i32// a b)`, `(i32/% a b)` | Signed i32 quotient (truncated toward zero) and remainder. Both trap on a zero divisor. Dividing the minimum i32 by −1 traps for the quotient and yields zero for the remainder. | `i32.div_s`, `i32.rem_s` |
| `(f64/high-bits x)`, `(f64/low-bits x)` | Return the specified 32-bit word of an f64 as i32, preserving the sign bit and NaN payload. | `i64.reinterpret_f64`, `i32.wrap_i64` |
| `(f64/from-bits high low)` | Two i32 words supply the upper and lower halves of the IEEE 754 representation. Produces f64. | `f64.reinterpret_i64` |
| `true`, `false` | bool | i32 constants 1 and 0 |
| Parameter name | Declared type | `local.get` by parameter index |
| `(+ a b)`, `(- a b)`, `(* a b)` | Two i32 operands produce i32. Arithmetic wraps. | `i32.add`, `i32.sub`, `i32.mul` |
| `(< a b)` | Two i32 operands produce bool. | `i32.lt_s` |
| `(if cond yes no)` | A bool condition selects between two branches of the same type. | Result-valued Wasm `if` |
| `(name arg ...)` | Arity and argument types match the declaration. | Direct `call` by function index |

Use `(! value)` to negate a boolean, as in `(! (set/contains names "temp"))`.
It takes one `bool/T` and returns `bool/T`.

Use `(select when-true when-false condition)` for eager selection.
Both candidates have the same type.
Their evaluation precedes the condition.
Use `if` when only the chosen branch should run.

In `if`, `if/likely` and `if/unlikely`, direct enum constructors can infer missing type arguments across branches, including the leaves of nested conditionals.
For example, `(if flag (variant option/T None) (variant option/T Some 42))` infers `(option/T i32/T)`.
Only the chosen branch evaluates its payload.

A generic enum constructor in a `select` can take missing type arguments from the other candidate.
For example, `(select (variant result/T Ok 42) (variant result/T Err false) flag)` infers `(result/T i32/T bool/T)`.
If both candidates are `(variant option/T None)`, supply an expected option type or annotate one constructor, as in `(variant (option/T i32/T) None)`.

Use `(block :done Type body)` to name an expression that can finish early with `(leave :done value)`.
Omit `Type` when exit values and fallthrough determine the result.
A `leave` with `(variant option/T None)` can use the item type from `(variant option/T Some 42)` in another exit or in the final expression.
Two exits can also supply complementary arguments, as with `(variant result/T Ok 42)` and `(variant result/T Err false)`.
An operand that returns from the function before reaching its `leave` contributes no block result.
Use the annotation to give ambiguous constructors a concrete type.
When the block returns the function result directly, both fallthrough and a matching `leave` can forward a tail call.
This includes compatible native results from `export/values`.
The destination block determines whether work remains, even when `leave` interrupts an operand.
A call inside a protected `try` expression keeps its handler.

When a named block feeds a pair pattern directly, the compiler can pass the fields as native Wasm results.
Each `leave` and any normal fallthrough must construct the pairs opened by the pattern with `new` or a simple forwarding constructor such as `pair/make`.
For example, `[a [b c]]` receives three results.
With `[a rest]`, the inner pair keeps its identity as `rest`.
Fields evaluate in source order even when a binder is `_`.
If an exit supplies an existing pair where the pattern opens it, the whole block uses ordinary destructuring.

```dx
(import std/pair)
(fn digits [(reverse bool/T)] i32/T
  (let [a b]
    (block :done (pair/T i32/T i32/T)
      (if reverse
        (leave :done (new pair/T 2 4))
        (leave :done (new pair/T 4 2))))
    (+ (* a 10) b)))

(test "block exits preserve field order"
  (and (= (digits false) 42) (= (digits true) 24)))

(test "nested block results retain field order"
  (let [a [b c]]
    (block :done
      (leave :done (new pair/T 1 (new pair/T 2 3))))
    (= (+ (* 100 a) (+ (* 10 b) c)) 123)))
```

Use `(while :outer condition body)` when a nested loop needs to `(break :outer)` or `(continue :outer)`.
The optional [loop frequency](wasm-interop.md#loop-frequency) follows the label and precedes the condition.
An unlabeled transfer targets the innermost loop.
Loop names have lexical scope in the body and can be shadowed.
The condition runs outside the new label’s scope.
A `continue` evaluates the target loop’s condition again.
A `break` resumes after that loop.
A value `block` with the same name only receives `leave`.

```dx
(test "continue skips the rest of the outer body"
  (let count (array/literal _ 0)
    (do
      (while :outer (< (array/get count 0) 3)
        (do
          (array/set count 0 (+ (array/get count 0) 1))
          (while true (continue :outer))
          (trap)))
      (= (array/get count 0) 3))))
```

### Pattern loops

Use `(while/let pattern value body)` in the self-hosted compiler to repeat a read until the result stops matching.
Create the cursor outside the loop so each iteration advances the same cursor.

```dx
(import std/cli)
(import std/iter)
(import std/text)

(fn main [] unit/T
  (let cursor (iter/range 0 5)
    (while/let (Some n) (iter/next cursor) :when (< n 3)
      (cli/println (text/format n)))))
```

This prints 0, 1 and 2 on separate lines.
Each iteration evaluates the subject once, including the final read of 3.
An optional `:when` guard runs after the pattern matches.
A mismatch or false guard ends the loop and leaves the last value consumed.
Pattern bindings are local to the guard and body.
The body must produce `unit/T` or transfer control.

Use `(while/let :outer pattern value body)` to target the loop from nested code.
The label is visible in the guard and body.
A `continue` starts another read and a `break` stops immediately.

## Bindings and conditionals

Use `(if/let pattern value then else)` in the self-hosted compiler when one pattern selects the successful branch.
The compiler evaluates `value` once and runs only the selected branch.
Names introduced by the pattern are visible only in `then`.

```dx
(fn first-or [(values (array/T i32/T)) (fallback i32/T)] i32/T
  (if/let (:array first :rest) values
    first
    fallback))
```

This works like `(match value (pattern then) (_ else))`, including type inference between branches.

Add `:when` after the value to test the new bindings before choosing a branch.

```dx
(fn first-positive-or [(values (array/T i32/T)) (fallback i32/T)] i32/T
  (if/let (:array first :rest) values :when (> first 0)
    first
    fallback))
```

The guard runs only if the pattern matches and must produce `bool/T` or terminate control flow.
An empty array skips the guard and a nonpositive first element fails it.
Both cases select the fallback in the outer scope.
A guarded wildcard leaves the fallback reachable.

Without a guard, a pattern that always matches makes the fallback unreachable and the compiler reports the error at the fallback expression.
Use `let` for unconditional destructuring.

Commands type-check both branches of an `if` before selecting the arm of a literal `true` or `false` condition.
A comparison of two known `i32/T` values also gives a constant condition.
This includes signed and unsigned comparisons and values from folded literal text operations.
For example, `(if (= (text/code-unit-length "A🙂") 3) 42 (unused))` returns 42 without calling `unused`.
Binding the length to a local first gives the same result.
Comparisons and literal text indices can use known integers through immutable aliases and closure captures.
Dynamic uses still share the stored value, and an out-of-range index still traps.
An import used only in the other arm is unnecessary at runtime.
In `(apply (select local read true))`, a command can omit the import for `read` if no other code needs it.
Setup still runs in order, so `(apply (select local (do (tick) read) true))` calls `tick` before invoking `local`.
In commands, `and` stops at a known `false` and `or` stops at a known `true`.
For example, `(and (observe) false (missing))` still calls `observe` once and needs no host import for `missing` if that is its only use.
An unconditional exit also removes the remaining operands.
A `while` with a known false condition needs no code for its body.
If the test ends in a known `false`, the effect checker counts calls in the test and skips calls in the body.
For example, `(while (and flag (do (tick) false)) (send))` needs permission for `tick` alone.
The command still evaluates the test once and preserves any trap, return or jump to an enclosing loop.
The checker still validates all operands and the loop body.
The compiler also removes local slots and closure fields needed only by the discarded arm, including captures forwarded through nested lambdas.

Use `(if/likely condition consequent alternative)` or `if/unlikely` when the condition is expected to be true or false, respectively.
Both have the typing and evaluation rules of `if`.
The self-hosted compiler accepts an optional [frequency byte](wasm-interop.md#conditional-frequency) before the condition on all three forms.
The portable Wasm binary carries a `metadata.code.branch_hint` entry at each surviving hinted `if` opcode.
Runtimes may ignore this metadata.

In commands an unread local can disappear along with a literal, alias, function reference or closure stored in it.
The compiler still checks the initializer.
A command can also omit scalar operations whose results are discarded and which cannot trap or cause effects.
This includes wrapping integer arithmetic, bit operations, comparisons, floating-point arithmetic and saturating conversions.
For example, `(do (+ (observe 1) (* 2 (global/get n))) ())` compiles like `(do (observe 1) ())`.
The call still runs once.
The addition and multiplication disappear along with the local global `n` if nothing else needs it.

The same rule applies to the final expression of a discarded `do`, `let` or `let/*`.
In `(do (do (observe 1) (+ 2 (global/get n))) ())`, only the call needs to run.
Earlier statements keep their order, including writes and any initializers needed by the remaining code.

For an ignored runtime `if`, the compiler can discard unused arithmetic in each arm independently.
In `(do (if flag (+ 2 (global/get n)) (* 3 (observe 1))) ())`, only a false flag invokes `observe`.
The addition, multiplication and read of `n` disappear.
If both arms contain only skippable scalar calculations, the branch and its hint disappear too.
This applies recursively to nested conditionals.
Observable calls and possible traps in the condition still execute once when control reaches that conditional.
For example, ignoring the value of `(if flag (if (ready) 1 2) 3)` keeps the call to `ready` guarded by `flag`.

A command that immediately unwraps a fresh `Some` with `try/option` or a fresh `Ok` with `try/result` can use the payload directly.
The compiler still checks the fallback or mapper.
Imports used only by that skipped branch need no host binding.
The payload still runs once, including any side effects and traps.

The same optimization applies to [lazy defaults](standard-library.md#option-and-result) on a fresh `Some` or `Ok`.
A computed callback still runs its construction effects after the payload.
For a fresh `None` or `Err`, the compiler can call a literal fallback lambda directly and pass captures as ordinary arguments.
The error payload is evaluated first.
When the outcome is known only at runtime, the command saves the input once and branches on its tag.
A literal fallback still needs no closure allocation.

When the input is a fresh `None` or `Err`, a command can also omit the rest of a binding sequence or strict call after propagation.
Earlier arguments, the error payload and any fallback or mapper still run in source order.
The skipped expressions must type-check against the declared success type.
A failure inside an immediate lambda returns from that lambda, so its caller can continue.

A discarded `new` or `variant` needs no fresh object.
For example, given `(struct Point [(x i32/T) (y i32/T)])`, discarding `(new Point {y (observe 1) x (observe 2)})` still calls the host with 1 before 2.
A trap or early return in a field stops evaluation of later fields.
Two live allocations with identical contents still have distinct identities under `ref/same`.

Commands can discard an unused field read from a non-null record, including packed and mutable fields.
The receiver still evaluates for effects and possible traps.
For example, discarding `(get (ref/require-non-null p) x)` still traps on null.

The same rule covers unused `array/length`, `byte-array/length` and `text/code-unit-length` results.
For example, discarding `(text/code-unit-length (array/get names i))` still checks the index and traps if it is out of range.

A command can also omit a direct call whose result is unused when the compiler proves the callee terminates without effects or traps.
This works through acyclic calls to named functions and known local lambdas.
The compiler checks every initializer in `let` and `let/*`, every statement in `do`, return operands and both arms of a dynamic conditional.
It can discard local stores confined to the call.
Writes to globals, arrays and shared records remain observable, including through captures.
For example, given `(fn inc [(n i32/T)] i32/T (+ n 1))`, discarding `(inc (observe 1))` still evaluates the host call `(observe 1)` exactly once.
Another use of `inc` or an explicit export can keep its definition in the binary.

Host calls, recursive calls and potentially trapping operations such as integer division, remainder and non-saturating float-to-integer conversions execute in source order even when the result is ignored.
An unused closure can disappear while an earlier call that produced a captured value still runs.

Use `let/*` for sequential local bindings.
Start the first binding on the line after the opening bracket.
This expression evaluates to 42.

```dx
(let/* [
  (x 20)
  (y (+ x 2))]
  (+ x y))
```

Each initializer runs once in source order and sees the preceding bindings.
A later binding may shadow an earlier one, and `(let/* [] body)` evaluates the body directly.
A pair binding uses the same pattern as `let`, for example `([left right] (pair/make 19 23))`.
To extract two values from an enum case, use `match` in the initializer and return `(pair/make left right)` from the successful arm.
Square brackets destructure the pair on the binding side.

Write each binding as `(binder value)` or `((binder type) value)`.
A binder can be a name, a pair pattern or a record pattern.
For an incomplete binding such as `(y)`, the compiler points to the binding and suggests `(name value)`.
For a binding such as `(42 1)`, it points to `42` and lists valid binders.
When multiple entries are malformed, the first in source order takes priority.
A missing body points to `let/*` itself.

Use `_` for a value you do not need.
A discard creates no variable to read or capture.
It can occur any number of times in a function or lambda parameter list, a pattern, `let` or `let/*`.
Discarded arguments still occupy their positions, participate in type inference and run in written order.
A discarded initializer can also have effects or exit early.
Type queries on a discard show the type of that position.

```dx
(fn keep-last [(_ i32/T) (_ bool/T) (value i32/T)] i32/T value)

(test "discards keep argument positions"
  (= (keep-last 7 true :value 42) 42))
```

See the [discard tests](../../../../tests/discards.test.dx) for captured values, sequential bindings and early exits.

Annotate an entire pattern with `(let (pattern type) value body)`.
The annotation guides the initializer before the new names enter scope.
For example, `(let ([a b] (pair/T i32/T i32/T)) point (+ a b))` checks both coordinates.
In `let/*`, write the same binder inside its entry.
[Partial annotations](types.md#partial-local-annotations) work for both pair and record patterns.

A bracketed local binder can nest on either side of a pair.
For example, `(let [item [left right]] packet (+ item (+ left right)))` binds three fields from one evaluation of `packet`.
Every bracket must correspond to a `pair/T`.
A named leaf may occur once per binder, while `_` may occur any number of times.
These rules also apply to each binding in `let/*`.
A later binding may reuse an earlier name.

Use `(:as pattern name)` in the self-hosted compiler to keep the original value alongside its parts.
The same syntax works in `let`, `let/*`, named function parameters and lambda parameters.
An annotation surrounds the entire alias, as in `((:as {:count} counter) Counter)`.

```dx
(struct Counter [(mut count i32/T)])

(fn increment [(input Counter)] i32/T
  (let (:as {count before} counter) input
    (do
      (set counter count (+ before 1))
      (- (get input count) before))))
```

The initializer runs once.
Here `counter` refers to the same record as `input` and `before` keeps the field value read at binding time.
An alias can also name a nested value, as in `[(:as {:count} counter) step]`.
Each binding must succeed for every value of its type.
Use `if/let` or `match` when the pattern can fail.

An immediate pair pattern can skip the allocation for each fresh pair it opens.
This works for `new pair/T`, `pair/make` and functions whose entire body constructs a pair from their two parameters unchanged and in order.
A pair bound to a name keeps its identity.
Initializers run in written order, including ignored fields.
Nested patterns read fields after all initializers finish.

```dx
(import std/pair)
(struct Cell [(mut x i32/T)])

(test "nested field reads see later mutations"
  (let cell (new Cell 1)
    (let [{:x} _] (pair/make cell (do (set cell x 42) 0))
      (= x 42))))
```

A duplicate binding points to the second occurrence in written order, including names shared across parameters.
In `{x n :n}` the shorthand binds `n` again.
In `{n x :n}` the same field is selected twice.
The first reports `duplicate binding 'n'` and the second reports `duplicate field 'n' in record pattern`.

Malformed destructuring patterns report `InvalidPatternAt` with the module, line, column and a suggested correction.
For `[a b c]`, the diagnostic points to `[` and shows the two-entry form `[left right]`.
For `[a :b]`, it points to `:b`.
For `{x}`, it points to `x` and suggests `{:x}` to bind the field as `x` or `{x name}` to bind it as `name`.
Parsed forms without source locations report `InvalidPattern`.

A pattern shape mismatch points to the opening delimiter of the failing pattern.
For example, if `Row.x` has type `i32/T`, then `(let {x [a b]} (new Row 2) a)` reports `pattern expects pair/T, got i32/T` at `[`.
A record pattern on the same integer reports `pattern expects a record, got i32/T` at `{`.
This applies to bindings, parameters and match arms.
When checking parsed forms without source locations, bindings still report `ExpectedPair` or `ExpectedRecord`.

A non-exhaustive match points to its `match` keyword and reports the type and an uncovered case.
For example, matching a nullable value with only a `(non-null x)` arm reports `null` as missing.

An unreachable match pattern reports its starting line and column.
For example, in `(match x (1 10) ((:or 2 1) 20) (_ 30))`, the diagnostic points to the second `1`.
For a nested `:or` in an enum payload or named record field, the diagnostic points to the redundant alternative, including when a previous arm covered it.
An earlier guarded arm leaves the same pattern available to a later arm.

A missing or extra name across or-pattern alternatives points to the alternative and identifies the name.
Source-aware clients receive `MissingPatternBindingAt` or `ExtraPatternBindingAt`.
When a shared binding changes type, `PatternBindingTypeAt` points to its name in the conflicting alternative and reports the expected and actual types.

A `:when` match guard must produce `bool/T` or terminate control flow.
A guard that produces another type reports its starting line and column and its inferred type.
Errors within the guard point to the inner expression.

When `if` arms infer incompatible types, the compiler points to the start of the alternative and reports both types.
For `select`, it points to the second candidate.
A terminating arm can join a normally returning arm.
Errors inside an arm retain their own source locations.

A non-boolean `if` condition reports its starting line and column, the expected `bool/T` and the inferred type.
Nested conditionals and both likelihood annotations use the same diagnostic.
The condition in `while` and `select` and each operand of `and` or `or` also carry their source positions.
In a labeled loop, the label is operand 1 and the condition is operand 2.
A missing or extra operand in `if`, `while` or `select` reports the supplied count at the keyword.

When one arm of an `if` produces a native callback and the other produces a nullable callback with the same signature, the inferred type retains that signature in either order.
For example, `(if enabled (ref/func inc) (ref/null (FnRef i32/T i32/T)))` can be matched immediately and its present callback invoked.
Two non-null callbacks with different signatures infer `non-null-funcref`.
When either of those types permits null, their common type is `funcref`.
The same rule applies to `select`.
Match a `funcref` with `null` and `(non-null f)`, including inside enum payloads.
The present binding has type `non-null-funcref` and can be stored in a non-null table.
Direct invocation requires a known signature.

## Source diagnostics

Function and lambda result errors, call argument type errors and match errors involving missing cases, guard types or incompatible alternative bindings display nominal types using the imports in the file where the error occurs.
Locally declared types use their bare names.
This applies to the components of compound types as well.
When several prefixes import the same module, diagnostics prefer the default prefix if present, then the alphabetically first alias.
A type from a transitive dependency with no direct import keeps its resolved name.

A malformed escape in a closed string literal points to the offending character.
An unterminated string points to its opening quote.
The CLI renders string errors with one-based Unicode scalar columns.

When a generic call lacks a trait implementation, the compiler points to the callee and names the type and required trait.
For nested requirements, read the failure from the innermost type out to the call’s argument type.
With imports named `e`, `p` and `xs`, the diagnostic for a list of pairs can look like this.

```text
main.dx:6:4: 'e/same' requires Key to implement e/Eq
  required by e/Eq for (p/T i32/T Key)
  required by e/Eq for (xs/T (p/T i32/T Key))
```

An unconstrained type argument reports its parameter name at the callee token.
Both diagnostics preserve the written callee, including an import alias.
A named function used as a closure is checked at its own name.
In `(method Trait name receiver ...)`, a missing implementation or incorrect arity points to `name`.
In both `method` calls and `impl` declarations, an unknown trait points to its written name in the declaring file, preserving the import alias.
An unknown method or a name inherited ambiguously from unrelated parents points to the method name.
A mistyped argument points to its expression, counting the receiver as argument one.

An unbound name in value or call position reports the file, one-based line and column and the name as written.
Ordinary and explicit generic calls preserve the import alias in that diagnostic.
For example, the final `x` in `(do (let x 1 x) x)` is outside the binding.
Columns count Unicode scalar values and CRLF counts as one line break.
A filesystem import reports its own file path.

When an argument’s type disagrees with a known parameter type, the CLI points to the start of that argument.
It reports the callee’s written name, the one-based argument number and the expected and supplied types.
This covers named functions, local closures, native function references, scalar operations and binary operators.
In `(+ 1 (* 2 false))` the diagnostic points at `false` in `*`.
In `(+ 1 (= 2 3))` the comparison is valid, so the diagnostic points at the opening parenthesis of the second argument to `+`.
In `(apply callback a b)`, `a` is argument 1.

Each call checks operands in source order and uses evidence from earlier operands to infer later ones.

Constructors evaluate fields from left to right.
An annotation, the surrounding expression or another payload can determine a missing type.
For example, in `(variant Node Wrap (variant Leaf Empty) 42)` the integer can determine the type argument of `Leaf` if `Wrap` takes `(Leaf A)` and `A`.
The WasmGC suite constructs 160 nested records and enum values, including cases where every generic argument is inferred.
The self-hosted compiler also handles 4,096 consecutive enum constructors with a mix of explicit types, inferred heads and immediate applications of `variant/fn`.
The [same depth test](../../../../tests/script.mjs) builds 4,096 pairs of alternating enum and record constructors.
Named record fields evaluate in written order even when the record stores them in a different order.
An early return in a payload skips all later payloads.

Record reads and writes preserve evaluation order.
A `set` evaluates its receiver before the new value.
An early return in the receiver skips the write and the new value’s effects, while the compiler still checks the new value’s type.

Calls through a closure or native function reference use the same expression work stack as named calls.
This covers both `(f x)` and `(apply f x)`.
The callee runs once before its arguments.
An early return skips the remaining runtime work, while the compiler checks each argument against the signature.
A call in tail position emits `return_call_ref`.
The WasmGC suite exercises 4,000 nested applications.

## Argument labels

At a direct call to a dX function, write a keyword before a value to check the name of that parameter.
This is useful for adjacent values of the same type.

```dx
(fn clamp [(x i32/T) (low i32/T) (high i32/T)] i32/T
  (if (< x low) low (if (> x high) high x)))

(fn answer [] i32/T (clamp 50 :high 42 :low 0))
```

Start with positional arguments, then supply labels in any order.
Each expression runs once in written order until an early exit.
The compiler passes the results in declaration order.
A positional value following a label fills the immediately following parameter, which must exist and still be unfilled.
For clarity, keep using labels once you change order.

Supply every required argument exactly once.
Omitted parameters marked `:optional` or `:default` receive their declared omission behavior.
An unknown or repeated label points to the offending keyword.
A type mismatch points to the value and names the written label.
Positional values keep their one-based parameter position, including skipped parameters.
A labeled call missing a required argument names the missing parameter and points to the first label that skipped it, or to the callee if the argument list ended early.
Renaming a parameter requires updating callers that use its label.

Both inferred and explicitly specialized calls support labels across imports.
Discarded and destructured parameters, host imports, built-in instructions and calls through function values use positional arguments.
A discard has no `:_` label.
Labels have no runtime representation.

## Parameter defaults

Declare a trailing parameter as `(name type :default value)` on `fn` or `fn/private`.
All parameters following it must use `:default` or `:optional`.

```dx
(fn clamp [(x i32/T) (low i32/T :default 0) (high i32/T :default 100)] i32/T
  (if (< x low) low (if (> x high) high x)))

(fn answer [] i32/T (clamp 50 :high 42))
```

Here `(clamp 50 :high 42)` is equivalent to `(clamp 50 0 42)`.
Calling `(clamp 50)` uses both defaults.
Arguments supplied by the caller keep their source order and run exactly once.
Passing `:high 42 :low 1` sets both bounds.

The compiler checks every default at its declaration, including in unused and generic functions.
Scalar defaults require a concrete type or a concrete alias.
Use i32 numbers, booleans, text, `()` or an explicit `i64/literal`, `f32/literal`, `f64/literal` or `v128/literal` form.
Use a decimal string for i64 and f32, a number for f64 and sixteen bytes for v128.

A parameter or field default resolves [import aliases](../../../../tests/standalone/literal.test.dx) in the namespace that declares it.
For example, after `(import std/i64 :as w)`, a parameter can use `(n w/T :default (w/literal "7"))`.
A caller may bind `w` to a different namespace without changing that value.

```dx
(fn/private sample [(value f32/T :default (f32/literal "-0"))] i32/T
  (i32/reinterpret-f32 value))

(test "an omitted float preserves the sign of zero"
  (and (= (sample) -2147483648)
    (= (sample :value (f32/literal "0")) 0)))
```

See [numeric defaults](../../../../tests/numeric-default.test.dx) for record fields and generic functions.
A function may have generic parameters elsewhere.
A default cannot refer to another parameter or execute an expression.

Use `(variant _ Case)` for an enum case without a payload.
The parameter type identifies the enum, including through aliases.
The compiler checks constructor access in the namespace that declares the function.
A caller can omit an opaque default even when it cannot construct the case itself.

```dx
(enum Mode (Quick) (Full))
(type/alias Choice Mode)

(fn limit [(mode Choice :default (variant _ Quick))] i32/T
  (match mode ((Quick) 10) ((Full) 100)))

(test "choose a limit"
  (and (= (limit) 10)
    (= (limit :mode (variant _ Full)) 100)))
```

A generic case default supplies no type arguments.
The compiler needs those from other arguments, the expected result or explicit type arguments.
See the [enum default tests](../../../../tests/enum-defaults.test.dx).

Use `(array/literal _)` to allocate a fresh empty array on every omission.
The parameter type must be an array or an alias for one.
Its element type can be generic.
In this example, `(for-item 42)` gets the element type from the seed.

```dx
(fn (for-item A) [(seed A) (values (array/T A) :default (array/literal _))] (array/T A)
  values)
```

An empty default supplies no evidence for `A`.
If other arguments and the expected result leave it unknown, supply the type explicitly.
Passing an array preserves its identity.
See the [array default tests](../../../../tests/array-defaults.test.dx).

The compiler inserts defaults at direct calls.
Imports and explicit generic calls work the same way.
Function values, callbacks and Wasm exports retain the full parameter list.
For example, `(let f clamp (f 50 0 42))` supplies all three values.

## Optional parameters

Use `:optional` when the function must distinguish omission from an explicit value.
Import `std/option` and declare the parameter as `(name (option/T Item) :optional)`.
A concrete or generic type alias works here too, including an alias imported from another module.
Names inside an alias keep their original meaning even if the function has a type parameter of the same name.

```dx
(import std/option :as o)
(import std/text)

(type/alias (Maybe A) (o/T A))

(fn (choose A) [(first A) (replacement (Maybe A) :optional)] A
  (o/value-or replacement first))

(test "omitted" (text/= (choose "abc") "abc"))
(test "empty" (text/= (choose "abc" :replacement "") ""))
```

A direct call supplies the item positionally or by label.
The compiler checks it against the item type and wraps it in `Some` once.
Omission supplies `None`.
Keep all required parameters before the first optional or defaulted parameter.
A function value or Wasm export still takes the full option argument.
See [parameter tests](../../../../tests/parameters.test.dx).

## Namespaces

A namespace owns its declarations, private helpers and imports.
A library can supply many namespaces.
A Wasm module is the artifact emitted by the compiler.

Write `(namespace app/math :as m ...)` at file scope to define a namespace and import it in the same place.
Without `:as m`, the last path segment gives the local name `math`.
Define functions and types with local names.
Call them through the prefix from outside.
The body has its own scope and must import its dependencies.
It cannot capture the enclosing file's declarations.

```dx
(namespace app/math :as m
  (fn/private twice [(x i32/T)] i32/T (+ x x))
  (fn answer [] i32/T (twice 21)))

(test "call an inline namespace" (= (m/answer) 42))
```

To extract this namespace, move just its body into `app/math.dx` under the project root and replace the wrapper with `(import app/math :as m)`.
Keep the test and other callers unchanged.
The compiler uses the same owner, visibility, type identities and qualified exports in either form.
Source queries and source maps follow the physical file.
Put client tests outside the wrapper.
As with imported files, tests inside the namespace do not become tests of the importing file.

Declare inline namespaces at the top level of a physical file.
Use a slash-separated path for a hierarchy.
Nested wrappers are unsupported.
The compiler registers a file's inline namespaces before resolving its imports, so siblings may import each other by path.
A registered path takes precedence over disk lookup.
The compiler does not probe for an unused same-named file.
A second definition or an attempt to replace an already loaded namespace fails.
Avoid defining the same path in separate files.
The `std` prefix is reserved.

The resolver visits each path once, including cyclic imports.
Multiple clients can give one namespace different aliases.
Its implicit Wasm library exports keep canonical names such as `app/math/twice`.
Two namespaces can each have a private function with the same name.
Conflicting local import labels and duplicate function names within one namespace are errors.
See [namespace resolution](../../../../compiler/module.dx) and [private names](../../../../compiler/symbol.dx).

Bundled standard-library names take precedence.
Unreachable sources are skipped.
Imported files accept declarations and imports.

### Local libraries

Place a data-only `dx.lib` next to the entry file.
A script without one keeps its ordinary file imports.
The compiler checks this directory only.

For example, start with two sibling checkouts.
In `numbers/dx.lib`, expose one namespace.

```lisp
(library "numbers"
  (source "src")
  (expose math))
```

Put the implementation in `numbers/src/math.dx`.

```lisp
(fn twice [(x i32/T)] i32/T (+ x x))
```

In `calculator/dx.lib`, choose the prefix `numbers` and point it at the directory containing the provider manifest.

```lisp
(library "calculator"
  (depend numbers (path "../numbers")))
```

Save the client as `calculator/math.test.dx` and run `./dx test calculator/math.test.dx` from the directory containing both checkouts.

```lisp
(import numbers/math :as m)

(test "double across libraries" (= (m/twice 21) 42))
```

- The source root defaults to the manifest directory.
  Use a relative subdirectory without `..` for `source`.
  A dependency path is relative to its declaring manifest and may name a sibling.
- A dependency prefix owns its entire namespace subtree.
  An import through it must appear in the provider's `expose` list.
  The final segment gives the default local name.
  Use `:as` to change it.
  The prefix `std` is reserved.
- A provider can import its own unexposed helpers.
  For example, `(import detail)` in `math.dx` reads `numbers/src/detail.dx`.
  Ordinary declaration privacy still applies inside exposed namespaces.
- Each library declares its own dependencies.
  Use [`dx deps`](commands.md#inspecting-library-dependencies) to inspect all resolved names and paths.
  Callers do not inherit the provider’s nicknames.
  A library cannot expose a path that starts with one of its dependency prefixes.
- The compiler reads each declared manifest once and loads namespace files on demand.
  It never fetches sources or executes manifest code.
  Use trusted source directories.
  Paths are normalized lexically and symlinks are not resolved for identity.

#### Pinned Git dependencies

The root manifest can replace `(path "../numbers")` with `(git "../numbers" "FULL_COMMIT_ID")` in the same `depend` form.
Use a full lowercase SHA-1 or SHA-256 commit ID.
The nickname, namespace exposure rules and caller expressions stay the same.
Pinned libraries can depend on other pinned libraries.
The root project declares each additional repository with `(allow-git "../shared")` unless it already names the repository in a direct Git dependency.
This grants no import nickname.
A pinned provider cannot declare an editable path or authorize repositories itself.
Editable path libraries still resolve transitively among themselves.
See [fetching a pin](commands.md#fetching-pinned-git-libraries).

#### Shared dependencies

Suppose `factory` imports `model/item` and `query` imports `data/item`.
If both dependency paths resolve to the same directory, the two libraries share one `item/T`, even if it is opaque.
A caller can pass `(factory/make)` to `query/read` without declaring the shared dependency itself.
To import `item` directly the caller needs its own dependency declaration.

In a manifest build the compiler qualifies namespace paths with the declared library name, including local namespaces of the entry library.
For example, the default Wasm library export for the function above is `numbers/math/twice` even if a caller imports it as `n/math`.
Explicit Wasm export names are unchanged.

Use one nickname per dependency directory in each manifest.
Two distinct directories declaring the same library name are an error.
The diagnostic gives both dependency chains and manifest paths.
Cycles between libraries are rejected with the chain of names.
Namespace imports within a library can still be cyclic.

### Type aliases

Declare a transparent type alias with `(type/alias Count i32/T)`.
A function can accept `Count` and return its argument as `i32/T` without a conversion.
Targets can also be compound types, for example `(type/alias Counts (array/T Count))`, or refer to a type declared later in the same file.
Alias chains must end in a valid type.
Declare a parameterized alias with `(type/alias (Items A) (array/T A))`, then use `(Items i32/T)` as an array type.
For example, `(fn (first A) [(xs (Items A))] A (array/get xs 0))` infers `A` from an array argument.
Alias arguments can repeat or change order in the target.
Each argument resolves in the caller’s scope and the target resolves in the declaring module.
Generic parameters shadow bare type names.
Aliases for specialized records and enums can be used directly with `new` and `variant`.

For an alias cycle, the CLI prints the file, one-based line and column of the closing reference, followed by the cycle in dependency order.
Module aliases in the source resolve to their declaring module paths in the cycle.
For example, a closing reference spelled `r/B` can report `pkg/right/B -> pkg/left/A -> pkg/right/B`.
Compiling parsed forms returns `CyclicTypeAlias(path)`.
A recursive nominal type may use an alias for itself in its fields or payloads.

Each module declares its aliases with local names.
After `(import data/numbers :as n)`, use `n/Count` wherever a dX value-type annotation accepts the underlying type.
A public alias can expose an opaque type and preserves its construction and field-access restrictions.
Its target must be visible in a public signature.
Use `type/alias/private` for a file-local alias.
For example, `(type/alias/private (Local A) (Box A))` can name a private record and serve as the return type of a private helper.
Public signatures must spell the type using publicly accessible names.

Host imports, indirect calls, globals and exception tags accept aliases in their value-type annotations.
For example, a module can declare `(import/fn widen "env" "widen" [n/Count] n/Wide)` when the imported types resolve to i32 and i64.
Signature checking uses the underlying types.
A single-result function or indirect call can use a unit alias for an empty Wasm result.
For multiple native results, `import/values` and `table/call-values` accept aliases for right-nested pairs of supported Wasm value types.

An imported module declares records, opaque records and enums with local names.
For example, `std/pair` declares `(struct (T A B) [(first A) (second B)])`.
Clients can construct `(pair/T i32/T bool/T)` and read its fields.
Clients of `std/map` use `(map/T K V)` through functions such as `map/get` because its record is opaque.
For example, `std/option` declares `(enum (T Item) (None) (Some Item))`.
Its own functions use `(T i32/T)`, and clients use `(option/T i32/T)`.
A generic parameter named `T` shadows the bare enum name within its declaration.
Use `T` for the primary type when its name would repeat the module name.
For example, `(result/T i32/T text/T)` carries an i32 success or a text error.
Other types in the same module use descriptive names.
