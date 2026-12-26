source "$work/recovery.sh" --batch
build_checker
source "$fixtures/fields.sh"
"${engine[@]}" --dir "$work::." "$work/check.wasm"
for file in "$fixtures/"*.wat "$work/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  if [[ $name == invalid-array.wat ]]; then
    expect_invalid invalid-array "$signature" run
  elif [[ $name == depth-64.wat ]]; then
    expect_invalid depth-64 'unsupported function signature or mismatched tail call results' up
  else
    wasm-tools validate "$work/${name%.wat}.wasm"
  fi
done

count_forms() {
  local actual
  actual=$(grep -Fo "$2" "$work/$1.dx" | wc -l) || true
  if [[ $actual != "$3" ]]; then
    echo "Expected $3 occurrences of '$2' in $1.dx, found $actual" >&2
    exit 1
  fi
}

cp "$fixtures/"*-direct.dx "$work/"
for name in parent ancestor; do
  # Stop before the first reader to exercise a constructor with no explicit parent use.
  sed '/^(fn make /q' "$fixtures/$name-direct.dx" >"$work/$name-only.dx"
  queue_recovery "$name" "$name-make" make
done
groups=(open exception self packed parent ancestor duplicates recursive refined)
for name in "${groups[@]}"; do queue_recovery "$name" "$name-all"; done
queue_recovery open open-read read
queue_recovery open open-make make
queue_recovery depth-63 up up
recover_queued
count_forms up ':wasm/parent ' 63
count_forms open-all ':wasm/open' 1
count_forms open-all '(struct ' 2
count_forms parent-all ':wasm/parent ' 2
count_forms parent-make ':wasm/open' 1
count_forms parent-make ':wasm/parent ' 1
count_forms duplicates-all '(struct ' 3
count_forms ancestor-all ':wasm/open :wasm/parent ' 2
count_forms ancestor-make ':wasm/open' 2
count_forms ancestor-make ':wasm/parent ' 2
count_forms recursive-all '(struct ' 2
prepare_fields
compile_recovered "${fields[@]/%/-all}" "${arrays[@]/%/-read}" chain-all nested-run callback-run graph-direct visitor-direct \
  "${groups[@]/%/-all}" open-read open-make up {parent,ancestor}-{only,make,direct} recursive-direct
for name in parent ancestor recursive refined "${fields[@]}"; do queue_recovery "$name-all" "$name-again"; done
compile_recovered {parent,ancestor,recursive,refined}-again "${fields[@]/%/-again}"

{
  check_fields
  binary_module child
  echo '(register "child")'
  for method in make read; do
    binary_module "open-$method"
    echo "(register \"single-$method\")"
  done
  for name in "${groups[@]}"; do
    readers=("$name" "$name-all")
    case $name in
      parent|recursive) readers+=("$name-again" "$name-direct") ;;
      ancestor|refined) readers+=("$name-again") ;;
    esac
    makers=("${readers[@]}")
    case $name in
      ancestor) makers+=(ancestor-direct ancestor-only ancestor-make) ;;
      parent) makers+=(parent-only parent-make) ;;
    esac
    for module in "${makers[@]}"; do binary_module "$module" "\$$module"; done
    if [[ $name == ancestor ]]; then
      echo '(register "original" $ancestor) (register "direct" $ancestor-direct)'
    fi
    client="$fixtures/$name.wast"
    if [[ ! -f $client ]]; then client="$work/$name.wast"; fi
    for make in "${makers[@]}"; do
      echo "(register \"make\" \$$make)"
      for use in "${readers[@]}"; do
        echo "(register \"use\" \$$use)"
        cat "$client"
      done
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/check.wast"
