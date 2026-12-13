///|
priv enum LocalLambdaBody {
  Projection(Int32)
  Forward(Form, ArrayView[Form], Bool)
}

///|
/// Each candidate has a signature independent of its uses. A forwarding
/// call must pass the original inputs once each.
fn Form::local_lambda_body(init : Form) -> LocalLambdaBody? {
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
fn Scope::local_projection(
  self : Scope,
  binder : Form,
  head : Form,
  inputs : ArrayView[Form],
  body : Form,
  result : Int32,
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
        projection_inputs: None,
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
  { ..template, projection_inputs: Some(inputs), }
}

///|
priv struct LocalLambdaUse {
  projection : Bool
  mut calls : Int32
  mut escapes : Bool
}

///|
/// Only an explicit function parameter supplies a callback context. A bare
/// generic parameter may store or compare the value instead. Leave invalid
/// calls to the ordinary checker so this scan never changes error order.
fn Scope::projection_callback(
  self : Scope,
  head : Form,
  args : ArrayView[Form],
  index : Int32,
) -> Bool raise CompileError {
  guard head is Symbol(name) &&
    self.valid_local_callee(name) &&
    self.visible_call_name(name) is Some(resolved) else {
    return false
  }
  let target = match self.local_binding(name) {
    Some(GenericAlias(t, _)) => t
    None => {
      guard self.registry.templates.get(self.declaration_key(resolved))
        is Some(t) else {
        return false
      }
      t
    }
    _ => return false
  }
  if target.type_params.is_empty() {
    return false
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
  let bound = Set([])
  fn inspect(expr : Form) -> Unit {
    if active.is_empty() {
      return
    }
    visit_mentions(
      [expr],
      name => if active.get(name) is Some(usage) { usage.escapes = true },
      callback=fn(head, args, i, name) {
        guard active.get(name) is Some(usage) &&
          usage.projection &&
          head is Symbol(target) &&
          !bound.contains(target) else {
          return false
        }
        let accepted = self.projection_callback(head, args, i) catch {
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
        projection: candidate is Projection(_),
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
    pattern_names(binder.binding_target().0, name => bound.insert(name))
    position += 1
    tail = body
  }
  inspect(tail)
  uses
}
