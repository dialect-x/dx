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
      "(fn x [] i32/T (let label \"abc\" 42))", "(fn x [(a i64/T)] i32/T 42)", "(fn x [(a i32/T)] i32/T a) (fn y [(b i32/T)] i32/T (i32/+ b (i32/* 2 (if/likely true (x b) 1))))",
      "(fn x [] i32/T 42) (fn y [] i32/T (if/unlikely true (x) 1))", "(fn x [(flag bool/T)] bool/T flag)",
      "(module/name \"example\") (fn x [] i32/T 42)",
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

///|
test "binary emission shares signatures and selects the second parameter" {
  let source =
    #|(fn first [(a i32/T) (b i32/T)] i32/T a)
    #|(fn second [(x i32/T) (y i32/T)] i32/T y)
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x07\x01\x60\x02\x7f\x7f\x01\x7f\x03\x03\x02\x00\x00\x07\x12\x02\x05first\x00\x00\x06second\x00\x01\x0a\x0b\x02\x04\x00\x20\x00\x0b\x04\x00\x20\x01\x0b",
  )
}

///|
test "binary emission places arithmetic after both operands" {
  let source = "(fn f [(x i32/T)] i32/T (i32/- (i32/* x 2) (i32/+ 1 x)))"
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x06\x01\x60\x01\x7f\x01\x7f\x03\x02\x01\x00\x07\x05\x01\x01f\x00\x00\x0a\x0f\x01\x0d\x00\x20\x00\x41\x02\x6c\x41\x01\x20\x00\x6a\x6b\x0b",
  )
}

///|
test "binary emission keeps argument calls ordinary and tail calls final" {
  let source = "(fn f [] i32/T (g (g 1))) (fn/private g [(x i32/T)] i32/T x)"
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x0a\x02\x60\x00\x01\x7f\x60\x01\x7f\x01\x7f\x03\x03\x02\x00\x01\x07\x05\x01\x01f\x00\x00\x0a\x0f\x02\x08\x00\x41\x01\x10\x01\x12\x01\x0b\x04\x00\x20\x00\x0b",
  )
}

///|
test "binary emission encodes an integer comparison and both conditional arms" {
  let source = "(fn f [(x i32/T)] i32/T (if (= x 0) 1 2))"
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x06\x01\x60\x01\x7f\x01\x7f\x03\x02\x01\x00\x07\x05\x01\x01f\x00\x00\x0a\x11\x01\x0f\x00\x20\x00\x41\x00\x46\x04\x7f\x41\x01\x05\x41\x02\x0b\x0b",
  )
}

///|
test "binary emission groups local declarations and numbers slots after parameters" {
  let source = "(fn f [(n i32/T)] i32/T (let/* [(x n) (y x)] y))"
  let outputs = []
  let text = @dx.compile_source_with_loader(source, _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x06\x01\x60\x01\x7f\x01\x7f\x03\x02\x01\x00\x07\x05\x01\x01f\x00\x00\x0a\x13\x01\x11\x01\x02\x7f\x02\x7f\x20\x00\x21\x01\x20\x01\x21\x02\x20\x02\x0b\x0b",
  )
}

///|
test "binary emission preserves the named unit callback group" {
  let outputs = []
  let text = @dx.compile_source_with_loader("(fn f [] unit/T ())", _ => "", prefer_binary=bytes => {
    outputs.push(bytes)
  })
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x0b\x01\x4e\x02\x60\x00\x01\x7f\x60\x01\x7d\x00\x03\x02\x01\x00\x07\x05\x01\x01f\x00\x00\x0a\x06\x01\x04\x00\x41\x00\x0b\x00\x11\x04name\x04\x0a\x01\x00\x07native0",
  )
}

///|
test "binary emission commands prune dead functions and preserve mapped WAT" {
  let source =
    #|(fn/private unused [] bool/T true)
    #|(fn main [] unit/T ())
  let outputs = []
  let prefer_binary = bytes => outputs.push(bytes)
  let text = @dx.compile_source_with_loader(
    source,
    _ => "",
    command=true,
    prefer_binary~,
  )
  assert_eq(text, "")
  assert_eq(outputs.length(), 1)
  assert_eq(
    outputs[0],
    b"\x00asm\x01\x00\x00\x00\x01\x0e\x02\x4e\x02\x60\x00\x01\x7f\x60\x01\x7d\x00\x60\x00\x00\x03\x03\x02\x00\x02\x07\x0a\x01\x06_start\x00\x01\x0a\x0c\x02\x04\x00\x41\x00\x0b\x05\x00\x10\x00\x1a\x0b",
  )
  let positions = []
  let command_body = fn(i, name, offset) { positions.push((i, name, offset)) }
  let mapped = @dx.compile_source_with_loader(
    source,
    _ => "",
    command=true,
    command_body~,
    prefer_binary~,
  )
  let expected = @dx.compile_source_with_loader(source, _ => "", command=true, command_body=fn(
    _,
    _,
    _,
  ) {
    ()
  })
  assert_eq(mapped, expected)
  assert_true(mapped.contains("_start"))
  assert_eq(positions.length(), 1)
  assert_eq(outputs.length(), 1)
}
