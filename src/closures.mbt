///|
#derive(Eq)
priv enum AdapterTarget {
  NamedFunction(Int32)
  ClosedLambda(Int32)
  EnumConstructor(ValueType, Int32, Int32)
}

///|
fn AdapterTarget::invoke(
  self : AdapterTarget,
  registry : FunctionRegistry,
  result : ValueType,
  args : Array[CheckedExpr],
  site~ : (Int32, Int32)? = None,
) -> CheckedExpr {
  match self {
    ClosedLambda(index) =>
      strict_operation(result, LambdaCall(index, site), args)
    NamedFunction(index) => registry.direct_call(index, args, site~)
    EnumConstructor(ty, index, tag) => construct_variant(ty, index, tag, args)
  }
}

///|
priv struct LambdaDef {
  target : AdapterTarget?
  source : (String, Form)?
  fields : Array[CheckedExpr]
  locals : Array[ValueType]
  mut code : (Int32, CheckedExpr)?
}

///|
priv struct CaptureContext {
  parent : Scope
  lambda_index : Int32?
  mut local_exit : Bool
  names : Map[String, CaptureSlot]
  fields : Array[CaptureSlot]
}

///|
/// The callback occupies field zero. Assign the remaining field numbers
/// only after branch checking, in lexical discovery order.
priv struct CaptureSlot {
  initializer : CheckedExpr
  target : AdapterTarget?
  mut used : Bool
  mut field : Int32
}

///|
fn TypeEnv::closure_type(self : TypeEnv, parts : Array[ValueType]) -> ValueType {
  let index = match self.signature_indices.get(parts) {
    Some(i) => i
    None => {
      let i = self.signatures.length()
      self.signature_indices[parts] = i
      self.signatures.push(parts)
      i
    }
  }
  ClosureType(index, closure_name(parts))
}

///|
fn closure_name(parts : Array[ValueType]) -> String {
  "(-> " + parts.map(t => t.name()).join(" ") + ")"
}

///|
fn TypeEnv::native_index(self : TypeEnv, parts : Array[ValueType]) -> Int32 {
  match self.native_indices.get(parts) {
    Some(i) => i
    None => {
      let i = self.native_signatures.length()
      self.native_signatures.push(parts)
      self.native_indices[parts] = i
      i
    }
  }
}

///|
fn TypeEnv::native_type(self : TypeEnv, parts : Array[ValueType]) -> ValueType {
  NativeRef(
    self.native_index(parts),
    "(FnRef " + parts.map(t => t.name()).join(" ") + ")",
  )
}

///|
fn TypeEnv::continuation_type(self : TypeEnv, index : Int32) -> ValueType {
  self.continuations.insert(index)
  Continuation(
    index,
    "(cont/T " +
    self.native_signatures[index].map(t => t.name()).join(" ") +
    ")",
  )
}

///|
fn TypeEnv::callback_bindings(
  self : TypeEnv,
  template : FunctionTemplate,
  name : String,
  signature : Array[ValueType?]?,
) -> Map[String, ValueType] raise CompileError {
  let bindings : Map[String, ValueType] = Map([])
  if !template.type_params.is_empty() && signature is Some(expected) {
    guard expected.length() == template.params.length() + 1 else {
      raise WrongArity(name, template.params.length())
    }
    for i, param in template.params {
      if expected[i] is Some(ty) {
        self.unify_argument(param.1, ty, template.type_params, bindings)
      }
    }
    if expected[expected.length() - 1] is Some(ty) {
      self.unify_argument(template.result, ty, template.type_params, bindings)
    }
  }
  self.infer_forwarded_parameters(template, bindings)
  self.infer_item_parameters(template, bindings)
  bindings
}

///|
fn Scope::lookup(
  self : Scope,
  form : Form,
  name : String,
  signature : Array[ValueType?]?,
) -> CheckedExpr raise CompileError {
  if self.lexical_value(name) is Some(value) {
    self.observe_reference(form, name)
    self.registry.observe_type(form, value.ty)
    return value
  }
  guard self.visible_call_name(name) is Some(resolved) else {
    raise MissingImport(name)
  }
  guard self.call_template(name, resolved) is Some(template) else {
    raise self.unbound_name(form)
  }
  self.observe_reference(form, name, function=template.keyword)
  let bindings = self.records.callback_bindings(template, name, signature)
  let types = self.function_type_arguments(template, bindings, form)
  // Symbolic template checks have their own heap and signature indices.
  if self.checking_template {
    let decl = template.instantiate(types, self.records)
    let parts = decl.params.map(param => param.1)
    parts.push(decl.result)
    let ty = self.records.closure_type(parts)
    self.registry.observe_type(form, ty)
    return { ty, op: Plain(""), operands: [], }
  }
  // A forwarder may have a different arity or argument order from its
  // target. Specialize the original declaration and cache the adapter on
  // this binding so distinct permutations cannot share a call body.
  if template.forwarding is Some(forwarding) &&
    template.lambda_binding is Some({ source: Forwarder(cache), .. } as binding) {
    let original = self.registry.templates[template.name]
    let index = self.registry.specialize(original, types, self.records)
    let adapter = match cache.get(index) {
      Some(value) => value
      None => {
        let decl = template.instantiate(types, self.records)
        let parts = decl.params.map(param => param.1)
        parts.push(decl.result)
        let args = adapter_inputs(parts)
        let body = self.forward_call(original, index, forwarding, args)
        let value = self.install_adapter(parts, None, body)
        cache[index] = value
        value
      }
    }
    self.registry.observe_type(form, adapter.ty)
    return self.local_lambda_value(binding, index, adapter)
  }
  let index = self.registry.specialize(template, types, self.records)
  let adapter = self.records.named_closures
    .get(index)
    .unwrap_or_else(() => {
      let decl = self.registry.functions[index]
      let parts = decl.params.map(param => param.1)
      parts.push(decl.result)
      let value = self.closure_adapter(parts, NamedFunction(index))
      self.records.named_closures[index] = value
      value
    })
  self.registry.observe_type(form, adapter.ty)
  match template.lambda_binding {
    None => adapter
    Some(binding) => self.local_lambda_value(binding, index, adapter)
  }
}

///|
/// A returned callback can be compared by reference. Allocate the adapter
/// in the defining frame even if its first use occurs in a branch or lambda.
fn Scope::local_lambda_value(
  self : Scope,
  binding : LocalLambdaBinding,
  index : Int32,
  adapter : CheckedExpr,
) -> CheckedExpr {
  let captures = []
  let owner = for scope = self {
    if physical_equal(scope.extra_locals, binding.frame) {
      break scope
    }
    let ctx = scope.capture.unwrap()
    if ctx.lambda_index is Some(id) {
      captures.push((ctx, id))
    }
    continue ctx.parent
  }
  let slot = binding.slots
    .get(index)
    .unwrap_or_else(() => {
      let slot = owner.allocate_slot(adapter.ty)
      owner.bind_callee(slot, adapter)
      binding.ops.push({
        ty: UnitType,
        op: LocalSet(slot),
        operands: [adapter],
      })
      binding.slots[index] = slot
      slot
    })
  let mut value : CheckedExpr = {
    ty: adapter.ty,
    op: LocalGet(slot),
    operands: [],
  }
  let mut depth = 0
  while captures.pop() is Some((ctx, id)) {
    // Frame distance and local slot identify the value even through aliases.
    let key = "[projection \{depth} \{slot}]"
    let field = ctx.names
      .get(key)
      .unwrap_or_else(() => ctx.add_capture(key, value))
    value = field.read_capture(id)
    depth += 1
  }
  value
}

///|
/// Wrap a statically known target with the hidden environment parameter
/// used by function values. The caller caches one adapter per target.
fn Scope::closure_adapter(
  self : Scope,
  parts : Array[ValueType],
  target : AdapterTarget,
) -> CheckedExpr {
  let ty = self.records.closure_type(parts)
  if self.checking_template {
    return { ty, op: Plain(""), operands: [], }
  }
  let body = target.invoke(
    self.registry,
    parts[parts.length() - 1],
    adapter_inputs(parts),
  )
  self.install_adapter(parts, Some(target), body)
}

///|
/// Slot zero holds the closure environment.
fn adapter_inputs(parts : Array[ValueType]) -> Array[CheckedExpr] {
  let args = []
  for i = 0; i + 1 < parts.length(); i = i + 1 {
    args.push({ ty: parts[i], op: LocalGet(i + 1), operands: [], })
  }
  args
}

///|
fn Scope::install_adapter(
  self : Scope,
  parts : Array[ValueType],
  target : AdapterTarget?,
  body : CheckedExpr,
) -> CheckedExpr {
  let ty = self.records.closure_type(parts)
  let adapter = self.records.lambdas.length()
  self.records.lambdas.push({
    source: None,
    target,
    fields: [],
    locals: [],
    code: Some((self.records.signature_indices[parts], body)),
  })
  {
    ty,
    op: ClosureNew(adapter),
    operands: [{ ty, op: LambdaReference(adapter), operands: [], }],
  }
}

///|
/// A lifted call can reuse lexical reads only in the frame that owns
/// those slots. A different frame must capture the function value.
priv enum KnownCallee {
  Portable(AdapterTarget)
  Lifted(Int32, ArrayView[CheckedExpr])
}

///|
fn Scope::bind_callee(self : Scope, slot : Int32, value : CheckedExpr) -> Unit {
  guard self.registry.command_targets is Some(_) &&
    value.ty is ClosureType(_, _) else {
    return
  }
  match value.op {
    LocalGet(source) =>
      if self.known_callees.get(source) is Some(target) {
        self.known_callees[slot] = target
      }
    ClosureNew(index) if value.operands.length() > 1 =>
      // Operand zero is the code reference. Use the actual initialization
      // operands because inlining can relocate them to this frame.
      self.known_callees[slot] = Lifted(index, value.operands[1:])
    _ =>
      if self.known_target(value) is Some(target) {
        self.known_callees[slot] = Portable(target)
      }
  }
}

///|
/// Determine a call target, never permission to skip evaluating the source.
/// A sequence contributes its last value. A runtime choice must agree on
/// one specialization across all paths, including both enum type and tag.
fn Scope::known_target(self : Scope, value : CheckedExpr) -> AdapterTarget? {
  guard self.registry.command_targets is Some(_) &&
    value.ty is ClosureType(_, _) else {
    return None
  }
  let mut common = None
  let pending = []
  for current = value {
    let item = current.command_branch()
    let target = match item.op {
      ResultBlock if item.operands.last() is Some(last) => continue last
      Conditional(_, ..) => {
        pending.push(item.operands[2].operands[0])
        continue item.operands[1].operands[0]
      }
      ClosureNew(index) => {
        let def = self.records.lambdas[index]
        if def.source is Some(_) && def.fields.is_empty() {
          Some(ClosedLambda(index))
        } else {
          def.target
        }
      }
      LocalGet(slot) =>
        match self.known_callees.get(slot) {
          Some(Portable(target)) => Some(target)
          _ => None
        }
      CaptureGet(_, slot) => slot.target
      _ => None
    }
    guard target is Some(found) else { return None }
    if common is Some(previous) && previous != found {
      return None
    }
    common = target
    guard pending.pop() is Some(next) else { return common }
    continue next
  }
}

///|
/// Look through lambda boundaries but stop at the nearest shadowing binder.
fn Scope::local_binding(self : Scope, name : String) -> LocalBinding? {
  for scope = self {
    match scope.locals.get(name) {
      Some(_) as binding => break binding
      None =>
        match scope.capture {
          Some(ctx) => continue ctx.parent
          None => break None
        }
    }
  }
}

///|
fn Scope::lexical_value(self : Scope, name : String) -> CheckedExpr? {
  match self.locals.get(name) {
    Some(RuntimeLocal(slot, ty, _)) =>
      return Some({ ty, op: LocalGet(slot), operands: [], })
    Some(LiteralLocal(slot, literal, _)) => {
      let ty : ValueType = match literal {
        Integer(_) => I32
        InternedText(_) => TextType
      }
      return Some({ ty, op: LiteralGet(slot, literal), operands: [], })
    }
    Some(GenericAlias(_, _)) => return None
    None => ()
  }
  guard self.capture is Some(ctx) else { return None }
  guard ctx.lambda_index is Some(index) else {
    // An immediate lambda has its own lexical scope in the caller's frame.
    return ctx.parent.lexical_value(name)
  }
  let slot = match ctx.names.get(name) {
    Some(slot) => slot
    None => {
      guard ctx.parent.lexical_value(name) is Some(initializer) else {
        return None
      }
      ctx.add_capture(name, initializer)
    }
  }
  Some(slot.read_capture(index))
}

///|
fn CaptureContext::add_capture(
  self : CaptureContext,
  name : String,
  initializer : CheckedExpr,
) -> CaptureSlot {
  let slot : CaptureSlot = {
    initializer,
    target: self.parent.known_target(initializer),
    used: false,
    field: 0,
  }
  self.names[name] = slot
  self.fields.push(slot)
  slot
}

///|
fn CaptureSlot::read_capture(slot : CaptureSlot, index : Int32) -> CheckedExpr {
  let ty = slot.initializer.ty
  {
    ty,
    op: CaptureGet(index, slot),
    operands: [
      {
        ty,
        op: Plain("ref.cast (ref $env\{index})"),
        operands: [{ ty, op: LocalGet(0), operands: [], }],
      },
    ],
  }
}

///|
/// User blocks start at depth one. Reserve block zero for the innermost
/// immediate lambda. Its arguments run outside this block.
fn Scope::exit_instruction(self : Scope, normal : Instruction) -> Instruction {
  if self.capture is Some(ctx) && ctx.lambda_index is None {
    ctx.local_exit = true
    InlineExit
  } else {
    normal
  }
}

///|
fn inline_lambda_body(
  code : CheckedExpr,
  operands : Array[CheckedExpr],
  first : Int32,
  local_exit : Bool,
) -> CheckedExpr {
  // All operands and the body were checked, even after a non-returning input.
  if operands.any(arg => arg.ty is Never(_)) {
    return strict_operation(code.ty, ResultBlock, operands)
  }
  let body = if local_exit {
    CheckedExpr::{ ty: code.ty, op: NamedBlock(0), operands: [code], }
  } else {
    code
  }
  if operands.is_empty() {
    return body
  }
  let stores : Array[CheckedExpr] = []
  for i, value in operands {
    stores.push({ ty: UnitType, op: LocalSet(first + i), operands: [value], })
  }
  sequence_result(stores, None, body)
}

///|
/// Inner lambdas finish first. Only their retained initializers appear in
/// the outer body's operands, so an unused capture also disappears from
/// every enclosing environment that merely forwarded it.
fn CaptureContext::finish(
  self : CaptureContext,
  code : CheckedExpr,
  def : LambdaDef,
  prune~ : Bool,
) -> Unit {
  if prune && !self.fields.is_empty() {
    let pending = [code]
    while pending.pop() is Some(expr) {
      let expr = expr.command_branch()
      match expr.op {
        CaptureGet(_, slot) => slot.used = true
        HandleSuspension(arms) =>
          for arm in arms {
            pending.push(arm.body)
          }
        _ => ()
      }
      pending.append(expr.operands)
    }
  }
  for slot in self.fields {
    if !prune || slot.used {
      def.fields.push(slot.initializer)
      slot.field = def.fields.length()
    }
  }
}

///|
priv struct SiblingCallbacks {
  results : ArmContext
  mut inputs : Array[ValueType]?
  mut annotations : Array[ValueType?]?
}

///|
fn Scope::sibling_callbacks(
  self : Scope,
  pattern : Form,
) -> SiblingCallbacks raise CompileError {
  let params = self.partial_params()
  let results = if self.records.expand_outer_aliases(pattern, params)
    is List([Symbol("->"), .. parts]) &&
    parts.last() is Some(output) {
    self.partial_context(self.records.expand_outer_aliases(output, params))
  } else {
    ArmContext::new(None, None)
  }
  { results, inputs: None, annotations: None, }
}

///|
fn Form::partial_lambda_input(self : Form) -> Form? {
  if !self.is_binding_pattern() &&
    self is List([_, slot]) &&
    slot.first_type_hole() is Some(_) {
    Some(slot)
  } else {
    None
  }
}

///|
fn Scope::missing_lambda_input(self : Scope, hole : Form) -> CompileError {
  if source_token_position(self.registry.documents, hole)
    is Some((file, line, column)) {
    CannotInferLambdaInputAt(file, line, column)
  } else {
    CannotInfer("lambda input")
  }
}

///|
/// A partially annotated lambda can supply a different position from
/// each sibling. The ordinary branch join still checks explicit types.
fn SiblingCallbacks::needs_inputs(
  self : SiblingCallbacks,
  scope : Scope,
  item : Form,
  pattern : Form,
  bindings : Map[String, ValueType],
) -> Bool raise CompileError {
  guard self.inputs is None &&
    item is List([_, List([Symbol("list"), .. args]), ..]) &&
    scope.operand_needs_context(item, pattern, ["_"], bindings) else {
    return false
  }
  let slots = match self.annotations {
    Some(slots) => slots
    None => {
      let slots = Array::make(args.length(), None)
      if scope.records.callback_hints(pattern, ["_"], scope.decl.bindings)
        is Some([.. inputs, _]) &&
        inputs.length() == args.length() {
        for i, input in inputs {
          slots[i] = input
        }
      }
      self.annotations = Some(slots)
      slots
    }
  }
  guard slots.length() == args.length() else { return true }
  for i, arg in args {
    if slots[i] is None &&
      !arg.is_binding_pattern() &&
      arg is List([_, annotation]) &&
      annotation.first_type_hole() is None {
      slots[i] = Some(
        scope.records.resolve_type(annotation, scope.decl.bindings),
      )
    }
  }
  if slots.all(slot => slot is Some(_)) {
    self.inputs = Some(slots.map(slot => slot.unwrap()))
  }
  self.inputs is None
}

///|
fn Scope::sibling_callback_arm(
  self : Scope,
  group : SiblingCallbacks,
  item : Form,
  pattern : Form,
  contract~ : (Array[ValueType?], CallbackResultHint?)? = None,
) -> InferredArm raise CompileError {
  guard item is List([token, .. forms]) else { raise UnknownExpression }
  let signature = match (contract, group.inputs) {
    (Some((parts, _)), Some(inputs)) if parts.length() == inputs.length() + 1 =>
      Some(
        parts.mapi((i, ty) => {
          if ty is None && i < inputs.length() {
            Some(inputs[i])
          } else {
            ty
          }
        }),
      )
    (Some((parts, _)), _) => Some(parts)
    (None, Some(inputs)) => Some([..inputs.map(ty => Some(ty)), None])
    (None, None) =>
      self.records.callback_hints(pattern, ["_"], self.decl.bindings)
  }
  let result_hint = contract.bind(c => c.1)
  let finish = self.begin_lambda(
    token,
    forms,
    signature,
    result_hint,
    contract=contract.map(c => c.0),
    share=true,
    siblings=Some(group),
  )
  if (!group.results.pending_array || group.results.array_hint is Some(_)) &&
    group.results.nominal_arguments.is_empty() &&
    group.results.pending_fields.is_empty() {
    Ready(finish())
  } else {
    Branch(finish)
  }
}

///|
fn ArmContext::callback_group(
  self : ArmContext,
  scope : Scope,
) -> SiblingCallbacks raise CompileError {
  if self.siblings is Some(group) {
    return group
  }
  // Copy the enclosing input slots. Each choice owns its inference state.
  let group = match self.callback {
    Some(([.. inputs, _], result_hint)) => {
      let known = if inputs.all(t => t is Some(_)) {
        Some(inputs.map(t => t.unwrap()))
      } else {
        None
      }
      SiblingCallbacks::{
        results: scope.records.callable_result_context(result_hint, []),
        inputs: known,
        annotations: Some(inputs.to_owned()),
      }
    }
    _ => scope.sibling_callbacks(Symbol("_"))
  }
  self.siblings = Some(group)
  group
}

///|
/// Only checked values supply a signature. Looking up a spelling in the
/// function registry here would bypass lexical bindings and captures.
fn ArmContext::observe_callback(
  self : ArmContext,
  scope : Scope,
  index : Int32,
) -> Unit raise CompileError {
  let group = self.callback_group(scope)
  let signature = scope.records.signatures[index]
  if group.inputs is None {
    group.inputs = Some(signature[:signature.length() - 1].to_owned())
  }
  if group.results.hint is None {
    let output = signature.last().unwrap()
    group.results.hint = Some(output)
    group.results.observe_array(Some(output))
    scope.observe_nominal_type(group.results, output)
  }
}

///|
/// Keep the source token and scope for specialization and diagnostics.
fn ArmContext::generic_sibling(
  self : ArmContext,
  scope : Scope,
  token : Form,
  name : String,
) -> InferredArm {
  Branch(() => {
    let signature = match self.siblings {
      Some({ inputs: Some(inputs), results, .. }) =>
        Some([..inputs.map(ty => Some(ty)), results.branch_result_hint(scope)])
      _ => self.callback.map(c => c.0)
    }
    scope.lookup(token, name, signature)
  })
}

///|
/// Keep each arm's scope until an annotated sibling supplies the inputs.
/// Check pending bodies before resolving any shared result constructors.
fn ArmContext::sibling_lambda(
  self : ArmContext,
  scope : Scope,
  body : Form,
) -> InferredArm raise CompileError {
  let pattern = Symbol("_")
  let group = self.callback_group(scope)
  if !group.needs_inputs(scope, body, pattern, Map([])) {
    return scope.sibling_callback_arm(
      group,
      body,
      pattern,
      contract=self.callback,
    )
  }
  let mut prepared = None
  self.pending_fields.push(() => {
    guard group.inputs is Some(_) else { return false }
    prepared = Some(
      scope.sibling_callback_arm(group, body, pattern, contract=self.callback),
    )
    true
  })
  Branch(() => {
    match prepared {
      Some(arm) => group.results.resolve(scope, arm)
      None => scope.check_flow(body)
    }
  })
}

///|
fn Scope::check_lambda(
  self : Scope,
  head : Form,
  forms : ArrayView[Form],
  signature : Array[ValueType?]?,
  result_hint~ : CallbackResultHint? = None,
) -> CheckedExpr raise CompileError {
  let finish = self.begin_lambda(
    head,
    forms,
    signature,
    result_hint,
    contract=signature,
  )
  finish()
}

///|
fn Scope::begin_lambda(
  self : Scope,
  head : Form,
  forms : ArrayView[Form],
  signature : Array[ValueType?]?,
  result_hint : CallbackResultHint?,
  // Sibling inputs help inference but cannot override branch error ordering.
  contract~ : Array[ValueType?]?,
  resolved_inputs~ : Bool = false,
  inline_args~ : Array[CheckedExpr]? = None,
  immediate~ : ImmediateContext? = None,
  share~ : Bool = false,
  siblings~ : SiblingCallbacks? = None,
) -> (() -> CheckedExpr raise CompileError) raise CompileError {
  let (params, result, body) = match forms {
    [params, result, body] => (params, Some(result), body)
    [params, body] => (params, None, body)
    _ => raise UnknownExpression
  }
  guard params is List([Symbol("list"), .. args]) else {
    raise UnknownExpression
  }
  if contract is Some(parts) && args.length() + 1 != parts.length() {
    if self.registry.token_location(head, target=Argument(0, false))
      is Some((file, line, column, _)) {
      raise LambdaArityAt(file, line, column, parts.length() - 1, args.length())
    }
    raise WrongArity("lambda", parts.length() - 1)
  }
  if signature is Some(parts) &&
    args.length() + 1 != parts.length() &&
    (
      result is None ||
      args.iter().any(arg => arg is Symbol(_) || arg.is_binding_pattern())
    ) {
    raise WrongArity("lambda", parts.length() - 1)
  }
  // The result occupies the slot after the last input.
  fn resolve_annotation(
    annotation : Form,
    slot : Int32,
  ) -> ValueType raise CompileError {
    let actual = self.records.resolve_type(annotation, self.decl.bindings)
    if contract is Some(parts) &&
      parts.length() == args.length() + 1 &&
      parts[slot] is Some(want) &&
      actual != want {
      let output = slot == args.length()
      let target : SourceTarget = if output {
        Argument(1, false)
      } else {
        LambdaParameter(slot, true)
      }
      if self.registry.token_location(head, target~)
        is Some((file, line, column, _)) {
        let privacy = self.registry.privacy
        let expected = privacy.local_type_name(file, want.name())
        let got = privacy.local_type_name(file, actual.name())
        if output {
          raise LambdaResultTypeAt(file, line, column, expected, got)
        }
        raise LambdaParameterTypeAt(file, line, column, slot + 1, expected, got)
      }
      if inline_args is Some(_) {
        raise TypeMismatch(want.name(), actual.name())
      }
    }
    actual
  }
  let parameters = []
  let names : Set[String] = Set([])
  for i, arg in args {
    let (binder, ty) = match arg {
      _ if arg is Symbol(_) || arg.is_binding_pattern() => {
        guard signature is Some(parts) && parts[i] is Some(ty) else {
          let label = match arg {
            Symbol(name) => name
            List([Symbol("map"), ..]) => "record parameter"
            _ => "pair parameter"
          }
          if self.registry.token_location(
              head,
              target=LambdaParameter(i, false),
            )
            is Some((file, line, column, _)) {
            raise CannotInferLambdaParameterAt(file, line, column, label)
          }
          raise CannotInfer(label)
        }
        (arg, ty)
      }
      List([binder, annotation]) => {
        let ty = if annotation.first_type_hole() is Some(first) {
          if !resolved_inputs {
            self.records.validate_annotation(annotation, self.partial_params())
          }
          guard signature is Some(parts) &&
            i + 1 < parts.length() &&
            parts[i] is Some(input) else {
            raise self.missing_lambda_input(first)
          }
          if self.unresolved_slot(
              annotation,
              Some(input),
              probe=self.registry.probe,
            )
            is Some(hole) {
            raise self.missing_lambda_input(hole)
          }
          input
        } else if resolved_inputs &&
          signature is Some(parts) &&
          parts[i] is Some(ty) {
          ty
        } else {
          resolve_annotation(annotation, i)
        }
        (binder, ty)
      }
      _ => raise InvalidParameter
    }
    check_parameter_binder(binder, names, self.registry.documents)
    parameters.push((binder, ty))
  }
  let partial = result.filter(annotation => {
    annotation.first_type_hole() is Some(_)
  })
  let expected = match (result, signature) {
    (Some(_), Some(parts)) if partial is Some(_) &&
      parts.length() == args.length() + 1 => parts[args.length()]
    (Some(_), _) if partial is Some(_) => None
    (Some(annotation), _) => Some(resolve_annotation(annotation, args.length()))
    (None, Some(parts)) => parts[args.length()]
    (None, None) => None
  }
  let index = self.records.lambdas.length()
  // Reserve all inputs before destructuring allocates any pattern locals.
  let (first, extra_locals, param_count, lambda_index) = if inline_args
    is Some(operands) {
    let first = self.param_count + self.extra_locals.length()
    for i, (_, ty) in parameters {
      self.extra_locals.push(ty)
      self.bind_callee(first + i, operands[i])
    }
    (first, self.extra_locals, self.param_count, None)
  } else {
    let def = LambdaDef::{
      source: Some((self.decl.name, head)),
      target: None,
      fields: [],
      locals: [],
      code: None,
    }
    self.records.lambdas.push(def)
    (1, def.locals, args.length() + 1, Some(index))
  }
  let capture : CaptureContext = {
    parent: self,
    lambda_index,
    local_exit: false,
    names: Map([]),
    fields: [],
  }
  let inner = {
    ..self,
    locals: Map([]),
    returns: { ty: expected, propagated_error: None, pending: None, },
    extra_locals,
    partial_returns: None,
    inline_binding: None,
    known_callees: if inline_args is Some(_) {
      self.known_callees
    } else {
      Map([])
    },
    param_count,
    active_loop: None,
    active_block: None,
    capture: Some(capture),
  }
  let prefix = inner.bind_callable_params(parameters, first)
  fn finish_lambda(checked : CheckedExpr) -> CheckedExpr raise CompileError {
    if checked.ty is Never(_) &&
      inner.returns.ty is None &&
      partial is Some(slot) &&
      slot.first_type_hole() is Some(hole) {
      raise inner.missing_result_slot(hole)
    }
    let code = inner.finish_callable_body(
      prefix,
      checked,
      Some((head, forms.length() - 1)),
    )
    if expected is None &&
      partial is Some(slot) &&
      inner.unresolved_slot(slot, Some(code.ty), probe=inner.registry.probe)
      is Some(hole) {
      raise inner.missing_result_slot(hole)
    }
    if immediate is Some({ annotations, .. }) && !annotations.is_empty() {
      let parts = parameters.map(param => param.1)
      parts.push(code.ty)
      let ty = self.records.closure_type(parts)
      for (slot, binder) in annotations {
        if self.check_written_slot(slot, ty, slot, probe=self.registry.probe)
          is Some(hole) {
          raise self.missing_annotation({ slot, first: hole, binder, }, hole)
        }
      }
    }
    if immediate is Some({ probe_name: true, .. }) &&
      self.registry.probe is Some(probe) &&
      probe.answer is None {
      let parts = parameters.map(param => param.1)
      parts.push(code.ty)
      probe.answer = Some(
        self.registry.privacy.local_type_name(probe.owner, closure_name(parts)),
      )
    }
    if inline_args is Some(operands) {
      return inline_lambda_body(code, operands, first, capture.local_exit)
    }
    let def = self.records.lambdas[index]
    let code = self.registry.trim_command_exits(code)
    capture.finish(code, def, prune=self.registry.command_targets is Some(_))
    let types = parameters.map(param => param.1)
    types.push(code.ty)
    let ty = self.records.closure_type(types)
    def.code = Some((self.records.signature_indices[types], code))
    {
      ty,
      op: ClosureNew(index),
      operands: [
        { ty, op: LambdaReference(index), operands: [], },
        ..def.fields,
      ],
    }
  }
  if siblings is Some(group) && group.inputs is None {
    group.inputs = Some(parameters.map(param => param.1))
  }
  if expected is Some(_) {
    if partial is Some(slot) {
      inner.records.validate_annotation(slot, inner.partial_params())
      if inner.unresolved_slot(slot, expected, probe=inner.registry.probe)
        is Some(hole) {
        raise inner.missing_result_slot(hole)
      }
    }
    let checked = inner.check_flow(body, hint=expected)
    if siblings is Some(group) {
      group.results.observe_array(expected)
    }
    return () => finish_lambda(checked)
  }
  let raises = []
  let context = match siblings {
    Some(group) =>
      // Sibling callbacks have one signature. Share nominal slots, but keep
      // deferred fields, raises, and local bindings with their own body.
      {
        ..group.results,
        raises: Some(raises),
        pending_fields: [],
        pending_array: false,
      }
    None => inner.records.callable_result_context(result_hint, raises)
  }
  // The local signature can fix part of a result constructor even when
  // its complete type is unknown until the body has been checked.
  let result_slot = match immediate {
    Some({ slots: [.., output], .. }) if output.first_type_hole() is Some(_) =>
      match partial {
        Some(slot) => Some(self.combine_type_hints(slot, output))
        None => Some(output)
      }
    _ => partial
  }
  let inner = match result_slot {
    Some(slot) if !(slot is Symbol("_")) =>
      inner.with_partial_result(slot, context)
    // Even without a written result, an early return can constrain a
    // later arm or need its type. Keep callback hints on the same context.
    _ => {
      let context = { ..context, slot: result_slot, }
      { ..inner, partial_returns: Some({ context, exits: [], }), }
    }
  }
  let context = inner.partial_returns.unwrap().context
  let arm = context.check_arm(inner, body)
  if siblings is Some(group) {
    if context.pending_array {
      group.results.pending_array = true
    }
    group.results.observe_array(context.array_hint)
    // A callback with only raised exits identifies the result owner.
    // Its success type must still come from a sibling.
    if !raises.is_empty() &&
      context.nominal_arguments.is_empty() &&
      inner.registry.privacy.has_std_result {
      context.nominal_arguments["result/T"] = Map([])
    }
    group.results.pending_fields.append(context.pending_fields)
    context.pending_fields = []
  }
  inner.infer_return_error(context, raises)
  if share && result_hint is Some(hint) {
    inner.records.share_nominal_result(hint, context.nominal_arguments)
  }
  () => {
    if share && result_hint is Some(hint) {
      if context.pending_array && context.array_hint is None {
        context.observe_array(
          inner.records.argument_hint(hint.pattern, hint.params, hint.bindings),
        )
      }
      inner.records.collect_nominal_result(
        hint.pattern,
        hint.params,
        hint.bindings,
        context.nominal_arguments,
      )
    }
    if siblings is Some(group) && context.pending_array {
      context.observe_array(group.results.array_hint)
    }
    let checked = inner.resolve_partial_result(arm)
    // An all-exit body has no fallthrough type. Only a callback contract
    // can complete its return type from the now known nominal arguments.
    if checked.ty is Never(_) &&
      inner.returns.ty is None &&
      (result_hint is Some(_) || siblings is Some(_)) {
      inner.returns.ty = context.branch_result_hint(inner)
    }
    finish_lambda(checked)
  }
}

///|
priv enum Invocation {
  ClosureCall
  NativeCall
  ResumeContinuation(String)
  SwitchContinuation(Int32, ContinuationReply)
  BindContinuation(Int32)
}

///|
/// Check arguments on the ordinary expression stack. Their types complete
/// the lambda signature before checking its body in a fresh lexical scope.
priv struct ImmediateApply {
  definition : Scope
  leading : Int32
  immediate : ImmediateContext?
  head : Form
  token : Form
  forms : ArrayView[Form]
  args : ArrayView[Form]
  signature : Array[ValueType?]
  operands : Array[CheckedExpr]
  partial_inputs : Array[Form?]
}

///|
fn Scope::immediate_apply(
  self : Scope,
  head : Form,
  token : Form,
  forms : ArrayView[Form],
  args : ArrayView[Form],
  hint : ValueType?,
  leading~ : Int32 = 1,
  immediate~ : ImmediateContext? = None,
) -> CheckStep raise CompileError {
  guard forms.length() == 2 || forms.length() == 3 else {
    raise UnknownExpression
  }
  guard forms[0] is List([Symbol("list"), .. params]) else {
    raise UnknownExpression
  }
  guard params.length() == args.length() else {
    raise self.registry.call_arity(
      head,
      match head {
        Symbol(name) => name
        _ => "apply"
      },
      params.length(),
      args.length(),
    )
  }
  let signature : Array[ValueType?] = []
  let partial_inputs = []
  let slots = match immediate {
    Some(info) => info.slots
    None => []
  }
  for i, param in params {
    let written = match param {
      _ if param is Symbol(_) || param.is_binding_pattern() => None
      List([_, annotation]) => {
        if annotation.first_type_hole() is Some(_) {
          self.records.validate_annotation(annotation, self.partial_params())
        }
        Some(annotation)
      }
      _ => raise InvalidParameter
    }
    let input = if slots.is_empty() {
      written
    } else {
      match written {
        Some(t) => Some(self.combine_type_hints(t, slots[i]))
        None => Some(slots[i])
      }
    }
    match input {
      Some(slot) if slot.first_type_hole() is None => {
        signature.push(
          Some(self.records.resolve_type(slot, self.decl.bindings)),
        )
        partial_inputs.push(None)
      }
      _ => {
        signature.push(None)
        partial_inputs.push(input)
      }
    }
  }
  let output = if slots.is_empty() {
    None
  } else {
    let result = slots[params.length()]
    let merged = match forms {
      [_, slot, _] if slot.first_type_hole() is Some(_) => {
        self.records.validate_annotation(slot, self.partial_params())
        self.combine_type_hints(slot, result)
      }
      _ => result
    }
    self.records.argument_hint(merged, ["_"], self.decl.bindings)
  }
  signature.push(if output is Some(_) { output } else { hint })
  InferApply({
    definition: self,
    leading,
    immediate,
    head,
    token,
    forms,
    args,
    partial_inputs,
    signature,
    operands: [],
  })
}

///|
fn Scope::check_apply_argument(
  self : Scope,
  head : Form,
  index : Int32,
  leading : Int32,
  expected : ValueType,
  value : CheckedExpr,
) -> Unit raise CompileError {
  if !(value.ty is Never(_)) {
    require_type(value.ty, expected) catch {
      e =>
        raise self.registry.argument_mismatch(
          head,
          index,
          expected,
          value.ty,
          e,
          leading~,
        )
    }
  }
}

///|
priv struct PendingApply {
  head : Form
  leading : Int32
  callee : CheckedExpr
  signature : Array[ValueType]
  signature_index : Int32
  result : ValueType
  invocation : Invocation
  reply : ContinuationReply
  handler_clauses : ArrayView[Form]?
  accepts_null_exception : Bool
  slot : Int32
  args : ArrayView[Form]
  operands : Array[CheckedExpr]
}

///|
// Handler bodies are checked in the caller's scope once the resumed
// signature is concrete. They never participate in argument inference.
fn resume_operand_count(args : ArrayView[Form]) -> Int32 {
  let mut end = args.length()
  while end > 0 && args[end - 1] is List([Keyword("on"), ..]) {
    end -= 1
  }
  end
}

///|
// The unbound parameters keep their original type variables. For a values
// entry only the right spine of a pair contributes additional result slots.
fn TypeEnv::bound_result(
  self : TypeEnv,
  template : FunctionTemplate,
  supplied : Int32,
  values : Bool,
) -> Form raise CompileError {
  let remaining = template.params[supplied:].map(p => p.1)
  let result = if values {
    let slots = []
    let mut tail = self.expand_outer_aliases(
      template.result,
      template.type_params,
    )
    while tail is List([Symbol("pair/T"), left, right]) {
      slots.push(left)
      tail = self.expand_outer_aliases(right, template.type_params)
    }
    if !slots.is_empty() {
      List([Symbol("list"), ..slots, tail])
    } else if tail is Symbol("unit/T") {
      List([Symbol("list")])
    } else {
      tail
    }
  } else {
    template.result
  }
  List([Symbol("cont/T"), ..remaining, result])
}

///|
fn Scope::new_continuation(
  self : Scope,
  value : CheckedExpr,
) -> CheckedExpr raise CompileError {
  if value.ty is Never(_) {
    return value
  }
  guard value.ty is (NativeRef(i, _) | Nullable(NativeRef(i, _))) else {
    raise TypeMismatch("typed function reference", value.ty.name())
  }
  {
    ty: self.records.continuation_type(i),
    op: Plain("cont.new $cont\{i}"),
    operands: [value],
  }
}

///|
fn Scope::prepare_apply(
  self : Scope,
  callee : CheckedExpr,
  args : ArrayView[Form],
  name : String,
  head : Form,
  leading~ : Int32 = 0,
  operands~ : Array[CheckedExpr] = [],
  continuation~ : Bool = false,
  tag~ : WasmTag? = None,
) -> PendingApply raise CompileError {
  let ty = match callee.ty {
    Never(fallback) => fallback
    other => other
  }
  let (index, signature, operation) = if continuation {
    guard ty is (Continuation(i, _) | Nullable(Continuation(i, _))) else {
      raise TypeMismatch("continuation", ty.name())
    }
    let signature = self.records.native_signatures[i]
    match tag {
      Some(tag) if name == "cont/switch" => {
        let (effective, reply) = self.switch_signature(signature, tag)
        (i, effective, SwitchContinuation(tag.index, reply))
      }
      Some(tag) =>
        (
          i,
          [..tag.payload, signature[signature.length() - 1]],
          ResumeContinuation("resume_throw $cont\{i} \{tag.index}"),
        )
      None if name == "cont/resume-throw-ref" =>
        (
          i,
          [ExceptionRef, signature[signature.length() - 1]],
          ResumeContinuation("resume_throw_ref $cont\{i}"),
        )
      None => (i, signature, ResumeContinuation("resume $cont\{i}"))
    }
  } else {
    match ty {
      ClosureType(i, _) => (i, self.records.signatures[i], ClosureCall)
      NativeRef(i, _) => (i, self.records.native_signatures[i], NativeCall)
      _ => raise ExpectedCallable(ty.name())
    }
  }
  let (args, handler_clauses) = if operation is ResumeContinuation(_) &&
    name != "cont/bind" {
    let end = resume_operand_count(args)
    if end == args.length() {
      (args, None)
    } else {
      (args[:end], Some(args[end:]))
    }
  } else {
    (args, None)
  }
  let count = args.length()
  let arity = signature.length() - 1
  let binding = continuation && name == "cont/bind"
  guard count <= arity && (binding || count == arity) else {
    raise self.registry.call_arity(head, name, arity, count)
  }
  let (invocation, result, reply) = if binding {
    let target = self.records.native_index(signature[count:].to_owned())
    (BindContinuation(target), self.records.continuation_type(target), OneValue)
  } else if signature[arity] is ResultVector(types) {
    let (result, reply) = self.continuation_reply(types[:])
    (operation, result, reply)
  } else {
    (operation, signature[arity], OneValue)
  }
  {
    head,
    leading,
    callee,
    signature,
    signature_index: index,
    result,
    invocation,
    reply,
    handler_clauses,
    accepts_null_exception: continuation && name == "cont/resume-throw-ref",
    slot: self.allocate_slot(ty),
    args,
    operands,
  }
}

///|
fn PendingApply::finish(
  self : PendingApply,
  scope : Scope,
) -> CheckedExpr raise CompileError {
  let handled = match (self.invocation, self.handler_clauses) {
    (ResumeContinuation(op), Some(forms)) =>
      Some(
        scope.check_resume_clauses(op, forms, self.signature.last().unwrap()),
      )
    _ => None
  }
  if self.callee.ty is Never(_) {
    return { ..self.callee, ty: Never(self.result), }
  }
  let site = if self.invocation is (ClosureCall | NativeCall) {
    scope.instruction_position(self.head)
  } else {
    None
  }
  if self.invocation is ClosureCall {
    if self.callee.op is LocalGet(slot) {
      if scope.inline_binding is Some((bound, index)) && slot == bound {
        return scope.inline_local_call(index, self.operands)
      }
      match scope.known_callees.get(slot) {
        Some(Lifted(index, captures)) =>
          return strict_operation(
            self.result,
            LambdaCall(index, site),
            [..captures, ..self.operands],
          )
        Some(Portable(target)) =>
          return target.invoke(
            scope.registry,
            self.result,
            self.operands,
            site~,
          )
        None => ()
      }
    } else if scope.known_target(self.callee) is Some(target) {
      let call = target.invoke(
        scope.registry,
        self.result,
        self.operands,
        site~,
      )
      // Evaluate computed callees before their arguments.
      if !(self.callee.op is (ClosureNew(_) | CaptureGet(_, _))) {
        return sequence_result(
          [{ ty: UnitType, op: Plain("drop"), operands: [self.callee], }],
          None,
          call,
        )
      }
      return call
    }
  }
  let saved : CheckedExpr = {
    ty: self.callee.ty,
    op: LocalGet(self.slot),
    operands: [],
  }
  let operands = if self.invocation is ClosureCall {
    let code : CheckedExpr = {
      ty: saved.ty,
      op: Plain("struct.get $cl\{self.signature_index} 0"),
      operands: [saved],
    }
    [saved, ..self.operands, code]
  } else {
    self.operands.push(saved)
    self.operands
  }
  let call = strict_operation(
    self.result,
    match self.invocation {
      ClosureCall => ReferenceCall("$sig\{self.signature_index}", site)
      NativeCall => ReferenceCall("$native\{self.signature_index}", site)
      BindContinuation(target) =>
        Plain("cont.bind $cont\{self.signature_index} $cont\{target}")
      ResumeContinuation(op) =>
        match handled {
          Some((instruction, _)) => Plain(instruction)
          None => Plain(op)
        }
      SwitchContinuation(tag, _) =>
        Plain("switch $cont\{self.signature_index} \{tag}")
    },
    operands,
  )
  let call = if self.signature.last() is Some(ResultVector(types)) &&
    self.reply is PackedValues(_) &&
    !scope.checking_template &&
    scope.registry.result_normalizer(types) is Some(name) {
    CheckedExpr::{ ty: call.ty, op: Plain("call " + name), operands: [call], }
  } else {
    call
  }
  let result = if self.invocation is SwitchContinuation(_, reply) {
    reply.pack(call)
  } else if handled is Some((_, handlers)) &&
    !handlers.is_empty() &&
    !(call.ty is Never(_)) {
    if self.reply is PackedValues(_) &&
      self.signature.last() is Some(ResultVector(types)) &&
      scope.native_handlers(handlers, types) is Some(arms) {
      let join : CheckedExpr = {
        ty: ResultVector(types),
        op: HandleSuspension(arms),
        operands: [call],
      }
      self.reply.pack(join)
    } else {
      CheckedExpr::{
        ty: self.result,
        op: HandleSuspension(handlers),
        operands: [self.reply.pack(call)],
      }
    }
  } else {
    self.reply.pack(call)
  }
  {
    ty: result.ty,
    op: ResultBlock,
    operands: [
      { ty: UnitType, op: LocalSet(self.slot), operands: [self.callee], },
      result,
    ],
  }
}

///|
fn emit_closure_signature(
  out : StringBuilder,
  i : Int32,
  parts : Array[ValueType],
) -> Unit {
  out.write_string(" (type $sig\{i} (func (param (ref $cl\{i}))")
  for j = 0; j < parts.length() - 1; j = j + 1 {
    out.write_string(" (param \{parts[j].wat()})")
  }
  out.write_string(" (result \{parts[parts.length()-1].wat()})))")
  out.write_string(" (type $cl\{i} (sub (struct (field (ref $sig\{i})))))")
}

///|
fn TypeEnv::emit_closure_environments(
  self : TypeEnv,
  out : StringBuilder,
  live : CommandReachability?,
) -> Unit {
  for i, def in self.lambdas {
    if live is Some(kept) && !kept.lambda_refs.contains(i) {
      continue
    }
    let (signature, _) = def.code.unwrap()
    out.write_string(
      " (type $env\{i} (sub final $cl\{signature} (struct (field (ref $sig\{signature}))",
    )
    for init in def.fields {
      out.write_string(" (field \{init.ty.wat()})")
    }
    out.write_string(")))")
  }
}

///|
fn TypeEnv::emit_lambda_functions(
  self : TypeEnv,
  out : StringBuilder,
  live : CommandReachability?,
) -> Unit {
  if self.lambdas.is_empty() ||
    (live is Some(kept) && kept.lambda_locals.is_empty()) {
    return
  }
  if !(live is Some(kept) && kept.lambda_refs.is_empty()) {
    out.write_string(" (elem declare func")
    for i, _ in self.lambdas {
      if live is Some(kept) && !kept.lambda_refs.contains(i) {
        continue
      }
      out.write_string(" $lambda\{i}")
    }
    out.write_char(')')
  }
  for i, def in self.lambdas {
    if live is Some(kept) && !kept.lambda_locals.contains(i) {
      continue
    }
    let (signature, body) = def.code.unwrap()
    if live is Some(kept) && kept.lambda_locals[i].direct_captures is Some(_) {
      let parts = self.signatures[signature]
      out.write_string(" (func $direct\{i}")
      for field in def.fields {
        out.write_string(" (param \{field.ty.wat()})")
      }
      for j in 0..<(parts.length() - 1) {
        out.write_string(" (param \{parts[j].wat()})")
      }
      out.write_string(" (result \{parts[parts.length()-1].wat()})")
    } else {
      out.write_string(" (func $lambda\{i} (type $sig\{signature})")
    }
    let layout = live.bind(kept => kept.lambda_locals.get(i))
    emit_locals(out, def.locals, layout)
    out.write_char(' ')
    body.emit(out, self, tail=true, live~, layout~)
    out.write_char(')')
  }
  // Keep source-map ordinals stable by placing synthetic entries after
  // every user body. Only mixed use needs an environment-taking adapter.
  if live is Some(kept) {
    for i, def in self.lambdas {
      if !kept.lambda_refs.contains(i) ||
        kept.lambda_locals[i].direct_captures is None {
        continue
      }
      let (signature, _) = def.code.unwrap()
      out.write_string(
        " (func $lambda\{i} (type $sig\{signature}) (return_call $direct\{i}",
      )
      for field in 1..<(def.fields.length() + 1) {
        out.write_string(
          " (struct.get $env\{i} \{field} (ref.cast (ref $env\{i}) (local.get 0)))",
        )
      }
      for j in 1..<self.signatures[signature].length() {
        out.write_string(" (local.get \{j})")
      }
      out.write_string("))")
    }
  }
}
