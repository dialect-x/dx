build_driver trait-reachability/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/plan"
programs=()
invocation='(invoke "_start")'
if [[ $group == "$suite" ]]; then invocation='(invoke "main") (i32.const 0)'; fi
while read -r name reference; do
  if [[ $group == "$suite" ]]; then
    # Give module builds the same reachability root as commands.
    printf '(module/exports explicit)\n(export "main" main)\n' >>"$work/$name.dx"
  elif [[ $name == unused-integer-view ]]; then
    # Compare fresh and resident builds of the unused host callback case.
    compile_provider "$name"
    continue
  fi
  programs+=("$name")
done <"$work/plan"

if [[ $kind == --adapter ]]; then
  for name in "${programs[@]}"; do
    case $name in
      import-*|lookup|unused-lookup)
        compile_provider "$name" std/{array,ascii,bitset,bool,character,decimal,default,equal,fold,glob,hash,immutable-array,iter,list,lookup,map,option,order,pair,queue,result,semver,set,text,u16-array,utf16,vector}.dx
        ;;
      *) compile_provider "$name" ;;
    esac
  done
else
  compile_batch "${programs[@]}"
fi

{
  # Module builds retain declared host imports even when their callers are dead.
  if [[ $group == "$suite" ]]; then cat tests/wasm/trait-reachability/absent.wast; fi
  while read -r name reference; do
    if [[ $group != "$suite" && $reference != - ]]; then
      cmp "$work/$reference.wasm" "$work/$name.wasm" >&2
    fi
    binary_module "$name"
    printf '(assert_return %s)\n' "$invocation"
  done <"$work/plan"
} >"$work/reachability.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/reachability.wast"
