# Shared by the unpacked and managed release checks.
expect() {
  local expected=$1 actual
  shift
  actual=$("$@")
  if [[ $actual != "$expected" ]]; then
    printf 'Expected %q from %q but got %q\n' "$expected" "$*" "$actual" >&2
    exit 1
  fi
}

# Checks the exit status even when Bash 3.2 ignores a failed conditional under set -e.
expect_status() {
  local expected=$1 status=0
  shift
  "$@" || status=$?
  if [[ $status != "$expected" ]]; then
    printf 'Expected status %s from %q but got %s\n' "$expected" "$*" "$status" >&2
    exit 1
  fi
}

# A nested suite needs its enclosing library to import from the source directory.
check_nested_library() (
  mkdir -p "$work/nested project/lib"/{src,tests}
  cd "$work/nested project"
  printf '%s\n' '(library "sample" (source "src") (expose answer))' > lib/lib.dx
  printf '%s\n' '(export/fn value [] i32/T 42)' '(export/fn select [] i32/T (select 42 0 true))' > lib/src/answer.dx
  printf '%s\n' '(import answer)' '(test "nested" (= (answer/value) 42))' > lib/tests/value.test.dx
  "$1" check --find-library lib/tests/value.test.dx
  expect_status 0 "$1" check --as-module lib/src/answer.dx
  "$1" check --find-library --stdin-import lib/src/answer.dx lib/tests/value.test.dx <<'DX'
(export/fn value [] i32/T 43)
DX
  expect_status 1 "$1" check --find-library --stdin-import lib/src/answer.dx lib/tests/value.test.dx \
    > rejected.out 2> rejected.err <<'DX'
(export/fn value [] bool/T false)
DX
  [[ ! -s rejected.out ]] || exit 1
  grep -Fq "$(pwd -P)/lib/tests/value.test.dx:2:" rejected.err
  expect '(-> i32/T)' "$1" type --as-module lib/src/answer.dx 2 12
  expect '(effects)' "$1" effects --as-module lib/src/answer.dx select
  expect $'(export/fn value [] i32/T 42)\n(export/fn select [] i32/T (select 42 1 true))' \
    "$1" select --check --as-module --against lib/tests/value.test.dx --source '(replace (atom 0) 1 :expect 1)' lib/src/answer.dx
  expect_status 2 "$1" select --check --as-module --against lib/tests/value.test.dx --write \
    '(replace (form export/fn value) (export/fn value [] bool/T false) :expect 1)' lib/src/answer.dx > stopped.out 2> stopped.err
  [[ ! -s stopped.out ]] || exit 1
  grep -Fq "$(pwd -P)/lib/tests/value.test.dx:2:" stopped.err
  grep -Fxq '(export/fn value [] i32/T 42)' lib/src/answer.dx
  "$1" select --check --workspace . --find-library --write '(replace (atom 42) (+ 40 2) :expect 1)' lib/tests/value.test.dx > edit
  grep -Fxq '(test "nested" (= (answer/value) (+ 40 2)))' lib/tests/value.test.dx
  local draft=lib/src/draft.dx
  expect $'(export/fn select [] i32/T (select 9 0 true))\n(export/fn fee [] i32/T 9)\n(test "fee" (= (fee) 9))' \
    "$1" select --check --as-module --test "$draft" --source '(replace (atom 7) 9 :expect 2)' --stdin-file "$draft" <<'DX'
(export/fn select [] i32/T (select 7 0 true))
(export/fn fee [] i32/T 7)
(test "fee" (= (fee) 9))
DX
  [[ ! -e $draft ]] || exit 1
  expect '(-> bool/T)' "$1" type --as-module --stdin-file lib/src/answer.dx 1 12 <<'DX'
(export/fn select [] bool/T true)
DX
  expect "$(pwd -P)/lib/src/answer.dx:1:12" "$1" definition --find-library lib/tests/value.test.dx 2 20
  printf '%s\n' check 'check-source "(export/fn select [] i32/T 1)"' | "$1" check --as-module --stdio lib/src/answer.dx > replies
  printf '%s\n' '{"ok":true}' '{"ok":true}' | cmp - replies
  expect_status 2 "$1" check --find-library > missing.out 2> missing.err
  [[ ! -s missing.out ]] || exit 1
  grep -q 'dx check [^|]*--find-library' missing.err
  expect $'ok lib/tests/value.test.dx · nested\n1 passed, 0 failed, 0 file errors' \
    "$1" test --find-library --stdin-import lib/src/answer.dx lib/tests/value.test.dx <<'DX'
(export/fn value [] i32/T (compile (+ 41 1)))
DX
  expect_status 1 "$1" test --find-library --stdin-import lib/src/answer.dx lib/tests/value.test.dx \
    > revised.out 2> revised.err <<'DX'
(export/fn value [] i32/T 43)
DX
  grep -Fxq '0 passed, 1 failed, 0 file errors' revised.out
  grep -Fxq '  (= (answer/value) (+ 40 2))' revised.err
  grep -Fxq '    actual: 43' revised.err
  expect_status 2 "$1" select --check --as-module --test lib/tests/value.test.dx --write \
    '(replace (atom 42) 43 :expect 2)' lib/src/answer.dx > failed.out 2> failed.err
  [[ ! -s failed.out ]] || exit 1
  grep -Fxq '    actual: 43' failed.err
  grep -Fxq '(export/fn value [] i32/T 42)' lib/src/answer.dx
  "$1" select --check --as-module --test lib/tests/value.test.dx --write \
    '(replace (atom 42) (+ 40 2) :expect 2)' lib/src/answer.dx > applied
  grep -Fxq '(export/fn value [] i32/T (+ 40 2))' lib/src/answer.dx
  expect $'ok lib/tests/value.test.dx · nested\n1 passed, 0 failed, 0 file errors' \
    "$1" test --workspace . --find-library lib
  if "$1" check --workspace lib/tests --find-library lib/tests/value.test.dx > out 2> error; then exit 1; fi
  grep -Fq 'answer.dx: not found' error
  check_updated_consumer "$1"
)

# Verify that an installed build sees the revision that passed the sibling library's tests.
check_updated_consumer() (
  mkdir client
  printf '%s\n' '(library "client" (depend sample (path "../lib")))' >client/lib.dx
  cat >client/cost.dx <<'DX'
(import sample/answer)
(export/fn total [] i32/T (+ (answer/value) 1))
(export/fn select [] i32/T (select (total) 0 true))
(test "updated total" (= (total) 44))
DX
  printf '%s\n' '(import cost)' '(import std/cli)' '(import std/text)' \
    '(fn main [] unit/T (cli/println (text/format (cost/total))))' >client/order.dx
  local module=lib/src/answer.dx suite=client/order.test.dx
  cat >"$suite" <<'DX'
(import cost)
; Returns the amount due.
; @example
; ```dx
; (test "total" (= (cost/total) 44))
; ```
(export/fn due [] i32/T (cost/total))
(test "positive" (> (due) 0))
DX
  local passed=$'ok client/order.test.dx · total\nok client/order.test.dx · positive\n2 passed, 0 failed, 0 file errors'
  local patch='(replace (inside (form export/fn value) (atom 2)) 3 :expect 1)'
  "$1" build --workspace . client/order.dx -o order.wasm
  expect 43 wasmtime order.wasm
  cp -p "$module" original
  "$1" check --workspace . --stdio client/order.dx > caller.replies <<'REQUESTS'
check
check-import "lib/src/answer.dx" "(export/fn value [] bool/T true)"
check-import "lib/src/answer.dx" "(export/fn value [] i32/T 44)"
check-import "std/text.dx" ""
check
REQUESTS
  cmp - caller.replies <<EXPECTED
{"ok":true}
{"ok":false,"diagnostic":"$(pwd -P)/client/cost.dx:2:30: argument 1 of '+' expects i32/T, got bool/T"}
{"ok":true}
{"ok":false,"diagnostic":"std/text.dx: not an editable import of client/order.dx"}
{"ok":true}
EXPECTED
  "$1" test --workspace . --stdio "$suite" > suite.replies <<'REQUESTS'
test
list-import "lib/src/answer.dx" "(export/fn value [] i32/T 43)"
test-import "lib/src/answer.dx" "(export/fn value [] i32/T 43)"
results-import "lib/src/answer.dx" "(export/fn value [] i32/T 43)"
test
REQUESTS
  cmp - suite.replies <<'EXPECTED'
{"status":1,"stdout":"ok client/order.test.dx · positive\n1 passed, 1 failed, 0 file errors\n","stderr":"client/order.test.dx:5:17: FAIL total (returned false)\n  (= (cost/total) 44)\n  expected: 44\n    actual: 43\n"}
{"status":0,"stdout":"client/order.test.dx:5:17 total\nclient/order.test.dx:8:18 positive\n","stderr":""}
{"status":0,"stdout":"ok client/order.test.dx · total\nok client/order.test.dx · positive\n2 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":0,"stdout":"ok client/order.test.dx · total\nok client/order.test.dx · positive\n2 passed, 0 failed, 0 file errors\n","stderr":"","outcome":"passed","results":[{"label":"total","line":5,"column":17,"outcome":"pass"},{"label":"positive","line":8,"column":18,"outcome":"pass"}]}
{"status":1,"stdout":"ok client/order.test.dx · positive\n1 passed, 1 failed, 0 file errors\n","stderr":"client/order.test.dx:5:17: FAIL total (returned false)\n  (= (cost/total) 44)\n  expected: 44\n    actual: 43\n"}
EXPECTED
  "$1" select --check --workspace . --as-module --against-module client/cost.dx \
    --against client/order.dx --source "$patch" "$module" > preview
  expect $'client/order.test.dx:5:17 total\nclient/order.test.dx:8:18 positive' \
    "$1" test --workspace . --list --stdin-import "$module" "$suite" < preview
  expect "$passed" "$1" test --workspace . --stdin-import "$module" "$suite" < preview
  "$1" build --workspace . --stdin-import "$module" client/order.dx -o preview.wasm < preview
  expect 44 wasmtime preview.wasm
  local draft='(export/fn value [] i32/T (+ 40 3))\n(export/fn select [] i32/T (select (+ 40 2) 0 true))\n'
  printf '%b' "$draft" | cmp - preview
  "$1" build --workspace . --stdio client/order.dx -o resident.wasm > builds <<REQUESTS
build
build-import "lib/src/answer.dx" "$draft"
build-import "lib/src/answer.dx" "(export/fn value [] bool/T true)"
REQUESTS
  cmp - builds <<EXPECTED
{"ok":true}
{"ok":true}
{"ok":false,"diagnostic":"$(pwd -P)/client/cost.dx:2:30: argument 1 of '+' expects i32/T, got bool/T"}
EXPECTED
  cmp preview.wasm resident.wasm
  "$1" build --workspace . client/order.dx -o saved.wasm
  cmp saved.wasm order.wasm
  cmp original "$module"
  "$1" select --check --workspace . --as-module --against client/order.dx --test-module client/cost.dx \
    --test "$suite" --write "$patch" "$module" > updated
  cmp preview "$module"
  touch -r original "$module"
  "$1" build --workspace . client/order.dx -o order.wasm
  cmp preview.wasm order.wasm
  expect 44 wasmtime order.wasm
  expect "$passed" "$1" test --workspace . "$suite"
)

# Check the same replies from the ordinary pipeline and the installed dX session driver.
check_resident_replies() {
  local requests=(check 'type 5 34' 'definition 5 34' 'effects main'
    'check-source "(fn f [] i32/T true)"' check 'definition 5 34')
  local verifier
  verifier=$(mktemp -d "$work/reply checker.XXXXXXXX")
  cp "${BASH_SOURCE[0]%/*}/../verify/check-replies.dx" "$verifier/"
  if (( $# )); then
    "$@" check main.dx "${requests[@]}"
  else
    printf '%s\n' "${requests[@]}" | dx check --stdio main.dx
  fi | dx run "$verifier/check-replies.dx" "$PWD"
}

# Verify the driver waits for a reply with stdin open and publishes no incomplete batch.
check_session_driver() {
  local dir peer mode status
  dir=$(mktemp -d "$work/interactive driver.XXXXXXXX")
  peer="$dir/peer"
  cat > "$peer" <<'SH'
#!/usr/bin/env bash
set -eu
[[ $1 == check && $2 == --stdio ]] || false
read -r first
[[ $first == first ]] || false
if read -r -t 0; then exit 3; fi
case $3 in
  exact|overflow)
    head -c 1048574 /dev/zero
    if [[ $3 == overflow ]]; then printf x; fi
    printf '\n' ;;
  missing) printf 'partial'; exit 0 ;;
  *) printf 'first\n' ;;
esac
read -r second
[[ $second == second ]] || false
if [[ $3 == exact || $3 == overflow ]]; then printf '\n'; else printf 'second\n'; fi
if read -r extra; then exit 4; fi
if [[ $3 == extra ]]; then printf 'extra\n'; fi
SH
  chmod +x "$peer"
  local driver=(dx run --allow-run "$peer" --env PATH "$work/native/stdio.dx" "$peer" check)
  expect $'first\nsecond' "${driver[@]}" normal first second
  "${driver[@]}" exact first second > "$dir/exact"
  { head -c 1048574 /dev/zero; printf '\n\n'; } | cmp - "$dir/exact"
  for mode in overflow missing extra; do
    status=0
    "${driver[@]}" "$mode" first second > "$dir/$mode" 2> "$dir/$mode.err" || status=$?
    [[ $status == 2 && ! -s $dir/$mode ]] || false
  done
  grep -Fxq 'Replies exceed 1 MiB' "$dir/overflow.err"
  grep -Fxq 'Missing dX reply' "$dir/missing.err"
  grep -Fxq 'Unexpected extra reply' "$dir/extra.err"
}

# Write a loose project in a new directory owned by the caller.
release_project() {
  cat > answer.dx <<'DX'
; Computes the example result.
(export/fn value [] i32/T (+ 40 2))
DX
  cat > main.dx <<'DX'
(import answer)
(import std/cli)

; Prints the example result.
(fn main [] unit/T (cli/println (answer/value)))
DX
  cat > answer.test.dx <<'DX'
(import answer)

(test "answer" (= (answer/value) 42))
DX
  # Run an extensionless script through the installed launcher and preserve arguments.
  cat > greet <<'DX'
#!/usr/bin/env dx
(import std/cli)

; Prints the first script argument.
(fn main [] unit/T
  (cli/println (match (cli/args) ((:array first :rest) first) (_ "missing"))))
DX
  chmod +x greet
}

# Compile the Markdown reader with the installed command and copy only the requested source.
release_example() {
  if [[ ! -f $work/release-example.wasm ]]; then
    cp "${BASH_SOURCE[0]%/*}/../tools/release-example.dx" "$work/release-example.dx"
    dx build "$work/release-example.dx" -o "$work/release-example.wasm"
  fi
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
    "$work/release-example.wasm" "$2" "${3:-1}" "${4-}" <"$1"
}

# Exercise the upgrade on examples as originally published.
legacy_example() {
  if [[ ! -f $work/migrate-exports.wasm ]]; then
    cp "${BASH_SOURCE[0]%/*}/../tools/migrate-exports.dx" "$work/migrate-exports.dx"
    dx build "$work/migrate-exports.dx" -o "$work/migrate-exports.wasm"
  fi
  release_example "$@" |
    wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/migrate-exports.wasm"
}

# Link a saved command to an external host without making that host available to the launcher.
check_custom_build() (
  local page=${BASH_SOURCE[0]%/*}/../docs/guide/installation.md status=0
  mkdir "$work/external host"
  cd "$work/external host"
  release_example "$page" dx 3 > check.dx
  dx build check.dx -o check.wasm
  dx build --compiler "$1" check.dx -o selected.wasm
  cmp check.wasm selected.wasm
  dx build check.dx -o - | cmp check.wasm -
  release_example "$page" dx 2 > stock.dx
  dx build --module stock.dx -o stock.wasm
  expect 42 wasmtime run --preload stock=stock.wasm check.wasm
  dx build check.dx --format wat -o check.wat
  expect 42 wasmtime run --preload stock=stock.wasm check.wat
  sed 's/7/8/' stock.dx > changed.dx
  dx build --module changed.dx -o stock.wasm
  expect 48 wasmtime run --preload stock=stock.wasm check.wasm
  expect 48 wasmtime run --preload stock=stock.wasm check.wat
  dx run check.dx > out 2> error || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fxq 'Unsupported native command imports' error
)

# Freeze a client of the handwritten interface before upgrading to generated WIT.
prepare_interval_client() (
  mkdir "$work/old client"
  cd "$work/old client"
  mkdir wit
  cat > lib.dx <<'DX'
(library "interval"
  (target client (component "entry.dx")
    (world "example:limits/client@1.0.0")))
DX
  cat > wit/lib.wit <<'WIT'
package example:limits@1.0.0;
interface bounds {
  contains: func(lower: s32, upper: s32, x: s32) -> bool;
}
world client {
  import bounds;
  export outside: func(x: s32) -> bool;
}
WIT
  cat > logic.dx <<'DX'
(import incoming)

; Excludes values inside the half-open interval.
(export/fn root--outside [(x i32/T)] bool/T
  (! (incoming/bounds--contains -3 6 x)))
DX
  dx deps --wit --target client --write-adapters logic
  dx build --target client -o ../outside.wasm
)

# Keep a provider generated by the installed release separate from the handwritten client.
prepare_interval_provider() (
  mkdir "$work/old provider"
  cd "$work/old provider"
  cat >lib.dx <<'DX'
(library "limits"
  (target provider (component "adapter.dx")
    (world "example:limits/provider@1.0.0")))
DX
  cat >wasm.dx <<'DX'
; Checks whether the value is inside the half-open interval.
(export/fn bounds--contains [(lower i32/T) (upper i32/T) (x i32/T)] bool/T
  (and (<= lower x) (< x upper)))
DX
  dx deps --wit --target provider --write-contract
  dx deps --wit --target provider --check-contract
  dx deps --wit --target provider --write-adapters wasm
  dx build --target provider -o original.wasm
  cp wit/lib.wit original.wit
  wasm-tools component wit original.wasm >interface.wit
)

# Check and rebuild without editing the old source, then refresh it explicitly.
check_interval_provider() (
  cd "$work/old provider"
  dx check --target provider
  dx deps --wit --target provider --check-adapters wasm
  dx build --target provider -o rebuilt.wasm
  # Share the old contract before any explicit refresh of the project.
  dx deps --wit --target provider --export 'published interface'
  cmp original.wit 'published interface/lib.wit'
  wasm-tools component targets --world provider 'published interface' original.wasm
  wasm-tools component targets --world provider 'published interface' rebuilt.wasm
  dx deps --wit --target provider --export 'documented interface' --docs
  dx deps --wit --target provider --print-contract --docs >documented.wit
  cmp documented.wit 'documented interface/lib.wit'
  grep -Fxq '  /// Checks whether the value is inside the half-open interval.' documented.wit
  wasm-tools component wit --no-docs original.wit | cmp - <(wasm-tools component wit --no-docs documented.wit)
  cmp original.wit wit/lib.wit
  wasm-tools component wit rebuilt.wasm | cmp - interface.wit
  dx compose ../outside.wasm --with rebuilt.wasm -o linked.wasm
  local features=gc=y,function-references=y,tail-call=y
  expect false wasmtime run -W "$features" --invoke 'outside(5)' linked.wasm
  expect true wasmtime run -W "$features" --invoke 'outside(6)' linked.wasm
  dx deps --wit --target provider --write-contract
  dx deps --wit --target provider --check-contract
  dx deps --wit --target provider --check-component original.wasm
  dx build --target provider -o refreshed.wasm
  cmp rebuilt.wasm refreshed.wasm
)

# Save one pinned client and two proposed updates using the previous compiler.
prepare_interface_review() (
  local change pin
  dx example limits "$work/interface review"
  cd "$work/interface review"
  cp viewer/lib.dx local
  git init --quiet --template= limits
  for change in original source world; do
    case $change in
      source)
        cat >>limits/span.dx <<'DX'

; Tests whether the interval contains no values.
(export/fn empty [(span Range)] bool/T
  (>= (get span lower) (get span upper)))
DX
        ;;
      world)
        cat >>limits/wasm.dx <<'DX'

; Tests whether the bounds describe an empty interval.
(export/fn bounds--empty [(lower i32/T) (upper i32/T)] bool/T
  (span/empty (new span/Range lower upper)))
DX
        dx deps --wit --target provider --write-contract limits
        dx deps --wit --target provider --write-adapters wasm limits
        cd limits
        dx build --target provider -o ../updated.wasm
        cd ..
        ;;
    esac
    git -C limits add lib.dx span.dx wasm.dx adapter.dx wit
    git -C limits -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm "$change"
    pin=$(git -C limits rev-parse HEAD)
    sed "s|(path \"\\.\\./limits\")|(git \"../limits\" \"$pin\")|" local >"$change.manifest"
    cp "$change.manifest" viewer/lib.dx
    if [[ $change == original ]]; then
      dx fetch viewer
      cp viewer/dx.lock original.lock
      dx test viewer/overlap.dx >original.test
      grep -Fxq '1 passed, 0 failed, 0 file errors' original.test
    else
      dx fetch --print-lock viewer >"$change.lock"
      cmp original.lock viewer/dx.lock
    fi
  done
  cp original.manifest viewer/lib.dx
  mv limits offline
)

# Log any attempt to contact the registry after the proposals have been prepared.
block_review_git() {
  mkdir blocked
  printf '%s\n' '#!/bin/sh' 'echo git >> "${0%/*}/calls"' 'exit 92' >blocked/git
  chmod +x blocked/git
  export PATH="$PWD/blocked:$PATH"
}

# Compare each proposal from the same client before and after accepting it offline.
check_interface_review() (
  local change old=original provider='../old provider/original.wasm'
  cd "$work/interface review"
  block_review_git
  dx deps --json --wit --dependency limits --api viewer >package.json
  dx deps --json --wit --dependency limits --target provider --api viewer >original.json
  dx deps --wit --dependency limits --target provider --check-component "$provider" viewer
  for change in source world; do
    cp "$change.manifest" viewer/lib.dx
    dx deps --compare-lock viewer/dx.lock --candidate "$change.lock" --api viewer >"$change.dx-report"
    dx deps --wit --dependency limits --candidate "$change.lock" --compare-api package.json viewer >"$change.package-report"
    dx deps --wit --dependency limits --candidate "$change.lock" --target provider --compare-api original.json viewer >"$change.wit-report"
    dx test --candidate "$change.lock" viewer/overlap.dx | cmp - original.test
    if [[ $change == source ]]; then
      grep -Fq '(modified "span.dx")' source.dx-report
      grep -F '(member ' source.dx-report | cmp - <(printf '%s\n' '      (member "span/empty"')
      grep -Fq '(after (fn empty [(span Range)] bool/T))' source.dx-report
      printf '%s\n' '(wit-api-changes)' | cmp - source.wit-report
      printf '%s\n' '(wit-package-api-changes)' | cmp - source.package-report
    else
      grep -Fq '(modified "adapter.dx" "wasm.dx" "wit/lib.wit")' world.dx-report
      grep -Fq '(api)' world.dx-report
      printf '%s\n' '(wit-api-changes' '  (export "example:limits/bounds@1.0.0" changed' \
        '    (function "empty"' '      (after "(lower: s32, upper: s32) -> bool"))))' | cmp - world.wit-report
      printf '%s\n' '(wit-package-api-changes' '  (interface "example:limits/bounds@1.0.0" changed' \
        '    (function "empty"' '      (after "(lower: s32, upper: s32) -> bool"))))' | cmp - world.package-report
      expect_status 1 dx deps --wit --dependency limits --candidate world.lock --target provider --check-component "$provider" viewer \
        > rejected.out 2> rejected.err
      cmp /dev/null rejected.out
      grep -Fq 'does not satisfy WIT world' rejected.err
      provider=updated.wasm
    fi
    dx deps --wit --dependency limits --candidate "$change.lock" --target provider --check-component "$provider" viewer
    cmp "$old.lock" viewer/dx.lock
    dx fetch --accept-lock "$change.lock" viewer
    cmp "$change.lock" viewer/dx.lock
    dx deps --compare-lock "$old.lock" --api viewer | cmp - "$change.dx-report"
    dx deps --wit --dependency limits --compare-api package.json viewer | cmp - "$change.package-report"
    dx deps --wit --dependency limits --target provider --compare-api original.json viewer | cmp - "$change.wit-report"
    dx deps --wit --dependency limits --target provider --check-component "$provider" viewer
    dx test viewer/overlap.dx | cmp - original.test
    old=$change
  done
  local features=gc=y,function-references=y,tail-call=y
  expect true wasmtime run -W "$features" --invoke 'empty(0,0)' updated.wasm
  expect false wasmtime run -W "$features" --invoke 'empty(-3,6)' updated.wasm
  dx compose ../outside.wasm --with updated.wasm -o linked.wasm
  expect false wasmtime run -W "$features" --invoke 'outside(5)' linked.wasm
  expect true wasmtime run -W "$features" --invoke 'outside(6)' linked.wasm
  test ! -e blocked/calls
)

# Build the first client against a handwritten record contract with the previous installed command.
prepare_record_review() (
  local pin features=gc=y,function-references=y,tail-call=y
  mkdir "$work/record review"
  cd "$work/record review"
  # Leave the generated contract and adapters to the two installed commands.
  mkdir -p shapes/wit shapes/src/server distance
  cp "$repo/examples/shapes/lib.dx" shapes/
  cp "$repo/examples/shapes/src/server/wasm.dx" shapes/src/server/
  cp "$repo/examples/shapes/wit/client.wit" shapes/wit/
  cp "$repo/examples/distance/"{lib,logic}.dx distance/
  cat >shapes/wit/lib.wit <<'WIT'
package example:shapes@1.0.0;

interface bounds {
  record point { x: s32, y: s64 }
  record box { min: point, max: point }
  move: func(value: box, by: s32) -> box;
}

world layout {
  export bounds;
}
WIT
  git init --quiet --template= shapes
  git -C shapes add lib.dx wit
  git -C shapes -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm original
  pin=$(git -C shapes rev-parse HEAD)
  mv distance/lib.dx local
  sed "s|(path \"\\.\\./shapes\")|(git \"../shapes\" \"$pin\")|" local >distance/lib.dx
  dx fetch distance
  cp distance/dx.lock original.lock
  dx deps --json --wit --dependency shapes --api distance >package.json
  dx deps --json --wit --dependency shapes --target geometry --api distance >layout.json
  dx deps --json --wit --target distance --api distance >client.json
  dx deps --wit --target distance --write-adapters logic distance
  (cd distance; dx build --target distance -o ../client.wasm)
  wasm-tools component embed --world layout shapes/wit "$repo/examples/shapes/other.wat" -o embedded.wasm
  wasm-tools component new embedded.wasm -o original.wasm
  dx deps --wit --dependency shapes --target geometry --check-component original.wasm distance
  dx compose client.wasm --with original.wasm -o first.wasm
  expect 1 wasmtime run -W "$features" --invoke 'distance()' first.wasm
)

# Review the same client after replacing the provider and extending a different interface.
check_record_review() (
  local pin features=gc=y,function-references=y,tail-call=y
  cd "$work/record review"
  mv shapes/wit/lib.wit handwritten.wit
  printf '\n' >>shapes/src/server/wasm.dx
  cat "$repo/tests/fixtures/record-exchange/scale.dx" >>shapes/src/server/wasm.dx
  dx deps --wit --target geometry --write-contract shapes
  dx deps --wit --target geometry --write-adapters server/wasm shapes
  (cd shapes; dx build --target geometry -o ../replacement.wasm)
  git -C shapes add wit src
  git -C shapes -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm replacement
  pin=$(git -C shapes rev-parse HEAD)
  sed "s|(path \"\\.\\./shapes\")|(git \"../shapes\" \"$pin\")|" local >|distance/lib.dx
  dx fetch --print-lock distance >proposed.lock
  cmp original.lock distance/dx.lock
  mv shapes offline
  block_review_git

  dx deps --compare-lock distance/dx.lock --candidate proposed.lock --api distance >dx-report
  grep -Fxq '    (api)))' dx-report
  dx deps --wit --dependency shapes --candidate proposed.lock --compare-api package.json distance >package-report
  grep -Fq '(interface "example:shapes/scale@1.0.0" added' package-report
  grep -Fq '(after "record point { v: f64 }")' package-report
  dx deps --wit --dependency shapes --candidate proposed.lock --target geometry --compare-api layout.json distance >layout-report
  cmp layout-report <(printf '%s\n' '(wit-api-changes' \
    '  (export "example:shapes/scale@1.0.0" added' \
    '    (type "point"' \
    '      (after "record point { v: f64 }"))' \
    '    (function "read"' \
    '      (after "(p: point) -> f64"))))')
  expect_status 1 dx deps --wit --dependency shapes --candidate proposed.lock --target geometry --check-component original.wasm distance \
    >rejected.out 2>rejected.err
  cmp /dev/null rejected.out
  grep -Fq 'does not satisfy WIT world example:shapes/layout@1.0.0' rejected.err
  dx deps --wit --dependency shapes --candidate proposed.lock --target geometry --check-component replacement.wasm distance
  dx deps --wit --candidate proposed.lock --target distance --compare-api client.json distance >client-report
  cmp client-report <(printf '%s\n' '(wit-api-changes)')
  dx deps --wit --candidate proposed.lock --target distance --check-adapters logic distance
  dx deps --wit --candidate - --target distance --check-component client.wasm distance <proposed.lock
  cmp original.lock distance/dx.lock
  dx fetch --accept-lock proposed.lock distance
  cmp proposed.lock distance/dx.lock
  dx deps --compare-lock original.lock --api distance | cmp - dx-report
  dx deps --wit --dependency shapes --compare-api package.json distance | cmp - package-report
  dx deps --wit --dependency shapes --target geometry --compare-api layout.json distance | cmp - layout-report
  dx deps --wit --target distance --compare-api client.json distance | cmp - client-report
  dx deps --wit --target distance --check-adapters logic distance
  dx deps --wit --target distance --check-component client.wasm distance
  dx compose client.wasm --with replacement.wasm -o second.wasm
  expect 3 wasmtime run -W "$features" --invoke 'distance()' second.wasm
  (cd distance; dx build --target distance -o ../rebuilt.wasm)
  dx compose rebuilt.wasm --with original.wasm -o third.wasm
  expect 1 wasmtime run -W "$features" --invoke 'distance()' third.wasm
  test ! -e blocked/calls
)

# Use the previous release to pin the WIT and build a client without any dX provider sources.
prepare_shipping_client() (
  local pin
  mkdir "$work/shipping review"
  cd "$work/shipping review"
  mkdir shipping checkout
  cp -R "$repo/examples/shipping/"{lib.dx,wit} shipping/
  cp -R "$repo/examples/checkout/"{report.dx,cli,wit} checkout/
  git init --quiet --template= shipping
  git -C shipping add lib.dx wit
  git -C shipping -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm published
  pin=$(git -C shipping rev-parse HEAD)
  sed "s|(path \"\\.\\./shipping\")|(git \"../shipping\" \"$pin\")|" "$repo/examples/checkout/lib.dx" >checkout/lib.dx
  dx fetch checkout
  cp checkout/dx.lock original.lock
  cp checkout/lib.dx original.dx
  dx deps --json --wit --target report --api checkout >client.json
  dx deps --wit --target report --write-adapters report checkout
  (cd checkout; dx build --target report -o ../client.wasm)
  cp client.wasm original.wasm
  wasm-tools component embed --world carrier shipping/wit "$repo/examples/shipping/other.wat" -o core.wasm
  wasm-tools component new core.wasm -o first.wasm
  dx compose client.wasm --with first.wasm -o first-linked.wasm
  expect true wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'exercise()' first-linked.wasm
)

# Check the previous client against a replacement and a proposed change to a nested error.
check_shipping_client() (
  local pin features=gc=y,function-references=y,tail-call=y
  cd "$work/shipping review"
  # v0.46.0 named the empty results of wasi:cli/run.
  # Regenerate only that source with the accepted WIT before reviewing a different contract.
  if grep -Fq '((Ok case-value) 0) ((Err case-value) 1)' checkout/adapter.dx; then
    expect_status 1 dx deps --wit --target report --check-adapters report checkout >upgrade.out 2>upgrade.err
    cmp /dev/null upgrade.out
    cmp upgrade.err <(printf 'Outdated generated module: %s/checkout/adapter.dx\n' "$(pwd -P)")
    sed 's/((Ok case-value) 0) ((Err case-value) 1)/((Ok _) 0) ((Err _) 1)/' checkout/adapter.dx >expected.dx
    expect "$(pwd -P)/checkout/adapter.dx" dx deps --wit --target report --write-adapters report checkout
    cmp expected.dx checkout/adapter.dx
  fi
  cp "$repo/examples/shipping/wasm.dx" shipping/
  dx deps --wit --target carrier --check-contract shipping
  dx deps --wit --target carrier --write-adapters wasm shipping
  (cd shipping; dx build --target carrier -o ../second.wasm)
  # Widen one case while another already requires an eight-byte payload.
  sed -e 's/(case-count i32\/T)/(case-count i64\/T)/' \
    -e 's/case-count n/case-count (i64\/from-i32 n)/' "$repo/examples/shipping/wasm.dx" >|shipping/wasm.dx
  dx deps --wit --target carrier --write-contract shipping
  dx deps --wit --target carrier --write-adapters wasm shipping
  (cd shipping; dx build --target carrier -o ../changed.wasm)
  git -C shipping add wit
  git -C shipping -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm changed
  pin=$(git -C shipping rev-parse HEAD)
  sed "s|(path \"\\.\\./shipping\")|(git \"../shipping\" \"$pin\")|" "$repo/examples/checkout/lib.dx" >|checkout/lib.dx
  dx fetch --print-lock checkout >proposal.lock
  mv shipping offline
  block_review_git
  proposal() {
    dx deps --wit --candidate proposal.lock --target report "$@" checkout
  }
  proposal --compare-api client.json >report
  cmp report <(printf '%s\n' '(wit-api-changes' \
    '  (import "example:shipping/rate@1.0.0" changed' \
    '    (type "problem"' \
    '      (before "variant problem { empty, count(s32), price(s64) }")' \
    '      (after "variant problem { empty, count(s64), price(s64) }"))))')
  expect_status 1 proposal --check-adapters report >out 2>stale
  cmp /dev/null out
  grep -Fq '/wit-type.dx' stale
  expect_status 1 proposal --check-component client.wasm >rejected 2>mismatch
  cmp /dev/null rejected
  grep -Fq 'does not satisfy WIT world example:checkout/report@1.0.0' mismatch
  dx deps --wit --dependency shipping --target carrier --candidate proposal.lock --check-component changed.wasm checkout
  expect_status 1 dx compose client.wasm --with changed.wasm -o bad.wasm >failed 2>conflict
  grep -Fq 'example:shipping/rate' conflict
  grep -Fq 'type mismatch in variant case `count`' conflict
  cmp /dev/null failed
  test ! -e bad.wasm
  cmp original.lock checkout/dx.lock
  # Keep the accepted pin and use the new dX implementation without rebuilding the client.
  cp original.dx checkout/lib.dx
  dx deps --wit --target report --check-adapters report checkout
  dx deps --wit --target report --check-component client.wasm checkout
  dx deps --wit --dependency shipping --target carrier --check-component second.wasm checkout
  dx compose client.wasm --with second.wasm -o second-linked.wasm
  expect true wasmtime run -W "$features" --invoke 'exercise()' second-linked.wasm
  wasmtime run -W "$features" second-linked.wasm
  cmp original.wasm client.wasm
  cmp original.lock checkout/dx.lock
  test ! -e blocked/calls
)

# Publish only WIT in this registry so neither client needs the market implementation.
market_revision() {
  local pin
  git -C registry add offers market
  git -C registry -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm "$1"
  pin=$(git -C registry rev-parse HEAD)
  sed "s|(path \"\\.\\./offers\")|(git \"../registry\" \"$pin\" \"offers\")|" local.dx >"$2/lib.dx"
}

# Keep the original component, lock and transfer available across the installed upgrade.
prepare_market_review() (
  mkdir "$work/market review"
  cd "$work/market review"
  mkdir -p basket registry/{offers,market/wit}
  cp -R "$repo/examples/basket/"{logic.dx,wit} basket/
  cp "$repo/examples/basket/lib.dx" local.dx
  cp -R "$repo/examples/offers/"{lib.dx,wit} registry/offers/
  echo '(library "market")' >registry/market/lib.dx
  sed '/^\/\/ Generated by dX /d' "$repo/examples/market/wit/lib.wit" >registry/market/wit/lib.wit
  git init --quiet --template= registry
  market_revision original basket
  dx fetch basket >original.pins
  cp basket/lib.dx original.dx
  cp basket/dx.lock original.lock
  dx fetch --locked --export base basket | cmp - original.pins
  dx deps --json --wit --target check --api basket >client.json
  dx deps --wit --target check --write-adapters logic basket
  (cd basket; dx build --target check -o ../client.wasm)
  dx deps --wit --target check --check-component client.wasm basket
  cp client.wasm original.wasm
  # Keep the installed implementation and its published shape for the next compiler.
  dx example market previous
  dx deps --json --wit --target shop --api previous/market >shop.json
  (cd previous/market; dx build --target shop -o ../../old.wasm)
  dx compose client.wasm --with old.wasm -o old-linked.wasm
  expect true wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' old-linked.wasm
)

# Change the signedness of a shared field without changing its storage in dX.
check_market_review() (
  local file features=gc=y,function-references=y,tail-call=y
  cd "$work/market review"
  dx example market demo
  expect 'Market Hall' dx run --workspace demo demo/offers/choose.dx
  dx deps --wit --target shop --check-contract demo/market
  (cd demo/market; dx build --target shop -o ../../market.wasm)
  cmp previous/market/wit/lib.wit demo/market/wit/lib.wit
  dx deps --json --wit --target shop --api demo/market | cmp - shop.json
  grep -Fq '(export/type types--price price/Price)' demo/market/wasm.dx
  grep -Fq '(export/type types--problem price/Problem)' demo/market/wasm.dx
  dx deps --wit --target shop --check-adapters wasm --check-component old.wasm demo/market
  dx deps --wit --target shop --check-adapters wasm --check-component market.wasm previous/market
  dx test demo/market/price.dx
  dx compose client.wasm --with market.wasm -o linked.wasm
  expect true wasmtime run -W "$features" --invoke 'verify()' linked.wasm

  cmp client.wasm original.wasm
  echo 'Verified the same client and WIT before and after sharing the dX price and error types'

  sed 's/amount: s64/amount: u64/' registry/market/wit/lib.wit >unsigned.wit
  mv unsigned.wit registry/market/wit/lib.wit
  mkdir proposal
  market_revision unsigned proposal
  dx fetch --plan --candidate proposal basket >requests
  grep -Fq "$(git -C registry rev-parse HEAD)" requests
  dx fetch --print-lock --candidate proposal basket >proposal/dx.lock
  cmp original.dx basket/lib.dx
  cmp original.lock basket/dx.lock
  mv registry offline
  block_review_git
  dx fetch --locked --plan --candidate proposal --since-lock basket/dx.lock basket >plan
  grep -Fq '"transfer":{"snapshots":1,' plan
  dx fetch --locked --export changes --candidate proposal --since-lock basket/dx.lock basket >pins
  set -- changes/*
  [[ $# == 1 && -d $1 ]] || exit 1

  # Reconstruct the proposal on a second machine without installing it.
  mkdir reviewer
  cp -R basket/*.dx basket/wit basket/dx.lock reviewer/
  dx fetch --locked --from base reviewer | cmp - original.pins
  dx fetch --locked --from changes --from base --candidate proposal reviewer | cmp - pins
  dx deps --json --candidate proposal basket >proposed-graph
  dx deps --json --candidate proposal reviewer | cmp - proposed-graph
  dx deps --wit --candidate proposal --export sender basket
  dx deps --wit --candidate proposal --export received reviewer
  diff -r sender received
  dx deps --wit --candidate proposal --target check --compare-api client.json reviewer >changes.txt
  cmp changes.txt <(printf '%s\n' '(wit-api-changes' \
    '  (import "example:market/types@1.0.0" changed' \
    '    (type "price"' \
    '      (before "record price { amount: s64 }")' \
    '      (after "record price { amount: u64 }"))))')
  dx deps --wit --candidate proposal --target check --check-adapters logic reviewer
  expect_status 1 dx deps --wit --candidate proposal --target check \
    --check-adapters logic --check-component client.wasm reviewer \
    >rejected.out 2>rejected.err
  cmp /dev/null rejected.out
  grep -Fq 'type mismatch in record field `amount`' rejected.err
  grep -Fq 'does not satisfy WIT world example:basket/checkout@1.0.0' rejected.err
  cmp original.lock reviewer/dx.lock
  cmp original.lock basket/dx.lock
  cmp original.wasm client.wasm
  for file in adapter.dx incoming.dx wit-type.dx; do cmp "reviewer/$file" "basket/$file"; done

  # The original component must still pass on both machines without restoring anything.
  cmp original.dx reviewer/lib.dx
  cmp original.dx basket/lib.dx
  dx deps --wit --target check --check-component client.wasm --check-adapters logic basket
  dx deps --wit --target check --check-component client.wasm --check-adapters logic reviewer
  test ! -e blocked/calls
  echo 'Verified a shared price and rejected a transitive WIT change after offline transfer'
)

# Pin a package whose C header is independent of its dX API.
prepare_shared_source() (
  local pin
  mkdir "$work/shared source"
  cd "$work/shared source"
  mkdir -p registry/tools/{kit,basis}/share app
  git init --quiet --template= registry
  printf '%s\n' '(library "basis" (expose amount))' >registry/tools/basis/lib.dx
  printf '%s\n' '(export/fn base [] i32/T 37) ; Returns the base fee.' >registry/tools/basis/amount.dx
  printf '%s\n' '#define TAX 2' >registry/tools/basis/share/tax.h
  printf '%s\n' '(library "kit" (depend prices (path "../basis")) (expose fee))' >registry/tools/kit/lib.dx
  printf '%s\n' '(import prices/amount)' '(export/fn base [] i32/T (amount/base)) ; Returns the base fee.' >registry/tools/kit/fee.dx
  printf '%s\r\n' '#include "../../basis/share/tax.h"' '#define EXTRA (TAX + 3)' >registry/tools/kit/share/value.h
  git -C registry add tools
  git -C registry -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm original
  pin=$(git -C registry rev-parse HEAD)
  printf '(library "app" (depend rates (git "../registry" "%s" "tools/kit")))\n' "$pin" >app/lib.dx
  printf '%s\n' '(import rates/fee)' '(test "base fee" (= (fee/base) 37))' >app/fee.test.dx
  printf '%s\n' '(import rates/fee)' '(import std/cli)' '(import std/text)' \
    '(fn main [] unit/T (cli/println (text/format "#define BASE " (fee/base))))' >app/generate.dx
  dx fetch app
  dx test app/fee.test.dx
  cp app/lib.dx original.dx
  cp app/dx.lock original.lock
  printf '%s\n' '{"version":2,"roots":{},"libraries":{}}' >empty.lock
  dx deps --compare-lock empty.lock --observe-at 2026-01-01T00:00:00Z app >history
)

# Review an inventory extension at the same commit and a subsequent header-only edit.
check_shared_source() (
  local old pin
  cd "$work/shared source"
  dx fetch --print-lock app >first.lock
  cmp app/dx.lock original.lock
  if grep -Fq '"share/value.h"' original.lock; then
    cmp first.lock original.lock
  else
    dx deps --json --compare-lock original.lock --candidate first.lock --files app >addition
    grep -Fq '"added":["share/value.h"],"removed":[],"modified":[]' addition
    grep -Fq '"added":["share/tax.h"],"removed":[],"modified":[]' addition
    expect_status 1 dx deps --compare-lock original.lock --candidate first.lock --min-age 2d \
      --as-of 2026-01-04T00:00:00Z --observations history app >missing 2>reason
    cmp /dev/null missing
    grep -Fq 'has no observation' reason
    dx deps --compare-lock original.lock --candidate first.lock --observe-at 2026-01-02T00:00:00Z app >>history
    dx deps --json --compare-lock original.lock --candidate first.lock --files --min-age 2d \
      --as-of 2026-01-04T00:00:00Z --observations history app | cmp - addition
    cmp app/dx.lock original.lock
    dx fetch --accept-lock first.lock app
  fi
  cmp app/dx.lock first.lock
  dx fetch --locked --unpack rates initial app
  cmp registry/tools/kit/share/value.h initial/share/value.h
  old=$(git -C registry rev-parse HEAD)
  expect "$(printf 'basis %s\nkit %s' "$old" "$old")" dx fetch --locked --unpack-tree rates before-tree app
  cmp initial/share/value.h before-tree/tools/kit/share/value.h
  dx run app/generate.dx >base.h
  printf '#define BASE 37\n' | cmp - base.h
  printf '%s\r\n' '#include "../../basis/share/tax.h"' '#define EXTRA (TAX + 4)' >|registry/tools/kit/share/value.h
  git -C registry -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qam update
  pin=$(git -C registry rev-parse HEAD)
  dx fetch --prepare-update proposal --pin rates "$pin" app
  dx fetch --plan --candidate proposal app >requests
  grep -Fq "$pin" requests
  dx fetch --resolve-update proposal app
  mv registry unavailable
  block_review_git
  dx deps --json --compare-lock --candidate proposal --files app >edit
  grep -Fq '"added":[],"removed":[],"modified":["share/value.h"]' edit
  dx deps --compare-lock --candidate proposal --observe-at 2026-01-05T00:00:00Z app >>history
  dx deps --json --compare-lock --candidate proposal --files --min-age 2d \
    --as-of 2026-01-07T00:00:00Z --observations history app | cmp - edit
  dx deps --json --candidate proposal app >reviewed-graph
  dx help --library app --dependency rates --candidate proposal --search base >reviewed-help
  grep -Fq 'Returns the base fee' reviewed-help
  dx check --candidate proposal app/generate.dx
  dx test --candidate proposal app/fee.test.dx
  dx build --candidate proposal app/generate.dx -o preview.wasm
  wasmtime run -W gc=y,function-references=y,tail-call=y preview.wasm | cmp - base.h
  expect "$(printf 'basis %s\nkit %s' "$pin" "$pin")" dx fetch --locked --unpack-tree rates preview --candidate proposal app
  # The header check needs only a C compiler, including on hosts without the Wasmtime SDK.
  if [[ ${1-} == --native ]] || command -v "${CC:-cc}" >/dev/null; then
    printf '%s\n' '#include "base.h"' '#include "value.h"' \
      'int main(void) { return (BASE + EXTRA == 43) ? 0 : 1; }' >quote.c
    "${CC:-cc}" -std=c11 -Ibefore-tree/tools/kit/share quote.c -o before
    expect_status 1 ./before
    "${CC:-cc}" -std=c11 -Ipreview/tools/kit/share quote.c -o quote
    ./quote
    echo 'Verified the native caller against both offline package trees'
  fi
  # Keep the accepted compiler inputs working until both callers have passed.
  cmp app/dx.lock first.lock
  cmp app/lib.dx original.dx
  dx run app/generate.dx | cmp - base.h
  dx fetch --locked --unpack rates live app
  diff -r initial live
  dx fetch --accept-update proposal --min-age 2d --as-of 2026-01-07T00:00:00Z --observations history app
  dx deps --json app | cmp - reviewed-graph
  dx build app/generate.dx -o - | cmp - preview.wasm
  dx fetch --locked --export snapshots app
  mkdir receiver
  cp app/{lib.dx,dx.lock,fee.test.dx,generate.dx} receiver/
  dx fetch --locked --from snapshots receiver
  dx test receiver/fee.test.dx
  expect "$(printf 'basis %s\nkit %s' "$pin" "$pin")" dx fetch --locked --unpack-tree rates after-tree receiver
  cmp unavailable/tools/kit/share/value.h after-tree/tools/kit/share/value.h
  cmp unavailable/tools/basis/share/tax.h after-tree/tools/basis/share/tax.h
  printf '%s\r\n' '#include "../../basis/share/tax.h"' '#define EXTRA (TAX + 3)' | cmp - initial/share/value.h
  cmp receiver/dx.lock proposal/dx.lock
  diff -r preview after-tree
  dx run receiver/generate.dx | cmp - base.h
  [[ ! -e blocked/calls ]] || exit 1
)

# Use only files supplied by the installed launcher, including the C host.
check_extension_example() (
  mkdir "$work/extension project"
  cd "$work/extension project"
  export DX_CACHE_DIR="$PWD/cache"
  dx example --list | grep -Fx extension > name
  dx example extension 'my edit'
  cd 'my edit'
  expect '(effects)' dx effects extension.dx transform
  dx test extension.test.dx > checks
  grep -Fxq '5 passed, 0 failed, 0 file errors' checks || exit 1
  dx build --module extension.dx -o edit.wasm
  wasm-tools validate edit.wasm
  [[ -s extension-host.c ]] || exit 1
  if [[ ${1-} == --native ]]; then
    local sdk=${WASMTIME_C_API:?Missing Wasmtime C API}
    "${CC:-cc}" -O2 -pthread -I"$sdk/include" extension-host.c "-L$sdk/lib" -lwasmtime \
      -Wl,-rpath,"$sdk/lib" -o host
    printf 'a->b\n' | ./host edit.wasm > single
    printf 'a→b\n' | cmp - single
    printf '5\na->b\n1\n\3775\nc->d\n' | ./host --stdio edit.wasm > results
    printf '1 ok 6\na→b\n2 error Invalid UTF-8 input\n3 ok 6\nc→d\n' | cmp - results
  fi
)

# Use the installed commands from a project with broken local namesakes.
check_filter_examples() (
  mkdir -p "$work/filter example/app/shared"
  cd "$work/filter example"
  printf 'unrelated project\n' > app/json-csv.dx
  printf 'syntax error\n' > app/shared/input.dx
  dx run --list-examples > names
  for name in csv-columns csv-json json-csv json-patch; do
    grep -Fxq "$name" names
  done
  printf '%s\n' '{"id":9007199254740993,"name":"Desk,1"}' > events
  printf 'id,name\n9007199254740993,"Desk,1"\n' > expected
  dx run --example json-csv id name < events | cmp - expected
  dx run --example csv-columns -nid < expected | cmp - <(printf '["9007199254740993"]\n')
  dx run --example csv-json < expected | dx run --example json-patch --lines '[]' > back
  printf '%s\n' '{"id":"9007199254740993","name":"Desk,1"}' | cmp - back
  dx build --example json-csv -o report.wasm
  wasmtime run --dir . report.wasm -i events -o saved id name </dev/null > out
  [[ ! -s out && ! -e saved.dx-stage ]] || exit 1
  cmp expected saved
  printf '%s\n' '{"id":1}' > missing
  expect_status 1 wasmtime run --dir . report.wasm -i events -i missing -o saved id name </dev/null > rejected 2> error
  [[ ! -s rejected && ! -e saved.dx-stage ]] || exit 1
  grep -Fq 'missing: line 1' error
  cmp expected saved
)

# Check the repeated script example before and after a dependency edit.
check_script_example() (
  local page=${BASH_SOURCE[0]%/*}/../docs/guide/installation.md
  mkdir "$work/script example"
  cd "$work/script example"
  release_example "$page" lisp 1 > state.dx
  release_example "$page" lisp 2 > app.dx
  release_example "$page" lisp 3 > pick.test.dx
  dx check app.dx
  expect 42 dx run app.dx
  # Resolve both links to the toolchain while keeping the project as the working directory.
  ln -s "$(type -P dx)" "command link"
  ln -s "command link" local-dx
  expect "$(dx --version)" ./local-dx --version
  expect 42 ./local-dx run app.dx
  dx check app.dx
  expect 42 dx run app.dx
  dx test pick.test.dx > before 2> before.err
  grep -Fxq '2 passed, 0 failed, 0 file errors' before
  grep -Fxq first before
  grep -Fxq second before.err
  sed 's/42/43/' state.dx > updated.dx
  touch -r state.dx updated.dx
  mv updated.dx state.dx
  dx check app.dx
  expect 43 dx run app.dx
  local status=0
  dx test pick.test.dx > after 2> after.err || status=$?
  [[ $status == 1 ]] || exit 1
  grep -Fxq '0 passed, 2 failed, 0 file errors' after
  grep -Fxq first after
  grep -Fxq second after.err
  release_example "$page" lisp 1 >| state.dx
  dx test pick.test.dx > restored 2> restored.err
  cmp before restored
  cmp before.err restored.err
  expect 42 dx run app.dx
)

# Check the documented clock calls through both compiler selections.
check_interval_example() (
  local page=${BASH_SOURCE[0]%/*}/../docs/spec/tests.md
  mkdir "$work/interval example"
  cd "$work/interval example"
  release_example "$page" dx > interval.test.dx
  release_example "$page" text > expected
  dx test interval.test.dx > automatic
  cmp expected automatic
  dx test --compiler "$1" interval.test.dx > selected
  cmp expected selected
)

# Run the archive example with both automatic and explicit compiler selection.
check_archive_example() (
  local page=${BASH_SOURCE[0]%/*}/../docs/guide/installation.md
  mkdir "$work/archive example"
  cd "$work/archive example"
  release_example "$page" dx > stock.dx
  expect 17 dx run stock.dx
  expect '17 : i32/T' dx eval --compiler "$1" '(- 71 (* 9 6))'
  expect $'ok stock.dx · two full boxes\nok stock.dx · one spare\n2 passed, 0 failed, 0 file errors' dx test stock.dx
  printf 'check\ncheck\n' | expect $'{"ok":true}\n{"ok":true}' dx check --stdio stock.dx
  dx build --compiler "$1" stock.dx -o stock.wasm
  expect 17 wasmtime stock.wasm
  # A checked source edit leaves the saved command intact until the next build.
  dx select --check --write '(replace (atom 71) 65)' stock.dx > edit
  expect 11 dx run stock.dx
  expect 17 wasmtime stock.wasm
  dx build stock.dx -o stock.wasm
  expect 11 wasmtime stock.wasm
)

# Check the release example against a mail host that records each operation in order.
check_outbox_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.15.0.md
  source "${BASH_SOURCE[0]%/*}/commands/binary.sh"
  mkdir "$work/outbox example"
  cd -P -- "$work/outbox example"
  legacy_example "$page" dx > outbox.dx
  dx check outbox.dx
  expect $'ok outbox.dx · a draft needs no mail service\n1 passed, 0 failed, 0 file errors' dx test outbox.dx
  expect '(effects
  (import/fn "mail" "save" (path "hold" "stage-id" "enqueue" "save")))' dx effects outbox.dx hold
  dx references outbox.dx --select '(inside (form export/trait Queue) (atom stage))' > references
  dx definition outbox.dx --select '(atom stage)' | cmp - references
  [[ $(grep -o '"definition":' references | wc -l) -eq 5 ]] || exit 1
  dx select --source '(replace (form send) () :expect 1)' outbox.dx |
    expect '(effects
  (import/fn "mail" "save" (path "deliver" "stage-id" "enqueue" "save")))' dx effects --stdin-file outbox.dx deliver
  expect '(effects
  (import/fn "mail" "save" (path "deliver" "stage-id" "enqueue" "save"))
  (import/fn "mail" "send" (path "deliver" "send")))' dx effects outbox.dx deliver
  dx select --source '(remove (inside (form export/fn deliver) (atom send)))' outbox.dx > denied.dx
  expect_status 1 dx check --stdin-file outbox.dx < denied.dx > out 2> error
  [[ ! -s out ]] || exit 1
  grep -Fq 'cannot verify :effects [save]: deliver -> send -> mail.send' error
  dx build --module outbox.dx -o outbox.wasm
  # A dX host supplies the same tagged unit results as the two imported functions.
  cat > mail.dx <<'DX'
(global (mut events) i32/T 0)

; Returns the events in call order.
(export/fn history [] i32/T (global/get events))

; Records a save.
(export/fn save [] unit/T (global/set events (+ (* (history) 10) 1)))

; Records a delivery.
(export/fn send [] unit/T (global/set events (+ (* (history) 10) 2)))
DX
  dx build --module mail.dx -o mail.wasm
  {
    binary_module mail '$mail'
    echo '(register "mail" $mail)'
    binary_module outbox
    cat <<'WAST'
(assert_return (invoke $mail "history") (i32.const 0))
(assert_return (invoke "hold") (i32.const 0))
(assert_return (invoke $mail "history") (i32.const 1))
(assert_return (invoke "deliver") (i32.const 42))
(assert_return (invoke $mail "history") (i32.const 112))
WAST
  } > outbox.wast
  wasmtime wast -W gc=y,function-references=y,tail-call=y outbox.wast
)

# Compare the permissions of a generic method with actual calls across two linked modules.
check_order_example() (
  local page=${BASH_SOURCE[0]%/*}/../docs/guide/method-effects.md
  mkdir "$work/order example"
  cd -P -- "$work/order example"
  release_example "$page" dx > order.dx
  release_example "$page" lisp 1 > shop.dx
  release_example "$page" lisp 2 > verify.dx
  dx check order.dx
  expect '(-> i32/T (-> (result/T i32/T text/T)))' dx type order.dx 35 25
  expect "$PWD/order.dx:5:5" dx definition order.dx 35 25
  # Each occurrence of prepare names the same method in this example.
  dx definition order.dx --select '(atom prepare)' > method-uses
  dx references order.dx 5 5 | cmp - method-uses
  dx references order.dx 35 25 | cmp - method-uses
  expect A dx type order.dx 35 47
  expect "$PWD/order.dx:33:13" dx definition order.dx 34 60
  printf '%s\n' 'type 34 60' 'type 35 47' | expect $'{"ok":true,"type":"A"}\n{"ok":true,"type":"A"}' dx check --stdio order.dx
  expect $'ok order.dx · preview needs no store\n1 passed, 0 failed, 0 file errors' dx test order.dx
  expect '(effects
  (method/ref "Order" "prepare" "A" (types "i32/T" "text/T") (path "order")))' dx effects order.dx order
  expect '(effects)' dx effects order.dx preview
  expect '(effects
  (import/fn "shop" "reserve" (path "begin-order" "order" "purchase" "reserve")))' dx effects order.dx begin-order
  dx select --source '(replace (form record) (reserve) :expect 1)' order.dx |
    expect '(effects
  (import/fn "shop" "reserve" (path "commit" "reserve")))' dx effects --stdin-file order.dx commit
  expect '(effects
  (import/fn "shop" "record" (path "commit" "record"))
  (import/fn "shop" "reserve" (path "commit" "order" "purchase" "reserve")))' dx effects order.dx commit
  dx select --source '(replace (inside (form method/ref) (atom i32/T)) bool/T :expect 1)' order.dx > other.dx
  local status=0
  dx check other.dx > out 2> error || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Fq 'cannot verify :effects [(call (method/ref Order (prepare bool/T text/T) A))]: order -> trait method (prepare i32/T text/T) on A in Order' error
  sed '34d' order.dx > open.dx
  expect '(reports
  (report "order" (effects
    (unresolved "trait method (prepare i32/T text/T) on A in Order" (path "order"))))
  (report "commit" (effects
    (import/fn "shop" "record" (path "commit" "record"))
    (import/fn "shop" "reserve" (path "commit" "order" "purchase" "reserve")))))' dx effects open.dx order commit
  dx build --module shop.dx -o shop.wasm
  dx build --module order.dx -o order.wasm
  dx build verify.dx -o verify.wasm
  expect 112 wasmtime run --preload shop=shop.wasm --preload order=order.wasm verify.wasm
)

# Compare both call sites of one imported factory with a rejected output permission.
check_factory_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.12.0.md
  mkdir -p "$work/factory example/flow" "$work/factory example/shop"
  cd "$work/factory example"
  release_example "$page" lisp 1 > flow/lib.dx
  legacy_example "$page" dx 1 > flow/pipe.dx
  release_example "$page" lisp 2 > shop/lib.dx
  legacy_example "$page" dx 2 > shop/order.dx
  release_example "$page" text > expected
  dx test flow/pipe.dx > results
  grep -Fxq 'ok flow/pipe.dx · the second step receives a boolean' results
  dx check --workspace . shop/order.dx
  expect '(reports
  (report "quote" (effects))
  (report "publish" (effects
    (import/fn "wasi_snapshot_preview1" "fd_write" (path "publish" "pipe/apply-both" "report" "cli/println" "cli/output" "cli/chunks" "cli/flush" "cli/fd-write"))
    (import/fn "wasi_snapshot_preview1" "proc_exit" (path "publish" "pipe/apply-both" "report" "cli/println" "cli/output" "cli/exit")))))' \
    dx effects --workspace . shop/order.dx quote publish
  dx run --workspace . shop/order.dx > actual
  cmp expected actual
  sed 's/^[(]export\/fn publish .*$/& :effects []/' shop/order.dx > shop/denied.dx
  if dx check --workspace . shop/denied.dx > out 2> error; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fq 'shop/denied.dx:21:42: cannot verify :effects []: publish -> pipe/apply-both -> report -> cli/println -> cli/output -> cli/exit -> wasi_snapshot_preview1.proc_exit' error
)

# Compare a command built with the bundled compiler and the standalone download.
check_package_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.11.0.md
  mkdir "$work/package example"
  cd "$work/package example"
  legacy_example "$page" dx > probe.dx
  dx build probe.dx -o bundled.wasm
  dx build --compiler "$1" probe.dx -o standalone.wasm
  cmp bundled.wasm standalone.wasm
  expect 'same bytes' wasmtime bundled.wasm
)

# Compare the release example with the installed command without executing shell text from Markdown.
check_lint_example() (
  local duration
  duration="$(cd "${1%/*}/../std" && pwd)/duration.dx"
  mkdir "$work/lint-example"
  cp "$1" "$work/lint-example/notes.md"
  cd "$work/lint-example"
  release_example notes.md dx > timeout.dx
  release_example notes.md text > expected
  dx check timeout.dx
  dx lint timeout.dx > actual
  dx lint --rule flow timeout.dx >> actual
  cmp expected actual
  dx lint --rule all timeout.dx | cmp expected -
  # Keep the historical output intact and check both new annotation links against the shipped source.
  {
    echo "timeout.dx:4:15 warning [unused-local] No read of 'name' in this snapshot."
    echo 'timeout.dx:5:28 warning [unit-mismatch] Result in ms reaches parameter 1 expecting ns.'
    awk '$0 == "; @returns-unit ms" {print "  std/duration.dx:" NR ":3 Result unit declared here. @returns-unit ms"}' "$duration"
    echo '  timeout.dx:5:3 Received as parameter 1.'
    awk '$0 == "; @param-unit n ns" {print "  std/duration.dx:" NR ":3 Parameter unit declared here. @param-unit n ns"}' "$duration"
    tail -n 2 expected
  } > explained
  [[ $(wc -l < explained) -eq 7 ]] || false
  dx lint --rule all --explain timeout.dx | cmp explained -
  dx lint --rule flow --explain timeout.dx | cmp <(tail -n +2 explained) -
  for rule in unused-local flow all; do
    expect_status 3 dx lint --rule "$rule" --deny-warnings timeout.dx > /dev/null
  done
  local patch='(patch (replace (atom name) _) (replace (atom duration/milliseconds) duration/nanoseconds))'
  grep -Fqx "dx select --check --write '$patch' timeout.dx" notes.md
  dx select --check --write "$patch" timeout.dx > edits
  expect '' dx lint --deny-warnings timeout.dx
  dx lint --rule flow --deny-warnings timeout.dx > clean
  tail -n 2 expected | cmp clean -
  cat >> timeout.dx <<'DX'

(test "preserves one second"
  (i64/= (duration/nanoseconds (restore "timer" (duration/of-milliseconds 1000)))
    (i64/from-i32 1000000000)))
DX
  dx test timeout.dx > result
  grep -Fxq '1 passed, 0 failed, 0 file errors' result
)

# Use the same saved example and proposed revision in the CLI and both editor hosts.
lint_example_sources() {
  local page=${BASH_SOURCE[0]%/*}/../docs/guide/cli.md heading=$1 example=$2 edited=$3
  release_example "$page" dx 1 "$heading" > "$example.dx"
  release_example "$page" sexp 1 "$heading" > "$example.sexp"
  dx select --check --source "$(cat "$example.sexp")" "$example.dx" > "$edited.dx"
}

check_timestamp_example() (
  mkdir "$1"
  cd "$1"
  lint_example_sources 'Check a JSON timestamp' stamp corrected
  expect '"\"1970-01-01T00:16:40Z\""' dx run stamp.dx
  expect_status 3 dx lint --rule all --explain --deny-warnings stamp.dx > problems
  grep -Fq 'warning [unit-mismatch] Result in ms reaches parameter 1 expecting s.' problems
  grep -Fq 'Parameter unit declared here. @param-unit seconds s' problems
  grep -Fq 'warning [double-encoding] Result encoded with json reaches parameter 1 of another json encoder.' problems
  grep -Fq 'Both calls use this encoder. @encode value json' problems
  [[ $(grep -c 'warning \[' problems) == 2 ]] || false
  dx lint --rule all --deny-warnings corrected.dx > clean
  grep -Fq 'unit checked 1,' clean
  expect '"1970-01-01T00:00:01Z"' dx run corrected.dx
)

check_segment_example() (
  mkdir "$1"
  cd "$1"
  lint_example_sources 'Encode a URL component once' segment once
  expect 'x%252Fy' dx run segment.dx
  expect_status 3 dx lint --rule encoding --explain --deny-warnings segment.dx > problems
  grep -Fq 'segment.dx:6:16 warning [double-encoding] Result encoded with url' problems
  grep -Fq 'Both calls use this encoder. @encode-ok s url' problems
  grep -Fxq '  segment.dx:7:39 Read here.' problems
  grep -Fxq '  segment.dx:7:27 Extracted the Ok payload here.' problems
  grep -Fxq '  segment.dx:7:5 Received as parameter 1.' problems
  [[ $(grep -c 'warning \[' problems) == 1 ]] || false
  dx lint --rule encoding --deny-warnings once.dx > clean
  expect 'x%2Fy' dx run once.dx
  # A successful decode before the next encode is a known comparison.
  sed 's/let escaped (url\/encode-component/let escaped (url\/decode-component/' segment.dx > decoded.dx
  dx lint --rule encoding --deny-warnings decoded.dx | grep -Fx 'encoding checked 1, unknown inputs 0, exhausted inputs 0, indirect calls 0' > decoded
)

# Exercise annotation changes across libraries without changing the consumer.
check_lint_rules() (
  cd "$1"
  check_timestamp_example "$1/timestamp"
  check_segment_example "$1/segment"
  cat > duration.dx <<'DX'
(import std/duration)
(fn incorrect [(d duration/T)] duration/T
  (duration/of-nanoseconds (duration/milliseconds d)))
(fn correct [(d duration/T)] duration/T
  (duration/of-nanoseconds (duration/nanoseconds d)))
(fn calculated [(d duration/T)] duration/T
  (duration/of-nanoseconds (i64/* (duration/milliseconds d) (i64/from-i32 1000000))))
DX
  dx check duration.dx
  expect_status 3 dx lint --rule unit --explain --deny-warnings duration.dx > duration-report
  grep -Fq 'warning [unit-mismatch] Result in ms reaches parameter 1 expecting ns' duration-report
  grep -Fq 'note [unit-incomplete] Unsupported expression' duration-report
  grep -Fq 'unit checked 2, unknown inputs 1, exhausted inputs 0, indirect calls 0' duration-report
  mkdir clock client
  echo '(library "clock" (expose time))' > clock/lib.dx
  echo '(library "client" (depend clock (path "../clock")))' > client/lib.dx
  cat > client/units.dx <<'DX'
(import clock/time)
; @param-unit delay s
(fn wait [(id i32/T) (delay i32/T)] i32/T delay)
(fn demo [] i32/T (let elapsed (time/now) (wait :delay elapsed :id 0)))
DX
  printf '%s\n' '; @returns-unit ms' '(export/fn now [] i32/T 1000)' > clock/time.dx
  expect_status 3 dx lint --workspace . --rule unit --sexp --deny-warnings client/units.dx > units
  grep -Fq '(file 1 "clock/time.dx" ' units
  # Compare a buffer to the same bytes on disk using both snapshot readers and a sibling library.
  (
    draft='client/proposed change.dx'
    printf '; A clock 📦\r\n' > draft
    cat client/units.dx >> draft
    expect_status 3 dx lint --workspace . --rule all --deny-warnings --sexp --stdin-file "$draft" < draft > proposed
    [[ ! -e $draft ]] || false
    grep -Fq '(warning unused-local ' proposed
    grep -Fq '(file 1 "clock/time.dx" ' proposed
    grep -Fq 'unit-mismatch' proposed
    cat draft > "$draft"
    dx lint --workspace . --rule all --sexp "$draft" | cmp - proposed
    dx lint --workspace . --sexp "$draft" > saved
    printf '%s\n' '(fn clean [] i32/T 0)' > clean
    cat clean >| "$draft"
    expect_status 3 dx lint --workspace . --deny-warnings --sexp --stdin-file "$draft" < draft > unsaved
    cmp saved unsaved
    dx lint --workspace . --rule all --sexp --stdin-file "$draft" < draft | cmp - proposed
    dx lint --workspace . --rule unit --deny-warnings --stdin-file client/units.dx < clean > corrected
    grep -Fqx 'unit checked 0, unknown inputs 0, exhausted inputs 0, indirect calls 0' corrected
    expect_status 1 dx lint --workspace . --rule all --sexp --stdin-file "$draft" \
      < <(printf '%s\n' '(fn broken [] i32/T missing)') > failed-buffer 2> buffer-error
    [[ ! -s failed-buffer ]] || false
    grep -Fq "unbound name 'missing'" buffer-error
    expect_status 1 dx lint --workspace client --stdin-file clock/time.dx < draft > denied 2> denied-error
    grep -Fq 'Expected an entry inside the granted workspace' denied-error
    expect_status 2 dx lint --stdin-file "$draft" client/units.dx < draft > rejected 2> rejected-error
    grep -Fq -- '--stdin-file' rejected-error
    # Keep the side effect, type annotation, parameter label and original line endings.
    prefix=$'; 📦\r\n(import std/cli)\r\n(import clock/time)\r\n'
    printf '%s' "$prefix" '(fn emit [(label i32/T)] unit/T (let (tick i32/T) (time/now) (let written (cli/println "once") ())))' \
      $'\r\n(fn main [] unit/T (emit :label 7))' > with-effects
    printf '%s' "$prefix" '(fn emit [(label i32/T)] unit/T (let (_ i32/T) (time/now) (let _ (cli/println "once") ())))' \
      $'\r\n(fn main [] unit/T (emit :label 7))' > expected-fix
    dx lint --workspace . --preview-fix --stdin-file "$draft" < with-effects > client/ready.dx
    cmp expected-fix client/ready.dx
    expect once dx run --workspace . client/ready.dx
    dx lint --workspace . --preview-fix client/ready.dx | cmp expected-fix -
    cat with-effects > client/before.dx
    dx lint --workspace . --rule unused-local --preview-fix client/before.dx | cmp expected-fix -
    cmp with-effects client/before.dx
    expect_status 1 dx lint --workspace . --preview-fix --stdin-file "$draft" \
      < <(printf '%s\n' '(fn bad [] i32/T missing)') > invalid-preview 2> invalid-preview-error
    [[ ! -s invalid-preview ]] || false
    grep -Fq "unbound name 'missing'" invalid-preview-error
    for flag in --sexp --deny-warnings --preview-fix; do
      expect_status 2 dx lint --preview-fix "$flag" "$draft" >/dev/null 2>&1
    done
    expect_status 2 dx lint --rule all --preview-fix "$draft" >/dev/null 2>&1
    expect_status 2 dx lint --preview-fix "$draft" client/ready.dx >/dev/null 2>&1
    expect_status 2 dx lint --preview-fix client >/dev/null 2>&1
    cmp clean "$draft"
  )
  # Source parents collapse before following links while a workspace follows the link first.
  mkdir -p sibling/inner sibling/client
  ln -s sibling/inner alias
  echo '(fn clean [] i32/T 42)' > sibling/client/units.dx
  for label in client/./units.dx clock/../client/units.dx alias/../client/units.dx; do
    expect_status 3 dx lint --workspace . --rule unit --deny-warnings "$label" >| warning
    grep -Fq 'warning [unit-mismatch]' warning
    expect_status 3 dx lint --workspace . --deny-warnings "$label" >| unused
    grep -Fq "$label:" unused
  done
  expect '' dx lint --workspace alias/.. sibling/client/units.dx
  expect_status 1 dx lint --workspace alias/.. alias/../client/units.dx > outside 2> refused
  [[ ! -s outside ]] || exit 1
  grep -Fq 'inside the granted workspace' refused
  expect_status 3 dx lint --workspace . --deny-warnings alias/../client > walked
  grep -Fq 'alias/../client/units.dx:' walked
  grep -Fq '(warning unit-mismatch (at 122 132) (input 133 160 1) (via (read 146 153 2)) "ms" "s")' units
  printf '%s\n' '; @returns-unit s' '(export/fn now [] i32/T 1000)' >| clock/time.dx
  expect 'unit checked 1, unknown inputs 0, exhausted inputs 0, indirect calls 0' \
    dx lint --workspace . --rule unit --deny-warnings client/units.dx
  echo '(export/fn now [] i32/T 1000)' >| clock/time.dx
  expect 'unit checked 0, unknown inputs 1, exhausted inputs 0, indirect calls 0' \
    dx lint --workspace . --rule unit --deny-warnings client/units.dx
  dx lint --workspace . --rule flow --explain --deny-warnings client/units.dx > incomplete
  grep -Fq 'note [unit-incomplete] Result without a known unit' incomplete
  cat > encoding.dx <<'DX'
; @decode url
(fn raw [] text/T "a b")
; @encode value url
(fn escape [(value text/T)] text/T value)
; @decode url
(fn undo [(value text/T)] text/T value)
(fn show [(flag bool/T)] text/T
  (let once (escape (raw))
    (escape (if flag once (undo once)))))
DX
  dx lint --rule encoding encoding.dx > encoding
  grep -Fq 'encoding.dx:199..213 warning [double-encoding]' encoding
  dx lint --rule unit encoding.dx > unit
  expect_status 3 dx lint --rule flow --deny-warnings encoding.dx > combined
  cat unit encoding | cmp - combined
  expect_status 3 dx lint --rule all --deny-warnings encoding.dx > all-flow
  cmp combined all-flow
  local units codecs
  units=$(dx lint --rule unit --sexp encoding.dx)
  codecs=$(dx lint --rule encoding --sexp encoding.dx)
  expect "${units%?} (encoding ${codecs#* (encoding }" dx lint --rule flow --sexp encoding.dx
  mkdir left right
  echo '(fn first [(x i32/T)] i32/T 1)' > left/item.dx
  echo '(fn first [(x i32/T)] i32/T x)' > right/item.dx
  echo '(fn first [] i32/T true)' > invalid.dx
  local warned clean
  warned=$(dx lint --sexp left/item.dx)
  clean=$(dx lint --sexp right/item.dx)
  printf '%s\n' '; @returns-unit s' '; @returns-unit ms' '(fn now [] i32/T 1)' \
    '(fn bad [(unused i32/T)] i32/T (now))' > bad-tag.dx
  expect_status 1 dx lint --rule all --sexp bad-tag.dx > partial-report 2> tag-error
  [[ ! -s partial-report ]] || exit 1
  grep -Fq 'duplicate @returns-unit' tag-error
  local left_flow right_flow
  left_flow=$(dx lint --rule flow --sexp left/item.dx)
  right_flow=$(dx lint --rule flow --sexp right/item.dx)
  expect_status 3 dx lint --rule all --deny-warnings --sexp left/item.dx right/item.dx > all-reports
  printf '(source "left/item.dx" (all 1 %s %s))\n(source "right/item.dx" (all 1 %s %s))\n' \
    "$warned" "$left_flow" "$clean" "$right_flow" | cmp - all-reports
  expect_status 1 dx lint --sexp --deny-warnings left/item.dx invalid.dx right/item.dx left/item.dx > reports 2> errors
  grep -Fq 'invalid.dx:' errors
  printf '(source "left/item.dx" %s)\n(source "right/item.dx" %s)\n(source "left/item.dx" %s)\n' \
    "$warned" "$clean" "$warned" | cmp - reports
  expect_status 3 dx lint --deny-warnings right/item.dx left/item.dx > mixed
  dx lint left/item.dx | cmp - mixed
  expect_status 2 dx lint left/item.dx --sexp > misplaced 2> usage
  [[ ! -s misplaced ]] || exit 1
  expect_status 1 dx lint --rule encoding --sexp encoding.dx invalid.dx ./encoding.dx > flows 2> flow-errors
  printf '(source "encoding.dx" %s)\n(source "./encoding.dx" %s)\n' "$codecs" "$codecs" | cmp - flows
  dx lint --rule unit left/item.dx right/item.dx > summaries
  printf '%s: unit checked 0, unknown inputs 0, exhausted inputs 0, indirect calls 0\n' \
    left/item.dx right/item.dx | cmp - summaries
  mkdir -p tree/{.hidden,_build,node_modules,child} empty-tree
  cp right/item.dx 'tree/child/first file.dx'
  cp left/item.dx $'tree/child/line\nbreak.dx'
  cp right/item.dx tree/z.dx
  for path in .hidden/bad.dx .bad.dx _build/bad.dx node_modules/bad.dx ignored.txt; do
    cp invalid.dx "tree/$path"
  done
  ln -s ../invalid.dx tree/link.dx
  ln -s child tree/alias
  expect '' dx lint --sexp empty-tree
  dx lint --sexp left/item.dx 'tree/child/first file.dx' $'tree/child/line\nbreak.dx' tree/z.dx right/item.dx > explicit
  expect_status 3 dx lint --sexp --deny-warnings left/item.dx tree/ right/item.dx > discovered
  cmp explicit discovered
  dx lint --rule unit --sexp 'tree/child/first file.dx' $'tree/child/line\nbreak.dx' tree/z.dx > explicit-flow
  dx lint --rule unit --sexp tree | cmp - explicit-flow
  cp invalid.dx tree/bad.dx
  expect_status 1 dx lint --sexp tree > remaining 2> discovery-errors
  grep -Fq 'tree/bad.dx' discovery-errors
  dx lint --sexp 'tree/child/first file.dx' $'tree/child/line\nbreak.dx' tree/z.dx | cmp - remaining
)

# Check a generated program without writing source to the project.
check_pipeline() {
  local output=$work/$1
  mkdir "$output"
  check_lint_rules "$output"
  local file="$output/unread λ.dx"
  printf '%s\n' '(fn first [(x i32/T) (_ i32/T)] i32/T (let x 7 x))' > "$file"
  expect "$file:12..13 warning [unused-local] No read of 'x' in this snapshot." dx lint "$file"
  local report
  for report in human sexp; do
    local -a flags=()
    if [[ $report == sexp ]]; then flags=(--sexp); fi
    dx lint ${flags[@]+"${flags[@]}"} "$file" > "$output/$report"
    expect_status 3 dx lint --deny-warnings ${flags[@]+"${flags[@]}"} "$file" > "$output/strict-$report"
    cmp "$output/$report" "$output/strict-$report"
  done
  printf '%s\n' '(fn first [(x i32/T)] i32/T true)' >| "$file"
  if dx lint --deny-warnings "$file" > "$output/lint-out" 2> "$output/lint-error"; then exit 1
  else [[ $? != 3 ]] || exit 1; fi
  [[ ! -s $output/lint-out && -s $output/lint-error ]] || exit 1
  printf '%s\n' '(fn first [(x i32/T)] i32/T x)' >| "$file"
  expect '' dx lint "$file"
  check_relative_lint() (
    cd "$output"
    expect '(lint 1 (file "unread λ.dx" "sha256:de79400ead5db68d3c0c05e582f3beae94783f5cb5a0b1bf0c18d59184264503"))' \
      dx lint --sexp --deny-warnings 'unread λ.dx'
  )
  check_relative_lint
  printf '%s\n' '(fn root [(x i32/T)] i32/T (+ x 1))' |
    dx fix - |
    dx rename - --select '(inside (form +) (atom x))' amount |
    dx select --check --source '(replace (atom 1) 2)' - |
    dx fmt - |
    tee "$output/revision" |
    dx check -
  printf '%s\n' '(fn root [(amount i32/T)] i32/T (+ amount 2))' | cmp - "$output/revision"
  if dx rename - 1 9 y >"$output/preview" 2>"$output/diagnostic" <<< '(fn f [(x i32/T)] i32/T (let y 2 (+ x y)))'; then
    echo 'Expected rename to reject capture' >&2
    exit 1
  fi
  [[ ! -s $output/preview ]] || exit 1
  grep -q '^<stdin>:.*would change the binding' "$output/diagnostic"
  local patch='(replace (atom 1) 2)' source='(import answer) (fn f [] i32/T (+ 1 (answer/value)))'
  expect "${source/1/2}" dx select --source --check --workspace . "$patch" - <<< "$source"
  expect_status 2 dx select --check --source "$patch" - >"$output/isolated" 2>"$output/missing" <<< "$source"
  [[ ! -s $output/isolated ]] || exit 1
  grep -Fq 'answer.dx: not found' "$output/missing"
  expect_status 2 dx select --check --json '(replace (atom 1) true)' - >"$output/rows" 2>"$output/error" <<< '(fn f [] i32/T 1)'
  [[ ! -s $output/rows ]] || exit 1
  grep -Fxq '<stdin>:1:16: function result expects i32/T, got bool/T' "$output/error"
}

# A cached test still runs with the caller's seed and current dependencies.
check_page_cache() (
  mkdir "$work/page"
  cd "$work/page"
  export DX_CACHE_DIR=$PWD/cache
  printf '%s\n' '(export/fn value [] i32/T 42)' > value.dx
  cat > sample.md <<'MD'
~~~dx
(import value)
(test "answer" [seed] (= seed (compile (value/value))))
(test "other" true)
~~~
MD
  local ok=$'ok sample.md · answer (1 case)\n1 passed, 0 failed, 0 file errors'
  local -a selected=(test --cases 1 --filter answer)
  expect "$ok" dx "${selected[@]}" --seed 42 sample.md
  local modules=("$DX_CACHE_DIR"/dx-test-v1/*.wasm)
  [[ ${#modules[@]} == 1 && -f ${modules[0]} ]] || false
  DX_CACHE_DIR="$PWD/sample.md" expect "$ok" dx "${selected[@]}" --seed 42 sample.md 2> uncached.err
  [[ ! -s uncached.err ]] || false
  ln "${modules[0]}" previous
  # Switching between grouped and focused requests must preserve the single-fence key.
  cp sample.md 'second page.md'
  local both=$'ok sample.md · answer (1 case)\nok second page.md · answer (1 case)\n2 passed, 0 failed, 0 file errors'
  expect "$both" dx "${selected[@]}" --seed 42 ./sample.md 'second page.md' sample.md
  local grouped=("$DX_CACHE_DIR"/dx-test-v1/*.wasm)
  [[ ${#grouped[@]} == 2 && previous -ef ${modules[0]} ]] || false
  ln "${grouped[0]}" warm-first
  ln "${grouped[1]}" warm-second
  expect "$both" dx "${selected[@]}" --seed 42 sample.md 'second page.md'
  [[ warm-first -ef ${grouped[0]} && warm-second -ef ${grouped[1]} ]] || false
  printf '%s\n' 'Prose after the fence.' >> sample.md
  if dx "${selected[@]}" --seed 41 sample.md > result 2> failure; then exit 1; fi
  grep -Fq 'sample.md:3:' failure
  [[ previous -ef ${modules[0]} ]] || false
  printf '%s\n' '(export/fn value [] i32/T 41)' >| value.dx
  touch -r previous value.dx
  expect "$both" dx "${selected[@]}" --seed 41 sample.md 'second page.md'
  [[ ! warm-first -ef ${grouped[0]} && ! warm-second -ef ${grouped[1]} ]] || false
  expect "$ok" dx "${selected[@]}" --seed 41 sample.md
  [[ ! previous -ef ${modules[0]} ]] || false
  # Replacing a cached binary must trigger a rebuild even when its source is unchanged.
  printf '\0asm\1\0\0\0' >| "${modules[0]}"
  expect "$ok" dx "${selected[@]}" --seed 41 sample.md
  expect $'ok sample.md · other\n1 passed, 0 failed, 0 file errors' dx test --filter other sample.md
  printf '%s\n' '~~~dx' '(test "other" false)' '~~~' >| sample.md
  touch -r previous sample.md
  if dx test --filter other sample.md > edited 2> diagnostic; then exit 1; fi
  grep -Fq 'sample.md:2:15: FAIL other' diagnostic
)

# A shared import invalidates its dependents even when the modification time goes backwards.
check_shared_fences() (
  mkdir "$work/shared"
  cd "$work/shared"
  export DX_CACHE_DIR=$PWD/cache
  printf '%s\n' '(export/fn n [] i32/T 1)' > shared.dx
  cat > shared.md <<'MD'
~~~dx
(import shared)
(test "first" (= (compile (shared/n)) 1))
~~~
~~~dx
(import shared)
(test "second" (= (shared/n) 1))
~~~
MD
  local ok=$'ok shared.md · first\nok shared.md · second\n2 passed, 0 failed, 0 file errors'
  expect "$ok" dx test shared.md
  local files=("$DX_CACHE_DIR"/dx-test-v1/*.wasm)
  [[ ${#files[@]} == 2 ]] || false
  ln "${files[0]}" first
  ln "${files[1]}" second
  expect "$ok" dx test shared.md
  [[ first -ef ${files[0]} && second -ef ${files[1]} ]] || false
  mv shared.dx actual.dx
  ln -s actual.dx shared.dx
  expect "$ok" dx test shared.md
  [[ ! first -ef ${files[0]} && ! second -ef ${files[1]} ]] || false
  mv -T actual.dx shared.dx
  ln "${files[0]}" refreshed-first
  ln "${files[1]}" refreshed-second
  printf '%s\n' 'broken' >| "${files[0]%.wasm}.inputs"
  expect "$ok" dx test shared.md
  [[ ! refreshed-first -ef ${files[0]} && refreshed-second -ef ${files[1]} ]] || false
  printf '\0asm\1\0\0\0' >| "${files[1]}"
  expect "$ok" dx test shared.md
  [[ ! refreshed-second -ef ${files[1]} ]] || false
  printf '%s\n' '(export/fn n [] i32/T 2)' >| shared.dx
  touch -d @1 shared.dx
  if dx test shared.md > output 2> failures; then exit 1; fi
  [[ $(<output) == '0 passed, 2 failed, 0 file errors' ]] || false
  grep -Fq 'shared.md:3:15: FAIL first' failures
  grep -Fq 'shared.md:7:16: FAIL second' failures
)

# Keep this cache and the build comparison independent of other release fixtures.
check_module_examples() (
  mkdir "$work/module-examples"
  cd "$work/module-examples"
  export DX_CACHE_DIR=$PWD/cache
  cat > documented.dx <<'DX'
; @example
; ~~~dx
; (test "answer" (yes))
; ~~~
(fn yes [] bool/T true)
(test "ordinary" true)
(fn main [] unit/T ())
DX
  expect $'documented.dx:3:18 answer\ndocumented.dx:6:18 ordinary' dx test --list documented.dx
  expect 'documented.dx:3:18 answer' dx test --filter answer --list documented.dx
  local listing='{"status":0,"stdout":"documented.dx:3:18 answer\ndocumented.dx:6:18 ordinary\n","stderr":""}'
  local result='{"status":0,"stdout":"ok documented.dx · answer\nok documented.dx · ordinary\n2 passed, 0 failed, 0 file errors\n","stderr":""}'
  printf 'list\ntest\ntest\n' | expect "$listing"$'\n'"$result"$'\n'"$result" dx test --stdio documented.dx
  printf '%s\n' '~~~dx' '(test "guide" true)' '~~~' > guide.md
  expect $'guide.md:2:15 guide\ndocumented.dx:3:18 answer\ndocumented.dx:6:18 ordinary' dx test --list guide.md documented.dx
  expect 'documented.dx:3:18 answer' dx test --filter answer --list documented.dx guide.md
  local expected=$'ok documented.dx · answer\nok documented.dx · ordinary\n2 passed, 0 failed, 0 file errors'
  expect "$expected" dx test documented.dx
  local modules=("$DX_CACHE_DIR"/dx-test-v1/*.wasm)
  [[ ${#modules[@]} == 1 ]] || false
  ln "${modules[0]}" saved-example
  expect "$expected" dx test documented.dx
  [[ saved-example -ef ${modules[0]} ]] || false
  expect $'ok guide.md · guide\nok documented.dx · answer\nok documented.dx · ordinary\n3 passed, 0 failed, 0 file errors' dx test guide.md documented.dx
  expect $'ok documented.dx · ordinary\n1 passed, 0 failed, 0 file errors' dx test --filter ordinary documented.dx guide.md
  mkdir suites
  printf '%s\n' '(test "nested" true)' > suites/one.test.dx
  printf '%s\n' '~~~dx' '(test "implicit" missing)' '~~~' > suites/ignored.md
  expect $'guide.md:2:15 guide\nsuites/one.test.dx:1:16 nested' dx test --list guide.md suites
  expect $'ok suites/one.test.dx · nested\nok guide.md · guide\n2 passed, 0 failed, 0 file errors' dx test suites guide.md suites/one.test.dx
  cp "$1" selected.wasm
  expect 'guide.md:2:15 guide' dx test --compiler "$PWD/selected.wasm" --list --filter guide suites guide.md
  expect $'ok suites/one.test.dx · nested\n1 passed, 0 failed, 0 file errors' env DX_COMPILER="$PWD/selected.wasm" dx test --filter nested guide.md suites
  dx build documented.dx -o documented.wasm
  sed 's/(yes))/missing)/' documented.dx > changed.dx
  touch -r documented.dx changed.dx
  mv changed.dx documented.dx
  if dx test documented.dx > invalid.out 2> invalid.err; then exit 1; fi
  grep -Fq "unbound name 'missing'" invalid.err
  dx check documented.dx
  dx build documented.dx -o revised.wasm
  cmp documented.wasm revised.wasm
)

# Keep a real preview, callers and host entry point across a compiler switch.
prepare_rename_upgrade() (
  local guide=$repo/docs/guide/cli.md heading='Keep a stable Wasm export'
  mkdir "$work/price change"
  cd "$work/price change"
  release_example "$guide" sh 1 "$heading" > setup.sh
  release_example "$guide" sh 2 "$heading" > review.sh
  release_example "$guide" sh 3 "$heading" > apply.sh
  bash -euCo pipefail setup.sh > before.out 2> before.err || { cat before.err >&2; exit 1; }
  grep -Fxq '1 passed, 0 failed, 0 file errors' before.out
  grep -Fxq 42 before.out
  dx rename --all order.dx --select '(atom r/cost)' price > previous.json
  grep -Fq '"implicitWasmExport":false' previous.json
  cp rate.dx original-rate
  cp order.dx original-order
  cp order.test.dx original-test
)

check_rename_upgrade() (
  local op
  cd "$work/price change"
  if ! grep -Fq '"reviewSha256"' previous.json; then
    for op in review apply; do
      expect_status 1 dx rename "--$op" previous.json > "$op.out" 2> "$op.err"
      [[ ! -s $op.out ]] || exit 1
      grep -Fxq 'regenerate this preview with dx rename --all to include reviewSha256' "$op.err"
    done
  fi
  bash -euCo pipefail review.sh > reviewed.out
  grep -Fxq '3 edits in 2 files' reviewed.out
  grep -Fxq '+ (export "fixed-price" price)' reviewed.out
  if grep -Fq 'Automatic Wasm export' reviewed.out; then exit 1; fi
  cmp original-rate rate.dx
  cmp original-order order.dx
  cmp original-test order.test.dx
  bash -euCo pipefail apply.sh > after.out 2> after.err || { cat after.err >&2; exit 1; }
  grep -Fxq 'Updated 2 files.' after.out
  grep -Fxq '3 checked, 0 errors, 0 skipped' after.out
  grep -Fxq '1 passed, 0 failed, 0 file errors' after.out
  grep -Fxq 42 after.out
  sed 's/ cost / price /;s/ cost)/ price)/' original-rate | cmp - rate.dx
  sed 's|r/cost|r/price|' original-order | cmp - order.dx
  cmp original-test order.test.dx
)

# Find the right provider before committing a checked import to disk.
check_import_example() (
  local guide=$repo/docs/guide/inspection.md heading='Find a missing import'
  mkdir "$work/missing import"
  cd "$work/missing import"
  release_example "$guide" sh 1 "$heading" > setup.sh
  release_example "$guide" sh 2 "$heading" > preview.sh
  release_example "$guide" sh 3 "$heading" > apply.sh
  bash -euCo pipefail setup.sh > suggestions
  grep -Fxq '(import greeting)' suggestions
  grep -Fxq '(fn message [(name text/T)] text/T)' suggestions
  grep -Fxq 'Greets one person by name.' suggestions
  cd welcome
  cp main.dx original
  cp lib.dx manifest
  bash -euCo pipefail ../preview.sh > before
  grep -Fxq '(import greeting)' before
  grep -Fq '/greeting.dx:4:12"' before
  cmp original main.dx
  dx fix --import greeting main.dx > expected
  bash -euCo pipefail ../apply.sh > after
  cmp expected main.dx
  grep -Fxq 'Hello, Ada!' after
  grep -Fxq '1 passed, 0 failed, 0 file errors' after
  cmp manifest lib.dx
  [[ ! -e dx.lock ]] || exit 1
  expect '[]' dx fix --suggest-import --json main.dx
)

# Follow the named parameter guide and reject a caller changed after preview.
check_argument_example() (
  local guide=$repo/docs/guide/inspection.md heading='Rename a named parameter' op
  mkdir "$work/argument labels"
  cd "$work/argument labels"
  release_example "$guide" sh 1 "$heading" > setup.sh
  release_example "$guide" sh 2 "$heading" > rename.sh
  bash -euCo pipefail setup.sh > before
  grep -Fxq 'Hello, Lin!' before
  grep -Fq '/greeting.dx:4:22"' before
  grep -Fq '"parameterOf":"message","name":"name"' before
  cd labels
  cp greeting.dx declaration
  cp greeting.test.dx positional
  dx rename --all main.dx --select '(atom :name)' person > preview.json
  cp -p main.dx original
  sed 's/"Lin"/"Ada"/' original > changed
  cat changed >|main.dx
  touch -r original main.dx
  for op in review apply; do
    expect_status 1 dx rename "--$op" preview.json > "$op.out" 2> "$op.err"
    [[ ! -s $op.out ]] || exit 1
    grep -Fxq 'project or proposal changed, review a new rename preview' "$op.err"
    cmp changed main.dx
    cmp declaration greeting.dx
    cmp positional greeting.test.dx
  done

  mv -f original main.dx
  bash -euCo pipefail ../rename.sh > after
  grep -Fxq 'Rename parameter name of message to person' after
  grep -Fxq '3 edits in 2 files' after
  grep -Fxq 'Updated 2 files.' after
  grep -Fq '(greeting/message :person name)' main.dx
  cmp positional greeting.test.dx
  grep -Fxq 'Hello, Lin!' after
  grep -Fxq '1 passed, 0 failed, 0 file errors' after
)

# Follow the first command guide with the checkout or upgraded launcher and check both edit outcomes.
check_greet_example() (
  local guide=$repo/docs/guide/cli.md
  mkdir "$work/first command"
  cd "$work/first command"
  release_example "$guide" sh 1 'Start a command project' > start.sh
  release_example "$guide" sh 1 'Test a change' > affected.sh
  release_example "$guide" sh 1 'Test the Git working tree' > git-changes.sh
  release_example "$guide" sh 1 'Read a list of changed paths' > changed-paths.sh
  release_example "$guide" sh 1 'Test an unsaved import' > draft-import.sh
  release_example "$guide" sh 1 'Check all callers before saving' > check.sh
  release_example "$guide" sh 1 'Preview a fix for an unread name' > lint-preview.sh
  release_example "$guide" text 1 'Preview a fix for an unread name' > lint-expected
  release_example "$guide" sh 1 'Preview the rename across callers' > references.sh
  release_example "$guide" sh 2 'Preview the rename across callers' > preview.sh
  release_example "$guide" sh 1 'Apply a reviewed rename' > review.sh
  release_example "$guide" sh 2 'Apply a reviewed rename' > apply.sh
  release_example "$guide" sh 1 'Try a change before saving' > reject.sh
  release_example "$guide" sh 2 'Try a change before saving' > change.sh
  release_example "$guide" sh 1 'Share the command' > share.sh
  bash -euCo pipefail start.sh > first.out
  grep -Fxq 'HELLO, Ada!' first.out
  grep -Fxq '4 passed, 0 failed, 0 file errors' first.out
  grep -Fxq 'Hello, Mira!' first.out
  cd demo
  expect $'Command "main.dx"\n  dx run --target greet' dx help --targets
  expect '(target "greet" (command "main.dx"))' dx help --sexp --targets
  dx --dx-complete run --target gr | cmp - <(printf 'greet\0')
  expect 'Hello, Mira!' dx run --target greet Mira
  bash -euCo pipefail ../affected.sh > affected.out 2> affected.err
  printf '%s\n' 'greeting.test.dx: input greeting.dx' | cmp - affected.err
  dx test --list > expected
  bash -euCo pipefail ../changed-paths.sh > piped.out
  cmp expected piped.out
  # Keep the explicit examples outside Git and give the branch comparison a real base.
  (
    git -c init.defaultBranch=main init --quiet --template= ../tracked
    cp greeting.dx greeting.test.dx lib.dx main.dx ../tracked/
    cd ../tracked
    git add .
    git -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm start
    printf '\n' >> greeting.dx
    bash -euCo pipefail ../git-changes.sh > git.out 2> git.err
    cmp ../demo/affected.err git.err
    dx test --affected greeting.dx > run.out
    cat ../demo/expected run.out run.out | cmp - git.out
  )
  dx test --filter loud >> expected
  cmp expected affected.out
  grep -Fxq '1 passed, 0 failed, 0 file errors' affected.out
  cp greeting.dx original
  expect_status 1 bash -euCo pipefail ../draft-import.sh > draft.out 2> draft.err
  grep -Fxq '0 passed, 1 failed, 0 file errors' draft.out
  grep -Fq 'greeting.test.dx:14:3: FAIL keep the name unchanged in a loud greeting' draft.err
  cmp original greeting.dx
  dx test --affected greeting.dx --filter loud > saved.out
  grep -Fxq '1 passed, 0 failed, 0 file errors' saved.out
  bash -euCo pipefail ../lint-preview.sh > previewed
  cmp ../lint-expected previewed
  [[ ! -e ready.dx && ! -L ready.dx ]] || false
  expect_status 1 bash -euCo pipefail ../check.sh > callers.out 2> callers.err
  grep -Fxq '3 checked, 0 errors, 0 skipped' callers.out
  grep -Fq "greeting.test.dx:6:37: unbound name 'greeting/arguments'" callers.err
  grep -Fq "main.dx:6:56: unbound name 'greeting/arguments'" callers.err
  grep -Fxq '3 checked, 2 errors, 0 skipped' callers.err
  cmp original greeting.dx
  expect '3 checked, 0 errors, 0 skipped' dx check --all
  printf '%s\n' check check | dx check --all --stdio > repeated.out
  printf '%s\n' '{"ok":true,"checked":3,"reused":0,"skipped":0,"errors":[]}' \
    '{"ok":true,"checked":3,"reused":3,"skipped":0,"errors":[]}' | cmp - repeated.out
  bash -euCo pipefail ../references.sh > references.json
  grep -Fq '"definition":"greeting.dx:8:12","name":"arguments"' references.json
  bash -euCo pipefail ../preview.sh > rename.json
  grep -Fq '"original":"arguments","replacement":"parser","implicitWasmExport":true' rename.json
  dx rename --all greeting.dx --select '(atom arguments)' parser | cmp - rename.json
  bash -euCo pipefail ../review.sh > reviewed.out
  cmp parser.json rename.json
  grep -Fxq '4 edits in 3 files' reviewed.out
  grep -Fxq 'Automatic Wasm export changes from "arguments" to "parser".' reviewed.out
  grep -Fxq '+ (export/fn parser [] (command/Parser text/T)' reviewed.out
  cmp original greeting.dx
  # A save outside all four spans changes the digest but leaves the readable diff alone.
  cp main.dx original-main
  printf '\n; Saved after review.\n' >> greeting.test.dx
  cp greeting.test.dx saved-test
  mv parser.json stale.json
  expect_status 1 dx rename --apply stale.json > stale.out 2> stale.err
  [[ ! -s stale.out ]] || exit 1
  grep -Fq 'project or proposal changed, review a new rename preview' stale.err
  cmp original greeting.dx
  cmp original-main main.dx
  cmp saved-test greeting.test.dx
  bash -euCo pipefail ../review.sh > refreshed.out
  cmp reviewed.out refreshed.out
  bash -euCo pipefail ../apply.sh > applied.out
  grep -Fxq 'Updated 3 files.' applied.out
  grep -Fxq '3 checked, 0 errors, 0 skipped' applied.out
  grep -Fxq '4 passed, 0 failed, 0 file errors' applied.out
  grep -Fxq 'HELLO, Ada!' applied.out
  sed 's/export\/fn arguments /export\/fn parser /' original | cmp - greeting.dx
  sed 's/greeting\/arguments/greeting\/parser/g' original-main | cmp - main.dx
  sed 's/greeting\/arguments/greeting\/parser/g' saved-test | cmp - greeting.test.dx
  cp greeting.dx renamed
  expect_status 2 bash -euCo pipefail ../reject.sh > rejected.out 2> rejected.err
  grep -Fq 'FAIL keep the name unchanged in a loud greeting' rejected.err
  cmp renamed greeting.dx
  bash -euCo pipefail ../change.sh > changed.out
  grep -Fxq 'HELLO, Ada!' changed.out
  dx run . --help > changed.help
  grep -Fq -- '-l, --shout' changed.help
  dx run . --dx-complete --sh > changed.options
  printf '%s\0' --shout | cmp - changed.options
  expect_status 2 dx run . --loud Ada > old.out 2> old.err
  grep -Fq "unknown option '--loud'" old.err
  bash -euCo pipefail ../share.sh | cmp - <(printf 'HELLO, Mira!\n')
  cd ../delivery
  wasmtime run greet.wasm --help | cmp - ../demo/changed.help
  wasmtime run greet.wasm --dx-complete --sh | cmp - ../demo/changed.options
  expect_status 2 wasmtime run greet.wasm --loud Ada > old.out 2> old.err
  cmp old.out ../demo/old.out
  cmp old.err ../demo/old.err
  echo 'Verified the editable command, checked changes and rebuilt Wasm'
)

# Build the copied page and exchange pilot recordings with the installed tools.
check_dusk_example() (
  local i file payload
  mkdir "$work/dusk-blocked"
  cat > "$work/dusk-blocked/git" <<'BLOCK'
#!/bin/sh
echo "$0" >> "${0%/*}/calls"
exit 91
BLOCK
  chmod +x "$work/dusk-blocked/git"
  ln -s git "$work/dusk-blocked/node"
  export PATH="$work/dusk-blocked:$PATH"
  dx example dusk "$work/night crossing"
  cd "$work/night crossing"
  for i in 1 2 3; do release_example examples/dusk/play.md sh "$i" > "part-$i"; done
  bash -euCo pipefail part-1 > results
  grep -Fxq '24 passed, 0 failed, 0 file errors' results
  grep -Fq 'both pilots reach all five lights' results
  grep -Fq 'moving and moored boats fit a frame' results
  for file in ferry.wasm glide.wasm brake.wasm frame.mjs voyage.mjs; do
    payload=$(base64 < "build/$file" | tr -d '\r\n')
    [[ -n $payload ]] || exit 1
    grep -Fq "$payload" build/index.html
  done
  if grep -Eq '@[A-Z_]+@' build/index.html; then exit 1; fi
  bash -euCo pipefail part-2 | cmp - <(printf '%s\n' '625 2944 0 5 0 0 1' '629 3076 0 5 0 0 1')
  printf 'R.L\r\n' > build/mine.txt
  bash -euCo pipefail part-3 | cmp - <(printf '%s\n' '0 1024 0 0 0 3776 0' '1 1026 2 0 0 3776 0' \
    '2 1027 1 0 0 3776 0' '3 1026 -1 0 0 3776 0')
  [[ ! -e $work/dusk-blocked/calls ]] || exit 1
  echo 'Verified the offline ferry page and both pilot recordings without Git or Node'
)

# The installed server owns its loopback port before the first client can use it.
# Check the editable project after upgrading a managed installation on any host.
check_service_example() (
  dx example service "$work/service"
  cd "$work/service"
  dx test > results
  grep -Fxq '29 passed, 0 failed, 0 file errors' results
  grep -Fq 'a failed check keeps the same delivery for a successful retry' results
  grep -Fq 'an old identifier cannot acknowledge or cancel an identical new delivery' results
  grep -Fq 'a delayed cancellation cannot remove a later subscription with the same label' results
  grep -Fq 'RPC echo preserves Unicode and exact numeric identifiers' results
  printf '%s\n' '{"jsonrpc":"2.0","method":"echo","params":["first 🌱"],"id":1}' |
    expect '{"jsonrpc":"2.0","id":1,"result":["first 🌱"]}' dx run jsonrpc.dx
  dx build change.dx -o client.wasm
  dx build check-change.dx -o worker.wasm
  dx build change-feed.dx -o server.wasm
  echo 'Verified the editable service, its in-memory tests and a request over standard streams'
)

# Exercise the installed clients against native listeners on all three hosts.
check_service_package() (
  local pid= port address other startup error busy=98 tool
  tool=$(type -P dx)
  if [[ $OSTYPE == darwin* ]]; then busy=48; fi
  dx example service "$work/native service"
  cd "$work/native service"
  export DX_CACHE_DIR=$PWD/cache

  stop_service() {
    if [[ -n $pid ]]; then
      if kill "$pid" 2>/dev/null; then
        sleep 0.1
        kill -KILL "$pid" 2>/dev/null || :
      fi
      wait "$pid" 2>/dev/null || :
      pid=
    fi
  }
  trap stop_service EXIT
  trap 'exit 1' HUP INT TERM

  # Wait for this child to announce the bound port before sending anything to it.
  start_service() {
    local name=$1 count=$2 attempt ready status end
    for attempt in {1..8}; do
      port=$((49152 + RANDOM % 16384))
      address=127.0.0.1:$port
      other=127.0.0.1:$((port - 1))
      startup=$name-started-$attempt
      error=$name-error-$attempt
      dx build --allow-listen "$address" "$name.dx" --format native -o service
      if [[ $name == change-feed ]]; then
        dx build --allow-connect "$address" change.dx --format native -o change
        dx build --allow-connect "$address" --allow-run "$tool" --env HOME --env PATH --env DX_CACHE_DIR \
          check-change.dx --format native -o check-change
      fi
      ./service "$port" --count "$count" --timeout 15000 > "$startup" 2> "$error" &
      pid=$!
      end=$((SECONDS + 15))
      while kill -0 "$pid" 2>/dev/null; do
        if [[ -s $startup ]] && IFS= read -r ready < "$startup"; then
          [[ $ready == "listening on $address" ]] || exit 1
          return 0
        fi
        if (( SECONDS >= end )); then echo 'Service did not announce its port.' >&2; exit 1; fi
        sleep 0.05
      done
      status=0
      wait "$pid" || status=$?
      pid=
      if [[ $status != 1 || -s $startup || $(<"$error") != "TCP error $busy" ]]; then
        cat "$error" >&2
        exit 1
      fi
    done
    echo 'No free service port in eight attempts.' >&2
    exit 1
  }

  finish_service() {
    local end
    end=$((SECONDS + 5))
    while kill -0 "$pid" 2>/dev/null; do
      if (( SECONDS >= end )); then echo 'Service stayed open after the last request.' >&2; exit 1; fi
      sleep 0.05
    done
    wait "$pid"
    pid=
    [[ ! -s $error ]] || exit 1
    printf 'listening on %s\n' "$address" | cmp - "$startup"
  }

  start_service http-server 2
  (
    # Run the clients without the compiler or SDK used to link the server.
    export CC=false WASMTIME_C_API="$PWD/missing-sdk"
    expect_status 1 dx run --allow-connect "$other" request.dx "$port" blocked --http > out 2> err
    [[ ! -s out ]] || exit 1
    printf 'requires --allow-connect %s\n' "$address" | cmp - err
    expect 'first 🌱' dx run --allow-connect "$address" request.dx "$port" 'first 🌱' --http
    expect_status 1 dx run --allow-listen "$address" request.dx "$port" blocked --http >| out 2>| err
    [[ ! -s out ]] || exit 1
    printf 'requires --allow-connect %s\n' "$address" | cmp - err
    expect second dx run --read-dir . --allow-connect "$address" request.dx "$port" second --http
  )
  finish_service
  (
    export CC=false WASMTIME_C_API="$PWD/missing-sdk"
    # A fresh listener can bind the same port and must stop at its own deadline.
    expect_status 1 dx run --allow-listen "$address" serve.dx "$port" --timeout 25 >| out 2>| err
    printf 'listening on %s\n' "$address" | cmp - out
    printf 'listener timed out\n' | cmp - err
  )
  echo 'Verified a native HTTP service, per-port client grants and a bounded listener'

  start_service change-feed 28
  export CC=false WASMTIME_C_API="$PWD/missing-sdk"
  local native=(./change --port "$port") script=(dx run --allow-connect "$address" change.dx --port "$port")
  refused() {
    local status=$1 message=$2
    shift 2
    expect_status "$status" "${native[@]}" "$@" >| out 2>| err
    [[ ! -s out ]] || exit 1
    printf '%s\n' "$message" | cmp - err
  }
  # Only complete, authorized requests can spend a slot.
  refused 1 'expected /lint/N or /test/N with a positive delivery number' cancel /lint/01
  expect_status 1 dx run change.dx --port "$port" next lint >| out 2>| err
  [[ ! -s out ]] || exit 1
  printf 'requires --allow-connect %s\n' "$address" | cmp - err
  expect queued "${script[@]}" publish 'src/λ.dx'
  refused 3 'blocked by /lint, /test' publish another
  expect '{"id":"/lint/1","label":"src/λ.dx"}' "${native[@]}" next lint
  expect '{"id":"/lint/1","label":"src/λ.dx"}' "${script[@]}" next lint
  expect acknowledged "${native[@]}" ack /lint/1
  refused 3 'blocked by /test' publish 'src/λ.dx'
  expect '{"id":"/test/1","label":"src/λ.dx"}' "${native[@]}" next test
  expect cancelled "${native[@]}" cancel /test/1
  expect queued "${native[@]}" publish 'src/λ.dx'
  expect '{"id":"/lint/2","label":"src/λ.dx"}' "${native[@]}" next lint
  refused 1 'stale delivery' ack /lint/1
  refused 1 'stale delivery' cancel /lint/1
  expect joined "${native[@]}" join test
  expect null "${native[@]}" next test
  expect '{"id":"/lint/2","label":"src/λ.dx"}' "${script[@]}" next lint
  expect acknowledged "${native[@]}" ack /lint/2
  echo 'Verified full queues, retry, guarded cancellation and rejoining through native and installed clients'

  # The operator chooses a fixed suite and a label cannot supply a path or an extra argument.
  expect queued "${native[@]}" publish 'absent file --help'
  local run=(dx run --allow-connect "$address")
  expect_status 1 "${run[@]}" check-change.dx -p "$port" lint -- /bin/sleep 3 >| out 2>| err
  [[ ! -s out ]] || exit 1
  printf '/lint/3: requires --allow-run /bin/sleep\n' | cmp - err
  expect_status 1 "${run[@]}" --allow-run /bin/sleep check-change.dx -p "$port" -j 50 lint -- /bin/sleep 3 >| out 2>| err
  [[ ! -s out ]] || exit 1
  printf '/lint/3: command timed out\n' | cmp - err

  printf '%s\n' '(test "edited" false)' > job.test.dx
  local check=(./check-change -p "$port" test -- "$tool" test job.test.dx)
  expect_status 1 "${check[@]}" >| out 2>| err
  grep -Fqx '0 passed, 1 failed, 0 file errors' out
  grep -Fqx '/test/3: command exited with status 1' err
  refused 3 'blocked by /lint, /test' publish later
  printf '%s\n' '(test "edited" true)' >| job.test.dx
  expect $'ok job.test.dx · edited\n1 passed, 0 failed, 0 file errors' "${check[@]}"
  expect null "${native[@]}" next test
  expect_status 3 "${check[@]}" >| out 2>| err
  [[ ! -s out && ! -s err ]] || exit 1
  expect '' "${run[@]}" --allow-run "$tool" --env HOME --env PATH --env DX_CACHE_DIR \
    check-change.dx -p "$port" lint -- "$tool" fmt --check job.test.dx
  expect null "${native[@]}" next lint
  finish_service
  echo 'Verified a timed-out check, a failed test and an acknowledged retry after editing the suite'
)

check_tcp_script() (
  local app=${BASH_SOURCE[0]%/*}/../examples pid= port address other ready file attempt
  mkdir -p "$work/tcp project/shared"
  cd "$work/tcp project"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  cp "$app"/{serve,request}.dx .
  cp "$app/shared"/{http-client,json-http,rpc}.dx shared/
  mkfifo startup
  trap 'if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || :; wait "$pid" || :; fi' EXIT

  denied() {
    local grant=$1
    shift
    if timeout -k 2 20 dx run "$@" >| out 2>| err; then exit 1; else [[ $? == 1 ]]; fi
    [[ ! -s out ]] || false
    printf 'requires --allow-%s %s\n' "$grant" "$address" | cmp - err
  }

  # Retry only a local bind collision, without probing or contacting an unknown listener.
  for attempt in {1..8}; do
    port=$((49152 + RANDOM % 16384))
    address=127.0.0.1:$port
    other=127.0.0.1:$((port - 1))
    denied listen serve.dx "$port"
    timeout -k 2 30 dx run --allow-listen "$address" serve.dx "$port" --count 2 --timeout 15000 > startup 2>| server-error &
    pid=$!
    if IFS= read -r -t 20 ready < startup; then break; fi
    wait "$pid" || :
    pid=
    if [[ $(<server-error) != 'TCP error 98' ]]; then cat server-error >&2; exit 1; fi
  done
  [[ -n $pid && $ready == "listening on $address" ]] || false

  denied connect request.dx "$port" blocked
  local records=("$DX_CACHE_DIR"/dx-tcp-v1/*.inputs)
  [[ ${#records[@]} == 2 ]] || false
  ln "${records[@]}" .
  expect 'first 🌱' timeout -k 2 20 dx run --allow-connect "$address" request.dx "$port" 'first 🌱'
  denied connect --allow-connect "$other" request.dx "$port" blocked
  denied connect --allow-listen "$address" request.dx "$port" blocked
  denied connect request.dx "$port" blocked
  expect second timeout -k 2 20 dx run --read-dir . --allow-connect "$address" request.dx "$port" second
  wait "$pid"
  pid=
  [[ ! -s server-error ]] || false
  denied listen --allow-listen "$other" serve.dx "$port"
  denied listen --allow-connect "$address" serve.dx "$port"
  denied listen serve.dx "$port"
  for file in "${records[@]}"; do [[ $file -ef ${file##*/} ]]; done
)

# Package the combined fixture again with different grants under the installed Node blocker.
check_native_package() (
  local compiler=$1 grant=127.0.0.1:4023
  local -a build=(dx build --allow-clock --allow-run /usr/bin/true)
  mkdir "$work/native package"
  cd "$work/native package"
  export DX_CACHE_DIR=$PWD/cache
  cp "$work/tcp modes/main.dx" .
  "${build[@]}" --allow-connect "$grant" main.dx --format native -o service
  PATH='' expect -3 ./service
  local proof=("$DX_CACHE_DIR"/dx-clock-process-tcp-v1/*.inputs)
  [[ ${#proof[@]} == 1 && -f ${proof[0]} ]] || false
  ln "${proof[0]}" saved
  mkdir child
  "${build[@]}" --allow-listen "$grant" child/../main.dx --format native -o service
  [[ saved -ef ${proof[0]} ]] || false
  PATH='' expect -1 ./service
  ln service original
  if dx build - --format native -o service 2> source-error <<< '(fn main [] unit/T true)'; then exit 1; fi
  grep -Fq '<stdin>:1:20: function result expects unit/T' source-error
  ln main.dx source-alias
  if "${build[@]}" main.dx --format native -o source-alias 2> source-output; then exit 1; fi
  [[ source-alias -ef main.dx ]] || false
  if dx build main.dx --format native -o service 2> missing; then exit 1; fi
  grep -Fq 'requires --allow-clock' missing
  if CC=false "${build[@]}" main.dx --format native -o service; then exit 1; fi
  ln -s service alias
  if "${build[@]}" main.dx --format native -o alias 2> invalid; then exit 1; fi
  grep -Fq 'Invalid output path' invalid
  [[ -L alias && original -ef service ]] || false
  PATH='' expect -1 ./service
  dx build --compiler "$compiler" --allow-clock --allow-connect "$grant" - --format native -o service < main.dx
  PATH='' expect denied ./service
  cp "$work/tcp modes/lib.dx" .
  if "${build[@]}" --target mix --format native -o dx.lock 2> reserved; then exit 1; fi
  [[ ! -e dx.lock ]] || false
  "${build[@]}" --allow-connect "$grant" --target mix --format native -o service
  PATH='' expect -3 ./service

  # A draft dependency can introduce a new host import into a native build.
  cd child
  printf '%s\n' '(export/fn value [] i32/T 42)' >cost.dx
  printf '%s\n' '(import std/cli)' '(import cost)' '(fn main [] unit/T (cli/println (cost/value)))' >order.dx
  printf '%s\n' '(import std/clock)' '(export/fn value [] i32/T (do (clock/now) 43))' >draft
  dx build --allow-clock --stdin-import cost.dx order.dx --format native -o order <draft
  PATH='' expect 43 ./order
  if dx build --stdin-import cost.dx order.dx --format native -o order <draft 2>missing; then exit 1; fi
  grep -Fq 'requires --allow-clock' missing
  PATH='' expect 43 ./order
  printf '%s\n' '(export/fn value [] i32/T 42)' | cmp - cost.dx
)

# Exercise the combined runner without opening a socket, even on a matching port.
check_tcp_modes() (
  local compiler=$1 host=${1%/*}/tcp-host grant=127.0.0.1:4023 status field
  mkdir "$work/tcp modes"
  cd "$work/tcp modes"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  cat > main.dx <<'DX'
(import std/cli)
(import std/clock)
(import std/process)
(import/fn exchange "dx_tcp_v1" "exchange" [i32/T i32/T i32/T] i32/T)

; A matching port reaches the size check and an absent grant stops earlier.
(fn main [] unit/T
  (do
    (clock/now)
    (match (process/run "/usr/bin/true" (array/literal text/T))
      ((Ok (Exited 0)) (cli/println (exchange 4023 65537 1)))
      ((Err (Denied)) (cli/println "denied"))
      (_ (cli/exit 1)))))
DX
  expect -1 dx run --source-map --allow-clock --allow-run /usr/bin/true main.dx
  expect -3 dx run --source-map --allow-clock --allow-run /usr/bin/true --allow-connect "$grant" main.dx
  [[ -d $DX_CACHE_DIR/dx-clock-process-tcp-trace-v1 ]] || false
  printf '%s\n' '(library "mix" (target mix (command "main.dx")))' > lib.dx
  expect -3 dx run --allow-clock --allow-run /usr/bin/true --allow-connect "$grant" --target mix
  expect -1 dx run --allow-clock --allow-run /usr/bin/true --allow-listen "$grant" --target mix
  expect denied dx run --allow-clock --allow-connect "$grant" --target mix
  expect -3 dx run --compiler "$compiler" --source-map --allow-clock --allow-run /usr/bin/true --allow-connect "$grant" --target mix
  status=0
  dx run --allow-connect "$grant" --target mix > out 2> err || status=$?
  [[ $status == 1 && ! -s out && $(<err) == 'Monotonic clock access requires --allow-clock' ]] || false

  # The installed entry point independently checks port fields before loading any guest.
  for field in '' 01 +1 -1 65536 4294967297; do
    printf '%s\0%s\0wasi\0\0' "$field" 0 >| grants
    status=0
    "$host" 5< grants || status=$?
    [[ $status == 2 ]] || false
  done
)

# A directory grant belongs to the current invocation, including on a command cache hit.
check_directory_script() (
  mkdir "$work/read project"
  cd "$work/read project"
  mkdir 'first λ' second
  printf first > 'first λ/message'
  printf second > second/message
  cat > read.dx <<'DX'
(import std/cli)

; Reports the argument, readable message and whether this invocation can modify it.
(fn main [] unit/T
  (do
    (cli/println (match (cli/args) ((:array arg) arg) (_ "wrong arguments")))
    (cli/println (match (cli/read-directory ".")
      ((Ok (:array entry)) (get entry name))
      (_ "no directory")))
    (cli/println (match (cli/read-file-text "message") ((Ok data) data) (_ "no file")))
    (cli/println (match (cli/write-file "message" (byte-array/literal 88))
      ((Err _) "denied")
      (_ "changed")))
    (cli/println (match (cli/env "DX_SCRIPT_DIRECTORY") ((None) "private") (_ "exposed")))))
DX
  local first=$'--sources\nmessage\nfirst\ndenied\nprivate'
  local second=$'two words\nmessage\nsecond\ndenied\nprivate'
  export CC=false WASMTIME_C_API="$PWD/missing-sdk"
  expect "$first" dx run --read-dir 'first λ' read.dx --sources
  expect "$second" dx run --read-dir second read.dx 'two words'
  expect "$first" dx run --source-map --read-dir 'first λ' read.dx --sources
  DX_SCRIPT_DIRECTORY=second expect $'plain\nno directory\nno file\ndenied\nprivate' dx run read.dx plain
  [[ $(<'first λ/message') == first && $(<second/message) == second ]] || false
  expect $'--sources\nmessage\nfirst\nchanged\nprivate' dx run --write-dir 'first λ' read.dx --sources
  [[ $(<'first λ/message') == X && $(<second/message) == second ]] || false
  expect "$second" dx run --read-dir second read.dx 'two words'
  expect $'--sources\nmessage\nX\ndenied\nprivate' dx run --read-dir 'first λ' read.dx --sources
  mkdir empty
  expect $'new\nno directory\nno file\nchanged\nprivate' dx run --source-map --write-dir empty read.dx new
  [[ $(<empty/message) == X ]] || false
  cat > replace.dx <<'DX'
(import std/cli)

; Replaces a file in the current directory grant.
(fn main [] unit/T
  (cli/println (match (cli/replace-file "message" (byte-array/literal 89))
    ((Ok _) "replaced")
    (_ "denied"))))
DX
  expect denied dx run --read-dir empty replace.dx
  [[ $(<empty/message) == X ]] || false
  expect replaced dx run --write-dir empty replace.dx
  [[ $(<empty/message) == Y && $(<second/message) == second ]] || false
  cat > create.dx <<'DX'
(import std/cli)

; Creates a directory or its missing parents under the current grant.
(fn main [] unit/T
  (let result (match (cli/args)
    ((:array "one" name) (cli/create-directory name))
    ((:array "all" name) (cli/ensure-directory name))
    (_ (trap)))
    (cli/println (match result ((Ok _) "ok") (_ "failed")))))
DX
  mkdir dirs
  touch dirs/file
  ln -s . dirs/link
  expect failed dx run --read-dir dirs create.dx all blocked
  expect failed dx run --write-dir dirs create.dx one 'missing/child'
  expect ok dx run --write-dir dirs create.dx one parent
  expect failed dx run --write-dir dirs create.dx one parent
  expect ok dx run --write-dir dirs create.dx all 'parent/猫/leaf'
  expect ok dx run --write-dir dirs create.dx all 'parent//猫/./leaf/'
  expect ok dx run --write-dir dirs create.dx all .
  local invalid
  for invalid in file/child link/child invalid/../child /outside; do
    expect failed dx run --write-dir dirs create.dx all "$invalid"
  done
  [[ -d dirs/parent/猫/leaf && ! -e dirs/blocked && ! -e dirs/invalid && ! -e dirs/child ]] || false
  cat > rename.dx <<'DX'
(import std/cli)

; Renames a directory entry to the requested destination under the current grant.
(fn main [] unit/T
  (match (cli/args)
    ((:array source dest) (cli/println (match (cli/rename source dest)
      ((Ok _) "ok")
      (_ "failed"))))
    (_ (trap))))
DX
  echo kept >| dirs/file
  expect failed dx run --read-dir dirs rename.dx file other
  [[ $(<dirs/file) == kept && ! -e dirs/other ]] || false
  expect ok dx run --write-dir dirs rename.dx file 'parent/猫/leaf/λ'
  expect ok dx run --write-dir dirs rename.dx 'parent/猫/leaf' renamed
  [[ $(<dirs/renamed/λ) == kept && ! -e dirs/file && ! -e dirs/parent/猫/leaf ]] || false
  expect failed dx run --write-dir dirs rename.dx parent renamed
  [[ -d dirs/parent && ! -e dirs/renamed/parent && $(<dirs/renamed/λ) == kept ]] || false
  if dx run --read-dir missing read.dx > output 2> error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s output && $(<error) == 'Could not preopen granted directory: missing' ]] || false
  printf '%s\n' '(fn main [] unit/T (trap))' > fail-read.dx
  if dx run --source-map --read-dir second fail-read.dx 2> trap-error; then exit 1; else [[ $? == 1 ]]; fi
  grep -Fq '0: fail-read.dx:1:' trap-error
  if dx run --source-map --write-dir second fail-read.dx 2> write-error; then exit 1; else [[ $? == 1 ]]; fi
  cmp trap-error write-error
)

# Reuse one command while changing the exact child grants and arguments.
check_process_script() (
  mkdir "$work/process project"
  cp "${BASH_SOURCE[0]%/*}/../tests/fixtures/cli/capture.dx" "$work/process project/"
  cd "$work/process project"
  export CC=false WASMTIME_C_API="$PWD/missing-sdk"
  export DX_CACHE_DIR=$PWD/cache
  local program="$PWD/child λ"
  printf '%s\n' '#!/bin/sh' 'printf "<%s>" "$@"' > "$program"
  chmod +x "$program"
  expect '<two words><><λ>' dx run --allow-run "$program" capture.dx "$program" 'two words' '' λ
  local records=("$DX_CACHE_DIR"/dx-process-v1/*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  expect 'second' dx run --allow-run /usr/bin/printf capture.dx /usr/bin/printf '%s' second
  local other="$PWD/"$'child\nnext line'
  ln "$program" "$other"
  expect '<last><--allow-run>' dx run --allow-run "$program" --allow-run "$other" capture.dx -- "$other" last --allow-run
  expect '<first>' dx run --allow-run "$other" --allow-run /usr/bin/env capture.dx "$other" first
  expect '' dx run --allow-run "$other" --allow-run /usr/bin/env capture.dx /usr/bin/env
  if dx run --allow-run "$program" --allow-run /usr/bin/env capture.dx "$other" > changed 2> removed; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s changed && $(<removed) == "requires --allow-run $other" ]] || false
  if dx run capture.dx "$program" > output 2> error; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s output && $(<error) == "requires --allow-run $program" ]] || false
  if dx run --allow-run "$program" capture.dx "$PWD/./child λ" > alias 2> denied; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s alias && $(<denied) == "requires --allow-run $PWD/./child λ" ]] || false
  if dx run --allow-run /usr/bin/false capture.dx /usr/bin/false > failed 2> diagnostic; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s failed && ! -s diagnostic ]] || false
  expect '' dx run --allow-run /usr/bin/env capture.dx /usr/bin/env
  expect '<again>' dx run --allow-run "$program" capture.dx "$program" again
  [[ original.wasm -ef ${records[0]} ]] || false

  # Reject incomplete or malformed lists before executing even a valid first grant.
  local encoded status
  for encoded in '' '/usr/bin/printf' '/usr/bin/printf\0' '/usr/bin/printf\0relative\0\0' '/usr/bin/printf\0\0extra\0' '/usr/bin/printf\0\0BAD=NAME\0\0' '/usr/bin/printf\0\x001BAD\0\0'; do
    printf '%b' "$encoded" >| paths
    status=0
    "$1" /usr/bin/printf unexpected 3< original.wasm 4>/dev/null 5< paths >| out 2>| err || status=$?
    [[ $status == 2 && ! -s out && ! -s err ]] || false
  done

  cat > pair.dx <<'DX'
(import std/process)
(import std/cli)

; Requests two executables from one command instance.
(fn main [] unit/T
  (do
    (match (process/run "/usr/bin/printf" (array/literal text/T "first "))
      ((Ok (Exited 0)) ())
      (_ (cli/exit 1)))
    (match (process/run "/usr/bin/echo" (array/literal text/T "second"))
      ((Ok (Exited 0)) ())
      ((Err (Denied)) (cli/println "denied"))
      (_ (cli/exit 1)))))
DX
  expect 'first second' dx run --allow-run /usr/bin/echo --allow-run /usr/bin/printf pair.dx
  expect 'first denied' dx run --allow-run /usr/bin/printf --allow-run /usr/bin/printf pair.dx
)

# Exercise both retained imports on the same command across changes to each grant.
check_timed_script() (
  mkdir "$work/time project"
  cp "${BASH_SOURCE[0]%/*}/../tests/fixtures/cli/time.dx" "$work/time project/"
  cd "$work/time project"
  export CC=false WASMTIME_C_API="$PWD/missing-sdk" DX_CACHE_DIR=$PWD/cache
  local status=0
  dx run --allow-run /usr/bin/printf time.dx /usr/bin/printf unexpected > output 2> error || status=$?
  [[ $status == 1 && ! -s output && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || false
  local records=("$DX_CACHE_DIR"/dx-clock-process-v1/*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  dx run --allow-clock --allow-run /usr/bin/printf time.dx /usr/bin/printf '%s' 'two words' > out 2> elapsed
  [[ $(<out) == 'two words' ]] || false
  grep -Exq '[0-9]+(\.[0-9]*[1-9])? (ns|us|ms|s)' elapsed
  if dx run --allow-clock --allow-run /usr/bin/false time.dx /usr/bin/printf unexpected > changed 2> removed; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s changed && $(<removed) == 'requires --allow-run /usr/bin/printf' ]] || false
  if dx run --allow-clock --allow-run /usr/bin/false time.dx /usr/bin/false > failed 2> measured; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s failed ]] || false
  grep -Exq '[0-9]+(\.[0-9]*[1-9])? (ns|us|ms|s)' measured
  if dx run --allow-run /usr/bin/printf time.dx /usr/bin/printf unexpected > denied 2> diagnostic; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s denied && $(<diagnostic) == 'Monotonic clock access requires --allow-clock' ]] || false
  [[ original.wasm -ef ${records[0]} ]] || false
  # Moving a combined record into the process cache cannot remove the clock requirement.
  local plain=$DX_CACHE_DIR/dx-process-v1
  mkdir -p "$plain"
  mv "${records[0]}" "${records[0]%.wasm}.inputs" "$plain/"
  if dx run --allow-run /usr/bin/printf time.dx /usr/bin/printf unexpected > relabel 2> reason; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s relabel && $(<reason) == 'Monotonic clock access requires --allow-clock' ]] || false
)

# Keep child streams and source positions stable across grant changes and mapped builds.
check_mapped_process() (
  mkdir "$work/mapped child"
  cd "$work/mapped child"
  export CC=false WASMTIME_C_API="$PWD/missing-sdk" DX_CACHE_DIR=$PWD/cache
  cat > child.dx <<'DX'
(import std/cli)
(import std/clock)
(import std/process)

; Traps after a successful child and reports a missing grant without starting it.
(fn main [] unit/T
  (do
    (cli/eprintln "before child")
    (match (process/run "/usr/bin/printf" (array/literal text/T "child output"))
      ((Ok (Exited 0)) (trap))
      ((Err (Denied)) (cli/println "denied"))
      (_ (cli/exit 2)))))
DX
  sed '/(cli\/eprintln/i\    (clock/now)' child.dx > timed.dx
  local name kind status
  local -a flags records
  for name in child timed; do
    flags=(--source-map)
    kind=process-trace
    if [[ $name == timed ]]; then
      kind=clock-process-trace
      flags+=(--allow-clock)
      dx build --source-map timed.dx -o timed.wasm
      [[ -s timed.wasm.map ]] || false
      if dx run --source-map --allow-run /usr/bin/printf timed.dx > missing 2> reason; then exit 1; else [[ $? == 1 ]]; fi
      [[ ! -s missing && $(<reason) == 'Monotonic clock access requires --allow-clock' ]] || false
    fi
    status=0
    dx run "${flags[@]}" --allow-run /usr/bin/printf "$name.dx" > "$name.out" 2> "$name.err" || status=$?
    [[ $status == 1 && $(<"$name.out") == 'child output' ]] || false
    grep -Fxq 'before child' "$name.err"
    grep -Fxq "  0: $name.dx:7:3" "$name.err"
    records=("$DX_CACHE_DIR/dx-$kind-v1/"*.frames)
    [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
    ln "${records[0]}" "$name.frames"
    expect denied dx run "${flags[@]}" --allow-run /usr/bin/false "$name.dx" 2> "$name.denied"
    [[ $(<"$name.denied") == 'before child' ]] || false
    status=0
    dx run "${flags[@]}" --allow-run /usr/bin/printf "$name.dx" > "$name.again" 2> "$name.trace" || status=$?
    [[ $status == 1 && $name.frames -ef ${records[0]} ]] || false
    cmp "$name.out" "$name.again"
    cmp "$name.err" "$name.trace"
  done

  # Library runs still report retained imports when no loose-file proof is available.
  printf '%s\n' '(library "scripts")' > lib.dx
  expect denied dx run --source-map child.dx 2> library-denied
  [[ $(<library-denied) == 'before child' ]] || false
  status=0
  dx run --source-map --allow-clock --allow-run /usr/bin/printf timed.dx > library-out 2> library-error || status=$?
  [[ $status == 1 ]] || false
  cmp timed.out library-out
  cmp timed.err library-error
)

# Check fresh and replayed command frames for local targets and workspace entries.
check_library_process() (
  mkdir -p "$work/library child/scripts"
  cp "${BASH_SOURCE[0]%/*}"/../tests/fixtures/cli/{time,capture}.dx "$work/library child/scripts/"
  cd "$work/library child/scripts"
  printf '%s\n' '(library "scripts" (target child (command "capture.dx")))' > lib.dx
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  dx build --target child -o capture.wasm
  local records=("$DX_CACHE_DIR"/dx-library-build-v1/*)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original
  expect 'first λ' dx run --allow-run /usr/bin/printf --target child /usr/bin/printf '%s' 'first λ'
  if dx run --allow-run /usr/bin/false capture.dx /usr/bin/printf ignored > output 2> error; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s output && $(<error) == 'requires --allow-run /usr/bin/printf' ]] || false
  expect 'again' dx run --allow-run /usr/bin/printf capture.dx /usr/bin/printf again
  [[ original -ef ${records[0]} ]] || false

  cd ..
  export DX_CACHE_DIR=$PWD/cache
  expect 'second' dx run --workspace . --allow-clock --allow-run /usr/bin/printf scripts/time.dx /usr/bin/printf second 2> elapsed
  grep -Exq '[0-9]+(\.[0-9]*[1-9])? (ns|us|ms|s)' elapsed
  records=("$DX_CACHE_DIR"/dx-library-build-v1/*)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" timed
  dx build --workspace . scripts/time.dx -o time.wasm
  if dx run --workspace . --allow-run /usr/bin/printf scripts/time.dx /usr/bin/printf ignored > out 2> clock; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s out && $(<clock) == 'Monotonic clock access requires --allow-clock' ]] || false
  if dx run --workspace . --allow-clock scripts/time.dx /usr/bin/printf ignored > blocked 2> child; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s blocked && $(<child) == 'requires --allow-run /usr/bin/printf' ]] || false
  if dx run --workspace . --allow-clock --allow-run /usr/bin/false scripts/time.dx /usr/bin/false > failed 2> measured; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s failed && timed -ef ${records[0]} ]] || false
  grep -Exq '[0-9]+(\.[0-9]*[1-9])? (ns|us|ms|s)' measured
)

# Check both sides of the child call with a different environment on every cache hit.
check_process_environment() (
  mkdir "$work/process environment"
  cd "$work/process environment"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  export DX_VISIBLE='first λ' DX_HIDDEN=private DX_EMPTY=
  unset DX_ABSENT
  cat > show.dx <<'DX'
(import std/cli)
(import std/clock)
(import std/process)

(fn show [(name text/T)] unit/T
  (cli/println (match (cli/env name) ((Some value) value) (_ "missing"))))

; Prints the guest values and the entire child environment.
(fn main [] unit/T
  (do
    (show "DX_VISIBLE")
    (show "DX_HIDDEN")
    (show "DX_EMPTY")
    (show "DX_ABSENT")
    (match (process/run "/usr/bin/env" (array/literal text/T))
      ((Ok (Exited 0)) ())
      ((Err (Denied)) (cli/println "denied"))
      (_ (cli/exit 2)))))
DX
  sed '/(show "DX_VISIBLE")/i\    (clock/now)' show.dx > timed.dx
  local -a flags=(--allow-run /usr/bin/env)
  local -a names=(--env DX_VISIBLE --env DX_ABSENT --env DX_EMPTY --env DX_VISIBLE)
  expect $'first λ\nmissing\n\nmissing\nDX_VISIBLE=first λ\nDX_EMPTY=' dx run "${flags[@]}" "${names[@]}" show.dx
  local records=("$DX_CACHE_DIR"/dx-process-v1/*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  export DX_VISIBLE=$'new=2\nline' DX_ABSENT=present
  expect $'new=2\nline\nmissing\n\npresent\nDX_VISIBLE=new=2\nline\nDX_ABSENT=present\nDX_EMPTY=' dx run "${flags[@]}" "${names[@]}" show.dx
  expect $'missing\nprivate\nmissing\nmissing\nDX_HIDDEN=private' dx run "${flags[@]}" --env DX_HIDDEN show.dx
  expect $'missing\nmissing\nmissing\nmissing' dx run "${flags[@]}" show.dx
  expect $'missing\nprivate\nmissing\nmissing\ndenied' dx run --env DX_HIDDEN show.dx
  [[ original.wasm -ef ${records[0]} ]] || false
  expect $'missing\nprivate\nmissing\nmissing\nDX_HIDDEN=private' dx run "${flags[@]}" --allow-clock --env DX_HIDDEN timed.dx
  unset DX_HIDDEN
  expect $'missing\nmissing\nmissing\nmissing' dx run "${flags[@]}" --allow-clock --env DX_HIDDEN timed.dx
  expect $'missing\nmissing\n\nmissing\nDX_EMPTY=' dx run --source-map "${flags[@]}" --allow-clock --env DX_EMPTY timed.dx
)

# Directory paths stay separate even when the caller grants the former internal variable name.
check_directory_environment() (
  mkdir "$work/directory environment"
  cd "$work/directory environment"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  export DX_SCRIPT_DIRECTORY='caller value' DX_VALUE='first λ'
  local path=$'read\nonly'
  mkdir "$path" second
  printf original > "$path/data"
  printf second > second/data
  cat > read.dx <<'DX'
(import std/cli)
(import std/clock)

; Reports the current environment and attempts to change a granted file.
(fn main [] unit/T
  (do
    (cli/println (match (cli/env "DX_SCRIPT_DIRECTORY") ((Some text) text) (_ "hidden")))
    (cli/println (match (cli/env "DX_VALUE") ((Some text) text) (_ "absent")))
    (cli/println (match (cli/read-file-text "data") ((Ok text) text) (_ "missing")))
    (cli/println (match (cli/write-file "data" (byte-array/literal 88)) ((Ok _) "changed") (_ "denied")))))
DX
  expect $'caller value\nfirst λ\noriginal\ndenied' dx run --read-dir "$path" --env DX_SCRIPT_DIRECTORY --env DX_VALUE read.dx
  local key
  key=$(printf '%s' "$PWD/read.dx" | sha256sum)
  local records=("$DX_CACHE_DIR"/dx-run-v1/${key%% *}*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  export DX_VALUE=
  expect $'hidden\n\nsecond\nchanged' dx run --write-dir second --env DX_VALUE read.dx
  unset DX_VALUE
  expect $'hidden\nabsent\nX\ndenied' dx run --read-dir second --env DX_VALUE read.dx
  [[ $(<"$path/data") == original && $(<second/data) == X && original.wasm -ef ${records[0]} ]] || false
  expect $'caller value\nabsent\noriginal\ndenied' dx run --source-map --read-dir "$path" --env DX_SCRIPT_DIRECTORY read.dx
  sed '/^  (do$/a\    (clock/now)' read.dx > timed.dx
  export DX_VALUE=timed
  expect $'hidden\ntimed\nmissing\ndenied' dx run --allow-clock --env DX_VALUE timed.dx
  expect $'hidden\nabsent\nmissing\ndenied' dx run --allow-clock timed.dx
  expect $'hidden\ntimed\noriginal\ndenied' dx run --allow-clock --read-dir "$path" --env DX_VALUE timed.dx
  if dx run --env DX_VALUE timed.dx > out 2> error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s out && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || false
)

# The preopen applies to the guest while a child keeps the launcher's working directory.
check_combined_grants() (
  mkdir "$work/combined grants"
  cd "$work/combined grants"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  mkdir first second
  printf one > first/data
  printf two > second/data
  cat > child.dx <<'DX'
(import std/cli)
(import std/clock)
(import std/process)

; Checks guest file access before launching children with the current grants.
(fn main [] unit/T
  (do
    (cli/println (match (cli/read-file-text "data") ((Ok data) data) (_ "missing")))
    (cli/println (match (cli/write-file "data" (byte-array/literal 88)) ((Ok _) "changed") (_ "read only")))
    (match (process/run "/usr/bin/pwd" (array/literal text/T))
      ((Ok (Exited 0)) ())
      ((Err (Denied)) (cli/println "no pwd"))
      (_ (cli/exit 2)))
    (match (process/run "/usr/bin/env" (array/literal text/T))
      ((Ok (Exited 0)) ())
      ((Err (Denied)) (cli/println "no env"))
      (_ (cli/exit 2)))))
DX
  sed '/^  (do$/a\    (clock/now)' child.dx > timed.dx
  local -a flags=(--allow-run /usr/bin/pwd --allow-run /usr/bin/env --env DX_LABEL)
  export DX_LABEL='value λ'
  expect $'one\nread only\n'"$PWD"$'\nDX_LABEL=value λ' dx run --read-dir first "${flags[@]}" child.dx
  expect $'one\nread only\nno pwd\nno env' dx run --read-dir first child.dx
  if dx run --write-dir first "${flags[@]}" timed.dx > out 2> error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s out && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || false
  local records=("$DX_CACHE_DIR"/dx-clock-process-v1/*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  expect $'two\nchanged\n'"$PWD"$'\nDX_LABEL=value λ' dx run --write-dir second --allow-clock "${flags[@]}" timed.dx
  export DX_LABEL=again
  expect $'X\nread only\nno pwd\nDX_LABEL=again' dx run --read-dir second --allow-clock --allow-run /usr/bin/env --env DX_LABEL timed.dx
  expect $'one\nread only\n'"$PWD"$'\nno env' dx run --read-dir first --allow-clock --allow-run /usr/bin/pwd timed.dx
  [[ original.wasm -ef ${records[0]} && $(<first/data) == one && $(<second/data) == X ]] || false
  expect $'one\nread only\n'"$PWD"$'\nDX_LABEL=again' dx run --source-map --read-dir first --allow-clock "${flags[@]}" timed.dx
  expect $'X\nread only\nno pwd\nno env' dx run --source-map --read-dir second --allow-clock timed.dx
)

# An explicit compiler can report checked sources and retained imports on the first launch.
check_selected_compiler() (
  mkdir "$work/selected process"
  cp "${BASH_SOURCE[0]%/*}"/../tests/fixtures/cli/{capture,time}.dx "$work/selected process/"
  cp "$1" "$work/selected process/selected.wasm"
  cd "$work/selected process"
  export DX_CACHE_DIR=$PWD/cache CC=false WASMTIME_C_API="$PWD/missing-sdk"
  local selected=$PWD/selected.wasm
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    (
      mkdir trace
      export ENGINE=$(type -P wasmtime)
      cat > trace/wasmtime <<'SH'
#!/bin/bash
printf x >> trace/starts
exec "$ENGINE" "$@"
SH
      chmod +x trace/wasmtime
      export PATH="$PWD/trace:$PATH"
      printf 'true\n' | expect 'bool/T' dx eval --compiler "$1" --type
      [[ $(<trace/starts) == x ]] || false
      printf '42\n' | DX_COMPILER="$selected" expect '42 : i32/T' dx eval
      [[ $(<trace/starts) == xx ]] || false
      # Append an empty custom section so the valid command requires a protocol probe.
      cp "$selected" changed.wasm
      printf '\000\001\000' >> changed.wasm
      printf '42\n' | expect '42 : i32/T' dx eval --compiler changed.wasm
      [[ $(<trace/starts) == xxxx ]] || false
    )
  fi
  printf '%s\n' '(import dep)' '(fn main [] i32/T (dep/value))' > check.dx
  printf '%s\n' '(export/fn value [] i32/T 1)' > dep.dx
  cp -p dep.dx before
  expect '' dx check --compiler "$selected" check.dx
  local checks=("$DX_CACHE_DIR"/dx-check-v1/*.inputs)
  [[ ${#checks[@]} == 1 && -s ${checks[0]} ]] || false
  ln "${checks[0]}" original.inputs
  DX_COMPILER="$selected" expect '' dx check check.dx
  [[ original.inputs -ef ${checks[0]} ]] || false
  printf '%s\n' '(export/fn value [] i32/T bad)' >| dep.dx
  touch -r before dep.dx
  if dx check --compiler "$selected" check.dx > checked 2> check-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s checked && $(<check-error) == "$PWD/dep.dx:1:27: unbound name 'bad'" ]] || false
  printf '%s\n' '(export/fn value [] i32/T 2)' >| dep.dx
  touch -r before dep.dx
  expect '' dx check --compiler "$selected" check.dx
  [[ ! original.inputs -ef ${checks[0]} ]] || false
  printf '%s\n' '(import dep)' '(import std/cli)' '(export/fn main [] unit/T (cli/println (dep/value)))' > command.dx
  dx build --compiler "$selected" command.dx -o command.wasm
  expect 2 wasmtime command.wasm
  local commands=("$DX_CACHE_DIR"/dx-run-v1/*.wasm)
  [[ ${#commands[@]} == 1 && -s ${commands[0]} ]] || false
  ln "${commands[0]}" first.wasm
  DX_COMPILER=$selected dx build command.dx --format wat -o command.wat
  wasm-tools print --name-unnamed command.wasm | cmp command.wat -
  dx build --compiler "$selected" --module command.dx --format wat -o library.wat
  local modules=("$DX_CACHE_DIR"/dx-module-v1/*.wasm)
  [[ ${#modules[@]} == 1 && -s ${modules[0]} ]] || false
  ln "${modules[0]}" first-module.wasm
  DX_COMPILER=$selected dx build --module command.dx -o library.wasm
  wasm-tools print --name-unnamed library.wasm | cmp library.wat -
  grep -Fq '(export "main"' library.wat
  grep -Fq '(export "_start"' command.wat
  [[ first-module.wasm -ef ${modules[0]} && ! ${commands[0]} -ef ${modules[0]} ]] || false
  dx build --compiler "$selected" --source-map command.dx -o mapped.wasm
  local traces=("$DX_CACHE_DIR"/dx-trace-v1/*.frames)
  [[ ${#traces[@]} == 1 && -s ${traces[0]} && -s mapped.wasm.map ]] || false
  ln "${traces[0]}" first.frames
  DX_COMPILER=$selected expect 2 dx run --source-map command.dx
  [[ first.frames -ef ${traces[0]} ]] || false
  expect 2 dx run --compiler "$selected" command.dx
  [[ first.wasm -ef ${commands[0]} ]] || false
  printf '%s\n' '(export/fn value [] i32/T 3)' >| dep.dx
  touch -r before dep.dx
  dx build --compiler "$selected" command.dx -o changed.wasm
  expect 3 wasmtime changed.wasm
  DX_COMPILER=$selected dx build --source-map command.dx -o mapped.wasm
  expect 3 wasmtime mapped.wasm
  [[ ! first.frames -ef ${traces[0]} ]] || false
  ln "${traces[0]}" edited.frames
  cp mapped.wasm saved-mapped.wasm
  cp mapped.wasm.map saved-mapped.map
  dx build --compiler "$selected" --module command.dx -o changed-module.wasm
  [[ ! first-module.wasm -ef ${modules[0]} ]] || false
  if cmp -s library.wasm changed-module.wasm; then exit 1; fi
  ln "${modules[0]}" edited-module.wasm
  [[ ! first.wasm -ef ${commands[0]} ]] || false
  ln "${commands[0]}" edited.wasm
  expect '' dx check --compiler "$selected" check.dx
  ln "${checks[0]}" edited.inputs

  local -a flags=(--allow-run /usr/bin/printf)
  expect first dx run --compiler "$selected" "${flags[@]}" capture.dx /usr/bin/printf first
  local records=("$DX_CACHE_DIR"/dx-process-v1/*.wasm)
  [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
  ln "${records[0]}" original.wasm
  export DX_COMPILER=$selected
  expect second dx run "${flags[@]}" capture.dx /usr/bin/printf second
  if dx run capture.dx /usr/bin/printf ignored > out 2> err; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s out && $(<err) == 'requires --allow-run /usr/bin/printf' && original.wasm -ef ${records[0]} ]] || false
  expect timed dx run --allow-clock "${flags[@]}" time.dx /usr/bin/printf timed 2> elapsed
  if dx run "${flags[@]}" time.dx /usr/bin/printf ignored > denied 2> clock; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s denied && $(<clock) == 'Monotonic clock access requires --allow-clock' ]] || false

  printf '%s\n' '(fn main [] unit/T bad)' > invalid.dx
  if dx run invalid.dx > invalid-output 2> invalid-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s invalid-output && $(<invalid-error) == "$PWD/invalid.dx:1:20: unbound name 'bad'" ]] || false

  cp changed.wasm saved.wasm
  if dx build invalid.dx -o changed.wasm > failed-output 2> failed-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s failed-output ]] || false
  cmp invalid-error failed-error
  cmp changed.wasm saved.wasm

  # A valid empty custom section changes the selected compiler's digest but keeps its behavior.
  cp -p selected.wasm initial.wasm
  printf '\000\001\000' >> selected.wasm
  touch -r initial.wasm selected.wasm
  expect '' dx check check.dx
  [[ ! edited.inputs -ef ${checks[0]} ]] || false
  ln "${checks[0]}" replaced.inputs
  dx build command.dx --format wat -o changed.wat
  wasm-tools print --name-unnamed changed.wasm | cmp changed.wat -
  [[ ! edited.wasm -ef ${commands[0]} ]] || false
  dx build --module command.dx -o replaced-module.wasm
  [[ ! edited-module.wasm -ef ${modules[0]} ]] || false
  cmp replaced-module.wasm changed-module.wasm
  dx build --source-map command.dx -o mapped.wasm
  [[ ! edited.frames -ef ${traces[0]} ]] || false
  cmp mapped.wasm saved-mapped.wasm
  cmp mapped.wasm.map saved-mapped.map
  expect replaced dx run "${flags[@]}" capture.dx /usr/bin/printf replaced
  [[ ! original.wasm -ef ${records[0]} ]] || false
  ln "${records[0]}" replaced.wasm
  expect cached dx run "${flags[@]}" capture.dx /usr/bin/printf cached
  [[ replaced.wasm -ef ${records[0]} ]] || false

  # An extensionless entry can import a sibling with the same stem.
  printf '%s\n' '(export/fn get [] i32/T 7)' > task.dx
  printf '%s\n' '#!/usr/bin/env dx' '(import task)' '(import std/cli)' '(fn main [] unit/T (cli/println (task/get)))' > task
  expect '' dx check task
  expect 7 dx run task
  dx build --module task -o task.wasm
  wasm-tools validate task.wasm
  printf '%s\n' '(export/fn get [] i32/T 8)' >| task.dx
  expect 8 dx ./task
  printf '%s\n' '#!/usr/bin/env dx' '(fn main [] unit/T bad)' >| task
  if dx run task > bad-script 2> location; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s bad-script && $(<location) == "$PWD/task:2:20: unbound name 'bad'" ]] || false
  printf '%s\n' '(fn main [] unit/T ())' >| task
  if dx run task > no-marker 2> marker; then exit 1; else [[ $? == 2 ]]; fi
  [[ ! -s no-marker && $(<marker) == *'extensionless script with a shebang.' ]] || false

  # A command that returns no proof must fail without executing stale output.
  mkdir fallback
  printf '%s\n' '#!/bin/sh' 'echo fallback >&2' 'exit 91' > fallback/node
  chmod +x fallback/node
  wasm-tools parse -o legacy.wasm <<< '(module (func (export "_start")))'
  mv legacy.wasm selected.wasm
  touch -r initial.wasm selected.wasm
  if PATH="$PWD/fallback:$PATH" dx run "${flags[@]}" capture.dx /usr/bin/printf stale > result 2> diagnostic; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s result && $(<diagnostic) == "Cannot compile source: "* && replaced.wasm -ef ${records[0]} ]] || false
  if PATH="$PWD/fallback:$PATH" dx check check.dx > no-report 2> legacy-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s no-report && $(<legacy-error) == "Cannot check source: "* && replaced.inputs -ef ${checks[0]} ]] || false
  if PATH="$PWD/fallback:$PATH" dx build command.dx -o changed.wasm > no-build 2> old-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s no-build && $(<old-error) == "Cannot compile source: "* ]] || false
  cmp changed.wasm saved.wasm
  if PATH="$PWD/fallback:$PATH" dx build --module command.dx -o changed-module.wasm > no-module 2> module-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s no-module && $(<module-error) == "Cannot compile source: "* ]] || false
  cmp replaced-module.wasm changed-module.wasm
  if PATH="$PWD/fallback:$PATH" dx build --source-map command.dx -o mapped.wasm > no-map 2> map-error; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s no-map && $(<map-error) == "Cannot compile source: "* ]] || false
  cmp mapped.wasm saved-mapped.wasm
  cmp mapped.wasm.map saved-mapped.map
)

# Compare sibling listings against independent checks after dependency edits and recovery.
check_listing_imports() (
  local project file filter
  project=$(mktemp -d "$work/suite-XXXXXXXX")
  trap 'rm -rf -- "$project"' EXIT
  cd "$project"
  printf '%s\n' '(export/fn value [] i32/T 42)' >value.dx
  for file in a b c d e f g h; do
    printf '%s\n' '(import value)' '(test "shared" (= (value/value) 42))' "(test \"$file\" true)" >"$file.test.dx"
  done
  for filter in shared ''; do
    DX_CACHE_DIR="$PWD/batch" dx test --list --jobs 2 --filter "$filter" . >"$filter.batch"
    for file in a b c d e f g h; do
      DX_CACHE_DIR="$PWD/$file" dx test --list --filter "$filter" "$file.test.dx"
    done >"$filter.independent"
    cmp "$filter.batch" "$filter.independent"
  done
  printf '%s\n' '(import value)' '(test "shared" (value/value))' >|c.test.dx
  if DX_CACHE_DIR="$PWD/edited" dx test --list --jobs 2 . >edited.out 2>edited.err; then exit 1; fi
  grep -Fq 'c.test.dx' edited.err
  grep -Fq 'd.test.dx' edited.out
  printf '%s\n' '(import value)' '(test "shared" (= (value/value) 42))' '(test "c" true)' >|c.test.dx
  printf '%s\n' '(export/fn value [] bool/T false)' >|value.dx
  if DX_CACHE_DIR="$PWD/batch" dx test --list --jobs 2 . >bad.out 2>bad.err; then exit 1; fi
  for file in a b c d e f g h; do
    if DX_CACHE_DIR="$PWD/$file" dx test --list "$file.test.dx"; then exit 1; fi
  done >each.out 2>each.err
  cmp bad.out each.out
  cmp bad.err each.err
  printf '%s\n' '(export/fn value [] i32/T 41)' >|value.dx
  DX_CACHE_DIR="$PWD/batch" dx test --list --jobs 2 . >fixed
  cmp fixed .independent
)

# Finish compiling all selected suites before reporting evaluation errors in discovery order.
check_suite_slots() (
  local project file jobs
  project=$(mktemp -d "$work/suite-XXXXXXXX")
  trap 'rm -rf -- "$project"' EXIT
  cd "$project"
  for file in a b c d e; do
    printf '%s\n' '(test "shared" true)' >"$file.test.dx"
  done
  for file in b d; do
    printf '%s\n' '(test "shared" (= (compile (i32/div 1 0)) 42))' >|"$file.test.dx"
  done
  for jobs in 1 2; do
    export DX_CACHE_DIR=$project/cache-$jobs
    dx test --list --jobs "$jobs" . >"$jobs.names"
    if dx test --jobs "$jobs" . >"$jobs.out" 2>"$jobs.err"; then exit 1; else [[ $? == 1 ]]; fi
  done
  cmp 1.names 2.names
  cmp 1.out 2.out
  cmp 1.err 2.err
  grep -Fq '3 passed, 0 failed, 2 file errors' 2.out
  for file in b d; do
    grep -Fq "$file.test.dx" 2.err
    printf '%s\n' '(test "shared" (= (compile (+ 40 2)) 42))' >|"$file.test.dx"
  done
  dx test --jobs 2 . >repaired
  grep -Fq '5 passed, 0 failed, 0 file errors' repaired
)

# Check ordered output and diagnostics across more discovery groups than workers.
check_listing_slots() (
  local project dir
  project=$(mktemp -d "$work/suite-XXXXXXXX")
  trap 'rm -rf -- "$project"' EXIT
  cd "$project"
  for dir in a b c d e; do
    mkdir "$dir"
    printf '%s\n' '(test "same" true)' >"$dir/one.test.dx"
  done
  expect $'a/one.test.dx:1:14 same\nb/one.test.dx:1:14 same\nc/one.test.dx:1:14 same\nd/one.test.dx:1:14 same\ne/one.test.dx:1:14 same' \
    dx test --list --jobs 2 --filter same .
  printf '%s\n' '(test "same" missing)' >|b/one.test.dx
  printf '%s\n' '(test "same" 4)' >|d/one.test.dx
  if DX_CACHE_DIR="$PWD/parallel" dx test --list --jobs 2 . >parallel.out 2>parallel.err; then exit 1; fi
  if DX_CACHE_DIR="$PWD/serial" dx test --list --jobs 1 . >serial.out 2>serial.err; then exit 1; fi
  cmp parallel.out serial.out
  cmp parallel.err serial.err
  grep -Fq 'b/one.test.dx' parallel.err
  grep -Fq 'd/one.test.dx' parallel.err
)

# Compare standalone and resident outputs with the three reference modules.
# Keep nested settings read-only and omit unrelated backing arrays from the command.
check_nested_settings() (
  mkdir "$work/nested settings"
  cd "$work/nested settings"
  cat > main.dx <<'DX'
(import "values.json" :as cfg)
(import std/cli)

; Prints the first item in the second row.
(fn main [] unit/T
  (cli/println (immutable-array/get (immutable-array/get (cfg/items) 1) 0)))
DX
  printf '%s\n' '{"items":[[],[42,0]]}' > values.json
  expect 42 dx run main.dx
  expect '' dx build main.dx -o first.wasm
  printf '%s\n' '{"unused":[["ignored"]],"items":[[],[42,0]]}' >| values.json
  expect '' dx build main.dx -o second.wasm
  cmp first.wasm second.wasm
  printf '%s\n' '{"items":[[],[43,0]]}' >| values.json
  expect 43 dx run main.dx
)

# Preview only the root even when the lock and providers are unavailable.
check_fetch_plan() (
  mkdir "$work/plan" "$work/plan/app" "$work/plan/bin"
  cd "$work/plan"
  cat > bin/git <<'BLOCK'
#!/bin/sh
touch "${0%/*}/called"
exit 42
BLOCK
  chmod +x bin/git
  export PATH="$PWD/bin:$PATH"
  cat > app/lib.dx <<'DX'
(library "example" (depend local (path "../child")) (depend upstream (git "../repo" "0123456789abcdef0123456789abcdef01234567")))
DX
  local expected='{"name":"example","git":{"upstream":{"repository":"../repo","commit":"0123456789abcdef0123456789abcdef01234567"}},"allowed":[],"paths":[{"nickname":"local","directory":"../child"}],"dataFiles":[]}'
  # Registry discovery works offline even with missing local and pinned dependencies.
  local catalog='{"format":"dx-registry-v1","packages":[{"name":"example","directory":"app","source":".","expose":[],"targets":[]}]}'
  expect "$catalog" dx deps --registry --json
  expect "$catalog" dx deps --compiler "$1" --json --registry .
  # Keep one pin when an extra subject exposes the same package.
  mkdir -p collections/visual/shape
  printf '%s\n' '; @module' '; @subject ui' '' '(library "shape")' > collections/visual/shape/lib.dx
  local result='{"format":"dx-registry-v1","packages":[{"name":"shape","directory":"visual/shape","source":".","expose":[],"targets":[],"subjects":["ui"]}]}'
  expect "$result" dx deps --json --registry --subject visual collections
  expect "$result" dx deps --compiler "$1" --json --registry --subject ui collections
  printf 'visual/shape\0' > directories
  dx deps --registry --print0 --subject ui collections | cmp - directories
  dx deps --compiler "$1" --print0 --registry --subject visual collections | cmp - directories
  (cd app && expect "$expected" dx fetch --plan <<< ignored)
  [[ ! -e app/dx.lock && ! -e app/_build ]] || false
  echo untouched > app/dx.lock
  expect "$expected" dx fetch --compiler "$1" --workspace . --plan app
  if dx fetch --workspace bin --plan app > out 2> err; then exit 1; fi
  [[ ! -s out && $(<err) == *'inside the granted workspace'* ]] || false
  echo '(library "app" (depend x (path "/abs")))' >| app/lib.dx
  if dx fetch --plan app >| out 2>| err; then exit 1; fi
  [[ ! -s out && $(<err) == *'invalid or repeated library field'* ]] || false
  [[ $(<app/dx.lock) == untouched && ! -e app/_build && ! -e bin/called ]] || false
)

# Reject malformed batches before writing and never replace an existing snapshot entry.
check_fetch_blobs() (
  mkdir "$work/blob stage"
  cd "$work/blob stage"
  local id=0123456789abcdef0123456789abcdef01234567
  local -a stage=(wasmtime run --dir "$PWD::." "$1" --entry . fetch-blobs)
  printf '[{"path":"lib.dx","id":"%s"},{"path":"api.dx","id":"%s"}]\n%s blob 2\nok\n%s blob 1\n\377\n' \
    "$id" "$id" "$id" "$id" > malformed
  if "${stage[@]}" < malformed 2> error; then exit 1; fi
  [[ $(<error) == *'Invalid Git UTF-8'* && ! -e lib.dx && ! -e api.dx ]] || false
  printf '[{"path":"nested/src/api.dx","id":"%s"}]\n%s blob 4\n\360\237\231\202\n' "$id" "$id" > batch
  "${stage[@]}" < batch
  [[ $(<nested/src/api.dx) == '🙂' ]] || false
  echo untouched >| nested/src/api.dx
  if "${stage[@]}" < batch 2>| error; then exit 1; fi
  [[ $(<error) == *'Cannot stage nested/src/api.dx'* && $(<nested/src/api.dx) == untouched ]] || false
)

# Publish only validated bytes in the selected library and preserve unrelated staging files.
check_fetch_lock() (
  mkdir "$work/lock workspace"
  cd "$work/lock workspace"
  local digest=8ead28d1b03c815018107c74e48800ef5992514348f46d70e2493f309a6ab1ee
  local snapshot=app/_build/dx-deps/$digest
  mkdir -p "$snapshot"
  printf '%s' '(library "lib" (expose api other))' > "$snapshot/lib.dx"
  echo '(export/fn version [] i32/T 7)' > "$snapshot/api.dx"
  echo '(library "app" (depend dep (git "../lib" "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")))' > app/lib.dx
  cat > candidate <<JSON
{"version":2,"roots":{"dep":"lib"},"libraries":{"lib":{"commit":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","repository":"../lib","dependencies":{},"digest":"$digest","files":["api.dx","lib.dx"]}}}
JSON
  local -a compiler=(wasmtime run --dir "$PWD::." "$1" --entry app)
  echo original > app/dx.lock
  if "${compiler[@]}" publish-lock <<< '{}' 2> error; then exit 1; fi
  [[ $(<app/dx.lock) == original && ! -e app/dx.lock.dx-stage ]] || false
  echo unrelated > app/dx.lock.dx-stage
  "${compiler[@]}" check-lock < candidate
  if "${compiler[@]}" publish-lock < candidate 2>| error; then exit 1; fi
  [[ $(<error) == *'cannot create stage'* && $(<app/dx.lock.dx-stage) == unrelated && $(<app/dx.lock) == original ]] || false
  rm app/dx.lock.dx-stage
  "${compiler[@]}" publish-lock < candidate
  cmp app/dx.lock candidate
  [[ ! -e dx.lock && ! -e app/dx.lock.dx-stage ]] || false
)

# Save the shipping example and reviewed graph with the compiler that accepted the update.
prepare_package_review() (
  local guide=${BASH_SOURCE[0]%/*}/../docs/guide/package-updates.md first second file
  mkdir "$work/package review"
  cd "$work/package review"
  mkdir -p registry/stable/{shipping,rates,currency} shop review replay blocked
  git init -q --template= registry
  revision() {
    git -C registry add .
    git -C registry -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
      -c core.hooksPath=/dev/null commit -qm "$1"
    git -C registry rev-parse HEAD
  }
  pin_shipping() {
    cat >| shop/lib.dx <<DX
(library "shop"
  (depend billing (git "../registry" "$1" "stable/shipping"))
  (depend preview (git "../registry" "$1" "stable/shipping"))
  (depend currency (git "../registry" "$first" "stable/currency"))
  (target postage (component "adapter.dx") (world "example:shop/postage@1.0.0")))
DX
  }
  # Read the dX examples as data without running shell text from the guide.
  release_example "$guide" sh 1 > libraries
  release_example "$guide" sh 2 > client
  release_example "$guide" sh 5 | sed -n '/^cat >> quote-preview\.dx /,/^DX$/p' | sed '1d;$d' > review/fee.dx
  [[ -s review/fee.dx ]] || exit 1
  extract_source() {
    awk -v file="$1" '
      $1 == "cat" && $2 == ">" && $3 == file { copy = 1; next }
      copy && $0 == "DX" { exit }
      copy { print }
    ' "$2" > "$3/$1"
    [[ -s $3/$1 ]] || exit 1
  }
  for file in shipping/quote.dx rates/table.test.dx shipping/quote.test.dx currency/label.test.dx; do
    extract_source "$file" libraries registry/stable
  done
  for file in main.dx quote.test.dx wasm.dx; do
    extract_source "$file" client shop
  done
  echo '(library "currency" (expose label))' > registry/stable/currency/lib.dx
  echo '(export/fn code [] text/T "CHF") ; Returns the currency code.' > registry/stable/currency/label.dx
  echo '(library "rates" (expose table))' > registry/stable/rates/lib.dx
  echo '(export/fn base [] i32/T 5) ; Returns the base fee.' > registry/stable/rates/table.dx
  echo '(library "shipping" (depend fees (path "../rates")) (expose quote))' > registry/stable/shipping/lib.dx
  first=$(revision initial)
  pin_shipping "$first"
  dx deps --registry registry > listing
  grep -F '(directory ' listing > directories
  printf '    (directory "stable/%s")\n' currency rates shipping | cmp - directories
  dx fetch shop > first
  dx deps --wit --target postage --write-contract --adapters shop
  cp -R shop/{lib.dx,dx.lock,main.dx,wasm.dx,adapter.dx,wit} review/
  expect '5 CHF' dx run shop/main.dx
  (cd shop && dx build --target postage -o ../review/current.wasm)
  expect 5 wasmtime run --invoke 'price()' review/current.wasm
  # Keep one saved assertion and its old test records across the compiler upgrade.
  mkdir pending
  cp -R shop/_build shop/lib.dx shop/dx.lock pending/
  cat > pending/price.test.dx <<'DX'
(import billing/quote)

; Returns the current delivery price.
; @example
; ~~~dx
; (test "agreed price" (= (price) 5))
; ~~~
(fn price [] i32/T (quote/amount))
DX
  release_example "$guide" sh 6 | sed -n '/^cat > README\.md /,/^MD$/p' | sed '1d;$d' > pending/README.md
  expect_status 1 dx test pending/README.md > review/old-page 2> review/old-page-error
  grep -Fxq '1 passed, 1 failed, 0 file errors' review/old-page
  grep -Fq 'FAIL the fee is seven (returned false)' review/old-page-error
  dx test --jobs 1 pending/price.test.dx > review/before
  grep -Fxq '1 passed, 0 failed, 0 file errors' review/before
  echo '(export/fn base [] i32/T 7) ; Returns the base fee.' >| registry/stable/rates/table.dx
  second=$(GIT_AUTHOR_DATE=2001-01-01T00:00:00Z GIT_COMMITTER_DATE=2001-01-01T00:00:00Z revision updated)
  pin_shipping "$second"
  dx fetch shop > second
  printf 'currency %s\nrates %s\nshipping %s\n' "$first" "$second" "$second" | cmp - second
  cp shop/dx.lock review/accepted.lock
  expect '7 CHF' dx run shop/main.dx
  dx deps --json shop > review/graph
  cp shop/{lib.dx,dx.lock,main.dx,quote.test.dx} replay/
)

# Compare a fresh Git fetch and an offline transfer after a possible compiler upgrade.
check_package_transfer() (
  local rates price pin
  cd "$work/package review"
  mkdir fresh
  cp replay/{lib.dx,dx.lock,main.dx} fresh/
  dx fetch --locked fresh | cmp - second
  cmp review/accepted.lock fresh/dx.lock
  dx deps --json fresh | cmp - review/graph
  dx build fresh/main.dx -o fresh/shop.wasm

  # Propose the same update with the upgraded compiler while keeping the first lock in place.
  # Keep the caller's spelling even when the checkout uses a linked temporary directory.
  price=$PWD/pending/price.test.dx
  mv pending/_build review/previous-build
  cp replay/lib.dx replay/main.dx pending/
  cat replay/quote.test.dx review/fee.dx > pending/quote.test.dx
  dx fetch --print-lock pending > review/candidate.lock
  cmp review/accepted.lock review/candidate.lock
  cmp review/dx.lock pending/dx.lock

  # The upgraded tools should propose exactly the revision and lock prepared by the previous release.
  pin=$(git -C registry rev-parse HEAD)
  dx fetch --locked --from shop/_build/dx-deps review | cmp - first
  dx fetch --prepare-update proposal --pin billing "$pin" review
  cmp proposal/lib.dx shop/lib.dx
  cmp proposal/dx.lock review/dx.lock
  dx fetch --plan --candidate proposal review > review/requests
  grep -Fq "$pin" review/requests
  dx fetch --resolve-update proposal review
  cmp proposal/dx.lock review/accepted.lock
  cmp proposal/base/lib.dx review/lib.dx
  cmp proposal/base/dx.lock review/dx.lock

  # Block even a Git probe that fails silently and falls back to the local snapshot.
  mv registry offline
  printf '%s\n' '#!/bin/sh' 'echo git >> "${0%/*}/calls"' 'exit 92' > blocked/git
  chmod +x blocked/git
  export PATH="$PWD/blocked:$PATH"
  # Both names refer to the same locked package from before the upgrade.
  expect 'billing/quote/amount  Returns the shipping fee.' dx help --library shop --dependency billing --search amount
  expect 'preview/quote/amount  Returns the shipping fee.' dx help --library shop --dependency preview --search amount
  dx help --sexp --library shop --dependency billing > review/interface
  # Resolve the proposed catalog and caller without replacing the first lock.
  dx help --sexp --library pending --dependency billing --candidate review/candidate.lock | cmp - review/interface
  expect 'preview/quote/amount  Returns the shipping fee.' dx help --library pending --dependency preview \
    --candidate - --search amount < review/candidate.lock
  dx check --candidate review/candidate.lock pending/main.dx
  expect_status 1 dx test --candidate review/candidate.lock "$price" > review/different.out 2> review/different.err
  grep -Fxq '0 passed, 1 failed, 0 file errors' review/different.out
  grep -Fxq "$price:6:24: FAIL agreed price (returned false)" review/different.err
  grep -Fq 'expected: 5' review/different.err
  grep -Fq 'actual: 7' review/different.err
  (cd pending && dx test --candidate ../review/candidate.lock quote.test.dx) > review/trial
  grep -Fxq 'ok quote.test.dx · shipping costs seven' review/trial
  grep -Fxq '2 passed, 0 failed, 0 file errors' review/trial
  (cd pending && dx test --list --candidate ../review/candidate.lock README.md) > review/page-list
  (cd pending && dx test --candidate - README.md) < review/candidate.lock > review/page
  grep -Fxq '2 passed, 0 failed, 0 file errors' review/page
  expect_status 1 dx check pending/main.dx > review/stale.out 2> review/stale.err
  cmp /dev/null review/stale.out
  grep -Fq 'stale Git dependency' review/stale.err
  cmp review/dx.lock pending/dx.lock
  # The original shop still holds both revisions, while pending has only the candidate.
  dx deps --compare-lock review/dx.lock --candidate review/candidate.lock --files shop > review/file-changes
  grep -F '(modified ' review/file-changes | sed 's/))*$/)/' > review/modified
  printf '    (modified "table.dx")\n' | cmp - review/modified
  expect_status 1 dx deps --compare-lock review/dx.lock --candidate review/candidate.lock --files pending \
    > review/no-files 2> review/file-error
  cmp /dev/null review/no-files
  grep -Fq 'baseline snapshot for "rates"' review/file-error
  # The saved price assertion failed even though both packages retained their public declarations.
  dx deps --compare-lock review/dx.lock --candidate review/candidate.lock --api shop > review/api-changes
  grep -F '(api' review/api-changes | cmp - <(printf '%s\n' '    (api))' '    (api)))')
  expect_status 1 dx deps --compare-lock review/dx.lock --candidate review/candidate.lock --api pending \
    > review/no-api 2> review/api-error
  cmp /dev/null review/no-api
  grep -Fq 'baseline snapshot for "rates"' review/api-error
  # A failed bare subshell can leave the release checks green on Bash 3.2.
  check_affected_packages() (
    cd offline
    dx deps --registry --affected stable/rates --print0 . > ../review/affected
    printf 'stable/rates\0stable/shipping\0' | cmp - ../review/affected
    dx deps --registry --pin-group stable/shipping --print0 . > ../review/group
    cmp ../review/affected ../review/group
    dx test --workspace . --files0-from - < ../review/affected > ../review/package-tests
    grep -Fq 'stable/rates/table.test.dx · base fee is positive' ../review/package-tests
    grep -Fq 'stable/shipping/quote.test.dx · shipping uses the base fee' ../review/package-tests
    grep -Fxq '2 passed, 0 failed, 0 file errors' ../review/package-tests
  )
  check_affected_packages
  dx fetch --locked --export 'reviewed packages' shop | cmp - second
  diff -r fresh/_build/dx-deps 'reviewed packages'

  # Only rates changed files even though shipping also moved to a new commit.
  mkdir update
  cp -R review/{lib.dx,dx.lock,main.dx,wasm.dx,adapter.dx,wit} update/
  dx fetch --locked --from shop/_build/dx-deps update | cmp - first
  expect '5 CHF' dx run update/main.dx
  (cd update && dx build --target postage -o current.wasm)
  expect 5 wasmtime run --invoke 'price()' update/current.wasm
  dx fetch --locked --plan update fresh > two-projects
  grep -Fq '"requested":{"snapshots":6,' two-projects
  grep -Fq '"transfer":{"snapshots":4,' two-projects
  dx fetch --locked --export original update | cmp - first
  dx fetch --locked --export changed --candidate proposal --since-lock update/dx.lock review | cmp - second
  cp -R proposal incoming
  mv proposal sent
  set -- changed/*
  [[ $# == 1 && -f $1/table.dx ]] || exit 1
  # The receiving shop keeps quoting the original fee until it accepts both files.
  dx fetch --locked --from changed --candidate incoming update | cmp - second
  dx deps --json --candidate incoming update | cmp - review/graph
  dx deps --compare-lock --candidate incoming --files update | cmp - review/file-changes
  dx deps --compare-lock --candidate incoming --observe-at 2026-12-28T12:00:00Z update >review/observed
  cp pending/{price.test.dx,quote.test.dx,README.md} update/
  dx test update/price.test.dx
  expect_status 1 dx test --candidate incoming update/price.test.dx >review/conflict 2>review/why
  grep -Fq 'FAIL agreed price (returned false)' review/why
  dx test --jobs 2 --candidate incoming update/quote.test.dx update/README.md >review/accepted-tests
  grep -Fxq '4 passed, 0 failed, 0 file errors' review/accepted-tests
  dx build --candidate incoming update/main.dx -o review/preview.wasm
  expect '7 CHF' wasmtime run -W gc=y,function-references=y,tail-call=y review/preview.wasm
  (cd update && dx build --candidate ../incoming --target postage -o preview.wasm)
  dx deps --wit --candidate incoming --target postage --check-component update/preview.wasm update
  expect 7 wasmtime run --invoke 'price()' update/preview.wasm
  expect 5 wasmtime run --invoke 'price()' update/current.wasm
  expect_status 1 dx fetch --accept-update incoming --min-age 48h --as-of 2026-12-30T11:59:59.999999999Z \
    --observations review/observed update >review/early 2>review/waiting
  cmp /dev/null review/early
  [[ $(grep -c 'Wait until 2026-12-30T12:00:00Z.' review/waiting) == 2 ]] || exit 1
  cmp review/lib.dx update/lib.dx
  cmp review/dx.lock update/dx.lock
  dx test update/price.test.dx
  expect '5 CHF' dx run update/main.dx
  dx fetch --accept-update incoming --min-age 48h --as-of 2026-12-30T12:00:00Z \
    --observations - update <review/observed | cmp - /dev/null
  cmp incoming/lib.dx update/lib.dx
  (cd update && dx build --target postage -o installed.wasm)
  cmp update/preview.wasm update/installed.wasm
  expect 7 wasmtime run --invoke 'price()' update/installed.wasm
  dx build update/main.dx -o update/shop.wasm
  cmp review/preview.wasm update/shop.wasm
  cmp fresh/shop.wasm update/shop.wasm
  cmp review/accepted.lock update/dx.lock
  expect '7 CHF' dx run update/main.dx
  echo 'Verified both projects during review and matched the accepted build to the preview'
  expect '5 CHF' dx run review/main.dx
  cmp review/lib.dx incoming/base/lib.dx
  cmp review/dx.lock incoming/base/dx.lock
  echo 'Verified the selected revisions and both preview builds after offline acceptance'

  # A new shop can start from both transfers without sharing files with either one.
  mkdir combined
  cp replay/{lib.dx,dx.lock,main.dx} combined/
  dx fetch --locked --from original --from changed combined | cmp - second
  diff -r fresh/_build/dx-deps combined/_build/dx-deps
  dx help --sexp --library combined --dependency billing | cmp - review/interface
  cmp review/accepted.lock shop/dx.lock
  cmp review/accepted.lock combined/dx.lock
  echo edited >| "update/_build/dx-deps/${1#changed/}/table.dx"
  rm -rf -- original changed
  dx build combined/main.dx -o combined/shop.wasm
  cmp fresh/shop.wasm combined/shop.wasm
  cmp review/accepted.lock combined/dx.lock
  expect '7 CHF' dx run combined/main.dx

  mv shop/_build/dx-deps shop-snapshots
  dx fetch --locked --from 'reviewed packages' replay | cmp - second
  diff -r fresh/_build/dx-deps replay/_build/dx-deps
  cmp review/accepted.lock shop/dx.lock
  cmp review/accepted.lock replay/dx.lock
  mv 'reviewed packages' transferred
  cd replay
  dx deps --json | cmp - ../review/graph
  dx deps --compare-lock ../review/dx.lock > changes
  grep -F '(via ' changes | sed 's/))*$/)/' > paths
  printf '      (via "billing"%s)\n' ' "fees"' ' "fees"' '' '' | cmp - paths
  dx deps --json --compare-lock - < ../review/dx.lock > proposal
  dx deps --compare-lock ../review/dx.lock --observe-at 2026-12-28T12:00:00Z > ../review/observations
  cmp ../review/observations ../review/observed
  expect_status 1 dx deps --compare-lock ../review/dx.lock --min-age 48h \
    --as-of 2026-12-30T11:59:59Z --observations ../review/observations > early 2> waiting
  [[ ! -s early && $(grep -c 'Wait until 2026-12-30T12:00:00Z.' waiting) == 2 ]] || exit 1
  grep -Fq '"rates" at ' waiting
  grep -Fq '"shipping" at ' waiting
  dx deps --json --compare-lock ../review/dx.lock --min-age 48h \
    --as-of 2026-12-30T12:00:00Z --observations ../review/observations | cmp - proposal
  dx deps --compare-lock ../review/dx.lock --candidate ../review/candidate.lock \
    --observe-at 2026-12-28T12:00:00Z ../pending | cmp - ../review/observations
  dx deps --json --compare-lock ../review/dx.lock --candidate - --min-age 48h \
    --as-of 2026-12-30T12:00:00Z --observations ../review/observations ../pending < ../review/candidate.lock | cmp - proposal
  cmp ../review/dx.lock ../pending/dx.lock
  dx fetch --accept-lock ../review/candidate.lock ../pending > installed
  [[ ! -s installed ]] || exit 1
  cmp ../review/accepted.lock ../review/candidate.lock
  cmp ../review/accepted.lock ../pending/dx.lock
  dx check ../pending/main.dx
  expect_status 1 dx test "$price" > accepted.out 2> accepted.err
  cmp ../review/different.out accepted.out
  cmp ../review/different.err accepted.err
  (cd ../pending && dx test quote.test.dx) | cmp - ../review/trial
  (cd ../pending && dx test --list README.md) | cmp - ../review/page-list
  (cd ../pending && dx test README.md) | cmp - ../review/page
  dx help --sexp --library ../pending --dependency billing | cmp - ../review/interface
  cmp ../review/accepted.lock dx.lock
  dx test quote.test.dx > results
  grep -Fxq '1 passed, 0 failed, 0 file errors' results
  dx build main.dx -o shop.wasm
  cmp ../fresh/shop.wasm shop.wasm
  expect '7 CHF' wasmtime run -W gc=y,function-references=y,tail-call=y shop.wasm
  expect '7 CHF' dx run main.dx

  # Stale declarations and missing or changed snapshots must fail even with warm command caches.
  reject_review() {
    local reason=$1
    shift
    expect_status 1 dx "$@" >| out 2>| err
    [[ ! -s out && ! -e dx.lock.dx-stage ]] || exit 1
    grep -Fq "$reason" err
    cmp ../shop/dx.lock dx.lock
  }
  cp ../review/lib.dx lib.dx
  reject_review "stale Git dependency 'billing'" deps --compare-lock ../review/dx.lock
  cp ../shop/lib.dx lib.dx
  set -- _build/dx-deps/*/table.dx
  [[ $# == 1 && -f $1 ]] || exit 1
  rates=${1%/*}
  mv "$rates" ../missing
  reject_review 'lib.dx: not found' build main.dx -o rejected.wasm
  [[ ! -e rejected.wasm ]] || exit 1
  mv ../missing "$rates"
  cp -p "$rates/table.dx" ../saved
  sed 's/T 7)/T 4)/' ../saved >| "$rates/table.dx"
  touch -r ../saved "$rates/table.dx"
  reject_review 'differs from dx.lock' test quote.test.dx
  reject_review 'differs from dx.lock' run main.dx
  reject_review 'differs from dx.lock' deps --json --compare-lock ../review/dx.lock
  cp -p ../saved "$rates/table.dx"
  expect '7 CHF' dx run main.dx
  cmp ../shop/dx.lock dx.lock

  # An unchanged lock can accompany a new repository grant and an editable dependency.
  cp -R ../replay ../draft
  cd ../draft
  mkdir discount
  echo '(library "discount")' > discount/lib.dx
  sed '1s|$| (allow-git "../extra") (depend local (path "discount"))|' ../replay/lib.dx >| lib.dx
  expect '(lock-changes)' dx deps --compare-lock ../replay/dx.lock
  expect '{"format":"dx-fetch-plan-changes-v1","before":"shop","after":"shop","dependencies":[{"nickname":"local","before":null,"after":{"kind":"path","directory":"discount"}}],"repositories":[{"repository":"../extra","before":null,"after":{"allowGit":true,"commits":[]}}]}' \
    dx fetch --plan --compare ../replay/lib.dx
  dx fetch --plan > plan
  grep -Fq '"allowed":["../extra"]' plan
  grep -Fq '"paths":[{"nickname":"local","directory":"discount"}]' plan
  cmp ../shop/dx.lock dx.lock
  [[ ! -e ../blocked/calls ]] || exit 1
)

# Exercise the full review with one checkout or extracted archive.
check_package_review() {
  prepare_package_review
  check_package_transfer
}

# Fetch a provider with imported data under the installed launcher's Node blocker.
check_git_fetch() (
  local source=${BASH_SOURCE[0]%/*}/..
  mkdir "$work/git workspace"
  cd "$work/git workspace"
  mkdir app child 'pin λ'
  git init --quiet --template= 'pin λ'
  echo '(library "pin" (expose api))' > 'pin λ/lib.dx'
  echo '(import "labels.json" :as cfg) (export/fn value [] i32/T (cfg/count))' > 'pin λ/api.dx'
  echo '{"count":42}' > 'pin λ/labels.json'
  mkdir -p 'pin λ/wit' 'pin λ/host/viewport-wasmtime'
  cp "$source/tests/fixtures/component/viewport/wit/"*.wit 'pin λ/wit/'
  cp "$source/host/viewport-native.json" 'pin λ/host/viewport-wasmtime/provider.json'
  git -C 'pin λ' add .
  git -C 'pin λ' -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
    -c core.hooksPath=/dev/null commit -qm provider
  local commit
  commit=$(git -C 'pin λ' rev-parse HEAD)
  echo '(library "child")' > child/lib.dx
  printf '(library "app" (depend local (path "../child")) (depend p (git "../pin λ" "%s")))\n' "$commit" > app/lib.dx
  # The bundled fetcher serves the default command while an explicit compiler handles its own protocol.
  mkdir trace
  {
    echo '#!/usr/bin/env bash'
    printf 'log=%q\n' "$PWD/requests"
    cat <<'SH'
case " $* " in
  *'/fetch.wasm '*) echo helper >> "$log" ;;
  *' --entry app fetch-locked '*) echo compiler >> "$log" ;;
esac
SH
    printf 'exec %q "$@"\n' "$(type -P wasmtime)"
  } > trace/wasmtime
  chmod +x trace/wasmtime
  PATH="$PWD/trace:$PATH" expect "pin $commit" dx fetch --workspace . app
  printf 'helper\n' | cmp - requests
  cp app/dx.lock original
  mv app/_build first-cache
  local first second status=0
  PATH="$PWD/trace:$PATH" dx fetch --compiler "$1" --workspace . --locked app > first &
  first=$!
  dx fetch --workspace . --locked app > second &
  second=$!
  wait "$first" || status=1
  wait "$second" || status=1
  [[ $status == 0 && $(<first) == "pin $commit" && $(<second) == "pin $commit" ]] || exit 1
  printf 'helper\ncompiler\n' | cmp - requests
  local snapshot
  for snapshot in app/_build/dx-deps/*; do [[ ! -e $snapshot/snapshot ]] || exit 1; done
  cmp original app/dx.lock
  cmp 'pin λ/labels.json' app/_build/dx-deps/*/labels.json
  mv 'pin λ' offline
  expect '(lock-changes)' dx deps --workspace . --compare-lock original app
  expect '{"format":"dx-lock-changes-v1","packages":[],"bindings":[]}' \
    dx deps --compiler "$1" --workspace . --json --compare-lock - app < original
  # A pinned source must come from the verified snapshot even if stdin names its exact path.
  printf '%s\n' '(import p/api)' '(export/fn cost [] i32/T (api/value))' > app/cost.dx
  dx check --workspace . app/cost.dx
  expect_status 1 dx check --workspace . --stdin-import "$snapshot/api.dx" app/cost.dx \
    > locked.out 2> locked.err <<'DX'
(export/fn value [] i32/T 99)
DX
  [[ ! -s locked.out ]] || exit 1
  grep -Fxq "$snapshot/api.dx: not an editable import of app/cost.dx" locked.err
  cmp offline/api.dx "$snapshot/api.dx"
  cmp original app/dx.lock
  dx deps --workspace . --json --wit --provider-dependency p app > pinned-providers.json
  grep -Fq "\"repository\":\"../pin λ\",\"commit\":\"$commit\"" pinned-providers.json
  grep -Fq '"providers":["viewport-wasmtime"]' pinned-providers.json
  # The requested platform selects a Wasm component independently of the machine running the test.
  cp "$source/tests/fixtures/component/viewport/widget.dx" app/
  printf '(library "app" (depend local (path "../child")) (depend p (git "../pin λ" "%s")) (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (from p))))\n' "$commit" >| app/lib.dx
  dx deps --workspace . --json --target widget --resolve linux-x86-64 component \
    --provider-dependency p --feature wasmtime-48 --feature component-model \
    --grant width --select-provider p/viewport-wasmtime app > pinned-resolution.json
  grep -Fq '"status":"ready","selected":"p/viewport-wasmtime"' pinned-resolution.json
  mkdir stage
  printf '%s\n' '(module (func (export "dx:viewport/metrics@0.1.0#width") (result i32) i32.const 400))' |
    wasm-tools component embed --world provider offline/wit - |
    wasm-tools component new - -o stage/metrics.wasm
  printf '%s\n' '{"format":"dx-artifacts-v1","provider":{"target":"metrics","triple":"wasm32-unknown-unknown","profile":"release","id":"viewport-wasmtime"},"files":[{"role":"component","path":"metrics.wasm"}]}' > stage/artifacts.json
  check_pinned_transfer() (
    cd app
    dx build --workspace .. --publish-pinned-provider p metrics wasm32-unknown-unknown release viewport-wasmtime ../stage/artifacts.json
    local -a selection=(--provider-dependency p --provider-target p metrics --feature wasmtime-48
      --feature component-model --grant width --select-provider p/viewport-wasmtime)
    local -a inspect=(--workspace .. --json --target widget --resolve linux-x86-64 component
      "${selection[@]}" --artifacts wasm32-unknown-unknown release --composition-plan)
    dx deps "${inspect[@]}" > original-plan.json
    dx build --workspace .. --export-pinned-provider p metrics wasm32-unknown-unknown release viewport-wasmtime '../selected build'
    mv _build/dx-provider-artifacts ../original-builds
    dx build --workspace .. --import-pinned-provider p metrics wasm32-unknown-unknown release viewport-wasmtime \
      '../selected build/artifacts.json'
    mv '../selected build' ../away
    cmp dx.lock ../original
    dx deps "${inspect[@]}" > pinned-artifacts.json
    dx deps --compare-plan original-plan.json pinned-artifacts.json > reviewed
    grep -q '^path "/artifacts/0/files/0/path" ' reviewed
    grep -q '^path "/composition/edges/0/artifact" ' reviewed
    [[ $(wc -l < reviewed) -eq 2 ]] || exit 1
    expect '{"format":"dx-composition-diff-v1","changes":[]}' \
      dx deps --compiler "$1" --json --compare-plan pinned-artifacts.json pinned-artifacts.json
    local digest
    if type -P sha256sum >/dev/null; then digest=$(sha256sum < ../stage/metrics.wasm)
    else digest=$(shasum -a 256 < ../stage/metrics.wasm)
    fi
    grep -Fq "\"sha256\":\"${digest%% *}\"" pinned-artifacts.json
    [[ $(dx run --workspace .. --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
      "${selection[@]}" --verify-plan pinned-artifacts.json --invoke 'center(50)') == 175 ]] || exit 1
  )
  check_pinned_transfer "$1"
  expect_status 1 dx fetch --workspace . app > stdout 2> stderr
  cmp original app/dx.lock
  [[ ! -e dx.lock && ! -s stdout ]] || exit 1
  local job
  for job in app/_build/dx-deps/.fetch-*; do [[ ! -e $job ]] || exit 1; done
)

# Check a cross-library trap against the published frames and the runtime's status.
check_mapping_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.10.0.md
  local file='dist/device #1.wasm' direct=0 mapped=0
  mkdir -p "$work/mapping example"/{demo,scale,dist}
  cd "$work/mapping example"
  export DX_CACHE_DIR="$PWD/cache"
  release_example "$page" lisp 1 > scale/lib.dx
  legacy_example "$page" dx 1 > scale/ratio.dx
  release_example "$page" lisp 2 > demo/lib.dx
  legacy_example "$page" dx 2 > demo/measure.dx
  release_example "$page" text > expected
  dx test scale/ratio.dx > tests
  grep -Fxq 'ok scale/ratio.dx · a valid calibration factor' tests
  dx build --workspace . --source-map demo/measure.dx -o "$file"
  dx locate --segments < "$file.map" > positions
  grep -Fq $'\t../scale/ratio.dx:3:3' positions
  grep -Fq $'\t../demo/measure.dx:6:16' positions
  wasmtime "$file" > output 2> runtime || direct=$?
  [[ $direct != 0 && ! -s output ]] || exit 1
  grep -Fq 'wasm trap: integer divide by zero' runtime
  dx run --workspace . --source-map demo/measure.dx > actual 2> error || mapped=$?
  [[ $mapped == "$direct" && ! -s actual ]] || exit 1
  tail -n 3 error | cmp expected -

  # Exercise the same fault through a loose import with both compiler selections.
  check_loose_mapping() (
    mkdir loose
    cd loose
    cp ../scale/ratio.dx .
    sed 's@scale/ratio@ratio@' ../demo/measure.dx > measure.dx
    sed 's@scale/ratio@ratio@;s@demo/measure@measure@' ../expected > frames
    for selection in default explicit; do
      mapped=0
      if [[ $selection == explicit ]]; then export DX_COMPILER=$1; fi
      dx run --source-map measure.dx > "$selection.out" 2> "$selection.err" || mapped=$?
      [[ $mapped == "$direct" && ! -s $selection.out ]] || exit 1
      tail -n 3 "$selection.err" | cmp frames -
    done
  )
  check_loose_mapping "$1"

  # Keep a good pair through a failed rebuild, then move the fault in the dependency.
  cp "$file" module.before
  cp "$file.map" map.before
  mv scale/ratio.dx saved.dx
  echo '(' > scale/ratio.dx
  if dx build --compiler "$1" --workspace . --source-map demo/measure.dx -o "$file" > failed 2> invalid; then exit 1; fi
  [[ ! -s failed ]] || exit 1
  grep -Fq 'scale/ratio.dx' invalid
  cmp "$file" module.before
  cmp "$file.map" map.before
  { echo; cat saved.dx; } >| scale/ratio.dx
  # A validator failure must leave the saved module and its original positions together.
  mkdir reject
  printf '%s\n' '#!/bin/sh' 'test "$1" = validate && echo validation > rejected' 'exit 1' > reject/wasm-tools
  chmod +x reject/wasm-tools
  if PATH="$PWD/reject:$PATH" dx build --workspace . --source-map demo/measure.dx -o "$file" > refused 2> validation; then exit 1; fi
  [[ ! -s refused && $(<rejected) == validation ]] || exit 1
  grep -Fxq 'Invalid mapped build response' validation
  cmp "$file" module.before
  cmp "$file.map" map.before
  dx build --compiler "$1" --workspace . --source-map demo/measure.dx -o "$file"
  dx locate --segments < "$file.map" > moved
  grep -Fq $'\t../scale/ratio.dx:4:3' moved
  if grep -Fq $'\t../scale/ratio.dx:3:3' moved; then exit 1; fi
  sed 's@ratio.dx:3:3@ratio.dx:4:3@' expected > shifted
  mapped=0
  dx run --compiler "$1" --workspace . --source-map demo/measure.dx > after 2> trace || mapped=$?
  [[ $mapped == "$direct" && ! -s after ]] || exit 1
  tail -n 3 trace | cmp shifted -
  dx select --check --workspace . --write '(replace (atom 0) 6 :expect 1)' demo/measure.dx
  expect 7 dx run --workspace . --source-map demo/measure.dx
)

# Exercise the published edit with a fresh cache and verify both sides of the change.
check_portable_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.9.0.md
  local results=$'ok shipment.dx · a full box\nok shipment.dx · one more item\n2 passed, 0 failed, 0 file errors'
  mkdir "$work/portable example"
  cd "$work/portable example"
  export DX_CACHE_DIR="$PWD/cache"
  expect '3 : i32/T' dx eval '(i32// (+ 25 11) 12)'
  legacy_example "$page" dx > shipment.dx
  expect "$results" dx test shipment.dx
  expect 3 dx run shipment.dx
  dx select --check --write '(replace (exact (boxes 25)) (boxes 37))' shipment.dx
  dx check shipment.dx
  dx build shipment.dx -o shipment.wasm
  expect 4 wasmtime shipment.wasm
  expect "$results" dx test shipment.dx
)

# Check a pure conversion and a clock reading through the same imported helper.
check_effect_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.8.0.md
  mkdir -p "$work/effect example/steps" "$work/effect example/demo"
  cd "$work/effect example"
  release_example "$page" lisp 1 > steps/lib.dx
  legacy_example "$page" dx 1 > steps/pipeline.dx
  release_example "$page" lisp 2 > demo/lib.dx
  legacy_example "$page" dx 2 > demo/delay.dx
  dx test steps/pipeline.dx > results
  grep -Fxq 'ok steps/pipeline.dx · the first step runs before the second' results
  dx check --workspace . demo/delay.dx
  expect '(reports
  (report "prepare" (effects))
  (report "nanos" (effects))
  (report "deadline" (effects
    (import/fn "wasi:clocks/monotonic-clock@0.2.0" "now" (path "deadline" "pipeline/chain" "from-now" "clock/read-nanoseconds")))))' \
    dx effects --workspace . demo/delay.dx prepare nanos deadline
  sed 's/\[clock\/read-nanoseconds\]/[]/' demo/delay.dx > demo/denied.dx
  if dx check --workspace . demo/denied.dx > out 2> error; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fq 'cannot verify :effects []: deadline -> pipeline/chain -> from-now -> clock/read-nanoseconds -> wasi:clocks/monotonic-clock@0.2.0.now' error
  check_effect_clock "${1-}"
)

# Check a retained clock import before selecting a runtime and use the grant on supported hosts.
check_effect_clock() (
  local result=${1:-portable}
  cd "$work/effect example"
  if dx run --workspace . demo/delay.dx > "denied.$result" 2> "missing.$result"; then exit 1; fi
  [[ ! -s denied.$result ]] || exit 1
  grep -Fxq 'Monotonic clock access requires --allow-clock' "missing.$result"
  if [[ $OSTYPE != darwin* && $HOSTTYPE != aarch64 && $HOSTTYPE != arm64 && $result != --native ]]; then exit 0; fi
  dx run --workspace . --allow-clock demo/delay.dx > deadlines
  awk 'NR == 1 && $0 == "1000000" { delay = 1 }
       NR == 2 && /^[0-9]+$/ && $0 >= 1000000 { clock = 1 }
       END { exit !(delay && clock && NR == 2) }' deadlines
)

# Run the reader example on a freshly built module and a truncated input.
check_reader_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.7.0.md
  mkdir "$work/reader example"
  cd "$work/reader example"
  legacy_example "$page" dx 1 > counter.dx
  legacy_example "$page" dx 2 > inspect.dx
  dx build --module counter.dx -o counter.wasm
  dx test inspect.dx > results
  grep -Fxq 'ok inspect.dx · a truncated name length stops at the next section' results
  expect increment dx run inspect.dx < counter.wasm
  dx size counter.wasm > sections
  grep -Eq $'^7\texport\t[0-9]+\t[0-9]+\t13\tnull$' sections
  if dx run inspect.dx </dev/null > out 2> error; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fxq 'Cannot read exports' error
)

# Build the component example from its published sources in an empty project.
check_component_example() (
  local page=${BASH_SOURCE[0]%/*}/../releases/v0.6.0.md
  mkdir -p "$work/score example/wit"
  cd "$work/score example"
  release_example "$page" wit > wit/scores.wit
  release_example "$page" lisp > lib.dx
  legacy_example "$page" dx > logic.dx
  dx test logic.dx > results
  grep -Fxq 'ok logic.dx · scores at the cutoff pass' results
  dx deps --wit --target scores --write-adapters logic > generated
  dx deps --wit --target scores --check-adapters logic
  dx build --target scores -o scores.wasm
  local call='passing([60, 80, 79, 96], 80)'
  local -a runner=(wasmtime run -W gc=y,tail-call=y,function-references=y --invoke)
  grep -Fxq "${runner[*]} '$call' scores.wasm" "$page"
  expect '[80, 96]' "${runner[@]}" "$call" scores.wasm
  expect '[]' "${runner[@]}" 'passing([60, 79], 80)' scores.wasm
)

# Re-encode the installed core and compare provider selection with the public component interface.
check_component_target() (
  local source=${BASH_SOURCE[0]%/*}/.. world=dx:viewport/widget@0.1.0 wit=wit
  mkdir -p "$work/component workspace"/app/viewport/wit
  cd "$work/component workspace/app/viewport"
  cp "$source/tests/fixtures/component/viewport/lib.dx" .
  cp "$source/tests/fixtures/component/viewport/wit/"*.wit "$wit/"
  dx deps --workspace ../.. --json --wit --target widget > index.json
  printf '%s\n' '{"package":"dx:viewport@0.1.0","interfaces":["dx:viewport/metrics@0.1.0"],"worlds":["dx:viewport/provider@0.1.0","dx:viewport/widget@0.1.0"]}' | cmp - index.json
  cp "$source/host/viewport-native.json" provider.json
  dx deps --workspace ../.. --wit --target widget --provider provider.json > checked.txt
  grep -Fq '(providers "viewport-wasmtime")' checked.txt
  mkdir -p host/viewport-wasmtime
  cp provider.json host/viewport-wasmtime/provider.json
  dx deps --workspace ../.. --wit --target widget --discover-providers | cmp - checked.txt
  dx deps --workspace ../.. --json --wit --target widget \
    --plan-providers x86_64-unknown-linux-gnu release > plan.json
  grep -Fq '"inventory":"out/widget/x86_64-unknown-linux-gnu/release/viewport-wasmtime/artifacts.json"' plan.json
  printf '%s\n' '{"format":"dx-artifacts-v1","provider":{"target":"widget","triple":"x86_64-unknown-linux-gnu","profile":"release","id":"viewport-wasmtime"},"files":[{"role":"core","path":"runtime.wasm"},{"role":"core","path":"lib/math.wasm"}]}' > candidate.json
  mkdir lib
  printf '\000asm\001\000\000\000' > runtime.wasm
  printf '\000asm\001\000\000\000' > lib/math.wasm
  local check_artifacts=(deps --workspace ../.. --json --wit --target widget
    --check-provider-artifacts x86_64-unknown-linux-gnu release viewport-wasmtime)
  dx "${check_artifacts[@]}" candidate.json | cmp - candidate.json
  printf '%s\n' '{"targets":[{"triple":"x86_64-unknown-linux-gnu","program":"./build-provider.sh","args":["--features","small runtime"]}]}' \
    > host/viewport-wasmtime/build.json
  dx deps --workspace ../.. --json --wit --target widget \
    --plan-provider-build x86_64-unknown-linux-gnu release viewport-wasmtime > builder.json
  grep -Fq '"program":"./build-provider.sh","args":["--features","small runtime"]' builder.json
  test ! -e out
  dx build --workspace ../.. --target widget \
    --publish-provider x86_64-unknown-linux-gnu release viewport-wasmtime candidate.json
  local publication=out/widget/x86_64-unknown-linux-gnu/release/viewport-wasmtime
  dx "${check_artifacts[@]}" "$publication/artifacts.json" > previous-provider.json
  cmp runtime.wasm "$publication"/builds/*/runtime.wasm
  cmp lib/math.wasm "$publication"/builds/*/lib/math.wasm
  (
    cd host/viewport-wasmtime
    (set -C; cat > build-provider.sh <<'SH'
#!/bin/sh
set -eu
test "$#" = 2
test "$1" = --features
test "$2" = 'small runtime'
test "$DX_PROVIDER_ID" = viewport-wasmtime
mkdir "$DX_PROVIDER_STAGE/lib"
cp ../../runtime.wasm "$DX_PROVIDER_STAGE/"
cp ../../lib/math.wasm "$DX_PROVIDER_STAGE/lib/"
cp ../../candidate.json "$DX_PROVIDER_STAGE/artifacts.json"
SH
    )
    chmod +x build-provider.sh
  )
  dx build --workspace ../.. --target widget --build-provider x86_64-unknown-linux-gnu release viewport-wasmtime
  # Compare checked inventories so whitespace alone cannot masquerade as a new build.
  dx "${check_artifacts[@]}" "$publication/artifacts.json" > rebuilt-provider.json
  expect_status 1 cmp -s previous-provider.json rebuilt-provider.json
  local generation
  for generation in "$publication"/builds/*; do
    cmp runtime.wasm "$generation/runtime.wasm"
    cmp lib/math.wasm "$generation/lib/math.wasm"
  done
  cp "$source/tests/fixtures/component/viewport/widget.dx" .
  dx check --workspace ../.. --target widget
  dx build --workspace ../.. --target widget
  dx build --compiler "$1" --workspace ../.. --module --target widget
  dx build --workspace ../.. --target widget --out-dir "built widget"
  cmp widget.core.wasm "built widget"/core-*.wasm
  cmp widget.component.wasm "built widget"/component-*.wasm
  test -s "built widget/artifacts.json"
  wasm-tools component embed --world "$world" "$wit" widget.core.wasm |
    wasm-tools component new --merge-imports-based-on-semver=false - > expected.wasm
  cmp widget.component.wasm expected.wasm
  wasm-tools component wit --no-docs widget.component.wasm > public.wit
  grep -Fq 'import dx:viewport/metrics@0.1.0;' public.wit
  dx deps --workspace ../.. --json --target widget --resolve linux-x86-64 component \
    --feature wasmtime-48 --feature component-model --provider provider.json --grant width > report
  grep -Fq '"module":"dx:viewport/metrics@0.1.0","name":"width"' report
  grep -Fq '"status":"ready","selected":"viewport-wasmtime"' report

  cp "$source/tests/fixtures/component/viewport/build-metrics.sh" .
  cp -R "$source/tests/fixtures/component/viewport/host/compact" host/
  mkdir ../../consumer
  printf '%s\n' '(library "consumer" (depend display (path "../app/viewport")))' > ../../consumer/lib.dx
  dx deps --workspace ../.. --json --wit --provider-dependency display ../../consumer > dependency-providers.json
  grep -Fq '"dependency":{"nickname":"display","library":"viewport","directory":"app/viewport"}' dependency-providers.json
  grep -Fq '"providers":["compact","viewport-wasmtime"]' dependency-providers.json
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    cp widget.dx ../../consumer/
    printf '%s\n' '(library "consumer" (depend display (path "../app/viewport")) (target widget (component "widget.dx") (world "dx:viewport/widget@0.1.0" (path "../app/viewport/wit"))))' >| ../../consumer/lib.dx
    dx deps --workspace ../.. --json --target widget --resolve linux-x86-64 component \
      --provider-dependency display --feature wasmtime-48 --feature component-model \
      --grant width --select-provider display/compact ../../consumer > dependency-resolution.json
    grep -Fq '"status":"ready","selected":"display/compact"' dependency-resolution.json
    dx deps --json --target widget --resolve linux-x86-64 component --discover-providers \
      --feature wasmtime-48 --feature component-model --grant width --select-provider compact > discovered.json
    grep -Fq '"status":"ready","selected":"compact"' discovered.json
  fi
  dx build --target widget --build-provider wasm32-unknown-unknown release compact
  local compact=out/widget/wasm32-unknown-unknown/release/compact
  grep -Fq '"id":"compact"' "$compact/artifacts.json"
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    dx deps --json --target widget --resolve linux-x86-64 component --discover-providers \
      --feature wasmtime-48 --feature component-model --grant width --select-provider compact \
      --artifacts wasm32-unknown-unknown release > ready-provider.json
    grep -Fq "\"inventory\":\"$compact/artifacts.json\"" ready-provider.json
    grep -Fq 'metrics-component.wasm' ready-provider.json
    dx deps --workspace ../.. --json --target widget --resolve linux-x86-64 component \
      --provider-dependency display --provider-target display widget \
      --feature wasmtime-48 --feature component-model --grant width --select-provider display/compact \
      --artifacts wasm32-unknown-unknown release ../../consumer > ready-dependency-provider.json
    grep -Fq '"id":"display/compact","dependency":{"nickname":"display","directory":"app/viewport"}' ready-dependency-provider.json
    grep -Fq "\"inventory\":\"$compact/artifacts.json\"" ready-dependency-provider.json
    grep -Fq 'metrics-component.wasm' ready-dependency-provider.json
    dx build --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
      --feature wasmtime-48 --feature component-model --grant width --select-provider compact -o compact-widget.wasm
    [[ $(dx run --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
      --feature wasmtime-48 --feature component-model --grant width --select-provider compact --invoke 'center(50)') == 175 ]] || false
    [[ $(wasmtime run --invoke 'center(50)' compact-widget.wasm) == 175 ]] || false
    (
      cd ../../consumer
      dx build --workspace .. --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
        --provider-dependency display --provider-target display widget \
        --feature wasmtime-48 --feature component-model --grant width --select-provider display/compact -o widget.wasm
      [[ $(wasmtime run --invoke 'center(50)' widget.wasm) == 175 ]] || false
      [[ $(dx run --workspace .. --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
        --provider-dependency display --provider-target display widget \
        --feature wasmtime-48 --feature component-model --grant width --select-provider display/compact --invoke 'center(50)') == 175 ]] || false
    )
  fi

  # Compile a scalar inside the component and check the same canonical adapter.
  grep -Fq '(i32// (- available size) 2)' widget.dx
  sed 's|(- available size) 2|(- available size) (compile (+ 1 1))|' widget.dx > computed.dx
  mv computed.dx widget.dx
  dx build --workspace ../.. --module --target widget -o computed.wasm
  cmp widget.core.wasm computed.wasm

  # A cached core cannot mask a new compile-time trap.
  ln widget.component.wasm previous.wasm
  mv widget.dx valid.dx
  sed 's|(compile (+ 1 1))|(compile (i32// 1 0))|' valid.dx > widget.dx
  expect_status 1 dx build --workspace ../.. --target widget > trap-out 2> trap-err
  [[ ! -s trap-out && widget.component.wasm -ef previous.wasm ]] || exit 1
  grep -Fq 'compile-time expression trapped' trap-err
  mv valid.dx widget.dx

  # Even a symlink to identical WIT inside the workspace must fail before publication.
  mv "$wit/widget.wit" ../../original.wit
  ln -s ../../../original.wit "$wit/widget.wit"
  expect_status 1 dx build --workspace ../.. --target widget > stdout 2> stderr
  [[ ! -s stdout ]] || exit 1
  grep -Fq 'Expected a regular WIT file:' stderr
  [[ widget.component.wasm -ef previous.wasm ]] || exit 1
  cmp widget.component.wasm expected.wasm
)

# Keep stdin available across compilation and scans of named files.
check_search_inputs() (
  mkdir "$work/search inputs"
  cd "$work/search inputs"
  local path='example λ.txt'
  local -a search=(dx search --compiler "$1")
  printf 'other\r\nStraße\n' > "$path"
  printf 'Straße\0binary' > binary
  printf 'different' > miss
  ln -s "$path" alias
  expect $'example λ.txt:2:Straße\n-:1:STRASSE\nalias:2:Straße' \
    "${search[@]}" -i STRASSE "$path" - binary alias - <<< STRASSE
  expect "$path"$'\n'"$path" "${search[@]}" -l Straße "$path" miss "$path" miss
  expect "$path"$'\n'"$path" "${search[@]}" -l Straße "$path" miss binary miss "$path" miss
  if "${search[@]}" absent miss - < "$path" > out 2> err; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s out && ! -s err ]] || false
  if "${search[@]}" Straße "$path" absent "$path" >| out 2>| err; then exit 1; else [[ $? == 2 ]]; fi
  cmp out - <<< "$path:2:Straße"
  grep -Fq absent err
  expect '{"ok":true,"matches":["example λ.txt"]}' "${search[@]}" -i -l --stdio . -- "$path" <<< STRASSE
  mkdir -p .claude/skills tree
  printf 'find dash' > ./-
  printf 'find child' > tree/a
  printf 'find hidden' > .claude/skills/guide
  ln -s .. tree/loop
  expect $'-:1:find dash\ntree/a:1:find child\n.claude/skills/guide:1:find hidden' "${search[@]}" find
  expect $'tree/a:1:find child\n-:1:find dash\ntree/a:1:find child\n-:1:find pipe\ntree/a:1:find child' \
    "${search[@]}" find tree . - tree <<< 'find pipe'
  if "${search[@]}" -l find tree absent tree >| out 2>| err; then exit 1; else [[ $? == 2 ]]; fi
  cmp out - <<< tree/a
  grep -Fq absent err
)

# Check explicit repair previews with Node blocked.
check_repair_preview() (
  mkdir "$work/repair project"
  cd "$work/repair project"
  local path='sample λ.dx'
  printf '(f "🙂"' > "$path"
  expect '(f "🙂")' dx fix --compiler "$1" "$path"
  expect "$path:1:7: insert ')'" dx fix --compiler "$1" --edits "$path"
  expect '(f "🙂")' dx fix --compiler "$1" - < "$path"
  expect "<stdin>:1:7: insert ')'" dx fix --compiler "$1" --edits - < "$path"
  [[ $(<"$path") == '(f "🙂"' ]] || false
  if printf ']' | dx fix --compiler "$1" --edits - > out 2> issue; then exit 1; else [[ $? == 1 ]]; fi
  [[ ! -s out ]] || false
  cmp issue - <<< "<stdin>:1:1: unexpected ']'"
  chmod 751 "$path"
  ln "$path" other
  if dx fix --compiler "$1" --write "$path" 2>| issue; then exit 1; else [[ $? == 1 ]]; fi
  cmp issue - <<< 'Refusing to replace a link or special file'
  [[ $path -ef other && $(<other) == '(f "🙂"' ]] || false
  rm other
  ln -s "$path" alias
  if dx fix --write alias 2>| issue; then exit 1; else [[ $? == 1 ]]; fi
  [[ -L alias && $(<alias) == '(f "🙂"' ]] || false
  (umask 077; dx fix --compiler "$1" --write "$path")
  [[ -x $path && $(<alias) == '(f "🙂")' ]] || false
  dx fix --write "$path"
  [[ $(<alias) == '(f "🙂")' ]] || false
)

# Check directory discovery and ordered diagnostics with Node blocked.
check_format_trees() (
  mkdir "$work/format project"
  cd "$work/format project"
  mkdir -p src/{.claude,.git,_build,node_modules,sub} empty last
  local unusual=$'src/sub/猫\nname.dx'
  printf '(do\n1)\n' > "$unusual"
  cp "$unusual" src/.hidden.dx
  cp "$unusual" 'file name.dx'
  cp "$unusual" last/end.dx
  printf '~~~dx\n(do\n1)\n~~~\n' > src/.claude/skill.md
  printf ']' > src/error.dx
  printf '\377' > src/invalid.dx
  local skip
  for skip in .git _build node_modules; do cp src/error.dx src/"$skip"/skip.dx; done
  cp src/error.dx src/other.txt
  ln -s other.txt src/link.dx
  ln -s . src/cycle
  cat > expected <<'OUT'
src/.claude/skill.md
src/.hidden.dx
src/error.dx:1:1: unexpected ']'
src/invalid.dx: The encoded data was not valid for encoding utf-8
src/sub/猫
name.dx
file name.dx
last/end.dx
OUT
  if dx fmt --check empty ./src/ 'file name.dx' last > stdout 2> actual; then exit 1; else [[ $? == 1 ]]; fi
  cmp expected actual
  [[ ! -s stdout && $(<"$unusual") == $'(do\n1)' ]] || false
  if dx fmt --compiler "$1" --check src 'file name.dx' last 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  cmp expected actual
  if dx fmt --compiler "$1" --check src/error.dx src/invalid.dx 'file name.dx' 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  grep -E '^src/(error|invalid)\.dx:' expected > errors
  { cat errors; echo 'file name.dx'; } > named
  cmp named actual
  printf '; comment\0tail\n(do\n1)\n' > unusual.data
  if dx fmt --check 'file name.dx' missing.dx unusual.data src/error.dx 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  cat > mixed <<'OUT'
file name.dx
missing.dx: cannot open file (ENOENT)
unusual.data
src/error.dx:1:1: unexpected ']'
OUT
  cmp mixed actual
  if dx fmt --check unusual.data 'file name.dx' unusual.data src/error.dx 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  { echo unusual.data; grep -v '^missing.dx:' mixed; } > repeated
  cmp repeated actual
  # A named link uses private file staging even with the native host.
  cp unusual.data target
  ln -s target alias.data
  if dx fmt alias.data 'file name.dx' src/error.dx 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  cmp target unusual.data
  [[ $(<'file name.dx') == $'(do\n1)' ]] || false
  dx fmt alias.data alias.data
  [[ -L alias.data ]] || false
  printf '; comment\0tail\n(do\n  1)\n' > expected-target
  cmp target expected-target
  dx fmt --compiler "$1" - < 'file name.dx' > formatted
  [[ $(<formatted) == $'(do\n  1)' ]] || false
  dx fmt --compiler "$1" --check - < formatted
  if dx fmt --compiler "$1" --check - < 'file name.dx' 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  [[ $(<actual) == '<stdin>' ]] || false
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    cp 'file name.dx' first.dx
    cp first.dx second.dx
    if dx fmt --compiler "$1" first.dx src/error.dx src/invalid.dx 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
    cmp errors actual
    cmp first.dx 'file name.dx'
    dx fmt --compiler "$1" first.dx second.dx
    cmp formatted first.dx
    cmp formatted second.dx
    cp 'file name.dx' first.dx
    dx fmt --compiler "$1" first.dx
    cmp formatted first.dx
  fi
  if dx fmt last src >| stdout 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  cmp errors actual
  [[ ! -s stdout && $(<last/end.dx) == $'(do\n1)' ]] || false
  rm src/error.dx src/invalid.dx
  ln -s src linked
  if dx fmt --check last linked/ unusual.data 2>| actual; then exit 1; else [[ $? == 1 ]]; fi
  cmp actual - <<< $'last/end.dx\nCannot open formatting path: linked/\nunusual.data'
  if dx fmt last linked/ 2>| actual; then exit 1; fi
  if dx fmt last 'file name.dx' 2>| actual; then exit 1; fi
  [[ $(<last/end.dx) == $'(do\n1)' ]] || false
  chmod +x "$unusual"
  ln "$unusual" original
  dx fmt src empty last
  [[ -x $unusual && $unusual -ef original && $(<original) == $'(do\n  1)' ]] || false
  [[ $(<src/.git/skip.dx) == ']' && $(<src/link.dx) == ']' ]] || false
  cp 'file name.dx' last/end.dx
  dx fmt --compiler "$1" last src
  dx fmt --check src empty last
)

# Exercise tests with no portable runner or guest access to the session protocol.
check_native_tests() (
  local compiler=$1 tools=${1%/*}/../tools file
  for file in {test,test-compiler,test-discovery,test-runtime,check-source,documentation}.mjs; do
    [[ ! -e $tools/$file ]] || false
  done
  [[ ! -e ${1%/*}/test-discovery.wasm ]] || false
  mkdir "$work/test runner"
  cd "$work/test runner"
  export DX_CACHE_DIR=$PWD/cache
  cat > guest.test.dx <<'DX'
(import std/cli)
(test "guest"
  (do
    (cli/print "hello 🙂")
    (cli/eprint "warning")
    (match (cli/env "HOME") ((None) true) (_ false))))
DX
  local output=$'hello 🙂ok guest.test.dx · guest\n1 passed, 0 failed, 0 file errors'
  local reply='{"status":0,"stdout":"hello 🙂ok guest.test.dx · guest\n1 passed, 0 failed, 0 file errors\n","stderr":"warning"}'
  expect "$output" dx test --jobs 02 --filter guest . 2> warning
  [[ $(<warning) == warning ]] || false
  expect "$output" dx test guest.test.dx 2> again
  [[ $(<again) == warning ]] || false
  local details='{"status":0,"stdout":"hello 🙂ok guest.test.dx · guest\n1 passed, 0 failed, 0 file errors\n","stderr":"warning","outcome":"passed","results":[{"label":"guest","line":3,"column":3,"outcome":"pass"}]}'
  printf 'test\nresults\ntest\n' | expect "$reply"$'\n'"$details"$'\n'"$reply" dx test --stdio guest.test.dx 2> session
  [[ ! -s session ]] || false
  expect '<stdin>:1:13 one' dx test --compiler "$compiler" --list --seed -2147483648 - <<< '(test "one" true)'
  expect $'ok <stdin> · one\n1 passed, 0 failed, 0 file errors' dx test --jobs 1 - <<< '(test "one" true)'
  if dx test --cases 0 2> range; then exit 1; else [[ $? == 2 ]]; fi
  [[ $(<range) == '--cases expects an integer in 1..2147483647' ]] || false
  if dx test --stdio --list guest.test.dx 2> usage; then exit 1; else [[ $? == 2 ]]; fi
  [[ $(<usage) == "$(dx test --help)" ]] || false
  if dx test absent.dx 2> absent; then exit 1; else [[ $? == 1 ]]; fi
  grep -Fq 'absent.dx' absent
  printf '%s\n' '(import std/cli)' '(test "exit" (do (cli/exit 7) true))' > exit.dx
  if dx test exit.dx > failed 2> error; then exit 1; else [[ $? == 1 ]]; fi
  grep -Fq 'FAIL exit (exit 7)' error
  [[ $(<failed) == '0 passed, 1 failed, 0 file errors' ]] || false
  printf '%s\n' '(import/fn read "extra" "read" [] bool/T) (test "f" (read))' > foreign.dx
  local denied='{"status":1,"stdout":"","stderr":"foreign.dx: Missing test host function \"extra\" \"read\"\n"}'
  local listed='{"status":0,"stdout":"foreign.dx:1:53 f\n","stderr":""}'
  local missing='{"status":1,"stdout":"","stderr":"foreign.dx: Missing test host function \"extra\" \"read\"\n","outcome":"host-error","results":[]}'
  printf 'test\nlist\nresults\ntest\n' | expect "$denied"$'\n'"$listed"$'\n'"$missing"$'\n'"$denied" dx test --stdio foreign.dx
  printf '%s\n' '~~~dx' '(test "md" true)' '~~~' > guide.md
  printf '%s\n' '(test "saved" true)' > main.dx
  printf '%s\n' '(library "app")' > lib.dx
  expect $'guide.md:2:12 md\nmain.dx:1:15 saved' dx test --workspace . --list guide.md main.dx
  expect $'ok guide.md · md\nok main.dx · saved\n2 passed, 0 failed, 0 file errors' dx test --workspace . guide.md main.dx
)

# The caller supplies the compiler path for its installation layout.
check_uncached_commands() (
  local compiler=$1 command
  local -a flags=()
  [[ -z $(find "${compiler%/*}/../tools" -name '*.mjs' -print -quit) ]] || false
  mkdir "$work/uncached commands"
  cd "$work/uncached commands"
  printf '%s\n' '#!/bin/sh' 'echo unexpected-node >&2' 'exit 91' > node
  chmod +x node
  ln -s "$compiler" selected.wasm
  printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println (compile (+ 40 2))))' > answer.dx
  printf '%s\n' '(fn main [] unit/T 42)' > invalid.dx
  export PATH="$PWD:$PATH" DX_CACHE_DIR="$PWD/answer.dx/cache"
  for command in check build run; do
    if dx "$command" missing.dx >| result 2>| error; then exit 1; else [[ $? == 1 ]]; fi
    [[ ! -s result && $(<error) == 'missing.dx: not found' ]] || false
    if dx "$command" invalid.dx >| result 2>| error; then exit 1; else [[ $? == 1 ]]; fi
    [[ ! -s result && $(<error) == "$PWD/invalid.dx:1:20: function result expects unit/T, got i32/T" ]] || false
  done
  for command in default explicit; do
    if [[ $command == explicit ]]; then flags=(--compiler ./selected.wasm --workspace .); fi
    expect '' dx check "${flags[@]}" answer.dx
    expect 42 dx run "${flags[@]}" answer.dx
    expect '' dx build "${flags[@]}" answer.dx -o answer.wasm
    wasm-tools validate answer.wasm
    expect '' dx build "${flags[@]}" --module answer.dx -o answer.wat --format wat
    wasm-tools validate answer.wat
    expect '' dx build "${flags[@]}" --source-map answer.dx -o mapped.wasm
    [[ -s mapped.wasm.map ]] || false
    expect 42 dx run "${flags[@]}" --source-map answer.dx
  done
)

# Compare the installed terminal protocol without depending on a platform-specific pseudoterminal.
check_prompt_replies() (
  local compiler=$1
  local -a run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y
    --dir "${compiler%/*}/../std::std" "$compiler" --std)
  cd "$(mktemp -d "$work/prompt-XXXXXXXX")"
  printf '%s\n' ':search number of items' ':help std/iter/take' ':import std/text' \
    ':type (text/words' '"one two")' ':take 1 (text/words "one two")' ':imports' ':reset' ':quit' ':imports' |
    "${run[@]}" eval-type -- --terminal > types
  {
    printf 'DXTYPE1\n'
    printf '%s\000' '/number of items' '@std/iter/take' '+(import std/text)' '?' \
      '+(std/iter/T text/Word)' '+(array/T text/Word)' '+(import std/text)' '+No standard imports.' '!'
  } | cmp - types
  printf '%s\n' ':type (i32// 1 0)' ':type ; comment' ':take 17 1' ':quit' ':type false' |
    "${run[@]}" eval-once -- --terminal > values
  {
    printf 'DXVALUE1\n'
    printf 'reply\n%s\000' '+i32/T' '-expected an expression' '-expected an iterator count from 0 to 16' '!'
  } | cmp - values
)

# Run the installed evaluation cases against both the native and portable display hosts.
check_evaluation() {
  check_prompt_replies "$1"
  printf '(path/resolve "a"\n "b")\n(\n:cancel\ntrue\n' |
    expect $'text/T\nbool/T' dx eval --type --import std/path
  printf 'true\n' | expect '{"ok":true,"type":"bool/T"}' dx eval --type --stdio
  printf 'true\n' | expect '{"ok":true,"type":"bool/T"}' dx eval --compiler "$1" --type --stdio
  printf '(+ 20\n22)\n' | expect '42 : i32/T' dx eval --compiler "$1"
  printf 'false\n' | DX_COMPILER="$1" expect '{"ok":true,"type":"bool/T","value":"false"}' dx eval --stdio
  printf '%s\n' '(vector/with-capacity 32 99)' '(vector/single (ref/null text/T))' '(vector/single "🌱")' |
    expect '(vector) : (vector/T i32/T)
(vector null) : (vector/T (Nullable text/T))
(vector "🌱") : (vector/T text/T)' dx eval --import std/vector
  expect '(bitset 5 … 1 more) : bitset/T' dx eval --import std/bitset \
    '(match (bitset/create 4096) ((Some a) (do (bitset/insert a 5) (bitset/insert a 2048) a)) (_ (trap)))'
  expect '(Some null) : (option/T (Nullable i31/T))' dx eval --import std/option \
    '(variant (option/T (Nullable i31/T)) Some (ref/null i31/T))'
  printf '%s\n' '(variant (option/T (Nullable text/T)) None)' \
    '(variant (option/T (Nullable text/T)) Some (ref/null text/T))' \
    '(variant (option/T (Nullable text/T)) Some (ref/nullable "null"))' |
    expect '(None) : (option/T (Nullable text/T))
(Some null) : (option/T (Nullable text/T))
(Some "null") : (option/T (Nullable text/T))' dx eval --import std/option
  expect '(Some -1073741824) : (option/T i31/T)' dx eval --import std/option \
    '(variant (option/T i31/T) Some (i31/from-i32 1073741824))'
  printf '%s\n' '(variant (option/T i31/T) None)' '(variant (option/T i31/T) Some (i31/from-i32 -1073741825))' |
    expect $'(None) : (option/T i31/T)\n(Some 1073741823) : (option/T i31/T)' dx eval --import std/option
  printf '%s\n' '(variant (option/T bool/T) Some false)' '(variant (option/T bool/T) None)' |
    expect '{"ok":true,"type":"(option/T bool/T)","truncated":false,"value":"(Some false)"}
{"ok":true,"type":"(option/T bool/T)","truncated":false,"value":"(None)"}' dx eval --import std/option --stdio
  printf '42\r\n(text/parse-i32 "7")\n(array/literal i32/T 1 2)\n(i32// 1 0)\nfalse' |
    expect '{"ok":true,"type":"i32/T","value":"42"}
{"ok":true,"type":"(std/option/T i32/T)","truncated":false,"value":"(Some 7)"}
{"ok":true,"type":"(array/T i32/T)","truncated":false,"length":2,"value":"[1 2]"}
{"ok":false,"diagnostic":"divide by zero"}
{"ok":true,"type":"bool/T","value":"false"}' dx eval --import std/text --stdio
  printf '; ignored\r\n(+ 20\r 22)\n(\n:cancel\n(text/parse-i32\n "7")\n(array/literal i32/T 1 2)\nfalse' |
    expect $'42 : i32/T\n(Some 7) : (std/option/T i32/T)\n[1 2] : (array/T i32/T)\nfalse : bool/T' dx eval --import std/text
  expect '(Pair "left" "right") : (pair/T text/T text/T)' dx eval --import std/pair '(pair/make "left" "right")'
  expect '(list -9223372036854775808) : (list/T i64/T)' dx eval --import std/list \
    '(list/prepend (i64/literal "-9223372036854775808") (list/empty))'
  expect '(list 0.10000000149011612) : (list/T f32/T)' dx eval --import std/list \
    '(list/prepend (f32/literal "0.1") (list/empty))'
  printf '%s\n' '(list/of-array (array/literal f64/T (f64/literal -0.0) (f64/from-bits 2146435072 0)))' |
    expect '(list -0 Infinity) : (list/T f64/T)' dx eval --import std/list
  expect '(list -1) : (list/T i31/T)' dx eval --import std/list '(list/prepend (i31/from-i32 2147483647) (list/empty))'
  expect '(list null -1073741824) : (list/T (Nullable i31/T))' dx eval --import std/list \
    '(list/of-array (array/literal (Nullable i31/T) (ref/null i31/T) (ref/nullable (i31/from-i32 1073741824))))'
  printf '%s\n' '(list/of-array (array/literal (Nullable text/T) (ref/null text/T) (ref/nullable "null")))' |
    expect '(list null "null") : (list/T (Nullable text/T))' dx eval --import std/list
  expect '(list false true) : (list/T bool/T)' dx eval --import std/list '(list/of-array (array/literal bool/T false true))'
  printf '(list/prepend () (list/empty))\n' | expect '(list ()) : (list/T unit/T)' dx eval --import std/list
  expect '(list -1 0 1) : (list/T i32/T)' dx eval --import std/list '(list/of-array (array/literal i32/T -1 0 1))'
  printf '(list/prepend "π" (list/empty))\n' | expect '(list "π") : (list/T text/T)' dx eval --import std/list
  expect '42 : i32/T' dx eval '(+ 20 22)'
  expect '-1073741824 : i31/T' dx eval '(i31/from-i32 1073741824)'
  expect 'null : (Nullable i31/T)' dx eval '(ref/null i31/T)'
  expect '[[() ()]] : (array/T (immutable-array/T unit/T))' dx eval \
    '(array/literal _ (immutable-array/literal _ () ()))'
  expect '[[null 0]] : (immutable-array/T (array/T (Nullable i31/T)))' dx eval \
    '(immutable-array/literal _ (array/literal _ (ref/null i31/T) (ref/nullable (i31/from-i32 0))))'
  expect '[[true false]] : (immutable-array/T (array/T bool/T))' dx eval \
    '(immutable-array/literal _ (array/literal _ true false))'
  expect '[[-0 NaN]] : (array/T (immutable-array/T f64/T))' dx eval \
    '(array/literal _ (immutable-array/literal _ (f64/literal -0.0) (f64/from-bits -1 -1)))'
  expect '[[null "π"]] : (array/T (immutable-array/T (Nullable text/T)))' dx eval \
    '(array/literal _ (immutable-array/literal _ (ref/null text/T) (ref/nullable "π")))'
  expect '[[] [-1]] : (array/T (immutable-array/T i64/T))' dx eval \
    '(array/literal _ (immutable-array/literal i64/T) (immutable-array/literal _ (i64/literal "-1")))'
  printf '%s\n' '(array/repeat (array/repeat 7 8) 3)' | \
    expect '{"ok":true,"type":"(array/T (array/T i32/T))","truncated":true,"length":3,"value":"[[7 7 7 7 7 7 7 7] [7 7 7 7 7 7 … 2 more] … 1 more]"}' dx eval --stdio
  expect '[-1] : (array/T i31/T)' dx eval '(array/literal _ (i31/from-i32 2147483647))'
  expect '[null 0] : (immutable-array/T (Nullable i31/T))' dx eval '(immutable-array/literal _ (ref/null i31/T) (ref/nullable (i31/from-i32 0)))'
  expect '0.10000000149011612 : f32/T' dx eval '(f32/literal "0.1")'
  expect '-0 : f64/T' dx eval '(f64/literal -0.0)'
  expect '[0.10000000149011612] : (array/T f32/T)' dx eval '(array/literal _ (f32/literal "0.1"))'
  expect '[-0 Infinity] : (immutable-array/T f64/T)' dx eval '(immutable-array/literal _ (f64/literal -0.0) (f64/from-bits 2146435072 0))'
  expect 'false : bool/T' dx eval '(= 20 22)'
  expect '() : unit/T' dx eval '()'
  expect '[() ()] : (array/T unit/T)' dx eval '(array/literal _ () ())'
  expect '[] : (immutable-array/T unit/T)' dx eval '(immutable-array/literal unit/T)'
  expect '[0x01 0x02 0x03 0x04 0x01 0x02 0x03 0x04 0x01 0x02 0x03 0x04 0x01 0x02 0x03 0x04] : v128/T' dx eval '(i32x4/splat 67305985)'
  expect '[-2147483648 2147483647] : (array/T i32/T)' dx eval '(array/literal _ -2147483648 2147483647)'
  expect '[null "" "null"] : (array/T (Nullable text/T))' dx eval '(array/literal _ (ref/null text/T) (ref/nullable "") (ref/nullable "null"))'
  expect '["🙂" null] : (immutable-array/T (Nullable text/T))' dx eval '(immutable-array/literal _ (ref/nullable "🙂") (ref/null text/T))'
  expect '["π" "🌱"] : (array/T text/T)' dx eval '(array/literal _ "π" "🌱")'
  expect '["" "a\nb"] : (immutable-array/T text/T)' dx eval '(immutable-array/literal _ "" "a\nb")'
  expect '[true false] : (array/T bool/T)' dx eval '(array/literal _ true false)'
  expect '[9223372036854775807] : (immutable-array/T i64/T)' dx eval '(immutable-array/literal _ (i64/literal "9223372036854775807"))'
  expect '[] : (immutable-array/T i32/T)' dx eval '(immutable-array/literal i32/T)'
  expect '[0x00 0x0a 0xff] : byte-array/T' dx eval '(byte-array/literal 0 10 255)'
  expect '[0xffff] : immutable-u16-array/T' dx eval '(immutable-u16-array/literal 65535)'
  expect 'null : (Nullable text/T)' dx eval '(ref/null text/T)'
  expect '"" : (Nullable text/T)' dx eval '(ref/nullable "")'
  expect '"null" : (Nullable text/T)' dx eval '(ref/nullable "null")'
  expect '"main.dx" : text/T' dx eval --import std/path '(path/resolve "lib" "../main.dx")'
  expect '(Some "../b") : (std/option/T text/T)' dx eval --import std/path '(path/maybe-relative "a" "b")'
  expect '(None) : (option/T text/T)' dx eval --import std/option '(variant (option/T text/T) None)'
  expect '(Some -2147483648) : (std/option/T i32/T)' dx eval --import std/text '(text/parse-i32 "-2147483648")'
  expect '(Some false) : (std/option/T bool/T)' dx eval --import std/array '(array/maybe-get (array/literal bool/T false) 0)'
  expect '(Err "missing") : (result/T i32/T text/T)' dx eval --import std/result --import std/option \
    '(result/of-option (variant (option/T i32/T) None) "missing")'
  expect '(Some ()) : (option/T unit/T)' dx eval --import std/option '(variant (option/T unit/T) Some ())'
  expect '(Some false) : (option/T bool/T)' dx eval --import std/option '(variant (option/T bool/T) Some false)'
  expect '(None) : (option/T i32/T)' dx eval --import std/option '(variant (option/T i32/T) None)'
  expect '(Ok "🌱") : (std/result/T text/T i32/T)' dx eval --import std/utf8 '(utf8/decode (byte-array/literal 240 159 140 177))'
  expect '(Err 1) : (std/result/T text/T i32/T)' dx eval --import std/utf8 '(utf8/decode (byte-array/literal 65 226 130))'
  expect '(Err -1) : (result/T text/T i32/T)' dx eval --import std/result '(variant (result/T text/T i32/T) Err -1)'
  expect '7 : i32/T' dx eval --import std/path --import std/text '(text/code-unit-length (path/resolve "lib" "../main.dx"))'
  expect '9223372036854775807 : i64/T' dx eval '(i64/literal "9223372036854775807")'
  expect '"π🌱" : text/T' dx eval --timeout 200 '"π🌱"'
  printf '%s\n' '(do (while true ()) "wait")' '"π🌱"' '(if true (trap) "error")' '"ok"' |
    expect '{"ok":false,"diagnostic":"execution timed out after 200 ms"}
{"ok":true,"type":"text/T","value":"\"π🌱\""}
{"ok":false,"diagnostic":"unreachable"}
{"ok":true,"type":"text/T","value":"\"ok\""}' dx eval --timeout 200 --stdio
}

check_release_loop() {
  # Load coprocess syntax only for native checks because Apple ships Bash 3.2.
  source "${BASH_SOURCE[0]%/*}/release-session.sh"
  check_uncached_commands "$1"
  check_session_layout "$1" check
  check_session_layout "$1" build
  check_resident_companion "$1"
  check_native_tests "$1"
  check_search_inputs "$1"
  check_repair_preview "$1"
  check_format_trees "$1"
  check_git_fetch "$1"
  check_component_target "$1"
  check_fetch_plan "$1"
  check_fetch_blobs "$1"
  check_fetch_lock "$1"
  check_listing_slots
  check_suite_slots
  check_listing_imports
  check_tcp_script
  check_tcp_modes "$1"
  check_directory_script
  check_process_script "${1%/*}/process-host"
  check_timed_script
  check_mapped_process
  check_library_process
  check_process_environment
  check_directory_environment
  check_combined_grants
  check_selected_compiler "$1"
  (
    mkdir "$work/recovery"
    cd "$work/recovery"
    export DX_CACHE_DIR=$PWD/cache
    printf '%s\n' '(module (func (export "--wat") (result i32) i32.const 42))' > recovered.wat
    dx recover recovered.wat --wat > recovered.dx
    grep -Fq '(export "--wat"' recovered.dx
    wasm-tools parse recovered.wat | dx recover --compiler "$1" - --wat | cmp recovered.dx -
    if dx recover --wat - > partial.dx 2> assembly-error <<< '(module bogus)'; then exit 1
    else [[ $? == 1 && ! -s partial.dx && -s assembly-error ]]
    fi
  )
  check_nested_settings
  check_page_cache
  check_shared_fences
  check_module_examples "$1"
  check_lint_example "${BASH_SOURCE[0]%/*}/../releases/v0.5.0.md"
  cp "${BASH_SOURCE[0]%/*}/../releases/v0.4.0.md" release.md
  expect 'release.md:20:16 answer' dx test --list release.md
  expect $'ok release.md · answer\n1 passed, 0 failed, 0 file errors' dx test --filter answer release.md
  cat > guide.MD <<'MD'
````markdown
```dx
(test "quoted" false)
```
````

~~~dx
(test "check" missing)
~~~
MD
  if dx test guide.MD > guide.out 2> guide.err; then exit 1; fi
  [[ ! -s guide.out && $(<guide.err) == "guide.MD:8:15: unbound name 'missing'" ]] || false
  cat > examples.md <<'MD'
~~~dx
(import answer)
(fn n [] i32/T (answer/value))
(test "猫" (= (compile (n)) 42))
~~~
~~~dx
(import answer)
(fn n [] i32/T 2)
(test "猫" (= (n) 2))
(test "extra" true)
~~~
MD
  expect $'examples.md:4:11 猫\nexamples.md:9:11 猫' dx test --list --filter 猫 examples.md
  expect 'examples.md:10:15 extra' dx test --filter extra --list examples.md
  expect $'./release.md:20:16 answer\nexamples.md:4:11 猫\nexamples.md:9:11 猫\nexamples.md:10:15 extra' \
    dx test --list --jobs 2 release.md examples.md ./release.md
  expect 'release.md:20:16 answer' dx test --list --filter answer examples.md release.md
  if dx test --list guide.MD release.md > pages.out 2> pages.err; then exit 1; fi
  [[ $(<pages.err) == "guide.MD:8:15: unbound name 'missing'" && $(<pages.out) == 'release.md:20:16 answer' ]] || false
  cat guide.MD examples.md > mixed.md
  if dx test --list mixed.md > mixed.out 2> mixed.err; then exit 1; fi
  [[ $(<mixed.err) == "mixed.md:8:15: unbound name 'missing'" ]] || false
  [[ $(<mixed.out) == $'mixed.md:13:11 猫\nmixed.md:18:11 猫\nmixed.md:19:15 extra' ]] || false
  if dx test --list --filter absent examples.md > empty.out 2> empty.err; then exit 1; fi
  [[ ! -s empty.out && $(<empty.err) == 'No tests match "absent"' ]] || false
  local matches=$'ok examples.md · 猫\nok examples.md · 猫\n2 passed, 0 failed, 0 file errors'
  (
    export DX_CACHE_DIR="$work/fence-cache"
    expect "$matches" dx test --jobs 2 --filter 猫 examples.md
    local modules=("$DX_CACHE_DIR"/dx-test-v1/*.wasm)
    [[ ${#modules[@]} == 2 ]] || false
    ln "${modules[0]}" first
    ln "${modules[1]}" second
    expect "$matches" dx test --jobs 2 --filter 猫 release.md examples.md
    [[ first -ef ${modules[0]} && second -ef ${modules[1]} ]] || false
    sed 's/(n) 2)/(n) 3)/' examples.md > changed
    mv changed examples.md
    if dx test --jobs 1 --filter 猫 examples.md > changed.out 2> changed.err; then exit 1; fi
    grep -Fq 'examples.md:9:11: FAIL 猫' changed.err
    [[ $(<changed.out) == $'ok examples.md · 猫\n1 passed, 1 failed, 0 file errors' ]] || false
    if [[ first -ef ${modules[0]} ]]; then [[ ! second -ef ${modules[1]} ]]
    else [[ second -ef ${modules[1]} ]]
    fi
    sed 's/(n) 3)/(n) 2)/' examples.md > restored
    mv restored examples.md
  )
  expect $'ok examples.md · extra\n1 passed, 0 failed, 0 file errors' dx test --jobs 1 --filter extra examples.md
  DX_CACHE_DIR="$PWD/examples.md" expect "$matches" dx test --filter 猫 examples.md
  if dx test --filter absent examples.md > absent.out 2> absent.err; then exit 1; fi
  [[ ! -s absent.out && $(<absent.err) == 'No tests match "absent"' ]] || false
  cat mixed.md guide.MD > errors.md
  if dx test errors.md > errors.out 2> errors.err; then exit 1; fi
  [[ $(<errors.out) == $'ok errors.md · 猫\nok errors.md · 猫\nok errors.md · extra\n3 passed, 0 failed, 1 file error' ]] || false
  [[ $(<errors.err) == $'errors.md:8:15: unbound name \'missing\'\nerrors.md:28:15: unbound name \'missing\'' ]] || false
  if dx test --jobs 2 errors.md release.md guide.MD ./release.md > combined.out 2> combined.err; then exit 1; fi
  [[ $(<combined.out) == $'ok errors.md · 猫\nok errors.md · 猫\nok errors.md · extra\nok ./release.md · answer\n4 passed, 0 failed, 2 file errors' ]] || false
  [[ $(<combined.err) == "$(cat errors.err guide.err)" ]] || false
  expect 'two words' ./greet 'two words'
  check_pipeline native
  (
    local unread=${BASH_SOURCE[0]%/*}/../support/unread.dx
    cd "$work/native"
    cp left/item.dx 'first λ.dx'
    cp left/item.dx last.dx
    dx lint --sexp 'first λ.dx' last.dx > both
    expect $'first λ.dx: x\nlast.dx: x' dx run --read-dir . "$unread" 'first λ.dx' last.dx < both
    if dx run --read-dir . "$unread" last.dx 'first λ.dx' < both > reordered 2> reordered-error; then exit 1; fi
    [[ ! -s reordered && $(<reordered-error) == 'unexpected lint path at record 1' ]] || false
    echo >> last.dx
    if dx run --read-dir . "$unread" 'first λ.dx' last.dx < both > stale 2> stale-error; then exit 1; fi
    [[ ! -s stale && $(<stale-error) == 'last.dx: source revision mismatch' ]] || false
    # A link before a parent step must not select the library beside its target.
    mkdir -p direct other/direct other/link
    ln -s other/link linked
    echo '(library "example")' > direct/lib.dx
    cp direct/lib.dx other/direct/lib.dx
    printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println "direct"))' > direct/main.dx
    sed 's/"direct"/"other"/' direct/main.dx > other/direct/main.dx
    expect direct dx run --workspace . direct/main.dx
    expect direct dx run --workspace . linked/../direct/main.dx
    expect other dx run --workspace . other/direct/main.dx
  )
  mkdir "$work/native/target"
  cp main.dx answer.dx answer.test.dx "$work/native/target/"
  (
    cd "$work/native/target"
    # Check the retained imports before and after a clock call becomes reachable.
    (
      export DX_CACHE_DIR="$PWD/host-cache"
      local imports='(import std/clock) (import/fn unused "host" "unused" [] bool/T)'
      printf '%s\n' "$imports" '(fn main [] unit/T ())' > dormant.dx
      printf '%s\n' '(fn main [] unit/T ())' > empty-command.dx
      dx build dormant.dx -o dormant.wasm
      dx build empty-command.dx -o empty-command.wasm
      cmp dormant.wasm empty-command.wasm
      dx run dormant.dx
      # The same script can change host requirements through a backdated import.
      printf '%s\n' '(import std/cli) (import tick)' '(fn main [] unit/T (do (tick/read) (cli/println "ran")))' > measured.dx
      printf '%s\n' '(import std/clock) (export/fn read [] unit/T ())' > tick.dx
      cp -p tick.dx idle
      expect ran dx run measured.dx
      printf '%s\n' '(import std/clock) (export/fn read [] unit/T (do (clock/now) ()))' >| tick.dx
      touch -r idle tick.dx
      local key record plain
      key=$(printf '%s' "$PWD/measured.dx" | sha256sum)
      record=$DX_CACHE_DIR/dx-clock-v1/${key%% *}
      plain=$DX_CACHE_DIR/dx-run-v1/${key%% *}
      denied_clock() {
        if dx run "$@" measured.dx >| clock-out 2>| clock-error; then exit 1; else [[ $? == 1 ]]; fi
        [[ ! -s clock-out && $(<clock-error) == 'Monotonic clock access requires --allow-clock' ]] || false
      }
      denied_clock
      [[ -s $record.wasm && -s $record.inputs ]] || false
      CC=false WASMTIME_C_API="$PWD/missing" expect ran dx run --allow-clock measured.dx
      denied_clock
      # Relabelling a clock proof as a plain command cannot make it executable.
      cp "$record.inputs" "$plain.inputs"
      cp "$record.wasm" "$plain.wasm"
      denied_clock
      truncate -s -1 "$record.wasm"
      denied_clock
      expect ran dx run --allow-clock measured.dx
      cp -p idle tick.dx
      expect ran dx run measured.dx
      # Use a plain mapped record before a backdated import first requires a clock.
      expect ran dx run --source-map measured.dx
      printf '%s\n' '(import std/clock)' '(export/fn read [] unit/T (do (clock/now) (trap)))' >| tick.dx
      touch -r idle tick.dx
      denied_clock --source-map
      record=$DX_CACHE_DIR/dx-clock-trace-v1/${key%% *}
      plain=$DX_CACHE_DIR/dx-trace-v1/${key%% *}
      [[ -s $record.frames && -s $record.inputs ]] || false
      cp "$record.frames" "$plain.frames"
      cp "$record.inputs" "$plain.inputs"
      denied_clock --source-map
      if CC=false WASMTIME_C_API="$PWD/missing" dx run --source-map --allow-clock measured.dx 2> tick-error; then
        exit 1
      else [[ $? == 1 ]]
      fi
      grep -aFq '  0: tick.dx:2:43' tick-error
      grep -aFq '  1: measured.dx:2:24' tick-error
      denied_clock --source-map
      cp -p idle tick.dx
      expect ran dx run --source-map measured.dx
      printf '%s\n' "$imports" '(fn main [] unit/T (do (clock/now) ()))' > live.dx
      export DX_CACHE_DIR="$PWD/live-cache"
      dx build live.dx -o live.wasm
      dx build live.dx --format wat -o live.wat
      grep -Fq '(import "wasi:clocks/monotonic-clock@0.2.0" "now"' live.wat
      if compgen -G "$DX_CACHE_DIR/dx-run-v1/*.inputs" >/dev/null; then exit 1; fi
    )
    # Host options must remain ordinary guest arguments and every run receives fresh grants.
    (
      export DX_SAMPLE=visible
      printf open > sample.txt
      cat > clock-script.dx <<'DX'
(import std/cli)
(import std/clock)
(import std/text)
(fn main [] unit/T
  (do
    (clock/now)
    (cli/println (match (cli/args) ((:array a b) (text/format a "|" b)) (_ "missing")))
    (cli/println (match (cli/env "DX_SAMPLE") ((Some value) value) (_ "hidden")))
    (cli/println (match (cli/read-file-text "sample.txt") ((Ok value) value) (_ "closed")))
    (cli/eprint (match (cli/read-stdin-text) ((Ok value) value) (_ "failed")))
    (cli/exit 37)))
DX
      clock_io() {
        local input=$1 expected=$2
        shift 2
        if printf '%s' "$input" | dx run --allow-clock "$@" >| clock-out 2>| clock-err; then
          exit 1
        else [[ $? == 37 ]]
        fi
        cmp clock-out - <<< "$expected"
        printf '%s' "$input" | cmp clock-err -
      }
      CC=false WASMTIME_C_API="$PWD/missing" clock_io 'input 🙂' $'--sources|foo bar\nhidden\nclosed' clock-script.dx --sources 'foo bar'
      CC=false WASMTIME_C_API="$PWD/missing" clock_io 'mapped 🙂' $'--stream|literal\nhidden\nclosed' --source-map clock-script.dx --stream literal
      clock_io next $'--format|--literal\nvisible\nopen' --env DX_SAMPLE --read-dir . clock-script.dx --format --literal
      CC=false WASMTIME_C_API="$PWD/missing" clock_io last $'--check|λ\nhidden\nclosed' clock-script.dx --check λ
    )
    # A library must recheck its dependency and lockfile before mapping the next command.
    (
      mkdir -p 'mapped library/provider' 'mapped library/out'
      cd 'mapped library'
      export DX_CACHE_DIR="$PWD/cache"
      printf '%s\n' '(library "mapped" (depend dep (path "provider")))' > lib.dx
      printf '%s\n' '(library "provider" (expose api))' > provider/lib.dx
      printf '%s\n' '(export/fn fail [(n i32/T)] unit/T (do n "🌱" (trap)))' > provider/api.dx
      printf '%s\n' '(import dep/api)' '(fn main [] unit/T (do (api/fail (compile (+ 20 22))) ()))' > main.dx
      local line
      for line in 1 2; do
        expect '' dx build --source-map main.dx -o out/app.wasm
        if wasmtime out/app.wasm 2>| frames; then exit 1; fi
        [[ $(<frames) =~ 0:[[:space:]]+(0x[0-9a-f]+)[[:space:]]+- ]] || false
        expect "../provider/api.dx:$line:47" dx locate "${BASH_REMATCH[1]}" < out/app.wasm.map
        if dx run --source-map main.dx 2>| trace; then exit 1; else [[ $? == 134 ]]; fi
        [[ $(<trace) == *"provider/api.dx:$line:47"$'\n  1: main.dx:2:24' ]] || false
        if [[ $line == 1 ]]; then
          cp -p provider/api.dx previous
          { printf '\n'; cat previous; } >| provider/api.dx
          touch -r previous provider/api.dx
        fi
      done
      [[ ! -e $DX_CACHE_DIR/dx-trace-v1 ]] || false
      if dx build --source-map main.dx -o dx.lock 2> rejected; then exit 1; else [[ $? == 2 ]]; fi
      [[ ! -e dx.lock && ! -e dx.lock.map ]] || false
      cp out/app.wasm saved
      cp out/app.wasm.map saved.map
      printf '%s\n' stale > dx.lock
      if dx build --source-map main.dx -o out/app.wasm 2> diagnostic; then exit 1; else [[ $? == 1 ]]; fi
      grep -Fq 'dx.lock: remove stale dx.lock' diagnostic
      cmp saved out/app.wasm
      cmp saved.map out/app.wasm.map
      # Use a sibling dependency and report locations from the caller's directory.
      mkdir consumer
      printf '%s\n' '(library "consumer" (depend dep (path "../provider")))' > consumer/lib.dx
      cp main.dx consumer/main.dx
      cd out
      local args=(--workspace .. --source-map ../consumer/main.dx)
      expect '' dx build "${args[@]}" -o sibling.wasm
      grep -Fq '"../consumer/main.dx"' sibling.wasm.map
      grep -Fq '"../provider/api.dx"' sibling.wasm.map
      if dx run "${args[@]}" 2> trace; then exit 1; else [[ $? == 134 ]]; fi
      [[ $(<trace) == *$'  0: ../provider/api.dx:2:47\n  1: ../consumer/main.dx:2:24' ]] || false
      cp -p ../previous ../provider/api.dx
      if dx run "${args[@]}" 2>| trace; then exit 1; else [[ $? == 134 ]]; fi
      [[ $(<trace) == *$'  0: ../provider/api.dx:1:47\n  1: ../consumer/main.dx:2:24' ]] || false
      if dx build --workspace . --source-map ../consumer/main.dx -o outside.wasm 2> outside; then
        exit 1
      else [[ $? == 1 ]]
      fi
      cmp outside - <<< 'Expected an entry inside the granted workspace'
      [[ ! -e outside.wasm && ! -e outside.wasm.map ]] || false
      printf '%s\n' '(fn main [] unit/T ())' > loose.dx
      expect '' dx build --workspace .. --source-map loose.dx -o loose.wasm
      grep -Fq '"loose.dx"' loose.wasm.map
    )
    # Resolve the trap after a supplementary character using the generated sidecar.
    (
      mkdir -p mapped/out
      cd mapped
      local entry='猫 #.dx' module='out/🌱 #.wasm'
      printf '%s\n' '(export/fn fail [(n i32/T)] unit/T (do n "🌱" (trap)))' > fail.dx
      printf '%s\n' '(import fail)' '(fn main [] unit/T (do (fail/fail (compile (+ 20 22))) ()))' > "$entry"
      expect '' dx build --source-map "$entry" -o "$module"
      grep -aFq '%F0%9F%8C%B1%20%23.wasm.map' "$module"
      grep -Fq '"file":"🌱 #.wasm"' "$module.map"
      grep -Fq '"../%E7%8C%AB%20%23.dx"' "$module.map"
      if wasmtime "$module" 2> frames; then exit 1; fi
      [[ $(<frames) =~ 0:[[:space:]]+(0x[0-9a-f]+)[[:space:]]+- ]] || false
      expect '../fail.dx:1:47' dx locate "${BASH_REMATCH[1]}" < "$module.map"
      # Count only mapped compiles so a cache hit can still run the guest and resolve its trap.
      (
        export DX_CACHE_DIR="$PWD/cache"
        mkdir "$DX_CACHE_DIR" monitor
        cat > monitor/wasmtime <<'SH'
#!/bin/bash
case " $* " in *" mapped-build "*) printf x >> "${0%/*}/compiles" ;; esac
SH
        printf 'exec %q "$@"\n' "$(type -P wasmtime)" >> monitor/wasmtime
        chmod +x monitor/wasmtime
        export PATH="$PWD/monitor:$PATH"
        local key base
        key=$(printf '%s' "$PWD/$entry" | sha256sum)
        base=$DX_CACHE_DIR/dx-trace-v1/${key%% *}
        check_mapped_trap() {
          if dx run --source-map "$entry" >| trap-out 2>| trap-error; then exit 1; else [[ $? == 134 ]]; fi
          [[ ! -s trap-out && $(<trap-error) == *$'dX source locations\n  0: fail.dx:'"$1"$':47\n  1: %E7%8C%AB%20%23.dx:2:24' ]] || false
          [[ $(<monitor/compiles) == "$2" ]] || false
        }
        check_mapped_trap 1 x
        [[ -s $base.frames && -s $base.inputs && ! -e $DX_CACHE_DIR/dx-run-v1/${key%% *}.inputs ]] || false
        check_mapped_trap 1 x
        # Reuse a run for a different module URL and source root.
        expect '' dx build --source-map "$entry" -o 'new #.wasm'
        [[ $(<monitor/compiles) == x ]] || false
        grep -aFq 'new%20%23.wasm.map' 'new #.wasm'
        grep -Fq '"file":"new #.wasm"' 'new #.wasm.map'
        grep -Fq '"fail.dx"' 'new #.wasm.map'
        # Truncate only the marker tail, leaving a complete runnable module.
        truncate -s -1 "$base.frames"
        check_mapped_trap 1 xx
        cp -p fail.dx before
        { printf '\n'; cat before; } >| fail.dx
        touch -r before fail.dx
        # A build must refresh both the sidecar and the next run after a backdated edit.
        expect '' dx build --source-map "$entry" -o "$module"
        [[ $(<monitor/compiles) == xxx ]] || false
        if wasmtime "$module" 2>| frames; then exit 1; fi
        [[ $(<frames) =~ 0:[[:space:]]+(0x[0-9a-f]+)[[:space:]]+- ]] || false
        expect '../fail.dx:2:47' dx locate "${BASH_REMATCH[1]}" < "$module.map"
        check_mapped_trap 2 xxx
        if dx run "$entry" 2> plain-error; then exit 1; else [[ $? == 134 ]]; fi
        [[ $(<plain-error) != *'dX source locations'* ]] || false
        check_mapped_trap 2 xxx
        printf '%064d\n' 0 >| "$base.inputs"
        check_mapped_trap 2 xxxx
        DX_CACHE_DIR="$PWD/before" check_mapped_trap 2 xxxxx
        # A failed proof rename must leave the private trap data usable.
        rm "$base.inputs"
        mkdir "$base.inputs"
        check_mapped_trap 2 xxxxxx
        rmdir "$base.inputs"
        # Simulate a separate cache mount or mv without rename-only support.
        local mover
        mover=$(type -P mv)
        printf '#!/bin/bash\n[[ $1 != --no-copy ]] || exit 1\nexec %q "$@"\n' "$mover" > monitor/mv
        chmod +x monitor/mv
        check_mapped_trap 2 xxxxxxx
        check_mapped_trap 2 xxxxxxx
        if compgen -G "$DX_CACHE_DIR/dx-trace-v1/.trace.*" >/dev/null; then exit 1; fi
        # A new manifest takes precedence over an otherwise valid loose command.
        printf '%s\n' '(library)' > lib.dx
        if dx run --source-map "$entry" 2> manifest-error; then exit 1; else [[ $? == 1 ]]; fi
        grep -Fq 'lib.dx' manifest-error
        rm lib.dx
      )
      # Guest output and an explicit exit must survive the trace reader byte for byte.
      cat > exit.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-stdin-text)
    ((Ok data) (do (cli/print data) (cli/eprint data) (cli/exit 37)))
    (_ (trap))))
DX
      printf 'hello 🌱\0world\n' > input
      if dx run --source-map exit.dx < input > stream-out 2> stream-error; then exit 1; else [[ $? == 37 ]]; fi
      cmp input stream-out
      cmp input stream-error
      cp "$module" previous
      cp "$module.map" previous.map
      printf '%s\n' '(fn main [] unit/T missing)' > broken.dx
      if dx build --source-map broken.dx -o "$module" 2> diagnostic; then exit 1; else [[ $? == 1 ]]; fi
      grep -Fq "unbound name 'missing'" diagnostic
      cmp previous "$module"
      cmp previous.map "$module.map"
      # Reject the staged module after a successful compile and before either rename.
      mkdir reject
      printf '%s\n' '#!/bin/bash' 'exit 1' > reject/wasm-tools
      chmod +x reject/wasm-tools
      printf '%s\n' '(fn main [] unit/T ())' > valid.dx
      if PATH="$PWD/reject:$PATH" dx build --source-map valid.dx -o "$module" 2> rejected; then
        exit 1
      else [[ $? == 1 ]]
      fi
      cmp rejected - <<< 'Invalid mapped build response'
      cmp previous "$module"
      cmp previous.map "$module.map"
    )
    printf '%s\n' '(library "example" (target app (command "main.dx")))' > lib.dx
    local listing='{"status":0,"stdout":"answer.test.dx:3:16 answer\n","stderr":""}'
    local result='{"status":0,"stdout":"ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors\n","stderr":""}'
    if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
      check_evaluation "$1"
    fi
    # Drive both sessions from dX while the child inherits the Node blocker.
    local launcher
    launcher=$(command -v dx)
    cp "${BASH_SOURCE[0]%/*}/../verify/stdio.dx" "$work/native/stdio.dx"
    local driver=(dx run --allow-run "$launcher" --env PATH --env HOME --env DX_CACHE_DIR "$work/native/stdio.dx" "$launcher")
    check_session_driver
    check_resident_replies "${driver[@]}"
    expect "$listing"$'\n'"$result"$'\n'"$result" "${driver[@]}" test answer.test.dx list test test
    expect $'{"ok":true}\n{"ok":true,"type":"(-> bool/T)"}\n{"ok":true}' \
      "${driver[@]}" check main.dx check 'check-source "(fn f [] bool/T true)" type 1 5' check
    mkdir consumer provider
    printf '%s\n' '(library "provider" (expose api))' > provider/lib.dx
    printf '%s\n' '(export/fn value [] i32/T 42)' > provider/api.dx
    printf '%s\n' '(import dep/api)' '(export/fn f [] i32/T (api/value))' > consumer/use.dx
    printf '%s\n' '(library "consumer" (depend dep (path "../provider")))' > consumer/lib.dx
    printf '%s\n' check 'check-source "(import dep/api)\n(fn g [] i32/T (api/value))" type 2 5' |
      expect $'{"ok":true}\n{"ok":true,"type":"(-> i32/T)"}' dx check --workspace . --stdio consumer/use.dx
    printf 'build\nbuild\n' | expect $'{"ok":true}\n{"ok":true}' dx build --workspace . --module --stdio consumer/use.dx -o sibling.wasm
    expect 42 wasmtime --invoke f sibling.wasm 2>/dev/null
    (
      export DX_CACHE_DIR="$PWD/build cache"
      expect '' dx build --workspace . --module consumer/use.dx -o single.wasm
      cmp sibling.wasm single.wasm
      chmod 750 single.wasm
      expect '' dx build --workspace . --module consumer/use.dx -o single.wasm
      [[ $(stat -c %a single.wasm) == 750 ]] || false
      local records=("$DX_CACHE_DIR"/dx-library-build-v1/*)
      [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
      ln "${records[0]}" saved
      dx build --workspace . --module consumer/use.dx -o - | cmp sibling.wasm -
      [[ saved -ef ${records[0]} ]] || false
      printf 'damaged' >> saved
      dx build --workspace . --module consumer/use.dx -o - | cmp sibling.wasm -
      [[ ! saved -ef ${records[0]} ]] || false
      printf '%s\n' '(export/fn value [] i32/T 43)' >| provider/api.dx
      touch -d @1 provider/api.dx
      expect '' dx build --workspace . --module consumer/use.dx -o changed.wasm
      expect 43 wasmtime --invoke f changed.wasm 2>/dev/null
      printf '%s\n' '(export/fn value [] i32/T 42)' >| provider/api.dx
    )
    (
      export DX_CACHE_DIR="$PWD/run cache" DX_SAMPLE=visible
      cat >consumer/command.dx <<'DX'
(import dep/api)
(import std/cli)
(import/fn unused "host" "absent" [] unit/T)
(fn main [] unit/T
  (do
    (cli/println (compile (api/value)))
    (cli/println (match (cli/args) ((:array first) first) (_ "missing")))
    (cli/println (match (cli/env "DX_SAMPLE") ((Some value) value) (_ "hidden")))
    (cli/println (match (cli/read-stdin-text) ((Ok value) value) (_ "failed")))))
DX
      printf 'input' | expect $'42\n--literal λ\nhidden\ninput' dx run --workspace . consumer/command.dx '--literal λ'
      local commands=("$DX_CACHE_DIR"/dx-library-build-v1/*)
      [[ ${#commands[@]} == 1 && -s ${commands[0]} ]] || false
      ln "${commands[0]}" command-record
      expect '' dx build --workspace . consumer/command.dx -o command.wasm
      printf 'next' | expect $'42\nsecond\nvisible\nnext' dx run --workspace . --env DX_SAMPLE consumer/command.dx second
      [[ command-record -ef ${commands[0]} ]] || false
      printf '%s\n' '(export/fn value [] i32/T 44)' >| provider/api.dx
      touch -d @1 provider/api.dx
      expect $'44\nmissing\nhidden' dx run --workspace . consumer/command.dx </dev/null
      printf '%s\n' '(export/fn value [] i32/T 42)' >| provider/api.dx
      printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/exit 17))' > consumer/status.dx
      if dx run --workspace . consumer/status.dx; then exit 1; else [[ $? == 17 ]]; fi
    )
    (
      export DX_CACHE_DIR="$PWD/library clock" CC=false WASMTIME_C_API="$PWD/missing"
      printf '%s\n' '(import dep/api)' '(import std/cli)' '(fn main [] unit/T (cli/println (api/value)))' > consumer/timed.dx
      expect 42 dx run --workspace . consumer/timed.dx
      cp -p provider/api.dx prior
      printf '%s\n' '(import std/clock) (export/fn value [] i32/T (do (clock/now) 46))' >| provider/api.dx
      touch -r prior provider/api.dx
      expect '' dx build --workspace . consumer/timed.dx -o timed.wasm
      local records=("$DX_CACHE_DIR"/dx-library-build-v1/*)
      [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
      ln "${records[0]}" clock-record
      for round in 1 2; do
        if dx run --workspace . consumer/timed.dx >| output 2>| error; then exit 1; else [[ $? == 1 ]]; fi
        [[ ! -s output && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || false
        expect 46 dx run --workspace . --allow-clock consumer/timed.dx
        [[ clock-record -ef ${records[0]} ]] || false
      done
      cp -p prior provider/api.dx
      expect 42 dx run --workspace . consumer/timed.dx
      printf '%s\n' '(import std/clock) (fn main [] unit/T (do (clock/now) ()))' > provider/clock.dx
      expect '' dx run --allow-clock provider/clock.dx
    )
    printf '%s\n' '(import dep/api)' '(test "answer" (= 42 (api/value)))' > consumer/value.test.dx
    expect 'consumer/value.test.dx:2:16 answer' dx test --workspace . --list consumer/value.test.dx
    printf '%s\n' '(test "next" (trap))' > consumer/next.test.dx
    expect $'consumer/next.test.dx:1:14 next\nconsumer/value.test.dx:2:16 answer' \
      dx test --workspace . --list consumer/next.test.dx consumer/value.test.dx
    printf '%s\n' '(import dep/api)' '(test "next" (= 42 (compile (api/value))))' >| consumer/next.test.dx
    expect $'ok consumer/next.test.dx · next\nok consumer/value.test.dx · answer\n2 passed, 0 failed, 0 file errors' \
      dx test --workspace . consumer/next.test.dx consumer/value.test.dx
    rm consumer/next.test.dx
    local passed=$'ok consumer/value.test.dx · answer\n1 passed, 0 failed, 0 file errors'
    expect "$passed" dx test --workspace . consumer/value.test.dx
    expect "$passed" dx test --workspace . consumer/value.test.dx
    expect "$passed" dx test --workspace . --filter answer consumer/value.test.dx
    printf '%s\n' '(import dep/api)' '(test "answer" (= 42 (compile (api/value))))' |
      expect "$passed" dx test --workspace . --stdin-file consumer/value.test.dx
    printf 'list\ntest\n' | expect "${listing/answer.test.dx:3/consumer\/value.test.dx:2}"$'\n'"${result/answer.test.dx/consumer\/value.test.dx}" \
      dx test --workspace . --stdio consumer/value.test.dx
    printf '%s\n' '(import api)' '(test "computed" (= 42 (compile (api/value))))' > provider/computed.test.dx
    local computed=$'ok provider/computed.test.dx · computed\n1 passed, 0 failed, 0 file errors'
    expect "$computed" dx test provider
    expect "$computed" dx test provider
    mkdir loose
    printf '%s\n' '(export/fn value [] bool/T true)' > loose/helper.dx
    printf '%s\n' '(export/fn value [] i32/T 42)' > helper.dx
    printf '%s\n' '(import helper)' '(export/fn f [] bool/T (helper/value))' > loose/main.dx
    printf 'check\n' | expect '{"ok":true}' dx check --workspace . --stdio loose/main.dx
    printf 'build\n' | expect '{"ok":true}' dx build --workspace . --module --stdio loose/main.dx -o loose.wasm
    expect 1 wasmtime --invoke f loose.wasm 2>/dev/null
    printf '%s\n' 'check-source "(import provider/api)"' | dx check --workspace . --stdio loose/main.dx |
      grep -q '"ok":false'
    expect '' dx check main.dx
    expect '' dx check --workspace . consumer/use.dx
    expect '' dx check --workspace . consumer/use.dx
    (
      local paths=() i
      for ((i=0; i<70; i++)); do paths+=(consumer/use.dx); done
      dx fmt --check "${paths[@]}"
      printf '(a\nx)\n' > first-edit.dx
      printf '(b\ny)\n' > final-edit.dx
      printf ']\n' > broken-edit.dx
      local edits=(first-edit.dx "${paths[@]}" "${paths[@]}" first-edit.dx final-edit.dx)
      if dx fmt "${edits[@]}" broken-edit.dx 2> format-error; then exit 1; else [[ $? == 1 ]]; fi
      cmp format-error - <<< "broken-edit.dx:1:1: unexpected ']'"
      cmp first-edit.dx - <<< $'(a\nx)'
      cmp final-edit.dx - <<< $'(b\ny)'
      (
        mkdir intercept
        export ENGINE=$(type -P wasmtime)
        cat > intercept/wasmtime <<'SH'
#!/bin/bash
case " $* " in
  *" stage first-edit.dx "*)
    case $FAULT in
      edit) printf '(a\nX)\n' > first-edit.dx ;;
      truncate) printf 'formatted 5\n' >&2; printf 'oops'; exit 0 ;;
    esac ;;
  *" stage-frames "*)
    case $FAULT in
      edit) printf '(b\nY)\n' > final-edit.dx ;;
      replace) cp final-edit.dx newer.dx && mv newer.dx final-edit.dx ;;
      truncate) printf 'formatted 5\n' >&2; printf 'oops'; exit 0 ;;
    esac ;;
esac
exec "$ENGINE" "$@"
SH
        chmod +x intercept/wasmtime
        export PATH="$PWD/intercept:$PATH"
        local fault
        for fault in truncate edit; do
          if FAULT=$fault dx fmt first-edit.dx 2> "single-$fault"; then exit 1; else [[ $? == 1 ]]; fi
        done
        cmp single-truncate - <<< 'Invalid formatter response'
        cmp single-edit - <<< 'File changed during edit'
        cmp first-edit.dx - <<< $'(a\nX)'
        printf '(a\nx)\n' >| first-edit.dx
        for fault in truncate replace edit; do
          if FAULT=$fault dx fmt "${edits[@]}" 2> "$fault-error"; then exit 1; else [[ $? == 1 ]]; fi
          cmp first-edit.dx - <<< $'(a\nx)'
        done
        cmp truncate-error - <<< 'Invalid formatter response'
        cmp replace-error - <<< 'File changed during edit'
        cmp edit-error replace-error
        cmp final-edit.dx - <<< $'(b\nY)'
      )
      dx fmt "${edits[@]}"
      cmp first-edit.dx - <<< $'(a\n  x)'
      cmp final-edit.dx - <<< $'(b\n  Y)'
      local value='(export/fn value [] i32/T 42)'
      expect $'provider/api.dx\n./provider/api.dx' dx search -i -l 'FN VALUE' provider/api.dx "${paths[@]}" ./provider/api.dx
      expect "$value"$'\n'"$value" dx select --forms '(form export/fn value)' provider/api.dx "${paths[@]}" provider/api.dx
      if dx search absent "${paths[@]}" > misses; then exit 1; else [[ $? == 1 && ! -s misses ]]; fi
      if dx select '(form fn absent)' "${paths[@]}" > misses-select; then exit 1; else [[ $? == 1 && ! -s misses-select ]]; fi
      printf '\377' > invalid-source.dx
      if dx select --forms '(form export/fn value)' provider/api.dx "${paths[@]}" invalid-source.dx > matches 2> diagnostic; then
        exit 1
      else [[ $? == 2 ]]
      fi
      cmp matches - <<< "$value"
      cmp diagnostic - <<< 'The encoded data was not valid for encoding utf-8'
      # The middle file must run alone and later groups must preserve the first match.
      printf ';%*s\n(fn huge [] i32/T 0)\n' 8388608 '' > huge.dx
      printf '%s\n' '(fn other [] bool/T true)' > other.dx
      local grouped=(provider/api.dx other.dx huge.dx other.dx ./provider/api.dx other.dx)
      expect $'provider/api.dx\nhuge.dx\n./provider/api.dx' dx search -l '[] i32/T ' "${grouped[@]}"
      expect "$value"$'\n(fn huge [] i32/T 0)\n'"$value" dx select --forms '(any (form export/fn value) (form fn huge))' "${grouped[@]}"
      if dx search -l absent "${grouped[@]}" > none; then exit 1; else [[ $? == 1 && ! -s none ]]; fi
      if dx select --forms '(form fn)' invalid-source.dx "${grouped[@]}" > later 2> first-error; then
        exit 1
      else [[ $? == 2 && ! -s later ]]
      fi
      cmp diagnostic first-error
      if dx select --forms '(form export/fn value)' "${grouped[@]}" invalid-source.dx > prior-results 2> last-error; then
        exit 1
      else [[ $? == 2 ]]
      fi
      cmp prior-results - <<< "$value"$'\n'"$value"
      cmp diagnostic last-error
      expect huge.dx dx search -l 'fn huge' "${grouped[@]}"
      printf '; comment\0text\n(do\n1)\n' > bad-format.dx
      if dx fmt --check bad-format.dx "${paths[@]}" bad-format.dx 2> issues; then exit 1; fi
      cmp issues - <<< $'bad-format.dx\nbad-format.dx'
    )
    expect '' dx check --target app
    expect 42 dx run --target app
    dx build --target app -o target.wasm
    expect 42 wasmtime target.wasm
    (
      mkdir resolver
      export REAL_WASMTIME
      REAL_WASMTIME=$(type -P wasmtime)
      cat > resolver/wasmtime <<'SH'
#!/bin/bash
case " $* " in
  *'/target-entry.wasm '*) echo entry >> plans ;;
  *'/dependency-report.wasm '*) echo report >> reports ;;
  *' target -- --check-command '*) echo combined >> checks ;;
  *' --check-library '*) echo verify >> checks ;;
  *' target -- --manifest-root '*) echo compiler >> plans ;;
esac
exec "$REAL_WASMTIME" "$@"
SH
      chmod +x resolver/wasmtime
      export PATH="$PWD/resolver:$PATH"
      cp -p lib.dx first-manifest
      printf '%s\n' '(import std/cli) (fn main [] unit/T (cli/println 43))' > next.dx
      expect 42 dx run --target app
      sed 's/main.dx/next.dx/' first-manifest >| lib.dx
      touch -r first-manifest lib.dx
      expect 43 dx run --target app
      expect '' dx build --target app -o next.wasm
      expect 43 wasmtime next.wasm
      cmp plans - <<< $'entry\nentry\nentry'
      sed 's/target app/target alt/' first-manifest >| lib.dx
      touch -r first-manifest lib.dx
      if dx run --target app > rejected-out 2> rejected-error; then exit 1; else [[ $? == 1 ]]; fi
      if dx run --compiler "$1" --target app 2> explicit-error; then exit 1; else [[ $? == 1 ]]; fi
      [[ ! -s rejected-out ]] || false
      grep -Fq "unknown target 'app'" rejected-error
      cmp rejected-error explicit-error
      cmp plans - <<< $'entry\nentry\nentry\nentry\ncompiler'
      cp -p first-manifest lib.dx
      (
        export DX_CACHE_DIR="$PWD/check target"
        expect '' dx check --target app
        local records=("$DX_CACHE_DIR"/dx-library-check-v1/*)
        [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
        ln "${records[0]}" target-check
        expect '' dx check main.dx
        expect '' dx check --target app
        [[ target-check -ef ${records[0]} ]] || false
        cmp checks - <<< $'combined\nverify\nverify'
        cp -p answer.dx initial-answer
        printf '%s\n' '(export/fn value [] i32/T unknown)' >| answer.dx
        touch -r initial-answer answer.dx
        if dx check --target app 2> invalid-helper; then exit 1; else [[ $? == 1 ]]; fi
        if dx check main.dx 2> direct-error; then exit 1; else [[ $? == 1 ]]; fi
        cmp invalid-helper direct-error
        grep -Fq "unbound name 'unknown'" invalid-helper
        cp -p initial-answer answer.dx
        printf damaged >> target-check
        expect '' dx check --target app
        [[ ! target-check -ef ${records[0]} ]] || false
        sed 's/main.dx/next.dx/' first-manifest >| lib.dx
        touch -r first-manifest lib.dx
        expect '' dx check next.dx
        ln -s next.dx link.dx
        sed 's/main.dx/link.dx/' first-manifest >| lib.dx
        touch -r first-manifest lib.dx
        if dx check --target app 2> invalid-link; then exit 1; else [[ $? == 1 ]]; fi
        grep -Fq 'expected a regular command entry' invalid-link
        sed 's/main.dx/next.dx/' first-manifest >| lib.dx
        touch -r first-manifest lib.dx
        expect '' dx check --target app
        sed 's/target app/target alt/' first-manifest >| lib.dx
        touch -r first-manifest lib.dx
        if dx check --target app 2> invalid-name; then exit 1; else [[ $? == 1 ]]; fi
        grep -Fq "unknown target 'app'" invalid-name
        cp -p first-manifest lib.dx
        rm link.dx
        (
          cd consumer
          cp -p lib.dx initial-manifest
          printf '%s\n' '(library "consumer" (depend dep (path "../provider")) (target app (command "command.dx")))' >| lib.dx
          expect '' dx check --workspace .. --target app
          if dx check --target app 2> denied; then exit 1; else [[ $? == 1 ]]; fi
          cmp denied - <<< '../provider/lib.dx: outside the granted directory'
          expect '' dx check --workspace .. --target app
          cp -p initial-manifest lib.dx
        )
      )
      local selected=$1
      compare_report() {
        local expected=$1 status=0
        shift
        dx deps "$@" >| actual-report 2>| actual-error || status=$?
        [[ $status == "$expected" ]] || false
        status=0
        dx deps --compiler "$selected" "$@" >| full-report 2>| full-error || status=$?
        [[ $status == "$expected" ]] || false
        cmp actual-report full-report
        cmp actual-error full-error
      }
      compare_report 0 provider
      compare_report 0 --workspace . consumer
      compare_report 0 --workspace . --json consumer
      cp -p provider/lib.dx original-provider
      sed 's/"provider"/"provider2"/' original-provider >| provider/lib.dx
      touch -r original-provider provider/lib.dx
      compare_report 0 --workspace . --json consumer
      grep -Fq '"provider2"' actual-report
      printf '%s\n' '(library' >| provider/lib.dx
      compare_report 1 --workspace . consumer
      cp -p original-provider provider/lib.dx
      printf '%s\n' stale > consumer/dx.lock
      compare_report 1 --workspace . --json consumer
      grep -Fq 'stale dx.lock' actual-error
      rm consumer/dx.lock
      compare_report 0 --workspace . consumer
      [[ $(wc -l < reports) == 7 ]] || false
    )
    (
      export DX_CACHE_DIR="$PWD/target clock" CC=false WASMTIME_C_API="$PWD/missing"
      cp -p lib.dx original-manifest
      printf '%s\n' '(import std/clock) (import std/cli)' \
        '(fn main [] unit/T (do (clock/now) (cli/println "timed")))' > timed.dx
      printf '%s\n' '(library "example" (target app (command "timed.dx")))' >| lib.dx
      expect '' dx build --target app -o timed-target.wasm
      local records=("$DX_CACHE_DIR"/dx-library-build-v1/*)
      [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
      ln "${records[0]}" target-record
      expect timed dx run --allow-clock --target app
      if dx run --target app >| output 2>| error; then exit 1; else [[ $? == 1 ]]; fi
      [[ ! -s output && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || false
      expect timed dx run --allow-clock timed.dx
      [[ target-record -ef ${records[0]} ]] || false
      expect '' dx build --source-map --target app -o mapped-target.wasm
      [[ -s mapped-target.wasm.map ]] || false
      expect timed dx run --source-map --allow-clock --target app
      printf '%s\n' '(import std/clock)' '(fn main [] unit/T (do (clock/now) (trap)))' >| timed.dx
      if dx run --source-map --allow-clock --target app 2>| error; then exit 1; else [[ $? == 1 ]]; fi
      tr -d '\000' < error | cmp error -
      grep -Fq '  0: timed.dx:2:36' error
      printf '%s\n' '(import/fn tick "host" "tick" [] unit/T)' '(fn main [] unit/T (tick))' >| timed.dx
      mkdir fallback
      printf '%s\n' '#!/bin/sh' 'echo "$1" >&2' 'exit 45' > fallback/node
      chmod +x fallback/node
      if PATH="$PWD/fallback:$PATH" dx run --target app 2>| error; then exit 1; else [[ $? == 1 ]]; fi
      [[ $(<error) == "Cannot compile source: "* ]] || false
      cp -p original-manifest lib.dx
      expect 42 dx run --target app
    )
    printf 'build\nbuild\n' | expect $'{"ok":true}\n{"ok":true}' dx build --stdio main.dx -o resident.wasm
    expect '' dx build main.dx -o single.wasm
    cmp resident.wasm single.wasm
    expect 42 dx run main.dx
    cmp target.wasm resident.wasm
    printf 'build\n' | expect '{"ok":true}' dx build --module --stdio answer.dx -o library.wasm
    expect 42 wasmtime --invoke value library.wasm 2>/dev/null
    printf '%s\n' '(import answer) (import std/cli)' \
      '(fn main [] unit/T (cli/println (compile (answer/value))))' >| main.dx
    expect 42 dx run --target app
  )
  expect 42 dx run main.dx
  dx check main.dx
  dx check - <<< '(fn value [] i32/T 42)'
  # The installed library keeps its standard namespace even for an unsaved replacement.
  local standard=${1%/lib/dx.wasm}/std
  expect $'{"ok":true}\n{"ok":true}\n{"ok":true}' dx check --stdio "$standard/result.dx" <<'DX'
check
check-source "(enum (T A E) (Ok A) (Err E)) (fn echo [(x (T i32/T bool/T))] (T i32/T bool/T) (variant T Ok (try/result x)))"
check
DX
  expect $'{"ok":true}\n{"ok":true}\n{"ok":true}' dx check --stdio "$standard/option.dx" <<'DX'
check
check-source "(enum (T A) (None) (Some A)) (fn echo [(x (T i32/T))] (T i32/T) (variant T Some (try/option x)))"
check
DX
  expect '{"ok":true,"source":"(fn f [] i32/T 42)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [] i32/T true)" patch (replace (atom true) 42)
DX
  printf 'check\r\ntype 5 34\rcheck' | expect $'{"ok":true}\n{"ok":true,"type":"(-> i32/T)"}\n{"ok":true}' dx check --stdio main.dx
  dx build main.dx -o checked.wasm
  cmp main.wasm checked.wasm
  dx build --module - > literal.wasm <<< '(export/fn value [] i32/T 42)'
  # Exercise saved sources with both a cold and a populated proof cache.
  printf '%s\n' '(export/fn value [] i32/T (compile (+ 40 2)))' > number.dx
  printf '%s\n' '(import std/cli)' '(import number)' \
    '(fn main [] unit/T (cli/println (number/value)))' > saved.dx
  for pass in cold warm; do
    expect 42 dx run saved.dx
    dx build --module number.dx -o "$pass.wasm"
    cmp literal.wasm "$pass.wasm"
  done
  printf '%s\n' '(export/fn value [] i32/T (compile (+ 40 3)))' >| number.dx
  dx build saved.dx -o saved.wasm
  expect 43 wasmtime saved.wasm
  expect 43 dx run --read-dir . saved.dx
  expect 43 dx run --source-map --read-dir . saved.dx
  printf '%s\n' '(export/fn value [] i32/T (compile (i32/div 1 0)))' >| number.dx
  if dx build saved.dx -o saved.wasm 2> saved.err; then exit 1; fi
  grep -Fxq "$PWD/number.dx:1:28: compile-time expression trapped" saved.err
  expect 43 wasmtime saved.wasm
  printf '%s\n' '(import std/cli)' \
    '(fn main [] unit/T (cli/println (compile (match (cli/env "HOME") ((Some _) true) (_ false)))))' > denied.dx
  if dx run --env HOME denied.dx 2> denied.err; then exit 1; fi
  grep -Fq 'compile cannot depend on a host import' denied.err
  # A failed evaluation must leave stdout empty and the next source independent.
  if dx build --module - >failed.wasm 2>failed.err <<< '(export/fn value [] i32/T (compile (i32/div 1 0)))'; then
    echo 'Expected compile-time evaluation to trap' >&2
    exit 1
  fi
  [[ ! -s failed.wasm ]] || false
  grep -Fxq '<stdin>:1:28: compile-time expression trapped' failed.err
  dx build --workspace . --module - >nested.wasm <<< '(import answer) (export/fn value [] i32/T (compile (+ (answer/value) (compile 0))))'
  cmp literal.wasm nested.wasm
  dx build - >calculated.wasm <<< '(import std/cli) (fn main [] unit/T (cli/println (compile (+ 40 2))))'
  expect 42 wasmtime calculated.wasm
  printf '%s\n' '(fn f [] i32/T true)' >broken.dx
  if dx build --workspace . --module - >broken.wasm 2>broken.err <<< '(import broken) (export/fn value [] i32/T (compile (broken/f)))'; then
    echo 'Expected an error in the imported file' >&2
    exit 1
  fi
  [[ ! -s broken.wasm ]] || false
  grep -Fxq "$PWD/broken.dx:1:16: function result expects i32/T, got bool/T" broken.err
  if dx check --workspace . - 2> imported.err <<< '(import broken)'; then exit 1; fi
  cmp broken.err imported.err
  if printf '\377' | dx build --module - >invalid.wasm 2>invalid.err; then
    echo 'Expected the compiler to reject invalid UTF-8' >&2
    exit 1
  fi
  [[ ! -s invalid.wasm ]] || false
  grep -Fxq '<stdin>: invalid UTF-8 at byte 0' invalid.err
  expect '(fn f [] i32/T 42)' dx fmt - <<< '(fn f [] i32/T 42)'
  dx fmt --check answer.dx
  dx help std/array >array-help
  grep -Fqx '(import std/array)' array-help
  expect main.dx dx search -l 'answer/value' main.dx
  expect 'answer.dx:2:1: (export/fn value [] i32/T (+ 40 2))' dx select '(form export/fn value)' answer.dx
  expect $'; Computes the example result.\n(export/fn value [] i32/T (+ 40 3))' dx select --check --source '(replace (atom 2) 3)' answer.dx
  printf 'test\n' | expect '{"status":0,"stdout":"ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors\n","stderr":""}' dx test --stdio answer.test.dx
  expect "answer.test.dx:3:16 answer" dx test --list
  expect "answer.test.dx:3:16 answer" dx test --list --filter answer
  expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test --filter answer
  expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test
  printf 'build\r\nbuild\rbuild' | expect $'{"ok":true}\n{"ok":true}\n{"ok":true}' dx build --stdio main.dx -o resident.wasm
  cmp main.wasm resident.wasm
  printf 'build\n' | expect '{"ok":true}' dx build --module --stdio answer.dx -o resident.wasm
  cmp answer.wasm resident.wasm
  printf '%s\n' '(import answer)' '(test "constant" (= (compile (answer/value)) 42))' > constant.test.dx
  expect $'ok constant.test.dx · constant\n1 passed, 0 failed, 0 file errors' dx test constant.test.dx
  local pair=$'ok answer.test.dx · answer\nok constant.test.dx · constant\n2 passed, 0 failed, 0 file errors'
  expect "$pair" dx test answer.test.dx constant.test.dx
  expect "$pair" dx test answer.test.dx constant.test.dx
  expect $'ok <stdin> · piped\n1 passed, 0 failed, 0 file errors' dx test - <<< '(test "piped" true)'
  expect $'ok answer.test.dx · draft\n1 passed, 0 failed, 0 file errors' dx test --stdin-file answer.test.dx \
    <<< '(import answer) (test "draft" (= (compile (answer/value)) 42))'
  expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test answer.test.dx
}
