///|
/// Enumerate concrete witnesses independently of the overlap algorithm.
/// For these flat patterns every free variable can take either constant.
test "repeated receiver overlap agrees with concrete instantiations" {
  let atoms : Array[ValueType] = [I32, BoolType, Rigid("A"), Rigid("B")]
  let patterns = []
  for code in 0..<256 {
    let slots = [0, 2, 4, 6].map(shift => atoms[(code >> shift) & 3])
    let mut mask = 0
    let params = []
    for slot in slots {
      if slot is Rigid(_) && !params.contains(slot) {
        params.push(slot)
      }
    }
    let pattern = ReceiverPattern::new(slots, params.length())
    for bits in 0..<16 {
      let args = slots.mapi((i, _) => {
        if (bits & (1 << i)) == 0 {
          ValueType::I32
        } else {
          BoolType
        }
      })
      let mut found = false
      for x in [ValueType::I32, BoolType] {
        for y in [ValueType::I32, BoolType] {
          fn substitute(t : ValueType) -> ValueType {
            match t {
              Rigid("A") => x
              Rigid("B") => y
              _ => t
            }
          }
          if args == slots.map(substitute) {
            found = true
            assert_true(pattern.arguments(args) == Some(params.map(substitute)))
          }
        }
      }
      if found {
        mask = mask | (1 << bits)
      } else {
        assert_true(pattern.arguments(args) is None)
      }
    }
    patterns.push((pattern, mask))
  }
  for (left, xs) in patterns {
    for (right, ys) in patterns {
      assert_eq(left.overlaps(right), (xs & ys) != 0)
    }
  }
}
