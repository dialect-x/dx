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
              pattern.arguments(args, _ => None) == Some(params.map(substitute)),
            )
          }
        }
      }
      if found {
        mask = mask | (1 << bits)
      } else {
        assert_true(pattern.arguments(args, _ => None) is None)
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
/// Each slot has at most one array layer.
/// Two equations can therefore force at most two layers on a free variable before reaching a closed type.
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
        Apply(Named("array/T"), [term])
      }
    })
    let witnesses = Set([])
    for x in 0..<6 {
      for y in 0..<6 {
        // Parity gives the scalar type.
        // Each array layer adds two.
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

///|
/// Instantiate both arguments independently, including a repeated variable, a fixed enum and an array.
/// The record name is part of every witness.
test "nominal receiver overlap agrees with finite record witnesses" {
  let patterns = []
  for name in ["Left", "Right"] {
    for code in 0..<36 {
      let fields = [code / 6, code % 6]
      let names = []
      let terms = fields.map(field => {
        let term : ReceiverTerm = match field {
          0 => Closed(I32)
          1 => Closed(BoolType)
          2 => Apply(Named("Maybe"), [Closed(I32)])
          3 => Apply(Named("array/T"), [Closed(BoolType)])
          _ => {
            if !names.contains(field) {
              names.push(field)
            }
            Param(names.search(field).unwrap())
          }
        }
        term
      })
      let witnesses = Set([])
      for x in 0..<4 {
        for y in 0..<4 {
          let choices = [0, 1, 2, 3, x, y]
          witnesses.insert((name, choices[fields[0]], choices[fields[1]]))
        }
      }
      patterns.push(
        (
          ReceiverPattern::new([Apply(Named(name), terms)], names.length()),
          witnesses,
        ),
      )
    }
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

///|
/// Each step refers to the previous variable twice.
/// The written terms are linear in depth even though expanding their substitutions would not be.
test "nominal receiver overlap shares repeated subterms" {
  fn chain(depth : Int32, cycle : Bool) -> (ReceiverPattern, ReceiverPattern) {
    // Tie the two roots explicitly.
    // Equal parameter indices in separate declarations otherwise denote independent variables.
    let xs : Array[ReceiverTerm] = [Param(0)]
    let ys : Array[ReceiverTerm] = [Param(0)]
    for i in 0..<depth {
      let pair = ReceiverTerm::Apply(Named("Pair"), [Param(i), Param(i)])
      xs.push(Param(i + 1))
      ys.push(pair)
      xs.push(pair)
      ys.push(Param(i + 1))
    }
    xs.push(Param(depth))
    ys.push(if cycle { Param(0) } else { Param(depth) })
    (ReceiverPattern::new(xs, depth + 1), ReceiverPattern::new(ys, depth + 1))
  }
  for cycle in [false, true] {
    let (left, right) = chain(40, cycle)
    assert_eq(left.overlaps(right), !cycle)
    assert_eq(right.overlaps(left), !cycle)
  }
}

///|
/// Enumerate signatures with up to three slots.
/// A negative result count denotes a closure.
/// All native input/result splits have separate witnesses.
test "callback receiver matches and overlap agree with finite signatures" {
  let patterns = []
  for length in 0..<=3 {
    for count in (if length == 0 { 0 } else { -1 })..<=length {
      let head : ReceiverHead = if count < 0 {
        Callback
      } else {
        Native(Function, count)
      }
      for code in 0..<(1 << (2 * length)) {
        let slots = Array::makei(length, i => (code >> (2 * i)) & 3)
        let names = []
        let terms = slots.map(slot => {
          match slot {
            0 => ReceiverTerm::Closed(I32)
            1 => Closed(BoolType)
            _ => {
              if !names.contains(slot) {
                names.push(slot)
              }
              Param(names.search(slot).unwrap())
            }
          }
        })
        let pattern = ReceiverPattern::new([Apply(head, terms)], names.length())
        let witnesses = Set([])
        for x in [0, 1] {
          for y in [0, 1] {
            let choices = [0, 1, x, y]
            witnesses.insert(
              count.to_string() +
              ":" +
              slots.map(s => choices[s].to_string()).join(""),
            )
          }
        }
        for n in 0..<=3 {
          for bits in 0..<(1 << n) {
            let digits = Array::makei(n, i => (bits >> i) & 1)
            let signature = digits.map(d => {
              if d == 0 {
                ValueType::I32
              } else {
                BoolType
              }
            })
            let matches = pattern.arguments([ClosureType(0, "test")], _ => {
              Some((head, signature))
            })
            assert_eq(
              matches is Some(_),
              witnesses.contains(
                count.to_string() +
                ":" +
                digits.map(d => d.to_string()).join(""),
              ),
            )
            if matches is Some(params) {
              assert_true(
                params ==
                names.map(name => signature[slots.search(name).unwrap()]),
              )
            }
          }
        }
        patterns.push((pattern, witnesses))
      }
    }
  }
  for (left, xs) in patterns {
    for (right, ys) in patterns {
      assert_eq(
        left.overlaps(right),
        xs.iter().any(signature => ys.contains(signature)),
      )
    }
  }
}
