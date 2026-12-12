///|
fn byte_instruction(name : String) -> (String, Array[ValueType], ValueType)? {
  match name {
    "bytes/repeat" => Some(("array.new $bytes", [I32, I32], BytesType))
    "bytes/get" => Some(("array.get_u $bytes", [BytesType, I32], I32))
    "bytes/get-signed" => Some(("array.get_s $bytes", [BytesType, I32], I32))
    "bytes/fill" =>
      Some(("array.fill $bytes", [BytesType, I32, I32, I32], UnitType))
    "bytes/length" => Some(("array.len", [BytesType], I32))
    "bytes/set" => Some(("array.set $bytes", [BytesType, I32, I32], UnitType))
    "bytes/copy" =>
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
  if name == "bytes/length" {
    return self.array_length(operands[0])
  }
  if name is ("bytes/get" | "bytes/get-signed") &&
    self.fixed_item(operands[0], args[1]) is Some(item) {
    if name == "bytes/get-signed" {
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
  let (instruction, types, result) = if name == "bytes/from-data" {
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
  strict_operation(BytesType, FixedArrayNew("$bytes"), operands)
}
