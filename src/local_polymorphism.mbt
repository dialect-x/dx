///|
priv enum LambdaConstructor {
  CaseLambda(Form)
  CaseReference(Form, Form)
  PositionalRecord
  NamedRecord(ArrayView[Form])
}

///|
priv enum LocalLambdaBody {
  Projection(Int32)
  ConstructorLambda(String, LambdaConstructor, ArrayView[Form], Array[Int32])
  Forward(Form, ArrayView[Form], Bool)
}

///|
/// Each candidate has a signature independent of its uses. A forwarding
/// call must pass the original inputs once each.
fn Form::local_lambda_body(init : Form) -> LocalLambdaBody? {
  if init is List([Symbol("variant/fn"), annotation, Symbol(_) as token]) {
    let owner = match annotation {
      Symbol(name) if name != "_" => name
      List([Symbol(name), ..]) if annotation.first_type_hole() is Some(_) =>
        name
      _ => return None
    }
    return Some(
      ConstructorLambda(owner, CaseReference(token, annotation), [], []),
    )
  }
  guard init
    is List([Symbol("lambda"), List([Symbol("list"), .. inputs]), body]) &&
    !inputs.is_empty() &&
    inputs.all(p => p is Symbol(_)) else {
    return None
  }
  match body {
    Symbol(selected) if selected != "_" =>
      inputs
      .search_by(p => p is Symbol(id) && id == selected)
      .map(i => Projection(i))
    List([Symbol("variant"), Symbol(owner), Symbol(_) as token, .. args]) =>
      constructor_lambda(inputs, owner, CaseLambda(token), args)
    List([Symbol("new"), Symbol(owner), List([Keyword("fields"), .. entries])]) => {
      guard entries.length() == 2 * inputs.length() else { return None }
      let values = Array::makei(inputs.length(), i => entries[2 * i + 1])
      constructor_lambda(inputs, owner, NamedRecord(entries), values[:])
    }
    List([Symbol("new"), Symbol(owner), .. args]) =>
      constructor_lambda(inputs, owner, PositionalRecord, args)
    List([Symbol("apply"), Symbol(name) as target, .. args])
    | List([Symbol(name) as target, .. args]) => {
      // Only named calls accept labels. Check their arity after resolving
      // the target so a missing or duplicate argument keeps its diagnostic.
      let direct = !(body is List([Symbol("apply"), ..]))
      if args.any(arg => arg is Keyword(_)) {
        guard direct && args.all(arg => arg is (Symbol(_) | Keyword(_))) else {
          return None
        }
      } else if args.length() != inputs.length() ||
        !args.all(arg => arg is Symbol(_)) {
        return None
      }
      for param in inputs {
        guard param is Symbol(id) && id != "_" && id != name else {
          return None
        }
      }
      Some(Forward(target, args, direct))
    }
    _ => None
  }
}

///|
/// Require a permutation so every input is used once, with no captures or computed arguments.
fn constructor_lambda(
  inputs : ArrayView[Form],
  owner : String,
  target : LambdaConstructor,
  args : ArrayView[Form],
) -> LocalLambdaBody? {
  guard owner != "_" && args.length() == inputs.length() else { return None }
  let positions = Map([])
  for i, input in inputs {
    guard input is Symbol(id) && id != "_" else { return None }
    positions[id] = i
  }
  let order = []
  for arg in args {
    guard arg is Symbol(id) && positions.get(id) is Some(i) else { return None }
    positions.remove(id)
    order.push(i)
  }
  Some(ConstructorLambda(owner, target, args, order))
}

///|
/// Check parameters in lambda order, keeping the original declaration for
/// specialization. Each input has a unique name and the arities match, so
/// looking up every input rules out captures and repeated arguments.
fn FunctionTemplate::forwarded(
  self : FunctionTemplate,
  inputs : ArrayView[Form],
  args : ArrayView[Form],
) -> FunctionTemplate? {
  if inputs == args {
    return Some(self)
  }
  let positions = Map([])
  for slot, arg in args {
    guard arg is Symbol(id) else { return None }
    positions[id] = slot
  }
  let slots = []
  for param in inputs {
    guard param is Symbol(id) && positions.get(id) is Some(slot) else {
      return None
    }
    slots.push(slot)
  }
  let forwarding : Forwarding = match self.forwarding {
    None => { order: slots, omitted: [], wrap_payloads: false, }
    Some(previous) =>
      { ..previous, order: slots.map(slot => previous.order[slot]), }
  }
  Some({
    ..self,
    params: slots.map(slot => self.params[slot]),
    forwarding: Some(forwarding),
  })
}

///|
/// Resolve before binding the lambda. A runtime local with the same name
/// must be captured, even when a generic declaration is also visible.
fn Scope::local_forwarder(
  self : Scope,
  binder : Form,
  head : Form,
  inputs : ArrayView[Form],
  target : Form,
  args : ArrayView[Form],
  direct~ : Bool,
) -> FunctionTemplate? raise CompileError {
  guard target is Symbol(name) &&
    self.valid_local_callee(name) &&
    self.local_binding(name) is (None | Some(GenericAlias(_, _))) &&
    self.generic_callback(name) is Some(template) else {
    return None
  }
  let missing = template.params.length() - inputs.length()
  if missing < 0 ||
    missing > template.defaults.length() ||
    (!direct && missing != 0) {
    return None
  }
  let names = Set([])
  for input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
  }
  // The operands are just local names. Resolve labels to declaration
  // slots here, leaving evaluation of the caller's expressions to finish_call.
  let (args, positions, _) = self.registry.call_operands(
    template, target, false, args,
  )
  // call_operands expands defaults. Only written slots belong to the
  // lambda signature, even if a later label skips a default in the middle.
  guard args.length() == template.params.length() else { return None }
  let (fixed, args) = if template.defaults.is_empty() {
    (template, args)
  } else if direct &&
    (missing > 0 || template.defaults.any(value => value is Optional(_))) {
    let order = []
    let omitted = []
    let written = []
    for i, arg in args {
      if positions is Some(slots) && slots[i] is None {
        omitted.push(i)
      } else {
        order.push(i)
        written.push(arg)
      }
    }
    let fixed = {
      ..template,
      defaults: [],
      params: order.map(i => {
        (template.params[i].0, template.argument_pattern(i, positions))
      }),
      forwarding: Some({ order, omitted, wrap_payloads: true, }),
    }
    (fixed, written[:])
  } else {
    if positions is Some(slots) && slots.any(slot => slot is None) {
      return None
    }
    ({ ..template, defaults: [], }, args)
  }
  guard args.length() == inputs.length() &&
    fixed.forwarded(inputs, args) is Some(visible) else {
    return None
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.generic_alias = Some((visible, None))
    }
    self.observe_reference(target, name, function=template.keyword)
    if physical_equal(probe.token, target) {
      probe.generic_alias = Some((template, None))
    }
    for i, input in inputs {
      if physical_equal(probe.token, input) {
        probe.generic_alias = Some((visible, Some(i)))
      }
      if probe.definition_token is Some(token) && physical_equal(token, args[i]) {
        for param in inputs {
          if param is Symbol(id) && args[i] is Symbol(arg) && id == arg {
            probe.observe_binder(token, param)
          }
        }
      }
      if physical_equal(probe.token, args[i]) {
        probe.generic_alias = Some((fixed, Some(i)))
      }
    }
  }
  Some(visible)
}

///|
priv enum LocalTypeSource {
  LambdaInputs(ArrayView[Form])
  ConstructorOwner(ConstructorSlots)
}

///|
/// The generic template shares code. Function values belong to the
/// individual let binding and are initialized once per concrete signature.
priv struct LocalLambdaBinding {
  source : LocalTypeSource
  frame : Array[ValueType]
  ops : Array[CheckedExpr]
  slots : Map[Int32, Int32]
}

///|
fn Scope::local_projection(
  self : Scope,
  binder : Form,
  head : Form,
  inputs : ArrayView[Form],
  body : Form,
  result : Int32,
  ops : Array[CheckedExpr],
) -> FunctionTemplate raise CompileError {
  let names = Set([])
  for input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
  }
  // Alpha-equivalent projections share code, including across specializations
  // of the enclosing function. Brackets cannot occur in source identifiers.
  let key = "[projection \{inputs.length()} \{result}]"
  let template = match self.registry.templates.get(key) {
    Some(t) => t
    None => {
      let vars = Array::makei(inputs.length(), i => "T\{i}")
      let params = Array::makei(inputs.length(), i => {
        (Symbol("p\{i}"), Symbol(vars[i]))
      })
      let t : FunctionTemplate = {
        equalities: [],
        keyword: Null,
        bounds: Map([]),
        name: key,
        type_params: vars,
        params,
        forwarding: None,
        lambda_binding: None,
        defaults: [],
        result: params[result].1,
        body: params[result].0,
      }
      self.registry.templates[key] = t
      t
    }
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.generic_alias = Some((template, None))
    }
    for i, input in inputs {
      self.registry.observe_type(input, Rigid(template.type_params[i]))
    }
    probe.observe_binder(body, inputs[result])
    self.registry.observe_type(body, Rigid(template.type_params[result]))
  }
  // Keep source names on the binding, never on the shared specialization.
  {
    ..template,
    lambda_binding: Some({
      source: LambdaInputs(inputs),
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  }
}

///|
/// Follow the positions that unify_argument can learn from. Alias bodies
/// have their own parameters. Summarize each once instead of expanding
/// repeated subtrees or counting an argument discarded by an alias.
fn TypeEnv::constructor_sources(
  self : TypeEnv,
  params : Array[String],
  payload : Array[Form],
  inputs : ArrayView[Form],
  order : Array[Int32],
) -> Array[Form]? {
  let by_type = Map([])
  // Prefer a direct input for diagnostics when both shapes occur.
  for slot, annotation in payload {
    if annotation is Symbol(name) && !by_type.contains(name) {
      by_type[name] = inputs[order[slot]]
    }
  }
  if params.any(name => !by_type.contains(name)) {
    let slots : Map[String, Array[Int32]] = Map([])
    fn collect(pattern : Form, found : Set[String]) -> Unit {
      match pattern {
        Symbol(name) => found.insert(name)
        // An associated type does not identify its receiver.
        List([Symbol("type/of"), ..]) => ()
        List([Symbol(owner), .. args]) if self.aliases.get(owner)
          is Some(definition) => {
          let used = slots
            .get(owner)
            .unwrap_or_else(() => {
              let names = Set([])
              collect(definition.target, names)
              let indices = []
              for i, param in definition.params {
                if names.contains(param) {
                  indices.push(i)
                }
              }
              slots[owner] = indices
              indices
            })
          for i in used {
            collect(args[i], found)
          }
        }
        List([_, .. parts]) =>
          for part in parts {
            collect(part, found)
          }
        _ => ()
      }
    }
    for slot, annotation in payload {
      if annotation is List(_) {
        let found = Set([])
        collect(annotation, found)
        for name in found {
          if !by_type.contains(name) {
            by_type[name] = inputs[order[slot]]
          }
        }
      }
    }
  }
  let sources = []
  for param in params {
    guard by_type.get(param) is Some(input) else { return None }
    sources.push(input)
  }
  Some(sources)
}

///|
priv struct PartialCase {
  args : Array[Form]
  params : Array[String]
  site : ConstructorSlots
}

///|
/// Bind the written types in the enclosing scope before lifting the case.
/// A nested annotation can contribute several independently inferred slots.
fn Scope::partial_case(
  self : Scope,
  site : ConstructorSlots,
  written : ArrayView[Form],
) -> PartialCase raise CompileError {
  let holes = []
  let labels = []
  let params = []
  let mut next = 0
  fn pattern(form : Form, label : String) -> Form raise CompileError {
    match form {
      Symbol("_") => {
        while self.decl.bindings.contains("T\{next}") {
          next += 1
        }
        let name = "T\{next}"
        next += 1
        holes.push(form)
        labels.push(label)
        params.push(name)
        self.registry.observe_type(form, Rigid(name))
        Symbol(name)
      }
      List([head, .. parts]) if form.first_type_hole() is Some(_) ||
        head is Symbol("list") =>
        List([head, ..parts.map(part => pattern(part, label))])
      _ => {
        let ty = self.records.resolve_type(form, self.decl.bindings)
        let key = if self.checking_template {
          "[symbolic fixed \{self.records.resolved_aliases.length()}]"
        } else {
          "[fixed \{ty.name()}]"
        }
        self.records.resolved_aliases[key] = ty
        Symbol(key)
      }
    }
  }
  let args = []
  for i, arg in written {
    args.push(pattern(arg, site.params[i]))
  }
  {
    args,
    params,
    site: {
      head: site.head,
      params: labels,
      written: Some(holes[:]),
      projection: None,
    },
  }
}

///|
/// Construct a closed generic function from a nominal declaration. Each
/// payload is a distinct parameter, so no evaluation moves out of the body.
fn Scope::local_constructor(
  self : Scope,
  binder : Form,
  head : Form,
  inputs : ArrayView[Form],
  spelling : String,
  target : LambdaConstructor,
  args : ArrayView[Form],
  order : Array[Int32],
  ops : Array[CheckedExpr],
) -> FunctionTemplate? raise CompileError {
  // Access checks use the underlying declaration. Inference and the
  // specialization key must retain the alias's own parameter order.
  let annotation = match target {
    CaseReference(_, form) => form
    _ => Symbol(spelling)
  }
  guard (!(annotation is Symbol(_)) || !self.decl.bindings.contains(spelling)) &&
    self.constructor_head(head, annotation) is Some((owner, site)) &&
    self.records.templates.get(owner) is Some(nominal) &&
    !nominal.params.is_empty() else {
    return None
  }
  let owner_params = match site {
    Some(slots) => slots.params
    None => nominal.params
  }
  let partial = match site {
    Some(slots) if slots.written is Some(args) =>
      Some(self.partial_case(slots, args))
    _ => None
  }
  let type_params = match partial {
    Some(view) => view.params
    None => owner_params
  }
  fn project(annotation : Form) -> Form raise CompileError {
    let field = if site is Some({ projection: Some(view), .. }) {
      self.records.substitute_type(
        annotation,
        nominal.params,
        view.patterns,
        owner_params,
      )
    } else {
      annotation
    }
    match partial {
      Some(view) =>
        self.records.substitute_type(
          field,
          owner_params,
          view.args[:],
          type_params,
        )
      None => field
    }
  }
  let (kind, payload, written) = match target {
    CaseLambda(Symbol(label) as token)
    | CaseReference(Symbol(label) as token, _) if !nominal.is_record => {
      let tag = self.template_case_tag(nominal, owner, label, token)
      ("variant \{tag}", nominal.members[tag].annotations, None)
    }
    PositionalRecord if nominal.is_record => {
      self.check_record_owner(owner)
      ("new", nominal.members.map(field => field.annotations[0]), None)
    }
    NamedRecord(entries) if nominal.is_record => {
      self.check_record_owner(owner)
      let labels = nominal.members.map(field => field.label)
      let (fields, _, _) = self.record_field_order(owner, labels, entries)
      // Canonicalize by declaration position. The body reads only bound
      // parameters, so caller expressions still run in their written order.
      let inverse = Array::make(labels.length(), -1)
      for source, field in fields {
        inverse[field] = source
      }
      let supplied = []
      let annotations = []
      for field, source in inverse {
        let fallback = nominal.defaults.get(labels[field])
        if source < 0 {
          // Leave missing-field diagnostics at the original opening brace.
          guard fallback is Some(_) else { return None }
          continue
        }
        let stored = nominal.members[field].annotations[0]
        let annotation = if fallback is Some(Optional(_)) {
          guard self.records.option_payload(stored, nominal.params)
            is Some(item) else {
            raise InvalidRecord
          }
          item
        } else {
          stored
        }
        annotations.push(annotation)
        supplied.push((field, source))
      }
      // Different omissions can have identical input types and arity.
      let kind = if nominal.defaults.is_empty() {
        "new"
      } else {
        "fields " + supplied.map(pair => pair.0.to_string()).join(" ")
      }
      (kind, annotations, Some(supplied))
    }
    _ => return None
  }
  let payload = if site is Some(_) { payload.map(project) } else { payload }
  let (order, source) = if target is CaseReference(_, _) {
    // Case references have no written parameters. The receiving signature
    // or expected result may also determine arguments absent from the case.
    let anchor : ConstructorSlots = match partial {
      Some(view) => view.site
      None => { head, params: type_params, written: None, projection: None, }
    }
    (
      Array::makei(payload.length(), i => i),
      LocalTypeSource::ConstructorOwner(anchor),
    )
  } else {
    guard payload.length() == inputs.length() else { return None }
    let order = match written {
      Some(indices) => indices.map(pair => order[pair.1])
      None => order
    }
    guard self.records.constructor_sources(type_params, payload, inputs, order)
      is Some(sources) else {
      return None
    }
    (order, LocalTypeSource::LambdaInputs(sources[:]))
  }
  let names = Set([])
  for input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
  }
  let slots = order.map(i => i.to_string()).join(" ")
  let identity = match partial {
    Some(view) => spelling + " " + view.args.map(item_pattern).join(" ")
    None => spelling
  }
  let key = "[\{kind} \{identity} \{slots}]"
  let template = match self.registry.templates.get(key) {
    Some(t) => t
    None => {
      let params = Array::makei(payload.length(), i => (Symbol("p\{i}"), Null))
      let arguments = match partial {
        Some(view) => view.args
        None => type_params.map(name => Symbol(name))
      }
      let result : Form = List([Symbol(spelling), ..arguments])
      let body : Array[Form] = match target {
        CaseLambda(Symbol(label)) | CaseReference(Symbol(label), _) =>
          [Symbol("variant"), result, Symbol(label)]
        _ => [Symbol("new"), result]
      }
      // Keep named construction when defaults are present. The ordinary
      // checker then inserts defaults and wraps optional payloads per call.
      let fields : Array[Form] = []
      for slot, i in order {
        let name = params[i].0
        params[i] = (name, payload[slot])
        if written is Some(indices) && !nominal.defaults.is_empty() {
          fields.push(Symbol(nominal.members[indices[slot].0].label))
          fields.push(name)
        } else {
          body.push(name)
        }
      }
      if !fields.is_empty() {
        body.push(List([Keyword("fields"), ..fields]))
      }
      let t : FunctionTemplate = {
        equalities: [],
        keyword: Null,
        bounds: Map([]),
        name: key,
        type_params,
        params,
        forwarding: None,
        lambda_binding: None,
        defaults: [],
        result,
        body: List(body),
      }
      if self.registry.privacy.opaque_owners.get(owner) is Some(module_name) {
        self.registry.privacy.function_owners[key] = module_name
      }
      self.registry.templates[key] = t
      t
    }
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.local_signature(self, template)
    }
    if target is (CaseLambda(token) | CaseReference(token, _)) &&
      physical_equal(probe.token, token) {
      // The case signature follows the declaration, even for a reordered lambda.
      let original = { ..template, params: order.map(i => template.params[i]), }
      probe.local_signature(self, original)
    }
    // A case reference has a signature but no written lambda inputs.
    for slot, i in order[:inputs.length()] {
      let (field_index, source) = match written {
        Some(indices) => indices[slot]
        None => (slot, slot)
      }
      probe.observe_binder(args[source], inputs[i])
      if target is NamedRecord(entries) {
        let field = entries[2 * source]
        if physical_equal(probe.token, field) {
          // An explicit label describes storage. Its value token describes
          // the input, which is the unwrapped payload for optional fields.
          let stored = project(nominal.members[field_index].annotations[0])
          let view = { ..template, params: [(field, stored)], }
          probe.generic_alias = Some((view, Some(0)))
        }
        probe.observe_field_definition(field, nominal.declarations[field_index])
      }
      if physical_equal(probe.token, inputs[i]) ||
        physical_equal(probe.token, args[source]) {
        probe.generic_alias = Some((template, Some(i)))
      }
    }
  }
  Some({
    ..template,
    lambda_binding: Some({
      source,
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  })
}

///|
priv struct LocalLambdaUse {
  accepts_callbacks : Bool
  mut calls : Int32
  mut escapes : Bool
}

///|
priv enum CallbackReceiver {
  Declared(FunctionTemplate)
  Closure(Int32)
}

///|
/// Resolve a receiver without creating captures or requesting specialization.
/// An unknown local still shadows a declaration of the same name.
fn Scope::callback_receiver(
  self : Scope,
  name : String,
  bound : Map[String, CallbackReceiver?],
) -> CallbackReceiver? {
  if bound.get(name) is Some(receiver) {
    return receiver
  }
  match self.local_binding(name) {
    Some(GenericAlias(t, _)) => Some(Declared(t))
    Some(RuntimeLocal(_, ClosureType(index, _), _)) => Some(Closure(index))
    Some(_) => None
    None => {
      guard self.visible_call_name(name) is Some(resolved) &&
        self.registry.templates.get(self.declaration_key(resolved)) is Some(t) else {
        return None
      }
      Some(Declared(t))
    }
  }
}

///|
/// Only an explicit function parameter supplies a callback context. A bare
/// generic parameter may store or compare the value instead. Leave invalid
/// calls to the ordinary checker so this scan never changes error order.
fn Scope::local_lambda_callback(
  self : Scope,
  receiver : CallbackReceiver,
  head : Form,
  args : ArrayView[Form],
  index : Int32,
  direct~ : Bool,
) -> Bool raise CompileError {
  let target = match receiver {
    Closure(id) => {
      let signature = self.records.signatures[id]
      return signature.length() == args.length() + 1 &&
        signature[index] is ClosureType(_, _)
    }
    Declared(t) => t
  }
  if !direct {
    return args.length() == target.params.length() &&
      self.records.expand_outer_aliases(
        target.params[index].1,
        target.type_params,
      )
      is List([Symbol("->"), ..])
  }
  let (ordered, positions, _) = self.registry.call_operands(
    target, head, false, args,
  )
  guard ordered.length() == target.params.length() else { return false }
  let slot = match positions {
    None => index
    Some(indices) => {
      guard indices.search_by(pos => pos is Some((i, _)) && i == index)
        is Some(slot) else {
        return false
      }
      slot
    }
  }
  let pattern = target.argument_pattern(slot, positions)
  self.records.expand_outer_aliases(pattern, target.type_params)
  is List([Symbol("->"), ..])
}

///|
/// Count calls and callback arguments once per let chain. Aliases share the original entry.
/// A value use still needs one concrete closure and the usual contextual hints.
fn Scope::local_lambda_uses(
  self : Scope,
  form : Form,
) -> Map[Int32, LocalLambdaUse] {
  let uses = Map([])
  let active : Map[String, LocalLambdaUse] = Map([])
  let bound : Map[String, CallbackReceiver?] = Map([])
  fn inspect(expr : Form) -> Unit {
    if active.is_empty() {
      return
    }
    visit_mentions(
      [expr],
      name => if active.get(name) is Some(usage) { usage.escapes = true },
      callback=fn(head, args, i, name, direct) {
        guard active.get(name) is Some(usage) &&
          usage.accepts_callbacks &&
          head is Symbol(target) &&
          (!direct || self.valid_local_callee(target)) &&
          self.callback_receiver(target, bound) is Some(receiver) else {
          return false
        }
        let accepted = self.local_lambda_callback(
          receiver,
          head,
          args,
          i,
          direct~,
        ) catch {
          _ => false
        }
        if accepted {
          usage.calls += 1
        }
        accepted
      },
      called=fn(name, direct) {
        if active.get(name) is Some(usage) &&
          (!direct || self.valid_local_callee(name)) {
          usage.calls += 1
        }
      },
    )
  }
  let mut tail = form
  let mut position = 0
  while tail is List([Symbol("let"), binder, init, body]) {
    if binder is Symbol(name) &&
      name != "_" &&
      init.local_lambda_body() is Some(candidate) {
      // Count the call to an earlier binding before its name can be hidden.
      if candidate is Forward(_, _, _) {
        inspect(init)
      }
      let usage = LocalLambdaUse::{
        accepts_callbacks: !(candidate is Forward(_, _, _)),
        calls: 0,
        escapes: false,
      }
      uses[position] = usage
      active[name] = usage
    } else if binder is Symbol(name) &&
      name != "_" &&
      init is Symbol(source) &&
      active.get(source) is Some(usage) {
      active[name] = usage
    } else {
      inspect(init)
      pattern_names(binder.binding_target().0, name => active.remove(name))
    }
    // Snapshot the target before installing the binder, including for
    // self-shadowing aliases. Later rebindings must not redirect an alias.
    if binder is Symbol(name) && name != "_" && init is Symbol(source) {
      bound[name] = self.callback_receiver(source, bound)
    } else {
      pattern_names(binder.binding_target().0, name => bound[name] = None)
    }
    position += 1
    tail = body
  }
  inspect(tail)
  uses
}
