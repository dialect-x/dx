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
      template.type_params.map(p => Rigid(p)),
      records,
    ) catch {
      _ => return
    }
    self.signature(registry, decl)
    return
  }
  for form in forms {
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
