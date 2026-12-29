run_provider api.dx string.dx

# Reuse the provider in fresh heaps so the allocation limits are independent.
binary_module json >"$work/json.wast" || exit 1

# All siblings share one output frame.
check_heap_i32 json write-size 3145728 327681 65536
# A chain of singleton arrays needs no vectors for earlier siblings.
check_heap_i32 json read-depth 5242880 65536 65536

# Plain strings need no boxed token and sibling keys share one object frame.
check_heap_i32 json string-members 2621440 16384 16384

# The source and first item fit without collection.
check_heap_i32 json first-number 1048576 1 65536
# The same heap can scan all 65,537 numbers if earlier items become collectible.
{
  cat "$work/json.wast" || exit 1
  echo '(assert_return (invoke "sum-numbers" (i32.const 65536)) (i32.const 65538))'
  echo '(assert_return (invoke "sum-chunks" (i32.const 65536)) (i32.const 65536))'
} >"$work/json-sum.wast"
run_fixed_heap json-sum 1048576 -C collector=drc

# The source takes 256 KiB and validation needs no decoded copy.
check_heap_i32 json skip-length 393216 131074 65536
# A short pointer can write its final token into an exact array.
check_heap_i32 json pointer-tokens 1572864 24576 8192
