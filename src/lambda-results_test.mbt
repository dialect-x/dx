///|
test "partial lambda results preserve symbolic queries and checked code" {
  let source =
    #|(import std/result)
    #|(fn (read A) [(x A)] A
    #|  (let f (lambda [(ok bool/T)] (result/T _ _)
    #|      (if ok (return (variant _ Ok x)) (variant _ Err false)))
    #|    (result/value-or (f true) x)))
    #|(fn main [] unit/T (do (read 42) (read true) ()))
  let explicit = source.replace(old="(result/T _ _)", new="(result/T A bool/T)")
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (column, expected) in [(42, "A"), (44, "bool/T")] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(got, wat)
    }
  }
}

///|
test "partial lambda results locate missing evidence and type conflicts" {
  let prefix = "(import std/result)\n(fn run [] unit/T (let f (lambda [] "
  for
    (body, expected) in [
      (
        "(result/T _ _) (variant _ Ok 42)",
        @dx.CannotInferLambdaResultAt("", 2, 49),
      ),
      (
        "(array/T _) (array/literal _)",
        @dx.CannotInferLambdaResultAt("", 2, 46),
      ),
      (
        "(result/T bool/T _) (variant _ Ok 42)",
        @dx.TypeArgumentMismatchAt("", 2, 47, "bool/T", "bool/T", "i32/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          prefix + body + ") ()))",
          _ => "",
          emit_wat=false,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "lambda array exits diagnose missing and conflicting evidence" {
  for
    (annotation, early, tail, expected) in [
      ("", "", "(array/literal _)", @dx.CannotInferArrayAt("", 3, 37)),
      ("_", "", "(array/literal _)", @dx.CannotInferLambdaResultAt("", 2, 34)),
      (
        "(array/T _)",
        "",
        "(array/literal _)",
        @dx.CannotInferLambdaResultAt("", 2, 43),
      ),
      (
        "",
        "",
        "(let inner (lambda [] (array/literal _ 42)) (array/literal _))",
        @dx.CannotInferArrayAt("", 3, 37),
      ),
      (
        "",
        " true",
        "(array/literal _ 42)",
        @dx.LambdaResultTypeAt("", 3, 5, "(array/T bool/T)", "(array/T i32/T)"),
      ),
    ] {
    let source =
      #|(fn run [] unit/T
      $|  (let f (lambda [(flag bool/T)] \{annotation}
      $|    (if flag (return (array/literal _\{early})) \{tail}))
      #|    ()))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "lambda array exits preserve captured types in both literal queries" {
  let source =
    #|(fn (run A) [(x A)] i32/T
    #|  (let f (lambda [(flag bool/T)]
    #|    (if flag (return (array/literal _)) (array/literal _ x)))
    #|    (array/length (f true))))
    #|(fn main [] unit/T (do (run true) (run 42) ()))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    for column in [37, 56] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, ["A"])
      assert_eq(got, wat)
    }
  }
}

///|
test "generic callback array results preserve both literal queries" {
  let source =
    #|(fn (run A) [(get (-> bool/T A)) (fallback A)] A (get true))
    #|(fn (count A) [(x A)] i32/T
    #|  (let xs (run
    #|    (lambda [flag]
    #|      (if flag (return (array/literal _)) (array/literal _)))
    #|    (array/literal _ x))
    #|    (array/length xs)))
    #|(fn main [] unit/T (do (count true) (count 42) ()))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    for column in [39, 58] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(5, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, ["A"])
      assert_eq(got, wat)
    }
  }
}

///|
test "generic callback array results diagnose missing and conflicting evidence" {
  for
    (item, fallback, expected) in [
      ("", "(array/literal _)", @dx.CannotInferArrayAt("", 5, 39)),
      (
        " 42",
        "(array/literal _ true)",
        @dx.ArrayElementTypeAt("", 5, 60, 1, "bool/T", "i32/T"),
      ),
      ("", "42", @dx.ArrayLiteralContextAt("", 5, 25, "i32/T")),
    ] {
    let source =
      #|(fn (run A) [(get (-> bool/T A)) (fallback A)] A (get true))
      #|(fn count [] unit/T
      #|  (let xs (run
      #|    (lambda [flag]
      $|      (if flag (return (array/literal _)) (array/literal _\{item})))
      $|    \{fallback})
      #|    ()))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}
