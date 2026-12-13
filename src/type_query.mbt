///|
/// The reader keeps the original identifier objects. Select one before
/// checking so two identical names in nested scopes stay distinguishable.
priv struct TypeProbe {
  token : Form
  owner : String
  declaration : String?
  mut generic_alias : (FunctionTemplate, Int32?)?
  type_declarations : Map[String, Form]
  trait_declarations : Map[String, Form]
  mut definition_token : Form?
  mut definition : Definition?
  mut answer : String?
}

///|
fn SourceDocument::type_probe(
  self : SourceDocument,
  forms : Array[Form],
  line : Int32,
  column : Int32,
  owner : String,
) -> TypeProbe? {
  let mut previous = 0
  let mut position = (1, 1)
  for (token, start) in self.anchors {
    position = advance_position(
      self.source[previous:start],
      position,
      utf16=false,
    )
    previous = start
    if position.0 > line || (position.0 == line && position.1 > column) {
      break
    }
    if position.0 == line {
      let end = next_token(self.source, start).end
      if column <
        advance_position(self.source[start:end], position, utf16=false).1 {
        return Some({
          token,
          owner,
          declaration: queried_declaration(forms, token, owner~),
          generic_alias: None,
          type_declarations: Map([]),
          trait_declarations: Map([]),
          definition_token: None,
          definition: None,
          answer: None,
        })
      }
    }
  }
  None
}

///|
priv enum Definition {
  Binder(Form)
  Field(Form)
  FunctionKeyword(Form)
  NamedType(String)
  TraitName(String)
  MethodTarget(Form)
  AssociatedUse(String)
}

///|
/// The referenced trait can be loaded later. Keep its qualified key apart
/// from type names, which belong to a different namespace.
fn TypeProbe::observe_trait(
  self : TypeProbe,
  token : Form,
  key : String,
) -> Unit {
  if self.definition_token is Some(selected) && physical_equal(token, selected) {
    self.definition = Some(TraitName(key))
  }
}

///|
/// The checked owner can be an ancestor of the written trait. Only search
/// its original member tokens when the selected use is a member label.
fn TypeProbe::observe_contract(
  self : TypeProbe,
  owner : String,
  token : Form,
  associated~ : Bool = false,
) -> Unit {
  guard self.definition_token is Some(selected) &&
    physical_equal(token, selected) &&
    token is Symbol(label) &&
    self.trait_declarations.get(owner) is Some(List([_, _, .. entries])) else {
    return
  }
  for entry in entries {
    let binder = match entry {
      List([Symbol("type"), name]) if associated => name
      List([List([name, ..]), _, _, ..]) if !associated => name
      List([name, _, _, ..]) if !associated => name
      _ => continue
    }
    if binder is Symbol(name) && name == label {
      self.definition = Some(Binder(binder))
      return
    }
  }
}

///|
/// Qualification rewrites the target name, but the implementation label
/// or default marker survives until the checker resolves the function.
fn NominalScope::method_target(
  self : NominalScope,
  marker : Form,
  target : Form,
) -> Form {
  if self.query is Some(query) &&
    query.definition_token is Some(selected) &&
    physical_equal(selected, target) {
    query.definition = Some(MethodTarget(marker))
  }
  self.import_name(target)
}

///|
/// Register original binders before qualification replaces their tokens.
/// A use may precede its declaration or the import that supplies it.
fn TypeProbe::index_type(self : TypeProbe, header : Form, key : String) -> Unit {
  let binder = match header {
    List([token, ..]) => token
    _ => header
  }
  self.type_declarations[key] = binder
}

///|
/// Standalone files skip qualification. Find just the declaration to
/// observe, using the original token identity even in a deeply nested body.
fn TypeProbe::containing_form(self : TypeProbe, forms : Array[Form]) -> Form? {
  guard self.definition_token is Some(selected) else { return None }
  let pending = []
  for form in forms {
    pending.push(form)
    while pending.pop() is Some(part) {
      if physical_equal(part, selected) {
        return Some(form)
      }
      if part is List(children) {
        pending.append(children)
      }
    }
  }
  None
}

///|
fn NominalScope::observe_annotation(
  self : NominalScope,
  token : Form,
  resolved : Form,
) -> Unit {
  if self.query is Some(query) &&
    query.definition_token is Some(selected) &&
    physical_equal(selected, token) &&
    resolved is Symbol(key) {
    query.definition = Some(NamedType(key))
  }
}

///|
fn NominalScope::observe_parameter(
  self : NominalScope,
  token : Form,
  name : String,
) -> Unit {
  guard self.query is Some(query) &&
    query.definition_token is Some(selected) &&
    physical_equal(selected, token) else {
    return
  }
  if self.enclosing_trait is Some(owner) {
    // A method parameter below takes precedence over outer names.
    query.definition = Some(
      if name == "Self" {
        TraitName(owner)
      } else {
        AssociatedUse(owner)
      },
    )
  }
  guard self.parameter_header is List([_, .. params]) else { return }
  for param in params {
    let binder = match param {
      List([id, ..]) => id
      _ => param
    }
    if binder is Symbol(id) && id == name {
      query.definition = Some(Binder(binder))
      return
    }
  }
}

///|
/// Consult the lexical environment only at the selected use. Looking up
/// metadata through capture parents never allocates another capture.
fn Scope::observe_reference(
  self : Scope,
  token : Form,
  name : String,
  function~ : Form = Null,
  explicit~ : Bool = false,
) -> Unit {
  guard self.registry.probe is Some(probe) &&
    probe.definition_token is Some(selected) &&
    physical_equal(token, selected) &&
    !(probe.definition is Some(Field(_))) else {
    return
  }
  // Explicit ref/func and ref/values select a declaration even under shadowing.
  let binding = if explicit { None } else { self.local_binding(name) }
  match binding {
    Some(
      RuntimeLocal(_, _, binder)
      | LiteralLocal(_, _, binder)
      | GenericAlias(_, binder),
    ) => probe.definition = Some(Binder(binder))
    None =>
      if function is Symbol("fn" | "fn/private") {
        probe.definition = Some(FunctionKeyword(function))
      }
  }
}

///|
fn TypeProbe::observe_binder(
  self : TypeProbe,
  reference : Form,
  binder : Form,
) -> Unit {
  if self.definition_token is Some(token) && physical_equal(token, reference) {
    self.definition = Some(Binder(binder))
  }
}

///|
fn TypeProbe::report_definition(
  self : TypeProbe,
  documents : Array[SourceDocument],
  report : (String, Int32, Int32) -> Unit,
) -> Unit {
  fn report_token(token : Form) -> Unit {
    if source_token_position(Some(documents), token)
      is Some((owner, line, column)) {
      report(owner, line, column)
    }
  }
  let keyword = match self.definition {
    None => return
    Some(Binder(token) | Field(token)) => return report_token(token)
    Some(NamedType(key)) => {
      if self.type_declarations.get(key) is Some(token) {
        report_token(token)
      }
      return
    }
    Some(TraitName(key)) => {
      if self.trait_declarations.get(key) is Some(List([_, binder, ..])) {
        report_token(binder)
      }
      return
    }
    Some(MethodTarget(_) | AssociatedUse(_)) => return
    Some(FunctionKeyword(keyword)) => keyword
  }
  // Resolution can rewrite the binder. The original fn keyword survives,
  // and the next anchored identifier names both plain and generic functions.
  for doc in documents {
    for i, (token, _) in doc.anchors {
      if physical_equal(token, keyword) {
        let (line, column) = source_position(doc.source, doc.anchors[i + 1].1)
        report(doc.name, line, column)
        return
      }
    }
  }
}

///|
fn Form::field_label(self : Form) -> Form? {
  match self {
    List([Symbol("mut"), name, ty, ..]) if !(ty is Keyword(_)) => Some(name)
    List([name, ..]) => Some(name)
    _ => None
  }
}

///|
/// Use the resolved storage index, even when construction order differs.
/// A shorthand label shares its token with the lexical value. Prefer the
/// field for navigation regardless of which expression was checked first.
fn FunctionRegistry::observe_field(
  self : FunctionRegistry,
  token : Form,
  record : RecordDef,
  index : Int32,
) -> Unit {
  guard self.probe is Some(probe) else { return }
  self.observe_type(token, record.fields[index].1)
  probe.observe_field_definition(token, record.declarations[index])
}

///|
fn TypeProbe::observe_field_definition(
  self : TypeProbe,
  token : Form,
  declaration : Form,
) -> Unit {
  if self.definition_token is Some(selected) &&
    physical_equal(token, selected) &&
    declaration.field_label() is Some(label) {
    self.definition = Some(Field(label))
  }
}

///|
fn FunctionRegistry::observe_type(
  self : FunctionRegistry,
  token : Form,
  ty : ValueType,
) -> Unit {
  // Symbolic bodies run first. A concrete instantiation must not overwrite
  // the type written in terms of the enclosing function's parameters.
  if self.probe is Some(probe) &&
    probe.answer is None &&
    physical_equal(probe.token, token) {
    probe.answer = Some(self.privacy.local_type_name(probe.owner, ty.name()))
  }
}

///|
/// Declaration names may be replaced during module resolution. Record the
/// original name's key before rewriting. References use lexical lookup instead.
fn queried_declaration(
  forms : Array[Form],
  token : Form,
  owner~ : String = "",
) -> String? {
  for form in forms {
    if owner == "" &&
      form is List([Symbol("namespace"), Symbol(path), .. body]) &&
      queried_declaration(body.to_owned(), token, owner=path) is Some(key) {
      return Some(key)
    }
    if form
      is List(
        [
          Symbol("fn" | "fn/private" | "import-fn" | "import-values" as kind),
          head,
          ..,
        ],
      ) {
      let binder = match head {
        List([name, ..]) => name
        _ => head
      }
      if physical_equal(binder, token) && binder is Symbol(name) {
        return Some(
          declared_function_key(owner, name, private_decl=kind == "fn/private"),
        )
      }
    }
  }
  None
}

///|
/// A partial owner may close over a type in the surrounding generic body.
/// Read it in that environment before a concrete call specializes the body.
fn TypeProbe::local_signature(
  self : TypeProbe,
  scope : Scope,
  template : FunctionTemplate,
  input? : Int32,
) -> Unit {
  if scope.checking_template {
    let decl = template.instantiate(
      template.symbolic_parameters(scope.records),
      scope.records,
    ) catch {
      _ => return
    }
    match input {
      Some(i) => scope.registry.observe_type(self.token, decl.params[i].1)
      None => self.signature(scope.registry, decl)
    }
  } else {
    self.generic_alias = Some((template, input))
  }
}

///|
fn TypeProbe::signature(
  self : TypeProbe,
  registry : FunctionRegistry,
  decl : Function,
) -> Unit {
  // Formatting must not allocate a closure or add a signature to emitted Wasm.
  let parts = decl.params.map(p => p.1)
  parts.push(decl.result)
  self.answer = Some(
    registry.privacy.local_type_name(self.owner, closure_name(parts)),
  )
}

///|
fn FunctionRegistry::observe_declaration(
  self : FunctionRegistry,
  decl : Function,
) -> Unit {
  if self.probe is Some(query) &&
    query.answer is None &&
    query.declaration is Some(name) &&
    name == decl.name {
    query.signature(self, decl)
  }
}

///|
/// A lowered raise uses its keyword as the payload anchor. Only an
/// explicit case name should lead back to an enum declaration.
fn TypeProbe::observe_case(
  self : TypeProbe,
  token : Form,
  declaration : Form,
) -> Unit {
  if self.definition_token is Some(selected) &&
    physical_equal(token, selected) &&
    token is Symbol(written) &&
    declaration is List([Symbol(label) as binder, ..]) &&
    written == label {
    self.definition = Some(Binder(binder))
  }
}

///|
fn TypeProbe::variant_signature(
  self : TypeProbe,
  records : TypeEnv,
  ty : ValueType,
  tag : Int32,
) -> Unit {
  guard ty is EnumType(index, _) else { return }
  let parts = records.enums[index].cases[tag].payload.copy()
  parts.push(ty)
  self.answer = Some(
    records.privacy.local_type_name(self.owner, closure_name(parts)),
  )
}

///|
/// Resolve the contract at the selected declaration, independently of
/// which specializations happened to be reachable in this compilation.
fn TypeProbe::trait_member(
  self : TypeProbe,
  records : TypeEnv,
  owner : String,
  target : Form?,
  entries : ArrayView[Form],
) -> Unit raise CompileError {
  for entry in entries {
    let (token, item) = match entry {
      List([Symbol("type"), token, ..]) => (token, true)
      List([List([token, ..]), ..]) => (token, false)
      List([token, ..]) => (token, false)
      _ => continue
    }
    guard physical_equal(self.token, token) && token is Symbol(label) else {
      continue
    }
    let (receiver, outer) = match target {
      None => (ValueType::Rigid("Self"), [])
      Some(form) => {
        let (written, _) = impl_params(entries, records.privacy.documents)
        match records.impl_pattern(token, form, written) {
          Some((name, pattern, params)) =>
            (
              records.receiver_type(name, pattern, params),
              params.map(p => p.name()),
            )
          None => (records.parse_type(form), [])
        }
      }
    }
    let bindings = records.method_bindings(owner, receiver)
    let display = if item {
      bindings[label].name()
    } else {
      let sig = records.traits[owner][label]
      ignore(sig.method_types(records, outer, bindings))
      let types = sig.args.map(arg => records.resolve_type(arg, bindings))
      types.push(records.resolve_type(sig.result, bindings))
      closure_name(types)
    }
    self.answer = Some(records.privacy.local_type_name(self.owner, display))
    return
  }
}

///|
/// Defaults belong to the declaration. An omission at a concrete call site
/// must not specialize the signature shown here.
fn TypeProbe::observe_variant_default(
  self : TypeProbe,
  records : TypeEnv,
  header : Form,
  members : ArrayView[Form],
) -> Unit raise CompileError {
  for entry in members {
    guard entry
      is List(
        [
          ..,
          ty,
          Keyword("default"),
          List([Symbol("variant"), hole, Symbol(label) as token]),
        ],
      ) &&
      (
        physical_equal(self.token, token) ||
        physical_equal(self.token, hole) ||
        (
          self.definition_token is Some(selected) &&
          physical_equal(selected, token)
        )
      ) else {
      continue
    }
    let (_, params, _, equalities) = generic_header(header)
    let bindings = records.symbolic_bindings(params, equalities)
    let result = records.resolve_type(ty, bindings)
    if physical_equal(self.token, hole) {
      self.answer = Some(
        records.privacy.local_type_name(self.owner, result.name()),
      )
    }
    if result is EnumType(index, _) &&
      records.enums[index].tags.get(label) is Some(tag) {
      self.observe_case(token, records.enums[index].declarations[tag])
      if physical_equal(self.token, token) {
        self.variant_signature(records, result, tag)
      }
    }
  }
}

///|
/// Resolve generic members with symbolic parameters only after emission, so
/// additional abstract layouts cannot affect the executable module.
fn TypeProbe::observe_member_declaration(
  self : TypeProbe,
  forms : Array[Form],
  records : TypeEnv,
  registry : FunctionRegistry,
) -> Unit {
  // Inherited items cannot be resolved during qualification because the
  // parent may be declared later or in another namespace.
  if self.definition is Some(AssociatedUse(owner)) &&
    self.definition_token is Some(token) {
    ignore(records.item_owner(owner, token)) catch {
      _ => ()
    }
  }
  // The type and definition callbacks may select different defaults.
  // Resolve both before returning an already known expression type.
  if self.answer is None ||
    (self.definition_token is Some(_) && self.definition is None) {
    for form in forms {
      if form
        is List(
          [
            Symbol("fn" | "fn/private" | "struct"),
            header,
            List([Symbol("list"), .. entries]),
            ..,
          ],
        ) {
        self.observe_variant_default(records, header, entries) catch {
          _ => continue
        }
      }
    }
  }
  if self.answer is Some(_) {
    return
  }
  if self.generic_alias is Some((template, input)) {
    let decl = template.instantiate(
      template.symbolic_parameters(records),
      records,
    ) catch {
      _ => return
    }
    match input {
      Some(i) => registry.observe_type(self.token, decl.params[i].1)
      None => self.signature(registry, decl)
    }
    return
  }
  for form in forms {
    match form {
      List([Symbol("trait"), Symbol(owner), .. entries]) =>
        self.trait_member(records, owner, None, entries) catch {
          _ => return
        }
      List([Symbol("impl"), Symbol(owner), target, .. entries]) =>
        self.trait_member(records, owner, Some(target), entries) catch {
          _ => return
        }
      _ => ()
    }
    if self.answer is Some(_) {
      return
    }
    if form is List([Symbol("enum"), header, .. cases]) {
      for tag, arm in cases {
        if arm is List([label, ..]) && physical_equal(self.token, label) {
          let ty = match header {
            Symbol(name) => EnumType(records.enum_indices[name], name)
            List([Symbol(name), ..]) => {
              let template = records.templates[name]
              records.instantiate_nominal(
                name,
                template,
                template.params.map(p => Rigid(p)),
              ) catch {
                _ => return
              }
            }
            _ => return
          }
          self.variant_signature(records, ty, tag)
          return
        }
      }
      continue
    }
    guard form
      is List([Symbol("struct"), header, List([Symbol("list"), .. fields])]) else {
      continue
    }
    for i, field in fields {
      guard field.field_label() is Some(label) else { continue }
      if !physical_equal(self.token, label) {
        continue
      }
      let ty = match header {
        Symbol(name) => records.types[records.indices[name]].fields[i].1
        List([Symbol(name), ..]) => {
          let template = records.templates[name]
          let bindings = Map([])
          for param in template.params {
            bindings[param] = ValueType::Rigid(param)
          }
          records.resolve_type(template.members[i].annotations[0], bindings) catch {
            _ => return
          }
        }
        _ => return
      }
      self.answer = Some(records.privacy.local_type_name(self.owner, ty.name()))
      return
    }
  }
}
