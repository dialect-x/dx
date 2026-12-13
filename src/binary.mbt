///|
/// Only plain functions and their exports are supported here.
/// Other declarations may require additional sections or host adapters.
fn scalar_module_candidate(
  forms : Array[Form],
  registry : FunctionRegistry,
) -> Bool {
  !registry.functions.is_empty() &&
  forms.all(form => {
    form is (Number(_) | List([Symbol("fn" | "fn/private" | "export"), ..]))
  })
}

///|
/// Boolean and unit parameters need host adapters.
/// Results and locals use the ordinary i32 storage representation.
fn scalar_body_candidate(
  decl : Function,
  body : CheckedExpr,
  locals : Array[ValueType],
) -> Bool {
  decl.result is (I32 | BoolType | UnitType) &&
  decl.params.all(param => param.1 == I32) &&
  locals.all(ty => ty is (I32 | BoolType | UnitType)) &&
  body.op
  is (I32Const(_)
  | LocalGet(_)
  | Plain(_)
  | DirectCall(_, _)
  | Conditional(None, ..)
  | ResultBlock)
}

///|
fn binary_section(
  out : @buffer.Buffer,
  id : Byte,
  section : @buffer.Buffer,
) -> Unit {
  out.write_byte(id)
  out.write_leb128(section.length().reinterpret_as_uint())
  out.write_bytesview(section.to_bytes())
}

///|
priv enum ScalarStep {
  Visit(CheckedExpr, tail~ : Bool)
  Call(Int32, tail~ : Bool)
  Discard(CheckedExpr)
  Statement(CheckedExpr)
  Store(Int32)
  Emit(Byte)
}

///|
/// Write checked operands left to right before their operator.
/// A failed visit discards the whole binary, including any previously written bodies.
fn encode_i32_expr(
  out : @buffer.Buffer,
  root : CheckedExpr,
  live : CommandReachability?,
  layout : CommandLocals?,
) -> Bool {
  let pending = [ScalarStep::Visit(root, tail=true)]
  while pending.pop() is Some(step) {
    match step {
      Emit(opcode) => out.write_byte(opcode)
      Store(slot) => {
        out.write_byte(0x21)
        out.write_leb128(slot.reinterpret_as_uint())
      }
      Call(index, tail~) => {
        out.write_byte(if tail { 0x12 } else { 0x10 })
        out.write_leb128(index.reinterpret_as_uint())
      }
      Statement(statement) => {
        guard statement.operands is [value] else { return false }
        match statement.op {
          LocalSet(slot) => {
            let index = local_index(layout, slot)
            if index < 0 {
              pending.push(Discard(value))
              continue
            }
            pending.push(Store(index))
          }
          Plain("drop") => {
            pending.push(Discard(value))
            continue
          }
          _ => return false
        }
        pending.push(Visit(value, tail=false))
      }
      Discard(value) => {
        let operand = if live is Some(_) {
          value.command_branch()
        } else {
          value
        }
        if live is Some(kept) {
          match operand.discard_action(kept.totals) {
            Omit => continue
            VisitOperands => {
              for i = operand.operands.length() - 1; i >= 0; i = i - 1 {
                pending.push(Discard(operand.operands[i]))
              }
              continue
            }
            Sequence(prefix, last) => {
              pending.push(Discard(last))
              for i = prefix.length() - 1; i >= 0; i = i - 1 {
                pending.push(Statement(prefix[i]))
              }
              continue
            }
            ConditionOnly(condition) => {
              pending.push(Discard(condition))
              continue
            }
            Branch(condition, yes, no, None) => {
              pending.push(Emit(0x0b))
              pending.push(Discard(no))
              pending.push(Emit(0x05))
              pending.push(Discard(yes))
              pending.push(Emit(0x40)) // empty block result
              pending.push(Emit(0x04))
              pending.push(Visit(condition, tail=false))
              continue
            }
            Branch(_, _, _, Some(_)) => return false
            Evaluate => ()
          }
        }
        pending.push(Emit(0x1a))
        pending.push(Visit(operand, tail=false))
      }
      Visit(value, tail~) => {
        let expr = if live is Some(_) { value.command_branch() } else { value }
        guard expr.ty is (I32 | BoolType | UnitType) else { return false }
        match (expr.op, expr.operands) {
          (I32Const(value), []) => {
            out.write_byte(0x41)
            out.write_leb128(value)
          }
          (LocalGet(slot) | LiteralGet(slot, _), []) => {
            let index = local_index(layout, slot)
            guard index >= 0 else { return false }
            out.write_byte(0x20)
            out.write_leb128(index.reinterpret_as_uint())
          }
          (Plain("i32.const 0"), []) => out.write_bytesview(b"\x41\x00")
          (Plain("i32.const 1"), []) => out.write_bytesview(b"\x41\x01")
          (Plain("i32.eqz"), [value]) => {
            pending.push(Emit(0x45))
            pending.push(Visit(value, tail=false))
          }
          (ResultBlock, [.. prefix, last]) => {
            // Commands flatten result blocks after reachability analysis.
            if live is None {
              out.write_bytesview(b"\x02\x7f")
              pending.push(Emit(0x0b))
            }
            pending.push(Visit(last, tail~))
            for i = prefix.length() - 1; i >= 0; i = i - 1 {
              pending.push(Statement(prefix[i]))
            }
          }
          (Conditional(None, ..), [condition, yes, no]) => {
            guard yes.op is ThenArm &&
              yes.operands is [then_expr] &&
              no.op is ElseArm &&
              no.operands is [else_expr] else {
              return false
            }
            // Both arms inherit tail position.
            // The condition must resume here to select an arm, even in a tail-recursive function.
            pending.push(Emit(0x0b)) // end
            pending.push(Visit(else_expr, tail~))
            pending.push(Emit(0x05)) // else
            pending.push(Visit(then_expr, tail~))
            pending.push(Emit(0x7f)) // i32 block result
            pending.push(Emit(0x04)) // if
            pending.push(Visit(condition, tail=false))
          }
          (DirectCall(index, _), args) => {
            pending.push(Call(emitted_index(live, index), tail~))
            for i = args.length() - 1; i >= 0; i = i - 1 {
              pending.push(Visit(args[i], tail=false))
            }
          }
          (Plain(op), [left, right]) => {
            let opcode : Byte = match op {
              "i32.eq" => 0x46
              "i32.ne" => 0x47
              "i32.lt_s" => 0x48
              "i32.lt_u" => 0x49
              "i32.gt_s" => 0x4a
              "i32.gt_u" => 0x4b
              "i32.le_s" => 0x4c
              "i32.le_u" => 0x4d
              "i32.ge_s" => 0x4e
              "i32.ge_u" => 0x4f
              "i32.add" => 0x6a
              "i32.sub" => 0x6b
              "i32.mul" => 0x6c
              "i32.div_s" => 0x6d
              "i32.div_u" => 0x6e
              "i32.rem_s" => 0x6f
              "i32.rem_u" => 0x70
              "i32.and" => 0x71
              "i32.or" => 0x72
              "i32.xor" => 0x73
              "i32.shl" => 0x74
              "i32.shr_s" => 0x75
              "i32.shr_u" => 0x76
              "i32.rotl" => 0x77
              "i32.rotr" => 0x78
              _ => return false
            }
            pending.push(Emit(opcode))
            pending.push(Visit(right, tail=false))
            pending.push(Visit(left, tail=false))
          }
          _ => return false
        }
      }
    }
  }
  true
}

///|
fn scalar_signature(out : @buffer.Buffer, arity : Int32) -> Unit {
  out.write_byte(0x60)
  out.write_leb128(arity.reinterpret_as_uint())
  for i = 0; i < arity; i = i + 1 {
    out.write_byte(0x7f)
  }
  out.write_bytesview(b"\x01\x7f")
}

///|
/// Named recursive groups precede inline function types.
/// A group counts once in the type section but each marker consumes its own type index.
/// Return the type name map for the trailing custom section.
fn scalar_types(
  out : @buffer.Buffer,
  records : TypeEnv,
  declarations : Array[Function],
  live : CommandReachability?,
  count : Int32,
) -> @buffer.Buffer {
  let native = declarations.map(decl => decl.callback_type(records))
  let groups = @buffer.Buffer()
  let names = @buffer.Buffer()
  // Register all signatures in source order, then prune unused groups.
  let kept = Set([])
  for i, signature in native {
    if live is Some(layout) && !layout.slots.contains(i) {
      continue
    }
    if signature is Some(id) {
      kept.insert(id)
    }
  }
  let indices = Map([])
  let mut next = 0
  names.write_leb128(kept.length().reinterpret_as_uint())
  for id, parts in records.native_signatures {
    if !kept.contains(id) {
      continue
    }
    indices[id] = next
    if live is None {
      let name = @utf8.encode("native\{id}")
      names.write_leb128(next.reinterpret_as_uint())
      names.write_leb128(name.length().reinterpret_as_uint())
      names.write_bytesview(name)
    }
    let markers = callback_markers(parts)
    groups.write_byte(0x4e)
    groups.write_leb128((1 + markers.length()).reinterpret_as_uint())
    scalar_signature(groups, parts.length() - 1)
    for marker in markers {
      groups.write_byte(0x60)
      groups.write_leb128(marker.length().reinterpret_as_uint())
      for ty in marker {
        groups.write_byte(
          match ty {
            I64 => 0x7e
            F32 => 0x7d
            _ => 0x7f
          },
        )
      }
      groups.write_byte(0)
    }
    next += 1 + markers.length()
  }
  let functions = @buffer.Buffer()
  functions.write_leb128(count.reinterpret_as_uint())
  let inline_types : Map[Int32, Int32] = Map([])
  for i, decl in declarations {
    if live is Some(layout) && !layout.slots.contains(i) {
      continue
    }
    let arity = decl.params.length()
    let index = match native[i] {
      Some(id) => indices[id]
      None =>
        match inline_types.get(arity) {
          Some(index) => index
          None => {
            let index = next + inline_types.length()
            inline_types[arity] = index
            scalar_signature(groups, arity)
            index
          }
        }
    }
    functions.write_leb128(index.reinterpret_as_uint())
  }
  let mut group_count = indices.length() + inline_types.length()
  if live is Some(_) {
    // The trailing _start wrapper has no parameters or results.
    functions.write_leb128((next + inline_types.length()).reinterpret_as_uint())
    groups.write_bytesview(b"\x60\x00\x00")
    group_count += 1
  }
  let types = @buffer.Buffer()
  types.write_leb128(group_count.reinterpret_as_uint())
  types.write_bytesview(groups.to_bytes())
  binary_section(out, 1, types)
  binary_section(out, 3, functions)
  names
}

///|
fn encode_scalar_module(
  registry : FunctionRegistry,
  records : TypeEnv,
  bodies : Array[(CheckedExpr, Array[ValueType])],
  explicit : Bool,
  exports : Array[(String, ExportTarget)],
  command? : (CommandReachability, Int32),
) -> Bytes? raise CompileError {
  let out = @buffer.Buffer()
  out.write_bytesview(b"\x00asm\x01\x00\x00\x00")
  // Only the callback groups introduced by scalar results are supported.
  if records.uses_text ||
    records.uses_bytes ||
    !records.types.is_empty() ||
    !records.enums.is_empty() ||
    !records.signatures.is_empty() ||
    !records.native_signatures.is_empty() ||
    !records.array_elements.is_empty() {
    return None
  }
  let code = @buffer.Buffer()
  let labels = []
  let live = command.map(pair => pair.0)
  let count = match live {
    Some(layout) => layout.slots.length() + 1
    None => bodies.length()
  }
  code.write_leb128(count.reinterpret_as_uint())
  let body = @buffer.Buffer()
  for index, checked in bodies {
    if live is Some(kept) {
      if !kept.slots.contains(index) {
        continue
      }
      guard scalar_body_candidate(
        registry.functions[index],
        checked.0.command_branch(),
        checked.1,
      ) else {
        return None
      }
    }
    if registry.implicit_export(index, 0, explicit) {
      labels.push((registry.functions[index].name, index))
    }
    body.reset()
    // A single run of i32 locals follows the parameters.
    let layout = live.bind(kept => kept.locals.get(index))
    let locals = match layout {
      None => checked.1.length()
      Some(mapping) =>
        mapping.slots.fold(init=0, (n, slot) => {
          if slot >= 0 {
            n + 1
          } else {
            n
          }
        })
    }
    if locals == 0 {
      body.write_byte(0)
    } else {
      body.write_byte(1)
      body.write_leb128(locals.reinterpret_as_uint())
      body.write_byte(0x7f)
    }
    guard encode_i32_expr(body, checked.0, live, layout) else { return None }
    body.write_byte(0x0b)
    code.write_leb128(body.length().reinterpret_as_uint())
    code.write_bytesview(body.to_bytes())
  }
  if command is Some((_, entry)) {
    labels.push(("_start", count - 1))
    body.reset()
    body.write_bytesview(b"\x00\x10") // no locals, call main
    body.write_leb128(emitted_index(live, entry).reinterpret_as_uint())
    body.write_bytesview(b"\x1a\x0b") // drop unit, end
    code.write_leb128(body.length().reinterpret_as_uint())
    code.write_bytesview(body.to_bytes())
  }
  for (label, target) in exports {
    guard target is FunctionIndex(index) else { return None }
    labels.push((label, index))
  }
  // Register types only after all fallback checks have succeeded.
  let names = scalar_types(out, records, registry.functions, live, count)
  if !labels.is_empty() {
    let section = @buffer.Buffer()
    section.write_leb128(labels.length().reinterpret_as_uint())
    for (label, index) in labels {
      guard valid_wasm_name(label) else { raise InvalidExport }
      let name = @utf8.encode(label)
      section.write_leb128(name.length().reinterpret_as_uint())
      section.write_bytesview(name)
      section.write_byte(0) // Function export.
      section.write_leb128(index.reinterpret_as_uint())
    }
    binary_section(out, 7, section)
  }
  binary_section(out, 10, code)
  if live is None && !records.native_signatures.is_empty() {
    let section = @buffer.Buffer()
    section.write_bytesview(b"\x04name")
    binary_section(section, 4, names)
    binary_section(out, 0, section)
  }
  Some(out.to_bytes())
}
