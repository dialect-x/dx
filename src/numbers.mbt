///|
/// Write an exact Wasm hexadecimal literal, including signed zero and NaN payloads.
fn wat_f64_literal(n : Double) -> String {
  wat_float_bits(n.reinterpret_as_uint64(), false)
}

///|
fn wat_float_bits(bits : UInt64, single : Bool) -> String {
  let fraction_width = if single { 23 } else { 52 }
  let max_exponent = if single { 255 } else { 2047 }
  let bias = max_exponent / 2
  let sign = if bits >> (if single { 31 } else { 63 }) == 0UL {
    ""
  } else {
    "-"
  }
  let exponent = (bits >> fraction_width).to_int() & max_exponent
  let fraction = bits & ((1UL << fraction_width) - 1UL)
  if exponent == max_exponent {
    return if fraction == 0UL {
      sign + "inf"
    } else {
      sign + "nan:0x" + fraction.to_string(radix=16)
    }
  }
  if exponent == 0 && fraction == 0UL {
    return sign + "0"
  }
  let significand = if exponent == 0 {
    fraction
  } else {
    fraction | (1UL << fraction_width)
  }
  let power = (if exponent == 0 { 1 } else { exponent }) - bias - fraction_width
  sign + "0x" + significand.to_string(radix=16) + "p" + power.to_string()
}

///|
fn parse_i64_literal(
  digits : String,
  unsigned_bits~ : Bool = false,
) -> Int64 raise CompileError {
  let (negative, magnitude) = match digits[:] {
    ['-', .. rest] => (true, rest)
    ['+', .. rest] => (false, rest)
    rest => (false, rest)
  }
  guard !magnitude.is_empty() else { raise InvalidI64Literal }
  let limit = if negative {
    0x8000000000000000UL
  } else if unsigned_bits {
    0xffffffffffffffffUL
  } else {
    0x7fffffffffffffffUL
  }
  let cutoff = limit / 10UL
  let last_digit = limit % 10UL
  let mut bits = 0UL
  for ch in magnitude {
    guard ch >= '0' && ch <= '9' else { raise InvalidI64Literal }
    let digit = (ch.to_int() - 48).to_uint64()
    guard bits < cutoff || (bits == cutoff && digit <= last_digit) else {
      raise InvalidI64Literal
    }
    bits = bits * 10UL + digit
  }
  (if negative { 0UL - bits } else { bits }).reinterpret_as_int64()
}

///|
fn binary_comparison(name : String) -> (String, ValueType, ValueType)? {
  let (prefix, operand, result, suffix) = match name[:] {
    ['i', '3', '2', '/', .. rest] => ("i32", I32, BoolType, rest)
    ['i', '6', '4', '/', .. rest] => ("i64", I64, BoolType, rest)
    "=" | "!=" | "<" | "<=" | ">" | ">=" => ("i32", I32, BoolType, name[:])
    _ => {
      guard simd_shape(name) is Some((shape, rest, _, _)) else { return None }
      (shape, V128, V128, rest)
    }
  }
  let floating = prefix == "f32x4" || prefix == "f64x2"
  let unsigned_order = !floating && prefix != "i64x2"
  let signed_suffix = if floating { "" } else { "_s" }
  let op = match suffix {
    "equal" | "=" => "eq"
    "not-equal" | "!=" => "ne"
    "less" | "<" => "lt" + signed_suffix
    "less-unsigned" if unsigned_order => "lt_u"
    "greater" | ">" => "gt" + signed_suffix
    "greater-unsigned" if unsigned_order => "gt_u"
    "less-equal" | "<=" => "le" + signed_suffix
    "less-equal-unsigned" if unsigned_order => "le_u"
    "greater-equal" | ">=" => "ge" + signed_suffix
    "greater-equal-unsigned" if unsigned_order => "ge_u"
    _ => return None
  }
  Some((prefix + "." + op, operand, result))
}

///|
fn scalar_op(name : String) -> (String, ValueType, ValueType, Int32)? {
  match name {
    "f32x4/from-i32x4" => return Some(("f32x4.convert_i32x4_s", V128, V128, 1))
    "f32x4/from-i32x4-unsigned" =>
      return Some(("f32x4.convert_i32x4_u", V128, V128, 1))
    "f64x2/from-low-i32x4" =>
      return Some(("f64x2.convert_low_i32x4_s", V128, V128, 1))
    "f64x2/from-low-i32x4-unsigned" =>
      return Some(("f64x2.convert_low_i32x4_u", V128, V128, 1))
    "f32x4/from-f64x2-zero" =>
      return Some(("f32x4.demote_f64x2_zero", V128, V128, 1))
    "f64x2/from-low-f32x4" =>
      return Some(("f64x2.promote_low_f32x4", V128, V128, 1))
    "i32x4/truncate-saturating-f32x4" =>
      return Some(("i32x4.trunc_sat_f32x4_s", V128, V128, 1))
    "i32x4/truncate-saturating-f32x4-unsigned" =>
      return Some(("i32x4.trunc_sat_f32x4_u", V128, V128, 1))
    "i32x4/truncate-saturating-f64x2-zero" =>
      return Some(("i32x4.trunc_sat_f64x2_s_zero", V128, V128, 1))
    "i32x4/truncate-saturating-f64x2-unsigned-zero" =>
      return Some(("i32x4.trunc_sat_f64x2_u_zero", V128, V128, 1))
    "i32x4/relaxed-truncate-f32x4" =>
      return Some(("i32x4.relaxed_trunc_f32x4_s", V128, V128, 1))
    "i32x4/relaxed-truncate-f32x4-unsigned" =>
      return Some(("i32x4.relaxed_trunc_f32x4_u", V128, V128, 1))
    "i32x4/relaxed-truncate-f64x2-zero" =>
      return Some(("i32x4.relaxed_trunc_f64x2_s_zero", V128, V128, 1))
    "i32x4/relaxed-truncate-f64x2-unsigned-zero" =>
      return Some(("i32x4.relaxed_trunc_f64x2_u_zero", V128, V128, 1))
    "v128/not" | "v128/~" => return Some(("v128.not", V128, V128, 1))
    "v128/and" | "v128/&" => return Some(("v128.and", V128, V128, 2))
    "v128/or" | "v128/|" => return Some(("v128.or", V128, V128, 2))
    "v128/xor" | "v128/^" => return Some(("v128.xor", V128, V128, 2))
    "v128/and-not" => return Some(("v128.andnot", V128, V128, 2))
    "i8x16/narrow" => return Some(("i8x16.narrow_i16x8_s", V128, V128, 2))
    "i8x16/narrow-unsigned" =>
      return Some(("i8x16.narrow_i16x8_u", V128, V128, 2))
    "i16x8/narrow" => return Some(("i16x8.narrow_i32x4_s", V128, V128, 2))
    "i16x8/narrow-unsigned" =>
      return Some(("i16x8.narrow_i32x4_u", V128, V128, 2))
    "i8x16/swizzle" => return Some(("i8x16.swizzle", V128, V128, 2))
    "i8x16/relaxed-swizzle" =>
      return Some(("i8x16.relaxed_swizzle", V128, V128, 2))
    "v128/bit-select" => return Some(("v128.bitselect", V128, V128, 3))
    "v128/any-true" => return Some(("v128.any_true", V128, BoolType, 1))
    "i31/from-i32" => return Some(("ref.i31", I32, I31Ref, 1))
    "i32/from-i31" => return Some(("i31.get_s", I31Ref, I32, 1))
    "i32/from-i31-unsigned" => return Some(("i31.get_u", I31Ref, I32, 1))
    "i32/sign-extend-8" => return Some(("i32.extend8_s", I32, I32, 1))
    "i32/sign-extend-16" => return Some(("i32.extend16_s", I32, I32, 1))
    "i64/sign-extend-8" => return Some(("i64.extend8_s", I64, I64, 1))
    "i64/sign-extend-16" => return Some(("i64.extend16_s", I64, I64, 1))
    "i64/sign-extend-32" => return Some(("i64.extend32_s", I64, I64, 1))
    "!" | "bool/!" => return Some(("i32.eqz", BoolType, BoolType, 1))
    "i32/is-zero" => return Some(("i32.eqz", I32, BoolType, 1))
    "i32/count-leading-zeros" => return Some(("i32.clz", I32, I32, 1))
    "i32/count-trailing-zeros" => return Some(("i32.ctz", I32, I32, 1))
    "i32/count-ones" => return Some(("i32.popcnt", I32, I32, 1))
    "i64/is-zero" => return Some(("i64.eqz", I64, BoolType, 1))
    "i64/count-leading-zeros" => return Some(("i64.clz", I64, I64, 1))
    "i64/count-trailing-zeros" => return Some(("i64.ctz", I64, I64, 1))
    "i64/count-ones" => return Some(("i64.popcnt", I64, I64, 1))
    "f32/from-bits" => return Some(("f32.reinterpret_i32", I32, F32, 1))
    "i32/reinterpret-f32" => return Some(("i32.reinterpret_f32", F32, I32, 1))
    "f64/reinterpret-i64" => return Some(("f64.reinterpret_i64", I64, F64, 1))
    "i64/reinterpret-f64" => return Some(("i64.reinterpret_f64", F64, I64, 1))
    "f32/from-f64" => return Some(("f32.demote_f64", F64, F32, 1))
    "f64/from-f32" => return Some(("f64.promote_f32", F32, F64, 1))
    "i64/from-i32" => return Some(("i64.extend_i32_s", I32, I64, 1))
    "i64/from-i32-unsigned" => return Some(("i64.extend_i32_u", I32, I64, 1))
    "f32/from-i32" => return Some(("f32.convert_i32_s", I32, F32, 1))
    "f32/from-i32-unsigned" => return Some(("f32.convert_i32_u", I32, F32, 1))
    "f32/from-i64" => return Some(("f32.convert_i64_s", I64, F32, 1))
    "f32/from-i64-unsigned" => return Some(("f32.convert_i64_u", I64, F32, 1))
    "f64/from-i32" => return Some(("f64.convert_i32_s", I32, F64, 1))
    "f64/from-i32-unsigned" => return Some(("f64.convert_i32_u", I32, F64, 1))
    "f64/from-i64" => return Some(("f64.convert_i64_s", I64, F64, 1))
    "f64/from-i64-unsigned" => return Some(("f64.convert_i64_u", I64, F64, 1))
    "i32/truncate-f32" => return Some(("i32.trunc_f32_s", F32, I32, 1))
    "i32/truncate-f32-unsigned" => return Some(("i32.trunc_f32_u", F32, I32, 1))
    "i32/truncate-f64" => return Some(("i32.trunc_f64_s", F64, I32, 1))
    "i32/truncate-f64-unsigned" => return Some(("i32.trunc_f64_u", F64, I32, 1))
    "i64/truncate-f32" => return Some(("i64.trunc_f32_s", F32, I64, 1))
    "i64/truncate-f32-unsigned" => return Some(("i64.trunc_f32_u", F32, I64, 1))
    "i64/truncate-f64" => return Some(("i64.trunc_f64_s", F64, I64, 1))
    "i64/truncate-f64-unsigned" => return Some(("i64.trunc_f64_u", F64, I64, 1))
    "i32/truncate-saturating-f32" =>
      return Some(("i32.trunc_sat_f32_s", F32, I32, 1))
    "i32/truncate-saturating-f32-unsigned" =>
      return Some(("i32.trunc_sat_f32_u", F32, I32, 1))
    "i32/truncate-saturating-f64" =>
      return Some(("i32.trunc_sat_f64_s", F64, I32, 1))
    "i32/truncate-saturating-f64-unsigned" =>
      return Some(("i32.trunc_sat_f64_u", F64, I32, 1))
    "i64/truncate-saturating-f32" =>
      return Some(("i64.trunc_sat_f32_s", F32, I64, 1))
    "i64/truncate-saturating-f32-unsigned" =>
      return Some(("i64.trunc_sat_f32_u", F32, I64, 1))
    "i64/truncate-saturating-f64" =>
      return Some(("i64.trunc_sat_f64_s", F64, I64, 1))
    "i64/truncate-saturating-f64-unsigned" =>
      return Some(("i64.trunc_sat_f64_u", F64, I64, 1))
    _ => ()
  }
  let (ty, suffix) = match name[:] {
    ['f', '3', '2', '/', .. rest] => (F32, rest)
    ['f', '6', '4', '/', .. rest] => (F64, rest)
    _ => return widening_vector_op(name)
  }
  let (op, result, arity) = match suffix {
    "abs" => ("abs", ty, 1)
    "neg" => ("neg", ty, 1)
    "ceil" => ("ceil", ty, 1)
    "floor" => ("floor", ty, 1)
    "truncate" => ("trunc", ty, 1)
    "nearest" => ("nearest", ty, 1)
    "sqrt" => ("sqrt", ty, 1)
    "add" | "+" => ("add", ty, 2)
    "sub" | "-" => ("sub", ty, 2)
    "mul" | "*" => ("mul", ty, 2)
    "div" | "/" => ("div", ty, 2)
    "min" => ("min", ty, 2)
    "max" => ("max", ty, 2)
    "copy-sign" => ("copysign", ty, 2)
    "equal" | "=" => ("eq", BoolType, 2)
    "not-equal" | "!=" => ("ne", BoolType, 2)
    "less" | "<" => ("lt", BoolType, 2)
    "greater" | ">" => ("gt", BoolType, 2)
    "less-equal" | "<=" => ("le", BoolType, 2)
    "greater-equal" | ">=" => ("ge", BoolType, 2)
    _ => return None
  }
  Some((ty.wat() + "." + op, ty, result, arity))
}

///|
/// Parse JSON decimal syntax and round its exact magnitude directly to binary32.
fn f32_literal_bits(s : String) -> Int32 raise CompileError {
  let len = s.length()
  let mut i = 0
  let mut point = 0L
  let mut kept = 0
  let mut coefficient = 0N
  let mut sticky = false
  let sign = if i < len && s[i] == '-' {
    i += 1
    -2147483648
  } else {
    0
  }
  guard i < len && s[i] >= '0' && s[i] <= '9' else { raise InvalidF32Literal }
  let start = i
  let mut fraction = false
  while i < len {
    let c = s[i]
    if c >= '0' && c <= '9' {
      if !fraction && i > start && s[start] == '0' {
        raise InvalidF32Literal
      }
      let digit = c.to_int() - 48
      if kept != 0 || digit != 0 {
        if !fraction {
          point += 1L
        }
        // The smallest midpoint is 2^-150. With at most 39 whole digits,
        // 190 significant digits retain every possible binary32 midpoint.
        if kept < 190 {
          coefficient = coefficient * 10N + BigInt::from_int(digit)
          kept += 1
        } else if digit != 0 {
          sticky = true
        }
      } else if fraction {
        point -= 1L
      }
    } else if c == '.' && !fraction {
      fraction = true
      guard i + 1 < len && s[i + 1] >= '0' && s[i + 1] <= '9' else {
        raise InvalidF32Literal
      }
    } else {
      break
    }
    i += 1
  }
  if i < len {
    guard s[i] == 'e' || s[i] == 'E' else { raise InvalidF32Literal }
    i += 1
    let negative = i < len && s[i] == '-'
    if i < len && (negative || s[i] == '+') {
      i += 1
    }
    guard i < len else { raise InvalidF32Literal }
    let mut exp = 0L
    while i < len {
      guard s[i] >= '0' && s[i] <= '9' else { raise InvalidF32Literal }
      if exp < 4294967296L {
        exp = exp * 10L + (s[i].to_int() - 48).to_int64()
      }
      i += 1
    }
    point += if negative { -exp } else { exp }
  }
  if kept == 0 || point < -45L {
    return sign
  }
  if point > 39L {
    return sign | 0x7f800000
  }
  let scale = point.to_int() - kept
  let mut numerator = coefficient
  let mut denominator = 1N
  if scale < 0 {
    denominator = 10N.pow(BigInt::from_int(-scale))
  } else {
    numerator = numerator * 10N.pow(BigInt::from_int(scale))
  }
  let mut power = numerator.bit_length() - denominator.bit_length()
  if (if power >= 0 {
      numerator < denominator << power
    } else {
      numerator << -power < denominator
    }) {
    power -= 1
  }
  if power > 127 {
    return sign | 0x7f800000
  }
  if power < -126 {
    power = -126
  }
  if power < 23 {
    numerator = numerator << (23 - power)
  } else {
    denominator = denominator << (power - 23)
  }
  let mut mantissa = (numerator / denominator).to_int()
  let twice_remainder = (numerator % denominator) << 1
  if twice_remainder > denominator ||
    (twice_remainder == denominator && (sticky || (mantissa & 1) == 1)) {
    mantissa += 1
  }
  sign | (((power + 126) << 23) + mantissa)
}

///|
fn read_i64_literal(args : ArrayView[Form]) -> Int64 raise CompileError {
  guard args.length() == 1 else { raise WrongArity("i64/literal", 1) }
  guard args[0] is Text(digits) else { raise InvalidI64Literal }
  parse_i64_literal(digits)
}

///|
fn float_constant(
  op : String,
  args : ArrayView[Form],
) -> String raise CompileError {
  guard args.length() == 1 else { raise WrongArity(op, 1) }
  if op == "f32/literal" {
    guard args[0] is Text(digits) else { raise InvalidF32Literal }
    let bits = f32_literal_bits(digits)
    "f32.const " +
    wat_f64_literal(Float::reinterpret_from_int(bits).to_double())
  } else {
    guard args[0] is Number(n) else { raise ExpectedNumberLiteral }
    "f64.const " + wat_f64_literal(n)
  }
}

///|
fn Scope::check_wide_arithmetic(
  self : Scope,
  name : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let (op, arity) = match name {
    "i64/mul-wide" => ("i64.mul_wide_s", 2)
    "i64/mul-wide-unsigned" => ("i64.mul_wide_u", 2)
    "i64/add128" => ("i64.add128", 4)
    "i64/sub128" => ("i64.sub128", 4)
    _ => raise UnknownExpression
  }
  guard args.length() == arity else { raise WrongArity(name, arity) }
  guard self.registry.privacy.has_std_pair else {
    raise MissingImport("std/pair")
  }
  let pair = self.records.instantiate_nominal(
    "pair/T",
    self.records.template_for("pair/T", 2),
    [I64, I64],
  )
  guard pair is Record(heap, _) else { raise InvalidRecord }
  let operands = []
  for arg in args {
    operands.push(self.strict_operand(arg, I64))
  }
  let words = strict_operation(pair, Plain(op), operands)
  if words.ty is Never(_) {
    return words
  }
  { ty: pair, op: Plain("struct.new $r\{heap}"), operands: [words], }
}
