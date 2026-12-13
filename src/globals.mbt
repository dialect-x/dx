///|
priv struct GlobalBinding {
  target : String
  index : Int32
  ty : ValueType
  annotation : Form
  writable : Bool
}

///|
fn i32_literal(n : Double) -> Int32 raise CompileError {
  guard n >= -2147483648.0 && n <= 2147483647.0 && n == n.trunc() else {
    raise ExpectedI32
  }
  n.to_int()
}

///|
fn register_global(
  head : Form,
  ty : ValueType,
  annotation : Form,
  registry : FunctionRegistry,
  malformed : CompileError,
  defined_here~ : Bool = false,
) -> String raise CompileError {
  let (name, writable) = match head {
    Symbol(name) => (name, false)
    List([Symbol("mut"), Symbol(name)]) => (name, true)
    _ => raise malformed
  }
  validate_function_name(
    name,
    package_member=registry.privacy.package_globals.contains(name),
  )
  if registry.globals.contains(name) {
    raise DuplicateName(name)
  }
  registry.globals[name] = {
    index: registry.globals.length(),
    target: if defined_here && registry.command_targets is Some(_) {
      "$global\{registry.globals.length()}"
    } else {
      registry.globals.length().to_string()
    },
    ty,
    annotation,
    writable,
  }
  let width = ty.wat()
  if writable {
    "(mut \{width})"
  } else {
    width
  }
}

///|
fn collect_global_imports(
  forms : Array[Form],
  registry : FunctionRegistry,
  records : TypeEnv,
  import_fields : Map[Int32, String],
) -> Unit raise CompileError {
  for position, form in forms {
    if form is List([Symbol("import/global"), .. args]) {
      guard args is [head, Text(owner), Text(field), annotation] else {
        raise InvalidImport
      }
      guard records.abi_value(annotation) is Some(value_type) else {
        raise InvalidImport
      }
      let ty = register_global(
        head,
        value_type,
        annotation,
        registry,
        InvalidImport,
      )
      let out = StringBuilder()
      write_import_prefix(out, owner, field)
      out.write_string("(global \{ty}))")
      import_fields[position] = out.to_string()
    }
  }
}

///|
fn collect_globals(
  forms : Array[Form],
  registry : FunctionRegistry,
  records : TypeEnv,
  declarations_only~ : Bool = false,
) -> Array[String] raise CompileError {
  let declarations = []
  for form in forms {
    if form is List([Symbol("global"), .. parts]) {
      guard parts is [head, annotation, initializer] else {
        raise InvalidGlobal
      }
      guard records.abi_value(annotation) is Some(value_type) else {
        raise InvalidGlobal
      }
      let ty = register_global(
        head,
        value_type,
        annotation,
        registry,
        InvalidGlobal,
        defined_here=true,
      )
      if declarations_only {
        continue
      }
      if registry.command_globals is Some(graph) {
        graph.owner = Some("$global\{registry.globals.length() - 1}")
      }
      let (initializer, expected) = constant_operand_type(
        initializer,
        value_type,
        registry,
        records,
        InvalidGlobal,
      )
      let width = expected.wat()
      let out = StringBuilder()
      out.write_string(" (global ")
      if registry.command_targets is Some(_) {
        out.write_string("$global\{registry.globals.length() - 1} ")
      }
      out.write_string("\{ty} ")
      if initializer is List([Symbol(name), ..]) &&
        constant_integer_opcode(name, width) is Some(_) {
        emit_integer_constant(
          out,
          width,
          initializer,
          registry,
          registry.globals.length() - 1,
          InvalidGlobal,
          unsigned_literals=false,
        )
      } else {
        let constant = global_initializer(
          initializer,
          expected,
          registry,
          records,
          erased_text=value_type != TextType,
        )
        out.write_string("(\{constant})")
      }
      out.write_char(')')
      declarations.push(out.to_string())
      if registry.command_globals is Some(graph) {
        graph.owner = None
      }
    }
  }
  declarations
}

///|
/// Global, table and element initializers can explicitly widen the same constant.
/// Check every intermediate type before emitting the inner value.
fn constant_operand_type(
  initializer : Form,
  value_type : ValueType,
  registry : FunctionRegistry,
  records : TypeEnv,
  malformed : CompileError,
) -> (Form, ValueType) raise CompileError {
  let mut expected = value_type
  let mut operand = initializer
  while operand
        is List([Symbol("as" | "ref/nullable" | "eq/of-ref" as op), .. args]) {
    if op == "eq/of-ref" {
      guard args is [inner] else { raise WrongArity(op, 1) }
      let ty = constant_reference_type(inner, registry, records, malformed)
      guard ty.is_eq_reference() else { raise ExpectedGCReference(ty.name()) }
      require_type(
        if ty is Nullable(_) {
          Nullable(EqRef)
        } else {
          EqRef
        },
        expected,
      )
      expected = ty
      operand = inner
      continue
    }
    if op == "ref/nullable" {
      guard args is [inner] else { raise WrongArity(op, 1) }
      expected = match expected {
        Nullable(inner) if inner.is_eq_reference() ||
          inner
          is (NativeRef(_, _) | Continuation(_, _) | ExternRef | ExceptionRef) =>
          inner
        FuncRef => NonNullFuncRef
        _ => raise malformed
      }
      operand = inner
      continue
    }
    guard args is [annotation, inner] else { raise WrongArity("as", 2) }
    let ascribed = records.parse_type(annotation)
    if !ascribed.widens_to(expected) {
      require_type(ascribed, expected)
    }
    expected = ascribed
    operand = inner
  }
  (operand, expected)
}

///|
fn constant_reference_type(
  form : Form,
  registry : FunctionRegistry,
  records : TypeEnv,
  malformed : CompileError,
) -> ValueType raise CompileError {
  match form {
    List([Symbol("as"), annotation, _]) => records.parse_type(annotation)
    Text(_) => TextType
    List([Symbol("i31/from-i32"), _]) => I31Ref
    List([Symbol("ref/null"), annotation]) =>
      records.parse_type(annotation).nullable_type()
    List([Symbol("ref/nullable"), inner]) =>
      constant_reference_type(inner, registry, records, malformed).nullable_type()
    List([Symbol("eq/of-ref"), inner]) =>
      if constant_reference_type(inner, registry, records, malformed)
        is Nullable(_) {
        Nullable(EqRef)
      } else {
        EqRef
      }
    List([Symbol("global/get"), Symbol(name)]) =>
      match registry.globals.get(name) {
        Some(binding) => binding.ty
        None => raise UnknownGlobal(name)
      }
    _ => raise malformed
  }
}

///|
fn constant_global_read(
  args : ArrayView[Form],
  expected : ValueType,
  registry : FunctionRegistry,
  visible : Int32,
  malformed : CompileError,
) -> String raise CompileError {
  guard args is [Symbol(name)] else { raise malformed }
  guard registry.globals.get(name) is Some(source) && source.index < visible else {
    raise UnknownGlobal(name)
  }
  guard !source.writable else { raise MutableGlobalInitializer(name) }
  if !source.ty.widens_to(expected) {
    require_type(source.ty, expected)
  }
  if registry.command_globals is Some(graph) {
    if graph.owner is Some(owner) {
      if graph.reads.get(owner) is Some(reads) {
        reads.push(source.target)
      } else {
        graph.reads[owner] = [source.target]
      }
    } else {
      graph.roots.push(source.target)
    }
  }
  return "global.get " + source.target
}

///|
priv enum ConstIntegerStep {
  Visit(Form)
  Token(String)
}

///|
fn emit_segment_offset(
  out : StringBuilder,
  offset : Form,
  registry : FunctionRegistry,
  malformed : CompileError,
  width~ : String = "i32",
) -> Unit raise CompileError {
  let offset = constant_operand(offset, width, malformed)
  if offset is Number(n) && n < 0 {
    raise malformed
  }
  let arithmetic = offset is List([Symbol(name), ..]) &&
    constant_integer_opcode(name, width) is Some(_)
  if arithmetic {
    out.write_string("(offset ")
  }
  emit_integer_constant(
    out,
    width,
    offset,
    registry,
    registry.globals.length(),
    malformed,
    unsigned_literals=true,
  )
  if arithmetic {
    out.write_char(')')
  }
}

///|
/// Constant-expression sites declare their Wasm value type before lowering.
fn constant_operand(
  form : Form,
  width : String,
  malformed : CompileError,
) -> Form raise CompileError {
  let mut value = form
  while value is List([Symbol("as"), .. args]) {
    guard args is [annotation, inner] else { raise WrongArity("as", 2) }
    guard annotation is Symbol(name) else { raise malformed }
    if name != width + "/T" {
      raise TypeMismatch(width + "/T", name)
    }
    value = inner
  }
  value
}

///|
fn constant_integer_opcode(name : String, width : String) -> String? {
  match opcode(name) {
    Some(("i32.add" | "i32.sub" | "i32.mul" as op, _, _)) if width == "i32" =>
      Some(op)
    Some(("i64.add" | "i64.sub" | "i64.mul" as op, _, _)) if width == "i64" =>
      Some(op)
    _ => None
  }
}

///|
fn emit_integer_constant(
  out : StringBuilder,
  width : String,
  form : Form,
  registry : FunctionRegistry,
  visible : Int32,
  malformed : CompileError,
  unsigned_literals~ : Bool,
) -> Unit raise CompileError {
  let steps : Array[ConstIntegerStep] = [Visit(form)]
  while steps.pop() is Some(step) {
    match step {
      Token(s) => out.write_string(s)
      Visit(form) =>
        match constant_operand(form, width, malformed) {
          List([Symbol(name), left, right]) if constant_integer_opcode(
              name, width,
            )
            is Some(instruction) => {
            out.write_string("(" + instruction + " ")
            steps.push(Token(")"))
            steps.push(Visit(right))
            steps.push(Token(" "))
            steps.push(Visit(left))
          }
          List([Symbol("global/get"), .. args]) => {
            let read = constant_global_read(
              args,
              if width == "i64" {
                I64
              } else {
                I32
              },
              registry,
              visible,
              malformed,
            )
            out.write_string("(\{read})")
          }
          List([Symbol("i64/literal"), .. args]) if width == "i64" =>
            out.write_string(
              "(i64.const " + read_i64_literal(args).to_string() + ")",
            )
          Number(n) if width == "i32" && !unsigned_literals =>
            out.write_string("(i32.const \{i32_literal(n)})")
          Number(n) if width == "i32" &&
            n >= -2147483648 &&
            n <= 4294967295 &&
            n == n.trunc() =>
            out.write_string("(i32.const \{n.to_int64().to_int()})")
          _ => raise malformed
        }
    }
  }
}

///|
fn i31_constant(
  initializer : Form,
  registry : FunctionRegistry,
  visible : Int32,
  malformed : CompileError,
) -> String raise CompileError {
  guard initializer is List([Symbol("i31/from-i32"), operand]) else {
    raise malformed
  }
  let out = StringBuilder()
  out.write_string("ref.i31 ")
  emit_integer_constant(
    out,
    "i32",
    operand,
    registry,
    visible,
    malformed,
    unsigned_literals=false,
  )
  out.to_string()
}

///|
fn global_initializer(
  initializer : Form,
  expected : ValueType,
  registry : FunctionRegistry,
  records : TypeEnv,
  erased_text~ : Bool,
) -> String raise CompileError {
  if initializer is List([Symbol("global/get"), .. args]) {
    return constant_global_read(
      args,
      expected,
      registry,
      registry.globals.length() - 1,
      InvalidGlobal,
    )
  }
  let width = expected.wat()
  match expected {
    Nullable(inner) if inner.is_eq_reference() ||
      inner is (ExternRef | ExceptionRef | Continuation(_, _)) => {
      guard initializer is List([Symbol("ref/null"), annotation]) &&
        records.parse_type(annotation) == inner else {
        raise InvalidGlobal
      }
      "ref.null " + inner.heap_name().unwrap()
    }
    I31Ref =>
      i31_constant(
        initializer,
        registry,
        registry.globals.length() - 1,
        InvalidGlobal,
      )
    EqRef | AbstractArrayRef | AbstractStructRef => raise InvalidGlobal
    TextType => {
      guard initializer is Text(value) else { raise InvalidGlobal }
      records.uses_text = true
      // Allocate the final reference now so an immutable global can initialize another.
      if !value.is_empty() {
        records.global_texts.push(
          (registry.globals.length() - 1, value, erased_text),
        )
      }
      "array.new_default $text (i32.const \{value.length()})"
    }
    V128 => {
      guard initializer is List([Symbol("v128/literal"), .. args]) else {
        raise InvalidV128Literal
      }
      v128_constant(args)
    }
    FuncRef | NonNullFuncRef | NativeRef(_, _) | Nullable(NativeRef(_, _)) =>
      match initializer {
        List([Symbol("ref/values"), Symbol(name)]) =>
          "ref.func " +
          registry.values_reference(name, records, expected=Some(expected))
        List([Symbol("ref/func"), Symbol(name)]) => {
          let index = registry.initializer_target(name, expected, records)
          "ref.func " + registry.host_target(index)
        }
        _ =>
          records.null_function_constant(initializer, expected, InvalidGlobal)
      }
    I32 => {
      guard initializer is Number(n) else { raise ExpectedI32 }
      "i32.const " + i32_literal(n).to_string()
    }
    I64 => {
      guard initializer is List([Symbol("i64/literal"), .. args]) else {
        raise InvalidI64Literal
      }
      "i64.const " + read_i64_literal(args).to_string()
    }
    _ => {
      if initializer is List([Symbol(op), .. args]) &&
        op == width + "/from-bits" {
        let single = width == "f32"
        let arity = if single { 1 } else { 2 }
        guard args.length() == arity else { raise WrongArity(op, arity) }
        let mut bits = 0UL
        for word in args {
          guard word is Number(n) else { raise ExpectedI32 }
          bits = (bits << 32) | i32_literal(n).reinterpret_as_uint().to_uint64()
        }
        return width + ".const " + wat_float_bits(bits, single)
      }
      guard initializer is List([Symbol(op), .. args]) &&
        op == width + "/literal" else {
        if width == "f32" {
          raise InvalidF32Literal
        }
        raise ExpectedNumberLiteral
      }
      float_constant(op, args)
    }
  }
}

///|
fn Scope::global_access(
  self : Scope,
  operation : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let arity = if operation == "global/set" { 2 } else { 1 }
  guard args.length() == arity else { raise WrongArity(operation, arity) }
  guard args[0] is Symbol(name) else { raise InvalidGlobal }
  guard self.registry.globals.get(name) is Some(binding) else {
    raise UnknownGlobal(name)
  }
  let ty = if self.checking_template {
    self.records.parse_type(binding.annotation)
  } else {
    binding.ty
  }
  if operation == "global/get" {
    return { ty, op: GlobalAccess(binding.target, false), operands: [], }
  }
  guard binding.writable else { raise ImmutableGlobal(name) }
  let rhs = self.strict_operand(args[1], ty)
  strict_operation(UnitType, GlobalAccess(binding.target, true), [rhs]).with_unit_result()
}
