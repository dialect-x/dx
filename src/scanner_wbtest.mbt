///|
#derive(FromJson)
priv struct ScannerCase {
  source : String
  tokens : Array[(String, Int32, Int32)]
}

///|
test "bootstrap scanner token corpus" {
  let cases : Array[ScannerCase] = @json.from_json(@json.parse(scanner_corpus))
  for case in cases {
    let mut from = 0
    let actual = []
    while true {
      let token = next_token(case.source, from)
      let name = match token.kind {
        Open => "Open"
        Close => "Close"
        Atom => "Atom"
        Quoted => "Quoted"
        Unterminated => "Unterminated"
        End => "End"
      }
      actual.push((name, token.start, token.end))
      if token.kind is End {
        break
      }
      assert_true(token.end > from)
      from = token.end
    }
    assert_eq(actual, case.tokens)
  }
}

///|
#derive(FromJson)
priv struct LeafCase {
  source : String
  values : Array[(String, String)]
}

///|
test "bootstrap reader leaf values" {
  let cases : Array[LeafCase] = @json.from_json(@json.parse(leaf_corpus))
  for case in cases {
    let actual = read(case.source)
    assert_eq(actual.length(), case.values.length())
    for i, expected in case.values {
      let (kind, value) = expected
      let form : Form = match kind {
        "Boolean" => Boolean(value == "true")
        "Null" => Null
        "Quoted" => Text(value)
        "Symbol" => Symbol(value)
        "Keyword" => Keyword(value)
        "Number" => {
          guard @json.parse(value) is Number(n, ..) else {
            fail("invalid test number")
          }
          Number(n)
        }
        _ => fail("unknown leaf kind")
      }
      assert_true(actual[i] == form, msg=value)
    }
  }
}
