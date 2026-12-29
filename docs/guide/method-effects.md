# Check which steps of an order call the store

[Documentation](../index.md#walkthroughs) · [Generic methods](../spec/methods.md) · [Host effects](../spec/row-polymorphism.md#static-method-effects)

A preview should work without a store.
Placing a reservation calls the store once.
Confirming a purchase records the sale as well.
Use a generic method to choose the operation and check which host calls each step permits.

With [dX v0.15.0 or later](installation.md#install-a-specific-release) on your path, clear any `DX_COMPILER` override and start in an empty directory.
To use a [current checkout with a compiler seed](compiler.md#select-a-checkout-compiler), follow the setup below.

The [v0.14.0 compiler](https://github.com/dialect-x/dx/releases/tag/v0.14.0) can build the checkout compiler.
Running v0.14.0 directly on this example reports `expected a trait, method and type` at the specialized `method/ref`.
From the checkout root, put the launcher on your path and switch to an empty directory.

```sh
unset DX_COMPILER
export PATH="$PWD:$PATH"
cd "$(mktemp -d)"
```

In a checkout, [`dx --version`](installation.md#identify-the-compiler) can still show the seed version.
The first `dx check` builds or reuses the compiler from the checkout sources.

## Choose the method types

Save this module as `order.dx`.
The trait declares a method with two type parameters.
`Item` is the value being submitted and `Error` is the type of a possible failure.
The method returns a function that finishes the order when called.

```dx
(import std/result)

; Prepares an order and returns a callback that finishes it.
(trait Order
  ((prepare Item Error) [Item] (-> (result/T Item Error)) :static))

; Selects a local preview.
(struct Preview [])

; Selects a purchase through the store.
(struct Store [])

; Reserves the items before the caller confirms.
(import/fn reserve "shop" "reserve" [] unit/T :wasm/type (FnRef unit/T))

; Records a confirmed purchase.
(import/fn record "shop" "record" [] unit/T :wasm/type (FnRef unit/T))

; Returns the item without contacting the store.
(fn (quote Item Error) [(item Item)] (-> (result/T Item Error))
  (lambda [] (variant _ Ok item)))

; Reserves now and records only when the caller finishes.
(fn (purchase Item Error) [(item Item)] (-> (result/T Item Error))
  (do
    (reserve)
    (lambda [] (do (record) (variant _ Ok item)))))

(impl Order Preview (prepare quote))
(impl Order Store (prepare purchase))

; Prepares an integer quantity with text errors.
(fn (order (A Order)) [(count i32/T)] (-> (result/T i32/T text/T))
  :effects [(call (method/ref Order (prepare i32/T text/T) A))]
  (method/static Order (prepare i32/T text/T) A count))

; Previews the quantity without a store.
(export/fn preview [] i32/T :effects []
  (match (apply ((order Preview) 42))
    ((Ok n) n)
    ((Err _) 0)))

; Leaves the purchase unconfirmed.
(export/fn begin-order [] unit/T :effects [reserve]
  (do ((order Store) 42) ()))

; Confirms the purchase and returns its quantity.
(export/fn commit [] i32/T :effects [reserve record]
  (match (apply ((order Store) 42))
    ((Ok n) n)
    ((Err _) 0)))

(test "preview needs no store" (= (preview) 42))
```

The [function imports](../spec/external.md) specify `(FnRef unit/T)` because the store is another dX module and returns a tagged unit value.

The type parameter `A` selects either `Preview` or `Store`.
The method name `(prepare i32/T text/T)` selects an integer quantity and a text error for either implementation.
The quantity alone cannot tell the compiler which error type to use.
Here the result of `order` supplies that information too, so the call can also use the bare name `prepare`.
The effect bound always needs the two types because it grants only this specialization.

## Inspect a call and its permissions

```sh
dx check order.dx
dx type order.dx 35 25
dx definition order.dx 35 25
dx references order.dx 5 5
dx type order.dx 35 47
dx definition order.dx 34 60
dx test order.dx
```

The type at `prepare` is `(-> i32/T (-> (result/T i32/T text/T)))`.
Its definition is on line 5 of the trait.
The call on line 35 and the grant on line 34 both select the receiver `A` declared on line 33.
The preview test runs without a store.

Start on the declaration of `prepare` to [find its references](../../.claude/skills/dx/references/commands/types.md).
The five matches are the declaration, the two implementations, the grant and the call.
Starting on the call with `dx references order.dx 35 25` gives the same five spans.

```sh
dx effects order.dx order
dx effects order.dx preview
dx effects order.dx begin-order
dx effects order.dx commit
```

| Function | What the checker finds |
|---|---|
| `order` | A call to `Order.prepare` on `A` with `(types "i32/T" "text/T")`. |
| `preview` | No imports, reported as `(effects)`. |
| `begin-order` | The call to `shop.reserve` inside `purchase`. |
| `commit` | Both `shop.reserve` and the delayed call to `shop.record`. |

Preview what happens if the callback reserves the order again instead of recording it.
Pipe the [structural edit](../../.claude/skills/dx/references/commands/select.md) straight to the effect checker.

```sh
dx select --source '(replace (form record) (reserve) :expect 1)' order.dx |
  dx effects --stdin-file order.dx commit
dx effects order.dx commit
```

The first report lists only `shop.reserve` and gives the shorter path through the callback.
The second still lists both imports because the file on disk is unchanged.
The report gives one path per import, so use the [execution check](#compare-the-report-with-execution) to count calls.

Change `i32/T` to `bool/T` in the grant on line 34 alone.
The checker shows the written permission `(prepare bool/T text/T)` and the actual call `(prepare i32/T text/T)` in the same diagnostic.
Remove the grant and run `dx effects order.dx order commit`.
The report for `order` gives the reason `trait method (prepare i32/T text/T) on A in Order` because its receiver is still open.
The report for `commit` still finds both imports because it selects `Store`.
Restore the original line before continuing.

## Compare the report with execution

An effect report lists possible calls.
To check their order and count, save this small store as `shop.dx`.
It records a reservation as the digit `1` and a confirmation as `2`.

```lisp
(global (mut events) i32/T 0)

; Returns the events in call order.
(export/fn history [] i32/T (global/get events))

(fn append [(event i32/T)] unit/T
  (global/set events (+ (* (history) 10) event)))

; Records a reservation.
(export/fn reserve [] unit/T (append 1))

; Records a confirmation.
(export/fn record [] unit/T (append 2))
```

Save this command as `verify.dx`.
It checks the history after each operation.

```lisp
(import std/cli)

; Returns a preview without calling the shop.
(import/fn preview "order" "preview" [] i32/T)
; Reserves a quantity without recording a sale.
(import/fn begin-order "order" "begin-order" [] unit/T :wasm/type (FnRef unit/T))
; Completes the purchase.
(import/fn commit "order" "commit" [] i32/T)
; Reads the events from the shared shop instance.
(import/fn history "shop" "history" [] i32/T)

; Checks the quantity and the sequence of store calls after each operation.
(fn main [] unit/T
  (if (and
    (= (preview) 42)
    (= (history) 0)
    (do (begin-order) (= (history) 1))
    (= (commit) 42)
    (= (history) 112))
    (cli/println (history))
    (trap)))
```

Build the modules and load the store before the order processor so the command and the processor share one event log.

```sh
dx build --module shop.dx -o shop.wasm
dx build --module order.dx -o order.wasm
dx build verify.dx -o verify.wasm
wasmtime run --preload shop=shop.wasm --preload order=order.wasm verify.wasm
```

The command prints `112` on success.
The log starts at `0`, stays there during the preview, becomes `1` after a reservation and ends at `112` after a separate purchase.
Skipping or duplicating the confirmation traps the command.

## Check an edit without restarting

The [project check](../../tests/commands/packed-view.sh) runs a client that imports `order.dx`.
It keeps `dx check --stdio` open while changing the callback in `purchase` from `record` to `reserve`.
The report for the client's `submit` loses the call to `record` and shows the shorter path to `reserve` through the returned callback.
The same edit in a `dx build --stdio` session changes the executed log from `112` to `111`.

Changing the initial reservation to `record` instead would violate the `[reserve]` bound on `begin-order`.
Both sessions reject that edit and the builder leaves the last working command in place.
Restoring the original method brings back the two imports and the log `112`.
All edits preserve the file size and modification time.
Run `tests/commands.sh packed-view` in the checkout to repeat the sequence.
