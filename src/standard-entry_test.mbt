///|
test "standard type queries use the live namespace without changing entry validation" {
  let session = @dx.CompileSession::new()
  let source =
    #|(import std/pair :as p)
    #|(struct T [(data (p/T bool/T i32/T))])
    #|(fn (get A) [(x T) (value A)] (p/T bool/T i32/T) (get x data))
  for
    ns in [
      "std/map", "std/map", "", "std/unregistered", "std/eq", "std/i32", "std/map",
    ] {
    let answers = []
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          source,
          _ => "",
          session~,
          emit_wat=false,
          check_namespace=ns,
          type_at=(3, 6, fn(t) { answers.push(t) }),
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    if ns == "std/map" {
      assert_eq(error, None)
      assert_eq(answers, ["(-> T A (p/T bool/T i32/T))"])
    } else if ns == "std/i32" {
      assert_eq(error, Some(@dx.DuplicateName("i32/T")))
      assert_eq(answers, [])
    } else {
      assert_eq(error, Some(@dx.InvalidName("get")))
      assert_eq(answers, [])
    }
  }
}

///|
test "standard checks retain the entry namespace when an edit introduces a specialization" {
  let session = @dx.CompileSession::new()
  for body in ["42", "(identity 42)", "42"] {
    let source = "(fn (identity A) [(x A)] A x)\n(fn get [] i32/T " + body + ")"
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        session~,
        emit_wat=false,
        check_namespace="std/map",
      ),
    )
  }
}
