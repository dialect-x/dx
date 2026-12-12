///|
/// Keep source forms on templates. Heap indices in an equality belong to
/// the environment checking the body or specializing the caller.
priv struct ItemEquality {
  param : String
  owner : String
  item : String
  token : Form
  ty : Form
}

///|
fn TypeEnv::validate_equalities(
  self : TypeEnv,
  equalities : Array[ItemEquality],
  params : Array[String],
  outer~ : Array[String] = [],
) -> Unit raise CompileError {
  if equalities.is_empty() {
    return
  }
  let seen = Set([])
  for eq in equalities {
    let owner = self.item_owner(eq.owner, eq.token)
    if seen.contains((eq.param, owner, eq.item)) {
      raise associated_type_error(
        self.privacy.documents,
        eq.token,
        "duplicate constraint on associated type '\{eq.item}'",
      )
    }
    seen.insert((eq.param, owner, eq.item))
    if !eq.ty.contains_projection() &&
      eq.ty.parameters_bound([..outer, ..params], Map([])) {
      ignore(self.parse_type(eq.ty))
      continue
    }
    // Resolve compound types in the symbolic environment. First reject
    // forward references even in an unused argument of a type alias.
    let before = params.search(eq.param).unwrap()
    let pending = [eq.ty]
    while pending.pop() is Some(part) {
      match part {
        Symbol(name) if params.search(name) is Some(index) =>
          if index >= before {
            raise associated_type_error(
              self.privacy.documents,
              part,
              "associated type constraint requires an earlier type parameter",
            )
          }
        List(
          [
            Symbol("type/of") as head,
            Symbol(trait_name),
            item,
            Symbol(receiver) as token,
          ],
        ) => {
          guard params.search(receiver) is Some(index) && index < before else {
            raise associated_type_error(
              self.privacy.documents,
              token,
              "associated type projection requires an earlier type parameter",
            )
          }
          if !self.traits.contains(trait_name) {
            raise trait_lookup_error(
              self.privacy.documents,
              head,
              UnknownTrait(trait_name),
            )
          }
          ignore(self.item_owner(trait_name, item))
        }
        List([Symbol("type/of") as head, ..]) =>
          raise associated_type_error(
            self.privacy.documents,
            head,
            "associated type projection requires an earlier type parameter",
          )
        Symbol(name) if outer.contains(name) =>
          raise associated_type_error(
            self.privacy.documents,
            part,
            "associated type constraint cannot refer to an enclosing trait parameter",
          )
        List([_, .. parts]) =>
          for i = parts.length() - 1; i >= 0; i = i - 1 {
            pending.push(parts[i])
          }
        _ => ()
      }
    }
    self.validate_annotation(eq.ty, params)
  }
}

///|
fn TypeEnv::symbolic_bindings(
  self : TypeEnv,
  params : Array[String],
  equalities : Array[ItemEquality],
  names? : Array[String],
) -> Map[String, ValueType] raise CompileError {
  let bindings = Map([])
  let ids = names.unwrap_or(params)
  for i, param in params {
    bindings[param] = self.symbolic_parameter(
      param,
      equalities,
      bindings,
      name=ids[i],
    )
  }
  bindings
}

///|
fn TypeEnv::symbolic_parameter(
  self : TypeEnv,
  param : String,
  equalities : Array[ItemEquality],
  bindings : Map[String, ValueType],
  name~ : String,
) -> ValueType raise CompileError {
  if equalities.is_empty() {
    return Rigid(name)
  }
  let items = []
  for eq in equalities {
    if eq.param == param {
      let declaring = self.item_owner(eq.owner, eq.token)
      items.push((declaring, eq.item, self.resolve_type(eq.ty, bindings)))
    }
  }
  if items.is_empty() {
    Rigid(name)
  } else {
    Constrained(name, items)
  }
}

///|
fn FunctionTemplate::symbolic_parameters(
  self : FunctionTemplate,
  env : TypeEnv,
) -> Array[ValueType] raise CompileError {
  if self.equalities.is_empty() {
    return self.type_params.map(name => Rigid(name))
  }
  let bindings = env.symbolic_bindings(self.type_params, self.equalities)
  self.type_params.map(name => bindings[name])
}

///|
fn ValueType::fixed_item(
  self : ValueType,
  owner : String,
  item : String,
) -> ValueType? {
  if self is Constrained(_, items) {
    for (trait_name, label, ty) in items {
      if trait_name == owner && label == item {
        return Some(ty)
      }
    }
  }
  None
}

///|
/// Only a known receiver can supply a missing parameter. Each equality
/// points to an earlier binder, so one reverse pass also resolves chains.
/// Preserve explicit and independent evidence for the final equality check.
fn TypeEnv::infer_item_parameters(
  self : TypeEnv,
  template : FunctionTemplate,
  bindings : Map[String, ValueType],
  checking? : (Scope, Form),
) -> Unit raise CompileError {
  for i = template.equalities.length() - 1; i >= 0; i = i - 1 {
    let eq = template.equalities[i]
    guard bindings.get(eq.param) is Some(receiver) &&
      !eq.ty.parameters_bound(template.type_params, bindings) else {
      continue
    }
    // Projections constrain an already known parameter, never identify it.
    if eq.ty is List([Symbol("type/of"), ..]) {
      continue
    }
    if checking is Some((scope, callee)) {
      scope.require_impl(eq.owner, receiver, callee)
    }
    let actual = self.project(eq.owner, eq.token, receiver) catch {
      // A callback hint can be speculative. Diagnose missing evidence at
      // the actual use, where the callee and caller bounds are available.
      MissingImpl(_, _) if checking is None => continue
      err => raise err
    }
    if eq.ty is Symbol(name) {
      bindings[name] = actual
      continue
    }
    // A failed hint must never leak a partial binding into later arguments.
    let trial = bindings.copy()
    self.unify_argument(eq.ty, actual, template.type_params, trial) catch {
      ExpectedArray(_)
      | ExpectedNullable(_)
      | ExpectedCallable(_)
      | TypeMismatch(_, _)
      | WrongArity(_, _) => {
        guard checking is Some((_, callee)) else { continue }
        raise self.item_mismatch(eq, callee, item_pattern(eq.ty), actual)
      }
      err => raise err
    }
    for name, ty in trial {
      bindings[name] = ty
    }
  }
}

///|
fn TypeEnv::require_equalities(
  self : TypeEnv,
  equalities : Array[ItemEquality],
  bindings : Map[String, ValueType],
  callee : Form,
) -> Unit raise CompileError {
  for eq in equalities {
    let actual = self.project(eq.owner, eq.token, bindings[eq.param])
    let expected = self.resolve_type(eq.ty, bindings)
    if actual != expected {
      raise self.item_mismatch(eq, callee, expected.name(), actual)
    }
  }
}

///|
/// Render the declared shape if inference failed before a complete
/// expected type existed. Resolving rigid placeholders here would create
/// symbolic heap entries in the caller's concrete type environment.
fn item_pattern(form : Form) -> String {
  match form {
    Symbol(name) => name
    List(parts) => "(" + parts.map(item_pattern).join(" ") + ")"
    _ => "_"
  }
}

///|
fn TypeEnv::item_mismatch(
  self : TypeEnv,
  eq : ItemEquality,
  callee : Form,
  expected : String,
  actual : ValueType,
) -> CompileError {
  let documents = self.privacy.documents
  let file = match source_token_position(documents, callee) {
    Some((file, _, _)) => file
    None => ""
  }
  let owner = self.privacy.local_trait_name(file, eq.owner)
  let want = self.privacy.local_type_name(file, expected)
  let got = self.privacy.local_type_name(file, actual.name())
  associated_type_error(
    documents,
    callee,
    "expected '\{eq.item}' of '\{owner}' to be \{want}, got \{got}",
  )
}
