source "$work/recovery.sh"
build_checker hint.dx call.dx
check_hints=("${engine[@]}" --dir "$work::." "$work/check.wasm")
cp "$fixtures"/{conditional,separate,folded,unconditional,nested,indirect,multiple}.dx "$fixtures/targets.wat" "$work/"
"${check_hints[@]}" generate >"$work/plain.dx"
compile_recovered conditional separate folded unconditional plain nested indirect multiple chain late imported ignored unhinted
cmp "$work/ignored.wasm" "$work/unhinted.wasm"
for name in countdown predicates; do wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"; done
for name in targets bad-target-{0..4}; do wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"; done

# Wasmtime limits modules to 100 tables and executes the recovered module in calls.sh.
wasm-tools parse "$work/padded-table.wat" -o "$work/padded.wasm"
wasm-tools validate "$work/padded.wasm"
if command -v wasm-opt >/dev/null && [[ $(wasm-opt --help) == *--fuzz-exec-before* ]]; then
  wasm-opt "$work/padded.wasm" --all-features --fuzz-exec-before --quiet -o /dev/null >"$work/padded.log"
  grep -Fx '[fuzz-exec] note result: run => 42' "$work/padded.log" >/dev/null
fi

predicates=(numeric reference ordinary reversed)
modules=(conditional separate unconditional countdown nested indirect multiple targets)
singles=(padded chain late imported)
for name in "${modules[@]}"; do recover_source "$name" "$name-first"; done
for name in "${predicates[@]}"; do recover_source predicates "$name-first" "$name"; done
for name in "${singles[@]}"; do recover_source "$name" "$name-first" run; done
recover_source targets targets-one run
for name in bad-target-{0..4}; do recover_source "$name" "$name" run; done
compile_recovered "${modules[@]/%/-first}" "${predicates[@]/%/-first}" "${singles[@]/%/-first}" targets-one
recover_source unconditional-first unconditional-again
for name in "${predicates[@]}"; do recover_source "$name-first" "$name-again" "$name"; done
compile_recovered unconditional-again "${predicates[@]/%/-again}"
for name in unconditional "${predicates[@]}"; do cmp "$work/$name-first.wasm" "$work/$name-again.wasm"; done
for name in unconditional unconditional-first; do wasm-tools print "$work/$name.wasm" >"$work/$name.wat"; done
"${check_hints[@]}"

{
  source "$fixtures/calls.sh"
  binary_module folded
  echo '(assert_return (invoke "run") (i32.const 42))'
  for suffix in '' -first; do
    binary_module "conditional$suffix"
    cat <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 42))
(assert_return (invoke "run" (i32.const 1)) (i32.const 7))
(assert_return (invoke "run" (i32.const 2)) (i32.const 9))
(assert_return (invoke "run" (i32.const 3)) (i32.const 3))
WAST
    binary_module "separate$suffix"
    for name in directed frequent; do
      echo "(assert_return (invoke \"$name\" (i32.const 0)) (i32.const 1))"
      echo "(assert_return (invoke \"$name\" (i32.const 1)) (i32.const 0))"
    done
    binary_module "unconditional$suffix"
    echo '(assert_return (invoke "run") (i32.const 7))'
    binary_module "countdown$suffix"
    echo '(assert_return (invoke "run" (i32.const 4)) (i32.const 0))'
    binary_module "nested$suffix"
    echo '(assert_return (invoke "run") (i32.const 3))'
    for name in "${predicates[@]}"; do
      if [[ -z $suffix ]]; then binary_module predicates; else binary_module "$name-first"; fi
      case $name in
        numeric)
          echo '(assert_return (invoke "numeric" (i32.const 1) (i32.const 1)) (i32.const 1))'
          echo '(assert_return (invoke "numeric" (i32.const 2) (i32.const 3)) (i32.const 0))' ;;
        reference) cat "$fixtures/reference.wast" ;;
        ordinary|reversed)
          echo "(assert_return (invoke \"$name\" (i32.const -1)) (i32.const 1))"
          echo "(assert_return (invoke \"$name\" (i32.const 0)) (i32.const 0))"
          echo "(assert_return (invoke \"$name\" (i32.const 42)) (i32.const 1))" ;;
      esac
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
