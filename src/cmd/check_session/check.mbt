///|
let session : @language.CompileSession = @language.CompileSession::new()

///|
fn read_file(path : String) -> String = "dx" "read_file"

///|
fn has_manifest(path : String) -> Bool = "dx" "has_manifest"

///|
/// Use to recheck an entry after editing it.
/// Reuse the session and return a diagnostic or an empty string on success.
#export_name("check")
pub fn check(entry : String) -> String {
  check_entry(entry, session~)
}

///|
/// Use to verify a check independently of earlier edits.
/// Run the driver without a parse or type-check cache.
#export_name("check_fresh")
pub fn check_fresh(entry : String) -> String {
  check_entry(entry)
}

///|
fn check_entry(
  entry : String,
  session? : @language.CompileSession,
  type_at? : (Int32, Int32, (String) -> Unit),
  definition_at? : (Int32, Int32, (String, Int32, Int32) -> Unit),
) -> String {
  @driver.compile(
    read_file(entry),
    entry,
    Some(@path.Path(entry).dirname()),
    Map([]),
    path => read_file(path),
    has_manifest~,
    emit_wat=false,
    session?,
    type_at?,
    definition_at?,
  ) catch {
    @driver.Diagnostic(message) => message
  }
}

///|
fn fail(message : String) -> String = "dx" "fail"

///|
/// Use to inspect the WAT for an in-memory library.
/// Decode the JSON map of module sources and return the compiled text.
#export_name("compile")
pub fn compile(source : String, dependencies : String) -> String {
  compile_library(source, dependencies)
}

///|
/// Use to build a library fixture without a separate assembly step when possible.
/// Return base64 Wasm prefixed with `wasm:` when available or fall back to WAT.
#export_name("compile_fixture")
pub fn compile_fixture(source : String, dependencies : String) -> String {
  let mut result = None
  let wat = compile_library(source, dependencies, prefer_binary=fn(bytes) {
    result = Some("wasm:" + @base64.encode(bytes))
  })
  result.unwrap_or(wat)
}

///|
fn compile_library(
  source : String,
  dependencies : String,
  prefer_binary? : (Bytes) -> Unit,
) -> String {
  let modules : Map[String, String] = @json.from_json(@json.parse(dependencies)) catch {
    _ => return fail("invalid dependencies")
  }
  @driver.compile(
    source,
    "<input>",
    None,
    modules,
    path => read_file(path),
    has_manifest~,
    prefer_binary?,
    session~,
  ) catch {
    @driver.Diagnostic(message) => fail(message)
  }
}

///|
/// Use to inspect successive command revisions in memory.
/// Resolve imports relative to the entry and return WAT.
#export_name("compile_command")
pub fn compile_command(entry : String, source : String) -> String {
  command_output(entry, source)
}

///|
/// Use to build a command fixture with file imports.
/// Return base64 Wasm prefixed with `wasm:` when available or fall back to WAT.
#export_name("compile_command_fixture")
pub fn compile_command_fixture(entry : String, source : String) -> String {
  let mut result = None
  let wat = command_output(entry, source, prefer_binary=fn(bytes) {
    result = Some("wasm:" + @base64.encode(bytes))
  })
  result.unwrap_or(wat)
}

///|
fn command_output(
  entry : String,
  source : String,
  prefer_binary? : (Bytes) -> Unit,
) -> String {
  @driver.compile(
    source,
    entry,
    Some(@path.Path(entry).dirname()),
    Map([]),
    path => read_file(path),
    has_manifest~,
    command=true,
    prefer_binary?,
    session~,
  ) catch {
    @driver.Diagnostic(message) => fail(message)
  }
}

///|
/// Use to locate source forms from a host tool.
/// Return half-open UTF-16 ranges as JSON or report a read error with the supplied label.
#export_name("form_ranges")
pub fn form_ranges(label : String, source : String) -> String {
  let ranges = @language.form_ranges(source) catch {
    e => return fail(@driver.format_read_error(label, source, e))
  }
  @json.to_json(ranges).stringify()
}

///|
/// Use to discover or compile tests in an entry file.
/// Return the module text and test metadata as JSON with empty module text in list mode.
#export_name("tests")
pub fn tests(entry : String, list_only : Bool) -> String {
  compile_tests(entry, read_file(entry), list_only)
}

///|
/// Use to check tests embedded in documentation.
/// Skip blocks without a top-level test and return a null module with an empty test list for them.
#export_name("test_block")
pub fn test_block(entry : String, source : String, list_only : Bool) -> String {
  if !@language.has_test_declaration(source) {
    return "[null,[]]"
  }
  compile_tests(entry, source, list_only)
}

///|
fn compile_tests(entry : String, source : String, list_only : Bool) -> String {
  let cases = []
  let wat = @driver.compile(
    source,
    entry,
    Some(@path.Path(entry).dirname()),
    Map([]),
    path => read_file(path),
    has_manifest~,
    test_case=fn(name, label, line, column, expression) {
      cases.push((name, label, line, column, expression))
    },
    emit_wat=!list_only,
    session~,
  ) catch {
    @driver.Diagnostic(message) => return fail(message)
  }
  @json.to_json((wat, cases)).stringify()
}

///|
/// Use to show a type at the cursor.
/// Return the inferred type or an empty string when the check finds no answer.
#export_name("type_at")
pub fn type_at(entry : String, line : Int32, column : Int32) -> String {
  let mut answer = ""
  let diagnostic = check_entry(
    entry,
    session~,
    type_at=(line, column, fn(ty) { answer = ty }),
  )
  if diagnostic == "" {
    answer
  } else {
    fail(diagnostic)
  }
}

///|
/// Use to jump from a reference to its definition.
/// Return the path, line and column joined by colons or an empty string for no match.
#export_name("definition_at")
pub fn definition_at(entry : String, line : Int32, column : Int32) -> String {
  let mut answer = ""
  let diagnostic = check_entry(
    entry,
    session~,
    definition_at=(
      line,
      column,
      fn(path, row, col) { answer = "\{path}:\{row}:\{col}" },
    ),
  )
  if diagnostic == "" {
    answer
  } else {
    fail(diagnostic)
  }
}
