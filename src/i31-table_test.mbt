///|
test "i31 tables preserve heap and nullability across transfers" {
  let tables =
    #|(table cells (Nullable i31/T) 2 3)
    #|(table fixed i31/T 1 :init (i31/from-i32 -1))
    #|(import/table handles "host" "handles" (Nullable extern/T) 1)
    #|(passive-elements values i31/T [(i31/from-i32 0)])
  let wat = @dx.compile_wat(
    @dx.read(
      tables +
      (
        #|(elements cells 0 [(ref/null i31/T) (ref/nullable (i31/from-i32 0))])
        #|(fn reset [] unit/T
        #|  (do (table/init cells values 0 0 1)
        #|    (table/copy cells fixed 1 0 1)))
      ),
    ),
  )
  assert_true(wat.contains("(table 2 3 (ref null i31))"))
  assert_true(wat.contains("(table 1 (ref i31) (ref.i31 (i32.const -1)))"))
  for
    (form, expected) in [
      ("(table t i31/T 1)", @dx.InvalidTable),
      ("(table t i31/T 1 :init (ref/null i31/T))", @dx.InvalidTable),
      (
        "(table t (Nullable i31/T) 1 :init (ref/null extern/T))",
        @dx.InvalidTable,
      ),
      ("(elements cells 0 [(ref/null eq/T)])", @dx.InvalidElements),
      ("(passive-elements p i31/T [(ref/null i31/T)])", @dx.InvalidElements),
      (
        "(fn bad [] unit/T (table/init handles values 0 0 1))",
        @dx.InvalidElements,
      ),
      ("(fn bad [] unit/T (table/copy fixed cells 0 0 1))", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/copy cells handles 0 0 1))", @dx.InvalidTable),
      (
        "(fn bad [] unit/T (table/set cells 0 1))",
        @dx.TypeMismatch("(Nullable i31/T)", "i32/T"),
      ),
      ("(fn bad [] i32/T (table/call cells 0 [] i32/T))", @dx.InvalidTableCall),
      (
        "(fn bad [] unit/T (table/call-values fixed 0 [] unit/T))",
        @dx.InvalidTableCall,
      ),
    ] {
    let forms = @dx.read(tables + form)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=form)
  }
}
