///|
test "equality tables widen entries without narrowing or changing nullability" {
  let base =
    #|(import/global seed "m" "seed" structref)
    #|(import/global (mut changing) "m" "changing" i31/T)
    #|(table mixed (Nullable eq/T) 4)
    #|(table fixed eq/T 1 :init (eq/of-ref (as i31/T (i31/from-i32 -3))))
    #|(table records structref 1 :init (global/get seed))
    #|(table arrays (Nullable arrayref) 1)
    #|(global n i31/T (i31/from-i32 0))
    #|(passive-elements refs (Nullable eq/T) [(eq/of-ref (ref/null i31/T))])
  let good =
    #|(elements mixed 0 [(ref/nullable (eq/of-ref (global/get n)))])
    #|(fn copy [] unit/T
    #|  (do (table/copy mixed records 0 0 1)
    #|    (table/copy mixed arrays 1 0 1)
    #|    (table/init mixed refs 2 0 1)))
  let wat = @dx.compile_wat(@dx.read(base + good))
  assert_true(wat.contains("(table 4 (ref null eq))"))
  assert_true(wat.contains("(table 1 (ref eq) (ref.i31 (i32.const -3)))"))
  for
    (form, expected) in [
      ("(table t eq/T 1)", @dx.InvalidTable),
      (
        "(table t eq/T 1 :init (eq/of-ref (ref/null i31/T)))",
        @dx.TypeMismatch("eq/T", "(Nullable eq/T)"),
      ),
      (
        "(table t eq/T 1 :init (eq/of-ref (global/get n)))",
        @dx.UnknownGlobal("n"),
      ),
      (
        "(elements mixed 0 [(eq/of-ref (ref/null extern/T))])",
        @dx.ExpectedGCReference("(Nullable extern/T)"),
      ),
      (
        "(elements fixed 0 [(eq/of-ref (global/get changing))])",
        @dx.MutableGlobalInitializer("changing"),
      ),
      ("(fn bad [] unit/T (table/copy records fixed 0 0 1))", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/copy arrays records 0 0 1))", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/init fixed refs 0 0 1))", @dx.InvalidElements),
      (
        "(fn bad [] unit/T (table/set mixed 0 (ref/null extern/T)))",
        @dx.TypeMismatch("(Nullable eq/T)", "(Nullable extern/T)"),
      ),
      ("(fn bad [] i32/T (table/call mixed 0 [] i32/T))", @dx.InvalidTableCall),
      (
        "(fn bad [] unit/T (table/call-values records 0 [] unit/T))",
        @dx.InvalidTableCall,
      ),
    ] {
    let forms = @dx.read(base + form)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=form)
  }
}
