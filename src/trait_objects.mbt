///|
/// An object stores its bound methods in an opaque record.
/// The concrete receiver is evaluated at the pack call and captured by each specialized closure.
fn expand_trait_objects(
  forms : Array[Form],
  documents : Array[SourceDocument]?,
  inherited : Array[(Int32, Form?)],
) -> Array[Form] raise CompileError {
  guard forms.any(f => f is List([Symbol(tag), ..]) && is_object_head(tag)) else {
    return forms
  }
  let expanded = []
  for form in forms {
    guard form is List([Symbol(tag) as head, .. parts]) && is_object_head(tag) else {
      expanded.push(form)
      continue
    }
    let flags : Set[String] = Set([])
    for part in tag["trait/".length():].split("&") {
      let flag = part.to_owned()
      guard flag == "object" || flag == "view" || flag == "private" else {
        raise trait_object_error(
          documents,
          head,
          "unknown trait modifier '" + flag + "'",
        )
      }
      guard !flags.contains(flag) else {
        raise trait_object_error(
          documents,
          head,
          "repeated trait modifier '" + flag + "'",
        )
      }
      flags.insert(flag)
    }
    let (trait_head, record_head, function_head) : (Form, Form, Form) = if flags.contains(
        "private",
      ) {
      (Symbol("trait/private"), Symbol("struct/private"), Symbol("fn/private"))
    } else {
      (Symbol("trait"), Symbol("struct/opaque"), Symbol("fn"))
    }
    let is_view = flags.contains("view")
    guard !(is_view && flags.contains("object")) else {
      raise trait_object_error(
        documents, head, "trait/view and trait/object cannot be combined",
      )
    }
    let (constraint, object_type, pack, parents, methods) = if is_view {
      guard parts
        is [
          Symbol(_)
          | List([Symbol(_), _, ..]) as ty,
          Keyword("of"),
          Symbol(_)
          | List([Symbol(_), _, ..]) as bound,
          Keyword("pack"),
          Symbol(_) as pack,
        ] else {
        raise trait_object_error(
          documents, head, "expected a packed type, :of trait and :pack function",
        )
      }
      (bound, ty, pack, [], [])
    } else {
      guard parts
        is [
          Symbol(_) as bound,
          Keyword("type"),
          Symbol(_) as ty,
          Keyword("pack"),
          Symbol(_) as pack,
          .. members,
        ] &&
        !members.is_empty() else {
        raise trait_object_error(
          documents, head, "expected :type and :pack names and at least one method",
        )
      }
      let (parents, methods) = trait_header(members)
      expanded.push(List([trait_head, bound, ..members]))
      (bound, ty, pack, parents, methods.to_owned())
    }
    let trait_name = match constraint {
      List([name, .. entries]) => {
        for entry in entries {
          guard entry is List([Symbol(_), _]) else {
            raise trait_object_error(
              documents, head, "expected (Item Type) in the view bound",
            )
          }
        }
        name
      }
      _ => constraint
    }
    let (type_head, params) = object_header(object_type)
    if !params.is_empty() {
      ignore(receiver_params(params[:], documents))
    }
    guard type_head != trait_name else {
      raise trait_object_error(
        documents, type_head, "the trait and packed type need distinct names",
      )
    }
    let value = Symbol("value")
    let list = Symbol("list")
    let fields = [list]
    let construction = [Symbol("new"), object_type]
    let implementation = [Symbol("impl"), trait_name, type_head]
    let labels : Set[String] = Set([])
    for declaration in methods {
      let bound = bound_object_method(
        documents, head, declaration, trait_name, object_type, function_head,
      )
      guard !labels.contains(bound.name) else {
        raise DuplicateName(bound.name)
      }
      labels.insert(bound.name)
      fields.push(bound.field)
      construction.push(bound.callback)
      implementation.push(bound.entry)
      expanded.push(bound.forward)
    }
    if is_view || !parents.is_empty() {
      inherited.push(
        (expanded.length(), if is_view { Some(trait_name) } else { None }),
      )
    }
    // Brackets cannot occur in source identifiers, including types inherited from a different module after the pack signature has been qualified.
    let receiver = Symbol("[Receiver]")
    expanded.push(List([record_head, object_type, List(fields)]))
    expanded.push(
      List([
        function_head,
        List([pack, ..params, List([receiver, constraint])]),
        List([list, List([value, receiver])]),
        object_type,
        List(construction),
      ]),
    )
    expanded.push(List(implementation))
  }
  expanded
}

///|
/// A generic view uses the applied type for values and the bare constructor for implementations.
/// Both are derived from the same record header.
fn object_header(ty : Form) -> (Form, Array[Form]) raise CompileError {
  match ty {
    Symbol(_) => (ty, [])
    List([Symbol(_) as name, .. params]) => (name, params.to_owned())
    _ => raise InvalidTrait
  }
}

///|
priv struct BoundObjectMethod {
  name : String
  field : Form
  callback : Form
  forward : Form
  entry : Form
}

///|
fn bound_object_method(
  documents : Array[SourceDocument]?,
  head : Form,
  declaration : Form,
  trait_name : Form,
  object_type : Form,
  function_head : Form,
  hidden? : Form,
  type_params~ : Array[Form] = [],
  substitute? : (String) -> Form?,
) -> BoundObjectMethod raise CompileError {
  if declaration is List([Symbol("type") as token, Symbol(_)]) {
    raise trait_object_error(
      documents, token, "associated types cannot be packed into a trait object",
    )
  }
  if declaration is List([List([Symbol(_) as token, _, ..]), ..]) {
    raise trait_object_error(
      documents, token, "generic methods cannot be packed into a trait object",
    )
  }
  if declaration is List([_, _, _, Keyword("static") as token, ..]) {
    raise trait_object_error(
      documents, token, "static methods cannot be packed into a trait object",
    )
  }
  guard declaration
    is List(
      [
        Symbol(name) as label,
        List([Symbol("list"), Symbol("Self"), .. inputs]),
        result,
        ..,
      ],
    ) else {
    let token = if declaration is List([first, ..]) { first } else { head }
    raise trait_object_error(
      documents, token, "expected a method whose first parameter is Self",
    )
  }
  let pending = [result, ..inputs]
  while pending.pop() is Some(ty) {
    match ty {
      Symbol("Self") =>
        raise trait_object_error(
          documents, ty, "Self is only allowed as the first object method parameter",
        )
      List(children) => pending.append(children)
      _ => ()
    }
  }
  // Only replace type variables.
  // Constructor names and the concrete types supplied by the view belong to their own declaration scopes.
  fn specialize(ty : Form) -> Form {
    guard substitute is Some(lookup) else { return ty }
    match ty {
      Symbol(name) => lookup(name).unwrap_or(ty)
      List([Symbol("type/of") as head, owner, item, receiver]) =>
        List([head, owner, item, specialize(receiver)])
      List([head, .. args]) => List([head, ..args.map(specialize)])
      _ => ty
    }
  }
  let result = specialize(result)
  let inputs = inputs.map(specialize)
  let list = Symbol("list")
  let value = Symbol("value")
  let args = []
  let params = []
  for i, ty in inputs {
    let arg = Symbol("arg" + i.to_string())
    args.push(arg)
    params.push(List([arg, ty]))
  }
  let callback_type = List([Symbol("->"), ..inputs, result])
  // A generated call and implementation must not claim the declaration token's query position.
  let invoke = List([Symbol("method"), trait_name, Symbol(name), value, ..args])
  let callback = List([Symbol("lambda"), List([list, ..params]), result, invoke])
  let target = hidden.unwrap_or(label)
  let forward = List([
    function_head,
    if type_params.is_empty() {
      target
    } else {
      List([target, ..type_params])
    },
    List([list, List([value, object_type]), ..params]),
    result,
    List([Symbol("apply"), List([Symbol("get"), value, target]), ..args]),
  ])
  {
    name,
    field: List([target, callback_type]),
    callback,
    forward,
    entry: List([Symbol(name), target]),
  }
}

///|
fn is_object_head(tag : String) -> Bool {
  tag == "trait/view" ||
  tag.has_prefix("trait/view&") ||
  tag == "trait/object" ||
  tag.has_prefix("trait/object&") ||
  tag.has_prefix("trait/private&")
}

///|
fn trait_object_error(
  documents : Array[SourceDocument]?,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(documents, token) {
    Some((file, line, column)) =>
      InvalidTraitObjectAt(file, line, column, message)
    None => InvalidTraitObject(message)
  }
}

///|
priv struct InheritedObject {
  owner : String
  object_type : Form
  trait_name : String
  fields : Array[Form]
  construction : Array[Form]
  root_impl : (Form, Array[Form])?
  fixed : Map[String, ItemEquality]
}

///|
/// Bind inherited signatures after names have been resolved in the module that declared each method.
/// Each declaring trait has its own dispatch slots.
fn PrivateFunctions::bind_inherited_methods(
  self : PrivateFunctions,
  forms : Array[Form],
) -> Unit raise CompileError {
  guard !self.inherited_objects.is_empty() else { return }
  let traits = Map([])
  for form in forms {
    if form is List([Symbol("trait"), Symbol(name), .. members]) {
      let (parents, methods) = trait_header(members)
      traits[name] = (parents, methods)
    }
  }
  for obj in self.inherited_objects {
    guard traits.get(obj.trait_name) is Some((parents, _)) else {
      if obj.root_impl is Some((bound, _)) {
        raise unknown_trait_at_token(self.documents, bound, obj.trait_name)
      }
      raise UnknownTrait(obj.trait_name)
    }
    let (pending, seen) = if obj.root_impl is Some(_) {
      ([obj.trait_name], Set([]))
    } else {
      (parents.copy(), Set::from_array([obj.trait_name]))
    }
    let (type_head, params) = object_header(obj.object_type)
    guard type_head is Symbol(type_name) else { raise InvalidTrait }
    let defined = Set([])
    while pending.pop() is Some(parent) {
      if seen.contains(parent) {
        continue
      }
      seen.insert(parent)
      guard traits.get(parent) is Some((ancestors, methods)) else {
        raise UnknownTrait(parent)
      }
      pending.append(ancestors)
      let declaring = Symbol(parent)
      let implementation = if parent == obj.trait_name &&
        obj.root_impl is Some((_, entries)) {
        entries
      } else {
        let entries = [Symbol("impl"), declaring, type_head]
        forms.push(List(entries))
        entries
      }
      if !params.is_empty() {
        implementation.push(Keyword("params"))
        implementation.push(List([Symbol("list"), ..params]))
      }
      // An ancestor can use a nominal type whose name matches an item introduced only by a child.
      // Substitute in the declaring scope.
      let fixed = Map([])
      if !obj.fixed.is_empty() {
        for name in associated_names(methods, self.documents) {
          guard obj.fixed.get(name) is Some(eq) else {
            let (bound, _) = obj.root_impl.unwrap()
            raise associated_type_error(
              self.documents,
              bound,
              "missing definition of associated type '\{name}'",
            )
          }
          // One equality cannot identify two distinct declarations.
          // A diamond is fine because each declaring trait is visited once.
          if defined.contains(name) {
            raise associated_type_error(
              self.documents,
              eq.token,
              "multiple traits declare the packed associated type '\{name}'",
            )
          }
          defined.insert(name)
          fixed[name] = eq.ty
          implementation.push(List([Symbol("type"), eq.token, eq.ty]))
        }
        for (name, _) in self.inherited_items.get(parent).unwrap_or([]) {
          if obj.fixed.get(name) is Some(eq) {
            fixed[name] = eq.ty
          }
        }
      }
      fn substitute(name : String) -> Form? {
        if fixed.get(name) is Some(ty) {
          return Some(ty)
        }
        // A closed type in a method must not become a view parameter merely because both have the same spelling.
        // Resolve the alias outside the parameter scope, once per shadowed type.
        guard params.contains(Symbol(name)) else { return None }
        let key = "[view-type]" + name
        if !self.alias_sources.contains(key) {
          self.alias_sources[key] = (name, Symbol(name))
          forms.push(List([Symbol("type/alias"), Symbol(key), Symbol(name)]))
        }
        Some(Symbol(key))
      }
      for method_decl in methods {
        if !obj.fixed.is_empty() &&
          method_decl is List([Symbol("type"), Symbol(_)]) {
          continue
        }
        let target_name = "[" +
          obj.owner +
          "]:object/" +
          type_name +
          ":" +
          obj.fields.length().to_string()
        let target = Symbol(target_name)
        let bound = bound_object_method(
          self.documents,
          declaring,
          method_decl,
          declaring,
          obj.object_type,
          Symbol("fn/private"),
          hidden=target,
          type_params=params,
          substitute~,
        )
        self.original[target_name] = parent
        self.function_owners[target_name] = obj.owner
        obj.fields.push(bound.field)
        obj.construction.push(bound.callback)
        forms.push(bound.forward)
        implementation.push(bound.entry)
      }
    }
  }
}
