#!/usr/bin/env bash
# Checks that commands run when Wasmtime cannot create its default cache directory.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
[[ $# == 2 && $1 == --compiler ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
source "$repo/tools/scratch.sh"
work=$(scratch_directory engine-cache)
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P -- "$work" && pwd)
mkdir "$work/project" "$work/home" "$work/tools"
cd "$work/project"
unset XDG_CACHE_HOME XDG_CONFIG_HOME DX_WASMTIME_CACHE
export DX_COMPILER=$compiler DX_CACHE_DIR=$work/cache
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println "ready"))' > hello.dx
printf '%s\n' '(test "sum" (= (+ 1 2) 3))' > sum.test.dx

# Record whether each engine process may use its compilation cache.
engine=$(type -P wasmtime)
cat > "$work/tools/wasmtime" <<'SH'
#!/usr/bin/env bash
case " $* " in
  *' -C cache=n '*) echo off ;;
  *) echo on ;;
esac >> "$ENGINE_LOG"
exec "$ENGINE" "$@"
SH
chmod +x "$work/tools/wasmtime"
export ENGINE=$engine ENGINE_LOG=$work/log PATH=$work/tools:$PATH

expect_cache() {
  local expected=$1 label=$2
  shift 2
  rm -f -- "$ENGINE_LOG"
  env "$@" "$repo/dx" fmt --check hello.dx
  # One blocked location is enough to cover the other ways the launcher starts Wasmtime.
  if [[ $label == home-file ]]; then
    env "$@" "$repo/dx" run hello.dx >|out 2>|err || { cat err >&2; exit 1; }
    printf 'ready\n' | cmp - out
    [[ ! -s err ]] || { cat err >&2; exit 1; }
    env "$@" "$repo/dx" check hello.dx
    [[ $(env "$@" "$repo/dx" search ready hello.dx) == hello.dx:2:* ]] || exit 1
    env "$@" "$repo/dx" test sum.test.dx >|out 2>&1 || { cat out >&2; exit 1; }
  fi
  [[ -s $ENGINE_LOG ]] || { echo "$label: the command did not start Wasmtime" >&2; exit 1; }
  if [[ -n $(grep -Fvx "$expected" "$ENGINE_LOG") ]]; then
    echo "$label: expected every engine cache to be $expected" >&2
    exit 1
  fi
}

# A regular file blocks directory creation even for root.
printf 'file\n' > "$work/blocked"
expect_cache off home-file HOME="$work/blocked"
# Wasmtime on macOS keeps its cache under HOME and ignores XDG_CACHE_HOME.
blocked_xdg=off
if [[ $OSTYPE == darwin* ]]; then blocked_xdg=on; fi
expect_cache "$blocked_xdg" cache-file HOME="$work/home" XDG_CACHE_HOME="$work/blocked/cache"
expect_cache off relative-home HOME=relative
[[ ! -e relative ]] || exit 1
expect_cache off opt-out HOME="$work/home" DX_WASMTIME_CACHE=0
# Stop the helper build at its first engine process, before it can publish anything.
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  rm -f -- "$ENGINE_LOG"
  if ENGINE=$(type -P false) DX_WASMTIME_CACHE=0 "$repo/tools/test-host.sh" 2>|err; then exit 1; fi
  [[ -s $ENGINE_LOG && -z $(grep -Fvx off "$ENGINE_LOG") ]] || {
    echo 'The test host build must follow the engine cache choice' >&2
    cat err >&2
    exit 1
  }
fi
if [[ $OSTYPE == linux* ]]; then
  ln -s missing "$work/home/dangling"
  expect_cache off dangling-parent HOME="$work/home" XDG_CACHE_HOME="$work/home/dangling/cache"
  mkdir "$work/home/linked"
  ln -s ../missing "$work/home/linked/wasmtime"
  expect_cache off dangling-cache HOME="$work/home" XDG_CACHE_HOME="$work/home/linked"
  [[ ! -e $work/home/missing ]] || exit 1
  # Wasmtime creates missing parents and accepts an existing read-only directory.
  expect_cache on missing-parents HOME="$work/home" XDG_CACHE_HOME="$work/home/new/cache"
  mkdir -p "$work/read-only/wasmtime"
  chmod 555 "$work/read-only" "$work/read-only/wasmtime"
  expect_cache on read-only HOME="$work/home" XDG_CACHE_HOME="$work/read-only"
  chmod 755 "$work/read-only" "$work/read-only/wasmtime"
fi
echo 'Engine cache passed'
