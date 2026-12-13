///|
/// Tests have no source-visible binding.
/// A property takes one signed i32 seed.
fn test_key(name : String) -> String {
  "[]test:" + name
}

///|
fn test_export(name : String) -> String {
  "dx.test:" + name
}

///|
fn invalid_test(
  documents : Array[SourceDocument]?,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(documents, token) {
    Some((file, line, column)) => InvalidTestAt(file, line, column, message)
    None => InvalidTest(message)
  }
}

///|
fn test_forms(
  forms : Array[Form],
  documents : Array[SourceDocument]?,
  keep~ : Bool,
  report? : (String, String, Int32, Int32, String) -> Unit,
) -> Array[Form] raise CompileError {
  guard forms.any(form => form is List([Symbol("test"), ..])) else {
    return forms
  }
  let names : Set[String] = Set([])
  let result = []
  let mut previous = 0
  let mut position = (1, 1)
  for form in forms {
    guard form is List([Symbol("test") as token, .. args]) else {
      result.push(form)
      continue
    }
    if args is [Text(_), _, _] &&
      !(args[1] is List([Symbol("list"), Symbol(_)])) {
      raise invalid_test(
        documents, token, "expected (test \"name\" [seed] boolean-expression)",
      )
    }
    guard args is [Text(name), ..] &&
      (args.length() == 2 || args.length() == 3) &&
      !name.trim().is_empty() &&
      valid_wasm_name(name) else {
      raise invalid_test(
        documents, token, "expected (test \"name\" boolean-expression)",
      )
    }
    if names.contains(name) {
      raise invalid_test(documents, token, "duplicate test '" + name + "'")
    }
    names.insert(name)
    if keep {
      result.push(form)
    }
    if report is Some(emit) && documents is Some(docs) {
      let doc = docs[0]
      let (start, end) = doc.test_bodies[names.length() - 1]
      position = advance_position(
        doc.source[previous:start],
        position,
        utf16=false,
      )
      previous = start
      emit(
        name,
        test_export(name),
        position.0,
        position.1,
        doc.source[start:end].to_owned(),
      )
    }
  }
  result
}

///|
priv struct TestComparison {
  op : String
  input : String
  kind : String
  render : Int32?
}

///|
/// Preserve the test's bool result and any early returns.
/// Only replace the final comparison.
/// Wasm evaluates its two arguments once in order.
fn Scope::capture_test_equality(
  self : Scope,
  body : CheckedExpr,
  helpers : Map[String, TestComparison],
) -> CheckedExpr raise CompileError {
  // Follow only the value of setup blocks (let, let/*, do).
  let mut value = body
  let blocks = []
  while value.op is ResultBlock && value.operands.last() is Some(last) {
    blocks.push(value)
    value = last
  }
  guard value.operands is [left, _] else { return body }
  let ty = left.ty
  let (key, op, kind, render) = match value.op {
    Plain("i32.eq" | "i64.eq" | "f32.eq" | "f64.eq" | "call $textEqual" as op) => {
      let kind = if ty == TextType { "text" } else { ty.wat() }
      (kind, op, kind, None)
    }
    DirectCall(index, _) => {
      let target = self.registry.functions[index].name
      guard target == "equal/same" &&
        self.registry.privacy.function_owners.get(target) == Some("std/equal") else {
        return body
      }
      let (kind, render) = match ty {
        I32 | I64 => (ty.wat(), None)
        BoolType => ("bool", None)
        TextType => ("text", None)
        _ => {
          guard self.registry.templates.get("text/of") is Some(template) &&
            self.records.missing_impl("text/Display", ty, None) is None else {
            return body
          }
          let display = self.registry.specialize(template, [ty], self.records)
          ("text", Some(display))
        }
      }
      ("same_\{index}", "call \{index}", kind, render)
    }
    _ => return body
  }
  helpers[key] = { op, input: ty.wat(), kind, render, }
  value = { ..value, op: Plain("call $testEqual_" + key), }
  while blocks.pop() is Some(block) {
    let operands = block.operands.copy()
    operands[operands.length() - 1] = value
    value = { ..block, operands, }
  }
  value
}

///|
/// A fresh instance runs one test.
/// Each used comparison kind gets one snapshot, with a flag distinguishing an unexecuted comparison from zeroes.
fn emit_test_helpers(
  out : StringBuilder,
  helpers : Map[String, TestComparison],
) -> Unit {
  let emitted : Set[String] = Set([])
  for key, helper in helpers {
    let { op, input, kind, render, } = helper
    let (left, right) = match render {
      None => ("(local.get 0)", "(local.get 1)")
      Some(idx) =>
        ("(call \{idx} (local.get 0))", "(call \{idx} (local.get 1))")
    }
    out.write_string(
      (
        $| (func $testEqual_\{key} (param \{input} \{input}) (result i32)
        $|   (if (\{op} (local.get 0) (local.get 1)) (then (return (i32.const 1))))
        $|   (global.set $actual_\{kind} \{left})
        $|   (global.set $expected_\{kind} \{right})
        $|   (global.set $seen_\{kind} (i32.const 1))
        $|   (i32.const 0))
      ),
    )
    if emitted.contains(kind) {
      continue
    }
    emitted.insert(kind)
    let text = kind == "text"
    let storage = if text {
      "(ref null $text)"
    } else if kind == "bool" {
      "i32"
    } else {
      kind
    }
    let zero = if text { "ref.null $text" } else { storage + ".const 0" }
    out.write_string(
      (
        $| (global $seen_\{kind} (mut i32) (i32.const 0))
        $| (global $actual_\{kind} (mut \{storage}) (\{zero}))
        $| (global $expected_\{kind} (mut \{storage}) (\{zero}))
        $| (func (export "dx.failure:\{kind}") (result i32 \{storage} \{storage})
        $|   (global.get $seen_\{kind}) (global.get $actual_\{kind}) (global.get $expected_\{kind}))
      ),
    )
    if text {
      out.write_string(
        (
          #| (func (export "dx.failure:length") (param (ref $text)) (result i32)
          #|   (array.len (local.get 0)))
          #| (func (export "dx.failure:unit") (param (ref $text) i32) (result i32)
          #|   (array.get_u $text (local.get 0) (local.get 1)))
        ),
      )
    }
  }
}

///|
/// Use to decide whether to check a documentation example.
/// Detect a top-level test so incomplete snippets or examples with omitted imports can be skipped.
pub fn has_test_declaration(source : String) -> Bool {
  let mut depth = 0
  let mut head = false
  let mut offset = 0
  while offset < source.length() {
    let token = next_token(source, offset)
    offset = token.end
    if head && token.kind is Atom && source[token.start:token.end] == "test" {
      return true
    }
    head = false
    match token.kind {
      Open => {
        head = depth == 0 && source[token.start] == '('
        depth += 1
      }
      Close => if depth > 0 { depth -= 1 }
      _ => ()
    }
  }
  false
}
