(module
  (memory (export "memory") 1)
  (func (export "example:shipping/rate@1.0.0#estimate") (param $via i32) (param $pieces i32) (param $cents i64) (result i32)
    (i64.store (i32.const 0) (i64.const 0))
    (i64.store (i32.const 8) (i64.const 0))
    (i64.store (i32.const 16) (i64.const 0))
    (block $done
      (if (i32.le_s (local.get $pieces) (i32.const 0))
        (then
          (i32.store (i32.const 0) (i32.const 1))
          (br $done)
        )
      )
      (if (i32.gt_s (local.get $pieces) (i32.const 100))
        (then
          (i32.store (i32.const 0) (i32.const 1))
          (i32.store (i32.const 8) (i32.const 1))
          (i32.store (i32.const 16) (local.get $pieces))
          (br $done)
        )
      )
      (if
        (i32.or
          (i64.lt_s (local.get $cents) (i64.const 0))
          (i64.gt_s (local.get $cents) (i64.const 1000000000000))
        )
        (then
          (i32.store (i32.const 0) (i32.const 1))
          (i32.store (i32.const 8) (i32.const 2))
          (i64.store (i32.const 16) (local.get $cents))
          (br $done)
        )
      )
      (i64.store
        (i32.const 8)
        (i64.add
          (i64.mul (i64.extend_i32_s (local.get $pieces)) (local.get $cents))
          (select
            (i64.const 300)
            (select
              (i64.const 700)
              (i64.const 0)
              (i32.eq (local.get $via) (i32.const 1))
            )
            (i32.eq (local.get $via) (i32.const 0))
          )
        )
      )
    )
    (i32.const 0)
  )
)
