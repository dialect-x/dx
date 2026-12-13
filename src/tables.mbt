///|
priv struct ModuleTables {
  segments : Map[String, Int32]
  annotations : Map[String, Form]
  segment_annotations : Map[Int32, Form]
  indices : Map[String, Int32]
  locals : Array[(String, ValueType, Form?)]
}

///|
fn table_limit(form : Form) -> Int64 raise CompileError {
  guard form is Number(n) && n >= 0 && n <= 4294967295 && n == n.trunc() else {
    raise InvalidTable
  }
  n.to_int64()
}

///|
fn ValueType::is_function_reference(self : ValueType) -> Bool {
  self
  is (FuncRef | NonNullFuncRef | NativeRef(_, _) | Nullable(NativeRef(_, _)))
}

///|
fn ValueType::is_table_element(self : ValueType) -> Bool {
  let heap = match self {
    Nullable(inner) => inner
    _ => self
  }
  self.is_function_reference() ||
  heap
  is (ExternRef
  | ExceptionRef
  | EqRef
  | I31Ref
  | AbstractStructRef
  | AbstractArrayRef)
}

///|
fn ValueType::table_signature(self : ValueType) -> ValueType? {
  match self {
    NativeRef(_, _) => Some(self)
    Nullable(NativeRef(_, _) as signature) => Some(signature)
    _ => None
  }
}

///|
fn TypeEnv::null_function_constant(
  self : TypeEnv,
  form : Form,
  expected : ValueType,
  malformed : CompileError,
) -> String raise CompileError {
  match form {
    List([Symbol("ref/null-func")]) if expected is FuncRef => "ref.null func"
    List([Symbol("ref/null"), annotation]) => {
      let ty = self.parse_type(annotation) catch { _ => raise malformed }
      guard ty is NativeRef(_, _) &&
        expected is (Nullable(NativeRef(_, _)) | FuncRef) else {
        raise malformed
      }
      let actual = Nullable(ty)
      if !actual.widens_to(expected) {
        require_type(actual, expected)
      }
      "ref.null " + ty.heap_name().unwrap()
    }
    _ => raise malformed
  }
}

///|
fn collect_tables(
  forms : Array[Form],
  package_tables : Set[String],
  records : TypeEnv,
  import_fields : Map[Int32, String],
) -> ModuleTables raise CompileError {
  let indices : Map[String, Int32] = Map([])
  let annotations : Map[String, Form] = Map([])
  let locals = []
  for kind in ["import/table", "table"] {
    for position, form in forms {
      guard form is List([Symbol(tag), .. args]) && tag == kind else {
        continue
      }
      let (name, host, descriptor) = match (kind, args) {
        ("import/table", [Symbol(name), Text(owner), Text(field), .. rest]) =>
          (name, Some((owner, field)), rest)
        ("import/table", _) => raise InvalidImport
        (_, [Symbol(name), .. rest]) => (name, None, rest)
        _ => raise InvalidTable
      }
      guard descriptor is [annotation, low, .. rest] else { raise InvalidTable }
      validate_function_name(name, package_member=package_tables.contains(name))
      let minimum = table_limit(low)
      let (limits, target) = match rest {
        [.. limits, Keyword("init"), initializer] if kind == "table" =>
          (limits, Some(initializer))
        _ => (rest, None)
      }
      let bounds = match limits {
        [] => minimum.to_string()
        [high] => {
          let maximum = table_limit(high)
          guard maximum >= minimum else { raise InvalidTable }
          minimum.to_string() + " " + maximum.to_string()
        }
        _ => raise InvalidTable
      }
      let ty = records.parse_type(annotation) catch { _ => raise InvalidTable }
      guard ty.is_table_element() else { raise InvalidTable }
      if !(ty is (FuncRef | Nullable(_))) && kind == "table" && target is None {
        raise InvalidTable
      }
      annotations[name] = annotation
      if host is Some((owner, field)) {
        let out = StringBuilder()
        write_import_prefix(out, owner, field)
        out.write_string(" (table " + bounds + " " + ty.wat() + "))")
        import_fields[position] = out.to_string()
      } else {
        locals.push((bounds, ty, target))
      }
      guard !indices.contains(name) else { raise DuplicateName(name) }
      indices[name] = indices.length()
    }
  }
  {
    segments: Map([]),
    annotations,
    segment_annotations: Map([]),
    indices,
    locals,
  }
}

///|
fn FunctionRegistry::reference_entry(
  self : FunctionRegistry,
  form : Form,
  ty : ValueType,
  records : TypeEnv,
  malformed : CompileError,
) -> String raise CompileError {
  let (value, expected) = constant_operand_type(
    form, ty, self, records, malformed,
  )
  match value {
    List([Symbol("global/get"), .. args]) =>
      constant_global_read(
        args,
        expected,
        self,
        self.globals.length(),
        malformed,
      )
    List([Symbol("ref/null"), annotation]) if expected is Nullable(inner) => {
      let heap = records.parse_type(annotation) catch { _ => raise malformed }
      guard heap == inner else { raise malformed }
      "ref.null " + heap.heap_name().unwrap()
    }
    _ if expected is I31Ref =>
      i31_constant(value, self, self.globals.length(), malformed)
    _ => raise malformed
  }
}

///|
fn FunctionRegistry::emit_local_tables(
  self : FunctionRegistry,
  out : StringBuilder,
  records : TypeEnv,
) -> Unit raise CompileError {
  for table in self.tables.locals {
    let (bounds, ty, target) = table
    out.write_string(" (table " + bounds + " " + ty.wat())
    match target {
      Some(init) if !ty.is_function_reference() => {
        let entry = self.reference_entry(init, ty, records, InvalidTable)
        out.write_string(" (\{entry})")
      }
      Some(List([Symbol("ref/values"), Symbol(name)])) =>
        out.write_string(
          " (ref.func " +
          self.values_reference(name, records, expected=Some(ty)) +
          ")",
        )
      Some(List([Symbol("ref/func"), Symbol(name)])) => {
        let index = self.initializer_target(name, ty, records)
        self.referenced_functions.insert(index)
        out.write_string(" (ref.func \{self.host_target(index)})")
      }
      Some(List([Symbol("global/get"), .. args])) => {
        let read = constant_global_read(
          args,
          ty,
          self,
          self.globals.length(),
          InvalidTable,
        )
        out.write_string(" (" + read + ")")
      }
      Some(init) => {
        let constant = records.null_function_constant(init, ty, InvalidTable)
        out.write_string(" (\{constant})")
      }
      None => ()
    }
    out.write_char(')')
  }
}

///|
fn ModuleTables::index(
  self : ModuleTables,
  name : String,
) -> Int32 raise CompileError {
  guard self.indices.get(name) is Some(index) else { raise UnknownTable(name) }
  index
}

///|
fn ModuleTables::segment(
  self : ModuleTables,
  form : Form,
) -> Int32 raise CompileError {
  guard form is Symbol(name) else { raise InvalidElements }
  guard self.segments.get(name) is Some(id) else { raise UnknownElements(name) }
  id
}

///|
fn Scope::segment_element_type(
  self : Scope,
  id : Int32,
) -> ValueType raise CompileError {
  self.records.parse_type(self.registry.tables.segment_annotations[id])
}

///|
fn Scope::table_transfer(
  self : Scope,
  op : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args is [dest, src, .. values] && values.length() == 3 else {
    raise WrongArity(op, 5)
  }
  guard dest is Symbol(dst_name) else { raise InvalidTable }
  let dst = self.registry.tables.index(dst_name)
  let destination = self.table_element_type(dst_name)
  let instruction = if op == "table/init" {
    let segment = self.registry.tables.segment(src)
    let element = self.segment_element_type(segment)
    if !element.can_copy_into(destination) {
      raise InvalidElements
    }
    "table.init \{dst} $segment\{segment}"
  } else {
    guard src is Symbol(name) else { raise InvalidTable }
    let source = self.registry.tables.index(name)
    let element = self.table_element_type(name)
    if !element.can_copy_into(destination) {
      raise InvalidTable
    }
    "table.copy \{dst} \{source}"
  }
  let operands = []
  for form in values {
    operands.push(self.strict_operand(form, I32))
  }
  strict_operation(UnitType, Plain(instruction), operands).with_unit_result()
}

///|
fn FunctionRegistry::element_target(
  self : FunctionRegistry,
  target : String,
) -> Int32 raise CompileError {
  guard self.templates.get(target) is Some(def) else {
    raise UnknownElementTarget(target)
  }
  guard def.type_params.is_empty() else {
    raise GenericElementTarget(
      self.privacy.original.get(target).unwrap_or(target),
    )
  }
  self.indices[(target, [])]
}

///|
fn FunctionRegistry::values_reference(
  self : FunctionRegistry,
  name : String,
  records : TypeEnv,
  expected~ : ValueType? = None,
) -> String raise CompileError {
  let args = if expected is Some(ty) &&
    ty.table_signature() is Some(NativeRef(sig, _)) &&
    self.templates.get(name) is Some(template) &&
    !template.type_params.is_empty() {
    let signature = records.native_signatures[sig].map(t => Some(t))
    let bindings = records.values_bindings(self.privacy, template, signature)
    Some(template.initializer_arguments(bindings))
  } else {
    None
  }
  let (_, actual, target) = self.values_target(name, records, args)
  if expected is Some(ty) && ty.table_signature() is Some(signature) {
    require_type(actual, signature)
  }
  target
}

///|
fn Function::values_type(
  self : Function,
  records : TypeEnv,
  privacy : PrivateFunctions,
  symbolic~ : Bool = false,
) -> ValueType raise CompileError {
  let layout = records.abi_results(
    privacy,
    self.result,
    enum_refs=true,
    symbolic~,
  )
  guard self.result == UnitType || layout is Some(_) else {
    raise ExpectedWasmResultPair(self.result.name())
  }
  records.native_type(
    [..self.params.map(p => p.1), ResultVector(native_results(layout))],
  )
}

///|
fn FunctionRegistry::values_target(
  self : FunctionRegistry,
  name : String,
  records : TypeEnv,
  args : Array[ValueType]?,
) -> (Int32, ValueType, String) raise CompileError {
  let index = match args {
    None => self.element_target(name)
    Some(types) => self.specialize(self.templates[name], types, records)
  }
  let decl = self.functions[index]
  let signature = decl.values_type(records, self.privacy)
  let target = if self.imported.contains(name) &&
    (decl.result == UnitType || self.multi_result_imports.contains(index)) {
    if !(self.command_globals is Some(graph) && graph.owner is Some(_)) {
      self.referenced_functions.insert(index)
    }
    self.host_target(index)
  } else {
    if self.command_globals is Some(graph) && graph.owner is Some(owner) {
      graph.callbacks[owner] = Values(index)
    } else {
      self.values_references.insert(index)
    }
    self.host_values_target(index)
  }
  (index, signature, target)
}

///|
fn emit_elements(
  out : StringBuilder,
  forms : Array[Form],
  registry : FunctionRegistry,
  records : TypeEnv,
) -> Unit raise CompileError {
  for form in forms {
    let (items, declared, passive) = match form {
      List([Symbol("elements"), .. args]) => {
        guard args is [Symbol(name), base, List([Symbol("list"), .. items])] else {
          raise InvalidElements
        }
        let table = registry.tables.index(name)
        out.write_string(" (elem (table \{table}) ")
        emit_segment_offset(out, base, registry, InvalidElements)
        (items, Some(registry.tables.annotations[name]), None)
      }
      List([Symbol("passive-elements"), .. args]) => {
        let (name, annotation, items) = match args {
          [Symbol(name), List([Symbol("list"), .. items])] =>
            (name, None, items)
          [Symbol(name), annotation, List([Symbol("list"), .. items])] =>
            (name, Some(annotation), items)
          _ => raise InvalidElements
        }
        validate_function_name(
          name,
          package_member=registry.privacy.package_elements.contains(name),
        )
        let segments = registry.tables.segments
        guard !segments.contains(name) else { raise DuplicateName(name) }
        let id = segments.length()
        segments[name] = id
        out.write_string(" (elem $segment\{id}")
        (items, annotation, Some(id))
      }
      _ => continue
    }
    // Global reads need expression encoding even when every entry is non-null.
    // Without an explicit passive type, allow a nullable seed.
    let expression_entries = items.any(item => {
      item is List([Symbol("ref/null-func" | "ref/null" | "global/get"), ..])
    })
    let annotation = declared.unwrap_or(
      if expression_entries {
        Symbol("funcref")
      } else {
        Symbol("non-null-funcref")
      },
    )
    let ty = records.parse_type(annotation) catch { _ => raise InvalidElements }
    guard ty.is_table_element() else { raise InvalidElements }
    if passive is Some(id) {
      registry.tables.segment_annotations[id] = annotation
    }
    let typed = passive is Some(_) || !(ty is FuncRef) || expression_entries
    out.write_string(if typed { " " + ty.wat() } else { " func" })
    for item in items {
      match item {
        _ if !ty.is_function_reference() ||
          item is List([Symbol("global/get"), ..]) => {
          let entry = registry.reference_entry(
            item,
            ty,
            records,
            InvalidElements,
          )
          out.write_string(" (\{entry})")
        }
        List([Symbol("ref/values"), Symbol(target)]) => {
          let name = registry.values_reference(
            target,
            records,
            expected=Some(ty),
          )
          out.write_string(
            if typed {
              " (ref.func \{name})"
            } else {
              " \{name}"
            },
          )
        }
        Symbol(target) => {
          let index = registry.initializer_target(target, ty, records)
          let entry = registry.host_target(index)
          out.write_string(
            if typed {
              " (ref.func \{entry})"
            } else {
              " \{entry}"
            },
          )
        }
        _ => {
          let constant = records.null_function_constant(
            item,
            ty,
            InvalidElements,
          )
          out.write_string(" (\{constant})")
        }
      }
    }
    out.write_char(')')
  }
}

///|
fn Scope::table_call(
  self : Scope,
  head : Form,
  op : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args
    is [Symbol(name), index, List([Symbol("list"), .. params]), ret, .. values] else {
    raise InvalidTableCall
  }
  let table = self.registry.tables.index(name)
  let result = self.records.resolve_type(ret, self.decl.bindings) catch {
    _ => raise InvalidTableCall
  }
  let element = self.table_element_type(name)
  guard element.is_function_reference() else { raise InvalidTableCall }
  let signature_type = element.table_signature()
  let native = signature_type is Some(_)
  let pair_types = if op == "table/call-values" {
    guard self.records.abi_results(self.registry.privacy, result)
      is Some(layout) else {
      raise InvalidTableCall
    }
    Some(layout)
  } else {
    guard native ||
      result == UnitType ||
      self.records.is_abi_value(result, boolean=true) else {
      raise InvalidTableCall
    }
    None
  }
  let values_abi = pair_types is Some(_) || result == UnitType
  let types = []
  for param in params {
    let ty = self.records.resolve_type(param, self.decl.bindings) catch {
      _ => raise InvalidTableCall
    }
    guard native || self.records.is_abi_value(ty, boolean=true) else {
      raise InvalidTableCall
    }
    types.push(ty)
  }
  guard values.length() == types.length() else {
    raise WrongArity(op, types.length() + 4)
  }
  let void_result = match signature_type {
    Some(NativeRef(sig, _)) =>
      self.records.native_signatures[sig].last() is Some(ResultVector([]))
    _ => !native
  }
  let call_signature = if signature_type is Some(NativeRef(sig, _) as signature) {
    let parts = types.copy()
    parts.push(
      if pair_types is Some(layout) {
        ResultVector(layout.types)
      } else if void_result && result == UnitType {
        ResultVector([])
      } else {
        result
      },
    )
    require_type(self.records.native_type(parts), signature)
    table.to_string() + " (type $native\{sig})"
  } else if !self.checking_template &&
    !values_abi &&
    (result == BoolType || types.contains(BoolType)) {
    // Erased tables need the same signature marker as a typed callback.
    let parts = types.copy()
    parts.push(result)
    let sig = self.records.native_index(parts)
    table.to_string() + " (type $native\{sig})"
  } else if !self.checking_template &&
    values_abi &&
    self.registry.values_signature(types, native_results(pair_types))
    is Some(name) {
    table.to_string() + " (type \{name})"
  } else {
    let signature = StringBuilder()
    signature.write_string(table.to_string())
    for ty in types {
      signature.write_string(" (param " + ty.wat() + ")")
    }
    if pair_types is Some(values) {
      write_result_types(signature, values.types)
    } else if result != UnitType {
      signature.write_string(" (result " + result.wat() + ")")
    }
    signature.to_string()
  }
  let index = self.strict_operand(index, I32)
  let slot = self.allocate_slot(I32)
  let operands = []
  for i, arg in values {
    operands.push(self.strict_operand(arg, types[i]))
  }
  if index.ty is Never(_) {
    return { ..index, ty: Never(result), }
  }
  operands.push({ ty: I32, op: LocalGet(slot), operands: [], })
  // Even a tail call can trap during dispatch, before replacing the caller.
  // Keep the marker with the immediates for both opcode choices.
  let call_signature = if self.instruction_position(head)
    is Some((line, column)) {
    "(;dx.trap \{line} \{column};) " + call_signature
  } else {
    call_signature
  }
  let op = if void_result && result == UnitType {
    IndirectProcedure(call_signature)
  } else if pair_types is Some(pair) {
    let normalizer = if self.checking_template {
      None
    } else {
      self.registry.pair_normalizer(pair)
    }
    IndirectPair(call_signature, pair.heaps, normalizer)
  } else {
    IndirectCall(call_signature)
  }
  let call = strict_operation(result, op, operands)
  {
    ty: call.ty,
    op: ResultBlock,
    operands: [{ ty: UnitType, op: LocalSet(slot), operands: [index], }, call],
  }
}

///|
fn Scope::table_element_type(
  self : Scope,
  name : String,
) -> ValueType raise CompileError {
  self.records.parse_type(self.registry.tables.annotations[name])
}

///|
fn TypeEnv::native_bindings(
  self : TypeEnv,
  template : FunctionTemplate,
  sig : Int32,
) -> Map[String, ValueType] raise CompileError {
  self.callback_bindings(
    template,
    template.name,
    Some(self.native_signatures[sig].map(t => Some(t))),
  )
}

///|
fn FunctionRegistry::initializer_target(
  self : FunctionRegistry,
  name : String,
  expected : ValueType,
  records : TypeEnv,
) -> Int32 raise CompileError {
  if expected.table_signature() is Some(NativeRef(sig, _) as signature) {
    guard self.templates.get(name) is Some(template) else {
      raise UnknownElementTarget(name)
    }
    let bindings = records.native_bindings(template, sig)
    let args = template.initializer_arguments(bindings)
    let index = self.specialize(template, args, records)
    let actual = self.function_reference_type(
      self.functions[index],
      records,
      index,
      Some(signature),
      false,
    )
    require_type(actual, signature)
    return index
  }
  self.element_target(name)
}

///|
fn FunctionTemplate::initializer_arguments(
  self : FunctionTemplate,
  bindings : Map[String, ValueType],
) -> Array[ValueType] raise CompileError {
  let args = []
  for param in self.type_params {
    guard bindings.get(param) is Some(ty) else { raise CannotInfer(param) }
    args.push(ty)
  }
  args
}

///|
// Only incomplete result vectors need per-slot hints.
// Keep them out of ValueType so no unresolved slot can enter a concrete Wasm signature.
priv struct NativeHints {
  parts : Array[ValueType?]
  slots : Array[ValueType?]
}

///|
fn TypeEnv::native_hints(
  self : TypeEnv,
  pattern : Form,
  params : Array[String],
  bindings : Map[String, ValueType],
) -> NativeHints? raise CompileError {
  guard self.expand_outer_aliases(pattern, params)
    is List([Symbol("FnRef" | "cont/T" as kind), .. inputs, result]) else {
    return None
  }
  let parts = inputs.map(input => self.argument_hint(input, params, bindings))
  if result.native_results_slot(kind, inputs.length(), inputs.length() + 1)
    is Some(results) {
    let slots = results.map(slot => self.argument_hint(slot, params, bindings))
    if slots.any(slot => slot is None) {
      parts.push(None)
      return Some({ parts, slots, })
    }
    parts.push(Some(ResultVector(slots.map(slot => slot.unwrap()))))
  } else {
    parts.push(self.argument_hint(result, params, bindings))
  }
  Some({ parts, slots: [], })
}

///|
// Scheduling and specialization must see the same constraints.
// Walk the right spine only.
// A pair in a left field is one native reference.
fn Scope::reference_bindings(
  self : Scope,
  template : FunctionTemplate,
  hints : NativeHints,
  values : Bool,
) -> Map[String, ValueType] raise CompileError {
  if !values {
    return self.records.callback_bindings(
      template,
      template.name,
      Some(hints.parts),
    )
  }
  let bindings = self.records.values_bindings(
    self.registry.privacy,
    template,
    hints.parts,
  )
  if hints.slots.is_empty() {
    return bindings
  }
  let params = template.type_params
  let mut rest = template.result
  for i, slot in hints.slots {
    if i + 1 == hints.slots.length() {
      if slot is Some(ty) {
        self.records.unify_argument(rest, ty, params, bindings)
      }
      break
    }
    guard self.records.expand_outer_aliases(rest, params)
      is List([Symbol("pair/T"), left, right]) else {
      // A parameter may stand for a whole pair suffix.
      // Only a complete suffix can determine that parameter.
      let suffix = hints.slots[i:]
      if suffix.iter().all(t => t is Some(_)) {
        let types = suffix.map(t => t.unwrap())
        self.records.unify_argument(
          rest,
          self.continuation_reply(types[:]).0,
          params,
          bindings,
        )
      }
      break
    }
    if slot is Some(ty) {
      self.records.unify_argument(left, ty, params, bindings)
    }
    rest = right
  }
  self.records.infer_item_parameters(template, bindings)
  bindings
}

///|
// A values entry exposes slots, but the template declares a dX result.
fn TypeEnv::values_bindings(
  self : TypeEnv,
  privacy : PrivateFunctions,
  template : FunctionTemplate,
  signature : Array[ValueType?],
) -> Map[String, ValueType] raise CompileError {
  let parts = signature.copy()
  if parts.last() is Some(Some(ResultVector(types))) {
    parts[parts.length() - 1] = Some(self.native_reply(privacy, types[:]).0)
  }
  self.callback_bindings(template, template.name, Some(parts))
}

///|
fn Scope::values_entry(
  self : Scope,
  token : Form,
  key : String,
  types : Array[ValueType]?,
) -> CheckedExpr raise CompileError {
  if self.checking_template {
    if types is None {
      ignore(self.registry.element_target(key))
    }
    let decl = self.registry.templates[key].instantiate(
      types.unwrap_or([]),
      self.records,
    )
    let ty = decl.values_type(
      self.records,
      self.registry.privacy,
      symbolic=true,
    )
    self.registry.observe_type(token, ty)
    return { ty, op: Plain(""), operands: [], }
  }
  let (index, ty, target) = self.registry.values_target(
    key,
    self.records,
    types,
  )
  self.registry.observe_type(token, ty)
  { ty, op: FunctionReference(index, target), operands: [], }
}
