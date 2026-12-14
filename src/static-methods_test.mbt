///|
test "static trait calls use an explicit type and check only value parameters" {
  let prefix =
    #|(trait Make (make [i32/T] Self :static) (read [Self] i32/T))
    #|(fn identity [(n i32/T)] i32/T n)
    #|(impl Make i32/T (make identity) (read identity))
    #|
  let wat = @dx.compile_wat(
    @dx.read(prefix + "(fn call [] i32/T (method/static Make make i32/T 42))"),
  )
  assert_true(wat.contains("i32.const 42"))
  for
    (body, expected) in [
      (
        "(fn call [] i32/T (method/static Make make bool/T 0))",
        @dx.MissingImpl("Make", "bool/T"),
      ),
      (
        "(fn call [] i32/T (method/static Make make i32/T))",
        @dx.WrongArity("make", 1),
      ),
      (
        "(fn call [] i32/T (method/static Make make i32/T true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn call [] i32/T (method Make make 42))",
        @dx.MethodDispatch("make", "method/static"),
      ),
      (
        "(fn call [] i32/T (method/static Make read i32/T 42))",
        @dx.MethodDispatch("read", "method"),
      ),
      (
        "(fn (bad A) [] A (method/static Make make A 0))",
        @dx.MissingImpl("Make", "A"),
      ),
      (
        "(impl Make bool/T (make identity) (read identity))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(prefix + body)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected), msg=body)
  }
}

///|
test "static trait diagnostics retain the source position after the type" {
  let lib =
    #|(trait Make (make [i32/T] Self :static))
    #|(struct Box [(n i32/T)])
    #|(fn/private make [(n i32/T)] Box (new Box n))
    #|(impl Make Box (make make))
  let prefix = "(import model :as m)\n(fn call [] m/Box\n  "
  for
    (call, expected) in [
      (
        "(method/static m/Make make m/Box true)",
        @dx.ArgumentTypeAt("", 3, 36, "make", 1, "i32/T", "bool/T"),
      ),
      (
        "(method m/Make make 1)",
        @dx.MethodDispatchAt("", 3, 4, "make", "method/static"),
      ),
    ] {
    let actual = try {
      ignore(@dx.compile_source_with_loader(prefix + call + ")", _ => lib))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected), msg=call)
  }
}

///|
test "static trait methods cannot enter a packed view even with a Self input" {
  let source =
    #|(trait Factory (copy [Self] Self :static))
    #|(trait/view Packed :of Factory :pack pack)
  let forms = @dx.read(source)
  let actual = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    actual,
    Some(
      @dx.InvalidTraitObject(
        "static methods cannot be packed into a trait object",
      ),
    ),
  )
}
