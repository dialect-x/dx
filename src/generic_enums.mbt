///|
priv struct NominalMember {
  writable : Bool
  label : String
  annotations : Array[Form]
}

///|
priv struct NominalTemplate {
  declarations : ArrayView[Form]
  identity : NominalIdentity?
  params : Array[String]
  is_record : Bool
  members : Array[NominalMember]
  packed : Map[String, PackedField]
  defaults : Map[String, FieldDefault]
}

///|
fn nominal_template(
  is_record : Bool,
  params : ArrayView[Form],
  forms : ArrayView[Form],
  identity : NominalIdentity?,
  documents~ : Array[SourceDocument]? = None,
) -> NominalTemplate raise CompileError {
  let names = []
  for param in params {
    guard param is Symbol(name) else {
      raise if is_record { InvalidRecord } else { InvalidEnum }
    }
    if names.contains(name) {
      raise DuplicateName(name)
    }
    names.push(name)
  }
  guard is_record || !forms.is_empty() else { raise InvalidEnum }
  let labels : Set[String] = Set([])
  let cases = []
  let defaults = Map([])
  let packed = Map([])
  for form in forms {
    let (label, annotations, writable) = if is_record {
      let (label, annotation, writable) = record_field(
        form,
        defaults~,
        packed~,
        documents~,
      )
      (label, [annotation], writable)
    } else {
      guard form is List([Symbol(label), .. annotations]) else {
        raise InvalidEnum
      }
      (label, annotations.to_owned(), false)
    }
    if labels.contains(label) {
      if is_record {
        raise duplicate_field(documents, form, label, writable)
      }
      raise DuplicateName(label)
    }
    labels.insert(label)
    cases.push({ label, annotations, writable, })
  }
  {
    declarations: forms,
    params: names,
    members: cases,
    is_record,
    identity,
    defaults,
    packed,
  }
}

///|
fn TypeEnv::template_for(
  self : TypeEnv,
  name : String,
  arity : Int32,
  token? : Form,
) -> NominalTemplate raise CompileError {
  if self.aliases.get(name) is Some(definition) {
    raise WrongArity(name, definition.params.length())
  }
  guard self.templates.get(name) is Some(template) else {
    raise match token {
      Some(t) => self.unknown_type(t, name)
      None => UnknownType(name)
    }
  }
  guard arity == template.params.length() else {
    raise WrongArity(name, template.params.length())
  }
  template
}

///|
fn TypeEnv::validate_template(
  self : TypeEnv,
  template : NominalTemplate,
  pending_defaults : Array[() -> Unit raise CompileError],
) -> Unit raise CompileError {
  for variant in template.members {
    for annotation in variant.annotations {
      self.validate_annotation(annotation, template.params)
      if template.packed.get(variant.label) is Some(field) {
        let slot = self.expand_outer_aliases(annotation, template.params)
        guard slot is Symbol(name) &&
          !template.params.contains(name) &&
          self.parse_type(slot) == I32 else {
          raise field.type_error(self.privacy.documents, variant.label)
        }
      }
      if template.defaults.get(variant.label) is Some(fallback) {
        self.check_field_default(
          template.params,
          variant.label,
          annotation,
          fallback,
          template.identity,
          template.defaults,
          pending_defaults,
        )
      }
    }
  }
}

///|
fn TypeEnv::validate_annotation(
  self : TypeEnv,
  form : Form,
  params : Array[String],
) -> Unit raise CompileError {
  match form {
    List([Symbol("type/of"), _, _, receiver]) =>
      self.validate_annotation(receiver, params)
    Symbol(name) if params.contains(name) => ()
    Symbol(_) => ignore(self.parse_type(form))
    List([Symbol("Nullable"), arg]) => {
      self.validate_annotation(arg, params)
      let bound : Map[String, String?] = Map([])
      for param in params {
        bound[param] = Some(param)
      }
      if self.non_reference_name(arg, bound) is Some(reason) {
        raise ExpectedGCReference(reason)
      }
    }
    List([Symbol("Nullable"), ..]) => raise WrongArity("Nullable", 1)
    List([Symbol("array/T"), arg]) => self.validate_annotation(arg, params)
    List([Symbol("array/T"), ..]) => raise WrongArity("array/T", 1)
    List([Symbol("->" | "cont/T" | "FnRef" as kind), .. parts]) => {
      guard !parts.is_empty() else { raise InvalidFunction }
      for i, part in parts {
        if part.native_results_slot(kind, i, parts.length()) is Some(results) {
          for result in results {
            self.validate_annotation(result, params)
          }
          continue
        }
        self.validate_annotation(part, params)
      }
    }
    List([Symbol(name) as token, .. args]) => {
      if self.aliases.get(name) is Some(definition) {
        guard !args.is_empty() && args.length() == definition.params.length() else {
          raise WrongArity(name, definition.params.length())
        }
      } else {
        ignore(self.template_for(name, args.length(), token~))
      }
      for arg in args {
        self.validate_annotation(arg, params)
      }
    }
    _ => raise InvalidEnum
  }
}

///|
/// These byte values are part of the cross-module ABI.
/// Include phantom arguments too: two distinct applications may have identical Wasm fields.
fn TypeEnv::application_identity(
  self : TypeEnv,
  template : NominalTemplate,
  args : Array[ValueType],
) -> NominalIdentity? {
  guard template.identity is Some(base) else { return None }
  let argument_bytes = []
  let pending : Array[ValueType?] = []
  fn push_types(parts : Array[ValueType]) {
    for i = parts.length() - 1; i >= 0; i = i - 1 {
      pending.push(Some(parts[i]))
    }
  }
  push_types(args)
  while pending.pop() is Some(next) {
    guard next is Some(part) else {
      argument_bytes.push(254)
      continue
    }
    match part {
      Nullable(inner) => {
        argument_bytes.push(32)
        pending.push(Some(inner))
      }
      ArrayType(index, _) => {
        argument_bytes.push(33)
        pending.push(Some(self.array_elements[index]))
      }
      Record(index, _) | EnumType(index, _) => {
        let (tag, identity) = if part is Record(_, _) {
          (34, self.types[index].identity)
        } else {
          (35, self.enums[index].identity)
        }
        guard identity is Some(named) else { return None }
        argument_bytes.push(tag)
        for byte in @utf8.encode(named.owner) {
          argument_bytes.push(byte.to_int())
        }
        argument_bytes.push(255)
        for byte in @utf8.encode(named.name) {
          argument_bytes.push(byte.to_int())
        }
        argument_bytes.push(255)
        argument_bytes.append(named.argument_bytes)
        // 0xfe closes this application's argument list.
        // Neither delimiter occurs in UTF-8, and no primitive tag uses either byte.
        argument_bytes.push(254)
      }
      NativeRef(index, _) | Continuation(index, _) | ClosureType(index, _) => {
        // A signature is a sequence of parameter types followed by its result.
        // End the sequence explicitly so nested arities are distinct.
        pending.push(None)
        match part {
          ClosureType(_, _) => {
            argument_bytes.push(36)
            push_types(self.signatures[index])
          }
          _ => {
            argument_bytes.push(if part is NativeRef(_, _) { 37 } else { 38 })
            push_types(self.native_signatures[index])
          }
        }
      }
      ResultVector(types) => {
        // Keep even an empty result vector distinct from extern/T.
        argument_bytes.push(39)
        pending.push(None)
        push_types(types)
      }
      primitive =>
        argument_bytes.push(
          match primitive {
            I32 => 0
            I64 => 1
            F32 => 2
            F64 => 3
            V128 => 4
            BoolType => 5
            UnitType => 6
            TextType => 7
            BytesType => 8
            I31Ref => 9
            EqRef => 10
            AbstractArrayRef => 11
            AbstractStructRef => 12
            FuncRef => 13
            NonNullFuncRef => 14
            ExceptionRef => 15
            ExternRef => 16
            _ => return None
          },
        )
    }
  }
  Some({ ..base, argument_bytes, })
}

///|
fn TypeEnv::instantiate_nominal(
  self : TypeEnv,
  name : String,
  template : NominalTemplate,
  args : Array[ValueType],
) -> ValueType raise CompileError {
  let key = (name, args)
  if self.instances.get(key) is Some(instance) {
    return instance
  }
  let display = "(" + name + " " + args.map(t => t.name()).join(" ") + ")"
  let bindings : Map[String, ValueType] = Map([])
  for i, param in template.params {
    bindings[param] = args[i]
  }
  if template.is_record {
    let index = self.types.length()
    let instance = ValueType::Record(index, display)
    let def = RecordDef::{
      declarations: template.declarations,
      identity: self.application_identity(template, args),
      fields: [],
      defaults: template.defaults,
      packed: template.packed,
      mutable_fields: Set([]),
      field_indices: Map([]),
      application: Some(key),
    }
    self.instances[key] = instance
    self.types.push(def)
    for field in template.members {
      def.field_indices[field.label] = def.fields.length()
      if field.writable {
        def.mutable_fields.insert(field.label)
      }
      def.fields.push(
        (field.label, self.resolve_type(field.annotations[0], bindings)),
      )
    }
    return instance
  }
  let index = self.enums.length()
  let instance = ValueType::EnumType(index, display)
  let def = EnumDef::{
    declarations: template.declarations,
    identity: self.application_identity(template, args),
    cases: [],
    has_payload: false,
    tags: Map([]),
    application: Some(key),
  }
  self.instances[key] = instance
  self.enums.push(def)
  for variant in template.members {
    let payload = []
    for annotation in variant.annotations {
      payload.push(self.resolve_type(annotation, bindings))
    }
    def.add_case(variant.label, payload)
  }
  instance
}

///|
type ParamSlot = (String, Int32)

///|
/// A parameter may pass around a recursive cycle unchanged.
/// Wrapping it in another type on the same cycle would generate infinitely many GC layouts.
fn TypeEnv::check_type_growth(self : TypeEnv) -> Unit raise CompileError {
  let edges : Map[ParamSlot, Array[ParamSlot]] = Map([])
  let growing : Array[(ParamSlot, ParamSlot)] = []
  for owner, template in self.templates {
    // Keep the argument's nesting depth across transparent alias boundaries.
    // Id<T> forwards T unchanged; Items<T> = Array<T> wraps it once.
    fn dependencies(
      form : Form,
      bound : Map[String, (Array[ParamSlot], Bool)],
    ) -> (Array[ParamSlot], Bool) raise CompileError {
      match form {
        Symbol(name) => bound.get(name).unwrap_or(([], false))
        List([Symbol(target), .. args]) => {
          if self.aliases.get(target) is Some(definition) {
            guard args.length() == definition.params.length() &&
              !args.is_empty() else {
              raise WrongArity(target, definition.params.length())
            }
            let arguments : Map[String, (Array[ParamSlot], Bool)] = Map([])
            for i, arg in args {
              arguments[definition.params[i]] = dependencies(arg, bound)
            }
            return dependencies(definition.target, arguments)
          }
          let inherited = []
          for i, arg in args {
            let dest = (target, i)
            let (sources, wrapped) = dependencies(arg, bound)
            for src in sources {
              inherited.push(src)
              if edges.get(src) is Some(successors) {
                successors.push(dest)
              } else {
                edges[src] = [dest]
              }
              if wrapped {
                growing.push((src, dest))
              }
            }
          }
          (inherited, true)
        }
        _ => ([], false)
      }
    }
    let bound : Map[String, (Array[ParamSlot], Bool)] = Map([])
    for i, param in template.params {
      bound[param] = ([(owner, i)], false)
    }
    for variant in template.members {
      for annotation in variant.annotations {
        ignore(dependencies(annotation, bound))
      }
    }
  }
  reject_growing_cycles(edges, growing)
}

///|
fn reject_growing_cycles(
  edges : Map[ParamSlot, Array[ParamSlot]],
  growing : Array[(ParamSlot, ParamSlot)],
) -> Unit raise CompileError {
  for edge in growing {
    let (src, dest) = edge
    let pending = [dest]
    let seen : Set[ParamSlot] = Set([])
    while pending.pop() is Some(node) {
      if node == src {
        raise ExpandingType(src.0)
      }
      if !seen.contains(node) {
        seen.insert(node)
        if edges.get(node) is Some(next) {
          pending.append(next)
        }
      }
    }
  }
}

///|
priv enum ConstructorTypes {
  Known(ValueType, Array[ValueType])
  Infer(String, NominalTemplate, Array[Form], Map[String, ValueType])
}

///|
priv struct DeferredField {
  mut operand : DeferredArgument
  scope : Scope
  mut value : CheckedExpr?
}

///|
priv struct AliasProjection {
  patterns : ArrayView[Form]
  fields : Array[Form]
  bindings : Map[String, ValueType]
}

///|
priv struct ConstructorSlots {
  head : Form
  params : Array[String]
  written : ArrayView[Form]?
  projection : AliasProjection?
}

///|
fn Scope::constructor_head(
  self : Scope,
  head : Form,
  annotation : Form,
) -> (String, ConstructorSlots?)? raise CompileError {
  let (name, written) = match annotation {
    Symbol(name) => (name, None)
    List([Symbol(name), .. args]) if args
      .iter()
      .any(slot => slot.first_type_hole() is Some(_)) => (name, Some(args))
    _ => return None
  }
  if self.records.aliases.get(name) is Some(definition) {
    let params = definition.params
    if written is None &&
      (params.is_empty() || self.decl.bindings.contains(name)) {
      return Some((name, None))
    }
    if written is Some(args) && params.length() != args.length() {
      raise WrongArity(name, params.length())
    }
    let target = self.records.expand_outer_aliases(definition.target, params)
    guard target is List([Symbol(owner), .. patterns]) &&
      self.records.templates.contains(owner) else {
      return None
    }
    let projection = Some({ patterns, fields: [], bindings: Map([]), })
    return Some((owner, Some({ head, params, written, projection, })))
  }
  guard written is Some(args) else { return Some((name, None)) }
  let template = self.records.template_for(name, args.length())
  Some(
    (name, Some({ head, params: template.params, written, projection: None, })),
  )
}

///|
/// Resolution rewrites imported names.
/// Read the spelling from the source constructor and point at the alias itself when there was no written hole.
fn FunctionRegistry::unresolved_constructor(
  self : FunctionRegistry,
  site : ConstructorSlots,
  i : Int32,
  hole : Form?,
) -> CompileError {
  let param = site.params[i]
  guard source_anchor(self.documents, site.head) is Some((doc, start)) else {
    return CannotInfer(param)
  }
  let first = next_token(doc.source, next_token(doc.source, start).end)
  let owner = if first.kind is Open {
    next_token(doc.source, first.end)
  } else {
    first
  }
  let offset = if hole is Some(token) &&
    source_anchor(self.documents, token) is Some((_, at)) {
    at
  } else {
    owner.start
  }
  let (line, column) = source_position(doc.source, offset)
  CannotInferTypeArgumentAt(
    doc.name,
    line,
    column,
    doc.source[owner.start:owner.end].to_owned(),
    param,
  )
}

///|
/// A closed nominal slot constrains the alias arguments.
/// Project them back into every slot, including repeated parameters and phantom fields.
fn TypeEnv::project_constructor(
  self : TypeEnv,
  slots : ConstructorSlots,
  template : NominalTemplate,
  bindings : Map[String, ValueType],
) -> Unit raise CompileError {
  guard slots.projection is Some(view) else { return }
  for i, param in template.params {
    if bindings.get(param) is Some(ty) {
      self.unify_argument(view.patterns[i], ty, slots.params, view.bindings)
    }
  }
  for i, param in template.params {
    if !bindings.contains(param) &&
      self.argument_hint(view.patterns[i], slots.params, view.bindings)
      is Some(ty) {
      bindings[param] = ty
    }
  }
}

///|
fn Scope::constructor_bindings(
  self : Scope,
  head : Form,
  owner : String,
  template : NominalTemplate,
  slots : ConstructorSlots?,
  hint : ValueType?,
) -> (Map[String, ValueType], ConstructorSlots?) raise CompileError {
  let bindings = Map([])
  guard slots is Some(site) else {
    // A bare nominal constructor also needs an anchor for missing types.
    let source = if self.registry.documents is Some(_) {
      Some({ head, params: template.params, written: None, projection: None, })
    } else {
      None
    }
    return (bindings, source)
  }
  if site.written is Some(args) {
    let written = match site.projection {
      Some(view) => view.bindings
      None => bindings
    }
    for i, param in site.params {
      if args[i].first_type_hole() is None {
        written[param] = self.records.resolve_type(args[i], self.decl.bindings)
      }
    }
  }
  self.records.project_constructor(site, template, bindings)
  if hint is Some(ty) &&
    self.records.application(ty) is Some((name, types)) &&
    name == owner {
    for i, param in template.params {
      if !bindings.contains(param) {
        bindings[param] = types[i]
      }
    }
    self.records.project_constructor(site, template, bindings)
  }
  (bindings, slots)
}

///|
priv enum ConstructorTarget {
  RecordTarget(Form)
  // Written labels and their declaration indices, including gaps for defaults even when the supplied values need no reordering.
  NamedRecordTarget(ArrayView[Form], Array[Int32])
  EnumCaseTarget(Int32, Form, Form?)
}

///|
priv struct PendingConstructor {
  mut hints : OperandHints?
  source_slot : Form?
  slots : ConstructorSlots?
  types : ConstructorTypes
  partial : Map[String, RecordHint]?
  field_order : Array[Int32]?
  optional_slots : Array[Int32]?
  default_slots : Map[Int32, FieldDefault]?
  target : ConstructorTarget
  args : ArrayView[Form]
  operands : Array[CheckedExpr]
  deferred : Array[(Int32, DeferredField)]
}

///|
fn Scope::begin_constructor(
  self : Scope,
  name : String,
  types : ConstructorTypes,
  target : ConstructorTarget,
  args : ArrayView[Form],
  slots~ : ConstructorSlots? = None,
  field_order? : Array[Int32],
  optional_slots? : Array[Int32],
  default_slots? : Map[Int32, FieldDefault],
  partial~ : Map[String, RecordHint]? = None,
) -> CheckStep raise CompileError {
  let arity = match types {
    Known(_, fields) => fields.length()
    Infer(_, _, patterns, _) => patterns.length()
  }
  guard args.length() == arity else {
    if target is EnumCaseTarget(_, token, apply_head) {
      if apply_head is Some(head) {
        raise self.registry.call_arity(head, "apply", arity, args.length())
      }
      raise self.registry.call_arity(token, name, arity, args.length())
    }
    raise WrongArity(name, arity)
  }
  // Project only after optional payload extraction and source-order reordering.
  if slots is Some(site) &&
    site.projection is Some(view) &&
    types is Infer(_, template, fields, _) {
    for field in fields {
      view.fields.push(
        self.records.substitute_type(
          field,
          template.params,
          view.patterns,
          site.params,
        ),
      )
    }
  }
  Construct({
    hints: None,
    source_slot: None,
    slots,
    types,
    partial,
    field_order,
    optional_slots,
    default_slots,
    target,
    args,
    operands: [],
    deferred: [],
  })
}

///|
priv enum FieldContext {
  Known(ValueType)
  Infer(Form, Array[String], Map[String, ValueType])
}

///|
fn PendingConstructor::operand_slots(
  self : PendingConstructor,
) -> ArrayView[Form]? {
  if self.hints is Some(hints) {
    return hints.slots
  }
  match self.slots {
    Some(site) => site.written
    None => None
  }
}

///|
/// All field patterns and operands use source order, including projected alias fields and named constructions with reordered arguments.
fn PendingConstructor::inference_fields(
  self : PendingConstructor,
) -> (Array[Form], Array[String], Map[String, ValueType])? {
  let (patterns, params, bindings) = if self.slots is Some(site) &&
    site.projection is Some(view) {
    (view.fields, site.params, view.bindings)
  } else {
    guard self.types is Infer(_, template, patterns, bindings) else {
      return None
    }
    (patterns, template.params, bindings)
  }
  if self.hints is Some(hints) {
    // Actual field types take priority over earlier predictions.
    // Never use a prediction as proof that a constructor parameter is bound.
    for name, ty in bindings {
      hints.contextual[name] = ty
    }
    return Some((patterns, params, hints.contextual))
  }
  Some((patterns, params, bindings))
}

///|
fn PendingConstructor::field_context(
  self : PendingConstructor,
  i : Int32,
) -> FieldContext {
  if self.types is Known(_, fields) {
    return Known(fields[i])
  }
  let (patterns, params, bindings) = self.inference_fields().unwrap()
  Infer(patterns[i], params, bindings)
}

///|
fn PendingConstructor::prepare_callbacks(
  self : PendingConstructor,
) -> Unit raise CompileError {
  guard self.deferred.length() >= 2 &&
    self.inference_fields() is Some((patterns, params, bindings)) else {
    return
  }
  for entry in self.deferred {
    let (i, field) = entry
    if field.operand is ContextualOperand(scope) &&
      scope.prepare_callback(
        self.args[i],
        patterns[i],
        params,
        bindings,
        written=self.operand_slots(),
        partial=self.partial,
      )
      is Some(pending) {
      field.operand = pending
    }
  }
}

///|
fn Scope::constructor_operand(
  self : Scope,
  ctor : PendingConstructor,
  i : Int32,
) -> CheckStep raise CompileError {
  let context = ctor.field_context(i)
  if ctor.default_slots is Some(slots) && slots.get(i) is Some(Variant(_, tag)) {
    let ty = match context {
      Known(ty) => ty
      Infer(pattern, _, bindings) =>
        self.records.resolve_type(pattern, bindings)
    }
    return Done(default_variant(ty, tag))
  }
  match context {
    Known(ty) => Expression(ctor.args[i], Some(ty))
    Infer(pattern, params, bindings) =>
      self.generic_operand_step(
        ctor.args[i],
        pattern,
        params,
        bindings,
        written=ctor.operand_slots(),
        partial=ctor.partial,
      )
  }
}

///|
fn Scope::accept_field(
  self : Scope,
  ctor : PendingConstructor,
  value : CheckedExpr,
) -> Unit raise CompileError {
  self.constrain_field(
    ctor,
    ctor.operands.length() + ctor.deferred.length(),
    value,
  )
  ctor.operands.push(value)
}

///|
fn Scope::defer_contextual_field(
  self : Scope,
  ctor : PendingConstructor,
  i : Int32,
) -> Bool raise CompileError {
  if ctor.inference_fields() is Some((patterns, params, bindings)) &&
    (
      self.operand_needs_context(
        ctor.args[i],
        patterns[i],
        params,
        bindings,
        written=ctor.operand_slots(),
        partial=ctor.partial,
      ) ||
      (
        ctor.args[i].may_infer_callback_result() &&
        self.records.shares_callback_result(ctor.args, i, params, bindings, j => {
          patterns[j]
        })
      )
    ) {
    self.defer_field(ctor, ContextualOperand(self))
    true
  } else {
    false
  }
}

///|
fn Scope::defer_field(
  self : Scope,
  ctor : PendingConstructor,
  operand : DeferredArgument,
) -> Unit raise CompileError {
  let index = ctor.operands.length() + ctor.deferred.length()
  if operand is Factory(inner) &&
    ctor.field_context(index) is Infer(pattern, params, known) &&
    self.sibling_slot(inner, pattern, params, known) is Some(slot) &&
    self.predict_components(pattern, params, known, ctor.operand_slots(), slot)
    is Some(hints) {
    ctor.hints = Some(hints)
  }
  ctor.deferred.push((index, { scope: self, operand, value: None, }))
}

///|
fn Scope::constructor_mismatch(
  self : Scope,
  ctor : PendingConstructor,
  i : Int32,
  expected : ValueType,
  actual : ValueType,
  cause : CompileError,
) -> CompileError {
  match ctor.target {
    EnumCaseTarget(_, token, apply_head) =>
      self.registry.argument_mismatch(
        apply_head.unwrap_or(token),
        i,
        expected,
        actual,
        cause,
        leading=if apply_head is Some(_) { 1 } else { 0 },
      )
    RecordTarget(_) | NamedRecordTarget(_, _) => {
      // An omitted default can leave gaps before the written operand.
      // Resolve the declaration index first, then find the original label.
      let field = match ctor.field_order {
        Some(order) => order[i]
        None => i
      }
      let (name, label) = match ctor.types {
        Known(Record(index, name), _) =>
          (name, self.records.types[index].fields[field].0)
        Infer(owner, template, _, _) => (owner, template.members[field].label)
        _ => return cause
      }
      if ctor.target is RecordTarget(head) {
        // Positional arguments follow the record annotation.
        guard self.registry.token_location(head, target=Argument(i + 1, false))
          is Some((doc, line, column, _)) else {
          return cause
        }
        let privacy = self.registry.privacy
        return FieldTypeAt(
          doc,
          line,
          column,
          privacy.local_type_name(doc, name),
          label,
          privacy.local_type_name(doc, expected.name()),
          privacy.local_type_name(doc, actual.name()),
        )
      }
      guard ctor.target is NamedRecordTarget(entries, _) else { return cause }
      for j = 0; j < entries.length(); j = j + 2 {
        if entries[j] is Symbol(key) && key == label {
          return self.field_mismatch(entries[j], name, expected, actual, cause)
        }
      }
      cause
    }
  }
}

///|
fn Scope::constrain_field(
  self : Scope,
  ctor : PendingConstructor,
  i : Int32,
  value : CheckedExpr,
) -> Unit raise CompileError {
  if !(value.ty is Never(_)) {
    match ctor.types {
      Known(_, fields) =>
        require_type(value.ty, fields[i]) catch {
          TypeMismatch(_, _) as cause =>
            raise self.constructor_mismatch(ctor, i, fields[i], value.ty, cause)
          err => raise err
        }
      Infer(owner, template, patterns, bindings) => {
        self.records.unify_argument(
          patterns[i],
          value.ty,
          template.params,
          bindings,
          trace=match ctor.source_slot {
            Some(slot) => Some(Field(slot, owner))
            None => None
          },
        ) catch {
          TypeMismatch(_, _)
          | ExpectedArray(_)
          | ExpectedNullable(_)
          | ExpectedCallable(_) as cause => {
            guard self.registry.documents is Some(_) else { raise cause }
            let expected = match
              self.records.argument_hint(patterns[i], template.params, bindings) {
              Some(ty) => ty
              None if ctor.target is (RecordTarget(_) | NamedRecordTarget(_, _)) => {
                // Display unresolved parameters without constraining inference.
                let partial = bindings.copy()
                for param in template.params {
                  if !partial.contains(param) {
                    partial[param] = Rigid(param)
                  }
                }
                self.records.resolve_type(patterns[i], partial) catch {
                  _ => raise cause
                }
              }
              None => raise cause
            }
            raise self.constructor_mismatch(ctor, i, expected, value.ty, cause)
          }
          err => raise err
        }
        if ctor.slots is Some(site) {
          self.records.project_constructor(site, template, bindings)
        }
      }
    }
  }
}

///|
/// A sibling may settle only the phantom part of a partially inferred record.
/// Merge that information with what the constructor learned from its fields.
fn TypeEnv::complete_record_bindings(
  self : TypeEnv,
  operand : DeferredArgument,
  expected : ValueType?,
  pattern : Form,
  params : Array[String],
  outer : Map[String, ValueType],
  partial~ : Map[String, RecordHint]? = None,
) -> Bool raise CompileError {
  let (owner, template, known) = match operand {
    PendingConstruction({ types: Infer(name, t, _, bindings), .. }) if t.is_record &&
      expected is None => (name, t, bindings)
    PendingBranch(context, _) if context.record is Some(r) =>
      (r.owner, r.template, context.nominal_arguments[r.owner])
    _ => return false
  }
  if expected is Some(ty) {
    guard self.application(ty) is Some((name, args)) && name == owner else {
      return false
    }
    for i, param in template.params {
      if known.get(param) is Some(previous) {
        require_type(args[i], previous)
      }
      known[param] = args[i]
    }
    return true
  }
  guard self.partial_record_hint(pattern, params, outer, partial~) is Some(hint) &&
    owner == hint.owner else {
    return false
  }
  for param, ty in hint.bindings {
    if known.get(param) is Some(previous) {
      require_type(ty, previous)
    }
    known[param] = ty
  }
  known.length() == template.params.length()
}

///|
fn Scope::finish_expected_constructor(
  self : Scope,
  ctor : PendingConstructor,
  expected : ValueType?,
) -> CheckedExpr raise CompileError {
  if expected is Some(ty) &&
    self.records.application(ty) is Some((owner, args)) &&
    ctor.types is Infer(name, template, _, bindings) &&
    name == owner {
    for i, param in template.params {
      if bindings.get(param) is Some(known) {
        self.records.require_slot_type(
          args[i],
          known,
          ctor.source_slot,
          owner,
          param,
        )
      } else {
        bindings[param] = args[i]
      }
    }
  }
  self.finish_constructor(ctor)
}

///|
fn DeferredField::check(
  self : DeferredField,
  ctor : PendingConstructor,
  i : Int32,
  force : Bool,
) -> CheckedExpr? raise CompileError {
  if self.value is Some(_) {
    return self.value
  }
  let context = ctor.field_context(i)
  let expected = match context {
    Known(ty) => Some(ty)
    Infer(pattern, params, bindings) =>
      self.scope.records.argument_hint(pattern, params, bindings)
  }
  let complete = context is Infer(pattern, params, bindings) &&
    self.scope.records.complete_record_bindings(
      self.operand,
      expected,
      pattern,
      params,
      bindings,
      partial=ctor.partial,
    )
  let operand = if expected is None &&
    context is Infer(pattern, params, bindings) {
    self.scope.refine_factory(
      self.operand,
      pattern,
      params,
      bindings,
      ctor.operand_slots(),
    )
  } else {
    self.operand
  }
  if !force && !complete && !operand.factory_ready() {
    let wait = match (operand, context) {
      (ContextualOperand(scope), Infer(pattern, params, bindings)) =>
        scope.operand_needs_context(
          ctor.args[i],
          pattern,
          params,
          bindings,
          written=ctor.operand_slots(),
          partial=ctor.partial,
        )
      (PendingBranch(arm, _), Infer(pattern, params, bindings)) =>
        !arm.callback_ready(self.scope, pattern, params, bindings) &&
        expected is None
      _ => expected is None
    }
    if wait {
      return None
    }
  }
  // Inserted defaults must report missing arguments on the constructor.
  if force &&
    expected is None &&
    ctor.default_slots is Some(slots) &&
    slots.contains(i) &&
    ctor.types is Infer(_, template, _, bindings) {
    ignore(
      self.scope.constructor_type_arguments(ctor.slots, template, bindings),
    )
  }
  let value = match operand {
    ContextualOperand(scope) =>
      scope.run_check(scope.constructor_operand(ctor, i))
    PendingBranch(context, arm) => context.resolve(self.scope, arm, expected~)
    Factory(call) => self.scope.finish_expected_call(call, expected)
    PendingConstruction(inner) =>
      self.scope.finish_expected_constructor(inner, expected)
  }
  self.scope.constrain_field(ctor, i, value)
  self.value = Some(value)
  self.value
}

///|
fn Scope::constructor_type_arguments(
  self : Scope,
  slots : ConstructorSlots?,
  template : NominalTemplate,
  bindings : Map[String, ValueType],
) -> Array[ValueType] raise CompileError {
  if slots is Some(site) {
    let inferred = match site.projection {
      Some(view) => view.bindings
      None => bindings
    }
    for i, param in site.params {
      let hole = match site.written {
        Some(args) => self.unresolved_slot(args[i], inferred.get(param))
        None => None
      }
      if !inferred.contains(param) || hole is Some(_) {
        raise self.registry.unresolved_constructor(site, i, hole)
      }
    }
  }
  let types = []
  for param in template.params {
    guard bindings.get(param) is Some(ty) else { raise CannotInfer(param) }
    types.push(ty)
  }
  types
}

///|
fn Scope::finish_constructor(
  self : Scope,
  ctor : PendingConstructor,
) -> CheckedExpr raise CompileError {
  if ctor.types is Infer(_, template, _, bindings) && ctor.slots is Some(site) {
    self.records.project_constructor(site, template, bindings)
  }
  let operands = finish_deferred_operands(ctor.operands, ctor.deferred, (
    i,
    field,
    force,
  ) => field.check(ctor, i, force))
  let ty = match ctor.types {
    Known(ty, _) => ty
    Infer(owner, template, _, bindings) => {
      let types = self.constructor_type_arguments(
        ctor.slots,
        template,
        bindings,
      )
      self.records.instantiate_nominal(owner, template, types)
    }
  }
  match ctor.target {
    EnumCaseTarget(tag, token, _) => {
      guard ty is EnumType(index, _) else { raise ExpectedEnum(ty.name()) }
      if self.registry.probe is Some(query) &&
        query.answer is None &&
        physical_equal(query.token, token) &&
        // A lowered raise uses its keyword to locate the payload.
        // Only a written case name denotes the constructor for type queries.
        token is Symbol(label) &&
        label == self.records.enums[index].cases[tag].label {
        query.variant_signature(self.records, ty, tag)
      }
      construct_variant(ty, index, tag, operands)
    }
    RecordTarget(_) | NamedRecordTarget(_, _) => {
      guard ty is Record(index, _) else { raise UnknownType(ty.name()) }
      if self.registry.probe is Some(_) &&
        ctor.target is NamedRecordTarget(entries, order) {
        let record = self.records.types[index]
        for i = 0; i < entries.length(); i = i + 2 {
          self.registry.observe_field(entries[i], record, order[i / 2])
        }
      }
      if ctor.optional_slots is Some(slots) {
        for slot in slots {
          let field = match ctor.field_order {
            Some(order) => order[slot]
            None => slot
          }
          let stored = self.records.types[index].fields[field].1
          operands[slot] = self.records.wrap_some(stored, operands[slot])
        }
      }
      let construction = strict_operation(ty, RecordNew(index), operands)
      match ctor.field_order {
        Some(order) => self.ordered_operation(construction, order)
        None => construction
      }
    }
  }
}

///|
fn TypeEnv::collect_nominal_result(
  self : TypeEnv,
  result : Form,
  params : Array[String],
  known : Map[String, ValueType],
  evidence : Map[String, Map[String, ValueType]],
  slot~ : Form? = None,
) -> Unit raise CompileError {
  guard result is List([Symbol(owner), .. args]) else { return }
  if self.aliases.get(owner) is Some(definition) {
    guard args.length() == definition.params.length() else {
      raise WrongArity(owner, definition.params.length())
    }
    if definition.target is Symbol(param) &&
      definition.params.search(param) is Some(index) {
      return self.collect_nominal_result(
        args[index],
        params,
        known,
        evidence,
        slot~,
      )
    }
    let bindings = Map([])
    for i, param in definition.params {
      if self.argument_hint(args[i], params, known) is Some(ty) {
        bindings[param] = ty
      }
    }
    return self.collect_nominal_result(
      definition.target,
      definition.params,
      bindings,
      evidence,
      slot~,
    )
  }
  guard self.templates.get(owner) is Some(template) else { return }
  guard args.length() == template.params.length() else {
    raise WrongArity(owner, template.params.length())
  }
  let bindings = evidence.get_or_init(owner, () => Map([]))
  for i, param in template.params {
    if self.argument_hint(args[i], params, known) is Some(ty) {
      if bindings.get(param) is Some(expected) {
        self.require_slot_type(ty, expected, slot, owner, param)
      } else {
        bindings[param] = ty
      }
    }
  }
}

///|
fn Scope::finish_constructor_arm(
  self : Scope,
  ctor : PendingConstructor,
  context : ArmContext,
) -> InferredArm raise CompileError {
  if ctor.types is Infer(_, template, _, bindings) &&
    bindings.length() < template.params.length() {
    for entry in ctor.deferred {
      let (i, field) = entry
      context.pending_fields.push(() => field.check(ctor, i, false) is Some(_))
    }
    Branch(() => self.finish_constructor(ctor))
  } else {
    Ready(self.finish_constructor(ctor))
  }
}

///|
fn Scope::check_nominal_candidate(
  self : Scope,
  step : CheckStep,
  context : ArmContext,
) -> InferredArm raise CompileError {
  let evidence = context.nominal_arguments
  if step
    is Construct(
      { types: Infer(owner, template, patterns, initial), .. } as ctor,
    ) {
    // Candidates with the same nominal owner share type arguments.
    // Each constructor retains its operands for evaluation in its own branch.
    let bindings = evidence.get_or_init(owner, () => Map([]))
    for param, ty in initial {
      if bindings.get(param) is Some(previous) {
        self.records.require_slot_type(ty, previous, context.slot, owner, param)
      }
      bindings[param] = ty
    }
    if ctor.slots is Some(site) {
      self.records.project_constructor(site, template, bindings)
    }
    let candidate = {
      ..ctor,
      source_slot: context.slot,
      types: Infer(owner, template, patterns, bindings),
    }
    return self.check_steps(
      Construct(candidate),
      constructor_context=Some(context),
    )
  }
  let arm = self.check_call_arm(step, None)
  if arm is PendingCallResult(call) {
    self.records.collect_nominal_result(
      call.template.result,
      call.template.type_params,
      call.contextual,
      evidence,
      slot=context.slot,
    )
  }
  guard arm is Ready(value) else { return arm }
  self.observe_nominal_type(context, value.ty)
  Ready(value)
}

///|
fn Scope::observe_nominal_type(
  self : Scope,
  context : ArmContext,
  ty : ValueType,
) -> Unit raise CompileError {
  let evidence = context.nominal_arguments
  if self.records.application(ty) is Some((owner, args)) {
    let bindings = evidence.get_or_init(owner, () => Map([]))
    let params = self.records.template_for(owner, args.length()).params
    for i, param in params {
      if bindings.get(param) is Some(known) {
        self.records.require_slot_type(
          args[i],
          known,
          context.slot,
          owner,
          param,
        )
      } else {
        bindings[param] = args[i]
      }
    }
  } else if ty is (Record(_, owner) | EnumType(_, owner)) {
    ignore(evidence.get_or_init(owner, () => Map([])))
  }
}
