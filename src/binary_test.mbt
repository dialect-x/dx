///|
test "binary emission delivers one complete scalar module" {
  let source = "(fn x [] i32/T -1)"
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x05\x01\x60\x00\x01\x7f\x03\x02\x01\x00\x07\x05\x01\x01x\x00\x00\x0a\x06\x01\x04\x00\x41\x7f\x0b",
  )
}

///|
test "binary emission preserves WAT fallback and check-only behavior" {
  let outputs = []
  let prefer_binary = bytes => outputs.push(bytes)
  for
    source in [
      "(fn x [] i32/T 42) (fn y [] i32/T (x))", "(fn x [] bool/T true)", "(module/name \"example\") (fn x [] i32/T 42)",
    ] {
    let expected = @dx.compile_source_with_loader(source, _ => "")
    assert_eq(
      @dx.compile_source_with_loader(source, _ => "", prefer_binary~),
      expected,
    )
  }
  assert_eq(
    @dx.compile_source_with_loader(
      "42",
      _ => "",
      emit_wat=false,
      prefer_binary~,
    ),
    "",
  )
  let failed = try {
    ignore(
      @dx.compile_source_with_loader(
        "(fn x [] i32/T 42) (fn y [] i32/T true)",
        _ => "",
        prefer_binary~,
      ),
    )
    false
  } catch {
    _ => true
  }
  assert_true(failed)
  assert_true(outputs.is_empty())
}
