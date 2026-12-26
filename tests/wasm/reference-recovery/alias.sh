# Checks invalid aliases through both the global and the function that reads it.
reject_aliases() {
  local name declaration message
  while IFS='|' read -r name declaration message; do
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $declaration
  (global \$alias (export "alias") (ref eq) (global.get \$src))
  (func (export "value") (result (ref eq)) global.get \$alias))
WAT
    reject_recovery "$name" value
    echo "$message" | cmp - "$work/$name.err"
    expect_failure "$name" "$message" alias
  done <<'CASES'
mutable|(global $src (mut eqref) (ref.null eq))|expected an immutable global at index 0
imported|(import "m" "seed" (global $src (mut eqref)))|expected an immutable global at index 0
nullable-alias|(global $src eqref (ref.null eq))|unsupported global type at index 0
CASES
}

alias_names=(record empty integer null-integer struct array live)
prepare_aliases() {
  local name type initial shape
  reject_aliases
  cp "$fixtures/message.dx" "$work/"
  for name in record empty; do
    type=structref
    if [[ $name == record ]]; then type='(ref struct)'; fi
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (import "m" "seed" (global \$seed $type))
  (global \$alias $type (global.get \$seed))
  (global \$slot (mut eqref) (global.get \$alias))
  (func (export "swap") (param eqref) (result eqref)
    global.get \$slot local.get 0 global.set \$slot))
WAT
    queue_recovery "$name" "$name-one" swap
  done
  for name in integer null-integer; do
    initial='(ref.i31 (i32.const -5))'
    if [[ $name == null-integer ]]; then initial='(ref.null i31)'; fi
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (global \$packed i31ref $initial)
  (global \$alias eqref (global.get \$packed))
  (func (export "value") (result eqref) global.get \$alias))
WAT
    queue_recovery "$name" "$name-one" value
  done
  # A concrete null initializer must preserve the abstract declared type.
  for name in struct array; do
    shape='(struct)'
    if [[ $name == array ]]; then shape='(array i32)'; fi
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$concrete $shape)
  (global \$seed (ref null $name) (ref.null \$concrete))
  (global \$alias eqref (global.get \$seed))
  (func (export "value") (result eqref) global.get \$alias))
WAT
    queue_recovery "$name" "$name-one" value
  done
  wasm-tools parse - -o "$work/live.wasm" <<'WAT'
(module
  (import "m" "slot" (global $slot (mut structref)))
  (func (export "swap") (param structref) (result structref)
    global.get $slot local.get 0 global.set $slot))
WAT
  queue_recovery live live-one swap
}

alias_checks() {
  local name module
  binary_module message
  cat "$fixtures/message.wast"
  for name in "${alias_names[@]}"; do
    case $name in
      record) echo '(module (type $s (struct)) (global (export "seed") (ref struct) (struct.new $s)))' ;;
      empty) echo '(module (global (export "seed") structref (ref.null struct)))' ;;
      live) echo '(module $host (global (export "slot") (mut structref) (ref.null struct)))' ;;
    esac
    case $name in record|empty|live) echo '(register "m")' ;; esac
    for module in "$name" "$name-one"; do
      binary_module "$module"
      case $name in
        record|empty) cat "$fixtures/alias.wast" ;;
        live) cat "$fixtures/live.wast" ;;
        integer)
          cat <<'WAST'
(register "integer")
(module
  (import "integer" "value" (func $value (result eqref)))
  (func (export "read") (result i32) call $value ref.cast (ref i31) i31.get_s))
(assert_return (invoke "read") (i32.const -5))
WAST
          ;;
        *) echo '(assert_return (invoke "value") (ref.null none))' ;;
      esac
    done
  done
}
