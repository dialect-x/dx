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
  (receiver_params(args, documents), methods)
}

///|
fn receiver_params(
  args : ArrayView[Form],
  documents : Array[SourceDocument]?,
) -> Array[String] raise CompileError {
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
  names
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
  } else if receiver is (Rigid(param) | Constrained(param, _)) {
    let projections = Map([])
    for name in names {
      projections[name] = receiver
        .fixed_item(owner, name)
        .unwrap_or(Projection(owner, name, param))
    }
    projections
  } else if self.impls.get((owner, receiver)) is Some(concrete) {
    concrete.items.copy()
  } else {
    let (family, args) = self.impl_application(receiver).unwrap()
    guard self.conditional_impl(owner, family, args) is Some((rule, params)) else {
      raise MissingImpl(owner, receiver.name())
    }
    rule.items.resolve(self, params)
  }
  if self.privacy.inherited_items.get(owner) is Some(items) {
    for (name, token) in items {
      bindings[name] = self.project(owner, token, receiver)
    }
  }
  bindings["Self"] = receiver
  bindings
}

///|
priv struct ProjectionUse {
  head : Form
  signature : Form
  enclosing_trait : String?
  owner : Form
  trait_name : Form
  item : Form
  receiver : Form
}

///|
fn TypeEnv::item_owner(
  self : TypeEnv,
  owner : String,
  token : Form,
) -> String raise CompileError {
  guard token is Symbol(name) else { raise InvalidTrait }
  let declaring = self.method_owner(owner, name, associated=true) catch {
    UnknownMethod(_, _) =>
      raise associated_type_error(
        self.privacy.documents,
        token,
        "unknown associated type '\{name}'",
      )
    AmbiguousMethod(_, _) =>
      raise associated_type_error(
        self.privacy.documents,
        token,
        "ambiguous associated type '\{name}'",
      )
    err => raise err
  }
  if self.privacy.annotation_query is Some(query) {
    query.observe_contract(declaring, token, associated=true)
  }
  declaring
}

///|
/// Check obligations on the declaration, even if the function is never called.
fn TypeEnv::check_projections(
  self : TypeEnv,
  registry : FunctionRegistry,
  symbolic~ : Bool,
) -> Unit raise CompileError {
  for site in self.privacy.projections {
    let (_, params, bounds, equalities) = generic_header(site.signature)
    if !symbolic && (!params.is_empty() || site.enclosing_trait is Some(_)) {
      continue
    }
    guard site.trait_name is Symbol(owner) else { raise InvalidTrait }
    if !self.traits.contains(owner) {
      raise unknown_trait_at_token(self.privacy.documents, site.owner, owner)
    }
    ignore(self.item_owner(owner, site.item))
    // An earlier method bound can already depend on the receiver's items.
    let bindings = match site.enclosing_trait {
      Some(enclosing) => {
        bounds["Self"] = [enclosing]
        self.method_bindings(enclosing, Rigid("Self"))
      }
      None => Map([])
    }
    ignore(self.symbolic_bindings(params, equalities, bindings~))
    let receiver = self.resolve_type(site.receiver, bindings)
    if self.missing_impl(owner, receiver, Some(bounds)) is Some(path) {
      let (required, actual) = path[0]
      if source_token_position(self.privacy.documents, site.item)
        is Some((file, line, column)) &&
        site.item is Symbol(item) {
        let (bound, target, required_by) = self.privacy.local_requirements(
          file, path,
        )
        raise MissingImplAt(
          file,
          line,
          column,
          item,
          bound,
          target,
          required_by~,
        )
      }
      raise MissingImpl(required, actual)
    }
    if registry.probe is Some(probe) &&
      (
        physical_equal(probe.token, site.head) ||
        physical_equal(probe.token, site.item)
      ) {
      registry.observe_type(
        probe.token,
        self.project(owner, site.item, receiver),
      )
    }
  }
}

///|
fn TypeEnv::project(
  self : TypeEnv,
  owner : String,
  token : Form,
  receiver : ValueType,
) -> ValueType raise CompileError {
  guard token is Symbol(name) else { raise InvalidTrait }
  let declaring = self.item_owner(owner, token)
  if receiver is (Rigid(param) | Constrained(param, _)) {
    return receiver
      .fixed_item(declaring, name)
      .unwrap_or(Projection(declaring, name, param))
  }
  if self.impls.get((declaring, receiver)) is Some(concrete) {
    return concrete.items[name]
  }
  if self.impl_application(receiver) is Some((family, args)) &&
    self.conditional_impl(declaring, family, args) is Some((rule, params)) {
    return rule.items.resolve(self, params)[name]
  }
  raise MissingImpl(declaring, receiver.name())
}

///|
fn Form::contains_projection(self : Form) -> Bool {
  match self {
    List([Symbol("type/of"), ..]) => true
    List([_, .. args]) => args.any(arg => arg.contains_projection())
    _ => false
  }
}

///|
/// A projection can precede its receiver even within the same argument.
/// Once all parameters are known, check the entire shape against the
/// original operand without evaluating it again.
fn Scope::check_projected_inputs(
  self : Scope,
  call : PendingCall,
  operands : Array[CheckedExpr],
) -> Unit raise CompileError {
  for i, value in operands {
    let pattern = call.argument_pattern(i)
    if value.ty is Never(_) || !pattern.contains_projection() {
      continue
    }
    let expected = self.records.resolve_type(pattern, call.contextual)
    if expected != value.ty {
      raise self.registry.argument_mismatch(
        call.native_apply.map(site => site.head).unwrap_or(call.callee),
        i,
        expected,
        value.ty,
        TypeMismatch(expected.name(), value.ty.name()),
        explicit=call.explicit is Some(_),
        leading=if call.native_apply is Some(_) { 1 } else { 0 },
        position=match call.positions {
          Some(indices) => indices[i]
          None => None
        },
      )
    }
  }
}
