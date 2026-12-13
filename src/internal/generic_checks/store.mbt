///|
/// Use to share source state between the checker and command cache.
/// Keep the latest source snapshot available to the compiler and its launcher.
pub struct Store {
  priv mut sources : Array[(String, String)]?
}

///|
/// Use to initialize an independent command cache.
/// Create a store with no recorded sources.
pub fn Store::new() -> Store {
  { sources: None, }
}

///|
/// Use to inspect the inputs retained by the compiler.
/// Return the stored source pairs or `None` before the first snapshot.
pub fn sources(cache : Store) -> Array[(String, String)]? {
  cache.sources
}

///|
/// Use to update the inputs retained for later checks.
/// Replace the entire source snapshot in the store.
pub fn remember(cache : Store, sources : Array[(String, String)]) -> Unit {
  cache.sources = Some(sources)
}
