# The reply narrows the middle parameter and widens the middle result.
for name in typed inject routes payload bad-payload; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
sed 's/(ref $reply)/(ref null $reply)/g' "$fixtures/typed.wat" | wasm-tools parse - -o "$work/nullable.wasm"
sed 's/result i32 (ref $f) i64/result i32 funcref i64/' "$fixtures/typed.wat" | wasm-tools parse - -o "$work/bad-result.wasm"
for name in typed nullable inject routes payload; do
  "${validate_recovery[@]}" "$work/$name.wasm"
done

recover_source typed typed-1 run
recover_source nullable nullable-1 run
recover_source inject inject-selected caught0 caught1 twice0 twice1 escape nullExn
recover_source inject inject-1
recover_source routes routes-1
recover_source payload payload-1 answer twice
compile_recovered typed-1 nullable-1 inject-selected inject-1 routes-1 payload-1
recover_source typed-1 typed-2 run
recover_source nullable-1 nullable-2 run
compile_recovered typed-2 nullable-2

for name in typed nullable; do
  for suffix in '' -1 -2; do
    if [[ -n $suffix ]]; then
      grep -Fq '[caught0 (caught (cont/T i64/T (FnRef i32/T) i32/T [i32/T non-null-funcref i64/T]))]' "$work/$name$suffix.dx"
    fi
    binary_module "$name$suffix"
    echo '(assert_return (invoke "run") (i32.const 42))'
  done
done >>"$work/check.wast"
grep -Fq '(ref/nullable caught)' "$work/nullable-1.dx"

# Only the last slot carries a fresh continuation and the payload keeps its declared identity.
for name in bad-result bad-payload; do
  reject_recovery "$name"
  grep -Fq 'type mismatch' "$work/$name.validation"
  printf '%s\n' 'branch values do not match the label at depth 0' | cmp - "$work/$name.err"
done

# Inject a tagged exception or a captured exception reference in place of the normal reply.
for name in inject inject-selected inject-1; do
  binary_module "$name"
  cat <<'WAST'
(assert_return (invoke "caught0") (i32.const 42))
(assert_trap (invoke "twice0") "continuation already consumed")
(assert_return (invoke "caught1") (i32.const 42))
(assert_trap (invoke "twice1") "continuation already consumed")
(assert_exception (invoke "escape"))
(assert_trap (invoke "nullExn") "null reference")
WAST
done >>"$work/check.wast"

bad_injection() {
  local name=$1 body=$2 message=$3
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$fn (func (result i32))) (type \$k (cont \$fn))
  (tag \$fail (param i32)) (tag \$reply (result i32))
  (func (export "bad") (type \$fn) $body))
WAT
  reject_recovery "$name" bad
  printf '%s\n' "$message" | cmp - "$work/$name.err"
}
bad_injection missing-value 'ref.null $k resume_throw $k $fail' 'missing operand at instruction 1'
bad_injection wrong-value 'i64.const 1 ref.null $k resume_throw $k $fail' 'unsupported operand type at instruction 2'
bad_injection unknown-tag 'ref.null $k resume_throw $k 7' 'invalid exception tag for throw at index 7'
bad_injection reply-tag 'ref.null $k resume_throw $k $reply' 'invalid exception tag for throw at index 1'
bad_injection missing-exn 'ref.null $k resume_throw_ref $k' 'missing operand at instruction 1'
bad_injection wrong-exn 'ref.null func ref.null $k resume_throw_ref $k' 'unsupported operand type at instruction 2'
bad_injection deep-exn 'ref.null exn ref.null $k resume_throw_ref $k (on $fail 3)' 'branch depth exceeds enclosing labels'

"${engine[@]}" --dir "$work::." "$work/check.wasm" handlers payload-1.wasm payload
for suffix in '' -1; do
  binary_module "routes$suffix"
  cat <<'WAST'
(assert_return (invoke "plain") (i32.const 7))
(assert_return (invoke "inner") (i32.const 21))
(assert_return (invoke "outer") (i32.const 42))
WAST
  binary_module "payload$suffix"
  cat <<'WAST'
(assert_return (invoke "answer") (i32.const 42))
(assert_trap (invoke "twice") "continuation already consumed")
WAST
done >>"$work/check.wast"
