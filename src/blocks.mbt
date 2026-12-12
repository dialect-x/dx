///|
priv struct NamedBlockScope {
  name : String
  depth : Int32
  hint : ValueType?
  parent : NamedBlockScope?
  result : ReturnContext
  mut used : Bool
  exits : Array[Array[CheckedExpr]]?
}

///|
fn Scope::check_named_block(
  self : Scope,
  args : ArrayView[Form],
  hint~ : ValueType?,
  unpack~ : Form? = None,
) -> CheckedExpr raise CompileError {
  let (label, annotation, body) = match args {
    [label, body] => (label, None, body)
    [label, annotation, body] => (label, Some(annotation), body)
    _ => raise WrongArity("block", 2)
  }
  guard label is Keyword(name) else { raise InvalidBlockLabel }
  let declared = match annotation {
    Some(form) => Some(self.records.resolve_type(form, self.decl.bindings))
    None => None
  }
  let depth = match self.active_block {
    Some(parent) => parent.depth + 1
    None => 1
  }
  let target : NamedBlockScope = {
    name,
    depth,
    hint,
    result: { ty: declared, propagated_error: None, pending: None, },
    parent: self.active_block,
    used: false,
    exits: if unpack is Some(_) {
      Some([])
    } else {
      None
    },
  }
  let inner = { ..self, active_block: Some(target), }
  let checked = inner.check_flow(body, hint=target.result_hint())
  if !target.used && checked.ty is Never(_) {
    return match declared {
      Some(result) => { ..checked, ty: Never(result), }
      None => checked
    }
  }
  target.result.observe(checked.ty)
  let result = target.result.ty.unwrap()
  if unpack is Some(pattern) &&
    target.exits is Some(exits) &&
    target.used &&
    self.bind_block_results(pattern, depth, exits, checked, result)
    is Some(block) {
    return block
  }
  let value = checked.as_result(result)
  if target.used {
    { ty: result, op: NamedBlock(depth), operands: [value], }
  } else {
    value
  }
}

///|
fn NamedBlockScope::result_hint(self : NamedBlockScope) -> ValueType? {
  match self.result.ty {
    Some(_) => self.result.ty
    None => self.hint
  }
}

///|
fn Scope::check_leave(
  self : Scope,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args is [label, form] else { raise WrongArity("leave", 2) }
  guard label is Keyword(name) else { raise InvalidBlockLabel }
  let mut cursor = self.active_block
  while cursor is Some(target) {
    if target.name == name {
      let value = self.check_flow(form, hint=target.result_hint())
      if value.ty is Never(_) {
        return value
      }
      target.result.observe(value.ty)
      target.used = true
      let operands = [value]
      if target.exits is Some(exits) {
        exits.push(operands)
      }
      return {
        ty: Never(UnitType),
        op: Plain("br $block\{target.depth}"),
        operands,
      }
    }
    cursor = target.parent
  }
  raise UnknownBlockLabel(name)
}

///|
// Flatten only the pair nodes the pattern actually opens. A pair bound to
// a name stays a single reference, even when it is itself a constructor.
fn Scope::block_fields(
  self : Scope,
  pattern : Form,
  value : CheckedExpr,
) -> Array[(Form, CheckedExpr)]? {
  let pending = [(pattern, value)]
  let fields = []
  while pending.pop() is Some((binder, current)) {
    match binder {
      Symbol(_) => fields.push((binder, current))
      List([Symbol("list"), left, right]) => {
        guard self.records.pair_parts(self.registry.privacy, current.ty)
          is Some((heap, _, _)) &&
          current.op is RecordNew(index) &&
          index == heap &&
          current.operands is [first, second] else {
          return None
        }
        pending.push((right, second))
        pending.push((left, first))
      }
      _ => return None
    }
  }
  Some(fields)
}

///|
fn Scope::bind_block_results(
  self : Scope,
  pattern : Form,
  depth : Int32,
  exits : Array[Array[CheckedExpr]],
  checked : CheckedExpr,
  result : ValueType,
) -> CheckedExpr? raise CompileError {
  // Keep the ordinary representation if any path returns an existing pair.
  // Do not change a leave's operands until every path has been checked.
  let expanded = []
  for args in exits {
    guard self.block_fields(pattern, args[0]) is Some(fields) else {
      return None
    }
    expanded.push(fields)
  }
  let body = if checked.ty is Never(_) {
    checked.as_result(UnitType)
  } else {
    guard self.block_fields(pattern, checked.as_result(result)) is Some(fields) else {
      return None
    }
    CheckedExpr::{
      ty: UnitType,
      op: Plain("br $block\{depth}"),
      operands: fields.map(field => field.1),
    }
  }
  let slots = []
  for (binder, field) in expanded[0] {
    let slot = self.allocate_slot(field.ty)
    slots.push((slot, field.ty))
    if binder is Symbol(name) && name != "_" {
      self.registry.observe_type(binder, field.ty)
      self.locals[name] = RuntimeLocal(slot, field.ty)
    }
  }
  for i, args in exits {
    args.clear()
    for (_, field) in expanded[i] {
      args.push(field)
    }
  }
  Some({ ty: UnitType, op: BindBlockResults(depth, slots), operands: [body], })
}
