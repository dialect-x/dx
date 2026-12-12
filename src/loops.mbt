///|
priv struct LoopScope {
  depth : Int32
  label : String?
  parent : LoopScope?
}

///|
fn Scope::loop_target(
  self : Scope,
  name : String,
  args : ArrayView[Form],
) -> LoopScope raise CompileError {
  match args {
    [] => {
      guard self.active_loop is Some(target) else { raise OutsideLoop(name) }
      target
    }
    [Keyword(label)] => {
      let mut cursor = self.active_loop
      while cursor is Some(target) {
        if target.label == Some(label) {
          return target
        }
        cursor = target.parent
      }
      raise UnknownLoopLabel(label)
    }
    [_] => raise InvalidLoopLabel
    [Keyword(_), ..] => raise WrongArity(name, 1)
    _ => raise WrongArity(name, 0)
  }
}

///|
fn Scope::check_while(
  self : Scope,
  head : Form,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let (name, condition, body) = match args {
    [Keyword(label), condition, body] => (Some(label), condition, body)
    [Keyword(_), ..] =>
      raise self.registry.call_arity(head, "while", 3, args.length())
    [condition, body] => (None, condition, body)
    [_, _, _] => raise InvalidLoopLabel
    _ => raise self.registry.call_arity(head, "while", 2, args.length())
  }
  let cond = self.checked_operand(
    head,
    if name is Some(_) {
      1
    } else {
      0
    },
    condition,
    BoolType,
  )
  let depth = match self.active_loop {
    Some(parent) => parent.depth + 1
    None => 1
  }
  let target : LoopScope = { depth, label: name, parent: self.active_loop, }
  let body_scope = { ..self, active_loop: Some(target), }
  let label = depth.to_string()
  let action = body_scope.check_flow(body).as_result(UnitType)
  if cond.ty is Never(_) {
    return { ..cond, ty: Never(UnitType), }
  }
  let stop = CheckedExpr::{
    ty: UnitType,
    op: Plain("br_if 1"),
    operands: [{ ty: BoolType, op: Plain("i32.eqz"), operands: [cond], }],
  }
  let loop_body = CheckedExpr::{
    ty: UnitType,
    op: Plain("loop $continue" + label),
    operands: [
      stop,
      { ty: UnitType, op: Plain("drop"), operands: [action], },
      { ty: UnitType, op: Plain("br 0"), operands: [], },
    ],
  }
  {
    ty: UnitType,
    op: ResultBlock,
    operands: [
      {
        ty: UnitType,
        op: Plain("block $break" + label),
        operands: [loop_body],
      },
      { ty: UnitType, op: Plain("i32.const 0"), operands: [], },
    ],
  }
}
