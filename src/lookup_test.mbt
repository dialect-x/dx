///|
test "std/lookup infers the key from a nested pair through an alias" {
  let source =
    #|(import std/lookup :as l)
    #|(import std/pair)
    #|(import std/option)
    #|(fn read [(items (array/T (pair/T text/T i32/T)))] (option/T i32/T)
    #|  (l/get items true))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 5, 16, "l/get", 2, "text/T", "bool/T")),
  )
}

///|
test "std/lookup preserves the map hash requirement" {
  let source =
    #|(import std/lookup)
    #|(import std/map)
    #|(import std/equal)
    #|(import std/option)
    #|(struct Key [(id i32/T)] :derive [equal/Eq])
    #|(fn read [(table (map/T Key i32/T)) (key Key)] (option/T i32/T)
    #|  (lookup/get table key))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.MissingImpl("std/hash/Hash", "Key")))
}
