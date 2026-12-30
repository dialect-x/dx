# Review a component deployment offline

[Documentation](../index.md#walkthroughs) · [Component providers](../spec/providers.md) · [Glossary](../glossary.md)

The [widget](../../tests/fixtures/component/viewport/widget.dx) centers a box in a viewport.
A separate component supplies the width.
Move the widget to a second project with just the reviewed sources, plan and provider build.
Check which paths changed, reproduce the component offline and catch a change that a single test input misses.

Use a [source checkout](compiler.md#select-a-checkout-compiler) at v0.19.0 or later for the widget and its provider.
To work with just the installed commands, try the [printer example](../../releases/v0.19.0.md).
Start a fresh Bash session in the checkout root with Git, Wasmtime and `wasm-tools` on your path.
Run the blocks in order in that session.
Everything lives in a temporary directory and the only Git repository you need to create is local.

## Pin the display contract

The sender has a guest in `studio` and a provider in `display`.
Pin the [WIT interfaces](../../tests/fixtures/component/viewport/wit), the [provider declaration](../../tests/fixtures/component/viewport/host/compact/provider.json) and the [400-pixel implementation](../../tests/fixtures/component/viewport/host/compact/metrics.dx) together.
The guest takes its world from the dependency with `(from display)`.

```bash
unset DX_COMPILER
export PATH="$PWD:$PATH"
viewport="$PWD/tests/fixtures/component/viewport"
lab=$(mktemp -d)
cd "$lab"
lab=$PWD
mkdir -p sender/{display/host/compact,stage,studio,delivery} receiver/screen
cd sender
export DX_CACHE_DIR="$PWD/cache"
git init -q --template= display
echo '(library "display")' > display/lib.dx
cp -R "$viewport/wit" display/
cp "$viewport/host/compact/"{metrics.dx,provider.json} display/host/compact/
git -C display add .
git -C display -c user.name=Example -c user.email=example@example.invalid \
  -c commit.gpgSign=false commit -qm "Supply a 400 pixel viewport"
revision=$(git -C display rev-parse HEAD)
cp "$viewport/widget.dx" studio/
cat > studio/lib.dx <<DX
(library "studio"
  (depend display (git "../display" "$revision"))
  (target widget (component "widget.dx")
    (world "dx:viewport/widget@0.1.0" (from display))))
DX
dx fetch --workspace . studio
```

The fetch writes `studio/dx.lock` and a private copy of the pinned sources.
The lock identifies the source revision.
A [separate inventory](../spec/providers.md#publishing-artifacts-for-a-pinned-dependency) records the provider files you build from it.

## Publish one build

Run the [example builder](../../tests/fixtures/component/viewport/build-metrics.sh) from the checkout against the pinned implementation.
It writes a core module, a component and an inventory to `stage`.
Publish that inventory into the sender’s local store.

```bash
(
  cd display/host/compact
  DX_PROVIDER_STAGE="$lab/sender/stage" DX_PROVIDER_TARGET=metrics \
    DX_PROVIDER_TRIPLE=wasm32-unknown-unknown DX_PROVIDER_PROFILE=release \
    DX_PROVIDER_ID=compact sh "$viewport/build-metrics.sh"
)
cd studio
variant=(display metrics wasm32-unknown-unknown release compact)
dx build --workspace .. --publish-pinned-provider "${variant[@]}" ../stage/artifacts.json
```

The five arguments in `variant` name the dependency, build target, triple, profile and provider.
Here `metrics` is the external build target and `compact` is the implementation.

## Record the sender’s plan

The [selection](../spec/providers.md#resolving-providers-from-dependencies) grants the widget access to the width and chooses `display/compact`.
The provider declares `linux-x86-64` as its deployment platform.
The component itself targets portable Wasm, so you can run this example on any of the [supported hosts](installation.md).

```bash
selection=(--provider-dependency display --provider-target display metrics
  --feature component-model --feature wasmtime-48 --grant width
  --select-provider display/compact)
inspect=(--workspace .. --json --target widget --resolve linux-x86-64 component
  "${selection[@]}" --artifacts wasm32-unknown-unknown release --composition-plan)
compose=(--workspace .. --target widget --compose-providers linux-x86-64
  wasm32-unknown-unknown release "${selection[@]}")
dx deps "${inspect[@]}" > ../delivery/original.json
dx build "${compose[@]}" --verify-plan ../delivery/original.json -o original.wasm
dx run "${compose[@]}" --verify-plan ../delivery/original.json --invoke 'center(50)'
```

The last command prints `175` because the widget leaves 350 pixels to divide between two sides.
Keep the [original plan](../spec/providers.md#inspecting-a-composition-plan) for review.
It records the selected provider, interface connections and digests of the guest, provider and composed component.

## Transfer the inputs

[Export the locked sources](package-updates.md#restore-from-another-project) and [the selected provider build](../spec/providers.md#exporting-a-published-provider) separately.
In a real transfer, verify who supplied the lock, plan and build inventory before accepting them.
An inventory can confirm that the files match its digests without establishing who built them.
If the sender offers several builds, use dX v0.21.0 or later to [review the inventories](provider-builds.md) before you request any build files.
Keep an independent copy of the selected inventory and pass it to [`--verify-inventory`](../spec/providers.md#importing-a-published-provider) when importing the delivery.

```bash
cp lib.dx dx.lock widget.dx ../delivery/
dx fetch --workspace .. --locked --export ../delivery/sources
dx build --workspace .. --export-pinned-provider "${variant[@]}" ../delivery/metrics
cd "$lab"
mv sender/delivery receiver/
mv sender retired
cd receiver/screen
export DX_CACHE_DIR="$lab/receiver/cache"
cp ../delivery/{lib.dx,dx.lock,widget.dx,original.json} .
dx fetch --workspace .. --locked --from ../delivery/sources
dx build --workspace .. --import-pinned-provider "${variant[@]}" ../delivery/metrics/artifacts.json
cmp dx.lock ../delivery/dx.lock
mv ../delivery "$lab/retired/"
```

The sender and the delivery directory are now outside the receiver’s workspace.
The receiver has a fresh cache, its own snapshots and a [verified copy](../spec/providers.md#importing-a-published-provider) of the build.
The original repository at `../display` is absent.
The lock is byte-for-byte identical.

## Review the differences

```bash
dx deps "${inspect[@]}" > received.json
dx deps --compare-plan original.json received.json
```

Expect five `path` lines and no `value` lines.

| Field | Reason |
|---|---|
| `/entry` and `/imports/0/path` | The guest moved from `studio/widget.dx` to `screen/widget.dx`. |
| `/artifacts/0/files/0/path` and `/artifacts/0/files/1/path` | The receiver gives the copied core module and component a new build directory. |
| `/composition/edges/0/artifact` | The guest’s interface now points at that copy of the component. |

The [comparison](../spec/providers.md#comparing-composition-plans) exits successfully even when the two reports differ.
Review each changed path and investigate any `value` change before continuing.
The sender’s plan still names the old paths, so [verify against the reviewed receiving plan](../spec/providers.md#verifying-a-recorded-composition-plan).

```bash
dx build "${compose[@]}" --verify-plan received.json -o received.wasm
dx run "${compose[@]}" --verify-plan received.json --invoke 'center(50)'
dx run "${compose[@]}" --verify-plan received.json --invoke 'center(400)'
```

The answers are `175` and `0`.
A 400-pixel box fits exactly.

## Catch a change that still returns 175

Try a [structural edit](../../.claude/skills/dx/references/commands/select.md) that rejects an exact fit.
Keep the old source so you can restore it.

```bash
dx select --source '(replace (exact (> size available)) (>= size available))' widget.dx > changed.dx
mv widget.dx ../saved.dx
mv changed.dx widget.dx
dx deps "${inspect[@]}" > changed.json
dx deps --compare-plan received.json changed.json
```

This time there are two `value` changes, at `/composition/guestSha256` and `/composition/composedSha256`.
The provider digest and the lock stayed the same.
Building the edited guest with `--verify-plan received.json` now fails with `Composition plan guest digest differs`.

After reviewing the edit, run the new plan on both inputs.
Restore the original code and check that it reproduces the earlier component.

```bash
dx run "${compose[@]}" --verify-plan changed.json --invoke 'center(50)'
dx run "${compose[@]}" --verify-plan changed.json --invoke 'center(400)'
mv ../saved.dx widget.dx
dx build "${compose[@]}" --verify-plan received.json -o restored.wasm
cmp received.wasm restored.wasm
```

The narrower box still returns `175`, but the exact fit now returns `-1`.
The final `cmp` prints nothing when the restored build is identical.
Use `printf '%s\n' "$lab"` to find the temporary directory before you close the Bash session.
