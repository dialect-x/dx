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
  dependencies : Map[String, String]
  digest : String
  files : Array[String]
}

///|
#derive(FromJson)
priv struct Lockfile {
  version : Int32
  roots : Map[String, String]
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
/// Resolve a Git location relative to the declaring repository, independent of the snapshot directory.
/// HTTPS parents keep their authority and scheme.
fn git_repository(
  origin : String,
  raw : String,
  manifest : String,
) -> String raise @language.CompileError {
  guard raw != "" &&
    !raw.contains("\\") &&
    !raw.contains("\n") &&
    !raw.contains("\r") &&
    !raw.contains("\u0000") &&
    !raw.has_prefix("/") else {
    raise @language.SourceFileError(
      manifest, "expected a relative repository path or public HTTPS URL",
    )
  }
  if raw.has_prefix("https://") {
    guard raw[8:].to_owned().split_once("/") is Some((host, path)) &&
      host != "" &&
      !host.contains("@") &&
      !raw.contains("?") &&
      !raw.contains("#") &&
      valid_path(path.trim_end(chars="/").to_owned()) else {
      raise @language.SourceFileError(
        manifest, "invalid public HTTPS repository",
      )
    }
    return raw.trim_end(chars="/").to_owned()
  }
  guard !raw.contains(":") else {
    raise @language.SourceFileError(
      manifest, "expected a relative repository path or public HTTPS URL",
    )
  }
  if origin.has_prefix("https://") &&
    origin[8:].to_owned().split_once("/") is Some((host, path)) {
    let resolved = library_directory(
      @path.Path(path.to_owned()).join(@path.Path(raw)),
    ).to_string()
    guard valid_path(resolved) && !raw.contains("?") && !raw.contains("#") else {
      raise @language.SourceFileError(
        manifest, "invalid relative HTTPS repository",
      )
    }
    return "https://" + host.to_owned() + "/" + resolved
  }
  library_directory(@path.Path(origin).join(@path.Path(raw))).to_string()
}

///|
fn Library::permitted(self : Library) -> Set[String] {
  let result = self.allowed.copy()
  for pin in self.git.values() {
    result.insert(pin.repository)
  }
  result
}

///|
/// Use to prepare a host fetch without running Git in the compiler.
/// Validate the manifest and return its name, Git pins, allowed repositories and local dependency names as JSON.
pub fn fetch_plan(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
  origin~ : String = ".",
) -> String raise Diagnostic {
  let lib = read_library(dir, read, origin~) catch {
    e => raise Diagnostic(format_error(e))
  }
  let plan : Json = {
    "name": Json::string(lib.name),
    "git": @json.to_json(lib.git),
    "allowed": @json.to_json(lib.allowed.iter().collect()),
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
  let library = read_library(
    dir,
    path => sources[path],
    origin=entry.repository,
  )
  guard library.dependencies.is_empty() && library.allowed.is_empty() else {
    raise @language.SourceFileError(
      library.manifest,
      "pinned libraries cannot declare editable paths or grant repository access",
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
  guard lock.version == 2 else {
    raise @language.SourceFileError(path, "unsupported dx.lock version")
  }
  // Walk from the manifest, checking every edge before consulting a new snapshot.
  // The ordinary library traversal checks cycles and visibility.
  let permitted = root.permitted()
  let pending = [(root, lock.roots)]
  let visited = Set([])
  let repositories = Set([])
  while pending.pop() is Some((owner, edges)) {
    guard edges.length() == owner.git.length() else {
      raise @language.SourceFileError(
        path,
        "stale Git dependencies for " + owner.name,
      )
    }
    for nickname, pin in owner.git {
      guard permitted.contains(pin.repository) else {
        raise @language.SourceFileError(
          owner.manifest,
          "Git repository not allowed by root: " + pin.repository,
        )
      }
      guard edges.get(nickname) is Some(name) &&
        lock.libraries.get(name) is Some(entry) &&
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
      owner.dependencies[nickname] = cache
      if visited.contains(name) {
        continue
      }
      guard !repositories.contains(entry.repository) else {
        raise @language.SourceFileError(
          path,
          "multiple pins for Git repository " + entry.repository,
        )
      }
      repositories.insert(entry.repository)
      visited.insert(name)
      let snapshot = read_snapshot(cache, entry, read)
      guard snapshot.library.name == name else {
        raise @language.SourceFileError(
          snapshot.library.manifest,
          "library name differs from dx.lock",
        )
      }
      snapshots[cache.to_string()] = snapshot
      pending.push((snapshot.library, entry.dependencies))
    }
  }
  guard visited.length() == lock.libraries.length() else {
    raise @language.SourceFileError(path, "unreachable library in dx.lock")
  }
  snapshots
}
