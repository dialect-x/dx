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
    if !eq.ty.parameters_bound(params, Map([])) {
      raise associated_type_error(
        self.privacy.documents,
        eq.token,
        "associated type constraint requires a concrete type",
      )
    }
    ignore(self.parse_type(eq.ty))
  }
}

///|
fn TypeEnv::symbolic_parameter(
  self : TypeEnv,
  param : String,
  equalities : Array[ItemEquality],
  name~ : String,
) -> ValueType raise CompileError {
  if equalities.is_empty() {
    return Rigid(name)
  }
  let items = []
  for eq in equalities {
    if eq.param == param {
      let declaring = self.item_owner(eq.owner, eq.token)
      items.push((declaring, eq.item, self.parse_type(eq.ty)))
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
  self.type_params.map(name => {
    env.symbolic_parameter(name, self.equalities, name~)
  })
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
    let expected = self.parse_type(eq.ty)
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
