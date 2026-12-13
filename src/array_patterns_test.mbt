///|
test "array patterns distinguish lengths, element coverage and guards" {
  let prefix = "(fn read [(items (array/T bool/T))] i32/T (match items "
  for
    (arms, expected) in [
      (
        "((:array) 0) ((:array x) 1)",
        @dx.MissingCase("(array/T bool/T)", "(:array _ _)"),
      ),
      ("((:array x :rest) 1)", @dx.MissingCase("(array/T bool/T)", "(:array)")),
      (
        "((:array) 0) ((:array true :rest) 1)",
        @dx.MissingCase("(array/T bool/T)", "(:array false)"),
      ),
      (
        "((:array) 0) ((:array _ _ :rest) 1)",
        @dx.MissingCase("(array/T bool/T)", "(:array _)"),
      ),
      ("((:array :rest x) 1) (_ 0)", @dx.InvalidPattern),
      ("((:array x :rest :rest) 1) (_ 0)", @dx.InvalidPattern),
      ("((:array :rest) 1) (_ 0)", @dx.UnreachablePattern),
      (
        "((:array true :rest) 1) ((:array true false) 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      (
        "((:array _) 0) ((:array _ _ :rest) 1) ((:array _ :rest) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((:array true :rest) 1) ((:array false :rest) 2) ((:array x) 3) (_ 4)",
        @dx.UnreachablePattern,
      ),
      ("((:array) 0) ((:array) 1) (_ 2)", @dx.UnreachablePattern),
      ("((:array x x) 0) (_ 1)", @dx.DuplicateName("x")),
      (
        "((:array true) 1) ((:array false) 0) ((:array _) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((:array true) 1) ((:array (:or true false)) 0) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((:array _) 1) ((:array) :when false 0) ((:array true) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=arms)
  }
}

///|
test "array patterns load only bound prefix elements and never copy the rest" {
  let source =
    #|(fn second [(xs (array/T i32/T))] i32/T
    #|  (match xs
    #|    ((:array _ n :rest) n)
    #|    (_ 0)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("i32.ge_u"), msg=wat)
  assert_eq(wat.split("array.get ").count() - 1, 1, msg=wat)
  assert_false(wat.contains("array.new"), msg=wat)
  assert_false(wat.contains("array.copy"), msg=wat)
}

///|
test "array patterns locate misplaced rest markers in imported code" {
  for suffix in ["n", ":rest"] {
    let source =
      $|(fn read [(xs (array/T text/T))] i32/T
      $|  (match xs
      $|    ((:array "🙂" :rest \{suffix}) 1)
      $|    (_ 0)))
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => source))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(
        @dx.InvalidPatternAt(
          "dep", 3, 18, "put :rest once at the end of an array pattern",
        ),
      ),
    )
  }
}
