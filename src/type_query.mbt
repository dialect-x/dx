///|
/// The reader keeps the original identifier objects. Select one before
/// checking so two identical names in nested scopes stay distinguishable.
priv struct TypeProbe {
  token : Form
  declaration : String?
  mut generic_alias : FunctionTemplate?
  // Constructor inference can copy the pending step. Its operand buffer
  // stays shared until completion, when the stored field types are known.
  mut field : (Array[CheckedExpr], Int32)?
  mut answer : String?
}

///|
fn SourceDocument::type_probe(
  self : SourceDocument,
  forms : Array[Form],
  line : Int32,
  column : Int32,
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
          declaration: queried_declaration(forms, token),
          generic_alias: None,
          field: None,
          answer: None,
        })
      }
    }
  }
  None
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
    probe.answer = Some(self.privacy.local_type_name("", ty.name()))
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
fn TypeProbe::signature(
  self : TypeProbe,
  registry : FunctionRegistry,
  decl : Function,
) -> Unit {
  // Formatting must not allocate a closure or add a signature to emitted Wasm.
  let parts = decl.params.map(p => p.1)
  parts.push(decl.result)
  self.answer = Some(registry.privacy.local_type_name("", closure_name(parts)))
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
fn TypeProbe::variant_signature(
  self : TypeProbe,
  records : TypeEnv,
  ty : ValueType,
  tag : Int32,
) -> Unit {
  guard ty is EnumType(index, _) else { return }
  let parts = records.enums[index].cases[tag].payload.copy()
  parts.push(ty)
  self.answer = Some(records.privacy.local_type_name("", closure_name(parts)))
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
      Some(Symbol(name)) if name == "array/T" ||
        records.templates.contains(name) => {
        let (written, _) = impl_params(entries, records.privacy.documents)
        let names = if written.is_empty() {
          records.family_params(name)
        } else {
          written
        }
        let params = names.map(p => ValueType::Rigid(p))
        let ty = if name == "array/T" {
          records.array_type(params[0])
        } else {
          records.instantiate_nominal(name, records.templates[name], params)
        }
        (ty, names)
      }
      Some(form) => (records.parse_type(form), [])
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
    self.answer = Some(records.privacy.local_type_name("", display))
    return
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
  if self.answer is Some(_) {
    return
  }
  if self.generic_alias is Some(template) {
    let decl = template.instantiate(
      template.symbolic_parameters(records),
      records,
    ) catch {
      _ => return
    }
    self.signature(registry, decl)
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
      let label = match field {
        List([Symbol("mut"), name, ty, ..]) if !(ty is Keyword(_)) => name
        List([name, ..]) => name
        _ => continue
      }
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
      self.answer = Some(records.privacy.local_type_name("", ty.name()))
      return
    }
  }
}
