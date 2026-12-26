prepare_metadata() {
  local name
  recover_source priority priority-first
  recover_source branch branch-run count
  for name in hinted prioritized; do recover_source "$name" "$name-plain" plain; done
  for name in combined bad-frequency bad-direction short-direction hinted truncated conditions prioritized large direct-{0..3}; do
    recover_source "$name" "$name-run" run
  done
  for name in bad-priority-{0..8}; do
    recover_source "$name" "$name-run" run
    cmp "$work/conditions-run.dx" "$work/$name-run.dx"
  done
}

check_metadata() {
  local name
  for name in hinted-run prioritized-run; do
    binary_module "$name"
    echo '(assert_return (invoke "run" (i32.const 0)) (i32.const 22))'
    echo '(assert_return (invoke "run" (i32.const 1)) (i32.const 33))'
  done
  for name in priority priority-first direct-{0..3}-run; do
    binary_module "$name"
    echo '(assert_return (invoke "run") (i32.const 42))'
  done
  for name in large large-run; do
    binary_module "$name"
    echo '(assert_return (invoke "run" (i32.const 0)) (i32.const 42))'
    echo '(assert_return (invoke "run" (i32.const 1)) (i32.const 2))'
  done
  for name in branch branch-run; do
    binary_module "$name"
    echo '(assert_return (invoke "count" (i32.const 0)) (i32.const 7))'
    echo '(assert_return (invoke "count" (i32.const 1)) (i32.const 1))'
    echo '(assert_return (invoke "count" (i32.const 4096)) (i32.const 4096))'
  done
}
