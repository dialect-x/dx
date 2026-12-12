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
    let terms = slots.map(t => {
      if t is Rigid(_) {
        ReceiverTerm::Param(params.search(t).unwrap())
      } else {
        Closed(t)
      }
    })
    let pattern = ReceiverPattern::new(terms, params.length())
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
            assert_true(
              pattern.arguments(args, []) == Some(params.map(substitute)),
            )
          }
        }
      }
      if found {
        mask = mask | (1 << bits)
      } else {
        assert_true(pattern.arguments(args, []) is None)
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

///|
/// Compare two-slot unification against independent ground substitutions.
/// Each slot has at most one array layer. Two equations can therefore force
/// at most two layers on a free variable before reaching a closed type.
test "nested receiver overlap agrees with finite array witnesses" {
  let patterns = []
  for code in 0..<64 {
    // A slot is i32, bool, X or Y, optionally wrapped in an array.
    let slots = [code & 7, code >> 3]
    let names = []
    let terms = slots.map(slot => {
      let base = slot & 3
      let term : ReceiverTerm = match base {
        0 => Closed(I32)
        1 => Closed(BoolType)
        _ => {
          if !names.contains(base) {
            names.push(base)
          }
          Param(names.search(base).unwrap())
        }
      }
      if slot < 4 {
        term
      } else {
        ArrayOf(term)
      }
    })
    let witnesses = Set([])
    for x in 0..<6 {
      for y in 0..<6 {
        // Parity gives the scalar type. Each array layer adds two.
        fn concrete(slot : Int32) -> Int32 {
          [0, 1, x, y][slot & 3] + (if slot < 4 { 0 } else { 2 })
        }
        witnesses.insert((concrete(slots[0]), concrete(slots[1])))
      }
    }
    patterns.push((ReceiverPattern::new(terms, names.length()), witnesses))
  }
  for (left, xs) in patterns {
    for (right, ys) in patterns {
      assert_eq(
        left.overlaps(right),
        xs.iter().any(value => ys.contains(value)),
      )
    }
  }
}
