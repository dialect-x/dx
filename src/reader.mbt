///|
/// Use to inspect the structure of a parsed expression.
/// Match literals, symbols and lists after bracket and brace sugar expands.
#derive(Eq, Debug)
pub(all) enum Form {
  Null
  Boolean(Bool)
  Number(Double)
  Text(String)
  Keyword(String)
  Symbol(String)
  List(Array[Form])
}

///|
/// Use to locate malformed input during parsing.
/// Interpret offsets as UTF-16 code units from the start of the input.
#derive(Eq, Debug)
pub(all) suberror ReadError {
  UnexpectedClose(Int32, Char)
  Unclosed(Int32, Char)
  InvalidString(Int32)
  InvalidKeyword(Int32)
}

///|
fn separator(c : Char) -> Bool {
  c.is_whitespace() || c == ','
}

///|
fn delimiter(c : Char) -> Bool {
  match c {
    '(' | ')' | '[' | ']' | '{' | '}' | '"' | ';' => true
    _ => separator(c)
  }
}

///|
fn atom(token : StringView, offset : Int32) -> Form raise ReadError {
  match token {
    "true" => Boolean(true)
    "false" => Boolean(false)
    "null" => Null
    ":" => raise InvalidKeyword(offset)
    [':', .. name] => Keyword(name.to_owned())
    ['-' | '0'..<='9', ..] =>
      match (Some(@json.parse(token)) catch { _ => None }) {
        Some(Number(n, ..)) => Number(n)
        _ => Symbol(token.to_owned())
      }
    _ => Symbol(token.to_owned())
  }
}

///|
/// Use to parse a complete source string.
/// Return all top-level forms in source order or raise a read error.
pub fn read(source : String) -> Array[Form] raise ReadError {
  read_forms(source, None)
}

///|
/// Use to select written forms without synthetic heads from bracket sugar.
/// Collect half-open UTF-16 ranges with children before parents and one range for each bracketed form.
pub fn form_ranges(source : String) -> Array[(Int32, Int32)] raise ReadError {
  let out = []
  ignore(read_forms(source, None, ranges=Some(out)))
  out
}

///|
priv struct HeadPositions {
  entries : Array[(Form, Int32, Int32)]
  mut next : Int32
}

///|
/// Adjacent calls usually finish in source order, nested calls in reverse.
/// Search outward from the last match.
/// The cursor is only a hint, since labels can reorder checks and specializations revisit the same tokens.
fn HeadPositions::lookup(self : HeadPositions, head : Form) -> (Int32, Int32)? {
  let mut right = self.next
  let mut left = right - 1
  while left >= 0 || right < self.entries.length() {
    if right < self.entries.length() {
      let (token, line, column) = self.entries[right]
      if physical_equal(token, head) {
        self.next = right + 1
        return Some((line, column))
      }
      right += 1
    }
    if left >= 0 {
      let (token, line, column) = self.entries[left]
      if physical_equal(token, head) {
        self.next = left + 1
        return Some((line, column))
      }
      left -= 1
    }
  }
  None
}

///|
priv struct SourceFunction {
  start : Int32
  heads : Map[String, HeadPositions]
  lambdas : Array[(Form, Int32)]
}

///|
priv struct SourceDocument {
  cache_name : String
  builtin : Bool
  map_instructions : Bool
  name : String
  source : String
  function_bodies : Map[String, SourceFunction]
  test_bodies : Array[(Int32, Int32)]
  anchors : Array[(Form, Int32)]
  group_anchors : Array[(Form, Int32)]
}

///|
fn source_token_position(
  documents : Array[SourceDocument]?,
  token : Form,
) -> (String, Int32, Int32)? {
  guard source_anchor(documents, token) is Some((doc, offset)) else {
    return None
  }
  let (line, column) = source_position(doc.source, offset)
  Some((doc.name, line, column))
}

///|
/// The JSON package currently exposes positions through ParseError constructors.
#warnings("-alert_visibility")
fn string_error_offset(start : Int32, err : @json.ParseError) -> Int32 {
  match err {
    // A raw newline already ends a valid JSON string prefix.
    // The first-line column counts UTF-16 units from the opening quote.
    InvalidChar({ line: 1, column, }, _) => start + column
    _ => start
  }
}

///|
fn read_forms(
  source : String,
  document : SourceDocument?,
  ranges~ : Array[(Int32, Int32)]? = None,
  monomorphic_bodies~ : (String, Array[(Int32, Int32, String)])? = None,
) -> Array[Form] raise ReadError {
  let root = []
  let mut forms = root
  let parents : Array[(Array[Form], Char, Int32)] = []
  let mut current_function : SourceFunction? = None
  let mut position = (1, 1)
  let mut position_start = 0
  let mut body_start = 0
  let mut last_child_start = 0
  let mut i = 0
  while i < source.length() {
    let previous_end = i
    let token = next_token(source, i)
    i = token.end
    if (
        parents.length() == 1 ||
        (
          parents.length() == 2 &&
          parents[1].0 is [Symbol("namespace"), Symbol(_), ..]
        )
      ) &&
      forms
      is [
        Symbol("fn" | "fn/private" as tag),
        Symbol(name)
        | List([Symbol(name), ..]),
        _,
        _,
      ] {
      body_start = token.start
      if document is Some(doc) && !doc.builtin {
        let origin = SourceFunction::{
          start: body_start,
          lambdas: [],
          heads: Map([]),
        }
        if doc.map_instructions {
          current_function = Some(origin)
        }
        let owner = if parents.length() == 2 &&
          parents[1].0 is [Symbol("namespace"), Symbol(path), ..] {
          path
        } else {
          doc.name
        }
        doc.function_bodies[declared_function_key(
          owner,
          name,
          private_decl=tag == "fn/private",
        )] = origin
      }
    }
    match token.kind {
      End => break
      Open => {
        let (close, child) : (Char, Array[Form]) = match source[token.start] {
          '[' => (']', [Symbol("list")])
          '{' if forms is [Symbol("new")] ||
            forms is [Symbol("new" | "with"), _] => ('}', [Keyword("fields")])
          '{' => ('}', [Symbol("map")])
          _ => (')', [])
        }
        parents.push((forms, close, token.start))
        forms = child
      }
      Close => {
        let c = source.get_char(token.start).unwrap()
        match parents.pop() {
          Some((parent, expected, opener)) if c == expected => {
            if parents.is_empty() {
              if document is Some(doc) && forms is [Symbol("test"), Text(_), ..] {
                doc.test_bodies.push((last_child_start, previous_end))
              }
              current_function = None
            } else if parents.length() == 1 &&
              parent is [Symbol("namespace"), ..] {
              current_function = None
            } else if current_function is Some(origin) &&
              (forms.length() == 3 || forms.length() == 4) &&
              forms is [Symbol("lambda") as head, ..] {
              origin.lambdas.push((head, last_child_start))
            }
            if monomorphic_bodies is Some((owner, spans)) &&
              parents.is_empty() &&
              forms
              is [
                Symbol("fn" | "fn/private" as tag),
                Symbol(name),
                _,
                result,
                _,
              ] &&
              // Inferred bodies contribute to the signature used by callers.
              result.first_type_hole() is None {
              spans.push(
                (
                  body_start,
                  token.start,
                  declared_function_key(
                    owner,
                    name,
                    private_decl=tag == "fn/private",
                  ),
                ),
              )
            }
            if ranges is Some(out) {
              out.push((opener, i))
            }
            last_child_start = opener
            let group = List(forms)
            // Brackets and braces may share their synthetic heads.
            // Anchor the group itself, including empty and repeated patterns.
            if document is Some(doc) &&
              forms is [Keyword("fields") | Symbol("list" | "map"), ..] {
              doc.group_anchors.push((group, opener))
            }
            parent.push(group)
            forms = parent
          }
          _ => raise UnexpectedClose(token.start, c)
        }
      }
      Unterminated => raise InvalidString(token.start)
      Quoted =>
        try @json.parse(source[token.start:i]) catch {
          err => raise InvalidString(string_error_offset(token.start, err))
        } noraise {
          String(s) => {
            last_child_start = token.start
            if ranges is Some(out) {
              out.push((token.start, i))
            }
            forms.push(Text(s))
          }
          _ => raise InvalidString(token.start)
        }
      Atom => {
        last_child_start = token.start
        let token_form = atom(source[token.start:i], token.start)
        // A field pun occupies one written range.
        // Both the label and the ordinary lexical reference share the keyword's diagnostic anchor.
        let form = if token_form is Keyword(_) &&
          forms.length() % 2 == 1 &&
          forms is [Keyword("fields"), ..] &&
          parents.last() is Some((_, '}', _)) {
          let field = atom(source[token.start + 1:i], token.start)
          guard field is Symbol(_) else { raise InvalidKeyword(token.start) }
          forms.push(field)
          field
        } else {
          token_form
        }
        // Head tokens arrive in source order, even for nested expressions.
        // Advance once across each span instead of rescanning the file per instruction.
        if forms.is_empty() &&
          current_function is Some(origin) &&
          form is Symbol(name) &&
          parents.last() is Some((siblings, ')', inner)) {
          // In ((f T) x), the outer opener starts the call.
          let opener = if siblings.is_empty() &&
            parents.length() >= 2 &&
            parents[parents.length() - 2] is (_, ')', outer) {
            outer
          } else {
            inner
          }
          position = advance_position(
            source[position_start:opener],
            position,
            utf16=true,
          )
          position_start = opener
          origin.heads.get_or_init(name, () => { entries: [], next: 0, }).entries.push(
            (form, position.0 - 1, position.1 - 1),
          )
        }
        if document is Some(doc) &&
          (
            form
            is (Symbol(_)
            | Keyword(
              "when"
              | "or"
              | "rest"
              | "default"
              | "optional"
              | "packed",
            )) ||
            (
              form is Number(_) &&
              forms
              is [Keyword("bytes" | "or" | "as" | "range") | Symbol("map"), ..]
            ) ||
            (form is Keyword(_) && forms is [Symbol("map"), ..])
          ) {
          doc.anchors.push((form, token.start))
        }
        if ranges is Some(out) {
          out.push((token.start, i))
        }
        forms.push(form)
      }
    }
  }
  if parents.last() is Some((_, expected, offset)) {
    raise Unclosed(offset, expected)
  }
  root
}

///|
/// Locate an operand on the error path using the original callee token.
/// Explicit type arguments lie inside an extra pair of parentheses.
fn argument_offset(
  source : String,
  callee : Int32,
  index : Int32,
  explicit : Bool,
) -> Int32? {
  let mut at = next_token(source, callee).end
  let mut depth = if explicit { 1 } else { 0 }
  let mut remaining = index
  while true {
    let token = next_token(source, at)
    if token.kind is (End | Unterminated) {
      return None
    }
    if depth == 0 {
      if token.kind is Close {
        return None
      }
      if remaining == 0 {
        return Some(token.start)
      }
      remaining -= 1
    }
    match token.kind {
      Open => depth += 1
      Close => depth -= 1
      _ => ()
    }
    at = token.end
  }
  None
}

///|
/// An arm is an operand of the source match.
/// Its first form is the pattern.
/// For an :or choice, skip the pattern opener and index from the :or token.
fn pattern_offset(
  source : String,
  head : Int32,
  arm : Int32,
  choice : Int32?,
) -> Int32? {
  guard argument_offset(source, head, arm + 1, false) is Some(at) else {
    return None
  }
  let opener = next_token(source, at)
  guard opener.kind is Open else { return Some(at) }
  let pattern = next_token(source, opener.end)
  match choice {
    None => Some(pattern.start)
    Some(index) =>
      argument_offset(
        source,
        next_token(source, pattern.end).start,
        index,
        false,
      )
  }
}

///|
/// Use to display a token location to a reader.
/// Convert a UTF-16 offset to a one-based line and Unicode scalar column.
pub fn source_position(source : String, offset : Int32) -> (Int32, Int32) {
  token_position(source, offset, utf16=false)
}

///|
fn token_position(
  source : String,
  offset : Int32,
  utf16~ : Bool,
) -> (Int32, Int32) {
  advance_position(source[:offset], (1, 1), utf16~)
}

///|
/// Start and end at token boundaries so a CRLF is never split across spans.
fn advance_position(
  source : StringView,
  start : (Int32, Int32),
  utf16~ : Bool,
) -> (Int32, Int32) {
  let mut line = start.0
  let mut column = start.1
  let mut after_cr = false
  for c in source.iter() {
    match c {
      '\r' => {
        line += 1
        column = 1
      }
      '\n' => {
        if !after_cr {
          line += 1
        }
        column = 1
      }
      _ => column += if utf16 && c.to_int() > 0xffff { 2 } else { 1 }
    }
    after_cr = c == '\r'
  }
  (line, column)
}
