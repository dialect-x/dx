///|
fn TypeEnv::impl_application(
  self : TypeEnv,
  ty : ValueType,
) -> (String, Array[ValueType])? {
  match ty {
    ArrayType(i, _) => Some(("array/T", [self.array_elements[i]]))
    _ => self.application(ty)
  }
}

///|
fn TypeEnv::family_params(self : TypeEnv, family : String) -> Array[String] {
  if family == "array/T" {
    ["Item"]
  } else {
    self.templates[family].params
  }
}

///|
priv struct MethodSig {
  items : Array[String]
  equalities : Array[ItemEquality]
  params : Array[String]
  bounds : Map[String, Array[String]]
  is_static : Bool
  fallback : MethodBinding?
  args : Array[Form]
  result : Form
}

///|
priv struct ConcreteImpl {
  methods : Map[String, String]
  items : Map[String, ValueType]
}

///|
priv struct ReceiverPattern {
  slots : Array[ValueType]
  // Repeated parameters point at their first slot. Other slots point at themselves.
  first : Array[Int32]
}

///|
priv struct ConditionalImpl {
  pattern : ReceiverPattern
  items : AssociatedTypes
  methods : Map[String, String]
  bounds : Array[Set[String]]
}

///|
fn Form::mentions_receiver_param(self : Form, names : Array[String]) -> Bool {
  match self {
    Symbol(name) => names.contains(name)
    List(parts) => parts.any(part => part.mentions_receiver_param(names))
    _ => false
  }
}

///|
/// A receiver slot is either a closed type or one direct parameter.
/// First occurrences bind parameters in declaration order. Later occurrences
/// constrain the receiver without adding method or associated type arguments.
fn TypeEnv::impl_pattern(
  self : TypeEnv,
  head : Form,
  annotation : Form,
  names : Array[String],
) -> (String, Array[ValueType], Array[ValueType])? raise CompileError {
  let (family, written) = match annotation {
    Symbol(name) if name == "array/T" || self.templates.contains(name) =>
      (name, None)
    List([Symbol(name), .. args]) if !names.is_empty() &&
      (name == "array/T" || self.templates.contains(name)) => (name, Some(args))
    _ => return None
  }
  let formal = self.family_params(family)
  let params = (if names.is_empty() { formal } else { names }).map(p => {
    ValueType::Rigid(p)
  })
  let count = match written {
    None => params.length()
    Some(args) => args.length()
  }
  if count != formal.length() {
    raise associated_type_error(
      self.privacy.documents,
      head,
      "expected \{formal.length()} receiver type parameter" +
      (if formal.length() == 1 { "" } else { "s" }) +
      ", got \{count}",
    )
  }
  guard written is Some(args) else { return Some((family, params, params)) }
  let slots = []
  let mut next = 0
  for arg in args {
    if arg is Symbol(name) && names.search(name) is Some(index) {
      guard index <= next else {
        raise associated_type_error(
          self.privacy.documents,
          arg,
          "receiver parameters must first appear in :params order",
        )
      }
      slots.push(params[index])
      if index == next {
        next += 1
      }
    } else {
      if arg.mentions_receiver_param(names) {
        raise associated_type_error(
          self.privacy.documents,
          arg,
          "receiver parameters must be direct type arguments",
        )
      }
      slots.push(self.parse_type(arg))
    }
  }
  if next != names.length() {
    raise associated_type_error(
      self.privacy.documents,
      head,
      "expected receiver parameter '\{names[next]}' as a direct type argument",
    )
  }
  Some((family, slots, params))
}

///|
/// Whole families reuse the argument array without any per-slot checks.
fn ReceiverPattern::new(
  slots : Array[ValueType],
  count : Int32,
) -> ReceiverPattern {
  if count == slots.length() {
    return { slots, first: [], }
  }
  let seen = Map([])
  let first = slots.mapi((i, slot) => {
    if slot is Rigid(name) {
      seen.get_or_init(name, () => i)
    } else {
      i
    }
  })
  { slots, first, }
}

///|
fn ReceiverPattern::arguments(
  self : ReceiverPattern,
  args : Array[ValueType],
) -> Array[ValueType]? {
  if self.first.is_empty() {
    return Some(args)
  }
  let params = []
  for i, slot in self.slots {
    if self.first[i] != i {
      if args[i] != args[self.first[i]] {
        return None
      }
    } else if slot is Rigid(_) {
      params.push(args[i])
    } else if slot != args[i] {
      return None
    }
  }
  Some(params)
}

///|
/// Two patterns overlap if their combined equalities never force distinct
/// closed types into the same slot. Join positions, not names: binders are
/// independent across implementations, even when both use the same spelling.
fn ReceiverPattern::overlaps(
  self : ReceiverPattern,
  other : ReceiverPattern,
) -> Bool {
  if self.first.is_empty() || other.first.is_empty() {
    return true
  }
  let parent = self.first.copy()
  fn root(index : Int32) -> Int32 {
    let mut i = index
    while parent[i] != i {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    i
  }
  for i, first in other.first {
    if first != i {
      parent[root(i)] = root(first)
    }
  }
  let fixed = Array::make(parent.length(), None)
  for rule in [self, other] {
    for i, slot in rule.slots {
      if slot is Rigid(_) {
        continue
      }
      let group = root(i)
      if fixed[group] is Some(ty) && ty != slot {
        return false
      }
      fixed[group] = Some(slot)
    }
  }
  true
}

///|
fn TypeEnv::conditional_impl(
  self : TypeEnv,
  owner : String,
  family : String,
  args : Array[ValueType],
) -> (ConditionalImpl, Array[ValueType])? {
  guard self.conditional_impls.get((owner, family)) is Some(rules) else {
    return None
  }
  for rule in rules {
    if rule.pattern.arguments(args) is Some(params) {
      return Some((rule, params))
    }
  }
  None
}

///|
fn trait_header(
  parts : ArrayView[Form],
) -> (Array[String], ArrayView[Form]) raise CompileError {
  guard parts is [Keyword("extends"), .. rest] else { return ([], parts) }
  let parents = []
  for part in rest {
    guard part is Symbol(parent) else { break }
    parents.push(parent)
  }
  guard !parents.is_empty() else { raise InvalidTrait }
  (parents, rest[parents.length():])
}

///|
priv enum TraitVisit {
  EnterTrait(String)
  LeaveTrait(String)
}

///|
fn TypeEnv::validate_parents(self : TypeEnv) -> Unit raise CompileError {
  let checked : Set[String] = Set([])
  let active : Set[String] = Set([])
  let pending : Array[TraitVisit] = []
  for child in self.trait_parents.keys() {
    pending.push(EnterTrait(child))
    while pending.pop() is Some(step) {
      match step {
        EnterTrait(id) if !checked.contains(id) => {
          if !self.traits.contains(id) {
            raise UnknownTrait(id)
          }
          if active.contains(id) {
            raise CyclicTrait(id)
          }
          active.insert(id)
          pending.push(LeaveTrait(id))
          if self.trait_parents.get(id) is Some(parents) {
            for parent in parents {
              pending.push(EnterTrait(parent))
            }
          }
        }
        LeaveTrait(id) => {
          active.remove(id)
          checked.insert(id)
        }
        _ => ()
      }
    }
  }
}

///|
fn TypeEnv::collect_traits(
  self : TypeEnv,
  forms : Array[Form],
  registry : FunctionRegistry,
  symbolic~ : Bool = false,
) -> Unit raise CompileError {
  for form in forms {
    if form is List([Symbol("trait"), .. parts]) {
      guard parts is [Symbol(owner), .. declarations] &&
        !declarations.is_empty() else {
        raise InvalidTrait
      }
      if self.traits.contains(owner) {
        raise DuplicateName(owner)
      }
      let (parents, declarations) = trait_header(declarations)
      if !parents.is_empty() {
        if Set::from_array(parents).length() != parents.length() {
          raise InvalidTrait
        }
        self.trait_parents[owner] = parents
      }
      let methods : Map[String, MethodSig] = Map([])
      let items = associated_names(declarations, registry.documents)
      self.trait_items[owner] = items
      let items = items.copy()
      for (name, _) in registry.privacy.inherited_items.get(owner).unwrap_or([]) {
        items.push(name)
      }
      for declaration in declarations {
        if declaration is List([Symbol("type"), Symbol(_)]) {
          continue
        }
        guard declaration
          is List([head, List([Symbol("list"), .. args]), result, .. options]) else {
          raise InvalidTrait
        }
        let (label, params, bounds, equalities) = generic_header(head) catch {
          InvalidFunction => raise InvalidTrait
          e => raise e
        }
        if params.contains("Self") {
          raise DuplicateName("Self")
        }
        for param in params {
          if items.contains(param) {
            raise DuplicateName(param)
          }
        }
        let scope = ["Self", ..items, ..params]
        if methods.contains(label) {
          raise DuplicateName(label)
        }
        let is_static = options is [Keyword("static"), ..]
        if !is_static && !(args is [Symbol("Self"), ..]) {
          raise InvalidTrait
        }
        let options = if is_static { options[1:] } else { options }
        for annotation in args {
          self.validate_annotation(annotation, scope)
        }
        self.validate_annotation(result, scope)
        let fallback = match options {
          [] => None
          [Keyword("default") as token, Symbol(target)] =>
            Some(MethodBinding::{ owner, label, token, target, })
          _ => raise InvalidTrait
        }
        methods[label] = {
          items,
          params,
          bounds,
          equalities,
          is_static,
          args: args.to_owned(),
          result,
          fallback,
        }
      }
      self.traits[owner] = methods
    }
  }
  self.validate_parents()
  for owner, inherited in registry.privacy.inherited_items {
    for (_, token) in inherited {
      ignore(self.item_owner(owner, token))
    }
  }
  for _, template in registry.templates {
    self.validate_equalities(template.equalities, template.type_params)
    for _, bounds in template.bounds {
      for bound in bounds {
        if !self.traits.contains(bound) {
          raise UnknownTrait(bound)
        }
      }
    }
  }
  // A target signature may project an item from a later implementation.
  let checks : Array[() -> Unit raise CompileError] = []
  for owner, methods in self.traits {
    for _, sig in methods {
      self.validate_equalities(
        sig.equalities,
        sig.params,
        outer=["Self", ..sig.items],
      )
      for _, bounds in sig.bounds {
        for bound in bounds {
          if !self.traits.contains(bound) {
            raise UnknownTrait(bound)
          }
        }
      }
      guard sig.fallback is Some(binding) else { continue }
      let template = self.resolve_method(binding, registry, sig, 1)
      let param = template.type_params[0]
      if template.bounds.get(param) is Some(required) {
        for bound in required {
          if !self.implies_trait(owner, bound) {
            raise binding.mismatch(registry.privacy, UnsatisfiedBound(bound))
          }
        }
      }
      if symbolic && template.result.first_type_hole() is None {
        let receiver = ValueType::Rigid(param)
        checks.push(() => {
          self.check_method_signature(
            sig,
            template,
            registry.privacy,
            binding,
            [receiver],
            self.method_bindings(owner, receiver),
          )
        })
      }
    }
  }
  // Parent implementations may follow the child, and derived bounds need
  // the complete set of implementations before checking the parent rules.
  let concrete_parents = []
  let family_parents = []
  for form in forms {
    if form is List([Symbol("impl") as head, .. parts]) {
      guard parts is [Symbol(owner), annotation, .. entries] else {
        raise InvalidImpl
      }
      guard self.traits.get(owner) is Some(methods) else {
        raise trait_lookup_error(registry.documents, head, UnknownTrait(owner))
      }
      let (names, entries) = impl_params(entries, registry.documents)
      let (family, slots, params) = match
        self.impl_pattern(head, annotation, names) {
        Some((name, slots, params)) => (Some(name), slots, params)
        None if names.is_empty() => (None, [], [])
        None =>
          raise associated_type_error(
            registry.documents,
            head,
            "expected 0 receiver type parameters, got \{names.length()}",
          )
      }
      let items = self.associated_types(
        owner,
        head,
        entries,
        names,
        registry.documents,
      )
      let receiver = match family {
        Some("array/T") if symbolic => Some(self.array_type(params[0]))
        Some(name) if symbolic =>
          Some(self.instantiate_nominal(name, self.templates[name], slots))
        Some(_) => None
        None => Some(self.parse_type(annotation))
      }
      let resolved = if receiver is Some(_) {
        items.resolve(self, params)
      } else {
        Map([])
      }
      let table : Map[String, String] = Map([])
      let bounds : Array[Set[String]] = params.map(_ => Set([]))
      for entry in entries {
        if entry is List([Symbol("type"), Symbol(_), _]) {
          continue
        }
        guard entry is List([Symbol(label) as token, Symbol(target)]) else {
          raise InvalidImpl
        }
        guard methods.get(label) is Some(sig) else {
          raise UnknownMethod(owner, label)
        }
        if table.contains(label) {
          raise DuplicateName(label)
        }
        let binding = MethodBinding::{ owner, label, token, target, }
        let template = self.resolve_method(
          binding,
          registry,
          sig,
          params.length(),
        )
        for i, param in template.type_params[:params.length()] {
          if template.bounds.get(param) is Some(required) {
            for bound in required {
              if registry.privacy.private_traits.get(bound) is Some(label) &&
                !registry.privacy.private_traits.contains(owner) &&
                family is Some(name) &&
                !registry.privacy.private_type_keys.contains(name) {
                raise PrivateTraitInInterface(label)
              }
              bounds[i].insert(bound)
            }
          }
        }
        // The preliminary result pass needs the trait contract. Validate
        // the implementation once its signature has been inferred.
        if receiver is Some(ty) &&
          (symbolic || sig.params.is_empty()) &&
          template.result.first_type_hole() is None {
          checks.push(() => {
            self.check_method_signature(
              sig,
              template,
              registry.privacy,
              binding,
              params,
              self.method_bindings(owner, ty),
            )
          })
        }
        table[label] = target
      }
      for label, sig in methods {
        if sig.fallback is None && !table.contains(label) {
          raise MissingMethod(owner, label)
        }
      }
      if family is Some(name) {
        let key = (owner, name)
        let rules = self.conditional_impls.get_or_init(key, () => [])
        let pattern = ReceiverPattern::new(slots, params.length())
        let child = ConditionalImpl::{ pattern, methods: table, bounds, items, }
        if rules.any(rule => rule.pattern.overlaps(pattern)) {
          raise DuplicateImpl(owner, name)
        }
        rules.push(child)
        if self.trait_parents.get(owner) is Some(parents) {
          family_parents.push((head, name, child, params, parents))
        }
      } else if receiver is Some(ty) {
        let key = (owner, ty)
        if self.impls.contains(key) {
          raise DuplicateImpl(owner, ty.name())
        }
        self.impls[key] = { methods: table, items: resolved, }
        if self.trait_parents.get(owner) is Some(parents) {
          concrete_parents.push((head, ty, parents))
        }
      }
    }
  }
  if symbolic {
    self.infer_derived_bounds(registry)
  }
  self.check_projections(registry, symbolic~)
  for key, _ in self.impls {
    let (owner, ty) = key
    if self.impl_application(ty) is Some((name, args)) &&
      self.conditional_impl(owner, name, args) is Some(_) {
      raise DuplicateImpl(owner, ty.name())
    }
  }
  for (head, ty, parents) in concrete_parents {
    for parent in parents {
      if self.missing_impl(parent, ty, None) is Some(path) {
        raise registry.privacy.parent_impl_error(head, path)
      }
    }
  }
  for (head, family, child, params, parents) in family_parents {
    let context = Map([])
    for i, param in params {
      context[param.name()] = child.bounds[i].to_array()
    }
    for parent in parents {
      guard self.conditional_impl(parent, family, child.pattern.slots)
        is Some((rule, args)) else {
        raise registry.privacy.parent_impl_error(head, [(parent, family)])
      }
      for i, bounds in rule.bounds {
        for required in bounds {
          if self.missing_impl(required, args[i], Some(context)) is Some(path) {
            path.push((parent, family))
            raise registry.privacy.parent_impl_error(head, path)
          }
        }
      }
    }
  }
  for check in checks {
    check()
  }
}

///|
fn PrivateFunctions::parent_impl_error(
  self : PrivateFunctions,
  head : Form,
  path : Array[(String, String)],
) -> CompileError {
  guard source_anchor(self.documents, head) is Some((doc, offset)) else {
    let (required, actual) = path[0]
    return MissingImpl(required, actual)
  }
  let token = next_token(doc.source, next_token(doc.source, offset).end)
  let written = doc.source[token.start:token.end].to_owned()
  let (line, column) = source_position(doc.source, token.start)
  let (bound, target, required_by) = self.local_requirements(doc.name, path)
  MissingImplAt(doc.name, line, column, written, bound, target, required_by~)
}

///|
priv struct MethodBinding {
  owner : String
  label : String
  token : Form
  target : String
}

///|
// The method and receiver have independent binders, even with the same spelling.
fn MethodSig::method_types(
  self : MethodSig,
  env : TypeEnv,
  outer : Array[String],
  bindings : Map[String, ValueType],
) -> Array[ValueType] raise CompileError {
  let used = Set::from_array(outer)
  let names = self.params.map(name => {
    let mut id = name
    while used.contains(id) || (id != name && self.params.contains(id)) {
      id = id + "'"
    }
    used.insert(id)
    id
  })
  // Receiver items and Self are already bound. Extend that scope in order.
  ignore(env.symbolic_bindings(self.params, self.equalities, names~, bindings~))
  self.params.map(name => bindings[name])
}

///|
fn TypeEnv::resolve_method(
  self : TypeEnv,
  binding : MethodBinding,
  registry : FunctionRegistry,
  sig : MethodSig,
  prefix : Int32,
) -> FunctionTemplate raise CompileError {
  guard registry.templates.get(binding.target) is Some(target) else {
    raise binding.mismatch(registry.privacy, UnknownTarget)
  }
  let count = prefix + sig.params.length()
  if target.type_params.length() != count {
    raise binding.mismatch(
      registry.privacy,
      TypeParameterCount(count, target.type_params.length()),
    )
  }
  // A target can use fewer constraints but cannot strengthen the contract.
  for i, name in sig.params {
    if target.bounds.get(target.type_params[prefix + i]) is Some(required) {
      let offered = sig.bounds.get(name).unwrap_or([])
      for bound in required {
        if !offered.iter().any(b => self.implies_trait(b, bound)) {
          raise binding.mismatch(
            registry.privacy,
            StrongerMethodBound(name, bound),
          )
        }
      }
    }
  }
  target
}

///|
fn MethodBinding::mismatch(
  self : MethodBinding,
  privacy : PrivateFunctions,
  reason : MethodMismatch,
) -> CompileError {
  let { owner, label, token, target, } = self
  guard source_anchor(privacy.documents, token) is Some((doc, offset)) else {
    let name = privacy.original.get(target).unwrap_or(target)
    return match reason {
      ParameterCount(n, _) => WrongArity(name, n)
      ParameterType(_, want, got) | ReturnType(want, got) =>
        TypeMismatch(want, got)
      _ =>
        if token is Keyword("default") {
          InvalidMethodDefault(owner, label, name)
        } else {
          InvalidImpl
        }
    }
  }
  // Both the method label in an impl and :default survive name resolution.
  // The next token is the function name as written in the declaring module.
  let written = next_token(doc.source, next_token(doc.source, offset).end)
  let (line, column) = source_position(doc.source, written.start)
  fn display_name(name : String) -> String {
    privacy.local_type_name(doc.name, name)
  }
  let detail = match reason {
    UnknownTarget | TypeParameterCount(_, _) | ParameterCount(_, _) => reason
    StrongerMethodBound(param, bound) =>
      StrongerMethodBound(param, privacy.local_trait_name(doc.name, bound))
    UnsatisfiedBound(bound) =>
      UnsatisfiedBound(privacy.local_trait_name(doc.name, bound))
    ParameterType(i, want, got) =>
      ParameterType(i, display_name(want), display_name(got))
    ReturnType(want, got) => ReturnType(display_name(want), display_name(got))
  }
  ImplSignatureAt(
    doc.name,
    line,
    column,
    privacy.local_trait_name(doc.name, owner),
    label,
    doc.source[written.start:written.end].to_owned(),
    detail,
  )
}

///|
fn TypeEnv::check_method_signature(
  self : TypeEnv,
  sig : MethodSig,
  template : FunctionTemplate,
  privacy : PrivateFunctions,
  binding : MethodBinding,
  prefix : Array[ValueType],
  bindings : Map[String, ValueType],
) -> Unit raise CompileError {
  let method_args = if sig.params.is_empty() {
    []
  } else {
    sig.method_types(self, prefix.map(t => t.name()), bindings)
  }
  let decl = template.instantiate([..prefix, ..method_args], self)
  // Compare requirements only after resolving the receiver's own items.
  // The instantiated target binds renamed parameters to these same types.
  for eq in template.equalities {
    let index = template.type_params.search(eq.param).unwrap()
    let owner = self.item_owner(eq.owner, eq.token)
    if index < prefix.length() ||
      decl.bindings[eq.param].fixed_item(owner, eq.item) !=
      Some(self.resolve_type(eq.ty, decl.bindings)) {
      raise associated_type_error(
        privacy.documents,
        binding.token,
        "implementation requires an additional constraint on associated type '\{eq.item}'",
      )
    }
  }
  let count = sig.args.length()
  guard decl.params.length() == count else {
    raise binding.mismatch(privacy, ParameterCount(count, decl.params.length()))
  }
  for i, (_, actual) in decl.params {
    let expected = self.resolve_type(sig.args[i], bindings)
    if actual != expected {
      raise binding.mismatch(
        privacy,
        ParameterType(i + 1, expected.name(), actual.name()),
      )
    }
  }
  let result = self.resolve_type(sig.result, bindings)
  if decl.result != result {
    raise binding.mismatch(
      privacy,
      ReturnType(result.name(), decl.result.name()),
    )
  }
}

///|
fn TypeEnv::implies_trait(
  self : TypeEnv,
  bound : String,
  required : String,
) -> Bool {
  if bound == required {
    return true
  }
  let seen : Set[String] = Set([])
  let pending = [bound]
  while pending.pop() is Some(current) {
    if current == required {
      return true
    }
    if seen.contains(current) {
      continue
    }
    seen.insert(current)
    if self.trait_parents.get(current) is Some(parents) {
      pending.append(parents)
    }
  }
  false
}

///|
/// Build a leaf-first requirement path only on failure.
fn TypeEnv::missing_impl(
  self : TypeEnv,
  owner : String,
  ty : ValueType,
  context : Map[String, Array[String]]?,
  infer~ : ((String, String) -> Unit)? = None,
) -> Array[(String, String)]? {
  if ty is (Rigid(param) | Constrained(param, _)) {
    if infer is Some(require) {
      require(param, owner)
      return None
    }
    if context is Some(bindings) &&
      bindings.get(param) is Some(bounds) &&
      bounds.any(b => self.implies_trait(b, owner)) {
      return None
    }
  } else if self.impls.contains((owner, ty)) {
    return None
  }
  if self.impl_application(ty) is Some((name, args)) &&
    self.conditional_impl(owner, name, args) is Some((rule, params)) {
    for i, arg in params {
      for bound in rule.bounds[i] {
        if self.missing_impl(bound, arg, context, infer~) is Some(path) {
          path.push((owner, ty.name()))
          return Some(path)
        }
      }
    }
    return None
  }
  Some([(owner, ty.name())])
}

///|
fn Scope::require_impl(
  self : Scope,
  owner : String,
  ty : ValueType,
  callee : Form,
  target~ : SourceTarget = Token,
) -> Unit raise CompileError {
  let context = self.registry.templates.get(self.decl.name).map(t => t.bounds)
  guard self.records.missing_impl(owner, ty, context) is Some(path) else {
    return
  }
  let (required, actual) = path[0]
  guard self.registry.token_location(callee, target~)
    is Some((doc, line, column, name)) else {
    raise MissingImpl(required, actual)
  }
  let (bound, target, required_by) = self.registry.privacy.local_requirements(
    doc, path,
  )
  raise MissingImplAt(doc, line, column, name, bound, target, required_by~)
}

///|
fn PrivateFunctions::local_requirements(
  self : PrivateFunctions,
  doc : String,
  path : Array[(String, String)],
) -> (String, String, Array[(String, String)]) {
  let (required, actual) = path[0]
  let required_by = []
  for i in 1..<path.length() {
    let (bound, target) = path[i]
    required_by.push(
      (self.local_trait_name(doc, bound), self.local_type_name(doc, target)),
    )
  }
  (
    self.local_trait_name(doc, required),
    self.local_type_name(doc, actual),
    required_by,
  )
}

///|
fn TypeEnv::method_owner(
  self : TypeEnv,
  owner : String,
  label : String,
  associated~ : Bool = false,
) -> String raise CompileError {
  fn declares(name : String) -> Bool {
    if associated {
      self.trait_items[name].contains(label)
    } else {
      self.traits[name].contains(label)
    }
  }
  guard self.traits.contains(owner) else { raise UnknownTrait(owner) }
  if declares(owner) {
    return owner
  }
  let seen : Set[String] = Set([])
  let pending = [owner]
  let candidates = []
  while pending.pop() is Some(current) {
    if seen.contains(current) {
      continue
    }
    seen.insert(current)
    if declares(current) {
      candidates.push(current)
    } else if self.trait_parents.get(current) is Some(parents) {
      pending.append(parents)
    }
  }
  guard !candidates.is_empty() else { raise UnknownMethod(owner, label) }
  if candidates.length() == 1 {
    return candidates[0]
  }
  // A redeclaration on a more specific parent shadows its ancestor,
  // even when the ancestor is also reachable along another path.
  for candidate in candidates {
    if candidates.all(other => self.implies_trait(candidate, other)) {
      return candidate
    }
  }
  raise AmbiguousMethod(owner, label)
}

///|
fn Scope::method_call(
  self : Scope,
  head : Form,
  owner : String,
  label : String,
  callee : Form,
  args : ArrayView[Form],
  hint : ValueType?,
  propagated_result : ValueType?,
) -> CheckStep raise CompileError {
  let declaring = self.records.method_owner(owner, label) catch {
    error => raise trait_lookup_error(self.registry.documents, head, error)
  }
  let sig = self.records.traits[declaring][label]
  if sig.is_static != (head is Symbol("method/static")) {
    let expected = if sig.is_static { "method/static" } else { "method" }
    if source_token_position(self.registry.documents, head)
      is Some((file, line, column)) {
      raise MethodDispatchAt(file, line, column, label, expected)
    }
    raise MethodDispatch(label, expected)
  }
  // A static call names the implementing type before its value arguments.
  // Only value arguments participate in arity, numbering and emitted calls.
  let leading = if sig.is_static { 1 } else { 0 }
  if args.length() < leading {
    raise InvalidTrait
  }
  let values = args[leading:]
  guard values.length() == sig.args.length() else {
    raise self.registry.call_arity(
      callee,
      label,
      sig.args.length(),
      values.length(),
    )
  }
  let operands = []
  let receiver = if sig.is_static {
    self.records.resolve_type(args[0], self.decl.bindings)
  } else {
    let value = self.check(values[0])
    operands.push(value)
    value.ty
  }
  self.require_impl(owner, receiver, callee)
  if !sig.params.is_empty() || !sig.items.is_empty() {
    // Use the trait contract while checking operands. The selected target
    // can have different parameter names and additional receiver arguments.
    let template = FunctionTemplate::{
      keyword: head,
      name: label,
      type_params: ["Self", ..sig.items, ..sig.params],
      bounds: sig.bounds,
      equalities: sig.equalities,
      params: sig.args.map(ty => (Symbol("_"), ty)),
      result: sig.result,
      defaults: [],
      body: head,
    }
    return self.prepare_call(
      template,
      callee,
      values,
      hint~,
      propagated_result~,
      method_call=Some((declaring, receiver, operands)),
    )
  }
  let bindings = self.records.method_bindings(declaring, receiver)
  for i = operands.length(); i < values.length(); i = i + 1 {
    let arg = values[i]
    let expected = self.records.resolve_type(sig.args[i], bindings)
    let operand = self.check_flow(arg, hint=Some(expected))
    if !(operand.ty is Never(_)) {
      require_type(operand.ty, expected) catch {
        TypeMismatch(_, _) as cause =>
          raise self.registry.argument_mismatch(
            callee,
            i,
            expected,
            operand.ty,
            cause,
            leading~,
          )
        error => raise error
      }
    }
    operands.push(operand)
  }
  let ty = self.records.resolve_type(sig.result, bindings)
  if self.checking_template {
    return Done(strict_operation(ty, Plain(""), operands))
  }
  Done(self.dispatch_method(declaring, label, receiver, [], operands))
}

///|
fn Scope::dispatch_method(
  self : Scope,
  declaring : String,
  label : String,
  receiver : ValueType,
  method_args : Array[ValueType],
  operands : Array[CheckedExpr],
) -> CheckedExpr raise CompileError {
  let sig = self.records.traits[declaring][label]
  let override_target = if self.records.impls.get((declaring, receiver))
    is Some(table) {
    table.methods.get(label).map(target => (target, []))
  } else {
    let (name, args) = self.records.impl_application(receiver).unwrap()
    let (rule, params) = self.records
      .conditional_impl(declaring, name, args)
      .unwrap()
    rule.methods.get(label).map(target => (target, params))
  }
  let (target, types) = match override_target {
    Some(entry) => entry
    None => (sig.fallback.unwrap().target, [receiver])
  }
  let idx = self.registry.specialize(
    self.registry.templates[target],
    [..types, ..method_args],
    self.records,
    conditional=true,
  )
  self.registry.direct_call(idx, operands)
}

///|
// Measure type arguments, without traversing fields of recursive nominal types.
fn TypeEnv::max_type_depth(self : TypeEnv, args : Array[ValueType]) -> Int32 {
  let mut depth = 0
  for arg in args {
    let children = match arg {
      ResultVector(types) => types
      Nullable(inner) => [inner]
      ArrayType(i, _) => [self.array_elements[i]]
      Continuation(i, _) | NativeRef(i, _) => self.native_signatures[i]
      ClosureType(i, _) => self.signatures[i]
      _ =>
        match self.application(arg) {
          Some((_, parts)) => parts
          None => continue
        }
    }
    let nested = 1 + self.max_type_depth(children)
    if nested > depth {
      depth = nested
    }
  }
  depth
}

///|
fn unknown_trait_at_token(
  documents : Array[SourceDocument]?,
  token : Form,
  resolved : String,
) -> CompileError {
  if token is Symbol(written) &&
    source_token_position(documents, token) is Some((file, line, column)) {
    UnknownTraitAt(file, line, column, written)
  } else {
    UnknownTrait(resolved)
  }
}

///|
fn trait_lookup_error(
  documents : Array[SourceDocument]?,
  head : Form,
  error : CompileError,
) -> CompileError {
  guard source_anchor(documents, head) is Some((doc, offset)) else {
    return error
  }
  let owner = next_token(doc.source, next_token(doc.source, offset).end)
  let written = doc.source[owner.start:owner.end].to_owned()
  match error {
    UnknownTrait(_) => {
      let (line, col) = source_position(doc.source, owner.start)
      UnknownTraitAt(doc.name, line, col, written)
    }
    UnknownMethod(_, label) | AmbiguousMethod(_, label) => {
      let label_token = next_token(doc.source, owner.end)
      let (line, col) = source_position(doc.source, label_token.start)
      if error is UnknownMethod(_, _) {
        UnknownMethodAt(doc.name, line, col, written, label)
      } else {
        AmbiguousMethodAt(doc.name, line, col, written, label)
      }
    }
    _ => error
  }
}
