///|
test "mapped propagation checks the mapper's input, output and label at the use site" {
  let prefix =
    #|(import std/result :as r)
    #|(fn describe [(b bool/T)] text/T "bad")
    #|(fn run [(x (r/T i32/T i32/T))] (r/T i32/T text/T)
  for
    (suffix, expected) in [
      (
        ":map-error describe",
        @dx.LabeledArgumentTypeAt(
          "", 4, 44, "try-result", "map-error", "(-> i32/T text/T)", "(-> bool/T text/T)",
        ),
      ),
      (
        ":map-error (lambda [n] n)",
        @dx.LambdaResultTypeAt("", 4, 56, "text/T", "i32/T"),
      ),
      (
        ":map-error",
        @dx.ArgumentLabelAt(
          "", 4, 33, "try-result", "expected :map-error followed by one callback",
        ),
      ),
      (
        ":wrong describe",
        @dx.ArgumentLabelAt(
          "", 4, 33, "try-result", "expected :map-error followed by one callback",
        ),
      ),
    ] {
    let source = prefix +
      "\n  (variant r/T Ok (try-result x " +
      suffix +
      ")))\n(fn main [] unit/T ())"
    for command in [false, true] {
      let error = try {
        ignore(@dx.compile_source_with_loader(source, _ => "", command~))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=suffix)
    }
  }
}

///|
test "mapped propagation preserves imported mapper signatures in type queries" {
  let library =
    #|(fn describe [(b bool/T)] text/T (if b "yes" "no"))
  let source =
    #|(import std/result :as r)
    #|(import lib :as d)
    #|(fn run [(x (r/T i32/T bool/T))] (r/T i32/T text/T)
    #|  (variant r/T Ok (try-result x :map-error d/describe)))
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => library,
      command~,
      type_at=(4, 44, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, ["(-> bool/T text/T)"])
    assert_eq(queried, wat)
  }
}
