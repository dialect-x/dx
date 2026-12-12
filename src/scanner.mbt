///|
priv enum TokenKind {
  Open
  Close
  Atom
  Quoted
  Unterminated
  End
}

///|
priv struct Token {
  kind : TokenKind
  start : Int32
  end : Int32
}

///|
fn next_token(source : String, from : Int32) -> Token {
  let mut i = from
  while i < source.length() {
    let start = i
    let c = source.get_char(i).unwrap_or('�')
    i += 1
    match c {
      ';' =>
        while i < source.length() && source[i] != '\n' && source[i] != '\r' {
          i += 1
        }
      _ if separator(c) => ()
      '(' | '[' | '{' => return { kind: Open, start, end: i, }
      ')' | ']' | '}' => return { kind: Close, start, end: i, }
      '"' => {
        while i < source.length() {
          let unit = source[i]
          i += 1
          if unit == '"' {
            return { kind: Quoted, start, end: i, }
          }
          if unit == '\\' && i < source.length() {
            i += 1
          }
        }
        return { kind: Unterminated, start, end: i, }
      }
      _ => {
        while i < source.length() &&
              !delimiter(source.get_char(i).unwrap_or('�')) {
          i += 1
        }
        return { kind: Atom, start, end: i, }
      }
    }
  }
  { kind: End, start: i, end: i, }
}
