///|
fn is_inferred_helper(form : Form) -> Bool {
  form is List([Symbol("fn/private"), _, _, result, _]) &&
  result.first_type_hole() is Some(_)
}

///|
fn FunctionRegistry::result_annotation_error(
  self : FunctionRegistry,
  template : FunctionTemplate,
  hole~ : Form? = None,
) -> CompileError {
  let name = self.privacy.original.get(template.name).unwrap_or(template.name)
  let token = hole.unwrap_or(
    template.result.first_type_hole().unwrap_or(template.result),
  )
  if self.token_location(token) is Some((file, line, column, _)) {
    CannotInferFunctionResultAt(file, line, column, name)
  } else {
    CannotInfer(name + " result")
  }
}

///|
/// Rebuild the type structurally. Private names are internal symbols, and
/// concrete heap indices cannot cross into another type environment.
fn TypeEnv::result_annotation(
  self : TypeEnv,
  ty : ValueType,
  shadowed~ : Map[String, ValueType]? = None,
) -> Form {
  fn applied(head : String, args : Array[ValueType]) -> Form {
    List(
      [Symbol(head), ..args.map(arg => self.result_annotation(arg, shadowed~))],
    )
  }
  match ty {
    Nullable(inner) =>
      List([Symbol("Nullable"), self.result_annotation(inner, shadowed~)])
    ArrayType(i, _) =>
      List([
        Symbol("array/T"),
        self.result_annotation(self.array_elements[i], shadowed~),
      ])
    NativeRef(i, _) => applied("FnRef", self.native_signatures[i])
    Continuation(i, _) => applied("cont/T", self.native_signatures[i])
    ClosureType(i, _) => applied("->", self.signatures[i])
    Record(_, _) | EnumType(_, _) if self.application(ty) is Some((name, args)) =>
      applied(name, args)
    Rigid(name) => Symbol(name)
    other if shadowed is Some(names) && names.contains(other.name()) => {
      // A closed type passed through a parameter stays closed even if a
      // caller type variable has the same spelling.
      let key = "{closed-type}" + other.name()
      self.resolved_aliases[key] = other
      Symbol(key)
    }
    other => Symbol(other.name())
  }
}

///|
/// Use the callback checker for the same branch, return and propagation
/// rules as a lambda without an expected result. This scope is never emitted.
fn FunctionRegistry::infer_helper(
  self : FunctionRegistry,
  template : FunctionTemplate,
  records : TypeEnv,
  probe : TypeProbe?,
) -> (ValueType, Form) raise CompileError {
  // Only the parameters are fixed. The temporary declaration never
  // enters the registry, and a recursive call needs a written signature.
  let parameters = template.type_params.map(name => ValueType::Rigid(name))
  let owner = { ..template, result: Symbol("unit/T"), }.instantiate(
    parameters, records,
  )
  let scope = function_scope(owner, records, self, true)
  scope.returns.ty = None
  let prefix = scope.bind_callable_params(owner.params, 0)
  let result = if template.result is Symbol("_") {
    let raises = []
    let context = records.callable_result_context(None, raises)
    let arm = context.check_arm(scope, template.body)
    scope.infer_return_error(context, raises)
    let checked = context.resolve(scope, arm)
    scope.finish_callable_body(prefix, checked, None).ty
  } else {
    scope.infer_partial_result(template, prefix, probe)
  }
  let annotation = records.result_annotation(result)
  // A type parameter can shadow a concrete name. Never turn a concrete
  // result into a parameter when rebuilding a generic signature.
  if annotation.first_type_hole() is Some(_) ||
    (
      !parameters.is_empty() &&
      records.resolve_type(annotation, owner.bindings) != result
    ) {
    raise self.result_annotation_error(template)
  }
  (result, annotation)
}

///|
/// Resolve only dependencies encountered by normal lexical lookup. Retry
/// a caller after its missing signature is available, without recursing on
/// the host stack. Discard temporary bodies, specialization and heap indices.
fn resolve_private_results(
  forms : Array[Form],
  privacy : PrivateFunctions,
  documents : Array[SourceDocument]?,
  probe : TypeProbe?,
) -> Map[String, Form] raise CompileError {
  let records = TypeEnv::collect(forms, privacy)
  let (registry, _, _, _, _) = collect_functions(
    forms,
    records,
    privacy,
    documents,
    None,
    false,
    false,
  )
  for form in forms {
    if form is List([Symbol("export" | "export-values"), _, Symbol(key)]) &&
      registry.templates.get(key) is Some(template) &&
      template.result.first_type_hole() is Some(hole) {
      raise unknown_type_at_token(documents, hole, "_")
    }
  }
  ignore(collect_globals(forms, registry, records, declarations_only=true))
  records.collect_traits(forms, registry, symbolic=true)
  let annotations = Map([])
  let active : Set[String] = Set([])
  let pending = []
  for form in forms {
    guard form
      is List(
        [
          Symbol("fn/private"),
          Symbol(name)
          | List([Symbol(name), ..]),
          _,
          result,
          _,
        ],
      ) &&
      result.first_type_hole() is Some(_) else {
      continue
    }
    pending.push(name)
    while pending.last() is Some(key) {
      let template = registry.templates[key]
      if template.result.first_type_hole() is None {
        ignore(pending.pop())
        continue
      }
      active.insert(key)
      registry.waiting_for = None
      let (ty, annotation) = registry.infer_helper(template, records, probe) catch {
        CannotInfer("function result") if registry.waiting_for
          is Some(dependency) => {
          if active.contains(dependency) {
            raise registry.result_annotation_error(
              registry.templates[dependency],
            )
          }
          pending.push(dependency)
          continue
        }
        err => raise err
      }
      if probe is Some(query) && physical_equal(query.token, template.result) {
        query.answer = Some(privacy.local_type_name("", ty.name()))
      }
      let resolved = { ..template, result: annotation, }
      annotations[key] = annotation
      registry.templates[key] = resolved
      if resolved.type_params.is_empty() {
        ignore(registry.specialize(resolved, [], records))
      }
      active.remove(key)
      ignore(pending.pop())
    }
  }
  annotations
}

///|
/// Only structural annotations cross checks. Never keep a temporary type
/// index, checked expression, or token from the previous input.
priv struct InferredResults {
  sources : Array[(String, String)]
  annotations : Map[String, Form]
}

///|
fn infer_private_results(
  forms : Array[Form],
  privacy : PrivateFunctions,
  documents : Array[SourceDocument]?,
  probe : TypeProbe?,
  session : CompileSession?,
) -> Array[Form] raise CompileError {
  let annotations = match (session, documents, probe) {
    // Type queries observe the current underscore in its defining module.
    (Some(cache), Some(docs), None) =>
      if cache.inferred is Some(previous) &&
        signature_inputs_match(previous.sources, docs) {
        previous.annotations
      } else {
        let annotations = resolve_private_results(
          forms,
          privacy,
          documents,
          None,
        )
        cache.inferred = Some({
          sources: docs.map(doc => (doc.cache_name, doc.generic_check_source())),
          annotations,
        })
        annotations
      }
    _ => resolve_private_results(forms, privacy, documents, probe)
  }
  forms.map(form => {
    match form {
      List(
        [
          Symbol("fn/private") as keyword,
          Symbol(name)
          | List([Symbol(name), ..]) as head,
          params,
          _,
          body,
        ],
      ) if annotations.get(name) is Some(result) =>
        List([keyword, head, params, result, body])
      _ => form
    }
  })
}

///|
/// Each exit owns an operand buffer. Fill it after the other exits and
/// fallthrough have contributed their type arguments, before code generation.
priv struct PartialReturns {
  context : ArmContext
  exits : Array[(Scope, Form, InferredArm, Array[CheckedExpr])]
}

///|
fn PartialReturns::check_exit(
  self : PartialReturns,
  scope : Scope,
  head : Form,
  operand : Form,
) -> CheckedExpr raise CompileError {
  let arm = self.context.check_arm(scope, operand)
  if arm is Ready(value) && value.ty is Never(_) {
    return value
  }
  let operands = []
  self.exits.push((scope, head, arm, operands))
  { ty: Never(UnitType), op: scope.exit_instruction(ReturnValue), operands, }
}

///|
fn Scope::missing_result_slot(self : Scope, hole : Form) -> CompileError {
  if self.capture is Some(_) {
    if source_token_position(self.registry.documents, hole)
      is Some((file, line, column)) {
      return CannotInferLambdaResultAt(file, line, column)
    }
    return CannotInfer("lambda result")
  }
  self.registry.result_annotation_error(
    self.registry.templates[self.decl.name],
    hole=Some(hole),
  )
}

///|
fn Scope::with_partial_result(
  self : Scope,
  slot : Form,
  base : ArmContext,
) -> Scope raise CompileError {
  self.records.validate_annotation(slot, self.partial_params())
  let callback = match
    self.records.callback_hints(slot, ["_"], self.decl.bindings) {
    Some(parts) =>
      Some(
        (
          parts,
          self.records.callback_result_hint(slot, ["_"], self.decl.bindings),
        ),
      )
    None => None
  }
  let record = self.records.partial_record_hint(slot, ["_"], self.decl.bindings)
  self.records.collect_nominal_result(
    slot,
    ["_"],
    self.decl.bindings,
    base.nominal_arguments,
  )
  let context = {
    ..base,
    slot: Some(slot),
    record: if record is None {
      base.record
    } else {
      record
    },
    callback,
  }
  { ..self, partial_returns: Some({ context, exits: [], }), }
}

///|
fn Scope::resolve_partial_result(
  self : Scope,
  arm : InferredArm,
) -> CheckedExpr raise CompileError {
  guard self.partial_returns is Some({ context, exits, }) &&
    context.slot is Some(slot) else {
    abort("missing partial result")
  }
  try {
    for (site, head, exit, operands) in exits {
      let value = context.resolve(site, exit)
      site.observe_result(value.ty, Some((head, 0)))
      operands.push(value)
    }
    context.resolve(self, arm)
  } catch {
    err =>
      raise match self.missing_nominal_slot(context, slot, err) {
        Some(hole) => self.missing_result_slot(hole)
        None => err
      }
  }
}

///|
fn Scope::infer_partial_result(
  self : Scope,
  template : FunctionTemplate,
  prefix : Array[CheckedExpr],
  probe : TypeProbe?,
) -> ValueType raise CompileError {
  let slot = template.result
  let raises = []
  let scope = self.with_partial_result(
    slot,
    ArmContext::new(None, None, raises=Some(raises)),
  )
  let context = scope.partial_returns.unwrap().context
  let arm = context.check_arm(scope, template.body)
  scope.infer_return_error(context, raises)
  let checked = scope.resolve_partial_result(arm)
  let result = scope.finish_callable_body(prefix, checked, None).ty
  if self.unresolved_slot(slot, Some(result), probe~) is Some(hole) {
    raise self.registry.result_annotation_error(template, hole=Some(hole))
  }
  result
}
