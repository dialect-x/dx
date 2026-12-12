///|
/// Backing storage shared by the checker and the command cache.
pub struct Store {
  priv mut sources : Array[(String, String)]?
}

///|
pub fn Store::new() -> Store {
  { sources: None, }
}

///|
/// Access is limited to the compiler and its cache-owning launcher.
pub fn sources(cache : Store) -> Array[(String, String)]? {
  cache.sources
}

///|
pub fn remember(cache : Store, sources : Array[(String, String)]) -> Unit {
  cache.sources = Some(sources)
}
