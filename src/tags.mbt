///|
priv struct WasmTag {
  index : Int32
  annotations : Array[Form]
  payload : Array[ValueType]
  reply_annotations : Array[Form]
  replies : Array[ValueType]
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
  for kind in ["import/tag", "tag"] {
    for position, form in forms {
      guard form is List([Symbol(head), .. args]) && head == kind else {
        continue
      }
      let (name, signature, out) = match (kind, args) {
        ("import/tag", [Symbol(name), Text(owner), Text(field), .. signature]) if signature.length() ==
          1 ||
          signature.length() == 2 => {
          let out = StringBuilder()
          write_import_prefix(out, owner, field)
          (name, signature, out)
        }
        ("import/tag", _) => raise InvalidImport
        (_, [Symbol(name), .. signature]) => (name, signature, wat)
        _ => raise InvalidTag
      }
      let (types, reply_annotations) = match signature {
        [List([Symbol("list"), .. types])] => (types, [])
        [List([Symbol("list"), .. types]), List([Symbol("list"), .. replies])] => {
          guard replies.length() >= 2 else { raise InvalidTag }
          (types, replies.to_owned())
        }
        [List([Symbol("list"), .. types]), reply] => (types, [reply])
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
      let replies = reply_annotations.map(annotation => {
        guard records.abi_value(annotation) is Some(ty) else {
          raise InvalidTag
        }
        out.write_string(" (result " + ty.wat() + ")")
        ty
      })
      out.write_char(')')
      if kind == "import/tag" {
        out.write_char(')')
        import_fields[position] = out.to_string()
      }
      names[name] = {
        index: names.length(),
        annotations: types.to_owned(),
        payload,
        reply_annotations,
        replies,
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
      replies: tag.reply_annotations.map(annotation => {
        self.records.parse_type(annotation)
      }),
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
  if !tag.replies.is_empty() {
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
    let (ty, reply) = self.continuation_reply(tag.replies[:])
    return reply.pack(strict_operation(ty, op, operands))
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
      check_binding_name(self.registry.documents, seen, id, binder)
      self.registry.observe_type(binder, ty)
      self.locals[id] = RuntimeLocal(slot, ty, binder)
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
          scope.locals[id] = RuntimeLocal(slot, ExceptionRef, binder)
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
  exits : Bool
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
    self.records.native_index([..tag.replies, result]),
  )
  let types = [..tag.payload, after_suspend]
  let scope = { ..self, locals: self.locals.copy(), }
  let slots = scope.bind_tag_parameters(
    name,
    bindings,
    types,
    InvalidResumeHandler,
  )
  let result = if result is ResultVector(types) {
    self.continuation_reply(types[:]).0
  } else {
    result
  }
  let handler = scope.check_flow(body, hint=Some(result))
  {
    tag: tag.index,
    types,
    slots,
    exits: handler.ty is Never(_),
    body: handler.as_result(result),
  }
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
  guard self.payload.is_empty() else { raise InvalidSwitchTag }
  match self.replies[:] {
    [result] => result
    _ => ResultVector(self.replies)
  }
}

///|
priv enum ContinuationReply {
  NoValues
  OneValue
  PackedValues(Array[ValueType])
}

///|
fn Scope::switch_signature(
  self : Scope,
  signature : Array[ValueType],
  tag : WasmTag,
) -> (Array[ValueType], ContinuationReply) raise CompileError {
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
  let (ty, reply) = self.continuation_reply(captured[:captured.length() - 1])
  ([..prefix, ty], reply)
}

///|
fn Scope::continuation_reply(
  self : Scope,
  values : ArrayView[ValueType],
) -> (ValueType, ContinuationReply) raise CompileError {
  self.records.native_reply(self.registry.privacy, values)
}

///|
fn TypeEnv::native_reply(
  self : TypeEnv,
  privacy : PrivateFunctions,
  values : ArrayView[ValueType],
) -> (ValueType, ContinuationReply) raise CompileError {
  match values {
    [] => (UnitType, NoValues)
    [ty] => (ty, OneValue)
    _ => {
      guard privacy.has_std_pair else { raise MissingImport("std/pair") }
      let pair = self.template_for("pair/T", 2)
      let mut ty = values[values.length() - 1]
      let pairs = []
      for j = values.length() - 2; j >= 0; j = j - 1 {
        ty = self.instantiate_nominal("pair/T", pair, [values[j], ty])
        pairs.push(ty)
      }
      (ty, PackedValues(pairs))
    }
  }
}

///|
fn ContinuationReply::pack(
  self : ContinuationReply,
  call : CheckedExpr,
) -> CheckedExpr {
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
      { ty: pairs.last().unwrap(), op: PackContinuationResults, operands: ops, }
    }
  }
}

///|
// Join on native results when every handler exits, resumes, or builds a fresh pair.
// Keep existing pairs intact if any handler returns one.
fn Scope::native_handlers(
  self : Scope,
  handlers : Array[ResumeHandler],
  types : Array[ValueType],
) -> Array[ResumeHandler]? {
  let arms = []
  for handler in handlers {
    if handler.exits {
      // A block around an unconditional exit still declares its stack type.
      let body = if handler.body.op is ResultBlock {
        { ..handler.body, ty: ResultVector(types), }
      } else {
        handler.body
      }
      arms.push({ ..handler, body, })
      continue
    }
    let ops = []
    let mut value = handler.body
    while value.op is ResultBlock && value.operands is [.. prefix, last] {
      for op in prefix {
        ops.push(op)
      }
      value = last
    }
    if value.op is PackContinuationResults &&
      value.operands.length() == types.length() {
      ops.push(value.operands[0])
    } else {
      for i = 1; i < types.length(); i = i + 1 {
        guard self.registry.fresh_pair_fields(self.records, value)
          is Some((left, right)) else {
          return None
        }
        ops.push(left)
        value = right
      }
      ops.push(value)
    }
    arms.push({
      ..handler,
      body: { ty: ResultVector(types), op: ResultBlock, operands: ops, },
    })
  }
  Some(arms)
}
