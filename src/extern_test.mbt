///|
test "extern references retain nullability and stay outside GC casts" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import-fn echo "host" "echo" [extern/T] (Nullable extern/T))
        #|(fn relay [(v extern/T)] (Nullable extern/T) (echo v))
      ),
    ),
  )
  assert_true(wat.contains("(param (ref extern)) (result (ref null extern))"))
  for
    (input, output) in [
      ("extern/T", "eq/T"),
      ("eq/T", "extern/T"),
      ("extern/T", "bytes/T"),
      ("bytes/T", "extern/T"),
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
      ("(ref/test bytes/T v)", @dx.ExpectedGCReference("extern/T")),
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
