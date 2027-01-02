#!/usr/bin/env bash
# Builds the two implementations from the guide and keeps the same client for both.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
root=$(mktemp -d "${TMPDIR:-/tmp}/dx contract XXXXXX")
trap 'rm -rf -- "$root"' EXIT
root=$(cd -P -- "$root" && pwd)
work=$root/project
features=gc=y,function-references=y,tail-call=y
"$dx" example limits "$work"
cd "$work"
contract() {
  "$dx" deps --wit --target provider "$1" "$work/limits"
}
reject() {
  local expected=$1 status=0
  shift
  "$@" >|"$work/output" 2>|"$work/error" || status=$?
  if [[ $status != 1 || -s $work/output ]] || ! grep -Fq -- "$expected" "$work/error"; then
    cat "$work/output" "$work/error" >&2
    echo "Expected $expected from $*" >&2
    exit 1
  fi
}

# Run the advertised build in the copied viewer with the sibling provider in scope.
check_viewer_build() (
  cd viewer
  "$dx" help --targets | cmp - <(printf '%s\n' \
    'Component "adapter.dx"  example:limits/viewer@1.0.0' '  dx build --workspace .. --target viewer')
  "$dx" --dx-complete build --workspace .. --target vi | cmp - <(printf 'viewer\0')
  "$dx" --dx-complete run --workspace .. --target vi | cmp - /dev/null
  "$dx" build --workspace .. --target viewer
  "$dx" deps --workspace .. --wit --target viewer --check-component adapter.component.wasm
  mv adapter.component.wasm ../advertised.wasm
)
check_viewer_build

# The dX catalog and the component contract expose different parts of the same library.
"$dx" help --sexp --library "$work/limits" >api
grep -F '(member "' api | sed 's/^.*(member "//;s/".*$//' | cmp - <(
  printf '%s\n' limits/span/Range limits/span/contains limits/span/overlaps
)
"$dx" help --library limits --search overlaps | cmp - <(
  printf '%s\n' 'limits/span/overlaps  Tests whether the two intervals have a common member.'
)
# The selected world remains independent of a documented dX addition and of other worlds.
"$dx" deps --json --wit --target provider --api limits >'original api'
"$dx" deps --workspace . --json --wit --dependency limits --target provider --api viewer | cmp - 'original api'
contract --api | cmp - <(printf '%s\n' \
  '(wit-api "example:limits/provider@1.0.0"' \
  '  (export "example:limits/bounds@1.0.0"' \
  '    (function "contains" "(lower: s32, upper: s32, x: s32) -> bool")))')
reject 'readable regular WIT API report' "$dx" deps --wit --target provider --compare-api absent limits
ln -s 'original api' linked-report
reject 'readable regular WIT API report' "$dx" deps --wit --target provider --compare-api linked-report limits
printf '%s\n' '{}' >empty-report
reject 'Expected a dx-wit-api-v1 report' "$dx" deps --wit --target provider --compare-api empty-report limits
(
  mkdir -p review/wit
  cd review
  printf '%s\n' '(library "audit" (target api (component "wasm.dx") (world "test:review/selected@1.0.0")))' >lib.dx
  cat >wit/api.wit <<'WIT'
package test:review@1.0.0;
interface api {
  record options { limit: u32 }
  ping: func();
}
world selected {
  import offer: func(x: u32) -> bool;
  export api;
}
world other { export probe: func() -> u32; }
WIT
  "$dx" deps --json --wit --target api --api >before
  "$dx" deps --json --wit --api >package
  reject 'Expected a dx-wit-package-api-v1 report' "$dx" deps --wit --compare-api before
  reject 'Expected a dx-wit-api-v1 report' "$dx" deps --wit --target api --compare-api package
  sed 's/probe: func() -> u32/probe: func() -> string/' wit/api.wit >next
  mv next wit/api.wit
  "$dx" deps --wit --target api --compare-api before | cmp - <(printf '%s\n' '(wit-api-changes)')
  "$dx" deps --json --wit --compare-api package >changed
  grep -Fq '"interfaces":[],"worlds":[{"name":"test:review/other@1.0.0","status":"changed"' changed
  grep -Fq '"name":"probe","before":"() -> u32","after":"() -> string"' changed
  if grep -Fq 'selected' changed; then exit 1; fi
  sed 's/limit: u32/limit: string/;s/offer: func(x: u32)/offer: func(x: s32)/' wit/api.wit >next
  mv next wit/api.wit
  "$dx" deps --json --wit --target api --compare-api before >edits
  grep -Fq '"name":"options","before":"record options { limit: u32 }","after":"record options { limit: string }"' edits
  grep -Fq '"name":"offer","before":"(x: u32) -> bool","after":"(x: s32) -> bool"' edits
  if grep -Eq 'probe|ping' edits; then exit 1; fi
)
# Two files may define public interfaces without any worlds or dX manifest.
(
  mkdir -p record/wit
  cd record
  printf '%s\n' 'package test:records@1.0.0;' 'interface label { type value = string; }' >wit/lib.wit
  printf '%s\n' 'interface data { use label.{value}; record options { limit: u32, name: value } }' >wit/data.wit
  "$dx" deps --json --wit --api >recorded
  grep -Fq '"worlds":{}' recorded
  grep -Fq '"value":"type value = test:records/label@1.0.0#value"' recorded
  "$dx" deps --wit --compare-api recorded | cmp - <(printf '%s\n' '(wit-package-api-changes)')
  printf '%s\n' 'interface data { use label.{value}; record options { limit: s32, name: value } }' >|wit/data.wit
  "$dx" deps --wit --compare-api recorded | cmp - <(printf '%s\n' \
    '(wit-package-api-changes' \
    '  (interface "test:records/data@1.0.0" changed' \
    '    (type "options"' \
    '      (before "record options { limit: u32, name: value }")' \
    '      (after "record options { limit: s32, name: value }"))))')
)
# The published example includes both the generated package and the bindings.
contract --check-contract
contract --export-stubs >preview.dx
grep -Fq '(export/fn bounds--contains [(lower i32/T) (upper i32/T) (x i32/T)] bool/T' preview.dx
"$dx" deps --wit --target provider --check-adapters wasm limits
"$dx" deps --workspace . --wit --target viewer --check-adapters logic viewer
cp limits/wit/lib.wit expected.wit
cp limits/wit/viewer.wit viewer.wit
# Copy the declared files as a WIT package without taking unrelated files or building a target.
printf 'Keep local\n' >limits/wit/local.txt
"$dx" deps --wit --export 'shared wit' limits | cmp - /dev/null
cmp expected.wit 'shared wit/lib.wit'
cmp viewer.wit 'shared wit/viewer.wit'
test ! -e 'shared wit/local.txt'
test ! -e 'shared wit/deps'
reject 'new WIT directory' "$dx" deps --wit --export 'shared wit' limits
cmp viewer.wit 'shared wit/viewer.wit'
ln -s missing blocked-destination
reject 'new WIT directory' "$dx" deps --wit --export blocked-destination limits
test -L blocked-destination
ln -s limits/wit input-alias
reject 'outside the input packages' "$dx" deps --wit --export input-alias/deps limits
test ! -e limits/wit/deps
"$dx" test limits/span.dx
"$dx" test --workspace . viewer/overlap.dx
"$dx" run --workspace . viewer/overlap.dx | cmp - <(printf 'overlap\n')

# A standalone contract carries the behavior to an author without dX sources.
mkdir -p replacement/wit
"$dx" deps --wit --target provider --print-contract --docs limits >replacement/wit/lib.wit
"$dx" deps --wit --target provider --export 'with summaries' --docs limits | cmp - /dev/null
cmp replacement/wit/lib.wit 'with summaries/lib.wit'
cmp viewer.wit 'with summaries/viewer.wit'
test ! -e 'with summaries/local.txt'
rm limits/wit/local.txt
cmp expected.wit limits/wit/lib.wit
grep -Fxq '  /// Returns true when lower ≤ x < upper.' replacement/wit/lib.wit
if grep -Fq 'Generated by dX' replacement/wit/lib.wit; then exit 1; fi
wasm-tools component wit --no-docs expected.wit | cmp - <(wasm-tools component wit --no-docs replacement/wit)
(
  cd replacement
  cat >lib.dx <<'DX'
(library "other"
  (target provider (component "adapter.dx") (world "example:limits/provider@1.0.0")))
DX
  "$dx" deps --wit --target provider --export-stubs >draft.dx
  grep -Fxq '; Returns true when lower ≤ x < upper.' draft.dx
  sed 's/(trap)/(and (<= lower x) (< x upper))/' draft.dx >wasm.dx
  reject 'Refusing to replace' "$dx" deps --wit --target provider --write-contract
  "$dx" deps --wit --target provider --write-adapters wasm
  "$dx" build --target provider -o ../documented.wasm
)

# Rebuild the published project from the guide in the checkout check.
if [[ ${2-} != --installed ]]; then
  cp "$repo/tools/release-example.dx" .
  "$dx" build release-example.dx -o example.wasm
  example() {
    wasmtime run -W "$features,exceptions=y" "$work/example.wasm" "$1" "$2" <"$repo/docs/guide/library.md"
  }
  example dx 1 | cmp - limits/lib.dx
  example dx 2 | cmp - limits/span.dx
  example dx 3 | cmp - limits/wasm.dx
  example wit 1 | cmp - expected.wit
  example wat 1 | cmp - limits/other.wat
  rm limits/adapter.dx limits/wasm.dx limits/wit/{lib,viewer}.wit
  rmdir limits/wit
  "$dx" test --workspace . viewer/overlap.dx
  reject 'Expected a readable wasm.dx' contract --write-contract
  example dx 3 >limits/wasm.dx
  contract --print-contract | cmp - expected.wit
  reject 'Missing WIT contract' contract --check-contract
  test ! -e limits/wit
  contract --write-contract | cmp - <(printf '%s\n' "$work/limits/wit/lib.wit")
  cmp expected.wit limits/wit/lib.wit
  # Upgrade a file made when the generated marker preceded the package name.
  awk 'NR == 1 { package = $0; next } NR == 2 { print; print package; next } { print }' expected.wit >|limits/wit/lib.wit
  reject 'Outdated WIT contract' contract --check-contract
  reject 'Outdated WIT contract' "$dx" deps --wit --target provider --export earlier --docs limits
  test ! -e earlier
  contract --write-contract
  cmp expected.wit limits/wit/lib.wit
  cp viewer.wit limits/wit/viewer.wit
  contract --write-contract | cmp - /dev/null
  contract --check-contract
  cmp viewer.wit limits/wit/viewer.wit
  "$dx" deps --wit --target provider --write-adapters wasm limits
  "$dx" deps --wit --target provider --check-adapters wasm limits
  rm viewer/{adapter,incoming}.dx
  "$dx" deps --workspace . --wit --target viewer --write-adapters logic viewer
  "$dx" deps --workspace . --wit --target viewer --check-adapters logic viewer
fi
(
  cd limits
  "$dx" check --target provider
  "$dx" build --target provider -o ../limits.wasm
  wasm-tools component embed --world provider wit other.wat -o other-core.wasm
  wasm-tools component new other-core.wasm -o ../other.wasm
)
wasm-tools component wit limits.wasm >public.wit
wasm-tools component wit other.wasm | cmp - public.wit
"$dx" deps --workspace . --wit --dependency limits --target provider --export local-wit --docs viewer
diff -r 'with summaries' local-wit
"$dx" deps --workspace . --json --wit --dependency limits --target provider viewer |
  cmp - <("$dx" deps --json --wit --target provider limits)
reject 'Expected a direct dependency' "$dx" deps --workspace . --wit --dependency missing viewer
reject "unknown target 'other'" "$dx" deps --workspace . --wit --dependency limits --target other viewer
code=0
"$dx" deps --workspace . --wit --dependency limits --target provider --write-contract viewer >|output 2>|error || code=$?
test "$code" = 2
cmp expected.wit limits/wit/lib.wit
# Freeze the library and give a clean receiver only its own sources, lock and exported files.
git init --quiet --template= limits
git -C limits add lib.dx span.dx wasm.dx adapter.dx wit other.wat
git -C limits -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm limits
pin=$(git -C limits rev-parse HEAD)
mkdir sender receiver blocked
sed "s|(path \"\\.\\./limits\")|(git \"../limits\" \"$pin\")|" viewer/lib.dx >sender/lib.dx
cp viewer/{adapter,incoming,logic,overlap}.dx sender/
printf 'limits %s\n' "$pin" >pin
"$dx" fetch sender | cmp - pin
"$dx" fetch --locked --export reviewed sender | cmp - pin
cp sender/*.dx sender/dx.lock receiver/
mv limits library
cat >blocked/git <<'BLOCK'
#!/bin/sh
echo "Unexpected Git invocation" >> "${0%/*}/calls"
exit 42
BLOCK
chmod +x blocked/git
# Inspect a new pin offline while the accepted lock still names the earlier library.
(
  mkdir preview
  cd preview
  export DX_CACHE_DIR="$root/preview cache"
  git clone --quiet --local ../library limits
  printf '\n%s\n%s\n' '; Returns the span width.' '(export/fn width [(x Range)] i32/T (- (get x upper) (get x lower)))' >>limits/span.dx
  sed 's/Returns true when/Tests whether/' limits/wasm.dx >new.dx
  mv new.dx limits/wasm.dx
  git -C limits -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qam proposal
  mkdir client
  sed "s/$pin/$(git -C limits rev-parse HEAD)/" ../sender/lib.dx >client/lib.dx
  cp ../sender/dx.lock client/
  "$dx" fetch --print-lock client >'candidate lock'
  mv limits offline
  export PATH="$work/blocked:$PATH"
  cp ../sender/overlap.dx client/
  "$dx" check --candidate 'candidate lock' client/overlap.dx
  "$dx" test --list --candidate 'candidate lock' client/overlap.dx >proposed-list
  "$dx" test --candidate - client/overlap.dx <'candidate lock' >proposed-results
  grep -Fq 'the source API can compare ranges' proposed-list
  grep -Fxq '1 passed, 0 failed, 0 file errors' proposed-results
  for record in "$DX_CACHE_DIR"/dx-library-check-v1/*; do [[ ! -f $record ]]; done
  sed 's/span\/overlaps/span\/width/g' client/overlap.dx >client/broken.dx
  reject 'broken.dx:' "$dx" check --candidate 'candidate lock' client/broken.dx
  cp "$work/error" proposed-diagnostic
  reject 'stale Git dependency' "$dx" check client/overlap.dx
  "$dx" help --library client --dependency limits --candidate 'candidate lock' --search width | cmp - <(
    printf '%s\n' 'limits/span/width  Returns the span width.'
  )
  "$dx" help --sexp --library client --dependency limits --candidate - --workspace . <'candidate lock' >catalog
  grep -Fq '(member "limits/span/width"' catalog
  "$dx" deps --json --wit --dependency limits --candidate 'candidate lock' --target provider client >index
  grep -Fq 'example:limits/provider@1.0.0' index
  "$dx" deps --json --wit --dependency limits --candidate 'candidate lock' --target provider --api client | cmp - '../original api'
  "$dx" deps --wit --dependency limits --candidate - --target provider --compare-api '../original api' client <'candidate lock' |
    cmp - <(printf '%s\n' '(wit-api-changes)')
  reject 'candidate lock' "$dx" deps --wit --dependency limits --candidate ../sender/dx.lock --target provider --api client
  "$dx" deps --wit --dependency limits --candidate 'candidate lock' --target provider --export docs --docs client
  grep -Fxq '  /// Tests whether lower ≤ x < upper.' docs/lib.wit
  "$dx" deps --wit --dependency limits --candidate - --target provider --check-component ../other.wasm client <'candidate lock'
  reject 'candidate lock' "$dx" deps --wit --dependency limits --candidate ../sender/dx.lock --export stale client
  test ! -e stale
  # An invalid candidate must never fall back to the project lock.
  printf '\377' >broken
  code=0
  "$dx" help --library client --dependency limits --candidate broken >out 2>err || code=$?
  test "$code" = 2
  test ! -s out
  grep -Fq 'candidate dx.lock: invalid UTF-8 at byte 0' err
  reject 'candidate dx.lock: invalid UTF-8 at byte 0' "$dx" check --candidate broken client/overlap.dx
  sibling=$(find client/_build/dx-deps -name viewer.wit -type f)
  cp "$sibling" original
  printf '\n// changed\n' >>"$sibling"
  reject 'candidate lock' "$dx" deps --wit --dependency limits --candidate 'candidate lock' --export damaged client
  test ! -e damaged
  reject 'candidate lock' "$dx" deps --wit --dependency limits --candidate 'candidate lock' --target provider --compare-api '../original api' client
  cmp ../sender/dx.lock client/dx.lock
  mv original "$sibling"
  "$dx" fetch --accept-lock 'candidate lock' client >/dev/null
  cmp 'candidate lock' client/dx.lock
  "$dx" check client/overlap.dx
  # The installed Linux launcher can certify the ordinary check.
  if [[ ${2-} == --installed && $OSTYPE == linux* ]] && type -P sha256sum >/dev/null; then
    records=("$DX_CACHE_DIR"/dx-library-check-v1/*)
    [[ ${#records[@]} == 1 && -s ${records[0]} ]] || false
    link "${records[0]}" ordinary
    cp ordinary saved
    "$dx" check --candidate - client/overlap.dx <'candidate lock'
  fi
  reject 'candidate lock' "$dx" check --candidate ../sender/dx.lock client/overlap.dx
  "$dx" test --list client/overlap.dx | cmp - proposed-list
  "$dx" test client/overlap.dx | cmp - proposed-results
  reject 'candidate lock' "$dx" test --candidate ../sender/dx.lock client/overlap.dx
  if [[ -f ordinary ]]; then [[ ordinary -ef ${records[0]} ]]; cmp saved ordinary; fi
  reject 'broken.dx:' "$dx" check client/broken.dx
  cmp "$work/error" proposed-diagnostic
  "$dx" help --sexp --library client --dependency limits | cmp - catalog
  "$dx" deps --wit --dependency limits --target provider --export accepted --docs client
  diff -r docs accepted
  "$dx" deps --json --wit --dependency limits --target provider client | cmp - index
  "$dx" deps --json --wit --dependency limits --target provider --api client | cmp - '../original api'
  # A valid installed lock must not mask stale candidate input.
  reject 'candidate lock' "$dx" deps --wit --dependency limits --candidate ../sender/dx.lock client
)
(
  export PATH="$work/blocked:$PATH" DX_CACHE_DIR="$root/receiver cache"
  "$dx" fetch --locked --from reviewed receiver | cmp - pin
  cd receiver
  "$dx" run overlap.dx | cmp - <(printf 'overlap\n')
  printf '(import limits/wasm)\n' >hidden.dx
  reject "namespace 'limits/wasm' is not exposed" "$dx" check hidden.dx
  "$dx" deps --wit --target viewer --check-adapters logic
  "$dx" build --target viewer -o ../client.wasm
  "$dx" deps --wit --target viewer --check-component ../client.wasm
  "$dx" help --sexp --library . --dependency limits | cmp - ../api
  "$dx" deps --wit --dependency limits --export '../dependency wit'
  diff -r '../shared wit' '../dependency wit'
  "$dx" deps --wit --dependency limits --target provider --export '../locked docs' --docs
  diff -r '../with summaries' '../locked docs'
  "$dx" deps --wit --dependency limits --target provider --check-component ../other.wasm
  reject 'does not satisfy WIT world' "$dx" deps --wit --dependency limits --target provider --check-component ../client.wasm
  "$dx" deps --wit --target viewer --export '../from lock'
  diff -r '../shared wit' '../from lock'
  wasm-tools component targets --world viewer '../from lock' ../client.wasm
  saved=$(find _build/dx-deps -name viewer.wit -type f)
  test -f "$saved"
  reject 'dependency cache' "$dx" deps --wit --target viewer --export "${saved%/*}/../extra"
  test ! -e "${saved%/*}/../extra"
  printf '\n// changed\n' >>"$saved"
  reject 'dx.lock' "$dx" deps --wit --target viewer --export ../corrupt
  reject 'dx.lock' "$dx" deps --wit --dependency limits --target provider --export ../broken --docs
  test ! -e ../broken
  code=0
  "$dx" help --library . --dependency limits >|out 2>|err || code=$?
  test "$code" = 2
  test ! -s out
  grep -Fq dx.lock err
  test ! -e ../corrupt
)
test ! -e blocked/calls
cmp sender/dx.lock receiver/dx.lock
mv library limits
check_client() {
  local provider=$1 client=$2 method=$3 inside=$4 outside=$5 point expected name=$1-$3
  "$dx" compose "$client" --with "$provider.wasm" -o "$name.wasm"
  for point in -4 -3 5 6; do
    if (( point >= -3 && point < 6 )); then expected=$inside; else expected=$outside; fi
    wasmtime run -W "$features" --invoke "$method($point)" "$name.wasm" | cmp - <(printf '%s\n' "$expected")
  done
}
cp client.wasm original.wasm
if [[ -n ${3-} ]]; then cp "$3" previous.wasm; fi
check_provider() {
  "$dx" deps --wit --target provider --check-component "$1" limits
}
for implementation in limits other documented; do
  check_provider "$implementation.wasm" | cmp - /dev/null
  wasmtime run -W "$features" --invoke 'contains(-3,6,5)' "$implementation.wasm" | cmp - <(printf 'true\n')
  check_client "$implementation" client.wasm allowed true false
  # Only the client built before the upgrade exports the inverse operation.
  if [[ -n ${3-} ]]; then check_client "$implementation" previous.wasm outside false true; fi
done
cmp original.wasm client.wasm
if [[ -n ${3-} ]]; then cmp "$3" previous.wasm; fi
# A different result type still uses an i32 core value but cannot satisfy the WIT import.
sed 's/ -> bool;/ -> s32;/' expected.wit >wrong.wit
wasm-tools component embed --world provider wrong.wit limits/other.wat -o wrong-core.wasm
wasm-tools component new wrong-core.wasm -o wrong.wasm
reject 'example:limits/bounds' check_provider wrong.wasm
reject 'does not satisfy WIT world example:limits/provider@1.0.0' check_provider limits/other-core.wasm
reject 'does not satisfy WIT world example:limits/provider@1.0.0' check_provider client.wasm
reject 'readable regular component file' check_provider missing.wasm
ln -s other.wasm linked.wasm
reject 'readable regular component file' check_provider linked.wasm
reject 'example:limits/bounds' "$dx" compose client.wasm --with wrong.wasm -o wrong-linked.wasm
test ! -e wrong-linked.wasm

# A replacement can offer more exports but cannot require an extra import.
sed 's/world provider {/world provider { export extra: func();/' expected.wit >more.wit
sed 's/^(module$/(module (func (export "extra"))/' limits/other.wat >more.wat
sed 's/world provider {/world provider { import clock: func();/' expected.wit >less.wit
sed 's/^(module$/(module (import "$root" "clock" (func))/' limits/other.wat >less.wat
for variant in more less; do
  wasm-tools component embed --world provider "$variant.wit" "$variant.wat" -o "$variant-core.wasm"
  wasm-tools component new "$variant-core.wasm" -o "$variant provider.wasm"
done
check_provider 'more provider.wasm' | cmp - /dev/null
reject 'clock' check_provider 'less provider.wasm'
cmp expected.wit limits/wit/lib.wit

# The linker accepts an extra export and keeps the client's public surface.
"$dx" compose client.wasm --with 'more provider.wasm' -o 'extra export.wasm'
"$dx" compose client.wasm --with 'more provider.wasm' -o - | cmp - 'extra export.wasm'
wasm-tools component wit 'extra export.wasm' | cmp - <(wasm-tools component wit limits-allowed.wasm)
reject 'Missing component provider clock' "$dx" compose client.wasm --with 'less provider.wasm' -o -
reject 'Duplicate component provider example:limits/bounds' "$dx" compose client.wasm --with other.wasm --with limits.wasm -o -
reject 'readable regular component file' "$dx" compose client.wasm --with linked.wasm -o -
reject 'readable regular component file' "$dx" compose missing.wasm --with limits.wasm -o -
sed 's/@1.0.0/@1.1.0/' expected.wit >later.wit
sed 's/@1.0.0/@1.1.0/' limits/other.wat >later.wat
wasm-tools component embed --world provider later.wit later.wat -o later-core.wasm
wasm-tools component new later-core.wasm -o later.wasm
reject 'Missing component provider example:limits/bounds@1.0.0' "$dx" compose client.wasm --with later.wasm -o -
status=0
"$dx" compose client.wasm --with limits.wasm >|output 2>|error || status=$?
test "$status" = 2
test ! -s output
"$dx" compose --help | awk 'NR > 1 && !/^    / { done=1 } !done' | cmp - error
reject 'Expected a binary Wasm component' "$dx" compose client.wasm --with limits/other-core.wasm -o -
reject 'Expected a binary Wasm component' "$dx" compose limits/other.wat --with limits.wasm -o -
ln client.wasm client-copy.wasm
for dest in client-copy.wasm limits.wasm linked.wasm limits; do
  reject 'Invalid output path' "$dx" compose client.wasm --with limits.wasm -o "$dest"
done
printf 'previous output\n' >saved.wasm
reject 'example:limits/bounds' "$dx" compose client.wasm --with wrong.wasm -o saved.wasm
cmp saved.wasm <(printf 'previous output\n')
reject 'example:limits/bounds' "$dx" compose client.wasm --with wrong.wasm -o -
cmp client.wasm original.wasm

# A client reads the same counter that a second provider updates through a root function.
cat >shared.wit <<'WIT'
package example:shared@1.0.0;
interface counter { read: func() -> s32; }
world store { export counter; export bump: func(); }
world relay { import bump: func(); export step: func(); }
world viewer { import counter; import step: func(); export twice: func() -> s32; }
world loop { import step: func(); export bump: func(); }
WIT
cat >store.wat <<'WAT'
(module
  (global $value (mut i32) (i32.const 0))
  (func (export "bump") (global.set $value (i32.add (global.get $value) (i32.const 1))))
  (func (export "example:shared/counter@1.0.0#read") (result i32) global.get $value))
WAT
cat >relay.wat <<'WAT'
(module
  (import "$root" "bump" (func $bump))
  (func (export "step") call $bump))
WAT
cat >viewer.wat <<'WAT'
(module
  (import "example:shared/counter@1.0.0" "read" (func $read (result i32)))
  (import "$root" "step" (func $step))
  (func (export "twice") (result i32) call $step call $step call $read))
WAT
cat >loop.wat <<'WAT'
(module
  (import "$root" "step" (func $step))
  (func (export "bump") call $step))
WAT
for name in store relay viewer loop; do
  wasm-tools component embed --world "$name" shared.wit "$name.wat" -o "$name-core.wasm"
  wasm-tools component new "$name-core.wasm" -o "$name.wasm"
done
for order in 'store relay' 'relay store'; do
  "$dx" compose viewer.wasm --with "${order% *}.wasm" --with "${order#* }.wasm" -o shared.wasm
  wasmtime run --invoke 'twice()' shared.wasm | cmp - <(printf '2\n')
done
reject 'Component provider cycle' "$dx" compose relay.wasm --with loop.wasm --with relay.wasm -o -
reject 'Unused component provider' "$dx" compose viewer.wasm --with store.wasm --with relay.wasm --with other.wasm -o -

# An included world can supply a contract without becoming a member of the root package.
mkdir -p facade/wit
cat >facade/lib.dx <<'DX'
(library "facade"
  (depend api (path "../limits"))
  (target local (component "entry.dx") (world "example:facade/local@1.0.0" (depend api)))
  (target foreign (component "entry.dx") (world "example:limits/provider@1.0.0" (depend api))))
DX
printf 'package example:facade@1.0.0;\nworld local { include example:limits/provider@1.0.0; }\n' >facade/wit/main.wit
"$dx" deps --workspace . --wit --target local --check-component other.wasm facade
reject 'in example:facade@1.0.0' "$dx" deps --workspace . --wit --target foreign --check-component other.wasm facade
"$dx" deps --workspace . --wit --target local --export delivery facade
cmp facade/wit/main.wit delivery/main.wit
diff -r 'shared wit' delivery/deps/0
wasm-tools component targets --world local delivery other.wasm
reject 'in example:facade@1.0.0' "$dx" deps --workspace . --wit --target foreign --export invalid facade
test ! -e invalid
reject 'outside the input packages' "$dx" deps --workspace . --wit --target local --export limits/wit/deps facade
test ! -e limits/wit/deps
test ! -e facade/entry.dx
reject 'one package and version' "$dx" deps --workspace . --wit --target local --export mixed --docs facade
test ! -e mixed
mv facade/lib.dx mixed.dx
cat >facade/lib.dx <<'DX'
(library "facade"
  (depend api (path "../limits"))
  (target local (component "entry.dx") (world "example:facade/local@1.0.0" (depend api))))
DX
reject 'Expected a generated WIT contract' "$dx" deps --workspace . --wit --target local --export manual --docs facade
test ! -e manual
# Summaries come only from the selected local target, even with a dependency generated by dX.
mv facade/wit/main.wit manual.wit
printf '; Reports the generation.\n(export/fn root--generation [] i32/T 2)\n' >facade/wasm.dx
"$dx" deps --workspace . --wit --target local --write-contract facade
"$dx" deps --workspace . --wit --target local --export documented --docs facade
diff -r 'shared wit' documented/deps/0
grep -Fxq '  /// Reports the generation.' documented/*.wit
test ! -e facade/entry.dx
if compgen -G 'limits/wit/.dx-export-*' >/dev/null; then exit 1; fi

# Separate contract drift, binding drift and errors in the function body.
cp limits/wasm.dx original.dx
printf '\n(fn (identity T) [(arg T)] T arg)\n' >>limits/wasm.dx
contract --check-contract
printf '\n(export/fn root--answer [] i32/T 42)\n' >>limits/wasm.dx
reject 'Outdated WIT contract' contract --check-contract
reject 'Outdated WIT contract' "$dx" deps --wit --target provider --export stale --docs limits
test ! -e stale
cmp expected.wit limits/wit/lib.wit
(
  cd limits
  cp ../limits.wasm ../saved.wasm
  reject 'Outdated WIT contract' "$dx" check --target provider
  # A cached core must still check the source signature before publishing.
  reject 'Outdated WIT contract' "$dx" build --target provider -o ../limits.wasm
  reject 'Outdated WIT contract' "$dx" build --module --target provider -o ../limits.wasm
  cmp ../saved.wasm ../limits.wasm
  cmp ../expected.wit wit/lib.wit
  sed 's/world provider/world  provider/' ../expected.wit >|wit/lib.wit
  reject 'Outdated WIT contract' "$dx" check --target provider
  # Only the implementation imported by the target participates in the check.
  cp ../expected.wit wit/lib.wit
  cp ../original.dx alternative.dx
  "$dx" deps --wit --target provider --write-adapters alternative
  "$dx" check --target provider
  "$dx" deps --wit --target provider --write-adapters wasm
  # A handwritten WIT contract can deliberately expose a subset of wasm.dx.
  sed '2d' ../expected.wit >|wit/lib.wit
  "$dx" check --target provider
  cp ../expected.wit wit/lib.wit
)
if [[ ${2-} == --installed ]]; then exit 0; fi
contract --write-contract
contract --check-contract
reject 'Outdated generated module' "$dx" deps --wit --target provider --check-adapters wasm limits
"$dx" deps --wit --target provider --write-adapters wasm limits
"$dx" deps --wit --target provider --check-adapters wasm limits
cp limits/wit/lib.wit saved.wit
printf '\n(export/fn root--bad [\n  (box span/Range)] unit/T ())\n' >>limits/wasm.dx
reject 'wasm.dx:' contract --write-contract
grep -Fq ':8: Unsupported WIT type' error
cmp saved.wit limits/wit/lib.wit
cp original.dx limits/wasm.dx
printf '\n(export/fn root--answer [] i32/T false)\n' >>limits/wasm.dx
contract --check-contract
(cd limits; reject 'wasm.dx:' "$dx" check --target provider)

# Check numeric fragments through generation, component encoding and both report readers.
mkdir coordinate
(
  cd coordinate
  printf '%s\n' '(library "grid" (target draw (component "entry.dx") (world "demo-1:grid-3d/step-2d@1.0.0")))' >lib.dx
  printf '%s\n' '(export/fn view-2d--read-512 [(value-2 i32/T)] i32/T value-2)' >wasm.dx
  "$dx" deps --wit --target draw --write-contract
  grep -Fq 'read-512: func(value-2: s32) -> s32;' wit/lib.wit
  "$dx" deps --wit --target draw --write-adapters wasm
  "$dx" build --target draw -o grid.wasm
  "$dx" deps --wit --target draw --check-component grid.wasm
  "$dx" deps --json --wit --api >package.json
  "$dx" deps --json --wit --target draw --api >world.json
  "$dx" deps --wit --compare-api package.json | cmp - <(printf '%s\n' '(wit-package-api-changes)')
  "$dx" deps --wit --target draw --compare-api world.json | cmp - <(printf '%s\n' '(wit-api-changes)')
)

# A malformed sibling or a handwritten destination must survive a failed update.
cp original.dx limits/wasm.dx
printf 'world broken {\n' >limits/wit/bad.wit
reject 'bad.wit' contract --write-contract
cmp saved.wit limits/wit/lib.wit
rm limits/wit/bad.wit

# Keep a concurrent edit made after the launcher staged the package.
mkdir bin
cat >bin/wasm-tools <<'SH'
#!/bin/sh
set -eu
if [ "$1 $2" = 'component wit' ] && [ ! -f "$EDITED" ]; then
  printf '\n// Concurrent edit.\n' >>"$DESTINATION"
  cp "$DESTINATION" "$EDITED"
fi
exec "$REAL_TOOL" "$@"
SH
chmod +x bin/wasm-tools
(
  export REAL_TOOL=$(type -P wasm-tools)
  export DESTINATION=$work/limits/wit/lib.wit EDITED=$work/edited.wit
  export PATH="$work/bin:$PATH"
  reject 'WIT destination changed' contract --write-contract
  cmp "$EDITED" "$DESTINATION"
)
cp saved.wit limits/wit/lib.wit
mv limits/wit/lib.wit previous.wit
printf 'package example:handwritten@1.0.0;\n' >limits/wit/lib.wit
cp limits/wit/lib.wit handwritten.wit
reject 'Refusing to replace' contract --write-contract
cmp handwritten.wit limits/wit/lib.wit
rm limits/wit/lib.wit
ln -s ../../previous.wit limits/wit/lib.wit
reject 'Expected a regular WIT file' contract --write-contract
test -L limits/wit/lib.wit
cmp saved.wit previous.wit
rm limits/wit/lib.wit
mv limits/wit elsewhere
ln -s ../elsewhere limits/wit
reject 'without symlinks' contract --write-contract
test ! -e elsewhere/lib.wit
cmp elsewhere/viewer.wit viewer.wit
rm limits/wit
mkdir limits/wit
contract --print-contract | cmp - expected.wit
reject 'Missing WIT contract' contract --check-contract
test ! -e limits/wit/lib.wit
contract --write-contract
cmp expected.wit limits/wit/lib.wit
rm limits/wasm.dx
ln -s ../original.dx limits/wasm.dx
reject 'Expected a readable wasm.dx' contract --write-contract
cmp original.dx limits/wasm.dx
cmp expected.wit limits/wit/lib.wit
reject 'own wit/ directory' "$dx" deps --workspace . --wit --target viewer --write-contract viewer

# A third-party client keeps its unsigned WIT even when the replacement uses i32/T.
mkdir -p bridge/client bridge/impl bridge/wit
(
  cd bridge
  cat >lib.dx <<'DX'
(library "bridge"
  (target provider (component "impl/adapter.dx") (world "example:bridge/provider@1.0.0"))
  (target client (component "client/entry.dx") (world "example:bridge/viewer@1.0.0")))
DX
  cat >wit/world-provider.wit <<'WIT'
package example:bridge@1.0.0;
interface store { read: func(value: option<u32>) -> u32; }
world provider { export store; }
WIT
  cp wit/world-provider.wit original.wit
  printf 'world viewer { import store; export ask: func() -> u32; }\n' >wit/client.wit
  printf '(import client/incoming)\n(export/fn root--ask [] i32/T (incoming/store--read (variant _ Some 7)))\n' >client/logic.dx
  "$dx" deps --wit --target client --write-adapters client/logic
  "$dx" build --target client -o earlier.wasm
  "$dx" deps --wit --target provider --export-stubs >stubs.dx
  test ! -e impl/wasm.dx
  test ! -e impl/adapter.dx
  sed 's/(trap)/(match value ((Some number) number) ((None) 0))/' stubs.dx >impl/wasm.dx
  "$dx" deps --wit --target provider --write-adapters impl/wasm
  "$dx" build --target provider -o correct.wasm
  "$dx" compose earlier.wasm --with correct.wasm -o ready.wasm
  wasmtime run -W "$features" --invoke 'ask()' ready.wasm | cmp - <(printf '7\n')
  reject 'Refusing to replace' "$dx" deps --wit --target provider --write-contract
  cmp original.wit wit/world-provider.wit

  # Regenerating a different contract from the same dX signature would change its signedness.
  "$dx" deps --wit --target provider --print-contract >signed.wit
  grep -Fq 'read: func(value: option<s32>) -> s32;' signed.wit
  mv signed.wit wit/world-provider.wit
  "$dx" build --target provider -o wrong.wasm
  reject 'example:bridge/store' "$dx" compose earlier.wasm --with wrong.wasm -o bad.wasm
  test ! -e bad.wasm
)

# A resource method receives the handle and the destructor receives the local state.
mkdir -p owner/src/engine owner/wit
(
  cd owner
  cat >lib.dx <<'DX'
(library "owner"
  (source "src")
  (target provider (component "src/engine/adapter.dx") (world "example:owner/provider@1.0.0")))
DX
  cat >wit/lib.wit <<'WIT'
package example:owner@1.0.0;
interface queue {
  record item { size: u32, ready: bool }
  resource bag {
    constructor(id: u32);
    push: func(value: item);
    pop: func() -> option<item>;
  }
  check: func(true: bool, null: string, false: bool) -> bool;
}
world provider { export queue; }
WIT
  printf '(export/fn unrelated [] i32/T 0)\n' >src/wit-state.dx
  printf '(export/struct bag [(id i32/T)])\n' >src/engine/wit-state.dx
  "$dx" deps --wit --target provider --export-stubs >src/engine/wasm.dx
  "$dx" deps --wit --target provider --export-stubs | cmp - src/engine/wasm.dx
  grep -Fq '(export/fn queue--bag--destructor [(state wit-state/bag)] unit/T' src/engine/wasm.dx
  grep -Fq '(export/fn queue--check [(argument-0 bool/T) (argument-1 text/T) (argument-2 bool/T)] bool/T' src/engine/wasm.dx
  "$dx" deps --wit --target provider --write-adapters engine/wasm
  "$dx" deps --wit --target provider --type-declarations | cmp - src/engine/wit-type.dx
  "$dx" fmt --check src/engine/wasm.dx
  "$dx" build --target provider -o owner.wasm
)

# Resolve shared types under the source root even with another module of that name at the root.
mkdir -p typed/src/server typed/src/client typed/src/sibling typed/src/peer
(
  cd typed
  cat >lib.dx <<'DX'
(library "typed"
  (source "src")
  (target api (component "src/server/entry.dx") (world "example:type/use@1.0.0"))
  (target relay (component "src/client/entry.dx") (world "example:type/relay@1.0.0"))
  (target alternate (component "src/peer/entry.dx") (world "example:type/peer@1.0.0"))
  (target view (component "src/sibling/entry.dx") (world "example:type/view@1.0.0")))
DX
  printf '(export/fn unrelated [] i32/T 7)\n' >src/wit-type.dx
  cat >src/server/wasm.dx <<'DX'
(import std/array)
(import std/byte-array)
(import std/option)
(import std/pair)
(import std/result)
(export/fn root--lookup [(points (array/T (pair/T i32/T f32/T)))] (result/T (option/T bool/T) text/T)
  (variant _ Ok (variant _ Some (> (array/length points) 0))))
(export/fn root--copy [(bytes byte-array/T)] byte-array/T bytes)
(export/fn root--echo [(line text/T)] text/T line)
(export/fn root--clear [] unit/T :effects [] ())
(export/fn root--read [(n i32/T)] (result/T i32/T unit/T)
  (if (= n 0) (variant _ Err ()) (variant _ Ok n)))
(export/fn root--save [(n i32/T)] (result/T unit/T text/T)
  (if (= n 0) (variant _ Err "missing") (variant _ Ok ())))
(export/fn root--reset [(how (result/T unit/T unit/T))] (result/T unit/T unit/T) how)
(export/fn list--adjust [(world i64/T) (x f64/T)] f64/T x)
DX
  api() {
    "$dx" deps --workspace .. --wit --target api "$@"
  }
  peer() {
    "$dx" deps --workspace .. --wit --target alternate "$@"
  }
  printf '(export/fn root--value [] i32/T 73)\n' >src/peer/wasm.dx
  # Either generation order must create the same two files and keep package documentation.
  printf '/// Integer and text services.\npackage example:%%type@1.0.0;\n' >original.wit
  mkdir wit
  cp original.wit wit/lib.wit
  api --write-contract
  peer --write-contract
  mv wit first
  mkdir wit
  cp original.wit wit/lib.wit
  peer --write-contract
  api --write-contract
  cmp original.wit wit/lib.wit
  cmp original.wit first/lib.wit
  for name in world-use.wit world-peer.wit; do cmp "first/$name" "wit/$name"; done
  api --export shared --docs
  api --print-contract --docs | cmp - shared/world-use.wit
  cmp first/world-peer.wit shared/world-peer.wit
  cmp original.wit shared/lib.wit
  api --print-contract | cmp - wit/world-use.wit
  peer --print-contract | cmp - wit/world-peer.wit
  api --check-contract
  peer --check-contract
  peer --write-adapters peer/wasm
  "$dx" build --target alternate -o peer.wasm
  wasmtime run -W "$features" --invoke 'value()' peer.wasm | cmp - <(printf '73\n')
  printf '\n(export/fn root--fresh [] i32/T 12)\n' >>src/peer/wasm.dx
  reject 'world-peer.wit' "$dx" check --target alternate
  reject 'Outdated WIT contract' peer --check-contract
  reject 'world-peer.wit' peer --export stale --docs
  test ! -e stale
  api --check-contract
  peer --write-contract
  cmp first/world-use.wit wit/world-use.wit
  cmp original.wit wit/lib.wit

  # Import aliases change the implementation without changing the types in its contract.
  sed -e 's|^[(]import std/array[)]$|(import std/array :as items)|' \
    -e 's|^[(]import std/option[)]$|(import std/option :as maybe)|' \
    -e 's|^[(]import std/result[)]$|(import std/result :as response)|' \
    -e 's|array/T (pair/T|items/T (pair/T|g' -e 's|array/length|items/length|g' \
    -e 's|option/T|maybe/T|g' -e 's|result/T|response/T|g' src/server/wasm.dx >renamed.dx
  mv renamed.dx src/server/wasm.dx
  grep -Fq '(response/T (maybe/T bool/T) text/T)' src/server/wasm.dx
  api --print-contract | cmp - first/world-use.wit
  api --check-contract
  for name in entry wit-type incoming; do
    reject 'that file is generated' api --write-adapters "server/$name"
  done
  api --write-adapters server/wasm
  api --check-adapters server/wasm
  api --export-adapters server/wasm | cmp - src/server/entry.dx
  grep -Fq '(import server/wit-type :as wit-types)' src/server/entry.dx
  "$dx" build --target api -o typed.wasm
  check_value() {
    wasmtime run -W "$features" --invoke "$1" typed.wasm | cmp - <(printf '%s\n' "$2")
  }
  check_value 'lookup([(1,0.5)])' 'ok(some(true))'
  check_value 'lookup([])' 'ok(some(false))'
  check_value 'copy([0,1,255])' '[0, 1, 255]'
  check_value 'echo("hello 🌿")' '"hello 🌿"'
  check_value 'clear()' '()'
  check_value 'read(42)' 'ok(42)'
  check_value 'read(0)' 'err'
  check_value 'save(42)' 'ok'
  check_value 'save(0)' 'err("missing")'
  check_value 'reset(ok)' 'ok'
  check_value 'reset(err)' 'err'
  check_value 'adjust(-5,1.25)' '1.25'

  # Both printed and written adapters must resolve to the same sibling module.
  printf 'world relay { import read: func() -> string; export echo: func() -> string; }\n' >wit/relay.wit
  printf '(import client/incoming)\n(export/fn root--echo [] text/T (incoming/root--read))\n' >src/entry.dx
  relay() {
    "$dx" deps --workspace .. --wit --target relay "$@"
  }
  relay --write-adapters entry
  relay --import-declarations | cmp - src/client/incoming.dx
  relay --export-adapters entry | cmp - src/client/entry.dx
  grep -Fq '(import client/wit-type :as wit-types)' src/client/incoming.dx
  "$dx" build --target relay -o relay.wasm
  sed 's|client/wit-type|wit-type|' src/client/incoming.dx >stale.dx
  mv stale.dx src/client/incoming.dx
  reject 'Outdated generated module' relay --check-adapters entry
  relay --write-adapters entry
  relay --check-adapters entry

  # A sibling world can have its own wasm.dx without owning the generated contract.
  printf 'world view { export value: func() -> s32; }\n' >wit/view.wit
  printf '(export/fn root--value [] i32/T 17)\n' >src/sibling/wasm.dx
  "$dx" deps --wit --target view --write-adapters sibling/wasm
  printf '\n(export/fn root--value [] i32/T 99)\n' >>src/server/wasm.dx
  printf '\n(export/fn helper [] i32/T 0)\n' >>src/sibling/wasm.dx
  "$dx" build --target view -o sibling.wasm
  wasmtime run -W "$features" --invoke 'value()' sibling.wasm | cmp - <(printf '17\n')
  reject 'Outdated WIT contract' "$dx" check --target api

  # A second version in the same directory cannot overwrite a generated world.
  sed 's|peer@1.0.0|use@2.0.0|' lib.dx >other.dx
  mv other.dx lib.dx
  reject 'one package and version' peer --write-contract
  cmp first/world-use.wit wit/world-use.wit
)
