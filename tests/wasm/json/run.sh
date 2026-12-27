run_provider api.dx string.dx

# Reuse the provider in fresh heaps so the allocation limits are independent.
binary_module json >"$work/json.wast" || exit 1

# All siblings share one output frame.
check_heap_i32 json write-size 3145728 327681 65536
# A chain of singleton arrays needs no vectors for earlier siblings.
check_heap_i32 json read-depth 5242880 65536 65536
# The source takes 256 KiB and validation needs no decoded copy.
check_heap_i32 json skip-length 393216 131074 65536
