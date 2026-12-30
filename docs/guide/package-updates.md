# Review a Git package update offline

[Documentation](../index.md#walkthroughs) · [Git locks](../spec/dependencies.md#comparing-git-locks) · [Package selection](../spec/package-policy.md)

A shop quotes a shipping fee and prints a currency.
The fee changes in a dependency of the shipping library.
Update that library while keeping the currency at its original commit.
Review exactly what changed, try a waiting period and reproduce both a command and a Wasm component on a second machine.

Use [dX v0.35.0](../../releases/v0.35.0.md) or later with Wasmtime, wasm-tools, Git and Bash.
For dX v0.33.0 or v0.34.0, follow the [earlier walkthrough](https://github.com/dialect-x/dx/blob/v0.34.0/docs/guide/package-updates.md).
Run the blocks in order in the same shell with `dx` on your path.
For a lock comparison on an older compiler, see the [invoice example](../../releases/v0.17.0.md).
To use a [development checkout](compiler.md#select-a-checkout-compiler), run `export PATH="$PWD:$PATH"` from its root first.
The example creates a temporary directory and uses local repositories only.

## Create a registry

```sh
unset DX_COMPILER
lab=$(mktemp -d)
cd "$lab"
mkdir -p registry/stable/{shipping,rates,currency} shop review
git init -q registry
git -C registry config user.name Example
git -C registry config user.email example@example.invalid
git -C registry config commit.gpgSign false
cd registry/stable
echo '(library "currency" (expose label))' > currency/lib.dx
echo '(export/fn code [] text/T "CHF") ; Returns the currency code.' > currency/label.dx
echo '(library "rates" (expose table))' > rates/lib.dx
echo '(export/fn base [] i32/T 5) ; Returns the base fee.' > rates/table.dx
echo '(library "shipping" (depend fees (path "../rates")) (expose quote))' > shipping/lib.dx
cat > shipping/quote.dx <<'DX'
(import fees/table)
; Returns the shipping fee.
(export/fn amount [] i32/T (table/base))
DX
cat > rates/table.test.dx <<'DX'
(import table)
(test "base fee is positive" (> (table/base) 0))
DX
cat > shipping/quote.test.dx <<'DX'
(import fees/table)
(import quote)
(test "shipping uses the base fee" (= (quote/amount) (table/base)))
DX
cat > currency/label.test.dx <<'DX'
(import label)
(import std/text)
(test "currency is CHF" (text/= (label/code) "CHF"))
DX
git add .
git commit -qm "Quote a shipping fee"
first=$(git rev-parse HEAD)
cd "$lab/shop"
dx deps --registry ../registry
dx deps --registry --pin-group stable/shipping ../registry
```

The [registry listing](../spec/dependencies.md#discovering-packages) shows three libraries.
The [pin group](../spec/dependencies.md#finding-packages-to-pin-together) contains only `stable/rates` and `stable/shipping`.
The shop selects two directories explicitly.
Shipping pulls in `rates` through its sibling path, so both will use the same revision.

## Save a trusted starting point

```sh
cat > lib.dx <<DX
(library "shop"
  (depend billing (git "../registry" "$first" "stable/shipping"))
  (depend preview (git "../registry" "$first" "stable/shipping"))
  (depend currency (git "../registry" "$first" "stable/currency"))
  (target postage (component "adapter.dx") (world "example:shop/postage@1.0.0")))
DX
cat > main.dx <<'DX'
(import billing/quote)
(import currency/label)
(import std/cli)
(import std/text)

; Prints the fee and currency.
(fn main [] unit/T (cli/println (text/format (quote/amount) " " (label/code))))
DX
cat > quote.test.dx <<'DX'
(import billing/quote)
(import preview/quote :as preview)
(test "preview agrees with billing" (= (preview/amount) (quote/amount)))
DX
cat > wasm.dx <<'DX'
(import billing/quote)

; Reports the shipping fee to component callers.
(export/fn root--price [] i32/T (quote/amount))
DX
dx fetch
dx deps --wit --target postage --write-contract --adapters
dx run main.dx
dx test quote.test.dx
dx build --target postage -o ../review/current.wasm
wasmtime run --invoke 'price()' ../review/current.wasm
cp lib.dx dx.lock ../review/
```

The command prints `5 CHF` and the component returns `5`.
The [generated WIT](../spec/components.md#generating-wit-from-dx) exposes the price to other languages while the dX command also uses the currency label.
The lock records two nicknames for one shipping library.
In a real review, take the accepted manifest and lock from a trusted revision.
Keep them and any timing evidence outside the proposed change.

## See the effect of one edit

Keep the accepted manifest and lock together.
[Prepare a proposal](../spec/dependencies.md#accepting-a-manifest-and-lock-together) by selecting the shipping library through its `billing` nickname.
Review its new Git requests before fetching anything.

```sh
echo '(export/fn base [] i32/T 7) ; Returns the base fee.' >| ../registry/stable/rates/table.dx
GIT_AUTHOR_DATE=2001-01-01T00:00:00Z GIT_COMMITTER_DATE=2001-01-01T00:00:00Z \
  git -C ../registry commit -qam "Change the base fee"
second=$(git -C ../registry rev-parse HEAD)
dx fetch --prepare-update ../proposal --pin billing "$second"
git -C ../registry diff "$first" "$second" -- stable
diff -u lib.dx ../proposal/lib.dx || test "$?" = 1
dx fetch --plan --candidate ../proposal
```

Both shipping nicknames move together and the currency revision stays put.
The command saves the original files in `../proposal/base` so you can detect intervening edits.
The [direct plan](../spec/dependencies.md#comparing-root-fetch-plans) shows both nicknames and the two revisions now allowed for this repository.
Inspect the edit to `table.dx` and the manifest separately.
Review any new `allow-git` grants and editable paths even when a lock comparison would be empty.

After approving the Git requests, resolve the proposal and save the resulting lock alongside its manifest.
The [fetch](../spec/dependencies.md#keeping-the-current-project-usable) adds verified snapshots to the shop's cache.
The shop keeps using its accepted files.

```sh
dx fetch --resolve-update ../proposal
cmp lib.dx ../review/lib.dx
cmp dx.lock ../review/dx.lock
review=(--compare-lock --candidate ../proposal)
dx deps "${review[@]}" --files
dx deps --json "${review[@]}" > ../review/proposal
dx deps --json --candidate ../proposal > ../review/graph
```

The [comparison](../spec/dependencies.md#comparing-git-locks) uses the active lock as its baseline and runs offline.
It reports `shipping` once with a new commit and the same digest.
The path to `rates` is `billing` followed by `fees`.
The [file comparison](../spec/dependencies.md#finding-modified-files) reports `(modified "table.dx")` in `rates`.
Both versions are still in the shop’s cache, so this works without access to the registry.
The pinned currency and the nickname bindings are unchanged.

The fee changes without a change to the function's name or type.
Check the program and try the new fee in a separate test file.
Keep the existing suite in place until you accept the proposal.

```sh
dx help --library . --dependency billing --candidate ../proposal --search amount
dx check --candidate ../proposal main.dx
cp quote.test.dx quote-preview.dx
cat >> quote-preview.dx <<'DX'
(test "shipping costs seven" (= (quote/amount) 7))
DX
dx test --candidate ../proposal quote-preview.dx
dx build --candidate ../proposal main.dx -o ../review/preview.wasm
wasmtime ../review/preview.wasm
dx build --candidate ../proposal --target postage -o ../review/next.wasm
dx deps --wit --candidate ../proposal --target postage --check-component ../review/next.wasm
wasmtime run --invoke 'price()' ../review/next.wasm
wasmtime run --invoke 'price()' ../review/current.wasm
dx test quote.test.dx
dx run main.dx
cmp lib.dx ../review/lib.dx
cmp dx.lock ../review/dx.lock
```

The catalog still lists `billing/quote/amount`.
The [caller check](../spec/commands.md#checking-a-caller-before-accepting-a-lock) follows the shipping library to the new `rates` snapshot.
The [tests](../spec/tests.md#testing-a-proposed-lock) confirm that both nicknames quote the same price and that the new fee is seven.
The [preview](../spec/commands.md#building-a-caller-before-accepting-a-lock) prints `7 CHF` and the ordinary command still prints `5 CHF`.
Both components implement the same contract and return `7` and `5` respectively.

You can also run examples in the shop's README against the proposal.
A saved page can contain several independent [test fences](../spec/tests.md#testing-a-proposed-lock).

```sh
cat > README.md <<'MD'
# Delivery charges

~~~dx
(import billing/quote)
(test "the fee is positive" (> (quote/amount) 0))
~~~

The proposed fee is seven.

~~~dx
(import billing/quote)
(test "the fee is seven" (= (quote/amount) 7))
~~~
MD
dx test --list --candidate ../proposal README.md
dx test --jobs 2 --candidate ../proposal quote-preview.dx README.md
cmp dx.lock ../review/dx.lock
```

The two source tests and both examples pass with one copy of the proposal.
With the original fee, only the first one passes.

## Try a consumer waiting period

Both Git dates on the new commit say 2001.
The shop first observed the new pins at noon on Monday, December 28, 2026.
It waits 48 hours before accepting them.
If your policy does not require [pin observations](../spec/dependencies.md#checking-the-age-of-git-pins), skip to [replay](#replay-the-accepted-lock) and omit all options after `--accept-update ../proposal`.

These commands simulate the consumer’s clock.
In a real review, use a trusted clock and keep the observations and accepted lock outside the proposed checkout.

```sh
dx deps "${review[@]}" --observe-at 2026-12-28T12:00:00Z > ../review/observations
status=0
dx fetch --accept-update ../proposal --min-age 48h \
  --as-of 2026-12-30T11:59:59Z --observations ../review/observations || status=$?
test "$status" = 1
dx deps --json "${review[@]}" --min-age 48h \
  --as-of 2026-12-30T12:00:00Z --observations ../review/observations > ../review/ready
cmp ../review/ready ../review/proposal
cmp lib.dx ../review/lib.dx
cmp dx.lock ../review/dx.lock
```

The early installation fails and lists the shipping library and its rates dependency on stderr.
One second later both have waited long enough.
The last check prints the original comparison and `cmp` succeeds silently.
Currency kept its pin, so it needs no new observation.

If another proposal replaces just one pin, append a fresh observation with `>>` after verifying the change.
The earliest matching observation starts the wait for each exact pin.
An older record for the same library cannot shorten the wait for a different revision.
See [evidence for a waiting period](../spec/package-policy.md#opt-in-waiting-period) for the limits of this approach.

## Replay the accepted lock

Pause other readers and writers while you [accept both files](../spec/dependencies.md#accepting-a-manifest-and-lock-together).
The command checks for local edits and verifies the new graph and waiting period offline before changing either file.
It restores the original manifest if installing the lock fails.
Keep the trusted copies in `../review` until you finish checking the result.
After an interruption, compare both files with the originals and the proposal before resuming work.

Copy the accepted inputs into a fresh project.
The locked fetch in this new directory can contact Git.
Move the registry away before testing, building and running.

```sh
dx fetch --accept-update ../proposal --min-age 48h \
  --as-of 2026-12-30T12:00:00Z --observations ../review/observations
cmp lib.dx ../proposal/lib.dx
cmp dx.lock ../proposal/dx.lock
mv quote-preview.dx quote.test.dx
dx deps --json | cmp - ../review/graph
dx deps --json --compare-lock ../review/dx.lock | cmp - ../review/proposal
mkdir ../replay
cp -R lib.dx dx.lock main.dx quote.test.dx wasm.dx adapter.dx wit ../replay/
cd ../replay
dx fetch --locked
mv ../registry ../offline
dx deps
dx test quote.test.dx
dx build main.dx -o shop.wasm
cmp shop.wasm ../review/preview.wasm
dx build --target postage -o postage.wasm
cmp postage.wasm ../review/next.wasm
wasmtime run --invoke 'price()' postage.wasm
dx run main.dx
cmp dx.lock ../shop/dx.lock
```

The fresh shop prints `7 CHF` and returns `7` through WIT.
Both builds and the accepted lock match the reviewed bytes.
Replaying an accepted lock needs no age check.

## Test the affected libraries

The review identified `stable/rates/table.dx` as the edited file.
Run the [affected packages](../spec/dependencies.md#selecting-affected-packages) from the registry checkout of the second commit, now in `offline`.
The shop's Git pins still point at the original location.

```sh
cd ../offline
dx deps --registry --affected stable/rates --print0 . | dx test --workspace . --files0-from -
cd ../replay
```

The two tests cover the base fee and the shipping library that uses it.
The currency test stays out of this selection.
Run the shop's own test separately because Git pins do not create edges to local directories.

## Restore from another project

For a shorter example with just the installed tools, see [Move a build offline](../../releases/v0.18.0.md#move-a-build-offline).
With the registry still offline, copy the reviewed inputs into a third project.
The original shop still has snapshots from both revisions.
[Export](../spec/dependencies.md#exporting-reviewed-snapshots) only the packages in its current lock into a new directory.
Compare the files with the fresh locked Git fetch in `replay`.

```sh
dx fetch --locked --export "../reviewed packages" ../shop
diff -r _build/dx-deps "../reviewed packages"
mkdir ../copy
cp -R lib.dx dx.lock main.dx quote.test.dx wasm.dx adapter.dx wit ../copy/
dx deps --json > graph.json
cd ../copy
dx fetch --locked --from "../reviewed packages"
mv "../reviewed packages" ../transferred
dx deps --json | cmp - ../replay/graph.json
dx test quote.test.dx
dx build main.dx -o shop.wasm
cmp shop.wasm ../replay/shop.wasm
cmp dx.lock ../shop/dx.lock
dx run main.dx
cd ../replay
```

The copy also prints `7 CHF`.
It uses only its own cache after restoration.
You can also use `--from ../shop/_build/dx-deps` directly when the other project is available.
That cache can contain additional revisions and unrelated packages.
The [snapshot reader](../spec/dependencies.md#restoring-snapshots-without-git) checks the files named in your lock and ignores the rest.
If a dependency supplies a component, [transfer the provider build](deployment.md#transfer-the-inputs) separately and check the new composition plan.

## Share one copy across projects

Two projects can send their packages in the same directory.
From `replay`, [preview the transfer](../spec/dependencies.md#planning-a-snapshot-transfer) and export both copies of the shop.

```sh
dx fetch --locked --plan . ../copy
dx fetch --locked --export ../shared . ../copy
diff -r ../shared ../transferred
```

Both projects appear under `projects`.
Their locks request the same snapshots, so `transfer.bytes` is half of `requested.bytes`.
The exported files match the single-project export.
A receiver can restore either project with `dx fetch --locked --from ../shared` using its own manifest and lock.

## Send only new snapshots

Simulate another shop that already has the first lock and its three packages.
Restore them from the original shop's cache while the registry is offline.

```sh
mkdir ../update
cp ../review/lib.dx ../review/dx.lock ../update/
dx fetch --locked --from ../shop/_build/dx-deps ../update
```

Give the sender the receiving shop's earlier lock.
The [smaller export](../spec/dependencies.md#skipping-snapshots-the-receiver-already-has) still reports all three pins.
Only the rates snapshot has to travel.
Currency kept its pin and shipping moved to a new commit with the same files.

```sh
dx fetch --locked --export ../changes --candidate ../proposal --since-lock ../update/dx.lock ../shop
cp -R main.dx wasm.dx adapter.dx wit ../update/
cp -R ../proposal ../incoming
cd ../update
dx fetch --locked --from ../changes --candidate ../incoming
dx build --candidate ../incoming main.dx -o preview.wasm
dx build --candidate ../incoming --target postage -o preview-postage.wasm
cmp ../replay/shop.wasm preview.wasm
cmp ../replay/postage.wasm preview-postage.wasm
dx run main.dx
cmp lib.dx ../review/lib.dx
cmp dx.lock ../review/dx.lock
```

The receiver checks the new rates alongside its cached currency and shipping files.
The two previews match the accepted shop while the receiver still prints `5 CHF`.
If the receiver has lost the currency snapshot, supply the earlier export as well or use the [full export](#restore-from-another-project).

Review the [new Git requests](../spec/dependencies.md#comparing-root-fetch-plans) and contents independently on the receiver.
This receiver accepts the reviewed pins immediately.
To enforce a waiting period, record the receiver's own observations and apply its policy at acceptance.

```sh
dx fetch --plan --candidate ../incoming
dx deps --compare-lock --candidate ../incoming --files
dx fetch --accept-update ../incoming
dx build main.dx -o shop.wasm
dx build --target postage -o postage.wasm
cmp shop.wasm preview.wasm
cmp postage.wasm preview-postage.wasm
dx run main.dx
wasmtime run --invoke 'price()' postage.wasm
cd ../replay
```

The commands now agree on seven and both installed builds match the receiver's previews.

## Start a new project from both transfers

You can use the two transfers directly in a clean project.
To try this from `replay`, export the first set of packages from the original shop's cache using the earlier lock in `review`.
Run [the previous step](#send-only-new-snapshots) first to create `changes`.

```sh
dx fetch --locked --from ../shop/_build/dx-deps ../review
dx fetch --locked --export ../original ../review
mkdir ../combined
cp -R lib.dx dx.lock main.dx wasm.dx adapter.dx wit ../combined/
dx fetch --locked --from ../original --from ../changes ../combined
mv ../original ../sent-first
mv ../changes ../sent-update
dx build ../combined/main.dx -o ../combined/shop.wasm
cmp shop.wasm ../combined/shop.wasm
cmp dx.lock ../combined/dx.lock
dx run ../combined/main.dx
```

The new shop prints `7 CHF`.
It takes currency and shipping from the first transfer and rates from the update.
It uses its own files after the transfers have moved.
The [first directory found](../spec/dependencies.md#restoring-snapshots-without-git) for a snapshot must contain the complete, correct copy.
If validation fails, replace the damaged copy before trying again.
Try the [session report](session-report.md) to repeat the transfer with published packages and a streaming application.
[Build a guest and native host](native-host.md) to use the transferred sources with a C compiler.

## Check what a lock leaves out

An empty comparison can accompany a new repository grant or an editable dependency.
Try both edits in another proposal while the registry is still offline.
The editable path is relative to the project even though the declaration lives in a separate directory.

```sh
mkdir ../draft discount
echo '(library "discount")' > discount/lib.dx
sed '1s|$| (allow-git "../extra") (depend local (path "discount"))|' lib.dx > ../draft/lib.dx
cp dx.lock ../draft/
dx deps --compare-lock dx.lock --candidate ../draft
dx fetch --plan --candidate ../draft
dx deps --candidate ../draft
cmp lib.dx ../replay/lib.dx
cmp dx.lock ../replay/dx.lock
```

The lock comparison prints `(lock-changes)` because the Git pins and their bindings have stayed the same.
The [complete graph](../spec/dependencies.md#resolving-dependencies) shows the new `local` nickname for `discount`.
The [plan comparison](../spec/dependencies.md#comparing-root-fetch-plans) lists only these additions.
The new dependency has `kind` set to `path` and the new repository has `allowGit` set to `true` with no direct commits.
Both entries have a `null` value for `before`.
Read the editable sources and review who controls the extra repository before accepting either change.
