///|
#derive(ToJson)
priv struct GitPin {
  repository : String
  commit : String
}

///|
#derive(FromJson)
priv struct LockedLibrary {
  repository : String
  commit : String
  name : String
  digest : String
  files : Array[String]
}

///|
#derive(FromJson)
priv struct Lockfile {
  version : Int32
  libraries : Map[String, LockedLibrary]
}

///|
fn is_hex(s : String) -> Bool {
  s.iter().all(c => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))
}

///|
fn sha256(s : String) -> String {
  @crypto.bytes_to_hex_string(@crypto.sha256(@utf8.encode(s)))
}

///|
/// The fetch host handles Git, but manifest syntax and validation stay here.
pub fn fetch_plan(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
) -> String raise Diagnostic {
  let lib = read_library(dir, read) catch {
    e => raise Diagnostic(format_error(e))
  }
  let plan : Json = {
    "name": Json::string(lib.name),
    "git": @json.to_json(lib.git),
    "paths": @json.to_json(lib.dependencies.keys().collect()),
  }
  plan.stringify()
}

///|
priv struct Snapshot {
  lock : LockedLibrary
  library : Library
  sources : Map[String, String]
}

///|
/// Check the entire inventory before interpreting the provider manifest.
/// Keep these exact strings for compilation and never open unlisted files.
fn read_snapshot(
  dir : @path.Path,
  entry : LockedLibrary,
  read : (String) -> String raise @language.CompileError,
) -> Snapshot raise @language.CompileError {
  let sources = Map([])
  let index = StringBuilder()
  let mut previous = ""
  for file in entry.files {
    guard file.lexical_compare(previous) > 0 &&
      valid_path(file) &&
      (file == "dx.lib" || file.has_suffix(".dx")) &&
      !file.contains("\n") &&
      !file.contains("\r") else {
      raise @language.SourceFileError(
        dir.to_string(),
        "invalid dx.lock file inventory",
      )
    }
    previous = file
    let path = dir.join(@path.Path(file)).to_string()
    let text = read(path)
    sources[path] = text
    index.write_string(sha256(text) + "  " + file + "\n")
  }
  guard sources.contains(dir.join(@path.Path("dx.lib")).to_string()) &&
    sha256(index.to_string()) == entry.digest else {
    raise @language.SourceFileError(
      dir.to_string(),
      "Git dependency content differs from dx.lock",
    )
  }
  let library = read_library(dir, path => sources[path])
  guard library.name == entry.name else {
    raise @language.SourceFileError(
      library.manifest,
      "library name differs from dx.lock",
    )
  }
  guard library.dependencies.is_empty() && library.git.is_empty() else {
    raise @language.SourceFileError(
      library.manifest,
      "pinned Git libraries must have no dependencies",
    )
  }
  { library, sources, lock: entry, }
}

///|
fn locked_providers(
  root : Library,
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
) -> Map[String, Snapshot] raise @language.CompileError {
  let snapshots = Map([])
  if root.git.is_empty() {
    return snapshots
  }
  let path = dir.join(@path.Path("dx.lock")).to_string()
  let raw = read(path)
  let lock : Lockfile = @json.from_json(@json.parse(raw)) catch {
    _ => raise @language.SourceFileError(path, "invalid lockfile")
  }
  guard lock.version == 1 && lock.libraries.length() == root.git.length() else {
    raise @language.SourceFileError(path, "stale lockfile, run dx fetch")
  }
  for nickname, pin in root.git {
    guard lock.libraries.get(nickname) is Some(entry) &&
      entry.repository == pin.repository &&
      entry.commit == pin.commit &&
      entry.digest.length() == 64 &&
      is_hex(entry.digest) else {
      raise @language.SourceFileError(
        path,
        "stale Git dependency '" + nickname + "', run dx fetch",
      )
    }
    let cache = dir.join(@path.Path("_build/dx-deps/" + entry.digest))
    let snapshot = read_snapshot(cache, entry, read)
    snapshots[cache.to_string()] = snapshot
    root.dependencies[nickname] = cache
  }
  snapshots
}
