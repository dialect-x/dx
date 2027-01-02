#!/usr/bin/env bash
# Checks typed patch previews, writes and recovery from invalid source.
set -euo pipefail
source "$(dirname -- "$0")/replace-fixture.sh"
source "$(dirname -- "$0")/edit-fixture.sh"
"$repo/dx" check --compiler "$compiler" "$repo/tests/fixtures/select-bounded.dx"
folder=$(mktemp -d "$work/checked patch XXXXXX")
file=$folder/entry.dx
definition='(fn answer [] i32/T (dep/value))'
original=$'(import dep)\r\n'"$definition"$' ; original\r\n'
edited=$'(import dep)\r\n(fn answer [] bool/T (dep/enabled)) ; original\r\n'
printf %s "$original" >"$file"
printf %s '(export/fn value [] i32/T 42) (export/fn enabled [] bool/T true)' >"$folder/dep.dx"

# Verify the file after every invocation, including previews and rejected writes.
checked() {
  local code=$1 output=$2 contents=$3
  shift 3
  invoke "$code" "$output" /dev/null select --compiler "$compiler" --check "$@" "$file"
  printf %s "$contents" | cmp - "$file"
}

replace_fixture constant "$original" '(dep/value)' 42
checked 0 "$constant" "$original" --source '(replace (exact (dep/value)) 42 :expect 1)'
replace_fixture wrapped "$original" '(dep/value)' '(+ 1 (dep/value))'
checked 0 "$wrapped" "$original" --source '(rewrite (form dep/value) (+ 1 (:use)) :expect 1)'
sibling=$'(test "value" (= (answer) 42))\r\n'
splice="(splice (form fn answer) [${sibling}(:use)] :expect 1)"
tested=$'(import dep)\r\n'"$sibling$definition"$' ; original\r\n'
checked 0 "$tested" "$original" --source "$splice"
replace_fixture missing "$splice" '(= (answer) 42)' '(missing)'
checked 2 '' "$original" --write "$missing"
grep -Fq missing err
replace_fixture failing "$splice" '(= (answer) 42)' '(= (answer) 43)'
checked 2 '' "$original" --test "$file" --write "$failing"
grep -Fq 'FAIL value' err
checked 0 "$file:2:1: $definition => $sibling$definition"$'\n' "$tested" --test "$file" --write "$splice"

printf %s "$original" >"$file"
mismatch='function result expects i32/T, got bool/T'
checked 2 '' "$original" --write '(rewrite (form dep/value) (= 42 (:use)))'
grep -Fq "$mismatch" err
# A failing second edit must prevent a valid first edit from being written.
remove='(remove (atom stale) :expect 1)'
checked 2 '' "$original" --write "(patch (replace (atom answer) renamed :expect 1) $remove)"
grep -Fq 'edit 2 expected 1 match, found 0' err
checked 2 '' "$original" --write "$remove"
grep -Fq 'edit 1 expected 1 match, found 0' err

change='(replace (atom dep/value) dep/enabled)'
for option in '' --write --source; do
  checked 2 '' "$original" ${option:+"$option"} "$change"
  grep -Fq "$file:2:" err
  grep -Fq "$mismatch" err
done
patch="(patch $change (replace (atom i32/T) bool/T))"
type_diff="$file:2:15: i32/T => bool/T"$'\n'
preview="$type_diff$file:2:22: dep/value => dep/enabled"$'\n'
checked 0 "$preview" "$original" "$patch"
checked 0 "$edited" "$original" --source "$patch"
counted='(patch (replace (atom dep/value) dep/enabled :expect 1) (replace (atom i32/T) bool/T :expect 1))'
checked 0 "$preview" "$edited" --workspace "$work" --write "$counted"

# Only the complete result needs to type-check.
replace_fixture broken "$original" dep/value dep/enabled
printf %s "$broken" >"$file"
checked 0 "$type_diff" "$edited" --write '(replace (atom i32/T) bool/T)'
checked 2 '' "$edited" '(atom answer)'
checked 2 '' "$edited" "$change" "$file"
checked 1 '' "$edited" --write "$change"
checked 2 '' "$edited" --write '(remove (form import))'
grep -Fq 'dep/enabled' err
inline='(patch (remove (form import)) (replace (form dep/enabled) true))'
expected=$'\r\n(fn answer [] bool/T true) ; original\r\n'
checked 0 "$expected" "$edited" --source "$inline"
removed="$file:1:1: (import dep) => <removed>"$'\n'"$file:2:22: (dep/enabled) => true"$'\n'
checked 0 "$removed" "$expected" --write "$inline"

# Keep the last newline of the directory in both the edit and the caller grants.
check_directory_name() (
  local folder=$'orders\n' file suite caller change
  mkdir orders "$folder"
  printf '%s\n' '(export/fn price [] i32/T 9)' >orders/price.dx
  file=$folder/price.dx
  caller=$folder/quote.dx
  suite=$folder/quote.test.dx
  printf '%s\n' '(library "orders" (expose price))' >"$folder/lib.dx"
  printf '%s\n' '(export/fn price [] i32/T 41)' >"$file"
  printf '%s\n' '(import price)' '(export/fn total [] i32/T (price/price))' >"$caller"
  printf '%s\n' '(import quote)' '(test "price" (= (quote/total) 42))' >"$suite"
  change='(replace (atom 41) 42 :expect 1)'
  checked 0 "$file:1:27: 41 => 42"$'\n' $'(export/fn price [] i32/T 42)\n' --workspace "$folder" --as-module \
    --against "$caller" --test "$suite" --write "$change"
  [[ ! -s err ]] || false
  printf '(export/fn price [] i32/T 9)\n' | cmp - orders/price.dx
)
check_directory_name

# A parent component after a directory link belongs to its physical target.
check_link_parent() (
  local file=other/link/../entry.dx change='(replace (atom 41) 42 :expect 1)'
  mkdir -p billing/child other
  ln -s ../billing/child other/link
  printf '%s\n' '(fn fee [] i32/T 17)' '(test "other" false)' >other/entry.dx
  printf '%s\n' '(fn fee [] i32/T 41)' '(test "fee" (= (fee) 42))' >billing/entry.dx
  checked 0 "$file:1:18: 41 => 42"$'\n' $'(fn fee [] i32/T 42)\n(test "fee" (= (fee) 42))\n' \
    --test "./$file" --write "$change"
  [[ ! -s err ]] || false
  printf '%s\n' '(fn fee [] i32/T 17)' '(test "other" false)' | cmp - other/entry.dx
)
check_link_parent

# Check an imported module under its qualified name and an ordinary entry under its own name.
mkdir -p shop/src/menu shop/tests
printf '%s\n' '(library "shop" (source "src") (expose menu/items))' >shop/lib.dx
printf '%s\n' '(export/fn width [] i32/T 42)' >shop/src/view.dx
file=shop/src/menu/items.dx
original=$'(import view)\n(export/fn select [] i32/T (select (view/width) 0 true))\n'
printf %s "$original" >"$file"
replace_fixture edited "$original" '0 true' '1 true'
change='(replace (atom 0) 1 :expect 1)'
preview="$file:2:49: 0 => 1"$'\n'
checked 0 "$preview" "$original" --as-module "$change"
checked 0 "$edited" "$original" --workspace shop --as-module --source "$change"
checked 2 '' "$original" --workspace shop --find-library --write "$change"
grep -Fq "$work/$file:2:12: 'select' is reserved" err
checked 2 '' "$original" --workspace shop/src --as-module --write "$change"
grep -Fq -- '--as-module requires a module in a library' err
checked 2 '' "$original" --workspace shop/tests --as-module --write "$change"
grep -Fq 'Expected an entry inside the granted workspace' err
checked 2 '' "$original" --as-module --write '(replace (atom 0) true)'
grep -Fq "$work/$file:2:49: argument 2 of 'select' expects i32/T, got bool/T" err
checked 0 "$preview" "$edited" --as-module --write "$change"
# Even an unchanged revision must see a change to the imported file.
printf '%s\n' '(export/fn width [] bool/T false)' >shop/src/view.dx
checked 2 '' "$edited" --as-module --write '(replace (atom 1) 1)'
grep -Fq "$work/$file:2:" err
printf '%s\n' '(export/fn width [] i32/T 42)' >shop/src/view.dx
file=shop/tests/use.dx
original=$'(import view)\n(fn example [] i32/T (view/width))\n'
printf %s "$original" >"$file"
replace_fixture edited "$original" '(view/width)' '(+ 1 (view/width))'
change='(rewrite (form view/width) (+ 1 (:use)))'
checked 2 '' "$original" --as-module --source "$change"
grep -Fq 'expected a local .dx module under shop/src' err
checked 0 "$edited" "$original" --find-library --source "$change"
invoke 0 "$edited" "$file" select --check --find-library --source "$change" --stdin-file shop/tests/new.dx
[[ ! -e shop/tests/new.dx ]] || false
checked 0 "$file:2:22: (view/width) => (+ 1 (view/width))"$'\n' "$edited" --workspace shop --find-library --write "$change"
for option in --as-module --find-library; do
  invoke 2 '' "$file" select --compiler "$compiler" --check "$option" "$change" -
  grep -Fq -- "$option requires a named source" err
done

# Use a named revision even when the saved source differs or the path is new.
buffer=$'(import view)\r\n(export/fn select [] i32/T (select (view/width) 20 false))\r\n'
printf %s "$buffer" >buffer
replace_fixture revised "$buffer" '20 false' '21 false'
change='(replace (atom 20) 21 :expect 1)'
saved=shop/src/menu/items.dx
cp "$saved" before
for file in "$saved" shop/src/menu/new.dx; do
  invoke 0 "$revised" buffer select --compiler "$compiler" --check --as-module --source "$change" --stdin-file "$file"
  invoke 0 "$file:2:49: 20 => 21"$'\n' buffer select --check --workspace shop --as-module "$change" --stdin-file "$file"
  row='{"path":"'"$file"'","line":2,"column":49,"start":63,"end":65,"text":"20","replacement":"21"}'
  invoke 0 "$row"$'\n' buffer select --compiler "$compiler" --json --check --as-module "$change" --stdin-file "$file"
  invoke 2 '' buffer select --check --as-module --source '(replace (atom 20) true)' --stdin-file "$file"
  grep -Fq "$work/$file:2:49: argument 2 of 'select' expects i32/T, got bool/T" err
  invoke 1 '' buffer select --check --as-module '(replace (atom 7) 1)' --stdin-file "$file"
  [[ ! -s err ]] || false
  cmp before "$saved"
  [[ ! -e shop/src/menu/new.dx ]] || false
done
invoke 0 $'20\n' buffer select --forms '(inside (file "new.dx") (atom 20))' --stdin-file "$file"
invoke 0 "$revised" buffer select --source "$change" --stdin-file "$file"
invoke 1 '' buffer select '(inside (file "other.dx") (atom 20))' --stdin-file "$file"

# Flag and workspace errors must leave the input descriptor at its original position.
reject_buffer() {
  local status=0
  exec 6<buffer
  "$repo/dx" select --compiler "$compiler" "$@" <&6 >|out 2>|err || status=$?
  [[ $status == 2 && ! -s out && -s err ]] || exit 1
  cmp - buffer <&6
  exec 6<&-
  cmp before "$saved"
}
reject_buffer --write "$change" --stdin-file "$saved"
reject_buffer --check --write "$change" --stdin-file "$saved"
reject_buffer --check --as-module --find-library "$change" --stdin-file "$saved"
reject_buffer --check --workspace shop/tests --as-module "$change" --stdin-file "$saved"
grep -Fq 'Expected an entry inside the granted workspace' err
reject_buffer --check "$change" --stdin-file missing/entry.dx
reject_buffer --check "$change" --stdin-file wrong.md
reject_buffer --check "$change" --stdin-file -
reject_buffer --check "$change" --stdin-file
reject_buffer --check "$change" --stdin-file "$saved" "$file"
reject_buffer --check '(atom 20)' --stdin-file "$saved"
reject_buffer --check --against absent.dx "$change" --stdin-file "$saved"
reject_buffer --check --workspace shop/src --against shop/tests/use.dx "$change" --stdin-file "$saved"
grep -Fq 'Expected an entry inside the granted workspace' err
reject_buffer --check --against - "$change" --stdin-file "$saved"
reject_buffer --check --against shop/tests/use.dx --against absent.dx "$change" --stdin-file "$saved"
grep -Fq 'Cannot read entry:' err
reject_buffer --test shop/tests/use.dx "$change" --stdin-file "$saved"
reject_buffer --check --test absent.dx "$change" --stdin-file "$saved"
reject_buffer --check --test-module absent.dx "$change" --stdin-file "$saved"
reject_buffer --check --workspace shop/src --against-module shop/tests/use.dx "$change" --stdin-file "$saved"
grep -Fq 'Expected an entry inside the granted workspace' err
reject_buffer --check --test shop/src/menu/new.dx --against absent.dx "$change" --stdin-file shop/src/menu/new.dx
grep -Fxq "Cannot read entry: $work/absent.dx" err
reject_buffer --check --against shop/src/menu/new.dx "$change" --stdin-file shop/src/menu/new.dx
grep -Fxq "Cannot read entry: $work/shop/src/menu/new.dx" err
reject_buffer --check --test shop/tests/use.dx --against absent.dx "$change" --stdin-file "$saved"
grep -Fq 'Cannot read entry:' err
reject_buffer --check --test page.md "$change" --stdin-file "$saved"

# A self-consistent module change can still invalidate a direct or transitive caller.
caller='shop/tests/order total.dx'
printf '%s\n' '(import menu/items)' '(fn total [] i32/T (+ 1 (items/select)))' >"$caller"
file=$saved
original=$(<before)$'\n'
breaking='(replace (form export/fn select) (export/fn select [] bool/T true) :expect 1)'
checked 0 $'(import view)\n(export/fn select [] bool/T true)\n' "$original" --as-module --source "$breaking"
for option in --write --json --source; do
  checked 2 '' "$original" --workspace shop --as-module --against "$caller" "$option" "$breaking"
  grep -Fq "$work/$caller:2:" err
  grep -Fq "argument 2 of '+' expects i32/T, got bool/T" err
done
checked 2 '' "$original" --against shop/tests/use.dx --as-module --write '(replace (atom 1) 9)'
grep -Fq 'not an editable import' err
invoke 0 "$revised" buffer select --check --as-module --against "$caller" --source "$change" --stdin-file "$saved"
invoke 2 '' buffer select --check --against "$caller" --as-module --source "$breaking" --stdin-file "$saved"
grep -Fq "$work/$caller:2:" err
cmp before "$saved"
file=shop/src/view.dx
original=$'(export/fn width [] i32/T 42)\n'
checked 2 '' "$original" --as-module --against "$caller" --write '(replace (form export/fn width) (export/fn width [] bool/T true))'
grep -Fq "$work/$saved:2:" err
replace_fixture edited "$original" 42 43
checked 0 "$file:1:27: 42 => 43"$'\n' "$edited" --against "$caller" --workspace shop --as-module --write '(replace (atom 42) 43)'
"$repo/dx" check --compiler "$compiler" --find-library "$caller"

# A patch can type-check throughout the program and still break the caller's result.
original=$edited
suite='shop/tests/price check.test.dx'
printf '%s\n' '(import menu/items)' '(test "price" (= (items/select) 43))' >"$suite"
different='(replace (atom 43) 42 :expect 1)'
checked 0 $'(export/fn width [] i32/T 42)\n' "$original" --as-module --against "$suite" --source "$different"
for option in --json --source --write; do
  checked 2 '' "$original" --test "$suite" --workspace shop --as-module "$option" "$different"
  printf '%s\n' "$work/$suite:2:15: FAIL price (returned false)" '  (= (items/select) 43)' \
    '  expected: 43' '    actual: 42' | cmp - err
done
checked 2 '' "$original" --as-module --test "$caller" --write "$different"
grep -Fxq 'No tests found' err
checked 2 '' "$original" --as-module --test "$file" --write "$different"
grep -Fxq 'No tests found' err
checked 2 '' "$original" --as-module --against "$file" --write "$different"
grep -Fxq 'Use --stdin-file to replace the entry itself.' err

# Each suite must see the same draft and the first failure must suppress every output format.
earlier='shop/tests/earlier λ.test.dx'
printf '%s\n' '(import view)' '(test "earlier" (= (view/width) 42))' >"$earlier"
for option in --json --source --write; do
  checked 2 '' "$original" --test "$earlier" --workspace shop --against "$caller" --as-module \
    --test "$suite" --test "$caller" "$option" "$different"
  printf '%s\n' "$work/$suite:2:15: FAIL price (returned false)" '  (= (items/select) 43)' \
    '  expected: 43' '    actual: 42' | cmp - err
done
printf '%s\n' '(import view)' '(test "loaded" (view/width))' >shop/tests/load.test.dx
checked 2 '' "$original" --as-module --test shop/tests/load.test.dx --against "$caller" --write \
  '(replace (form export/fn width) (export/fn width [] bool/T true))'
grep -Fq "$work/$saved:2:" err
checked 2 '' "$original" --test "$caller" --as-module --test "$suite" --write "$different"
grep -Fxq 'No tests found' err
checked 0 $'(export/fn width [] i32/T 42)\n' "$original" --test "$earlier" --as-module --against "$caller" \
  --against shop/tests/use.dx --source "$different"
[[ ! -s err ]] || false

invoke 2 '' buffer select --check --as-module --test "$suite" --source "$change" --stdin-file "$saved"
grep -Fxq '    actual: 21' err
replace_fixture valid "$buffer" '20 false' '43 false'
invoke 0 "$valid" buffer select --check --test "$suite" --as-module --against "$caller" --source '(replace (atom 20) 43)' --stdin-file "$saved"
[[ ! -s err ]] || false
cmp before "$saved"

# An ordinary passing test cannot hide a failing example in the caller.
cat >shop/tests/example.dx <<'DX'
(import menu/items)
; Returns the selected price.
; @example
; ```dx
; (test "guard" (= (items/select) 43))
; ```
(fn price [] i32/T (items/select))
(test "positive" (> (price) 0))
DX
checked 2 '' "$original" --as-module --test shop/tests/example.dx --write "$different"
grep -Fq 'FAIL guard' err
grep -Fxq '    actual: 42' err

# Keep output from the tests out of the preview and publish only the successful edit.
same='(replace (atom 43) (+ 40 3) :expect 1)'
row='{"path":"'"$file"'","line":1,"column":27,"start":26,"end":28,"text":"43","replacement":"(+ 40 3)"}'
checked 0 "$row"$'\n' "$original" --json --as-module --test "$suite" "$same"
[[ ! -s err ]] || false
replace_fixture edited "$original" 43 '(+ 40 3)'
checked 0 "$file:1:27: 43 => (+ 40 3)"$'\n' "$edited" --as-module --test "$suite" --against "$caller" \
  --test shop/tests/example.dx --write "$same"
[[ ! -s err ]] || false
"$repo/dx" test --compiler "$compiler" --find-library "$suite" >|saved-run
grep -Fxq '1 passed, 0 failed, 0 file errors' saved-run

# An editor can cancel the command or replace the module while the tests are running.
check_during_tests() (
  mkdir during
  export ORIGINAL_WASMTIME
  ORIGINAL_WASMTIME=$(type -P wasmtime)
  export EDITED_SOURCE="$PWD/$file"
  cat >during/wasmtime <<'SH'
#!/usr/bin/env bash
set -euCo pipefail
for argument do
  if [[ $argument == --import-buffer ]]; then
    if [[ -n ${SELECTOR_PID-} ]]; then
      "$ORIGINAL_WASMTIME" "$@"
      kill -s "$CANCEL_SIGNAL" "$SELECTOR_PID"
      exit
    fi
    printf '%s\n' '(export/fn width [] i32/T 9)' >"$EDITED_SOURCE.new"
    mv -f -- "$EDITED_SOURCE.new" "$EDITED_SOURCE"
  fi
done
exec "$ORIGINAL_WASMTIME" "$@"
SH
  chmod +x during/wasmtime
  export PATH="$PWD/during:$PATH" TMPDIR="$PWD/during"
  unset SELECTOR_PID
  revert='(replace (exact (+ 40 3)) 43 :expect 1)'
  check_cancelled_edit() {
    local signal=$1 expected=$2 status=0 stage
    shift 2
    # Keep the pipe open on fd 8 even while the test command redirects its output.
    {
      CANCEL_SIGNAL=$signal "$@" bash -c 'export SELECTOR_PID=$$; exec "$@"' -- \
        "$repo/dx" select --compiler "$compiler" --check --as-module --test "$suite" --write "$revert" "$file" 8>&1 |
        cat >|cancelled
    } 2>|cancel.err || status=$?
    if [[ $status != "$expected" || -s cancelled ]]; then
      printf 'Unexpected selector output or status %s after %s\n' "$status" "$signal" >&2
      cat cancel.err cancelled >&2
      exit 1
    fi
    printf %s "$edited" | cmp - "$file"
    for stage in shop/src/.dx-select-* during/.dx-tool-*; do [[ ! -e $stage ]] || exit 1; done
  }
  check_cancelled_edit TERM 143
  # Background workers can inherit an ignored interrupt that Bash cannot reset.
  if env --default-signal=INT true 2>/dev/null; then
    check_cancelled_edit INT 130 env --default-signal=INT
  fi
  checked 2 '' $'(export/fn width [] i32/T 9)\n' --as-module --test "$suite" --write "$revert"
  grep -Fxq 'File changed during edit' err
)
check_during_tests

# Run the module's own example and a caller in the order requested.
mkdir -p amounts/src amounts/tests
file=amounts/src/fee.dx
printf '%s\n' '(library "amounts" (source "src") (expose fee))' >amounts/lib.dx
cat >"$file" <<'DX'
(export/fn select [] i32/T 1)
; Returns a fee.
; @example
; ```dx
; (test "local" (= (amount) 42))
; ```
(export/fn amount [] i32/T 41)
(test "positive" (> (amount) 0))
DX
suite=amounts/tests/charge.test.dx
printf '%s\n' '(import fee)' '(test "caller" (= (fee/amount) 42))' >"$suite"
original=$(<"$file")$'\n'
replace_fixture edited "$original" 'i32/T 41' 'i32/T 42'
change='(replace (atom 41) 42 :expect 1)'
wrong='(replace (atom 41) 43 :expect 1)'
checked 2 '' "$original" --as-module --test "./$file" --test "$suite" --write "$wrong"
grep -Fq "$work/$file:5:17: FAIL local" err
grep -Fxq '    actual: 43' err
checked 2 '' "$original" --as-module --test "$suite" --test "$file" --source "$wrong"
grep -Fq "$work/$suite:2:16: FAIL caller" err
new=amounts/src/draft.dx
invoke 0 "$edited" "$file" select --compiler "$compiler" --check --as-module --test "$new" --source "$change" --stdin-file "./$new"
[[ ! -s err && ! -e $new ]] || false
invoke 0 "$edited" "$file" select --check --as-module --test-module "$new" --source "$change" --stdin-file "./$new"
[[ ! -s err && ! -e $new ]] || false

# A saved library caller can expose a built-in name and still call the built-in in its body.
price=amounts/src/price.dx
cat >"$price" <<'DX'
(import fee)
(export/fn select [] i32/T (select (fee/amount) 0 true))
(fn total [] i32/T (+ (fee/amount) 1))
(test "adjusted" (= (total) 43))
DX
checked 2 '' "$original" --as-module --against "$price" --source "$change"
grep -Fq "$work/$price:2:12: 'select' is reserved for a built-in operation" err
checked 0 "$edited" "$original" --as-module --against-module "$price" --source "$change"
checked 2 '' "$original" --as-module --against-module "$price" --write '(replace (atom amount) tax)'
grep -Fq "$work/$price:2:" err
checked 2 '' "$original" --test-module "$price" --as-module --test "$file" --write "$wrong"
grep -Fq "$work/$price:4:18: FAIL adjusted" err
grep -Fxq '    actual: 44' err
checked 2 '' "$original" --workspace amounts --as-module --test-module "$suite" --write "$change"
grep -Fxq 'tests/charge.test.dx: expected a local .dx module under src' err
invoke 0 "$edited" "$file" select --check --as-module --test-module "$price" --source "$change" --stdin-file "$file"
printf %s "$original" | cmp - "$file"
checked 0 "$file:7:28: 41 => 42"$'\n' "$edited" --workspace amounts --as-module --test "$file" \
  --test-module "$price" --test "$suite" --write "$change"
[[ ! -s err ]] || false
