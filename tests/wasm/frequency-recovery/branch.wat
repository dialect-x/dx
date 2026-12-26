(module
  (func (export "count") (param $n i32) (result i32)
    (local $remaining i32) (local $visits i32)
    local.get $n local.set $remaining
    block $exit
      local.get $n i32.eqz
      (@metadata.code.branch_hint "\00") br_if $exit
      loop $again
        local.get $visits i32.const 1 i32.add local.set $visits
        local.get $remaining i32.const 1 i32.sub local.tee $remaining
        (@metadata.code.branch_hint "\01") br_if $again
      end
      local.get $visits return
    end
    i32.const 7))
