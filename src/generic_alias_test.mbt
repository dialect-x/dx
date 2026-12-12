///|
test "local generic alias type queries distinguish a binding from its uses" {
  let source =
    #|(fn (identity A) [(x A)] A x)
    #|(fn answer [] i32/T
    #|  (let pass identity
    #|    (if (pass true) (pass 42) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let plain = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    (line, column, expected) in [
      (3, 8, "(-> A A)"),
      (3, 13, "(-> A A)"),
      (4, 10, "(-> bool/T bool/T)"),
      (4, 22, "(-> i32/T i32/T)"),
    ] {
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [expected])
    assert_eq(queried, plain)
  }
}

///|
test "local generic alias preserves bounds and rejects ambiguous escapes" {
  let prefix = "(fn (identity A) [(x A)] A x) "
  for
    (source, expected) in [
      (
        "(fn f [] i32/T (let pass identity (let _ pass 42)))",
        @dx.CannotInfer("A"),
      ),
      (
        "(fn f [] i32/T (let pass (do identity) (pass 42)))",
        @dx.CannotInfer("A"),
      ),
      (
        "(fn f [] bool/T (let (pass (-> i32/T i32/T)) identity (pass true)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn f [] bool/T (let (identity (-> i32/T i32/T)) identity ((identity bool/T) true)))",
        @dx.WrongArity("identity", 0),
      ),
      (
        "(import std/equal) (struct Token []) (fn f [(x Token)] bool/T (let same equal/same (same x x)))",
        @dx.MissingImpl("equal/Eq", "Token"),
      ),
      (
        "(import std/equal) (fn (f T) [(x T)] bool/T (let same equal/same (same x x)))",
        @dx.MissingImpl("equal/Eq", "T"),
      ),
      (
        "(import std/option :as o) (fn f [] bool/T (let pass option/value-or true))",
        @dx.MissingImport("option/value-or"),
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected))
  }
}

///|
test "local generic alias needs no specialization until used" {
  let source =
    #|(fn (id T) [(x T)] T x)
    #|(fn main [] unit/T (let untyped id ()))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(command.contains("ref.func"), msg=command)
  assert_false(command.contains("call 1"), msg=command)
}
