///|
/// Retain the expanded payload for direct calls and the original annotation
/// for function values, specialization and omitted arguments.
priv enum ParameterDefault {
  Literal(Form)
  Variant(Form, Int32)
  Optional(Form)
}

///|
priv struct Forwarding {
  // One entry per declaration slot. A negative index selects its default.
  sources : Array[Int32]
  links : Map[String, Form]
  wrap_payloads : Bool
}

///|
priv struct FunctionTemplate {
  equalities : Array[ItemEquality]
  keyword : Form
  bounds : Map[String, Array[String]]
  name : String
  type_params : Array[String]
  params : Array[(Form, Form)]
  forwarding : Forwarding?
  lambda_binding : LocalLambdaBinding?
  // Trailing parameters with defaults or optional payloads.
  defaults : Array[ParameterDefault]
  result : Form
  body : Form
}

///|
priv struct FunctionRegistry {
  mut waiting_for : String?
  probe : TypeProbe?
  documents : Array[SourceDocument]?
  map_instructions : Bool
  mut emitting : Int32?
  specialization_parents : Map[Int32, Int32]
  native_target_types : Map[Int32, Int32]
  values_references : Set[Int32]
  referenced_functions : Set[Int32]
  mut has_known_failure : Bool
  command_targets : Set[Int32]?
  command_globals : CommandGlobals?
  host_entries : Set[Int32]
  data_indices : Map[String, Int32]
  tags : ModuleTags
  tables : ModuleTables
  memory : ModuleMemories
  globals : Map[String, GlobalBinding]
  multi_result_imports : Map[Int32, NativeResults]
  pair_normalizers : Map[Array[ValueType], String]
  values_signatures : Map[(Array[ValueType], Array[ValueType]), String]
  imported : Set[String]
  privacy : PrivateFunctions
  templates : Map[String, FunctionTemplate]
  functions : Array[Function]
  indices : Map[(String, Array[ValueType]), Int32]
  edges : Map[ParamSlot, Array[ParamSlot]]
  growing : Array[(ParamSlot, ParamSlot)]
}

///|
fn FunctionTemplate::instantiate(
  self : FunctionTemplate,
  args : Array[ValueType],
  env : TypeEnv,
) -> Function raise CompileError {
  let bindings : Map[String, ValueType] = Map([])
  for i, param in self.type_params {
    bindings[param] = args[i]
  }
  let params = []
  for param in self.params {
    params.push((param.0, env.resolve_type(param.1, bindings)))
  }
  {
    name: self.name,
    params,
    result: env.resolve_type(self.result, bindings),
    bindings,
    body: self.body,
  }
}

///|
fn FunctionRegistry::specialize(
  self : FunctionRegistry,
  template : FunctionTemplate,
  args : Array[ValueType],
  env : TypeEnv,
  conditional~ : Bool = false,
) -> Int32 raise CompileError {
  let key = (template.name, args)
  if self.indices.get(key) is Some(idx) {
    return idx
  }
  let idx = self.functions.length()
  if self.emitting is Some(parent) && !args.is_empty() {
    if conditional {
      let mut ancestor = Some(parent)
      while ancestor is Some(index) {
        let previous = self.functions[index]
        if previous.name == template.name &&
          env.max_type_depth(args) >
          env.max_type_depth(
            template.type_params.map(p => previous.bindings[p]),
          ) {
          raise ExpandingType(
            self.privacy.original.get(template.name).unwrap_or(template.name),
          )
        }
        ancestor = self.specialization_parents.get(index)
      }
    }
    self.specialization_parents[idx] = parent
  }
  let decl = template.instantiate(args, env)
  self.observe_declaration(decl)
  self.functions.push(decl)
  self.indices[key] = idx
  idx
}

///|
fn function_scope(
  decl : Function,
  env : TypeEnv,
  registry : FunctionRegistry,
  checking_template : Bool,
) -> Scope {
  {
    returns: { ty: Some(decl.result), propagated_error: None, pending: None, },
    active_loop: None,
    active_block: None,
    capture: None,
    records: env,
    decl,
    registry,
    checking_template,
    locals: Map([]),
    param_count: decl.params.length(),
    known_callees: Map([]),
    partial_returns: None,
    inline_binding: None,
    extra_locals: [],
  }
}

///|
fn check_parameter_binder(
  binder : Form,
  names : Set[String],
  documents : Array[SourceDocument]?,
) -> Unit raise CompileError {
  match binder {
    Symbol(name) => check_binding_name(documents, names, name, binder)
    _ if binder.is_binding_pattern() =>
      check_destructuring_binder(binder, names, documents)
    _ => raise InvalidParameter
  }
}

///|
priv struct CallbackResultHint {
  pattern : Form
  params : Array[String]
  bindings : Map[String, ValueType]
}

///|
fn TypeEnv::callable_result_context(
  self : TypeEnv,
  hint : CallbackResultHint?,
  raises : Array[RaisedPayload],
) -> ArmContext raise CompileError {
  guard hint is Some({ pattern, params, bindings, }) else {
    return ArmContext::new(None, None, raises=Some(raises))
  }
  let record = self.partial_record_hint(pattern, params, bindings)
  let context = ArmContext::new(None, None, raises=Some(raises), record~)
  if record is None {
    self.collect_nominal_result(
      pattern,
      params,
      bindings,
      context.nominal_arguments,
    )
  }
  context
}

///|
fn Scope::check_callable_body(
  self : Scope,
  params : Array[(Form, ValueType)],
  body : Form,
) -> CheckedExpr raise CompileError {
  let prefix = self.bind_callable_params(params, 0)
  let checked = if physical_equal(body, derived_tag_equality) {
    CheckedExpr::{
      ty: BoolType,
      op: Plain("i32.eq"),
      operands: enum_comparison_tags(params),
    }
  } else if physical_equal(body, derived_tag_order) {
    self.dispatch_method(
      "order/Ord",
      "compare",
      I32,
      [],
      enum_comparison_tags(params),
    )
  } else if physical_equal(body, derived_tag_values) {
    self.enum_values_loop()
  } else if physical_equal(body, derived_tag_hash) {
    guard params.length() == 1 else { raise InvalidEnum }
    enum_parameter_tag(params[0].1, 0)
  } else {
    self.check_flow(body, hint=self.returns.ty)
  }
  self.finish_callable_body(prefix, checked, None)
}

///|
fn Scope::bind_callable_params(
  self : Scope,
  params : Array[(Form, ValueType)],
  first_slot : Int32,
) -> Array[CheckedExpr] raise CompileError {
  let prefix = []
  for i, param in params {
    let (binder, ty) = param
    let slot = first_slot + i
    match binder {
      Symbol(name) => {
        self.registry.observe_type(binder, ty)
        if name != "_" {
          self.locals[name] = RuntimeLocal(slot, ty, binder)
        }
      }
      _ =>
        self.bind_pattern_value(
          binder,
          { ty, op: LocalGet(slot), operands: [], },
          prefix,
        )
    }
  }
  prefix
}

///|
fn Scope::finish_callable_body(
  self : Scope,
  prefix : Array[CheckedExpr],
  checked : CheckedExpr,
  lambda_body : (Form, Int32)?,
) -> CheckedExpr raise CompileError {
  self.observe_result(checked.ty, lambda_body)
  guard self.returns.ty is Some(ty) else {
    if lambda_body is Some((head, index)) &&
      self.registry.token_location(head, target=Argument(index, false))
      is Some((file, line, column, _)) {
      raise CannotInferLambdaResultAt(file, line, column)
    }
    if lambda_body is None &&
      self.registry.templates.get(self.decl.name) is Some(template) {
      raise self.registry.result_annotation_error(template)
    }
    raise CannotInfer("lambda result")
  }
  if self.returns.pending is Some(pending) {
    for finish in pending {
      finish(ty)
    }
    self.returns.pending = None
  }
  let result = checked.as_result(ty)
  if prefix.is_empty() {
    result
  } else {
    prefix.push(result)
    { ty: result.ty, op: ResultBlock, operands: prefix, }
  }
}

///|
fn TypeEnv::unify_argument(
  self : TypeEnv,
  pattern : Form,
  actual : ValueType,
  params : Array[String],
  bindings : Map[String, ValueType],
  error_only~ : Bool = false,
  trace~ : SlotTrace? = None,
) -> Unit raise CompileError {
  // A native result vector cannot instantiate a single value parameter.
  if actual is ResultVector(types) {
    guard pattern is List([Symbol("list"), .. slots]) else {
      raise TypeMismatch("single result", actual.name())
    }
    guard slots.length() == types.length() else {
      raise WrongArity("native results", slots.length())
    }
    for i, slot in slots {
      self.unify_argument(slot, types[i], params, bindings, trace~)
    }
    return
  }
  if pattern is List([Symbol("list"), ..]) {
    raise TypeMismatch("native results", actual.name())
  }
  // Propagation constrains only the error component of Result. An arbitrary
  // type variable could denote the whole result, whose success type is unknown.
  if error_only {
    guard pattern is List([Symbol(owner), ..]) &&
      (owner == "result/T" || self.aliases.contains(owner)) else {
      return
    }
  }
  if trace is Some(Written(site)) {
    site.token = match pattern {
      List([head, ..]) => head
      _ => pattern
    }
  }
  match pattern {
    List([Symbol("type/of"), _, _, receiver]) =>
      // The member type does not uniquely determine the receiver.
      if receiver.parameters_bound(params, bindings) {
        require_type(actual, self.resolve_type(pattern, bindings))
      }
    Symbol(id) if params.contains(id) =>
      if bindings.get(id) is Some(expected) {
        if trace is Some(Field(slot, owner)) {
          self.require_slot_type(actual, expected, Some(slot), owner, id)
        } else {
          require_type(actual, expected)
        }
      } else {
        bindings[id] = actual
      }
    List([Symbol("Nullable"), arg]) => {
      guard actual is Nullable(inner) else {
        raise ExpectedNullable(actual.name())
      }
      self.unify_argument(arg, inner, params, bindings, trace~)
    }
    List([Symbol("array/T"), arg]) => {
      guard actual is ArrayType(idx, _) else {
        raise ExpectedArray(actual.name())
      }
      self.unify_argument(
        arg,
        self.array_elements[idx],
        params,
        bindings,
        trace~,
      )
    }
    List([Symbol("->" | "cont/T" | "FnRef" as kind), .. parts]) => {
      let signature = match (kind, actual) {
        ("->", ClosureType(idx, _)) => self.signatures[idx]
        ("cont/T", Continuation(idx, _)) => self.native_signatures[idx]
        ("cont/T", _) => raise TypeMismatch("continuation", actual.name())
        ("FnRef", NativeRef(idx, _)) => self.native_signatures[idx]
        _ => raise ExpectedCallable(actual.name())
      }
      guard signature.length() == parts.length() else {
        raise WrongArity(kind, parts.length())
      }
      for i, part in parts {
        self.unify_argument(part, signature[i], params, bindings, trace~)
      }
    }
    List([Symbol(owner), .. parts]) if self.aliases.get(owner)
      is Some(definition) => {
      guard !parts.is_empty() && parts.length() == definition.params.length() else {
        raise WrongArity(owner, definition.params.length())
      }
      if error_only &&
        definition.target is Symbol(param) &&
        definition.params.search(param) is Some(slot) {
        return self.unify_argument(
          parts[slot],
          actual,
          params,
          bindings,
          error_only~,
          trace~,
        )
      }
      let inferred : Map[String, ValueType] = Map([])
      self.unify_argument(
        definition.target,
        actual,
        definition.params,
        inferred,
        error_only~,
      )
      for i, part in parts {
        if inferred.get(definition.params[i]) is Some(ty) {
          self.unify_argument(part, ty, params, bindings, trace~)
        }
      }
    }
    List([Symbol(owner), .. parts]) => {
      ignore(self.template_for(owner, parts.length()))
      guard self.application(actual) is Some((found, args)) && found == owner else {
        raise TypeMismatch(owner, actual.name())
      }
      for i, part in parts {
        if !error_only || i == 1 {
          self.unify_argument(part, args[i], params, bindings, trace~)
        }
      }
    }
    _ => require_type(actual, self.parse_type(pattern))
  }
}

///|
fn Form::parameters_bound(
  self : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
) -> Bool {
  match self {
    List([Symbol("type/of"), _, _, receiver]) =>
      receiver.parameters_bound(params, bindings)
    Symbol(name) => !params.contains(name) || bindings.contains(name)
    List([_, .. parts]) =>
      parts.iter().all(part => part.parameters_bound(params, bindings))
    _ => true
  }
}

///|
fn TypeEnv::argument_hint(
  self : TypeEnv,
  annotation : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
) -> ValueType? raise CompileError {
  if annotation.parameters_bound(params, bindings) {
    Some(self.resolve_type(annotation, bindings))
  } else {
    None
  }
}

///|
/// Follow a callback alias in its defining scope. Carry only the known
/// argument types so a lambda can still infer its own result.
fn TypeEnv::callback_hints(
  self : TypeEnv,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  partial~ : Map[String, Array[ValueType?]] = Map([]),
) -> Array[ValueType?]? raise CompileError {
  match pattern {
    Symbol(name) => partial.get(name)
    List([Symbol("->"), .. parts]) =>
      Some(parts.map(part => self.argument_hint(part, params, bindings)))
    List([Symbol(name), .. args]) if self.aliases.get(name) is Some(definition) => {
      guard !args.is_empty() && args.length() == definition.params.length() else {
        raise WrongArity(name, definition.params.length())
      }
      let known : Map[String, ValueType] = Map([])
      let callbacks : Map[String, Array[ValueType?]] = Map([])
      for i, arg in args {
        let param = definition.params[i]
        if self.argument_hint(arg, params, bindings) is Some(ty) {
          known[param] = ty
        } else if self.callback_hints(arg, params, bindings, partial~)
          is Some(signature) {
          callbacks[param] = signature
        }
      }
      self.callback_hints(
        definition.target,
        definition.params,
        known,
        partial=callbacks,
      )
    }
    _ => None
  }
}

///|
fn Form::accepts_native_hint(self : Form) -> Bool {
  self is List([Symbol("ref/func" | "ref/values" | "cont/new"), ..])
}

///|
fn Form::accepts_record_hint(self : Form) -> Bool {
  self is List([Symbol("new"), ..]) || self.carries_arm_hint()
}

///|
fn Form::carries_arm_hint(self : Form) -> Bool {
  self
  is List(
    [
      Symbol(
        "if"
        | "if/likely"
        | "if/unlikely"
        | "match"
        | "select"
        | "let"
        | "let/*"
        | "do",
      ),
      ..,
    ],
  )
}

///|
fn Scope::generic_operand_step(
  self : Scope,
  arg : Form,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  partial~ : Map[String, RecordHint]? = None,
  written~ : ArrayView[Form]? = None,
) -> CheckStep raise CompileError {
  if nested_operand_hint(pattern, params, bindings, written) is Some(slot) {
    return self.partial_operand_step(arg, slot)
  }
  if arg is List([Symbol("variant/fn") as head, .. args]) &&
    self.records.callback_hints(pattern, params, bindings) is Some(signature) {
    return Done(self.variant_function(head, args, Some(signature)))
  }
  if (
      arg is Symbol(_) ||
      arg is List([Symbol("lambda"), ..]) ||
      arg.carries_arm_hint()
    ) &&
    self.records.callback_hints(pattern, params, bindings) is Some(signature) {
    if arg is Symbol(name) {
      return Done(self.lookup(arg, name, Some(signature)))
    }
    let result_hint = if signature.last() is Some(None) {
      self.records.callback_result_hint(pattern, params, bindings)
    } else {
      None
    }
    if arg is List([Symbol("lambda") as head, .. forms]) {
      return Done(self.check_lambda(head, forms, Some(signature), result_hint~))
    }
    // Supply partial signatures only to the result arms. Conditions and
    // initializers have their own contexts and each lambda owns its captures.
    if signature.any(part => part is None) {
      let context = ArmContext::new(
        None,
        None,
        callback=Some((signature, result_hint)),
      )
      return self.check_expression(arg, shared=Some(context))
    }
  }
  let hint = self.records.argument_hint(pattern, params, bindings)
  if hint is None && arg.needs_enum_owner() {
    let context = ArmContext::new(None, None)
    self.records.collect_nominal_result(
      pattern,
      params,
      bindings,
      context.nominal_arguments,
    )
    return Branch(context, context.check_arm(self, arg))
  }
  if hint is None &&
    (arg.accepts_native_hint() || arg.carries_arm_hint()) &&
    self.records.native_hints(pattern, params, bindings) is Some(signature) {
    if arg is List([Symbol("ref/func" | "ref/values" as kind), .. forms]) {
      return Done(
        self.native_reference(kind, forms, None, partial=Some(signature)),
      )
    }
    let context = ArmContext::new(None, None, native=Some(signature))
    return self.check_expression(arg, shared=Some(context))
  }
  if hint is None &&
    arg.accepts_record_hint() &&
    self.records.partial_record_hint(pattern, params, bindings, partial~)
    is Some(record) {
    if arg
      is List([Symbol("new") as head, List([Keyword("fields"), ..]) as fields]) {
      return self.inferred_record(head, record, [fields][:])
    }
    return self.check_expression(
      arg,
      shared=Some(ArmContext::new(None, None, record=Some(record))),
    )
  }
  if hint is None && arg.carries_arm_hint() {
    // The parameter can identify an enum before its payload type is
    // known. Share that owner with result arms, never with conditions.
    let context = ArmContext::new(None, None)
    self.records.collect_nominal_result(
      pattern,
      params,
      bindings,
      context.nominal_arguments,
    )
    if !context.nominal_arguments.is_empty() ||
      arg is List([Symbol("let" | "let/*" | "do"), ..]) {
      return self.check_expression(arg, shared=Some(context))
    }
  }
  if hint is None && pattern is List(_) && arg is List(_) {
    // Wait until we know this is a generic call before rebuilding a hint.
    // Keep its operands on the ordinary checker work stack.
    let next = self.check_expression(arg)
    guard next is Call(call) && !call.template.type_params.is_empty() else {
      return next
    }
    let slot = self.operand_annotation(pattern, params, bindings, written)
    return Call(self.predict_partial_call(call, slot))
  }
  Expression(arg, hint)
}

///|
fn Scope::visible_call_name(self : Scope, name : String) -> String? {
  guard name.contains("/") else { return Some(name) }
  let privacy = self.registry.privacy
  let owner = privacy.function_owners.get(self.decl.name).unwrap_or("")

  let label = name.split("/").next().unwrap_or("").to_owned()
  let suffix = name[label.length() + 1:]
  if privacy.imports_by_owner.get(owner) is Some(imports) &&
    imports.get(label) is Some(prefix) &&
    !suffix.contains("/") {
    return Some(prefix + "/" + suffix.to_owned())
  } else if name == "text/format" ||
    (
      privacy.function_owners.get(name) is Some(target_owner) &&
      target_owner != owner
    ) {
    return None
  }
  Some(name)
}

///|
/// Resolve the declaration name without scheduling work for an inferred result.
fn Scope::declaration_key(self : Scope, name : String) -> String {
  match self.registry.privacy.scopes.get(self.decl.name) {
    Some(aliases) =>
      source_function_key(
        aliases,
        self.registry.privacy.function_owners.get(self.decl.name).unwrap_or(""),
        name,
      )
    None => name
  }
}

///|
fn Scope::function_key(
  self : Scope,
  name : String,
) -> String raise CompileError {
  if name.has_prefix("[") {
    raise UnknownExpression
  }
  let key = self.declaration_key(name)
  if self.checking_template &&
    key.has_prefix("[") &&
    self.registry.templates.get(key) is Some(template) &&
    template.result.first_type_hole() is Some(_) {
    self.registry.waiting_for = Some(key)
    raise CannotInfer("function result")
  }
  key
}

///|
priv enum DeferredArgument {
  Factory(PendingCall)
  PendingConstruction(PendingConstructor)
  PendingBranch(ArmContext, InferredArm)
  ContextualOperand(Scope)
}

///|
priv struct NativeApply {
  // Keep the original arguments, including any trailing resume handlers.
  args : ArrayView[Form]
  operation : String
  head : Form
  values : Bool
}

///|
priv struct PendingCall {
  method_owner : String?
  callee : Form
  native_apply : NativeApply?
  explicit : ArrayView[Form]?
  // Inference may refine the hints, but diagnostics and final checks use explicit.
  operand_hints : ArrayView[Form]?
  template : FunctionTemplate
  positions : Array[(Int32, String?)?]?
  evaluation_order : Array[Int32]?
  args : ArrayView[Form]
  bindings : Map[String, ValueType]
  contextual : Map[String, ValueType]
  predicted : Bool
  operands : Array[CheckedExpr]
  // Positions preserve runtime evaluation order while sibling types are inferred.
  deferred : Array[(Int32, DeferredArgument)]
}

///|
fn FunctionTemplate::supplied_payload(
  self : FunctionTemplate,
  i : Int32,
  positions : Array[(Int32, String?)?]?,
) -> Form? {
  let first = self.params.length() - self.defaults.length()
  if i >= first &&
    self.defaults[i - first] is Optional(payload) &&
    !(positions is Some(indices) && indices[i] is None) {
    Some(payload)
  } else {
    None
  }
}

///|
fn FunctionTemplate::argument_pattern(
  self : FunctionTemplate,
  i : Int32,
  positions : Array[(Int32, String?)?]?,
) -> Form {
  self.supplied_payload(i, positions).unwrap_or(self.params[i].1)
}

///|
fn PendingCall::argument_pattern(self : PendingCall, i : Int32) -> Form {
  self.template.argument_pattern(i, self.positions)
}

///|
fn PendingCall::next_argument(self : PendingCall) -> Int32 {
  self.operands.length() + self.deferred.length()
}

///|
priv enum SourceTarget {
  Token
  Argument(Int32, Bool)
  ArmPattern(Int32, Int32?)
  ArmBody(Int32)
  LambdaParameter(Int32, Bool)
}

///|
fn FunctionRegistry::token_location(
  self : FunctionRegistry,
  anchor : Form,
  target~ : SourceTarget = Token,
) -> (String, Int32, Int32, String)? {
  guard source_anchor(self.documents, anchor) is Some((doc, offset)) else {
    return None
  }
  let name = match anchor {
    Symbol(name) => name
    Keyword(name) => ":" + name
    _ => return None
  }
  let start = match target {
    Token => Some(offset)
    Argument(index, explicit) =>
      argument_offset(doc.source, offset, index, explicit)
    LambdaParameter(index, annotation) => {
      guard argument_offset(doc.source, offset, 0, false) is Some(open) else {
        return None
      }
      // Brackets synthesize the list head. In (list ...) it is written.
      let skip = if doc.source[open] == '(' { 1 } else { 0 }
      let binder = argument_offset(doc.source, open, index + skip, false)
      if annotation {
        binder.bind(at => argument_offset(doc.source, at, 1, false))
      } else {
        binder
      }
    }
    ArmBody(index) => {
      guard argument_offset(doc.source, offset, index + 1, false) is Some(open) else {
        return None
      }
      // An arm contains either (pattern body) or (pattern :when guard body).
      match argument_offset(doc.source, open, 3, false) {
        Some(at) => Some(at)
        None => argument_offset(doc.source, open, 1, false)
      }
    }
    ArmPattern(index, choice) =>
      pattern_offset(doc.source, offset, index, choice)
  }
  guard start is Some(offset) else { return None }
  let (line, column) = source_position(doc.source, offset)
  Some((doc.name, line, column, name))
}

///|
fn source_anchor(
  documents : Array[SourceDocument]?,
  anchor : Form,
) -> (SourceDocument, Int32)? {
  if documents is Some(docs) {
    for doc in docs {
      let anchors = if anchor is List(_) {
        doc.group_anchors
      } else {
        doc.anchors
      }
      for (original, offset) in anchors {
        if physical_equal(original, anchor) {
          return Some((doc, offset))
        }
      }
    }
  }
  None
}

///|
fn FunctionRegistry::unreachable_arm(
  self : FunctionRegistry,
  head : Form,
  index : Int32,
  choice~ : Int32? = None,
) -> CompileError {
  match self.token_location(head, target=ArmPattern(index, choice)) {
    Some((doc, line, column, _)) => UnreachablePatternAt(doc, line, column)
    None => UnreachablePattern
  }
}

///|
fn FunctionRegistry::unreachable_choice(
  self : FunctionRegistry,
  head : Form,
  arm : Int32,
  index : Int32,
  count : Int32,
) -> CompileError {
  self.unreachable_arm(
    head,
    arm,
    choice=if count > 1 { Some(index) } else { None },
  )
}

///|
fn FunctionRegistry::unreachable_nested_choice(
  self : FunctionRegistry,
  marker : Form?,
  index : Int32,
) -> CompileError {
  if marker is Some(head) &&
    self.token_location(head, target=Argument(index, false))
    is Some((doc, line, column, _)) {
    UnreachablePatternAt(doc, line, column)
  } else {
    UnreachablePattern
  }
}

///|
fn Scope::unbound_name(
  self : Scope,
  symbol : Form,
  usage~ : NameUse = ValueUse,
) -> CompileError {
  match self.registry.token_location(symbol) {
    Some((doc, line, column, name)) =>
      UnboundNameAt(doc, line, column, name, self.local_suggestion(name, usage))
    None => UnknownExpression
  }
}

///|
fn FunctionRegistry::call_arity(
  self : FunctionRegistry,
  callee : Form,
  resolved : String,
  expected : Int32,
  actual : Int32,
  type_arguments~ : Bool = false,
) -> CompileError {
  match self.token_location(callee) {
    Some((doc, line, column, name)) =>
      CallArityAt(doc, line, column, name, expected, actual, type_arguments~)
    None => WrongArity(resolved, expected)
  }
}

///|
fn FunctionRegistry::argument_mismatch(
  self : FunctionRegistry,
  head : Form,
  index : Int32,
  expected : ValueType,
  actual : ValueType,
  fallback : CompileError,
  explicit~ : Bool = false,
  leading~ : Int32 = 0,
  position~ : (Int32, String?)? = None,
) -> CompileError {
  let (at, label) = position.unwrap_or((index + leading, None))
  match self.token_location(head, target=Argument(at, explicit)) {
    Some((doc, line, column, name)) => {
      let want = self.privacy.local_type_name(doc, expected.name())
      let got = self.privacy.local_type_name(doc, actual.name())
      match label {
        Some(label) =>
          LabeledArgumentTypeAt(doc, line, column, name, label, want, got)
        None => ArgumentTypeAt(doc, line, column, name, index + 1, want, got)
      }
    }
    None => fallback
  }
}

///|
fn Scope::predict_call_result(
  self : Scope,
  template : FunctionTemplate,
  expected : ValueType,
  native : NativeApply?,
  error_only~ : Bool = false,
) -> Map[String, ValueType] raise CompileError {
  let predicted : Map[String, ValueType] = Map([])
  try {
    // A type parameter can stand for an entire result vector, including
    // unit or a pair suffix. Match the original callback against the
    // residual signature with the supplied inputs left open.
    if !error_only &&
      native is Some({ operation: "cont/bind", args, values, .. }) &&
      expected is (Continuation(i, _) | Nullable(Continuation(i, _))) {
      let parts : Array[ValueType?] = Array::make(args.length(), None)
      for ty in self.records.native_signatures[i] {
        parts.push(Some(ty))
      }
      return self.reference_bindings(
        self.registry.templates[template.name],
        { parts, slots: [], },
        values,
      )
    }
    self.records.unify_argument(
      template.result,
      expected,
      template.type_params,
      predicted,
      error_only~,
    )
  } catch {
    TypeMismatch(_, _)
    | ExpectedArray(_)
    | ExpectedNullable(_)
    | ExpectedCallable(_)
    | WrongArity(_, _) => predicted.clear()
    error => raise error
  }
  predicted
}

///|
fn TypeEnv::share_nominal_result(
  self : TypeEnv,
  hint : CallbackResultHint,
  evidence : Map[String, Map[String, ValueType]],
) -> Unit raise CompileError {
  guard hint.pattern is List([Symbol(owner), .. parts]) &&
    evidence.get(owner) is Some(slots) else {
    return
  }
  let template = self.template_for(owner, parts.length())
  for i, name in template.params {
    if slots.get(name) is Some(ty) &&
      !parts[i].parameters_bound(hint.params, hint.bindings) {
      self.unify_argument(parts[i], ty, hint.params, hint.bindings)
    }
  }
}

///|
fn TypeEnv::callback_result_hint(
  self : TypeEnv,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
) -> CallbackResultHint? raise CompileError {
  guard self.expand_outer_aliases(pattern, params)
    is List([Symbol("->"), .. parts]) &&
    parts.last() is Some(output) else {
    return None
  }
  let result = self.expand_outer_aliases(output, params)
  if result.parameters_bound(params, bindings) {
    return None
  }
  match result {
    Symbol(name) if name != "_" && params.contains(name) => ()
    List([Symbol("array/T"), _]) => ()
    List([Symbol(owner), ..]) if self.templates.contains(owner) => ()
    _ => return None
  }
  Some({ pattern: result, params, bindings, })
}

///|
fn Form::may_infer_callback_result(self : Form) -> Bool {
  self is List([Symbol("cont/new"), _]) ||
  self is List([Symbol("lambda"), _, _]) ||
  (
    self is List([Symbol("lambda"), _, result, _]) &&
    result.first_type_hole() is Some(_)
  ) ||
  self.carries_arm_hint()
}

///|
/// A later argument can supply an open slot. Keep earlier callbacks in
/// the same group when their result slots overlap with this callback.
fn TypeEnv::shares_callback_result(
  self : TypeEnv,
  args : ArrayView[Form],
  i : Int32,
  params : Array[String],
  bindings : Map[String, ValueType],
  pattern : (Int32) -> Form,
) -> Bool raise CompileError {
  let current = pattern(i)
  let shared = match self.callback_result_hint(current, params, bindings) {
    Some(hint) => hint.pattern
    // A choice of native references may need either an input or a result
    // from a later operand. Keep its condition and arms together.
    None if (
        args[i].carries_arm_hint() || args[i] is List([Symbol("cont/new"), _])
      ) &&
      !current.parameters_bound(params, bindings) &&
      self.expand_outer_aliases(current, params)
      is List([Symbol("FnRef" | "cont/T"), ..]) => current
    None => return false
  }
  for param in params {
    if shared.parameters_bound([param], bindings) {
      continue
    }
    for j, arg in args {
      if (j > i || (j < i && arg.may_infer_callback_result())) &&
        !pattern(j).parameters_bound([param], bindings) {
        return true
      }
    }
  }
  false
}

///|
fn Scope::shares_callback_result(
  self : Scope,
  call : PendingCall,
  i : Int32,
) -> Bool raise CompileError {
  call.args[i].may_infer_callback_result() &&
  self.records.shares_callback_result(
    call.args,
    i,
    call.template.type_params,
    call.contextual,
    j => call.argument_pattern(j),
  )
}

///|
/// Collect partial outputs only after ordinary arguments have supplied
/// callback inputs. Each body keeps its own inference and capture context.
fn Scope::prepare_callback(
  self : Scope,
  arg : Form,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  written~ : ArrayView[Form]?,
  partial~ : Map[String, RecordHint]? = None,
) -> DeferredArgument? raise CompileError {
  guard arg.may_infer_callback_result() &&
    self.records.callback_hints(pattern, params, bindings) is Some(signature) else {
    return None
  }
  let hint = self.records.callback_result_hint(pattern, params, bindings)
  // Check choices in their real scopes even when some inputs are open.
  // Only unresolved lambda bodies wait for another operand.
  let open_choice = arg.carries_arm_hint() &&
    signature is [.. inputs, _] &&
    inputs.any(input => input is None)
  if !open_choice &&
    (
      hint is None ||
      self.operand_needs_context(
        arg,
        pattern,
        params,
        bindings,
        written~,
        partial~,
      )
    ) {
    return None
  }
  let context = ArmContext::new(None, None, callback=Some((signature, hint)))
  Some(PendingBranch(context, context.check_arm(self, arg)))
}

///|
/// Refresh an already checked choice when another argument supplies a
/// missing input. Keep the scopes, captures and checked prefixes intact.
fn ArmContext::callback_ready(
  self : ArmContext,
  scope : Scope,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
) -> Bool raise CompileError {
  guard self.callback is Some((signature, result_hint)) else { return false }
  if signature.any(ty => ty is None) &&
    scope.records.callback_hints(pattern, params, bindings) is Some(current) {
    for i, ty in current {
      if signature[i] is None {
        signature[i] = ty
      }
    }
  }
  guard self.siblings is Some(group) else {
    return signature.all(ty => ty is Some(_))
  }
  if group.inputs is None && group.annotations is Some(slots) {
    for i, ty in slots {
      if ty is None {
        slots[i] = signature[i]
      }
    }
    if slots.all(ty => ty is Some(_)) {
      group.inputs = Some(slots.map(ty => ty.unwrap()))
    }
  }
  group.inputs is Some(_) &&
  (
    result_hint is None ||
    signature.last() is Some(Some(_)) ||
    group.results.array_hint is Some(_) ||
    group.results.branch_result_hint(scope) is Some(_)
  )
}

///|
fn PendingCall::prepare_callbacks(
  self : PendingCall,
) -> Unit raise CompileError {
  if self.deferred.length() < 2 {
    return
  }
  for index, entry in self.deferred {
    let (i, arg) = entry
    if arg is ContextualOperand(scope) &&
      scope.prepare_callback(
        self.args[i],
        self.argument_pattern(i),
        self.template.type_params,
        self.contextual,
        written=self.operand_hints,
      )
      is Some(pending) {
      self.deferred[index] = (i, pending)
    }
  }
}

///|
fn Scope::operand_needs_sibling(
  self : Scope,
  call : PendingCall,
  i : Int32,
) -> Bool raise CompileError {
  self.operand_needs_context(
    call.args[i],
    call.argument_pattern(i),
    call.template.type_params,
    call.contextual,
    written=call.operand_hints,
  )
}

///|
// Native references use function_key directly and always name declarations.
// A generic alias inside a lambda is resolved without a runtime capture.
fn Scope::call_template(
  self : Scope,
  written : String,
  resolved : String,
) -> FunctionTemplate? raise CompileError {
  if self.local_binding(written) is Some(GenericAlias(template, _)) {
    return Some(template)
  }
  self.registry.templates.get(self.function_key(resolved))
}

///|
fn Scope::named_callback(
  self : Scope,
  name : String,
) -> FunctionTemplate? raise CompileError {
  guard self.visible_call_name(name) is Some(resolved) &&
    self.lexical_value(name) is None &&
    self.call_template(name, resolved) is Some(template) else {
    return None
  }
  Some(template)
}

///|
fn Scope::generic_callback(
  self : Scope,
  name : String,
) -> FunctionTemplate? raise CompileError {
  guard self.named_callback(name) is Some(template) &&
    !template.type_params.is_empty() else {
    return None
  }
  Some(template)
}

///|
fn Scope::operand_needs_context(
  self : Scope,
  arg : Form,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  partial~ : Map[String, RecordHint]? = None,
  written~ : ArrayView[Form]? = None,
) -> Bool raise CompileError {
  if nested_operand_hint(pattern, params, bindings, written) is Some(slot) {
    return self.operand_needs_context(arg, slot, ["_"], self.decl.bindings)
  }
  if !self.registry.privacy.projections.is_empty() &&
    pattern.contains_projection() &&
    !pattern.parameters_bound(params, bindings) {
    return true
  }
  // Inspect only the tail for context. The sequence checker owns the
  // prefix, including any exits, when the whole operand is checked.
  let mut tail = arg
  while tail is List([Symbol("do"), .., last]) {
    tail = last
  }
  let arg = tail
  if arg is List([Symbol("array/repeat"), seed, _]) &&
    !pattern.parameters_bound(params, bindings) {
    // Only defer when the seed itself needs evidence. A concrete seed
    // can supply the missing type for a different argument.
    return self.operand_needs_context(seed, Symbol("_"), ["_"], Map([]))
  }
  if arg is List([Symbol("variant/fn"), owner, _]) &&
    (
      owner.first_type_hole() is Some(_) ||
      (
        owner is Symbol(name) &&
        (
          self.records.templates.contains(name) ||
          self.records.aliases.contains(name)
        )
      )
    ) {
    return !pattern.parameters_bound(params, bindings)
  }
  if arg.needs_enum_owner() {
    return !pattern.parameters_bound(params, bindings)
  }
  if arg is List([Symbol("array/literal"), element]) &&
    element.first_type_hole() is Some(_) {
    return !pattern.parameters_bound(params, bindings)
  }
  if arg is List([Symbol("new"), List([Keyword("fields"), ..])]) {
    return self.records.argument_hint(pattern, params, bindings) is None &&
      self.records.partial_record_hint(pattern, params, bindings, partial~)
      is None
  }
  if arg.carries_arm_hint() &&
    !pattern.parameters_bound(params, bindings) &&
    self.records.callback_hints(pattern, params, bindings) is Some(signature) {
    // The output may be inferred from the branches once the inputs are known.
    return signature is [.. inputs, _] && inputs.any(input => input is None)
  }
  // A continuation and its underlying callback share the same signature.
  let arg = match arg {
    List([Symbol("cont/new"), List([Symbol("ref/nullable"), source])])
    | List([Symbol("cont/new"), source]) => source
    _ => arg
  }
  // Outer generic bindings can outnumber the holes in the operand pattern.
  // Only bindings for parameters used by the pattern supply evidence.
  guard (
      arg is Symbol(_) ||
      arg is List([Symbol("lambda" | "ref/func" | "ref/values"), ..])
    ) &&
    !pattern.parameters_bound(params, bindings) else {
    return false
  }
  if arg is List([Symbol("ref/func" | "ref/values" as kind), Symbol(name)]) {
    guard self.visible_call_name(name) is Some(resolved) &&
      self.registry.templates.get(self.function_key(resolved)) is Some(template) &&
      !template.type_params.is_empty() else {
      return false
    }
    guard self.records.native_hints(pattern, params, bindings) is Some(hints) else {
      return true
    }
    let inferred = self.reference_bindings(
      template,
      hints,
      kind == "ref/values",
    )
    return inferred.length() < template.type_params.length()
  }
  if arg is Symbol(name) {
    guard self.generic_callback(name) is Some(template) else { return false }
    let signature = self.records.callback_hints(pattern, params, bindings)
    let bindings = self.records.callback_bindings(template, name, signature)
    return bindings.length() < template.type_params.length()
  }
  guard arg is List([Symbol("lambda"), List([Symbol("list"), .. args]), ..]) else {
    return false
  }
  let signature = self.records.callback_hints(pattern, params, bindings)
  if signature is Some(parts) && parts.length() != args.length() + 1 {
    return false
  }
  for j, arg in args {
    if arg.needs_lambda_input() {
      if signature is Some(parts) && parts[j] is Some(_) {
        continue
      }
      return true
    }
  }
  false
}

///|
fn Scope::call_operand(
  self : Scope,
  call : PendingCall,
  i : Int32,
) -> CheckStep raise CompileError {
  // Only an omitted slot may use the declaration's constructor access.
  // The caller still determines the concrete generic instance.
  let first = call.template.params.length() - call.template.defaults.length()
  if i >= first &&
    call.positions is Some(positions) &&
    positions[i] is None &&
    call.template.defaults[i - first] is Variant(_, tag) {
    let ty = self.records.resolve_type(
      call.argument_pattern(i),
      call.contextual,
    )
    return Done(default_variant(ty, tag))
  }
  // An empty copy source has no element evidence. As with array/copy,
  // borrow the destination only when the source still has no type.
  if call.args[i] is List([Symbol("array/literal"), Symbol("_")]) &&
    call.template.lambda_binding
    is Some({ copy_elements: Some((source, dest)), .. }) &&
    call.argument_pattern(i) is List([Symbol("array/T"), element]) &&
    element == source &&
    !source.parameters_bound(call.template.type_params, call.contextual) &&
    self.records.argument_hint(dest, call.template.type_params, call.contextual)
    is Some(ty) {
    return Expression(call.args[i], Some(self.records.array_type(ty)))
  }
  self.generic_operand_step(
    call.args[i],
    call.argument_pattern(i),
    call.template.type_params,
    call.contextual,
    written=call.operand_hints,
  )
}

///|
fn parameter_error(
  documents : Array[SourceDocument]?,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(documents, token) {
    Some((file, line, column)) =>
      ParameterDefaultAt(file, line, column, message)
    None => InvalidParameterDefault(message)
  }
}

///|
fn default_variant(
  ty : ValueType,
  tag : Int32,
) -> CheckedExpr raise CompileError {
  guard ty is EnumType(index, _) else { raise ExpectedEnum(ty.name()) }
  construct_variant(ty, index, tag, [])
}

///|
fn TypeEnv::default_variant_tag(
  self : TypeEnv,
  documents : Array[SourceDocument]?,
  declaring_owner : String,
  params : Array[String],
  label : String,
  ty : Form,
  marker : Form,
  case_name : String,
) -> Int32 raise CompileError {
  self.validate_annotation(ty, params)
  fn missing(candidates : Iter[String]) -> CompileError {
    let message = "unknown case '\{case_name}' in default for '\{label}'"
    let diagnostic = match unique_suggestion(case_name, candidates) {
      Some(candidate) => "\{message}. Did you mean '\{candidate}'?"
      None => message
    }
    parameter_error(documents, marker, diagnostic)
  }
  let (tag, empty) = match self.expand_outer_aliases(ty, params) {
    Symbol(name) as annotation if !params.contains(name) &&
      self.parse_type(annotation) is EnumType(index, name) => {
      let def = self.enums[index]
      let owner = def.source_name(name)
      if self.privacy.outside_opaque_owner(declaring_owner, owner) {
        raise OpaqueEnum(owner)
      }
      guard def.tags.get(case_name) is Some(tag) else {
        raise missing(
          def.cases.iter().filter(c => c.payload.is_empty()).map(c => c.label),
        )
      }
      (tag, def.cases[tag].payload.is_empty())
    }
    List([Symbol(name), ..]) if self.templates.get(name) is Some(template) &&
      !template.is_record => {
      if self.privacy.outside_opaque_owner(declaring_owner, name) {
        raise OpaqueEnum(name)
      }
      guard template.members.search_by(item => item.label == case_name)
        is Some(tag) else {
        raise missing(
          template.members
          .iter()
          .filter(m => m.annotations.is_empty())
          .map(m => m.label),
        )
      }
      (tag, template.members[tag].annotations.is_empty())
    }
    _ =>
      raise parameter_error(
        documents,
        marker,
        "variant default for '\{label}' needs an enum type",
      )
  }
  guard empty else {
    raise parameter_error(
      documents,
      marker,
      "case '\{case_name}' in default for '\{label}' requires a payload",
    )
  }
  tag
}

///|
fn TypeEnv::check_literal_default(
  self : TypeEnv,
  documents : Array[SourceDocument]?,
  type_params : Array[String],
  label : String,
  ty : Form,
  marker : Form,
  value : Form,
) -> Unit raise CompileError {
  // An empty literal needs only the array shape. The caller supplies the
  // element type when checking the inserted expression at each omission.
  if value is List([Symbol("array/literal"), Symbol("_")]) {
    self.validate_annotation(ty, type_params)
    guard self.expand_outer_aliases(ty, type_params)
      is List([Symbol("array/T"), _]) else {
      raise parameter_error(
        documents,
        marker,
        "empty array default for '\{label}' needs an array type",
      )
    }
    return
  }
  let bindings : Map[String, ValueType] = Map([])
  guard ty.parameters_bound(type_params, bindings) else {
    raise parameter_error(
      documents,
      marker,
      "default for '\{label}' needs a concrete type",
    )
  }
  let expected = self.resolve_type(ty, bindings)
  let actual = literal_evidence_type(value) catch {
    InvalidParameter =>
      raise parameter_error(
        documents,
        marker,
        "default for '\{label}' must be a literal",
      )
    _ =>
      raise parameter_error(
        documents,
        marker,
        "invalid literal default for '\{label}'",
      )
  }
  if actual != expected {
    raise parameter_error(
      documents,
      marker,
      "default for '\{label}' expects \{expected.name()}, got \{actual.name()}",
    )
  }
}

///|
/// Check a default or a sibling literal without interning strings or emitting instructions.
fn literal_evidence_type(value : Form) -> ValueType raise CompileError {
  match value {
    Number(n) => {
      ignore(i32_literal(n))
      I32
    }
    Boolean(_) => BoolType
    Text(_) => TextType
    List([]) => UnitType
    List([Symbol("i64/literal"), .. args]) => {
      ignore(read_i64_literal(args))
      I64
    }
    List([Symbol("f32/literal" | "f64/literal" as op), .. args]) => {
      ignore(float_constant(op, args))
      if op == "f32/literal" {
        F32
      } else {
        F64
      }
    }
    List([Symbol("v128/literal"), .. args]) => {
      ignore(v128_constant(args))
      V128
    }
    _ => raise InvalidParameter
  }
}

///|
fn omitted_option() -> Form {
  List([Symbol("variant"), Symbol("option/T"), Symbol("None")])
}

///|
fn FunctionRegistry::label_error(
  self : FunctionRegistry,
  callee : Form,
  target : SourceTarget,
  message : String,
) -> CompileError {
  if self.token_location(callee, target~) is Some((doc, line, column, name)) {
    return ArgumentLabelAt(doc, line, column, name, message)
  }
  InvalidArgumentLabel(message)
}

///|
/// Check in parameter order. Retain source indices for diagnostics and a
/// permutation only when the written expressions actually change order.
fn FunctionRegistry::call_operands(
  self : FunctionRegistry,
  template : FunctionTemplate,
  callee : Form,
  explicit : Bool,
  args : ArrayView[Form],
) -> (ArrayView[Form], Array[(Int32, String?)?]?, Array[Int32]?) raise CompileError {
  let total = template.params.length()
  let required = total - template.defaults.length()
  guard (args.length() < total && !template.defaults.is_empty()) ||
    args.any(arg => arg is Keyword(_)) else {
    return (args, None, None)
  }
  let positions : Array[(Int32, String?)?] = Array::make(total, None)
  let order = []
  let mut cursor = 0
  let mut at = 0
  let mut reordered = false
  let mut labeled = false
  let mut labels : Map[String, Int32]? = None
  while at < args.length() {
    let mut written_label = None
    if args[at] is Keyword(label) {
      labeled = true
      written_label = Some(label)
      if at + 1 == args.length() || args[at + 1] is Keyword(_) {
        raise self.label_error(
          callee,
          Argument(at, explicit),
          "missing value for :\{label}",
        )
      }
      let target = if template.keyword is Null || label == "_" {
        total
      } else if cursor < total &&
        template.params[cursor].0 is Symbol(name) &&
        name == label {
        cursor
      } else {
        let indices = match labels {
          Some(indices) => indices
          None => {
            let indices : Map[String, Int32] = Map([])
            for i, param in template.params {
              if param.0 is Symbol(name) && name != "_" {
                indices[name] = i
              }
            }
            labels = Some(indices)
            indices
          }
        }
        indices.get(label).unwrap_or(total)
      }
      if target == total {
        raise self.label_error(
          callee,
          Argument(at, explicit),
          "unknown argument label :\{label}",
        )
      }
      if positions[target] is Some(_) {
        raise self.label_error(
          callee,
          Argument(at, explicit),
          "argument :\{label} supplied twice",
        )
      }
      reordered = reordered || target < cursor
      cursor = target
      at += 1
    } else if cursor >= total || positions[cursor] is Some(_) {
      raise self.label_error(
        callee,
        Argument(at, explicit),
        "expected a labeled argument",
      )
    }
    order.push(cursor)
    positions[cursor] = Some((at, written_label))
    cursor += 1
    at += 1
  }
  let values = []
  for i, pos in positions {
    match pos {
      Some((token, _)) => values.push(args[token])
      None if i >= required => {
        values.push(
          match template.defaults[i - required] {
            Literal(value) | Variant(value, _) => value
            Optional(_) => omitted_option()
          },
        )
        if reordered {
          order.push(i)
        }
      }
      None => {
        if labeled {
          // A later parameter can skip this slot. If the caller stopped
          // early, there is no offending keyword, so point to the callee.
          let target : SourceTarget = for index in order {
            if index > i && positions[index] is Some((token, Some(_))) {
              break Argument(token - 1, explicit)
            }
          } nobreak {
            Token
          }
          let missing = match template.params[i].0 {
            Symbol(name) if name != "_" => ":\{name}"
            _ => "\{i + 1}"
          }
          raise self.label_error(
            callee,
            target,
            "missing required argument \{missing}",
          )
        }
        // Let begin_call issue the ordinary arity diagnostic.
        return (values[:], None, None)
      }
    }
  }
  (values[:], Some(positions), if reordered { Some(order) } else { None })
}

///|
fn Scope::begin_call(
  self : Scope,
  name : String,
  callee : Form,
  explicit : ArrayView[Form]?,
  args : ArrayView[Form],
  hint~ : ValueType?,
  propagated_result~ : ValueType? = None,
) -> CheckStep raise CompileError {
  let written = match callee {
    Symbol(token) => token
    _ => name
  }
  if name == "text/format" && explicit is None {
    return Done(self.format_text(callee, args))
  }
  guard self.call_template(written, name) is Some(template) else {
    raise self.unbound_name(
      callee,
      usage=if explicit is Some(args) && !args.is_empty() {
        GenericCallUse
      } else {
        CallUse
      },
    )
  }
  self.observe_reference(callee, written, function=template.keyword)
  let (args, positions, evaluation_order) = self.registry.call_operands(
    template,
    callee,
    explicit is Some(_),
    args,
  )
  guard args.length() == template.params.length() else {
    if !template.defaults.is_empty() {
      let total = template.params.length()
      let minimum = total - template.defaults.length()
      if self.registry.token_location(callee)
        is Some((file, line, column, symbol)) {
        raise CallArityRangeAt(
          file,
          line,
          column,
          symbol,
          minimum,
          total,
          args.length(),
        )
      }
      raise WrongArity(
        name,
        if args.length() < minimum {
          minimum
        } else {
          total
        },
      )
    }
    raise self.registry.call_arity(
      callee,
      name,
      template.params.length(),
      args.length(),
    )
  }
  self.prepare_call(
    template,
    callee,
    args,
    hint~,
    propagated_result~,
    explicit~,
    positions~,
    evaluation_order~,
  )
}

///|
// Resolve the explicit reference as a declaration even when shadowed by
// a local. The normal path still handles non-generic and computed callees.
fn Scope::immediate_native_call(
  self : Scope,
  head : Form,
  source : Form,
  args : ArrayView[Form],
  hint : ValueType?,
  propagated_result : ValueType?,
  operation~ : String,
) -> CheckStep? raise CompileError {
  // Widening a named reference cannot introduce null. Only cont.new
  // accepts this wrapper. A computed reference takes the ordinary path.
  let source = match source {
    List([Symbol(wrapper), inner]) if operation != "apply" &&
      self.visible_call_name(wrapper) is Some("ref/nullable") => inner
    _ => source
  }
  guard source is List([Symbol(op), Symbol(name) as token]) &&
    self.visible_call_name(op) is Some("ref/func" | "ref/values" as kind) &&
    self.visible_call_name(name) is Some(resolved) &&
    self.registry.templates.get(self.function_key(resolved)) is Some(template) &&
    !template.type_params.is_empty() else {
    return None
  }
  self.observe_reference(token, name, function=template.keyword, explicit=true)
  let inputs = if operation == "cont/resume" {
    args[:resume_operand_count(args)]
  } else {
    args
  }
  let native : NativeApply = {
    head,
    values: kind == "ref/values",
    operation,
    args,
  }
  Some(
    self.apply_template(
      head,
      token,
      template,
      inputs,
      hint,
      propagated_result,
      native=Some(native),
    ),
  )
}

///|
/// Callbacks use the positional signature, including declared option
/// types. Explicit references invoke the selected native entry.
fn Scope::apply_template(
  self : Scope,
  head : Form,
  token : Form,
  template : FunctionTemplate,
  args : ArrayView[Form],
  hint : ValueType?,
  propagated_result : ValueType?,
  native~ : NativeApply? = None,
) -> CheckStep raise CompileError {
  let binding = native is Some({ operation: "cont/bind", .. })
  guard args.length() == template.params.length() ||
    (binding && args.length() < template.params.length()) else {
    raise self.registry.call_arity(
      head,
      native.map(site => site.operation).unwrap_or("apply"),
      template.params.length(),
      args.length(),
    )
  }
  // Infer a bind as a call returning the residual continuation. Only this
  // temporary pattern changes. Specialization uses the original declaration.
  let result = match native {
    Some({ operation: "cont/bind", values, .. }) =>
      self.records.bound_result(template, args.length(), values)
    _ => template.result
  }
  self.prepare_call(
    { ..template, defaults: [], result, },
    token,
    args,
    hint~,
    propagated_result~,
    native_apply=native,
  )
}

///|
fn Scope::bind_call_types(
  self : Scope,
  template : FunctionTemplate,
  callee : Form,
  explicit : ArrayView[Form]?,
  bindings : Map[String, ValueType],
) -> Unit raise CompileError {
  if explicit is Some(types) && types.length() != template.type_params.length() {
    raise self.registry.call_arity(
      callee,
      template.name,
      template.type_params.length(),
      types.length(),
      type_arguments=true,
    )
  }
  if explicit is Some(types) {
    for i, param in template.type_params {
      if types[i].first_type_hole() is None {
        bindings[param] = self.records.resolve_type(
          types[i],
          self.decl.bindings,
        )
      }
    }
  }
  self.records.infer_item_parameters(template, bindings)
}

///|
fn Scope::call_result_context(
  self : Scope,
  template : FunctionTemplate,
  bindings : Map[String, ValueType],
  hint : ValueType?,
  propagated_result : ValueType?,
  native~ : NativeApply? = None,
) -> Map[String, ValueType]? raise CompileError {
  // Result context guides operands while their actual types constrain the call.
  // A strict call may exit in an operand, so its declared result can be unused.
  let context = match hint {
    Some(_) => hint
    None => propagated_result
  }
  if bindings.length() < template.type_params.length() &&
    context is Some(expected) &&
    !template.result.parameters_bound(template.type_params, bindings) {
    let predicted = self.predict_call_result(
      template,
      expected,
      native,
      error_only=hint is None,
    )
    if predicted.is_empty() {
      None
    } else {
      // Result hints can fill holes but never override written arguments.
      for param, ty in bindings {
        predicted[param] = ty
      }
      self.records.infer_item_parameters(template, predicted)
      Some(predicted)
    }
  } else {
    None
  }
}

///|
/// Named calls have already expanded defaults and ordered labels. A named
/// function value in apply has the same inference rules but positional inputs.
fn Scope::prepare_call(
  self : Scope,
  template : FunctionTemplate,
  callee : Form,
  args : ArrayView[Form],
  hint~ : ValueType?,
  propagated_result~ : ValueType?,
  native_apply~ : NativeApply? = None,
  method_call~ : (String, ValueType, Array[CheckedExpr])? = None,
  explicit~ : ArrayView[Form]? = None,
  positions~ : Array[(Int32, String?)?]? = None,
  evaluation_order~ : Array[Int32]? = None,
) -> CheckStep raise CompileError {
  let (bindings, method_owner, operands) = match method_call {
    Some((owner, receiver, checked)) =>
      (self.records.method_bindings(owner, receiver), Some(owner), checked)
    None => (Map([]), None, [])
  }
  self.bind_call_types(template, callee, explicit, bindings)
  let prediction = self.call_result_context(
    template,
    bindings,
    hint,
    propagated_result,
    native=native_apply,
  )
  Call({
    method_owner,
    callee,
    native_apply,
    explicit,
    operand_hints: explicit,
    template,
    positions,
    evaluation_order,
    args,
    bindings,
    contextual: prediction.unwrap_or(bindings),
    predicted: prediction is Some(_),
    operands,
    deferred: [],
  })
}

///|
/// An earlier slot in a compound operand may have constrained a type even
/// when a later slot fails. Prefer that evidence to a predicted result.
fn PendingCall::refresh_context(self : PendingCall) -> Unit {
  if self.predicted {
    for param, ty in self.bindings {
      self.contextual[param] = ty
    }
  }
}

///|
/// A callback input may conflict before its result has been inferred.
/// Complete only the diagnostic signature from the supplied callback,
/// preserving every constraint already established by the call.
fn TypeEnv::diagnostic_argument_hint(
  self : TypeEnv,
  call : PendingCall,
  i : Int32,
  actual : ValueType,
) -> ValueType? raise CompileError {
  let pattern = call.argument_pattern(i)
  let params = call.template.type_params
  if !(actual is ClosureType(_, _)) ||
    pattern.parameters_bound(params, call.contextual) {
    return self.argument_hint(pattern, params, call.contextual)
  }
  let inferred = Map([])
  self.unify_argument(pattern, actual, params, inferred) catch {
    _ => return None
  }
  for name, ty in call.contextual {
    inferred[name] = ty
  }
  self.argument_hint(pattern, params, inferred)
}

///|
fn Scope::constrain_argument(
  self : Scope,
  call : PendingCall,
  i : Int32,
  operand : CheckedExpr,
) -> Unit raise CompileError {
  if !(operand.ty is Never(_)) {
    self.records.unify_argument(
      call.argument_pattern(i),
      operand.ty,
      call.template.type_params,
      call.bindings,
    ) catch {
      TypeMismatch(_, _)
      | ExpectedArray(_)
      | ExpectedNullable(_)
      | ExpectedCallable(_) as cause => {
        call.refresh_context()
        if self.registry.documents is Some(_) &&
          self.records.diagnostic_argument_hint(call, i, operand.ty)
          is Some(expected) {
          raise self.registry.argument_mismatch(
            call.native_apply.map(site => site.head).unwrap_or(call.callee),
            i,
            expected,
            operand.ty,
            cause,
            explicit=call.explicit is Some(_),
            leading=if call.native_apply is Some(_) ||
              call.template.keyword is Symbol("method/static") {
              1
            } else {
              0
            },
            position=match call.positions {
              Some(indices) => indices[i]
              None => None
            },
          )
        }
        // A different component may still be unknown. Check the written
        // constraints against this operand without inventing a complete
        // expected type or changing the call's inferred bindings.
        if self.registry.documents is Some(_) && call.explicit is Some(types) {
          let inferred = Map([])
          self.records.unify_argument(
            call.argument_pattern(i),
            operand.ty,
            call.template.type_params,
            inferred,
          ) catch {
            _ => raise cause
          }
          for j, param in call.template.type_params {
            if inferred.get(param) is Some(actual) && !(types[j] is Symbol("_")) {
              ignore(
                self.check_written_slot(types[j], actual, types[j], probe=None),
              ) catch {
                TypeArgumentMismatchAt(_, _, _, _, _, _) as mismatch =>
                  raise mismatch
                _ => ()
              }
            }
          }
        }
        raise cause
      }
      e => raise e
    }
    self.records.infer_item_parameters(call.template, call.bindings)
    call.refresh_context()
  }
}

///|
/// A deferred call can guide its siblings in an argument list or a record.
/// Share only evidence from its checked operands and explicit arguments.
fn Scope::sibling_slot(
  self : Scope,
  inner : PendingCall,
  pattern : Form,
  params : Array[String],
  known : Map[String, ValueType],
) -> Form? raise CompileError {
  guard pattern is List(_) &&
    !inner.bindings.is_empty() &&
    !pattern.parameters_bound(params, known) else {
    return None
  }
  Some(
    self.operand_annotation(
      inner.template.result,
      inner.template.type_params,
      inner.bindings,
      None,
    ),
  )
}

///|
fn Scope::defer_call(
  self : Scope,
  parent : PendingCall,
  inner : PendingCall,
) -> PendingCall raise CompileError {
  let i = parent.next_argument()
  parent.deferred.push((i, Factory(inner)))
  let pattern = parent.argument_pattern(i)
  guard self.sibling_slot(
      inner,
      pattern,
      parent.template.type_params,
      parent.contextual,
    )
    is Some(slot) else {
    return parent
  }
  self.predict_partial_call(parent, slot, target=pattern)
}

///|
/// Revisit the saved call with the components learned since it paused.
/// The argument expressions already checked remain in their original slots.
fn Scope::refine_factory(
  self : Scope,
  arg : DeferredArgument,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  written : ArrayView[Form]?,
) -> DeferredArgument raise CompileError {
  guard arg is Factory(inner) && pattern is List(_) else { return arg }
  let slot = self.operand_annotation(pattern, params, bindings, written)
  Factory(self.predict_partial_call(inner, slot))
}

///|
fn DeferredArgument::factory_ready(self : DeferredArgument) -> Bool {
  self is Factory(call) &&
  call.template.result.parameters_bound(
    call.template.type_params,
    call.contextual,
  )
}

///|
fn Scope::finish_expected_call(
  self : Scope,
  call : PendingCall,
  expected : ValueType?,
) -> CheckedExpr raise CompileError {
  if expected is Some(ty) {
    for
      param, predicted in self.predict_call_result(
        call.template,
        ty,
        call.native_apply,
      ) {
      if !call.contextual.contains(param) {
        call.contextual[param] = predicted
      }
    }
  }
  self.finish_call(call)
}

///|
fn Scope::finish_arguments(
  self : Scope,
  call : PendingCall,
) -> Array[CheckedExpr] raise CompileError {
  self.records.infer_item_parameters(call.template, call.contextual)
  call.prepare_callbacks()
  finish_deferred_operands(call.operands, call.deferred, (i, arg, force) => {
    let expected = self.records.argument_hint(
      call.argument_pattern(i),
      call.template.type_params,
      call.contextual,
    )
    let arg = if expected is None {
      self.refine_factory(
        arg,
        call.argument_pattern(i),
        call.template.type_params,
        call.contextual,
        call.operand_hints,
      )
    } else {
      arg
    }
    let complete = self.records.complete_record_bindings(
      arg,
      expected,
      call.argument_pattern(i),
      call.template.type_params,
      call.contextual,
    )
    if !force && !complete && !arg.factory_ready() {
      let wait = match arg {
        ContextualOperand(scope) => scope.operand_needs_sibling(call, i)
        PendingBranch(context, _) =>
          !context.callback_ready(
            self,
            call.argument_pattern(i),
            call.template.type_params,
            call.contextual,
          ) &&
          expected is None
        _ => expected is None
      }
      if wait {
        return None
      }
    }
    // If a checked receiver cannot supply its item, report the failed
    // obligation before blaming an unannotated callback. Contextual hints
    // may still be speculative, so only use the actual bindings here.
    if force && expected is None && !call.template.equalities.is_empty() {
      self.records.infer_item_parameters(
        call.template,
        call.bindings.copy(),
        checking=(self, call.callee),
      )
    }
    // The inserted marker belongs to a valid declaration. When inference
    // stalls, diagnose the missing type at the use site instead.
    if force &&
      expected is None &&
      call.positions is Some(positions) &&
      positions[i] is None &&
      (
        call.args[i] is List([Symbol("array/literal"), Symbol("_")]) ||
        call.args[i].needs_enum_owner()
      ) {
      ignore(
        self.function_type_arguments(
          call.template,
          call.contextual,
          call.callee,
          explicit=call.explicit,
        ),
      )
    }
    let value = match arg {
      PendingBranch(context, arm) => context.resolve(self, arm, expected~)
      Factory(inner) => self.finish_expected_call(inner, expected)
      PendingConstruction(ctor) =>
        self.finish_expected_constructor(ctor, expected)
      ContextualOperand(scope) => scope.run_check(scope.call_operand(call, i))
    }
    self.constrain_argument(call, i, value)
    Some(value)
  })
}

///|
fn[T] finish_deferred_operands(
  operands : Array[CheckedExpr],
  deferred : Array[(Int32, T)],
  check : (Int32, T, Bool) -> CheckedExpr? raise CompileError,
) -> Array[CheckedExpr] raise CompileError {
  guard !deferred.is_empty() else { return operands }
  let slots : Array[CheckedExpr?] = Array::make(
    operands.length() + deferred.length(),
    None,
  )
  let mut pending = deferred
  let mut stalled = false
  while !pending.is_empty() {
    let waiting = []
    for j, entry in pending {
      let (i, arg) = entry
      // An operand may supply another callback's input. If none can advance
      // inference, check the earliest unresolved operand for its diagnostic.
      match check(i, arg, stalled && j == 0) {
        Some(value) => slots[i] = Some(value)
        None => waiting.push(entry)
      }
    }
    stalled = waiting.length() == pending.length()
    pending = waiting
  }
  let mut ready = 0
  slots.map(slot => {
    match slot {
      Some(value) => value
      None => {
        let value = operands[ready]
        ready += 1
        value
      }
    }
  })
}

///|
fn TypeEnv::wrap_some(
  self : TypeEnv,
  ty : ValueType,
  value : CheckedExpr,
) -> CheckedExpr raise CompileError {
  guard ty is EnumType(index, _) &&
    self.enums[index].tags.get("Some") is Some(tag) else {
    raise InvalidParameter
  }
  construct_variant(ty, index, tag, [value])
}

///|
fn Scope::finish_call(
  self : Scope,
  call : PendingCall,
) -> CheckedExpr raise CompileError {
  let { template, contextual, .. } = call
  let operands = self.finish_arguments(call)
  let types = self.function_type_arguments(
    template,
    contextual,
    call.callee,
    explicit=call.explicit,
    record_dependency=call.method_owner is None,
  )
  if !self.registry.privacy.projections.is_empty() {
    self.check_projected_inputs(call, operands)
  }
  if call.native_apply is Some({ head, values, operation, args, }) {
    let reference = self.specialized_reference(
      call.callee,
      self.registry.templates[template.name],
      types,
      values~,
    )
    let continuation = operation != "apply"
    let invocation = self.prepare_apply(
      if continuation {
        self.new_continuation(reference)
      } else {
        reference
      },
      args,
      operation,
      head,
      leading=1,
      operands~,
      continuation~,
    )
    return invocation.finish(self)
  }
  let query = match self.registry.probe {
    Some(probe) if probe.answer is None &&
      physical_equal(probe.token, call.callee) => Some(probe)
    _ => None
  }
  if self.checking_template {
    if query is Some(probe) {
      probe.signature(self.registry, template.instantiate(types, self.records))
    }
    let ty = self.records.resolve_type(template.result, contextual)
    return strict_operation(ty, Plain(""), operands)
  }
  if call.method_owner is Some(owner) {
    if query is Some(probe) {
      probe.signature(self.registry, template.instantiate(types, self.records))
    }
    let count = self.records.traits[owner][template.name].params.length()
    return self.dispatch_method(
      owner,
      template.name,
      types[0],
      types[types.length() - count:].to_owned(),
      operands,
    )
  }
  let site = self.instruction_position(call.callee)
  if template.forwarding is Some(forwarding) {
    if query is Some(probe) {
      probe.signature(self.registry, template.instantiate(types, self.records))
    }
    let original = self.registry.templates[template.name]
    let idx = self.registry.specialize(original, types, self.records)
    let written = call.evaluation_order.unwrap_or(
      Array::makei(operands.length(), i => i),
    )
    // A strict call can exit while evaluating an input. Only the prefix
    // through that exit runs, even when that input fills several slots.
    if operands.any(value => value.ty is Never(_)) {
      return self.registry.direct_call(
        idx,
        written.map(i => operands[i]),
        site~,
      )
    }
    let mut cursor = 0
    let mut ordered = true
    for source in forwarding.sources {
      if source >= 0 {
        if cursor >= written.length() || written[cursor] != source {
          ordered = false
        }
        cursor += 1
      }
    }
    let stores = []
    // Reordering pure leaves is safe. Repeating a closure allocation is not.
    if !ordered &&
      (
        cursor != operands.length() ||
        self.registry.command_targets is None ||
        !operands.all(value => value.discardable_leaf())
      ) {
      for i in written {
        let value = operands[i]
        let slot = self.allocate_slot(value.ty)
        stores.push({ ty: UnitType, op: LocalSet(slot), operands: [value], })
        operands[i] = { ty: value.ty, op: LocalGet(slot), operands: [], }
      }
    }
    let operation = self.forward_call(
      original,
      idx,
      forwarding,
      operands,
      site~,
    )
    return if stores.is_empty() {
      operation
    } else {
      sequence_result(stores, None, operation)
    }
  }
  let idx = self.registry.specialize(template, types, self.records)
  if query is Some(probe) {
    probe.signature(self.registry, self.registry.functions[idx])
  }
  let first = template.params.length() - template.defaults.length()
  for i in first..<template.params.length() {
    if template.supplied_payload(i, call.positions) is Some(_) {
      let ty = self.registry.functions[idx].params[i].1
      operands[i] = self.records.wrap_some(ty, operands[i])
    }
  }
  if call.evaluation_order is Some(order) {
    let written = order.map(i => operands[i])
    return self.ordered_operation(
      self.registry.direct_call(idx, written, site~),
      order,
    )
  }
  if self.registry.command_targets is Some(_) &&
    template.name
    is ("option/value-or-else"
    | "option/or-else"
    | "result/value-or-else"
    | "result/or-else") &&
    self.lower_lazy_default(
      template.name,
      operands,
      self.registry.functions[idx].result,
    )
    is Some(simpler) {
    return simpler
  }
  self.registry.direct_call(idx, operands, site~)
}

///|
/// Both direct calls and closure adapters supply already evaluated inputs.
/// Construct omitted values and wrap optional payloads per invocation.
fn Scope::forward_call(
  self : Scope,
  original : FunctionTemplate,
  idx : Int32,
  forwarding : Forwarding,
  operands : Array[CheckedExpr],
  site~ : (Int32, Int32)? = None,
) -> CheckedExpr raise CompileError {
  let { sources, wrap_payloads, .. } = forwarding
  let first = original.params.length() - original.defaults.length()
  let actual = []
  for slot, source in sources {
    let ty = self.registry.functions[idx].params[slot].1
    if source < 0 {
      actual.push(
        match original.defaults[slot - first] {
          Literal(form) => self.check(form, hint=Some(ty))
          Variant(_, tag) => default_variant(ty, tag)
          Optional(_) => self.check(omitted_option(), hint=Some(ty))
        },
      )
    } else if wrap_payloads && original.supplied_payload(slot, None) is Some(_) {
      actual.push(self.records.wrap_some(ty, operands[source]))
    } else {
      actual.push(operands[source])
    }
  }
  self.registry.direct_call(idx, actual, site~)
}

///|
fn TypeEnv::infer_forwarded_parameters(
  self : TypeEnv,
  template : FunctionTemplate,
  bindings : Map[String, ValueType],
) -> Unit raise CompileError {
  if template.forwarding is Some({ links, .. }) {
    for name, pattern in links {
      if self.argument_hint(pattern, template.type_params, bindings) is Some(ty) {
        if bindings.get(name) is Some(existing) {
          require_type(existing, ty)
        } else {
          bindings[name] = ty
        }
      }
    }
  }
}

///|
fn Scope::function_type_arguments(
  self : Scope,
  template : FunctionTemplate,
  bindings : Map[String, ValueType],
  callee : Form,
  explicit~ : ArrayView[Form]? = None,
  record_dependency~ : Bool = true,
) -> Array[ValueType] raise CompileError {
  self.records.infer_forwarded_parameters(template, bindings)
  if !template.equalities.is_empty() {
    self.records.infer_item_parameters(
      template,
      bindings,
      checking=(self, callee),
    )
  }
  let types = []
  for i, param in template.type_params {
    let inferred = bindings.get(param)
    let hole = match explicit {
      Some(args) => self.unresolved_slot(args[i], inferred)
      None => None
    }
    guard inferred is Some(ty) && hole is None else {
      if hole is None &&
        template.lambda_binding is Some({ source: NominalOwner(site), .. }) {
        raise self.registry.unresolved_constructor(
          site,
          i,
          site.written.map(tokens => tokens[i]),
        )
      }
      if hole is None &&
        template.lambda_binding is Some({ source: LambdaInputs(inputs), .. }) &&
        inputs[i] is Symbol(label) {
        if self.registry.token_location(inputs[i]) is Some((file, row, col, _)) {
          raise CannotInferLambdaParameterAt(file, row, col, label)
        }
        raise CannotInfer(label)
      }
      if self.registry.token_location(callee) is Some((doc, line, column, name)) {
        if hole is Some(token) &&
          self.registry.token_location(token) is Some((file, row, col, _)) {
          raise CannotInferTypeArgumentAt(file, row, col, name, param)
        }
        raise CannotInferTypeArgumentAt(doc, line, column, name, param)
      }
      raise CannotInfer(param)
    }
    if template.bounds.get(param) is Some(bounds) {
      for bound in bounds {
        self.require_impl(bound, ty, callee)
      }
    }
    types.push(ty)
  }
  // Check at use sites too. A symbolic body can be checked without ever
  // emitting the specialized array.copy instruction.
  if template.lambda_binding
    is Some({ copy_elements: Some((source, dest)), .. }) {
    let from = self.records.resolve_type(source, bindings)
    from.check_copy_into(self.records.resolve_type(dest, bindings))
  }
  self.records.require_equalities(template.equalities, bindings, callee)
  if self.checking_template && record_dependency {
    for i, ty in types {
      self.record_dependency(ty, (template.name, i), false)
    }
  }
  types
}

///|
fn FunctionRegistry::direct_call(
  self : FunctionRegistry,
  index : Int32,
  operands : Array[CheckedExpr],
  site~ : (Int32, Int32)? = None,
) -> CheckedExpr {
  let ty = self.functions[index].result
  if index < self.imported.length() && ty == UnitType {
    return strict_operation(ty, ImportedProcedure(index), operands)
  }
  if self.multi_result_imports.get(index) is Some(layout) {
    let normalize = self.normalizes_import(index)
    if normalize {
      self.host_entries.insert(index)
    }
    strict_operation(ty, ImportedPair(index, layout.heaps, normalize), operands)
  } else {
    let position = if index < self.imported.length() { None } else { site }
    strict_operation(ty, DirectCall(index, position), operands)
  }
}

///|
fn Scope::record_dependency(
  self : Scope,
  ty : ValueType,
  dest : ParamSlot,
  wrapped : Bool,
) -> Unit {
  match ty {
    Rigid(id) | Constrained(id, _) => {
      let params = self.registry.templates[self.decl.name].type_params
      for i, param in params {
        if param == id {
          let src = (self.decl.name, i)
          if self.registry.edges.get(src) is Some(next) {
            next.push(dest)
          } else {
            self.registry.edges[src] = [dest]
          }
          if wrapped {
            self.registry.growing.push((src, dest))
          }
          break
        }
      }
    }
    ResultVector(types) =>
      for t in types {
        self.record_dependency(t, dest, true)
      }
    Nullable(inner) => self.record_dependency(inner, dest, true)
    ArrayType(idx, _) =>
      self.record_dependency(self.records.array_elements[idx], dest, true)
    Continuation(idx, _) | NativeRef(idx, _) =>
      for part in self.records.native_signatures[idx] {
        self.record_dependency(part, dest, true)
      }
    ClosureType(idx, _) =>
      for part in self.records.signatures[idx] {
        self.record_dependency(part, dest, true)
      }
    EnumType(_, _) | Record(_, _) =>
      if self.records.application(ty) is Some((_, params)) {
        for param in params {
          self.record_dependency(param, dest, true)
        }
      }
    _ => ()
  }
}
