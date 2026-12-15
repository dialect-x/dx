///|
fn is_non_function_declaration(form : Form) -> Bool {
  form
  is List(
    [
      Symbol(
        "passive-data"
        | "data"
        | "import/table"
        | "elements"
        | "passive-elements"
        | "import/tag"
        | "tag"
        | "table"
        | "memory"
        | "import/memory"
        | "global"
        | "import/global"
        | "import/fn"
        | "import/values"
        | "start"
        | "export"
        | "export/values"
        | "type/alias"
        | "struct"
        | "enum"
        | "trait"
        | "impl",
      ),
      ..,
    ],
  )
}

///|
fn is_module_declaration(form : Form) -> Bool {
  form is List([Symbol("fn" | "fn/private" | "test"), ..]) ||
  is_non_function_declaration(form)
}

///|
fn package_prefix(path : String) -> String {
  let base = path.split("/").last().unwrap_or("").to_owned()
  match base {
    "option"
    | "result"
    | "lookahead"
    | "iter"
    | "list"
    | "pair"
    | "text"
    | "display"
    | "set"
    | "map"
    | "order"
    | "equal"
    | "wasm"
    | "utf8"
    | "byte-array"
    | "leb128"
    | "bitset"
    | "reader"
    | "selector"
    | "vector"
    | "directory"
    | "cli"
    | "wide"
    | "queue"
    | "i32"
    | "i64"
    | "f32"
    | "f64"
    | "eq"
    | "cont"
    | "i31"
    | "v128"
    | "i8x16"
    | "i16x8"
    | "i32x4"
    | "i64x2"
    | "f32x4"
    | "f64x2"
    | "bool"
    | "unit"
    | "array" =>
      if path == "std/" + base {
        base
      } else if path == base {
        "/" + path
      } else {
        path
      }
    _ => path
  }
}

///|
fn import_bindings(
  forms : Array[Form],
) -> Map[String, String] raise CompileError {
  let names : Map[String, String] = Map([])
  for form in forms {
    guard form is List([Symbol("import"), .. args]) else { continue }
    let (path, label) = match args {
      [Symbol(path)] => (path, path.split("/").last().unwrap_or("").to_owned())
      [Symbol(path), Keyword("as"), Symbol(label)] => (path, label)
      _ => raise InvalidImport
    }
    if !valid_wasm_name(path) ||
      label == "" ||
      label.contains("/") ||
      path.split("/").any(part => part == "") {
      raise InvalidImport
    }
    let prefix = package_prefix(path)
    if names.get(label) is Some(old) && old != prefix {
      raise DuplicateName(label)
    }
    names[label] = prefix
  }
  names
}

///|
/// A location anchor refers to a specific parsed token by identity.
/// Reuse the document and its forms together, before package names are resolved.
fn read_module_source(
  name : String,
  source : String,
  documents : Array[SourceDocument]?,
  map_instructions~ : Bool,
  builtin~ : Bool = false,
  pass? : ParsePass,
) -> Array[Form] raise CompileError {
  if documents is Some(all) &&
    pass is Some(cache) &&
    cache.previous.get(name) is Some((doc, forms)) &&
    doc.builtin == builtin &&
    (!map_instructions || builtin || doc.map_instructions) &&
    doc.source == source {
    all.push(doc)
    cache.current[name] = (doc, forms)
    return forms
  }
  let document = documents.map(all => {
    let doc = SourceDocument::{
      cache_name: name,
      name,
      source,
      builtin,
      map_instructions,
      function_bodies: Map([]),
      test_bodies: [],
      anchors: [],
      group_anchors: [],
    }
    all.push(doc)
    doc
  })
  let forms = read_forms(source, document) catch {
    e => raise ModuleReadError(name, e)
  }
  if pass is Some(cache) && document is Some(doc) {
    cache.current[name] = (doc, forms)
  }
  forms
}

///|
fn extract_module_options(
  forms : Array[Form],
) -> (String?, Bool, Array[Form]) raise CompileError {
  let mut name = None
  let mut explicit = false
  for form in forms {
    match form {
      List([Symbol("module/name"), .. args]) => {
        guard args is [Text(label)] && label != "" && valid_wasm_name(label) else {
          raise InvalidModuleName
        }
        guard name is None else { raise DuplicateModuleName }
        name = Some(label)
      }
      List([Symbol("module/exports"), .. args]) => {
        guard !explicit && args is [Symbol("explicit")] else {
          raise InvalidModuleExports
        }
        explicit = true
      }
      _ => ()
    }
  }
  let body = if name is Some(_) || explicit {
    forms.filter(form => {
      !(form is List([Symbol("module/name" | "module/exports"), ..]))
    })
  } else {
    forms
  }
  (name, explicit, body)
}

///|
/// Register a file's inline namespaces before visiting any imports.
/// Keep the original tokens for source queries and the same owner as an extracted file.
/// Only the surrounding import is synthetic.
fn register_namespaces(
  forms : Array[Form],
  namespaces : Map[String, Array[Form]],
  loaded : Set[String],
) -> Array[Form] raise CompileError {
  guard forms.any(form => form is List([Symbol("namespace"), ..])) else {
    return forms
  }
  forms.map(form => {
    guard form is List([Symbol("namespace"), .. args]) else { return form }
    guard args is [Symbol(path) as token, .. body] &&
      path != "std" &&
      !path.has_prefix("std/") &&
      !path.contains(":") &&
      !path.contains("\u0000") &&
      !path.contains("\\") &&
      !path.split("/").any(part => part == "" || part == "." || part == "..") else {
      raise InvalidImport
    }
    if loaded.contains(path) || namespaces.contains(path) {
      raise DuplicateName(path)
    }
    let (declarations, statement) = match body {
      [Keyword("as"), Symbol(_) as label, .. rest] =>
        (rest, List([Symbol("import"), token, Keyword("as"), label]))
      [Keyword(_), ..] => raise InvalidImport
      _ => (body, List([Symbol("import"), token]))
    }
    namespaces[path] = declarations.to_owned()
    statement
  })
}

///|
fn library_forms(
  forms : Array[Form],
  owner : String,
  resolve_import? : (String, String, Bool) -> String raise CompileError,
) -> Array[Form] raise CompileError {
  guard resolve_import is Some(resolve) else { return forms }
  forms.map(form => {
    guard form
      is List(
        [Symbol("import" | "namespace" as kind) as head, Symbol(path), .. rest],
      ) &&
      !path.has_prefix("std/") else {
      return form
    }
    let name = resolve(owner, path, kind == "namespace")
    if name == path {
      form
    } else {
      List([head, Symbol(name), ..rest])
    }
  })
}

///|
fn standard_source(name : String) -> String? {
  Some(
    match name {
      "std/option" => option_source
      "std/result" => result_source
      "std/text" => text_source
      "std/display" => display_source
      "std/iter" => iter_source
      "std/lookahead" => lookahead_source
      "std/list" => list_source
      "std/pair" => pair_source
      "std/set" => set_source
      "std/map" => map_source
      "std/order" => order_source
      "std/hash" => hash_source
      "std/adler32" => adler32_source
      "std/crc32" => crc32_source
      "std/deflate" => deflate_source
      "std/gzip" => gzip_source
      "std/zlib" => zlib_source
      "std/hex" => hex_source
      "std/http" => http_source
      "std/enum" => enum_source
      "std/default" => default_source
      "std/random" => random_source
      "std/decimal" => decimal_source
      "std/i8x16" => i8x16_source
      "std/i16x8" => i16x8_source
      "std/i32x4" => i32x4_source
      "std/i64x2" => i64x2_source
      "std/f32x4" => f32x4_source
      "std/f64x2" => f64x2_source
      "std/f32" => f32_source
      "std/f64" => f64_source
      "std/gen" => gen_source
      "std/shrink" => shrink_source
      "std/diff" => diff_source
      "std/range-set" => range_set_source
      "std/range-map" => range_map_source
      "std/sorted-array" => sorted_array_source
      "std/validation" => validation_source
      "std/comment" => comment_source
      "std/radix-trie" => radix_trie_source
      "std/glob" => glob_source
      "std/semver" => semver_source
      "std/equal" => equal_source
      "std/wasm" => wasm_source
      "std/source-map" => source_map_source
      "std/utf8" => utf8_source
      "std/url" => url_source
      "std/uuid" => uuid_source
      "std/byte-array" => bytes_source
      "std/base64" => base64_source
      "std/sha256" => sha256_source
      "std/leb128" => leb128_source
      "std/bitset" => bitset_source
      "std/reader" => reader_source
      "std/selector" => selector_source
      "std/vector" => vector_source
      "std/diagnostic" => diagnostic_source
      "std/directory" => directory_source
      "std/cli" => cli_source
      "std/wide" => wide_source
      "std/queue" => queue_source
      "std/channel" => channel_source
      "std/broadcast" => broadcast_source
      "std/serial" => serial_source
      "std/task-group" => task_group_source
      "std/retry" => retry_source
      "std/token-bucket" => token_bucket_source
      "std/array" => array_source
      "std/csv" => csv_source
      "std/json" => json_source
      "std/jsonrpc" => jsonrpc_source
      "std/websocket" => websocket_source
      "std/argument" => args_source
      "std/clock" => clock_source
      "std/duration" => duration_source
      "std/date" => date_source
      "std/timestamp" => timestamp_source
      "std/tz-rule" => tz_rule_source
      "std/tzif" => tzif_source
      "std/datetime" => datetime_source
      "std/zoned" => zoned_source
      "std/rb-tree" => rb_tree_source
      "std/bag" => bag_source
      "std/process" => process_source
      "std/tcp" => tcp_source
      "std/digraph" => digraph_source
      "std/fold" => fold_source
      "std/lookup" => lookup_source
      "std/parser" => parser_source
      "std/sexp" => sexp_source
      "std/ascii" => ascii_source
      "std/path" => path_source
      "std/bool" => bool_source
      "std/i32"
      | "std/i64"
      | "std/eq"
      | "std/cont"
      | "std/i31"
      | "std/v128"
      | "std/unit" => ""
      _ => return None
    },
  )
}

///|
fn PrivateFunctions::register_standard_types(
  self : PrivateFunctions,
  name : String,
) -> Unit {
  match name {
    "std/option" => self.has_std_option = true
    "std/result" => self.has_std_result = true
    "std/pair" => self.has_std_pair = true
    _ => ()
  }
}

///|
fn resolve_imports(
  root : Array[Form],
  entry_owner : String,
  load : (String) -> String raise CompileError,
  privacy : PrivateFunctions,
  documents : Array[SourceDocument]?,
  map_instructions~ : Bool,
  pass? : ParsePass,
  resolve_import? : (String, String, Bool) -> String raise CompileError,
) -> Array[Form] raise CompileError {
  let root = library_forms(root, "", resolve_import?)
  let namespaces = Map([])
  let loaded : Set[String] = Set([])
  if entry_owner != "" {
    loaded.insert(entry_owner)
    privacy.register_standard_types(entry_owner)
  }
  let forms = privacy.prepare(
    register_namespaces(root, namespaces, loaded),
    entry_owner,
  )
  let declarations = []
  let program = []
  let pending : Array[(String?, Array[Form], Int32)] = [(None, forms, 0)]
  while pending.pop() is Some((owner, body, start)) {
    for i = start; i < body.length(); i = i + 1 {
      match body[i] {
        List([Symbol("import"), Symbol(name), ..]) => {
          if loaded.contains(name) {
            continue
          }
          loaded.insert(name)
          let imported = if namespaces.get(name) is Some(inline_forms) {
            library_forms(inline_forms, name, resolve_import?)
          } else {
            let embedded = standard_source(name)
            let builtin = embedded is Some(_)
            let source = match embedded {
              Some(text) => text
              None => load(name)
            }
            let parsed = read_module_source(
              name,
              source,
              documents,
              builtin~,
              map_instructions~,
              pass?,
            )
            if builtin {
              parsed
            } else {
              register_namespaces(
                library_forms(parsed, name, resolve_import?),
                namespaces,
                loaded,
              )
            }
          }
          let (_, _, dependency) = extract_module_options(imported)
          let dependency = test_forms(dependency, documents, keep=false)
          privacy.register_standard_types(name)
          pending.push((owner, body, i + 1))
          pending.push((Some(name), privacy.prepare(dependency, name), 0))
          break
        }
        List([Symbol("import"), ..]) => raise InvalidImport
        form =>
          match owner {
            None => program.push(form)
            Some(name) => {
              guard is_module_declaration(form) else {
                raise InvalidModule(name)
              }
              declarations.push(form)
            }
          }
      }
    }
  }
  if !privacy.child_scopes.is_empty() {
    privacy.resolve_child_signatures(
      if loaded.is_empty() {
        [forms]
      } else {
        [declarations, program]
      },
    )
  }
  for i = declarations.length() - 1; i >= 0; i = i - 1 {
    guard declarations[i] is List([Symbol(tag), head, ..]) else { continue }
    let kind = match tag {
      "fn" | "import/fn" | "import/values" => "function"
      "struct" | "enum" | "type/alias" => "type"
      "tag" | "import/tag" => "tag"
      "trait" => "trait"
      "global" | "import/global" => "global"
      "table" | "import/table" => "table"
      "passive-elements" => "elements"
      "memory" | "import/memory" => "memory"
      "passive-data" => "data"
      "data" if declarations[i] is List([_, _, _, _, _]) => "data"
      _ => continue
    }
    let head = match (kind, head) {
      ("global", List([Symbol("mut"), name])) => name
      _ => head
    }
    if head is (Symbol(name) | List([Symbol(name), ..])) &&
      privacy.unbound.contains((kind, name)) {
      raise MissingImport(name)
    }
  }
  if !privacy.private_type_keys.is_empty() || !privacy.private_traits.is_empty() {
    // Direct callers can construct symbols that the source reader cannot produce.
    // Keep the namespace reserved for qualified private names inaccessible.
    let pending_lists = [root]
    while pending_lists.pop() is Some(items) {
      for item in items {
        match item {
          Symbol(name) if privacy.private_type_keys.contains(name) ||
            privacy.private_traits.contains(name) => raise InvalidName(name)
          List(children) => pending_lists.push(children)
          _ => ()
        }
      }
    }
  }
  if loaded.is_empty() {
    return forms
  }
  match program {
    [first, ..] if is_module_declaration(first) => declarations.append(program)
    [expr] =>
      declarations.push(
        List([
          Symbol("fn"),
          Symbol("main"),
          List([Symbol("list")]),
          Symbol("i32/T"),
          expr,
        ]),
      )
    [] => ()
    _ => raise ExpectedOneExpression
  }
  declarations
}

///|
priv struct HostFunctionImport {
  owner : String
  field : String
  results : NativeResults?
  values_signature : String?
}

///|
priv struct NativeResults {
  types : Array[ValueType]
  heaps : Array[Int32]
}

///|
fn native_results(layout : NativeResults?) -> Array[ValueType] {
  match layout {
    Some(values) => values.types
    None => []
  }
}

///|
fn write_result_types(out : StringBuilder, types : Array[ValueType]) -> Unit {
  out.write_string(" (result")
  for ty in types {
    out.write_string(" " + ty.wat())
  }
  out.write_char(')')
}

///|
// Wasm assigns every imported function an index before any defined function.
fn collect_host_functions(
  forms : Array[Form],
  records : TypeEnv,
  registry : FunctionRegistry,
) -> Array[HostFunctionImport] raise CompileError {
  let imports = []
  let imported = registry.imported
  for form in forms {
    if form is List([Symbol("import/fn" | "import/values" as kind), .. args]) {
      guard args
        is [
          Symbol(name),
          Text(owner),
          Text(field),
          List([Symbol("list"), .. params]),
          result,
        ] else {
        raise InvalidImport
      }
      guard valid_wasm_name(owner) && valid_wasm_name(field) else {
        raise InvalidImport
      }
      let result_type = records.parse_type(result) catch {
        _ => raise InvalidImport
      }
      let layout = if kind == "import/values" {
        guard records.abi_results(registry.privacy, result_type) is Some(values) else {
          raise InvalidImport
        }
        Some(values)
      } else {
        guard result_type == UnitType ||
          records.is_abi_value(result_type, boolean=true) else {
          raise InvalidImport
        }
        None
      }
      validate_function_name(
        name,
        package_member=registry.privacy.function_owners.get(name).unwrap_or("") !=
          "",
      )
      if imported.contains(name) {
        raise DuplicateName(name)
      }
      let annotations = []
      for i, param in params {
        guard records.abi_value(param, boolean=true) is Some(_) else {
          raise InvalidImport
        }
        annotations.push((Symbol(i.to_string()), param))
      }
      let template = FunctionTemplate::{
        keyword: Null,
        name,
        type_params: [],
        equalities: [],
        bounds: Map([]),
        params: annotations,
        forwarding: None,
        lambda_binding: None,
        defaults: [],
        result,
        body: Null,
      }
      imported.insert(name)
      registry.templates[name] = template
      let index = registry.specialize(template, [], records)
      if layout is Some(pair) {
        registry.multi_result_imports[index] = pair
      }
      let decl = registry.functions[index]
      let native_results_needed = layout is Some(_) || decl.result == UnitType
      let values_signature = if native_results_needed &&
        (decl.needs_host_entry() || registry.normalizes_import(index)) {
        registry.values_signature(
          decl.params.map(p => p.1),
          native_results(layout),
        )
      } else {
        None
      }
      imports.push({ owner, field, results: layout, values_signature, })
    }
  }
  imports
}

///|
// Wasm hosts may return any i32.
// Bind the dX name to a single adapter so calls, table entries, references and explicit exports all see 0 or 1.
// Allocate these definitions only after all raw import indices are fixed.
fn FunctionRegistry::boolean_import_adapters(
  self : FunctionRegistry,
) -> Array[Int32] {
  let targets = []
  for index in 0..<self.imported.length() {
    let decl = self.functions[index]
    if decl.result != BoolType {
      continue
    }
    self.indices[(decl.name, [])] = self.functions.length()
    self.functions.push(decl)
    targets.push(index)
  }
  targets
}

///|
fn emit_host_imports(
  out : StringBuilder,
  forms : Array[Form],
  imports : Array[HostFunctionImport],
  import_fields : Map[Int32, String],
  registry : FunctionRegistry,
  live : CommandReachability?,
) -> Unit raise CompileError {
  let mut function_index = 0
  for position, form in forms {
    if import_fields.get(position) is Some(field) {
      out.write_string(field)
      continue
    }
    guard form is List([Symbol("import/fn" | "import/values"), ..]) else {
      continue
    }
    let index = function_index
    let item = imports[index]
    function_index += 1
    if live is Some(layout) && !layout.slots.contains(index) {
      continue
    }
    let signature = registry.functions[index]
    write_import_prefix(out, item.owner, item.field)
    out.write_string("(func")
    if registry.command_targets is Some(targets) && targets.contains(index) {
      out.write_string(" $target\{index}")
    }
    if item.values_signature is Some(name) {
      out.write_string(" (type \{name})")
    } else if registry.native_target_types.get(index) is Some(sig) {
      out.write_string(" (type $native\{sig})")
    }
    for (_, ty) in signature.params {
      out.write_string(" (param \{ty.wat()})")
    }
    if item.results is Some(values) {
      write_result_types(out, values.types)
    } else if signature.result != UnitType {
      out.write_string(" (result \{signature.result.wat()})")
    }
    out.write_string("))")
  }
}

///|
fn write_import_prefix(
  out : StringBuilder,
  owner : String,
  field : String,
) -> Unit raise CompileError {
  out.write_string(" (import \"")
  write_wasm_name(out, owner) catch {
    _ => raise InvalidImport
  }
  out.write_string("\" \"")
  write_wasm_name(out, field) catch {
    _ => raise InvalidImport
  }
  out.write_string("\" ")
}

///|
fn TypeEnv::is_abi_value(
  self : TypeEnv,
  ty : ValueType,
  boolean~ : Bool = false,
  enum_refs~ : Bool = false,
) -> Bool {
  ty
  is (I32
  | I64
  | F32
  | F64
  | V128
  | EqRef
  | I31Ref
  | AbstractArrayRef
  | AbstractStructRef
  | ExceptionRef
  | ExternRef
  | Nullable(
    EqRef
    | I31Ref
    | AbstractArrayRef
    | AbstractStructRef
    | ExternRef
    | ExceptionRef,
  )
  | FuncRef
  | NonNullFuncRef
  | NativeRef(_, _)
  | Continuation(_, _)
  | Nullable(NativeRef(_, _) | Continuation(_, _))) ||
  (boolean && ty == BoolType) ||
  (enum_refs && ty is (EnumType(_, _) | Nullable(EnumType(_, _)))) ||
  self.has_concrete_abi_type(ty)
}

///|
fn TypeEnv::abi_value(
  self : TypeEnv,
  annotation : Form,
  boolean~ : Bool = false,
) -> ValueType? {
  let ty = self.parse_type(annotation) catch { _ => return None }
  if self.is_abi_value(ty, boolean~) {
    Some(ty)
  } else {
    None
  }
}

///|
// Only the right spine describes additional native results.
// A pair in a left field is an ordinary reference and keeps its identity.
fn TypeEnv::abi_results(
  self : TypeEnv,
  privacy : PrivateFunctions,
  ty : ValueType,
  enum_refs~ : Bool = false,
  symbolic~ : Bool = false,
) -> NativeResults? {
  guard self.pair_parts(privacy, ty) is Some((heap, first, second)) else {
    return None
  }
  let heaps = [heap]
  let types = [first]
  let mut rest = second
  while self.pair_parts(privacy, rest) is Some((next, left, right)) {
    heaps.push(next)
    types.push(left)
    rest = right
  }
  types.push(rest)
  guard types.all(t => {
    (symbolic && t is (Rigid(_) | Constrained(_, _) | Projection(_, _, _))) ||
    self.is_abi_value(t, boolean=true, enum_refs~)
  }) else {
    return None
  }
  Some({ types, heaps, })
}

///|
fn FunctionRegistry::normalizes_import(
  self : FunctionRegistry,
  index : Int32,
) -> Bool {
  self.multi_result_imports.get(index) is Some(values) &&
  values.types.contains(BoolType)
}

///|
// A call produces all values on the stack.
// A helper can read them in field order without repeating the call or spilling a non-null reference.
fn FunctionRegistry::pair_normalizer(
  self : FunctionRegistry,
  pair : NativeResults,
) -> String? {
  self.result_normalizer(pair.types)
}

///|
fn FunctionRegistry::result_normalizer(
  self : FunctionRegistry,
  types : Array[ValueType],
) -> String? {
  if !types.contains(BoolType) {
    return None
  }
  if self.pair_normalizers.get(types) is Some(name) {
    return Some(name)
  }
  let name = "$normalizePair\{self.pair_normalizers.length()}"
  self.pair_normalizers[types] = name
  Some(name)
}

///|
fn FunctionRegistry::emit_pair_normalizers(
  self : FunctionRegistry,
  out : StringBuilder,
) -> Unit {
  for types, name in self.pair_normalizers {
    out.write_string(" (func \{name} (param")
    for ty in types {
      out.write_string(" " + ty.wat())
    }
    out.write_char(')')
    write_result_types(out, types)
    for slot, ty in types {
      out.write_string(" local.get \{slot}")
      if ty == BoolType {
        out.write_string(" i32.eqz i32.eqz")
      }
    }
    out.write_char(')')
  }
}
