///|
test "std/fold infers the callback item through an import alias" {
  let source =
    #|(import std/fold :as f)
    #|(fn run [] i32/T
    #|  (f/left (array/literal _ true) 0 (lambda [n x] (+ n x))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 3, 55, "+", 2, "i32/T", "bool/T")),
  )
}

///|
test "std/fold try-left infers the input of a fallible callback" {
  let source =
    #|(import std/fold :as f)
    #|(import std/result)
    #|(fn run [] (result/T i32/T bool/T)
    #|  (f/try-left (array/literal _ true) 0
    #|    (lambda [n x] (variant result/T Ok (+ n x)))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 5, 45, "+", 2, "i32/T", "bool/T")),
  )
}
