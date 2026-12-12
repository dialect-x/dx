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
    ("(cont/resume k (:on ask :switch))", @dx.InvalidSwitchTag),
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
      #|(import-tag ask "host" "ask" [] [Wide i32/T])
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
