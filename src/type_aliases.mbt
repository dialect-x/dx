///|
priv enum AliasVisit {
  Inspect(Form, Form, Array[String])
  VisitAlias(String, Form)
  FinishAlias(String)
}

///|
priv struct TypeAlias {
  params : Array[String]
  target : Form
}

///|
priv struct SignatureTypeUse {
  resolved : Form
  token : Form
  // None is a bare name.
  // Some(0) is a parenthesized name.
  arguments : Int32?
}

///|
fn alias_arity_error(
  privacy : PrivateFunctions,
  token : Form,
  name : String,
  expected : Int32,
  supplied : Int32,
) -> CompileError {
  guard source_anchor(privacy.documents, token) is Some((doc, offset)) else {
    return WrongArity(name, expected)
  }
  let written = next_token(doc.source, offset)
  let (line, column) = source_position(doc.source, written.start)
  TypeAliasArityAt(
    doc.name,
    line,
    column,
    doc.source[written.start:written.end].to_owned(),
    expected,
    supplied,
  )
}

///|
/// Follow alias edges before instantiating nominal types.
/// A nominal record or enum can recursively refer to an alias for itself.
fn collect_type_aliases(
  forms : Array[Form],
  privacy : PrivateFunctions,
) -> (Map[String, TypeAlias], Array[String]) raise CompileError {
  let targets : Map[String, TypeAlias] = Map([])
  let roots = []
  for form in forms {
    if form is List([Symbol("type/alias"), head, target]) {
      let params = []
      let name = match head {
        Symbol(name) => name
        List([Symbol(name), .. args]) => {
          for arg in args {
            guard arg is Symbol(id) else { raise InvalidTypeAlias }
            if params.contains(id) {
              raise DuplicateName(id)
            }
            params.push(id)
          }
          name
        }
        _ => raise InvalidTypeAlias
      }
      if targets.contains(name) {
        raise DuplicateName(name)
      }
      roots.push((name, head))
      targets[name] = { params, target, }
    }
  }
  let checked : Set[String] = Set([])
  let visiting : Map[String, Int32] = Map([])
  let path = []
  let order = []
  let pending : Array[AliasVisit] = []
  for (name, head) in roots {
    pending.push(VisitAlias(name, head))
    while pending.pop() is Some(step) {
      match step {
        VisitAlias(id, token) if !checked.contains(id) => {
          if visiting.get(id) is Some(start) {
            let cycle = []
            for i in start..<path.length() {
              cycle.push(privacy.alias_sources[path[i]].0)
            }
            cycle.push(cycle[0])
            if source_anchor(privacy.documents, token) is Some((doc, offset)) {
              let (line, column) = source_position(doc.source, offset)
              raise CyclicTypeAliasAt(doc.name, line, column, cycle)
            }
            raise CyclicTypeAlias(cycle)
          }
          visiting[id] = path.length()
          path.push(id)
          let definition = targets[id]
          pending.push(FinishAlias(id))
          pending.push(
            Inspect(
              definition.target,
              privacy.alias_sources[id].1,
              definition.params,
            ),
          )
        }
        Inspect(Symbol(id), token, params) if !params.contains(id) &&
          targets.get(id) is Some(definition) => {
          if !definition.params.is_empty() {
            raise alias_arity_error(
              privacy,
              token,
              id,
              definition.params.length(),
              0,
            )
          }
          pending.push(VisitAlias(id, token))
        }
        Inspect(
          List([Symbol(id), .. args]),
          List([token, .. written_args]),
          params,
        ) => {
          for i = args.length() - 1; i >= 0; i = i - 1 {
            pending.push(Inspect(args[i], written_args[i], params))
          }
          if targets.get(id) is Some(definition) {
            if args.length() != definition.params.length() || args.is_empty() {
              raise alias_arity_error(
                privacy,
                token,
                id,
                definition.params.length(),
                args.length(),
              )
            }
            pending.push(VisitAlias(id, token))
          }
        }
        FinishAlias(id) => {
          ignore(path.pop())
          visiting.remove(id)
          checked.insert(id)
          order.push(id)
        }
        _ => ()
      }
    }
  }
  // Imports may form cycles, so validate written signatures after collecting aliases from all reachable modules, including forward declarations.
  for occurrence in privacy.signature_types {
    if occurrence.resolved is Symbol(name) &&
      targets.get(name) is Some(alias_def) {
      let supplied = occurrence.arguments.unwrap_or(0)
      let expected = alias_def.params.length()
      if supplied != expected || occurrence.arguments == Some(0) {
        raise alias_arity_error(
          privacy,
          occurrence.token,
          name,
          expected,
          supplied,
        )
      }
    }
  }
  (targets, order)
}

///|
/// Classify the outer representation without adding generic layouts to Wasm.
/// An unconstrained parameter cannot guarantee the reference representation required by Nullable.
fn TypeEnv::non_reference_name(
  self : TypeEnv,
  form : Form,
  bound : Map[String, String?],
) -> String? raise CompileError {
  match form {
    Symbol(name) if bound.get(name) is Some(reason) => reason
    Symbol(_) => {
      let ty = self.parse_type(form)
      if ty.heap_name() is Some(_) {
        None
      } else {
        Some(ty.name())
      }
    }
    List([Symbol("Nullable"), ..]) => Some("Nullable")
    List([Symbol(name), .. args]) if self.aliases.get(name) is Some(definition) => {
      let arguments : Map[String, String?] = Map([])
      for i, arg in args {
        arguments[definition.params[i]] = self.non_reference_name(arg, bound)
      }
      self.non_reference_name(definition.target, arguments)
    }
    _ => None
  }
}

///|
/// Expand the path to the outer type, retaining unbound parameters inside it.
fn TypeEnv::expand_outer_aliases(
  self : TypeEnv,
  ty : Form,
  params : Array[String],
) -> Form raise CompileError {
  for current = ty {
    let (definition, args) = match current {
      Symbol(name) if !params.contains(name) &&
        self.aliases.get(name) is Some(definition) => (definition, [])
      List([Symbol(name), .. args]) if self.aliases.get(name)
        is Some(definition) => (definition, args.to_owned())
      _ => break current
    }
    continue self.substitute_type(
        definition.target,
        definition.params,
        args[:],
        params,
      )
  }
}

///|
fn TypeEnv::substitute_type(
  self : TypeEnv,
  pattern : Form,
  bound : Array[String],
  args : ArrayView[Form],
  params : Array[String],
) -> Form raise CompileError {
  // Annotations have already passed arity checking.
  // Substitute only in the alias body.
  // Arguments belong to the caller and retain their bindings.
  fn substitute(form : Form, bound : Array[String]) -> Form raise CompileError {
    match form {
      Symbol(id) if bound.search(id) is Some(i) => args[i]
      Symbol(id) if params.contains(id) && self.aliases.get(id) is Some(closed) =>
        // Closed aliases may themselves lead to the outer option.
        substitute(closed.target, [])
      Symbol(id) if params.contains(id) => {
        // Preserve a closed type shadowed by a caller's type parameter.
        let key = "{closed-type}" + id
        self.resolved_aliases[key] = self.parse_type(form)
        Symbol(key)
      }
      List([head, .. parts]) =>
        List([head, ..parts.map(part => substitute(part, bound))])
      _ => form
    }
  }
  substitute(pattern, bound)
}
