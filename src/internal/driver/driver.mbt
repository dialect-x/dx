///|
/// Use to report a driver failure to the host.
/// Extract the formatted message for display.
pub suberror Diagnostic {
  Diagnostic(String)
}

///|
/// Use to check or build an entry with project imports.
/// Resolve its dependencies and report failures as formatted diagnostics.
pub fn compile(
  source : String,
  label : String,
  root : @path.Path?,
  modules : Map[String, String],
  read_source : (String) -> String raise @language.CompileError,
  has_manifest? : (String) -> Bool,
  type_at? : (Int32, Int32, (String) -> Unit),
  definition_at? : (Int32, Int32, (String, Int32, Int32) -> Unit),
  test_case? : (String, String, Int32, Int32, String) -> Unit,
  command_body? : (Int32, String, Int32) -> Unit,
  session? : @language.CompileSession,
  command~ : Bool = false,
  emit_wat~ : Bool = true,
  prefer_binary? : (Bytes) -> Unit,
) -> String raise Diagnostic {
  let graph = if root is Some(dir) &&
    has_manifest is Some(exists) &&
    exists(dir.join(@path.Path("dx.lib")).to_string()) {
    Some(
      libraries(dir, read_source, has_file=exists) catch {
        e => raise Diagnostic(format_error(e))
      },
    )
  } else {
    None
  }
  let file_paths : Map[String, String] = Map([])
  file_paths[""] = label
  // Map diagnostics for a library entry back to the actual edited file.
  let check_namespace = if !emit_wat &&
    test_case is None &&
    !command &&
    label.split("/").to_array() is [.., "std", leaf] &&
    leaf.has_suffix(".dx") {
    let name = "std/" + leaf[:leaf.length() - 3].to_owned()
    file_paths[name] = label
    name
  } else {
    ""
  }
  let mut last_file : (String, String)? = None
  @language.compile_source_with_loader(
    source,
    name => {
      if modules.get(name) is Some(source) {
        return source
      }
      guard root is Some(dir) else { raise @language.UnknownModule(name) }
      guard valid_path(name) else { raise @language.InvalidImport }
      if graph is Some(_) && (name == "std" || name.has_prefix("std/")) {
        raise @language.UnknownModule(name)
      }
      let path = match graph {
        Some(libs) => libs.file(name)
        None => dir.join(@path.Path(name + ".dx")).to_string()
      }
      let source = if graph is Some(libs) &&
        libs.pinned.get(first_segment(name)) is Some(snapshot) {
        guard snapshot.sources.get(path) is Some(text) else {
          raise @language.SourceFileError(
            path, "namespace is missing from dx.lock",
          )
        }
        text
      } else {
        read_source(path)
      }
      file_paths[name] = path
      last_file = Some((name, source))
      source
    },
    resolve_import?=graph.map(libs => {
      (owner, name, inline) => libs.resolve(owner, name, inline)
    }),
    command~,
    emit_wat~,
    prefer_binary?,
    check_namespace~,
    type_at?,
    definition_at?=definition_at.map(query => {
      let (line, column, report) = query
      (
        line,
        column,
        fn(owner, row, col) {
          report(file_paths.get(owner).unwrap_or(owner + ".dx"), row, col)
        },
      )
    }),
    test_case?,
    command_body?=command_body.map(report => {
      fn(index, owner, offset) {
        report(index, file_paths.get(owner).unwrap_or(owner), offset)
      }
    }),
    session?,
  ) catch {
    error => {
      let message = match error {
        InvalidTestAt(name, line, column, message) =>
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        UnknownTypeAt(name, line, column, written) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "unknown type '" + written + "'",
          )
        TypeAliasArityAt(name, line, column, written, expected, supplied) => {
          let message = if expected == 0 && supplied == 0 {
            "use the type alias '" + written + "' without parentheses"
          } else {
            let noun = if expected == 1 { "argument" } else { "arguments" }
            "type alias '\{written}' expects \{expected} type \{noun}, got \{supplied}"
          }
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        }
        CyclicTypeAliasAt(name, line, column, cycle) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cyclic type alias: " + cycle.join(" -> "),
          )
        UnknownCaseAt(name, line, column, owner, label, suggestion) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            with_suggestion("unknown case '\{label}' for \{owner}", suggestion),
          )
        MissingCaseAt(name, line, column, subject, witness) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "match on \{subject} is missing case \{witness}",
          )
        DuplicateBindingAt(name, line, column, binder) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "duplicate binding '\{binder}'",
          )
        DuplicatePatternFieldAt(name, line, column, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "duplicate field '\{label}' in record pattern",
          )
        InvalidPatternAt(name, line, column, message) =>
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        PatternShapeAt(name, line, column, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "pattern expects \{expected}, got \{actual}",
          )
        PatternBindingTypeAt(name, line, column, binder, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "pattern binding '\{binder}' has type \{actual}, expected \{expected} from the first alternative",
          )
        MissingPatternBindingAt(name, line, column, binder) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "alternative does not bind '\{binder}'",
          )
        ExtraPatternBindingAt(name, line, column, binder) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "alternative introduces extra binding '\{binder}'",
          )
        UnreachablePatternAt(name, line, column) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "unreachable match pattern",
          )
        PropagationErrorTypeAt(name, line, column, expected, actual, lambda~) => {
          let owner = if lambda { "lambda" } else { "function" }
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'try/result' cannot propagate \{actual} because this \{owner} returns errors of type \{expected}",
          )
        }
        PropagationReturnAt(name, line, column, symbol, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'\{symbol}' requires a function or lambda returning \{expected}, got \{actual}",
          )
        FunctionResultTypeAt(name, line, column, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "function result expects \{expected}, got \{actual}",
          )
        InitializerTypeAt(name, line, column, binding_name, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "initializer for '\{binding_name}' expects \{expected}, got \{actual}",
          )
        LambdaResultTypeAt(name, line, column, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "lambda result expects \{expected}, got \{actual}",
          )
        MatchArmTypeAt(name, line, column, arm, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "match arm \{arm} expects \{expected}, got \{actual}",
          )
        GuardTypeAt(name, line, column, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            ":when guard expects bool/T, got \{actual}",
          )
        ImmutableFieldAt(name, line, column, record, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "field '\{label}' of record '\{record}' is immutable",
          )
        FieldTypeAt(name, line, column, record, label, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "field '\{label}' of record '\{record}' expects \{expected}, got \{actual}",
          )
        MissingFieldAt(name, line, column, record, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "record '\{record}' requires field '\{label}'",
          )
        DuplicateFieldAt(name, line, column, record, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "field '\{label}' supplied twice for record '\{record}'",
          )
        UnknownFieldAt(name, line, column, record, label, suggestion) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            with_suggestion(
              "record '\{record}' has no field '\{label}'",
              suggestion,
            ),
          )
        UnboundNameAt(name, line, column, symbol, suggestion) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            with_suggestion("unbound name '\{symbol}'", suggestion),
          )
        TypeArgumentMismatchAt(name, line, column, written, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            if written == expected {
              "expected \{expected} in type argument, got \{actual}"
            } else {
              "type argument '\{written}' expects \{expected}, got \{actual}"
            },
          )
        LambdaArityAt(name, line, column, expected, actual) => {
          let noun = if expected == 1 { "parameter" } else { "parameters" }
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "expected \{expected} lambda \{noun}, got \{actual}",
          )
        }
        LambdaParameterTypeAt(name, line, column, index, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "expected \{expected} for lambda parameter \{index}, got \{actual}",
          )
        CannotInferFunctionResultAt(name, line, column, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer the result type of '\{label}'. Replace '_' with an explicit result type",
          )
        CannotInferLambdaResultAt(name, line, column) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer the lambda result type. Write the result type between the parameter list and the body",
          )
        CannotInferLambdaInputAt(name, line, column) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer '_' in lambda parameter type. Replace it with an explicit type",
          )
        CannotInferLambdaParameterAt(name, line, column, label) => {
          let (parameter, example) = match label {
            "pair parameter" => (label, "([a b] (pair/T i32/T i32/T))")
            "record parameter" => (label, "({:x :y} Point)")
            _ => ("parameter '\{label}'", "(\{label} i32/T)")
          }
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer the type of lambda \{parameter}. Add an annotation such as '\{example}'",
          )
        }
        CannotInferAnnotationAt(name, line, column, binder) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            match binder {
              Some(name) => "cannot infer '_' in the type of local '\{name}'"
              None => "cannot infer '_' in type ascription"
            },
          )
        ArrayElementTypeAt(name, line, column, index, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "in array element \{index}, expected \{expected}, got \{actual}",
          )
        EnumContextAt(name, line, column, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            match actual {
              None => "cannot infer enum type, replace '_' with an enum name"
              Some(ty) => "expected an enum type for '_', got \{ty}"
            },
          )
        ArrayLiteralContextAt(name, line, column, expected) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "expected \{expected}, got an array literal",
          )
        CannotInferArrayAt(name, line, column) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer array element type, replace '_' with an element type",
          )
        CannotInferTypeArgumentAt(name, line, column, symbol, param) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot infer type argument '\{param}' for '\{symbol}'",
          )
        InvalidAssociatedType(message) => message
        AssociatedTypeAt(name, line, column, message)
        | InvalidTraitObjectAt(name, line, column, message) =>
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        UnknownTraitAt(name, line, column, owner) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "unknown trait '\{owner}'",
          )
        MethodDispatchAt(name, line, column, label, expected) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "use '\{expected}' to call '\{label}'",
          )
        UnknownMethodAt(name, line, column, owner, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "trait '\{owner}' has no method '\{label}'",
          )
        AmbiguousMethodAt(name, line, column, owner, label) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "method '\{label}' is ambiguous in trait '\{owner}'",
          )
        InvalidDeriveAt(name, line, column, message) =>
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        UnsupportedDeriveAt(name, line, column, requested) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "cannot derive trait " + requested,
          )
        DerivedFieldMissingImplAt(
          name,
          line,
          column,
          record,
          field,
          required,
          actual,
          required_by~,
        ) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            with_requirements(
              derived_field_message(record, field, required, actual),
              required_by,
            ),
          )
        ImplSignatureAt(name, line, column, owner, label, target, reason) => {
          let detail = match reason {
            UnknownTarget => "unknown function"
            TypeParameterCount(expected, actual) => {
              let plural = if expected == 1 { "" } else { "s" }
              "expected \{expected} type parameter\{plural}, got \{actual}"
            }
            StrongerMethodBound(param, bound) =>
              "method parameter '\{param}' does not guarantee required bound '\{bound}'"
            UnsatisfiedBound(bound) =>
              "trait '\{owner}' does not imply required bound '\{bound}'"
            ParameterCount(expected, actual) => {
              let plural = if expected == 1 { "" } else { "s" }
              "expected \{expected} parameter\{plural}, got \{actual}"
            }
            ParameterType(1, expected, actual) =>
              "expected receiver \{expected}, got \{actual}"
            ParameterType(i, expected, actual) =>
              "expected parameter \{i} of type \{expected}, got \{actual}"
            ReturnType(expected, actual) =>
              "expected result \{expected}, got \{actual}"
          }
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'\{target}' cannot implement '\{label}' of trait '\{owner}': \{detail}",
          )
        }
        MissingImplAt(
          name,
          line,
          column,
          symbol,
          required,
          actual,
          required_by~,
        ) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            with_requirements(
              "'\{symbol}' requires \{actual} to implement \{required}",
              required_by,
            ),
          )
        InvalidFieldAt(name, line, column, message)
        | ParameterDefaultAt(name, line, column, message) =>
          location(file_paths.get(name).unwrap_or(name), line, column, message)
        CallArityRangeAt(name, line, column, symbol, minimum, maximum, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'\{symbol}' expects \{minimum} to \{maximum} arguments, got \{actual}",
          )
        ArgumentLabelAt(name, line, column, symbol, message) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'\{symbol}': \{message}",
          )
        LabeledArgumentTypeAt(
          name,
          line,
          column,
          symbol,
          label,
          expected,
          actual,
        ) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "argument :\{label} of '\{symbol}' expects \{expected}, got \{actual}",
          )
        ArgumentTypeAt(name, line, column, symbol, index, expected, actual) =>
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "argument \{index} of '\{symbol}' expects \{expected}, got \{actual}",
          )
        CallArityAt(
          name,
          line,
          column,
          symbol,
          expected,
          actual,
          type_arguments~,
        ) => {
          let kind = if type_arguments { "type argument" } else { "argument" }
          let plural = if expected == 1 { "" } else { "s" }
          location(
            file_paths.get(name).unwrap_or(name),
            line,
            column,
            "'\{symbol}' expects \{expected} \{kind}\{plural}, got \{actual}",
          )
        }
        ModuleReadError(name, reason) => {
          let text = if name == "" {
            Some(source)
          } else if modules.get(name) is Some(text) {
            Some(text)
          } else if last_file is Some((loaded, text)) && name == loaded {
            Some(text)
          } else {
            None
          }
          match text {
            Some(text) =>
              format_read_error(
                file_paths.get(name).unwrap_or(name),
                text,
                reason,
              )
            None => format_error(error)
          }
        }
        err => format_error(err)
      }
      raise Diagnostic(message)
    }
  }
}

///|
fn with_requirements(
  message : String,
  required_by : Array[(String, String)],
) -> String {
  let out = StringBuilder()
  out.write_string(message)
  for (bound, target) in required_by {
    out.write_string("\n  required by \{bound} for \{target}")
  }
  out.to_string()
}

///|
fn derived_field_message(
  record : String,
  field : String,
  required : String,
  actual : String,
) -> String {
  "cannot derive implementation for " +
  record +
  ": field " +
  field +
  " requires " +
  actual +
  " to implement " +
  required
}

///|
/// Use to display a compiler error in a command.
/// Render the error variant and its details as a diagnostic message.
pub fn format_error(err : @language.CompileError) -> String {
  match err {
    DerivedFieldMissingImpl(record, field, required, actual) =>
      derived_field_message(record, field, required, actual)
    MutableDerivedHashField(record, field) =>
      "cannot derive hashing for " + record + ": mutable field " + field
    MutableDerivedOrderField(record, field) =>
      "cannot derive ordering for " + record + ": mutable field " + field
    InvalidTest(message) => message
    InvalidField(message)
    | InvalidParameterDefault(message)
    | InvalidDerive(message) => message
    InvalidSwitchTag => "a switch tag must have an empty payload and one result"
    InvalidSwitchTarget =>
      "the final parameter of a switch target must accept the outgoing continuation"
    ExpectedExceptionTag(name) =>
      "tag '" +
      name +
      "' declares a reply type and cannot be used as an exception"
    UnsupportedDerive(name) => "cannot derive trait " + name
    InvalidModuleExports => "expected one (module/exports explicit) declaration"
    InvalidCommandMain =>
      "a command requires (fn main [] unit/T ...) as its entry point"
    SourceFileError(path, reason) => path + ": " + reason
    _ => @debug.to_string(err)
  }
}

///|
/// Use to point a reader failure back to the source.
/// Convert the error offset to a position and include the source label.
pub fn format_read_error(
  label : String,
  source : String,
  err : @language.ReadError,
) -> String {
  let (offset, message) = match err {
    UnexpectedClose(i, c) =>
      (i, "unexpected closing delimiter " + c.to_string())
    Unclosed(i, c) => (i, "unclosed delimiter, expected " + c.to_string())
    InvalidKeyword(i) => (i, "expected a name after ':'")
    InvalidString(i) => (i, "invalid string literal")
  }
  let (line, column) = @language.source_position(source, offset)
  location(label, line, column, message)
}

///|
fn location(
  label : String,
  line : Int32,
  column : Int32,
  message : String,
) -> String {
  "\{label}:\{line}:\{column}: \{message}"
}

///|
fn with_suggestion(message : String, suggestion : String?) -> String {
  match suggestion {
    Some(candidate) => "\{message}. Did you mean '\{candidate}'?"
    None => message
  }
}
