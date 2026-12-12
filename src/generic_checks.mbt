///|
/// Keep one instance across sequential compilations of the same entry.
pub struct CompileSession {
  priv mut parsed : Map[String, (SourceDocument, Array[Form])]
  priv mut checked : CheckedBodies?
  priv mut inferred : InferredResults?
  priv store : @generic_store.Store
}

///|
pub fn CompileSession::new() -> CompileSession {
  CompileSession::with_store(@generic_store.Store::new())
}

///|
/// Used by the command driver to attach compiler-owned cache storage.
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
/// Inferred bodies are part of the signature. Only explicitly typed
/// monomorphic bodies may change without affecting these checks.
fn signature_inputs_match(
  previous : Array[(String, String)],
  docs : Array[SourceDocument],
) -> Bool {
  guard previous.length() == docs.length() else { return false }
  for i, doc in docs {
    let (name, source) = previous[i]
    let current = doc.generic_check_source()
    if name != doc.cache_name ||
      (source != current && !same_generic_input(source, current)) {
      return false
    }
  }
  true
}

///|
/// Compare the exact source between bodies. Separate slices preserve every
/// declaration boundary even if both edits change their lengths.
fn same_generic_input(
  before : String,
  after : String,
  changes? : Set[String],
) -> Bool {
  let old = []
  let new = []
  ignore(read_forms(before, None, monomorphic_bodies=Some(old))) catch {
    _ => return false
  }
  ignore(read_forms(after, None, monomorphic_bodies=Some(new))) catch {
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
/// Only a successful concrete check can certify bodies. The generic store
/// can advance even when a later monomorphic body fails.
priv struct CheckedBodies {
  sources : Array[(String, String)]
  independent : Set[String]
}

///|
fn CheckedBodies::edits(
  self : CheckedBodies,
  docs : Array[SourceDocument],
) -> Set[String]? {
  guard self.sources.length() == docs.length() &&
    self.sources[0].0 == docs[0].cache_name else {
    return None
  }
  for i in 1..<docs.length() {
    if self.sources[i] != (docs[i].cache_name, docs[i].generic_check_source()) {
      return None
    }
  }
  let changes : Set[String] = Set([])
  guard same_generic_input(self.sources[0].1, docs[0].source, changes~) else {
    return None
  }
  for name in changes {
    if !self.independent.contains(name) {
      return None
    }
  }
  Some(changes)
}
