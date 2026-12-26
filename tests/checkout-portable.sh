#!/usr/bin/env bash
# Exercises checkout selection and bootstrap caching without the JavaScript fallback.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler ]] || exit 2
[[ $OSTYPE == darwin* || ( $OSTYPE == linux* && $HOSTTYPE == x86_64 && $BASH_VERSINFO -ge 5 ) ]] || exit 0
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
# Exercise the logical names a shell on macOS can inherit through /var.
mkdir "$scratch/physical"
ln -s physical "$scratch/linked"
work=$scratch/linked
checkout=$work/'source checkout'
mkdir "$checkout" "$checkout/lib" "$work"/{bin,blocked,project,scratch}
cp -- "$2" "$checkout/lib/dx.wasm"
cp -R -- dx compiler std tools "$checkout/"
unset DX_COMPILER
export TMPDIR=$work/scratch DX_CACHE_DIR="$work/shared cache" PATH="$work/bin:$PATH"
export DX_UNEXPECTED=$work/unexpected
for file in bin/node bin/npm bin/npx blocked/wasmtime; do
  printf '%s\n' '#!/bin/sh' 'echo "$0" >> "$DX_UNEXPECTED"' 'exit 91' > "$work/$file"
  chmod +x "$work/$file"
done
cd "$checkout"
plain=$work/plain.wasm
tools/bootstrap.sh --command "$plain" lib/dx.wasm
cached() {
  tools/bootstrap.sh --cached-command "$work/$1.wasm" lib/dx.wasm
  cmp "$plain" "$work/$1.wasm"
}
cached initial
PATH="$work/blocked:$PATH" cached warm
cache=$DX_CACHE_DIR/dx-checkout-v1
# A restored copy cannot alias the persistent cache or the next caller's output.
set -- "$cache"/*.wasm
[[ $# == 1 && -f $1 && ! $1 -ef $work/warm.wasm ]] || exit 1
printf 'damaged' >| "$1"
cached repaired
cmp "$1" "$plain"
printf 'wrong\n' >| "${1%.wasm}.sha256"
cached checked
PATH="$work/blocked:$PATH" cached verified
# A cached compiler cannot stand in for another seed with the same path, size and timestamp.
cp -p lib/dx.wasm "$work/seed.wasm"
printf 'bad!' | dd of=lib/dx.wasm conv=notrunc 2>/dev/null
touch -r "$work/seed.wasm" lib/dx.wasm
if tools/bootstrap.sh --cached-command "$work/invalid.wasm" lib/dx.wasm > "$work/seed.log" 2>&1; then exit 1; fi
[[ ! -e $work/invalid.wasm && -s $work/seed.log ]] || exit 1
cp -p "$work/seed.wasm" lib/dx.wasm
PATH="$work/blocked:$PATH" cached original-seed
DX_CACHE_DIR="$work/initial.wasm/unavailable" cached private
[[ ! -e $work/unexpected ]] || exit 1
compiler=$checkout/lib/dx.wasm
dx=$checkout/dx
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > "$work/project/main.dx"
"$dx" build --module compiler/adapter.dx -o "$work/adapter.wasm"
tools/bootstrap.sh --module "$work/reference.wasm" "$plain"
cmp "$work/reference.wasm" "$work/adapter.wasm"
verified="$work/verified build"
tools/bootstrap.sh "$verified" lib/dx.wasm
cmp "$plain" "$verified/dx.wasm"
cmp "$work/adapter.wasm" "$verified/adapter.wasm"
if tools/bootstrap.sh "$verified" lib/dx.wasm > "$work/out" 2> "$work/error"; then exit 1; fi
grep -Fq "Output already exists: $verified" "$work/error"
[[ ! -e $verified/output && -f $verified/bootstrap.wasm ]] || exit 1
cd "$work/project"
"$dx" check main.dx
"$dx" check --workspace "$PWD" "$PWD/main.dx"
"$dx" build main.dx -o main.wasm
[[ $("$dx" run main.dx) == 42 ]] || exit 1
"$dx" build --source-map main.dx -o mapped.wasm
[[ -s mapped.wasm.map && $("$dx" run --source-map main.dx) == 42 ]] || exit 1
"$dx" build --compiler "$plain" main.dx -o explicit.wasm
cmp main.wasm explicit.wasm
[[ $("$dx" check --stdio main.dx <<<check) == '{"ok":true}' ]] || exit 1
[[ $("$dx" build --stdio main.dx -o session.wasm <<<build) == '{"ok":true}' ]] || exit 1
cmp main.wasm session.wasm
# Check the runtime flags for each Bash machine name on a host that accepts either setting.
if [[ $OSTYPE == linux* ]]; then
  export DX_ENGINE DX_FEATURES=$work/features
  DX_ENGINE=$(type -P wasmtime)
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/bash
if [[ $1 == run && $2 == -W && $3 == *shared-memory=y* ]]; then
  printf '%s\n' "$3" > "$DX_FEATURES"
fi
exec "$DX_ENGINE" "$@"
SH
  chmod +x "$work/bin/wasmtime"
  for machine in x86_64-pc-linux-gnu aarch64-unknown-linux-gnu arm64-apple-darwin24; do
    [[ $(MACHTYPE=$machine "$dx" run --compiler "$plain" main.dx) == 42 ]] || exit 1
    flags=,$(<"$DX_FEATURES"),
    [[ $flags == *,shared-memory=y,* ]] || exit 1
    if [[ $machine == x86_64-* ]]; then
      [[ $flags == *,stack-switching=y,* ]] || exit 1
    else
      [[ $flags != *,stack-switching=* ]] || exit 1
    fi
    rm "$DX_FEATURES"
  done
  rm "$work/bin/wasmtime"
fi
# A checkout query may build its own tools after a build has primed the command cache.
printf '%s\n' '(fn answer [] i32/T 42)' > answer.dx
"$dx" build --module answer.dx -o answer.wasm
if [[ $OSTYPE == darwin* ]]; then
  export DX_ENGINE
  DX_ENGINE=$(type -P wasmtime)
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/bash
case " $* " in
  *' --entry lookup.dx build '*|*' --entry compiler/lookup.dx build '*)
    echo 'Unexpected compiler rebuild' >> "$DX_UNEXPECTED"
    exit 91 ;;
esac
exec "$DX_ENGINE" "$@"
SH
  chmod +x "$work/bin/wasmtime"
fi
[[ $("$dx" search -l answer answer.dx) == answer.dx ]] || exit 1
[[ $("$dx" type answer.dx 1 5) == '(-> i32/T)' ]] || exit 1
[[ $("$dx" select --forms '(form fn answer)' answer.dx) == '(fn answer [] i32/T 42)' ]] || exit 1
"$dx" recover answer.wasm > recovered.dx
grep -Fq '(export "answer"' recovered.dx
"$dx" select --check --write '(replace (atom 42) 43)' answer.dx > edit
grep -Fxq '(fn answer [] i32/T 43)' answer.dx
if [[ $OSTYPE == darwin* ]]; then rm "$work/bin/wasmtime"; fi
printf '%s\n' '(import std/clock)' '(fn main [] unit/T (let _ (clock/now) ()))' > clock-user.dx
if "$dx" run clock-user.dx > out 2> error; then exit 1; fi
[[ ! -s out && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || exit 1
if [[ $OSTYPE == linux* ]]; then
  "$dx" run --allow-clock clock-user.dx
else
  status=0
  "$dx" run --allow-clock clock-user.dx >| out 2>| error || status=$?
  [[ $status == 2 && ! -s out && $(<error) == 'The embedded command runner currently supports Linux x86-64.' ]] || exit 1
fi
# Preserve the size and timestamp while changing an indirect compiler input.
source_file=$checkout/compiler/library-input.dx
cp -p "$source_file" original
sed 's/"not found"/"no source"/' original > edited
[[ $(wc -c < original) -eq $(wc -c < edited) ]] || exit 1
cp edited "$source_file"
touch -r original "$source_file"
missing() {
  local expected=$1 status=0
  shift
  "$dx" check "$@" missing.dx >| out 2>| error || status=$?
  [[ $status == 1 && ! -s out && $(<error) == "missing.dx: $expected" ]] || exit 1
}
missing 'no source'
missing 'not found' --compiler "$compiler"
printf '%s\n' '(fn broken [] unit/T 42)' >> "$source_file"
if "$dx" build main.dx -o main.wasm >| out 2>| error; then exit 1; fi
grep -Fq 'Could not rebuild the dX compiler' error
grep -Fq 'library-input.dx:' error
cmp main.wasm explicit.wasm
if "$dx" search -l answer answer.dx >| out 2>| error; then exit 1; fi
grep -Fq 'library-input.dx:' error
[[ $("$dx" search --compiler "$plain" -l answer answer.dx) == answer.dx ]] || exit 1
[[ $(DX_COMPILER="$compiler" "$dx" run main.dx) == 42 ]] || exit 1
cp -p original "$source_file"
[[ $("$dx" run main.dx) == 42 ]] || exit 1
printf '%s\n' '(library "portable" (target sample (command "main.dx")))' > lib.dx
[[ $("$dx" run --target sample) == 42 ]] || exit 1
rm lib.dx
cp "$compiler" saved.wasm
if "$dx" build main.dx -o "$compiler" >| out 2>| error; then exit 1; fi
cmp saved.wasm "$compiler"
[[ -z $(find "$TMPDIR" -mindepth 1 -print -quit) ]] || exit 1
[[ ! -e $work/unexpected ]] || exit 1
echo 'Portable checkout builds, compiler edits and explicit selection passed'
