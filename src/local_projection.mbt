///|
/// A projection has one independent type variable per parameter. The body
/// identifies the result variable without consulting callers or outer locals.
fn Form::projection_index(init : Form) -> Int32? {
  guard init
    is List(
      [Symbol("lambda"), List([Symbol("list"), .. inputs]), Symbol(selected)],
    ) &&
    selected != "_" &&
    inputs.all(p => p is Symbol(_)) else {
    return None
  }
  inputs.search_by(p => p is Symbol(id) && id == selected)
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
      probe.generic_alias = Some(template)
    }
    for i, input in inputs {
      self.registry.observe_type(input, Rigid(template.type_params[i]))
    }
    self.registry.observe_type(body, Rigid(template.type_params[result]))
  }
  template
}

///|
priv struct LocalProjectionUse {
  mut calls : Int32
  mut escapes : Bool
}

///|
/// Count direct calls once per let chain. Aliases share the original entry.
/// A value use still needs one concrete closure and the usual contextual hints.
fn Scope::projection_uses(
  self : Scope,
  form : Form,
) -> Map[Int32, LocalProjectionUse] {
  let uses = Map([])
  let active : Map[String, LocalProjectionUse] = Map([])
  fn inspect(expr : Form) -> Unit {
    if active.is_empty() {
      return
    }
    visit_mentions(
      [expr],
      name => if active.get(name) is Some(usage) { usage.escapes = true },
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
      init.projection_index() is Some(_) {
      let usage = LocalProjectionUse::{ calls: 0, escapes: false, }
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
    position += 1
    tail = body
  }
  inspect(tail)
  uses
}
