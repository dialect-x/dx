///|
#derive(ToJson)
priv struct LibraryInfo {
  name : String
  manifest : String
  source : String
  expose : Array[String]
  dependencies : Map[String, String]
}

///|
fn relative_path(
  path : @path.Path,
  base : @path.Path,
) -> String raise Diagnostic {
  let relative = path.relative(base~) catch {
    _ =>
      raise Diagnostic(
        "cannot resolve " +
        path.to_string() +
        " relative to " +
        base.to_string(),
      )
  }
  match relative.to_string() {
    "" => "."
    value => value
  }
}

///|
/// Use to inspect the libraries a build would resolve.
/// Render the dependency graph as text or JSON with project paths relative to the entry directory for comparison across checkouts.
pub fn dependencies(
  dir : @path.Path,
  read : (String) -> String raise @language.CompileError,
  json~ : Bool = false,
  has_file? : (String) -> Bool,
) -> String raise Diagnostic {
  let graph = libraries(dir, read, has_file?) catch {
    e => raise Diagnostic(format_error(e))
  }
  let names = graph.by_name.keys().collect()
  names.sort_by(String::lexical_compare)
  let entries : Array[LibraryInfo] = []
  for name in names {
    let lib = graph.by_name[name]
    let expose = lib.exposed.iter().collect()
    expose.sort_by(String::lexical_compare)
    let dependencies = Map([])
    let nicknames = lib.dependencies.keys().collect()
    nicknames.sort_by(String::lexical_compare)
    for nickname in nicknames {
      dependencies[nickname] = graph.by_dir[lib.dependencies[nickname].to_string()].name
    }
    entries.push({
      name,
      manifest: relative_path(@path.Path(lib.manifest), dir),
      source: relative_path(lib.source, dir),
      expose,
      dependencies,
    })
  }
  if json {
    let result : Json = {
      "root": Json::string(graph.root.name),
      "libraries": Json::array(
        entries.map(lib => {
          let obj = @json.to_json(lib)
          if graph.pinned.get(lib.name) is Some(snapshot) &&
            obj is Object(fields) {
            let pin = snapshot.lock
            fields["git"] = {
              "repository": Json::string(pin.repository),
              "commit": Json::string(pin.commit),
              "digest": Json::string(pin.digest),
            }
          }
          obj
        }),
      ),
    }
    return result.stringify()
  }
  // dX uses JSON string literals.
  // Quote all data, including names that might otherwise be interpreted as numbers or delimited forms.
  fn quote(s : String) -> String {
    Json::string(s).stringify()
  }
  let out = StringBuilder()
  out.write_string("(dependencies \{quote(graph.root.name)}")
  for lib in entries {
    out.write_string("\n  (library \{quote(lib.name)}")
    out.write_string("\n    (manifest \{quote(lib.manifest)})")
    out.write_string("\n    (source \{quote(lib.source)})")
    if graph.pinned.get(lib.name) is Some(snapshot) {
      let pin = snapshot.lock
      out.write_string(
        "\n    (git \{quote(pin.repository)} \{quote(pin.commit)} \{quote(pin.digest)})",
      )
    }
    if !lib.expose.is_empty() {
      out.write_string("\n    (expose")
      for path in lib.expose {
        out.write_string(" \{quote(path)}")
      }
      out.write_string(")")
    }
    for nickname, name in lib.dependencies {
      out.write_string("\n    (depend \{quote(nickname)} \{quote(name)})")
    }
    out.write_string(")")
  }
  out.write_string(")")
  out.to_string()
}
