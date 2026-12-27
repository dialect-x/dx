run_provider api.dx string.dx

# Reuse the provider in fresh heaps so the allocation limits are independent.
binary_module json >"$work/provider.wast" || exit 1
check_heap() {
  local name=$1 bytes=$2 expected=$3
  {
    cat "$work/provider.wast" || exit 1
    printf '(assert_return (invoke "%s" (i32.const 65536)) (i32.const %s))\n' "$name" "$expected"
  } >"$work/$name.wast" || exit 1
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O "gc-heap-initial-size=$bytes,gc-heap-reservation=$bytes,gc-heap-may-move=n" "$work/$name.wast" || exit 1
}

# All siblings share one output frame.
check_heap write-size 3145728 327681
# A chain of singleton arrays needs no vectors for earlier siblings.
check_heap read-depth 5242880 65536
# The source takes 256 KiB and validation needs no decoded copy.
check_heap skip-length 393216 131074
