///|
// Compare Unicode scalars.
// At the first difference there is only one possible alignment for an insertion, deletion or adjacent swap.
fn one_name_edit(left : Array[Char], right : Array[Char]) -> Bool {
  if left.length() > right.length() {
    return one_name_edit(right, left)
  }
  let gap = right.length() - left.length()
  guard gap <= 1 else { return false }
  let mut i = 0
  while i < left.length() && left[i] == right[i] {
    i += 1
  }
  if i == left.length() {
    return gap == 1
  }
  if gap == 0 {
    if i + 1 < left.length() &&
      left[i] == right[i + 1] &&
      left[i + 1] == right[i] {
      i += 2
    } else {
      i += 1
    }
  }
  while i < left.length() {
    guard left[i] == right[i + gap] else { return false }
    i += 1
  }
  true
}

///|
priv enum NameUse {
  ValueUse
  CallUse
  GenericCallUse
}

///|
fn NameUse::accepts(self : NameUse, binding : LocalBinding) -> Bool {
  match self {
    ValueUse => true
    CallUse =>
      binding
      is (RuntimeLocal(_, ClosureType(_, _) | NativeRef(_, _), _)
      | GenericAlias(_, _))
    GenericCallUse => binding is GenericAlias(_, _)
  }
}

///|
// Read binding metadata directly.
// Looking up values here could allocate captures, and filtering by callability before shadowing leaks outer names.
fn Scope::local_suggestion(
  self : Scope,
  name : String,
  usage : NameUse,
) -> String? {
  let visible = if self.capture is None {
    self.locals
  } else {
    self.locals.copy()
  }
  for scope = self {
    guard scope.capture is Some(ctx) else { break }
    for candidate, binding in ctx.parent.locals {
      if !visible.contains(candidate) {
        visible[candidate] = binding
      }
    }
    continue ctx.parent
  }
  unique_suggestion(
    name,
    visible.keys().filter(key => usage.accepts(visible[key])),
  )
}

///|
fn unique_suggestion(name : String, candidates : Iter[String]) -> String? {
  guard !name.contains("/") else { return None }
  let written = name.iter().to_array()
  guard written.length() >= 3 else { return None }
  let mut found = None
  for candidate in candidates {
    if candidate == "_" ||
      candidate.contains("/") ||
      candidate.length() > name.length() + 2 ||
      name.length() > candidate.length() + 2 {
      continue
    }
    if one_name_edit(written, candidate.iter().to_array()) {
      if found is Some(_) {
        return None
      }
      found = Some(candidate)
    }
  }
  found
}

///|
// Only collect exclusions on a failed lookup.
// Named constructors and copies have normalized pairs.
// A shorthand pattern still occupies a single token.
fn field_suggestion(
  label : String,
  indices : Map[String, Int32],
  writable : Set[String]?,
  entries : ArrayView[Form]?,
) -> String? {
  if writable is Some(fields) {
    return unique_suggestion(label, fields.iter())
  }
  guard entries is Some(items) else {
    return unique_suggestion(label, indices.keys())
  }
  let used : Set[String] = Set([])
  for i = 0; i < items.length(); {
    match items[i] {
      Keyword(key) => {
        used.insert(key)
        continue i + 1
      }
      Symbol(key) => {
        used.insert(key)
        continue i + 2
      }
      _ => return None
    }
  }
  unique_suggestion(label, indices.keys().filter(key => !used.contains(key)))
}
