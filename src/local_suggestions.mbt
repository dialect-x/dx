///|
// Compare Unicode scalars. At the first difference there is only one
// possible alignment for an insertion, deletion or adjacent swap.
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
      is (RuntimeLocal(_, ClosureType(_, _) | NativeRef(_, _))
      | GenericAlias(_))
    GenericCallUse => binding is GenericAlias(_)
  }
}

///|
// Read binding metadata directly. Looking up values here could allocate
// captures, and filtering by callability before shadowing leaks outer names.
fn Scope::local_suggestion(
  self : Scope,
  name : String,
  usage : NameUse,
) -> String? {
  guard !name.contains("/") else { return None }
  let written = name.iter().to_array()
  guard written.length() >= 3 else { return None }
  let seen : Set[String] = Set([])
  let mut found = None
  for scope = self {
    for candidate, binding in scope.locals {
      if candidate == "_" || seen.contains(candidate) {
        continue
      }
      seen.insert(candidate)
      if !usage.accepts(binding) {
        continue
      }
      if candidate.contains("/") ||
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
    match scope.capture {
      Some(ctx) => continue ctx.parent
      None => break found
    }
  }
}
