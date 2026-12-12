///|
test "payload-free enum constructors share the base heap in libraries and commands" {
  let source =
    #|(module/exports explicit)
    #|(enum Mode (First) (Second) (Last))
    #|(fn make [] Mode (variant Mode Last))
    #|(export "make" make)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_true(wat.contains("(struct.new $e0 (i32.const 2))"), msg=wat)
    assert_false(wat.contains("$e0c"), msg=wat)
  }
}

///|
test "generic mixed enum keeps subtypes even when the first case is empty" {
  let source =
    #|(enum (Choice A) (Empty) (Full A))
    #|(fn empty [] (Choice i32/T) (variant _ Empty))
    #|(fn full [] (Choice i32/T) (variant _ Full 7))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_true(wat.contains("(struct.new $e0c0 (i32.const 0))"), msg=wat)
  assert_true(
    wat.contains("(struct.new $e0c1 (i32.const 1) (i32.const 7))"),
    msg=wat,
  )
}
