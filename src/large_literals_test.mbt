///|
test "array literals split only beyond the V8 fixed array limit" {
  for count in [10000, 10001, 10002] {
    let items = "1 ".repeat(count)
    let source =
      $|(fn values [] (array/T i32/T) (array/literal i32/T \{items}))
    let wat = @dx.compile_source_with_loader(source, _ => "")
    assert_true(wat.contains("array.new_fixed $a0 10000 "))
    assert_eq(wat.contains("array.copy "), count > 10000)
    assert_eq(wat.contains("array.new_fixed $a0 1 "), count == 10002)
  }
}
