# Supply one function for both imports to test each mismatched signature separately.
wrong_import() {
  local type=$1 name=plain
  if [[ $type == cb ]]; then name=read; fi
  printf '%s\n' '(module
    (rec (type $box (struct (field (ref $cb)))) (type $cb (func (result externref))))
    (type $plain (func (result externref)))
    (import "library" "'"$name"'" (func $value (type $'"$type"')))
    (export "read" (func $value))
    (export "plain" (func $value)))
  (register "lib")
  (assert_unlinkable'
  binary_module "$2"
  echo '"incompatible import type")'
}
wasm-tools parse "$fixtures/imports.wat" -o "$work/imports.wasm"
for choice in full run again; do
  request=(imports "imports-$choice")
  if [[ $choice != full ]]; then request+=("$choice"); fi
  recover "${request[@]}"
  for module in imports "imports-$choice"; do
    if [[ $choice == full ]]; then inspect stored "$module.wasm"
    elif [[ $choice == again ]]; then inspect identity "$module.wasm" read; fi
    {
      cat "$fixtures/library.wast"
      wrong_import plain "$module"
      if [[ $choice != again ]]; then wrong_import cb "$module"; fi
      echo '(register "lib" $library)'
      binary_module "$module"
      if [[ $choice != again ]]; then
        echo '(assert_return (invoke "run") (ref.extern 19))'
        echo '(assert_return (invoke $env "calls") (i32.const 21))'
      fi
      if [[ $choice == full ]]; then
        echo '(assert_return (invoke "dispatch") (ref.extern 19))'
        echo '(assert_trap (invoke "wrong") "indirect call type mismatch")'
        echo '(assert_return (invoke $env "calls") (i32.const 211))'
      fi
    } >>"$work/check.wast"
  done
done
