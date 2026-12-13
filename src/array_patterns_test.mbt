///|
test "array patterns distinguish lengths, element coverage and guards" {
  let prefix = "(fn read [(items (array/T bool/T))] i32/T (match items "
  for
    (arms, expected) in [
      ("((:array) 0) ((:array x) 1)", @dx.MissingCase("(array/T bool/T)", "_")),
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
