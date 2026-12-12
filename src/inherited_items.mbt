///|
fn NominalScope::method_signature(
  self : NominalScope,
  entry : Form,
  public_api : Bool,
) -> Form raise CompileError {
  guard entry is List([label, List([tag, .. args]), result, .. options]) else {
    return entry
  }
  let scope = if label is List(_) {
    let method_scope = self.with_header(label)
    for name in self.params {
      method_scope.params.insert(name)
    }
    method_scope
  } else {
    self
  }
  let label = scope.function_header(label, public_api)
  let scope = { ..scope, function_head: Some(label), }
  let types = [tag]
  for arg in args {
    types.push(scope.annotation(arg, public_api))
  }
  List([label, List(types), scope.annotation(result, public_api), ..options])
}

///|
/// A child may precede its parents, including across a cycle of imports.
/// Collect candidate names after qualification. Only names actually used
/// in signatures need an unambiguous owner and a method type argument.
fn PrivateFunctions::resolve_child_signatures(
  self : PrivateFunctions,
  groups : Array[Array[Form]],
) -> Unit raise CompileError {
  let headers = Map([])
  for forms in groups {
    for form in forms {
      if form is List([Symbol("trait"), Symbol(owner), .. entries]) {
        let (parents, methods) = trait_header(entries)
        headers[owner] = (parents, associated_names(methods, self.documents))
      }
    }
  }
  for forms in groups {
    for i, form in forms {
      guard form is List([Symbol("trait"), Symbol(owner), .. entries]) &&
        self.child_scopes.get(owner) is Some((scope, public_api)) else {
        continue
      }
      let (parents, methods) = trait_header(entries)
      let candidates = Set([])
      let pending = parents.copy()
      let visited = Set::from_array([owner])
      while pending.pop() is Some(parent) {
        if visited.contains(parent) {
          continue
        }
        visited.insert(parent)
        guard headers.get(parent) is Some((ancestors, names)) else {
          raise UnknownTrait(parent)
        }
        pending.append(ancestors)
        for name in names {
          if !scope.params.contains(name) {
            candidates.insert(name)
          }
        }
      }
      if !candidates.is_empty() {
        let used = []
        fn visit(ty : Form) -> Unit {
          match ty {
            Symbol(name) if candidates.contains(name) &&
              !scope.params.contains(name) => {
              used.push((name, ty))
              scope.params.insert(name)
            }
            List([Symbol("type/of"), _, _, receiver]) => visit(receiver)
            List([_, .. args]) =>
              for arg in args {
                visit(arg)
              }
            _ => ()
          }
        }
        for entry_form in methods {
          if entry_form is List([label, List([_, .. args]), result, ..]) {
            if label is List(_) {
              let (_, _, _, equalities) = generic_header(label)
              for eq in equalities {
                visit(eq.ty)
              }
            }
            for arg in args {
              visit(arg)
            }
            visit(result)
          }
        }
        if !used.is_empty() {
          self.inherited_items[owner] = used
        }
      }
      // Rebuild the declaration without mutating the parser's cached forms.
      guard form is List(parts) else { raise InvalidTrait }
      let out = parts[:parts.length() - methods.length()].to_owned()
      for entry_form in methods {
        out.push(scope.method_signature(entry_form, public_api))
      }
      forms[i] = List(out)
    }
  }
  self.child_scopes.clear()
}
