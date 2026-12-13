///|
priv struct NominalIdentity {
  owner : String
  name : String
  argument_bytes : Array[Int32]
}

///|
priv enum FieldDefault {
  Literal(Form, Form)
  Variant(Form, Int32)
  Optional(Form)
}

///|
priv struct PackedField {
  storage : String
  marker : Form
}

///|
priv struct RecordDef {
  declarations : ArrayView[Form]
  identity : NominalIdentity?
  application : (String, Array[ValueType])?
  fields : Array[(String, ValueType)]
  defaults : Map[String, FieldDefault]
  packed : Map[String, PackedField]
  mutable_fields : Set[String]
  field_indices : Map[String, Int32]
}

///|
priv struct TypeEnv {
  privacy : PrivateFunctions
  mut uses_text_equal : Bool
  mut uses_text_slice : Bool
  mut uses_text_from_units : Bool
  mut uses_bytes : Bool
  mut uses_text : Bool
  global_texts : Array[(Int32, String, Bool)]
  texts : Array[String]
  text_indices : Map[String, Int32]
  byte_segments : Map[Bytes, Int32]
  array_elements : Array[ValueType]
  array_indices : Map[ValueType, Int32]
  native_signatures : Array[Array[ValueType]]
  switch_outgoing : Set[Int32]
  continuations : Set[Int32]
  native_indices : Map[Array[ValueType], Int32]
  signatures : Array[Array[ValueType]]
  signature_indices : Map[Array[ValueType], Int32]
  named_closures : Map[Int32, CheckedExpr]
  case_closures : Map[(Int32, Int32), CheckedExpr]
  lambdas : Array[LambdaDef]
  trait_items : Map[String, Array[String]]
  trait_parents : Map[String, Array[String]]
  traits : Map[String, Map[String, MethodSig]]
  conditional_impls : Map[(String, String), Array[ConditionalImpl]]
  impls : Map[(String, ValueType), ConcreteImpl]
  resolved_aliases : Map[String, ValueType]
  aliases : Map[String, TypeAlias]
  templates : Map[String, NominalTemplate]
  instances : Map[(String, Array[ValueType]), ValueType]
  enums : Array[EnumDef]
  enum_indices : Map[String, Int32]
  types : Array[RecordDef]
  indices : Map[String, Int32]
}

///|
fn TypeEnv::collect(
  forms : Array[Form],
  privacy : PrivateFunctions,
) -> TypeEnv raise CompileError {
  let templates : Map[String, NominalTemplate] = Map([])
  let (aliases, alias_order) = collect_type_aliases(forms, privacy)
  let types = []
  let indices : Map[String, Int32] = Map([])
  let enums = []
  let enum_indices : Map[String, Int32] = Map([])
  for form in forms {
    if form is List([Symbol(kind), .. parts]) &&
      (kind == "struct" || kind == "enum") {
      let name = match parts {
        [Symbol(name), ..] => name
        [List([Symbol(name), _, ..]), ..] => name
        _ => {
          if kind == "enum" {
            raise InvalidEnum
          }
          raise InvalidRecord
        }
      }
      if builtin_type_name(name) ||
        aliases.contains(name) ||
        indices.contains(name) ||
        templates.contains(name) ||
        enum_indices.contains(name) {
        raise DuplicateName(name)
      }
      if kind == "struct" {
        guard parts is [head, List([Symbol("list"), .. fields])] else {
          raise InvalidRecord
        }
        if head is List([_, .. params]) {
          templates[name] = nominal_template(
            true,
            params,
            fields,
            privacy.nominal_identities.get(name),
            documents=privacy.documents,
          )
          continue
        }
        indices[name] = types.length()
        types.push({
          declarations: fields,
          identity: privacy.nominal_identities.get(name),
          application: None,
          fields: [],
          defaults: Map([]),
          packed: Map([]),
          mutable_fields: Set([]),
          field_indices: Map([]),
        })
      } else if parts is [List([_, .. params]), .. cases] {
        templates[name] = nominal_template(
          false,
          params,
          cases,
          privacy.nominal_identities.get(name),
        )
      } else {
        enum_indices[name] = enums.length()
        enums.push({
          declarations: parts[1:],
          identity: privacy.nominal_identities.get(name),
          cases: [],
          has_payload: false,
          tags: Map([]),
          application: None,
        })
      }
    }
  }
  let records = TypeEnv::{
    privacy,
    resolved_aliases: Map([]),
    aliases,
    uses_bytes: false,
    uses_text: false,
    uses_text_from_units: false,
    uses_text_slice: false,
    uses_text_equal: false,
    global_texts: [],
    texts: [],
    text_indices: Map([]),
    byte_segments: Map([]),
    array_elements: [],
    array_indices: Map([]),
    native_signatures: [],
    switch_outgoing: Set([]),
    continuations: Set([]),
    native_indices: Map([]),
    signatures: [],
    signature_indices: Map([]),
    named_closures: Map([]),
    case_closures: Map([]),
    lambdas: [],
    trait_items: Map([]),
    trait_parents: Map([]),
    traits: Map([]),
    conditional_impls: Map([]),
    impls: Map([]),
    types,
    indices,
    enums,
    enum_indices,
    templates,
    instances: Map([]),
  }
  records.check_type_growth()
  for name in alias_order {
    let definition = aliases[name]
    if definition.params.is_empty() {
      ignore(records.parse_type(Symbol(name)))
    } else {
      records.validate_annotation(definition.target, definition.params)
    }
  }
  let pending_defaults = []
  for _, template in templates {
    records.validate_template(template, pending_defaults)
  }
  for form in forms {
    if form is List([Symbol("enum"), Symbol(name), .. cases]) {
      records.define_cases(name, cases)
    }
    if form
      is List(
        [Symbol("struct"), Symbol(name), List([Symbol("list"), .. fields])],
      ) {
      let record = types[indices[name]]
      for field in fields {
        let (label, annotation, writable) = record_field(
          field,
          defaults=record.defaults,
          packed=record.packed,
          documents=privacy.documents,
        )
        if writable {
          record.mutable_fields.insert(label)
        }
        if record.field_indices.contains(label) {
          raise duplicate_field(privacy.documents, field, label, writable)
        }
        record.field_indices[label] = record.fields.length()
        let ty = records.parse_type(annotation)
        if record.packed.get(label) is Some(field) && ty != I32 {
          raise field.type_error(privacy.documents, label)
        }
        record.fields.push((label, ty))
        if record.defaults.get(label) is Some(fallback) {
          records.check_field_default(
            [],
            label,
            annotation,
            fallback,
            record.identity,
            record.defaults,
            pending_defaults,
          )
        }
      }
    }
  }
  // A field may refer to a later enum.
  // Keep the original order of type allocation and resolve its tag after all case tables are populated.
  for check in pending_defaults {
    check()
  }
  records
}

///|
fn unknown_type_at_token(
  documents : Array[SourceDocument]?,
  token : Form,
  name : String,
) -> CompileError {
  if token is Symbol(written) &&
    source_token_position(documents, token) is Some((file, line, column)) {
    UnknownTypeAt(file, line, column, written)
  } else {
    UnknownType(name)
  }
}

///|
fn TypeEnv::unknown_type(
  self : TypeEnv,
  token : Form,
  name : String,
) -> CompileError {
  guard self.privacy.documents is Some(_) else { return UnknownType(name) }
  for occurrence in self.privacy.signature_types {
    if physical_equal(occurrence.resolved, token) {
      return unknown_type_at_token(
        self.privacy.documents,
        occurrence.token,
        name,
      )
    }
  }
  unknown_type_at_token(self.privacy.documents, token, name)
}

///|
fn TypeEnv::parse_type(
  self : TypeEnv,
  form : Form,
) -> ValueType raise CompileError {
  self.resolve_type(form, Map([]))
}

///|
fn Form::native_results_slot(
  self : Form,
  kind : String,
  i : Int32,
  count : Int32,
) -> ArrayView[Form]? raise CompileError {
  guard kind is ("FnRef" | "cont/T") &&
    i + 1 == count &&
    self is List([Symbol("list"), .. results]) else {
    return None
  }
  guard results.length() != 1 else { raise InvalidFunction }
  Some(results)
}

///|
fn TypeEnv::resolve_type(
  self : TypeEnv,
  form : Form,
  bindings : Map[String, ValueType],
) -> ValueType raise CompileError {
  match form {
    List([Symbol("type/of"), Symbol(owner), item, receiver]) =>
      self.project(owner, item, self.resolve_type(receiver, bindings))
    List([Symbol("Nullable"), arg]) =>
      self.resolve_type(arg, bindings).nullable_type()
    List([Symbol("Nullable"), ..]) => raise WrongArity("Nullable", 1)
    List([Symbol("array/T"), arg]) =>
      self.array_type(self.resolve_type(arg, bindings))
    List([Symbol("array/T"), ..]) => raise WrongArity("array/T", 1)
    List([Symbol("->" | "cont/T" | "FnRef" as kind), .. parts]) => {
      guard !parts.is_empty() else { raise InvalidFunction }
      let types = []
      for i, part in parts {
        if part.native_results_slot(kind, i, parts.length()) is Some(results) {
          types.push(
            ResultVector(results.map(t => self.resolve_type(t, bindings))),
          )
        } else {
          types.push(self.resolve_type(part, bindings))
        }
      }
      if kind == "cont/T" {
        self.continuation_type(self.native_index(types))
      } else if kind == "FnRef" {
        self.native_type(types)
      } else {
        self.closure_type(types)
      }
    }
    List([Symbol(name), .. args]) if self.aliases.get(name) is Some(definition) => {
      guard args.length() == definition.params.length() && !args.is_empty() else {
        raise WrongArity(name, definition.params.length())
      }
      let arguments : Map[String, ValueType] = Map([])
      for i, arg in args {
        arguments[definition.params[i]] = self.resolve_type(arg, bindings)
      }
      self.resolve_type(definition.target, arguments)
    }
    List([Symbol(name) as token, .. args]) => {
      let template = self.template_for(name, args.length(), token~)
      let types = []
      for arg in args {
        types.push(self.resolve_type(arg, bindings))
      }
      self.instantiate_nominal(name, template, types)
    }
    Symbol(name) if bindings.contains(name) => bindings[name]
    Symbol(name) if self.resolved_aliases.get(name) is Some(ty) => ty
    Symbol(name) if self.aliases.get(name) is Some(definition) => {
      guard definition.params.is_empty() else {
        raise WrongArity(name, definition.params.length())
      }
      let ty = self.parse_type(definition.target)
      self.resolved_aliases[name] = ty
      ty
    }
    Symbol(name) if self.templates.contains(name) =>
      raise WrongArity(name, self.templates[name].params.length())
    Symbol("i64/T") => I64
    Symbol("f32/T") => F32
    Symbol("f64/T") => F64
    Symbol("i32/T") => I32
    Symbol("bool/T") => BoolType
    Symbol("v128/T") => V128
    Symbol("exception") => ExceptionRef
    Symbol("extern/T") => ExternRef
    Symbol("structref") => AbstractStructRef
    Symbol("arrayref") => AbstractArrayRef
    Symbol("eq/T") => EqRef
    Symbol("i31/T") => I31Ref
    Symbol("non-null-funcref") => NonNullFuncRef
    Symbol("funcref") => FuncRef
    Symbol("byte-array/T") => {
      self.uses_bytes = true
      BytesType
    }
    Symbol("text/T") => {
      self.uses_text = true
      TextType
    }
    Symbol("unit/T") => UnitType
    Symbol(name) =>
      match self.indices.get(name) {
        Some(index) => Record(index, name)
        None =>
          match self.enum_indices.get(name) {
            Some(index) => EnumType(index, name)
            None => raise self.unknown_type(form, name)
          }
      }
    _ => raise InvalidFunction
  }
}

///|
fn TypeEnv::emit(
  self : TypeEnv,
  out : StringBuilder,
  symbols : Set[String]?,
) -> Unit {
  // Walking the retained groups also discovers text and byte dependencies hidden in fields or callback parameters.
  let groups = symbols.map(ids => {
    let groups = StringBuilder()
    self.emit_heap_groups(groups, Some(ids))
    groups
  })
  if symbols.map(ids => ids.contains("$bytes")).unwrap_or(self.uses_bytes) {
    out.write_string(" (type $bytes (array (mut i8)))")
  }
  if symbols.map(ids => ids.contains("$text")).unwrap_or(self.uses_text) {
    out.write_string(" (type $text (array (mut i16)))")
  }
  match groups {
    None => self.emit_heap_groups(out, None)
    Some(types) => out.write_string(types.to_string())
  }
}

///|
fn RecordDef::read_field(
  self : RecordDef,
  heap : Int32,
  index : Int32,
) -> Instruction {
  let op = if self.packed.contains(self.fields[index].0) {
    "struct.get_u"
  } else {
    "struct.get"
  }
  RecordRead("\{op} $r\{heap} \{index}")
}

///|
// A zero-extended read has the same upper bound as the truncation mask.
fn RecordDef::packed_max(self : RecordDef, index : Int32) -> Int32? {
  guard self.packed.get(self.fields[index].0) is Some(packed) else {
    return None
  }
  Some(if packed.storage == "i8" { 255 } else { 65535 })
}

///|
// Reading a fresh field must reproduce the storage conversion even when no Wasm struct is allocated.
fn RecordDef::stored_value(
  self : RecordDef,
  index : Int32,
  item : CheckedExpr,
) -> CheckedExpr {
  if self.packed_max(index) is Some(mask) {
    strict_operation(I32, Plain("i32.and"), [
      item,
      { ty: I32, op: Plain("i32.const \{mask}"), operands: [], },
    ])
  } else {
    { ..item, ty: self.fields[index].1, }
  }
}

///|
fn emit_record(out : StringBuilder, i : Int32, record : RecordDef) -> Unit {
  out.write_string(" (type $r\{i} (struct")
  for field in record.fields {
    let (name, ty) = field
    let storage = match record.packed.get(name) {
      Some(field) => field.storage
      None => ty.wat()
    }
    if record.mutable_fields.contains(name) {
      out.write_string(" (field (mut \{storage}))")
    } else {
      out.write_string(" (field \{storage})")
    }
  }
  out.write_string("))")
}

///|
fn field_error(
  documents : Array[SourceDocument]?,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(documents, token) {
    Some((file, line, column)) => InvalidFieldAt(file, line, column, message)
    None => InvalidField(message)
  }
}

///|
fn duplicate_field(
  documents : Array[SourceDocument]?,
  form : Form,
  label : String,
  writable : Bool,
) -> CompileError {
  guard documents is Some(_) && form is List(parts) else {
    return DuplicateName(label)
  }
  let token = if writable { parts[1] } else { parts[0] }
  field_error(documents, token, "duplicate field '\{label}'")
}

///|
fn PackedField::type_error(
  self : PackedField,
  documents : Array[SourceDocument]?,
  label : String,
) -> CompileError {
  field_error(documents, self.marker, "packed field '\{label}' requires i32/T")
}

///|
fn record_field(
  form : Form,
  defaults? : Map[String, FieldDefault],
  packed? : Map[String, PackedField],
  documents~ : Array[SourceDocument]? = None,
) -> (String, Form, Bool) raise CompileError {
  guard form is List(parts) else { raise InvalidRecord }
  let (label, annotation, writable, extra) = match parts {
    [Symbol("mut"), Symbol(label), annotation, .. rest] if !(annotation
      is Keyword(_)) => (label, annotation, true, rest)
    [Symbol(label), annotation, .. rest] => (label, annotation, false, rest)
    _ => raise InvalidRecord
  }
  let extra = match extra {
    [Keyword("packed") as marker, .. args] => {
      guard args is [Number(bits), .. rest] && (bits == 8.0 || bits == 16.0) else {
        raise field_error(
          documents,
          marker,
          "packed field '\{label}' expects a width of 8 or 16",
        )
      }
      if rest is [Keyword("packed") as repeated, ..] {
        raise field_error(
          documents,
          repeated,
          "duplicate :packed on field '\{label}'",
        )
      }
      if packed is Some(table) {
        table[label] = {
          storage: if bits == 8.0 {
            "i8"
          } else {
            "i16"
          },
          marker,
        }
      }
      rest
    }
    _ => extra
  }
  let fallback = match extra {
    [] => return (label, annotation, writable)
    [Keyword("default"), _, Keyword("packed") as marker, ..] =>
      raise field_error(
        documents,
        marker,
        "put :packed before :default on field '\{label}'",
      )
    [Keyword("default") as marker, value] =>
      FieldDefault::Literal(marker, value)
    [Keyword("optional") as marker] => FieldDefault::Optional(marker)
    _ => raise InvalidRecord
  }
  if defaults is Some(table) {
    table[label] = fallback
  }
  (label, annotation, writable)
}

///|
fn TypeEnv::option_payload(
  self : TypeEnv,
  ty : Form,
  params : Array[String],
) -> Form? raise CompileError {
  match self.expand_outer_aliases(ty, params) {
    List([Symbol("option/T"), payload]) => Some(payload)
    _ => None
  }
}

///|
fn TypeEnv::check_field_default(
  self : TypeEnv,
  params : Array[String],
  label : String,
  annotation : Form,
  fallback : FieldDefault,
  identity : NominalIdentity?,
  defaults : Map[String, FieldDefault],
  pending : Array[() -> Unit raise CompileError],
) -> Unit raise CompileError {
  match fallback {
    Literal(
      marker,
      List([Symbol("variant"), Symbol("_"), Symbol(case_name)]) as value,
    ) =>
      pending.push(() => {
        let tag = self.default_variant_tag(
          self.privacy.documents,
          identity.map(id => id.owner).unwrap_or(""),
          params,
          label,
          annotation,
          marker,
          case_name,
        )
        defaults[label] = Variant(value, tag)
      })
    Variant(_, _) => ()
    Literal(marker, value) =>
      self.check_literal_default(
        self.privacy.documents,
        params,
        label,
        annotation,
        marker,
        value,
      )
    Optional(marker) => {
      guard self.option_payload(annotation, params) is Some(_) else {
        raise parameter_error(
          self.privacy.documents,
          marker,
          "optional field '\{label}' expects (option/T Item)",
        )
      }
    }
  }
}

///|
fn TypeEnv::application(
  self : TypeEnv,
  ty : ValueType,
) -> (String, Array[ValueType])? {
  match ty {
    Record(index, _) => self.types[index].application
    EnumType(index, _) => self.enums[index].application
    _ => None
  }
}

///|
fn TypeEnv::constructor_instance(
  self : TypeEnv,
  owner : String,
  expected : ValueType?,
) -> ValueType? {
  if expected is Some(ty) &&
    self.application(ty) is Some((name, _)) &&
    name == owner {
    Some(ty)
  } else {
    None
  }
}

///|
fn TypeEnv::pair_parts(
  self : TypeEnv,
  privacy : PrivateFunctions,
  ty : ValueType,
) -> (Int32, ValueType, ValueType)? {
  if privacy.has_std_pair &&
    ty is Record(heap, _) &&
    self.types[heap].application is Some(("pair/T", [a, b])) {
    Some((heap, a, b))
  } else {
    None
  }
}

///|
fn Form::is_binding_pattern(self : Form) -> Bool {
  self is List([Symbol("list" | "map"), ..])
}

///|
fn Form::annotated_pattern(self : Form) -> (Form, Form)? {
  if self is List([pattern, annotation]) && pattern.is_binding_pattern() {
    Some((pattern, annotation))
  } else {
    None
  }
}

///|
// Interpret keywords only in field position.
// Keep the original token for diagnostics on unknown fields and incompatible alternative bindings.
fn pattern_field(
  entries : ArrayView[Form],
  i : Int32,
) -> (String, Form, Int32) raise CompileError {
  match entries[i] {
    Keyword(name) => (name, entries[i], i + 1)
    Symbol(label) if i + 1 < entries.length() && !(entries[i + 1] is Keyword(_)) =>
      (label, entries[i + 1], i + 2)
    _ => raise InvalidPattern
  }
}

///|
fn duplicate_binding(
  documents : Array[SourceDocument]?,
  name : String,
  token : Form,
  other? : Form,
) -> CompileError {
  guard source_anchor(documents, token) is Some((doc, offset)) else {
    return DuplicateName(name)
  }
  // An :as alias is checked before its inner pattern but written after it.
  let at = if other is Some(second) &&
    source_anchor(documents, second) is Some((_, later)) &&
    later > offset {
    later
  } else {
    offset
  }
  let (line, column) = source_position(doc.source, at)
  DuplicateBindingAt(doc.name, line, column, name)
}

///|
fn check_binding_name(
  documents : Array[SourceDocument]?,
  names : Set[String],
  name : String,
  token : Form,
) -> Unit raise CompileError {
  if name == "_" {
    return
  }
  if names.contains(name) {
    raise duplicate_binding(documents, name, token)
  }
  names.insert(name)
}

///|
priv enum BinderStep {
  Visit(Form, Form, Int32)
  Fields(Form, ArrayView[Form], Int32, Set[String])
}

///|
// Resume a record after its current child so nested names and field labels are checked in written order.
// Keep the original keyword for shorthand.
fn check_destructuring_binder(
  binder : Form,
  names : Set[String],
  documents : Array[SourceDocument]?,
  match_scope? : PrivateFunctions,
) -> Unit raise CompileError {
  // Look up a child only on failure.
  // Literals and synthetic list heads may be shared, but every written group has its own source anchor.
  fn invalid(group : Form, message : String, child : Int32?) -> CompileError {
    let original = match match_scope {
      Some(scope) => scope.source_form(group)
      None => group
    }
    guard source_anchor(documents, original) is Some((doc, start)) else {
      return InvalidPattern
    }
    let at = match child {
      None => start
      Some(index) => {
        // Explicit (list ...) and (map ...) have a written head.
        let skip = if doc.source[start] == '(' { 1 } else { 0 }
        argument_offset(doc.source, start, index + skip, false).unwrap_or(start)
      }
    }
    let (line, column) = source_position(doc.source, at)
    InvalidPatternAt(doc.name, line, column, message)
  }
  let pending = [BinderStep::Visit(binder, binder, 0)]
  while pending.pop() is Some(step) {
    match step {
      Visit(Symbol(name) as token, _, _) =>
        check_binding_name(documents, names, name, token)
      Visit(List([Symbol("list"), .. items]) as group, _, _) => {
        guard items is [left, right] else {
          raise invalid(
            group,
            "pair pattern expects two entries, got \{items.length()}. Use [left right]",
            None,
          )
        }
        pending.push(Visit(right, group, 1))
        pending.push(Visit(left, group, 0))
      }
      Visit(List([Symbol("map"), .. fields]) as group, _, _) =>
        pending.push(Fields(group, fields, 0, Set([])))
      Fields(group, fields, i, labels) => {
        if i == fields.length() {
          continue
        }
        let (label, child, next) = pattern_field(fields, i) catch {
          InvalidPattern => {
            let message = match fields[i] {
              Symbol(label) =>
                "field '\{label}' needs a binding. Use {:\{label}} or {\{label} name}"
              _ => "expected a field name. Use {:field} or {field name}"
            }
            raise invalid(group, message, Some(i))
          }
          error => raise error
        }
        if labels.contains(label) {
          if source_token_position(documents, fields[i])
            is Some((doc, line, column)) {
            raise DuplicatePatternFieldAt(doc, line, column, label)
          }
          raise DuplicateName(label)
        }
        labels.insert(label)
        pending.push(Fields(group, fields, next, labels))
        if child is Keyword(_) {
          guard (atom(label[:], 0) catch { _ => Null }) is Symbol(_) else {
            raise invalid(
              group,
              "expected a binding name after ':' in a record pattern",
              Some(i),
            )
          }
          check_binding_name(documents, names, label, child)
        } else {
          pending.push(Visit(child, group, i + 1))
        }
      }
      Visit(Keyword(name), group, index) =>
        raise invalid(
          group,
          "unexpected keyword ':\{name}' in pair pattern. Use a name, _ or a nested pattern",
          Some(index),
        )
      Visit(_, _, _) if match_scope is Some(_) => ()
      Visit(_, group, index) =>
        raise invalid(
          group,
          "expected a binding name, _ or a nested pattern",
          Some(index),
        )
    }
  }
}

///|
fn Scope::bind_pattern(
  self : Scope,
  binder : Form,
  init : Form,
  ops : Array[CheckedExpr],
) -> Int32? raise CompileError {
  // Validate the whole binder before checking the initializer or introducing names.
  check_destructuring_binder(binder, Set([]), self.registry.documents)
  let operand = if binder is List([Symbol("list"), _, _]) &&
    init is List([Symbol("block"), .. args]) {
    let block = self.check_named_block(args, hint=None, unpack=Some(binder))
    if block.op is BindBlockResults(_, _) {
      ops.push(block)
      return None
    }
    block
  } else {
    self.check_flow(init)
  }
  let (value, exit_at) = match operand.ty {
    Never(fallback) => (operand.as_result(fallback), Some(ops.length() + 1))
    _ => (operand, None)
  }
  if !self.bind_native_results(binder, value, ops) {
    self.bind_pattern_value(binder, value, ops)
  }
  exit_at
}

///|
// Keep the callee or table index evaluation before all call arguments.
// Only unpack instructions known to produce several native results.
fn Scope::bind_native_results(
  self : Scope,
  pattern : Form,
  value : CheckedExpr,
  ops : Array[CheckedExpr],
) -> Bool raise CompileError {
  guard pattern is List([Symbol("list"), _, _]) else { return false }
  let (prefix, packed) = match value {
    { op: ResultBlock, operands: [save, call], .. } if save.op is LocalSet(_) =>
      (Some(save), call)
    _ => (None, value)
  }
  let count = match packed.op {
    ImportedPair(_, heaps, _) | IndirectPair(_, heaps, _) => heaps.length() + 1
    PackContinuationResults => packed.operands.length()
    _ => return false
  }
  let fields = []
  let mut remaining = count
  let mut binder = pattern
  let mut ty = packed.ty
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
  // Materialize only the suffix retained as a pair.
  let skip = count - remaining
  let operands = match packed.op {
    ImportedPair(index, heaps, normalize) =>
      [
        {
          ..packed,
          op: ImportedPair(index, heaps[skip:].to_owned(), normalize),
        },
      ]
    IndirectPair(signature, heaps, normalizer) =>
      [
        {
          ..packed,
          op: IndirectPair(signature, heaps[skip:].to_owned(), normalizer),
        },
      ]
    _ => packed.operands[:remaining].to_owned()
  }
  let slots = []
  if prefix is Some(save) {
    ops.push(save)
  }
  ops.push({ ty: UnitType, op: BindNativeResults(slots), operands, })
  for (field, ty) in fields {
    if field is Symbol("_") {
      slots.push(None)
      continue
    }
    let slot = self.allocate_slot(ty)
    slots.push(Some(slot))
    if field is Symbol(name) {
      self.registry.observe_type(field, ty)
      self.locals[name] = RuntimeLocal(slot, ty, field)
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

///|
// Resolve labels in pattern order, including for omitted and renamed bindings.
fn Scope::named_bindings(
  self : Scope,
  ty : ValueType,
  entries : ArrayView[Form],
  visit : (Int32, Int32, Form) -> Unit,
) -> Unit raise CompileError {
  let (heap, name) = self.accessible_record(ty)
  let record = self.records.types[heap]
  let mut i = 0
  while i < entries.length() {
    let (label, child, next) = pattern_field(entries, i)
    let field = self.field_index(
      record.field_indices,
      name,
      label,
      entries[i],
      entries~,
    )
    self.registry.observe_field(entries[i], record, field)
    // Preserve shorthand tokens for navigation, but keep :_ a discard.
    visit(heap, field, if child is Keyword("_") { Symbol("_") } else { child })
    i = next
  }
}

///|
fn Scope::pattern_shape_error(
  self : Scope,
  pattern : Form,
  ty : ValueType,
  fallback~ : CompileError = InvalidPattern,
) -> CompileError {
  guard pattern.is_binding_pattern() else { return fallback }
  let original = self.registry.privacy.source_form(pattern)
  guard source_token_position(self.registry.documents, original)
    is Some((doc, line, column)) else {
    return fallback
  }
  let expected = if pattern is List([Symbol("list"), ..]) {
    "pair/T"
  } else {
    "a record"
  }
  PatternShapeAt(
    doc,
    line,
    column,
    expected,
    self.registry.privacy.local_type_name(doc, ty.name()),
  )
}

///|
fn Scope::project_binding_fields(
  self : Scope,
  pattern : Form,
  saved : CheckedExpr,
) -> Array[(Int32, Form, CheckedExpr)] raise CompileError {
  let fields = []
  match pattern {
    List([Symbol("list"), left, right]) => {
      guard self.records.pair_parts(self.registry.privacy, saved.ty)
        is Some((heap, a, b)) else {
        raise self.pattern_shape_error(
          pattern,
          saved.ty,
          fallback=ExpectedPair(saved.ty.name()),
        )
      }
      fields.push(
        (
          1,
          right,
          { ty: b, op: Plain("struct.get $r\{heap} 1"), operands: [saved], },
        ),
      )
      fields.push(
        (
          0,
          left,
          { ty: a, op: Plain("struct.get $r\{heap} 0"), operands: [saved], },
        ),
      )
    }
    List([Symbol("map"), .. entries]) => {
      if !(saved.ty is (Record(_, _) | Never(_))) {
        raise self.pattern_shape_error(
          pattern,
          saved.ty,
          fallback=ExpectedRecord(saved.ty.name()),
        )
      }
      self.named_bindings(saved.ty, entries, (heap, field, child) => {
        let record = self.records.types[heap]
        let read = strict_operation(
          record.fields[field].1,
          record.read_field(heap, field),
          [saved],
        )
        fields.push((field, child, read))
      })
      fields.rev_in_place()
    }
    _ => raise InvalidPattern
  }
  fields
}

///|
// A direct constructor wrapper is transparent only when it forwards both parameters unchanged and in order.
// The callee is still checked normally.
fn FunctionRegistry::fresh_pair_fields(
  self : FunctionRegistry,
  records : TypeEnv,
  value : CheckedExpr,
) -> (CheckedExpr, CheckedExpr)? {
  guard value.operands is [first, second] &&
    records.pair_parts(self.privacy, value.ty) is Some((heap, a, b)) else {
    return None
  }
  match value.op {
    RecordNew(index) if index == heap => Some((first, second))
    DirectCall(index, _) => {
      let decl = self.functions[index]
      guard decl.params is [(Symbol(x), left), (Symbol(y), right)] &&
        x != "_" &&
        y != "_" &&
        x != y &&
        left == a &&
        right == b &&
        decl.body is List([Symbol("new"), _, Symbol(f), Symbol(s)]) &&
        x == f &&
        y == s else {
        return None
      }
      Some((first, second))
    }
    _ => None
  }
}

///|
fn Scope::bind_pattern_value(
  self : Scope,
  binder : Form,
  value : CheckedExpr,
  ops : Array[CheckedExpr],
) -> Unit raise CompileError {
  // Save each initializer in order, then project fields.
  // A later initializer can mutate a record that an earlier initializer returned.
  let projections = []
  let fields = [(binder, value, ops)]
  while fields.pop() is Some((pattern, value, target)) {
    if pattern.is_binding_pattern() || pattern is Symbol("_") {
      // Named arguments and copies may already have saved the initializers in written order.
      // Keep those stores before traversing storage slots.
      let tail = match value {
        { op: ResultBlock, operands: [.., last], .. } => last
        _ => value
      }
      fn emit_prefix() -> Unit {
        if value.op is ResultBlock && value.operands is [.. prefix, _] {
          for step in prefix {
            target.push(step)
          }
        }
      }
      if pattern is List([Symbol("map"), .. entries]) &&
        tail.op is RecordNew(heap) {
        let record = self.records.types[heap]
        let binders = Array::make(record.fields.length(), Symbol("_"))
        self.named_bindings(value.ty, entries, (_, index, child) => {
          binders[index] = child
        })
        emit_prefix()
        for i = binders.length() - 1; i >= 0; i = i - 1 {
          let item = tail.operands[i]
          let stored = if binders[i] is Symbol("_") {
            item
          } else {
            record.stored_value(i, item)
          }
          fields.push((binders[i], stored, target))
        }
        continue
      }
      if pattern is (List([Symbol("list"), _, _]) | Symbol("_")) &&
        self.registry.fresh_pair_fields(self.records, tail)
        is Some((first, second)) {
        emit_prefix()
        let (left, right) = match pattern {
          List([_, left, right]) => (left, right)
          _ => (pattern, pattern)
        }
        // The worklist visits the left initializer before the right.
        fields.push((right, second, target))
        fields.push((left, first, target))
        continue
      }
    }
    if pattern is Symbol("_") {
      if !value.discardable_leaf() {
        target.push({ ty: UnitType, op: Plain("drop"), operands: [value], })
      }
      continue
    }
    let slot = self.allocate_slot(value.ty)
    target.push({ ty: UnitType, op: LocalSet(slot), operands: [value], })
    let saved : CheckedExpr = {
      ty: value.ty,
      op: LocalGet(slot),
      operands: [],
    }
    match pattern {
      Symbol(name) | Keyword(name) => {
        self.registry.observe_type(pattern, value.ty)
        self.locals[name] = RuntimeLocal(slot, value.ty, pattern)
      }
      _ =>
        for (_, child, read) in self.project_binding_fields(pattern, saved) {
          // Only fresh initializers can have effects.
          // Skip unused projections.
          if !(child is Symbol("_")) {
            fields.push((child, read, projections))
          }
        }
    }
  }
  ops.append(projections)
}

///|
priv struct RecordHint {
  children : Map[String, RecordHint]?
  owner : String
  template : NominalTemplate
  bindings : Map[String, ValueType]
}

///|
/// Keep the nominal owner even when some of its arguments are still unknown.
/// Alias parameters live in the alias definition's own scope.
fn TypeEnv::partial_record_hint(
  self : TypeEnv,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
  partial~ : Map[String, RecordHint]? = None,
) -> RecordHint? raise CompileError {
  match pattern {
    Symbol(name) =>
      match partial {
        Some(hints) => hints.get(name)
        None => None
      }
    List([Symbol(owner), .. args]) => {
      let definition = self.aliases.get(owner)
      let template = self.templates.get(owner)
      let names = match (definition, template) {
        (Some(definition), _) => definition.params
        (_, Some(template)) if template.is_record => template.params
        _ => return None
      }
      guard args.length() == names.length() else {
        raise WrongArity(owner, names.length())
      }
      let known = Map([])
      let children = Map([])
      for i, arg in args {
        if self.argument_hint(arg, params, bindings) is Some(ty) {
          known[names[i]] = ty
        } else if self.partial_record_hint(arg, params, bindings, partial~)
          is Some(record) {
          children[names[i]] = record
        }
      }
      let nested = if children.is_empty() { None } else { Some(children) }
      if definition is Some(definition) {
        self.partial_record_hint(
          definition.target,
          names,
          known,
          partial=nested,
        )
      } else {
        Some({
          owner,
          template: template.unwrap(),
          bindings: known,
          children: nested,
        })
      }
    }
    _ => None
  }
}

///|
fn Scope::inferred_record(
  self : Scope,
  head : Form,
  record : RecordHint,
  args : ArrayView[Form],
  slots~ : ConstructorSlots? = None,
) -> CheckStep raise CompileError {
  let { owner, template, bindings, children, } = record
  self.check_record_owner(owner)
  let fields = template.members.map(field => field.annotations[0])
  self.begin_record_constructor(
    head,
    owner,
    Infer(owner, template, fields, bindings.copy()),
    args,
    slots~,
    partial=children,
  )
}

///|
fn Scope::make_record(
  self : Scope,
  head : Form,
  annotation : Form,
  args : ArrayView[Form],
  hint~ : ValueType?,
) -> CheckStep raise CompileError {
  let ty = if self.constructor_head(head, annotation) is Some((owner, slots)) {
    if slots is None &&
      self.records.constructor_instance(owner, hint) is Some(instance) {
      instance
    } else if self.records.templates.get(owner) is Some(template) &&
      template.is_record {
      let (bindings, slots) = self.constructor_bindings(
        head, owner, template, slots, hint,
      )
      return self.inferred_record(
        head,
        { owner, template, bindings, children: None, },
        args,
        slots~,
      )
    } else {
      self.records.parse_type(annotation)
    }
  } else {
    self.records.resolve_type(annotation, self.decl.bindings)
  }
  self.known_record(head, ty, args)
}

///|
fn Scope::known_record(
  self : Scope,
  head : Form,
  ty : ValueType,
  args : ArrayView[Form],
) -> CheckStep raise CompileError {
  guard ty is Record(index, name) else { raise UnknownType(ty.name()) }
  self.check_record_access(index, name)
  let fields = self.records.types[index].fields.map(field => field.1)
  self.begin_record_constructor(head, name, Known(ty, fields), args)
}

///|
fn Scope::field_location(
  self : Scope,
  token : Form,
  record : String,
) -> (String, Int32, Int32, String)? {
  guard source_token_position(self.registry.documents, token)
    is Some((doc, line, column)) else {
    return None
  }
  Some((doc, line, column, self.registry.privacy.local_type_name(doc, record)))
}

///|
fn Scope::field_mismatch(
  self : Scope,
  token : Form,
  record : String,
  expected : ValueType,
  actual : ValueType,
  fallback : CompileError,
) -> CompileError {
  guard token is Symbol(label) &&
    self.field_location(token, record) is Some((doc, line, column, display)) else {
    return fallback
  }
  let privacy = self.registry.privacy
  FieldTypeAt(
    doc,
    line,
    column,
    display,
    label,
    privacy.local_type_name(doc, expected.name()),
    privacy.local_type_name(doc, actual.name()),
  )
}

///|
fn Scope::repeated_field(
  self : Scope,
  token : Form,
  record : String,
  label : String,
) -> CompileError {
  match self.field_location(token, record) {
    Some((doc, line, column, display)) =>
      DuplicateFieldAt(doc, line, column, display, label)
    None => DuplicateName(label)
  }
}

///|
fn Scope::record_field_order(
  self : Scope,
  name : String,
  labels : Array[String],
  entries : ArrayView[Form],
) -> (Array[Int32], Map[String, Int32], Bool) raise CompileError {
  let indices : Map[String, Int32] = Map([])
  for i, label in labels {
    indices[label] = i
  }
  let order : Array[Int32] = []
  let mut reordered = false
  for i = 0; i < entries.length(); i = i + 2 {
    guard entries[i] is Symbol(label) else { raise InvalidRecord }
    let field = self.field_index(indices, name, label, entries[i], entries~)
    guard field >= 0 else { raise self.repeated_field(entries[i], name, label) }
    indices[label] = -1
    if order.last() is Some(previous) && field < previous {
      reordered = true
    }
    order.push(field)
  }
  (order, indices, reordered)
}

///|
fn Scope::begin_record_constructor(
  self : Scope,
  head : Form,
  name : String,
  types : ConstructorTypes,
  args : ArrayView[Form],
  slots~ : ConstructorSlots? = None,
  partial~ : Map[String, RecordHint]? = None,
) -> CheckStep raise CompileError {
  guard args is [List([Keyword("fields"), .. entries]) as fields] else {
    return self.begin_constructor(
      name,
      types,
      RecordTarget(head),
      args,
      slots~,
      partial~,
    )
  }
  guard entries.length() % 2 == 0 else { raise InvalidRecord }
  let (labels, defaults) = match types {
    Known(Record(heap, _), _) => {
      let record = self.records.types[heap]
      (record.fields.map(f => f.0), record.defaults)
    }
    Infer(_, template, _, _) =>
      (template.members.map(f => f.label), template.defaults)
    _ => raise InvalidRecord
  }
  let (order, indices, reordered) = self.record_field_order(
    name, labels, entries,
  )
  // Check supplied values as payloads.
  // Wrapping too early hides record and callback hints from partially inferred nested constructors.
  let mut optional_slots : Array[Int32]? = None
  if !defaults.is_empty() {
    for written, field in order {
      if defaults.get(labels[field]) is Some(Optional(_)) {
        match types {
          Known(_, fields) => {
            guard self.records.application(fields[field])
              is Some(("option/T", [item])) else {
              raise InvalidRecord
            }
            fields[field] = item
          }
          Infer(_, template, fields, _) => {
            guard self.records.option_payload(fields[field], template.params)
              is Some(item) else {
              raise InvalidRecord
            }
            fields[field] = item
          }
        }
        let slot = if reordered { written } else { field }
        match optional_slots {
          None => optional_slots = Some([slot])
          Some(slots) => slots.push(slot)
        }
      }
    }
  }
  // Fill gaps directly unless supplied expressions require reordering.
  let values = []
  if reordered {
    for i, _ in order {
      values.push(entries[2 * i + 1])
    }
  }
  let mut default_slots : Map[Int32, FieldDefault]? = None
  let mut written = 0
  for i, label in labels {
    if indices[label] >= 0 {
      let value = match defaults.get(label) {
        Some(fallback) => {
          // Track contextual defaults in operand order.
          // Missing type evidence belongs to the constructor, not the declaration's placeholder.
          if fallback is (Variant(_, _) | Optional(_)) ||
            fallback is Literal(_, List([Symbol("array/literal"), Symbol("_")])) {
            let slots = default_slots.unwrap_or_else(() => Map([]))
            slots[values.length()] = fallback
            default_slots = Some(slots)
          }
          match fallback {
            Literal(_, value) | Variant(value, _) => value
            Optional(_) => omitted_option()
          }
        }
        None => {
          if self.field_location(
              self.registry.privacy.source_form(fields),
              name,
            )
            is Some((doc, line, column, display)) {
            raise MissingFieldAt(doc, line, column, display, label)
          }
          raise MissingField(name, label)
        }
      }
      if reordered {
        order.push(i)
      }
      values.push(value)
    } else if !reordered {
      values.push(entries[2 * written + 1])
      written += 1
    }
  }
  let written_types = if reordered {
    match types {
      Known(ty, fields) =>
        ConstructorTypes::Known(ty, order.map(i => fields[i]))
      Infer(owner, template, fields, bindings) =>
        Infer(owner, template, order.map(i => fields[i]), bindings)
    }
  } else {
    types
  }
  self.begin_constructor(
    name,
    written_types,
    NamedRecordTarget(entries, order),
    values[:],
    field_order?=if reordered { Some(order) } else { None },
    slots~,
    optional_slots?,
    default_slots?,
    partial~,
  )
}

///|
fn Scope::copy_record(
  self : Scope,
  receiver : CheckedExpr,
  entries : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let (heap, name) = self.accessible_record(receiver.ty)
  let ty = ValueType::Record(heap, name)
  let def = self.records.types[heap]
  let steps : Array[CheckedExpr] = []
  let mut exit_at = None
  fn save(
    value : CheckedExpr,
    expected : ValueType,
  ) -> CheckedExpr raise CompileError {
    let slot = self.allocate_slot(expected)
    if exit_at is None && value.ty is Never(_) {
      exit_at = Some(steps.length() + 1)
    }
    steps.push({
      ty: UnitType,
      op: LocalSet(slot),
      operands: [value.as_result(expected)],
    })
    { ty: expected, op: LocalGet(slot), operands: [], }
  }
  let saved = save(receiver, ty)
  let indices = []
  let replaced : Set[Int32] = Set([])
  for i = 0; i < entries.length(); i = i + 2 {
    guard entries[i] is Symbol(label) else { raise InvalidRecord }
    let index = self.field_index(
      def.field_indices,
      name,
      label,
      entries[i],
      entries~,
    )
    guard !replaced.contains(index) else {
      raise self.repeated_field(entries[i], name, label)
    }
    self.registry.observe_field(entries[i], def, index)
    replaced.insert(index)
    indices.push(index)
  }
  let fields = []
  for i, field in def.fields {
    let read : CheckedExpr = {
      ty: field.1,
      op: def.read_field(heap, i),
      operands: [saved],
    }
    // Mutable inherited fields must be read before a replacement can change the base.
    fields.push(
      if !replaced.contains(i) && def.mutable_fields.contains(field.0) {
        save(read, field.1)
      } else {
        read
      },
    )
  }
  for i, index in indices {
    let field_ty = def.fields[index].1
    let value = self.check_flow(entries[2 * i + 1], hint=Some(field_ty))
    if !(value.ty is Never(_)) {
      require_type(value.ty, field_ty) catch {
        cause =>
          raise self.field_mismatch(
            entries[2 * i],
            name,
            field_ty,
            value.ty,
            cause,
          )
      }
    }
    fields[index] = save(value, field_ty)
  }
  sequence_result(steps, exit_at, { ty, op: RecordNew(heap), operands: fields, })
}

///|
/// Reordered named fields and record copies have a statement prefix.
/// Keep those statements before selecting from the final constructor.
fn Scope::project_record_field(
  self : Scope,
  obj : CheckedExpr,
  heap : Int32,
  field : Int32,
) -> CheckedExpr? {
  let mut tail = obj
  while tail.op is ResultBlock && tail.operands.last() is Some(next) {
    tail = next
  }
  guard tail.op is RecordNew(index) && index == heap else { return None }
  let prefix = []
  let mut current = obj
  while current.op is ResultBlock && current.operands is [.. steps, last] {
    for step in steps {
      prefix.push(step)
    }
    current = last
  }
  Some(self.project_operand(tail.operands, field, prefix))
}
