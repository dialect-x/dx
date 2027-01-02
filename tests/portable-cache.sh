#!/usr/bin/env bash
# Verifies repeated checks, runs and library builds without starting the compiler.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -P -- "$1" && pwd)
tests=$(cd -P -- "$(dirname -- "$0")" && pwd)
host_path=$PATH
source "$tests/../tools/scratch.sh"
work=$(scratch_directory portable-cache)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin 'my project'
# The compiler and standard module edits must stay in this private copy.
cp -R "$root" 'local tools'
root=$work/'local tools'
export DX_CACHE_DIR="$work/reused results" DX_CACHE_CALLS=$work/starts
export DX_TEST_ENGINE=$(type -P wasmtime)
platform_digest=$(type -P openssl || :)
platform_sum=$(type -P sha256sum || :)
for name in awk basename bash cat chmod cmp cp cut date diff dirname env find grep gzip head ln mkdir mkfifo \
    mktemp mv od perl readlink rm sed sh shasum sort stat tail tar touch tr uname wasm-tools wc; do
  ln -s "$(type -P "$name")" "bin/$name"
done
if [[ $OSTYPE == linux* ]]; then
  ln -s "$(type -P timeout)" bin/timeout
  ln -s "$(type -P realpath)" bin/realpath
fi
cat > bin/wasmtime <<'SH'
#!/usr/bin/env bash
set -eu
case " $* " in
  *' --load-command '*|*' --load-run '*|*' --load-generated '*) echo reader >> "$DX_CACHE_CALLS" ;;
  *' --entry '*) echo compiler >> "$DX_CACHE_CALLS" ;;
esac
exec "$DX_TEST_ENGINE" "$@"
SH
chmod +x bin/wasmtime
export PATH=$work/bin
cd 'my project'
if type -P node || type -P sha256sum; then exit 1; fi
printf '%s\n' '(import value)' '(import std/cli)' '(fn main [] unit/T (cli/println (value/answer)))' > main.dx
change() {
  printf '(export/fn answer [] i32/T %s)\n' "$1" >| value.dx
  touch -t 200001010101 value.dx
}
# Give each comparison a new directory even when the selected compiler supports reuse.
fresh_compile() (
  export DX_CACHE_DIR DX_CACHE_CALLS="$work/independent"
  DX_CACHE_DIR=$(mktemp -d "$work/fresh-XXXXXXXX") || exit 1
  "$root/dx" "$@"
)
invoke() {
  local mode=$1 expected=$2 trace=$3 status=0
  : >| "$DX_CACHE_CALLS"
  "$root/dx" "$mode" main.dx >| out 2>| err || status=$?
  if [[ $expected == fail ]]; then
    [[ $status == 1 && ! -s out ]] || exit 1
    grep -Fq 'value.dx:' err
  else
    [[ $status == 0 && $(cat out) == "$expected" && ! -s err ]] || { cat err >&2; exit 1; }
  fi
  [[ $(cat "$DX_CACHE_CALLS") == "$trace" ]] || { cat "$DX_CACHE_CALLS" >&2; exit 1; }
  if [[ ${4-} == compare ]]; then
    local fresh=0
    fresh_compile "$mode" --compiler "$root/lib/dx.wasm" main.dx >| actual 2>| diagnostics || fresh=$?
    [[ $status == "$fresh" ]] || exit 1
    cmp out actual
    cmp err diagnostics
  fi
}
# A generated entry and every library input must still agree before bypassing the compiler.
check_services() (
  local changed=$'reader\ncompiler'
  export DX_CACHE_DIR="$work/service results"
  "$root/dx" example catalog service
  cd service
  mkdir nested
  cp greet.dx nested/api.dx
  check_reply() {
    local trace=$1 greeting=$2 name=$3 status=0
    shift 3
    : >| "$DX_CACHE_CALLS"
    "$root/dx" cli "$@" greet --name "$name" >| out 2>| err || status=$?
    if [[ $greeting == fail ]]; then
      [[ $status == 1 && ! -s out && -s err ]] || exit 1
    else
      [[ $status == 0 && ! -s err ]] || { cat err >&2; exit 1; }
      printf '%s, %s!\n' "$greeting" "$name" | cmp - out
    fi
    [[ $(cat "$DX_CACHE_CALLS") == "$trace" ]] || { cat "$DX_CACHE_CALLS" >&2; exit 1; }
  }
  check_api() {
    check_reply "$1" "$2" "${3:-Ada}" --workspace . nested/api.dx
  }
  check_api compiler Hello
  check_api reader Hello Grace
  DX_COMPILER="$root/lib/dx.wasm" check_api compiler Hello Ada
  printf corrupt >| "$DX_CACHE_DIR"/dx-service-run-v1/*
  check_api "$changed" Hello
  check_api reader Hello
  sed 's/Hello, /Howdy, /' greet.dx >| nested/api.dx
  touch -t 200001010101 nested/api.dx
  check_api "$changed" Howdy
  check_api reader Howdy
  printf '(library "inner")\n' > nested/lib.dx
  check_api "$changed" fail
  grep -Fq 'protocol/call.dx' err
  rm nested/lib.dx
  check_api reader Howdy
  printf '(library "broken"\n' > dx.lock
  check_api "$changed" fail
  grep -Fq 'dx.lock' err
  rm dx.lock
  check_api reader Howdy
  cp .deps/vendor/service/cli.dx dependency.original
  printf '\n(fn invalid [] i32/T ())\n' >> .deps/vendor/service/cli.dx
  check_api "$changed" fail
  grep -Fq 'function result expects i32/T' err
  mv dependency.original .deps/vendor/service/cli.dx
  check_api reader Howdy
  # A modified launcher must regenerate the call even with the same compiler and service.
  cp "$root/tools/service/cli.dx" cli.original
  printf '\n(fn invalid [] i32/T ())\n' >> "$root/tools/service/cli.dx"
  check_api "$changed" fail
  grep -Fq 'function result expects i32/T' err
  mv cli.original "$root/tools/service/cli.dx"
  check_api reader Howdy
  # Each transport consumes its own input even on a cache hit.
  check_stdio() {
    local action=$1 trace=$2 id=$3
    : >| "$DX_CACHE_CALLS"
    printf '{"jsonrpc":"2.0","id":%s,"method":"greet","params":{"name":"Lee"}}\n' "$id" |
      "$root/dx" "$action" --workspace . nested/api.dx >| out
    if [[ $action == jsonrpc ]]; then
      printf '{"jsonrpc":"2.0","id":%s,"result":"Howdy, Lee!"}\n' "$id" | cmp - out
    else
      printf '{"jsonrpc":"2.0","id":%s,"error":{"code":-32002,"message":"Server not initialized"}}\n' "$id" | cmp - out
    fi
    [[ $(cat "$DX_CACHE_CALLS") == "$trace" ]] || { cat "$DX_CACHE_CALLS" >&2; exit 1; }
  }
  check_stdio jsonrpc compiler 1
  check_stdio mcp compiler 2
  check_stdio jsonrpc reader 3
  check_stdio mcp reader 4
  check_api reader Howdy
  # The standalone project moves between invocations and may never reuse a previous caller's bytes.
  cp greet.dx '../one file.dx'
  check_reply compiler Hello Bo '../one file.dx'
  check_reply reader Hello Jo '../one file.dx'
  cp nested/api.dx '../one file.dx'
  check_reply "$changed" Howdy Jo '../one file.dx'
)
# A cached command still needs the current clock and process grants.
check_project_hosts() (
  export PATH="$work/bin:$host_path" DX_COMPILER="$root/lib/dx.wasm" DX_CACHE_DIR="$work/timed results"
  mkdir "$work/timed task"
  cd "$work/timed task"
  cp "$tests/fixtures/cli/time.dx" task.dx
  printf '%s\n' '(library "tasks" (target timed (command "task.dx")))' > lib.dx
  task() {
    local trace=$1 expected=$2 output=$3 status=0
    shift 3
    : >| "$DX_CACHE_CALLS"
    "$root/dx" "$@" >| out 2>| err || status=$?
    [[ $status == "$expected" && $(cat out) == "$output" && $(cat "$DX_CACHE_CALLS") == "$trace" ]] ||
      { cat err out "$DX_CACHE_CALLS" >&2; exit 1; }
  }
  task compiler 0 '' build task.dx -o first.wasm
  task reader 0 launched run --allow-clock --allow-run /bin/sh task.dx -- /bin/sh -c 'echo launched'
  task reader 2 '' run --allow-clock task.dx -- /bin/sh -c 'echo unexpected'
  grep -Fxq 'requires --allow-run /bin/sh' err
  task reader 1 '' run --allow-run /bin/sh task.dx -- /bin/sh -c 'echo unexpected'
  grep -Fxq 'Monotonic clock access requires --allow-clock' err
  task reader 192 changed run --allow-clock --allow-run /bin/sh task.dx -- /bin/sh -c 'echo changed; exit 192'
  task reader 0 '' build task.dx -o final.wasm
  cmp first.wasm final.wasm
)
if [[ ${2-} == --native ]]; then check_project_hosts; fi
check_services
change 41
invoke run 41 compiler
invoke check '' compiler
invoke run 41 reader
invoke check '' reader
# Read the same records with the optional platform digest command.
if [[ -n $platform_digest ]]; then
  ln -s "$platform_digest" "$work/bin/openssl"
  invoke run 41 reader
  invoke check '' reader
fi
changed=$'reader\ncompiler'
change 42
invoke run 42 "$changed" compare
invoke check '' "$changed" compare
invoke run 42 reader
invoke check '' reader
change xx
invoke run fail "$changed" compare
invoke check fail "$changed" compare
change 43
invoke check '' "$changed" compare
invoke run 43 "$changed" compare
printf 'corrupt' >| "$DX_CACHE_DIR"/dx-run-v1/*.wasm
printf 'corrupt\n' >| "$DX_CACHE_DIR"/dx-check-v1/*.inputs
invoke check '' "$changed"
invoke run 43 "$changed"
invoke check '' reader
invoke run 43 reader
# Preserve a valid compiler while changing the bytes in its input record.
printf '\0\2\1x' >> "$root/lib/dx.wasm"
invoke check '' "$changed"
invoke run 43 "$changed"
printf '\n; Marks an edit to an imported module.\n' >> "$root/std/cli.dx"
invoke check '' "$changed"
invoke run 43 "$changed"
printf '%s\n' '(import value)' '(import std/cli)' '(fn main [] unit/T (cli/println (+ (value/answer) 1)))' >| main.dx
touch -t 200001010101 main.dx
invoke run 44 "$changed"
invoke check '' "$changed"
invoke run 44 reader
invoke check '' reader
# A directory that becomes a package must bypass a loose record.
printf '%s\n' '(library "tools" (expose main) (target demo (command "main.dx")))' > lib.dx
invoke run 44 compiler compare
invoke check '' compiler compare
invoke run 44 reader
# An installed run and a plain library build share bytes in either order.
build_command() {
  local expected=$1 trace=$2 status=0
  shift 2
  : >| "$DX_CACHE_CALLS"
  "$root/dx" build "$@" -o command.wasm >| out 2>| err || status=$?
  [[ ! -s out && $(cat "$DX_CACHE_CALLS") == "$trace" ]] || { cat err "$DX_CACHE_CALLS" >&2; exit 1; }
  if [[ $expected == fail ]]; then
    [[ $status == 1 ]] && grep -Fq 'value.dx:' err || exit 1
    cmp command.wasm independent.wasm
    return
  fi
  [[ $status == 0 && ! -s err && $(wasmtime run command.wasm) == "$expected" ]] || { cat err >&2; exit 1; }
  fresh_compile build --compiler "$root/lib/dx.wasm" main.dx -o independent.wasm
  cmp command.wasm independent.wasm
}
build_command 44 reader main.dx
DX_COMPILER="$root/lib/dx.wasm" invoke run 44 reader compare
build_command 44 reader --compiler "$root/lib/dx.wasm" main.dx
change 46
build_command 47 "$changed" .
invoke run 47 reader
build_command 47 reader --target demo
# A cached command must leave the imported source intact.
cp value.dx original
cp value.dx 'other file.Dx'
for source in value.dx 'other file.Dx'; do
  status=0
  "$root/dx" build . -o "$source" >| out 2>| err || status=$?
  [[ $status == 2 && ! -s out ]] || { cat err >&2; exit 1; }
  grep -Fxq "Invalid output path: $source" err
  cmp original "$source"
done
# Module builds and unsaved revisions cannot use or replace the command record.
: >| "$DX_CACHE_CALLS"
"$root/dx" build --module main.dx -o module.wasm
[[ $(cat "$DX_CACHE_CALLS") == compiler ]] || exit 1
if cmp -s command.wasm module.wasm; then exit 1; fi
: >| "$DX_CACHE_CALLS"
"$root/dx" build --compiler "$root/lib/dx.wasm" --module main.dx -o selected.wasm
[[ $(cat "$DX_CACHE_CALLS") == compiler ]] || exit 1
cmp module.wasm selected.wasm
: >| "$DX_CACHE_CALLS"
"$root/dx" build --stdin-file main.dx -o draft.wasm <<'DX'
(import std/cli)
(fn main [] unit/T (cli/println 93))
DX
[[ $(cat "$DX_CACHE_CALLS") == compiler && $(wasmtime run draft.wasm) == 93 ]] || exit 1
invoke run 47 reader
# A target with optional shell checksums still shares the direct entry's record.
if [[ -n $platform_sum && $OSTYPE == linux* ]]; then
  ln -s "$platform_sum" "$work/bin/sha256sum"
  build_command 47 reader .
  rm "$work/bin/sha256sum"
fi
change xx
build_command fail "$changed" main.dx
change 43
build_command 44 "$changed" main.dx
invoke run 44 reader
# A damaged package record or a same-size source edit must trigger compilation.
printf 'corrupt' >| "$DX_CACHE_DIR"/dx-library-run-v2/*
invoke run 44 "$changed" compare
invoke run 44 reader
change 47
invoke run 48 "$changed" compare
invoke run 48 reader
change xx
invoke run fail "$changed" compare
change 43
invoke run 44 "$changed" compare
printf '%s\n' '(library "other" (expose main))' >| lib.dx
invoke run 44 "$changed" compare
invoke run 44 reader
rm lib.dx
invoke run 44 reader
invoke check '' reader
# Switch between the bundled reader and shell without clearing any records.
if [[ $OSTYPE == darwin* ]]; then
  # Match the sha256sum interface even on systems that only ship shasum.
  cat > "$work/bin/sha256sum" <<'SH'
#!/usr/bin/env bash
set -eu
if (( $# )) || [[ -z ${DX_CHILD_KEY-} ]]; then exec shasum -a 256 "$@"; fi
sum=$(shasum -a 256)
if [[ $sum == "$DX_CHILD_KEY" ]]; then echo lookup >> "$DX_CACHE_CALLS"; fi
printf '%s\n' "$sum"
SH
  chmod +x "$work/bin/sha256sum"
  invoke run 44 ''
  invoke check '' ''
  change 45
  invoke run 46 compiler compare
  invoke check '' compiler compare
  invoke run 46 ''
  invoke check '' ''
  # Publishing a process import and looking it up again each need one entry key.
  printf '%s\n' '(import std/process)' '(fn main [] unit/T (do (process/run "/bin/true" (array/literal text/T)) ()))' > child.dx
  export DX_CHILD_KEY=$(printf '%s' "$PWD/child.dx" | shasum -a 256)
  : >| "$DX_CACHE_CALLS"
  "$root/dx" build child.dx -o first.wasm
  [[ $(cat "$DX_CACHE_CALLS") == $'lookup\ncompiler' ]] || { cat "$DX_CACHE_CALLS" >&2; exit 1; }
  : >| "$DX_CACHE_CALLS"
  "$root/dx" build child.dx -o second.wasm
  [[ $(cat "$DX_CACHE_CALLS") == lookup ]] || { cat "$DX_CACHE_CALLS" >&2; exit 1; }
  cmp first.wasm second.wasm
  rm "$work/bin/sha256sum"
  invoke run 46 reader
  invoke check '' reader
fi
# Wasmtime can validate a new build even without wasm-tools.
rm "$work/bin/wasm-tools"
change 44
invoke run 45 "$changed" compare
invoke run 45 reader
echo 'Verified repeated checks, script runs and library builds without GNU checksums'
