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

///|
test "byte patterns restrict each element to unsigned byte coverage" {
  let prefix = "(fn read [(data byte-array/T)] i32/T (match data "
  for
    (arms, expected) in [
      (
        "((:bytes) 0) ((:bytes (:range 0 254) :rest) 1)",
        @dx.MissingCase("byte-array/T", "(:bytes 255)"),
      ),
      (
        "((:bytes (:range 0 127) :rest) 0) ((:bytes (:range 128 255) :rest) 1) ((:bytes n) n) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((:bytes (:or (:range 0 255) _)) 0) (_ 1)", @dx.UnreachablePattern),
      ("((:bytes -1) 1) (_ 0)", @dx.InvalidPattern),
      ("((:bytes 256) 1) (_ 0)", @dx.InvalidPattern),
      ("((:bytes 2.5) 1) (_ 0)", @dx.InvalidPattern),
      ("((:bytes (:or 1 256)) 1) (_ 0)", @dx.InvalidPattern),
      ("((:bytes (:as (:range -1 5) n)) n) (_ 0)", @dx.InvalidPattern),
      ("((:bytes (:range 0 256)) 1) (_ 0)", @dx.InvalidPattern),
      ("((:array x) x) (_ 0)", @dx.ExpectedArray("byte-array/T")),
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
test "byte patterns load unsigned elements and skip ignored bytes" {
  let source =
    #|(fn second [(data byte-array/T)] i32/T
    #|  (match data
    #|    ((:bytes _ n :rest) n)
    #|    (_ 0)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_eq(wat.split("array.get_u $bytes").count() - 1, 1, msg=wat)
  assert_false(wat.contains("array.new"), msg=wat)
  assert_false(wat.contains("array.copy"), msg=wat)
}

///|
test "byte patterns locate invalid literals inside alternatives and ranges" {
  let source =
    #|(fn read [(xs byte-array/T)] i32/T
    #|  (match xs
    #|    ((:bytes (:or 1 (:range 2 256))) 1)
    #|    (_ 0)))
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
        "dep", 3, 31, "expected a byte pattern from 0 through 255",
      ),
    ),
  )
}
