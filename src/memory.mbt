///|
priv struct LinearMemory {
  host : (String, String)?
  address : ValueType
  shared : Bool
  page_size : Int32?
  minimum : UInt64
  maximum : UInt64?
}

///|
fn page_limit(
  form : Form,
  address : ValueType,
  page_size : Int32?,
) -> UInt64 raise CompileError {
  let limit = match form {
    Number(n) if n >= 0 && n <= 9007199254740991 && n == n.trunc() =>
      n.to_int64().reinterpret_as_uint64()
    List([Symbol("i64/literal"), .. args]) if address is I64 =>
      read_i64_literal(args).reinterpret_as_uint64()
    _ => raise InvalidMemory
  }
  let upper = match (address, page_size) {
    (I64, Some(1)) => 0xffffffffffffffffUL
    (I64, _) => 281474976710656UL
    (_, Some(1)) => 4294967295UL
    _ => 65536UL
  }
  guard limit <= upper else { raise InvalidMemory }
  limit
}

///|
priv struct ModuleMemories {
  entries : Array[LinearMemory]
  indices : Map[String, Int32]
}

///|
fn collect_memory(
  forms : Array[Form],
  privacy : PrivateFunctions,
  import_fields : Map[Int32, String],
) -> ModuleMemories raise CompileError {
  let entries = []
  let indices : Map[String, Int32] = Map([])
  for tag in ["import/memory", "memory"] {
    for position, form in forms {
      if form is List([Symbol("memory" | "import/memory" as kind), .. parts]) {
        if tag != kind {
          continue
        }
        let (name, host, limits) = match (kind, parts) {
          ("import/memory", [Symbol(name), Text(owner), Text(field), .. limits]) =>
            (name, Some((owner, field)), limits)
          ("import/memory", _) => raise InvalidImport
          (_, [Symbol(name), .. limits]) => (name, None, limits)
          _ => raise InvalidMemory
        }
        validate_function_name(
          name,
          package_member=privacy.package_memories.contains(name),
        )
        let (address, limits) : (ValueType, ArrayView[Form]) = match limits {
          [Symbol("i64/T"), .. pages] => (I64, pages)
          [Symbol("i32/T"), .. pages] => (I32, pages)
          _ => (I32, limits)
        }
        let mut pages = limits
        let mut shared = false
        let mut page_size = None
        while true {
          match pages {
            [.. rest, Keyword("shared")] if !shared => {
              shared = true
              pages = rest
            }
            [.. rest, Keyword("page-size"), Number(n)] if page_size is None &&
              (n == 1 || n == 65536) => {
              page_size = Some(n.to_int())
              pages = rest
            }
            _ => break
          }
        }
        guard pages is [low, .. rest] else { raise InvalidMemory }
        let minimum = page_limit(low, address, page_size)
        let maximum = match rest {
          [] if !shared => None
          [high] => {
            let limit = page_limit(high, address, page_size)
            if minimum > limit {
              raise InvalidMemory
            }
            Some(limit)
          }
          _ => raise InvalidMemory
        }
        if indices.contains(name) {
          raise DuplicateName(name)
        }
        indices[name] = entries.length()
        let memory : LinearMemory = {
          host,
          address,
          shared,
          page_size,
          minimum,
          maximum,
        }
        entries.push(memory)
        if host is Some(_) {
          let out = StringBuilder()
          memory.emit(out)
          import_fields[position] = out.to_string()
        }
      }
    }
  }
  { entries, indices, }
}

///|
fn LinearMemory::emit(
  self : LinearMemory,
  out : StringBuilder,
) -> Unit raise CompileError {
  if self.host is Some((owner, field)) {
    write_import_prefix(out, owner, field)
  } else {
    out.write_char(' ')
  }
  out.write_string("(memory ")
  if self.address is I64 {
    out.write_string("i64 ")
  }
  out.write_string(self.minimum.to_string())
  if self.maximum is Some(limit) {
    out.write_string(" " + limit.to_string())
  }
  if self.shared {
    out.write_string(" shared")
  }
  if self.page_size is Some(size) {
    out.write_string(" (pagesize \{size})")
  }
  out.write_char(')')
  if self.host is Some(_) {
    out.write_char(')')
  }
}

///|
priv enum MemoryInstruction {
  Basic(String, Int32, ValueType)
  Atomic(String, Int32, ValueType, Int32, Bool)
  Lane(String, Int32, ValueType)
}

///|
fn atomic_update_instruction(name : String) -> MemoryInstruction? {
  guard name.strip_prefix("memory/atomic-") is Some(update) else { return None }
  guard update.split_once("-") is Some((op, tail)) else { return None }
  let (instruction, shape, arity) = match op {
    "compare" => {
      guard tail.strip_prefix("exchange-") is Some(shape) else { return None }
      ("cmpxchg", shape, 4)
    }
    "exchange" => ("xchg", tail, 3)
    "add" | "sub" | "and" | "or" | "xor" => (op.to_owned(), tail, 3)
    _ => return None
  }
  let (value_type, storage, width) : (ValueType, String, Int32) = match shape {
    "i32" => (I32, "", 4)
    "i64" => (I64, "", 8)
    "u8-as-i32" => (I32, "8", 1)
    "u16-as-i32" => (I32, "16", 2)
    "u8-as-i64" => (I64, "8", 1)
    "u16-as-i64" => (I64, "16", 2)
    "u32-as-i64" => (I64, "32", 4)
    _ => return None
  }
  let suffix = if storage == "" { "" } else { "_u" }
  Some(
    Atomic(
      value_type.wat() + ".atomic.rmw" + storage + "." + instruction + suffix,
      arity,
      value_type,
      width,
      true,
    ),
  )
}

///|
fn memory_instruction(op : String) -> MemoryInstruction? {
  match op {
    "memory/init" => Some(Basic("memory.init", 5, I32))
    "data/drop" => Some(Basic("data.drop", 1, I32))
    "memory/copy" => Some(Basic("memory.copy", 5, I32))
    "memory/fill" => Some(Basic("memory.fill", 4, I32))
    "memory/size" => Some(Basic("memory.size", 1, I32))
    "memory/grow" => Some(Basic("memory.grow", 2, I32))
    "atomic/fence" => Some(Basic("atomic.fence", 0, UnitType))
    "memory/atomic-wait-i32" =>
      Some(Atomic("memory.atomic.wait32", 4, I32, 4, false))
    "memory/atomic-wait-i64" =>
      Some(Atomic("memory.atomic.wait64", 4, I64, 8, false))
    "memory/atomic-notify" =>
      Some(Atomic("memory.atomic.notify", 3, I32, 4, false))
    "memory/atomic-load-i32" =>
      Some(Atomic("i32.atomic.load", 2, I32, 4, false))
    "memory/atomic-store-i32" =>
      Some(Atomic("i32.atomic.store", 3, I32, 4, false))
    "memory/atomic-load-i64" =>
      Some(Atomic("i64.atomic.load", 2, I64, 8, false))
    "memory/atomic-store-i64" =>
      Some(Atomic("i64.atomic.store", 3, I64, 8, false))
    "memory/atomic-load-byte" =>
      Some(Atomic("i32.atomic.load8_u", 2, I32, 1, false))
    "memory/atomic-store-byte" =>
      Some(Atomic("i32.atomic.store8", 3, I32, 1, false))
    "memory/atomic-load-u16" =>
      Some(Atomic("i32.atomic.load16_u", 2, I32, 2, false))
    "memory/atomic-store-i16" =>
      Some(Atomic("i32.atomic.store16", 3, I32, 2, false))
    "memory/atomic-load-u8-as-i64" =>
      Some(Atomic("i64.atomic.load8_u", 2, I64, 1, false))
    "memory/atomic-store-i64-as-i8" =>
      Some(Atomic("i64.atomic.store8", 3, I64, 1, false))
    "memory/atomic-load-u16-as-i64" =>
      Some(Atomic("i64.atomic.load16_u", 2, I64, 2, false))
    "memory/atomic-store-i64-as-i16" =>
      Some(Atomic("i64.atomic.store16", 3, I64, 2, false))
    "memory/atomic-load-u32-as-i64" =>
      Some(Atomic("i64.atomic.load32_u", 2, I64, 4, false))
    "memory/atomic-store-i64-as-i32" =>
      Some(Atomic("i64.atomic.store32", 3, I64, 4, false))
    "memory/load-byte" => Some(Basic("i32.load8_u", 2, I32))
    "memory/load-byte-signed" => Some(Basic("i32.load8_s", 2, I32))
    "memory/load-i16" => Some(Basic("i32.load16_s", 2, I32))
    "memory/load-u16" => Some(Basic("i32.load16_u", 2, I32))
    "memory/store-i16" => Some(Basic("i32.store16", 3, I32))
    "memory/store-byte" => Some(Basic("i32.store8", 3, I32))
    "memory/load-i32" => Some(Basic("i32.load", 2, I32))
    "memory/store-i32" => Some(Basic("i32.store", 3, I32))
    "memory/load-i8-as-i64" => Some(Basic("i64.load8_s", 2, I64))
    "memory/load-u8-as-i64" => Some(Basic("i64.load8_u", 2, I64))
    "memory/store-i64-as-i8" => Some(Basic("i64.store8", 3, I64))
    "memory/load-i16-as-i64" => Some(Basic("i64.load16_s", 2, I64))
    "memory/load-u16-as-i64" => Some(Basic("i64.load16_u", 2, I64))
    "memory/store-i64-as-i16" => Some(Basic("i64.store16", 3, I64))
    "memory/load-i32-as-i64" => Some(Basic("i64.load32_s", 2, I64))
    "memory/load-u32-as-i64" => Some(Basic("i64.load32_u", 2, I64))
    "memory/store-i64-as-i32" => Some(Basic("i64.store32", 3, I64))
    "memory/load-i64" => Some(Basic("i64.load", 2, I64))
    "memory/store-i64" => Some(Basic("i64.store", 3, I64))
    "memory/load-v128" => Some(Basic("v128.load", 2, V128))
    "memory/load8x8-signed" => Some(Basic("v128.load8x8_s", 2, V128))
    "memory/load8x8-unsigned" => Some(Basic("v128.load8x8_u", 2, V128))
    "memory/load16x4-signed" => Some(Basic("v128.load16x4_s", 2, V128))
    "memory/load16x4-unsigned" => Some(Basic("v128.load16x4_u", 2, V128))
    "memory/load32x2-signed" => Some(Basic("v128.load32x2_s", 2, V128))
    "memory/load32x2-unsigned" => Some(Basic("v128.load32x2_u", 2, V128))
    "memory/load8-splat" => Some(Basic("v128.load8_splat", 2, V128))
    "memory/load16-splat" => Some(Basic("v128.load16_splat", 2, V128))
    "memory/load32-splat" => Some(Basic("v128.load32_splat", 2, V128))
    "memory/load64-splat" => Some(Basic("v128.load64_splat", 2, V128))
    "memory/load32-zero" => Some(Basic("v128.load32_zero", 2, V128))
    "memory/load64-zero" => Some(Basic("v128.load64_zero", 2, V128))
    "memory/store-v128" => Some(Basic("v128.store", 3, V128))
    "memory/load-f32" => Some(Basic("f32.load", 2, F32))
    "memory/store-f32" => Some(Basic("f32.store", 3, F32))
    "memory/load-f64" => Some(Basic("f64.load", 2, F64))
    "memory/store-f64" => Some(Basic("f64.store", 3, F64))
    "memory/load8-lane" => Some(Lane("v128.load8_lane", 16, V128))
    "memory/load16-lane" => Some(Lane("v128.load16_lane", 8, V128))
    "memory/load32-lane" => Some(Lane("v128.load32_lane", 4, V128))
    "memory/load64-lane" => Some(Lane("v128.load64_lane", 2, V128))
    "memory/store8-lane" => Some(Lane("v128.store8_lane", 16, UnitType))
    "memory/store16-lane" => Some(Lane("v128.store16_lane", 8, UnitType))
    "memory/store32-lane" => Some(Lane("v128.store32_lane", 4, UnitType))
    "memory/store64-lane" => Some(Lane("v128.store64_lane", 2, UnitType))
    _ => atomic_update_instruction(op)
  }
}

///|
fn FunctionRegistry::memory_index(
  self : FunctionRegistry,
  name : String,
) -> Int32 raise CompileError {
  guard self.memory.indices.get(name) is Some(index) else {
    raise UnknownMemory(name)
  }
  index
}

///|
fn FunctionRegistry::data_index(
  self : FunctionRegistry,
  segment : Form,
) -> Int32 raise CompileError {
  guard segment is Symbol(name) else { raise InvalidData }
  guard self.data_indices.get(name) is Some(index) else {
    raise UnknownData(name)
  }
  index
}

///|
fn memory_immediate(
  options : ArrayView[Form],
  address : ValueType,
  width : Int32,
  natural_only~ : Bool = false,
) -> String raise CompileError {
  let mut immediate = ""
  if options.length() > 0 {
    let mut offset = None
    let mut alignment = None
    let mut i = 0
    while i < options.length() {
      guard i + 1 < options.length() else { raise InvalidMemory }
      match (options[i], options[i + 1]) {
        (Keyword("offset"), Number(n)) if offset is None &&
          n >= 0 &&
          n == n.trunc() &&
          n <= (if address is I64 { 9007199254740991 } else { 4294967295 }) =>
          offset = Some(n.to_int64().reinterpret_as_uint64())
        (Keyword("offset"), List([Symbol("i64/literal"), .. parts])) if offset
          is None &&
          address is I64 =>
          offset = Some(read_i64_literal(parts).reinterpret_as_uint64())
        (Keyword("align"), Number(n)) if alignment is None &&
          n <= width.to_double() &&
          (!natural_only || n == width.to_double()) &&
          (n == 1 || n == 2 || n == 4 || n == 8 || n == 16) =>
          alignment = Some(n.to_int())
        _ => raise InvalidMemory
      }
      i += 2
    }
    if offset is Some(value) {
      immediate += " offset=\{value}"
    }
    if alignment is Some(value) {
      immediate += " align=\{value}"
    }
  }
  immediate
}

///|
fn Scope::memory_lane(
  self : Scope,
  name : String,
  args : ArrayView[Form],
  op : String,
  lanes : Int32,
  result : ValueType,
) -> CheckedExpr raise CompileError {
  guard args.length() >= 4 else { raise WrongArity(name, 4) }
  guard args[0] is Symbol(id) else { raise InvalidMemory }
  let mem = self.registry.memory_index(id)
  let address = self.registry.memory.entries[mem].address
  let start = args.length() - 3
  let immediate = memory_immediate(args[1:start], address, 16 / lanes)
  let lane = lane_index(args[start + 2], lanes)
  let operands = [
    self.strict_operand(args[start], address),
    self.strict_operand(args[start + 1], V128),
  ]
  strict_operation(result, Plain(op + " \{mem}\{immediate} \{lane}"), operands).with_unit_result()
}

///|
fn Scope::memory_access(
  self : Scope,
  op : String,
  args : ArrayView[Form],
  instruction : String,
  arity : Int32,
  value_type : ValueType,
  returns_old~ : Bool = false,
  atomic_width~ : Int32 = 0,
) -> CheckedExpr raise CompileError {
  guard args.length() >= arity else { raise WrongArity(op, arity) }
  let width = if atomic_width > 0 {
    atomic_width
  } else if args.length() == arity {
    0
  } else {
    match instruction {
      "v128.load" | "v128.store" => 16
      "v128.load8x8_s"
      | "v128.load8x8_u"
      | "v128.load16x4_s"
      | "v128.load16x4_u"
      | "v128.load32x2_s"
      | "v128.load32x2_u"
      | "v128.load64_splat"
      | "v128.load64_zero"
      | "i64.load"
      | "i64.store"
      | "f64.load"
      | "f64.store" => 8
      "v128.load32_splat" | "v128.load32_zero" => 4
      "v128.load16_splat" => 2
      "v128.load8_splat" => 1
      "i32.load"
      | "i32.store"
      | "f32.load"
      | "f32.store"
      | "i64.load32_s"
      | "i64.load32_u"
      | "i64.store32" => 4
      "i32.load16_s"
      | "i32.load16_u"
      | "i32.store16"
      | "i64.load16_s"
      | "i64.load16_u"
      | "i64.store16" => 2
      "i32.load8_s"
      | "i32.load8_u"
      | "i32.store8"
      | "i64.load8_s"
      | "i64.load8_u"
      | "i64.store8" => 1
      _ => raise WrongArity(op, arity)
    }
  }
  if op == "atomic/fence" {
    return strict_operation(UnitType, Plain(instruction), []).with_unit_result()
  }
  if op == "data/drop" {
    let index = self.registry.data_index(args[0])
    return strict_operation(UnitType, Plain("data.drop $userData\{index}"), []).with_unit_result()
  }
  guard args[0] is Symbol(name) else { raise InvalidMemory }
  let memory = self.registry.memory_index(name)
  let address = self.registry.memory.entries[memory].address
  let immediate = memory_immediate(
    args[1:1 + args.length() - arity],
    address,
    width,
    natural_only=atomic_width > 0,
  )
  let (opcode, types, result) = match op {
    "memory/init" => {
      let index = self.registry.data_index(args[1])
      ("memory.init \{memory} $userData\{index}", [address, I32, I32], UnitType)
    }
    "memory/copy" => {
      guard args[1] is Symbol(src) else { raise InvalidMemory }
      let source = self.registry.memory_index(src)
      let source_address = self.registry.memory.entries[source].address
      let count = if source_address is I32 { I32 } else { address }
      (
        "memory.copy \{memory} \{source}",
        [address, source_address, count],
        UnitType,
      )
    }
    "memory/atomic-wait-i32" | "memory/atomic-wait-i64" =>
      (instruction + " " + memory.to_string(), [address, value_type, I64], I32)
    "memory/atomic-notify" =>
      (instruction + " " + memory.to_string(), [address, I32], I32)
    "memory/fill" =>
      ("memory.fill \{memory}", [address, I32, address], UnitType)
    "memory/size" => ("memory.size \{memory}", [], address)
    "memory/grow" => ("memory.grow \{memory}", [address], address)
    _ => {
      let opcode = if memory == 0 {
        instruction
      } else {
        instruction + " " + memory.to_string()
      }
      if arity == 4 {
        (opcode, [address, value_type, value_type], value_type)
      } else if arity == 3 {
        (
          opcode,
          [address, value_type],
          if returns_old {
            value_type
          } else {
            UnitType
          },
        )
      } else {
        (opcode, [address], value_type)
      }
    }
  }
  let operands = []
  let first = args.length() - types.length()
  for i, ty in types {
    operands.push(self.strict_operand(args[first + i], ty))
  }
  strict_operation(result, Plain(opcode + immediate), operands).with_unit_result()
}

///|
fn CheckedExpr::with_unit_result(operation : CheckedExpr) -> CheckedExpr {
  if operation.ty is UnitType {
    {
      ty: UnitType,
      op: ResultBlock,
      operands: [
        operation,
        { ty: UnitType, op: Plain("i32.const 0"), operands: [], },
      ],
    }
  } else {
    operation
  }
}

///|
fn emit_data(
  out : StringBuilder,
  forms : Array[Form],
  registry : FunctionRegistry,
  render_bytes~ : Bool = true,
) -> Unit raise CompileError {
  for form in forms {
    if form
      is List([Symbol("passive-data"), name, List([Symbol("list"), .. bytes])]) {
      let segment = registry.data_index(name)
      out.write_string(" (data $userData\{segment} \"")
      write_literal_bytes(out, bytes, render_bytes~)
      out.write_string("\")")
      continue
    }
    if form is List([Symbol("data"), .. parts]) {
      let args = if parts is [name, .. rest] && rest.length() == 3 {
        let segment = registry.data_index(name)
        out.write_string(" (data $userData\{segment} ")
        rest
      } else {
        out.write_string(" (data ")
        parts
      }
      guard args is [Symbol(memory), base, List([Symbol("list"), .. data])] else {
        raise InvalidData
      }
      let index = registry.memory_index(memory)
      if index != 0 {
        out.write_string("(memory \{index}) ")
      }
      emit_segment_offset(
        out,
        base,
        registry,
        InvalidData,
        width=registry.memory.entries[index].address.wat(),
      )
      out.write_string(" \"")
      write_literal_bytes(out, data, render_bytes~)
      out.write_string("\")")
    }
  }
}

///|
fn literal_byte(
  form : Form,
  malformed : CompileError,
) -> Int32 raise CompileError {
  guard form is Number(n) && n >= 0 && n <= 255 && n == n.trunc() else {
    raise malformed
  }
  n.to_int()
}

///|
fn data_integer_bits(value : Form, width : Int32) -> Int64 raise CompileError {
  if width == 8 {
    match value {
      Text(digits) =>
        return parse_i64_literal(digits, unsigned_bits=true) catch {
          _ => raise InvalidData
        }
      Number(n) if n == n.trunc() && n.abs() <= 9007199254740991 =>
        return n.to_int64()
      _ => raise InvalidData
    }
  }
  let modulus = 1L << (8 * width)
  guard value is Number(n) &&
    n == n.trunc() &&
    n >= -(modulus / 2L).to_double() &&
    n < modulus.to_double() else {
    raise InvalidData
  }
  n.to_int64()
}

///|
fn data_float_bits(value : Form, width : Int32) -> Int64 raise CompileError {
  let fraction = if width == 4 { 23 } else { 52 }
  let infinity = if width == 4 { 0x7f800000L } else { 0x7ff0000000000000L }
  match value {
    Text(digits) if width == 4 => {
      let bits = f32_literal_bits(digits) catch { _ => raise InvalidData }
      guard (bits & 0x7fffffff) < 0x7f800000 else { raise InvalidData }
      bits.to_int64()
    }
    Number(n) if width == 8 && n.is_finite() =>
      n.reinterpret_as_uint64().reinterpret_as_int64()
    Symbol(name) => {
      let (sign, magnitude) = match name[:] {
        ['-', .. rest] => (1L << (8 * width - 1), rest)
        ['+', .. rest] => (0L, rest)
        rest => (0L, rest)
      }
      let payload = match magnitude {
        "inf" => 0L
        "nan" => 1L << (fraction - 1)
        ['n', 'a', 'n', ':', '0', 'x', .. digits] => {
          let mut payload = 0L
          for ch in digits {
            let digit = match ch {
              '0'..<='9' => ch.to_int() - '0'.to_int()
              'a'..<='f' => ch.to_int() - 'a'.to_int() + 10
              'A'..<='F' => ch.to_int() - 'A'.to_int() + 10
              _ => raise InvalidData
            }
            payload = (payload << 4) | digit.to_int64()
            guard payload < 1L << fraction else { raise InvalidData }
          }
          guard payload != 0L else { raise InvalidData }
          payload
        }
        _ => raise InvalidData
      }
      sign | infinity | payload
    }
    _ => raise InvalidData
  }
}

///|
fn write_literal_bytes(
  out : StringBuilder,
  data : ArrayView[Form],
  render_bytes~ : Bool,
) -> Unit raise CompileError {
  for item in data {
    if item is List([Keyword(kind), .. values]) {
      let (scalar, width) = match kind {
        "i8" => (I32, 1)
        "i16" => (I32, 2)
        "i32" => (I32, 4)
        "i64" => (I64, 8)
        "f32" => (F32, 4)
        "f64" => (F64, 8)
        _ => {
          guard simd_shape(kind + "/") is Some((_, "", scalar, count)) &&
            values.length() == count else {
            raise InvalidData
          }
          (scalar, 16 / count)
        }
      }
      for value in values {
        let bits = if scalar is (F32 | F64) {
          data_float_bits(value, width)
        } else {
          data_integer_bits(value, width)
        }
        if !render_bytes {
          continue
        }
        for i in 0..<width {
          write_wat_byte(out, ((bits >> (8 * i)) & 255L).to_int())
        }
      }
    } else if item is Text(text) {
      if !render_bytes {
        continue
      }
      for byte in @utf8.encode(text) {
        write_wat_byte(out, byte.to_int())
      }
    } else {
      let byte = literal_byte(item, InvalidData)
      if render_bytes {
        write_wat_byte(out, byte)
      }
    }
  }
}

///|
fn collect_data_names(
  forms : Array[Form],
  registry : FunctionRegistry,
) -> Unit raise CompileError {
  for form in forms {
    if form is List([Symbol("passive-data" | "data" as tag), .. args]) {
      let name = match (tag, args) {
        ("passive-data", [Symbol(name), List([Symbol("list"), ..])]) => name
        ("data", [_, _, _]) => continue
        ("data", [Symbol(name), _, _, _]) => name
        _ => raise InvalidData
      }
      validate_function_name(
        name,
        package_member=registry.privacy.package_data.contains(name),
      )
      if registry.data_indices.contains(name) {
        raise DuplicateName(name)
      }
      registry.data_indices[name] = registry.data_indices.length()
    }
  }
}
