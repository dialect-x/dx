///|
test "closure casts require stable signatures and stay separate from direct imports" {
  let prefix =
    #|(struct Local [(n i32/T)])
    #|(type/alias Step (-> i32/T i32/T))
  for
    (source, expected) in [
      (
        "(fn bad [(v eq/T)] bool/T (ref/test (-> Local i32/T) v))",
        @dx.InvalidCastTarget("(-> Local i32/T)"),
      ),
      (
        "(fn bad [(v eq/T)] bool/T (ref/test (Nullable (-> i32/T Local)) v))",
        @dx.InvalidCastTarget("(Nullable (-> i32/T Local))"),
      ),
      (
        "(fn bad [(v eq/T)] bool/T (match v ((:is (-> (array/T Local) Step) _) true) (_ false)))",
        @dx.InvalidPattern,
      ),
      ("(import/fn step \"host\" \"step\" [Step] i32/T)", @dx.InvalidImport),
      (
        "(import/fn step \"host\" \"step\" [] (Nullable Step))",
        @dx.InvalidImport,
      ),
      (
        "(import std/pair) (import/values pair \"host\" \"pair\" [] (pair/T i32/T Step))",
        @dx.InvalidImport,
      ),
    ] {
    let forms = @dx.read(prefix + "\n" + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "closure patterns share coverage with structs and equivalent signatures" {
  let prefix = "(type/alias Step (-> i32/T i32/T)) (fn read [(x eq/T)] i32/T (match x "
  for
    arms in [
      "((struct _) 1) ((:is Step _) 2)", "((:is Step _) 1) ((:is (-> i32/T i32/T) _) 2)",
    ] {
    let forms = @dx.read(prefix + arms + " (_ 0)))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.UnreachablePattern))
  }
}
