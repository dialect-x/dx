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

///|
test "byte storage compares signed immediate sizes with segment overhead" {
  for
    (values, op) in [
      ("0 1 2 3 4 5 6 7 8 9 10 11", "array.new_fixed $bytes 12"),
      ("0 1 2 3 4 5 6 7 8 9 10 11 12", "array.new_data $bytes $byteData0"),
      ("64 65 66 67 68 69", "array.new_fixed $bytes 6"),
      ("64 65 66 67 68 69 70", "array.new_data $bytes $byteData0"),
      ("-1 255 511", "array.new $bytes (i32.const -1) (i32.const 3)"),
      ("-64 63 192 319 0 1 2 3 4 5 6 7", "array.new_fixed $bytes 12"),
      ("-65 63 192 319 0 1 2 3 4 5 6 7", "array.new_data $bytes $byteData0"),
      ("0 1 2 3 4 5 6 7 8 9 10 11 x", "array.new_fixed $bytes 13"),
    ] {
    let source =
      $|(module/exports explicit)
      $|(fn buffer [(x i32/T)] byte-array/T (byte-array/literal \{values}))
      $|(export "buffer" buffer)
      $|(fn main [] unit/T ())
    for command in [false, true] {
      let wat = @dx.compile_source_with_loader(source, _ => "", command~)
      assert_true(wat.contains(op), msg=wat)
      assert_eq(wat.contains("(data $byteData"), op.contains("new_data"))
    }
  }
}

///|
test "byte segments share low bytes across live functions and stay passive" {
  let source =
    #|(passive-data user [42])
    #|(fn a [] byte-array/T (byte-array/literal -128 -127 -126 -125 -124 -123 -122))
    #|(fn b [] byte-array/T (byte-array/literal 128 129 130 131 132 133 134))
    #|(fn c [] byte-array/T (byte-array/literal 134 133 132 131 130 129 128))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_eq(wat.split("(data $byteData").count(), 3)
  assert_eq(wat.split("array.new_data $bytes $byteData0 ").count(), 3)
  assert_true(wat.contains("array.new_data $bytes $byteData1 "))
  assert_false(wat.contains("data.drop $byteData"))
}
