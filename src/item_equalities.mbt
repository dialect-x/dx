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
    if eq.ty
      is List(
        [
          Symbol("type/of") as head,
          Symbol(trait_name),
          item,
          Symbol(receiver) as token,
        ],
      ) {
      guard params.search(receiver) is Some(index) &&
        index < params.search(eq.param).unwrap() else {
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
      continue
    }
    if eq.ty.contains_projection() ||
      !eq.ty.parameters_bound([..outer, ..params], Map([])) {
      raise associated_type_error(
        self.privacy.documents,
        eq.token,
        "associated type constraint requires a concrete type or a projection on an earlier parameter",
      )
    }
    ignore(self.parse_type(eq.ty))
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
      let documents = self.privacy.documents
      let file = match source_token_position(documents, callee) {
        Some((file, _, _)) => file
        None => ""
      }
      let owner = self.privacy.local_trait_name(file, eq.owner)
      let want = self.privacy.local_type_name(file, expected.name())
      let got = self.privacy.local_type_name(file, actual.name())
      raise associated_type_error(
        documents,
        callee,
        "expected '\{eq.item}' of '\{owner}' to be \{want}, got \{got}",
      )
    }
  }
}
