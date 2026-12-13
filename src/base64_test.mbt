///|
test "std/base64 alias exposes the decoder error type and keeps buffers distinct from text" {
  let source =
    #|(import std/base64 :as codec)
    #|(import std/result)
    #|(fn parse [(s text/T)] (result/T byte-array/T codec/Error) (codec/decode s))
  ignore(@dx.compile_source_with_loader(source, _ => ""))
  let bad = source + "\n(fn bad [] text/T (codec/encode \"abc\"))"
  let error = try {
    ignore(@dx.compile_source_with_loader(bad, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt("", 4, 33, "codec/encode", 1, "byte-array/T", "text/T"),
    ),
  )
}
