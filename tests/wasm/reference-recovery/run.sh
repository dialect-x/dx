source "$work/recovery.sh"
build_checker
"${engine[@]}" "$work/check.wasm" >"$work/invalid"
while IFS='|' read -r name index wat; do
  echo "$wat" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  echo "unsupported operand type at instruction $index" | cmp - "$work/$name.err"
done <"$work/invalid"

for mode in required nullable; do
  if [[ $mode == required ]]; then
    type='(ref extern)'
    name='extern/T'
  else
    type=externref
    name='(Nullable extern/T)'
  fi
  wasm-tools parse - -o "$work/$mode-host.wasm" <<WAT
(module (func (export "echo") (param $type) (result $type) local.get 0))
WAT
  wasm-tools parse - -o "$work/$mode-client.wasm" <<WAT
(module
  (import "host" "echo" (func \$echo (param $type) (result $type)))
  (func (export "relay") (param $type) (result $type) local.get 0 call \$echo))
WAT
  recover_source "$mode-host" "$mode-echo" echo
  recover_source "$mode-client" "$mode-relay"
  grep -Fq "] $name" "$work/$mode-echo.dx"
  grep -Fq "\"echo\" [$name] $name" "$work/$mode-relay.dx"
done
for module in storage convert; do
  wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
  recover_source "$module" "$module-all"
done
compile_recovered {required,nullable}-{echo,relay} storage-all convert-all

{
  for mode in required nullable; do
    for host in "$mode-host" "$mode-echo"; do
      for client in "$mode-client" "$mode-relay"; do
        binary_module "$host"
        echo '(register "host")'
        binary_module "$client"
        echo '(assert_return (invoke "relay" (ref.extern 3)) (ref.extern 3))'
        if [[ $mode == nullable ]]; then
          echo '(assert_return (invoke "relay" (ref.null extern)) (ref.null extern))'
        fi
      done
    done
  done
  for module in storage storage-all; do
    binary_module "$module" '$storage'
    cat "$fixtures/storage.wast"
  done
  for module in convert convert-all; do
    binary_module "$module"
    cat "$fixtures/convert.wast"
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"
