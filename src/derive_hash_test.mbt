///|
test "derived enum hash reads the tag directly regardless of case count" {
  for count in [1, 2, 8, 32, 128] {
    let cases = Array::makei(count, i => "(Case\{i})").join(" ")
    let source =
      $|(import std/equal)
      $|(import std/hash)
      $|(enum Mode \{cases} :derive [equal/Eq hash/Hash])
      $|(fn code [(value Mode)] i32/T (hash/of value))
      $|(export "code" code)
      $|(fn main [] unit/T ())
    let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
    assert_true(wat.contains("(result i32) (struct.get $e0 0 (local.get 0)))"))
    assert_false(wat.contains("br_table"))
    assert_false(wat.contains("i32.eq"))
  }
}

///|
test "derived enum ordering uses integer comparison without a case table" {
  let source =
    #|(import std/equal)
    #|(import std/order)
    #|(enum Mode (First) (Second) (Third) (Last) :derive [equal/Eq order/Ord])
    #|(fn compare [(a Mode) (b Mode)] order/T (order/compare a b))
    #|(export "compare" compare)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("br_table"))
  assert_true(wat.contains("i32.lt_s"))
  assert_eq(wat.split("struct.get $e").count(), 3)
}
