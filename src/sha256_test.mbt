///|
test "std/sha256 accepts packed bytes through an alias" {
  let source =
    #|(import std/sha256 :as sha)
    #|(fn raw [(bytes byte-array/T)] byte-array/T (sha/digest bytes))
    #|(fn key [(bytes byte-array/T)] text/T (sha/hex bytes))
  ignore(@dx.compile_source_with_loader(source, _ => ""))
}
