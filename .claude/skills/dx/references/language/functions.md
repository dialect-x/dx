# Functions and expressions

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use `dx build --module FILE.dx` to compile a WasmGC library.
A single expression is shorthand for an exported zero-argument `main` returning i32.
Alternatively, supply a module of `fn`, `struct` and `enum` declarations:

```lisp
(export/fn abs [(x i32/T)] i32/T (if (< x 0) (- 0 x) x))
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
Command builds export a WASI `_start` that calls a local `(fn main [] unit/T ...)` after module initialization.
Use a separate function for `start` in a command so the host does not run `main` twice.
A plain module can use `(start main)`.

Defining a function never runs its body.
A [global initializer](../wasm-interop/globals.md) must be a constant expression even if the global is unused.
To run code once per instance, declare a [startup function](../wasm-interop/globals.md#module-startup) with `start`.
For example, a module that registers handlers should expose a registration function for the caller to invoke from startup or `main`.

Commands use explicit Wasm exports automatically.
The compiler checks every declaration before tree shaking.
Command builds then follow calls and closures from `main`, startup and explicit exports, keeping targets referenced by live initializers and function references.
The compiler omits unreachable bodies, closure environments, literal initialization and unused heap types.
A reachable type keeps its dependencies, including its complete recursion group and nominal identity.
Unused function imports and their boolean adapters are removed.
Commands also remove unused [local globals](../wasm-interop/globals.md).
Non-function host imports remain in the binary.
Library compilation retains its existing policy.
See the [command size benchmark](../../../../../bench/size.md#command-size).

A lambda’s result type comes from its annotation or its calling context.
If its body yields the wrong type, the diagnostic gives the expected and actual types and points to the body expression in its defining file.
For an explicit `return`, it points to the returned operand.
Named functions use the same locations, including private functions and generic functions in imported files.

A function declaration has a name, a bracketed list of `(parameter type)` pairs, a result type and one body expression.
By default, a library exports each public monomorphic function declared in the entry file under its local name.
Declare a helper with `(fn twice [(x i32/T)] i32/T (+ x x))` and use [source exports](namespaces.md#source-exports) to share it with dX callers.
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
For example, `(namespace math (export/fn get [] i32/T 42))` makes `(math/get)` available to the caller.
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
