///|
priv enum LaneOperation {
  Splat
  Extract
  Replace
  Shuffle
  Shift
  VectorOperands(Int32)
  Unary(ValueType)
}

///|
priv struct LaneInstruction {
  opcode : String
  operation : LaneOperation
  scalar : ValueType
  lanes : Int32
}

///|
fn simd_shape(name : String) -> (String, StringView, ValueType, Int32)? {
  match name[:] {
    ['i', '8', 'x', '1', '6', '/', .. suffix] =>
      Some(("i8x16", suffix, I32, 16))
    ['i', '1', '6', 'x', '8', '/', .. suffix] => Some(("i16x8", suffix, I32, 8))
    ['i', '3', '2', 'x', '4', '/', .. suffix] => Some(("i32x4", suffix, I32, 4))
    ['i', '6', '4', 'x', '2', '/', .. suffix] => Some(("i64x2", suffix, I64, 2))
    ['f', '3', '2', 'x', '4', '/', .. suffix] => Some(("f32x4", suffix, F32, 4))
    ['f', '6', '4', 'x', '2', '/', .. suffix] => Some(("f64x2", suffix, F64, 2))
    _ => None
  }
}

///|
fn widening_vector_op(name : String) -> (String, ValueType, ValueType, Int32)? {
  guard simd_shape(name) is Some((dest, suffix, _, _)) else { return None }
  let source = match dest {
    "i16x8" => "i8x16"
    "i32x4" => "i16x8"
    "i64x2" => "i32x4"
    _ => return None
  }
  let (operation, sign, arity) = match suffix {
    "widen-add-pairwise" if dest != "i64x2" => ("extadd_pairwise", "_s", 1)
    "widen-add-pairwise-unsigned" if dest != "i64x2" =>
      ("extadd_pairwise", "_u", 1)
    "dot" if dest == "i32x4" => ("dot", "_s", 2)
    "widen-low" => ("extend_low", "_s", 1)
    "widen-low-unsigned" => ("extend_low", "_u", 1)
    "widen-high" => ("extend_high", "_s", 1)
    "widen-high-unsigned" => ("extend_high", "_u", 1)
    "widen-mul-low" => ("extmul_low", "_s", 2)
    "widen-mul-low-unsigned" => ("extmul_low", "_u", 2)
    "widen-mul-high" => ("extmul_high", "_s", 2)
    "widen-mul-high-unsigned" => ("extmul_high", "_u", 2)
    _ => return None
  }
  Some((dest + "." + operation + "_" + source + sign, V128, V128, arity))
}

///|
fn lane_instruction(name : String) -> LaneInstruction? {
  guard simd_shape(name) is Some((shape, suffix, scalar, lanes)) else {
    return None
  }
  let (operation, mnemonic) = match suffix {
    "shift-left" | "<<" if scalar is (I32 | I64) => (Shift, "shl")
    "shift-right" | ">>" if scalar is (I32 | I64) => (Shift, "shr_s")
    "shift-right-unsigned" | ">>>" if scalar is (I32 | I64) => (Shift, "shr_u")
    "abs" | "neg" => (Unary(V128), suffix.to_owned())
    "count-ones" if lanes == 16 => (Unary(V128), "popcnt")
    "average-unsigned" if lanes >= 8 => (VectorOperands(2), "avgr_u")
    "relaxed-mul-q15-rounded" if lanes == 8 =>
      (VectorOperands(2), "relaxed_q15mulr_s")
    "relaxed-dot" if shape == "i16x8" =>
      (VectorOperands(2), "relaxed_dot_i8x16_i7x16_s")
    "relaxed-dot-add" if shape == "i32x4" =>
      (VectorOperands(3), "relaxed_dot_i8x16_i7x16_add_s")
    "mul-q15-rounded-saturating" if lanes == 8 =>
      (VectorOperands(2), "q15mulr_sat_s")
    "ceil" | "floor" | "nearest" | "sqrt" if scalar is (F32 | F64) =>
      (Unary(V128), suffix.to_owned())
    "truncate" if scalar is (F32 | F64) => (Unary(V128), "trunc")
    "min" | "max" if scalar is (F32 | F64) =>
      (VectorOperands(2), suffix.to_owned())
    "relaxed-mul-add" if scalar is (F32 | F64) =>
      (VectorOperands(3), "relaxed_madd")
    "relaxed-neg-mul-add" if scalar is (F32 | F64) =>
      (VectorOperands(3), "relaxed_nmadd")
    "relaxed-min" if scalar is (F32 | F64) => (VectorOperands(2), "relaxed_min")
    "relaxed-max" if scalar is (F32 | F64) => (VectorOperands(2), "relaxed_max")
    "pseudo-min" if scalar is (F32 | F64) => (VectorOperands(2), "pmin")
    "pseudo-max" if scalar is (F32 | F64) => (VectorOperands(2), "pmax")
    "min" | "max" if scalar is I32 =>
      (VectorOperands(2), suffix.to_owned() + "_s")
    "min-unsigned" if scalar is I32 => (VectorOperands(2), "min_u")
    "max-unsigned" if scalar is I32 => (VectorOperands(2), "max_u")
    "bitmask" if scalar is (I32 | I64) => (Unary(I32), "bitmask")
    "relaxed-lane-select" if scalar is (I32 | I64) =>
      (VectorOperands(3), "relaxed_laneselect")
    "all-true" if scalar is (I32 | I64) => (Unary(BoolType), "all_true")
    "shuffle" if lanes == 16 => (Shuffle, "shuffle")
    "splat" => (Splat, "splat")
    "replace-lane" => (Replace, "replace_lane")
    "extract-lane" =>
      (Extract, if lanes > 4 { "extract_lane_s" } else { "extract_lane" })
    "extract-lane-unsigned" if lanes > 4 => (Extract, "extract_lane_u")
    _ => return None
  }
  Some({ opcode: shape + "." + mnemonic, operation, scalar, lanes, })
}

///|
fn Scope::check_lane(
  self : Scope,
  name : String,
  ins : LaneInstruction,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let arity = match ins.operation {
    Splat | Unary(_) => 1
    VectorOperands(count) => count
    Extract | Shift => 2
    Replace | Shuffle => 3
  }
  guard args.length() == arity else { raise WrongArity(name, arity) }
  match ins.operation {
    Splat =>
      strict_operation(V128, Plain(ins.opcode), [
        self.strict_operand(args[0], ins.scalar),
      ])
    Unary(result) =>
      strict_operation(result, Plain(ins.opcode), [
        self.strict_operand(args[0], V128),
      ])
    VectorOperands(_) => {
      let operands = []
      for arg in args {
        operands.push(self.strict_operand(arg, V128))
      }
      strict_operation(V128, Plain(ins.opcode), operands)
    }
    Shift =>
      strict_operation(V128, Plain(ins.opcode), [
        self.strict_operand(args[0], V128),
        self.strict_operand(args[1], I32),
      ])
    Shuffle => {
      guard args[2] is List([Symbol("list"), .. selectors]) &&
        selectors.length() == 16 else {
        raise ExpectedShuffleMask
      }
      let lanes : Array[String] = []
      for selector in selectors {
        lanes.push(lane_index(selector, 32).to_string())
      }
      strict_operation(V128, Plain(ins.opcode + " " + lanes.join(" ")), [
        self.strict_operand(args[0], V128),
        self.strict_operand(args[1], V128),
      ])
    }
    Extract | Replace => {
      let lane = lane_index(args[1], ins.lanes)
      let op = Plain(ins.opcode + " " + lane.to_string())
      let operands = [self.strict_operand(args[0], V128)]
      if ins.operation is Replace {
        operands.push(self.strict_operand(args[2], ins.scalar))
        strict_operation(V128, op, operands)
      } else {
        strict_operation(ins.scalar, op, operands)
      }
    }
  }
}

///|
fn lane_index(form : Form, limit : Int32) -> Int32 raise CompileError {
  guard form is Number(lane) &&
    lane >= 0 &&
    lane < limit.to_double() &&
    lane == lane.trunc() else {
    raise InvalidLaneIndex
  }
  lane.to_int()
}

///|
fn v128_constant(args : ArrayView[Form]) -> String raise CompileError {
  guard args is [data] else { raise WrongArity("v128/literal", 1) }
  guard data is List([Symbol("list"), .. bytes]) && bytes.length() == 16 else {
    raise InvalidV128Literal
  }
  let out = StringBuilder()
  out.write_string("v128.const i8x16")
  for byte in bytes {
    out.write_char(' ')
    out.write_string(literal_byte(byte, InvalidV128Literal).to_string())
  }
  out.to_string()
}
