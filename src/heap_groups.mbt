///|
/// A closure's code signature and its base struct always refer to each other.
#derive(Eq, Hash)
priv enum HeapNode {
  EnumNode(Int32)
  StructNode(Int32)
  ContinuationNode(Int32)
  NativeNode(Int32)
  ClosureNode(Int32)
  ArrayNode(Int32)
}

///|
fn ValueType::heap_node(self : ValueType) -> HeapNode? {
  match self {
    EnumType(i, _) => Some(EnumNode(i))
    Record(i, _) => Some(StructNode(i))
    Continuation(i, _) => Some(ContinuationNode(i))
    NativeRef(i, _) => Some(NativeNode(i))
    ClosureType(i, _) => Some(ClosureNode(i))
    ArrayType(i, _) => Some(ArrayNode(i))
    _ => None
  }
}

///|
priv struct HeapVisit {
  node : HeapNode
  edges : Array[HeapNode]
  mut next_edge : Int32
  mut low : Int32
}

///|
fn TypeEnv::heap_visit(
  self : TypeEnv,
  node : HeapNode,
  index : Int32,
  names : Map[HeapNode, String],
  symbols : Set[String]?,
) -> HeapVisit {
  let edges = []
  fn dependency(ty : ValueType) -> Unit {
    let mut value = ty
    while value is Nullable(inner) {
      value = inner
    }
    if value.heap_node() is Some(child) {
      names[child] = value.name()
      edges.push(child)
    } else if symbols is Some(ids) && value is (BytesType | TextType) {
      ids.insert(value.heap_name().unwrap())
    }
  }
  match node {
    EnumNode(i) =>
      for variant in self.enums[i].cases {
        for part in variant.payload {
          dependency(part)
        }
      }
    StructNode(i) =>
      for (_, field) in self.types[i].fields {
        dependency(field)
      }
    ArrayNode(i) => dependency(self.array_elements[i])
    ContinuationNode(i) =>
      dependency(self.native_type(self.native_signatures[i]))
    NativeNode(i) =>
      for part in self.native_signatures[i] {
        if part is ResultVector(results) {
          for result in results {
            dependency(result)
          }
        } else {
          dependency(part)
        }
      }
    ClosureNode(i) =>
      for part in self.signatures[i] {
        dependency(part)
      }
  }
  { node, edges, next_edge: 0, low: index, }
}

///|
/// Mark the recursion group without adding fields to record instances.
/// 0xff separates the two UTF-8 components. Each 32 bytes fills one
/// sibling signature with at most 128 scalar parameters.
fn emit_nominal_identity(
  out : StringBuilder,
  identity : NominalIdentity,
) -> Unit {
  let mut count = 0
  fn write_byte(byte : Int32) {
    if count == 0 {
      out.write_string(" (type (func (param")
    }
    for shift = 6; shift >= 0; shift = shift - 2 {
      out.write_string(
        match (byte >> shift) & 3 {
          0 => " i32"
          1 => " i64"
          2 => " f32"
          _ => " f64"
        },
      )
    }
    count += 1
    if count == 32 {
      out.write_string(")))")
      count = 0
    }
  }
  for byte in @utf8.encode(identity.owner) {
    write_byte(byte.to_int())
  }
  write_byte(255)
  for byte in @utf8.encode(identity.name) {
    write_byte(byte.to_int())
  }
  if !identity.argument_bytes.is_empty() {
    write_byte(255)
    for tag in identity.argument_bytes {
      write_byte(tag)
    }
  }
  if count != 0 {
    out.write_string(")))")
  }
}

///|
fn needs_callback_marker(ty : ValueType) -> Bool {
  ty is (BoolType | UnitType)
}

///|
/// Reuse a callback's explicit type when an inline signature would lose
/// the identity of its recursive group.
fn Function::callback_type(self : Function, records : TypeEnv) -> Int32? {
  if !self.bindings.is_empty() {
    return None
  }
  let marked = needs_callback_marker(self.result) ||
    self.params.any(p => needs_callback_marker(p.1))
  if !marked &&
    (
      records.native_signatures.is_empty() ||
      (self.result.is_scalar() && self.params.all(p => p.1.is_scalar()))
    ) {
    return None
  }
  let parts = self.params.map(p => p.1)
  parts.push(self.result)
  if marked {
    Some(records.native_index(parts))
  } else {
    records.native_indices.get(parts)
  }
}

///|
/// Encode each source position, including the result. Chunk long signatures
/// so the extra types stay within Wasm parameter limits.
fn callback_markers(parts : Array[ValueType]) -> Array[Array[ValueType]] {
  let chunks = []
  for i, part in parts {
    if i % 128 == 0 {
      chunks.push([])
    }
    let marker = match part {
      BoolType => I64
      UnitType => F32
      _ => I32
    }
    chunks[i / 128].push(marker)
  }
  chunks
}

///|
fn emit_callback_marker(out : StringBuilder, parts : Array[ValueType]) -> Unit {
  for chunk in callback_markers(parts) {
    out.write_string(" (type (func (param")
    for marker in chunk {
      out.write_char(' ')
      out.write_string(marker.wat())
    }
    out.write_string(")))")
  }
}

///|
fn TypeEnv::emit_heap_group(
  self : TypeEnv,
  out : StringBuilder,
  group : Array[HeapNode],
  recursive : Bool,
) -> Unit {
  fn identity(node : HeapNode) -> NominalIdentity? {
    match node {
      StructNode(i) => self.types[i].identity
      EnumNode(i) => self.enums[i].identity
      _ => None
    }
  }
  fn callback_marker(node : HeapNode) -> Array[ValueType]? {
    let parts = match node {
      NativeNode(i) => {
        let signature = self.native_signatures[i]
        if signature.last() is Some(ResultVector(results)) {
          [..signature[:signature.length() - 1], ..results]
        } else {
          signature
        }
      }
      ClosureNode(i) => self.signatures[i]
      _ => return None
    }
    if parts.any(needs_callback_marker) {
      Some(parts)
    } else {
      None
    }
  }
  let marked = group.any(node => {
    identity(node) is Some(_) || callback_marker(node) is Some(_)
  })
  if recursive || marked {
    out.write_string(" (rec")
  }
  for entry in group {
    match entry {
      EnumNode(i) => emit_enum(out, i, self.enums[i])
      StructNode(i) => emit_record(out, i, self.types[i])
      ArrayNode(i) => {
        let element = self.array_elements[i]
        // These two scalar arrays share i32 storage with integer arrays.
        // A scalar node has no outgoing heap edge and always forms its own group.
        let marker = match element {
          BoolType => " (type (func))"
          UnitType => " (type (func (param i32)))"
          _ => ""
        }
        if marker != "" {
          out.write_string(" (rec")
        }
        out.write_string(" (type $a\{i} (array (mut \{element.wat()})))")
        if marker != "" {
          out.write_string(marker)
          out.write_char(')')
        }
      }
      ClosureNode(i) => emit_closure_signature(out, i, self.signatures[i])
      ContinuationNode(i) =>
        out.write_string(" (type $cont\{i} (cont $native\{i}))")
      NativeNode(i) => {
        let parts = self.native_signatures[i]
        out.write_string(" (type $native\{i} (func")
        for j in 0..<(parts.length() - 1) {
          out.write_string(" (param " + parts[j].wat() + ")")
        }
        let result = parts[parts.length() - 1]
        if result is ResultVector(types) {
          if !types.is_empty() {
            write_result_types(out, types)
          }
        } else {
          out.write_string(" (result " + result.wat() + ")")
        }
        out.write_string("))")
      }
    }
  }
  if marked {
    for node in group {
      // In a mixed group, delimit one identity per source node. An empty
      // marker also distinguishes adjacent full 32-byte chunks from a new name.
      if group.length() > 1 {
        out.write_string(" (type (func))")
      }
      if identity(node) is Some(marker) {
        emit_nominal_identity(out, marker)
      } else if callback_marker(node) is Some(parts) {
        emit_callback_marker(out, parts)
      }
    }
  }
  if recursive || marked {
    out.write_char(')')
  }
}

///|
/// Test only traversal roots. Once a type is reachable, visit all of its
/// dependencies even if their names never occur in the command itself.
fn TypeEnv::uses_heap_node(
  self : TypeEnv,
  node : HeapNode,
  ids : Set[String],
) -> Bool {
  match node {
    StructNode(i) => ids.contains("$r\{i}")
    ArrayNode(i) => ids.contains("$a\{i}")
    NativeNode(i) => ids.contains("$native\{i}")
    ContinuationNode(i) => ids.contains("$cont\{i}")
    ClosureNode(i) => ids.contains("$cl\{i}") || ids.contains("$sig\{i}")
    EnumNode(i) => {
      if ids.contains("$e\{i}") {
        return true
      }
      for tag, _ in self.enums[i].cases {
        if ids.contains("$e\{i}c\{tag}") {
          return true
        }
      }
      false
    }
  }
}

///|
fn TypeEnv::emit_heap_groups(
  self : TypeEnv,
  out : StringBuilder,
  symbols : Set[String]?,
) -> Unit {
  // Iterative Tarjan traversal emits dependencies first and keeps long chains
  // off the compiler's Wasm call stack.
  let indices : Map[HeapNode, Int32] = Map([])
  let names : Map[HeapNode, String] = Map([])
  let active : Set[HeapNode] = Set([])
  let stack : Array[HeapNode] = []
  let visits : Array[HeapVisit] = []
  fn enter(node : HeapNode) -> Unit {
    let index = indices.length()
    indices[node] = index
    active.insert(node)
    stack.push(node)
    visits.push(self.heap_visit(node, index, names, symbols))
  }
  fn visit_root(node : HeapNode) -> Unit {
    if indices.contains(node) {
      return
    }
    enter(node)
    while visits.last() is Some(frame) {
      if frame.next_edge < frame.edges.length() {
        let child = frame.edges[frame.next_edge]
        frame.next_edge += 1
        match indices.get(child) {
          None => enter(child)
          Some(i) if active.contains(child) => frame.low = frame.low.min(i)
          _ => ()
        }
        continue
      }
      ignore(visits.pop())
      if visits.last() is Some(parent) {
        parent.low = parent.low.min(frame.low)
      }
      if frame.low == indices[frame.node] {
        let group = []
        while stack.pop() is Some(entry) {
          active.remove(entry)
          group.push(entry)
          if entry == frame.node {
            break
          }
        }
        // Each node in a cycle has an incoming edge carrying its stable dX name.
        let recursive = if group.length() > 1 {
          group.sort_by((a, b) => names[a].compare(names[b]))
          true
        } else {
          frame.node is (ClosureNode(_) | EnumNode(_)) ||
          frame.edges.contains(frame.node)
        }
        self.emit_heap_group(out, group, recursive)
      }
    }
  }
  // Wasmtime 48 looks up a switch's captured stack by canonical type index.
  // Emit each distinct outgoing signature before unrelated layouts or a second
  // dX signature with the same Wasm representation. Boolean and unit positions
  // now contribute to the canonical function type as well.
  if !self.switch_outgoing.is_empty() {
    let emitted : Set[String] = Set([])
    for i, signature in self.native_signatures {
      if self.switch_outgoing.contains(i) {
        let layout = signature
          .map(ty => {
            if ty is ResultVector(_) || needs_callback_marker(ty) {
              ty.name()
            } else {
              ty.wat()
            }
          })
          .join(" ")
        if !emitted.contains(layout) {
          emitted.insert(layout)
          visit_root(ContinuationNode(i))
        }
      }
    }
  }
  fn root(node : HeapNode) -> Unit {
    if symbols is Some(ids) && !self.uses_heap_node(node, ids) {
      return
    }
    visit_root(node)
  }
  for i, _ in self.types {
    root(StructNode(i))
  }
  for i, _ in self.enums {
    root(EnumNode(i))
  }
  for i, _ in self.native_signatures {
    root(NativeNode(i))
    if self.continuations.contains(i) {
      root(ContinuationNode(i))
    }
  }
  for i, _ in self.array_elements {
    root(ArrayNode(i))
  }
  for i, _ in self.signatures {
    root(ClosureNode(i))
  }
}

///|
// Native entry markers describe the Wasm parameter and result vectors. They
// reference existing heap types without introducing any new heap cycles.
fn FunctionRegistry::values_signature(
  self : FunctionRegistry,
  params : Array[ValueType],
  results : Array[ValueType],
) -> String? {
  if !params.any(needs_callback_marker) && !results.contains(BoolType) {
    return None
  }
  let key = (params, results)
  if self.values_signatures.get(key) is Some(name) {
    return Some(name)
  }
  let name = "$valuesSig\{self.values_signatures.length()}"
  self.values_signatures[key] = name
  Some(name)
}

///|
fn FunctionRegistry::emit_values_signatures(
  self : FunctionRegistry,
  out : StringBuilder,
  symbols : Set[String]?,
) -> Unit {
  for key, name in self.values_signatures {
    if symbols is Some(ids) && !ids.contains(name) {
      continue
    }
    let (params, results) = key
    out.write_string(" (rec (type \{name} (func")
    for ty in params {
      out.write_string(" (param \{ty.wat()})")
    }
    for ty in results {
      out.write_string(" (result \{ty.wat()})")
    }
    out.write_string("))")
    emit_callback_marker(out, params + results)
    out.write_char(')')
  }
}
