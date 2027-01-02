#!/usr/bin/env bash
# Exercises the installed-command lint examples directly against a checkout.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-lint.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH"
cd "$repo"
# Compare the documented source list before using it on the live snapshot.
flow_source_list() {
  sed -n '/^  set -- std\/array.dx /,/^  done$/p' "$1"
}
flow_source_list "$repo/support/README.md" > "$work/documented"
[[ -s $work/documented ]] || false
flow_source_list "$repo/tests/commands/lint.sh" | cmp - "$work/documented"
./dx test tools/compiler-frame.test.dx support/vendor/analysis/*.test.dx support/vendor/documentation/tag.test.dx \
  support/editor-protocol.test.dx support/flow-{lint,source}.test.dx
source "$repo/tests/release-loop.sh"
mkdir "$work/rules"
check_lint_example "$repo/releases/v0.5.0.md"
check_lint_rules "$work/rules"

if [[ -c /dev/full ]]; then
  printf '(fn count [] i32/T (let unused 3 4))\n' > "$work/report.dx"
  status=0
  ./dx lint "$work/report.dx" >/dev/full 2> "$work/report.err" || status=$?
  [[ $status == 1 ]] || false
  printf 'stdout error 51\n' | cmp - "$work/report.err"
fi

# Keep one compiler instance alive while a host swaps files between selection replies.
if [[ ${1-} == --native ]]; then
  (
    sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
    "${CC:-cc}" -O2 -pthread -Wall -Wextra -Werror "-I$sdk/include" tests/fixtures/lint-revision.c \
      "-L$sdk/lib" -lwasmtime "-Wl,-rpath,$sdk/lib" -o "$work/replay"
    mkdir "$work/reload"
    cd "$work/reload"
    mkdir revisions
    printf '%s\n' '(import shared)' > entry.dx
    printf '%s\n' '(fn item [] i32/T 0)' > old.dx
    printf '%s\n' '(fn item [] i32/T 1)' > new.dx
    printf '%s\n' '(import old)' > shared.dx
    printf '%s\n' '(import new)' > revisions/1
    touch -r shared.dx revisions/1
    cp -p shared.dx revisions/2
    printf '\377\n' > revisions/3
    cp -p revisions/1 revisions/4
    ln -s missing.dx revisions/5
    ln -s old.dx revisions/6
    # Put the changed import past the first saved page.
    { printf ';%090000d\n' 0; cat revisions/1; } > revisions/7
    { printf ';%090000d\n' 0; cat shared.dx; } > revisions/8
    touch -r revisions/7 revisions/8
    printf '%s\0%s\0\0' "$PWD/new.dx" new.dx > changed
    "$work/replay" "$repo/std" "$DX_COMPILER" --std-preopen --entry entry.dx --library --find-library bindings -- \
      --explain-inputs "$PWD" "$repo" start entry.dx edited entry.dx restored entry.dx invalid entry.dx saved \
      entry.dx missing entry.dx linked entry.dx large entry.dx late < changed > selected 2> reasons
    printf '%s' '-+-+++-+-' | cmp - selected
    printf '%s\n' 'edited: input new.dx' 'invalid: could not resolve inputs' 'saved: input new.dx' \
      'missing: could not resolve inputs' 'large: input new.dx' | cmp - reasons
  )
fi

# Check reordered clock fields and host timeouts without starting a host operation.
expect_status 3 dx lint --rule unit --explain --deny-warnings tests/fixtures/lint-time.dx > "$work/time"
grep -Fq 'Result in min reaches parameter 4 expecting s.' "$work/time"
grep -Fq 'Result in s reaches parameter 3 expecting min.' "$work/time"
[[ $(grep -c 'Result in ns reaches parameter .* expecting ms\.' "$work/time") == 7 ]] || false
[[ $(grep -c '^  std/tcp.dx:.*@param-unit timeout-ms ms$' "$work/time") == 3 ]] || false
[[ $(grep -c '^  std/process.dx:.*@param-unit .*ms ms$' "$work/time") == 3 ]] || false
grep -Fxq 'unit checked 21, unknown inputs 0, exhausted inputs 0, indirect calls 0' "$work/time"

# Follow a captured alias while leaving a same-named lambda parameter unknown.
expect_status 3 dx lint --rule unit --explain --deny-warnings tests/fixtures/lint-parameter.dx > "$work/parameter"
grep -Fq 'lint-parameter.dx:6:18 warning [unit-mismatch] Parameter limit in ms reaches parameter 1 expecting ns.' "$work/parameter"
grep -Fq 'lint-parameter.dx:4:3 Unit of limit declared here. @param-unit limit ms' "$work/parameter"
grep -Fq 'lint-parameter.dx:7:14 Read here.' "$work/parameter"
grep -Fq 'lint-parameter.dx:10:37 Read here.' "$work/parameter"
grep -Fq 'lint-parameter.dx:11:61 note [unit-incomplete]' "$work/parameter"
grep -Fq 'Parameter unit declared here. @param-unit n ns' "$work/parameter"
grep -Fxq 'unit checked 2, unknown inputs 1, exhausted inputs 0, indirect calls 0' "$work/parameter"
dx lint --rule unit tests/fixtures/lint-parameter.dx | grep -F 'Parameter limit in ms via 222..227 via 333..338 reaches slot 0'
sed 's/limit ms/limit ns/' tests/fixtures/lint-parameter.dx |
  dx lint --rule unit --deny-warnings --stdin-file tests/fixtures/lint-parameter.dx > "$work/corrected"
grep -Fxq 'unit checked 2, unknown inputs 1, exhausted inputs 0, indirect calls 0' "$work/corrected"
sed 's/limit ms/missing ms/' tests/fixtures/lint-parameter.dx |
  dx lint --rule encoding --deny-warnings --stdin-file tests/fixtures/lint-parameter.dx > "$work/encoder"
grep -Fxq 'encoding checked 0, unknown inputs 0, exhausted inputs 0, indirect calls 0' "$work/encoder"

# The same encoder can flow through a pipeline, a match arm or a conditional binding.
expect_status 3 dx lint --rule encoding --explain --deny-warnings tests/fixtures/lint-url.dx > "$work/url"
[[ $(grep -c 'warning \[' "$work/url") == 3 ]] || false
grep -Fq 'lint-url.dx:28:7 warning [double-encoding]' "$work/url"
grep -Fq 'lint-url.dx:28:7 Extracted the Ok payload here.' "$work/url"
grep -Fq 'lint-url.dx:32:10 warning [double-encoding]' "$work/url"
grep -Fq 'lint-url.dx:33:6 Matched the Ok payload here.' "$work/url"
grep -Fq 'lint-url.dx:33:38 Read here.' "$work/url"
grep -Fq 'lint-url.dx:37:16 warning [double-encoding]' "$work/url"
grep -Fq 'lint-url.dx:38:13 Matched the Ok payload here.' "$work/url"
grep -Fq 'lint-url.dx:39:29 Read here.' "$work/url"
grep -Fxq 'encoding checked 5, unknown inputs 17, exhausted inputs 0, indirect calls 0' "$work/url"
dx lint --rule encoding tests/fixtures/lint-url.dx | grep -F ' via Ok pattern at ' > "$work/brief"
(( $(wc -l < "$work/brief") == 2 )) || exit 1

# Rechecking the edited file alone cannot detect a read rebound to the outer cost.
(
  cd "$work"
  echo '(fn price [] i32/T (let cost 1 (do cost (let cost 2 (if (return 3) cost 4)))))' > shadow.dx
  echo '(fn make [] i32/T (compile (let amount 3 (+ amount 1))))' >> shadow.dx
  echo '(test "exit" (let cost 1 (if (return true) (= cost 1) false)))' >> shadow.dx
  dx lint --rule all --deny-warnings shadow.dx
  echo '(fn other [] i32/T (let spare 5 0))' >> shadow.dx
  sed 's/spare/_/' shadow.dx > shadow-expected
  dx lint --preview-fix shadow.dx | cmp - shadow-expected
  dx lint --workspace . --preview-fix --stdin-file shadow.dx < shadow.dx | cmp - shadow-expected
)

# Let an enclosing manifest supply the import root for every view of the same draft.
(
  cd "$work"
  mkdir -p nested/src/ui
  echo '(library "nested" (source "src"))' > nested/lib.dx
  echo '(export/fn count [] i32/T 42)' > nested/src/value.dx
  echo '(import value) (fn f [] i32/T (let spare (value/count) 7))' > nested/src/ui/view.dx
  sed 's/spare/_/' nested/src/ui/view.dx > revised
  expect_status 3 dx lint --deny-warnings nested > warnings 2> errors
  [[ ! -s errors ]] || false
  grep -Fq "nested/src/ui/view.dx:" warnings
  grep -Fq "No read of 'spare'" warnings
  dx lint --workspace . --preview-fix --stdin-file nested/src/ui/new.dx < nested/src/ui/view.dx | cmp - revised
  [[ ! -e nested/src/ui/new.dx ]] || false
  dx lint --workspace . --rule all --sexp nested/src/ui/view.dx > saved
  dx lint --workspace . --rule all --sexp --stdin-file nested/src/ui/view.dx < nested/src/ui/view.dx | cmp - saved
  grep -Fq '"nested/src/value.dx"' saved
  expect_status 1 dx lint --workspace nested/src --preview-fix nested/src/ui/view.dx > denied 2> no-library
  [[ ! -s denied ]] || false
  grep -Fq 'value.dx: not found' no-library

  # The project and toolchain can each supply a file called std/cli.dx.
  mkdir -p local/std
  echo '(library "local")' > local/lib.dx
  echo '(import std/cli) (fn run [] unit/T (let extra 1 (cli/println "hello")))' > local/std/cli.dx
  dx lint --workspace local --rule all --sexp local/std/cli.dx > both
  grep -Fq '"./std/cli.dx"' both
  grep -Fq '"std/cli.dx"' both
  dx lint --workspace local --rule all --sexp --stdin-file local/std/cli.dx < local/std/cli.dx | cmp - both
)

# The source stays a module when a loose caller establishes its import root.
(
  cd "$work"
  mkdir -p loose/app/shared
  cd loose
  echo '(import bridge)' > app/main.dx
  echo '(import shared/price)' > app/bridge.dx
  echo '(export/fn cost [] i32/T 3)' > app/shared/cost.dx
  echo '(import shared/cost) (export/fn price [] i32/T (let spare (cost/cost) 7))' > app/shared/price.dx
  sed 's/spare/_/' app/shared/price.dx > revised
  expect_status 3 dx lint --deny-warnings app > warnings 2> errors
  [[ ! -s errors ]] || false
  grep -Fq "No read of 'spare'" warnings
  dx lint --workspace . --preview-fix app/shared/price.dx | cmp - revised
  dx lint --workspace . --rule all --sexp app/shared/price.dx > saved
  grep -Fq '"app/shared/cost.dx"' saved
  dx lint --workspace . --rule all --sexp --stdin-file app/shared/price.dx < app/shared/price.dx | cmp - saved
  dx lint --workspace . --rule all --sexp app/bridge.dx app/main.dx app/shared/cost.dx app/shared/price.dx >entries
  dx lint --workspace . --rule all --sexp app >directory
  cmp entries directory
  mv app/shared/price.dx draft
  dx lint --workspace . --preview-fix --stdin-file app/shared/price.dx < draft | cmp - revised
  [[ ! -e app/shared/price.dx ]] || false
  mv draft app/shared/price.dx
  expect_status 1 dx lint --workspace app/shared --preview-fix app/shared/price.dx > denied 2> no-caller
  [[ ! -s denied ]] || false
  grep -Fq 'shared/cost.dx: not found' no-caller

  # A file at the expected path does not prove which caller, if any, supplies the root.
  mkdir shared
  echo '(export/fn cost [] i32/T 5)' > shared/cost.dx
  echo '(import app/shared/price)' > other.dx
  expect_status 1 dx lint --workspace . --preview-fix app/shared/price.dx > rejected 2> conflict
  [[ ! -s rejected ]] || false
  grep -Fq 'different import roots' conflict
  mv other.dx unrelated
  mv app/bridge.dx moved
  expect_status 1 dx lint --workspace . --rule all app/shared/price.dx > orphan 2> missing
  [[ ! -s orphan ]] || false
  grep -Fq 'shared/cost.dx: not found' missing
)

# The standard namespace is tied to the toolchain directory, including unsaved edits.
(
  unset DX_COMPILER
  dx lint --workspace . --deny-warnings --sexp std > "$work/standard"
  grep -Fq '"std/bool.dx"' "$work/standard"
  printf '%s\n' '(export/fn = [(left bool/T) (right bool/T)] bool/T (let spare 0 (if left right false)))' > "$work/operator"
  sed 's/spare/_/' "$work/operator" > "$work/updated"
  dx lint --workspace . --preview-fix --stdin-file std/bool.dx < "$work/operator" | cmp - "$work/updated"
  # Verify generated getters, trait functions and specialized lambdas with the installed call reader.
  reports=(std/bool.dx std/display.dx std/lookup.dx tests/fixtures/bound-method.dx
    tests/settings.test.dx tests/array-defaults.test.dx)
  dx lint --workspace . --rule all --sexp "${reports[@]}" > "$work/combined"
  for path in "${reports[@]}"; do
    grep -Fq "(source \"$path\" (all 1 " "$work/combined"
  done
  mkdir -p "$work/project/std"
  cp "$work/operator" "$work/project/std/bool.dx"
  expect_status 1 dx lint --workspace "$work/project" "$work/project/std" > "$work/no-report" 2> "$work/not-standard"
  [[ ! -s $work/no-report ]] || false
  grep -Fq "'=' is reserved" "$work/not-standard"
  expect_status 1 dx lint --workspace "$work/project" std/bool.dx > "$work/denied-report" 2> "$work/outside"
  grep -Fq 'inside the granted workspace' "$work/outside"
)

# The initial snapshot and the checked preview must agree on the module's import name.
(
  mkdir "$work/shop"
  cd "$work/shop"
  echo '(library "shop" (expose menu))' >lib.dx
  echo '(export/fn get [] i32/T (let spare 3 42))' >menu.dx
  sed 's/spare/_/' menu.dx >expected
  dx lint --preview-fix menu.dx | cmp - expected
  dx lint --workspace . --preview-fix --stdin-file menu.dx <menu.dx | cmp - expected
  expect_status 3 dx lint --workspace . --deny-warnings --rule all --sexp menu.dx >names
  grep -Fq '(warning unused-local (at 29 34)' names
)

# Check the actual batch boundary and compare both output streams with independent file checks.
(
  mkdir -p "$work/replies/bin" "$work/replies/group" "$work/replies/pair"
  cd "$work/replies"
  export engine="$(command -v wasmtime)" trace="$PWD/batches"
  cat >bin/wasmtime <<'SH'
#!/usr/bin/env bash
set -eu
case " $* " in
  *"check-flow.wasm "*|*"/lint.wasm "*)
    if [[ -n ${readers-} ]]; then
      case " $* " in
        *" --group "*)
          echo grouped >> "$readers"
          if [[ ${fault-} == reader ]]; then printf 'partial report\n'; echo interrupted >&2; exit 1; fi ;;
        *) echo single >> "$readers" ;;
      esac
    fi ;;
  *" bindings -- --batch "*|*" calls-with-bindings -- --batch "*)
    echo group >> "$trace"
    case ${fault-} in
      truncated) printf '3\nabc4\nx'; exit 0 ;;
      short) printf '3\nabc'; exit 0 ;;
      extra) printf '1\nx1\ny1\nz'; exit 0 ;;
      stopped) printf '1\nx1\ny'; exit 1 ;;
    esac ;;
esac
exec "$engine" "$@"
SH
  chmod 700 bin/wasmtime
  export PATH="$PWD/bin:$PATH"
  files=()
  for i in 00 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17; do
    path=group/$i.dx
    case $i in
      00|17) code='(fn f [] i32/T (let spare 2 7))' ;;
      01) code='(import missing)' ;;
      02) path=$'group/02 space\nbreak.dx'; code='(fn f [] i32/T true)' ;;
      16) code='(fn f [] i32/T false)' ;;
      *) code='(fn f [] i32/T 7)' ;;
    esac
    echo "$code" > "$path"
    files+=("$path")
  done
  expect_status 1 dx lint --workspace . --deny-warnings --sexp "${files[@]}" >serial 2>serial-err
  [[ ! -e $trace ]] || false
  # The command runner normally supplies an explicit compiler, which may predate batch support.
  unset DX_COMPILER
  expect_status 1 dx lint --workspace . --deny-warnings --sexp group/ >ordered 2>ordered-err
  printf '%s\n' group group | cmp - "$trace"
  cmp serial ordered
  cmp serial-err ordered-err
  grep -Fq 'group/17.dx' ordered
  grep -Fq 'group/16.dx: lint failed' ordered-err
  # Flow checks must preserve both the snapshot paths and diagnostics of independent queries.
  expect_status 1 dx lint --workspace . --rule all --deny-warnings --sexp "${files[@]}" >all 2>all-err
  printf '%s\n' group group | cmp - "$trace"
  expect_status 1 dx lint --workspace . --rule all --deny-warnings --sexp group/ >batched 2>batched-err
  cmp all batched
  cmp all-err batched-err
  printf '%s\n' group group group group | cmp - "$trace"
  # A project entry under std keeps its local path while using the library root for imports.
  mkdir -p shop/std
  printf '%s\n' '(library "clock")' > shop/lib.dx
  printf '%s\n' '; @returns-unit ms' '(export/fn now [] i32/T 3)' > shop/time.dx
  printf '%s\n' '(import time)' '; @param-unit delay s' '(fn wait [(delay i32/T)] i32/T delay)' \
    '(fn run [] i32/T (wait (time/now)))' > shop/std/view.dx
  expect_status 3 dx lint --workspace shop --rule unit --deny-warnings --sexp shop/lib.dx shop/std/view.dx shop/time.dx >units
  expect_status 3 dx lint --workspace shop --rule unit --deny-warnings --sexp shop >grouped
  cmp units grouped
  grep -Fq 'warning unit-mismatch' grouped
  grep -Fq '"./std/view.dx"' grouped
  # Both modes point back to the declared tags even with a nested workspace and local std directory.
  dx lint --workspace shop --rule unit --explain shop/std/view.dx > explained
  grep -Fxq '  shop/time.dx:1:3 Result unit declared here. @returns-unit ms' explained
  grep -Fxq '  shop/std/view.dx:2:3 Parameter unit declared here. @param-unit delay s' explained
  dx lint --workspace shop --rule unit --explain --stdin-file shop/std/view.dx < shop/std/view.dx | cmp - explained
  dx lint --workspace shop --rule unit --explain shop/lib.dx shop/std/view.dx shop/time.dx > all-tags
  dx lint --workspace shop --rule unit --explain shop | cmp - all-tags
  # Preserve original CRLF positions, skip a fenced decoy and show one tag for a repeated encoder.
  printf '%s\r\n' '; 🐾' '; ~~~dx' '; @encode old url' '; ~~~' '  ;@encode n url' \
    '(fn encode [(n i32/T)] i32/T n)' '(fn run [] i32/T (encode (encode 0)))' > repeated
  dx lint --rule encoding --explain --stdin-file draft.dx < repeated > codec
  grep -Fxq '  draft.dx:5:4 Both calls use this encoder. @encode n url' codec
  [[ $(grep -c '@encode' codec) == 1 ]] || false
  grep -Fxq 'draft.dx:7:34 note [encoding-incomplete] Unsupported expression.' codec
  # Locate the second tag even when its text matches an earlier one.
  printf '%s\r\n' '; @returns-unit ms' '; Time in milliseconds.' '  ; @returns-unit ms' \
    '(fn clock [] i32/T 0)' '(fn run [] i32/T (clock))' > duplicate
  expect_status 1 dx lint --rule unit --explain --stdin-file draft.dx < duplicate > discarded 2> duplicate-error
  [[ ! -s discarded ]] || false
  grep -Fq 'draft.dx:3:5 duplicate @returns-unit' duplicate-error
  # A complete group reads all staged snapshots once, even when its first entry triggers status 3.
  mkdir good
  second=$'good/b space\n=clock.dx'
  echo '(fn run [] i32/T (let spare 2 7))' > good/a.dx
  echo '(fn count [] i32/T 7)' > "$second"
  expect_status 3 dx lint --rule all --deny-warnings --sexp good/a.dx "$second" > two
  export readers="$PWD/readers"
  expect_status 3 dx lint --rule all --deny-warnings --sexp good > two-at-once
  cmp two two-at-once
  printf '%s\n' grouped | cmp - "$readers"
  # Discard a partial report before retrying the same staged snapshots individually.
  expect_status 3 env fault=reader dx lint --rule all --deny-warnings --sexp good > recovered 2> recovered-err
  cmp two recovered
  [[ ! -s recovered-err ]] || false
  printf '%s\n' grouped grouped single single | cmp - "$readers"
  unset readers
  expect_status 3 dx lint --deny-warnings --sexp good/a.dx "$second" > bindings
  export readers="$PWD/plain-readers"
  expect_status 3 dx lint --deny-warnings --sexp good > checked
  cmp bindings checked
  printf '%s\n' grouped | cmp - "$readers"
  expect_status 3 env fault=reader dx lint --deny-warnings --sexp good > retried 2> retry-err
  cmp bindings retried
  [[ ! -s retry-err ]] || false
  printf '%s\n' grouped grouped single single | cmp - "$readers"
  unset readers
  # Check a late annotation failure after an earlier warning and keep the following entry.
  printf '%s\n' '; @param-unit missing ms' '(fn bad [(t i32/T)] i32/T t)' '(fn call [] i32/T (bad 1))' > good/c.dx
  echo '(fn last [] i32/T 1)' > good/d.dx
  expect_status 1 dx lint --rule all --explain --deny-warnings good/a.dx "$second" good/c.dx good/d.dx > singles 2> issues
  expect_status 1 dx lint --rule all --explain --deny-warnings good > together 2> together-err
  cmp singles together
  cmp issues together-err
  grep -Fq 'good/c.dx:1:3 unknown parameter missing' issues
  grep -Fq 'good/d.dx:' together
  # A complete-looking prefix must never escape when the producer or the decoder fails.
  cp group/00.dx pair/a.dx
  cp group/17.dx pair/b.dx
  for failure in truncated short extra stopped; do
    expect_status 1 env fault="$failure" dx lint --sexp pair >result-"$failure" 2>error-"$failure"
    [[ ! -s result-$failure ]] || false
    grep -Fq 'pair: lint batch failed' "error-$failure"
    expect_status 1 env fault="$failure" dx lint --rule flow pair >flow-"$failure" 2>flow-error-"$failure"
    [[ ! -s flow-$failure ]] || false
    grep -Fq 'pair: lint batch failed' "flow-error-$failure"
  done
)

# An unmodified source has already passed the checked binding query.
(
  mkdir "$work/preview" "$work/bin"
  cd "$work/preview"
  export engine="$(command -v wasmtime)" trace="$work/checks" lint_source="$PWD/value.dx"
  cat >"$work/bin/wasmtime" <<'SH'
#!/usr/bin/env bash
set -eu
case " $* " in
  *" --entry draft.dx inspect "*) echo bindings >> "$trace" ;;
  *" --entry draft.dx check "*)
    echo check >> "$trace"
    if [[ -f $lint_source.changed ]]; then
      mv "$lint_source.changed" "$lint_source"
    fi ;;
esac
exec "$engine" "$@"
SH
  chmod 700 "$work/bin/wasmtime"
  export PATH="$work/bin:$PATH"
  echo '(export/fn count [] i32/T 5)' > value.dx
  echo '(import value) (fn f [(p i32/T)] i32/T (let (n i32/T) (value/count) 42))' > draft.dx
  sed 's/(n i32\/T)/(_ i32\/T)/' draft.dx > expected
  dx lint --preview-fix draft.dx | cmp expected -
  dx lint --preview-fix --stdin-file draft.dx < expected | cmp expected -
  printf '%s\n' bindings check bindings | cmp - "$trace"
  # A dependency can change between obtaining the binding report and checking the proposal.
  echo '(export/fn count [] bool/T false)' > "$lint_source.changed"
  expect_status 1 dx lint --preview-fix draft.dx > rejected 2> error
  [[ ! -s rejected ]] || false
  grep -Fq 'bool/T' error
  printf '%s\n' bindings check bindings bindings check | cmp - "$trace"
)

# Check the source mappings from the flow example against a live report.
# Run the portable reader without requiring the native directory host.
./dx build support/check-flow.dx -o "$work/flow.wasm"
./dx calls --bindings support/check-flow.dx > "$work/calls"
(
  native=${1-}
  set -- std/array.dx std/cli.dx std/command.dx std/line-index.dx std/map.dx std/path.dx std/text.dx
  for path in support/check-flow.dx support/flow-source.dx support/flow-tag.dx support/flow-trace.dx support/vendor/analysis/*.dx; do
    set -- "$@" "${path#support/}=$path"
  done
  wasmtime run -W gc=y,function-references=y,tail-call=y --dir . "$work/flow.wasm" "$@" < "$work/calls" > "$work/self"
  if [[ $native == --native ]]; then
    ./dx run --read-dir . support/check-flow.dx "$@" < "$work/calls" | cmp - "$work/self"
  fi
)
grep -q '^unit checked ' "$work/self"
grep -q '^encoding checked ' "$work/self"
