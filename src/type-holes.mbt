///|
/// Calls, constructors, local bindings, lambda signatures, private results and ascriptions can carry partial types.
/// Keep the reader's token so diagnostics can point inside the annotation.
fn Form::first_type_hole(self : Form) -> Form? {
  match self {
    Symbol("_") => Some(self)
    List([_, .. parts]) => {
      for part in parts {
        if part.first_type_hole() is Some(found) {
          return Some(found)
        }
      }
      None
    }
    _ => None
  }
}

///|
/// Match a partial annotation against the type inferred for its entire slot.
/// Separate names let two underscores match different types.
/// Alias projection can leave a hole unconstrained when its parameter is unused.
fn Scope::unresolved_slot(
  self : Scope,
  slot : Form,
  inferred : ValueType?,
  probe~ : TypeProbe? = None,
) -> Form? raise CompileError {
  guard slot.first_type_hole() is Some(first) else { return None }
  guard inferred is Some(actual) else { return Some(first) }
  self.check_written_slot(slot, actual, first, probe~)
}

///|
/// Also check complete signatures when a later alias contributes a type.
fn Scope::check_written_slot(
  self : Scope,
  slot : Form,
  actual : ValueType,
  first : Form,
  probe~ : TypeProbe?,
) -> Form? raise CompileError {
  if slot is Symbol("_") {
    if probe is Some(query) &&
      query.answer is None &&
      physical_equal(query.token, slot) {
      query.answer = Some(
        self.registry.privacy.local_type_name(query.owner, actual.name()),
      )
    }
    return None
  }
  let holes = []
  let params = []
  let bindings = self.decl.bindings.copy()
  for name, _ in bindings {
    params.push(name)
  }
  fn name_holes(form : Form) -> Form {
    match form {
      Symbol("_") => {
        let key = "[]hole:\{holes.length()}"
        holes.push((key, form))
        params.push(key)
        Symbol(key)
      }
      List([head, .. parts]) => List([head, ..parts.map(name_holes)])
      _ => form
    }
  }
  let pattern = name_holes(slot)
  let cursor = if self.registry.documents is Some(_) {
    Some(SlotCursor::{ token: first, })
  } else {
    None
  }
  self.records.unify_argument(
    pattern,
    actual,
    params,
    bindings,
    trace=cursor.map(site => Written(site)),
  ) catch {
    error =>
      match cursor {
        Some(site) => raise self.registry.privacy.slot_error(site.token, error)
        None => raise error
      }
  }
  for (key, token) in holes {
    guard bindings.get(key) is Some(value) else { return Some(token) }
    if probe is Some(query) &&
      query.answer is None &&
      physical_equal(query.token, token) {
      query.answer = Some(
        self.registry.privacy.local_type_name(query.owner, value.name()),
      )
    }
  }
  require_type(actual, self.records.resolve_type(pattern, bindings))
  None
}

///|
/// A direct parameter can carry a partial callback signature or record owner.
/// Only query hints here.
/// Independent holes are unified after the operand supplies a complete type, in unresolved_slot.
fn nested_operand_hint(
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  written : ArrayView[Form]?,
) -> Form? {
  guard written is Some(args) &&
    pattern is Symbol(name) &&
    !bindings.contains(name) &&
    params.search(name) is Some(i) &&
    args[i] is List(_) &&
    args[i].first_type_hole() is Some(_) else {
    return None
  }
  Some(args[i])
}

///|
/// Track only the written side of unification.
/// Expanding the declaration behind an alias must not move the diagnostic into its defining module.
priv enum SlotTrace {
  Written(SlotCursor)
  Field(Form, String)
}

///|
priv struct SlotCursor {
  mut token : Form
}

///|
fn PrivateFunctions::slot_error(
  self : PrivateFunctions,
  token : Form,
  error : CompileError,
) -> CompileError {
  let (expected, actual) = match error {
    TypeMismatch(expected, actual) => (expected, actual)
    ExpectedArray(actual) => ("array/T", actual)
    ExpectedNullable(actual) => ("Nullable", actual)
    ExpectedCallable(actual) => ("a function", actual)
    _ => return error
  }
  let original = self.source_form(token)
  guard original is Symbol(written) &&
    source_token_position(self.documents, original)
    is Some((file, line, column)) else {
    return error
  }
  TypeArgumentMismatchAt(
    file,
    line,
    column,
    written,
    self.local_type_name(file, expected),
    self.local_type_name(file, actual),
  )
}

///|
/// Branch evidence can reject a field before a complete application exists.
/// Follow reordered aliases only on the error path.
/// Keep tokens written in the caller and blame the alias use for a type fixed by its definition.
fn TypeEnv::require_slot_type(
  self : TypeEnv,
  actual : ValueType,
  expected : ValueType,
  slot : Form?,
  owner : String,
  param : String,
) -> Unit raise CompileError {
  if actual == expected {
    return
  }
  let error = TypeMismatch(expected.name(), actual.name())
  guard slot is Some(List([head, ..]) as written) &&
    self.privacy.documents is Some(_) &&
    self.templates.get(owner) is Some(template) &&
    template.params.search(param) is Some(index) else {
    raise error
  }
  let expanded = self.expand_outer_aliases(written, ["_"])
  guard expanded is List([Symbol(name), .. parts]) &&
    name == owner &&
    index < parts.length() &&
    parts[index].first_type_hole() is None else {
    raise error
  }
  let site = SlotCursor::{ token: head, }
  fn written_here(form : Form) -> Bool {
    match form {
      List(items) => items.any(written_here)
      _ => physical_equal(form, site.token)
    }
  }
  // The nominal argument can itself be composite.
  // Locate the leaf mismatch without mutating the inference bindings shared by the branches.
  self.unify_argument(
    parts[index],
    actual,
    [],
    Map([]),
    trace=Some(Written(site)),
  ) catch {
    cause => {
      let token = if written_here(written) { site.token } else { head }
      let mismatch = match cause {
        TypeMismatch(_, _)
        | ExpectedArray(_)
        | ExpectedNullable(_)
        | ExpectedCallable(_) => cause
        _ => error
      }
      raise self.privacy.slot_error(token, mismatch)
    }
  }
  raise error
}

///|
fn Scope::partial_context(
  self : Scope,
  slot : Form,
) -> ArmContext raise CompileError {
  let record = self.records.partial_record_hint(slot, ["_"], self.decl.bindings)
  let context = ArmContext::new(None, None, record~, slot=Some(slot))
  if record is None {
    self.records.collect_nominal_result(
      slot,
      ["_"],
      self.decl.bindings,
      context.nominal_arguments,
    )
  }
  context
}

///|
fn Scope::partial_operand_step(
  self : Scope,
  arg : Form,
  slot : Form,
) -> CheckStep raise CompileError {
  if arg
    is List([Symbol("array/literal") as head, Symbol("_") as marker, .. items]) &&
    slot is List(_) {
    // Validate written arities before expanding a caller's array alias.
    let params = self.partial_params()
    self.records.validate_annotation(slot, params)
    if self.records.expand_outer_aliases(slot, params)
      is List([Symbol("array/T"), element]) {
      let hint = self.records.argument_hint(element, ["_"], self.decl.bindings)
      return Done(
        self.array_literal(
          head,
          marker,
          items,
          hint.map(ty => self.records.array_type(ty)),
          partial=Some(element),
        ),
      )
    }
  }
  // Seed the normal branch checker before payload inference.
  // Neither Ok arm can supply an error type on its own.
  // Aliases can reorder the slots.
  if arg.accepts_record_hint() || arg.variant_call() is Some(_) {
    let context = self.partial_context(slot)
    if !context.nominal_arguments.is_empty() {
      return Branch(context, context.check_arm(self, arg))
    }
  }
  self.generic_operand_step(arg, slot, ["_"], self.decl.bindings)
}

///|
/// Project an incomplete operand type into the caller's scope.
/// A bound parameter contributes its actual type, a partially written argument keeps its holes and an unconstrained parameter contributes only a hole.
fn Scope::operand_annotation(
  self : Scope,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  written : ArrayView[Form]?,
) -> Form raise CompileError {
  // A partial ascription already belongs to the caller.
  if params is ["_"] {
    return pattern
  }
  let caller = self.partial_params()
  let slots = []
  for i, name in params {
    let slot = match bindings.get(name) {
      Some(ty) =>
        self.records.result_annotation(ty, shadowed=Some(self.decl.bindings))
      None =>
        match written {
          Some(types) => {
            self.records.validate_annotation(types[i], caller)
            types[i]
          }
          None => Symbol("_")
        }
    }
    slots.push(slot)
  }
  self.records.substitute_type(pattern, params, slots[:], caller)
}

///|
/// Merge hints only.
/// The original annotations are checked independently against the completed type, with their original source positions.
fn Scope::combine_type_hints(
  self : Scope,
  written : Form,
  context : Form,
) -> Form raise CompileError {
  if written is Symbol("_") {
    return context
  }
  if context is Symbol("_") || written.first_type_hole() is None {
    return written
  }
  let params = self.partial_params()
  let left = self.records.expand_outer_aliases(written, params)
  let right = self.records.expand_outer_aliases(context, params)
  if left is Symbol("_") {
    return right
  }
  guard left is List([Symbol(a) as head, .. xs]) &&
    right is List([Symbol(b), .. ys]) &&
    a == b &&
    xs.length() == ys.length() else {
    return written
  }
  let merged = [head]
  for i, item in xs {
    merged.push(self.combine_type_hints(item, ys[i]))
  }
  List(merged)
}

///|
priv struct OperandHints {
  contextual : Map[String, ValueType]
  slots : ArrayView[Form]?
}

///|
fn Scope::predict_partial_call(
  self : Scope,
  call : PendingCall,
  slot : Form,
  target? : Form,
) -> PendingCall raise CompileError {
  guard self.predict_components(
      target.unwrap_or(call.template.result),
      call.template.type_params,
      call.contextual,
      call.operand_hints,
      slot,
    )
    is Some(hints) else {
    return call
  }
  self.records.infer_item_parameters(call.template, hints.contextual)
  {
    ..call,
    contextual: hints.contextual,
    operand_hints: hints.slots,
    predicted: true,
  }
}

///|
/// Align the target and the supplied type in their own alias scopes.
/// Predictions guide sibling operands.
/// The completed values are still checked against the original signature or field declarations.
fn Scope::predict_components(
  self : Scope,
  target : Form,
  type_params : Array[String],
  known : Map[String, ValueType],
  written : ArrayView[Form]?,
  slot : Form,
) -> OperandHints? raise CompileError {
  let params = self.partial_params()
  let predicted = Map([])
  let mut forwarded : Array[Form]? = None
  let pending = [(target, slot)]
  while pending.pop() is Some((result, expected)) {
    if expected is Symbol("_") {
      continue
    }
    if self.records.argument_hint(expected, params, self.decl.bindings)
      is Some(ty) {
      self.records.unify_argument(result, ty, type_params, predicted) catch {
        TypeMismatch(_, _)
        | ExpectedArray(_)
        | ExpectedNullable(_)
        | ExpectedCallable(_)
        | WrongArity(_, _) => return None
        error => raise error
      }
      continue
    }
    let expanded = self.records.expand_outer_aliases(result, type_params)
    if expanded is Symbol(param) &&
      type_params.search(param) is Some(i) &&
      !known.contains(param) {
      // A parameter can occur in several result positions.
      // Keep the holes in their caller scope until the operand supplies the remaining types.
      let hints = match forwarded {
        Some(slots) => slots
        None => {
          let slots = match written {
            Some(types) => types.to_owned()
            None => Array::make(type_params.length(), Symbol("_"))
          }
          forwarded = Some(slots)
          slots
        }
      }
      if hints[i] is List(_) {
        self.records.validate_annotation(hints[i], params)
      }
      let merged = self.combine_type_hints(hints[i], expected)
      hints[i] = merged
      if self.records.argument_hint(merged, params, self.decl.bindings)
        is Some(ty) {
        predicted[param] = ty
      }
      continue
    }
    if expanded is List([Symbol(name), .. parts]) &&
      self.records.expand_outer_aliases(expected, params)
      is List([Symbol(owner), .. slots]) &&
      name == owner &&
      parts.length() == slots.length() {
      for i = parts.length() - 1; i >= 0; i = i - 1 {
        pending.push((parts[i], slots[i]))
      }
    }
  }
  if predicted.is_empty() && forwarded is None {
    return None
  }
  for name, ty in known {
    predicted[name] = ty
  }
  let slots = match forwarded {
    Some(items) => Some(items[:])
    None => written
  }
  Some({ contextual: predicted, slots, })
}

///|
priv struct PartialAnnotation {
  slot : Form
  first : Form
  binder : String?
}

///|
fn Scope::missing_annotation(
  self : Scope,
  annotation : PartialAnnotation,
  token : Form,
) -> CompileError {
  if source_token_position(self.registry.documents, token)
    is Some((file, line, column)) {
    CannotInferAnnotationAt(file, line, column, annotation.binder)
  } else {
    CannotInfer(annotation.binder.unwrap_or("as"))
  }
}

///|
fn Scope::partial_params(self : Scope) -> Array[String] {
  let params = ["_"]
  for key, _ in self.decl.bindings {
    params.push(key)
  }
  params
}

///|
fn Scope::begin_partial_annotation(
  self : Scope,
  operand : Form,
  annotation : PartialAnnotation,
) -> CheckStep raise CompileError {
  let params = self.partial_params()
  self.records.validate_annotation(annotation.slot, params)
  if self.empty_literal_hole(operand, annotation.slot) is Some(hole) {
    raise self.missing_annotation(annotation, hole)
  }
  self.partial_operand_step(operand, annotation.slot)
}

///|
fn Scope::finish_partial_annotation(
  self : Scope,
  annotation : PartialAnnotation,
  ty : ValueType,
) -> Unit raise CompileError {
  if ty is Never(_) {
    raise self.missing_annotation(annotation, annotation.first)
  }
  if self.unresolved_slot(annotation.slot, Some(ty), probe=self.registry.probe)
    is Some(hole) {
    raise self.missing_annotation(annotation, hole)
  }
}

///|
/// Only a direct empty literal draws its element type from this annotation.
/// Nested literal failures retain their own source locations.
fn Scope::empty_literal_hole(
  self : Scope,
  operand : Form,
  slot : Form,
) -> Form? raise CompileError {
  guard operand is List([Symbol("array/literal"), Symbol("_")]) else {
    return None
  }
  match self.records.expand_outer_aliases(slot, self.partial_params()) {
    Symbol("_") => slot.first_type_hole()
    List([Symbol("array/T"), item]) => item.first_type_hole()
    _ => None
  }
}

///|
/// Map an unresolved constructor parameter back through reordered aliases.
fn Scope::missing_nominal_slot(
  self : Scope,
  context : ArmContext,
  slot : Form,
  error : CompileError,
) -> Form? raise CompileError {
  guard error
    is (CannotInfer(param) | CannotInferTypeArgumentAt(_, _, _, _, param)) else {
    return None
  }
  if self.records.expand_outer_aliases(slot, self.partial_params())
    is List([Symbol(owner), .. args]) &&
    self.records.templates.get(owner) is Some(nominal) &&
    nominal.params.search(param) is Some(i) &&
    context.nominal_arguments.get(owner) is Some(known) &&
    !known.contains(param) {
    return args[i].first_type_hole()
  }
  None
}
