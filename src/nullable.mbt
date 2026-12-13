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

///|
fn Scope::check_reference_match(
  self : Scope,
  head : Form,
  value : CheckedExpr,
  element : ValueType,
  saved : CheckedExpr,
  slot : Int32,
  arms : ArrayView[Form],
  bodies : MatchBodies,
) -> InferredArm raise CompileError {
  let mut covers_null = value.ty is (EqRef | NonNullFuncRef)
  let covered_types : Set[ValueType] = Set([])
  let mut remaining_kinds = if element is NonNullFuncRef {
    FunctionKind
  } else {
    eq_present_kinds
  }
  let is_null : CheckedExpr = {
    ty: BoolType,
    op: Plain("ref.is_null"),
    operands: [saved],
  }
  for i, arm in arms {
    if covers_null && remaining_kinds == 0 {
      raise self.registry.unreachable_arm(head, i)
    }
    let (pattern, guard_form, body) = match_arm_parts(arm)
    let covering = guard_form is None
    let tests = []
    let bindings = []
    let aliases = Map([])
    let pattern = self.bind_pattern_aliases(pattern, saved, aliases)
    let mut inner = self
    let binding : (String, Form, CheckedExpr)? = match pattern {
      Null => {
        if covers_null {
          raise self.registry.unreachable_arm(head, i)
        }
        if remaining_kinds != 0 {
          tests.push(is_null)
        }
        covers_null = covering
        None
      }
      List([Symbol("non-null"), Symbol(name) as token]) => {
        if remaining_kinds == 0 {
          raise self.registry.unreachable_arm(head, i)
        }
        if !covers_null {
          tests.push({
            ty: BoolType,
            op: Plain("i32.eqz"),
            operands: [is_null],
          })
        }
        if covering {
          remaining_kinds = 0
        }
        Some(
          (
            name,
            token,
            if value.ty is (EqRef | NonNullFuncRef) {
              saved
            } else {
              { ty: element, op: Plain("ref.as_non_null"), operands: [saved], }
            },
          ),
        )
      }
      List([Keyword("is"), annotation, Symbol(name) as token]) if element
        is (EqRef | NonNullFuncRef) => {
        let (narrowed, kind) = self.concrete_pattern_type(annotation, value.ty)
        if (remaining_kinds & kind) == 0 || covered_types.contains(narrowed) {
          raise self.registry.unreachable_arm(head, i)
        }
        if covering {
          covered_types.insert(narrowed)
        }
        Some(
          (name, token, narrow_reference_pattern(saved, narrowed, Some(tests))),
        )
      }
      List([Symbol(kind), Symbol(name) as token]) if element is EqRef &&
        eq_pattern_kind(kind) is Some((narrowed, cases)) => {
        if (remaining_kinds & cases) == 0 {
          raise self.registry.unreachable_arm(head, i)
        }
        if covering {
          remaining_kinds = remaining_kinds ^ cases
        }
        Some(
          (name, token, narrow_reference_pattern(saved, narrowed, Some(tests))),
        )
      }
      Symbol("_") => {
        if covering {
          if i + 1 != arms.length() {
            raise self.registry.unreachable_arm(head, i + 1)
          }
          covers_null = true
          remaining_kinds = 0
        }
        None
      }
      _ => raise self.pattern_shape_error(pattern, value.ty)
    }
    if !aliases.is_empty() || (binding is Some((name, _, _)) && name != "_") {
      inner = { ..self, locals: self.locals.copy(), }
    }
    for name, whole in aliases {
      inner.locals[name] = RuntimeLocal(slot, value.ty, whole.token)
    }
    if binding is Some((name, token, narrowed)) && name != "_" {
      self.registry.observe_type(token, narrowed.ty)
      if aliases.get(name) is Some(whole) {
        raise duplicate_binding(self.registry.documents, name, whole.token)
      }
      let binding_slot = inner.allocate_slot(narrowed.ty)
      inner.locals[name] = RuntimeLocal(binding_slot, narrowed.ty, token)
      bindings.push({
        ty: UnitType,
        op: LocalSet(binding_slot),
        operands: [narrowed],
      })
    }
    inner.check_pattern_arm(tests, bindings, guard_form, body, bodies)
  }
  if !covers_null {
    raise MissingCase(value.ty.name(), "null")
  }
  if remaining_kinds != 0 {
    raise MissingCase(value.ty.name(), missing_reference_kind(remaining_kinds))
  }
  fn lower() -> CheckedExpr raise CompileError {
    let branches = bodies.finish(self)
    emit_match(value, slot, branches, bodies.ty)
  }
  bodies.context.lower(lower)
}
