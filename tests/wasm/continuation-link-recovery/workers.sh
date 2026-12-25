# Check the re-exported tag against a handler that imports the original tag directly.
for name in protocol worker handler multi-worker multi-handler; do
  assemble "$name"
  "${validate_recovery[@]}" "$work/$name.wasm"
done
sed 's/"worker" "pause"/"protocol" "pause"/' "$fixtures/handler.wat" |
  wasm-tools parse - -o "$work/direct.wasm"
wasm-tools print "$work/direct.wasm" | grep -F '(import "protocol" "pause" (tag ' >/dev/null

recover_source worker worker-selected work wait discard ask pause
recover_source worker worker-1
recover_source worker discard discard
recover_source handler answer answer
recover_source handler continue continue
recover_source handler handler-1
recover_source multi-worker multi-worker-1
recover_source multi-handler multi-handler-1
pending+=(worker-selected worker-1 discard answer continue handler-1 multi-worker-1 multi-handler-1)

bad_suspend() {
  local name=$1 body=$2 message=$3
  printf '(module (tag $ask (param i64) (result i32)) (func (export "bad") (result i32) %s))\n' "$body" |
    wasm-tools parse - -o "$work/$name.wasm"
  expect_failure "$name" "$message" bad
}
bad_suspend bad-index 'suspend 7' 'invalid suspension tag at index 7'
bad_suspend missing 'suspend $ask' 'missing operand at instruction 0'
bad_suspend wrong-type 'i32.const 1 suspend $ask' 'unsupported operand type at instruction 1'
sed 's/result i64 f32 i32/result i64 f64 i32/' "$fixtures/multi-handler.wat" |
  wasm-tools parse - -o "$work/wrong-reply.wasm"
expect_failure wrong-reply 'branch values do not match the label at depth 0' answer

expect_absent() {
  local status=0
  grep -E "$1" "$2" || status=$?
  if [[ $status != 1 ]]; then echo "Expected no match for $1 in $2" >&2; exit 1; fi
}

check_workers() {
  local worker handler name
  expect_absent 'import/tag' "$work/discard.dx"
  for name in answer handler-1 multi-worker-1 multi-handler-1; do
    wasm-tools print "$work/$name.wasm" >"$work/$name.print"
    expect_absent 'struct\.(new|get)' "$work/$name.print"
    case $name in
      multi-*) grep -Fq '[i64/T f32/T i32/T]' "$work/$name.dx" ;;
      *) grep -Eq 'block \(type [0-9]+\) \(result i32 i64 \(ref [0-9]+\)\)' "$work/$name.print" ;;
    esac
  done
  {
    binary_module discard
    echo '(assert_trap (invoke "discard") "unhandled tag")'
    binary_module protocol
    echo '(register "protocol")'
    for worker in worker worker-selected worker-1; do
      binary_module "$worker"
      echo '(assert_trap (invoke "wait") "unhandled tag")'
      echo '(assert_trap (invoke "discard") "unhandled tag")'
      for handler in handler answer continue handler-1 direct; do
        # Fresh workers make the counter sensitive to the order of payload evaluation.
        binary_module "$worker"
        echo '(register "worker")'
        binary_module "$handler"
        if [[ $handler != continue ]]; then echo '(assert_return (invoke "answer") (i32.const 42))'; fi
        if [[ $handler != answer ]]; then echo '(assert_return (invoke "continue") (i32.const 42))'; fi
      done
    done
    for worker in multi-worker multi-worker-1; do
      for handler in multi-handler multi-handler-1; do
        binary_module "$worker"
        echo '(register "worker")'
        binary_module "$handler"
        echo '(assert_return (invoke "answer") (i32.const 42))'
      done
    done
  } >"$work/workers.wast"
  wasmtime wast -W stack-switching=y "$work/workers.wast"
}
