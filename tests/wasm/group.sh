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

reject_fixture() {
  local pattern=$1 status=0
  shift
  compile_fixture "$@" >"$work/$1.out" 2>"$work/$1.err" || status=$?
  if [[ $status != 1 || -s $work/$1.out ]] || ! grep -Eq "$pattern" "$work/$1.err"; then
    cat "$work/$1.err" >&2
    echo "Expected diagnostic matching $pattern for $1" >&2
    exit 1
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
build_checker() {
  local source
  for source in "$@"; do cp "tests/wasm/$group/$source" "$work/"; done
  # Some checkers use import syntax newer than the seed that builds the adapter client.
  if [[ $kind == --adapter ]]; then
    cp "tests/wasm/$group/check.dx" "$work/"
    compile_fixture --command check.dx "$@" std/*.dx >"$work/check.wasm"
  else
    build_driver "$group/check"
  fi
}
# Preserve the exact emitted bytes for trap assertions.
binary_module() {
  echo "(module ${2-} binary"
  od -An -v -tx1 "$work/$1.wasm" | sed 's/ /\\/g;s/^/"/;s/$/"/'
  echo ')'
}

if [[ $group == arrays ]]; then
  source tests/wasm/arrays/run.sh
  exit 0
fi
if [[ $group == utf8 ]]; then
  build_checker
  cp tests/wasm/utf8/{provider,exchange}.dx "$work/"
  compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
  compile_fixture exchange.dx std/*.dx >"$work/exchange.wasm"
  "${engine[@]}" --preload "provider=$work/provider.wasm" "$work/check.wasm"
  # Reverse the same two instances to expose state left behind by the first direction.
  exchange() {
    echo "(register \"writer\" $1) (register \"reader\" $2)"
    binary_module exchange
    for name in samples cursors invalid-text invalid-bytes; do
      echo "(assert_return (invoke \"$name\") (i32.const 1))"
    done
    echo '(assert_return (invoke "first") (i32.const 65))'
    echo '(assert_trap (invoke "malformed") "unreachable")'
    for ((start=0; start<1114112; start+=8192)); do
      echo "(assert_return (invoke \"page\" (i32.const $start)) (i32.const 1))"
    done
  }
  {
    binary_module provider '$a'
    binary_module provider '$b'
    exchange '$a' '$b'
    exchange '$b' '$a'
  } >"$work/exchange.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -O gc-heap-initial-size=134217728 "$work/exchange.wast"
  exit 0
fi
if [[ $group == text ]]; then
  build_checker distance.dx number.dx
  cp tests/wasm/text/{provider,trie,decimal}.dx "$work/"
  modules=()
  for name in provider trie decimal; do
    compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
    modules+=(--preload "$name=$work/$name.wasm")
  done
  python3 tests/decimal-reference.py | "${engine[@]}" "${modules[@]}" "$work/check.wasm"
  { binary_module provider; cat tests/wasm/text/traps.wast; } >"$work/text.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/text.wast"
  exit 0
fi
if [[ $group == iterators ]]; then
  build_checker item.dx
  cp tests/{queue-model,selection-model}.dx tests/wasm/trace.dx tests/wasm/iterators/{host,provider,vector,bad}.dx "$work/"
  reject_fixture "4:4: expected 'Item' of 'i/Cursor' to be bool/T, got i32/T" bad.dx std/*.dx
  compile_fixture host.dx trace.dx std/*.dx >"$work/host.wasm"
  compile_fixture provider.dx item.dx std/*.dx >"$work/provider.wasm"
  compile_fixture queue-model.dx std/*.dx >"$work/queue-model.wasm"
  compile_fixture selection-model.dx std/*.dx >"$work/selection-model.wasm"
  "${engine[@]}" --preload "host=$work/host.wasm" --preload "provider=$work/provider.wasm" \
    --preload "queue-model=$work/queue-model.wasm" --preload "selection-model=$work/selection-model.wasm" "$work/check.wasm"
  compile_fixture vector.dx std/*.dx >"$work/vector.wasm"
  { binary_module vector; cat tests/wasm/iterators/vector.wast; } >"$work/vector.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/vector.wast"
  exit 0
fi
if [[ $group == bytes ]]; then
  build_checker header.dx order.dx variable.dx
  cp tests/wasm/bytes/{pattern,field,leb}.dx "$work/"
  compile_fixture pattern.dx header.dx >"$work/pattern.wasm"
  compile_fixture field.dx std/*.dx >"$work/field.wasm"
  compile_fixture leb.dx std/*.dx >"$work/leb.wasm"
  {
    binary_module field
    "${engine[@]}" --preload "pattern=$work/pattern.wasm" --preload "field=$work/field.wasm" \
      --preload "leb=$work/leb.wasm" "$work/check.wasm"
  } >"$work/field.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/field.wast"
  exit 0
fi
run_provider() {
  build_checker "$@"
  cp "tests/wasm/$group/provider.dx" "$work/"
  compile_fixture provider.dx "$@" std/*.dx >"$work/$group.wasm"
  "${engine[@]}" --dir "$work::." --preload "$group=$work/$group.wasm" "$work/check.wasm"
}
case $group in
  args) run_provider; exit 0 ;;
  base64)
    cp tests/wasm/base64/{bad,traps}.dx "$work/"
    reject_fixture "argument 1 of 'codec/encode' expects byte-array/T, got text/T" bad.dx std/*.dx
    run_provider api.dx reference.dx
    compile_fixture traps.dx api.dx std/*.dx >"$work/traps.wasm"
    {
      binary_module base64
      echo '(register "base64")'
      binary_module traps
      cat tests/wasm/base64/traps.wast
    } >"$work/traps.wast"
    wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/traps.wast"
    exit 0 ;;
  trees) run_provider counter.dx; exit 0 ;;
  json) run_provider api.dx string.dx; exit 0 ;;
  jsonrpc) run_provider context.dx; exit 0 ;;
esac
if [[ $group == csv ]]; then
  build_checker
  cp tests/csv-fixture.dx "$work/"
  compile_fixture csv-fixture.dx std/*.dx >"$work/csv.wasm"
  "${engine[@]}" --preload "csv=$work/csv.wasm" "$work/check.wasm" | python3 tests/csv-reference.py
  exit 0
fi
if [[ $group == trait-objects ]]; then
  build_checker
  build_driver trace module
  modules=(--preload "host=$work/trace.wasm")
  for name in score private joint view alias generic diamond; do
    (
      root=$work
      work="$root/$name"
      cp -R "tests/wasm/trait-objects/$name" "$work"
      if [[ $kind == --adapter ]]; then cp "$root/adapter.wasm" "$work/"; fi
      inputs=(main.dx)
      for path in "$work"/*.dx "$work"/*/*.dx; do
        if [[ -f $path && $path != "$work/main.dx" ]]; then inputs+=("${path#"$work/"}"); fi
      done
      compile_fixture "${inputs[@]}" >"$root/$name.wasm"
      if [[ $name == view ]]; then
        # The parent alias in api/count stays private to that module.
        echo '(fn bad [(x T)] i32/T (method r/Read current x))' >>"$work/store/count.dx"
        reject_fixture "unknown trait 'r/Read'" "${inputs[@]}"
      fi
    )
    modules+=(--preload "$name=$work/$name.wasm")
  done
  "${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"
  reject_object() {
    local file="$1.dx"
    printf '(trait/object Read %s)\n%s\n(fn run [] i32/T 42)\n' "$2" "${4-}" >"$work/$file"
    reject_fixture "$3" "$file"
  }
  reject_object collision ':type Read :pack of (read [Self] i32/T)' 'the trait and packed type need distinct names'
  reject_object missing ':type T :pack of' 'expected :type and :pack names'
  reject_object result ':type T :pack of (copy [Self] (array/T Self))' 'Self is only allowed as the first object method parameter'
  reject_object parameter ':type T :pack of (same [Self Self] bool/T)' 'Self is only allowed as the first object method parameter'
  reject_object generic ':type T :pack of ((map A) [Self A] A)' 'generic methods cannot be packed'
  reject_object static ':type T :pack of (make [] i32/T :static)' 'static methods cannot be packed'
  reject_object associated ':type T :pack of (type Item) (read [Self] Item)' 'associated types cannot be packed'
  reject_object implementation ':type T :pack of (read [Self] i32/T)' 'requires bool/T to implement Read' '(fn bad [] T (of true))'
  exit 0
fi
if [[ $group == constants ]]; then
  build_checker
  cp tests/wasm/constants/{tables,segments,library,exceptions}.dx "$work/"
  compile_fixture tables.dx >"$work/tables.wasm"
  compile_fixture segments.dx library.dx >"$work/segments.wasm"
  compile_fixture exceptions.dx >"$work/exceptions.wasm"
  wasm-tools validate "$work/exceptions.wasm"
  for seed in 43 -1 -2147483648 1073741824 1073741825 -1073741824; do
    printf '(module (global (export "seed") i32 (i32.const %s)))\n' "$seed" >"$work/$seed.wat"
    "${engine[@]}" --preload "input=$work/$seed.wat" --preload m=tests/wasm/constants/host.wat \
      --preload "tables=$work/tables.wasm" --preload "segments=$work/segments.wasm" \
      "$work/check.wasm"
  done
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
build_checker
build_driver trace module
case $group in
  loops)
    cp tests/wasm/loops/control.dx "$work/"
    compile_fixture control.dx std/{pair,equal,hash,order,bool}.dx >"$work/control.wasm"
    for name in patterns explicit; do
      compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
    done
    cmp "$work/patterns.wasm" "$work/explicit.wasm"
    reject_fixture "'break' outside a loop" bad0.dx
    reject_fixture 'unknown loop label :missing' bad1.dx
    reject_fixture 'expected a loop label' bad2.dx
    reject_fixture 'unknown loop label :out' bad3.dx
    reject_fixture 'unknown loop label :out' bad4.dx
    reject_fixture 'unknown loop label :done' bad5.dx
    reject_fixture 'unknown block label :out' bad6.dx
    reject_fixture 'i32/T.*bool/T' bad7.dx
    "${engine[@]}" --preload "test=$work/trace.wasm" --preload host=tests/wasm/loops/host.wat \
      --preload "control=$work/control.wasm" --preload "patterns=$work/patterns.wasm" "$work/check.wasm" ;;
  booleans)
    cp tests/wasm/booleans/{operators,projected}.dx "$work/"
    for name in bindings explicit; do
      compile_fixture "$name.dx" std/{option,result,equal,hash,order,bool}.dx >"$work/$name.wasm"
    done
    cmp "$work/bindings.wasm" "$work/explicit.wasm"
    compile_fixture projected.dx >"$work/projected.wasm"
    compile_fixture operators.dx std/bool.dx >"$work/operators.wasm"
    for name in bad-and bad-or bad-not; do
      reject_fixture 'bool/T.*i32/T' "$name.dx" std/bool.dx
    done
    "${engine[@]}" --preload "test=$work/trace.wasm" --preload host=tests/wasm/booleans/host.wat \
      --preload "operators=$work/operators.wasm" --preload "projected=$work/projected.wasm" \
      --preload probe=tests/wasm/booleans/probe.wat --preload "bindings=$work/bindings.wasm" "$work/check.wasm"
    if "${engine[@]}" --invoke lazy "$work/operators.wasm" 0 >"$work/lazy.out" 2>"$work/lazy.err" ||
        ! grep -Fq 'wasm trap: wasm `unreachable` instruction executed' "$work/lazy.err"; then
      cat "$work/lazy.err" >&2
      echo 'Expected false to reach the trap' >&2
      exit 1
    fi ;;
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
    reject_fixture 'i32/T.*bool/T' bad.dx ;;
  *) exit 2 ;;
esac
