///|
fn associated_type_error(
  documents : Array[SourceDocument]?,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(documents, token) {
    Some((file, line, column)) => AssociatedTypeAt(file, line, column, message)
    None => InvalidAssociatedType(message)
  }
}

///|
/// Collect names before resolving any method, including forward references.
fn associated_names(
  entries : ArrayView[Form],
  documents : Array[SourceDocument]?,
) -> Array[String] raise CompileError {
  let names = []
  for entry in entries {
    if entry is List([Symbol("type"), Symbol(name) as token]) {
      if names.contains(name) {
        raise associated_type_error(
          documents,
          token,
          "duplicate associated type '\{name}'",
        )
      }
      if name == "Self" || name == "_" || name.contains("/") {
        raise associated_type_error(
          documents,
          token,
          "invalid associated type '\{name}'",
        )
      }
      names.push(name)
    }
  }
  names
}

///|
fn impl_params(
  entries : ArrayView[Form],
  documents : Array[SourceDocument]?,
) -> (Array[String], ArrayView[Form]) raise CompileError {
  guard entries is [Keyword("params") as marker, .. rest] else {
    return ([], entries)
  }
  guard rest is [List([Symbol("list"), .. args]), .. methods] &&
    !args.is_empty() else {
    raise associated_type_error(
      documents, marker, "expected a nonempty list of receiver type parameters",
    )
  }
  let names = []
  for arg in args {
    guard arg is Symbol(name) &&
      name != "_" &&
      name != "Self" &&
      !name.contains("/") &&
      !names.contains(name) else {
      raise associated_type_error(
        documents, arg, "expected a distinct receiver type parameter",
      )
    }
    names.push(name)
  }
  (names, methods)
}

///|
priv struct AssociatedTypes {
  params : Array[String]
  definitions : Map[String, Form]
}

///|
fn TypeEnv::associated_types(
  self : TypeEnv,
  owner : String,
  head : Form,
  entries : ArrayView[Form],
  params : Array[String],
  documents : Array[SourceDocument]?,
) -> AssociatedTypes raise CompileError {
  let definitions = Map([])
  let names = self.trait_items[owner]
  for entry in entries {
    if entry is List([Symbol("type"), Symbol(name) as token, ty]) {
      if !names.contains(name) {
        raise associated_type_error(
          documents,
          token,
          "unknown associated type '\{name}'",
        )
      }
      if definitions.contains(name) {
        raise associated_type_error(
          documents,
          token,
          "duplicate definition of associated type '\{name}'",
        )
      }
      self.validate_annotation(ty, params)
      definitions[name] = ty
    }
  }
  for name in names {
    if !definitions.contains(name) {
      raise associated_type_error(
        documents,
        head,
        "missing definition of associated type '\{name}'",
      )
    }
  }
  { params, definitions, }
}

///|
fn AssociatedTypes::resolve(
  self : AssociatedTypes,
  records : TypeEnv,
  args : Array[ValueType],
) -> Map[String, ValueType] raise CompileError {
  if self.definitions.is_empty() {
    return Map([])
  }
  let bindings = Map([])
  for i, name in self.params {
    bindings[name] = args[i]
  }
  let resolved = Map([])
  for name, ty in self.definitions {
    resolved[name] = records.resolve_type(ty, bindings)
  }
  resolved
}

///|
/// A bounded receiver's item is abstract during symbolic checking. Different
/// receivers and unrelated traits must never share the same projection.
fn TypeEnv::method_bindings(
  self : TypeEnv,
  owner : String,
  receiver : ValueType,
) -> Map[String, ValueType] raise CompileError {
  let names = self.trait_items[owner]
  let bindings = if names.is_empty() {
    Map([])
  } else if receiver is Rigid(param) {
    let projections = Map([])
    for name in names {
      projections[name] = ValueType::Rigid("(\{owner} \{param} \{name})")
    }
    projections
  } else if self.impls.get((owner, receiver)) is Some(concrete) {
    concrete.items.copy()
  } else {
    let (family, args) = self.impl_application(receiver).unwrap()
    self.conditional_impls[(owner, family)].items.resolve(self, args)
  }
  bindings["Self"] = receiver
  bindings
}
