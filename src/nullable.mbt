///|
fn ValueType::is_scalar(self : ValueType) -> Bool {
  self is (I32 | I64 | F32 | F64 | V128 | BoolType | UnitType)
}

///|
/// Arrays, closures and native signatures preserve the identity of their components.
/// Stop at nominal types, including records that refer to their own callbacks.
fn TypeEnv::has_runtime_identity(self : TypeEnv, ty : ValueType) -> Bool {
  for current = ty {
    match current {
      Nullable(inner) => continue inner
      ArrayType(i, _) => continue self.array_elements[i]
      ClosureType(i, _) =>
        break self.signatures[i].all(t => self.has_runtime_identity(t))
      NativeRef(i, _) =>
        break self.native_signatures[i].all(t => self.has_runtime_identity(t))
      ResultVector(types) => break types.all(t => self.has_runtime_identity(t))
      Record(i, _) => break self.types[i].identity is Some(_)
      EnumType(i, _) => break self.enums[i].identity is Some(_)
      // Text and bytes are distinct packed i16 and i8 arrays.
      TextType
      | BytesType
      | EqRef
      | I31Ref
      | AbstractStructRef
      | AbstractArrayRef
      | ExceptionRef
      | ExternRef
      | FuncRef
      | NonNullFuncRef => break true
      other => break other.is_scalar()
    }
  }
}

///|
/// Direct host parameters and results have a separate contract from casts.
/// Arrays may contain closures even though a bare closure is not an ABI value.
fn TypeEnv::has_concrete_abi_type(self : TypeEnv, ty : ValueType) -> Bool {
  let heap = match ty {
    Nullable(inner) => inner
    other => other
  }
  heap
  is (Record(_, _) | EnumType(_, _) | ArrayType(_, _) | TextType | BytesType) &&
  self.has_runtime_identity(heap)
}

///|
/// The caller handles nullability before testing a concrete heap type.
fn TypeEnv::has_concrete_cast_type(self : TypeEnv, heap : ValueType) -> Bool {
  match heap {
    ClosureType(_, _) => self.has_runtime_identity(heap)
    _ => self.has_concrete_abi_type(heap)
  }
}

///|
fn ValueType::heap_name(self : ValueType) -> String? {
  match self {
    Continuation(i, _) => Some("$cont\{i}")
    NativeRef(i, _) => Some("$native\{i}")
    ArrayType(i, _) => Some("$a\{i}")
    ClosureType(i, _) => Some("$cl\{i}")
    Record(i, _) => Some("$r\{i}")
    EnumType(i, _) => Some("$e\{i}")
    AbstractStructRef => Some("struct")
    AbstractArrayRef => Some("array")
    ExceptionRef => Some("exn")
    ExternRef => Some("extern")
    EqRef => Some("eq")
    I31Ref => Some("i31")
    TextType => Some("$text")
    BytesType => Some("$bytes")
    _ => None
  }
}

///|
/// Wasm ref.eq accepts references in the eq hierarchy with either nullability.
fn ValueType::is_eq_reference(self : ValueType) -> Bool {
  match self {
    Nullable(inner) => inner.is_eq_reference()
    ArrayType(_, _)
    | Record(_, _)
    | EnumType(_, _)
    | ClosureType(_, _)
    | TextType
    | EqRef
    | AbstractArrayRef
    | AbstractStructRef
    | I31Ref
    | BytesType => true
    _ => false
  }
}

///|
fn ValueType::nullable_type(self : ValueType) -> ValueType raise CompileError {
  guard self.heap_name() is Some(_) else {
    raise ExpectedGCReference(self.name())
  }
  Nullable(self)
}

///|
fn ValueType::non_null_type(self : ValueType) -> ValueType? {
  match self {
    Nullable(inner) => Some(inner)
    FuncRef => Some(NonNullFuncRef)
    _ => None
  }
}

///|
fn eq_pattern_kind(kind : String) -> (ValueType, Int32)? {
  match kind {
    "i31" => Some((I31Ref, EqI31))
    "array" => Some((AbstractArrayRef, EqArray))
    "struct" => Some((AbstractStructRef, EqStruct))
    _ => None
  }
}

///|
fn TypeEnv::is_callback_cast_target(self : TypeEnv, ty : ValueType) -> Bool {
  ty is NativeRef(_, _) && self.has_runtime_identity(ty)
}

///|
fn Scope::concrete_pattern_type(
  self : Scope,
  annotation : Form,
  subject : ValueType,
) -> (ValueType, Int32) raise CompileError {
  let ty = self.records.resolve_type(annotation, self.decl.bindings)
  if subject is (FuncRef | NonNullFuncRef) {
    guard self.records.is_callback_cast_target(ty) else { raise InvalidPattern }
    return (ty, FunctionKind)
  }
  guard self.records.has_concrete_cast_type(ty) else { raise InvalidPattern }
  match ty {
    Record(_, _) | EnumType(_, _) | ClosureType(_, _) => (ty, EqStruct)
    ArrayType(_, _) | TextType | BytesType => (ty, EqArray)
    _ => raise InvalidPattern
  }
}

///|
fn narrow_reference_pattern(
  value : CheckedExpr,
  narrowed : ValueType,
  tests : Array[CheckedExpr]?,
) -> CheckedExpr {
  if tests is Some(conditions) {
    conditions.push({
      ty: BoolType,
      op: Plain("ref.test " + narrowed.wat()),
      operands: [value],
    })
  }
  { ty: narrowed, op: Plain("ref.cast " + narrowed.wat()), operands: [value], }
}
