///|
priv struct Library {
  name : String
  manifest : String
  source : @path.Path
  exposed : Set[String]
  dependencies : Map[String, @path.Path]
}

///|
fn valid_path(name : String) -> Bool {
  name != "" &&
  !name.contains("\\") &&
  !name.contains(":") &&
  !name.contains("\u0000") &&
  !name.split("/").any(part => part == "" || part == "." || part == "..")
}

///|
fn library_name(name : String) -> Bool {
  valid_path(name) && name != "std" && !name.contains("/")
}

///|
fn read_library(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
) -> Library raise @language.CompileError {
  let manifest = dir.join(@path.Path("dx.lib")).to_string()
  let text = read(manifest)
  let forms = @language.read(text) catch {
    e =>
      raise @language.SourceFileError(
        manifest,
        format_read_error("manifest", text, e),
      )
  }
  guard forms is [List([Symbol("library"), Text(name), .. fields])] &&
    library_name(name) else {
    raise @language.SourceFileError(manifest, "expected (library \"name\" ...)")
  }
  let exposed = Set([])
  let dependencies = Map([])
  let mut source = None
  for field in fields {
    match field {
      List([Symbol("source"), Text(path)]) if source is None &&
        (path == "." || valid_path(path)) =>
        source = Some(dir.join(@path.Path(path)).normalize())
      List([Symbol("expose"), first, .. rest]) =>
        for item in [first, ..rest] {
          guard item is Symbol(path) &&
            valid_path(path) &&
            path != "std" &&
            !path.has_prefix("std/") &&
            !exposed.contains(path) else {
            raise @language.SourceFileError(
              manifest, "expected unique namespace paths in expose",
            )
          }
          exposed.insert(path)
        }
      List(
        [Symbol("depend"), Symbol(nickname), List([Symbol("path"), Text(path)])],
      ) if library_name(nickname) &&
        !dependencies.contains(nickname) &&
        path != "" &&
        !path.contains("\u0000") &&
        !path.contains(":") &&
        !path.contains("\\") &&
        !@path.Path(path).is_absolute() =>
        dependencies[nickname] = dir.join(@path.Path(path)).normalize()
      _ =>
        raise @language.SourceFileError(
          manifest, "invalid or repeated library field (expected source, expose or depend)",
        )
    }
  }
  { name, manifest, source: source.unwrap_or(dir), exposed, dependencies, }
}

///|
/// Rebuild the graph for each compilation. Source and manifest reads go through
/// the same host callback, so both participate in cache validation.
priv struct Libraries {
  root : Library
  providers : Map[String, Library]
}

///|
fn libraries(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
) -> Libraries raise @language.CompileError {
  let root = read_library(dir, read)
  let providers = Map([])
  let identities = Set([root.name])
  for nickname, path in root.dependencies {
    let provider = read_library(path, read)
    guard !identities.contains(provider.name) else {
      raise @language.SourceFileError(
        provider.manifest,
        "duplicate or cyclic library '" + provider.name + "'",
      )
    }
    identities.insert(provider.name)
    guard provider.dependencies.is_empty() else {
      raise @language.SourceFileError(
        provider.manifest,
        "transitive library dependencies are not supported yet",
      )
    }
    providers[nickname] = provider
  }
  { root, providers, }
}

///|
fn Libraries::resolve(
  self : Libraries,
  owner : String,
  path : String,
  inline : Bool,
) -> String raise @language.CompileError {
  guard valid_path(path) else { raise @language.InvalidImport }
  let prefix = owner.split("/").next().unwrap_or("").to_owned()
  if self.providers.contains(prefix) {
    return prefix + "/" + path
  }
  let nickname = path.split("/").next().unwrap_or("").to_owned()
  if self.providers.get(nickname) is Some(provider) {
    guard !inline &&
      path != nickname &&
      provider.exposed.contains(path[nickname.length() + 1:].to_owned()) else {
      raise @language.SourceFileError(
        self.root.manifest,
        "namespace '" +
        path +
        "' is not exposed by library '" +
        provider.name +
        "'",
      )
    }
  }
  path
}

///|
fn Libraries::file(self : Libraries, path : String) -> String {
  let nickname = path.split("/").next().unwrap_or("").to_owned()
  if self.providers.get(nickname) is Some(provider) {
    provider.source
    .join(@path.Path(path[nickname.length() + 1:].to_owned() + ".dx"))
    .to_string()
  } else {
    self.root.source.join(@path.Path(path + ".dx")).to_string()
  }
}
