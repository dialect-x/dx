///|
test "zero native results survive generic continuation binding and resumption" {
  let source =
    #|(fn/private work [(x i32/T)] unit/T ())
    #|(fn (begin-job A) [(f (FnRef A [])) (arg A)] (cont/T [])
    #|  (cont/bind (cont/new f) arg))
    #|(fn run [] unit/T (cont/resume (begin-job (ref/values work) 42)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (param i32))"))
  assert_true(wat.contains("(cont.bind "))
  assert_true(wat.contains("(resume "))
}

///|
test "zero native results and one unit value have distinct types" {
  for
    (expected, actual, ref_op) in [
      ("(cont/T [])", "(cont/T unit/T)", "ref/func"),
      ("(cont/T unit/T)", "(cont/T [])", "ref/values"),
    ] {
    let source =
      $|(fn/private work [] unit/T ())
      $|(fn make [] \{expected} (cont/new (\{ref_op} work)))
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.TypeMismatch(expected, actual)))
  }
}

///|
test "a zero native result hint rejects a unit callback at the argument" {
  let source =
    #|(fn/private work [(x bool/T)] unit/T ())
    #|(fn (run-job A) [(f (FnRef A [])) (arg A)] unit/T (apply f arg))
    #|(fn run [] unit/T (run-job (ref/func work) true))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt(
        "", 3, 28, "run-job", 1, "(FnRef bool/T [])", "(FnRef bool/T unit/T)",
      ),
    ),
  )
}
