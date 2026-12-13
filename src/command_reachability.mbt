///|
/// A global initializer can depend on earlier immutable globals or take
/// one function reference. Segment offsets are unconditional roots.
priv struct CommandGlobals {
  mut owner : String?
  roots : Array[String]
  reads : Map[String, Array[String]]
  callbacks : Map[String, GlobalCallback]
}

///|
priv enum GlobalCallback {
  Ordinary(Int32)
  Values(Int32)
}

///|
/// Reachability is computed after checking, before emitting any body that
/// refers to a literal. Original indices identify checked bodies. Only
/// Wasm call sites and source maps use the compacted layout.
priv struct CommandReachability {
  totals : CommandTotals
  mut import_count : Int32
  slots : Map[Int32, Int32]
  lambda_refs : Set[Int32]
  texts : Set[Int32]
  globals : Set[String]
  locals : Map[Int32, CommandLocals]
  lambda_locals : Map[Int32, CommandLocals]
}

///|
fn FunctionRegistry::command_reachability(
  self : FunctionRegistry,
  entry : Int32,
  start : Int32?,
  exports : Array[(String, ExportTarget)],
  adapters : Array[Int32],
  bodies : Array[(CheckedExpr, Array[ValueType])],
  records : TypeEnv,
) -> CommandReachability {
  let imported = self.imported.length()
  let first = imported + adapters.length()
  let live : CommandReachability = {
    totals: { first, bodies, lambdas: records.lambdas, known: Map([]), },
    import_count: 0,
    slots: Map([]),
    lambda_refs: Set([]),
    texts: Set([]),
    globals: Set([]),
    locals: Map([]),
    lambda_locals: Map([]),
  }
  // Finish one body before starting another. Every expression in the
  // current stack shares a local index space, including its handlers.
  let work : Array[(CheckedExpr, CommandLocals?)] = []
  let pending = []
  // Unread bindings need no pure initializer. If a later part of the walk
  // finds a read, put its deferred dependencies back on this body's stack.
  let waiting : Map[Int32, Array[CheckedExpr]] = Map([])
  // Only skipped values need revisiting if a read of this slot
  // appears later. Required effects go straight on the ordinary worklist.
  let discarded = []
  fn discard(value : CheckedExpr, slot : Int32?) -> Unit {
    discarded.push(value)
    while discarded.pop() is Some(node) {
      let item = node.command_branch()
      match item.discard_action(live.totals) {
        Omit =>
          if slot is Some(index) {
            waiting.get_or_init(index, () => []).push(item)
          }
        VisitOperands => {
          // A later read restores the callee. The operand walk already
          // tracks any deferred dependencies of the arguments themselves.
          if slot is Some(index) &&
            item.op is (DirectCall(_, _) | LambdaCall(_, _)) {
            waiting.get_or_init(index, () => []).push({ ..item, operands: [], })
          }
          discarded.append(item.operands)
        }
        Sequence(prefix, last) => {
          for statement in prefix {
            pending.push(statement)
          }
          discarded.push(last)
        }
        ConditionOnly(condition) => {
          // The skipped arms are needed again if this assignment becomes live.
          if slot is Some(index) {
            waiting.get_or_init(index, () => []).push(item)
          }
          discarded.push(condition)
        }
        Branch(condition, yes, no, _) => {
          pending.push(condition)
          discarded.push(yes)
          discarded.push(no)
        }
        Evaluate => pending.push(item)
      }
    }
  }
  let mut current : CommandLocals? = None
  fn enqueue(
    body : CheckedExpr,
    params : Int32,
    count : Int32,
    layouts : Map[Int32, CommandLocals],
    index : Int32,
    lambda : Bool,
  ) -> Unit {
    if count == 0 && !lambda {
      work.push((body, None))
    } else {
      let layout : CommandLocals = {
        params,
        slots: Array::make(count, -1),
        direct_captures: None,
      }
      layouts[index] = layout
      work.push((body, Some(layout)))
    }
  }
  fn visit(index : Int32) -> Unit {
    if live.slots.contains(index) {
      return
    }
    live.slots[index] = index
    if index >= first {
      let (body, locals) = bodies[index - first]
      enqueue(
        body,
        self.functions[index].params.length(),
        locals.length(),
        live.locals,
        index,
        false,
      )
    } else if index >= imported {
      // A boolean result is normalized in a local adapter after the imports.
      let raw = adapters[index - imported]
      live.slots[raw] = raw
    }
  }
  let graph = self.command_globals.unwrap()
  let globals = graph.roots
  visit(entry)
  if start is Some(index) {
    visit(index)
  }
  for (_, target) in exports {
    match target {
      FunctionIndex(index) => visit(index)
      GlobalTarget(name) => globals.push(name)
      _ => ()
    }
  }
  for index in self.command_targets.unwrap() {
    visit(index)
  }
  for index in self.values_references {
    visit(index)
  }
  // Checking dead bodies can request helpers. Recompute those requests
  // from the same reachable instructions as the literal pool.
  records.uses_text_equal = false
  records.uses_text_slice = false
  records.uses_text_from_units = false
  // Globals and functions may form cycles. Visit each dependency once,
  // even if several exports and tables point to the same callback.
  while !globals.is_empty() || !pending.is_empty() || !work.is_empty() {
    if globals.pop() is Some(name) {
      if live.globals.contains(name) {
        continue
      }
      live.globals.insert(name)
      if graph.reads.get(name) is Some(sources) {
        for source in sources {
          globals.push(source)
        }
      }
      match graph.callbacks.get(name) {
        Some(Ordinary(index)) => {
          visit(index)
          ignore(self.host_target(index))
        }
        Some(Values(index)) => {
          visit(index)
          self.values_references.insert(index)
        }
        None => ()
      }
      continue
    }
    if pending.is_empty() {
      let (body, layout) = work.pop().unwrap()
      waiting.clear()
      current = layout
      pending.push(body)
    }
    let expr = pending.pop().unwrap().command_branch()
    match expr.op {
      DirectCall(index, _) | ImportedProcedure(index) => visit(index)
      ImportedPair(index, _, normalize) => {
        visit(index)
        if normalize {
          self.host_entries.insert(index)
        }
      }
      FunctionReference(index, target) => {
        visit(index)
        if target == self.host_values_target(index) {
          self.values_references.insert(index)
        } else {
          self.referenced_functions.insert(index)
          ignore(self.host_target(index))
        }
      }
      LocalGet(slot)
      | LiteralGet(slot, _)
      | ArrayLiteral(_, ChunkedItems(slot)) =>
        if current is Some(layout) && local_index(current, slot) < 0 {
          layout.mark(slot)
          if waiting.get(slot) is Some(values) {
            pending.append(values)
          }
        }
      LocalSet(slot) if local_index(current, slot) < 0 => {
        discard(expr.operands[0], Some(slot))
        continue
      }
      Plain("drop") if expr.operands is [value] => {
        discard(value, None)
        continue
      }
      ExitSequence => {
        for operand in expr.operands {
          discard(operand, None)
        }
        continue
      }
      // Resume handlers carry their bodies outside the operand array.
      HandleSuspension(arms) =>
        for arm in arms {
          pending.push(arm.body)
        }
      LambdaReference(index) | LambdaCall(index, _) => {
        // Unlike named functions, even a lambda with no extra locals
        // needs a layout to account for the hidden parameter.
        if !live.lambda_locals.contains(index) {
          let def = records.lambdas[index]
          let (signature, body) = def.code.unwrap()
          // The environment replaces the result in the parameter count.
          enqueue(
            body,
            records.signatures[signature].length(),
            def.locals.length(),
            live.lambda_locals,
            index,
            true,
          )
        }
        if expr.op is LambdaCall(_, _) {
          live.lambda_locals[index].direct_captures = Some(
            records.lambdas[index].fields.length(),
          )
        } else {
          live.lambda_refs.insert(index)
        }
      }
      GlobalAccess(name, _) => globals.push(name)
      TextReference(index) => live.texts.insert(index)
      Plain("call $textEqual") => records.uses_text_equal = true
      Plain("call $sliceText") => records.uses_text_slice = true
      Plain("call $textFromUnits") => records.uses_text_from_units = true
      _ => ()
    }
    for operand in expr.operands {
      pending.push(operand)
    }
  }
  for _, layout in live.locals {
    layout.compact()
  }
  for _, layout in live.lambda_locals {
    layout.compact()
  }
  let mut slot = 0
  for index in 0..<self.functions.length() {
    if live.slots.contains(index) {
      if index < imported {
        live.import_count += 1
      }
      live.slots[index] = slot
      slot += 1
    }
  }
  live
}

///|
fn emitted_index(live : CommandReachability?, index : Int32) -> Int32 {
  if live is Some(layout) {
    layout.slots[index]
  } else {
    index
  }
}

///|
/// Collect symbolic references from the compiler's own WAT before adding
/// heap declarations. Instructions can carry heap names independently of
/// their result types (casts, array operations, typed calls and switches).
/// Identifiers generated here are ASCII letters and digits. Source names
/// and data are quoted, and the only generated comments are numeric traps.
fn command_symbols(wat : String) -> Set[String] {
  let symbols = Set([])
  let mut i = 0
  while i < wat.length() {
    match wat[i] {
      '"' => {
        i += 1
        while i < wat.length() {
          match wat[i] {
            '\\' => i += 2
            '"' => {
              i += 1
              break
            }
            _ => i += 1
          }
        }
      }
      '$' => {
        let start = i
        i += 1
        while i < wat.length() {
          match wat[i] {
            'a'..<='z' | 'A'..<='Z' | '0'..<='9' => i += 1
            _ => break
          }
        }
        symbols.insert(wat[start:i].to_owned())
      }
      _ => i += 1
    }
  }
  symbols
}

///|
/// Reachability and emission must choose the same arm. Inspect only a
/// completed, side-effect-free boolean literal after both arms have been
/// checked and coerced to the common type. Hints never decide the arm.
fn CheckedExpr::command_branch(self : CheckedExpr) -> CheckedExpr {
  let mut expr = self
  while expr.op is Conditional(_, ..) &&
        expr.operands is [condition, yes, no] &&
        condition.ty == BoolType &&
        condition.operands.is_empty() {
    match condition.op {
      Plain("i32.const 0") => expr = no.operands[0]
      Plain("i32.const 1") => expr = yes.operands[0]
      _ => break
    }
  }
  expr
}

///|
/// Direct entries replace the hidden first parameter with the individual
/// captured values in field order. Keep checked indices until all calls
/// and escapes are known. Extra locals start at -1 and only slots read by
/// live instructions get a Wasm index.
priv struct CommandLocals {
  mut direct_captures : Int32?
  params : Int32
  slots : Array[Int32]
}

///|
fn CommandLocals::mark(self : CommandLocals, slot : Int32) -> Unit {
  if slot >= self.params {
    self.slots[slot - self.params] = 0
  }
}

///|
fn CommandLocals::compact(self : CommandLocals) -> Unit {
  let mut next = if self.direct_captures is Some(count) {
    self.params - 1 + count
  } else {
    self.params
  }
  for i, slot in self.slots {
    if slot >= 0 {
      self.slots[i] = next
      next += 1
    }
  }
}

///|
fn local_index(layout : CommandLocals?, slot : Int32) -> Int32 {
  if layout is Some(mapping) && slot >= mapping.params {
    mapping.slots[slot - mapping.params]
  } else if layout is Some(mapping) && mapping.direct_captures is Some(count) {
    slot - 1 + count
  } else {
    slot
  }
}

///|
fn emit_locals(
  out : StringBuilder,
  locals : Array[ValueType],
  layout : CommandLocals?,
) -> Unit {
  for i, ty in locals {
    if layout is Some(mapping) && mapping.slots[i] < 0 {
      continue
    }
    out.write_string(" (local \{ty.wat()})")
  }
}

///|
/// Only total scalar instructions are eligible. Integer division and
/// remainder can trap, as can non-saturating float-to-integer conversions.
fn total_scalar(op : String) -> Bool {
  match op[:] {
    ['i', '3', '2', '.', .. suffix] | ['i', '6', '4', '.', .. suffix] =>
      match suffix {
        "add"
        | "sub"
        | "mul"
        | "and"
        | "or"
        | "xor"
        | "shl"
        | "shr_s"
        | "shr_u"
        | "rotl"
        | "rotr"
        | "clz"
        | "ctz"
        | "popcnt"
        | "eqz"
        | "eq"
        | "ne"
        | "lt_s"
        | "lt_u"
        | "gt_s"
        | "gt_u"
        | "le_s"
        | "le_u"
        | "ge_s"
        | "ge_u"
        | "wrap_i64"
        | "extend_i32_s"
        | "extend_i32_u"
        | "extend8_s"
        | "extend16_s"
        | "extend32_s"
        | "reinterpret_f32"
        | "reinterpret_f64"
        | "trunc_sat_f32_s"
        | "trunc_sat_f32_u"
        | "trunc_sat_f64_s"
        | "trunc_sat_f64_u" => true
        _ => false
      }
    ['f', '3', '2', '.', .. suffix] | ['f', '6', '4', '.', .. suffix] =>
      match suffix {
        "add"
        | "sub"
        | "mul"
        | "div"
        | "min"
        | "max"
        | "copysign"
        | "sqrt"
        | "abs"
        | "neg"
        | "ceil"
        | "floor"
        | "trunc"
        | "nearest"
        | "eq"
        | "ne"
        | "lt"
        | "gt"
        | "le"
        | "ge"
        | "reinterpret_i32"
        | "reinterpret_i64"
        | "demote_f64"
        | "promote_f32"
        | "convert_i32_s"
        | "convert_i32_u"
        | "convert_i64_s"
        | "convert_i64_u" => true
        _ => false
      }
    _ => false
  }
}

///|
/// Prove termination and absence of observable effects only for helpers
/// reached from a discarded call. Indices before first are imports or adapters.
priv struct CommandTotals {
  first : Int32
  bodies : Array[(CheckedExpr, Array[ValueType])]
  lambdas : Array[LambdaDef]
  known : Map[Int32, Bool]
}

///|
/// Put direct lambda entries after the named bodies in the proof cache.
/// An indirect closure call may invoke an arbitrary function.
fn CommandTotals::target(self : CommandTotals, op : Instruction) -> Int32? {
  match op {
    DirectCall(index, _) if index >= self.first => Some(index - self.first)
    LambdaCall(index, _) => Some(self.bodies.length() + index)
    _ => None
  }
}

///|
fn CommandTotals::can_skip(self : CommandTotals, root : Int32) -> Bool {
  if self.known.get(root) is Some(answer) {
    return answer
  }
  // An unfinished proof is false. A back edge therefore rejects the
  // entire active path, as does a trap, host call or unknown instruction.
  let stack : Array[(Int32, Array[CheckedExpr])] = []
  fn begin(index : Int32) -> Unit {
    self.known[index] = false
    let body = if index < self.bodies.length() {
      self.bodies[index].0
    } else {
      self.lambdas[index - self.bodies.length()].code.unwrap().1
    }
    stack.push((index, [body]))
  }
  begin(root)
  while stack.last() is Some((index, pending)) {
    guard pending.pop() is Some(expr) else {
      self.known[index] = true
      ignore(stack.pop())
      continue
    }
    let value = expr.command_branch()
    match value.op {
      // The entire frame disappears. Its stores cannot escape, but their
      // initializers and every statement before the result must be checked.
      LocalSet(_)
      | LocalTee(_)
      | ResultBlock
      | Plain("drop")
      | ReturnValue
      | ExitSequence
      | NamedBlock(_)
      | InlineExit => pending.append(value.operands)
      // A direct lambda receives each capture as a hidden parameter.
      CaptureGet(_, _) if index >= self.bodies.length() => ()
      _ if value.discardable_leaf() => ()
      _ if value.total_operation() => pending.append(value.operands)
      Conditional(_, ..) => {
        pending.push(value.operands[0])
        pending.push(value.operands[1].operands[0])
        pending.push(value.operands[2].operands[0])
      }
      _ if self.target(value.op) is Some(target) => {
        pending.append(value.operands)
        match self.known.get(target) {
          Some(false) => return false
          Some(true) => ()
          None => begin(target)
        }
      }
      _ => return false
    }
  }
  true
}

///|
/// These operations can be removed once all operands are accounted for.
/// Restrict array.len to checked non-null receivers. A narrowing operation
/// on the receiver is still evaluated, as are allocations with dynamic sizes.
fn CheckedExpr::total_operation(self : CheckedExpr) -> Bool {
  match self.op {
    RecordNew(_) | RecordRead(_) | VariantNew(_, _) | ArrayLiteral(_, _) => true
    Plain("array.len") =>
      self.operands is [receiver] &&
      receiver.ty is (ArrayType(_, _) | BytesType | TextType | AbstractArrayRef)
    Plain(op) => !self.operands.is_empty() && total_scalar(op)
    _ => false
  }
}

///|
/// Both reachability and emission use this decision only when the
/// expression's value is unused. An opaque operation still needs all of
/// its operands, even if a surrounding arithmetic result is redundant.
priv enum DiscardAction {
  Omit
  VisitOperands
  Sequence(ArrayView[CheckedExpr], CheckedExpr)
  ConditionOnly(CheckedExpr)
  Branch(CheckedExpr, CheckedExpr, CheckedExpr, Bool?)
  Evaluate
}

///|
fn CheckedExpr::discard_action(
  self : CheckedExpr,
  totals : CommandTotals,
) -> DiscardAction {
  if self.op is Conditional(hint, ..) && self.operands is [condition, yes, no] {
    let left = yes.operands[0]
    let right = no.operands[0]
    if self.skippable_arms(totals) {
      ConditionOnly(condition)
    } else {
      Branch(condition, left, right, hint)
    }
  } else if self.op is ResultBlock && self.operands is [.. prefix, last] {
    // Only the last instruction leaves a value on the stack.
    Sequence(prefix, last)
  } else if self.total_operation() {
    VisitOperands
  } else if totals.target(self.op) is Some(index) && totals.can_skip(index) {
    VisitOperands
  } else if self.discardable_leaf() {
    Omit
  } else {
    Evaluate
  }
}

///|
priv enum ArmStep {
  Inspect(CheckedExpr)
  Remember(Instruction)
}

///|
/// Cache only the arms. The condition itself may still call or trap, in
/// which case an enclosing branch has to guard it. Literal branches are
/// already resolved by command_branch before inspecting their children.
fn CheckedExpr::skippable_arms(
  self : CheckedExpr,
  totals : CommandTotals,
) -> Bool {
  if self.op is Conditional(_, skip_arms=Some(result)) {
    return result
  }
  let pending : Array[ArmStep] = []
  fn schedule(branch : CheckedExpr) -> Unit {
    pending.push(Remember(branch.op))
    pending.push(Inspect(branch.operands[2].operands[0]))
    pending.push(Inspect(branch.operands[1].operands[0]))
  }
  schedule(self)
  let mut safe = true
  while pending.pop() is Some(step) {
    match step {
      Remember(Conditional(_, ..) as branch) => branch.skip_arms = Some(safe)
      Remember(_) => abort("expected conditional")
      Inspect(node) => {
        // After an effect, only the open ancestors need a negative result.
        if !safe {
          continue
        }
        let value = node.command_branch()
        if value.op is Conditional(_, skip_arms~) {
          pending.push(Inspect(value.operands[0]))
          match skip_arms {
            Some(result) => safe = result
            None => schedule(value)
          }
          continue
        }
        match value.discard_action(totals) {
          Omit => ()
          VisitOperands =>
            for operand in value.operands {
              pending.push(Inspect(operand))
            }
          Sequence(prefix, last) => {
            for statement in prefix {
              guard statement.op is Plain("drop") && statement.operands is [arg] else {
                safe = false
                break
              }
              pending.push(Inspect(arg))
            }
            pending.push(Inspect(last))
          }
          _ => safe = false
        }
      }
    }
  }
  safe
}

///|
/// A closure constructor only copies lexical values into a fresh environment.
/// Initializers of captured bindings have already run at the binding site.
fn CheckedExpr::discardable_leaf(self : CheckedExpr) -> Bool {
  if self.op is ClosureNew(_) {
    return true
  }
  guard self.operands.is_empty() else { return false }
  match self.op {
    I32Const(_)
    | LocalGet(_)
    | LiteralGet(_, _)
    | TextReference(_)
    | FunctionReference(_, _)
    | GlobalAccess(_, false) => true
    Plain(op) =>
      op.has_prefix("i32.const ") ||
      op.has_prefix("i64.const ") ||
      op.has_prefix("f32.const ") ||
      op.has_prefix("f64.const ") ||
      op.has_prefix("v128.const ") ||
      op.has_prefix("ref.null ")
    _ => false
  }
}

///|
/// Catch and suspension payloads arrive on the stack even for ignored
/// binders. Consume them in the same order as explicit local assignments.
fn local_store(layout : CommandLocals?, slot : Int32) -> String {
  let index = local_index(layout, slot)
  if index < 0 {
    "drop"
  } else {
    "local.set \{index}"
  }
}

///|
/// Run after deferred return types are resolved and before capture layout
/// or reachability. The source type of a propagated failure is still its
/// success type. Only the checked command body can discard the continuation.
fn FunctionRegistry::trim_command_exits(
  self : FunctionRegistry,
  root : CheckedExpr,
) -> CheckedExpr {
  if !self.has_known_failure {
    return root
  }
  // Walk strict operands in evaluation order without recursing on long
  // expressions. A branch arm or named block (including an immediate
  // lambda) can consume or bypass an exit, so stop propagation there.
  let path : Array[(CheckedExpr, Int32)] = []
  let mut node = root
  let mut index = 0
  let mut exits = false
  while true {
    if !exits && index < node.operands.length() {
      path.push((node, index))
      node = node.operands[index]
      index = 0
      continue
    }
    if node.op is (ReturnValue | InlineExit) {
      exits = true
    }
    guard path.pop() is Some((parent, i)) else { break }
    if exits && parent.strict_command_operand(i) {
      // A sequence prefix already consists of statements. For a call
      // or constructor the earlier values must instead be discarded.
      if i > 0 {
        let prefix = parent.operands[:i].to_owned()
        if !(parent.op is ResultBlock) {
          for j, value in prefix {
            prefix[j] = { ty: UnitType, op: Plain("drop"), operands: [value], }
          }
        }
        prefix.push(node)
        node = { ty: parent.ty, op: ResultBlock, operands: prefix, }
      } else {
        node = { ..node, ty: parent.ty, }
      }
    } else {
      parent.operands[i] = node
      node = parent
      index = i + 1
      exits = false
    }
  }
  node
}

///|
fn CheckedExpr::strict_command_operand(
  self : CheckedExpr,
  index : Int32,
) -> Bool {
  match self.op {
    ResultBlock
    | LocalSet(_)
    | LocalTee(_)
    | DirectCall(_, _)
    | LambdaCall(_, _)
    | VariantNew(_, _)
    | RecordNew(_)
    | RecordRead(_)
    | ArrayLiteral(_, _)
    | ImportedProcedure(_)
    | ReferenceCall(_, _)
    | GlobalAccess(_, _) => true
    Conditional(_, ..) | Plain("if") => index == 0
    Plain(op) => !op.has_prefix("block") && !op.has_prefix("loop")
    _ => false
  }
}
