#!/usr/bin/env bash
# Checks delimiter repairs and verified imports on files and input streams.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
fix=(fix --compiler "$compiler")
broken=$'(fn f [] i32/T\r\n  (+ 1 2 ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)"'
fixed=$'(fn f [] i32/T\r\n  (+ 1 2)) ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)")'
edits="code.dx:2:9: insert '))'"$'\n'"code.dx:4:22: insert ')'"$'\n'
printf %s "$broken" >code.dx
printf %s "$fixed" >repaired
invoke 0 "$fixed" code.dx "${fix[@]}" -
invoke 0 "${edits//code.dx/<stdin>}" code.dx "${fix[@]}" --edits -
invoke 0 "$edits" /dev/null "${fix[@]}" --edits code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits --write code.dx
grep -Fq 'Usage: dx fix' err
invoke 1 '' /dev/null "${fix[@]}" --write --edits code.dx
grep -Fq 'Usage: dx fix' err
printf %s "$broken" | cmp - code.dx

for mode in fix fmt; do
  closed_output 1 repaired "$mode" --compiler "$compiler" -
  full_output 1 repaired "$mode" --compiler "$compiler" -
done

invoke 1 '' code.dx "${fix[@]}" --write -
grep -Fq 'Cannot write to stdin' err
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx
printf %s "$broken" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
cmp repaired code.dx
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx

# Keep the project root for an unsaved caller and validate the exact bytes before publishing.
mkdir -p 'store/lib' 'store/cmd'
printf '%s\n' '(library "store" (expose lib/cart))' >store/lib.dx
printf '%s\n' '(export/fn price [] i32/T 42)' > store/lib/cart.dx
client=$'; Returns the total. 💡\r\n(fn total [] i32/T (c/price))\r\n'
added=$'(import lib/cart :as c)\r\n\r\n'"$client"
bind=("${fix[@]}" --import lib/cart --as c --workspace store --find-library)
printf %s "$client" > draft
invoke 0 "$added" draft "${bind[@]}" --stdin-file store/cmd/total.dx
[[ ! -e store/cmd/total.dx ]] || false
invoke 0 "$added" draft "${fix[@]}" --import lib/cart --as c --workspace store -
invoke 0 "$added" draft "${fix[@]}" --import lib/cart --as c --workspace store --as-module --stdin-file store/cmd/total.dx
invoke 2 '' draft "${fix[@]}" --import lib/cart --as c --workspace store --stdin-file store/cmd/total.dx
grep -Fq 'lib/cart.dx: not found' err
cp draft store/cmd/total.dx
chmod 751 store/cmd/total.dx
invoke 0 "$added" /dev/null "${bind[@]}" store/cmd/total.dx
cmp draft store/cmd/total.dx
invoke 0 '' /dev/null "${bind[@]}" --write store/cmd/total.dx
printf %s "$added" | cmp - store/cmd/total.dx
[[ -x store/cmd/total.dx ]] || false
ln store/cmd/total.dx unchanged
invoke 0 '' /dev/null "${bind[@]}" --write store/cmd/total.dx
[[ unchanged -ef store/cmd/total.dx ]] || false
rm unchanged
invoke 1 '' /dev/null "${fix[@]}" --import std/cli --as c --write store/cmd/total.dx
grep -Fq "import name 'c' is already in use" err
invoke 2 '' /dev/null "${fix[@]}" --import missing --workspace store --find-library --write store/cmd/total.dx
grep -Fq 'missing.dx: not found' err
printf %s "$added" | cmp - store/cmd/total.dx

# An inline namespace with the same spelling does not import the requested file.
printf '%s\n' '(namespace price (export/fn value [] i32/T 42))' > namespace.dx
invoke 1 '' /dev/null "${fix[@]}" --import price --write namespace.dx
grep -Fq "import name 'price' is already in use" err
printf '%s\n' '(namespace price (export/fn value [] i32/T 42))' | cmp - namespace.dx

# A correct alias cannot make the wrong type valid.
printf %s "${client/i32/bool}" > store/cmd/broken.dx
invoke 2 '' /dev/null "${bind[@]}" --write store/cmd/broken.dx
grep -Fq 'function result expects bool/T, got i32/T' err
printf %s "${client/i32/bool}" | cmp - store/cmd/broken.dx
ln -s broken.dx store/cmd/link.dx
invoke 2 '' /dev/null "${bind[@]}" --write store/cmd/link.dx
grep -Fq 'Cannot open fix path' err
[[ -L store/cmd/link.dx && -z $(find store -name '.dx-fix-*' -print -quit) ]] || false
invoke 1 '' draft "${bind[@]}" --write -
grep -Fq 'Usage: dx fix' err
invoke 1 '' draft "${bind[@]}" --write --stdin-file store/cmd/total.dx
grep -Fq 'Usage: dx fix' err

# Resolve only the permitted providers and keep discovery separate from writing.
printf '%s\n' '; Counts items.' '(export/fn count [] i32/T 5)' >store/cart.dx
printf '%s\r\n' '; 🛒' '(fn total [] i32/T (cart/count))' > order
choices=("${fix[@]}" --suggest-import)
answer=$'(import cart)\n(fn count [] i32/T)\nCounts items.\n'
data='[{"target":"cart","name":"cart/count","signature":"(fn count [] i32/T)","documentation":"Counts items."}]'
invoke 0 "$answer" order "${choices[@]}" --workspace store --find-library --stdin-file store/cmd/new.dx
invoke 0 "$data"$'\n' order "${choices[@]}" --json --workspace store --as-module --stdin-file store/cmd/new.dx
[[ ! -e store/cmd/new.dx && ! -e store/dx.lock ]] || false
invoke 0 "$answer" order "${choices[@]}" --workspace store -
(
  cd store
  invoke 2 '' ../order "${choices[@]}" -
  grep -Fq "<stdin>:2:21: unbound name 'cart/count'" err
)
cp order store/cmd/order.dx
invoke 0 "$answer" /dev/null "${choices[@]}" --workspace store --find-library store/cmd/order.dx
invoke 1 '' /dev/null "${choices[@]}" --write store/cmd/order.dx
invoke 1 '' /dev/null "${choices[@]}" --import cart store/cmd/order.dx
invoke 1 '' /dev/null "${choices[@]}" --as c store/cmd/order.dx
cmp order store/cmd/order.dx
invoke 0 $'[]\n' /dev/null "${choices[@]}" --json --workspace store --find-library store/cmd/total.dx
invoke 2 '' /dev/null "${choices[@]}" --workspace store --find-library store/cmd/broken.dx
grep -Fq "unbound name 'c/price'" err

# Suggest only a declared path reachable from the caller's library and preserve its nickname.
mkdir -p customer/src supplier/tiers supplier/internal
printf '%s\n' '(library "client" (source "src") (depend wholesale (path "../supplier")))' >customer/lib.dx
printf '%s\n' '(library "supplier" (expose tiers/rate) (depend hidden (path "internal")))' >supplier/lib.dx
printf '%s\n' '(library "internal" (expose rate))' >supplier/internal/lib.dx
printf '%s\n' '; Calculates the price.' '(export/fn price [] i32/T 42)' >supplier/tiers/rate.dx
cp supplier/tiers/rate.dx supplier/internal/rate.dx
cp supplier/tiers/rate.dx supplier/rate.dx
printf '%s\n' '(fn total [] i32/T (rate/price))' > customer/src/order.dx
provider=$'(import wholesale/tiers/rate)\n(fn price [] i32/T)\nCalculates the price.\n'
invoke 0 "$provider" /dev/null "${choices[@]}" --workspace . --as-module customer/src/order.dx
invoke 0 "$provider" customer/src/order.dx "${choices[@]}" --workspace . --find-library --stdin-file customer/src/draft.dx
invoke 2 '' /dev/null "${choices[@]}" --workspace customer --as-module customer/src/order.dx
grep -Fq 'outside' err
printf '%s\n' '(fn total [] i32/T (rate/price))' | cmp - customer/src/order.dx
[[ ! -e customer/src/draft.dx && ! -e customer/dx.lock ]] || false

# Proposed imports use the draft nickname and resolution for each revision.
mkdir 'price review'
sed 's/wholesale/offer/' customer/lib.dx > 'price review/lib.dx'
cp customer/lib.dx accepted.dx
proposal=(--workspace . --as-module --candidate 'price review')
offer=$'(import offer/tiers/rate)\n(fn price [] i32/T)\nCalculates the price.\n'
preview=$'(import offer/tiers/rate)\n\n(fn total [] i32/T (rate/price))\n'
invoke 0 "$offer" /dev/null "${choices[@]}" "${proposal[@]}" customer/src/order.dx
invoke 0 "$preview" /dev/null "${fix[@]}" --import offer/tiers/rate "${proposal[@]}" customer/src/order.dx
printf '%s\n' '(fn bill [] i32/T (r/price))' > alias
invoke 0 $'(import offer/tiers/rate :as r)\n\n(fn bill [] i32/T (r/price))\n' alias "${fix[@]}" --import offer/tiers/rate --as r \
  --workspace . --find-library --candidate 'price review' --stdin-file customer/src/draft.dx
invoke 2 '' alias "${fix[@]}" --import offer/tiers/rate --as wrong "${proposal[@]}" --stdin-file customer/src/order.dx
grep -Fq "unbound name 'r/price'" err
invoke 2 '' /dev/null "${fix[@]}" --import wholesale/tiers/rate "${proposal[@]}" customer/src/order.dx
invoke 1 '' /dev/null "${fix[@]}" --import offer/tiers/rate "${proposal[@]}" --write customer/src/order.dx
grep -Fq 'accept the dependency update before --write' err
invoke 1 '' customer/src/order.dx "${choices[@]}" --candidate 'price review' -
grep -Fq 'Use --stdin-file FILE.dx' err
invoke 1 '' /dev/null "${choices[@]}" "${proposal[@]}" --candidate customer customer/src/order.dx
invoke 2 '' /dev/null "${choices[@]}" --candidate accepted.dx customer/src/order.dx
grep -Fq 'Expected a readable lib.dx' err
invoke 2 '' /dev/null "${choices[@]}" --candidate 'price review' code.dx
grep -Fq 'Expected a library source file' err
invoke 0 "$provider" /dev/null "${choices[@]}" --workspace . --as-module customer/src/order.dx
cmp accepted.dx customer/lib.dx
printf '%s\n' '(fn total [] i32/T (rate/price))' | cmp - customer/src/order.dx
[[ ! -e customer/src/draft.dx && ! -e customer/dx.lock ]] || false

# A direct standard import needs no workspace, even for a standalone pipe.
say='(fn main [] unit/T (cli/println "hello"))'
printf %s "$say" > greeting
invoke 0 $'(import std/cli)\n\n'"$say" greeting "${fix[@]}" --import std/cli -

# Interrupt the process removing the repair directory after replacement.
(
  set -C
  mkdir bin
  export remove_tool
  remove_tool=$(type -P rm)
  cat >bin/rm <<'SH'
#!/usr/bin/env bash
set -euC
for file do
  case ${file##*/} in
    .dx-repair-*)
      printf '%s\n' "$file" > removed
      for pulse in HUP INT TERM; do kill -s "$pulse" "$$" || exit 1; done ;;
  esac
done
exec "$remove_tool" "$@"
SH
  chmod +x bin/rm
  printf %s "$broken" > interrupted.dx
  PATH="$work/bin:$PATH" invoke 0 '' /dev/null "${fix[@]}" --write interrupted.dx
  cmp repaired interrupted.dx
  IFS= read -r path < removed
  [[ ! -e $path && ! -s err ]] || false
)

# Check both declarations after repair and preserve the CRLF boundaries during a write.
invoke 0 '{"path":"code.dx","line":4,"column":1,"start":40,"end":63,"text":"(fn g [] text/T \"🙂;)\")","head":"fn","name":"g"}'$'\n' \
  /dev/null select --compiler "$compiler" --json '(form fn g)' code.dx
invoke 0 '{"path":"code.dx","line":2,"column":3,"start":18,"end":25,"text":"(+ 1 2)","head":"+","name":"1","replacement":"(+ 1 3)"}'$'\n' \
  /dev/null select --compiler "$compiler" --json --write '(replace (child (form fn f) (form +)) (+ 1 3))' code.dx
printf %s "${fixed/1 2/1 3}" | cmp - code.dx

# A comment containing a bracket must survive repair of the preceding binding.
pair=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2)] ; ]\n    answer))'
complete=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2))] ; ]\n    answer))'
printf %s "$pair" >code.dx
invoke 0 "code.dx:2:32: insert ')'"$'\n' /dev/null "${fix[@]}" --edits code.dx
invoke 0 "$complete" /dev/null "${fix[@]}" code.dx
printf %s "$pair" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
printf %s "$complete" | cmp - code.dx
invoke 0 '' /dev/null check --compiler "$compiler" code.dx

printf '(f :' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits code.dx
mv err diagnostic
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
cmp diagnostic err
grep -Fq 'code.dx:1:4: expected a name' err
printf '(f :' | cmp - code.dx
printf '(fn f [] i32/T\n 1' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
grep -Fq 'code.dx:2:2: ambiguous indentation' err
printf '(fn f [] i32/T\n 1' | cmp - code.dx

# Name the failed step when a full disk prevents staging beside the source.
if [[ $OSTYPE == linux* ]] && unshare -rm true 2>/dev/null; then
  printf '; %0200d\n' {1..60} >padding
  { cat padding; printf '(fn main [] unit/T\n  (let x 1\n    ())\n'; } >broken.dx
  { cat padding; printf '(fn main [] unit/T\n  (let x 1\n    ()))\n'; } >complete.dx
  unshare -rm bash -euc '
    dx=$1 compiler=$2
    mkdir full
    mount -t tmpfs -o size=256k tmpfs full
    cp broken.dx complete.dx full
    cat /dev/zero >full/fill 2>/dev/null || :
    refuse() {
      local code=$1 message=$2 status=0
      shift 2
      "$dx" "$@" >/dev/null 2>full-error || status=$?
      [[ $status == "$code" ]] && grep -Fxq "$message" full-error || {
        echo "Expected status $code and \"$message\", got $status:" >&2
        cat full-error >&2
        exit 1
      }
    }
    refuse 1 "Cannot stage repair: full/broken.dx" fix --compiler "$compiler" --write full/broken.dx
    refuse 2 "Cannot stage source: full/complete.dx" \
      select --compiler "$compiler" --write "(replace (atom x) longer-name)" full/complete.dx
    cmp broken.dx full/broken.dx
    cmp complete.dx full/complete.dx
    [[ -z $(find full -name ".dx-*" -print -quit) ]] || false
    umount full
  ' bash "$repo/dx" "$compiler"
fi
