invalid_throw() {
  local name=throw-$1
  echo "(module $2 (func (export \"bad\") $3))" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  echo "$4" | cmp - "$work/$name.err"
}
invalid_throw wrong-type '(tag (param i64))' 'i32.const 1 throw 0' \
  'unsupported operand type at instruction 1'
invalid_throw missing-payload '(tag (param i32 i64))' 'i64.const 1 throw 0' \
  'missing operand at instruction 1'
invalid_throw unknown-tag '' 'throw 0' \
  'invalid exception tag for throw at index 0'
invalid_throw missing-ref '' 'throw_ref' \
  'missing operand at instruction 0'
invalid_throw wrong-ref '' 'ref.null eq throw_ref' \
  'unsupported operand type at instruction 1'
invalid_throw invalid-depth '' '(try_table (catch_all 0) (catch_all 0) (catch_all 9))' \
  'branch depth exceeds enclosing labels'
invalid_throw missing-catch-tag '' '(try_table (catch_all 0) (catch 0 0))' \
  'unsupported control flow at instruction 0'
invalid_throw wrong-catch-label '(tag (param i32))' '(try_table (catch_all 0) (catch 0 0))' \
  'branch values do not match the label at depth 0'
invalid_throw wrong-catch-ref-label '' '(try_table (catch_all 0) (catch_all_ref 0))' \
  'branch values do not match the label at depth 0'
invalid_throw missing-branch-value '' '(result i32 (ref func)) ref.null func br_on_non_null 0 unreachable' \
  'missing operand at instruction 1'
invalid_throw wrong-branch-ref '' '(result (ref extern)) ref.null func br_on_non_null 0 unreachable' \
  'unsupported operand type at instruction 1'
invalid_throw reversed-payload '(tag $event (param i32))' '(block (result exnref i32) (try_table (catch_ref $event 0) unreachable) unreachable) unreachable' \
  'branch values do not match the label at depth 0'
invalid_throw tag-result '(tag (result i32))' 'throw 0' \
  'invalid exception tag for throw at index 0'
