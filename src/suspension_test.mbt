///|
test "suspension replies bind as native values and pack only on escape" {
  let prefix =
    #|(import std/pair)
    #|(tag ask [i32/T] [i64/T i32/T f32/T])
  let direct = @dx.compile_wat(
    @dx.read(
      prefix +
      "\n" +
      (
        #|(fn work [] i32/T
        #|  (let [a [b _]] (cont/suspend ask 40) (- (i64/low-bits a) b)))
        #|(fn ignored [] i32/T (let [_ _] (cont/suspend ask 0) 42))
      ),
    ),
  )
  assert_true(
    direct.contains("(tag (param i32) (result i64) (result i32) (result f32))"),
  )
  assert_true(direct.contains("drop drop drop"))
  assert_false(direct.contains("struct.new $r"))
  let packed = @dx.compile_wat(
    @dx.read(
      prefix +
      "\n(fn work [] (pair/T i64/T (pair/T i32/T f32/T)) (cont/suspend ask 0))",
    ),
  )
  assert_true(packed.contains("struct.new $r"))
}

///|
test "multi-reply tags check every resume argument and reject exception uses" {
  let cases : Array[(String, @dx.CompileError)] = [
    ("(throw ask)", @dx.ExpectedExceptionTag("ask")),
    ("(try 0 (catch ask [] 1))", @dx.ExpectedExceptionTag("ask")),
    (
      "(cont/resume k (:on ask :switch))",
      @dx.TypeMismatch("[i64/T i32/T]", "i32/T"),
    ),
    (
      "(cont/resume k (:on ask [r] (cont/resume r 1)))",
      @dx.WrongArity("cont/resume", 2),
    ),
    (
      "(cont/resume k (:on ask [r] (cont/resume r 1 2)))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(cont/resume k (:on ask [r] (cont/resume r (i64/from-i32 1) true)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(cont/suspend ask)", @dx.MissingImport("std/pair")),
  ]
  for entry in cases {
    let (body, expected) = entry
    let forms = @dx.read(
      "(tag ask [] [i64/T i32/T]) (fn f [(k (cont/T i32/T))] i32/T " +
      body +
      ")",
    )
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
test "imported multi-reply tag aliases resolve inside a generic function" {
  let modules = {
    "dialog": (
      #|(import std/pair)
      #|(type/alias Wide i64/T)
      #|(import/tag ask "host" "ask" [] [Wide i32/T])
      #|(fn (work A) [(value A)] A (let [_ _] (cont/suspend ask) value))
      #|(fn start [] i32/T (work 42))
    ),
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      (
        #|(import dialog :as d)
        #|(fn run [] i32/T
        #|  (cont/resume (cont/new (ref/func d/start))
        #|    (:on d/ask [k] (cont/resume k (i64/from-i32 1) 2))))
      ),
    ),
    modules,
  )
  assert_true(wat.contains("(tag (result i64) (result i32))"))
}

///|
test "multi-result handlers join on stack values only when every arm permits it" {
  let prefix =
    #|(import std/pair)
    #|(tag pause [i32/T] i32/T)
    #|(tag stop [])
    #|(fn run [(k (cont/T [i32/T i64/T])) (saved (pair/T i32/T i64/T))] i32/T
    #|  (let [a b] (cont/resume k
    #|    (:on pause [x rest] (cont/resume rest x))
  fn check(arm : String) -> String raise {
    let source = prefix +
      "\n    (:on stop [_] " +
      arm +
      "))\n    (- a (i64/low-bits b))))"
    let wat = @dx.compile_wat(@dx.read(source))
    for body in wat.split("(func ") {
      if body.contains("block $resumeDone") {
        return body.to_owned()
      }
    }
    fail("expected resume handler")
  }
  for arm in ["(pair/make 44 (i64/literal \"2\"))", "(return 42)"] {
    let wat = check(arm)
    assert_true(wat.contains("block $resumeDone (result i32 i64)"))
    assert_false(wat.contains("struct.new $r"))
    assert_false(wat.contains("struct.get $r"))
  }
  let retained = check("saved")
  assert_true(retained.contains("block $resumeDone (result (ref $r"))
  assert_true(retained.contains("struct.get $r"))
}

///|
test "switch checks the middle final result independently of the outgoing arguments" {
  let forms = @dx.read(
    (
      #|(tag move [] [i32/T i64/T i32/T])
      #|(fn run [(peer (cont/T (cont/T i32/T [i32/T f64/T i32/T]) [i32/T i64/T i32/T]))] i32/T
      #|  (cont/switch peer move))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.TypeMismatch("[i32/T f64/T i32/T]", "[i32/T i64/T i32/T]")),
  )
}

///|
test "immediate generic resumption specializes a native entry and keeps both results" {
  let source =
    #|(import std/pair)
    #|(fn/private (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    #|(fn run [] i32/T
    #|  (let [a b] (cont/resume (cont/new (ref/values duplicate)) 21)
    #|    (+ a b)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (param i32) (result i32 i32))"))
  assert_true(wat.contains("(cont.new $cont"))
  assert_true(wat.contains("(resume $cont"))
  assert_false(wat.contains("call_ref "))
}

///|
test "immediate generic resumption separates handlers from arguments in diagnostics" {
  let prefix =
    #|(import std/cont :as c)
    #|(tag ask [i32/T] i32/T)
    #|(fn (same A) [(x A) (y A)] A x)
    #|(fn run [] i32/T
  for
    (args, expected) in [
      (
        "21 true",
        @dx.ArgumentTypeAt("", 5, 40, "c/resume", 2, "i32/T", "bool/T"),
      ),
      (
        "21 (:on ask [n rest] n)",
        @dx.CallArityAt("", 5, 4, "c/resume", 2, 1, type_arguments=false),
      ),
      ("21 21 (:on ask [rest] 42)", @dx.WrongArity("ask", 2)),
      ("21 21 (:on ask [n rest] false)", @dx.TypeMismatch("i32/T", "bool/T")),
    ] {
    let source = prefix + "\n  (c/resume (c/new (ref/func same)) " + args + "))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=args)
  }
}

///|
test "generic continuation binding combines prefix types and remaining inputs" {
  let source =
    #|(import std/pair)
    #|(fn/private (both A B) [(x A) (y B)] (pair/T A B) (pair/make x y))
    #|(fn make [] (cont/T i64/T [i32/T i64/T])
    #|  (cont/bind (cont/new (ref/values both)) 40))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (param i32) (param i64) (result i32 i64))"))
  assert_true(wat.contains("(func (param i64) (result i32 i64))"))
  assert_true(wat.contains("(cont.bind $cont"))
}

///|
test "generic continuation binding rejects conflicting prefix and suffix types" {
  let prefix =
    #|(fn (same A) [(x A) (y A)] A x)
    #|(fn make [] (cont/T bool/T bool/T)
  for
    (args, expected) in [
      ("1", @dx.TypeMismatch("(cont/T bool/T bool/T)", "(cont/T i32/T i32/T)")),
      ("true 1", @dx.TypeMismatch("bool/T", "i32/T")),
      ("true false true", @dx.WrongArity("cont/bind", 2)),
    ] {
    let forms = @dx.read(
      prefix + "\n  (cont/bind (cont/new (ref/func same)) " + args + "))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=args)
  }
}
