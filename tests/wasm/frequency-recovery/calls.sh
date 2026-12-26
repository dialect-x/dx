binary_module padded-first
echo '(assert_return (invoke "run") (i32.const 42))'
echo '(module (func (export "step") (param i32) (result i32) local.get 0 i32.const 1 i32.add))'
echo '(register "m")'
for suffix in '' -first; do
  binary_module "indirect$suffix"
  cat <<'WAST'
(assert_return (invoke "run") (i32.const 128))
(assert_return (invoke "via") (i32.const 128))
(assert_return (invoke "tail") (i32.const 42))
(assert_return (invoke "slot") (i32.const 42))
WAST
  for name in chain late imported; do
    binary_module "$name$suffix"
    cat "$fixtures/step.wast"
  done
  binary_module "multiple$suffix"
  echo '(assert_return (invoke "dispatch" (i32.const 42)) (i32.const 42) (i64.const 7))'
done

for name in targets targets-one targets-first; do
  binary_module "$name"
  cat <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 42))
(assert_return (invoke "run" (i32.const 1)) (i32.const 7))
(assert_trap (invoke "run" (i32.const 2)) "out of bounds table access")
WAST
done
