source "$work/recovery.sh"
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"
for file in "$fixtures/"*.wat "$work/"*.wat; do
  name=${file##*/}
  wasm-tools parse "$file" -o "$work/${name%.wat}.wasm"
  wasm-tools validate "$work/${name%.wat}.wasm"
done
for name in tree producer consumer hooks invoke; do recover_source "$name" "$name-all"; done
grep -Fq '(export/type tree recursive-array/T)' "$work/tree-all.dx"
grep -Fq '(export/type outer (array/T (Nullable tree)))' "$work/tree-all.dx"
for method in make put head; do recover_source tree "tree-$method" "$method"; done
for name in mutable immutable; do recover_source "$name" "$name-id" id; done
recover_source consumer again again
compile_recovered {tree,producer,consumer,hooks,invoke}-all tree-{make,put,head} mutable-id immutable-id again

incompatible() {
  echo '(assert_unlinkable'
  binary_module "$1"
  echo '"incompatible import type")'
}

{
  for name in tree tree-all selected; do
    if [[ $name != selected ]]; then binary_module "$name"; fi
    for method in make put head; do
      if [[ $name == selected ]]; then binary_module "tree-$method"; fi
      echo "(register \"$method\")"
    done
    binary_module cycle
    echo '(assert_return (invoke "cycle") (i32.const 1))'
    cat "$fixtures/tree.wast"
    if [[ $name != selected ]]; then
      cat "$fixtures/repeat.wast"
      incompatible cycle
    fi
  done
  for name in producer producer-all; do
    binary_module "$name"
    echo '(register "p")'
    binary_module again
    echo '(register "single")'
    cat "$fixtures/pair.wast"
    for client in consumer consumer-all; do
      binary_module "$client" '$api'
      echo '(register "api")'
      cat "$fixtures/boundary.wast"
      if [[ $client == consumer ]]; then
        echo '(assert_return (invoke "initial") (i32.const 511))'
      else
        echo '(assert_return (invoke "initial") (i32.const -7))'
      fi
    done
  done
  binary_module producer-all
  echo '(register "base")'
  for name in matching wrong-first wrong-second; do
    binary_module "$name"
    echo '(register "p")'
    for client in consumer consumer-all; do
      if [[ $name == matching ]]; then binary_module "$client"; else incompatible "$client"; fi
    done
  done
  for name in hooks hooks-all; do
    binary_module "$name"
    echo '(register "hooks")'
    for client in invoke invoke-all; do
      binary_module "$client"
      echo '(assert_return (invoke "run" (i32.const 0)) (i32.const 42))'
      echo '(assert_trap (invoke "run" (i32.const 1)) "null function reference")'
    done
  done
  for name in mutable immutable; do
    for version in "$name" "$name-id"; do
      binary_module "$version"
      echo '(register "lib")'
      binary_module "$name-client"
      echo '(assert_return (invoke "size") (i32.const 7))'
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/check.wast"

cases=0
while IFS='|' read -r message slot body; do
  if [[ $slot == outer ]]; then
    types='(type $tree (array (mut (ref null $tree)))) (type $outer (array (mut (ref null $tree))))'
    params='(param (ref $tree) (ref $outer))'
  else
    types="(type \$a (array $slot))"
    params='(param (ref $a))'
  fi
  wasm-tools parse -o "$work/bad-$cases.wasm" <<<"(module $types (func (export \"bad\") $params $body))"
  expect_invalid "bad-$cases" "$message" bad
  cases=$((cases + 1))
done <"$fixtures/invalid.txt"
test "$cases" = 11
