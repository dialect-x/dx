///|
let session : @language.CompileSession = @language.CompileSession::new()

///|
fn read_file(path : String) -> String = "dx" "read_file"

///|
fn has_manifest(path : String) -> Bool = "dx" "has_manifest"

///|
/// Rechecks an entry using the current session.
/// @returns A diagnostic on failure or an empty string on success.
#export_name("check")
pub fn check(entry : String) -> String {
  check_entry(entry, session~)
}

///|
/// Checks an entry without consulting the parse or type-check cache.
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
/// Compiles a JSON map of library sources to WAT.
#export_name("compile")
pub fn compile(source : String, dependencies : String) -> String {
  compile_library(source, dependencies)
}

///|
/// Builds an in-memory library fixture.
/// @returns Base64 Wasm prefixed with `wasm:` when available or WAT otherwise.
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
/// Compiles a command to WAT with imports relative to its entry file.
#export_name("compile_command")
pub fn compile_command(entry : String, source : String) -> String {
  file_output(entry, source)
}

///|
/// Builds a command fixture with file imports.
/// @returns Base64 Wasm prefixed with `wasm:` when available or WAT otherwise.
#export_name("compile_command_fixture")
pub fn compile_command_fixture(entry : String, source : String) -> String {
  let mut result = None
  let wat = file_output(entry, source, prefer_binary=fn(bytes) {
    result = Some("wasm:" + @base64.encode(bytes))
  })
  result.unwrap_or(wat)
}

///|
/// Compiles a library to WAT with imports relative to its entry file.
#export_name("compile_module")
pub fn compile_module(entry : String, source : String) -> String {
  file_output(entry, source, command=false)
}

///|
fn file_output(
  entry : String,
  source : String,
  command~ : Bool = true,
  prefer_binary? : (Bytes) -> Unit,
) -> String {
  @driver.compile(
    source,
    entry,
    Some(@path.Path(entry).dirname()),
    Map([]),
    path => read_file(path),
    has_manifest~,
    command~,
    prefer_binary?,
    session~,
  ) catch {
    @driver.Diagnostic(message) => fail(message)
  }
}

///|
/// Locates source forms and labels read errors with the supplied name.
/// @returns Half-open UTF-16 ranges encoded as JSON.
#export_name("form_ranges")
pub fn form_ranges(label : String, source : String) -> String {
  let ranges = @language.form_ranges(source) catch {
    e => return fail(@driver.format_read_error(label, source, e))
  }
  @json.to_json(ranges).stringify()
}

///|
/// Discovers or compiles tests in an entry file.
/// @returns JSON containing test metadata and module text, which is empty in list mode.
#export_name("tests")
pub fn tests(entry : String, list_only : Bool) -> String {
  compile_tests(entry, read_file(entry), list_only)
}

///|
/// Checks tests embedded in documentation.
/// Blocks without a top-level test produce a null module and an empty test list.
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
/// Looks up the inferred type at the cursor.
/// @returns An empty string when the checker finds no type.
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
/// Locates the definition of a reference.
/// @returns The path, line and column joined by colons or an empty string for no match.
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
