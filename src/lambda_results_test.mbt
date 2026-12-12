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
