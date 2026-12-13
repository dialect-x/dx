///|
/// Only plain library functions and their exports are supported here.
/// Other declarations may require additional sections or host adapters.
fn scalar_module_candidate(
  forms : Array[Form],
  registry : FunctionRegistry,
) -> Bool {
  !registry.functions.is_empty() &&
  registry.functions.all(f => f.params.is_empty() && f.result == I32) &&
  forms.all(form => {
    form is (Number(_) | List([Symbol("fn" | "fn/private" | "export"), ..]))
  })
}

///|
fn binary_section(
  out : @buffer.Buffer,
  id : Byte,
  section : @buffer.Buffer,
) -> Unit {
  out.write_byte(id)
  out.write_leb128(section.length().reinterpret_as_uint())
  out.write_bytesview(section.to_bytes())
}

///|
fn encode_scalar_module(
  registry : FunctionRegistry,
  bodies : Array[(CheckedExpr, Array[ValueType])],
  explicit : Bool,
  exports : Array[(String, ExportTarget)],
) -> Bytes? raise CompileError {
  let out = @buffer.Buffer()
  out.write_bytesview(b"\x00asm\x01\x00\x00\x00")
  // A single shared signature, () -> i32.
  out.write_bytesview(b"\x01\x05\x01\x60\x00\x01\x7f")
  let functions = @buffer.Buffer()
  let code = @buffer.Buffer()
  let labels = []
  functions.write_leb128(bodies.length().reinterpret_as_uint())
  code.write_leb128(bodies.length().reinterpret_as_uint())
  let body = @buffer.Buffer()
  for index, checked in bodies {
    functions.write_byte(0)
    if registry.implicit_export(index, 0, explicit) {
      labels.push((registry.functions[index].name, index))
    }
    guard checked.0.op is I32Const(value) else { return None }
    body.reset()
    body.write_byte(0) // No local declarations.
    body.write_byte(0x41)
    body.write_leb128(value)
    body.write_byte(0x0b)
    code.write_leb128(body.length().reinterpret_as_uint())
    code.write_bytesview(body.to_bytes())
  }
  binary_section(out, 3, functions)
  for (label, target) in exports {
    guard target is FunctionIndex(index) else { return None }
    labels.push((label, index))
  }
  if !labels.is_empty() {
    let section = @buffer.Buffer()
    section.write_leb128(labels.length().reinterpret_as_uint())
    for (label, index) in labels {
      guard valid_wasm_name(label) else { raise InvalidExport }
      let name = @utf8.encode(label)
      section.write_leb128(name.length().reinterpret_as_uint())
      section.write_bytesview(name)
      section.write_byte(0) // Function export.
      section.write_leb128(index.reinterpret_as_uint())
    }
    binary_section(out, 7, section)
  }
  binary_section(out, 10, code)
  Some(out.to_bytes())
}
