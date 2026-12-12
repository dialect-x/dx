///|
test "fixed receiver implementation queries project the remaining argument without changing code" {
  let source =
    #|(struct (Box K V) [(key K) (value V)])
    #|(trait Read (type Item) (read [Self] Item))
    #|(fn (load A) [(box (Box text/T A))] A (get box value))
    #|(impl Read (Box text/T V) :params [V] (type Item V) (read load))
    #|(fn main [] unit/T
    #|  (if (method Read read (new Box "flag" true)) () (trap)))
  check_receiver_queries(source, [
    (2, 26, "(-> Self (type/of Read Item Self))"),
    (4, 47, "V"),
    (4, 54, "(-> (Box text/T V) V)"),
    (6, 20, "(-> (Box text/T bool/T) bool/T)"),
  ])
}

///|
fn check_receiver_queries(
  source : String,
  queries : Array[(Int32, Int32, String)],
) -> Unit raise {
  for command in [true, false] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    for (line, col, expected) in queries {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, col, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, wat)
    }
  }
}

///|
test "fixed receiver implementations reject overlap in either order" {
  let prefix =
    #|(struct (Box K V) [(key K) (value V)])
    #|(trait Read (type Item))
  let left = "(impl Read (Box text/T V) :params [V] (type Item V))"
  for
    (right, target) in [
      ("(impl Read (Box text/T A) :params [A] (type Item A))", "Box"),
      ("(impl Read (Box K bool/T) :params [K] (type Item K))", "Box"),
      ("(impl Read Box :params [K V] (type Item V))", "Box"),
      (
        "(impl Read (Box text/T bool/T) (type Item bool/T))", "(Box text/T bool/T)",
      ),
    ] {
    for pair in [left + right, right + left] {
      let forms = @dx.read(prefix + pair)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(err, Some(@dx.DuplicateImpl("Read", target)), msg=pair)
    }
  }
}

///|
test "fixed receiver implementations require matching keys and nested value bounds" {
  let prefix = "(import std/json) (import std/map) (struct Token []) "
  for
    (source, trait_name, ty) in [
      (
        "(fn bad [(m (map/T i32/T bool/T))] json/T (json/of m))", "Encode", "(map/T i32/T bool/T)",
      ),
      (
        "(fn bad [(m (map/T text/T (array/T Token)))] json/T (json/of m))", "Encode",
        "Token",
      ),
      (
        "(fn bad [(m json/T)] (map/T bool/T i32/T) (match ((json/decode (map/T bool/T i32/T)) m) ((Ok v) v) (_ (trap))))",
        "Decode", "(map/T bool/T i32/T)",
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(err, Some(@dx.MissingImpl("std/json/" + trait_name, ty)))
  }
}

///|
test "fixed receiver parameters first appear in order" {
  let prefix =
    #|(struct (Box K V) [(key K) (value V)])
    #|(trait Read (type Item))
  for
    (pattern, message) in [
      (
        "(Box B A) :params [A B]", "receiver parameters must first appear in :params order",
      ),
      (
        "(Box text/T i32/T) :params [A]", "expected receiver parameter 'A' in the pattern",
      ),
      (
        "(Box (Nullable A) A) :params [A]", "receiver parameters can only be nested in arrays, structs, enums, ordinary functions, FnRef or cont/T signatures",
      ),
    ] {
    let forms = @dx.read(prefix + "(impl Read " + pattern + " (type Item A))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(err, Some(@dx.InvalidAssociatedType(message)))
  }
}

///|
test "fixed receiver parent obligations apply to the corresponding argument" {
  let prefix =
    #|(struct (Box K V) [(key K) (value V)])
    #|(trait Valid (check [Self] bool/T))
    #|(trait Checked :extends Valid)
    #|(fn (check (K Valid) V) [(x (Box K V))] bool/T true)
    #|(impl Valid Box (check check))
  for
    (pattern, missing) in [
      ("(Box text/T A)", "text/T"),
      ("(Box A text/T)", "A"),
    ] {
    let forms = @dx.read(prefix + "(impl Checked " + pattern + " :params [A])")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(err, Some(@dx.MissingImpl("Valid", missing)))
  }
}
