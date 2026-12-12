///|
test "derived enum equality compares two tags regardless of case count" {
  for count in [1, 2, 8, 32, 128] {
    let cases = Array::makei(count, i => "(Case\{i})").join(" ")
    let source =
      $|(import std/equal)
      $|(enum Mode \{cases} :derive [equal/Eq])
      $|(fn same [(a Mode) (b Mode)] bool/T (equal/same a b))
      $|(export "same" same)
      $|(fn main [] unit/T ())
    let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
    assert_true(
      wat.contains(
        "(i32.eq (struct.get $e0 0 (local.get 0)) (struct.get $e0 0 (local.get 1)))",
      ),
    )
    assert_false(wat.contains("br_table"))
  }
}
