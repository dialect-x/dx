#!/usr/bin/env bash
# Compares actual trap frames with the disassembled instructions and their source positions.
set -euCo pipefail
tests=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
source "$tests/commands/binary.sh"
fixture=$tests/fixtures/source-map
repo=$(cd -P -- "${1:-$tests/..}" && pwd)
if [[ -n ${TMPDIR-} && $TMPDIR != /* ]]; then export TMPDIR=$PWD/$TMPDIR; fi
if [[ -n ${DX_COMPILER-} && $DX_COMPILER != /* ]]; then export DX_COMPILER=$PWD/$DX_COMPILER; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-arithmetic-map-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
export DX_CACHE_DIR=$PWD/cache
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x $repo/lib/build-host ]]; then
  mkdir bin
  printf '%s\n' '#!/bin/sh' 'echo "Unexpected Node fallback" >&2' 'exit 97' >bin/node
  chmod +x bin/node
  export PATH=$PWD/bin:$PATH
fi
dx=$repo/dx
file=$PWD/main.dx
# Shared memories need explicit bounds checks to deliver ordinary traps.
features=(-O signals-based-traps=n -W gc=y,function-references=y,tail-call=y,threads=y,shared-memory=y,memory64=y,multi-memory=y)
check=(wasmtime run -W gc=y,function-references=y,tail-call=y --dir . check.wasm)
"$dx" build "$fixture/arithmetic.dx" -o check.wasm
"${check[@]}" generate
wasm-tools parse oracle.wat -o oracle.wasm

frame() {
  [[ $log =~ $'\n'[[:blank:]]+"$1:"[[:blank:]]+"$2 - " ]] || false
}

# Execute trapping calls separately so a failed invocation retains its own backtrace.
failures() {
  local log status target
  local -a row request
  while read -r -a row; do
    request=(--invoke "${row[3]}" mapped.wasm "${row[@]:4}")
    if [[ ${row[3]} == narrow ]]; then
      case ${row[4]} in
        42) target=nonnull ;;
        null) target=none ;;
        *) exit 1 ;;
      esac
      request=(--preload subject=mapped.wasm --invoke "$target" "$fixture/narrow.wat")
    fi
    status=0
    wasmtime run "${features[@]}" "${request[@]}" </dev/null >|trap.log 2>&1 || status=$?
    log=$(<trap.log)
    if [[ $status == 0 || $log != *'wasm trap:'* ]] || ! frame "${row[0]}" "${row[1]}" ||
       { [[ ${row[2]} != - ]] && ! frame 0 "${row[2]}"; }; then
      printf 'Wrong trap for %s\n%s\n' "${row[*]}" "$log" >&2
      exit 1
    fi
  done <traps
}

mapped() {
  "$dx" build "$file" --source-map -o "$PWD/mapped.wasm"
  wasm-tools print --print-offsets mapped.wasm -o listing.wat
  "${check[@]}" "$1"
  {
    binary_module mapped '$subject'
    if [[ $1 == arithmetic ]]; then binary_module oracle '$reference'; fi
    cat returns.wast
  } >"$1.wast"
  wasmtime wast "${features[@]}" "$1.wast"
  failures
  mv returns.wast "$1.returns"
  mv traps "$1.traps"
}

locate() {
  local input=$1 wanted=$2 status=0
  shift 2
  "$dx" locate "$@" <"$input" >|out 2>|err || status=$?
  if [[ $status != "$wanted" ]]; then
    printf 'Expected locate status %s, got %s for %s\n' "$wanted" "$status" "$input" >&2
    cat err >&2
    exit 1
  fi
  if (( wanted )); then cmp /dev/null out; cat err
  else cmp /dev/null err; cat out
  fi
}

plain() {
  "$dx" build "$file" -o "$PWD/plain.wasm"
  wasm-tools strip -d '^(name|sourceMappingURL)$' mapped.wasm | cmp plain.wasm -
}

mapped arithmetic
"$dx" locate --help >help
grep -Fq '0x-prefixed byte offset' help
read -r -a offsets <<<"$(<offsets)"
locate map 0 "${offsets[@]}" | cmp sites -
locate gap 0 1 0 0X7FFFFFFF | cmp - <(printf 'unmapped\nmain.dx:1:1\nunmapped\n')
locate incomplete 1 0 | cmp - <(printf 'locate: invalid mappings at UTF-16 offset 7\n')
locate unknown 1 0 1 | cmp - <(printf 'locate: unknown source index 1\n')
locate map 2 0x80000000 | cmp - <(printf 'locate: invalid offset 0x80000000\n')
locate long 0 20001 20000 | cmp - <(printf 'unmapped\nmain.dx:1:20001\n')
plain
"$dx" build "$file" --format wat -o "$PWD/plain.wat"
if grep -Fq 'dx.trap' plain.wat; then exit 1; fi

cp next "$file"
mapped wide
read -r -a offsets <<<"$(<wide-offsets)"
locate wide-map 0 "${offsets[@]}" | cmp wide-sites -
plain
echo 'Mapped traps match disassembled instruction offsets'
