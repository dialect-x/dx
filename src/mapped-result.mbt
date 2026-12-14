///|
/// The enclosing error type constrains the mapper's output, never the input.
/// Keep the successful payload hint for constructors and generic factories.
fn Scope::check_mapped_result(
  self : Scope,
  head : Form,
  arg : Form,
  mapper : Form,
  success : ValueType?,
) -> CheckedExpr raise CompileError {
  let input = self.mapper_input(mapper)
  let value = if self.registry.privacy.has_std_result &&
    (success is Some(_) || input is Some(_)) {
    fn annotation(ty : ValueType?) -> Form {
      match ty {
        Some(t) =>
          self.records.result_annotation(t, shadowed=Some(self.decl.bindings))
        None => Symbol("_")
      }
    }
    if success is Some(ok) && input is Some(err) {
      let target = self.records.instantiate_nominal(
        "result/T",
        self.records.template_for("result/T", 2),
        [ok, err],
      )
      self.check(arg, hint=Some(target))
    } else {
      let slot = Form::List([
        Symbol("result/T"),
        annotation(success),
        annotation(input),
      ])
      self.run_check(self.partial_operand_step(arg, slot))
    }
  } else {
    self.check(arg)
  }
  guard self.result_parts(value.ty) is Some((src, ok, err)) else {
    raise self.propagation_error(head, ExpectedResult(value.ty.name()))
  }
  let expected = match self.returns.ty {
    Some(ty) => {
      guard self.result_parts(ty) is Some((_, _, output)) else {
        raise self.propagation_error(head, ExpectedResultReturn(ty.name()))
      }
      Some(output)
    }
    None => self.returns.propagated_error
  }
  let known = self.known_variant(value, src, 1)
  let stored = if known { err } else { value.ty }
  let slot = self.allocate_slot(stored)
  let saved : CheckedExpr = { ty: stored, op: LocalGet(slot), operands: [], }
  let payload = if known { saved } else { variant_payload(saved, src, 1, err) }
  let mapped = self.map_failure(head, mapper, payload, expected)
  if self.returns.ty is None && self.returns.propagated_error is None {
    self.returns.propagated_error = Some(mapped.ty)
  }
  self.with_return_target(ok, ResultBlock, target => {
    guard self.result_parts(target) is Some((dst, _, output)) else {
      raise self.propagation_error(head, ExpectedResultReturn(target.name()))
    }
    if mapped.ty != output {
      raise self.registry.argument_mismatch(
        head,
        2,
        output,
        mapped.ty,
        TypeMismatch(output.name(), mapped.ty.name()),
        position=Some((2, Some("map-error"))),
      )
    }
    self.propagate_variant(
      value,
      target,
      src,
      dst,
      ok,
      Some(err),
      mapped=(slot, mapped),
    )
  })
}

///|
fn Scope::map_failure(
  self : Scope,
  head : Form,
  mapper : Form,
  payload : CheckedExpr,
  expected : ValueType?,
) -> CheckedExpr raise CompileError {
  let signature = [Some(payload.ty), expected]
  let callback = match mapper {
    List([Symbol("lambda") as token, .. forms]) => {
      if self.registry.command_targets is Some(_) {
        let finish = self.begin_lambda(
          token,
          forms,
          Some(signature),
          None,
          contract=Some(signature),
          inline_args=Some([payload]),
        )
        return finish()
      }
      self.check_lambda(token, forms, Some(signature))
    }
    Symbol(name) if expected is None =>
      self.lookup(mapper, name, Some(signature))
    _ =>
      self.check(
        mapper,
        hint=expected.map(output => {
          self.records.closure_type([payload.ty, output])
        }),
      )
  }
  if !(callback.ty is ClosureType(index, _) &&
    self.records.signatures[index] is [input, output] &&
    input == payload.ty &&
    (expected is None || expected == Some(output))) {
    let want = "(-> " +
      payload.ty.name() +
      " " +
      expected.map(t => t.name()).unwrap_or("_") +
      ")"
    let got = callback.ty.name()
    if self.registry.token_location(head, target=Argument(2, false))
      is Some((file, line, column, name)) {
      let privacy = self.registry.privacy
      raise LabeledArgumentTypeAt(
        file,
        line,
        column,
        name,
        "map-error",
        privacy.local_type_name(file, want),
        privacy.local_type_name(file, got),
      )
    }
    raise TypeMismatch(want, got)
  }
  self
  .prepare_apply(callback, [mapper][:], "apply", head, operands=[payload])
  .finish(self)
}

///|
/// Read a declared input without evaluating the mapper or capturing locals.
/// A successful constructor has no error payload to infer this type from.
fn Scope::mapper_input(
  self : Scope,
  mapper : Form,
) -> ValueType? raise CompileError {
  match mapper {
    Symbol(name) => {
      if self.local_binding(name)
        is Some(RuntimeLocal(_, ClosureType(id, _), _)) &&
        self.records.signatures[id] is [input, _] {
        return Some(input)
      }
      if self.named_callback(name) is Some(template) &&
        template.params is [(_, ty)] {
        return self.records.argument_hint(ty, template.type_params, Map([]))
      }
      None
    }
    List([Symbol("lambda"), List([Symbol("list"), List([Symbol(_), ty])]), ..]) if ty.first_type_hole()
      is None => Some(self.records.resolve_type(ty, self.decl.bindings))
    _ => None
  }
}
