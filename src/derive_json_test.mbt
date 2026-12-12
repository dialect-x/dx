///|
test "derived JSON requires only the field encoders and rejects competing implementations" {
  let prefix = "(import std/json :as j) (struct Token []) "
  for
    (source, expected) in [
      (
        "(struct (Row A) [(id A) (payload Token)] :derive [j/Encode])",
        @dx.DerivedFieldMissingImpl(
          "Row", "payload", "std/json/Encode", "Token",
        ),
      ),
      (
        "(struct (Box A) [(values (array/T A))] :derive [j/Encode]) (fn encode [(x (Box Token))] j/T (j/of x))",
        @dx.MissingImpl("std/json/Encode", "Token"),
      ),
      (
        "(struct Row [] :derive [j/Encode]) (fn custom [(x Row)] j/T (variant j/T Null)) (impl j/Encode Row (encode custom))",
        @dx.DuplicateImpl("std/json/Encode", "Row"),
      ),
      (
        "(enum Tag (A) (B) :derive [j/Encode])",
        @dx.UnsupportedDerive("j/Encode"),
      ),
      (
        "(struct Row [] :derive [unknown/Encode])",
        @dx.UnsupportedDerive("unknown/Encode"),
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected), msg=source)
  }
}

///|
test "derived JSON diagnoses a nested missing encoder with the declaring namespace's aliases" {
  let lib =
    #|(import std/json :as wire)
    #|(import std/option :as opt)
    #|(struct Token [])
    #|(struct Row [(key (opt/T Token))] :derive [wire/Encode])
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
        20,
        "Row",
        "key",
        "wire/Encode",
        "Token",
        required_by=[("wire/Encode", "(opt/T Token)")],
      ),
    ),
  )
}
