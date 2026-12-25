wasm-tools parse - -o "$work/non-null.wasm" <<'WAT'
(module
  (type $base (sub (struct (field i32))))
  (type $leaf (sub final $base (struct (field i32) (field i32))))
  (import "host" "read" (func $read (result externref)))
  (func (export "pick") (param externref) (result i32 (ref extern))
    i32.const 40 call $read br_on_non_null 0
    i32.const 2 i32.add local.get 0 ref.as_non_null)
  (func (export "widen") (param i32) (result i32)
    block (result (ref $base))
      i32.const 13 i32.const 7 struct.new $leaf ref.null $leaf
      local.get 0 select (result (ref null $leaf))
      br_on_non_null 0
      ref.null $leaf br_on_non_null 0
      i32.const 42 struct.new $base
    end struct.get $base 0)
  (func (export "propagate") (result i32)
    block $rethrow (result (ref exn))
      block $caught (result exnref)
        try_table (catch_all_ref $caught) call $read drop end
        ref.null exn
      end
      br_on_non_null $rethrow
      i32.const 42 return
    end
    throw_ref))
WAT
recover non-null non-null-rebuilt

for module in non-null non-null-rebuilt; do
  {
    cat <<'WAST'
(module $non-null-host
  (tag $stop (export "stop") (param externref))
  (global $reads (export "reads") (mut i32) (i32.const 0))
  (global $payload (mut externref) (ref.null extern))
  (table $values 5 externref)
  (func (export "supply") (param externref externref externref)
    i32.const 0 local.get 0 table.set $values
    i32.const 2 local.get 1 table.set $values
    local.get 2 global.set $payload)
  (func (export "read") (result externref)
    (local $index i32)
    global.get $reads local.tee $index i32.const 1 i32.add global.set $reads
    local.get $index i32.const 5 i32.eq
    if global.get $payload throw $stop end
    local.get $index table.get $values))
(register "host" $non-null-host)
WAST
    binary_module "$module" '$non-null'
    echo '(register "non-null" $non-null)'
    cat "$fixtures/non-null.wast"
  } >>"$work/check.wast"
done
