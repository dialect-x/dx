///|
test "native receiver queries project through aliases without changing code" {
  let source =
    #|(type/alias (Split A B) (FnRef A [A B]))
    #|(trait Invoke (type Input) (type Output) (run [Self Input] Output))
    #|(fn (last A B) [(fs (array/T (Split A B))) (x A)] B (trap))
    #|(impl Invoke (array/T (Split I O)) :params [I O] (type Input I) (type Output O) (run last))
    #|(fn use [(fs (array/T (Split i32/T bool/T)))] bool/T (method Invoke run fs 1))
    #|(fn main [] unit/T ())
  check_receiver_queries(source, [
    (4, 56, "I"),
    (4, 71, "O"),
    (4, 82, "(-> (array/T (FnRef I [I O])) I O)"),
    (5, 69, "(-> (array/T (FnRef i32/T [i32/T bool/T])) i32/T bool/T)"),
  ])
}

///|
test "native receiver overlap respects input and result boundaries in either order" {
  let prefix =
    #|(type/alias (Split A B) (FnRef A [A B]))
    #|(trait Read (type Item))
  for
    (left, right, overlap) in [
      ("(Split A B)", "(FnRef X [X X])", true),
      ("(Split A B)", "(FnRef X X X)", false),
      ("(Split A B)", "(-> X X X)", false),
      ("(Split A B)", "(FnRef [X X X])", false),
      ("(Split A B)", "(FnRef X X [X X])", false),
      ("(Split A B)", "(FnRef X [(array/T X) X])", false),
      ("(FnRef A B [])", "(FnRef X X)", false),
      ("(FnRef A B [])", "(FnRef X X [])", true),
      ("(FnRef A B)", "(-> X X)", false),
    ] {
    let first = "(impl Read (array/T " + left + ") :params [A B] (type Item A))"
    let second = "(impl Read (array/T " + right + ") :params [X] (type Item X))"
    for rules in [first + second, second + first] {
      let forms = @dx.read(prefix + rules)
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        error,
        if overlap {
          Some(@dx.DuplicateImpl("Read", "array/T"))
        } else {
          None
        },
        msg=rules,
      )
    }
  }
}

///|
test "native receiver rejects missing results and singleton result vectors" {
  for ty in ["(FnRef)", "(FnRef A [A])"] {
    let forms = @dx.read(
      "(trait Read (type Item))(impl Read (array/T " +
      ty +
      ") :params [A] (type Item A))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.InvalidFunction))
  }
}
