///|
test "nested receiver queries preserve the row shape and project the cell" {
  let source =
    #|(trait Rows (type Cell) (at [Self] Cell))
    #|(fn (cell A) [(rows (array/T (array/T A)))] A (array/get (array/get rows 0) 0))
    #|(impl Rows (array/T (array/T A)) :params [A] (type Cell A) (at cell))
    #|(fn main [] unit/T
    #|  (if (method Rows at (array/literal _ (array/literal _ true))) () (trap)))
  check_receiver_queries(source, [
    (1, 26, "(-> Self (type/of Rows Cell Self))"),
    (3, 53, "A"),
    (3, 61, "(-> (array/T (array/T A)) A)"),
    (5, 20, "(-> (array/T (array/T bool/T)) bool/T)"),
  ])
}

///|
test "nested receiver rejects flat and unconstrained arrays" {
  let prefix =
    #|(trait Rows (type Cell) (at [Self] Cell))
    #|(fn (cell A) [(rows (array/T (array/T A)))] A (array/get (array/get rows 0) 0))
    #|(impl Rows (array/T (array/T A)) :params [A] (type Cell A) (at cell))
  for
    (use_site, target) in [
      (
        "(fn bad [(xs (array/T i32/T))] i32/T (method Rows at xs))", "(array/T i32/T)",
      ),
      ("(fn (bad A) [(xs (array/T A))] A (method Rows at xs))", "(array/T A)"),
      ("(trait Child :extends Rows) (impl Child array/T)", "array/T"),
    ] {
    let forms = @dx.read(prefix + use_site)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.MissingImpl("Rows", target)))
  }
}

///|
test "nested receiver overlap includes aliases, whole families and deeper arrays" {
  let prefix =
    #|(type/alias Row (array/T i32/T))
    #|(trait Rows (type Cell))
  let nested = "(impl Rows (array/T (array/T A)) :params [A] (type Cell A))"
  for
    (rule, conflict) in [
      ("(impl Rows array/T :params [X] (type Cell X))", Some("array/T")),
      (
        "(impl Rows (array/T (array/T (array/T X))) :params [X] (type Cell X))",
        Some("array/T"),
      ),
      (
        "(impl Rows (array/T Row) (type Cell i32/T))",
        Some("(array/T (array/T i32/T))"),
      ),
      ("(impl Rows Row (type Cell i32/T))", None),
    ] {
    for pair in [nested + rule, rule + nested] {
      let forms = @dx.read(prefix + pair)
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, conflict.map(name => @dx.DuplicateImpl("Rows", name)))
    }
  }
}

///|
test "nested receiver overlap follows indirect substitutions and checks for cycles" {
  let prefix =
    #|(struct (Triple A B C) [])
    #|(type/alias Numbers (array/T i32/T))
    #|(trait Read (type Item))
  let left = "(impl Read (Triple A (array/T A) B) :params [A B] (type Item B))"
  for
    (shape, overlap) in [
      ("(Triple X X Y) :params [X Y]", false),
      ("(Triple (array/T X) X Y) :params [X Y]", false),
      ("(Triple X (array/T X) X) :params [X]", true),
      ("(Triple X Numbers X) :params [X]", true),
      ("(Triple Numbers Numbers X) :params [X]", false),
      ("(Triple (array/T X) (array/T (array/T X)) X) :params [X]", true),
    ] {
    let right = "(impl Read " + shape + " (type Item X))"
    for pair in [left + right, right + left] {
      let forms = @dx.read(prefix + pair)
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        error,
        if overlap {
          Some(@dx.DuplicateImpl("Read", "Triple"))
        } else {
          None
        },
        msg=pair,
      )
    }
  }
}

///|
test "nested receiver marker traits do not emit symbolic array layouts" {
  let prefix =
    #|(trait Rows (type Cell))
    #|(impl Rows (array/T (array/T A)) :params [A] (type Cell A))
    #|(trait Child :extends Rows)
    #|(impl Child (array/T (array/T X)) :params [X])
  let main = "(fn main [] unit/T ())"
  for command in [true, false] {
    let plain = @dx.compile_source_with_loader(main, _ => "", command~)
    let marked = @dx.compile_source_with_loader(
      prefix + main,
      _ => "",
      command~,
    )
    assert_eq(marked, plain)
  }
}

///|
test "nested receiver parent bounds apply to the cell rather than the row" {
  let prefix =
    #|(trait Weight (weight [Self] i32/T))
    #|(trait Total (total [Self] i32/T))
    #|(trait Weighted :extends Total)
    #|(fn (sum (A Weight)) [(rows (array/T (array/T A)))] i32/T 0)
    #|(impl Total (array/T (array/T A)) :params [A] (total sum))
  for
    (extra, expected) in [
      (
        "(impl Weighted (array/T (array/T X)) :params [X])",
        @dx.MissingImpl("Weight", "X"),
      ),
      (
        "(fn run [(m (array/T (array/T bool/T)))] i32/T (method Total total m))",
        @dx.MissingImpl("Weight", "bool/T"),
      ),
    ] {
    let forms = @dx.read(prefix + extra)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}
