///|
/// Shares the latest source snapshot between the checker and command cache.
pub struct Store {
  priv mut sources : Array[(String, String)]?
}

///|
/// Creates a store with no recorded sources.
pub fn Store::new() -> Store {
  { sources: None, }
}

///|
/// Retrieves the stored source pairs.
/// @returns `None` before the first snapshot.
pub fn sources(cache : Store) -> Array[(String, String)]? {
  cache.sources
}

///|
/// Replaces the entire source snapshot for later checks.
pub fn remember(cache : Store, sources : Array[(String, String)]) -> Unit {
  cache.sources = Some(sources)
}
