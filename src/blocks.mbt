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
  unpack~ : (Form, Form)? = None,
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
  if unpack is Some(names) &&
    target.exits is Some(exits) &&
    self.records.pair_parts(self.registry.privacy, result) is Some((heap, a, b)) &&
    target.used {
    let body = checked.as_result(result)
    // Only split fresh constructors. A pair loaded from a local or returned
    // by a call can escape, and its evaluation must never be duplicated.
    fn fresh(value : CheckedExpr) -> Bool {
      value.op is RecordNew(h) && h == heap && value.operands.length() == 2
    }
    if (checked.ty is Never(_) || fresh(body)) &&
      exits.iter().all(args => fresh(args[0])) {
      let first = self.allocate_slot(a)
      let second = self.allocate_slot(b)
      for (binder, slot, ty) in [(names.0, first, a), (names.1, second, b)] {
        if binder is Symbol(name) && name != "_" {
          self.registry.observe_type(binder, ty)
          self.locals[name] = RuntimeLocal(slot, ty)
        }
      }
      // Each leave owns its operand array. Delay expanding it until all
      // exits have been checked so the ordinary path stays intact.
      for args in exits {
        let pair = args[0]
        args[0] = pair.operands[0]
        args.push(pair.operands[1])
      }
      let value = if checked.ty is Never(_) {
        checked.as_result(UnitType)
      } else {
        CheckedExpr::{
          ty: UnitType,
          op: Plain("br $block\{depth}"),
          operands: body.operands,
        }
      }
      return {
        ty: UnitType,
        op: BindBlockPair(depth, first, second, a, b),
        operands: [value],
      }
    }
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
