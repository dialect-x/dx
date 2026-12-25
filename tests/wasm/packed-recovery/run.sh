source "$work/recovery.sh"
build_checker
for mode in fields cast both; do
  "${engine[@]}" "$work/check.wasm" "$mode" >"$work/$mode.wast"
done
for name in fields cast; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
  recover_source "$name" "$name-all"
done
recover_source fields both both
recover_source cast known known
recover_source cast read read
test "$(grep -Eo '\(struct(/private)? ' "$work/fields-all.dx" | wc -l)" = 4
for width in 8 16; do
  grep -Fq "(mut field0 i32/T :packed $width)" "$work/fields-all.dx"
done
test "$(grep -Fo ':wasm/structural' "$work/cast-all.dx" | wc -l)" = 1
if grep -F ':wasm/structural' "$work/known.dx"; then exit 1; fi

operand='unsupported operand type at instruction 1'
index=0
while IFS= read -r types; do
  name=bad-$index
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $types
  (func (export "test") (param eqref) (result i32) local.get 0 ref.test (ref \$s))
  (func (export "cast") (param eqref) (result (ref \$s)) local.get 0 ref.cast (ref \$s)))
WAT
  wasm-tools validate "$work/$name.wasm"
  expect_failure "$name" "$operand" test
  expect_failure "$name" "$operand" cast
  index=$((index + 1))
done <"$fixtures/unsupported.txt"
test "$index" = 11

while read -r name body; do
  for suffix in '' -mut; do
    storage=i8
    if [[ $suffix == -mut ]]; then storage='(mut i8)'; fi
    wasm-tools parse - -o "$work/$name$suffix.wasm" <<WAT
(module (type \$s (struct (field $storage))) $body)
WAT
    wasm-tools validate "$work/$name$suffix.wasm"
  done
  recover_source "$name" "$name-run" run
  grep -Fq ':packed 8)] :wasm/structural' "$work/$name-run.dx"
  expect_failure "$name-mut" 'unsupported function signature or mismatched tail call results' run
done <"$fixtures/boundaries.txt"

while read -r storage op; do
  name="$storage-$op"
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type (struct (field $storage)))
  (func (export "bad") (result i32) struct.new_default 0 $op 0 0))
WAT
  reject_recovery "$name" bad
  printf '%s\n' "$operand" | cmp - "$work/$name.err"
done <<'CASES'
i8 struct.get
i16 struct.get
i32 struct.get_s
i32 struct.get_u
f32 struct.get_s
CASES

source "$fixtures/arrays.sh"
prepare_fields
compile_recovered {abstract,byte,half}-{all,read} fields-all both cast-all known read {import,first,last}-run
for name in cast abstract byte half; do
  recover_source "$name-all" "$name-again"
done
compile_recovered {cast,abstract,byte,half}-again

{
  check_fields
  binary_module both
  cat "$work/both.wast"
  for name in fields fields-all; do
    binary_module "$name" "\$$name"
    cat "$work/both.wast"
    echo '(assert_return (invoke "zero") (i32.const 0))'
    echo '(assert_trap (invoke "missing") "null reference")'
  done
  for name in known read cast cast-all cast-again; do
    binary_module "$name" "\$$name"
    echo "(register \"$name\")"
  done
  for mode in fields cast; do
    versions=("$mode" "$mode-all")
    if [[ $mode == cast ]]; then versions+=(cast-again); fi
    for make in "${versions[@]}"; do
      echo "(register \"make\" \$$make)"
      for use in "${versions[@]}"; do
        echo "(register \"use\" \$$use)"
        cat "$fixtures/$mode.wast" "$work/$mode.wast"
      done
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
