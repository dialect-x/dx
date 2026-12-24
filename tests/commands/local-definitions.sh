#!/usr/bin/env bash
# Checks types and declaration locations in the resident checker and standalone command.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx definitions.XXXXXXXX")
pid=
cleanup() {
  if [[ $pid ]]; then
    exec 3>&- 4<&-
    kill "$pid" 2>/dev/null || :
    wait "$pid" || :
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
work=$(cd "$work" && pwd -P)
./dx build --compiler "$compiler" tests/fixtures/local-definitions.dx -o "$work/query.wasm"
query=(wasmtime run -W gc=y,function-references=y,tail-call=y "$work/query.wasm")
standalone() {
  local status=0
  ./dx "$@" 2>|"$work/diagnostic" || status=$?
  if (( status != 0 )) || [[ -s $work/diagnostic ]]; then
    cat "$work/diagnostic" >&2
    exit 1
  fi
}
# Rewrite the same file between groups and wait for each reply before sending the next request.
start_checker() {
  ./dx check --compiler "$compiler" --stdio "$entry" <"$work/input" >"$work/output" &
  pid=$!
  exec 3>"$work/input" 4<"$work/output"
}
stop_checker() {
  exec 3>&-
  cat <&4 >|"$work/extra"
  exec 4<&-
  wait "$pid"
  pid=
  [[ ! -s $work/extra ]] || { cat "$work/extra" >&2; exit 1; }
}
check_session() {
  local name=$1 count=$2 request reply
  "${query[@]}" "$name" source >|"$entry"
  "${query[@]}" "$name" expected "${3:-$entry}" >"$work/$name.expected"
  [[ $(wc -l <"$work/$name.expected") == "$count" ]]
  "${query[@]}" "$name" requests >"$work/$name.requests"
  if [[ ! $pid ]]; then start_checker; fi
  while IFS= read -r request; do
    printf '%s\n' "$request" >&3
    if ! IFS= read -r -t 20 reply <&4; then
      echo "Missing checker reply for $name $request" >&2
      exit 1
    fi
    printf '%s\n' "$reply"
  done <"$work/$name.requests" >"$work/$name.actual"
  diff -u "$work/$name.expected" "$work/$name.actual"
}
mkfifo "$work/input" "$work/output"
entry=$work/holeFile.dx
check_session holes 7
stop_checker

entry=$work/sample.dx
check_session functions 16
standalone type --compiler "$compiler" "$entry" 12 5 >"$work/effects"
printf '%s\n' '(-> (-> bool/T bool/T :effects [(row 0)]) bool/T :effects [(row 0)])' | cmp - "$work/effects"
standalone type --compiler "$compiler" "$entry" 7 18 >"$work/generic"
printf '%s\n' '(-> i32/T bool/T (p/T i32/T bool/T))' | cmp - "$work/generic"
check_session local 11
check_session enum 7
column=$("${query[@]}" enum column)
standalone type --compiler "$compiler" "$entry" 2 "$column" >"$work/type"
printf '%s\n' '(-> bool/T i32/T Answer)' | cmp - "$work/type"
check_session defaults 6 "$(pwd -P)/std/option.dx" <std/option.dx
check_session fields 21

for module in left right; do
  "${query[@]}" "$module" source >"$work/$module.dx"
done
check_session uses 12 "$work"
# Following an alias stops at its declaration before entering the imported module.
standalone definition --compiler "$compiler" "$entry" 4 14 >"$work/alias"
printf '%s:3:13\n' "$entry" | cmp - "$work/alias"
column=$("${query[@]}" uses column)
standalone definition --compiler "$compiler" "$entry" 5 "$column" >"$work/field"
printf '%s:1:13\n' "$work/right.dx" | cmp - "$work/field"
check_session annotations 9 "$work"

# The same signature appears on a different line in each imported module.
for module in left right; do
  "${query[@]}" traits "$module" >|"$work/$module.dx"
done
check_session traits 12 "$work"
standalone definition --compiler "$compiler" "$entry" 5 7 >"$work/impl"
printf '%s:3:16\n' "$entry" | cmp - "$work/impl"
stop_checker

entry=$work/inline.dx
check_session inline 4
stop_checker
lookup=(wasmtime run -W gc=y,function-references=y,tail-call=y "$compiler")
"${query[@]}" inline expected '<stdin>' >"$work/stdin.expected"
{
  "${lookup[@]}" --from client fn x/id <"$work/inline.dx"
  "${lookup[@]}" --from pkg/lib fn hidden <"$work/inline.dx"
  "${lookup[@]}" type m/T <"$work/inline.dx"
  "${lookup[@]}" fn m/id <"$work/inline.dx"
} >"$work/stdin.actual" 2>"$work/stdin.err"
[[ ! -s $work/stdin.err ]] || { cat "$work/stdin.err" >&2; exit 1; }
diff -u "$work/stdin.expected" "$work/stdin.actual"

reject_lookup() {
  local expected=$1 status=0
  shift
  "${lookup[@]}" "$@" >|"$work/rejected.out" 2>|"$work/rejected.err" || status=$?
  [[ $status == 1 && ! -s $work/rejected.out ]]
  printf '%s\n' "$expected" | cmp - "$work/rejected.err"
}
reject_lookup 'private function m/hidden' fn m/hidden <"$work/inline.dx"
reject_lookup 'unknown function x/id' fn x/id <"$work/inline.dx"
printf '%s' '(import other)' | reject_lookup 'namespace unavailable in input: other' fn other/id
printf '(fn f [] i32/T 0)\n(fn/private f [] i32/T 1)' | reject_lookup '<stdin>:2:13: duplicate name f' fn f
