///|
test "exception tables preserve nullability and reject unrelated heaps" {
  let base =
    #|(import/global seed "m" "seed" exception)
    #|(table slots (Nullable exception) 2 4)
    #|(table live exception 1 :init (global/get seed))
    #|(table refs (Nullable eq/T) 2)
    #|(passive-elements clear (Nullable exception) [(ref/null exception)])
  let valid =
    #|(elements slots 0 [(ref/nullable (global/get seed))])
    #|(fn reset [] unit/T
    #|  (do (table/copy slots live 0 0 1)
    #|    (table/init slots clear 1 0 1)))
    #|(fn again [] unit/T (rethrow (table/get slots 0)))
  let wat = @dx.compile_wat(@dx.read(base + valid))
  assert_true(wat.contains("(table 2 4 (ref null exn))"))
  assert_true(wat.contains("(table 1 (ref exn) (global.get 0))"))
  for
    (form, expected) in [
      ("(table t exception 0)", @dx.InvalidTable),
      ("(table t exception 1 :init (ref/null exception))", @dx.InvalidTable),
      ("(elements slots 0 [(ref/null eq/T)])", @dx.InvalidElements),
      ("(fn bad [] unit/T (table/init refs clear 0 0 1))", @dx.InvalidElements),
      ("(fn bad [] unit/T (table/copy live slots 0 0 1))", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/copy refs slots 0 0 1))", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/copy slots refs 0 0 1))", @dx.InvalidTable),
      (
        "(fn bad [] unit/T (table/set slots 0 (ref/null eq/T)))",
        @dx.TypeMismatch("(Nullable exception)", "(Nullable eq/T)"),
      ),
      (
        "(fn bad [] unit/T (table/call slots 0 [] unit/T))",
        @dx.InvalidTableCall,
      ),
    ] {
    let forms = @dx.read(base + form)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=form)
  }
}
