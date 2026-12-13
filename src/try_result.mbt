///|
fn Scope::propagation_error(
  self : Scope,
  head : Form,
  error : CompileError,
) -> CompileError {
  let (expected, actual, operand) = match error {
    ExpectedOption(ty) => ("option/T", ty, true)
    ExpectedOptionReturn(ty) => ("option/T", ty, false)
    ExpectedResult(ty) => ("result/T", ty, true)
    ExpectedResultReturn(ty) => ("result/T", ty, false)
    _ => return error
  }
  let target : SourceTarget = if operand { Argument(0, false) } else { Token }
  guard self.registry.token_location(head, target~)
    is Some((doc, line, column, name)) else {
    return error
  }
  let actual = self.registry.privacy.local_type_name(doc, actual)
  let expected = self.registry.privacy.local_type_name(doc, expected)
  if operand {
    ArgumentTypeAt(doc, line, column, name, 1, expected, actual)
  } else {
    PropagationReturnAt(doc, line, column, name, expected, actual)
  }
}

///|
fn Scope::result_parts(
  self : Scope,
  ty : ValueType,
) -> (Int32, ValueType, ValueType)? {
  if self.registry.privacy.has_std_result &&
    ty is EnumType(id, _) &&
    self.records.enums[id].application is Some(("result/T", [ok, err])) {
    Some((id, ok, err))
  } else {
    None
  }
}

///|
fn Scope::check_try_result(
  self : Scope,
  head : Form,
  arg : Form,
  success : ValueType?,
) -> CheckedExpr raise CompileError {
  guard self.returns.ty is Some(target) &&
    self.result_parts(target) is Some((_, _, err)) else {
    return self.try_result(head, self.check(arg))
  }
  if success is Some(ok) {
    let result = self.records.instantiate_nominal(
      "result/T",
      self.records.template_for("result/T", 2),
      [ok, err],
    )
    return self.try_result(head, self.check(arg, hint=Some(result)))
  }
  self.try_result(head, self.check(arg, propagated_result=Some(target)))
}

///|
priv enum InferredArm {
  Ready(CheckedExpr)
  Branch(() -> CheckedExpr raise CompileError)
  PendingError(PendingConstructor)
  PendingCallResult(PendingCall)
}

///|
priv struct RaisedPayload {
  scope : Scope
  form : Form
  mut value : CheckedExpr?
}

///|
priv struct ArmContext {
  mut pending_array : Bool
  mut array_hint : ValueType?
  mut siblings : SiblingCallbacks?
  native : NativeHints?
  callback : (Array[ValueType?], CallbackResultHint?)?
  raises : Array[RaisedPayload]?
  slot : Form?
  record : RecordHint?
  propagated : ValueType?
  nominal_arguments : Map[String, Map[String, ValueType]]
  mut pending_fields : Array[() -> Bool raise CompileError]
  mut hint : ValueType?
}

///|
fn ArmContext::new(
  hint : ValueType?,
  propagated : ValueType?,
  record~ : RecordHint? = None,
  slot~ : Form? = None,
  raises~ : Array[RaisedPayload]? = None,
  native~ : NativeHints? = None,
  callback~ : (Array[ValueType?], CallbackResultHint?)? = None,
) -> ArmContext {
  let nominal_arguments = Map([])
  if record is Some(r) {
    nominal_arguments[r.owner] = r.bindings.copy()
  }
  {
    hint,
    propagated,
    native,
    callback,
    record,
    slot,
    raises,
    nominal_arguments,
    pending_array: false,
    array_hint: None,
    siblings: None,
    pending_fields: [],
  }
}

///|
fn ArmContext::lower(
  self : ArmContext,
  build : () -> CheckedExpr raise CompileError,
) -> InferredArm raise CompileError {
  if self.hint is None {
    Branch(build)
  } else {
    Ready(build())
  }
}

///|
fn ArmContext::observe_array(self : ArmContext, ty : ValueType?) -> Unit {
  if self.array_hint is None && ty is Some(ArrayType(_, _)) {
    self.array_hint = ty
  }
}

///|
fn ArmContext::check_arm(
  self : ArmContext,
  scope : Scope,
  body : Form,
) -> InferredArm raise CompileError {
  if self.hint is None && self.propagated is None {
    if body is Symbol(name) &&
      scope.generic_callback(name) is Some(template) &&
      scope.records
      .callback_bindings(template, name, self.callback.map(c => c.0))
      .length() <
      template.type_params.length() {
      return self.generic_sibling(scope, body, name)
    }
    let arm = self.check_arm_value(scope, body)
    if arm is Ready({ ty: ClosureType(index, _), .. }) {
      self.observe_callback(scope, index)
    }
    if arm is Ready(value) {
      self.observe_array(Some(value.ty))
    }
    return arm
  }
  self.check_arm_value(scope, body)
}

///|
fn ArmContext::check_arm_value(
  self : ArmContext,
  scope : Scope,
  body : Form,
) -> InferredArm raise CompileError {
  if self.propagated is None && self.hint is Some(_) {
    return Ready(scope.check_flow(body, hint=self.hint))
  }
  let mut missing = None
  if scope.partial_returns is Some(returns) &&
    self.slot is Some(slot) &&
    returns.context.slot is Some(result) &&
    physical_equal(slot, result) &&
    (
      body.accepts_native_hint() ||
      body is List([Symbol("array/literal" | "variant/fn"), ..])
    ) {
    if scope.empty_literal_hole(body, slot) is Some(hole) {
      missing = Some(hole)
    } else {
      return Ready(scope.run_check(scope.partial_operand_step(body, slot)))
    }
  }
  if self.hint is None &&
    self.propagated is None &&
    body is List([Symbol("array/literal"), element]) &&
    element.first_type_hole() is Some(_) {
    self.pending_array = true
    // Retain the lexical scope of this arm and the written hole for queries.
    return Branch(() => {
      let hint = match self.hint {
        Some(_) => self.hint
        None => self.array_hint
      }
      if hint is None && missing is Some(hole) {
        raise scope.missing_result_slot(hole)
      }
      scope.check_flow(body, hint~)
    })
  }
  if self.callback is Some((signature, _)) && body is Symbol(name) {
    return Ready(scope.lookup(body, name, Some(signature)))
  }
  if self.hint is None &&
    self.propagated is None &&
    body is List([Symbol("lambda"), ..]) {
    return self.sibling_lambda(scope, body)
  }
  if self.hint is None &&
    self.propagated is None &&
    body.variant_call() is Some({ annotation: Symbol("_"), .. } as call) {
    // A later sibling may supply the owner without fixing every slot.
    // Check all such payloads before finishing any incomplete constructor.
    let mut inferred : InferredArm? = None
    fn supply_owner() -> Bool raise CompileError {
      if self.nominal_arguments.length() == 1 {
        for owner, _ in self.nominal_arguments {
          if scope.records.templates.get(owner) is Some(template) &&
            !template.is_record {
            let step = scope.make_variant(
              { ..call, annotation: Symbol(owner), },
              hint=None,
            )
            inferred = Some(scope.check_nominal_candidate(step, self))
          }
        }
      }
      true
    }
    if self.nominal_arguments.is_empty() {
      self.pending_fields.push(supply_owner)
    } else {
      ignore(supply_owner())
      if inferred is Some(arm) {
        return arm
      }
    }
    return Branch(() => {
      match inferred {
        Some(arm) => self.resolve(scope, arm)
        None => scope.check_flow(body, hint=self.branch_result_hint(scope))
      }
    })
  }
  if self.hint is None &&
    self.propagated is None &&
    body
    is List([Symbol("new") as head, List([Keyword("fields"), ..]) as fields]) {
    if self.record is Some(record) {
      return scope.check_nominal_candidate(
        scope.inferred_record(head, record, [fields][:]),
        self,
      )
    }
    return Branch(() => {
      scope.check_flow(body, hint=self.branch_result_hint(scope))
    })
  }
  let step = scope.check_expression(
    body,
    hint=self.hint,
    propagated_result=self.propagated,
    shared=Some(self),
  )
  if step is Branch(_, arm) {
    return arm
  }
  if self.propagated is None {
    return scope.check_nominal_candidate(step, self)
  }
  if step
    is Construct(
      { types: Infer("result/T", _, _, _), target: EnumCaseTarget(1, _, _), .. } as ctor,
    ) {
    let payload = scope.run_check(scope.constructor_operand(ctor, 0))
    scope.accept_field(ctor, payload)
    return PendingError(ctor)
  }
  let arm = scope.check_call_arm(step, self.hint)
  guard arm is Ready(value) else { return arm }
  if self.hint is None && scope.result_parts(value.ty) is Some(_) {
    self.hint = Some(value.ty)
  }
  Ready(value)
}

///|
fn Scope::check_call_arm(
  self : Scope,
  step : CheckStep,
  hint : ValueType?,
) -> InferredArm raise CompileError {
  guard step is Call(call) &&
    hint is None &&
    call.bindings.length() < call.template.type_params.length() else {
    return Ready(self.run_check(step))
  }
  self.check_steps(step)
}

///|
fn ArmContext::branch_result_hint(
  self : ArmContext,
  scope : Scope,
) -> ValueType? raise CompileError {
  if self.hint is Some(_) || self.propagated is Some(_) {
    return self.hint
  }
  // Distinct nominal owners cannot supply a single branch result.
  if self.nominal_arguments.length() == 1 {
    for owner, bindings in self.nominal_arguments {
      if scope.records.indices.get(owner) is Some(heap) {
        return Some(Record(heap, owner))
      }
      if scope.records.enum_indices.get(owner) is Some(heap) {
        return Some(EnumType(heap, owner))
      }
      let template = scope.records.templates[owner]
      let args = []
      for param in template.params {
        guard bindings.get(param) is Some(ty) else { return None }
        args.push(ty)
      }
      return Some(scope.records.instantiate_nominal(owner, template, args))
    }
  }
  None
}

///|
fn Scope::check_sequence_tail(
  self : Scope,
  body : Form,
  hint~ : ValueType?,
  propagated_result~ : ValueType?,
  shared~ : ArmContext?,
  operands : Array[CheckedExpr],
  exit_at : Int32?,
) -> CheckStep raise CompileError {
  guard shared is Some(context) else {
    return Done(
      sequence_result(
        operands,
        exit_at,
        self.check_flow(body, hint~, propagated_result~),
      ),
    )
  }
  // A tail after an unconditional exit is still checked, but its type
  // cannot determine the result of a reachable sibling.
  let tail = if exit_at is Some(_) {
    ArmContext::new(
      None,
      context.propagated,
      record=context.record,
      callback=context.callback,
      native=context.native,
    )
  } else {
    context
  }
  let arm = tail.check_arm(self, body)
  if exit_at is Some(_) && tail.pending_array && tail.array_hint is None {
    context.pending_array = true
  }
  let wrapped = match arm {
    Ready(value) => Ready(sequence_result(operands, exit_at, value))
    _ =>
      context.lower(() => {
        if tail.hint is None {
          tail.hint = context.branch_result_hint(self)
        }
        sequence_result(
          operands,
          exit_at,
          tail.resolve(self, arm, expected=context.array_hint),
        )
      })
  }
  Branch(context, wrapped)
}

///|
fn ArmContext::resolve_fields(self : ArmContext) -> Unit raise CompileError {
  // Resolve deferred field types before constructing a sibling that needs them.
  while !self.pending_fields.is_empty() {
    let pending = self.pending_fields
    self.pending_fields = []
    for check in pending {
      if !check() {
        self.pending_fields.push(check)
      }
    }
    if self.pending_fields.length() == pending.length() {
      break
    }
  }
}

///|
fn ArmContext::resolve(
  self : ArmContext,
  scope : Scope,
  arm : InferredArm,
  expected~ : ValueType? = None,
) -> CheckedExpr raise CompileError {
  if self.pending_array && self.array_hint is None {
    self.array_hint = expected
  }
  self.resolve_fields()
  if self.siblings is Some(group) {
    group.results.resolve_fields()
  }
  match arm {
    Ready(value) => value
    Branch(build) => build()
    PendingCallResult(call) =>
      scope.finish_expected_call(call, self.branch_result_hint(scope))
    PendingError(ctor) => {
      if self.hint is Some(ty) &&
        scope.result_parts(ty) is Some((_, ok, _)) &&
        ctor.types is Infer(_, template, _, bindings) {
        if bindings.get(template.params[0]) is Some(known) {
          require_type(ok, known)
        } else {
          bindings[template.params[0]] = ok
        }
      }
      scope.finish_constructor(ctor)
    }
  }
}

///|
fn variant_payload(
  saved : CheckedExpr,
  id : Int32,
  tag : Int32,
  ty : ValueType,
) -> CheckedExpr {
  let heap = "$e\{id}c\{tag}"
  let cast : CheckedExpr = {
    ty: saved.ty,
    op: Plain("ref.cast (ref \{heap})"),
    operands: [saved],
  }
  { ty, op: Plain("struct.get \{heap} 1"), operands: [cast], }
}

///|
fn Scope::try_result(
  self : Scope,
  head : Form,
  value : CheckedExpr,
) -> CheckedExpr raise CompileError {
  guard self.result_parts(value.ty) is Some((src, ok, err)) else {
    raise self.propagation_error(head, ExpectedResult(value.ty.name()))
  }
  if self.returns.ty is None && self.returns.propagated_error is None {
    self.returns.propagated_error = Some(err)
  }
  self.with_return_target(ok, ResultBlock, target => {
    guard self.result_parts(target) is Some((dst, _, expected)) else {
      raise self.propagation_error(head, ExpectedResultReturn(target.name()))
    }
    if err != expected {
      guard self.registry.token_location(head, target=Argument(0, false))
        is Some((doc, line, column, _)) else {
        raise TypeMismatch(expected.name(), err.name())
      }
      let privacy = self.registry.privacy
      raise PropagationErrorTypeAt(
        doc,
        line,
        column,
        privacy.local_type_name(doc, expected.name()),
        privacy.local_type_name(doc, err.name()),
        lambda=self.capture is Some(_),
      )
    }
    self.propagate_variant(value, target, src, dst, ok, Some(err))
  })
}

///|
fn Scope::option_parts(self : Scope, ty : ValueType) -> (Int32, ValueType)? {
  if self.registry.privacy.has_std_option &&
    ty is EnumType(id, _) &&
    self.records.enums[id].application is Some(("option/T", [item])) {
    Some((id, item))
  } else {
    None
  }
}

///|
fn Scope::check_try_option(
  self : Scope,
  head : Form,
  arg : Form,
  hint : ValueType?,
  fallback? : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let operand_hint = if self.registry.privacy.has_std_option &&
    hint is Some(item) {
    Some(
      self.records.instantiate_nominal(
        "option/T",
        self.records.template_for("option/T", 1),
        [item],
      ),
    )
  } else {
    None
  }
  let value = self.check(arg, hint=operand_hint)
  guard self.option_parts(value.ty) is Some((src, item)) else {
    raise self.propagation_error(head, ExpectedOption(value.ty.name()))
  }
  if fallback is Some(args) {
    // A binding initializer has no arm context of its own. Its fallback
    // still participates in the enclosing callable's error inference.
    let exit = self.check_raise(
      head,
      args,
      self.partial_returns.map(p => p.context),
      fallback=true,
    )
    let slot = self.allocate_slot(value.ty)
    return {
      ty: item,
      op: ResultBlock,
      operands: self.propagation_body(value, src, slot, item, 0, exit),
    }
  }
  self.with_return_target(item, ResultBlock, target => {
    guard self.option_parts(target) is Some((dst, _)) else {
      raise self.propagation_error(head, ExpectedOptionReturn(target.name()))
    }
    self.propagate_variant(value, target, src, dst, item, None)
  })
}

///|
fn Scope::known_variant(
  self : Scope,
  value : CheckedExpr,
  src : Int32,
  tag : Int32,
) -> Bool {
  self.registry.command_targets is Some(_) &&
  value.op is VariantNew(id, actual) &&
  id == src &&
  actual == tag
}

///|
/// Result places Err at tag 1 with a payload. Option places None at tag 0.
/// Return the original failure when the enclosing specialization matches.
fn Scope::propagate_variant(
  self : Scope,
  value : CheckedExpr,
  target : ValueType,
  src : Int32,
  dst : Int32,
  success : ValueType,
  error_payload : ValueType?,
  mapped? : (Int32, CheckedExpr),
) -> Array[CheckedExpr] {
  let failure_tag = if error_payload is Some(_) { 1 } else { 0 }
  let slot = match mapped {
    Some((slot, _)) => slot
    None => self.allocate_slot(value.ty)
  }
  let saved : CheckedExpr = { ty: value.ty, op: LocalGet(slot), operands: [], }
  let known = self.known_variant(value, src, failure_tag)
  let propagated : CheckedExpr = if known && mapped is None {
    // Reuse the original operands even when the success types differ.
    { ..value, ty: target, op: VariantNew(dst, failure_tag), }
  } else if src == dst && mapped is None {
    saved
  } else {
    let operands : Array[CheckedExpr] = [
      { ty: I32, op: Plain("i32.const \{failure_tag}"), operands: [], },
    ]
    if mapped is Some((_, payload)) {
      operands.push(payload)
    } else if error_payload is Some(err) {
      operands.push(variant_payload(saved, src, failure_tag, err))
    }
    { ty: target, op: VariantNew(dst, failure_tag), operands, }
  }
  let exit : CheckedExpr = {
    ty: UnitType,
    op: self.exit_instruction(if known { ReturnValue } else { Plain("return") }),
    operands: [propagated],
  }
  if known && mapped is Some(_) {
    // The mapper reads a payload slot. Evaluate it before the callback,
    // including when the callback ignores its argument.
    self.registry.has_known_failure = true
    return [
      { ty: UnitType, op: LocalSet(slot), operands: [value.operands[1]], },
      exit,
    ]
  }
  self.propagation_body(value, src, slot, success, failure_tag, exit)
}

///|
/// Save the scrutinee once. Only the failing arm may evaluate the exit
/// expression, including a user-supplied fallback or mapper.
fn Scope::propagation_body(
  self : Scope,
  value : CheckedExpr,
  src : Int32,
  slot : Int32,
  success : ValueType,
  failure_tag : Int32,
  exit : CheckedExpr,
) -> Array[CheckedExpr] {
  // Both paths have been checked. A fresh success constructor cannot be
  // observed here, and its only payload must still run exactly once.
  if self.known_variant(value, src, failure_tag) {
    self.registry.has_known_failure = true
    return [exit]
  }
  if self.known_variant(value, src, 1 - failure_tag) &&
    value.operands is [_, payload] {
    return [payload]
  }
  let saved : CheckedExpr = { ty: value.ty, op: LocalGet(slot), operands: [], }
  let tag : CheckedExpr = {
    ty: I32,
    op: Plain("struct.get $e\{src} 0"),
    operands: [saved],
  }
  let failed : CheckedExpr = if failure_tag == 1 {
    tag
  } else {
    { ty: I32, op: Plain("i32.eqz"), operands: [tag], }
  }
  [
    { ty: UnitType, op: LocalSet(slot), operands: [value], },
    {
      ty: UnitType,
      op: Plain("if"),
      operands: [failed, { ty: UnitType, op: ThenArm, operands: [exit], }],
    },
    variant_payload(saved, src, 1 - failure_tag, success),
  ]
}

///|
fn sequence_result(
  operands : Array[CheckedExpr],
  exit_at : Int32?,
  result : CheckedExpr,
) -> CheckedExpr {
  if exit_at is Some(count) {
    let ty = match result.ty {
      Never(_) => result.ty
      other => Never(other)
    }
    let prefix = operands[:count].to_owned()
    prefix.push({ ty, op: Plain("unreachable"), operands: [], })
    return { ty, op: ResultBlock, operands: prefix, }
  }
  operands.push(result)
  { ty: result.ty, op: ResultBlock, operands, }
}

///|
/// The expression type is already known (Never for raise, the payload
/// type for propagation). Fill in the operands at the original use site
/// once the callable has a result type, before laying out any captures.
fn Scope::with_return_target(
  self : Scope,
  ty : ValueType,
  op : Instruction,
  build : (ValueType) -> Array[CheckedExpr] raise CompileError,
) -> CheckedExpr raise CompileError {
  if self.returns.ty is Some(target) {
    return { ty, op, operands: build(target), }
  }
  let operands = []
  let pending = match self.returns.pending {
    Some(work) => work
    None => {
      let work = []
      self.returns.pending = Some(work)
      work
    }
  }
  pending.push(target => operands.append(build(target)))
  { ty, op, operands, }
}

///|
/// Collect error constructors separately from the successful return arms.
/// Keep each checked operand at its original exit, even when a later arm
/// supplies an earlier constructor's missing type argument.
fn Scope::infer_return_error(
  self : Scope,
  context : ArmContext,
  raises : Array[RaisedPayload],
) -> Unit raise CompileError {
  guard self.registry.privacy.has_std_result &&
    context.nominal_arguments.get("result/T") is Some(bindings) else {
    return
  }
  let param = self.records.template_for("result/T", 2).params[1]
  if bindings.contains(param) {
    return
  }
  if self.returns.propagated_error is Some(err) {
    bindings[param] = err
    return
  }
  if raises.is_empty() {
    return
  }
  let errors = ArmContext::new(None, None)
  let pending : Array[(RaisedPayload, InferredArm)] = []
  for payload in raises {
    if payload.scope.operand_needs_context(
        payload.form,
        Symbol(param),
        [param],
        bindings,
      ) {
      continue
    }
    let arm = errors.check_arm(payload.scope, payload.form)
    pending.push((payload, arm))
    if arm is Ready(value) && !(value.ty is Never(_)) {
      bindings[param] = value.ty
      break
    }
  }
  // An omitted owner can still supply the item for a named empty variant.
  if !bindings.contains(param) && errors.nominal_arguments.length() == 1 {
    for payload in raises {
      if payload.form.needs_enum_owner() {
        pending.push((payload, errors.check_arm(payload.scope, payload.form)))
      }
    }
  }
  for entry in pending {
    let (payload, arm) = entry
    let value = errors.resolve(payload.scope, arm)
    payload.value = Some(value)
    if !bindings.contains(param) && !(value.ty is Never(_)) {
      bindings[param] = value.ty
    }
  }
}

///|
fn Scope::check_raise(
  self : Scope,
  head : Form,
  args : ArrayView[Form],
  shared : ArmContext?,
  fallback~ : Bool = false,
) -> CheckedExpr raise CompileError {
  // A leave must register its target before a named block closes.
  let checked = if self.returns.ty is None && self.active_block is Some(_) {
    let value = self.check_flow(args[0])
    if fallback &&
      self.returns.propagated_error is None &&
      !(value.ty is Never(_)) {
      self.returns.propagated_error = Some(value.ty)
    }
    Some(value)
  } else {
    None
  }
  // A let chain extends its local map in place after each initializer.
  let scope = if self.returns.ty is None && checked is None {
    { ..self, locals: self.locals.copy(), }
  } else {
    self
  }
  let payload : RaisedPayload = { scope, form: args[0], value: checked, }
  if shared is Some({ raises: Some(raises), .. }) &&
    self.returns.ty is None &&
    checked is None {
    raises.push(payload)
  }
  self.with_return_target(Never(UnitType), self.exit_instruction(ReturnValue), target => {
    guard scope.result_parts(target) is Some((id, _, err)) else {
      raise scope.propagation_error(head, ExpectedResultReturn(target.name()))
    }
    if fallback && payload.value is None {
      payload.value = Some(scope.check_flow(payload.form, hint=Some(err)))
    }
    let result = if payload.value is Some(value) {
      if !(value.ty is Never(_)) && value.ty != err && !value.ty.widens_to(err) {
        raise scope.registry.argument_mismatch(
          head,
          0,
          err,
          value.ty,
          TypeMismatch(err.name(), value.ty.name()),
          position=if fallback { Some((2, Some("error"))) } else { None },
        )
      }
      construct_variant(target, id, 1, [value])
    } else {
      scope.run_check(scope.make_typed_variant(target, "Err", args, token=head))
    }
    // A payload can itself leave, return or trap. Its unreachable Wasm
    // fallthrough must still satisfy the outer return instruction.
    [result.as_result(target)]
  })
}

///|
/// Both arguments have already been checked in source order. Only the
/// callback body is lazy. A computed callback may itself call or trap.
fn Scope::lower_lazy_default(
  self : Scope,
  name : String,
  operands : Array[CheckedExpr],
  output : ValueType,
) -> CheckedExpr? {
  guard operands is [value, fallback] && !(fallback.ty is Never(_)) else {
    return None
  }
  let owner = self.registry.privacy.function_owners.get(name)
  let (src, success, item, error) = match (name, owner) {
    ("option/value-or-else" | "option/or-else", Some("std/option")) => {
      guard self.option_parts(value.ty) is Some((id, item)) else { return None }
      (id, 1, item, None)
    }
    ("result/value-or-else" | "result/or-else", Some("std/result")) => {
      guard self.result_parts(value.ty) is Some((id, item, err)) else {
        return None
      }
      (id, 0, item, Some(err))
    }
    _ => return None
  }
  // The library preserves Some by identity but constructs a fresh Ok,
  // even if recovery leaves the error type unchanged.
  fn on_success(input : CheckedExpr, known : Bool) -> CheckedExpr? {
    if name == "option/or-else" {
      return Some(input)
    }
    let payload = if known {
      guard input.operands is [_, payload] else { return None }
      payload
    } else {
      variant_payload(input, src, success, item)
    }
    if name == "result/or-else" {
      guard self.result_parts(output) is Some((id, _, _)) else { return None }
      Some(construct_variant(output, id, 0, [payload]))
    } else {
      Some(payload)
    }
  }
  if self.known_variant(value, src, success) {
    guard on_success(value, true) is Some(hit) else { return None }
    if fallback.discardable_leaf() {
      return Some(hit)
    }
    let slot = self.allocate_slot(output)
    return Some(
      sequence_result(
        [
          { ty: UnitType, op: LocalSet(slot), operands: [hit], },
          { ty: UnitType, op: Plain("drop"), operands: [fallback], },
        ],
        None,
        { ty: output, op: LocalGet(slot), operands: [], },
      ),
    )
  }
  guard fallback.op is ClosureNew(index) else { return None }
  if self.known_variant(value, src, 1 - success) {
    return self.invoke_default(
      fallback,
      index,
      output,
      value.operands[1:].to_owned(),
    )
  }
  // The input is dynamic. Save it once before testing the tag. A literal
  // closure only copies lexical values, so its captures can wait for a miss.
  let slot = self.allocate_slot(value.ty)
  let saved : CheckedExpr = { ty: value.ty, op: LocalGet(slot), operands: [], }
  let tag : CheckedExpr = {
    ty: I32,
    op: Plain("struct.get $e\{src} 0"),
    operands: [saved],
  }
  guard on_success(saved, false) is Some(hit) else { return None }
  let args = match error {
    None => []
    Some(ty) => [variant_payload(saved, src, 1, ty)]
  }
  guard self.invoke_default(fallback, index, output, args) is Some(miss) else {
    return None
  }
  let branch = if success == 1 {
    checked_if(tag, hit, miss)
  } else {
    checked_if(tag, miss, hit)
  }
  Some(
    sequence_result(
      [{ ty: UnitType, op: LocalSet(slot), operands: [value], }],
      None,
      branch,
    ),
  )
}

///|
fn Scope::invoke_default(
  self : Scope,
  fallback : CheckedExpr,
  index : Int32,
  item : ValueType,
  args : Array[CheckedExpr],
) -> CheckedExpr? {
  if self.known_target(fallback) is Some(target) {
    return Some(target.invoke(self.registry, item, args))
  }
  // A lifted lambda takes its captured values before the error. Evaluate
  // the error first, just as the unspecialized call would.
  let captures = fallback.operands[1:]
  guard !captures.is_empty() else { return None }
  if args.is_empty() {
    return Some(
      strict_operation(item, LambdaCall(index, None), captures.to_owned()),
    )
  }
  let order = [captures.length()]
  for i in 0..<captures.length() {
    order.push(i)
  }
  Some(
    self.ordered_operation(
      strict_operation(item, LambdaCall(index, None), [..args, ..captures]),
      order,
    ),
  )
}
