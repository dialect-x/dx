#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-packaging.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
work=$PWD
mkdir 'source dir'
cat > expected-fmt <<'DX'
(fn message [] text/T
  ; Keep the literal and its delimiters intact.
  (let x "  ( ; \" )"
    x))
DX
sed 's/^ *//' expected-fmt > 'source dir/format me.dx'
cp 'source dir/format me.dx' original-fmt
fmt=("$repo/dx" fmt)
if [[ -n ${DX_COMPILER-} ]]; then fmt+=(--compiler "$DX_COMPILER"); fi
if "${fmt[@]}" --check 'source dir/format me.dx' 2>fmt-error; then exit 1; fi
cmp original-fmt 'source dir/format me.dx'
grep -Fxq 'source dir/format me.dx' fmt-error
"${fmt[@]}" 'source dir/format me.dx'
cmp expected-fmt 'source dir/format me.dx'
"${fmt[@]}" --check 'source dir/format me.dx'
"${fmt[@]}" 'source dir/format me.dx'
cmp expected-fmt 'source dir/format me.dx'
cat > 'source dir/helper.dx' <<'DX'
(export/fn suffix [] text/T "🙂")
DX
cat > 'source dir/script.dx' <<'DX'
(module/exports explicit)
(import std/cli)
(import helper)
(fn main [] unit/T
  (let args (cli/args)
    (do (cli/print (array/get args 0))
      (cli/println (helper/suffix))
      (cli/eprint (array/get args 1))
      (cli/exit 23))))
DX
# Cross the scratch page, carry a flag-like argument and compare both streams.
arg=$(printf 'λ%.0s' {1..35000})
printf '%s🙂\n' "$arg" > expected
printf '%s' '--message' > expected-err
check() {
  local status=0
  "$@" "$arg" --message > out 2> err || status=$?
  [[ $status == 23 ]] || exit 1
  cmp expected out
  cmp expected-err err
}
check "$repo/dx" run 'source dir/script.dx'
"$repo/dx" build 'source dir/script.dx' -o portable.wasm
check wasmtime run -W gc=y,function-references=y,tail-call=y portable.wasm
"$repo/dx" build 'source dir/script.dx' --format wat -o command.wat
wasm-tools parse command.wat -o debug.wasm
wasm-tools strip -d '^name$' debug.wasm -o roundtrip.wasm
[[ $(wc -c < roundtrip.wasm) -lt $(wc -c < debug.wasm) ]] || exit 1
printf '(module/name "named") (fn main [] unit/T ())' > named.dx
"$repo/dx" build named.dx -o named.wasm
"$repo/dx" build named.dx -o cached-named.wasm
cmp named.wasm cached-named.wasm
wasm-tools print named.wasm > named.wat
grep -Fq '(module $named' named.wat
cmp portable.wasm roundtrip.wasm
# Resolve each packaged name at the toolchain root while keeping output in this project.
"$repo/dx" run --list-examples > examples
printf '%s\n' csv-columns csv-json json-csv json-patch | cmp - examples
"$repo/dx" example --list | cmp - <(printf '%s\n' catalog csv-columns csv-json dusk extension frame greet json-csv json-patch limits market service shapes shipping tasks)
while IFS= read -r name; do
  "$repo/dx" build --example "$name" -o "example $name.wasm"
  "$repo/dx" example "$name" "source $name"
  cmp "$repo/examples/$name.dx" "source $name/$name.dx"
  "$repo/dx" build "source $name/$name.dx" -o "source $name.wasm"
  cmp "example $name.wasm" "source $name.wasm"
done < examples
"$repo/dx" example catalog 'catalog project'
for file in greet.dx greet.test.dx lib.dx .deps/vendor/service/catalog.dx .deps/vendor/mcp/tool.dx; do
  cmp "$repo/examples/catalog/$file" "catalog project/$file"
done
(
  cd 'catalog project'
  test ! -e _build && test ! -e dx.lock
  "$repo/dx" test .
  "$repo/dx" cli greet.dx greet --name Ada | cmp - <(printf 'Hello, Ada!\n')
)
"$repo/dx" example greet 'first project'
for file in greeting.dx greeting.test.dx lib.dx main.dx; do
  cmp "$repo/examples/greet/$file" "first project/$file"
done
(
  cd 'first project'
  "$repo/dx" check .
  "$repo/dx" run . -l Ada | cmp - <(printf 'HELLO, Ada!\n')
  "$repo/dx" build . -o greet.wasm
  wasmtime run greet.wasm --dx-complete --lo | cmp - <(printf '%s\0' --loud)
)
"$repo/dx" example tasks 'task project'
for file in data/names.txt lib.dx main.dx name.dx session.dx task.dx task.test.dx; do
  cmp "$repo/examples/tasks/$file" "task project/$file"
done
(cd 'task project' && bash "$repo/tests/project-tasks.sh" "$repo/dx" "${1-}")
"$repo/dx" example service 'local service'
for source in change change-feed check-change http http-server jsonrpc request serve; do
  "$repo/dx" build "local service/$source.dx" -o "service $source.wasm"
done
"$repo/dx" example dusk 'night shift'
(
  cd 'night shift'
  for file in examples/navigation/lib.dx examples/dusk/{play.md,wit/lib.wit} host/gpu/web/{asset.dx,dusk.dx,dusk.html,frame.mjs,icon-dark.svg,voyage.mjs} \
      support/vendor/frame/{lib.dx,calibration.dx,wit/lib.wit}; do
    cmp "$repo/$file" "$file"
  done
  [[ ! -e host/gpu/web/frame.test.mjs && ! -e examples/change.dx ]] || exit 1
  # Registry traversal stops at a manifest, so each local library must be discoverable on its own.
  "$repo/dx" deps --registry --affected examples/navigation --print0 . |
    cmp - <(printf '%s\0' examples/dusk examples/navigation)
  "$repo/dx" deps --registry --affected support/vendor/frame --print0 . |
    cmp - <(printf '%s\0' examples/dusk support/vendor/frame)
  "$repo/dx" test > discovery
  grep -Fq 'both pilots reach all five lights' discovery
  grep -Fq 'an invalid extension decision never becomes thrust' discovery
  grep -Fxq '20 passed, 0 failed, 0 file errors' discovery
  "$repo/dx" deps --workspace . --wit --target glide --check-contract --adapters examples/dusk
  "$repo/dx" build --workspace . --module examples/dusk/ferry.dx -o ferry.wasm
  (cd examples/dusk && "$repo/dx" build --workspace ../.. --target dusk -o ../../scene.wasm)
  "$repo/dx" deps --workspace . --wit --target dusk --check-component scene.wasm examples/dusk
)
"$repo/dx" build --workspace "$repo" --module "$repo/examples/dusk/ferry.dx" -o game.wasm
cmp 'night shift/ferry.wasm' game.wasm
"$repo/dx" example frame 'scene player'
(
  cd 'scene player'
  for file in host/gpu/rectangle.wgsl host/gpu/web/{asset.dx,dx-wordmark-dark.svg,frame.mjs,icon-dark.svg,page.dx,view.html}; do
    cmp "$repo/$file" "$file"
  done
  [[ $(find . -type f | wc -l) -eq 7 ]] || exit 1
  "$repo/dx" build --workspace .. --module '../night shift/examples/dusk/scene.dx' -o view.wasm
  "$repo/dx" build host/gpu/web/page.dx -o page.wasm
  wasmtime run --dir host/gpu::. -W gc=y,function-references=y,tail-call=y,exceptions=y \
    page.wasm --ticks 3 --rate 1 < view.wasm > view.html
  if [[ ${1-} == --native ]]; then
    "$repo/dx" run --read-dir host/gpu host/gpu/web/page.dx --ticks 3 --rate 1 < view.wasm | cmp view.html -
  fi
  grep -Fq '<title>dX scene player' view.html
)
reject_example() {
  local status=0
  "$repo/dx" "$@" </dev/null > out 2> error || status=$?
  [[ $status == 2 && ! -s out && -s error ]] || exit 1
}
reject_example example
reject_example example extension
reject_example example ../app/extension missing
reject_example example extension missing extra
reject_example run --example frame
reject_example run --example dusk
reject_example build --example dusk -o missing
reject_example run --example extension
reject_example run --example greet
reject_example run --example limits
reject_example run --example market
reject_example run --example service
reject_example run --example shapes
reject_example run --example shipping
reject_example build --example extension -o missing
[[ ! -e missing ]] || exit 1
# Protect existing directories, regular files and dangling links.
printf 'keep\n' > original
ln -s original link
ln -s missing dangling
for dest in 'source csv-columns' original link dangling; do
  status=0
  "$repo/dx" example extension "$dest" > out 2> error || status=$?
  [[ $status == 1 && ! -s out && -s error ]] || exit 1
done
[[ ! -e 'source csv-columns/extension.dx' && ! -e missing && -L link && -L dangling ]] || exit 1
printf 'keep\n' | cmp - original
reject_example run --list-examples extra
reject_example run --example
reject_example run --example hello
reject_example run --example ../app/json-csv
reject_example run --example json-csv.dx
reject_example run --workspace . --example json-csv
reject_example build --example csv-columns
grep -Fq 'Use -o OUTPUT' error
printf 'name\nAda\n' | "$repo/dx" run --example csv-json -o - | cmp - <(printf '%s\n' '{"name":"Ada"}')
"$repo/dx" run --example csv-json --help | grep -F 'Usage: csv-json' > example-help
if [[ ${1-} == --native ]]; then
  "$repo/dx" build --example csv-json --format native -o 'csv tool'
  printf 'id\n42\n' | env -i PATH=/nonexistent './csv tool' | cmp - <(printf '%s\n' '{"id":"42"}')
  printf 'name\nAda\n' > people
  "$repo/dx" run --write-dir . --example csv-json -i people -o rows </dev/null
  printf '%s\n' '{"name":"Ada"}' | cmp - rows
  "$repo/dx" build 'source dir/script.dx' --format native -o packaged
  check env -i PATH=/nonexistent ./packaged
  # Start with a private cache and no tools on the recipient's path.
  if [[ $OSTYPE == darwin* ]]; then
    host=(env -i PATH=/nonexistent HOME="$work")
    relative=HOME=relative
    config="Library/Application Support/BytecodeAlliance.wasmtime"
    cache=Library/Caches/BytecodeAlliance.wasmtime
  else
    host=(env -i PATH=/nonexistent XDG_CACHE_HOME="$work/cache" XDG_CONFIG_HOME="$work/config")
    relative=XDG_CONFIG_HOME=relative
    config=config/wasmtime
    cache=cache/wasmtime
  fi
  check "${host[@]}" DX_NATIVE_CACHE=0 ./packaged
  check "${host[@]}" "$relative" ./packaged
  mkdir -p "$config"
  printf '[cache\n' > "$config/config.toml"
  check "${host[@]}" ./packaged
  [[ ! -e $cache && ! -e relative ]] || exit 1
  rm "$config/config.toml"
  check "${host[@]}" ./packaged
  check "${host[@]}" ./packaged
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  if grep -q '^#define WASMTIME_FEATURE_CACHE' "$sdk/include/wasmtime/conf.h"; then
    [[ $(find "$cache/modules" -type f ! -name '*.*' -size +0c | wc -l) -eq 1 ]] || exit 1
  fi
fi
cat > 'source dir/bad-name.dx' <<'DX'
(fn main [] unit/T
  (do (let name 1 name) name ()))
DX
for mode in run build; do
  if "$repo/dx" "$mode" 'source dir/bad-name.dx' > out 2> err; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fxq "$work/source dir/bad-name.dx:2:25: unbound name 'name'" err
done
cat > 'source dir/use-pattern.dx' <<'DX'
(import pattern)
(fn main [] unit/T (do (pattern/probe) ()))
DX
check_match_diagnostic() {
  local expression=$1 expected=$2
  printf '(export/fn probe [] i32/T\n  %s)\n' "$expression" > 'source dir/pattern.dx'
  if "$repo/dx" build 'source dir/use-pattern.dx' > out 2> err; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fxq "$work/source dir/pattern.dx:$expected" err
}
check_match_diagnostic '(match 1 (_ :when
    42 0) (_ 1))' '3:5: :when guard expects bool/T, got i32/T'
check_match_diagnostic '(match 1 (1 0) ((:or 2
    1) 1) (_ 2))' '3:5: unreachable match pattern'
check_match_diagnostic '(match true (false 0))' '2:4: match on bool/T is missing case true'
printf '(fn main [] unit/T ())' > empty.dx
"$repo/dx" run empty.dx
printf '(fn main [] i32/T 1)' > bad.dx
if "$repo/dx" build bad.dx -o portable.wasm > out 2> err; then exit 1; fi
grep -Fq 'requires (fn main [] unit/T' err
cmp portable.wasm roundtrip.wasm
