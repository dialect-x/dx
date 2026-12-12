///|
test "derived enum values reject invalid declarations before use" {
  for
    (declaration, expected) in [
      (
        "(enum (Mode A) (Off)\n  (On A) :derive [e/Values])",
        @dx.InvalidDeriveAt(
          "model", 3, 4, "cannot derive 'e/Values' because case 'On' takes a payload",
        ),
      ),
      (
        "(struct Mode [] :derive [e/Values])",
        @dx.InvalidDeriveAt(
          "model", 2, 26, "cannot derive 'e/Values' on a record",
        ),
      ),
    ] {
    let library = "(import std/enum :as e)\n" + declaration
    let error = try {
      ignore(@dx.compile_source_with_loader("(import model)", _ => library))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "derived enum values require the imported trait and a single implementation" {
  for
    (declaration, expected) in [
      (
        "(enum State (Off) :derive [other/Values])",
        @dx.UnsupportedDerive("other/Values"),
      ),
      (
        "(enum State (Off) :derive [e/Values e/Values])",
        @dx.DuplicateImpl("std/enum/Values", "State"),
      ),
      (
        "(enum State (Off) :derive [e/Values]) (fn custom [] (array/T State) (array/literal State)) (impl e/Values State (values custom))",
        @dx.DuplicateImpl("std/enum/Values", "State"),
      ),
      (
        "(enum State (Off)) (fn states [] (array/T State) (e/values))",
        @dx.MissingImpl("std/enum/Values", "State"),
      ),
    ] {
    let forms = @dx.read("(import std/enum :as e) " + declaration)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=declaration)
  }
}

///|
test "derived enum values keep case queries symbolic without changing output" {
  let source =
    #|(import std/enum)
    #|(enum (Flag A) (Off) (On) :derive [enum/Values])
    #|(fn flags [] (array/T (Flag i32/T)) (enum/values))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  for
    (line, column, expected) in [
      (2, 17, "(-> (Flag A))"),
      (3, 39, "(-> (array/T (Flag i32/T)))"),
    ] {
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      type_at=(line, column, fn(t) { answers.push(t) }),
    )
    assert_eq(answers, [expected])
    assert_eq(queried, wat)
  }
}
