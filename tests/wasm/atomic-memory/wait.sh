# Retry notifications while the worker starts, pausing on an unrelated word for one millisecond.
# The worker imports the shared module by identifier and needs only the memory export.
cat <<EOF
(module \$env
  (import "env" "heap" (memory $width 1 2 shared))
  (export "heap" (memory 0)))
(register "reader" \$reader)
(module \$notifier
  (import "reader" "signal" (func \$signal (param $width i32) (result i32)))
  (import "reader" "wait32" (func \$sleep (param $width i32 i64) (result i32)))
  (global \$count (export "count") (mut i32) (i32.const 0))
  (func (export "wake")
    (local \$attempts i32)
    (loop \$retry
      $width.const 0 i32.const 1 call \$signal
      global.set \$count
      global.get \$count if return end
      $width.const 8 i32.const 0 i64.const 1000000 call \$sleep drop
      local.get \$attempts i32.const 1 i32.add local.tee \$attempts
      i32.const 5000 i32.lt_u br_if \$retry)))
(assert_return (invoke \$reader "fence") (i32.const 0))
(assert_return (invoke \$reader "signal" ($width.const 0) (i32.const 1)) (i32.const 0))
EOF
for bits in 32 64; do
  cat <<EOF
(assert_return (invoke \$reader "wait$bits" ($width.const 0) (i$bits.const 1) (i64.const 0)) (i32.const 1))
(assert_return (invoke \$reader "wait$bits" ($width.const 0) (i$bits.const 0) (i64.const 0)) (i32.const 2))
(assert_trap (invoke \$reader "wait$bits" ($width.const 1) (i$bits.const 0) (i64.const 0)) "unaligned atomic")
(thread \$worker$bits (shared (module \$env))
EOF
  binary_module client '$worker'
  cat <<EOF
  (assert_return (invoke \$worker "wait$bits" ($width.const 0) (i$bits.const 0) (i64.const 5000000000)) (i32.const 0)))
(invoke \$notifier "wake")
(wait \$worker$bits)
(assert_return (get \$notifier "count") (i32.const 1))
EOF
done
