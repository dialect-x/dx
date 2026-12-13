///|
priv enum ExportTarget {
  FunctionIndex(Int32)
  GlobalTarget(String)
  TableIndex(Int32)
  TagIndex(Int32)
  MemoryIndex(Int32)
  NativeValues(String)
}

///|
fn FunctionRegistry::implicit_export(
  self : FunctionRegistry,
  index : Int32,
  first_definition : Int32,
  explicit : Bool,
) -> Bool {
  let decl = self.functions[index]
  !explicit &&
  index >= first_definition &&
  decl.bindings.is_empty() &&
  !self.privacy.original.contains(decl.name)
}

///|
fn module_entry_points(
  forms : Array[Form],
  registry : FunctionRegistry,
  records : TypeEnv,
  explicit_exports : Bool,
) -> (Array[(String, ExportTarget)], Int32?) raise CompileError {
  let mut start = None
  let exports = []
  let labels : Set[String] = Set([])
  for form in forms {
    if form is List([Symbol("test"), Text(name), ..]) {
      let label = test_export(name)
      if labels.contains(label) {
        raise DuplicateExport(label)
      }
      labels.insert(label)
      exports.push(
        (label, FunctionIndex(registry.indices[(test_key(name), [])])),
      )
    }
    if form is List([Symbol("start"), .. args]) {
      guard args is [Symbol(target)] else { raise InvalidStart }
      guard start is None else { raise DuplicateStart }
      guard registry.templates.get(target) is Some(template) else {
        raise UnknownStartTarget(target)
      }
      guard registry.indices.get((target, [])) is Some(index) &&
        template.params.is_empty() &&
        registry.functions[index].result is UnitType else {
        raise InvalidStartSignature(
          registry.privacy.original.get(target).unwrap_or(target),
        )
      }
      start = Some(index)
    }
    if form is List([Symbol("export" | "export-values" as kind), .. args]) {
      guard args is [Text(label), item] else { raise InvalidExport }
      guard valid_wasm_name(label) else { raise InvalidExport }
      let index = match item {
        Symbol(target) => {
          guard registry.templates.get(target) is Some(template) else {
            raise UnknownExportTarget(target)
          }
          guard template.type_params.is_empty() else {
            raise GenericExportTarget(
              registry.privacy.original.get(target).unwrap_or(target),
            )
          }
          let idx = registry.indices[(target, [])]
          if kind == "export-values" {
            NativeValues(registry.values_reference(target, records))
          } else {
            FunctionIndex(idx)
          }
        }
        List([Symbol("tag"), Symbol(name)]) if kind == "export" =>
          TagIndex(registry.tags.lookup(name).index)
        List([Symbol("table"), Symbol(name)]) if kind == "export" =>
          TableIndex(registry.tables.index(name))
        List([Symbol("memory"), Symbol(name)]) if kind == "export" =>
          MemoryIndex(registry.memory_index(name))
        List([Symbol("global"), Symbol(name)]) if kind == "export" => {
          guard registry.globals.get(name) is Some(binding) else {
            raise UnknownGlobal(name)
          }
          GlobalTarget(binding.target)
        }
        _ => raise InvalidExport
      }
      let implicit = !explicit_exports &&
        registry.templates.get(label) is Some(f) &&
        f.type_params.is_empty() &&
        !registry.privacy.original.contains(label) &&
        !registry.imported.contains(label)
      if implicit || labels.contains(label) {
        raise DuplicateExport(label)
      }
      labels.insert(label)
      exports.push((label, index))
    }
  }
  (exports, start)
}

///|
fn valid_wasm_name(label : String) -> Bool {
  // compile_wat also accepts programmatically constructed forms.
  let mut needs_low = false
  for unit in label.code_units() {
    guard needs_low == unit.is_trailing_surrogate() else { return false }
    needs_low = unit.is_leading_surrogate()
  }
  !needs_low
}

///|
// WAT byte escapes preserve embedded NUL, quotes, and every UTF-8 spelling.
fn write_wasm_name(
  out : StringBuilder,
  label : String,
) -> Unit raise CompileError {
  guard valid_wasm_name(label) else { raise InvalidExport }
  let hex = "0123456789abcdef"
  for byte in @utf8.encode(label) {
    let n = byte.to_int()
    if n >= 32 && n <= 126 && n != 34 && n != 92 {
      out.write_char(n.unsafe_to_char())
    } else {
      out.write_char('\\')
      out.write_char(hex.get_char(n >> 4).unwrap())
      out.write_char(hex.get_char(n & 15).unwrap())
    }
  }
}

///|
fn Function::needs_host_entry(self : Function) -> Bool {
  self.params.any(p => p.1 is (BoolType | UnitType))
}

///|
// Direct dX calls retain their numeric target. All escaping references to the
// same function must agree on a single Wasm identity, even across export aliases.
fn FunctionRegistry::host_target(
  self : FunctionRegistry,
  index : Int32,
  live~ : CommandReachability? = None,
) -> String {
  // Global and table initializers are emitted before we know the final
  // function indices. Use symbolic references for their targets.
  let wrapped = self.functions[index].needs_host_entry() ||
    self.normalizes_import(index)
  if self.command_globals is Some(graph) && graph.owner is Some(owner) {
    graph.callbacks[owner] = Ordinary(index)
    return if wrapped { "$host\{index}" } else { "$target\{index}" }
  }
  if self.command_targets is Some(targets) && live is None {
    targets.insert(index)
  }
  if wrapped {
    self.host_entries.insert(index)
    "$host\{index}"
  } else if self.command_targets is Some(targets) && targets.contains(index) {
    "$target\{index}"
  } else {
    emitted_index(live, index).to_string()
  }
}

///|
fn FunctionRegistry::host_values_target(
  self : FunctionRegistry,
  index : Int32,
) -> String {
  if self.functions[index].needs_host_entry() {
    "$hostValues\{index}"
  } else {
    "$values\{index}"
  }
}

///|
fn Function::emit_host_entry(
  self : Function,
  out : StringBuilder,
  name : String,
  target : String,
  results : Array[ValueType],
  signature~ : String? = None,
  normalizer~ : String? = None,
) -> Unit {
  out.write_string(" (func \{name}")
  if signature is Some(sig) {
    out.write_string(" (type \{sig})")
  }
  for (_, ty) in self.params {
    out.write_string(" (param \{ty.wat()})")
  }
  for ty in results {
    out.write_string(" (result \{ty.wat()})")
  }
  for slot, param in self.params {
    match param.1 {
      BoolType => out.write_string(" local.get \{slot} i32.eqz i32.eqz")
      UnitType => out.write_string(" i32.const 0")
      _ => out.write_string(" local.get \{slot}")
    }
  }
  if normalizer is Some(helper) {
    out.write_string(" call \{target} return_call \{helper})")
  } else {
    out.write_string(" return_call \{target})")
  }
}
