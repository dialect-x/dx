///|
priv struct WasmTag {
  index : Int32
  annotations : Array[Form]
  payload : Array[ValueType]
  reply_annotation : Form?
  reply : ValueType?
}

///|
priv struct ModuleTags {
  names : Map[String, WasmTag]
  wat : String
}

///|
fn collect_tags(
  forms : Array[Form],
  package_tags : Set[String],
  records : TypeEnv,
  import_fields : Map[Int32, String],
) -> ModuleTags raise CompileError {
  let names : Map[String, WasmTag] = Map([])
  let wat = StringBuilder()
  for kind in ["import-tag", "tag"] {
    for position, form in forms {
      guard form is List([Symbol(head), .. args]) && head == kind else {
        continue
      }
      let (name, signature, out) = match (kind, args) {
        ("import-tag", [Symbol(name), Text(owner), Text(field), .. signature]) if signature.length() ==
          1 ||
          signature.length() == 2 => {
          let out = StringBuilder()
          write_import_prefix(out, owner, field)
          (name, signature, out)
        }
        ("import-tag", _) => raise InvalidImport
        (_, [Symbol(name), .. signature]) => (name, signature, wat)
        _ => raise InvalidTag
      }
      let (types, reply_annotation) = match signature {
        [List([Symbol("list"), .. types])] => (types, None)
        [List([Symbol("list"), .. types]), reply] => (types, Some(reply))
        _ => raise InvalidTag
      }
      validate_function_name(name, package_member=package_tags.contains(name))
      if names.contains(name) {
        raise DuplicateName(name)
      }
      let payload = []
      out.write_string(" (tag")
      for annotation in types {
        guard records.abi_value(annotation) is Some(ty) else {
          raise InvalidTag
        }
        payload.push(ty)
        out.write_string(" (param " + ty.wat() + ")")
      }
      let reply = match reply_annotation {
        Some(annotation) => {
          guard records.abi_value(annotation) is Some(ty) else {
            raise InvalidTag
          }
          out.write_string(" (result " + ty.wat() + ")")
          Some(ty)
        }
        None => None
      }
      out.write_char(')')
      if kind == "import-tag" {
        out.write_char(')')
        import_fields[position] = out.to_string()
      }
      names[name] = {
        index: names.length(),
        annotations: types.to_owned(),
        payload,
        reply_annotation,
        reply,
      }
    }
  }
  { names, wat: wat.to_string(), }
}

///|
fn ModuleTags::lookup(
  self : ModuleTags,
  name : String,
) -> WasmTag raise CompileError {
  guard self.names.get(name) is Some(tag) else { raise UnknownTag(name) }
  tag
}

///|
fn Scope::wasm_tag(self : Scope, name : String) -> WasmTag raise CompileError {
  let tag = self.registry.tags.lookup(name)
  if self.checking_template {
    {
      ..tag,
      reply: match tag.reply_annotation {
        Some(annotation) => Some(self.records.parse_type(annotation))
        None => None
      },
      payload: tag.annotations.map(annotation => {
        self.records.parse_type(annotation)
      }),
    }
  } else {
    tag
  }
}

///|
fn Scope::exception_tag(
  self : Scope,
  name : String,
) -> WasmTag raise CompileError {
  let tag = self.wasm_tag(name)
  if tag.reply is Some(_) {
    raise ExpectedExceptionTag(name)
  }
  tag
}

///|
fn Scope::check_tag_operation(
  self : Scope,
  args : ArrayView[Form],
  suspending~ : Bool,
) -> CheckedExpr raise CompileError {
  guard args is [Symbol(name), .. values] else { raise InvalidTag }
  let tag = if suspending {
    self.wasm_tag(name)
  } else {
    self.exception_tag(name)
  }
  guard values.length() == tag.payload.length() else {
    raise WrongArity(name, tag.payload.length())
  }
  let operands = []
  for i, value in values {
    operands.push(self.strict_operand(value, tag.payload[i]))
  }
  if suspending {
    let op = Plain("suspend " + tag.index.to_string())
    return match tag.reply {
      Some(ty) => strict_operation(ty, op, operands)
      None => strict_operation(UnitType, op, operands).with_unit_result()
    }
  }
  let expr = strict_operation(
    UnitType,
    Plain("throw " + tag.index.to_string()),
    operands,
  )
  { ..expr, ty: Never(UnitType), }
}

///|
priv enum CatchKind {
  Tagged(WasmTag, capture~ : Bool)
  All
  AllRef
}

///|
priv struct CatchArm {
  kind : CatchKind
  slots : Array[Int32]
}

///|
fn Scope::bind_catch(
  self : Scope,
  name : String,
  bindings : ArrayView[Form],
  capture~ : Bool,
) -> CatchArm raise CompileError {
  let tag = self.exception_tag(name)
  let types = if capture { [..tag.payload, ExceptionRef] } else { tag.payload }
  let slots = self.bind_tag_parameters(name, bindings, types, InvalidCatch)
  { kind: Tagged(tag, capture~), slots, }
}

///|
fn Scope::bind_tag_parameters(
  self : Scope,
  name : String,
  bindings : ArrayView[Form],
  types : Array[ValueType],
  invalid : CompileError,
) -> Array[Int32] raise CompileError {
  guard bindings.length() == types.length() else {
    raise WrongArity(name, types.length())
  }
  let slots = []
  let seen : Set[String] = Set([])
  for i, binder in bindings {
    guard binder is Symbol(id) else { raise invalid }
    let ty = types[i]
    let slot = self.allocate_slot(ty)
    slots.push(slot)
    if id != "_" {
      if seen.contains(id) {
        raise DuplicateName(id)
      }
      seen.insert(id)
      self.registry.observe_type(binder, ty)
      self.locals[id] = RuntimeLocal(slot, ty)
    }
  }
  slots
}

///|
fn Scope::check_try(
  self : Scope,
  args : ArrayView[Form],
  hint~ : ValueType?,
) -> CheckedExpr raise CompileError {
  guard args is [body, .. arms] && !arms.is_empty() else { raise InvalidCatch }
  let normal = self.check_flow(body, hint~)
  let branches = [normal]
  let catches = []
  let mut ty = normal.ty
  for i, arm in arms {
    let scope = { ..self, locals: self.locals.copy(), }
    let (clause, handler) = match arm {
      List(
        [
          Symbol("catch" | "catch/ref" as head),
          Symbol(name),
          List([Symbol("list"), .. bindings]),
          handler,
        ],
      ) =>
        (scope.bind_catch(name, bindings, capture=head == "catch/ref"), handler)
      List([Symbol("catch/all"), handler]) if i + 1 == arms.length() =>
        ({ kind: All, slots: [], }, handler)
      List(
        [
          Symbol("catch/all"),
          List([Symbol("list"), Symbol(id) as binder]),
          handler,
        ],
      ) if i + 1 == arms.length() => {
        let slot = scope.allocate_slot(ExceptionRef)
        if id != "_" {
          scope.registry.observe_type(binder, ExceptionRef)
          scope.locals[id] = RuntimeLocal(slot, ExceptionRef)
        }
        ({ kind: AllRef, slots: [slot], }, handler)
      }
      _ => raise InvalidCatch
    }
    let branch = scope.check_flow(
      handler,
      hint=if ty is Never(_) { hint } else { Some(ty) },
    )
    ty = join_results(ty, branch.ty)
    branches.push(branch)
    catches.push(clause)
  }
  {
    ty,
    op: TaggedCatch(catches),
    operands: branches.map(branch => branch.as_result(ty)),
  }
}

///|
priv struct ResumeHandler {
  tag : Int32
  types : Array[ValueType]
  slots : Array[Int32]
  body : CheckedExpr
}

///|
fn Scope::check_resume_handler(
  self : Scope,
  clause : Form,
  result : ValueType,
) -> ResumeHandler raise CompileError {
  guard clause
    is List(
      [Keyword("on"), Symbol(name), List([Symbol("list"), .. bindings]), body],
    ) else {
    raise InvalidResumeHandler
  }
  let tag = self.wasm_tag(name)
  let after_suspend = self.records.continuation_type(
    self.records.native_index(
      match tag.reply {
        Some(ty) => [ty, result]
        None => [result]
      },
    ),
  )
  let types = [..tag.payload, after_suspend]
  let scope = { ..self, locals: self.locals.copy(), }
  let slots = scope.bind_tag_parameters(
    name,
    bindings,
    types,
    InvalidResumeHandler,
  )
  let handler = scope.check_flow(body, hint=Some(result)).as_result(result)
  { tag: tag.index, types, slots, body: handler, }
}

///|
fn Scope::check_resume_clauses(
  self : Scope,
  op : String,
  forms : ArrayView[Form],
  result : ValueType,
) -> (String, Array[ResumeHandler]) raise CompileError {
  let handlers = []
  let wat = StringBuilder()
  wat.write_string(op)
  for clause in forms {
    match clause {
      List([Keyword("on"), Symbol(name), Keyword("switch")]) => {
        let tag = self.wasm_tag(name)
        require_type(result, tag.switch_result())
        wat.write_string(" (on \{tag.index} switch)")
      }
      _ => {
        let arm = self.check_resume_handler(clause, result)
        wat.write_string(" (on \{arm.tag} $paused\{handlers.length()})")
        handlers.push(arm)
      }
    }
  }
  (wat.to_string(), handlers)
}

///|
fn WasmTag::switch_result(self : WasmTag) -> ValueType raise CompileError {
  guard self.payload.is_empty() && self.reply is Some(result) else {
    raise InvalidSwitchTag
  }
  result
}

///|
priv enum SwitchReply {
  NoValues
  OneValue
  PackedValues(Array[ValueType])
}

///|
fn Scope::switch_signature(
  self : Scope,
  signature : Array[ValueType],
  tag : WasmTag,
) -> (Array[ValueType], SwitchReply) raise CompileError {
  let result = tag.switch_result()
  guard signature[:] is [.. prefix, outgoing, target_result] &&
    outgoing is (Continuation(i, _) | Nullable(Continuation(i, _))) else {
    raise InvalidSwitchTarget
  }
  self.records.switch_outgoing.insert(i)
  let captured = self.records.native_signatures[i]
  let captured_result = captured[captured.length() - 1]
  if !target_result.widens_to(result) {
    require_type(target_result, result)
  }
  if !result.widens_to(captured_result) {
    require_type(result, captured_result)
  }
  match captured[:] {
    [_] => ([..prefix, UnitType], NoValues)
    [reply, _] => ([..prefix, reply], OneValue)
    _ => {
      guard self.registry.privacy.has_std_pair else {
        raise MissingImport("std/pair")
      }
      let pair = self.records.template_for("pair/T", 2)
      let mut reply = captured[captured.length() - 2]
      let pairs = []
      for j = captured.length() - 3; j >= 0; j = j - 1 {
        reply = self.records.instantiate_nominal("pair/T", pair, [
          captured[j],
          reply,
        ])
        pairs.push(reply)
      }
      ([..prefix, reply], PackedValues(pairs))
    }
  }
}

///|
fn SwitchReply::pack(self : SwitchReply, call : CheckedExpr) -> CheckedExpr {
  if call.ty is Never(_) {
    return call
  }
  match self {
    NoValues => call.with_unit_result()
    OneValue => call
    PackedValues(pairs) => {
      let ops = [call]
      for ty in pairs {
        guard ty is Record(heap, _) else { abort("expected pair record") }
        ops.push({ ty, op: Plain("struct.new $r\{heap}"), operands: [], })
      }
      { ty: call.ty, op: PackSwitchResults, operands: ops, }
    }
  }
}

///|
// A switch leaves its replies on the stack in declaration order. The
// constructors in pack run from the innermost pair outward. Remove only
// those opened by the binding, preserving any suffix bound as a pair.
fn Scope::bind_switch_results(
  self : Scope,
  pattern : Form,
  value : CheckedExpr,
  ops : Array[CheckedExpr],
) -> Bool raise CompileError {
  guard value.op is ResultBlock &&
    value.operands is [save, packed] &&
    packed.op is PackSwitchResults &&
    pattern is List([Symbol("list"), _, _]) else {
    return false
  }
  let mut remaining = packed.operands.length()
  let mut binder = pattern
  let mut ty = packed.ty
  let fields = []
  while remaining > 1 {
    let (left, right) = match binder {
      List([Symbol("list"), left, right]) => (left, right)
      // Drop every unused reply without building the suffix.
      Symbol("_") => (binder, binder)
      _ => break
    }
    guard self.records.pair_parts(self.registry.privacy, ty)
      is Some((_, first, second)) else {
      return false
    }
    fields.push((left, first))
    binder = right
    ty = second
    remaining -= 1
  }
  fields.push((binder, ty))
  let slots = []
  ops.push(save)
  ops.push({
    ty: UnitType,
    op: BindSwitchResults(slots),
    operands: packed.operands[:remaining].to_owned(),
  })
  for (field, ty) in fields {
    if field is Symbol("_") {
      slots.push(None)
      continue
    }
    let slot = self.allocate_slot(ty)
    slots.push(Some(slot))
    if field is Symbol(name) {
      self.registry.observe_type(field, ty)
      self.locals[name] = RuntimeLocal(slot, ty)
    } else {
      self.bind_pattern_value(
        field,
        { ty, op: LocalGet(slot), operands: [], },
        ops,
      )
    }
  }
  true
}
