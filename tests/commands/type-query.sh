#!/usr/bin/env bash
# Checks project type and definition queries across entry and dependency revisions.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
repo=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/dx types.XXXXXXXX")
source tests/commands/query-fixture.sh
source tests/commands/type-cli.sh
./dx build --compiler "$compiler" tests/fixtures/type-query.dx -o "$work/fixture.wasm"
cd "$work"
export DX_COMPILER=$compiler
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
mkdir -p project/src/pkg
"${engine[@]}" --dir . fixture.wasm "$work"
# Keep sample diagnostics independent of the map and project edits.
mkdir sample
mv sample.dx sample/
type_sample &
sample_pid=$!
finish() {
  wait "$sample_pid" || :
  cleanup
}
trap finish EXIT
type_map

entry=$work/consumer.dx
start_checker
ask type map-type type 2 50
project=$work/project
app=$project/src/app.dx
branch=$project/src/pkg/branch.dx
printf '%s\0wasi\0\0' "$project" >directory
printf '\0' >empty

# Use a fresh compiler instance for every lookup.
lookup() {
  local access=$1 expected=$2 status=0
  shift 2
  local args=(--entry src/app.dx "$@") grants=()
  if [[ $access == project ]]; then
    grants=(--dir "$project::.")
  fi
  "${engine[@]}" -O gc-heap-initial-size=134217728 ${grants[@]+"${grants[@]}"} "$compiler" "${args[@]}" \
    </dev/null >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat err >&2; exit 1; fi
  if (( status )); then test ! -s out; else test ! -s err; fi
}

# Check the first two probes independently with and without a directory preopen.
probe() {
  local host=$1 config=$2 expected=$3 status=0
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x $repo/lib/$host ]]; then
    "$repo/lib/$host" --entry src/app.dx fn x/id 3<"$compiler" 4>/dev/null 5<"$config" \
      </dev/null >|embedded.out 2>|embedded.err || status=$?
    [[ $status == "$expected" ]] || exit 1
    cmp out embedded.out
    cmp err embedded.err
  fi
}

unavailable() {
  lookup empty 1 fn x/id
  grep -Fq 'cannot read file' err
}

position() {
  ask definition "$1.json" definition 2 "$2"
  lookup project 0 fn "$3"
  cmp "$1" out
}

unavailable
probe clock-host empty 1
lookup project 0 fn x/id
probe read-host directory 0
cmp leaf out
stop_session
entry=$app
start_checker
position leaf 19 x/id
position branch 25 b/go
lookup project 0 --from pkg/branch fn l/id
cmp leaf out
cp private "$app"
reject 1 'x/secret' definition --compiler "$compiler" "$app" 2 19
lookup project 1 fn x/secret
printf 'private function x/secret\n' | cmp - err
unavailable
cp rebound "$app"
position other 19 x/id
cp cycle project/src/leaf.dx
position branch 25 b/go
cp namespace "$branch"
lookup project 0 --from pkg/branch fn n/inside
printf 'src/pkg/branch.dx:2:18\n' | cmp - out
cp missing "$branch"
reject 1 'absent.dx' definition --compiler "$compiler" "$app" 2 20
lookup project 1 fn x/id
printf 'src/pkg/branch.dx:2:1: src/absent.dx: not found\n' | cmp - err
cp broken "$branch"
lookup project 1 fn x/id
grep -Fq 'src/pkg/branch.dx:2:1: unclosed delimiter' err
cp invalid "$branch"
lookup project 1 fn x/id
grep -Fq 'src/pkg/branch.dx: invalid UTF-8 at byte 0' err
stop_session
wait "$sample_pid"
trap cleanup EXIT
