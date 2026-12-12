///|
fn TypeEnv::text_literal(self : TypeEnv, value : String) -> CheckedExpr {
  self.uses_text = true
  let idx = match self.text_indices.get(value) {
    Some(idx) => idx
    None => {
      let idx = self.texts.length()
      self.text_indices[value] = idx
      self.texts.push(value)
      idx
    }
  }
  // Module initialization fills literal slots before calling user code.
  { ty: TextType, op: TextReference(idx), operands: [], }
}

///|
fn TypeEnv::text_literal_test(
  self : TypeEnv,
  value : CheckedExpr,
  literal : String,
) -> CheckedExpr {
  self.text_equal(value, self.text_literal(literal))
}

///|
fn TypeEnv::text_equal(
  self : TypeEnv,
  left : CheckedExpr,
  right : CheckedExpr,
) -> CheckedExpr {
  self.uses_text_equal = true
  self.uses_text = true
  strict_operation(BoolType, Plain("call $textEqual"), [left, right])
}

///|
fn TypeEnv::emit_initializer(
  self : TypeEnv,
  out : StringBuilder,
  start : Int32?,
  import_count : Int32,
  live : CommandReachability?,
) -> Unit {
  let global_texts = match live {
    Some(kept) =>
      self.global_texts.filter(entry => {
        kept.globals.contains("$global\{entry.0}")
      })
    None => self.global_texts
  }
  let no_literals = match live {
    Some(kept) => kept.texts.is_empty()
    None => self.texts.is_empty()
  }
  if no_literals && global_texts.is_empty() && start is None {
    return
  }
  for i, value in self.texts {
    if live is Some(kept) && !kept.texts.contains(i) {
      continue
    }
    out.write_string(
      " (global $textLiteral\{i} (mut (ref null $text)) (ref.null $text))",
    )
    write_text_segment(out, "$textData\{i}", value)
  }
  for (index, value, _) in global_texts {
    write_text_segment(out, "$globalTextData\{index}", value)
  }
  out.write_string(" (func $initialize")
  for (index, value, erased) in global_texts {
    let target = if live is Some(_) {
      "$global\{index}"
    } else {
      index.to_string()
    }
    let array = if erased {
      "(ref.cast (ref $text) (global.get \{target}))"
    } else {
      "(global.get \{target})"
    }
    out.write_string(
      " (array.init_data $text $globalTextData\{index} \{array} (i32.const 0) (i32.const 0) (i32.const \{value.length()}))",
    )
    out.write_string(" (data.drop $globalTextData\{index})")
  }
  for i, value in self.texts {
    if live is Some(kept) && !kept.texts.contains(i) {
      continue
    }
    out.write_string(
      " (global.set $textLiteral\{i} (array.new_data $text $textData\{i} (i32.const 0) (i32.const \{value.length()})))",
    )
    out.write_string(" (data.drop $textData\{i})")
  }
  if start is Some(index) {
    if index < import_count {
      out.write_string(" (call \{index})")
    } else {
      out.write_string(" (drop (call \{index}))")
    }
  }
  out.write_string(") (start $initialize)")
}

///|
/// Emit the text operations requested by the checker. Constructors validate UTF-16.
fn TypeEnv::emit_text_helpers(self : TypeEnv, out : StringBuilder) -> Unit {
  fn emit(name : String, heap : String, load : String) -> Unit {
    out.write_string(
      (
        $| (func \{name} (param $source (ref \{heap})) (param $start i32) (param $end i32) (result (ref $text))
        #| (local $result (ref $text)) (local $index i32) (local $unit i32) (local $needsLow i32)
        #| (if (i32.or (i32.gt_u (local.get $start) (local.get $end))
        #|             (i32.gt_u (local.get $end) (array.len (local.get $source))))
        #|   (then (unreachable)))
        #| (local.set $result (array.new_default $text (i32.sub (local.get $end) (local.get $start))))
        #| (local.set $index (local.get $start))
        #| (block $done (loop $copy
        #|   (br_if $done (i32.eq (local.get $index) (local.get $end)))
        $|   (local.set $unit (\{load} \{heap} (local.get $source) (local.get $index)))
        #|   (if (i32.gt_u (local.get $unit) (i32.const 65535)) (then (unreachable)))
        #|   (if (i32.ne (local.get $needsLow)
        #|         (i32.eq (i32.and (local.get $unit) (i32.const 64512)) (i32.const 56320)))
        #|     (then (unreachable)))
        #|   (local.set $needsLow (i32.eq (i32.and (local.get $unit) (i32.const 64512)) (i32.const 55296)))
        #|   (array.set $text (local.get $result) (i32.sub (local.get $index) (local.get $start)) (local.get $unit))
        #|   (local.set $index (i32.add (local.get $index) (i32.const 1)))
        #|   (br $copy)))
        #| (if (local.get $needsLow) (then (unreachable)))
        #| (local.get $result))
      ),
    )
  }
  if self.uses_text_equal {
    out.write_string(
      (
        #| (func $textEqual (param $a (ref $text)) (param $b (ref $text)) (result i32)
        #| (local $length i32) (local $i i32)
        #| (if (ref.eq (local.get $a) (local.get $b)) (then (return (i32.const 1))))
        #| (local.set $length (array.len (local.get $a)))
        #| (if (i32.ne (local.get $length) (array.len (local.get $b))) (then (return (i32.const 0))))
        #| (loop $compare
        #|   (if (i32.eq (local.get $i) (local.get $length)) (then (return (i32.const 1))))
        #|   (if (i32.ne (array.get_u $text (local.get $a) (local.get $i))
        #|               (array.get_u $text (local.get $b) (local.get $i))) (then (return (i32.const 0))))
        #|   (local.set $i (i32.add (local.get $i) (i32.const 1)))
        #|   (br $compare))
        #| (unreachable))
      ),
    )
  }
  if self.uses_text_slice {
    emit("$sliceText", "$text", "array.get_u")
  }
  if self.uses_text_from_units {
    emit("$textFromUnits", "$a\{self.array_indices[I32]}", "array.get")
  }
}

///|
fn write_text_segment(
  out : StringBuilder,
  name : String,
  value : String,
) -> Unit {
  out.write_string(" (data \{name} \"")
  for unit in value.code_units() {
    let n = unit.to_int()
    write_wat_byte(out, n & 255)
    write_wat_byte(out, n >> 8)
  }
  out.write_string("\")")
}

///|
fn write_wat_byte(out : StringBuilder, byte : Int32) -> Unit {
  let digits = "0123456789abcdef"

  out.write_char('\\')
  out.write_char(digits.get_char(byte >> 4).unwrap())
  out.write_char(digits.get_char(byte & 15).unwrap())
}

///|
// Lower the variadic form to text/join over the rendered arguments. Each
// text/of executes before the next argument, including for mutable values.
fn Scope::format_text(
  self : Scope,
  callee : Form,
  args : ArrayView[Form],
) -> CheckedExpr raise CompileError {
  guard self.registry.templates.get("text/of") is Some(render) &&
    self.registry.templates.get("text/join") is Some(join) else {
    raise self.registry.unbound_name(callee)
  }
  let pieces = []
  for i, arg in args {
    let value = self.check_flow(arg)
    match value.ty {
      TextType | Never(_) => pieces.push(value)
      ty => {
        self.require_impl("text/Display", ty, callee, target=Argument(i, false))
        if self.checking_template {
          self.record_dependency(ty, (render.name, 0), false)
          pieces.push(strict_operation(TextType, Plain(""), [value]))
        } else {
          let idx = self.registry.specialize(render, [ty], self.records)
          pieces.push(self.registry.direct_call(idx, [value]))
        }
      }
    }
  }
  match pieces[:] {
    [] => self.records.text_literal("")
    [one] => one
    _ if self.checking_template => strict_operation(TextType, Plain(""), pieces)
    _ => {
      let index = self.records.array_index(TextType)
      let parts = strict_operation(
        self.records.array_type(TextType),
        FixedArrayNew("$a\{index}"),
        pieces,
      )
      let idx = self.registry.specialize(join, [], self.records)
      self.registry.direct_call(idx, [parts, self.records.text_literal("")])
    }
  }
}
