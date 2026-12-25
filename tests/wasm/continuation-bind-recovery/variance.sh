# Bind no arguments so the only operation that needs the target type is the bind itself.
bind_fixture() {
  local name=$1 from=$2 to=$3 types=${4-}
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $types
  (type \$from (func $from)) (type \$to (func $to))
  (type \$before (cont \$from)) (type \$after (cont \$to))
  (func (export "bind") (param (ref \$before)) local.get 0 cont.bind \$before \$after drop))
WAT
}

valid_bind() {
  local name=$1 needed=$2 generation before=$1
  shift 2
  bind_fixture "$name" "$@"
  "${validate_recovery[@]}" "$work/$name.wasm"
  for generation in 1 2; do
    recover_module "$before" "$name-$generation" bind
    before=$name-$generation
    grep -Eq "$needed" "$work/$before.dx"
    grep -Eq '\(as \(cont/T .*\) \(cont/bind p0\)\)' "$work/$before.dx"
  done
}

child='(type $step (func)) (type $base (sub (cont $step))) (type $task (sub $base (cont $step)))'
cell='(type $cell (struct (field (ref $task))))'
record_input=('(param anyref)' '(param (ref $cell))')
valid_bind child '\(cont/type/private [[:alnum:]_]+ \(FnRef \[\]\) :wasm/open :wasm/parent ' \
  "${record_input[@]}" "$child $cell"
valid_bind parent ':wasm/parent ' \
  '(param (ref $base)) (result (ref $task))' '(param (ref $task)) (result (ref $base))' "$child"
valid_bind record '\(struct/private ' "${record_input[@]}" '(type $cell (struct (field i32)))'
valid_bind named '\(cont/type/private [[:alnum:]_]+ [[:alnum:]_]+ :wasm/open\)' \
  "${record_input[@]}" '(type $step (sub (func))) (type $task (sub (cont $step))) '"$cell"
valid_bind task '\(cont/type/private ' \
  "${record_input[@]}" '(type $step (func)) (type $task (sub (cont $step))) '"$cell"
valid_bind leaf ':wasm/parent ' \
  '(param (ref $base)) (result (ref $leaf))' '(param (ref $leaf)) (result (ref $base))' \
  '(type $base (sub (func))) (type $leaf (sub final $base (func)))'

# Neither member of an unrelated recursion group can use the standalone recovery path.
bind_fixture rec-step "${record_input[@]}" '(rec (type $step (func)) (type (func))) (type $task (sub (cont $step))) '"$cell"
bind_fixture rec-task "${record_input[@]}" '(type $step (func)) (rec (type $task (sub (cont $step))) (type (func))) '"$cell"
for name in rec-step rec-task; do
  "${validate_recovery[@]}" "$work/$name.wasm"
  expect_failure "$name" 'unsupported control flow at instruction 1' bind
done

invalid_bind() {
  local name=$1
  bind_fixture "$@"
  reject_recovery "$name" bind
  grep -Fq 'type mismatch' "$work/$name.validation"
  printf '%s\n' 'unsupported operand type at instruction 1' | cmp - "$work/$name.err"
}

invalid_bind extra-input '' '(param i32)'
invalid_bind extra-result '(result i32)' '(result i32 i64)'
invalid_bind missing-result '(result i32 i64)' '(result i32)'
invalid_bind nullable-input '(param i64 (ref func) i32)' '(param i64 funcref i32)'
invalid_bind nonnull-result '(result i32 funcref i64)' '(result i32 (ref func) i64)'
invalid_bind unrelated '(result (ref $a))' '(result (ref $b))' \
  '(type $step (func)) (type $a (sub (cont $step))) (type $b (cont $step))'
invalid_bind wider '(param (ref $task))' '(param (ref $base))' "$child"
# Identical signatures in separate slots of one recursion group retain distinct identities.
invalid_bind distinct '(result (ref $a))' '(result (ref $b))' '(rec (type $a (func)) (type $b (func)))'
