///|
test "extern references retain nullability and stay outside GC casts" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import/fn echo "host" "echo" [extern/T] (Nullable extern/T))
        #|(fn relay [(v extern/T)] (Nullable extern/T) (echo v))
      ),
    ),
  )
  assert_true(wat.contains("(param (ref extern)) (result (ref null extern))"))
  for
    (input, output) in [
      ("extern/T", "eq/T"),
      ("eq/T", "extern/T"),
      ("extern/T", "byte-array/T"),
      ("byte-array/T", "extern/T"),
      ("(Nullable extern/T)", "extern/T"),
      ("(Nullable extern/T)", "(Nullable eq/T)"),
    ] {
    let forms = @dx.read("(fn f [(v \{input})] \{output} v)")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.TypeMismatch(output, input)))
  }
  for
    (body, expected) in [
      ("(eq/of-ref v)", @dx.ExpectedGCReference("extern/T")),
      ("(ref/same v v)", @dx.ExpectedGCReference("extern/T")),
      ("(ref/test byte-array/T v)", @dx.ExpectedGCReference("extern/T")),
      ("(ref/cast extern/T v)", @dx.InvalidCastTarget("extern/T")),
    ] {
    let forms = @dx.read("(fn f [(v extern/T)] bool/T \{body})")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "external tables accept handles and reject callback operations" {
  let tables =
    #|(table handles (Nullable extern/T) 2)
    #|(table callbacks funcref 1)
    #|(import/table fixed "host" "fixed" extern/T 1)
    #|(fn value [] i32/T 1)
  let wat = @dx.compile_wat(
    @dx.read(tables + "(fn read [] (Nullable extern/T) (table/get handles 0))"),
  )
  assert_true(wat.contains("(table 2 (ref null extern))"))
  for
    (form, expected) in [
      ("(table t extern/T 1)", @dx.InvalidTable),
      ("(fn bad [] unit/T (table/copy fixed handles 0 0 1))", @dx.InvalidTable),
      (
        "(passive-elements p (Nullable extern/T) [(ref/null extern/T)]) (fn bad [] (array/T extern/T) (array/from-elements extern/T p 0 1))",
        @dx.TypeMismatch("extern/T", "(Nullable extern/T)"),
      ),
      (
        "(table t (Nullable extern/T) 1 :init (ref/func value))",
        @dx.InvalidTable,
      ),
      (
        "(table t (Nullable extern/T) 1 :init (ref/values value))",
        @dx.InvalidTable,
      ),
      (
        "(table t (Nullable extern/T) 1 :init (ref/null eq/T))",
        @dx.InvalidTable,
      ),
      ("(elements handles 0 [value])", @dx.InvalidElements),
      ("(elements handles 0 [(ref/null-func)])", @dx.InvalidElements),
      (
        "(passive-elements p extern/T [(ref/null extern/T)])",
        @dx.InvalidElements,
      ),
      (
        "(fn bad [] i32/T (table/call handles 0 [] i32/T))",
        @dx.InvalidTableCall,
      ),
      (
        "(fn bad [] unit/T (table/call-values handles 0 [] unit/T))",
        @dx.InvalidTableCall,
      ),
      (
        "(fn bad [] unit/T (table/set handles 0 (ref/null-func)))",
        @dx.TypeMismatch("(Nullable extern/T)", "funcref"),
      ),
      (
        "(fn bad [] unit/T (table/copy handles callbacks 0 0 1))",
        @dx.InvalidTable,
      ),
      (
        "(fn bad [] unit/T (table/copy callbacks handles 0 0 1))",
        @dx.InvalidTable,
      ),
      (
        "(passive-elements p [value]) (fn bad [] unit/T (table/init handles p 0 0 1))",
        @dx.InvalidElements,
      ),
    ] {
    let forms = @dx.read(tables + form)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=form)
  }
}
