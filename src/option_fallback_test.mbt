///|
test "option fallback diagnostics distinguish the input, error and return type" {
  let prefix = "(import std/option :as o)\n(import std/result :as r)\n"
  for
    (body, expected) in [
      (
        "(fn run [(v (o/T i32/T))] (r/T i32/T text/T) (variant r/T Ok (try-option v :error false)))",
        @dx.LabeledArgumentTypeAt(
          "", 3, 83, "try-option", "error", "text/T", "bool/T",
        ),
      ),
      (
        "(fn run [(v (o/T i32/T))] (o/T i32/T) (variant o/T Some (try-option v :error false)))",
        @dx.PropagationReturnAt("", 3, 58, "try-option", "r/T", "(o/T i32/T)"),
      ),
      (
        "(fn run [] (r/T i32/T text/T) (variant r/T Ok (try-option true :error \"bad\")))",
        @dx.ArgumentTypeAt("", 3, 59, "try-option", 1, "o/T", "bool/T"),
      ),
      (
        "(fn run [(v (o/T i32/T))] (r/T i32/T text/T) (variant r/T Ok (try-option v :error)))",
        @dx.ArgumentLabelAt(
          "", 3, 76, "try-option", "expected :error followed by one expression",
        ),
      ),
    ] {
    for command in [false, true] {
      let error = try {
        ignore(
          @dx.compile_source_with_loader(
            prefix + body + "\n(fn main [] unit/T ())",
            _ => "",
            command~,
          ),
        )
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=body)
    }
  }
}

///|
test "option fallback types flow into the inferred private result across imports" {
  let source =
    #|(import dep :as d)
    #|(import std/result :as r)
    #|(import std/option :as o)
    #|(fn/private (required T) [(v (o/T T))] _
    #|  (let x (try-option v :error (d/reason))
    #|    (variant r/T Ok x)))
    #|(fn run [] (r/T i32/T text/T) (required (variant o/T Some 42)))
    #|(fn main [] unit/T ())
  let library = "(fn reason [] text/T \"missing\")"
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => library,
      command~,
      type_at=(4, 40, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, ["(r/T T text/T)"])
    assert_eq(queried, wat)
  }
}

///|
test "known success still checks the fallback and mapper in command builds" {
  let prefix =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn bad [] (r/T i32/T i32/T)
  for
    (expression, label, want, got) in [
      (
        "(try-option (variant o/T Some 42) :error false)", "error", "i32/T", "bool/T",
      ),
      (
        "(try-result (variant (r/T i32/T i32/T) Ok 42) :map-error false)", "map-error",
        "(-> i32/T i32/T)", "bool/T",
      ),
    ] {
    let source = prefix +
      "\n  (variant r/T Ok " +
      expression +
      "))\n(fn main [] unit/T (do (bad) ()))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command=true))
      None
    } catch {
      err => Some(err)
    }
    guard error
      is Some(@dx.LabeledArgumentTypeAt(_, 4, _, _, actual, expected, received)) else {
      fail("expected a labeled argument error")
    }
    assert_eq((actual, expected, received), (label, want, got))
  }
}

///|
test "known failure checks the continuation with its declared success type" {
  let source =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn required [] (r/T i32/T i32/T)
    #|  (let n (try-option (variant (o/T i32/T) None) :error 42)
    #|    (variant r/T Ok (if n 0 1))))
    #|(fn main [] unit/T (do (required) ()))
  for command in [true, false] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command~))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 5, 25, "if", 1, "bool/T", "i32/T")),
    )
  }
}
