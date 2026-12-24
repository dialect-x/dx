#!/usr/bin/env bash
# Runs a focused group with the same generated sources for either compiler interface.
set -euCo pipefail
group=$1
kind=$2
selected=$3
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
driver=$selected
if [[ $kind == --adapter ]]; then driver=lib/dx.wasm; fi

build_driver() {
  "${engine[@]}" --dir tests/wasm::. --dir std::std "$driver" --std-preopen --entry "$1.dx" "${2-build}" >"$work/${1##*/}.wasm"
}
compile_fixture() {
  if [[ $kind == --adapter ]]; then
    "${engine[@]}" --dir "$work::." --dir std::std --preload "adapter=$selected" "$work/adapter.wasm" "$@"
  else
    "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry "$1" module
  fi
}

if [[ $kind == --adapter ]]; then build_driver adapter; fi
if [[ $group == branch-hints ]]; then
  build_driver branch-hints/check
  modules=()
  for name in plain hinted exits; do
    cp "tests/wasm/branch-hints/$name.dx" "$work/"
    compile_fixture "$name.dx" >"$work/$name.wasm"
    modules+=(--preload "$name=$work/$name.wasm")
  done
  wasm-tools print "$work/hinted.wasm" >"$work/hinted.wat"
  "${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"
  exit 0
fi
if [[ $group == module-name ]]; then
  cp tests/wasm/module-name/{named,anonymous,reader,sample}.dx "$work/"
  build_driver module-name/check
  compile_fixture reader.dx std/*.dx >"$work/reader.wasm"
  compile_fixture sample.dx >"$work/sample.wasm"
  for name in named anonymous; do
    compile_fixture "$name.dx" sample.dx >"$work/$name.wasm"
  done
  "${engine[@]}" --dir "$work::." --preload "reader=$work/reader.wasm" \
    --preload "named=$work/named.wasm" --preload "anonymous=$work/anonymous.wasm" "$work/check.wasm"
  exit 0
fi
if [[ $group == depth || $group == binding-depth ]]; then
  build_driver depth/generate
  "${engine[@]}" --dir "$work::." "$work/generate.wasm" "$group"
  build_driver depth/check-binding
  modules=()
  for name in initializers initializers-explicit handlers transfers nested; do
    if [[ $group == binding-depth ]]; then
      cp "$work/$name.dx" "$work/main.dx"
      ./dx build --compiler "$selected" "$work/main.dx" -o "$work/binding-depth.wasm"
      cp "$work/binding-depth.wasm" "$work/$name.wasm"
    else
      compile_fixture "$name.dx" >"$work/$name.wasm"
    fi
    if [[ $name != initializers-explicit ]]; then modules+=(--preload "$name=$work/$name.wasm"); fi
  done
  cmp "$work/initializers.wasm" "$work/initializers-explicit.wasm"
  "${engine[@]}" "${modules[@]}" "$work/check-binding.wasm"
  if [[ $group == binding-depth ]]; then exit 0; fi
else
  build_driver "$group/generate"
  "${engine[@]}" --dir "$work::." "$work/generate.wasm"
fi
build_driver "$group/check"
build_driver trace module
case $group in
  depth)
    modules=(--preload "test=$work/trace.wasm")
    for name in siblings applications annotations records nullable; do
      imports=()
      case $name in annotations|records) imports=(std/{pair,equal,hash,order,bool}.dx) ;; esac
      compile_fixture "$name.dx" "${imports[@]}" >"$work/$name.wasm"
      modules+=(--preload "$name=$work/$name.wasm")
    done
    compile_fixture siblings-explicit.dx >"$work/siblings-explicit.wasm"
    cmp "$work/siblings.wasm" "$work/siblings-explicit.wasm"
    "${engine[@]}" "${modules[@]}" "$work/check.wasm" ;;
  calls)
    cp tests/wasm/calls/alias.dx "$work/alias.dx"
    compile_fixture alias.dx std/{pair,equal,hash,order,bool}.dx >"$work/alias.wasm"
    modules=(--preload "test=$work/trace.wasm" --preload "alias=$work/alias.wasm")
    for name in local deep chain2 chain9 chain10 chain11; do
      compile_fixture "$name.dx" >"$work/$name.wasm"
      modules+=(--preload "$name=$work/$name.wasm")
    done
    if (( $(wc -c <"$work/local.wasm") >= 512 || $(wc -c <"$work/deep.wasm") >= 1024 )); then
      echo 'Expected counted loops for repeated calls' >&2
      exit 1
    fi
    "${engine[@]}" "${modules[@]}" "$work/check.wasm" ;;
  arithmetic)
    compile_fixture deep.dx >"$work/deep.wasm"
    compile_fixture shadow.dx math.dx >"$work/shadow.wasm"
    "${engine[@]}" --preload "test=$work/trace.wasm" --preload "deep=$work/deep.wasm" \
      --preload "shadow=$work/shadow.wasm" "$work/check.wasm"
    status=0
    compile_fixture bad.dx >"$work/output" 2>"$work/error" || status=$?
    if [[ $status != 1 || -s $work/output ]] || ! grep -Eq 'i32/T.*bool/T' "$work/error"; then
      cat "$work/error" >&2
      echo 'Expected invalid arithmetic operand diagnostic' >&2
      exit 1
    fi ;;
  *) exit 2 ;;
esac
