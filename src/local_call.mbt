///|
priv struct LocalCall {
  head : Form
  callee : Form
  args : ArrayView[Form]
  leading : Int32
  // In reverse binding order, from the call back to the definition.
  aliases : Array[(Form, Form)]
}

///|
// Pattern names hide outer bindings in both the guard and body, even
// when the subject type is not yet known. Labels are not binders.
fn pattern_names(pattern : Form, bind : (String) -> Unit) -> Unit {
  let pending = [pattern]
  while pending.pop() is Some(part) {
    match part {
      Symbol(name) if name != "_" => bind(name)
      List([Keyword("is"), _, binder]) => pending.push(binder)
      List([Symbol("map"), .. fields]) => {
        let mut i = 0
        while i < fields.length() {
          let (label, child, next) = pattern_field(fields, i) catch {
            _ => break
          }
          if child is Keyword(_) {
            bind(label)
          } else {
            pending.push(child)
          }
          i = next
        }
      }
      List([_, .. children]) =>
        for child in children {
          pending.push(child)
        }
      _ => ()
    }
  }
}

///|
fn Form::binding_target(self : Form) -> (Form, Form?) {
  if self.is_binding_pattern() {
    return (self, None)
  }
  match self {
    List([binder, annotation]) => (binder, Some(annotation))
    _ => (self, None)
  }
}

///|
priv enum MentionTask {
  Scan(Form)
  Enter(Form)
  Leave(Form)
}

///|
// Use a count per name so a long let/* chain needs no scope copies.
// Some source paths expand let/* during name resolution, others at checking.
fn visit_mentions(
  forms : Array[Form],
  visit : (String) -> Unit,
  called? : (String, Bool) -> Unit,
  callback? : (Form, ArrayView[Form], Int32, String, Bool) -> Bool,
) -> Unit {
  let tasks : Array[MentionTask] = []
  let hidden : Map[String, Int32] = Map([])
  while forms.pop() is Some(form) {
    tasks.push(Scan(form))
  }
  while tasks.pop() is Some(task) {
    match task {
      Enter(pattern) =>
        pattern_names(pattern, name => {
          hidden[name] = hidden.get(name).unwrap_or(0) + 1
        })
      Leave(pattern) =>
        pattern_names(pattern, name => hidden[name] = hidden[name] - 1)
      Scan(Symbol(id) | Keyword(id)) =>
        if hidden.get(id).unwrap_or(0) == 0 {
          visit(id)
        }
      Scan(List([Symbol("let/*") as head, .. args])) => {
        let nested = expand_let_sequence(head, args, None) catch {
          _ => continue
        }
        tasks.push(Scan(nested))
      }
      Scan(List([Symbol("let"), binder, init, body])) => {
        let (pattern, _) = binder.binding_target()
        tasks.push(Leave(pattern))
        tasks.push(Scan(body))
        tasks.push(Enter(pattern))
        tasks.push(Scan(init))
      }
      Scan(List([Symbol("match"), subject, .. cases])) => {
        tasks.push(Scan(subject))
        for arm in cases {
          let (pattern, guard_form, body) = match_arm_parts(arm) catch {
            _ => continue
          }
          tasks.push(Leave(pattern))
          tasks.push(Scan(body))
          if guard_form is Some((_, condition)) {
            tasks.push(Scan(condition))
          }
          tasks.push(Enter(pattern))
        }
      }
      Scan(List([Symbol("lambda"), List([Symbol("list"), .. inputs]), .. rest])) if called
        is Some(_) &&
        !rest.is_empty() => {
        for input in inputs {
          tasks.push(Leave(input.binding_target().0))
        }
        tasks.push(Scan(rest[rest.length() - 1]))
        for input in inputs {
          tasks.push(Enter(input.binding_target().0))
        }
      }
      Scan(List([Symbol("apply"), Symbol(id) as head, .. args]) as expr)
      | Scan(List([Symbol(id) as head, .. args]) as expr) if called
        is Some(call) => {
        let direct = !(expr is List([Symbol("apply"), Symbol(_), ..]))
        let visible = hidden.get(id).unwrap_or(0) == 0
        if visible {
          // A positional wrapper cannot expose its target's argument labels.
          if direct && args.any(arg => arg is Keyword(_)) {
            visit(id)
          } else {
            call(id, direct)
          }
        }
        for i, arg in args {
          if visible &&
            callback is Some(accept) &&
            arg is Symbol(name) &&
            hidden.get(name).unwrap_or(0) == 0 &&
            accept(head, args, i, name, direct) {
            continue
          }
          tasks.push(Scan(arg))
        }
      }
      Scan(List(children)) =>
        for child in children {
          tasks.push(Scan(child))
        }
      _ => ()
    }
  }
}

///|
/// Work back from the final call. Each direct alias consumes exactly one
/// use of its source. Other mentions, including field shorthand, rule out
/// inference until a shadowing binder separates the two scopes.
fn single_chain_call(chain : Form) -> (Form, LocalCall)? {
  let bindings = []
  let mut tail = chain
  while tail is List([Symbol("let"), binder, init, body]) {
    bindings.push((binder, init))
    tail = body
  }
  let (head, callee, args, leading) = match tail {
    List([Symbol("apply") as head, Symbol(_) as callee, .. args]) =>
      (head, callee, args, 1)
    List([Symbol(_) as head, .. args]) => (head, head, args, 0)
    _ => return None
  }
  guard callee is Symbol(name) else { return None }
  // A call to an outer function cannot inline a binding from this chain.
  // Avoid counting uses across potentially large arguments in that case.
  guard bindings.any(pair => {
    match pair.0 {
      Symbol(id) | List([Symbol(id), _]) => id == name
      _ => false
    }
  }) else {
    return None
  }
  let mut target = name
  let aliases = []
  let other : Set[String] = Set([])
  let pending = args.to_owned()
  while bindings.pop() is Some((binder, init)) {
    visit_mentions(pending, id => other.insert(id))
    match binder {
      Symbol(id) | List([Symbol(id), _]) if !binder.is_binding_pattern() => {
        if id == target {
          guard id != "_" && !other.contains(id) else { return None }
          if init is Symbol(source) {
            aliases.push((binder, init))
            target = source
            continue
          }
          return Some((binder, { head, callee, args, leading, aliases, }))
        }
        other.remove(id)
      }
      _ => pending.push(binder)
    }
    pending.push(init)
  }
  None
}

///|
priv struct ImmediateContext {
  probe_name : Bool
  annotations : Array[(Form, String?)]
  slots : ArrayView[Form]
}

///|
fn Form::needs_lambda_input(self : Form) -> Bool {
  self is Symbol(_) ||
  self.is_binding_pattern() ||
  self.partial_lambda_input() is Some(_)
}

///|
/// Borrow input evidence only for a lambda whose signature is incomplete.
/// Retain the original annotation for final unification, including alias
/// parameters which disappear when expanding the function signature.
fn Scope::immediate_context(
  self : Scope,
  forms : ArrayView[Form],
  annotation : PartialAnnotation?,
  probe_name~ : Bool = false,
  aliases~ : ArrayView[(Form, Form)] = [],
) -> ImmediateContext? raise CompileError {
  guard forms is [List([Symbol("list"), .. args]), ..] &&
    args.iter().any(p => p.needs_lambda_input()) else {
    return None
  }
  let annotations = []
  let mut slots : ArrayView[Form] = []
  if annotation is Some(a) {
    annotations.push((a.slot, a.binder))
    let params = self.partial_params()
    self.records.validate_annotation(a.slot, params)
    match self.records.expand_outer_aliases(a.slot, params) {
      Symbol("_") => ()
      List([Symbol("->"), .. parts]) if parts.length() == args.length() + 1 &&
        parts[:args.length()].iter().any(t => t.first_type_hole() is Some(_)) =>
        slots = parts
      _ => return None
    }
  }
  // Merge evidence in definition order. The written slots remain separate
  // for checking every constraint and answering queries at original tokens.
  for i = aliases.length() - 1; i >= 0; i = i - 1 {
    guard aliases[i].0 is List([Symbol(name) as token, slot]) else { continue }
    let params = self.partial_params()
    self.records.validate_annotation(slot, params)
    annotations.push((slot, Some(name)))
    match self.records.expand_outer_aliases(slot, params) {
      List([Symbol("->"), .. parts]) => {
        if parts.length() != args.length() + 1 {
          let expected = parts.length() - 1
          if source_token_position(self.registry.documents, token)
            is Some((file, line, column)) {
            raise LambdaArityAt(file, line, column, expected, args.length())
          }
          raise WrongArity("lambda", expected)
        }
        if slots.is_empty() {
          slots = parts
        } else {
          let merged = []
          for j, part in parts {
            merged.push(self.combine_type_hints(slots[j], part))
          }
          slots = merged[:]
        }
      }
      _ => ()
    }
  }
  Some({ probe_name, annotations, slots, })
}

///|
fn Scope::local_lambda_call(
  self : Scope,
  binder : Form,
  init : Form,
  call : LocalCall,
  hint : ValueType?,
) -> CheckStep? raise CompileError {
  guard init is List([Symbol("lambda") as token, .. forms]) else { return None }
  // Inferring each argument in isolation loses the connection between
  // callback slots. Let the invocation template supply these constraints.
  if binder is Symbol(_) &&
    call.aliases.all(pair => pair.0 is Symbol(_)) &&
    init.local_lambda_body() is Some(Invocation(_)) {
    return None
  }
  let (name, id, annotation) = match binder {
    Symbol(name) => (name, binder, None)
    List([Symbol(name) as id, slot]) if !binder.is_binding_pattern() &&
      slot.first_type_hole() is Some(first) =>
      (name, id, Some(PartialAnnotation::{ slot, first, binder: Some(name), }))
    _ => return None
  }
  let probe_name = match self.registry.probe {
    None => false
    Some(probe) => {
      fn selected(token : Form) -> Bool {
        physical_equal(probe.token, token)
      }
      selected(id) ||
      selected(call.callee) ||
      call.aliases.any(pair => {
        let binding = match pair.0 {
          List([token, _]) => token
          token => token
        }
        selected(binding) || selected(pair.1)
      })
    }
  }
  guard name != "_" &&
    self.immediate_context(
      forms,
      annotation,
      probe_name~,
      aliases=call.aliases[:],
    )
    is Some(context) else {
    return None
  }
  // A special form or primitive need not refer to the same-named local.
  if call.leading == 0 {
    guard call.callee is Symbol(written) else { return None }
    let resolved = self.visible_call_name(written).unwrap_or(written)
    validate_function_name(resolved) catch {
      _ => return None
    }
  }
  // This optimization skips the normal binding and lookup steps. Trace
  // each use to its immediate binder in the same backwards order as the call.
  if self.registry.probe is Some(probe) {
    let mut reference = call.callee
    for (binding, init) in call.aliases {
      let token = match binding {
        List([token, _]) => token
        _ => binding
      }
      probe.observe_binder(reference, token)
      reference = init
    }
    probe.observe_binder(reference, id)
  }
  Some(
    self.immediate_apply(
      call.head,
      token,
      forms,
      call.args,
      hint,
      leading=call.leading,
      immediate=Some(context),
    ),
  )
}

///|
/// A merged slot may originate on either side of the binding. Blame the
/// original underscore, including when an alias reorders its parameters.
fn Scope::missing_call_input(
  self : Scope,
  call : ImmediateApply,
  hole : Form,
) -> CompileError {
  if call.immediate is Some({ annotations, .. }) {
    fn contains(slot : Form) -> Bool {
      match slot {
        List(parts) => parts.any(contains)
        _ => physical_equal(slot, hole)
      }
    }
    for (slot, binder) in annotations {
      if contains(slot) {
        return self.missing_annotation({ slot, first: hole, binder, }, hole)
      }
    }
  }
  self.missing_lambda_input(hole)
}

///|
/// Move the checked body to the caller's frame. The environment occupied
/// slot zero. Each capture already has an initializer in the caller's
/// index space. Never remap that initializer a second time.
fn Scope::inline_local_call(
  self : Scope,
  index : Int32,
  args : Array[CheckedExpr],
) -> CheckedExpr {
  let def = self.records.lambdas[index]
  let (signature, body) = def.code.unwrap()
  let parts = self.records.signatures[signature]
  let first = self.param_count + self.extra_locals.length()
  for i in 0..<args.length() {
    self.extra_locals.push(parts[i])
  }
  self.extra_locals.append(def.locals)
  fn relocate(slot : Int32) -> Int32 {
    first + slot - 1
  }
  let mut local_exit = false
  let work = [(body, false)]
  let done : Array[CheckedExpr] = []
  while work.pop() is Some((expr, visited)) {
    if expr.op is CaptureGet(_, slot) {
      done.push({ ..slot.initializer, ty: expr.ty, })
      continue
    }
    // Visit the last operand first, so popping reconstructs source order.
    if !visited && (!expr.operands.is_empty() || expr.op is HandleSuspension(_)) {
      work.push((expr, true))
      // Rebuild handler bodies before the ordinary operands below.
      if expr.op is HandleSuspension(arms) {
        for arm in arms {
          work.push((arm.body, false))
        }
      }
      for child in expr.operands {
        work.push((child, false))
      }
      continue
    }
    let op = match expr.op {
      LocalGet(slot) => Instruction::LocalGet(relocate(slot))
      LiteralGet(slot, value) => LiteralGet(relocate(slot), value)
      LocalSet(slot) => LocalSet(relocate(slot))
      BindNativeResults(slots) =>
        BindNativeResults(slots.map(slot => slot.map(relocate)))
      BindBlockResults(depth, slots) =>
        BindBlockResults(depth, slots.map(slot => (relocate(slot.0), slot.1)))
      LocalTee(slot) => LocalTee(relocate(slot))
      ArrayLiteral(heap, ChunkedItems(slot)) =>
        ArrayLiteral(heap, ChunkedItems(relocate(slot)))
      ReturnValue | Plain("return") => {
        local_exit = true
        InlineExit
      }
      TaggedCatch(arms) =>
        TaggedCatch(arms.map(arm => { ..arm, slots: arm.slots.map(relocate), }))
      HandleSuspension(arms) =>
        HandleSuspension(
          arms.map(arm => {
            ..arm,
            slots: arm.slots.map(relocate),
            body: done.pop().unwrap(),
          }),
        )
      other => other
    }
    done.push({
      ty: expr.ty,
      op,
      operands: expr.operands.map(_ => done.pop().unwrap()),
    })
  }
  inline_lambda_body(done.pop().unwrap(), args, first, local_exit)
}

///|
priv struct LocalCallbackHint {
  binder : Form
  pattern : Form
  params : Array[String]
  known : Map[String, ValueType]
}

///|
priv enum SiblingEvidence {
  // The lambda under inference and its aliases have no known type yet.
  LambdaTarget
  // A later lambda may declare a callback parameter before its own
  // result is known. Do not check its body or allocate captures here.
  LambdaInputs(ArrayView[Form])
  Known(ValueType)
  Annotation(Form)
  ArrayOfLiteral(ValueType)
  GenericResult(SiblingCall)
}

///|
priv enum SiblingConstructor {
  CaseSite(VariantCall)
  RecordSite(Form, Form, ArrayView[Form])
}

///|
priv enum SiblingTarget {
  ArmResult((Form, Array[String])?)
  BranchResult(Form, ValueType?, Bool, (Form, Array[String])?)
  FunctionResult(FunctionTemplate, ArrayView[Form]?, Array[(Int32, String?)?]?)
  ConstructorResult(SiblingConstructor, Map[String, Map[String, ValueType]])
}

///|
// Inputs only refer to earlier bindings. Cache misses too, since multiple
// arguments may point to the same chain of initializers.
priv struct SiblingCall {
  target : SiblingTarget
  inputs : Array[(Int32, SiblingEvidence)]
  mut result : ValueType??
}

///|
fn Scope::resolved_evidence(
  self : Scope,
  evidence : SiblingEvidence,
) -> ValueType? raise CompileError {
  match evidence {
    LambdaTarget | LambdaInputs(_) => None
    Known(ty) => Some(ty)
    ArrayOfLiteral(element) => Some(self.records.array_type(element))
    Annotation(form) =>
      Some(self.records.resolve_type(form, self.decl.bindings))
    GenericResult(call) => call.result.unwrap_or(None)
  }
}

///|
fn Scope::predict_sibling(
  self : Scope,
  call : SiblingCall,
) -> ValueType? raise CompileError {
  fn infer(
    params : Array[String],
    initial : Map[String, ValueType],
    pattern_at : (Int32) -> Form,
  ) -> Map[String, ValueType] raise CompileError {
    let mut known = initial
    for (i, input) in call.inputs {
      let pattern = pattern_at(i)
      // Leave conflicts with an earlier argument to the ordinary checker.
      guard !pattern.parameters_bound(params, known) &&
        self.resolved_evidence(input) is Some(ty) else {
        continue
      }
      let trial = known.copy()
      self.records.unify_argument(pattern, ty, params, trial) catch {
        _ => continue
      }
      known = trial
    }
    known
  }
  match call.target {
    ArmResult(_) => {
      let mut result = None
      for (_, input) in call.inputs {
        guard self.resolved_evidence(input) is Some(ty) && !(ty is Never(_)) else {
          continue
        }
        result = match result {
          None => Some(ty)
          Some(previous) =>
            Some(join_results(previous, ty)) catch {
              // The real match checks coverage and guards before joining
              // bodies. Retain a hint so those diagnostics are not masked.
              TypeMismatch(_, _) => return Some(previous)
              err => raise err
            }
        }
      }
      result
    }
    BranchResult(head, condition, definite, _) => {
      let eager = head is Symbol("select")
      if !eager && condition is Some(ty) {
        self.require_operand_type(head, 0, ty, BoolType)
      }
      let mut result = None
      for (_, input) in call.inputs {
        guard self.resolved_evidence(input) is Some(ty) && !(ty is Never(_)) else {
          continue
        }
        if result is Some(first) {
          // With computed operands the condition or an earlier expression
          // may fail first. Keep a hint and let normal checking report the
          // first error in source order, just as for match arms.
          if definite {
            let index = if eager { 1 } else { 2 }
            return Some(self.registry.join_operands(head, index, first, ty))
          }
          return Some(join_results(first, ty)) catch {
            TypeMismatch(_, _) => Some(first)
            err => raise err
          }
        }
        result = Some(ty)
      }
      result
    }
    FunctionResult(template, explicit, positions) => {
      let initial = Map([])
      self.bind_call_types(template, template.keyword, explicit, initial)
      let known = infer(template.type_params, initial, i => {
        template.argument_pattern(i, positions)
      })
      self.records.infer_item_parameters(template, known)
      self.records.argument_hint(template.result, template.type_params, known)
    }
    ConstructorResult(site, partial) => {
      // Prepare only the signature. The ordinary checker still evaluates
      // the operands and owns diagnostics and type queries.
      let step = match site {
        CaseSite(call) => self.make_variant(call, hint=None)
        RecordSite(head, annotation, args) =>
          self.make_record(head, annotation, args, hint=None)
      }
      guard step is Construct(ctor) else { return None }
      match ctor.types {
        Known(ty, _) => Some(ty)
        Infer(owner, template, fields, bindings) => {
          let known = infer(template.params, bindings, i => {
            // Reordered patterns already follow source order. Otherwise
            // use the declaration index to skip omitted defaults.
            if ctor.field_order is None &&
              ctor.target is NamedRecordTarget(_, order) {
              fields[order[i]]
            } else {
              fields[i]
            }
          })
          if ctor.slots is Some(slots) {
            self.records.project_constructor(slots, template, known)
          }
          // Ok can determine the input of result/map even when its
          // error type will only come from the surrounding result.
          if known.length() < template.params.length() {
            partial[owner] = known
            return None
          }
          let types = self.constructor_type_arguments(
            ctor.slots,
            template,
            known,
          )
          Some(self.records.instantiate_nominal(owner, template, types))
        }
      }
    }
  }
}

///|
// Delay type registration until a callback needs this sibling. Walk the
// dependencies iteratively so long let/* chains do not consume the stack.
fn Scope::evidence_type(
  self : Scope,
  evidence : SiblingEvidence,
) -> ValueType? raise CompileError {
  if evidence is GenericResult(root) {
    let pending = [(root, false)]
    while pending.pop() is Some((call, ready)) {
      if call.result is Some(_) {
        continue
      }
      if ready {
        let ty = self.predict_sibling(call) catch {
          // Preserve definitive diagnostics instead of reporting a missing
          // callback input for an invalid condition, branch or field list.
          ArgumentTypeAt(_, _, _, _, _, _, _) as err if call.target
            is BranchResult(_, _, _, _) => raise err
          MissingFieldAt(_, _, _, _, _)
          | UnknownFieldAt(_, _, _, _, _, _)
          | DuplicateFieldAt(_, _, _, _, _) as err => raise err
          _ => None
        }
        call.result = Some(ty)
      } else {
        pending.push((call, true))
        for (_, input) in call.inputs {
          if input is GenericResult(child) {
            pending.push((child, false))
          }
        }
      }
    }
  }
  self.resolved_evidence(evidence)
}

///|
// Keep pattern bindings local to their arm. Prediction must not reserve
// slots in the emitted function or answer a query ahead of the real match.
fn Scope::arm_evidence(
  self : Scope,
  pattern : Form,
  subject : ValueType?,
  later : Map[String, SiblingEvidence?],
) -> Map[String, SiblingEvidence?] {
  if pattern
    is (Symbol("_")
    | Boolean(_)
    | Number(_)
    | Text(_)
    | Null
    | List([Symbol(_)])) {
    return later
  }
  let inner = later.copy()
  if subject is Some(ty) {
    let scratch = {
      ..self,
      extra_locals: [],
      registry: { ..self.registry, probe: None, },
    }
    let fields = Map([])
    let value : CheckedExpr = { ty, op: LocalGet(0), operands: [], }
    let valid = try {
      ignore(scratch.check_pattern(pattern, value, fields, None))
      true
    } catch {
      _ => false
    }
    if valid {
      for name, binding in fields {
        inner[name] = Some(Known(binding.value.ty))
      }
      return inner
    }
  }
  // Even without a known subject type, never borrow a shadowed outer
  // binding. Leave validation of the pattern to the ordinary checker.
  pattern_names(pattern, name => inner[name] = None)
  inner
}

///|
priv enum SiblingTask {
  Initializer(SiblingCall, Form, Map[String, SiblingEvidence?])
  BindLocal(SiblingCall, Form, Form, Map[String, SiblingEvidence?])
  Operand(SiblingCall, Int32, Form, Map[String, SiblingEvidence?])
  MatchArms(SiblingCall, ArrayView[Form], Map[String, SiblingEvidence?])
}

///|
// Look up declarations without specializing a generic or allocating captures.
fn Scope::strict_callee(self : Scope, name : String, count : Int32) -> Bool {
  name == "apply" ||
  self.operation_result(name, count) is Some(_) ||
  self.local_binding(name)
  is Some(GenericAlias(_, _) | RuntimeLocal(_, ClosureType(_, _), _)) ||
  (
    self.visible_call_name(name) is Some(resolved) &&
    self.registry.templates.contains(self.declaration_key(resolved))
  )
}

///|
// Only descend through unconditional sequence positions. An exit inside
// a lambda, loop or conditional arm need not exit the surrounding argument.
fn Scope::sequence_exits(self : Scope, form : Form) -> Bool {
  let pending = [form]
  while pending.pop() is Some(item) {
    match item {
      List(
        [
          Symbol(
            "return"
            | "trap"
            | "throw"
            | "rethrow"
            | "raise"
            | "break"
            | "continue"
            | "leave",
          ),
          ..,
        ],
      ) => return true
      List([Symbol("do" | "select"), .. items]) =>
        for part in items {
          pending.push(part)
        }
      List(
        [Symbol("if" | "if/likely" | "if/unlikely" | "match"), condition, ..],
      ) => pending.push(condition)
      List([Symbol("let"), _, init, body]) => {
        pending.push(body)
        pending.push(init)
      }
      List([Symbol("let/*") as head, .. args]) => {
        let nested = expand_let_sequence(head, args, None) catch {
          _ => continue
        }
        pending.push(nested)
      }
      List([Symbol(name), .. args])
      | List([List([Symbol(name), ..]), .. args]) if self.strict_callee(
          name,
          args.length(),
        ) =>
        // Strict calls cannot produce their declared result if an operand
        // exits. Do not enter conditional arms or nested lambda bodies.
        for arg in args {
          if arg is List(_) {
            pending.push(arg)
          }
        }
      _ => ()
    }
  }
  false
}

///|
fn Form::sequence_tail(self : Form) -> Form? {
  for tail = self {
    match tail {
      List([Symbol("let/*") as head, .. args]) => {
        let nested = expand_let_sequence(head, args, None) catch {
          _ => return None
        }
        continue nested
      }
      List([Symbol("do"), .., last]) => continue last
      _ => break Some(tail)
    }
  }
}

///|
fn schedule_local(
  call : SiblingCall,
  binder : Form,
  init : Form,
  body : Form,
  bindings : Map[String, SiblingEvidence?],
  pending : Array[SiblingTask],
) -> Unit {
  pending.push(BindLocal(call, binder, body, bindings))
  pending.push(Initializer(call, init, bindings))
}

///|
/// Collect one call signature without visiting bodies or scheduling a
/// specialization. Keep the bindings visible at the initializer, including
/// aliases and later locals that hide declarations.
fn Scope::generic_sibling(
  self : Scope,
  arg : Form,
  later : Map[String, SiblingEvidence?],
  pending : Array[SiblingTask],
  expected : (Form, Array[String])?,
) -> SiblingEvidence? raise CompileError {
  if arg is List([Symbol("let"), binder, init, body]) {
    let call : SiblingCall = {
      target: ArmResult(expected),
      inputs: [],
      result: None,
    }
    schedule_local(call, binder, init, body, later.copy(), pending)
    return Some(GenericResult(call))
  }
  if arg is List([Symbol("match"), subject, .. arms]) {
    let call : SiblingCall = {
      target: ArmResult(expected),
      inputs: [],
      result: None,
    }
    // Resolve the subject before the arms. Its temporary input has no
    // result context and is removed before joining the arm types.
    pending.push(MatchArms(call, arms, later))
    pending.push(Operand(call, -1, subject, later))
    return Some(GenericResult(call))
  }
  match arg {
    List(
      [Symbol("if" | "if/likely" | "if/unlikely" as tag) as head, cond, yes, no],
    )
    | List([Symbol("select" as tag) as head, yes, no, cond]) => {
      guard self.visible_call_name(tag) == Some(tag) else { return None }
      let condition = if !(cond is List(_)) &&
        self.simple_sibling(cond, later) is Some(Known(ty)) {
        Some(ty)
      } else {
        None
      }
      let definite = (tag == "select" || condition is Some(_)) &&
        !(yes is List(_)) &&
        !(no is List(_))
      let call : SiblingCall = {
        target: BranchResult(head, condition, definite, expected),
        inputs: [],
        result: None,
      }
      pending.push(Operand(call, 1, no, later))
      pending.push(Operand(call, 0, yes, later))
      return Some(GenericResult(call))
    }
    _ => ()
  }
  fn expected_owner(record : Bool) -> Form? raise CompileError {
    guard expected is Some((pattern, params)) &&
      self.records.expand_outer_aliases(pattern, params)
      is List([Symbol(owner), ..]) &&
      self.records.templates.get(owner) is Some(template) &&
      template.is_record == record else {
      return None
    }
    Some(Symbol(owner))
  }
  let construction = if arg.variant_call() is Some(site) {
    let site = if site.annotation is Symbol("_") {
      guard expected_owner(false) is Some(annotation) else { return None }
      { ..site, annotation, }
    } else {
      site
    }
    Some((SiblingConstructor::CaseSite(site), site.args))
  } else {
    match arg {
      List([Symbol("new") as head, .. args]) if args
        is [List([Keyword("fields"), ..])] => {
        guard expected_owner(true) is Some(annotation) else { return None }
        Some((RecordSite(head, annotation, args), args))
      }
      List([Symbol("new") as head, annotation, .. args]) =>
        Some((RecordSite(head, annotation, args), args))
      _ => None
    }
  }
  if construction is Some((site, args)) {
    let call : SiblingCall = {
      target: ConstructorResult(site, Map([])),
      inputs: [],
      result: None,
    }
    if site is RecordSite(_, _, _) &&
      args is [List([Keyword("fields"), .. entries])] {
      guard entries.length() % 2 == 0 else { return None }
      for i = entries.length() / 2 - 1; i >= 0; i = i - 1 {
        pending.push(Operand(call, i, entries[2 * i + 1], later))
      }
    } else {
      for i = args.length() - 1; i >= 0; i = i - 1 {
        pending.push(Operand(call, i, args[i], later))
      }
    }
    return Some(GenericResult(call))
  }
  let (head, explicit, args) = match arg {
    List([Symbol(_) as head, .. args]) => (head, None, args)
    List([List([Symbol(_) as head, .. types]), .. args]) =>
      (head, Some(types), args)
    _ => return None
  }
  guard head is Symbol(name) &&
    !later.contains(name) &&
    self.visible_call_name(name) is Some(resolved) &&
    !resolved.has_prefix("[") else {
    return None
  }
  let template = match self.local_binding(name) {
    Some(GenericAlias(template, _)) => template
    Some(_) => return None
    None => {
      guard self.registry.templates.get(self.declaration_key(resolved))
        is Some(t) else {
        return None
      }
      t
    }
  }
  guard !template.type_params.is_empty() &&
    template.result.first_type_hole() is None else {
    return None
  }
  let (ordered, positions, _) = self.registry.call_operands(
    template,
    head,
    explicit is Some(_),
    args,
  )
  guard ordered.length() == template.params.length() else { return None }
  let call : SiblingCall = {
    target: FunctionResult(template, explicit, positions),
    inputs: [],
    result: None,
  }
  // Push in reverse so inference sees parameters in declaration order.
  for i = ordered.length() - 1; i >= 0; i = i - 1 {
    if positions is Some(indices) && indices[i] is None {
      continue
    }
    pending.push(Operand(call, i, ordered[i], later))
  }
  Some(GenericResult(call))
}

///|
fn Scope::sibling_evidence(
  self : Scope,
  arg : Form,
  later : Map[String, SiblingEvidence?],
  expected~ : (Form, Array[String])? = None,
) -> SiblingEvidence? {
  let pending = []
  fn collect(
    form : Form,
    bindings : Map[String, SiblingEvidence?],
    context : (Form, Array[String])?,
    checked_exits : Bool,
  ) -> SiblingEvidence? {
    // Scan an eager sequence once before stripping its prefixes. For
    // if and match only the test is unconditional. Arms start new walks.
    if !checked_exits && form is List(_) && self.sequence_exits(form) {
      return None
    }
    guard form.sequence_tail() is Some(form) else { return None }
    if form is List([Symbol("do")]) {
      return Some(Known(UnitType))
    }
    if self.simple_sibling(form, bindings) is Some(evidence) {
      return Some(evidence)
    }
    self.generic_sibling(form, bindings, pending, context) catch {
      _ => None
    }
  }
  let root = collect(arg, later, expected, false)
  while pending.pop() is Some(task) {
    match task {
      Initializer(call, init, bindings) =>
        if collect(init, bindings, None, true) is Some(input) {
          call.inputs.push((-1, input))
        }
      Operand(call, i, operand, bindings) => {
        let hint = match call.target {
          BranchResult(_, _, _, context) | ArmResult(context) if i >= 0 =>
            context
          _ => None
        }
        let checked = call.target
          is (BranchResult(Symbol("select"), _, _, _) | FunctionResult(_, _, _))
        if collect(operand, bindings, hint, checked) is Some(input) {
          call.inputs.push((i, input))
        }
      }
      BindLocal(call, binder, body, bindings) => {
        let init = call.inputs.pop().map(entry => entry.1)
        let (pattern, annotation) = binder.binding_target()
        let evidence = match annotation {
          Some(ty) if ty.first_type_hole() is None =>
            Some(SiblingEvidence::Annotation(ty))
          _ => init
        }
        let inner = if pattern is Symbol(name) {
          if name != "_" {
            bindings[name] = evidence
          }
          bindings
        } else {
          let value = match evidence {
            Some(input) => self.evidence_type(input) catch { _ => None }
            None => None
          }
          self.arm_evidence(pattern, value, bindings)
        }
        if body is List([Symbol("let"), next, value, rest]) {
          schedule_local(call, next, value, rest, inner, pending)
        } else {
          pending.push(Operand(call, 0, body, inner))
        }
      }
      MatchArms(call, arms, bindings) => {
        let value = match call.inputs.pop() {
          Some((_, evidence)) =>
            self.evidence_type(evidence) catch {
              _ => None
            }
          None => None
        }
        for i = arms.length() - 1; i >= 0; i = i - 1 {
          let (pattern, _, body) = match_arm_parts(arms[i]) catch {
            _ => continue
          }
          let inner = self.arm_evidence(pattern, value, bindings)
          pending.push(Operand(call, i, body, inner))
        }
      }
    }
  }
  root
}

///|
// Read only the declared result. The normal operand checks still own
// effects, captures and diagnostics, including failures in nested calls.
fn Scope::operation_result(
  self : Scope,
  name : String,
  arity : Int32,
) -> ValueType? {
  if arity == 2 && self.visible_binary_opcode(name) is Some((_, _, ty)) {
    return Some(ty)
  }
  if scalar_op(name) is Some((_, _, ty, count)) &&
    count == arity &&
    self.visible_call_name(name) == Some(name) {
    return Some(ty)
  }
  None
}

///|
// Never look up a captured value through lexical_value here. Doing so
// would allocate a capture before the argument is actually checked.
fn Scope::simple_sibling(
  self : Scope,
  arg : Form,
  later : Map[String, SiblingEvidence?],
) -> SiblingEvidence? {
  match arg {
    Symbol(name) if later.get(name) is Some(ty) => ty
    Symbol(name) =>
      match self.local_binding(name) {
        Some(RuntimeLocal(_, ty, _)) => Some(Known(ty))
        Some(LiteralLocal(_, Integer(_), _)) => Some(Known(I32))
        Some(LiteralLocal(_, InternedText(_), _)) => Some(Known(TextType))
        _ => None
      }
    // Keep array registration lazy. Only the ordinary checker visits
    // element expressions, validates them and records their source types.
    List([Symbol("array/literal"), element, ..])
    | List([Symbol("array/new-default"), element, _])
    | List(
      [Symbol("array/from-data" | "array/from-elements"), element, _, _, _],
    ) if element.first_type_hole() is None =>
      Some(Annotation(List([Symbol("array/T"), element])))
    List([Symbol("array/literal"), Symbol("_"), first, ..])
    | List([Symbol("array/repeat"), first, _]) =>
      Some(ArrayOfLiteral(literal_evidence_type(first))) catch {
        _ => None
      }
    List([Symbol(name), .. args]) if self.operation_result(name, args.length())
      is Some(ty) => Some(Known(ty))
    List([Symbol(name), ..]) if !later.contains(name) &&
      self.declared_call_result(name) is Some(ty) => Some(Known(ty))
    _ => Some(Known(literal_evidence_type(arg))) catch { _ => None }
  }
}

///|
/// Only read an existing signature. Do not specialize a generic function,
/// allocate a capture or check a call ahead of its turn.
fn Scope::declared_call_result(self : Scope, name : String) -> ValueType? {
  match self.local_binding(name) {
    Some(RuntimeLocal(_, ClosureType(index, _), _)) =>
      self.records.signatures[index].last()
    Some(_) => None
    None => {
      guard self.visible_call_name(name) is Some(resolved) &&
        !resolved.has_prefix("[") &&
        self.registry.indices.get((self.declaration_key(resolved), []))
        is Some(index) else {
        return None
      }
      Some(self.registry.functions[index].result)
    }
  }
}

///|
// Infer from siblings in declaration order, then return only supplied
// operands in written order. Defaults cannot name a caller's lambda.
fn Scope::callback_arguments(
  self : Scope,
  template : FunctionTemplate,
  head : Form,
  explicit : ArrayView[Form]?,
  args : ArrayView[Form],
  later : Map[String, SiblingEvidence?],
  hint : ValueType?,
  propagated_result : ValueType?,
) -> (Array[(Form, Form)], Map[String, ValueType])? raise CompileError {
  let (ordered, positions, order) = self.registry.call_operands(
    template,
    head,
    explicit is Some(_),
    args,
  )
  guard ordered.length() == template.params.length() else { return None }
  let params = template.type_params
  let mut known = Map([])
  if explicit is Some(_) {
    self.bind_call_types(template, head, explicit, known)
  }
  for i, arg in ordered {
    // Synthesized defaults cannot refer to locals in the caller.
    if positions is Some(indices) && indices[i] is None {
      continue
    }
    let pattern = template.argument_pattern(i, positions)
    guard !params.is_empty() &&
      !pattern.parameters_bound(params, known) &&
      self.sibling_evidence(arg, later, expected=Some((pattern, params)))
      is Some(evidence) else {
      continue
    }
    // Do not retain a partial substitution from a mismatched sibling.
    let trial = known.copy()
    if self.evidence_type(evidence) is Some(ty) {
      self.records.unify_argument(pattern, ty, params, trial) catch {
        _ => continue
      }
    } else if evidence
      is GenericResult({ target: ConstructorResult(_, partial), .. }) &&
      !partial.is_empty() {
      let pattern = self.records.expand_outer_aliases(pattern, params)
      self.records.share_nominal_result(
        { pattern, params, bindings: trial, },
        partial,
      ) catch {
        _ => continue
      }
    }
    known = trial
  }
  if !params.is_empty() {
    self.records.infer_item_parameters(template, known)
    // Preserve explicit types and supplied arguments before using the
    // surrounding result to fill any remaining callback inputs.
    known = self
      .call_result_context(template, known, hint, propagated_result)
      .unwrap_or(known)
  }
  let supplied = []
  for index in 0..<ordered.length() {
    let i = match order {
      Some(indices) => indices[index]
      None => index
    }
    if positions is Some(indices) && indices[i] is None {
      continue
    }
    supplied.push((ordered[i], template.argument_pattern(i, positions)))
  }
  Some((supplied, known))
}

///|
/// Collect evidence only. The ordinary call checker still evaluates the
/// operands and validates the call in source order. Never resolve a name
/// against a declaration if a later local could replace it.
fn Scope::single_callback_hints(
  self : Scope,
  chain : Form,
  hint : ValueType?,
  propagated_result : ValueType?,
) -> Map[String, LocalCallbackHint] raise CompileError {
  let bindings = []
  let mut tail = chain
  while tail is List([Symbol("let"), binder, init, body]) {
    bindings.push((binder, init))
    tail = body
  }
  let (head, explicit, args) = match tail {
    List([Symbol(_) as head, .. args]) => (head, None, args)
    List([List([Symbol(_) as head, .. types]), .. args]) =>
      (head, Some(types), args)
    _ => return Map([])
  }
  guard head is Symbol(name) &&
    self.local_binding(name) is (None | Some(GenericAlias(_, _))) &&
    self.visible_call_name(name) is Some(resolved) else {
    return Map([])
  }
  validate_function_name(resolved) catch {
    _ => return Map([])
  }
  guard self.call_template(name, resolved) is Some(template) else {
    return Map([])
  }
  // Read each initializer before shadowing its name. Even an unknown
  // initializer must hide the outer binding from subsequent arguments.
  let later : Map[String, SiblingEvidence?] = Map([])
  for (binder, init) in bindings {
    guard binder is (Symbol(id) | List([Symbol(id), _])) &&
      id != name &&
      !binder.is_binding_pattern() else {
      return Map([])
    }
    if !template.type_params.is_empty() && id != "_" {
      // Delay type resolution until a call actually needs this argument.
      // The normal binding check owns the initializer and its effects.
      later[id] = match binder {
        List([_, annotation]) if annotation.first_type_hole() is None =>
          Some(Annotation(annotation))
        _ => self.sibling_evidence(init, later)
      }
    }
  }
  guard self.callback_arguments(
      template, head, explicit, args, later, hint, propagated_result,
    )
    is Some((supplied, known)) else {
    return Map([])
  }
  let params = template.type_params
  let wanted : Map[String, Form] = Map([])
  let pending = []
  for (arg, pattern) in supplied {
    if arg is Symbol(id) && !wanted.contains(id) {
      wanted[id] = pattern
    } else {
      pending.push(arg)
    }
  }
  // An alias can expose a new candidate as we walk backwards. Remember
  // uses seen before we knew its name, up to the binding that shadows it.
  let other : Set[String] = Set([])
  let hints = Map([])
  while !wanted.is_empty() && bindings.pop() is Some((binder, init)) {
    visit_mentions(pending, id => {
      wanted.remove(id)
      other.insert(id)
    })
    match binder {
      Symbol(id) | List([Symbol(id), _]) => {
        let slot = wanted.get(id)
        wanted.remove(id)
        other.remove(id)
        if slot is Some(pattern) && binder is Symbol(_) {
          if init is Symbol(source) &&
            !wanted.contains(source) &&
            !other.contains(source) {
            wanted[source] = pattern
            continue
          }
          if init is List([Symbol("lambda"), ..]) {
            hints[id] = LocalCallbackHint::{ binder, pattern, params, known, }
          }
        }
      }
      _ => ()
    }
    pending.push(init)
  }
  hints
}

///|
// A typed lambda can only gain a result hint if its name occurs as a
// value (including the initializer of an alias). Index candidates once
// per chain. The actual lookup below still checks scope and shadowing.
fn callback_candidates(chain : Form) -> Set[String] {
  let names = Set([])
  let pending = [chain]
  while pending.pop() is Some(form) {
    match form {
      Symbol(id) => names.insert(id)
      List([Symbol("let"), _, init, body]) => {
        pending.push(init)
        pending.push(body)
      }
      List([Symbol("lambda"), _, body] | [Symbol("lambda"), _, _, body]) =>
        pending.push(body)
      List([Symbol("apply"), Symbol(_), .. args]) | List([_, .. args]) =>
        for arg in args {
          pending.push(arg)
        }
      _ => ()
    }
  }
  names
}

///|
fn Scope::valid_local_callee(self : Scope, id : String) -> Bool {
  validate_function_name(self.visible_call_name(id).unwrap_or(id)) catch {
    _ => return false
  }
  true
}

///|
priv enum IndexedCallback {
  LocalParameter(Form)
  NamedParameter(Form)
  GenericCall(Form)
}

///|
// Index the first use of each independent lambda once per binding chain.
// Fixed parameters settle all slots. A generic call can leave the result
// open, so use it alone only if no other mention can supply more evidence.
fn Scope::local_callback_inputs(
  self : Scope,
  chain : Form,
) -> Map[String, (Form, IndexedCallback)] {
  let hints : Map[String, (Form, IndexedCallback)] = Map([])
  // Even a binding with no known signature hides a top-level receiver.
  let receivers : Map[String, ArrayView[Form]?] = Map([])
  let unused : Map[String, Form] = Map([])
  let mut has_generic = false
  fn mention(name : String) -> Unit {
    unused.remove(name)
    if has_generic && hints.get(name) is Some((_, GenericCall(_))) {
      hints.remove(name)
    }
  }
  fn observe(arg : Form, input : IndexedCallback?) -> Unit {
    if arg is Symbol(name) {
      let binder = unused.get(name)
      mention(name)
      if binder is Some(target) && input is Some(parameter) {
        hints[name] = (target, parameter)
      }
    } else if arg is List(_) {
      visit_mentions([arg], mention)
    }
  }
  fn inspect(expr : Form) -> Unit {
    if unused.is_empty() && !has_generic {
      return
    }
    let call = match expr {
      List([Symbol("apply"), Symbol(id), .. args]) => Some((id, args))
      List([Symbol(id), .. args]) if receivers.contains(id) &&
        self.valid_local_callee(id) => Some((id, args))
      _ => None
    }
    if call is Some((id, args)) &&
      receivers.get(id) is Some(Some(inputs)) &&
      inputs.length() == args.length() {
      mention(id)
      for i, arg in args {
        let (_, annotation) = inputs[i].binding_target()
        observe(
          arg,
          match annotation {
            Some(ty) if ty.first_type_hole() is None => Some(LocalParameter(ty))
            _ => None
          },
        )
      }
      return
    }
    if expr is List([Symbol(id) as head, .. args]) &&
      !receivers.contains(id) &&
      args.any(arg => arg is Symbol(name) && unused.contains(name)) &&
      self.local_binding(id) is None &&
      self.visible_call_name(id) is Some(resolved) &&
      self.registry.templates.get(self.declaration_key(resolved))
      is Some(template) &&
      self.valid_local_callee(id) {
      if !template.type_params.is_empty() {
        // Keep the call syntax, never a shared substitution. Literal
        // siblings have the same meaning at the binder and at the call.
        let mut target = None
        for arg in args {
          match arg {
            Keyword(_) | Number(_) | Boolean(_) | Text(_) | List([]) => ()
            Symbol(name) if target is None => target = Some(name)
            _ => {
              visit_mentions([expr], mention)
              return
            }
          }
        }
        if target is Some(name) && unused.get(name) is Some(binder) {
          unused.remove(name)
          hints[name] = (binder, GenericCall(expr))
          has_generic = true
        }
        return
      }
      // Reuse the call checker's written order, including labels and
      // omitted defaults. Invalid calls retain their normal diagnostics.
      let supplied = self.callback_arguments(
        template,
        head,
        None,
        args,
        Map([]),
        None,
        None,
      ) catch {
        _ => None
      }
      if supplied is Some((operands, _)) {
        for (arg, pattern) in operands {
          observe(arg, Some(NamedParameter(pattern)))
        }
        return
      }
    }
    visit_mentions([expr], mention)
  }
  let mut tail = chain
  while tail is List([Symbol("let"), binder, init, body]) {
    inspect(init)
    let (pattern, _) = binder.binding_target()
    pattern_names(pattern, id => {
      unused.remove(id)
      receivers[id] = None
    })
    if binder is Symbol(id) &&
      id != "_" &&
      init is List([Symbol("lambda"), List([Symbol("list"), .. inputs]), ..]) {
      unused[id] = binder
      receivers[id] = Some(inputs)
    }
    tail = body
  }
  if tail is List([Symbol("do"), .. items]) {
    for item in items {
      inspect(item)
    }
  } else {
    inspect(tail)
  }
  hints
}

///|
priv enum LambdaUseTask {
  Callback(Array[ValueType?], CallbackResultHint?)
  Inspect(Form)
  Bind(String, SiblingEvidence?)
  Restore(String, SiblingEvidence??)
}

///|
// Each receiving call has independent type parameters. Share evidence
// through the result constructor's slots, never by matching parameter names.
fn TypeEnv::merge_callback_result(
  self : TypeEnv,
  earlier : CallbackResultHint,
  later : CallbackResultHint,
) -> CallbackResultHint raise CompileError {
  guard earlier.pattern is List([Symbol(owner), ..]) &&
    later.pattern is List([Symbol(other), ..]) &&
    owner == other else {
    return earlier
  }
  let evidence = Map([])
  self.collect_nominal_result(
    later.pattern,
    later.params,
    later.bindings,
    evidence,
  )
  let merged = { ..earlier, bindings: earlier.bindings.copy(), }
  self.share_nominal_result(merged, evidence)
  merged
}

///|
// Gather a shared signature without lowering arguments. The ordinary call
// checks own source locations, effects and conflicts.
fn Scope::local_lambda_signature(
  self : Scope,
  name : String,
  params : ArrayView[Form],
  body : Form,
  infer_result~ : Bool,
  first_input~ : IndexedCallback?,
) -> (Array[ValueType?], CallbackResultHint?)? raise CompileError {
  // simple_sibling copies this marker for plain aliases. The normal
  // binding stack then hides and restores each alias independently.
  let later : Map[String, SiblingEvidence?] = Map([])
  later[name] = Some(LambdaTarget)
  fn targets_lambda(id : String) -> Bool {
    later.get(id) is Some(Some(LambdaTarget))
  }
  let slots : Array[ValueType?] = Array::make(params.length() + 1, None)
  let mut has_call = false
  let mut missing = 0
  for param in params {
    if param.needs_lambda_input() {
      missing += 1
    }
  }
  // Direct calls can fix the inputs before a later callback supplies
  // the result. With no such use the body still infers its own result.
  let output = params.length()
  let mut partial = None
  fn complete() -> Bool {
    missing == 0 && (!infer_result || slots[output] is Some(_))
  }
  let pending : Array[LambdaUseTask] = []
  fn schedule_callback(ty : ValueType) -> Unit {
    if ty is ClosureType(index, _) {
      let signature = self.records.signatures[index]
      if signature.length() == slots.length() {
        pending.push(Callback(signature.map(ty => Some(ty)), None))
      }
    }
  }
  // Resolve only at the original binder so type registration and errors
  // retain their source order. An unusable hint leaves the scan intact.
  match first_input {
    Some(LocalParameter(annotation)) =>
      schedule_callback(
        self.records.resolve_type(annotation, self.decl.bindings),
      ) catch {
        _ => ()
      }
    Some(GenericCall(call)) => pending.push(Inspect(call))
    Some(NamedParameter(pattern)) => {
      let signature = self.records.callback_hints(pattern, [], Map([])) catch {
        _ => None
      }
      if signature is Some(parts) &&
        parts.length() == slots.length() &&
        parts.all(part => part is Some(_)) {
        pending.push(Callback(parts, None))
      }
    }
    None => ()
  }
  if pending.is_empty() {
    pending.push(Inspect(body))
  }
  fn local_call(callee : Form, args : ArrayView[Form], direct : Bool) -> Bool {
    let value = match callee {
      Symbol(id) => {
        let receiver = match later.get(id) {
          Some(value) => value
          None =>
            match self.local_binding(id) {
              Some(RuntimeLocal(_, ty, _)) => Some(Known(ty))
              _ => None
            }
        }
        guard receiver is Some(value) &&
          (!direct || self.valid_local_callee(id)) else {
          return false
        }
        value
      }
      List([Symbol("lambda"), List([Symbol("list"), .. inputs]), ..]) =>
        LambdaInputs(inputs)
      _ => return false
    }
    for i = args.length() - 1; i >= 0; i = i - 1 {
      let arg = args[i]
      guard arg is Symbol(name) && targets_lambda(name) else {
        pending.push(Inspect(arg))
        continue
      }
      let parameter = match value {
        LambdaInputs(inputs) if inputs.length() == args.length() => {
          let (_, annotation) = inputs[i].binding_target()
          guard annotation is Some(ty) && ty.first_type_hole() is None else {
            continue
          }
          self.records.resolve_type(ty, self.decl.bindings) catch {
            _ => continue
          }
        }
        _ => {
          let ty = self.resolved_evidence(value) catch { _ => None }
          guard ty is Some(ClosureType(index, _)) else { continue }
          let signature = self.records.signatures[index]
          guard signature.length() == args.length() + 1 else { continue }
          signature[i]
        }
      }
      schedule_callback(parameter)
    }
    // Visit an inline receiver before its arguments. Its parameters
    // shadow outer bindings only inside the receiver body.
    if callee is List(_) {
      pending.push(Inspect(callee))
    }
    true
  }
  fn named_call(
    head : Form,
    explicit : ArrayView[Form]?,
    args : ArrayView[Form],
  ) -> Bool raise CompileError {
    guard head is Symbol(id) &&
      !later.contains(id) &&
      self.visible_call_name(id) is Some(resolved) else {
      return false
    }
    validate_function_name(resolved)
    let template = match self.local_binding(id) {
      Some(GenericAlias(t, _)) => t
      Some(_) => return false
      None => {
        guard self.registry.templates.get(self.declaration_key(resolved))
          is Some(t) else {
          return false
        }
        t
      }
    }
    if !args.any(arg => arg is Symbol(arg_name) && targets_lambda(arg_name)) {
      for i = args.length() - 1; i >= 0; i = i - 1 {
        pending.push(Inspect(args[i]))
      }
      return true
    }
    guard self.callback_arguments(
        template,
        head,
        explicit,
        args,
        later,
        None,
        None,
      )
      is Some((supplied, known)) else {
      return false
    }
    for i = supplied.length() - 1; i >= 0; i = i - 1 {
      let (arg, pattern) = supplied[i]
      if arg is Symbol(arg_name) && targets_lambda(arg_name) {
        let signature = self.records.callback_hints(
          pattern,
          template.type_params,
          known,
        ) catch {
          _ => None
        }
        if signature is Some(parts) && parts.length() == slots.length() {
          let result = if infer_result && parts[output] is None {
            self.records.callback_result_hint(
              pattern,
              template.type_params,
              known,
            ) catch {
              _ => None
            }
          } else {
            None
          }
          pending.push(Callback(parts, result))
        }
      } else {
        pending.push(Inspect(arg))
      }
    }
    true
  }
  fn scoped(
    pattern : Form,
    value : SiblingEvidence?,
    guard_form : Form?,
    tail : Form,
  ) -> Unit {
    let names = []
    pattern_names(pattern, id => names.push(id))
    // Undo each binding on exit without copying the whole scope.
    for id in names {
      pending.push(Restore(id, later.get(id)))
    }
    pending.push(Inspect(tail))
    if guard_form is Some(condition) {
      pending.push(Inspect(condition))
    }
    for id in names {
      pending.push(Bind(id, if pattern is Symbol(_) { value } else { None }))
    }
  }
  while pending.pop() is Some(task) {
    match task {
      Callback(parts, result) => {
        has_call = true
        for i, param in params {
          if slots[i] is None &&
            param.needs_lambda_input() &&
            parts[i] is Some(ty) {
            slots[i] = Some(ty)
            missing -= 1
          }
        }
        if infer_result && slots[output] is None {
          slots[output] = parts[output]
          if slots[output] is None &&
            result is Some(hint) &&
            hint.pattern is List([Symbol(owner), ..]) &&
            self.records.templates.contains(owner) {
            partial = match partial {
              None => Some(hint)
              Some(previous) =>
                Some(
                  self.records.merge_callback_result(previous, hint) catch {
                    _ => previous
                  },
                )
            }
          }
        }
        if complete() {
          return Some((slots, None))
        }
      }
      Bind(id, value) => later[id] = value
      Restore(id, Some(value)) => later[id] = value
      Restore(id, None) => later.remove(id)
      Inspect(
        List([Symbol("lambda"), List([Symbol("list"), .. inputs]), .. rest]),
      ) => {
        let tail = match rest {
          [body] | [_, body] => body
          _ => continue
        }
        // This body is next on the work stack. Hide every parameter,
        // including those without evidence, until its last use is visited.
        for input in inputs {
          let (pattern, annotation) = input.binding_target()
          let evidence = match annotation {
            Some(ty) if pattern is Symbol(_) && ty.first_type_hole() is None =>
              Some(Annotation(ty))
            _ => None
          }
          pattern_names(pattern, id => {
            pending.push(Restore(id, later.get(id)))
            later[id] = evidence
          })
        }
        pending.push(Inspect(tail))
      }
      Inspect(List([Symbol("let/*") as head, .. args])) => {
        let nested = expand_let_sequence(head, args, None) catch {
          _ => continue
        }
        pending.push(Inspect(nested))
      }
      Inspect(List([Symbol("let"), binder, init, tail])) => {
        let (pattern, annotation) = binder.binding_target()
        let evidence = match annotation {
          Some(ty) if ty.first_type_hole() is None => Some(Annotation(ty))
          _ if init
            is List([Symbol("lambda"), List([Symbol("list"), .. inputs]), ..]) =>
            Some(LambdaInputs(inputs))
          _ => self.simple_sibling(init, later)
        }
        scoped(pattern, evidence, None, tail)
        pending.push(Inspect(init))
      }
      Inspect(List([Symbol("match"), subject, .. cases])) => {
        for i = cases.length() - 1; i >= 0; i = i - 1 {
          let (pattern, condition, tail) = match_arm_parts(cases[i]) catch {
            _ => continue
          }
          scoped(pattern, None, condition.map(pair => pair.1), tail)
        }
        pending.push(Inspect(subject))
      }
      Inspect(List([List([Symbol(_) as token, .. types]), .. args])) =>
        ignore(named_call(token, Some(types), args) catch { _ => false })
      Inspect(List([Symbol(head) as token, .. args])) => {
        let operands = match (head, args) {
          ("apply", [Symbol(id), .. rest]) if targets_lambda(id) => Some(rest)
          _ if targets_lambda(head) && self.valid_local_callee(head) =>
            Some(args)
          _ => None
        }
        if operands is Some(items) {
          if items.length() == params.length() {
            has_call = true
            for i, arg in items {
              guard slots[i] is None &&
                params[i].needs_lambda_input() &&
                self.sibling_evidence(arg, later) is Some(input) else {
                continue
              }
              let ty = self.evidence_type(input)
              if ty is Some(t) && !(t is Never(_)) {
                slots[i] = Some(t)
                missing -= 1
              }
            }
            if complete() {
              return Some((slots, None))
            }
          }
        } else {
          // A pattern or a type annotation may use the same spelling.
          match head {
            "apply" =>
              if args is [callee, .. rest] && local_call(callee, rest, false) {
                continue
              }
            "do"
            | "if"
            | "if/likely"
            | "if/unlikely"
            | "select"
            | "and"
            | "or"
            | "!"
            | "return" => ()
            _ if self.operation_result(head, args.length()) is Some(_) => ()
            _ => {
              if local_call(token, args, true) {
                continue
              }
              let scheduled = named_call(token, None, args) catch { _ => false }
              if scheduled || self.declared_call_result(head) is None {
                continue
              }
            }
          }
        }
        for i = args.length() - 1; i >= 0; i = i - 1 {
          pending.push(Inspect(args[i]))
        }
      }
      _ => ()
    }
  }
  if has_call && missing == 0 {
    Some((slots, partial))
  } else {
    None
  }
}
