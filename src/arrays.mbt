///|
fn TypeEnv::array_index(self : TypeEnv, element : ValueType) -> Int32 {
  if self.array_indices.get(element) is Some(index) {
    return index
  }
  let index = self.array_elements.length()
  self.array_indices[element] = index
  self.array_elements.push(element)
  index
}

///|
fn TypeEnv::array_type(self : TypeEnv, element : ValueType) -> ValueType {
  ArrayType(self.array_index(element), "(array/T " + element.name() + ")")
}

///|
fn array_arity(name : String) -> Int32? {
  match name {
    "array/length" => Some(1)
    "array/repeat" | "array/get" => Some(2)
    "array/set" => Some(3)
    "array/fill" => Some(4)
    "array/copy" => Some(5)
    _ => None
  }
}

///|
fn Scope::array_operation(
  self : Scope,
  name : String,
  arity : Int32,
  args : ArrayView[Form],
  hint : ValueType?,
) -> CheckedExpr raise CompileError {
  guard args.length() == arity else { raise WrongArity(name, arity) }
  if name is ("array/set" | "array/fill" | "array/copy") {
    return self.array_write(name, args)
  }
  if name == "array/repeat" {
    let element = match hint {
      Some(ArrayType(index, _)) => Some(self.records.array_elements[index])
      _ => None
    }
    let receiver = self.check(args[0], hint=element)
    let size = self.strict_operand(args[1], I32)
    let ty = self.records.array_type(receiver.ty)
    let index = self.records.array_indices[receiver.ty]
    return strict_operation(ty, Plain("array.new $a\{index}"), [receiver, size])
  }
  let receiver = self.check(args[0])
  if name == "array/length" &&
    receiver.ty is (AbstractArrayRef | ArrayType(_, _)) {
    return self.array_length(receiver)
  }
  guard receiver.ty is ArrayType(index, _) else {
    raise ExpectedArray(receiver.ty.name())
  }
  let at = self.strict_operand(args[1], I32)
  if self.fixed_item(receiver, args[1]) is Some(item) {
    return { ..item, ty: self.records.array_elements[index], }
  }
  strict_operation(
    self.records.array_elements[index],
    Plain("array.get $a\{index}"),
    [receiver, at],
  )
}

///|
/// Keep the checked literal in discard position so the command pass visits its elements once, including any host calls and potentially trapping work.
fn Scope::array_length(self : Scope, receiver : CheckedExpr) -> CheckedExpr {
  if self.registry.command_targets is Some(_) &&
    receiver.op is ArrayLiteral(_, _) {
    let size = receiver.operands.length()
    return sequence_result(
      [{ ty: UnitType, op: Plain("drop"), operands: [receiver], }],
      None,
      { ty: I32, op: Plain("i32.const \{size}"), operands: [], },
    )
  }
  strict_operation(I32, Plain("array.len"), [receiver])
}

///|
/// Select only an in-bounds literal index.
/// Dynamic and invalid indices still go through Wasm bounds checking after the elements are evaluated.
fn Scope::fixed_item(
  self : Scope,
  receiver : CheckedExpr,
  index : Form,
) -> CheckedExpr? raise CompileError {
  guard self.registry.command_targets is Some(_) &&
    receiver.op is ArrayLiteral(_, _) &&
    index is Number(n) else {
    return None
  }
  let at = i32_literal(n)
  let items = receiver.operands
  guard at >= 0 && at < items.length() else { return None }
  Some(self.project_operand(items, at, []))
}

///|
fn ValueType::array_heap_or_exit(self : ValueType) -> Int32? raise CompileError {
  match self {
    ArrayType(index, _) => Some(index)
    Never(_) => None
    other => raise ExpectedArray(other.name())
  }
}

///|
/// Tables, arrays and segments can copy entries into wider slots.
/// This does not change the type of either container or allow mutable aliasing.
fn ValueType::can_copy_into(self : ValueType, target : ValueType) -> Bool {
  if self == target || self.widens_to(target) {
    return true
  }
  let (source, dest) = match (self, target) {
    (Nullable(source), Nullable(dest)) => (source, dest)
    (Nullable(_), _) => return false
    (_, Nullable(dest)) => (self, dest)
    _ => (self, target)
  }
  match dest {
    EqRef => source.is_eq_reference()
    AbstractArrayRef =>
      source is (ArrayType(_, _) | BytesType | TextType | AbstractArrayRef)
    AbstractStructRef =>
      source
      is (Record(_, _) | EnumType(_, _) | ClosureType(_, _) | AbstractStructRef)
    _ => source == dest
  }
}

///|
fn ValueType::check_copy_into(
  self : ValueType,
  target : ValueType,
) -> Unit raise CompileError {
  if !self.can_copy_into(target) {
    require_type(self, target)
  }
}

///|
fn Scope::array_write(
  self : Scope,
  name : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let array = self.check_flow(args[0])
  let destination = array.ty.array_heap_or_exit()
  let at = self.strict_operand(args[1], I32)
  let operands = [array, at]
  let instruction = if name == "array/copy" {
    let hint = if destination is Some(_) { Some(array.ty) } else { None }
    let other = self.check_flow(args[2], hint~)
    let source = other.ty.array_heap_or_exit()
    if destination is Some(dst) && source is Some(src) {
      let from = self.records.array_elements[src]
      let to = self.records.array_elements[dst]
      from.check_copy_into(to)
    }
    operands.push(other)
    operands.push(self.strict_operand(args[3], I32))
    operands.push(self.strict_operand(args[4], I32))
    match (destination, source) {
      (Some(dst), Some(src)) => "array.copy $a\{dst} $a\{src}"
      _ => "unreachable"
    }
  } else {
    let value = if destination is Some(dst) {
      self.strict_operand(args[2], self.records.array_elements[dst])
    } else {
      self.check_flow(args[2])
    }
    operands.push(value)
    if name == "array/fill" {
      operands.push(self.strict_operand(args[3], I32))
    }
    match destination {
      Some(dst) if name == "array/fill" => "array.fill $a\{dst}"
      Some(dst) => "array.set $a\{dst}"
      None => "unreachable"
    }
  }
  strict_operation(UnitType, Plain(instruction), operands).with_unit_result()
}

///|
fn Scope::array_from_data(
  self : Scope,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args is [annotation, segment, offset, count] else {
    raise WrongArity("array/from-data", 4)
  }
  let element = self.records.resolve_type(annotation, self.decl.bindings)
  require_numeric_element(element)
  let data = self.registry.data_index(segment)
  let index = self.records.array_index(element)
  let start = self.strict_operand(offset, I32)
  let length = self.strict_operand(count, I32)
  strict_operation(
    self.records.array_type(element),
    Plain("array.new_data $a\{index} $userData\{data}"),
    [start, length],
  )
}

///|
fn require_numeric_element(element : ValueType) -> Unit raise CompileError {
  guard element is (I32 | I64 | F32 | F64 | V128) else {
    raise ExpectedNumericElement(element.name())
  }
}

///|
fn Scope::array_init_data(
  self : Scope,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard args is [segment, destination, at, offset, count] else {
    raise WrongArity("array/init-data", 5)
  }
  let data = self.registry.data_index(segment)
  let array = self.check_flow(destination)
  let index = array.ty.array_heap_or_exit()
  if index is Some(heap) {
    require_numeric_element(self.records.array_elements[heap])
  }
  let start = self.strict_operand(at, I32)
  let source = self.strict_operand(offset, I32)
  let length = self.strict_operand(count, I32)
  guard index is Some(heap) else { return { ..array, ty: Never(UnitType), } }
  strict_operation(
    UnitType,
    Plain("array.init_data $a\{heap} $userData\{data}"),
    [array, start, source, length],
  ).with_unit_result()
}

///|
fn Scope::array_elements_operation(
  self : Scope,
  name : String,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  let allocate = name == "array/from-elements"
  let (annotation, args) = if allocate && args.length() == 4 {
    (Some(args[0]), args[1:])
  } else {
    (None, args)
  }
  let arity = if allocate { 3 } else { 5 }
  guard args is [segment, .. values] && args.length() == arity else {
    raise WrongArity(name, arity)
  }
  let id = self.registry.tables.segment(segment)
  let element = self.segment_element_type(id)
  if allocate {
    // Widen entries while allocating a fresh heap, never an existing array.
    let element = match annotation {
      Some(form) => {
        let target = self.records.resolve_type(form, self.decl.bindings)
        if !element.can_copy_into(target) {
          require_type(element, target)
        }
        target
      }
      None => element
    }
    let start = self.strict_operand(values[0], I32)
    let length = self.strict_operand(values[1], I32)
    let heap = self.records.array_index(element)
    return strict_operation(
      self.records.array_type(element),
      Plain("array.new_elem $a\{heap} $segment\{id}"),
      [start, length],
    )
  }
  let array = self.check_flow(
    values[0],
    hint=Some(self.records.array_type(element)),
  )
  let index = array.ty.array_heap_or_exit()
  if index is Some(heap) {
    let destination = self.records.array_elements[heap]
    if !element.can_copy_into(destination) {
      require_type(element, destination)
    }
  }
  let at = self.strict_operand(values[1], I32)
  let start = self.strict_operand(values[2], I32)
  let length = self.strict_operand(values[3], I32)
  guard index is Some(heap) else { return { ..array, ty: Never(UnitType), } }
  strict_operation(UnitType, Plain("array.init_elem $a\{heap} $segment\{id}"), [
    array, at, start, length,
  ]).with_unit_result()
}

///|
fn Scope::array_item_error(
  self : Scope,
  head : Form,
  index : Int32,
  error : CompileError,
) -> CompileError {
  // Keep more precise diagnostics.
  // Element zero follows the annotation.
  guard error is TypeMismatch(expected, actual) &&
    self.registry.token_location(head, target=Argument(index + 1, false))
    is Some((file, line, column, _)) else {
    return error
  }
  let privacy = self.registry.privacy
  ArrayElementTypeAt(
    file,
    line,
    column,
    index + 1,
    privacy.local_type_name(file, expected),
    privacy.local_type_name(file, actual),
  )
}

///|
priv enum LiteralStorage {
  DirectItems
  ChunkedItems(Int32)
  RepeatedByte(Int32)
  PackedBytes(Bytes)
}

///|
let fixed_array_limit = 10000

///|
/// Reserve a destination only above the V8 array.new_fixed limit.
/// Keep the operands flat until after command projection and discard.
fn Scope::literal_array(
  self : Scope,
  ty : ValueType,
  heap : String,
  items : Array[CheckedExpr],
) -> CheckedExpr {
  let storage = if items.length() > fixed_array_limit {
    ChunkedItems(self.allocate_slot(ty))
  } else {
    DirectItems
  }
  strict_operation(ty, ArrayLiteral(heap, storage), items)
}

///|
fn chunked_literal(
  ty : ValueType,
  heap : String,
  slot : Int32,
  items : Array[CheckedExpr],
) -> CheckedExpr {
  let count = items.length()
  let limit = fixed_array_limit
  // The first value initializes even non-defaultable reference arrays.
  // Each remaining expression runs once, in order, in a bounded chunk.
  let result : CheckedExpr = { ty, op: LocalGet(slot), operands: [], }
  let initial : CheckedExpr = {
    ty,
    op: Plain("array.new \{heap}"),
    operands: [items[0], i32_constant(count)],
  }
  let steps : Array[CheckedExpr] = [
    { ty: UnitType, op: LocalSet(slot), operands: [initial], },
  ]
  for start = 1; start < count; start = start + limit {
    let size = if count - start > limit { limit } else { count - start }
    let chunk : CheckedExpr = {
      ty,
      op: ArrayLiteral(heap, DirectItems),
      operands: items[start:start + size].to_owned(),
    }
    steps.push({
      ty: UnitType,
      op: Plain("array.copy \{heap} \{heap}"),
      operands: [
        result,
        i32_constant(start),
        chunk,
        i32_constant(0),
        i32_constant(size),
      ],
    })
  }
  sequence_result(steps, None, result)
}

///|
fn Scope::array_literal(
  self : Scope,
  head : Form,
  annotation : Form,
  items : ArrayView[Form],
  hint : ValueType?,
  partial~ : Form? = None,
) -> CheckedExpr raise CompileError {
  let operands : Array[CheckedExpr] = []
  let element = if annotation.first_type_hole() is Some(first) {
    let nested = !(annotation is Symbol("_"))
    if nested {
      self.records.validate_annotation(annotation, self.partial_params())
    }
    let ty = match hint {
      Some(ArrayType(index, _)) => self.records.array_elements[index]
      Some(other) => {
        if self.registry.token_location(head) is Some((file, line, column, _)) {
          raise ArrayLiteralContextAt(
            file,
            line,
            column,
            self.registry.privacy.local_type_name(file, other.name()),
          )
        }
        raise ExpectedArray(other.name())
      }
      None =>
        self.infer_array_prefix(
          head,
          first,
          items,
          operands,
          if nested {
            Some(annotation)
          } else {
            partial
          },
        )
    }
    if nested {
      if self.unresolved_slot(annotation, Some(ty), probe=self.registry.probe)
        is Some(hole) {
        raise self.missing_array_element(hole)
      }
    } else {
      self.registry.observe_type(annotation, ty)
    }
    ty
  } else {
    self.records.resolve_type(annotation, self.decl.bindings)
  }
  let index = self.records.array_index(element)
  for item in items[operands.length():] {
    let value = self.strict_operand(item, element) catch {
      error => raise self.array_item_error(head, operands.length(), error)
    }
    operands.push(value)
  }
  self.literal_array(self.records.array_type(element), "$a\{index}", operands)
}

///|
/// Gather a prefix until an element type is known.
/// Each arm retains its own operands, so resolving an earlier factory after a later value never changes runtime order.
/// Remaining items take the ordinary contextual checking path.
fn Scope::infer_array_prefix(
  self : Scope,
  head : Form,
  marker : Form,
  items : ArrayView[Form],
  operands : Array[CheckedExpr],
  partial : Form?,
) -> ValueType raise CompileError {
  // No deferred checking is needed for a literal scalar at the head.
  if items is [Number(_) | Boolean(_) | Text(_), ..] {
    let first = self.check_flow(items[0])
    operands.push(first)
    return first.ty
  }
  let context = match partial {
    Some(slot) => self.partial_context(slot)
    None => ArmContext::new(None, None)
  }
  let pattern = partial.unwrap_or(Symbol("_"))
  let bindings = if partial is Some(_) { self.decl.bindings } else { Map([]) }
  let mut callbacks : SiblingCallbacks? = None
  let waiting = []
  let prefix = []
  for item in items {
    let arm = try {
      let lambda = item is List([Symbol("lambda"), _, _]) && items.length() > 1
      let needs_context = if lambda {
        if callbacks is None {
          callbacks = Some(self.sibling_callbacks(pattern))
        }
        callbacks.unwrap().needs_inputs(self, item, pattern, bindings)
      } else {
        !item.needs_enum_owner() &&
        self.operand_needs_context(item, pattern, ["_"], bindings)
      }
      if needs_context {
        if lambda {
          waiting.push(prefix.length())
        }
        InferredArm::Branch(() => {
          self.check_flow(item, hint=context.branch_result_hint(self))
        })
      } else if lambda {
        self.sibling_callback_arm(callbacks.unwrap(), item, pattern)
      } else if partial is Some(slot) &&
        (
          item is Symbol(_) ||
          item.accepts_native_hint() ||
          item is List([Symbol("lambda" | "array/literal"), ..])
        ) {
        InferredArm::Ready(
          self.run_check(self.partial_operand_step(item, slot)),
        )
      } else {
        context.check_arm(self, item)
      }
    } catch {
      error => raise self.array_item_error(head, prefix.length(), error)
    }
    prefix.push(arm)
    if arm is Ready(value) && !(value.ty is Never(_)) {
      if callbacks is Some(group) && value.ty is ClosureType(id, _) {
        let output = self.records.signatures[id].last().unwrap()
        group.results.observe_array(Some(output))
        self.observe_nominal_type(group.results, output)
      }
      context.hint = Some(value.ty)
      break
    }
    if callbacks is Some(group) &&
      group.inputs is Some(inputs) &&
      group.results.branch_result_hint(self) is Some(output) {
      context.hint = Some(self.records.closure_type([..inputs, output]))
      break
    }
    if context.branch_result_hint(self) is Some(ty) {
      context.hint = Some(ty)
      break
    }
  }
  // A typed lambda can supply the parameters while an earlier untyped one supplies the missing output.
  // Collect both before finishing either.
  if context.hint is None && callbacks is Some(group) && group.inputs is Some(_) {
    for i in waiting {
      prefix[i] = self.sibling_callback_arm(group, items[i], pattern) catch {
        error => raise self.array_item_error(head, i, error)
      }
    }
  }
  if callbacks is Some(group) {
    group.results.resolve_fields()
  }
  for i, arm in prefix {
    let value = try {
      let value = context.resolve(self, arm)
      if value.ty is Never(_) {
        value
      } else if context.hint is Some(expected) {
        value.as_result(expected)
      } else {
        context.hint = Some(value.ty)
        value
      }
    } catch {
      error => raise self.array_item_error(head, i, error)
    }
    operands.push(value)
  }
  guard context.hint is Some(element) else {
    raise self.missing_array_element(marker)
  }
  element
}

///|
fn Scope::missing_array_element(self : Scope, marker : Form) -> CompileError {
  if source_token_position(self.registry.documents, marker)
    is Some((file, line, column)) {
    CannotInferArrayAt(file, line, column)
  } else {
    CannotInfer("array element type")
  }
}
