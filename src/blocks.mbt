///|
priv struct NamedBlockScope {
  name : String
  depth : Int32
  hint : ValueType?
  parent : NamedBlockScope?
  result : ReturnContext
  mut used : Bool
}

///|
fn Scope::check_named_block(
  self : Scope,
  args : ArrayView[Form],
  hint~ : ValueType?,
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
      return {
        ty: Never(UnitType),
        op: Plain("br $block\{target.depth}"),
        operands: [value],
      }
    }
    cursor = target.parent
  }
  raise UnknownBlockLabel(name)
}
