///|
fn byte_instruction(name : String) -> (String, Array[ValueType], ValueType)? {
  match name {
    "byte-array/repeat" => Some(("array.new $bytes", [I32, I32], BytesType))
    "byte-array/get" => Some(("array.get_u $bytes", [BytesType, I32], I32))
    "byte-array/get-signed" =>
      Some(("array.get_s $bytes", [BytesType, I32], I32))
    "byte-array/fill" =>
      Some(("array.fill $bytes", [BytesType, I32, I32, I32], UnitType))
    "byte-array/length" => Some(("array.len", [BytesType], I32))
    "byte-array/set" =>
      Some(("array.set $bytes", [BytesType, I32, I32], UnitType))
    "byte-array/copy" =>
      Some(
        (
          "array.copy $bytes $bytes",
          [BytesType, I32, BytesType, I32, I32],
          UnitType,
        ),
      )
    _ => None
  }
}

///|
fn Scope::byte_operation(
  self : Scope,
  name : String,
  op : String,
  types : Array[ValueType],
  result : ValueType,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args.length() == types.length() else {
    raise WrongArity(name, types.length())
  }
  self.records.uses_bytes = true
  let operands = []
  for i, arg in args {
    operands.push(self.strict_operand(arg, types[i]))
  }
  if name == "byte-array/length" {
    return self.array_length(operands[0])
  }
  if name is ("byte-array/get" | "byte-array/get-signed") &&
    self.fixed_item(operands[0], args[1]) is Some(item) {
    if item.op is I32Const(n) {
      return i32_constant(
        if name == "byte-array/get-signed" {
          n << 24 >> 24
        } else {
          n & 255
        },
      )
    }
    if name == "byte-array/get-signed" {
      return strict_operation(I32, Plain("i32.extend8_s"), [item])
    }
    return strict_operation(I32, Plain("i32.and"), [
      item,
      { ty: I32, op: Plain("i32.const 255"), operands: [], },
    ])
  }
  strict_operation(result, Plain(op), operands).with_unit_result()
}

///|
fn Scope::byte_data_operation(
  self : Scope,
  name : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let (instruction, types, result) = if name == "byte-array/from-data" {
    ("array.new_data", [I32, I32], BytesType)
  } else {
    ("array.init_data", [BytesType, I32, I32, I32], UnitType)
  }
  guard args is [segment, .. operands] && operands.length() == types.length() else {
    raise WrongArity(name, types.length() + 1)
  }
  let index = self.registry.data_index(segment)
  self.byte_operation(
    name,
    instruction + " $bytes $userData\{index}",
    types,
    result,
    operands,
  )
}

///|
fn Scope::byte_literal(
  self : Scope,
  items : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  self.records.uses_bytes = true
  let operands = []
  for item in items {
    operands.push(self.strict_operand(item, I32))
  }
  if constant_byte_storage(operands) is Some(storage) {
    return { ty: BytesType, op: ArrayLiteral("$bytes", storage), operands, }
  }
  self.literal_array(BytesType, "$bytes", operands)
}

///|
/// Keep operands available for constant projections.
/// Signed byte values use the shortest i32.const encoding for the low eight bits.
fn constant_byte_storage(items : Array[CheckedExpr]) -> LiteralStorage? {
  guard items is [first, ..] && first.op is I32Const(initial) else {
    return None
  }
  let mut uniform = true
  let mut savings = 0
  let bytes : Array[Byte] = Array::make(items.length(), 0)
  for i, item in items {
    guard item.op is I32Const(n) else { return None }
    bytes[i] = n.to_byte()
    if bytes[i] != initial.to_byte() {
      uniform = false
    }
    let value = n << 24 >> 24
    savings += if value >= -64 && value <= 63 { 1 } else { 2 }
  }
  // A standalone data section, data count and array.new_data add 12 bytes over array.new_fixed before counting the individual values.
  if uniform && items.length() >= 2 {
    Some(RepeatedByte(initial << 24 >> 24))
  } else if savings > 12 {
    Some(PackedBytes(Bytes::from_array(bytes)))
  } else {
    for i, byte in bytes {
      items[i] = i32_constant(byte.to_int() << 24 >> 24)
    }
    Some(DirectItems)
  }
}

///|
/// Intern only at emission so discarded literals cannot keep segments live.
fn TypeEnv::byte_segment(self : TypeEnv, bytes : Bytes) -> Int32 {
  if self.byte_segments.get(bytes) is Some(index) {
    return index
  }
  let index = self.byte_segments.length()
  self.byte_segments[bytes] = index
  index
}

///|
/// Each evaluation reads the segment into a new mutable array.
/// The segment must stay available after initialization and across repeated calls.
fn TypeEnv::emit_byte_segments(self : TypeEnv, out : StringBuilder) -> Unit {
  for bytes, index in self.byte_segments {
    out.write_string(" (data $byteData\{index} \"")
    for byte in bytes {
      write_wat_byte(out, byte.to_int())
    }
    out.write_string("\")")
  }
}
