source "$work/recovery.sh" --batch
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
for module in storage convert field input widen; do
  wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
  queue_recovery "$module" "$module-all"
done
recover_queued
grep -Fq 'any/of-ref' "$work/widen-all.dx"
cp "$fixtures/packed.dx" "$fixtures/packed-client.dx" "$work/"
types=(eqref i31ref structref arrayref)
locals=()
for type in "${types[@]}"; do
  sed "s/eqref/$type/g" "$fixtures/local.wat" | wasm-tools parse - -o "$work/$type.wasm"
  for name in choose pick tee; do
    queue_recovery "$type" "$type-$name" "$name"
    locals+=("$type-$name")
  done
done
source "$fixtures/selection.sh"
source "$fixtures/exchange.sh"
source "$fixtures/alias.sh"
source "$fixtures/array.sh"
source "$fixtures/branch.sh"
prepare_branches
prepare_arrays
prepare_aliases
prepare_exchange
for module in channels select; do
  wasm-tools parse "$fixtures/$module.wat" -o "$work/$module.wasm"
done
queue_recovery channels select-channel channel
queue_recovery select select-choose choose
queue_recovery select select-maybe maybe
compile_recovered {required,nullable}-{echo,relay} storage-all convert-all field-all input-all widen-all packed packed-client \
  "${locals[@]}" select-{channel,choose,maybe} swap-one "${exchange_names[@]/%/-one}" \
  direct-pick reverse-pick repeat-one mixed-one message "${alias_names[@]/%/-one}" "${array_names[@]}"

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
  for module in field field-all; do
    binary_module "$module"
    cat "$fixtures/field.wast"
  done
  for module in convert convert-all; do
    binary_module "$module"
    cat "$fixtures/convert.wast"
  done
  for type in "${types[@]}"; do
    case $type in
      eqref|structref) value='struct.new $s' ;;
      arrayref) value='i32.const 3 array.new_default $a' ;;
      i31ref) value='i32.const -7 ref.i31' ;;
    esac
    for version in original recovered; do
      if [[ $version == original ]]; then binary_module "$type"; fi
      for name in choose pick tee; do
        if [[ $version == recovered ]]; then binary_module "$type-$name"; fi
        echo "(register \"$name\")"
      done
      sed -e "s/eqref/$type/g" -e 's/struct\.new \$s /'"$value"' /' "$fixtures/local.wast"
    done
  done
  selection_checks
  exchange_checks
  alias_checks
  branch_checks
  cat "$fixtures/input-host.wast"
  for suffix in "" -all; do
    binary_module "input$suffix"
    cat "$fixtures/input.wast"
    binary_module "widen$suffix"
    cat "$fixtures/widen.wast"
  done
  array_checks
  binary_module packed 'definition $packed'
  binary_module packed-client 'definition $client'
  while read -r seed expected; do
    echo "(module (global (export \"seed\") i32 (i32.const $seed)))"
    echo '(register "m")'
    echo '(module instance $guest $packed)'
    echo '(register "packed")'
    echo '(module instance $reader $client)'
    cat <<EOF
(assert_return (invoke "read") (i32.const $expected))
(assert_return (invoke "reset") (ref.null none))
(assert_return (invoke \$guest "load-current") (ref.null none))
(assert_return (invoke "save" (i32.const -7)) (i32.const -7))
(assert_return (invoke "read") (i32.const -7))
(assert_return (invoke "replace" (i32.const 42)) (i32.const 0))
(assert_return (invoke "read") (i32.const 42))
EOF
  done <<'CASES'
-1 0
1073741822 1073741823
1073741823 -1073741824
2147483647 0
CASES
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,exceptions=y "$work/check.wast"
