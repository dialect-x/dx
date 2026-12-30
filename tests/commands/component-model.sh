#!/usr/bin/env bash
# Checks the independent model and WIT names of two records with the same layout.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx model XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
features=gc=y,function-references=y,tail-call=y
mkdir -p kit/src/model kit/src/server
cd kit
cat >lib.dx <<'DX'
(library "swap"
  (source "src")
  (expose model/scene)
  (target view (component "src/server/adapter.dx")
    (world "example:swap/view@1.0.0")))
DX
for side in left right; do
  cat >"src/model/$side.dx" <<'DX'
; Locates a box along the horizontal axis.
(export/struct Box [(x i32/T)])

; Defines a type for dX callers alone.
(export/struct Hidden [(value bool/T)])
DX
done
cat >src/server/wasm.dx <<'DX'
(import model/left :as west)
(import model/right :as east)
(import model/scene)

; Declares the left edge of a panel.
(export/type left--box west/Box)

; Declares the right edge of a panel.
(export/type right--box east/Box)

; Uses one of the two panel models.
(export/type drawing--holder scene/Holder)

; Preserves the panel supplied by the caller.
(export/fn drawing--echo [(item drawing--holder)] drawing--holder item)
DX
cp src/server/wasm.dx ../implementation
wit() {
  "$dx" deps --wit --target view "$@"
}
reject() {
  local message=$1
  shift
  if "$@" >|out 2>|err; then exit 1; fi
  grep -Fq "$message" err || { cat err >&2; exit 1; }
}

# Change the owner through a module alias without touching the selected wrapper.
for side in left right; do
  printf '(import model/%s :as m)\n; Stores the panel.\n(export/struct Holder [(part m/Box)])\n' "$side" >|src/model/scene.dx
  if [[ $side == right ]]; then
    reject 'Outdated WIT contract' wit --check-contract
    reject 'Outdated WIT contract' wit --export ../stale --docs
    test ! -e ../stale
    reject 'expects swap/model/right/Box, got swap/model/left/Box' "$dx" build --target view -o cached.wasm
    cmp ../left.wasm cached.wasm
    cmp ../left.wit wit/lib.wit
  fi
  wit --write-contract
  wit --check-contract
  cp wit/lib.wit "../$side.wit"
  grep -Fxq "  use $side.{box};" wit/lib.wit
  if grep -Fiq 'hidden' wit/lib.wit; then exit 1; fi
  wit --write-adapters server/wasm
  wit --check-adapters server/wasm
  grep -Fq " wit-implementation/$side--box)" src/server/wit-type.dx
  "$dx" build --target view -o cached.wasm
  "$dx" build --target view -o "../$side.wasm"
  cmp cached.wasm "../$side.wasm"
  wit --check-component "../$side.wasm"
  wasmtime run -W "$features" --invoke 'echo({part: {x: 42}})' "../$side.wasm" | cmp - <(printf '{part: {x: 42}}\n')
done
cmp ../implementation src/server/wasm.dx
sed 's/use left\./use right./' ../left.wit | cmp - ../right.wit
wit --export ../documented --docs
grep -Fxq '  /// Uses one of the two panel models.' ../documented/lib.wit

# The left box remains in the interface even though the active function uses only the right one.
cp src/model/left.dx original.dx
sed 's/(x i32\/T)/(x i64\/T)/' original.dx >|src/model/left.dx
reject 'Outdated WIT contract' wit --check-contract
reject 'Outdated WIT contract' "$dx" build --target view -o cached.wasm
cmp ../right.wasm cached.wasm
cmp ../right.wit wit/lib.wit
mv original.dx src/model/left.dx
sed 's/^(export\/type \(.*\))$/(export\/* (type\/alias \1))/' ../implementation >|src/server/wasm.dx
wit --check-contract
"$dx" build --target view -o cached.wasm
cmp ../right.wasm cached.wasm
cp ../implementation src/server/wasm.dx

# A proposed target still resolves the same source root under the live project.
mkdir -p ../proposal/src/model
sed 's/(target view /(target preview /' lib.dx >../proposal/lib.dx
printf '%s\n' '(export/struct Box [(x i64/T)])' >../proposal/src/model/right.dx
"$dx" deps --wit --candidate ../proposal --target preview --check-adapters server/wasm --check-component cached.wasm
"$dx" deps --wit --candidate ../proposal --target preview --check-contract --adapters
"$dx" build --workspace .. --candidate ../proposal --target preview -o preview.wasm
cmp cached.wasm preview.wasm
sed 's/(x i32\/T)/(x i64\/T)/' src/model/left.dx >original.dx
mv src/model/left.dx restore.dx
mv original.dx src/model/left.dx
reject 'Outdated WIT contract' "$dx" build --candidate ../proposal --target preview -o stale.wasm
test ! -e stale.wasm
mv restore.dx src/model/left.dx
reject 'Usage:' "$dx" deps --wit --candidate ../proposal --target preview --write-contract --adapters
wit --check-contract

# Replacing an input with a link must fail before a cached component or generated file is published.
mv src/model/right.dx saved.dx
ln -s ../../saved.dx src/model/right.dx
reject 'expected a regular module file' wit --write-contract
cmp ../right.wit wit/lib.wit
rm src/model/right.dx
mv saved.dx src/model/right.dx
mv src/model src/real
ln -s real src/model
reject 'expected a regular module file' wit --check-contract
rm src/model
mv src/real src/model

cd ..
# Two source spellings of the same wire case stay distinct in direct arguments and list memory.
mkdir symbols
cd symbols
cat >lib.dx <<'DX'
(library "symbols"
  (target draw (component "adapter.dx")
    (world "example:symbols/draw@1.0.0")))
DX
cat >palette.dx <<'DX'
; Selects one of three color spaces.
(export/enum Mode (TrueColor) (RGB) (case-grey))

; Signals an error in the first display.
(export/enum Mark (NewLine) (HTTPError i32/T))

; Signals an error in the second display.
(export/enum Accent (case-new-line) (HttpError i32/T))
DX
cat >wasm.dx <<'DX'
(import palette)
(import std/array)

; Selects the display mode.
(export/type paint--mode palette/Mode)

; Describes a primary symbol.
(export/type paint--symbol palette/Mark)

; Describes a secondary symbol.
(export/type accent--symbol palette/Accent)

; Returns the requested mode.
(export/fn paint--show [(value paint--mode)] paint--mode value)

; Returns a primary symbol.
(export/fn paint--echo [(value paint--symbol)] paint--symbol value)

; Returns a secondary symbol.
(export/fn accent--highlight [(value accent--symbol)] accent--symbol value)

; Returns a batch of symbols.
(export/fn paint--batch [(values (array/T paint--symbol))] (array/T paint--symbol) values)
DX
draw() {
  "$dx" deps --wit --target draw "$@"
}
reject 'Usage:' draw --print-contract --adapters
reject 'Usage:' draw --write-contract --adapters wasm project
reject 'Usage:' draw --check-contract --adapters --check-adapters wasm
draw --write-contract --adapters >paths
printf '%s\n' "$PWD/wit/lib.wit" "$PWD/wit-type.dx" "$PWD/adapter.dx" | cmp - paths
draw --write-contract --adapters | cmp - /dev/null
draw --check-contract --adapters | cmp - /dev/null
draw --check-contract
draw --check-adapters wasm
draw --type-declarations | cmp - wit-type.dx
"$dx" build --target draw -o draw.wasm
draw --check-component draw.wasm
draw --export-adapters wasm | cmp - adapter.dx
draw --export-adapters other >independent.dx
grep -Fq 'case-http-error' independent.dx
if grep -Eq 'HTTPError|HttpError' independent.dx; then exit 1; fi
grep -Fq 'enum mode { true-color, rgb, grey }' wit/lib.wit
grep -Fq '((HTTPError case-value)' adapter.dx
grep -Fq '((HttpError case-value)' adapter.dx
grep -Fq '((TrueColor) 0)' wit-type.dx
grep -Fq '((RGB) 1)' wit-type.dx
for arg in 'true-color' 'rgb' 'grey'; do
  wasmtime run -W "$features" --invoke "show($arg)" draw.wasm | cmp - <(printf '%s\n' "$arg")
done
wasmtime run -W "$features" --invoke 'echo(http-error(513))' draw.wasm | cmp - <(printf 'http-error(513)\n')
wasmtime run -W "$features" --invoke 'highlight(http-error(-51))' draw.wasm | cmp - <(printf 'http-error(-51)\n')
wasmtime run -W "$features" --invoke 'batch([new-line, http-error(314)])' draw.wasm | cmp - <(printf '[new-line, http-error(314)]\n')

# A spelling edit can leave WIT unchanged while the dX adapter needs regeneration.
cp wit/lib.wit saved.wit
cp palette.dx original.dx
sed 's/HTTPError/HttpError/' original.dx >|palette.dx
draw --check-contract
reject 'Outdated generated module' draw --check-adapters wasm
reject 'Outdated generated module' draw --check-contract --adapters
draw --write-contract --adapters | cmp - <(printf '%s\n' "$PWD/wit-type.dx" "$PWD/adapter.dx")
draw --check-contract --adapters
draw --export-adapters wasm | cmp - adapter.dx
"$dx" check --target draw
sed 's/(RGB)/(RGB) (Rgb)/' original.dx >|palette.dx
reject 'Duplicate WIT case' draw --write-contract
grep -Fq 'palette.dx:2:' err
cmp saved.wit wit/lib.wit

# Check both destinations before publishing a change to the contract or an adapter.
cp adapter.dx saved.adapter
cp wit-type.dx saved.types
sed 's/NewLine/LineBreak/g' original.dx >|palette.dx
printf '; Hand-written module.\n' >|adapter.dx
reject 'Refusing to replace' draw --write-contract --adapters
cmp saved.wit wit/lib.wit
cmp saved.types wit-type.dx
cmp adapter.dx <(printf '; Hand-written module.\n')
cp saved.adapter adapter.dx
sed '/Generated by dX/d' saved.wit >|wit/lib.wit
reject 'Refusing to replace' draw --write-contract --adapters
cmp saved.types wit-type.dx
cmp saved.adapter adapter.dx
cmp wit/lib.wit <(sed '/Generated by dX/d' saved.wit)
cp saved.wit wit/lib.wit
reject 'Outdated WIT contract' draw --check-contract --adapters
cmp saved.wit wit/lib.wit
cmp saved.adapter adapter.dx
draw --write-contract --adapters
draw --check-contract --adapters
grep -Fq 'line-break' wit/lib.wit
grep -Fq '((LineBreak)' adapter.dx
if compgen -G '.dx-adapters-*' || compgen -G 'wit/.dx-contract-*'; then exit 1; fi
cd ..

cd kit
# A hand-written world sharing a package with a generated provider owns no provider aliases.
(
  mkdir -p ../owner/base ../owner/child/wit
  cd ../owner
  printf '(library "base" (expose item))\n' >base/lib.dx
  printf '; Describes the width of an item.\n(export/struct Width [(size i32/T)])\n' >base/item.dx
  cd child
  cat >lib.dx <<'DX'
(library "peer"
  (depend data (path "../base"))
  (target watch (component "entry.dx") (world "example:peer/watch@1.0.0")))
DX
  cat >wit/lib.wit <<'WIT'
package example:peer@1.0.0;
// Generated by dX from wasm.dx.

interface peer {
  record size { x: s32 }
}

world provider {
  export peer;
}
WIT
  printf 'world watch { export size: func() -> s32; }\n' >wit/watch.wit
  cat >wasm.dx <<'DX'
(import data/item)
; Shares a type with dX callers alone.
(export/type Width item/Width)
; Reports the screen width.
(export/fn root--size [] i32/T 47)
DX
  "$dx" deps --workspace .. --wit --target watch --write-adapters wasm
  "$dx" build --workspace .. --target watch -o screen.wasm
  wasmtime run -W "$features" --invoke 'size()' screen.wasm | cmp - <(printf '47\n')
  sed 's|peer/watch@|peer/provider@|' lib.dx >provider.dx
  mv provider.dx lib.dx
  reject 'A WIT alias must select a type from this library' "$dx" deps --workspace .. --wit --target watch --write-adapters wasm
  reject 'A WIT alias must select a type from this library' "$dx" check --workspace .. --target watch
)

# A dependency export reads the same files through its own verified package.
git init --quiet --template= .
git add lib.dx src wit
git -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm models
pin=$(git rev-parse HEAD)
cd ..
mkdir app receiver blocked
printf '(library "app" (depend panels (git "../kit" "%s")))\n' "$pin" >app/lib.dx
"$dx" fetch app
"$dx" fetch --locked --export files app
cp app/lib.dx app/dx.lock receiver/
mv kit moved
printf '%s\n' '#!/bin/sh' 'echo Git >> "${0%/*}/calls"' 'exit 42' >blocked/git
chmod +x blocked/git
export PATH="$PWD/blocked:$PATH"
"$dx" fetch --locked --from files receiver
mv files original
"$dx" deps --wit --dependency panels --target view --export offline --docs receiver
cmp documented/lib.wit offline/lib.wit
cmp app/dx.lock receiver/dx.lock
test ! -e blocked/calls
echo 'Verified a changed record owner and the documented WIT on an offline receiver.'
