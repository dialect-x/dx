///|
test "repeated receiver overlap follows equalities across both patterns" {
  let prefix =
    #|(struct (Row A B C D E) [])
    #|(trait Read (type Item))
    #|(struct Left [])
    #|(struct Right [])
  let first = "(impl Read (Row Left A A B B) :params [A B] (type Item A))"
  for (end, overlaps) in [("Left", true), ("Right", false)] {
    // Neither fixed argument lines up with the other one. Only the combined
    // equalities connect positions one and five.
    let second = "(impl Read (Row A A B B " +
      end +
      ") :params [A B] (type Item B))"
    for pair in [first + second, second + first] {
      let forms = @dx.read(prefix + pair)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        err,
        if overlaps {
          Some(@dx.DuplicateImpl("Read", "Row"))
        } else {
          None
        },
      )
    }
  }
}

///|
test "repeated receiver distinguishes equal and unequal concrete types" {
  let prefix =
    #|(import std/pair)
    #|(trait Read (type Item))
  let first = "(impl Read (pair/T A A) :params [A] (type Item A))"
  for
    (second, error) in [
      (
        "(impl Read (pair/T text/T A) :params [A] (type Item A))",
        Some(@dx.DuplicateImpl("Read", "pair/T")),
      ),
      (
        "(impl Read (pair/T text/T text/T) (type Item text/T))",
        Some(@dx.DuplicateImpl("Read", "(pair/T text/T text/T)")),
      ),
      ("(impl Read (pair/T text/T i32/T) (type Item i32/T))", None),
    ] {
    for pair in [first + second, second + first] {
      let forms = @dx.read(prefix + pair)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(err, error)
    }
  }
}

///|
test "repeated receiver does not assume independent parameters are equal" {
  let prefix =
    #|(struct (Box X Y) [])
    #|(trait Test (ok [Self] bool/T))
    #|(fn (ok A) [(_ (Box A A))] bool/T true)
    #|(impl Test (Box A A) :params [A] (ok ok))
  for
    (suffix, receiver) in [
      (
        "(fn bad [(b (Box bool/T i32/T))] bool/T (method Test ok b))", "(Box bool/T i32/T)",
      ),
      ("(fn (bad X Y) [(b (Box X Y))] bool/T (method Test ok b))", "(Box X Y)"),
      ("(trait Child :extends Test) (impl Child Box)", "Box"),
    ] {
    let forms = @dx.read(prefix + suffix)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(err, Some(@dx.MissingImpl("Test", receiver)))
  }
}

///|
test "repeated receiver queries preserve both occurrences and one associated type" {
  let source =
    #|(import std/pair)
    #|(trait Side (type Item) (side [Self] Item))
    #|(fn (pick A) [(p (pair/T A A))] A (get p first))
    #|(impl Side (pair/T X X) :params [X] (type Item X) (side pick))
    #|(fn main [] unit/T
    #|  (if (method Side side (pair/make true false)) () (trap)))
  check_receiver_queries(source, [
    (2, 26, "(-> Self (type/of Side Item Self))"),
    (4, 44, "X"),
    (4, 52, "(-> (pair/T X X) X)"),
    (6, 20, "(-> (pair/T bool/T bool/T) bool/T)"),
  ])
}

///|
test "repeated receiver mismatch explains a missing callback input" {
  for input in ["_", "(_ i32/T)"] {
    let source =
      #|(import std/fold)
      #|(import std/pair)
      $|(fn bad [] i32/T (fold/count-if (pair/make 1 true) (lambda [\{input}] true)))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(
        @dx.MissingImplAt(
          "",
          3,
          19,
          "fold/count-if",
          "fold/Foldable",
          "(pair/T i32/T bool/T)",
          required_by=[],
        ),
      ),
    )
  }
}
