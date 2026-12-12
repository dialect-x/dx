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
        "(enum (Boxed A) (Values (array/T A)) :derive [j/Encode]) (fn bad [(x (Boxed Token))] j/T (j/of x))",
        @dx.MissingImpl("std/json/Encode", "Token"),
      ),
      (
        "(struct Row [] :derive [j/Encode]) (fn custom [(x Row)] j/T (variant j/T Null)) (impl j/Encode Row (encode custom))",
        @dx.DuplicateImpl("std/json/Encode", "Row"),
      ),
      (
        "(enum Tag (A) (B i32/T Token) :derive [j/Encode])",
        @dx.DerivedFieldMissingImpl("Tag", "B[2]", "std/json/Encode", "Token"),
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

///|
test "derived JSON checks decoder bounds and rejects lossy packed fields" {
  let prefix = "(import std/json :as j) (struct Token []) "
  for
    (source, expected) in [
      (
        "(struct Row [(x Token)] :derive [j/Decode])",
        @dx.DerivedFieldMissingImpl("Row", "x", "std/json/Decode", "Token"),
      ),
      (
        "(struct (Row A) [(xs (array/T A))] :derive [j/Decode]) (fn bad [(x j/T)] (Row Token) (match ((j/decode (Row Token)) x) ((Ok r) r) (_ (trap))))",
        @dx.MissingImpl("std/json/Decode", "Token"),
      ),
      (
        "(enum (Boxed A) (Values (array/T A)) :derive [j/Decode]) (fn bad [(x j/T)] (Boxed Token) (match ((j/decode (Boxed Token)) x) ((Ok b) b) (_ (trap))))",
        @dx.MissingImpl("std/json/Decode", "Token"),
      ),
      (
        "(struct Row [(x i32/T :packed 8)] :derive [j/Decode])",
        @dx.InvalidField(
          "packed field 'x' requires a custom JSON decoder to check its range",
        ),
      ),
      (
        "(import std/result) (struct Row [] :derive [j/Decode]) (fn custom [(x j/T)] (result/T Row j/DecodeError) (variant _ Ok (new Row))) (impl j/Decode Row (decode custom))",
        @dx.DuplicateImpl("std/json/Decode", "Row"),
      ),
      (
        "(enum Choice (A) (B i32/T Token) :derive [j/Decode])",
        @dx.DerivedFieldMissingImpl(
          "Choice", "B[2]", "std/json/Decode", "Token",
        ),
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
test "derived JSON points at the nested field requiring a decoder" {
  let lib =
    #|(import std/json :as wire)
    #|(import std/option :as opt)
    #|(struct Token [])
    #|(struct Row [(key (opt/T Token))] :derive [wire/Decode])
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
        "wire/Decode",
        "Token",
        required_by=[("wire/Decode", "(opt/T Token)")],
      ),
    ),
  )
}

///|
test "derived JSON imports an enum with a phantom type and no text import" {
  let lib =
    #|(import std/json :as wire)
    #|(enum (State Tag) (Ready) (Done) :derive [wire/Decode wire/Encode])
  let source =
    #|(import model)
    #|(import std/json)
    #|(struct Token [])
    #|(fn roundtrip [(value json/T)] json/T
    #|  (match ((json/decode (model/State Token)) value)
    #|    ((Ok state) (json/of state))
    #|    (_ (trap))))
  ignore(@dx.compile_source_with_loader(source, _ => lib))
}

///|
test "derived JSON points at the payload type missing a decoder" {
  let lib =
    #|(import std/json :as wire)
    #|(enum State
    #|  (Ready)
    #|  (Failed Token)
    #|  :derive [wire/Decode])
    #|(struct Token [])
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
        11,
        "State",
        "Failed[1]",
        "wire/Decode",
        "Token",
        required_by=[],
      ),
    ),
  )
}
