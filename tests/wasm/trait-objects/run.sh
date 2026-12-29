build_checker
build_trace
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
      echo '(export/fn bad [(x T)] i32/T (method r/Read current x))' >>"$work/store/count.dx"
      reject_fixture "unknown trait 'r/Read'" "${inputs[@]}"
    fi
  )
  modules+=(--preload "$name=$work/$name.wasm")
done
"${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"
reject_object() {
  local file="$1.dx"
  printf '(export/trait/object Read %s)\n%s\n(export/fn run [] i32/T 42)\n' "$2" "${4-}" >"$work/$file"
  reject_fixture "$3" "$file"
}
reject_object collision ':type Read :pack of (read [Self] i32/T)' 'the trait and packed type need distinct names'
reject_object missing ':type T :pack of' 'expected :type and :pack names'
reject_object result ':type T :pack of (copy [Self] (array/T Self))' 'Self is only allowed as the first object method parameter'
reject_object parameter ':type T :pack of (same [Self Self] bool/T)' 'Self is only allowed as the first object method parameter'
reject_object generic ':type T :pack of ((map A) [Self A] A)' 'generic methods cannot be packed'
reject_object static ':type T :pack of (make [] i32/T :static)' 'static methods cannot be packed'
reject_object associated ':type T :pack of (type Item) (read [Self] Item)' 'associated types cannot be packed'
reject_object implementation ':type T :pack of (read [Self] i32/T)' 'requires bool/T to implement Read' '(export/fn bad [] T (of true))'
