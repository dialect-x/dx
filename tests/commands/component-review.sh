#!/usr/bin/env bash
# Reviews an imported record from a project whose provider world does not use it.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx client review XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"

mkdir -p kit/wit app/src/view app/wit
cat >kit/lib.dx <<'DX'
(library "supply"
  (target provider (component "provider.dx") (world "demo:review/provider@1.0.0")))
DX
cat >app/wit/lib.wit <<'WIT'
package demo:project@1.0.0;

world audit {
  import demo:review/settings@1.0.0;
}
WIT
cat >app/src/view/logic.dx <<'DX'
(import view/incoming)

; Applies the setting to the source reading.
(export/fn root--run [] i32/T
  (+ (incoming/source--read) (get (incoming/settings--get) offset)))
DX
cat >kit/wit/lib.wit <<'WIT'
package demo:review@1.0.0;

interface source {
  read: func() -> s32;
}

interface settings {
  record config {
    offset: s32,
  }
  get: func() -> config;
}

world provider {
  export source;
}

world client {
  import source;
  import settings;
  export run: func() -> s32;
}
WIT
git init --quiet --template= kit
choose_revision() {
  git -C kit add lib.dx wit
  git -C kit -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm "$1"
  local pin
  pin=$(git -C kit rev-parse HEAD)
  cat >|app/lib.dx <<DX
(library "app"
  (source "src")
  (depend rules (git "../kit" "$pin"))
  (wit (depend rules))
  (target viewer (component "src/view/adapter.dx") (world "demo:review/client@1.0.0" (from rules))))
DX
}
choose_revision original
"$dx" fetch app
cp app/dx.lock original.lock
cp app/lib.dx original.dx
"$dx" deps --json --wit --dependency rules --target provider --api app >provider.json
"$dx" deps --json --wit --target viewer --api app >viewer.json
"$dx" deps --json --wit --api app >package.json
"$dx" deps --wit --target viewer --write-adapters view/logic app
(cd app; "$dx" build --target viewer -o ../client.wasm)
"$dx" deps --wit --target viewer --check-component client.wasm app
# Verify that a piped proposal supplies one staged WIT package to both checks.
(
  mkdir traced
  actual=$(type -P wasm-tools)
  export actual log=$PWD/staged
  cat >traced/wasm-tools <<'SH'
#!/usr/bin/env bash
set -eu
case "$1 ${2-}" in
  'component wit') printf 'read %s\n' "${!#}" >>"$log" ;;
  'component targets') printf 'check %s\n' "$5" >>"$log" ;;
  'validate -') if [[ -n ${claim-} ]]; then printf 'claimed\n' >"$claim"; fi ;;
esac
exec "$actual" "$@"
SH
  chmod +x traced/wasm-tools
  PATH="$PWD/traced:$PATH" "$dx" deps --workspace . --wit --target viewer --candidate - \
    --check-component "$PWD/client.wasm" --check-adapters view/logic app <original.lock | cmp - /dev/null
  grep -q '^read ' staged
  grep -q '^check ' staged
  [[ $(cut -d' ' -f2- staged | sort -u | wc -l) -eq 1 ]] || false

  # A competing writer claims the destination after the initial path check.
  export claim=$PWD/claimed.wasm PATH="$PWD/traced:$PATH"
  cd app
  if "$dx" build --candidate - --target viewer -o "$claim" <../original.lock 2>../busy; then exit 1; fi
  grep -Fq 'claimed.wasm' ../busy
  printf 'claimed\n' | cmp - "$claim"
)
cp -R app/src saved
sed 's/offset: s32/offset: s64/' kit/wit/lib.wit >changed.wit
mv changed.wit kit/wit/lib.wit
choose_revision update
"$dx" fetch --print-lock app >'candidate lock'
cmp original.lock app/dx.lock
mv kit offline
mkdir blocked
printf '%s\n' '#!/bin/sh' 'echo git >> "${0%/*}/calls"' 'exit 92' >blocked/git
chmod +x blocked/git
export PATH="$PWD/blocked:$PATH"

project() {
  "$dx" deps --wit --candidate 'candidate lock' --target viewer "$@" app
}
reject() {
  local wanted=$1 why=$2 status=0
  shift 2
  "$@" >|output 2>|error || status=$?
  if [[ $status != "$wanted" ]] || ! grep -Fq "$why" error; then
    cat error >&2
    printf 'Expected status %s and %s, got status %s.\n' "$wanted" "$why" "$status" >&2
    exit 1
  fi
}

# The provider exports only source, while the client also imports the changed settings.
"$dx" deps --json --wit --dependency rules --candidate 'candidate lock' --target provider --api app | cmp - provider.json
"$dx" deps --json --wit --dependency rules --target provider --candidate 'candidate lock' --api app | cmp - provider.json
"$dx" deps --json --wit --candidate - --target provider --dependency rules --api app <'candidate lock' | cmp - provider.json
"$dx" deps --wit --candidate - --target viewer --compare-api viewer.json app <'candidate lock' >change
"$dx" deps --wit --target viewer --candidate 'candidate lock' --compare-api viewer.json app | cmp - change
cmp change <(printf '%s\n' '(wit-api-changes' \
  '  (import "demo:review/settings@1.0.0" changed' \
  '    (type "config"' \
  '      (before "record config { offset: s32 }")' \
  '      (after "record config { offset: s64 }"))))')
"$dx" deps --workspace . --wit --candidate 'candidate lock' --compare-api package.json app >package-change
grep -Fq '(world "demo:project/audit@1.0.0" changed' package-change
grep -Fq '(after "record config { offset: s64 }")' package-change
reject 1 'does not satisfy WIT world demo:review/client@1.0.0' project --check-component client.wasm
reject 1 'Outdated generated module:' project --check-adapters view/logic
grep -Fq '/view/wit-type.dx' error
grep -Fq '/view/incoming.dx' error
# Both argument orders report stale bindings before reading a component.
reject 1 'Outdated generated module:' project --check-component missing.wasm --check-adapters view/logic
reject 1 'Outdated generated module:' project --check-adapters view/logic --check-component missing.wasm
project --type-declarations >types
project --import-declarations >imports
project --export-adapters view/logic >exports
project --export-stubs >stubs
grep -Fq '(export/struct record--config [(offset i64/T)])' types
grep -Fq '"get" [] i64/T)' imports

# A root export carries the dependency while a target can select it as its own package.
"$dx" deps --workspace . --wit --candidate - --export 'client proposal' app <'candidate lock'
"$dx" deps --wit --target viewer --candidate 'candidate lock' --export world app
cmp app/wit/lib.wit 'client proposal/lib.wit'
diff -r world 'client proposal/deps/0'
grep -Fq 'offset: s64,' world/lib.wit
wasm-tools component wit 'client proposal' >/dev/null

# A new target exists only in the proposal and must use the proposed graph for each inspection.
mkdir 'review files'
sed 's/(target viewer /(target preview /' app/lib.dx >'review files/lib.dx'
cp 'candidate lock' 'review files/dx.lock'
cp app/lib.dx updated.dx
cp original.dx app/lib.dx
review=(--wit --candidate 'review files')
"$dx" deps --workspace . "${review[@]}" --compare-api package.json app | cmp - package-change
"$dx" deps "${review[@]}" --target preview --compare-api viewer.json app | cmp - change
"$dx" deps --json "${review[@]}" --dependency rules --target provider --api app | cmp - provider.json
"$dx" deps "${review[@]}" --export reviewed-wit app
diff -r 'client proposal' reviewed-wit
reject 1 'Outdated generated module:' "$dx" deps "${review[@]}" --target preview \
  --check-adapters view/logic --check-component client.wasm app
reject 1 'does not satisfy WIT world' "$dx" deps "${review[@]}" --target preview --check-component client.wasm app
"$dx" deps --wit --target viewer --check-adapters view/logic --check-component client.wasm app
(
  cd app
  "$dx" build --workspace .. --candidate - --target viewer -o ../pipe.wasm <../original.lock
  "$dx" build --candidate ../original.lock --target viewer -o ../file.wasm
  cmp ../client.wasm ../pipe.wasm
  cmp ../client.wasm ../file.wasm
  reject 1 'candidate lock:' "$dx" build --candidate '../candidate lock' --target viewer -o ../broken.wasm
  reject 1 'type mismatch for function `get`' "$dx" build --workspace .. --candidate '../review files' --target preview -o ../broken.wasm
  test ! -e ../broken.wasm
  rm output error
)
cmp original.dx app/lib.dx
cmp original.lock app/dx.lock
diff -r saved app/src
cp updated.dx app/lib.dx
reject 1 'outside the input packages' "$dx" deps --wit --candidate 'candidate lock' --export app/wit/preview app
reject 1 'dependency cache' project --export app/_build/dx-deps/preview
reject 1 'candidate lock:' "$dx" deps --wit --candidate original.lock --export stale app
[[ ! -e app/wit/preview && ! -e app/_build/dx-deps/preview && ! -e stale ]] || false

# Inspection cannot fall back to the installed lock or replace files under review.
reject 2 'Usage:' project --write-adapters view/logic
reject 2 'Usage:' project --write-contract
reject 2 'Usage:' project --write-adapters view/logic --check-component client.wasm
reject 2 'Usage:' project --check-component client.wasm --write-adapters view/logic
reject 2 'Usage:' project --check-component client.wasm --check-component client.wasm
reject 2 'Usage:' project --check-adapters view/logic --check-adapters view/logic
reject 2 'Usage:' "$dx" deps --wit --target viewer --candidate 'candidate lock' --write-adapters view/logic app
reject 1 'candidate lock:' "$dx" deps --wit --candidate original.lock --target viewer --api app
reject 1 'candidate lock:' "$dx" deps --wit --candidate original.lock --api app
cmp original.lock app/dx.lock
diff -r saved app/src
mv app/dx.lock hidden
"$dx" deps --workspace . --json --wit --candidate 'candidate lock' --target viewer --api app >proposed.json
"$dx" deps --wit --candidate 'candidate lock' app >index
test ! -e app/dx.lock
mv hidden app/dx.lock
"$dx" fetch --accept-lock 'candidate lock' app
cmp 'candidate lock' app/dx.lock
"$dx" deps --wit --export accepted app
"$dx" deps --wit --target viewer --export installed app
diff -r 'client proposal' accepted
diff -r world installed
"$dx" deps --wit app | cmp - index
"$dx" deps --wit --compare-api package.json app | cmp - package-change
"$dx" deps --wit --target viewer --compare-api viewer.json app | cmp - change
"$dx" deps --json --wit --target viewer --api app | cmp - proposed.json
"$dx" deps --wit --target viewer --export-stubs app | cmp - stubs
"$dx" deps --wit --target viewer --write-adapters view/logic app
cmp types app/src/view/wit-type.dx
cmp imports app/src/view/incoming.dx
cmp exports app/src/view/adapter.dx

# A generated local world adds only its own summaries to the verified export.
mv app/wit/lib.wit app/wit/audit.wit
mv app/lib.dx from-rules.dx
sed '/^  (target viewer /,$d' from-rules.dx >app/lib.dx
cat >>app/lib.dx <<'DX'
  (target report (component "src/report/adapter.dx") (world "demo:project/report@1.0.0" (depend rules))))
DX
mkdir app/src/report
cat >app/src/report/wasm.dx <<'DX'
; Returns the number of measurements.
(export/fn root--size [] i32/T 2)
DX
"$dx" deps --wit --target report --write-contract --adapters app
"$dx" deps --wit --target report --export documented --docs app
mv app/dx.lock hidden
"$dx" deps --wit --candidate - --target report --check-contract --adapters app <'candidate lock'
"$dx" deps --wit --candidate 'candidate lock' --target report --print-contract --docs app | cmp - documented/lib.wit
"$dx" deps --wit --candidate 'candidate lock' --target report --print-contract app | cmp - app/wit/lib.wit
reject 1 'candidate lock:' "$dx" deps --wit --candidate original.lock --target report --check-contract --adapters app
"$dx" deps --wit --candidate 'candidate lock' --target report --export preview --docs app
diff -r preview documented
grep -Fxq '  /// Returns the number of measurements.' preview/lib.wit
cmp preview/audit.wit app/wit/audit.wit
diff -r preview/deps/0 world
printf '\n' >>app/wit/lib.wit
reject 1 'Outdated WIT contract' "$dx" deps --wit --candidate 'candidate lock' --target report --export outdated --docs app
[[ ! -e outdated && ! -e app/dx.lock ]] || false

# Keep one entry and cache key while changing the price used at compile time.
mkdir -p original replacement house/{src,wit}
for rate in original replacement; do
  echo '(library "fees" (expose quote))' >"$rate/lib.dx"
done
echo '(export/fn amount [] i32/T 5) ; Quotes the original price.' >original/quote.dx
echo '(export/fn amount [] i32/T 7) ; Quotes the proposed price.' >replacement/quote.dx
cat >house/lib.dx <<'DX'
(library "house"
  (source "src")
  (depend fees (path "../original"))
  (target quote (component "src/client.dx") (world "demo:price/quote@1.0.0")))
DX
cat >house/src/client.dx <<'DX'
(import fees/quote)

; Returns the price selected when compiling the component.
(export/fn price [] i32/T (compile (quote/amount)))
DX
cat >house/wit/lib.wit <<'WIT'
package demo:price@1.0.0;

world quote {
  export price: func() -> s32;
}

world alternate {
  export amount: func() -> s32;
}
WIT
"$dx" fetch --workspace . --prepare-update trial house
mkdir trial/{src,wit}
echo 'Do not read sources here.' >trial/src/client.dx
echo 'Do not read WIT here.' >trial/wit/lib.wit
sed 's#../original#../replacement#' house/lib.dx >|trial/lib.dx
(
  cd house
  export DX_CACHE_DIR="${PWD%/*}/price cache"
  build() { "$dx" build --workspace .. "$@"; }
  price() { wasmtime run --invoke "${3:-price}()" "$1" | cmp - <(printf '%s\n' "$2"); }
  build --target quote -o active.wasm
  price active.wasm 5
  cp -R "$DX_CACHE_DIR/dx-component-v1" ../before
  build --candidate ../trial --target quote -o new.wasm
  price new.wasm 7
  build --module --candidate ../trial --target quote -o new.core.wasm
  wasmtime run --invoke price new.core.wasm 2>core.log | cmp - <(printf '7\n')
  reject 2 'new output path' build --candidate ../trial --target quote -o active.wasm
  reject 2 'new output path' build --candidate ../trial --target quote -o dx.lock
  reject 2 'Usage:' build --candidate ../trial --target quote --out-dir artifacts
  reject 2 'Usage:' build --candidate ../trial --target quote
  test ! -e artifacts
  test ! -e dx.lock
  price active.wasm 5

  # Select a different source root, entry and world from the same proposal path.
  mkdir alt
  sed 's/(export\/fn price /(export\/fn amount /' src/client.dx >alt/math.dx
  sed 's/"src"/"alt"/;s#src/client#alt/math#;s#price/quote#price/alternate#' ../trial/lib.dx >../changed
  mv ../changed ../trial/lib.dx
  build --candidate ../trial --target quote -o other.wasm
  price other.wasm 7 amount
  diff -r ../before "$DX_CACHE_DIR/dx-component-v1"
  build --target quote -o again.wasm
  cmp active.wasm again.wasm
  "$dx" fetch --workspace .. --accept-update ../trial
  build --target quote -o installed.wasm
  cmp installed.wasm other.wasm
)
test ! -e blocked/calls
