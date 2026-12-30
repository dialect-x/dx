# Review a Git package update offline

[Documentation](../index.md#walkthroughs) · [Git locks](../spec/dependencies.md#comparing-git-locks) · [Package selection](../spec/package-policy.md)

A shop quotes a shipping fee and prints a currency.
The fee changes in a dependency of the shipping library.
Update that library while keeping the currency at its original commit.
Review exactly what changed, try a waiting period and rebuild the shop from the accepted lock.

Use [dX v0.20.0](../../releases/v0.20.0.md) or later with Git and Bash.
With dX v0.17.0 through v0.19.0, follow the [invoice example](../../releases/v0.17.0.md) to compare locks after a fetch.
Run the blocks in order in the same shell with `dx` on your path.
The [optional repeat transfer](#send-only-new-snapshots) requires [dX v0.21.0](../../releases/v0.21.0.md) or later.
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
pin_shipping() {
  cat >| lib.dx <<DX
(library "shop"
  (depend billing (git "../registry" "$1" "stable/shipping"))
  (depend preview (git "../registry" "$1" "stable/shipping"))
  (depend currency (git "../registry" "$first" "stable/currency")))
DX
}
pin_shipping "$first"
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
dx fetch
dx run main.dx
dx test quote.test.dx
cp lib.dx dx.lock ../review/
```

The shop prints `5 CHF`.
The lock records two nicknames for one shipping library.
In a real review, take the accepted manifest and lock from a trusted revision.
Keep them and any timing evidence outside the proposed change.

## See the effect of one edit

Save the proposed lock separately so the shop keeps its accepted lock during review.

```sh
echo '(export/fn base [] i32/T 7) ; Returns the base fee.' >| ../registry/stable/rates/table.dx
GIT_AUTHOR_DATE=2001-01-01T00:00:00Z GIT_COMMITTER_DATE=2001-01-01T00:00:00Z \
  git -C ../registry commit -qam "Change the base fee"
second=$(git -C ../registry rev-parse HEAD)
pin_shipping "$second"
dx fetch --plan --compare ../review/lib.dx
dx fetch --print-lock > ../review/candidate.lock
cmp dx.lock ../review/dx.lock
review=(--compare-lock ../review/dx.lock --candidate ../review/candidate.lock)
dx deps "${review[@]}" --files
dx deps --json "${review[@]}" > ../review/proposal
```

The [direct plan](../spec/dependencies.md#comparing-root-fetch-plans) shows both nicknames for shipping and the two revisions now allowed for this repository.
The [fetch](../spec/dependencies.md#preparing-a-candidate-lock) installs verified snapshots and prints the proposed lock.
The current `dx.lock` still has the old pins.
Ordinary builds will reject the changed manifest until you accept the proposed lock or restore the original manifest.

The [comparison](../spec/dependencies.md#comparing-git-locks) runs offline.
It reports `shipping` once with a new commit and the same digest.
The path to `rates` is `billing` followed by `fees`.
The [file comparison](../spec/dependencies.md#finding-modified-files) reports `(modified "table.dx")` in `rates`.
Both versions are still in the shop’s cache, so this works without access to the registry.
The pinned currency and the nickname bindings are unchanged.

Inspect the edit to `table.dx` and check the manifest separately.
Review any new `allow-git` grants and editable paths even when a lock comparison is empty.

```sh
git -C ../registry diff "$first" "$second" -- stable
diff -u ../review/lib.dx lib.dx || test "$?" = 1
```

With [dX v0.27.0](../../releases/v0.27.0.md) or later, you can also check the caller before accepting the update.
The fee changes without a change to the function's name or type.
Check the program and add a test for the price the shop expects to charge.

```sh
dx help --library . --dependency billing --candidate ../review/candidate.lock --search amount
dx check --candidate ../review/candidate.lock main.dx
cat >> quote.test.dx <<'DX'
(test "shipping costs seven" (= (quote/amount) 7))
DX
dx test --candidate ../review/candidate.lock quote.test.dx
cmp dx.lock ../review/dx.lock
```

The catalog still lists `billing/quote/amount`.
The [caller check](../spec/commands.md#checking-a-caller-before-accepting-a-lock) follows the shipping library to the new `rates` snapshot.
The [tests](../spec/tests.md#testing-a-proposed-lock) confirm that both nicknames quote the same price and that the new fee is seven.
The installed lock still records the original fee's revision.

With [dX v0.28.0](../../releases/v0.28.0.md) or later you can also run examples in the shop's README against the proposal.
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
dx test --list --candidate ../review/candidate.lock README.md
dx test --candidate - README.md < ../review/candidate.lock
cmp dx.lock ../review/dx.lock
```

Both examples pass with the proposed fee.
With the original fee, only the first one passes.

## Try a consumer waiting period

Both Git dates on the new commit say 2001.
The shop first observed the new pins at noon on Monday, December 28, 2026.
It waits 48 hours before accepting them.
Skip to [replay](#replay-the-accepted-lock) if your policy does not require [pin observations](../spec/dependencies.md#checking-the-age-of-git-pins).

These commands simulate the consumer’s clock.
In a real review, use a trusted clock and keep the observations and accepted lock outside the proposed checkout.

```sh
dx deps "${review[@]}" --observe-at 2026-12-28T12:00:00Z > ../review/observations
status=0
dx deps "${review[@]}" --min-age 48h \
  --as-of 2026-12-30T11:59:59Z --observations ../review/observations || status=$?
test "$status" = 1
dx deps --json "${review[@]}" --min-age 48h \
  --as-of 2026-12-30T12:00:00Z --observations ../review/observations > ../review/ready
cmp ../review/ready ../review/proposal
cmp dx.lock ../review/dx.lock
```

The first check lists the shipping library and its rates dependency on stderr.
One second later both have waited long enough.
The last check prints the original comparison and `cmp` succeeds silently.
Currency kept its pin, so it needs no new observation.

If another proposal replaces just one pin, append a fresh observation with `>>` after verifying the change.
The earliest matching observation starts the wait for each exact pin.
An older record for the same library cannot shorten the wait for a different revision.
See [evidence for a waiting period](../spec/package-policy.md#opt-in-waiting-period) for the limits of this approach.

## Replay the accepted lock

Check that the original lock is still in place and [accept the reviewed file](../spec/dependencies.md#accepting-a-reviewed-lock).
Acceptance verifies the local graph again, preserves the candidate file and installs the same bytes without contacting Git.
Keep the reviewed inputs unchanged between approval and acceptance.

Copy the accepted inputs into a fresh project.
The locked fetch in this new directory can contact Git.
Move the registry away before testing, building and running.

```sh
cmp dx.lock ../review/dx.lock
dx fetch --accept-lock ../review/candidate.lock
cmp dx.lock ../review/candidate.lock
dx deps --json --compare-lock ../review/dx.lock | cmp - ../review/proposal
mkdir ../replay
cp lib.dx dx.lock main.dx quote.test.dx ../replay/
cd ../replay
dx fetch --locked
mv ../registry ../offline
dx deps
dx test quote.test.dx
dx build main.dx -o shop.wasm
dx run main.dx
cmp dx.lock ../shop/dx.lock
```

The fresh shop prints `7 CHF` and keeps the accepted lock byte for byte.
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
cp lib.dx dx.lock main.dx quote.test.dx ../copy/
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

With a current checkout, two projects can send their packages in the same directory.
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

This optional step requires dX v0.21.0 or later.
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
dx fetch --locked --export ../changes --since-lock ../update/dx.lock ../shop
cp lib.dx dx.lock main.dx ../update/
dx fetch --locked --from ../changes ../update
dx build ../update/main.dx -o ../update/shop.wasm
cmp shop.wasm ../update/shop.wasm
```

The receiver checks the new rates alongside its cached currency and shipping files.
If the receiver has lost the currency snapshot, supply the earlier export as well or use the [full export](#restore-from-another-project).

## Start a new project from both transfers

With a current checkout, you can use the two transfers directly in a clean project.
To try this from `replay`, export the first set of packages from the original shop's cache using the earlier lock in `review`.
Run [the previous step](#send-only-new-snapshots) first to create `changes`.

```sh
dx fetch --locked --from ../shop/_build/dx-deps ../review
dx fetch --locked --export ../original ../review
mkdir ../combined
cp lib.dx dx.lock main.dx ../combined/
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
Try both edits in a disposable copy while the registry is still offline.

```sh
cp -R ../replay ../draft
cd ../draft
mkdir discount
echo '(library "discount")' > discount/lib.dx
sed '1s|$| (allow-git "../extra") (depend local (path "discount"))|' ../replay/lib.dx >| lib.dx
dx deps --compare-lock ../replay/dx.lock
dx fetch --plan
dx fetch --plan --compare ../replay/lib.dx
cmp dx.lock ../replay/dx.lock
```

The lock comparison prints `(lock-changes)` because the Git pins and their bindings have stayed the same.
The [direct plan](../spec/dependencies.md#resolving-dependencies) lists `../extra` in `allowed` and the new `local` nickname for `discount` in `paths`.
The [plan comparison](../spec/dependencies.md#comparing-root-fetch-plans) lists only these additions.
The new dependency has `kind` set to `path` and the new repository has `allowGit` set to `true` with no direct commits.
Both entries have a `null` value for `before`.
Read the editable sources and review who controls the extra repository before accepting either change.
