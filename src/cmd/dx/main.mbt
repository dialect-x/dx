///|
fn main {
  let args = @env.args()
  if args[1:] is (["--deps", dir] | ["--deps", dir, "--json"]) {
    let output = @driver.dependencies(
      @path.Path(dir),
      read_source,
      json=args.length() == 4,
      has_file=@fs.path_exists,
    ) catch {
      @driver.Diagnostic(message) => die(message)
    }
    println(output)
    return
  }
  if args[1:] is ["--fetch-plan", dir, origin] {
    let result = @driver.fetch_plan(@path.Path(dir), read_source, origin~) catch {
      @driver.Diagnostic(message) => die(message)
    }
    println(result)
    return
  }
  if args[1:] is ["--check-lock", dir, candidate] {
    let lock = @path.Path(dir).join(@path.Path("dx.lock")).to_string()
    ignore(
      @driver.dependencies(@path.Path(dir), path => {
        read_source(if path == lock { candidate } else { path })
      }),
    ) catch {
      @driver.Diagnostic(message) => die(message)
    }
    return
  }
  let modules : Map[String, String] = Map([])
  let mut i = 1
  while i < args.length() && args[i] == "--module-source" {
    guard i + 2 < args.length() else {
      eprintln("--module-source needs a name and source")
      @env.exit(2)
    }
    let name = args[i + 1]
    if modules.contains(name) {
      eprintln("Duplicate module argument: " + name)
      @env.exit(1)
    }
    modules[name] = args[i + 2]
    i += 3
  }
  let check_only = args[i:] is ["--check-file", ..]
  let binary = args[i:] is ["--command-binary-inputs", ..]
  let manifest = binary || args[i:] is ["--command-inputs", ..]
  let command = manifest || args[i:] is ["--command-file", ..]
  let (input, root, inspect_forms) = match args[i:] {
    ["--command-inputs" | "--command-binary-inputs", file, _]
    | [
      "--file"
      | "--command-file"
      | "--command-inputs"
      | "--command-binary-inputs"
      | "--check-file",
      file,
    ] => (file, Some(@path.Path(file).dirname()), false)
    [
      "--file"
      | "--command-file"
      | "--command-inputs"
      | "--check-file",
      file,
      "--root",
      dir,
    ] => (file, Some(@path.Path(dir)), false)
    [source] if source != "--file" &&
      source != "--command-file" &&
      source != "--command-inputs" &&
      source != "--command-binary-inputs" &&
      source != "--check-file" => (source, None, false)
    ["--read", source] => (source, None, true)
    ["--sources", .. parts] if !parts.is_empty() =>
      (parts.join("\n"), None, false)
    _ => {
      eprintln(
        "Usage: dx [--module-source name source]... [--read] '<program>' or dx --sources '<source>' ... or dx {--file|--command-file|--check-file} ENTRY [--root DIR]",
      )
      @env.exit(2)
    }
  }
  let source = match root {
    Some(_) =>
      read_source(input) catch {
        err => die(@driver.format_error(err))
      }
    None => input
  }
  let label = if root is Some(_) { input } else { "<input>" }
  if inspect_forms {
    let forms = @language.read(source) catch {
      e => die(@driver.format_read_error(label, source, e))
    }
    print_forms(forms)
    return
  }
  let inputs : Map[String, Json] = Map([])
  if manifest {
    inputs[input] = Json::string(source)
  }
  let store = @generic_store.Store::new()
  let session = if manifest {
    if args[i:] is ["--command-inputs" | "--command-binary-inputs", _, previous] {
      let snapshot : Array[(String, String)]? = try {
        let encoded = read_source(previous)
        Some(@json.from_json(@json.parse(encoded)))
      } catch {
        _ => None
      }
      if snapshot is Some(sources) {
        @generic_store.remember(store, sources)
      }
    }
    Some(@language.CompileSession::with_store(store))
  } else {
    None
  }
  let mapping : Array[Json] = []
  let mut wasm = None
  let prefer_binary = if binary {
    Some(fn(bytes : Bytes) { wasm = Some(@base64.encode(bytes)) })
  } else {
    None
  }
  let command_body = if manifest && !binary {
    Some(fn(index : Int32, path : String, offset : Int32) {
      mapping.push([
        Json::number(index.to_double()),
        Json::string(path),
        Json::number(offset.to_double()),
      ])
    })
  } else {
    None
  }
  let wat = @driver.compile(
    source,
    label,
    root,
    modules,
    path => {
      let input = read_source(path)
      if manifest {
        inputs[path] = Json::string(input)
      }
      input
    },
    has_manifest=fn(path) {
      let exists = @fs.path_exists(path)
      if manifest && !exists {
        inputs[path] = Json::null()
      }
      exists
    },
    command_body?,
    prefer_binary?,
    session?,
    command~,
    emit_wat=!check_only,
  ) catch {
    @driver.Diagnostic(message) => die(message)
  }
  if manifest {
    let output : Json = [
      match wasm {
        Some(encoded) => Json::string("wasm:" + encoded)
        None => Json::string(wat)
      },
      Json::object(inputs),
      match @generic_store.sources(store) {
        Some(sources) =>
          Json::array(
            sources.map(pair => {
              Json::array([Json::string(pair.0), Json::string(pair.1)])
            }),
          )
        None => Json::null()
      },
      Json::array(mapping),
    ]
    println(output.stringify())
  } else if !check_only {
    println(wat)
  }
}

///|
fn read_source(path : String) -> String raise @language.CompileError {
  let bytes = @fs.read_file_to_bytes(path) catch {
    @fs.IOError(reason) => raise @language.SourceFileError(path, reason)
  }
  @utf8.decode(bytes) catch {
    _ => raise @language.SourceFileError(path, "invalid UTF-8")
  }
}

///|
fn[T] die(message : String) -> T {
  eprintln(message)
  @env.exit(1)
}
