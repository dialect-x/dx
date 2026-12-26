prepare_record_globals() {
  local state initializer name index declaration
  local global_types='(type $point (struct (field i32)))
  (type $step (func (param (ref $point)) (result i32)))
  (type $copy (func (param (ref $point)) (result i32)))'
  wasm-tools parse -o "$work/record-global-client.wasm" <<WAT
(module $global_types
  (import "host" "slot" (global \$slot (mut (ref null \$step))))
  (func \$inc (type \$copy) local.get 0 struct.get \$point 0 i32.const 1 i32.add)
  (elem declare func \$inc)
  (func (export "set") ref.func \$inc global.set \$slot)
  (func (export "run") (result i32)
    i32.const 41 struct.new \$point global.get \$slot call_ref \$step))
WAT
  queue_recovery record-global-client record-global-client-all
  pending+=(record-global-client-all)
  wasm-tools parse -o "$work/record-global-wrong.wasm" <<'WAT'
(module
  (type $point (struct (field i64)))
  (type $step (func (param (ref $point)) (result i32)))
  (import "host" "slot" (global (mut (ref null $step)))))
WAT
  for state in null function; do
    case $state in
      null) initializer='ref.null $copy' ;;
      function) initializer='ref.func $read' ;;
    esac
    name=record-global-$state
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $global_types
  (func \$read (type \$copy) local.get 0 struct.get \$point 0)
  (global \$seed (ref null \$step) ($initializer))
  (global (export "slot") (mut (ref null \$copy)) (global.get \$seed))
  (func (export "other") (result i32) i32.const 0))
WAT
    recover_source "$name" "$name-slot" slot
    if grep -Fq '"other"' "$work/$name-slot.dx"; then
      echo "Unexpected export in $name-slot.dx" >&2
      exit 1
    fi
    queue_recovery "$name" "$name-all"
    pending+=("$name-slot" "$name-all")
  done

  while IFS='|' read -r name index declaration; do
    name=record-global-bad-$name
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $global_types
  (type \$other (struct (field i64)))
  (type \$wide (func (param (ref \$other)) (result i32)))
  (func \$wrong (type \$wide) i32.const 1)
  $declaration)
WAT
    reject_recovery "$name" bad
    printf 'unsupported global type at index %s\n' "$index" | cmp - "$work/$name.err"
    expect_failure "$name" "unsupported global type at index $index"
  done <<'CASES'
non-null|0|(global (export "bad") (ref $step) (ref.null $copy))
null-type|0|(global (export "bad") (ref null $step) (ref.null $wide))
function-type|0|(global (export "bad") (ref null $step) (ref.func $wrong))
global-type|1|(global (ref null $wide) (ref.null $wide)) (global (export "bad") (ref null $step) (global.get 0))
mutable-source|1|(global (mut (ref null $step)) (ref.null $step)) (global (export "bad") (ref null $step) (global.get 0))
CASES
}

check_record_globals() {
  local state suffix client trap
  for state in null function; do
    for suffix in '' -slot -all; do
      for client in record-global-client record-global-client-all; do
        # Instantiate a fresh provider for each client before it writes the slot.
        binary_module "record-global-$state$suffix"
        echo '(register "host")'
        echo '(assert_unlinkable'
        binary_module record-global-wrong
        echo '"incompatible import type")'
        binary_module "$client"
        if [[ $state == null ]]; then
          # Recovery inserts ref.as_non_null before the indirect reference call.
          trap='null function reference'
          if [[ $client == record-global-client-all ]]; then trap='null reference'; fi
          printf '(assert_trap (invoke "run") "%s")\n' "$trap"
        else
          echo '(assert_return (invoke "run") (i32.const 41))'
        fi
        echo '(assert_return (invoke "set"))'
        echo '(assert_return (invoke "run") (i32.const 42))'
      done
    done
  done
}
