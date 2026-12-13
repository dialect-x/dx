///|
/// Use to cache parsed forms and type checks across edits.
/// Keep one instance across sequential compilations of the same entry.
pub struct CompileSession {
  priv mut parsed : Map[String, (SourceDocument, Array[Form])]
  priv mut checked : CheckedBodies?
  priv mut inferred : InferredResults?
  priv store : @generic_store.Store
}

///|
/// Use to start an independent series of checks.
/// Create an empty session with its own backing store.
pub fn CompileSession::new() -> CompileSession {
  CompileSession::with_store(@generic_store.Store::new())
}

///|
/// Use to attach the command driver's cache to a session.
/// Start with fresh parse and type-check state backed by the supplied store.
pub fn CompileSession::with_store(
  store : @generic_store.Store,
) -> CompileSession {
  { store, parsed: Map([]), checked: None, inferred: None, }
}

///|
priv struct ParsePass {
  previous : Map[String, (SourceDocument, Array[Form])]
  current : Map[String, (SourceDocument, Array[Form])]
}

///|
/// Keep only modules reached by this call, including when compilation fails.
fn CompileSession::begin_parse(self : CompileSession) -> ParsePass {
  let previous = self.parsed
  self.parsed = Map([])
  { previous, current: self.parsed, }
}

///|
/// Embedded sources are fixed by the compiler artifact that owns the cache.
/// Keep their names in import order without serializing their source text.
fn SourceDocument::generic_check_source(self : SourceDocument) -> String {
  if self.builtin {
    ""
  } else {
    self.source
  }
}

///|
fn generic_checks_cover(
  self : CompileSession,
  docs : Array[SourceDocument],
) -> Bool {
  @generic_store.sources(self.store) is Some(previous) &&
  signature_inputs_match(previous, docs)
}

///|
/// Inferred bodies are part of the signature.
/// Only explicitly typed monomorphic bodies may change without affecting these checks.
fn signature_inputs_match(
  previous : Array[(String, String)],
  docs : Array[SourceDocument],
  changes? : Set[String],
) -> Bool {
  guard previous.length() == docs.length() else { return false }
  for i, doc in docs {
    let (name, source) = previous[i]
    let current = doc.generic_check_source()
    if name != doc.cache_name ||
      (
        source != current &&
        !same_generic_input(source, current, changes?, owner=doc.name)
      ) {
      return false
    }
  }
  true
}

///|
/// Compare the exact source between bodies.
/// Separate slices preserve every declaration boundary even if both edits change their lengths.
fn same_generic_input(
  before : String,
  after : String,
  changes? : Set[String],
  owner~ : String = "",
) -> Bool {
  let old = []
  let new = []
  ignore(read_forms(before, None, monomorphic_bodies=Some((owner, old)))) catch {
    _ => return false
  }
  ignore(read_forms(after, None, monomorphic_bodies=Some((owner, new)))) catch {
    _ => return false
  }
  guard old.length() == new.length() else { return false }
  let mut old_end = 0
  let mut new_end = 0
  for i, span in old {
    if before[old_end:span.0] != after[new_end:new[i].0] {
      return false
    }
    if changes is Some(names) &&
      before[span.0:span.1] != after[new[i].0:new[i].1] {
      names.insert(span.2)
    }
    old_end = span.1
    new_end = new[i].1
  }
  before[old_end:] == after[new_end:]
}

///|
/// Only a successful concrete check can certify bodies.
/// The generic store can advance even when a later monomorphic body fails.
priv struct CheckedBodies {
  sources : Array[(String, String)]
  additions : Map[String, Array[(String, Array[Form])]]
}

///|
fn CheckedBodies::edits(
  self : CheckedBodies,
  docs : Array[SourceDocument],
) -> Map[String, Array[(String, Array[Form])]]? {
  let changes : Set[String] = Set([])
  guard signature_inputs_match(self.sources, docs, changes~) else {
    return None
  }
  let expected = Map([])
  for name in changes {
    guard self.additions.get(name) is Some(queue) else { return None }
    expected[name] = queue
  }
  Some(expected)
}

///|
/// A check that skips earlier bodies may enqueue an already checked target again.
/// Only trust an exact match with the original additions for this parent.
/// Extra, missing or reordered targets require a fresh body pass.
/// Compare structural type arguments because heap indices are session-local.
fn FunctionRegistry::specializations_since(
  self : FunctionRegistry,
  before : Int32,
  records : TypeEnv,
) -> Array[(String, Array[Form])] {
  let added = []
  for i in before..<self.functions.length() {
    let decl = self.functions[i]
    let args = self.templates[decl.name].type_params.map(param => {
      records.result_annotation(decl.bindings[param])
    })
    added.push((decl.name, args))
  }
  added
}
