///|
fn PrivateFunctions::prepare(
  self : PrivateFunctions,
  forms : Array[Form],
  owner : String,
) -> Array[Form] raise CompileError {
  let inherited = []
  let expanded = expand_trait_objects(forms, self.documents, inherited)
  let prepared = self.prepare_derivations(expanded, owner)
  for (index, view_bound) in inherited {
    // The object expansion ends in its record, pack function and own impl.
    guard prepared[index] is List([Symbol("struct"), object_type, List(fields)]) &&
      prepared[index + 1]
      is List([Symbol("fn" | "fn/private"), header, _, _, List(construction)]) &&
      prepared[index + 2] is List(entries) &&
      entries is [Symbol("impl"), Symbol(trait_name), ..] else {
      raise InvalidTrait
    }
    // The pack signature has already been qualified in the view's module.
    let (_, _, _, equalities) = generic_header(header)
    let fixed = Map([])
    for eq in equalities {
      if fixed.contains(eq.item) {
        raise associated_type_error(
          self.documents,
          eq.token,
          "duplicate constraint on associated type '\{eq.item}'",
        )
      }
      fixed[eq.item] = eq
    }
    self.inherited_objects.push({
      fixed,
      owner,
      object_type,
      trait_name,
      fields,
      construction,
      root_impl: view_bound.map(token => (token, entries)),
    })
  }
  prepared
}

///|
fn PrivateFunctions::prepare_derivations(
  self : PrivateFunctions,
  forms : Array[Form],
  owner : String,
) -> Array[Form] raise CompileError {
  let requests = []
  for index, form in forms {
    if form
      is List(
        [
          Symbol(
            "struct"
            | "struct/private"
            | "struct/opaque"
            | "enum"
            | "enum/private"
            | "enum/opaque" as tag,
          ),
          _,
          ..,
          Keyword("derive"),
          traits,
        ],
      ) {
      guard traits is List([Symbol("list"), .. names]) && !names.is_empty() else {
        raise if tag.has_prefix("enum") { InvalidEnum } else { InvalidRecord }
      }
      for item in names {
        guard item is Symbol(name) else {
          raise if tag.has_prefix("enum") { InvalidEnum } else { InvalidRecord }
        }
        requests.push((index, name, item))
      }
    }
  }
  if requests.is_empty() {
    return self.prepare_declarations(forms, owner)
  }
  let stripped = forms.copy()
  for (index, _, _) in requests {
    guard forms[index] is List([.. declaration, _, _]) else {
      raise InvalidRecord
    }
    stripped[index] = List(declaration.to_owned())
  }
  let prepared = self.prepare_declarations(stripped, owner)
  let imports = self.imports_by_owner[owner]
  for (index, requested, token) in requests {
    let parts = requested.split("/").collect()
    guard prepared[index]
      is List([Symbol("struct" | "enum" as kind), ty, .. members]) else {
      raise InvalidRecord
    }
    let (name, params) = match ty {
      Symbol(name) => (name, [])
      List([Symbol(name), first, .. rest]) => (name, [first, ..rest])
      _ => raise InvalidRecord
    }
    let (trait_name, method_name, result_type) : (String, String, Form) = match
      parts[:] {
      [label, "Values"] if imports.get(label.to_owned()) == Some("std/enum") =>
        ("std/enum/Values", "values", List([Symbol("array/T"), ty]))
      [label, "Display"] if imports.get(label.to_owned()) == Some("text") =>
        ("text/Display", "display", Symbol("text/T"))
      [label, "Encode"] if imports.get(label.to_owned()) == Some("std/json") =>
        ("std/json/Encode", "encode", Symbol("std/json/T"))
      [label, "Decode"] if imports.get(label.to_owned()) == Some("std/json") =>
        (
          "std/json/Decode",
          "decode",
          List([Symbol("result/T"), ty, Symbol("std/json/DecodeError")]),
        )
      [label, "Eq"] if imports.get(label.to_owned()) == Some("equal") =>
        ("equal/Eq", "equal", Symbol("bool/T"))
      [label, "Hash"] if imports.get(label.to_owned()) == Some("std/hash") =>
        ("std/hash/Hash", "hash", Symbol("i32/T"))
      [label, "Ord"] if imports.get(label.to_owned()) == Some("order") =>
        ("order/Ord", "compare", Symbol("order/T"))
      _ => {
        if source_token_position(self.documents, token)
          is Some((doc, line, column)) {
          raise UnsupportedDeriveAt(doc, line, column, requested)
        }
        raise UnsupportedDerive(requested)
      }
    }
    if self.annotation_query is Some(query) {
      query.observe_trait(token, trait_name)
    }
    if self.documents is Some(_) {
      self.derive_sources[name] = forms[index]
    }
    // Internal punctuation keeps the method distinct from every source function name.
    let target = "[" + owner + "]:derive/" + method_name + ":" + name
    if self.original.contains(target) {
      raise DuplicateImpl(trait_name, name)
    }
    self.original[target] = requested
    self.function_owners[target] = owner
    self.derivations.push((name, trait_name, target))
    let body = if method_name == "values" {
      guard kind == "enum" else {
        raise self.invalid_derive(
          token,
          "cannot derive '\{requested}' on a record",
        )
      }
      // The loop first beats a literal at nine cases in bench/enum-size.mjs.
      let use_loop = members.length() >= 9
      let values : Array[Form] = [Symbol("array/literal"), ty]
      for item in members {
        guard item is List([Symbol(label) as tag, .. payload]) else {
          raise InvalidEnum
        }
        guard payload.is_empty() else {
          raise self.invalid_derive(
            tag,
            "cannot derive '\{requested}' because case '\{label}' takes a payload",
          )
        }
        if !use_loop {
          values.push(List([Symbol("variant"), ty, tag]))
        }
      }
      if use_loop {
        derived_tag_values
      } else {
        List(values)
      }
    } else if method_name == "display" {
      // The generated call goes through the declaring module's import alias.
      let format = Form::Symbol(parts[0].to_owned() + "/format")
      if kind == "enum" {
        derived_enum_display(format, members)
      } else {
        guard members is [List([Symbol("list"), .. fields])] else {
          raise InvalidRecord
        }
        self.derived_record_display(
          format,
          self.local_type_name(owner, name),
          fields,
        )
      }
    } else if kind == "enum" {
      match method_name {
        "equal" if !enum_has_payload(members) => derived_tag_equality
        "equal" => derived_enum_compare(members, ordered=false)
        "compare" if members is [List([Symbol(_)])] => order_value("Equal")
        "compare" if !enum_has_payload(members) => derived_tag_order
        "compare" => derived_enum_compare(members, ordered=true)
        "hash" if !enum_has_payload(members) => derived_tag_hash
        "hash" => derived_enum_hash(members)
        "encode" => derived_enum_encoder(members)
        "decode" => derived_enum_decoder(ty, members, parts[0].to_owned())
        _ => raise UnsupportedDerive(requested)
      }
    } else if method_name != "equal" {
      guard members is [List([Symbol("list"), .. fields])] else {
        raise InvalidRecord
      }
      if method_name == "encode" {
        self.derived_record_json(fields)
      } else if method_name == "decode" {
        self.derived_json_decoder(ty, fields, parts[0].to_owned())
      } else if method_name == "compare" {
        self.derived_record_order(name, fields)
      } else {
        self.derived_record_hash(name, fields)
      }
    } else {
      guard members is [List([Symbol("list"), .. fields])] else {
        raise InvalidRecord
      }
      let comparisons : Array[Form] = [Symbol("and")]
      for field in fields {
        let (label, _, _) = record_field(field, documents=self.documents)
        comparisons.push(
          derived_comparison(
            List([Symbol("get"), Symbol("left"), Symbol(label)]),
            List([Symbol("get"), Symbol("right"), Symbol(label)]),
          ),
        )
      }
      List(comparisons)
    }
    prepared.push(
      List([
        Symbol("fn/private"),
        if params.is_empty() {
          Symbol(target)
        } else {
          List([Symbol(target), ..params])
        },
        if method_name == "values" {
          List([Symbol("list")])
        } else if method_name == "decode" {
          List([Symbol("list"), List([Symbol("value"), Symbol("std/json/T")])])
        } else if method_name is ("hash" | "display" | "encode") {
          List([Symbol("list"), List([Symbol("value"), ty])])
        } else {
          List([
            Symbol("list"),
            List([Symbol("left"), ty]),
            List([Symbol("right"), ty]),
          ])
        },
        result_type,
        body,
      ]),
    )
    prepared.push(
      List([
        Symbol("impl"),
        Symbol(trait_name),
        Symbol(name),
        List([Symbol(method_name), Symbol(target)]),
      ]),
    )
  }
  prepared
}

///|
fn PrivateFunctions::invalid_derive(
  self : PrivateFunctions,
  token : Form,
  message : String,
) -> CompileError {
  match source_token_position(self.documents, token) {
    Some((doc, line, column)) => InvalidDeriveAt(doc, line, column, message)
    None => InvalidDerive(message)
  }
}

///|
// Keep string-only enums on the small path without any array operations.
fn enum_has_payload(cases : ArrayView[Form]) -> Bool {
  cases.any(item => item is List([_, _, ..]))
}

///|
fn derived_json_encode(value : Form) -> Form {
  List([Symbol("method"), Symbol("std/json/Encode"), Symbol("encode"), value])
}

///|
fn derived_enum_encoder(cases : ArrayView[Form]) -> Form raise CompileError {
  let has_payload = enum_has_payload(cases)
  let arms : Array[Form] = [Symbol("match"), Symbol("value")]
  for item in cases {
    guard item is List([Symbol(name) as label, .. payload]) else {
      raise InvalidEnum
    }
    let tag = Form::List([
      Symbol("variant"),
      Symbol("std/json/T"),
      Symbol("String"),
      Text(name),
    ])
    if payload.is_empty() {
      arms.push(List([item, if has_payload { tag } else { Text(name) }]))
      continue
    }
    let pattern = [label]
    let elements : Array[Form] = [
      Symbol("array/literal"),
      Symbol("std/json/T"),
      tag,
    ]
    for i in 0..<payload.length() {
      let binding = Form::Symbol("item" + i.to_string())
      pattern.push(binding)
      elements.push(derived_json_encode(binding))
    }
    let encoded = Form::List([
      Symbol("variant"),
      Symbol("std/json/T"),
      Symbol("Array"),
      List(elements),
    ])
    arms.push(List([List(pattern), encoded]))
  }
  if has_payload {
    return List(arms)
  }
  List([Symbol("variant"), Symbol("std/json/T"), Symbol("String"), List(arms)])
}

///|
fn derived_enum_decoder(
  ty : Form,
  cases : ArrayView[Form],
  json : String,
) -> Form raise CompileError {
  let has_payload = enum_has_payload(cases)
  let tag = Form::Symbol("tag")
  let unknown = Form::List([
    Symbol("variant"),
    Symbol("std/json/DecodeError"),
    Symbol("UnknownConstructor"),
    tag,
  ])
  let mut body = Form::List([
    Symbol("variant"),
    Symbol("_"),
    Symbol("Err"),
    unknown,
  ])
  for item in cases.rev_iter() {
    guard item is List([Symbol(name) as label, .. payload]) else {
      raise InvalidEnum
    }
    let ctor : Array[Form] = [Symbol("variant"), ty, label]
    for i, annotation in payload {
      let read = Form::List([
        List([Symbol(json + "/decode-index"), annotation]),
        Symbol("value"),
        Number((i + 1).to_double()),
        Symbol(json + "/decode"),
      ])
      ctor.push(List([Symbol("try-result"), read]))
    }
    let success = Form::List([
      Symbol("variant"),
      Symbol("_"),
      Symbol("Ok"),
      List(ctor),
    ])
    let branch = if has_payload {
      let check = Form::List([
        Symbol(json + "/check-tag-arity"),
        Symbol("value"),
        Number(payload.length().to_double()),
      ])
      Form::List([
        Symbol("let"),
        Symbol("_"),
        List([Symbol("try-result"), check]),
        success,
      ])
    } else {
      success
    }
    body = List([
      Symbol("if"),
      List([Symbol("text/="), tag, Text(name)]),
      branch,
      body,
    ])
  }
  let reader = if has_payload { "/decode-tag" } else { "/decode-text" }
  let read = Form::List([Symbol(json + reader), Symbol("value")])
  List([Symbol("let"), tag, List([Symbol("try-result"), read]), body])
}

///|
/// Each field goes through the public decoder combinator in declaration order.
/// Resolve the functions through the requesting module's alias.
fn PrivateFunctions::derived_json_decoder(
  self : PrivateFunctions,
  ty : Form,
  fields : ArrayView[Form],
  json : String,
) -> Form raise CompileError {
  let ctor : Array[Form] = [Symbol("new"), ty]
  let packed : Map[String, PackedField] = Map([])
  for field in fields {
    let (label, annotation, _) = record_field(
      field,
      packed~,
      documents=self.documents,
    )
    if packed.get(label) is Some(info) {
      raise field_error(
        self.documents,
        info.marker,
        "packed field '\{label}' requires a custom JSON decoder to check its range",
      )
    }
    let read = Form::List([
      List([Symbol(json + "/decode-field"), annotation]),
      Symbol("value"),
      Text(label),
      Symbol(json + "/decode"),
    ])
    ctor.push(List([Symbol("try-result"), read]))
  }
  let success = Form::List([
    Symbol("variant"),
    Symbol("_"),
    Symbol("Ok"),
    List(ctor),
  ])
  if fields.is_empty() {
    // Nonempty records check the container at the first field.
    let check = Form::List([Symbol(json + "/decode-object"), Symbol("value")])
    List([
      Symbol("let"),
      Symbol("_"),
      List([Symbol("try-result"), check]),
      success,
    ])
  } else {
    success
  }
}

///|
/// Keep the object as ordinary JSON data.
/// The library writer owns string escaping, number validation and cycle detection.
fn PrivateFunctions::derived_record_json(
  self : PrivateFunctions,
  fields : ArrayView[Form],
) -> Form raise CompileError {
  let members : Array[Form] = [
    Symbol("array/literal"),
    Symbol("std/json/Member"),
  ]
  for field in fields {
    let (label, _, _) = record_field(field, documents=self.documents)
    let value = Form::List([Symbol("get"), Symbol("value"), Symbol(label)])
    members.push(
      List([
        Symbol("new"),
        Symbol("std/json/Member"),
        Text(label),
        derived_json_encode(value),
      ]),
    )
  }
  List([
    Symbol("variant"),
    Symbol("std/json/T"),
    Symbol("Object"),
    List(members),
  ])
}

///|
/// Render values through the same variadic formatter as a handwritten method.
/// Each field is read just before its display method runs.
fn PrivateFunctions::derived_record_display(
  self : PrivateFunctions,
  format : Form,
  name : String,
  fields : ArrayView[Form],
) -> Form raise CompileError {
  if fields.is_empty() {
    return Text("(" + name + " {})")
  }
  let pieces : Array[Form] = [format, Text("(" + name + " {")]
  for i, field in fields {
    let (label, _, _) = record_field(field, documents=self.documents)
    let space = if i == 0 { "" } else { " " }
    pieces.push(Text(space + label + " "))
    pieces.push(List([Symbol("get"), Symbol("value"), Symbol(label)]))
  }
  pieces.push(Text("})"))
  List(pieces)
}

///|
fn derived_enum_display(
  format : Form,
  cases : ArrayView[Form],
) -> Form raise CompileError {
  let arms : Array[Form] = [Symbol("match"), Symbol("value")]
  for item in cases {
    guard item is List([Symbol(name) as label, .. payload]) else {
      raise InvalidEnum
    }
    if payload.is_empty() {
      arms.push(List([List([label]), Text(name)]))
      continue
    }
    let pattern = [label]
    let pieces : Array[Form] = [format, Text("(" + name)]
    for i in 0..<payload.length() {
      let binding = Form::Symbol("item" + i.to_string())
      pattern.push(binding)
      pieces.push(Text(" "))
      pieces.push(binding)
    }
    pieces.push(Text(")"))
    arms.push(List([List(pattern), List(pieces)]))
  }
  List(arms)
}

///|
fn PrivateFunctions::derived_record_order(
  self : PrivateFunctions,
  name : String,
  fields : ArrayView[Form],
) -> Form raise CompileError {
  let operands = []
  for field in fields {
    let (label, _, mutable) = record_field(field, documents=self.documents)
    if mutable {
      raise MutableDerivedOrderField(name, label)
    }
    operands.push(
      (
        Form::List([Symbol("get"), Symbol("left"), Symbol(label)]),
        Form::List([Symbol("get"), Symbol("right"), Symbol(label)]),
      ),
    )
  }
  lexicographic_order(operands)
}

///|
fn order_value(label : String) -> Form {
  List([Symbol("variant"), Symbol("order/T"), Symbol(label)])
}

///|
fn lexicographic_order(operands : Array[(Form, Form)]) -> Form {
  let mut rest = order_value("Equal")
  for i = operands.length() - 1; i >= 0; i = i - 1 {
    let (left, right) = operands[i]
    let comparison = Form::List([
      Symbol("method"),
      Symbol("order/Ord"),
      Symbol("compare"),
      left,
      right,
    ])
    rest = if i == operands.length() - 1 {
      comparison
    } else {
      List([
        Symbol("let"),
        Symbol("ordering"),
        comparison,
        List([
          Symbol("match"),
          Symbol("ordering"),
          List([List([Symbol("Equal")]), rest]),
          List([Symbol("_"), Symbol("ordering")]),
        ]),
      ])
    }
  }
  rest
}

///|
fn PrivateFunctions::derived_record_hash(
  self : PrivateFunctions,
  name : String,
  fields : ArrayView[Form],
) -> Form raise CompileError {
  let mut hash = Form::Number(0)
  for field in fields {
    let (label, _, mutable) = record_field(field, documents=self.documents)
    if mutable {
      raise MutableDerivedHashField(name, label)
    }
    let value = Form::List([Symbol("get"), Symbol("value"), Symbol(label)])
    hash = mix_derived_hash(hash, value)
  }
  hash
}

///|
fn mix_derived_hash(hash : Form, value : Form) -> Form {
  let code = Form::List([
    Symbol("method"),
    Symbol("std/hash/Hash"),
    Symbol("hash"),
    value,
  ])
  List([Symbol("i32/+"), List([Symbol("i32/*"), hash, Number(31)]), code])
}

///|
fn derived_enum_hash(cases : ArrayView[Form]) -> Form raise CompileError {
  let arms : Array[Form] = [Symbol("match"), Symbol("value")]
  for tag, item in cases {
    guard item is List([Symbol(_) as label, .. payload]) else {
      raise InvalidEnum
    }
    let pattern = [label]
    let mut hash = Form::Number(tag.to_double())
    for i in 0..<payload.length() {
      let binding = Form::Symbol("item" + i.to_string())
      pattern.push(binding)
      hash = mix_derived_hash(hash, binding)
    }
    arms.push(List([List(pattern), hash]))
  }
  List(arms)
}

///|
fn derived_comparison(left : Form, right : Form) -> Form {
  List([Symbol("method"), Symbol("equal/Eq"), Symbol("equal"), left, right])
}

///|
/// These compiler-owned bodies are recognized by identity.
/// No source spelling selects a tag read.
/// Specialization supplies the enum layout.
let derived_tag_equality : Form = Symbol("[derived enum equality]")

///|
let derived_tag_hash : Form = Symbol("[derived enum hash]")

///|
let derived_tag_order : Form = Symbol("[derived enum order]")

///|
let derived_tag_values : Form = Symbol("[derived enum values]")

///|
/// Seed the array with case zero.
/// Fill slots count-1 through 1 with distinct objects, leaving the seed only at index zero.
fn Scope::enum_values_loop(self : Scope) -> CheckedExpr raise CompileError {
  guard self.returns.ty is Some(ArrayType(array, _) as ty) &&
    self.records.array_elements[array] is (EnumType(index, _) as element) else {
    raise InvalidEnum
  }
  let def = self.records.enums[index]
  let count = def.cases.length()
  guard !def.has_payload && count > 1 else { raise InvalidEnum }
  let storage = self.allocate_slot(ty)
  let cursor = self.allocate_slot(I32)
  let items : CheckedExpr = { ty, op: LocalGet(storage), operands: [], }
  let tag : CheckedExpr = { ty: I32, op: LocalGet(cursor), operands: [], }
  let initial : CheckedExpr = {
    ty,
    op: Plain("array.new $a\{array}"),
    operands: [construct_variant(element, index, 0, []), i32_constant(count)],
  }
  let store : CheckedExpr = {
    ty: UnitType,
    op: Plain("array.set $a\{array}"),
    operands: [
      items,
      tag,
      { ty: element, op: Plain("struct.new $e\{index}"), operands: [tag], },
    ],
  }
  let decrement : CheckedExpr = {
    ty: I32,
    op: LocalTee(cursor),
    operands: [
      { ty: I32, op: Plain("i32.sub"), operands: [tag, i32_constant(1)], },
    ],
  }
  {
    ty,
    op: ResultBlock,
    operands: [
      { ty: UnitType, op: LocalSet(storage), operands: [initial], },
      {
        ty: UnitType,
        op: LocalSet(cursor),
        operands: [i32_constant(count - 1)],
      },
      {
        ty: UnitType,
        op: Plain("loop"),
        operands: [
          store,
          { ty: UnitType, op: Plain("br_if 0"), operands: [decrement], },
        ],
      },
      items,
    ],
  }
}

///|
fn enum_parameter_tag(
  ty : ValueType,
  slot : Int32,
) -> CheckedExpr raise CompileError {
  guard ty is EnumType(index, _) else { raise InvalidEnum }
  {
    ty: I32,
    op: Plain("struct.get $e\{index} 0"),
    operands: [{ ty, op: LocalGet(slot), operands: [], }],
  }
}

///|
fn enum_comparison_tags(
  params : Array[(Form, ValueType)],
) -> Array[CheckedExpr] raise CompileError {
  guard params.length() == 2 && params[0].1 == params[1].1 else {
    raise InvalidEnum
  }
  let ty = params[0].1
  [enum_parameter_tag(ty, 0), enum_parameter_tag(ty, 1)]
}

///|
fn derived_enum_compare(
  cases : ArrayView[Form],
  ordered~ : Bool,
) -> Form raise CompileError {
  let arms : Array[Form] = [Symbol("match"), Symbol("left")]
  // Only interior constructors need a numeric rank to order different cases.
  let needs_rank = ordered && cases.length() > 2
  let ranks : Array[Form] = [Symbol("match"), Symbol("right")]
  for tag, case in cases {
    guard case is List([Symbol(_) as label, .. payload]) else {
      raise InvalidEnum
    }
    let left = [label]
    let right = [label]
    let operands = []
    for i in 0..<payload.length() {
      let a = Form::Symbol("a" + i.to_string())
      let b = Form::Symbol("b" + i.to_string())
      left.push(a)
      right.push(b)
      operands.push((a, b))
    }
    if needs_rank {
      let pattern = [label]
      for _ in payload {
        pattern.push(Symbol("_"))
      }
      ranks.push(List([List(pattern), Number(tag.to_double())]))
    }
    let same = if ordered {
      lexicographic_order(operands)
    } else {
      let comparisons : Array[Form] = [Symbol("and")]
      for (a, b) in operands {
        comparisons.push(derived_comparison(a, b))
      }
      Form::List(comparisons)
    }
    let check : Array[Form] = [
      Symbol("match"),
      Symbol("right"),
      List([List(right), same]),
    ]
    if cases.length() > 1 {
      let different = if !ordered {
        Form::Boolean(false)
      } else if tag == 0 {
        order_value("Less")
      } else if tag == cases.length() - 1 {
        order_value("Greater")
      } else {
        List([
          Symbol("if"),
          List([Symbol("<"), Number(tag.to_double()), Symbol("rank")]),
          order_value("Less"),
          order_value("Greater"),
        ])
      }
      check.push(List([Symbol("_"), different]))
    }
    arms.push(List([List(left), List(check)]))
  }
  if needs_rank {
    List([Symbol("let"), Symbol("rank"), List(ranks), List(arms)])
  } else {
    List(arms)
  }
}

///|
fn TypeEnv::derived_fields(
  self : TypeEnv,
  ty : ValueType,
) -> Array[(String, ValueType)] {
  match ty {
    Record(i, _) => self.types[i].fields
    EnumType(i, _) => {
      let fields = []
      for item in self.enums[i].cases {
        for j, field in item.payload {
          fields.push((item.label + "[" + (j + 1).to_string() + "]", field))
        }
      }
      fields
    }
    _ => abort("expected a derived nominal type")
  }
}

///|
fn derived_field_annotation(declaration : Form, field : String) -> Form? {
  match declaration {
    List(
      [
        Symbol("struct" | "struct/opaque" | "struct/private"),
        _,
        List([Symbol("list"), .. fields]),
        ..,
      ],
    ) =>
      for entry in fields {
        let (label, annotation, _) = record_field(entry) catch { _ => continue }
        if label == field {
          return Some(annotation)
        }
      }
    List([_, _, .. cases, Keyword("derive"), _]) =>
      for item in cases {
        guard item is List([Symbol(label), .. payload]) else { continue }
        for i, annotation in payload {
          if label + "[" + (i + 1).to_string() + "]" == field {
            return Some(annotation)
          }
        }
      }
    _ => ()
  }
  None
}

///|
fn PrivateFunctions::derived_field_error(
  self : PrivateFunctions,
  name : String,
  field : String,
  path : Array[(String, String)],
) -> CompileError {
  let (required, actual) = path[0]
  let cause = DerivedFieldMissingImpl(name, field, required, actual)
  guard self.derive_sources.get(name) is Some(declaration) &&
    derived_field_annotation(declaration, field) is Some(annotation) else {
    return cause
  }
  let head = match annotation {
    List([head, ..]) => head
    _ => annotation
  }
  guard source_token_position(self.documents, head) is Some((doc, line, column)) else {
    return cause
  }
  let (bound, target, required_by) = self.local_requirements(doc, path)
  DerivedFieldMissingImplAt(
    doc,
    line,
    column,
    self.local_type_name(doc, name),
    field,
    bound,
    target,
    required_by~,
  )
}

///|
fn TypeEnv::check_derived_fields(
  self : TypeEnv,
  privacy : PrivateFunctions,
) -> Unit raise CompileError {
  for (name, trait_name, _) in privacy.derivations {
    if self.templates.contains(name) {
      continue
    }
    let receiver = self.parse_type(Symbol(name))
    for (field, ty) in self.derived_fields(receiver) {
      if self.missing_impl(trait_name, ty, None) is Some(path) {
        raise privacy.derived_field_error(name, field, path)
      }
    }
  }
}

///|
/// Derived families may depend on each other.
/// Start with no bounds and propagate obligations until every field can use its required implementation.
fn TypeEnv::infer_derived_bounds(
  self : TypeEnv,
  registry : FunctionRegistry,
) -> Unit raise CompileError {
  let pending = []
  for (name, trait_name, target) in registry.privacy.derivations {
    guard self.templates.get(name) is Some(template) else { continue }
    let args = template.params.map(p => ValueType::Rigid(p))
    let fields = self.derived_fields(
      self.instantiate_nominal(name, template, args),
    )
    let (rule, _) = self.conditional_impl(trait_name, name, args).unwrap()
    let implementation = registry.templates[target]
    pending.push((name, trait_name, fields, rule, implementation))
  }
  let mut changed = true
  while changed {
    changed = false
    for (name, trait_name, fields, rule, implementation) in pending {
      let needed = []
      for (field, ty) in fields {
        if self.missing_impl(
            trait_name,
            ty,
            None,
            infer=Some((param, bound) => needed.push((param, bound))),
          )
          is Some(path) {
          raise registry.privacy.derived_field_error(name, field, path)
        }
      }
      for (param, bound) in needed {
        let slot = implementation.type_params.search(param).unwrap()
        if !rule.bounds[slot].contains(bound) {
          rule.bounds[slot].insert(bound)
          let bounds = implementation.bounds.get_or_init(param, () => [])
          bounds.push(bound)
          changed = true
        }
      }
    }
  }
}
