///|
priv struct EnumCase {
  label : String
  payload : Array[ValueType]
}

///|
priv struct EnumDef {
  declarations : ArrayView[Form]
  identity : NominalIdentity?
  application : (String, Array[ValueType])?
  cases : Array[EnumCase]
  mut has_payload : Bool
  tags : Map[String, Int32]
}

///|
fn TypeEnv::define_cases(
  self : TypeEnv,
  name : String,
  forms : ArrayView[Form],
) -> Unit raise CompileError {
  guard !forms.is_empty() else { raise InvalidEnum }
  let def = self.enums[self.enum_indices[name]]
  for form in forms {
    guard form is List([Symbol(label), .. annotations]) else {
      raise InvalidEnum
    }
    if def.tags.contains(label) {
      raise DuplicateName(label)
    }
    let payload = []
    for annotation in annotations {
      payload.push(self.parse_type(annotation))
    }
    def.add_case(label, payload)
  }
}

///|
fn EnumDef::add_case(
  self : EnumDef,
  label : String,
  payload : Array[ValueType],
) -> Unit {
  self.has_payload = self.has_payload || !payload.is_empty()
  self.tags[label] = self.cases.length()
  self.cases.push({ label, payload, })
}

///|
fn emit_enum(out : StringBuilder, i : Int32, def : EnumDef) -> Unit {
  out.write_string(" (type $e\{i} (sub (struct (field i32))))")
  if !def.has_payload {
    // The base struct stores the whole value. Imported enums previously
    // encoded their case count in the recursion group via one subtype per
    // case. Preserve that distinction with a base-four result signature.
    if def.identity is Some(_) {
      out.write_string(" (type (func (result")
      for n = def.cases.length(); n > 0; n = n >> 2 {
        out.write_string(
          match n & 3 {
            0 => " i32"
            1 => " i64"
            2 => " f32"
            _ => " f64"
          },
        )
      }
      out.write_string(")))")
    }
    return
  }
  for tag, variant in def.cases {
    out.write_string(
      " (type $e\{i}c\{tag} (sub final $e\{i} (struct (field i32)",
    )
    for ty in variant.payload {
      out.write_string(" (field \{ty.wat()})")
    }
    out.write_string(")))")
  }
}

///|
fn Scope::expected_enum(
  self : Scope,
  marker : Form,
  hint : ValueType?,
) -> ValueType raise CompileError {
  if hint is Some(ty) && ty is EnumType(_, _) {
    return ty
  }
  if self.registry.token_location(marker) is Some((doc, line, column, _)) {
    raise EnumContextAt(
      doc,
      line,
      column,
      hint.map(ty => self.registry.privacy.local_type_name(doc, ty.name())),
    )
  }
  if hint is Some(ty) {
    raise ExpectedEnum(ty.name())
  }
  raise CannotInfer("enum type")
}

///|
fn Scope::variant_function(
  self : Scope,
  head : Form,
  args : ArrayView[Form],
  signature : Array[ValueType?]?,
) -> CheckedExpr raise CompileError {
  guard args.length() == 2 else { raise WrongArity("variant/fn", 2) }
  guard args is [annotation, Symbol(label) as token] else { raise InvalidEnum }
  let result = match signature {
    Some(parts) => parts[parts.length() - 1]
    None => None
  }
  let ty = if annotation is Symbol("_") {
    self.expected_enum(annotation, result)
  } else if annotation is Symbol(owner) &&
    !self.decl.bindings.contains(owner) &&
    self.records.constructor_instance(owner, result) is Some(instance) {
    instance
  } else if self.constructor_head(head, annotation) is Some((owner, slots)) &&
    (slots is Some(_) || !self.decl.bindings.contains(owner)) &&
    self.records.templates.get(owner) is Some(template) &&
    !template.is_record {
    let tag = self.template_case_tag(template, owner, label, token)
    let (bindings, site) = self.constructor_bindings(
      head, owner, template, slots, result,
    )
    let payload = template.members[tag].annotations
    if signature is Some(expected) {
      guard expected.length() == payload.length() + 1 else {
        raise self.registry.call_arity(
          token,
          label,
          payload.length(),
          expected.length() - 1,
        )
      }
      for i, pattern in payload {
        if expected[i] is Some(ty) {
          self.records.unify_argument(pattern, ty, template.params, bindings)
        }
      }
    }
    if site is Some(projection) {
      self.records.project_constructor(projection, template, bindings)
    }
    let types = self.constructor_type_arguments(site, template, bindings)
    self.records.instantiate_nominal(owner, template, types)
  } else {
    self.records.resolve_type(annotation, self.decl.bindings)
  }
  guard ty is EnumType(index, name) else { raise ExpectedEnum(ty.name()) }
  let def = self.records.enums[index]
  let tag = self.enum_case_tag(def, name, label, token)
  let key = (index, tag)
  let value = match self.records.case_closures.get(key) {
    Some(value) => value
    None => {
      let parts = def.cases[tag].payload.copy()
      parts.push(ty)
      let value = self.closure_adapter(parts, EnumConstructor(ty, index, tag))
      self.records.case_closures[key] = value
      value
    }
  }
  self.registry.observe_type(token, value.ty)
  value
}

///|
/// Keep the case token for type queries and the outer apply token for
/// payload locations. Only immediately invoked constructor values qualify.
priv struct VariantCall {
  head : Form
  annotation : Form
  label : String
  token : Form
  args : ArrayView[Form]
  apply_head : Form?
}

///|
fn Form::variant_call(self : Form) -> VariantCall? {
  match self {
    List(
      [Symbol("variant") as head, annotation, Symbol(label) as token, .. args],
    ) => Some({ head, annotation, label, token, args, apply_head: None, })
    List(
      [
        Symbol("apply") as outer,
        List([Symbol("variant/fn") as head, annotation, Symbol(label) as token]),
        .. args,
      ],
    ) =>
      Some({ head, annotation, label, token, args, apply_head: Some(outer), })
    _ => None
  }
}

///|
fn Form::needs_enum_owner(self : Form) -> Bool {
  self.variant_call() is Some({ annotation: Symbol("_"), .. })
}

///|
fn Scope::make_variant(
  self : Scope,
  call : VariantCall,
  hint~ : ValueType?,
  propagated_result~ : ValueType? = None,
) -> CheckStep raise CompileError {
  let { head, annotation, label, token, args, apply_head, } = call
  let annotation = if annotation is Symbol("_") {
    if hint is None &&
      propagated_result is Some(target) &&
      self.result_parts(target) is Some(_) {
      Symbol("result/T")
    } else {
      return self.make_typed_variant(
        self.expected_enum(annotation, hint),
        label,
        args,
        token~,
        apply_head~,
      )
    }
  } else {
    annotation
  }
  if self.constructor_head(head, annotation) is Some((owner, slots)) &&
    (slots is Some(_) || !self.decl.bindings.contains(owner)) {
    if slots is None &&
      self.records.constructor_instance(owner, hint) is Some(instance) {
      return self.make_typed_variant(instance, label, args, token~, apply_head~)
    }
    if self.records.templates.get(owner) is Some(template) &&
      !template.is_record {
      let tag = self.template_case_tag(template, owner, label, token)
      let (bindings, slots) = self.constructor_bindings(
        head, owner, template, slots, hint,
      )
      if owner == "result/T" &&
        propagated_result is Some(target) &&
        self.result_parts(target) is Some((_, _, err)) &&
        !bindings.contains(template.params[1]) {
        bindings[template.params[1]] = err
        if slots is Some(site) {
          self.records.project_constructor(site, template, bindings)
        }
      }
      return self.begin_constructor(
        label,
        Infer(owner, template, template.members[tag].annotations, bindings),
        EnumCaseTarget(tag, token, apply_head),
        args,
        slots~,
      )
    }
  }
  self.make_typed_variant(
    self.records.resolve_type(annotation, self.decl.bindings),
    label,
    args,
    token~,
    apply_head~,
  )
}

///|
fn Scope::template_case_tag(
  self : Scope,
  template : NominalTemplate,
  owner : String,
  label : String,
  token : Form,
) -> Int32 raise CompileError {
  if self.outside_opaque_owner(owner) {
    raise OpaqueEnum(owner)
  }
  guard template.members.search_by(m => m.label == label) is Some(tag) else {
    raise self.registry.unknown_case(
      token,
      owner,
      label,
      template.members.iter().map(m => m.label),
    )
  }
  if self.registry.probe is Some(query) {
    query.observe_case(token, template.declarations[tag])
  }
  tag
}

///|
fn FunctionRegistry::unknown_case(
  self : FunctionRegistry,
  token : Form,
  owner : String,
  label : String,
  candidates : Iter[String],
) -> CompileError {
  if self.token_location(token) is Some((doc, line, column, _)) {
    return UnknownCaseAt(
      doc,
      line,
      column,
      self.privacy.local_type_name(doc, owner),
      label,
      unique_suggestion(label, candidates),
    )
  }
  UnknownCase(owner, label)
}

///|
fn EnumDef::source_name(self : EnumDef, name : String) -> String {
  match self.application {
    Some((owner, _)) => owner
    None => name
  }
}

///|
fn Scope::enum_case_tag(
  self : Scope,
  def : EnumDef,
  name : String,
  label : String,
  token : Form,
) -> Int32 raise CompileError {
  let owner = def.source_name(name)
  if self.outside_opaque_owner(owner) {
    raise OpaqueEnum(owner)
  }
  guard def.tags.get(label) is Some(tag) else {
    raise self.registry.unknown_case(token, name, label, def.tags.keys())
  }
  if self.registry.probe is Some(query) {
    query.observe_case(token, def.declarations[tag])
  }
  tag
}

///|
fn Scope::make_typed_variant(
  self : Scope,
  ty : ValueType,
  label : String,
  args : ArrayView[Form],
  token~ : Form,
  apply_head~ : Form? = None,
) -> CheckStep raise CompileError {
  guard ty is EnumType(index, name) else { raise ExpectedEnum(ty.name()) }
  let def = self.records.enums[index]
  let tag = self.enum_case_tag(def, name, label, token)
  let payload = def.cases[tag].payload
  self.begin_constructor(
    label,
    Known(ty, payload),
    EnumCaseTarget(tag, token, apply_head),
    args,
  )
}

///|
fn construct_variant(
  ty : ValueType,
  index : Int32,
  tag : Int32,
  payload : Array[CheckedExpr],
) -> CheckedExpr {
  let operands : Array[CheckedExpr] = [
    { ty: I32, op: Plain("i32.const \{tag}"), operands: [], },
  ]
  operands.append(payload)
  strict_operation(ty, VariantNew(index, tag), operands)
}

///|
fn Scope::allocate_slot(self : Scope, ty : ValueType) -> Int32 {
  let slot = self.param_count + self.extra_locals.length()
  self.extra_locals.push(ty)
  slot
}

///|
priv enum PatternSpace {
  Alternatives(Array[PatternSpace], Form?)
  AnyValue
  BooleanCase(Bool)
  NullCase(ValueType)
  Present(ValueType, PatternSpace)
  ReferenceCases(ValueType, Int32)
  ConcreteHeap(ValueType, Int32, ValueType, PatternSpace)
  OtherHeapTypes(ValueType, Int32, @hashset.HashSet[ValueType])
  TextValue(String)
  TextExcept(@hashset.HashSet[String])
  IntegerRange(ValueType, Int64, Int64)
  // Slot zero is the length interval. Remaining slots constrain the prefix.
  ArrayItems(ValueType, Array[PatternSpace])
  RecordFields(Int32, String, Array[PatternSpace])
  Constructor(Int32, String, Int32, Array[PatternSpace])
}

///|
// Storage restricts the pattern domain, never the type of an extracted local.
fn packed_pattern_domain(maximum : Int32?) -> PatternSpace {
  match maximum {
    Some(limit) => IntegerRange(I32, 0L, limit.to_int64())
    None => AnyValue
  }
}

///|
const MaxArrayLength : Int64 = 4294967295L

///|
const ReferenceNull = 1

///|
const EqI31 = 2

///|
const EqArray = 4

///|
const EqStruct = 8

///|
let eq_present_kinds : Int32 = EqI31 | EqArray | EqStruct

///|
const FunctionKind = 16

///|
fn reference_cases(ty : ValueType) -> Int32 {
  match ty {
    FuncRef => ReferenceNull | FunctionKind
    NonNullFuncRef => FunctionKind
    EqRef => eq_present_kinds
    _ => ReferenceNull | eq_present_kinds
  }
}

///|
fn remaining_reference_kinds(
  regions : Array[PatternSpace],
) -> Int32 raise CompileError {
  let mut remaining = 0
  for region in regions {
    match region {
      ReferenceCases(_, kinds)
      | ConcreteHeap(_, kinds, _, _)
      | OtherHeapTypes(_, kinds, _) => remaining = remaining | kinds
      _ => raise InvalidPattern
    }
  }
  remaining
}

///|
fn missing_reference_kind(remaining : Int32) -> String {
  if (remaining & ReferenceNull) != 0 {
    return "null"
  }
  match remaining {
    EqArray => "array"
    EqStruct => "struct"
    EqI31 => "i31"
    _ => "non-null"
  }
}

///|
fn pattern_union(parts : Array[PatternSpace]) -> PatternSpace? {
  match parts {
    [] => None
    [only] => Some(only)
    _ => Some(Alternatives(parts, None))
  }
}

///|
/// Split a region into its intersection with a pattern and disjoint leftovers.
/// For a product, each leftover first disagrees at a different field.
fn TypeEnv::split_pattern(
  self : TypeEnv,
  region : PatternSpace,
  pattern : PatternSpace,
) -> (PatternSpace?, Array[PatternSpace]) {
  if pattern is AnyValue {
    return (Some(region), [])
  }
  if region is Alternatives(parts, _) {
    let inside = []
    let outside = []
    for part in parts {
      let (both, rest) = self.split_pattern(part, pattern)
      if both is Some(overlap) {
        inside.push(overlap)
      }
      outside.append(rest)
    }
    return (pattern_union(inside), outside)
  }
  if pattern is Alternatives(choices, _) {
    let mut pending = [region]
    let inside = []
    for choice in choices {
      let next = []
      for part in pending {
        let (both, rest) = self.split_pattern(part, choice)
        if both is Some(overlap) {
          inside.push(overlap)
        }
        next.append(rest)
      }
      pending = next
      if pending.is_empty() {
        return (Some(region), [])
      }
    }
    return (pattern_union(inside), pending)
  }
  if pattern is ConcreteHeap(ty, kind, target, child) {
    // Keep other heap types separate from unmatched values of this type.
    let rest = []
    let inner = match region {
      ConcreteHeap(_, category, previous, inner) if category == kind &&
        previous == target => inner
      OtherHeapTypes(_, category, excluded) if category == kind &&
        !excluded.contains(target) => {
        rest.push(OtherHeapTypes(ty, kind, excluded.insert(target)))
        AnyValue
      }
      AnyValue | ReferenceCases(_, _) => {
        let cases = match region {
          ReferenceCases(_, cases) => cases
          _ => reference_cases(ty)
        }
        if (cases & kind) == 0 {
          return (None, [region])
        }
        if cases != kind {
          rest.push(ReferenceCases(ty, cases ^ kind))
        }
        rest.push(
          OtherHeapTypes(ty, kind, @hashset.HashSet::empty().insert(target)),
        )
        AnyValue
      }
      _ => return (None, [region])
    }
    let (both, unmatched) = self.split_pattern(inner, child)
    guard both is Some(overlap) else { return (None, [region]) }
    for part in unmatched {
      rest.push(ConcreteHeap(ty, kind, target, part))
    }
    return (Some(ConcreteHeap(ty, kind, target, overlap)), rest)
  }
  if pattern is ReferenceCases(ty, selected) {
    if region is (ConcreteHeap(_, kind, _, _) | OtherHeapTypes(_, kind, _)) {
      return if (selected & kind) != 0 {
        (Some(region), [])
      } else {
        (None, [region])
      }
    }
    let available = match region {
      ReferenceCases(_, cases) => cases
      AnyValue => reference_cases(ty)
      _ => return (None, [region])
    }
    let overlap = available & selected
    if overlap == 0 {
      return (None, [region])
    }
    let rest = available ^ overlap
    return (
      Some(ReferenceCases(ty, overlap)),
      if rest == 0 {
        []
      } else {
        [ReferenceCases(ty, rest)]
      },
    )
  }
  if pattern is BooleanCase(selected) {
    return match region {
      AnyValue => (Some(pattern), [BooleanCase(!selected)])
      BooleanCase(v) if v == selected => (Some(region), [])
      _ => (None, [region])
    }
  }
  if pattern is NullCase(ty) {
    return match region {
      AnyValue => (Some(pattern), [Present(ty, AnyValue)])
      NullCase(_) => (Some(region), [])
      _ => (None, [region])
    }
  }
  if pattern is Present(ty, child) {
    let inner = match region {
      AnyValue => AnyValue
      Present(_, inner) => inner
      _ => return (None, [region])
    }
    let (both, rest) = self.split_pattern(inner, child)
    guard both is Some(overlap) else { return (None, [region]) }
    let outside = []
    if region is AnyValue {
      outside.push(NullCase(ty))
    }
    for part in rest {
      outside.push(Present(ty, part))
    }
    return (Some(Present(ty, overlap)), outside)
  }
  if pattern is TextValue(literal) {
    let excluded = match region {
      AnyValue => @hashset.HashSet::empty()
      TextExcept(excluded) if !excluded.contains(literal) => excluded
      TextValue(value) if value == literal => return (Some(region), [])
      _ => return (None, [region])
    }
    return (Some(pattern), [TextExcept(excluded.insert(literal))])
  }
  if pattern is IntegerRange(ty, first, last) {
    let (low, high) = match region {
      IntegerRange(_, low, high) => (low, high)
      AnyValue => integer_pattern_domain(ty)
      _ => return (None, [region])
    }
    if last < low || first > high {
      return (None, [region])
    }
    let left = if first > low { first } else { low }
    let right = if last < high { last } else { high }
    let outside = []
    if low < left {
      outside.push(IntegerRange(ty, low, left - 1L))
    }
    if right < high {
      outside.push(IntegerRange(ty, right + 1L, high))
    }
    return (Some(IntegerRange(ty, left, right)), outside)
  }
  let remaining = []
  let (fields, product, rebuild) : (
    Array[PatternSpace],
    Array[PatternSpace],
    (Array[PatternSpace]) -> PatternSpace,
  ) = match pattern {
    Constructor(index, name, tag, fields) => {
      let product = match region {
        Constructor(other_index, _, other_tag, args) if other_index == index &&
          other_tag == tag => args.copy()
        AnyValue => {
          for other, variant in self.enums[index].cases {
            if other != tag {
              remaining.push(
                Constructor(
                  index,
                  name,
                  other,
                  Array::make(variant.payload.length(), AnyValue),
                ),
              )
            }
          }
          Array::make(fields.length(), AnyValue)
        }
        _ => return (None, [region])
      }
      (fields, product, args => Constructor(index, name, tag, args))
    }
    ArrayItems(ty, fields) => {
      // Compare lengths first. A shorter prefix leaves any constraints
      // on later elements intact, including when an exact length is split off.
      let product = match region {
        ArrayItems(_, args) => args.copy()
        AnyValue => [IntegerRange(I32, 0L, MaxArrayLength)]
        _ => return (None, [region])
      }
      (fields, product, args => ArrayItems(ty, args))
    }
    RecordFields(index, name, fields) => {
      let product = match region {
        AnyValue => Array::make(fields.length(), AnyValue)
        RecordFields(other, _, args) if other == index => args.copy()
        _ => return (None, [region])
      }
      (fields, product, args => RecordFields(index, name, args))
    }
    _ => return (Some(region), [])
  }
  for i, field in fields {
    // Grow an array region only after its length admits this element.
    if i == product.length() {
      product.push(
        if pattern is ArrayItems(BytesType, _) {
          packed_pattern_domain(Some(255))
        } else {
          AnyValue
        },
      )
    } else if product[i] is AnyValue &&
      !(field is AnyValue) &&
      pattern is RecordFields(index, _, _) {
      // A guard may have cleared the previous constraint on a mutable
      // field. Its storage width still applies when we test it again.
      product[i] = packed_pattern_domain(self.types[index].packed_max(i))
    }
    let (both, outside) = self.split_pattern(product[i], field)
    guard both is Some(overlap) else { return (None, [region]) }
    for part in outside {
      let args = product.copy()
      args[i] = part
      remaining.push(rebuild(args))
    }
    product[i] = overlap
  }
  (Some(rebuild(product)), remaining)
}

///|
/// A failed guard can have written through an alias to any mutable field.
/// Enum tags and immutable fields keep their constraints across the guard.
fn TypeEnv::after_pattern_guard(
  self : TypeEnv,
  region : PatternSpace,
) -> PatternSpace? {
  if region is Alternatives(parts, _) {
    let mut changed = false
    let updated = parts.map(part => {
      if self.after_pattern_guard(part) is Some(next) {
        changed = true
        next
      } else {
        part
      }
    })
    return if changed { Some(Alternatives(updated, None)) } else { None }
  }
  if region is ConcreteHeap(ty, kind, target, child) {
    return self
      .after_pattern_guard(child)
      .map(next => ConcreteHeap(ty, kind, target, next))
  }
  if region is Present(ty, inner) {
    return self.after_pattern_guard(inner).map(next => Present(ty, next))
  }
  let fields = match region {
    // A guard can replace any element through an alias, but length is fixed.
    ArrayItems(ty, fields) if fields.length() > 1 =>
      return Some(ArrayItems(ty, [fields[0]]))
    Constructor(_, _, _, fields) | RecordFields(_, _, fields) => fields
    _ => return None
  }
  let mut changed = None
  for i, field in fields {
    if field is AnyValue {
      continue
    }
    let next = if region is RecordFields(index, _, _) &&
      self.types[index].mutable_fields.contains(self.types[index].fields[i].0) {
      Some(AnyValue)
    } else {
      self.after_pattern_guard(field)
    }
    if next is Some(space) {
      let updated = match changed {
        Some(parts) => parts
        None => {
          let parts = fields.copy()
          changed = Some(parts)
          parts
        }
      }
      updated[i] = space
    }
  }
  guard changed is Some(updated) else { return None }
  match region {
    Constructor(i, n, t, _) => Some(Constructor(i, n, t, updated))
    RecordFields(i, n, _) => Some(RecordFields(i, n, updated))
    _ => None
  }
}

///|
fn TypeEnv::subtract_pattern(
  self : TypeEnv,
  regions : Array[PatternSpace],
  pattern : PatternSpace,
) -> Array[PatternSpace]? {
  let next = []
  let mut useful = false
  for region in regions {
    let (intersection, outside) = self.split_pattern(region, pattern)
    if intersection is Some(_) {
      useful = true
    }
    next.append(outside)
  }
  if useful {
    Some(next)
  } else {
    None
  }
}

///|
/// Check each nested alternative with the other fields of its arm in place.
/// Rebuild only the path to the choice, keeping sibling unions intact.
fn TypeEnv::check_nested_choices(
  self : TypeEnv,
  registry : FunctionRegistry,
  regions : Array[PatternSpace],
  pattern : PatternSpace,
  enclosing : (PatternSpace) -> PatternSpace,
) -> Unit raise CompileError {
  let (fields, rebuild) : (
    Array[PatternSpace],
    (Array[PatternSpace]) -> PatternSpace,
  ) = match pattern {
    Alternatives(choices, marker) => {
      let mut remaining = regions
      for i, choice in choices {
        guard self.subtract_pattern(remaining, enclosing(choice)) is Some(next) else {
          raise registry.unreachable_nested_choice(marker, i)
        }
        self.check_nested_choices(registry, remaining, choice, enclosing)
        remaining = next
      }
      return
    }
    ConcreteHeap(ty, kind, target, child) => {
      self.check_nested_choices(registry, regions, child, part => {
        enclosing(ConcreteHeap(ty, kind, target, part))
      })
      return
    }
    Present(ty, child) => {
      self.check_nested_choices(registry, regions, child, part => {
        enclosing(Present(ty, part))
      })
      return
    }
    Constructor(index, name, tag, fields) =>
      (fields, parts => Constructor(index, name, tag, parts))
    ArrayItems(ty, fields) => (fields, parts => ArrayItems(ty, parts))
    RecordFields(index, name, fields) =>
      (fields, parts => RecordFields(index, name, parts))
    _ => return
  }
  for i, child in fields {
    self.check_nested_choices(registry, regions, child, part => {
      let updated = fields.copy()
      updated[i] = part
      enclosing(rebuild(updated))
    })
  }
}

///|
fn TypeEnv::missing_pattern(
  self : TypeEnv,
  region : PatternSpace,
  owner : String,
  label : String,
) -> CompileError {
  match region {
    Alternatives(parts, _) => self.missing_pattern(parts[0], owner, label)
    ConcreteHeap(ty, kind, _, _) | OtherHeapTypes(ty, kind, _) =>
      MissingCase(ty.name(), missing_reference_kind(kind))
    ReferenceCases(ty, remaining) =>
      MissingCase(ty.name(), missing_reference_kind(remaining))
    IntegerRange(ty, low, _) => MissingCase(ty.name(), low.to_string())
    TextValue(text) =>
      MissingCase("text/T", @json.Json::string(text).stringify())
    TextExcept(_) => MissingCase("text/T", "_")
    BooleanCase(selected) => MissingCase("bool/T", selected.to_string())
    NullCase(ty) => MissingCase(ty.name(), "null")
    Present(ty, AnyValue) => MissingCase(ty.name(), "non-null")
    Present(ty, _) => MissingCase(ty.name(), self.record_witness(region))
    AnyValue => MissingCase(owner, label)
    ArrayItems(ty, _) => MissingCase(ty.name(), self.record_witness(region))
    RecordFields(_, name, _) => MissingCase(name, self.record_witness(region))
    Constructor(index, name, tag, fields) => {
      let label = self.enums[index].cases[tag].label
      for field in fields {
        if !(field is AnyValue) {
          return self.missing_pattern(field, name, label)
        }
      }
      MissingCase(name, label)
    }
  }
}

///|
fn TypeEnv::record_witness(self : TypeEnv, space : PatternSpace) -> String {
  match space {
    Alternatives(parts, _) => self.record_witness(parts[0])
    Constructor(index, _, tag, fields) => {
      let parts = [self.enums[index].cases[tag].label]
      for field in fields {
        parts.push(self.record_witness(field))
      }
      "(" + parts.join(" ") + ")"
    }
    IntegerRange(I64, low, _) => "(i64/literal \"" + low.to_string() + "\")"
    IntegerRange(_, low, _) => low.to_string()
    TextValue(literal) => @json.Json::string(literal).stringify()
    BooleanCase(value) => value.to_string()
    NullCase(_) => "null"
    Present(_, inner) => "(non-null " + self.record_witness(inner) + ")"
    ArrayItems(ty, [IntegerRange(_, low, _), .. items]) => {
      // The shortest missing length is at most one beyond a written pattern.
      let parts = [if ty is BytesType { ":bytes" } else { ":array" }]
      for i in 0..<low.to_int() {
        parts.push(
          if i < items.length() {
            self.record_witness(items[i])
          } else {
            "_"
          },
        )
      }
      "(" + parts.join(" ") + ")"
    }
    RecordFields(index, _, fields) => {
      let parts = []
      for i, field in fields {
        if !(field is AnyValue) {
          parts.push(
            self.types[index].fields[i].0 + " " + self.record_witness(field),
          )
        }
      }
      "{" + parts.join(" ") + "}"
    }
    _ => "_"
  }
}

///|
fn checked_if(
  condition : CheckedExpr,
  yes : CheckedExpr,
  no : CheckedExpr,
  likely~ : Bool? = None,
) -> CheckedExpr {
  let ty = yes.ty
  if condition.ty is Never(_) {
    let exit = match ty {
      Never(_) => ty
      value => Never(value)
    }
    return { ..condition, ty: exit, }
  }
  {
    ty,
    op: Conditional(likely, skip_arms=None),
    operands: [
      condition,
      { ty, op: ThenArm, operands: [yes], },
      { ty, op: ElseArm, operands: [no], },
    ],
  }
}

///|
priv struct PatternBinding {
  token : Form
  value : CheckedExpr
}

///|
fn Scope::record_pattern_binding(
  self : Scope,
  name : String,
  binding : PatternBinding,
  fields : Map[String, PatternBinding],
) -> Unit raise CompileError {
  if name == "_" {
    return
  }
  if fields.get(name) is Some(previous) {
    raise duplicate_binding(
      self.registry.documents,
      name,
      binding.token,
      other=previous.token,
    )
  }
  self.registry.observe_type(binding.token, binding.value.ty)
  fields[name] = binding
}

///|
fn integer_pattern_domain(ty : ValueType) -> (Int64, Int64) {
  if ty is I32 {
    (-2147483648L, 2147483647L)
  } else {
    (-9223372036854775808L, 9223372036854775807L)
  }
}

///|
fn integer_pattern_bound(
  ty : ValueType,
  bound : Form,
) -> Int64 raise CompileError {
  match (ty, bound) {
    (I32, Number(n)) => i32_literal(n).to_int64()
    (I64, List([Symbol("i64/literal"), .. args])) => read_i64_literal(args)
    _ => raise InvalidPattern
  }
}

///|
fn Scope::check_record_fields(
  self : Scope,
  form : Form,
  value : CheckedExpr,
  projections : Map[String, PatternBinding],
  tests : Array[CheckedExpr]?,
) -> PatternSpace raise CompileError {
  let children = self.project_binding_fields(form, value)
  guard value.ty is Record(index, name) else {
    raise ExpectedRecord(value.ty.name())
  }
  let fields = Array::make(self.records.types[index].fields.length(), AnyValue)
  for i = children.length() - 1; i >= 0; i = i - 1 {
    let (field, pattern, projected) = children[i]
    fields[field] = if pattern is Keyword(name) {
      self.record_pattern_binding(
        name,
        { token: pattern, value: projected, },
        projections,
      )
      AnyValue
    } else if pattern.is_binding_pattern() {
      self.check_record_fields(pattern, projected, projections, tests)
    } else {
      self.check_pattern(
        pattern,
        projected,
        projections,
        tests,
        packed_max=self.records.types[index].packed_max(field),
      )
    }
  }
  if fields.iter().all(p => p is AnyValue) {
    AnyValue
  } else {
    RecordFields(index, name, fields)
  }
}

///|
fn FunctionRegistry::merge_choice_bindings(
  self : FunctionRegistry,
  marker : Form?,
  shared : Map[String, PatternBinding],
  projections : Map[String, PatternBinding],
  choice_index : Int32,
  selector : Int32?,
) -> Unit raise CompileError {
  fn mismatch(name : String, extra : Bool) -> CompileError {
    if marker is Some(head) &&
      self.token_location(head, target=Argument(choice_index, false))
      is Some((doc, line, column, _)) {
      if extra {
        ExtraPatternBindingAt(doc, line, column, name)
      } else {
        MissingPatternBindingAt(doc, line, column, name)
      }
    } else {
      MissingPatternBinding(name)
    }
  }
  if choice_index == 0 {
    for name, value in projections {
      shared[name] = value
    }
  } else {
    for name, previous in shared {
      guard projections.get(name) is Some(current) else {
        raise mismatch(name, false)
      }
      if current.value.ty != previous.value.ty {
        let expected = previous.value.ty.name()
        let actual = current.value.ty.name()
        if self.token_location(current.token) is Some((doc, line, column, _)) {
          raise PatternBindingTypeAt(
            doc,
            line,
            column,
            name,
            self.privacy.local_type_name(doc, expected),
            self.privacy.local_type_name(doc, actual),
          )
        }
        raise PatternBindingType(name, expected, actual)
      }
      if physical_equal(current.value, previous.value) {
        continue
      }
      let slot = selector.unwrap()
      let selected : CheckedExpr = {
        ty: I32,
        op: LocalGet(slot),
        operands: [],
      }
      shared[name] = {
        ..previous,
        value: checked_if(
          scalar_literal_test(selected, (choice_index + 1).to_string()),
          current.value,
          previous.value,
        ),
      }
    }
    for name, _ in projections {
      if !shared.contains(name) {
        raise mismatch(name, true)
      }
    }
  }
}

///|
fn any_pattern_condition(conditions : Array[CheckedExpr]) -> CheckedExpr {
  let mut condition = conditions[conditions.length() - 1]
  for j = conditions.length() - 2; j >= 0; j = j - 1 {
    condition = checked_if(
      conditions[j],
      { ty: BoolType, op: Plain("i32.const 1"), operands: [], },
      condition,
    )
  }
  condition
}

///|
fn choice_selector(
  choice_conditions : Array[CheckedExpr],
  slot : Int32,
) -> CheckedExpr {
  // Zero falls through. Positive indices select the projections of the first match.
  let mut selected : CheckedExpr = {
    ty: I32,
    op: Plain("i32.const 0"),
    operands: [],
  }
  for j = choice_conditions.length() - 1; j >= 0; j = j - 1 {
    selected = checked_if(
      choice_conditions[j],
      { ty: I32, op: Plain("i32.const \{j+1}"), operands: [], },
      selected,
    )
  }
  { ty: I32, op: LocalTee(slot), operands: [selected], }
}

///|
fn Scope::bind_pattern_aliases(
  self : Scope,
  form : Form,
  value : CheckedExpr,
  bindings : Map[String, PatternBinding],
) -> Form raise CompileError {
  let mut inner = form
  while inner is List([Keyword("as"), .. args]) {
    guard args is [pattern, Symbol(name) as token] else { raise InvalidPattern }
    self.record_pattern_binding(name, { token, value, }, bindings)
    inner = pattern
  }
  inner
}

///|
fn Scope::check_packed_bound(
  self : Scope,
  token : Form,
  limit : Int32,
) -> Unit raise CompileError {
  if token is Number(n) && n >= 0 && n <= limit.to_double() && n == n.trunc() {
    return
  }
  if source_token_position(self.registry.documents, token)
    is Some((doc, line, column)) {
    raise InvalidPatternAt(
      doc,
      line,
      column,
      if limit == 255 {
        "expected a byte pattern from 0 through 255"
      } else {
        "expected a packed field pattern from 0 through 65535"
      },
    )
  }
  raise InvalidPattern
}

///|
fn Scope::check_sequence_pattern(
  self : Scope,
  kind : String,
  items : ArrayView[Form],
  value : CheckedExpr,
  projections : Map[String, PatternBinding],
  tests : Array[CheckedExpr]?,
) -> PatternSpace raise CompileError {
  let (element, load) = if kind == "bytes" {
    require_type(value.ty, BytesType)
    self.records.uses_bytes = true
    (I32, "array.get_u $bytes")
  } else {
    guard value.ty is ArrayType(index, _) else {
      raise ExpectedArray(value.ty.name())
    }
    (self.records.array_elements[index], "array.get $a\{index}")
  }
  let (items, open) = match items {
    [.. prefix, Keyword("rest")] => (prefix, true)
    _ => (items, false)
  }
  if open && items.is_empty() {
    return AnyValue
  }
  // Short-circuit the length test before any element projection.
  let size = items.length().to_int64()
  if tests is Some(conditions) {
    conditions.push(
      scalar_literal_test(
        self.array_length(value),
        size.to_string(),
        comparison=if open { "ge_u" } else { "eq" },
      ),
    )
  }
  let fields = [
    IntegerRange(I32, size, if open { MaxArrayLength } else { size }),
  ]
  for i, item in items {
    if item is Keyword("rest") {
      if source_token_position(self.registry.documents, item)
        is Some((doc, line, column)) {
        raise InvalidPatternAt(
          doc,
          line,
          column,
          if kind == "bytes" {
            "put :rest once at the end of a byte pattern"
          } else {
            "put :rest once at the end of an array pattern"
          },
        )
      }
      raise InvalidPattern
    }
    let projected = strict_operation(element, Plain(load), [
      value,
      { ty: I32, op: Plain("i32.const \{i}"), operands: [], },
    ])
    fields.push(
      self.check_pattern(
        item,
        projected,
        projections,
        tests,
        packed_max=if value.ty is BytesType { Some(255) } else { None },
      ),
    )
  }
  return ArrayItems(value.ty, fields)
}

///|
fn Scope::check_pattern(
  self : Scope,
  form : Form,
  value : CheckedExpr,
  projections : Map[String, PatternBinding],
  tests : Array[CheckedExpr]?,
  packed_max~ : Int32? = None,
  presence_known~ : Bool = false,
) -> PatternSpace raise CompileError {
  let form = self.bind_pattern_aliases(form, value, projections)
  if form is List([Keyword("or") as marker, .. choices]) {
    guard choices.length() >= 2 else { raise InvalidPattern }
    let shared = Map([])
    let mut slot = None
    let conditions = []
    let spaces = []
    let mut remaining = [packed_pattern_domain(packed_max)]
    for j, choice in choices {
      let fields = Map([])
      let predicates = []
      let space = self.check_pattern(
        choice,
        value,
        fields,
        Some(predicates),
        packed_max~,
      ) catch {
        UnreachablePattern =>
          raise self.registry.unreachable_nested_choice(Some(marker), j)
        err => raise err
      }
      guard self.records.subtract_pattern(remaining, space) is Some(next) else {
        raise self.registry.unreachable_nested_choice(Some(marker), j)
      }
      remaining = next
      spaces.push(space)
      conditions.push(pattern_condition(predicates))
      if j == 0 && !fields.is_empty() {
        slot = Some(self.allocate_slot(I32))
      }
      self.registry.merge_choice_bindings(Some(marker), shared, fields, j, slot)
    }
    if tests is Some(all) {
      if slot is Some(index) {
        all.push(choice_selector(conditions, index))
      } else if !remaining.is_empty() {
        all.push(any_pattern_condition(conditions))
      }
    }
    for name, expr in shared {
      self.record_pattern_binding(name, expr, projections)
    }
    return Alternatives(spaces, Some(marker))
  }
  if form is Symbol(name) {
    self.record_pattern_binding(name, { token: form, value, }, projections)
    return AnyValue
  }
  if form is List([Keyword("array" | "bytes" as kind), .. items]) {
    return self.check_sequence_pattern(kind, items, value, projections, tests)
  }
  if form.is_binding_pattern() && !(value.ty is EnumType(_, _)) {
    if !(value.ty is Record(_, _)) {
      let fallback = if value.ty.non_null_type() is Some(_) ||
        value.ty is (EqRef | NonNullFuncRef) {
        InvalidPattern
      } else {
        ExpectedEnum(value.ty.name())
      }
      raise self.pattern_shape_error(form, value.ty, fallback~)
    }
    check_destructuring_binder(
      form,
      Set([]),
      self.registry.documents,
      match_scope=self.registry.privacy,
    )
    return self.check_record_fields(form, value, projections, tests)
  }
  if value.ty is (EqRef | Nullable(EqRef) | FuncRef | NonNullFuncRef) {
    match form {
      List([Keyword("is"), annotation, child]) => {
        let (ty, kind) = self.concrete_pattern_type(annotation, value.ty)
        let narrowed = narrow_reference_pattern(value, ty, tests)
        return ConcreteHeap(
          value.ty,
          kind,
          ty,
          self.check_pattern(child, narrowed, projections, tests),
        )
      }
      List([Symbol(kind), Symbol(binder) as token]) if value.ty
        is (EqRef | Nullable(EqRef)) &&
        eq_pattern_kind(kind) is Some((ty, cases)) => {
        let narrowed = narrow_reference_pattern(value, ty, tests)
        self.record_pattern_binding(
          binder,
          { token, value: narrowed, },
          projections,
        )
        return ReferenceCases(value.ty, cases)
      }
      List([Symbol("non-null"), Symbol(binder) as token]) if value.ty
        is (EqRef | NonNullFuncRef) => {
        self.record_pattern_binding(binder, { token, value, }, projections)
        return AnyValue
      }
      Null if value.ty is (EqRef | NonNullFuncRef) => raise UnreachablePattern
      _ if value.ty is (EqRef | NonNullFuncRef) => raise InvalidPattern
      _ => ()
    }
  }
  if value.ty.non_null_type() is Some(element) {
    let is_null : CheckedExpr = {
      ty: BoolType,
      op: Plain("ref.is_null"),
      operands: [value],
    }
    match form {
      Null => {
        if !presence_known && tests is Some(conditions) {
          conditions.push(is_null)
        }
        return if element is (EqRef | NonNullFuncRef) {
          ReferenceCases(value.ty, ReferenceNull)
        } else {
          NullCase(value.ty)
        }
      }
      List([Symbol("non-null"), child]) => {
        // The null test dominates every nested projection and binding.
        // A known presence applies only to this subject, never its fields.
        if !presence_known && tests is Some(conditions) {
          conditions.push({
            ty: BoolType,
            op: Plain("i32.eqz"),
            operands: [is_null],
          })
        }
        let narrowed : CheckedExpr = {
          ty: element,
          op: Plain("ref.as_non_null"),
          operands: [value],
        }
        if element is (EqRef | NonNullFuncRef) {
          guard child is Symbol(binder) else { raise InvalidPattern }
          self.record_pattern_binding(
            binder,
            { token: child, value: narrowed, },
            projections,
          )
          return ReferenceCases(value.ty, reference_cases(element))
        }
        return Present(
          value.ty,
          self.check_pattern(child, narrowed, projections, tests),
        )
      }
      _ => raise InvalidPattern
    }
  }
  if form is Boolean(b) {
    require_type(value.ty, BoolType)
    if tests is Some(conditions) {
      conditions.push(
        if b {
          value
        } else {
          { ty: BoolType, op: Plain("i32.eqz"), operands: [value], }
        },
      )
    }
    return BooleanCase(b)
  }
  if form is List([Keyword("range"), .. bounds]) {
    guard bounds is [first, last] else { raise InvalidPattern }
    if packed_max is Some(limit) {
      self.check_packed_bound(first, limit)
      self.check_packed_bound(last, limit)
    }
    let low = integer_pattern_bound(value.ty, first)
    let high = integer_pattern_bound(value.ty, last)
    guard low <= high else { raise InvalidPattern }
    if tests is Some(conditions) {
      if low == high {
        conditions.push(scalar_literal_test(value, low.to_string()))
      } else {
        let (minimum, maximum) = if packed_max is Some(limit) {
          (0L, limit.to_int64())
        } else {
          integer_pattern_domain(value.ty)
        }
        if low != minimum {
          conditions.push(
            scalar_literal_test(value, low.to_string(), comparison="ge_s"),
          )
        }
        if high != maximum {
          conditions.push(
            scalar_literal_test(value, high.to_string(), comparison="le_s"),
          )
        }
      }
    }
    return IntegerRange(value.ty, low, high)
  }
  if form is Text(literal) {
    require_type(value.ty, TextType)
    if tests is Some(conditions) {
      conditions.push(self.records.text_literal_test(value, literal))
    }
    return TextValue(literal)
  }
  let integer = match form {
    Number(n) => {
      require_type(value.ty, I32)
      if packed_max is Some(limit) {
        self.check_packed_bound(form, limit)
      }
      Some(i32_literal(n).to_int64())
    }
    List([Symbol("i64/literal"), .. args]) => {
      require_type(value.ty, I64)
      Some(read_i64_literal(args))
    }
    _ => None
  }
  if integer is Some(k) {
    if tests is Some(conditions) {
      conditions.push(scalar_literal_test(value, k.to_string()))
    }
    return IntegerRange(value.ty, k, k)
  }
  guard form is List([Symbol(label) as token, .. args]) else {
    raise InvalidPattern
  }
  guard value.ty is EnumType(index, name) else {
    raise ExpectedEnum(value.ty.name())
  }
  let def = self.records.enums[index]
  // A bracket or brace group can also spell a real list or map case.
  // Prefer that case and retain the visibility check for opaque enums.
  let tag = self.enum_case_tag(def, name, label, token) catch {
    UnknownCase(_, _) as cause =>
      raise self.pattern_shape_error(form, value.ty, fallback=cause)
    cause => raise cause
  }
  let payload = def.cases[tag].payload
  if self.registry.probe is Some(query) &&
    query.answer is None &&
    physical_equal(query.token, token) {
    query.variant_signature(self.records, value.ty, tag)
  }
  guard args.length() == payload.length() else {
    raise self.registry.call_arity(
      token,
      label,
      payload.length(),
      args.length(),
    )
  }
  if tests is Some(conditions) {
    conditions.push({
      ty: BoolType,
      op: Plain("i32.eq"),
      operands: [
        { ty: I32, op: Plain("struct.get $e\{index} 0"), operands: [value], },
        { ty: I32, op: Plain("i32.const \{tag}"), operands: [], },
      ],
    })
  }
  let cast : CheckedExpr = {
    ty: value.ty,
    op: Plain("ref.cast (ref $e\{index}c\{tag})"),
    operands: [value],
  }
  let fields = []
  for i, arg in args {
    fields.push(
      self.check_pattern(
        arg,
        {
          ty: payload[i],
          op: Plain("struct.get $e\{index}c\{tag} \{i+1}"),
          operands: [cast],
        },
        projections,
        tests,
      ),
    )
  }
  Constructor(index, name, tag, fields)
}

///|
priv struct MatchBodies {
  head : Form
  context : ArmContext
  arms : Array[(CheckedExpr?, Array[CheckedExpr], InferredArm)]
  mut ty : ValueType
}

///|
fn MatchBodies::add(
  self : MatchBodies,
  scope : Scope,
  condition : CheckedExpr?,
  bindings : Array[CheckedExpr],
  body : Form,
) -> Unit raise CompileError {
  let arm = self.context.check_arm(scope, body)
  self.arms.push((condition, bindings, arm))
}

///|
fn MatchBodies::finish(
  self : MatchBodies,
  scope : Scope,
) -> Array[(CheckedExpr?, CheckedExpr)] raise CompileError {
  let branches = []
  // Compare in source order even when a later arm was ready first.
  for index, entry in self.arms {
    let (condition, bindings, arm) = entry
    let expr = self.context.resolve(scope, arm)
    self.ty = join_results(self.ty, expr.ty) catch {
      TypeMismatch(expected, actual) as err => {
        guard scope.registry.token_location(self.head, target=ArmBody(index))
          is Some((doc, line, column, _)) else {
          raise err
        }
        let privacy = scope.registry.privacy
        raise MatchArmTypeAt(
          doc,
          line,
          column,
          index + 1,
          privacy.local_type_name(doc, expected),
          privacy.local_type_name(doc, actual),
        )
      }
      err => raise err
    }
    branches.push((condition, with_pattern_bindings(bindings, expr)))
  }
  branches
}

///|
fn Scope::check_bool_match(
  self : Scope,
  head : Form,
  value : CheckedExpr,
  arms : ArrayView[Form],
  bodies : MatchBodies,
) -> InferredArm raise CompileError {
  guard arms is [first, .. rest] else { raise MissingCase("bool/T", "false") }
  guard first is List([pattern, first_body]) else { raise InvalidPattern }
  if pattern is Symbol("_") {
    if !rest.is_empty() {
      raise self.registry.unreachable_arm(head, 1)
    }
    bodies.add(self, None, [], first_body)
    return bodies.context.lower(() => {
      let branch = bodies.finish(self)[0].1
      {
        ty: branch.ty,
        op: ResultBlock,
        operands: [
          { ty: UnitType, op: Plain("drop"), operands: [value], },
          branch,
        ],
      }
    })
  }
  guard pattern is Boolean(b) else {
    raise self.pattern_shape_error(pattern, value.ty)
  }
  guard rest is [last, .. extra] else {
    raise MissingCase("bool/T", (!b).to_string())
  }
  guard last is List([other, last_body]) else { raise InvalidPattern }
  match other {
    Boolean(v) => if b == v { raise self.registry.unreachable_arm(head, 1) }
    Symbol("_") => ()
    _ => raise self.pattern_shape_error(other, value.ty)
  }
  if !extra.is_empty() {
    raise self.registry.unreachable_arm(head, 2)
  }
  bodies.add(self, None, [], first_body)
  bodies.add(self, None, [], last_body)
  fn lower() -> CheckedExpr raise CompileError {
    let branches = bodies.finish(self)
    let first_branch = branches[0].1
    let last_branch = branches[1].1
    let ty = bodies.ty
    let condition = if b {
      value
    } else {
      { ty: BoolType, op: Plain("i32.eqz"), operands: [value], }
    }
    checked_if(condition, first_branch.as_result(ty), last_branch.as_result(ty))
  }
  bodies.context.lower(lower)
}

///|
fn Scope::i32_pattern_labels(
  self : Scope,
  pattern : Form,
) -> Array[Int32] raise CompileError {
  match pattern {
    Number(n) => [i32_literal(n)]
    List([Keyword("or"), .. choices]) if choices.length() >= 2 => {
      let labels = []
      for choice in choices {
        guard choice is Number(n) else {
          raise self.pattern_shape_error(choice, I32)
        }
        labels.push(i32_literal(n))
      }
      labels
    }
    _ => raise self.pattern_shape_error(pattern, I32)
  }
}

///|
fn i32_pattern_test(saved : CheckedExpr, labels : Array[Int32]) -> CheckedExpr {
  let mut condition = scalar_literal_test(saved, labels[0].to_string())
  for i = 1; i < labels.length(); i = i + 1 {
    let alternative = scalar_literal_test(saved, labels[i].to_string())
    condition = {
      ty: BoolType,
      op: Plain("i32.or"),
      operands: [condition, alternative],
    }
  }
  condition
}

///|
fn Scope::check_i32_match(
  self : Scope,
  head : Form,
  value : CheckedExpr,
  arms : ArrayView[Form],
  bodies : MatchBodies,
) -> InferredArm raise CompileError {
  let labels : Map[Int32, Int32] = Map([])
  let arm_labels = []
  let mut has_default = false
  let mut low = 2147483647
  let mut high = -2147483648
  for i, arm in arms {
    guard arm is List([pattern, body]) else { raise InvalidPattern }
    if pattern is Symbol("_") {
      if i + 1 != arms.length() {
        raise self.registry.unreachable_arm(head, i + 1)
      }
      has_default = true
      arm_labels.push([])
    } else {
      let choices = self.i32_pattern_labels(pattern)
      for j, k in choices {
        if labels.contains(k) {
          raise self.registry.unreachable_choice(head, i, j, choices.length())
        }
        labels[k] = i
        if k < low {
          low = k
        }
        if k > high {
          high = k
        }
      }
      arm_labels.push(choices)
    }
    bodies.add(self, None, [], body)
  }
  let count = labels.length()
  if !has_default {
    raise MissingCase("i32/T", "_")
  }
  fn lower() -> CheckedExpr raise CompileError {
    let checked_arms = bodies.finish(self)
    let ty = bodies.ty
    let span = high.to_int64() - low.to_int64() + 1
    if count >= 3 && span <= 2 * count.to_int64() && span <= 2147483647 {
      let targets = Array::make(span.to_int(), checked_arms.length() - 1)
      for label, arm in labels {
        targets[label - low] = arm
      }
      let selector = if low == 0 {
        value
      } else {
        {
          ty: I32,
          op: Plain("i32.sub"),
          operands: [
            value,
            { ty: I32, op: Plain("i32.const \{low}"), operands: [], },
          ],
        }
      }
      let operands = [selector]
      for entry in checked_arms {
        operands.push(entry.1.as_result(ty))
      }
      return { ty, op: BranchTable(targets), operands, }
    }
    let slot = self.allocate_slot(I32)
    let saved = CheckedExpr::{ ty: I32, op: LocalGet(slot), operands: [], }
    let branches = []
    for i, choices in arm_labels {
      let condition = if choices.is_empty() {
        None
      } else {
        Some(i32_pattern_test(saved, choices))
      }
      branches.push((condition, checked_arms[i].1))
    }
    emit_match(value, slot, branches, ty)
  }
  bodies.context.lower(lower)
}

///|
fn scalar_literal_test(
  saved : CheckedExpr,
  literal : String,
  comparison~ : String = "eq",
) -> CheckedExpr {
  let prefix = saved.ty.wat()
  {
    ty: BoolType,
    op: Plain(prefix + "." + comparison),
    operands: [
      saved,
      { ty: saved.ty, op: Plain(prefix + ".const " + literal), operands: [], },
    ],
  }
}

///|
fn Scope::literal_pattern_test(
  self : Scope,
  saved : CheckedExpr,
  pattern : Form,
) -> (String, CheckedExpr) raise CompileError {
  match (saved.ty, pattern) {
    (BoolType, Boolean(b)) =>
      (
        b.to_string(),
        if b {
          saved
        } else {
          { ty: BoolType, op: Plain("i32.eqz"), operands: [saved], }
        },
      )
    (I32, Number(n)) => {
      let label = i32_literal(n).to_string()
      (label, scalar_literal_test(saved, label))
    }
    (I64, List([Symbol("i64/literal"), .. args])) => {
      let label = read_i64_literal(args).to_string()
      (label, scalar_literal_test(saved, label))
    }
    (TextType, Text(text)) =>
      (text, self.records.text_literal_test(saved, text))
    _ => raise self.pattern_shape_error(pattern, saved.ty)
  }
}

///|
fn Form::has_scalar_alias(self : Form) -> Bool {
  match self {
    List([Keyword("as"), ..]) => true
    List([Keyword("or"), .. choices]) =>
      choices.iter().any(choice => choice is List([Keyword("as"), ..]))
    _ => false
  }
}

///|
/// All bindings in a scalar pattern refer to the saved subject, including
/// bindings contributed by separate alternatives of the same group.
fn Scope::scalar_pattern_aliases(
  self : Scope,
  pattern : Form,
  saved : CheckedExpr,
  slot : Int32,
  literal : Int32?,
) -> (Form, Scope) raise CompileError {
  let whole = Map([])
  let inner = self.bind_pattern_aliases(pattern, saved, whole)
  let form = match inner {
    List([Keyword("or") as marker, .. choices]) => {
      guard choices.length() >= 2 else { raise InvalidPattern }
      let normalized = [marker]
      let shared = Map([])
      for i, choice in choices {
        let aliases = Map([])
        normalized.push(self.bind_pattern_aliases(choice, saved, aliases))
        self.registry.merge_choice_bindings(
          Some(marker),
          shared,
          aliases,
          i,
          None,
        )
      }
      for name, binding in shared {
        self.record_pattern_binding(name, binding, whole)
      }
      List(normalized)
    }
    _ => inner
  }
  let scope = { ..self, locals: self.locals.copy(), }
  for name, binding in whole {
    scope.locals[name] = match literal {
      Some(index) => LiteralLocal(slot, InternedText(index), binding.token)
      None => RuntimeLocal(slot, saved.ty, binding.token)
    }
  }
  (form, scope)
}

///|
fn Scope::check_ordered_scalar_match(
  self : Scope,
  head : Form,
  has_range~ : Bool,
  literal~ : Int32?,
  value : CheckedExpr,
  arms : ArrayView[Form],
  bodies : MatchBodies,
) -> InferredArm raise CompileError {
  let slot = self.allocate_slot(value.ty)
  let saved : CheckedExpr = { ty: value.ty, op: LocalGet(slot), operands: [], }
  let mut remaining : Array[PatternSpace] = [AnyValue]
  let covered : Set[String] = Set([])
  let mut has_default = false
  for i, arm in arms {
    if remaining.is_empty() || (value.ty is BoolType && covered.length() == 2) {
      raise self.registry.unreachable_arm(head, i)
    }
    let (pattern, guard_form, body) = match_arm_parts(arm)
    let (pattern, inner) = if pattern.has_scalar_alias() {
      self.scalar_pattern_aliases(pattern, saved, slot, literal)
    } else {
      (pattern, self)
    }
    let tests = []
    if pattern is Symbol("_") {
      if guard_form is None {
        if i + 1 != arms.length() {
          raise self.registry.unreachable_arm(head, i + 1)
        }
        has_default = true
      }
    } else {
      let (choices, marker) = match pattern {
        List([Keyword("or") as marker, .. alternatives]) => {
          guard alternatives.length() >= 2 else { raise InvalidPattern }
          (alternatives.to_owned(), Some(marker))
        }
        _ => ([pattern], None)
      }
      let covered_before = covered.length()
      let seen : Set[String] = Set([])
      let mut arm_remaining = remaining
      let conditions = []
      for j, choice in choices {
        if has_range {
          guard choice
            is (Number(_)
            | List([Keyword("range"), ..])
            | List([Symbol("i64/literal"), ..])) else {
            raise self.pattern_shape_error(choice, value.ty)
          }
          let predicates = []
          let space = self.check_pattern(
            choice,
            saved,
            Map([]),
            Some(predicates),
          )
          guard self.records.subtract_pattern(arm_remaining, space)
            is Some(next) else {
            raise match marker {
              Some(_) => self.registry.unreachable_nested_choice(marker, j)
              None => self.registry.unreachable_arm(head, i)
            }
          }
          arm_remaining = next
          conditions.push(pattern_condition(predicates))
          continue
        }
        let label = if literal is Some(_) && choice is Text(text) {
          text
        } else {
          let (label, condition) = self.literal_pattern_test(saved, choice)
          conditions.push(condition)
          label
        }
        if seen.contains(label) || covered.contains(label) {
          raise match marker {
            Some(_) => self.registry.unreachable_nested_choice(marker, j)
            None => self.registry.unreachable_arm(head, i)
          }
        }
        seen.insert(label)
        if guard_form is None {
          covered.insert(label)
        }
      }
      if guard_form is None {
        remaining = arm_remaining
      }
      // Keep checking every pattern, guard and body. For a known text
      // subject the coverage set already tells us whether to run the guard.
      if literal is Some(index) {
        if !seen.contains(self.records.texts[index]) {
          tests.push(bool_constant(false))
        }
      } else if !(value.ty is BoolType && covered_before + seen.length() == 2) {
        tests.push(any_pattern_condition(conditions))
      }
    }
    inner.check_pattern_arm(tests, [], guard_form, body, bodies)
  }
  if !has_default && !remaining.is_empty() {
    match value.ty {
      BoolType =>
        if covered.length() < 2 {
          raise MissingCase(
            "bool/T",
            if covered.contains("false") {
              "true"
            } else {
              "false"
            },
          )
        }
      _ => raise MissingCase(value.ty.name(), "_")
    }
  }
  fn lower() -> CheckedExpr raise CompileError {
    let branches = bodies.finish(self)
    emit_match(value, slot, branches, bodies.ty)
  }
  bodies.context.lower(lower)
}

///|
fn Scope::check_match(
  self : Scope,
  head : Form,
  input : Form,
  arms : ArrayView[Form],
  context : ArmContext,
) -> InferredArm raise CompileError {
  let bodies : MatchBodies = { head, context, arms: [], ty: Never(UnitType), }
  let value = self.check(input)
  let has_alias = value.ty is (BoolType | I32 | I64 | TextType) &&
    arms
    .iter()
    .any(arm => arm is List([pattern, ..]) && pattern.has_scalar_alias())
  let has_range = value.ty is (I32 | I64) &&
    (
      has_alias ||
      arms
      .iter()
      .any(arm => {
        match arm {
          List([List([Keyword("range"), ..]), ..]) => true
          List([List([Keyword("or"), .. choices]), ..]) =>
            choices.iter().any(choice => choice is List([Keyword("range"), ..]))
          _ => false
        }
      })
    )
  if has_alias ||
    has_range ||
    value.ty is (I64 | TextType) ||
    (
      value.ty is BoolType &&
      arms.iter().any(arm => arm is List([List([Keyword("or"), ..]), ..]))
    ) ||
    (
      value.ty is (BoolType | I32) &&
      arms.iter().any(arm => arm is List([_, Keyword("when"), _, _]))
    ) {
    return self.check_ordered_scalar_match(
      head,
      value,
      arms,
      bodies,
      has_range~,
      literal=match self.command_literal(value) {
        Some(InternedText(index)) => Some(index)
        _ => None
      },
    )
  }
  if value.ty is BoolType {
    return self.check_bool_match(head, value, arms, bodies)
  }
  if value.ty is I32 {
    return self.check_i32_match(head, value, arms, bodies)
  }
  let slot = self.allocate_slot(value.ty)
  let saved : CheckedExpr = { ty: value.ty, op: LocalGet(slot), operands: [], }
  let erased = value.ty is (EqRef | Nullable(EqRef) | FuncRef | NonNullFuncRef)
  let (enum_index, name, cases) = match value.ty {
    EnumType(index, name) =>
      (Some(index), name, self.records.enums[index].cases)
    Record(_, _)
    | ArrayType(_, _)
    | BytesType
    | Nullable(_)
    | EqRef
    | FuncRef
    | NonNullFuncRef => (None, value.ty.name(), [])
    _ => {
      let fallback = ExpectedEnum(value.ty.name())
      if arms is [List([pattern, ..]), ..] {
        raise self.pattern_shape_error(pattern, value.ty, fallback~)
      }
      raise fallback
    }
  }
  let mut has_default = arms.last() is Some(List([Symbol("_"), _]))
  let case_count = arms.length() - (if has_default { 1 } else { 0 })
  let use_table = enum_index is Some(_) &&
    case_count >= 3 &&
    arms
    .iter()
    .all(arm => {
      match arm {
        List([List([Keyword("or"), .. choices]), _]) =>
          choices.iter().all(choice => choice is List([Symbol(_)]))
        List([List([Symbol(_), .. fields]), _]) =>
          fields.iter().all(field => field is Symbol(_))
        List([Symbol("_"), _]) => true
        _ => false
      }
    })
  let seen : Map[String, Int32] = Map([])
  // Only enums can start with the tag-only fast path.
  let mut remaining : Array[PatternSpace]? = if erased {
    Some([ReferenceCases(value.ty, reference_cases(value.ty))])
  } else if value.ty is Nullable(_) {
    Some([NullCase(value.ty), Present(value.ty, AnyValue)])
  } else if enum_index is None {
    Some([AnyValue])
  } else {
    None
  }
  for i, arm in arms {
    let (pattern, guard_form, body) = match_arm_parts(arm)
    let covering = guard_form is None
    let inner = { ..self, locals: self.locals.copy(), }
    let tests = []
    let bindings = []
    let aliases = Map([])
    let pattern = self.bind_pattern_aliases(pattern, saved, aliases)
    let (choices, marker) = match pattern {
      List([Keyword("or") as marker, .. alternatives]) => {
        guard alternatives.length() >= 2 else { raise InvalidPattern }
        (alternatives.to_owned(), Some(marker))
      }
      _ => ([pattern], None)
    }
    let tracks_choices = choices.length() > 1
    let arm_seen = if tracks_choices && !covering { seen.copy() } else { seen }
    let mut arm_remaining = remaining
    let consumes = covering || tracks_choices
    let choice_conditions = []
    let guard_spaces = []
    let selector = if tracks_choices && !use_table {
      Some(inner.allocate_slot(I32))
    } else {
      None
    }
    let shared : Map[String, PatternBinding] = Map([])
    for choice_index, pattern in choices {
      let choice_tests = if choices.length() == 1 { tests } else { [] }
      let projections : Map[String, PatternBinding] = Map([])
      let pattern = self.bind_pattern_aliases(pattern, saved, projections)
      match pattern {
        Symbol("_") => {
          if tracks_choices && choices[choice_index] is Symbol("_") {
            raise InvalidPattern
          }
          if covering && i + 1 != arms.length() {
            raise self.registry.unreachable_arm(head, i + 1)
          }
          if covering {
            has_default = true
          }
        }
        Null | List([Keyword("is"), _, _]) | List([Symbol(_), _]) if erased =>
          ()
        Null | List([Symbol("non-null"), _]) if value.ty is Nullable(_) => ()
        List([Keyword("array" | "bytes"), ..]) => ()
        _ if enum_index is None && !pattern.is_binding_pattern() =>
          raise InvalidPattern
        List([Symbol(label), ..]) =>
          if arm_seen.contains(label) {
            raise self.registry.unreachable_choice(
              head,
              i,
              choice_index,
              choices.length(),
            )
          }
        _ => raise InvalidPattern
      }
      // Once earlier arms exclude null (or every present value), the
      // remaining arm can inspect the saved subject without a second test.
      let presence_known = if !(pattern
        is (Null | List([Symbol("non-null"), _]))) {
        false
      } else if erased && arm_remaining is Some(regions) {
        let kinds = remaining_reference_kinds(regions)
        kinds == ReferenceNull || (kinds & ReferenceNull) == 0
      } else {
        value.ty is Nullable(_) &&
        arm_remaining is Some(regions) &&
        (
          regions is [NullCase(_)] ||
          regions.iter().all(r => r is Present(_, _))
        )
      }
      let space = inner.check_pattern(
        pattern,
        saved,
        projections,
        if use_table {
          None
        } else {
          Some(choice_tests)
        },
        presence_known~,
      ) catch {
        UnreachablePattern =>
          raise self.registry.unreachable_choice(
            head,
            i,
            choice_index,
            choices.length(),
          )
        err => raise err
      }
      if !covering && remaining is Some(_) {
        guard_spaces.push(space)
      }
      self.registry.merge_choice_bindings(
        marker, shared, projections, choice_index, selector,
      )
      let flat = space is Constructor(_, _, _, fields) &&
        fields.iter().all(fn(p) { p is AnyValue })
      if arm_remaining is None && flat {
        if consumes && space is Constructor(_, _, tag, _) {
          arm_seen[cases[tag].label] = i
        }
      } else if arm_remaining is None && space is AnyValue {
        if arm_seen.length() == cases.length() {
          raise self.registry.unreachable_choice(
            head,
            i,
            choice_index,
            choices.length(),
          )
        }
        if consumes {
          arm_remaining = Some([])
        }
      } else {
        // Allocate pattern regions only when payload constraints need tracking.
        let regions = match arm_remaining {
          Some(regions) => regions
          None if arm_seen.is_empty() => [AnyValue]
          None => {
            let index = enum_index.unwrap()
            let regions = []
            for tag, variant in cases {
              if !arm_seen.contains(variant.label) {
                regions.push(
                  Constructor(
                    index,
                    name,
                    tag,
                    Array::make(variant.payload.length(), AnyValue),
                  ),
                )
              }
            }
            regions
          }
        }
        guard self.records.subtract_pattern(regions, space) is Some(next) else {
          raise self.registry.unreachable_choice(
            head,
            i,
            choice_index,
            choices.length(),
          )
        }
        self.records.check_nested_choices(self.registry, regions, space, p => p)
        if consumes {
          arm_remaining = Some(next)
          if flat && space is Constructor(_, _, tag, _) {
            arm_seen[cases[tag].label] = i
          }
        }
      }
      if selector is Some(_) {
        choice_conditions.push(pattern_condition(choice_tests))
      }
    }
    if covering {
      remaining = arm_remaining
    } else if remaining is Some(regions) {
      for j, region in regions {
        if self.records.after_pattern_guard(region) is Some(updated) &&
          guard_spaces
          .iter()
          .any(p => self.records.split_pattern(region, p).0 is Some(_)) {
          regions[j] = updated
        }
      }
    }
    if selector is Some(slot) {
      tests.push(choice_selector(choice_conditions, slot))
    }
    for name, whole in aliases {
      if shared.contains(name) {
        raise duplicate_binding(self.registry.documents, name, whole.token)
      }
      inner.locals[name] = RuntimeLocal(slot, value.ty, whole.token)
    }
    for name, binding in shared {
      let projection = binding.value
      let binding_slot = inner.allocate_slot(projection.ty)
      inner.locals[name] = RuntimeLocal(
        binding_slot,
        projection.ty,
        binding.token,
      )
      bindings.push({
        ty: UnitType,
        op: LocalSet(binding_slot),
        operands: [projection],
      })
    }
    inner.check_pattern_arm(tests, bindings, guard_form, body, bodies)
  }
  if !has_default &&
    enum_index is Some(index) &&
    self.outside_opaque_owner(self.records.enums[index].source_name(name)) {
    raise MissingCase(name, "_")
  }
  match remaining {
    Some(regions) =>
      if !regions.is_empty() {
        if erased {
          raise MissingCase(
            name,
            missing_reference_kind(remaining_reference_kinds(regions)),
          )
        }
        let fallback = if cases is [variant, ..] { variant.label } else { "_" }
        raise self.records.missing_pattern(regions[0], name, fallback)
      }
    None =>
      for variant in cases {
        if !seen.contains(variant.label) {
          raise MissingCase(name, variant.label)
        }
      }
  }
  fn lower() -> CheckedExpr raise CompileError {
    let branches = bodies.finish(self)
    let ty = bodies.ty
    if use_table && enum_index is Some(index) {
      let selector : CheckedExpr = {
        ty: I32,
        op: Plain("struct.get $e\{index} 0"),
        operands: [saved],
      }
      let targets = cases.map(c => seen.get(c.label).unwrap_or(case_count))
      let operands = [selector]
      for branch in branches {
        operands.push(branch.1.as_result(ty))
      }
      if !has_default {
        operands.push({ ty, op: Plain("unreachable"), operands: [], })
      }
      let dispatch : CheckedExpr = { ty, op: BranchTable(targets), operands, }
      return with_match_value(value, slot, dispatch)
    }
    emit_match(value, slot, branches, ty)
  }
  bodies.context.lower(lower)
}

///|
fn emit_match(
  value : CheckedExpr,
  slot : Int32,
  branches : Array[(CheckedExpr?, CheckedExpr)],
  ty : ValueType,
) -> CheckedExpr raise CompileError {
  let mut dispatch : CheckedExpr = {
    ty,
    op: Plain("unreachable"),
    operands: [],
  }
  for i = branches.length() - 1; i >= 0; i = i - 1 {
    let (condition, branch) = branches[i]
    let branch = branch.as_result(ty)
    dispatch = match condition {
      None => branch
      Some({ op: Plain("i32.eqz"), operands: [operand], .. }) =>
        checked_if(operand, dispatch, branch)
      Some(cond) => checked_if(cond, branch, dispatch)
    }
  }
  with_match_value(value, slot, dispatch)
}

///|
fn with_match_value(
  value : CheckedExpr,
  slot : Int32,
  dispatch : CheckedExpr,
) -> CheckedExpr {
  {
    ty: dispatch.ty,
    op: ResultBlock,
    operands: [
      { ty: UnitType, op: LocalSet(slot), operands: [value], },
      dispatch,
    ],
  }
}

///|
fn with_pattern_bindings(
  bindings : Array[CheckedExpr],
  result : CheckedExpr,
) -> CheckedExpr {
  if bindings.is_empty() {
    return result
  }
  bindings.push(result)
  { ty: result.ty, op: ResultBlock, operands: bindings, }
}

///|
fn match_arm_parts(
  arm : Form,
) -> (Form, (Form, Form)?, Form) raise CompileError {
  match arm {
    List([pattern, body]) => (pattern, None, body)
    List([pattern, Keyword("when") as marker, condition, body]) =>
      (pattern, Some((marker, condition)), body)
    _ => raise InvalidPattern
  }
}

///|
fn Scope::check_pattern_arm(
  self : Scope,
  tests : Array[CheckedExpr],
  bindings : Array[CheckedExpr],
  guard_form : (Form, Form)?,
  body : Form,
  bodies : MatchBodies,
) -> Unit raise CompileError {
  let body_bindings = match guard_form {
    Some((marker, form)) => {
      let value = self.check_flow(form, hint=Some(BoolType))
      let predicate = value.as_result(BoolType) catch {
        TypeMismatch(_, actual) as err =>
          match
            self.registry.token_location(marker, target=Argument(0, false)) {
            Some((doc, line, column, _)) =>
              raise GuardTypeAt(
                doc,
                line,
                column,
                self.registry.privacy.local_type_name(doc, actual),
              )
            None => raise err
          }
        err => raise err
      }
      // A guard may mutate a record supplying a reference binding. Save that
      // reference in a defaultable local so the body can restore the same value
      // with a dominating assignment, without evaluating the projection again.
      let refs = []
      for i, binding in bindings {
        let projection = binding.operands[0]
        let ty = projection.ty
        let storage = match ty {
          NonNullFuncRef => FuncRef
          _ if ty.heap_name() is Some(_) => Nullable(ty)
          _ => continue
        }
        let slot = self.allocate_slot(storage)
        bindings[i] = {
          ..binding,
          operands: [
            {
              ty,
              op: Plain("ref.as_non_null"),
              operands: [
                { ty: storage, op: LocalTee(slot), operands: [projection], },
              ],
            },
          ],
        }
        let saved : CheckedExpr = {
          ty: storage,
          op: LocalGet(slot),
          operands: [],
        }
        refs.push({
          ..binding,
          operands: [{ ty, op: Plain("ref.as_non_null"), operands: [saved], }],
        })
      }
      tests.push(with_pattern_bindings(bindings, predicate))
      refs
    }
    None => bindings
  }
  let condition = if tests.is_empty() {
    None
  } else {
    let condition = pattern_condition(tests)
    Some(
      if self.registry.command_targets is Some(_) {
        condition.command_branch()
      } else {
        condition
      },
    )
  }
  bodies.add(self, condition, body_bindings, body)
}

///|
// Earlier tag tests establish the validity of later payload casts.
fn pattern_condition(tests : Array[CheckedExpr]) -> CheckedExpr {
  if tests.is_empty() {
    return { ty: BoolType, op: Plain("i32.const 1"), operands: [], }
  }
  let mut cond = tests[tests.length() - 1]
  for j = tests.length() - 2; j >= 0; j = j - 1 {
    cond = checked_if(tests[j], cond, {
      ty: BoolType,
      op: Plain("i32.const 0"),
      operands: [],
    })
  }
  cond
}
