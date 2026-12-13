///|
priv struct Library {
  name : String
  manifest : String
  source : @path.Path
  exposed : Set[String]
  dependencies : Map[String, @path.Path]
  git : Map[String, GitPin]
  allowed : Set[String]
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
fn valid_source_directory(path : String) -> Bool {
  let path = path.trim_end(chars="/").to_owned()
  path == "." || valid_path(path)
}

///|
fn library_name(name : String) -> Bool {
  valid_path(name) && name != "std" && !name.contains("/")
}

///|
// Path normalization preserves a trailing slash.
// A directory names the same library with or without one, including the entry directory itself.
fn library_directory(dir : @path.Path) -> @path.Path {
  dir.join(@path.Path("."))
}

///|
fn read_library(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
  origin~ : String = ".",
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
  let git = Map([])
  let allowed = Set([])
  let mut source = None
  for field in fields {
    match field {
      List([Symbol("allow-git"), Text(repository)]) => {
        let repo = git_repository(".", repository, manifest)
        guard !allowed.contains(repo) else {
          raise @language.SourceFileError(
            manifest, "duplicate allow-git repository",
          )
        }
        allowed.insert(repo)
      }
      List([Symbol("source"), Text(path)]) if source is None &&
        valid_source_directory(path) =>
        source = Some(library_directory(dir.join(@path.Path(path))))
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
        [
          Symbol("depend"),
          Symbol(nickname),
          List([Symbol("git"), Text(repository), Text(commit)]),
        ],
      ) if library_name(nickname) &&
        !git.contains(nickname) &&
        !dependencies.contains(nickname) => {
        guard repository != "" &&
          !repository.contains("\u0000") &&
          (commit.length() == 40 || commit.length() == 64) &&
          is_hex(commit) else {
          raise @language.SourceFileError(
            manifest, "expected a Git repository and full lowercase commit ID",
          )
        }
        git[nickname] = {
          repository: git_repository(origin, repository, manifest),
          commit,
        }
      }
      List(
        [Symbol("depend"), Symbol(nickname), List([Symbol("path"), Text(path)])],
      ) if library_name(nickname) &&
        !git.contains(nickname) &&
        !dependencies.contains(nickname) &&
        path != "" &&
        !path.contains("\u0000") &&
        !path.contains(":") &&
        !path.contains("\\") &&
        !@path.Path(path).is_absolute() =>
        dependencies[nickname] = library_directory(dir.join(@path.Path(path)))
      _ =>
        raise @language.SourceFileError(
          manifest, "invalid or repeated library field (expected source, expose, depend or allow-git)",
        )
    }
  }
  for path in exposed {
    if dependencies.contains(first_segment(path)) ||
      git.contains(first_segment(path)) {
      raise @language.SourceFileError(
        manifest,
        "exposed namespace '" + path + "' overlaps a dependency prefix",
      )
    }
  }
  {
    name,
    manifest,
    source: source.unwrap_or(dir),
    exposed,
    dependencies,
    git,
    allowed,
  }
}

///|
/// Rebuild the graph for each compilation.
/// Source and manifest reads go through the same host callback, so both participate in cache validation.
priv struct Libraries {
  root : Library
  by_name : Map[String, Library]
  by_dir : Map[String, Library]
  pinned : Map[String, Snapshot]
}

///|
fn first_segment(path : String) -> String {
  path.split("/").next().unwrap_or("").to_owned()
}

///|
/// Only construct a full chain for a diagnostic, even on a long linear graph.
fn library_chain(parents : Map[String, String], leaf : String) -> String {
  let names = [leaf]
  let mut current = leaf
  while parents.get(current) is Some(parent) {
    names.push(parent)
    current = parent
  }
  names.rev().join(" -> ")
}

///|
fn libraries(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
  has_file? : (String) -> Bool,
) -> Libraries raise @language.CompileError {
  let dir = library_directory(dir)
  let root = read_library(dir, read)
  if has_file is Some(exists) {
    let path = dir.join(@path.Path("dx.lock")).to_string()
    let locked = exists(path)
    if !locked && !root.git.is_empty() {
      raise @language.SourceFileError(path, "missing dx.lock, run dx fetch")
    }
    if locked && root.git.is_empty() {
      raise @language.SourceFileError(
        path, "remove stale dx.lock after removing the last Git dependency",
      )
    }
  }
  let snapshots = locked_providers(root, dir, read)
  let pinned = Map([])
  let by_name = Map([(root.name, root)])
  let by_dir = Map([(dir.to_string(), root)])
  let parents = Map([])
  let active = Set([root.name])
  // Each frame resumes after its child.
  // A second edge to a completed directory shares its declarations.
  // An edge to an active ancestor cycles.
  let stack = [(root, root.dependencies.values(), Set([]))]
  while stack.last() is Some((owner, edges, seen)) {
    guard edges.next() is Some(path) else {
      active.remove(owner.name)
      ignore(stack.pop())
      continue
    }
    let key = path.to_string()
    if seen.contains(key) {
      raise @language.SourceFileError(
        owner.manifest,
        "duplicate dependency directory '" + key + "'",
      )
    }
    seen.insert(key)
    if by_dir.get(key) is Some(prior) {
      if active.contains(prior.name) {
        raise @language.SourceFileError(
          owner.manifest,
          "library dependency cycle: " +
          library_chain(parents, owner.name) +
          " -> " +
          prior.name,
        )
      }
      continue
    }
    let child = if snapshots.get(key) is Some(snapshot) {
      pinned[snapshot.library.name] = snapshot
      snapshot.library
    } else {
      let provider = read_library(path, read)
      guard provider.git.is_empty() && provider.allowed.is_empty() else {
        raise @language.SourceFileError(
          provider.manifest,
          "only the root library can declare Git dependencies",
        )
      }
      provider
    }
    if by_name.get(child.name) is Some(prior) {
      raise @language.SourceFileError(
        child.manifest,
        "conflicting library '" +
        child.name +
        "': " +
        library_chain(parents, prior.name) +
        " (" +
        prior.manifest +
        ") and " +
        library_chain(parents, owner.name) +
        " -> " +
        child.name +
        " (" +
        child.manifest +
        ")",
      )
    }
    parents[child.name] = owner.name
    by_name[child.name] = child
    by_dir[key] = child
    active.insert(child.name)
    stack.push((child, child.dependencies.values(), Set([])))
  }
  { root, by_name, by_dir, pinned, }
}

///|
/// Qualify *all* file and inline namespaces, including the entry library's locals.
/// A local path cannot accidentally capture a transitive dependency.
fn Libraries::resolve(
  self : Libraries,
  owner : String,
  path : String,
  inline : Bool,
) -> String raise @language.CompileError {
  guard valid_path(path) && path != "std" else { raise @language.InvalidImport }
  let caller = if owner == "" {
    self.root
  } else {
    self.by_name[first_segment(owner)]
  }
  let nickname = first_segment(path)
  guard caller.dependencies.get(nickname) is Some(dir) else {
    return caller.name + "/" + path
  }
  let provider = self.by_dir[dir.to_string()]
  guard !inline &&
    path != nickname &&
    provider.exposed.contains(path[nickname.length() + 1:].to_owned()) else {
    raise @language.SourceFileError(
      caller.manifest,
      "namespace '" +
      path +
      "' is not exposed by library '" +
      provider.name +
      "'",
    )
  }
  provider.name + path[nickname.length():].to_owned()
}

///|
fn Libraries::file(self : Libraries, path : String) -> String {
  let name = first_segment(path)
  self.by_name[name].source
  .join(@path.Path(path[name.length() + 1:].to_owned() + ".dx"))
  .to_string()
}
