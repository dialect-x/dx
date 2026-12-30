# One library with two public interfaces

[Documentation](../index.md#walkthroughs) · [Component reference](../spec/components.md#generating-wit-from-dx) · [Library dependencies](../spec/dependencies.md)

A dX caller can construct a range and ask whether two ranges overlap.
A Wasm caller only needs to know whether a number lies inside a range.
Here the library publishes one dX module and one smaller WIT interface.
The two entry points share an implementation.
To exchange nested data with a Rust implementation, try the separate [record example](record-exchange.md).
To try a native C implementation, [exchange typed errors](typed-errors.md) through the same client as two Wasm components.

Use dX v0.26.0 or later with `wasm-tools` and Wasmtime on your path.
The [v0.25.0 guide](https://github.com/dialect-x/dx/blob/v0.25.0/docs/guide/library.md) uses the previous declaration syntax.
The [v0.24.0 guide](https://github.com/dialect-x/dx/blob/v0.24.0/docs/guide/library.md) covers generating a single world with that version.
If you generated `wit/lib.wit` with those tools, [refresh the marker](../spec/components.md#generating-wit-from-dx) with `--write-contract` before using the new `--check-contract`.
Start in an empty directory.

## Try both implementations

Copy the [library](../../support/app/limits/lib.dx) and [client](../../support/app/viewer/lib.dx) into a new directory.

```sh
dx example limits demo
cd demo
dx test --workspace . viewer/overlap.dx
dx run --workspace . viewer/overlap.dx
dx deps --wit --target provider --check-contract limits
dx deps --workspace . --wit --target viewer --check-adapters logic viewer
(cd limits && dx build --target provider -o ../limits.wasm)
(cd viewer && dx build --workspace .. --target viewer -o ../client.wasm)
```

The source test includes intervals that touch at one end and an empty interval.
The dX command prints `overlap` after comparing two ranges.
The workspace grant lets the client read its sibling library.
The client's component uses the handwritten [viewer world](../../support/app/limits/wit/viewer.wit) from that library.
It asks the provider whether a number belongs to the interval from −3 up to 6, excluding 6.

Build the independent [Wasm implementation](../../support/app/limits/other.wat) and link the same client with each provider.

```sh
wasm-tools component embed --world provider limits/wit limits/other.wat -o core.wasm
wasm-tools component new core.wasm -o other.wasm
for name in limits other; do
  dx deps --wit --target provider --check-component "$name.wasm" limits
  dx compose client.wasm --with "$name.wasm" -o "$name-linked.wasm"
  for point in -4 -3 5 6; do
    wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "allowed($point)" "$name-linked.wasm"
  done
done
```

Each run prints `false`, `true`, `true` and `false` on separate lines.
The [component check](../spec/components.md#checking-a-replacement-component) is silent on success.
Changing the WIT result from `bool` to `s32` in the second provider would fail that check before composition.
Both results use a core `i32` and the client requires a Boolean.
[`dx compose`](../spec/components.md#linking-component-files) also checks that the provider satisfies the compiled client's imports before writing the linked file.
The resulting component exposes `allowed` and keeps the provider's `contains` internal.

## Try a locked copy

In `demo`, pin this copy of the library with Git.
The original client keeps its path dependency.

```sh
git init -q --template= limits
git -C limits add lib.dx span.dx wasm.dx adapter.dx wit other.wat
git -C limits -c user.name=Example -c user.email=demo@example.invalid -c commit.gpgsign=false commit -qm limits
pin=$(git -C limits rev-parse HEAD)
mkdir sender receiver
sed "s|(path \"\.\./limits\")|(git \"../limits\" \"$pin\")|" viewer/lib.dx > sender/lib.dx
cp viewer/adapter.dx viewer/incoming.dx viewer/logic.dx viewer/overlap.dx sender/
dx fetch sender
dx fetch --locked --export reviewed sender
cp sender/*.dx sender/dx.lock receiver/
```

Only the receiver and [reviewed files](package-updates.md#restore-from-another-project) need to travel together.
In the new project both the dX source and the WIT world come from the locked dependency.

```sh
dx fetch --locked --from reviewed receiver
(cd receiver && dx run overlap.dx && dx build --target viewer -o ../locked.wasm)
dx compose locked.wasm --with other.wasm -o linked.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'allowed(5)' linked.wasm
cmp sender/dx.lock receiver/dx.lock
```

The commands print `overlap` and `true` and leave the reviewed lock unchanged.
The consumer can import `limits/span` but importing `limits/wasm` fails because the library exposes only `span`.

Inspect the [source interface](../spec/documentation.md#library-help) from either client.

```sh
dx help --library viewer --dependency limits --workspace . --search overlaps
dx help --library receiver --dependency limits --search overlaps
```

Both commands show `limits/span/overlaps`.
The first reads an editable sibling.
The second reads the verified snapshot without contacting Git.
If the client names this same dependency `geometry`, use `--dependency geometry` and look for `geometry/span/overlaps`.

To give an implementer the component interface that the receiver actually uses, run these commands from the same directory.

```sh
dx deps --wit --dependency limits --target provider receiver
dx deps --wit --dependency limits --target provider --export receiver-wit --docs receiver
```

The receiver's lock selects the WIT files and the function summaries.
The exported directory can go to a Rust or C implementer without any dX source.

## Review a proposed update

With [dX v0.27.0](../../releases/v0.27.0.md) or later, continue in `demo`.
Suppose the author adds a dX function and clarifies the WIT documentation.
Record the new revision and change only the sender's manifest.

```sh
cat >> limits/span.dx <<'DX'

; Tests whether the interval contains no values.
(export/fn empty [(span Range)] bool/T
  (>= (get span lower) (get span upper)))
DX
sed 's/Returns true when/Tests whether/' limits/wasm.dx > next.dx
mv next.dx limits/wasm.dx
git -C limits -c user.name=Example -c user.email=demo@example.invalid -c commit.gpgsign=false commit -qam update
next=$(git -C limits rev-parse HEAD)
sed "s/$pin/$next/" receiver/lib.dx > next.dx
mv next.dx sender/lib.dx
dx fetch --print-lock sender > proposed.lock
```

The fetch stores the proposed snapshot alongside the original.
The remaining commands work offline.
Use the same [candidate lock](../spec/dependencies.md#preparing-a-candidate-lock) for both interfaces.

```sh
dx help --library sender --dependency limits --candidate proposed.lock --search empty
dx deps --wit --dependency limits --candidate proposed.lock --target provider --export proposed-wit --docs sender
grep 'Tests whether' proposed-wit/lib.wit
dx deps --wit --dependency limits --candidate proposed.lock --target provider --check-component other.wasm sender
dx check --candidate proposed.lock sender/overlap.dx
dx test --candidate proposed.lock sender/overlap.dx
cmp sender/dx.lock receiver/dx.lock
```

Only the dX catalog gains `limits/span/empty`.
The WIT comment changes and the existing Wasm implementation still satisfies the contract.
The [caller check](../spec/commands.md#checking-a-caller-before-accepting-a-lock) shows that the source program still type-checks against the new version.
The [test](../spec/tests.md#testing-a-proposed-lock) also checks how the new library handles touching and empty intervals.
The sender and receiver still have identical locks.

With [dX v0.28.0](../../releases/v0.28.0.md) or later, compare both interfaces while the receiver still has the old lock.

```sh
dx deps --compare-lock sender/dx.lock --candidate proposed.lock --api sender
dx deps --json --wit --dependency limits --api receiver > accepted-package.json
dx deps --json --wit --dependency limits --target provider --api receiver > accepted-api.json
dx deps --wit --dependency limits --candidate proposed.lock --compare-api accepted-package.json sender
dx deps --wit --dependency limits --candidate proposed.lock --target provider --compare-api accepted-api.json sender
```

The [dX comparison](../spec/dependencies.md#comparing-public-dx-declarations) shows the new signature `(fn empty [(span Range)] bool/T)` under `span/empty`.
The documentation edit in `wasm.dx` appears only in the file list.
The [package comparison](../spec/components.md#comparing-a-wit-package) prints `(wit-package-api-changes)` and the [provider comparison](../spec/components.md#comparing-a-wit-world) prints `(wit-api-changes)`.
Both WIT reports ignore the documentation edit.

With [dX v0.29.0](../../releases/v0.29.0.md) or later, you can also review the sender's own world before accepting the lock.
Omit `--dependency limits` so the command starts from the [client target](../spec/components.md#previewing-a-clients-wit-dependencies).
The receiver still has the original lock and supplies the baseline.

```sh
dx deps --json --wit --target viewer --api receiver > accepted-client.json
dx deps --wit --candidate proposed.lock --target viewer --compare-api accepted-client.json sender
dx deps --wit --candidate proposed.lock --target viewer --check-adapters logic sender
dx deps --wit --candidate proposed.lock --target viewer --check-component locked.wasm sender
cmp sender/dx.lock receiver/dx.lock
```

Here the client report prints `(wit-api-changes)` and both checks succeed.
With dX v0.32.0 or later, use `dx deps --wit --candidate proposed.lock --target viewer --export viewer-wit sender` to pass the proposed client package to another tool.
After acceptance, export to a second directory without `--candidate proposed.lock` and compare the two directories.
An [update to another interface](../../tests/commands/component-review.sh) can leave the provider world unchanged while breaking a client that imports both.

If you approve the change, install the reviewed file and compare the exported interfaces.

```sh
dx fetch --accept-lock proposed.lock sender
dx check sender/overlap.dx
dx help --library sender --dependency limits --search empty
dx deps --wit --dependency limits --target provider --export accepted-wit --docs sender
diff -r proposed-wit accepted-wit
```

### Expose the operation to Wasm

Continue in `demo` with the two WIT reports you saved above.
The dX library already has `span/empty`.
To offer the same operation to component clients, copy the sources and add a wrapper in `wasm.dx`.

```sh
mkdir extended
cp limits/lib.dx limits/span.dx limits/wasm.dx extended/
cat >> extended/wasm.dx <<'DX'

; Tests whether the bounds describe an empty interval.
(export/fn bounds--empty [(lower i32/T) (upper i32/T)] bool/T
  (span/empty (new span/Range lower upper)))
DX
dx deps --wit --target provider --write-contract extended
dx deps --wit --target provider --compare-api accepted-api.json extended
dx deps --wit --compare-api accepted-package.json extended
```

Both reports show the new `empty` function on `bounds`.
The package comparison also catches the missing `viewer` world because we copied only the dX sources.
Restore its file before publishing so callers can still build that client.
The [exposed module](#expose-a-dx-module) in `span.dx` is unchanged.
The original replacement now lacks `empty`, so `dx deps --wit --target provider --check-component other.wasm extended` fails.

Build the extended provider and try it with the client you built before the change.

```sh
cp limits/wit/viewer.wit extended/wit/
dx deps --wit --compare-api accepted-package.json extended
dx deps --wit --target provider --write-adapters wasm extended
(cd extended && dx build --target provider -o ../extended.wasm)
dx deps --wit --target provider --check-component extended.wasm extended
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'empty(0,0)' extended.wasm
dx compose client.wasm --with extended.wasm -o extended-client.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'allowed(5)' extended-client.wasm
```

Both calls return `true`.
The old client still imports only `contains`, which the new provider implements.

## Expose a dX module

To build the library from scratch, start in a different empty directory.
The manifest selects the modules other packages can import.
Within each module, [export the declarations](../../.claude/skills/dx/references/language/namespaces.md#source-exports) those packages can use.
A dX-only library needs no WIT files.
Create `lib.dx` with a source module and a component target.

```dx
; Exposes interval operations to dX and a membership test to Wasm.
(library "limits"
  (expose span)
  (target provider (component "adapter.dx")
    (world "example:limits/provider@1.0.0")))
```

Create `span.dx` with the source API.

```dx
; Describes an interval that includes its lower bound and excludes its upper bound.
(export/struct Range [(lower i32/T) (upper i32/T)])

; Tests whether a value is inside the interval.
(export/fn contains [(span Range) (x i32/T)] bool/T
  (and (<= (get span lower) x) (< x (get span upper))))

; Tests whether the two intervals have a common member.
(export/fn overlaps [(left Range) (right Range)] bool/T
  (and
    (< (get left lower) (get left upper))
    (< (get right lower) (get right upper))
    (< (get left lower) (get right upper))
    (< (get right lower) (get left upper))))

(test "the upper bound belongs to the next interval"
  (let left (new Range -3 6)
    (and (contains left 5) (! (contains left 6)) (! (overlaps left (new Range 6 9))))))
```

Run `dx test span.dx` to check the boundary before adding a component.
A project that names this dependency `limits` can import `limits/span` and use all three declarations.
Only `span` appears in `expose`, so the implementation modules stay internal.

[Inspect the dX interface](../spec/documentation.md#library-help) from this directory.

```sh
dx help --library .
dx help --library . --search overlaps
dx help --sexp --library . | dx select --forms '(form fn)' -
```

The first command lists `Range`, `contains` and `overlaps` under `(import limits/span)`.
The last command prints both function signatures.
Adding the Wasm entry points below leaves these results unchanged.

## Choose a Wasm interface

Put the portable entry points in `wasm.dx` beside the future `adapter.dx`.
The public function name pairs the WIT interface with its member.
Use `root--NAME` for a function exported directly by the world.
To pass an interval as a single value, [declare a record](../spec/components.md#generating-records) in a named interface.
With dX v0.32.0 or later, [share that record](../spec/components.md#sharing-a-type-between-generated-interfaces) across interfaces in one generated world.
For a choice of operations or a typed failure, [declare an enum or variant](../spec/components.md#generating-enums-and-variants) using `export/enum`.

```dx
(import span)

; Returns true when lower ≤ x < upper.
(export/fn bounds--contains [(lower i32/T) (upper i32/T) (x i32/T)] bool/T
  (span/contains (new span/Range lower upper) x))
```

Preview the contract and write it after review.

```sh
dx deps --wit --target provider --print-contract
dx deps --wit --target provider --write-contract
```

The new `wit/lib.wit` takes its identity from the target in `lib.dx`.

```wit
package example:limits@1.0.0;
// Generated by dX from wasm.dx.

interface bounds {
  contains: func(lower: s32, upper: s32, x: s32) -> bool;
}

world provider {
  export bounds;
}
```

Generate the [Wasm bindings](../spec/components.md#generating-all-adapter-modules) and build the component.
The generated `adapter.dx` calls `wasm.dx`.
Pass the implementation name relative to the library source root.
For example, `src/server/wasm.dx` under `(source "src")` would use `--write-adapters server/wasm`.

```sh
dx deps --wit --target provider --write-adapters wasm
dx build --target provider -o limits.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'contains(-3,6,5)' limits.wasm
```

The call returns `true`.
Changing the last argument to `6` returns `false`.
Inspect `wasm-tools component wit limits.wasm` to see that `Range` and `overlaps` stay in dX.

## Check the two interfaces

Commit `wit/lib.wit` and the generated bindings alongside the adapter.
Use these checks on a clean checkout.

```sh
dx deps --wit --target provider --check-contract
dx deps --wit --target provider --check-adapters wasm
dx check --target provider
```

The first check compares the WIT file with the public signatures in `wasm.dx`.
The second compares the generated bindings with the WIT package.
The last checks the implementation against those bindings.
When a target uses the adjacent `wasm.dx` and its generated world, both `dx check --target` and `dx build --target` also reject an outdated contract.
If you add an export, run `--write-contract` and `--write-adapters wasm` again before rebuilding.
A change to a private helper or the body of `span/overlaps` leaves the contract unchanged.

Keep handwritten worlds in sibling files such as `wit/viewer.wit`.
Here only the provider belongs to the library's own targets, so the generator writes `wit/lib.wit`.
If `lib.dx` selects [several local worlds](../spec/components.md#several-worlds-in-one-library), give each its own entry directory and generate `wit/world-NAME.wit` for each world.
When another project already owns the WIT contract, start with its files and run only the [binding generator](../spec/components.md#generating-all-adapter-modules).

## Pass an existing dX record to Wasm

With dX v0.34.0 or later, [select a record from another module](../spec/components.md#selecting-a-type-from-another-module) with `export/type` in `wasm.dx`.
Use the type from `span.dx` directly when the two interfaces should share the same fields.
Start in an empty directory for this variation.

```sh
dx example limits records
cd records/limits
cat >>wasm.dx <<'DX'

; Keeps the lower bound inclusive and the upper bound exclusive.
(export/type bounds--range span/Range)

; Checks a point against the whole interval.
(export/fn bounds--inside [(window bounds--range) (x i32/T)] bool/T
  (span/contains window x))
DX
dx deps --wit --target provider --print-contract --docs
dx deps --wit --target provider --write-contract --adapters
dx deps --wit --target provider --check-contract --adapters
dx build --target provider -o ../records.wasm
dx deps --wit --target provider --check-adapters wasm --check-component ../records.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'inside({lower: -3, upper: 6}, 5)' ../records.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'inside({lower: -3, upper: 6}, 6)' ../records.wasm
```

The two calls return `true` and `false`.
The `--adapters` option updates or checks the generated modules and contract from the same source declarations.
The generated interface now has `record range { lower: s32, upper: s32 }` and `inside: func(window: range, x: s32) -> bool;`.
The adapter passes the record straight to the existing `span/contains` function.
The original three-argument `contains` remains available to existing clients.

Run `dx help --library . --search overlaps` to see the dX operation that stays out of the component.
Adding a field to `span/Range` would now change the WIT contract.
A public `enum` can travel the same way.
For example, a `Basis` with constructors `Pixels`, `Share` and `Percent` keeps those names in dX and exposes [`pixels`, `share` and `percent`](../spec/components.md#generating-enums-and-variants) to the component client.

If the public data should evolve separately, [define the component record](../spec/components.md#generating-records) in `wasm.dx` and convert it at the boundary.

## Replace the implementation

A second implementation can share the same WIT package without using dX.
With the development tools, run `dx deps --wit --target provider --print-contract --docs` in the library directory to [share the function summaries](../spec/components.md#sharing-wit-with-an-implementer).
In this example the summary tells the implementer that `lower ≤ x < upper`.
The signature alone leaves both endpoints ambiguous.
The command prints an independent WIT file and leaves `wit/lib.wit` unchanged.

To go in the other direction, point a dX component target at an existing WIT world.
Run [`dx deps --wit --target provider --export-stubs`](../spec/components.md#starting-from-an-existing-wit-world) to see the dX functions to implement.
Keep the original WIT and replace each trap in the new implementation.

For a small independent example, save this core Wasm module as `other.wat`.
It compares signed integers and returns the canonical Boolean value.

```wat
(module
  (func (export "example:limits/bounds@1.0.0#contains")
    (param $lower i32) (param $upper i32) (param $x i32) (result i32)
    (i32.and
      (i32.le_s (local.get $lower) (local.get $x))
      (i32.lt_s (local.get $x) (local.get $upper)))))
```

Embed the same world and call the replacement.

```sh
wasm-tools component embed --world provider wit other.wat -o other-core.wasm
wasm-tools component new other-core.wasm -o other.wasm
wasmtime run --invoke 'contains(-3,6,5)' other.wasm
```

Both components now export `example:limits/bounds@1.0.0`.
A [component client](../spec/providers.md#composing-a-guest) that imports this interface can use either provider.
Check behavior with the same inputs because a matching WIT signature cannot guarantee equal results.

## Try an implementation in C

Start in `demo` after [building the client](#try-both-implementations).
[Export the WIT package](../spec/components.md#exporting-a-wit-package) for the C implementer.
These steps use wit-bindgen 0.64.1 and Zig 0.17.1.

```sh
mkdir c-provider
dx deps --wit --target provider --export c-provider/wit --docs limits
cd c-provider
wit-bindgen c --world provider wit
```

The C author needs only the exported directory and the name `provider`.
The export checks the provider contract against `wasm.dx` and includes the interval rule in `wit/lib.wit`.
The package also contains the client's `viewer` world.
The header declares the function to implement.
Save this as `interval.c`.

```c
#include "provider.h"

/** Checks whether a signed point lies in a half-open interval. */
bool exports_example_limits_bounds_contains(int32_t lower, int32_t upper, int32_t x) {
  return lower <= x && x < upper;
}
```

Build the component and check it against the exported package.

```sh
zig cc -target wasm32-wasi -mexec-model=reactor -Os provider.c interval.c provider_component_type.o -o core.wasm
wasm-tools component new core.wasm -o c.wasm
wasm-tools component targets --world provider wit c.wasm
```

Back in `demo`, check the returned component against the original package and link it with the existing client.

```sh
cd ..
dx deps --wit --target provider --check-component c-provider/c.wasm limits
dx compose client.wasm --with c-provider/c.wasm -o c-linked.wasm
for point in -4 -3 5 6; do
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "allowed($point)" c-linked.wasm
done
```

This prints the same four answers as the dX provider.
