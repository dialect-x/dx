///|
priv enum LambdaConstructor {
  CaseLambda(Form)
  CaseReference(Form)
  PositionalRecord
  NamedRecord(ArrayView[Form])
}

///|
priv struct SetterValue {
  binder : Form
  reference : Form
  index : Int32
}

///|
priv enum ArrayLambdaSlot {
  Input(Int32)
  FixedIndex(Int32)
}

///|
fn array_index_slot(op : String, slot : Int32) -> Bool {
  slot == 1 ||
  (slot == 3 && op is ("array/fill" | "array/copy")) ||
  (slot == 4 && op == "array/copy")
}

///|
priv enum LocalLambdaBody {
  Projection(Int32)
  Invocation(LocalInvocation)
  ArrayOperation(
    String,
    ArrayView[Form],
    Array[Form],
    Form,
    Form?,
    Array[ArrayLambdaSlot],
  )
  FieldAccess(Form, Form, Form, Form, SetterValue?)
  ConstructorLambda(Form, LambdaConstructor, ArrayView[Form], Array[Int32])
  Forward(Form, ArrayView[Form], Bool)
}

///|
fn array_lambda_body(
  op : String,
  inputs : ArrayView[Form],
  args : ArrayView[Form],
) -> LocalLambdaBody? {
  let names = []
  let mut receiver = None
  let mut source = None
  for param in inputs {
    match param {
      List([Symbol(_) as name, annotation]) if name == args[0] &&
        annotation.first_type_hole() is Some(_) => {
        receiver = Some(annotation)
        names.push(name)
      }
      List([Symbol(_) as name, List([Symbol("array/T"), element])]) if op ==
        "array/copy" &&
        name == args[2] &&
        name != args[0] => {
        source = Some(element)
        names.push(name)
      }
      List([Symbol(_) as name, Symbol("i32/T")]) if args.search_by(arg => {
          arg == name
        })
        is Some(slot) &&
        array_index_slot(op, slot) => names.push(name)
      Symbol(_) => names.push(param)
      _ => return None
    }
  }
  // Repeat takes a seed, so its annotation describes the element.
  // Only length can also accept an abstract array reference.
  let annotation = match (op, receiver) {
    ("array/repeat", seed) =>
      List([Symbol("array/T"), seed.unwrap_or(Symbol("_"))])
    (_, Some(pattern)) => pattern
    ("array/length", None) => return None
    _ => List([Symbol("array/T"), Symbol("_")])
  }
  // Fixed indices and counts are part of the body, never callback inputs.
  // Only an in-place copy may use the same input for two operands.
  let order = []
  let used = Set([])
  for slot, arg in args {
    match arg {
      Number(n) if array_index_slot(op, slot) => {
        let index = i32_literal(n) catch { _ => return None }
        order.push(FixedIndex(index))
      }
      Symbol(_) if names.search_by(name => name == arg) is Some(i) => {
        guard !used.contains(i) ||
          (op == "array/copy" && slot == 2 && arg == args[0]) else {
          return None
        }
        used.insert(i)
        order.push(Input(i))
      }
      _ => return None
    }
  }
  guard used.length() == names.length() else { return None }
  Some(ArrayOperation(op, args, names, annotation, source, order))
}

///|
/// Each candidate has a signature independent of its uses. A forwarding
/// call must use every input.
fn Form::local_lambda_body(init : Form) -> LocalLambdaBody? {
  if init is List([Symbol("variant/fn"), annotation, Symbol(_) as token]) {
    guard (annotation is Symbol(name) && name != "_") ||
      (annotation is List(_) && annotation.first_type_hole() is Some(_)) else {
      return None
    }
    return Some(ConstructorLambda(init, CaseReference(token), [], []))
  }
  guard init
    is List([Symbol("lambda"), List([Symbol("list"), .. inputs]), body]) else {
    return None
  }
  if body is List([Symbol(op), .. args]) &&
    op
    is ("array/length"
    | "array/repeat"
    | "array/get"
    | "array/set"
    | "array/fill"
    | "array/copy") &&
    array_arity(op) == Some(args.length()) {
    return array_lambda_body(op, inputs, args)
  }
  match (inputs, body) {
    (
      [List([Symbol(name) as input, annotation])],
      List([Symbol("get"), Symbol(receiver) as obj, Symbol(_) as field]),
    ) if name != "_" &&
      name == receiver &&
      annotation.first_type_hole() is Some(_) =>
      return Some(FieldAccess(input, annotation, obj, field, None))
    (
      [_, _],
      List(
        [
          Symbol("set"),
          Symbol(receiver) as obj,
          Symbol(_) as field,
          Symbol(value) as reference,
        ],
      ),
    ) => {
      let index = if inputs[0] is Symbol(_) { 0 } else { 1 }
      let binder = inputs[index]
      guard binder is Symbol(id) &&
        id == value &&
        id != "_" &&
        inputs[1 - index] is List([Symbol(name) as input, annotation]) &&
        name != "_" &&
        name == receiver &&
        annotation.first_type_hole() is Some(_) else {
        return None
      }
      return Some(
        FieldAccess(
          input,
          annotation,
          obj,
          field,
          Some({ binder, reference, index, }),
        ),
      )
    }
    _ => ()
  }
  guard inputs.all(p => p is Symbol(_)) else { return None }
  match body {
    Symbol(selected) if selected != "_" =>
      inputs
      .search_by(p => p is Symbol(id) && id == selected)
      .map(i => Projection(i))
    List([Symbol("lambda"), _, _]) if !inputs.is_empty() =>
      local_invocation_plan(inputs, body).map(plan => Invocation(plan))
    List([Symbol("array/literal"), element, .. args]) if !inputs.is_empty() &&
      element.first_type_hole() is Some(_) =>
      lambda_sources(inputs, args).map(order => {
        let array = List([Symbol("array/T"), element])
        ArrayOperation(
          "array/literal",
          args,
          inputs.to_owned(),
          array,
          None,
          order.map(i => Input(i)),
        )
      })
    List([Symbol("variant"), _, Symbol(_) as token, .. args]) =>
      constructor_lambda(inputs, body, CaseLambda(token), args)
    List([Symbol("new"), _, List([Keyword("fields"), .. entries])]) => {
      guard entries.length() % 2 == 0 else { return None }
      let values = Array::makei(entries.length() / 2, i => entries[2 * i + 1])
      constructor_lambda(inputs, body, NamedRecord(entries), values[:])
    }
    List([Symbol("new"), _, .. args]) =>
      constructor_lambda(inputs, body, PositionalRecord, args)
    List([Symbol("apply"), Symbol(_) as target, .. args])
    | List([Symbol(_) as target, .. args]) => {
      // Only named calls accept labels. Check their arity after resolving
      // the target so a missing or duplicate argument keeps its diagnostic.
      guard !inputs.is_empty() else { return None }
      let direct = !(body is List([Symbol("apply"), ..]))
      if inputs.contains(target) {
        return local_invocation_plan(inputs, body).map(plan => Invocation(plan))
      }
      if args.any(arg => arg is Keyword(_)) {
        guard direct && args.all(arg => arg is (Symbol(_) | Keyword(_))) else {
          return None
        }
      } else if args.length() < inputs.length() ||
        !args.all(arg => arg is Symbol(_)) {
        return None
      }
      for param in inputs {
        guard param is Symbol(id) && id != "_" else { return None }
      }
      Some(Forward(target, args, direct))
    }
    _ => None
  }
}

///|
/// Every input must occur. Multiple slots can read the same bound value.
fn constructor_lambda(
  inputs : ArrayView[Form],
  body : Form,
  target : LambdaConstructor,
  args : ArrayView[Form],
) -> LocalLambdaBody? {
  lambda_sources(inputs, args).map(order => {
    ConstructorLambda(body, target, args, order)
  })
}

///|
fn lambda_sources(
  inputs : ArrayView[Form],
  args : ArrayView[Form],
) -> Array[Int32]? {
  guard args.length() >= inputs.length() else { return None }
  let positions = Map([])
  for i, input in inputs {
    guard input is Symbol(id) && id != "_" else { return None }
    positions[id] = i
  }
  let used = Set([])
  let order = []
  for arg in args {
    guard arg is Symbol(id) && positions.get(id) is Some(i) else { return None }
    used.insert(i)
    order.push(i)
  }
  guard used.length() == inputs.length() else { return None }
  Some(order)
}

///|
/// Compose the target's slot map with this lambda's inputs. Keep original
/// type parameter names for bounds and specialization, even when several
/// have to resolve to the same type.
fn FunctionTemplate::forwarded(
  self : FunctionTemplate,
  env : TypeEnv,
  inputs : ArrayView[Form],
  args : ArrayView[Form],
) -> FunctionTemplate? raise CompileError {
  if inputs == args {
    return Some(self)
  }
  guard lambda_sources(inputs, args) is Some(order) else { return None }
  let prior = self.forwarding
  let sources = match prior {
    None => order
    Some(prev) => prev.sources.map(i => if i < 0 { -1 } else { order[i] })
  }
  let previous = match prior {
    Some(prev) => prev.links
    None => Map([])
  }
  let links = if args.length() > inputs.length() {
    guard env.input_substitutions(
        self.type_params,
        self.params.map(p => p.1),
        order,
        previous~,
      )
      is Some(links) else {
      return None
    }
    links
  } else {
    previous
  }
  let replacements = self.type_params.map(id => {
    links.get(id).unwrap_or(Symbol(id))
  })
  fn project(form : Form) -> Form raise CompileError {
    if links.is_empty() {
      form
    } else {
      env.substitute_type(
        form,
        self.type_params,
        replacements[:],
        self.type_params,
      )
    }
  }
  let params = Array::make(inputs.length(), (Null, Null))
  for slot, i in order {
    params[i] = (inputs[i], project(self.params[slot].1))
  }
  Some({
    ..self,
    params,
    result: project(self.result),
    forwarding: Some({
      sources,
      links,
      wrap_payloads: prior is Some({ wrap_payloads: true, .. }),
    }),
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
  ops : Array[CheckedExpr],
  direct~ : Bool,
) -> FunctionTemplate? raise CompileError {
  guard target is Symbol(name) &&
    self.valid_local_callee(name) &&
    self.local_binding(name) is (None | Some(GenericAlias(_, _))) &&
    self.generic_callback(name) is Some(template) else {
    return None
  }
  let missing = template.params.length() -
    args.iter().filter(arg => !(arg is Keyword(_))).count()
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
    let sources = Array::make(args.length(), -1)
    let written = []
    for i, arg in args {
      if positions is Some(slots) && slots[i] is None {
        continue
      } else {
        sources[i] = written.length()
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
      forwarding: Some({ sources, links: Map([]), wrap_payloads: true, }),
    }
    (fixed, written[:])
  } else {
    if positions is Some(slots) && slots.any(slot => slot is None) {
      return None
    }
    ({ ..template, defaults: [], }, args)
  }
  guard fixed.forwarded(self.records, inputs, args) is Some(visible) else {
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
    }
    for arg in args {
      if physical_equal(probe.token, arg) ||
        (probe.definition_token is Some(token) && physical_equal(token, arg)) {
        for i, param in inputs {
          if param == arg {
            probe.observe_binder(arg, param)
            if physical_equal(probe.token, arg) {
              probe.generic_alias = Some((visible, Some(i)))
            }
          }
        }
      }
    }
  }
  Some({
    ..visible,
    lambda_binding: Some({
      copy_elements: visible.lambda_binding.bind(binding => {
        binding.copy_elements
      }),
      source: Forwarder(Map([])),
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  })
}

///|
priv enum LocalTypeSource {
  Forwarder(Map[Int32, CheckedExpr])
  LambdaInputs(ArrayView[Form])
  NominalOwner(ConstructorSlots)
}

///|
/// The generic template shares code. Function values belong to the
/// individual let binding and are initialized once per concrete signature.
priv struct LocalLambdaBinding {
  // Source and destination element patterns retain the original type
  // parameters through forwarding, even when the inputs are reordered.
  copy_elements : (Form, Form)?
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
      self.register_local_lambda(
        None,
        key,
        vars,
        params,
        params[result].1,
        params[result].0,
      )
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
  self.bind_lambda_inputs(template, inputs, ops)
}

///|
/// Calls are recorded from the leaves to the root. Operand indices name
/// the inputs first, then each call result in evaluation order. Repeated
/// calls share a signature but always have distinct result expressions.
priv struct LocalInvocation {
  inputs : ArrayView[Form]
  // The head and first parameter index of every returned lambda.
  layers : Array[(Form, Int32)]
  callbacks : Array[Bool]
  classes : Array[Int32]
  calls : Array[(Int32, Array[Int32])]
  references : Array[(Form, Int32)]
  direct : Set[String]
}

///|
fn local_invocation_plan(
  outer : ArrayView[Form],
  expr : Form,
) -> LocalInvocation? {
  // Solve one set of constraints across the captured and delayed inputs.
  // A shadowed outer input cannot occur in the final expression.
  let layers = []
  let mut body = expr
  let inputs = if body is List([Symbol("lambda"), ..]) {
    let all = outer.to_owned()
    while body
          is List(
            [
              Symbol("lambda") as head,
              List([Symbol("list"), .. params]),
              nested,
            ],
          ) {
      layers.push((head, all.length()))
      for param in params {
        all.push(param)
      }
      body = nested
    }
    all[:]
  } else {
    outer
  }
  let positions = Map([])
  for i, input in inputs {
    guard input is Symbol(id) && id != "_" else { return None }
    positions[id] = i
  }
  let callbacks = Array::make(inputs.length(), false)
  let values = Set([])
  let references = []
  let direct = Set([])
  let calls : Array[(Int32, Array[Int32])] = []
  let signatures : Array[Array[Int32]?] = Array::make(inputs.length(), None)
  // An input slot stands for its value type or its callback result type,
  // never both. Repeated calls equate corresponding argument types.
  let classes = Array::makei(inputs.length(), i => i)
  fn root(slot : Int32) -> Int32 {
    let mut i = slot
    while classes[i] != i {
      classes[i] = classes[classes[i]]
      i = classes[i]
    }
    i
  }
  fn argument_class(index : Int32) -> Int32 {
    if index < inputs.length() {
      root(index)
    } else {
      root(calls[index - inputs.length()].0)
    }
  }
  fn finish(i : Int32, slots : Array[Int32]) -> Int32? {
    if signatures[i] is Some(first) {
      guard first.length() == slots.length() else { return None }
      for j, arg in slots {
        classes[argument_class(arg)] = argument_class(first[j])
      }
    } else {
      signatures[i] = Some(slots)
    }
    let index = inputs.length() + calls.length()
    calls.push((i, slots))
    Some(index)
  }
  // A repeated callback can form an arbitrarily deep chain. Keep pending
  // calls on the work stack and finish each after its last argument.
  let pending : Array[(Int32, ArrayView[Form], Array[Int32])] = []
  let mut expr = body
  while true {
    let mut result = match expr {
      Symbol(id) => {
        guard positions.get(id) is Some(i) && !callbacks[i] else { return None }
        values.insert(i)
        references.push((expr, i))
        i
      }
      List([Symbol("apply"), Symbol(id) as target, .. args])
      | List([Symbol(id) as target, .. args]) => {
        guard positions.get(id) is Some(i) && !values.contains(i) else {
          return None
        }
        callbacks[i] = true
        references.push((target, i))
        if !(expr is List([Symbol("apply"), ..])) {
          direct.insert(id)
        }
        if !args.is_empty() {
          pending.push((i, args, []))
          expr = args[0]
          continue
        }
        guard finish(i, []) is Some(index) else { return None }
        index
      }
      _ => return None
    }
    while pending.pop() is Some((callback, args, slots)) {
      slots.push(result)
      if slots.length() < args.length() {
        pending.push((callback, args, slots))
        expr = args[slots.length()]
        break
      }
      guard finish(callback, slots) is Some(index) else { return None }
      result = index
    }
    if pending.is_empty() {
      break
    }
  }
  guard !calls.is_empty() &&
    callbacks.iter().filter(x => x).count() + values.length() == inputs.length() else {
    return None
  }
  for i in 0..<inputs.length() {
    classes[i] = root(i)
  }
  Some({ inputs, layers, callbacks, classes, calls, references, direct, })
}

///|
/// Assign variables to value inputs, then to callback results in evaluation
/// order. An inner result and its use in the enclosing call share a variable.
fn Scope::local_invocation(
  self : Scope,
  binder : Form,
  head : Form,
  plan : LocalInvocation,
  ops : Array[CheckedExpr],
) -> FunctionTemplate? raise CompileError {
  guard plan.direct.iter().all(id => self.valid_local_callee(id)) else {
    return None
  }
  let inputs = plan.inputs
  let names = Set([])
  let origins = []
  let variables = Array::make(inputs.length(), -1)
  fn assign(slot : Int32) -> Unit {
    let group = plan.classes[slot]
    if variables[group] < 0 {
      variables[group] = origins.length()
      origins.push(inputs[slot])
    }
  }
  let key = StringBuilder()
  key.write_string("[invoke \{inputs.length()}")
  for (_, start) in plan.layers {
    key.write_string(" /\{start}")
  }
  for i, input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
    if !plan.callbacks[i] {
      assign(i)
    }
  }
  for (callback, args) in plan.calls {
    assign(callback)
    key.write_string(" (\{callback}")
    for i in args {
      key.write_string(" \{i}")
    }
    key.write_string(")")
  }
  key.write_string("]")
  let key = key.to_string()
  let template = match self.registry.templates.get(key) {
    Some(t) => t
    None => {
      let vars = Array::makei(origins.length(), i => "T\{i}")
      let types = plan.classes.map(group => Symbol(vars[variables[group]]))
      let expressions = Array::makei(inputs.length(), i => Symbol("p\{i}"))
      let params = Array::makei(inputs.length(), i => (expressions[i], types[i]))
      for (callback, args) in plan.calls {
        let param = expressions[callback]
        if params[callback].1 is Symbol(_) {
          let signature = List(
            [Symbol("->"), ..args.map(i => types[i]), types[callback]],
          )
          params[callback] = (param, signature)
        }
        types.push(types[callback])
        expressions.push(
          List([Symbol("apply"), param, ..args.map(i => expressions[i])]),
        )
      }
      // Restore the lexical boundaries so the ordinary closure lowering
      // captures outer values and executes calls only at the final layer.
      let mut body = expressions.last().unwrap()
      let mut result = types.last().unwrap()
      let mut end = inputs.length()
      for (_, start) in plan.layers.rev_iter() {
        let inner = params[start:end]
        let binders = List([Symbol("list"), ..inner.map(p => List([p.0, p.1]))])
        body = List([Symbol("lambda"), binders, body])
        result = List([Symbol("->"), ..inner.map(p => p.1), result])
        end = start
      }
      let outer = if plan.layers.is_empty() {
        params
      } else {
        params[:end].to_owned()
      }
      self.register_local_lambda(None, key, vars, outer, result, body)
    }
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.local_signature(self, template)
    }
    for (token, i) in plan.references {
      probe.observe_binder(token, inputs[i])
      if physical_equal(probe.token, inputs[i]) ||
        physical_equal(probe.token, token) {
        probe.invocation_signature(self, template, plan, input=i)
      }
    }
    for (token, _) in plan.layers {
      if physical_equal(probe.token, token) {
        probe.invocation_signature(self, template, plan)
      }
    }
  }
  Some(self.bind_lambda_inputs(template, origins[:], ops))
}

///|
/// Walk the result signatures without requesting a concrete specialization.
fn TypeProbe::invocation_signature(
  self : TypeProbe,
  scope : Scope,
  template : FunctionTemplate,
  plan : LocalInvocation,
  input? : Int32,
) -> Unit {
  if input is Some(i) && i < template.params.length() {
    self.local_signature(scope, template, input=i)
    return
  }
  let mut result = template.result
  for (head, start) in plan.layers {
    guard result is List([Symbol("->"), .. parts]) else { return }
    let count = parts.length() - 1
    result = parts[count]
    if physical_equal(self.token, head) ||
      (input is Some(i) && i < start + count) {
      let params = Array::makei(count, i => (plan.inputs[start + i], parts[i]))
      let view = { ..template, params, result, }
      self.local_signature(scope, view, input?=input.map(i => i - start))
      return
    }
  }
}

///|
fn Scope::bind_lambda_inputs(
  self : Scope,
  template : FunctionTemplate,
  inputs : ArrayView[Form],
  ops : Array[CheckedExpr],
) -> FunctionTemplate {
  // Keep source names on the binding, never on the shared specialization.
  {
    ..template,
    lambda_binding: Some({
      copy_elements: None,
      source: LambdaInputs(inputs),
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  }
}

///|
priv struct PartialOwner {
  args : Array[Form]
  params : Array[String]
  site : ConstructorSlots
}

///|
/// Bind the written types in the enclosing scope before lifting a local lambda.
/// A nested annotation can contribute several independently inferred slots.
fn Scope::partial_owner(
  self : Scope,
  site : ConstructorSlots,
  written : ArrayView[Form],
) -> PartialOwner raise CompileError {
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
/// The caller checks visibility before looking up the shared template.
/// Its generated body needs the same access when specialized later.
fn Scope::register_local_lambda(
  self : Scope,
  owner : String?,
  key : String,
  type_params : Array[String],
  params : Array[(Form, Form)],
  result : Form,
  body : Form,
) -> FunctionTemplate {
  let template : FunctionTemplate = {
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
    body,
  }
  if owner is Some(name) &&
    self.registry.privacy.opaque_owners.get(name) is Some(module_name) {
    self.registry.privacy.function_owners[key] = module_name
  }
  self.registry.templates[key] = template
  template
}

///|
/// Reuse the generated code while keeping holes and callback identity
/// specific to the source binding.
fn Scope::bind_partial_lambda(
  self : Scope,
  template : FunctionTemplate,
  view : PartialOwner,
  ops : Array[CheckedExpr],
  copy_elements~ : (Form, Form)? = None,
) -> FunctionTemplate {
  if self.registry.probe is Some(_) && view.site.written is Some(holes) {
    for i, hole in holes {
      self.registry.observe_type(hole, Rigid(view.params[i]))
    }
  }
  {
    ..template,
    lambda_binding: Some({
      copy_elements,
      source: NominalOwner(view.site),
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  }
}

///|
/// Derive the public signature in lambda order, then emit the ordinary
/// array operation in operand order. The call evaluates each input once.
fn Scope::local_array_operation(
  self : Scope,
  binder : Form,
  head : Form,
  op : String,
  args : ArrayView[Form],
  inputs : Array[Form],
  annotation : Form,
  source_pattern : Form?,
  order : Array[ArrayLambdaSlot],
  ops : Array[CheckedExpr],
) -> FunctionTemplate? raise CompileError {
  guard annotation is List([Symbol(name), .. written]) else { return None }
  let labels = if name == "array/T" {
    ["Element"]
  } else if self.records.aliases.get(name) is Some(definition) {
    definition.params
  } else {
    return None
  }
  guard labels.length() == written.length() else {
    raise WrongArity(name, labels.length())
  }
  let names = Set([])
  for input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
  }
  // An independent source can be narrower than the destination. Give
  // its element a fresh parameter without widening the mutable array.
  guard order[0] is Input(first) else { return None }
  let separate = op == "array/copy" && args[0] != args[2]
  let patterns = if separate {
    [..written, source_pattern.unwrap_or(Symbol("_"))][:]
  } else {
    written
  }
  let view = self.partial_owner(
    {
      head: inputs[first],
      params: if separate {
        [..labels, "Source"]
      } else {
        labels
      },
      written: Some(patterns),
      projection: None,
    },
    patterns,
  )
  let receiver : Form = List([Symbol(name), ..view.args[:written.length()]])
  guard self.records.expand_outer_aliases(receiver, view.params)
    is List([Symbol("array/T"), element]) else {
    return None
  }
  let source = if separate { view.args[written.length()] } else { element }
  let slots = order
    .map(slot => {
      match slot {
        Input(i) => "p\{i}"
        FixedIndex(i) => "i\{i}"
      }
    })
    .join(" ")
  let source_key = if separate { " " + item_pattern(source) } else { "" }
  let key = "[" +
    op +
    " " +
    item_pattern(receiver) +
    source_key +
    " " +
    slots +
    "]"
  let template = match self.registry.templates.get(key) {
    Some(t) => t
    None => {
      let params = Array::make(inputs.length(), (Null, Null))
      let body : Array[Form] = [Symbol(op)]
      // A literal writes the element annotation before its values. All
      // inputs share that type, even when repeated or reordered.
      if op == "array/literal" {
        body.push(element)
      }
      for slot, operand in order {
        guard operand is Input(i) else {
          body.push(args[slot])
          continue
        }
        let param : Form = Symbol("p\{i}")
        let ty = match slot {
          _ if op == "array/literal" => element
          0 if op == "array/repeat" => element
          0 => receiver
          2 if separate => List([Symbol("array/T"), source])
          2 if op == "array/copy" => receiver
          2 => element
          _ => Symbol("i32/T")
        }
        params[i] = (param, ty)
        body.push(param)
      }
      let result = match op {
        "array/literal" | "array/repeat" => receiver
        "array/length" => Symbol("i32/T")
        "array/get" => element
        _ => Symbol("unit/T")
      }
      self.register_local_lambda(
        None,
        key,
        view.params,
        params,
        result,
        List(body),
      )
    }
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.local_signature(self, template)
    }
    for slot, operand in order {
      guard operand is Input(i) else { continue }
      probe.observe_binder(args[slot], inputs[i])
      if physical_equal(probe.token, inputs[i]) ||
        physical_equal(probe.token, args[slot]) {
        probe.local_signature(self, template, input=i)
      }
    }
  }
  let copy_elements = if separate { Some((source, element)) } else { None }
  Some(self.bind_partial_lambda(template, view, ops, copy_elements~))
}

///|
/// Lift a field access only when the receiver annotation identifies a record.
/// The generated function performs the ordinary field operation on every call.
fn Scope::local_field_access(
  self : Scope,
  binder : Form,
  head : Form,
  input : Form,
  annotation : Form,
  obj : Form,
  field : Form,
  setter : SetterValue?,
  ops : Array[CheckedExpr],
) -> FunctionTemplate? raise CompileError {
  guard annotation is List([Symbol(name), .. written]) &&
    (
      self.records.templates.contains(name) ||
      self.records.aliases.contains(name)
    ) &&
    self.constructor_head(input, annotation) is Some((owner, Some(site))) &&
    self.records.templates.get(owner) is Some(record) &&
    record.is_record &&
    field is Symbol(label) else {
    return None
  }
  let names = Set([])
  check_parameter_binder(input, names, self.registry.documents)
  if setter is Some(value) {
    check_parameter_binder(value.binder, names, self.registry.documents)
  }
  self.check_record_owner(owner)
  let indices = Map([])
  for i, entry in record.members {
    indices[entry.label] = i
  }
  let index = self.field_index(indices, owner, label, field)
  let view = self.partial_owner(site, written)
  let receiver : Form = List([Symbol(name), ..view.args])
  let operation = match setter {
    None => "get"
    Some(value) => {
      if !record.members[index].writable {
        raise self.immutable_field(field, name, label)
      }
      "set \{value.index}"
    }
  }
  let key = "[" + operation + " " + item_pattern(receiver) + " " + label + "]"
  let template = match self.registry.templates.get(key) {
    Some(template) => template
    None => {
      // The input keeps the alias, while the field belongs to its expansion.
      guard self.records.expand_outer_aliases(receiver, view.params)
        is List([_, .. args]) else {
        return None
      }
      let stored = self.records.substitute_type(
        record.members[index].annotations[0],
        record.params,
        args,
        view.params,
      )
      let param : Form = Symbol("item")
      let (params, result, body) = match setter {
        None =>
          (
            [(param, receiver)],
            stored,
            List([Symbol("get"), param, Symbol(label)]),
          )
        Some(value) => {
          let arg : Form = Symbol("value")
          let params = if value.index == 0 {
            [(arg, stored), (param, receiver)]
          } else {
            [(param, receiver), (arg, stored)]
          }
          (
            params,
            Symbol("unit/T"),
            List([Symbol("set"), param, Symbol(label), arg]),
          )
        }
      }
      self.register_local_lambda(
        Some(owner),
        key,
        view.params,
        params,
        result,
        body,
      )
    }
  }
  if self.registry.probe is Some(probe) {
    probe.observe_binder(obj, input)
    probe.observe_field_definition(field, record.declarations[index])
    if setter is Some(value) {
      probe.observe_binder(value.reference, value.binder)
    }
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.local_signature(self, template)
    } else if physical_equal(probe.token, input) ||
      physical_equal(probe.token, obj) {
      let slot = if setter is Some({ index: 0, .. }) { 1 } else { 0 }
      probe.local_signature(self, template, input=slot)
    } else if setter is Some(value) {
      if physical_equal(probe.token, value.binder) ||
        physical_equal(probe.token, value.reference) ||
        physical_equal(probe.token, field) {
        probe.local_signature(self, template, input=value.index)
      }
    } else if physical_equal(probe.token, field) {
      probe.local_signature(
        self,
        { ..template, params: [(field, template.result)], },
        input=0,
      )
    }
  }
  Some(self.bind_partial_lambda(template, view, ops))
}

///|
/// Solve equalities imposed by repeated uses before inferring individual
/// calls. For example, duplicating x into (Pair A B) gives (Pair A A).
/// Fall back to ordinary lambda checking for incompatible annotations.
fn TypeEnv::input_substitutions(
  self : TypeEnv,
  params : Array[String],
  payload : Array[Form],
  order : Array[Int32],
  previous~ : Map[String, Form] = Map([]),
) -> Map[String, Form]? raise CompileError {
  let links = previous.copy()
  fn resolve(form : Form) -> Form {
    match form {
      Symbol(id) if links.get(id) is Some(bound) => resolve(bound)
      List([head, .. parts]) => List([head, ..parts.map(resolve)])
      _ => form
    }
  }
  fn unify(left : Form, right : Form) -> Bool raise CompileError {
    let a = self.expand_outer_aliases(resolve(left), params)
    let b = self.expand_outer_aliases(resolve(right), params)
    if a == b {
      return true
    }
    match (a, b) {
      (term, Symbol(id)) if params.contains(id) => {
        guard !term.mentions_receiver_param([id]) else { return false }
        links[id] = term
        true
      }
      (Symbol(id), _) if params.contains(id) => unify(b, a)
      (List([h, .. xs]), List([k, .. ys])) if h == k &&
        h != Symbol("type/of") &&
        xs.length() == ys.length() => {
        for i, x in xs {
          guard unify(x, ys[i]) else { return false }
        }
        true
      }
      _ => false
    }
  }
  let first = Map([])
  for slot, i in order {
    if first.get(i) is Some(previous) {
      guard unify(previous, payload[slot]) else { return None }
    } else {
      first[i] = payload[slot]
    }
  }
  for id in params {
    if links.contains(id) {
      links[id] = resolve(Symbol(id))
    }
  }
  Some(links)
}

///|
/// Construct a closed generic function with one parameter per caller input.
fn Scope::local_constructor(
  self : Scope,
  binder : Form,
  head : Form,
  inputs : ArrayView[Form],
  construction : Form,
  target : LambdaConstructor,
  args : ArrayView[Form],
  order : Array[Int32],
  ops : Array[CheckedExpr],
) -> FunctionTemplate? raise CompileError {
  // Access checks use the underlying declaration. Inference and the
  // specialization key must retain the alias's own parameter order.
  guard construction is List([keyword, annotation, ..]) else { return None }
  let spelling = match annotation {
    Symbol(name) if name != "_" && !self.decl.bindings.contains(name) => name
    List([Symbol(name), ..]) => name
    _ => return None
  }
  guard self.constructor_head(keyword, annotation) is Some((owner, site)) &&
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
      Some(self.partial_owner(slots, args))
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
    | CaseReference(Symbol(label) as token) if !nominal.is_record => {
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
  // The expected result can supply parameters missing from the payloads,
  // including omitted optional fields. Keep diagnostics at this constructor
  // even if a different binding has already created the same template.
  let anchor : ConstructorSlots = match partial {
    Some(view) => view.site
    None =>
      { head: keyword, params: type_params, written: None, projection: None, }
  }
  let order = if target is CaseReference(_) {
    Array::makei(payload.length(), i => i)
  } else {
    guard payload.length() == order.length() else { return None }
    match written {
      Some(indices) => indices.map(pair => order[pair.1])
      None => order
    }
  }
  let names = Set([])
  for input in inputs {
    check_parameter_binder(input, names, self.registry.documents)
  }
  let arity = if target is CaseReference(_) {
    order.length()
  } else {
    inputs.length()
  }
  let links = if order.length() > arity {
    guard self.records.input_substitutions(type_params, payload, order)
      is Some(links) else {
      return None
    }
    links
  } else {
    Map([])
  }
  let open_slots = []
  let replacements = []
  for i, name in type_params {
    if links.get(name) is Some(bound) {
      replacements.push(bound)
    } else {
      open_slots.push(i)
      replacements.push(Symbol(name))
    }
  }
  let remaining = open_slots.map(i => type_params[i])
  fn specialize(form : Form) -> Form raise CompileError {
    if links.is_empty() {
      form
    } else {
      self.records.substitute_type(
        form,
        type_params,
        replacements[:],
        remaining,
      )
    }
  }
  if anchor.written is Some(holes) && self.registry.probe is Some(probe) {
    for i, hole in holes {
      if physical_equal(probe.token, hole) {
        let bindings = self.records.symbolic_bindings(remaining, [])
        self.registry.observe_type(
          hole,
          self.records.resolve_type(replacements[i], bindings),
        )
      }
    }
  }
  let anchor = if links.is_empty() {
    anchor
  } else {
    {
      ..anchor,
      params: open_slots.map(i => anchor.params[i]),
      written: anchor.written.map(tokens => open_slots.map(i => tokens[i])[:]),
    }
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
      let params = Array::makei(arity, i => (Symbol("p\{i}"), Null))
      let arguments = match partial {
        Some(view) => view.args.map(specialize)
        None => replacements
      }
      let result : Form = List([Symbol(spelling), ..arguments])
      let body : Array[Form] = match target {
        CaseLambda(Symbol(label)) | CaseReference(Symbol(label)) =>
          [Symbol("variant"), result, Symbol(label)]
        _ => [Symbol("new"), result]
      }
      // Keep named construction when defaults are present. The ordinary
      // checker then inserts defaults and wraps optional payloads per call.
      let fields : Array[Form] = []
      for slot, i in order {
        let name = params[i].0
        params[i] = (name, specialize(payload[slot]))
        if written is Some(indices) && !nominal.defaults.is_empty() {
          fields.push(Symbol(nominal.members[indices[slot].0].label))
          fields.push(name)
        } else {
          body.push(name)
        }
      }
      if written is Some(_) && !nominal.defaults.is_empty() {
        // An empty field list still asks for defaults at each invocation.
        body.push(List([Keyword("fields"), ..fields]))
      }
      self.register_local_lambda(
        Some(owner),
        key,
        remaining,
        params,
        result,
        List(body),
      )
    }
  }
  if self.registry.probe is Some(probe) {
    if physical_equal(probe.token, binder) || physical_equal(probe.token, head) {
      probe.local_signature(self, template)
    }
    if target is (CaseLambda(token) | CaseReference(token)) &&
      physical_equal(probe.token, token) {
      // The case signature follows the declaration, even for a reordered lambda.
      let original = { ..template, params: order.map(i => template.params[i]), }
      probe.local_signature(self, original)
    }
    // A case reference has a signature but no written lambda inputs.
    for slot, i in order {
      if inputs.is_empty() {
        break
      }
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
          let stored = specialize(
            project(nominal.members[field_index].annotations[0]),
          )
          let view = { ..template, params: [(field, stored)], }
          probe.local_signature(self, view, input=0)
        }
        probe.observe_field_definition(field, nominal.declarations[field_index])
      }
      if physical_equal(probe.token, inputs[i]) ||
        physical_equal(probe.token, args[source]) {
        probe.local_signature(self, template, input=i)
      }
    }
  }
  Some({
    ..template,
    lambda_binding: Some({
      copy_elements: None,
      source: NominalOwner(anchor),
      frame: self.extra_locals,
      ops,
      slots: Map([]),
    }),
  })
}

///|
priv struct LocalLambdaUse {
  mut calls : Int32
  mut escapes : Bool
}

///|
priv enum CallbackReceiver {
  Declared(FunctionTemplate)
  Closure(Int32)
  LocalInvoker(Array[Bool])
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
/// Only a known function parameter supplies a callback context. A bare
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
    LocalInvoker(slots) =>
      return args.length() == slots.length() && slots[index]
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
  let forwards : Array[(LocalLambdaUse, LocalLambdaUse)] = []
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
    let mut receiver = None
    if binder is Symbol(name) &&
      name != "_" &&
      init.local_lambda_body() is Some(candidate) {
      // Count the call to an earlier binding before its name can be hidden.
      let usage = LocalLambdaUse::{ calls: 0, escapes: false, }
      if candidate is Invocation(plan) &&
        plan.direct.iter().all(id => self.valid_local_callee(id)) {
        let slots = match plan.layers.get(0) {
          Some((_, start)) => plan.callbacks[:start].to_owned()
          None => plan.callbacks
        }
        receiver = Some(LocalInvoker(slots))
      } else if candidate is Forward(target, args, direct) {
        inspect(init)
        if target is Symbol(id) &&
          active.get(id) is Some(previous) &&
          init is List([_, List([Symbol("list"), .. params]), _]) &&
          lambda_sources(params, args) is Some(order) {
          forwards.push((usage, previous))
          // Follow the callback through a permutation, provided the same
          // input isn't also passed to an unconstrained value slot.
          if (!direct || self.valid_local_callee(id)) &&
            bound.get(id) is Some(Some(LocalInvoker(slots))) &&
            args.length() == slots.length() {
            let mapped = Array::make(params.length(), true)
            for slot, i in order {
              if !slots[slot] {
                mapped[i] = false
              }
            }
            receiver = Some(LocalInvoker(mapped))
          }
        }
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
      pattern_names(binder.binding_target().0, name => bound[name] = receiver)
    }
    position += 1
    tail = body
  }
  inspect(tail)
  // A single forwarding site can call its target at several types.
  // Walk backwards so chains propagate demand without recounting aliases.
  for (caller, target) in forwards.rev_iter() {
    if !caller.escapes && caller.calls > 1 && target.calls == 1 {
      target.calls = 2
    }
  }
  uses
}
