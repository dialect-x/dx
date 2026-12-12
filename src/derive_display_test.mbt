///|
test "derived display rejects missing field bounds and conflicting implementations" {
  let prefix = "(import std/text :as t) (struct Token []) "
  for
    (source, expected) in [
      (
        "(struct (Row A) [(item A) (key Token)] :derive [t/Display])",
        @dx.DerivedFieldMissingImpl("Row", "key", "text/Display", "Token"),
      ),
      (
        "(enum Message (Empty) (Pair bool/T Token) :derive [t/Display])",
        @dx.DerivedFieldMissingImpl(
          "Message", "Pair[2]", "text/Display", "Token",
        ),
      ),
      (
        "(struct (Box A) [(item A)] :derive [t/Display]) (fn show [(x (Box Token))] text/T (t/of x))",
        @dx.MissingImpl("text/Display", "Token"),
      ),
      (
        "(struct Row [] :derive [t/Display]) (fn show [(x Row)] text/T \"row\") (impl t/Display Row (display show))",
        @dx.DuplicateImpl("text/Display", "Row"),
      ),
      (
        "(import std/list) (struct Row [(xs (list/T Token))] :derive [t/Display])",
        @dx.DerivedFieldMissingImpl("Row", "xs", "text/Display", "Token"),
      ),
      (
        "(import std/vector) (fn show [(xs (vector/T Token))] text/T (t/of xs))",
        @dx.MissingImpl("text/Display", "Token"),
      ),
      (
        "(import std/pair) (struct Row [(p (pair/T i32/T Token))] :derive [t/Display])",
        @dx.DerivedFieldMissingImpl("Row", "p", "text/Display", "Token"),
      ),
      (
        "(struct Row [] :derive [other/Display])",
        @dx.UnsupportedDerive("other/Display"),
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
test "derived display locates the missing nested implementation in the imported module" {
  let lib =
    #|(import std/text :as show)
    #|(import std/option :as opt)
    #|(struct Token [])
    #|(enum (Event A) (Add A) (Delete (opt/T Token)) :derive [show/Display])
  let err = try {
    ignore(@dx.compile_source_with_loader("(import model)", _ => lib))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    err,
    Some(
      @dx.DerivedFieldMissingImplAt(
        "model",
        4,
        34,
        "Event",
        "Delete[1]",
        "show/Display",
        "Token",
        required_by=[("show/Display", "(opt/T Token)")],
      ),
    ),
  )
}
