(module $absent
  (func (export "read") (param i32) (result i32) unreachable))
(register "absent" $absent)
