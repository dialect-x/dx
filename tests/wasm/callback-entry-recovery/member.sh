prepare_members() {
  local row rows callbacks copy name types
  row='(type $row (struct (field (mut (ref $visit))) (field i32)))'
  rows='(type $rows (array (mut (ref null $row))))'
  callbacks='(type $visit (func (param (ref $row)) (result (ref $rows))))
    (type $other (func (param (ref $row)) (result (ref $rows))))'
  member_types="(rec $row $rows $callbacks)"
  copy=$(sed 's/\$/\$copy/g' <<<"$member_types")
  wasm-tools parse -o "$work/member.wasm" <<WAT
(module $member_types $copy
  (func \$visit (export "visit") (type \$copyvisit) local.get 0 array.new_fixed \$rows 1)
  (func (export "other") (type \$other) local.get 0 array.new_fixed \$rows 1)
  (func (export "make") (param i32) (result (ref \$row))
    ref.func \$visit local.get 0 struct.new \$copyrow)
  (func (export "run") (param (ref \$row)) (result i32)
    local.get 0 local.get 0 struct.get \$copyrow 0 call_ref \$visit
    i32.const 0 array.get \$copyrows struct.get \$row 1))
WAT
  recover_source member member-all
  test "$(grep -c '^(wasm/rec ' "$work/member-all.dx")" = 1
  member_builds=(member-all)
  for name in visit other make run; do
    recover_source member "member-$name" "$name"
    member_builds+=("member-$name")
  done
  for name in accept swapped changed; do
    case $name in
      accept) types=$member_types ;;
      swapped) types="(rec $rows $row $callbacks)" ;;
      changed) types=$(sed 's/(ref \$visit)/(ref $other)/' <<<"$member_types") ;;
    esac
    wasm-tools parse -o "$work/member-$name.wasm" <<WAT
(module $types
  (import "api" "visit" (func (type \$visit))))
WAT
  done
  wasm-tools parse -o "$work/member-write.wasm" <<WAT
(module $member_types
  (func (export "write") (param (ref \$row) (ref \$other))
    local.get 0 local.get 1 struct.set \$row 0))
WAT
  if wasm-tools validate "$work/member-write.wasm" 2>"$work/member-write.err"; then exit 1; fi
  grep -q 'type mismatch' "$work/member-write.err"
  expect_failure member-write 'unsupported operand type at instruction 2' write
}

check_members() {
  local provider name
  binary_module member
  echo '(register "original")'
  for provider in member selected member-all member-again; do
    if [[ $provider == member-all || $provider == member-again ]]; then binary_module "$provider"; fi
    for name in visit other make run; do
      if [[ $provider == selected ]]; then binary_module "member-$name"; fi
      echo "(register \"$name\")"
    done
    cat <<WAST
(module $member_types
  (import "original" "make" (func \$make (param i32) (result (ref \$row))))
  (import "original" "run" (func \$run (param (ref \$row)) (result i32)))
  (import "make" "make" (func \$create (param i32) (result (ref \$row))))
  (import "run" "run" (func \$read (param (ref \$row)) (result i32)))
  (func (export "forward") (result i32) i32.const 42 call \$make call \$read)
  (func (export "backward") (result i32) i32.const 43 call \$create call \$run))
(assert_return (invoke "forward") (i32.const 42))
(assert_return (invoke "backward") (i32.const 43))
(module $member_types
  (import "visit" "visit" (func \$visit (type \$visit)))
  (export "visit" (func \$visit)))
(register "api")
WAST
    binary_module member-accept
    for name in swapped changed; do
      echo '(assert_unlinkable'
      binary_module "member-$name"
      echo '"incompatible import type")'
    done
    cat <<WAST
(module $member_types
  (import "other" "other" (func \$other (type \$other)))
  (export "visit" (func \$other)))
(register "api")
(assert_unlinkable
WAST
    binary_module member-accept
    echo '"incompatible import type")'
  done
}
