///|
test "nominal receiver queries preserve the imported name and both projections" {
  let source =
    #|(import std/pair :as p)
    #|(trait Entry (type Key) (type Value) (read [Self] Value))
    #|(fn (get-value A B) [(xs (array/T (p/T A B)))] B (get (array/get xs 0) second))
    #|(impl Entry (array/T (p/T K V)) :params [K V] (type Key K) (type Value V) (read get-value))
    #|(fn main [] unit/T
    #|  (if (method Entry read (array/literal _ (p/make 3 true))) () (trap)))
  check_receiver_queries(source, [
    (2, 39, "(-> Self (type/of Entry Value Self))"),
    (4, 54, "K"),
    (4, 67, "V"),
    (4, 77, "(-> (array/T (p/T K V)) V)"),
    (6, 21, "(-> (array/T (p/T i32/T bool/T)) bool/T)"),
  ])
}

///|
test "nominal receiver overlap sees repeated parameters through aliases" {
  let prefix =
    #|(struct (Pair A B) [(x A) (y B)])
    #|(enum (Maybe A) (Some A) (None))
    #|(enum (Other A) (Some A) (None))
    #|(type/alias (Duo X) (Pair X X))
    #|(type/alias Cell (Maybe i32/T))
    #|(type/alias Slot (Nullable Cell))
    #|(trait Read (type Item))
  let first = "(impl Read (array/T (Duo A)) :params [A] (type Item A))"
  for
    (shape, params, overlap) in [
      ("(Pair X Y)", "X Y", true),
      ("(Pair (Maybe X) Cell)", "X", true),
      ("(Pair (Other X) Cell)", "X", false),
      ("(Pair (Nullable (Maybe X)) Slot)", "X", true),
      ("(Pair (Maybe X) Slot)", "X", false),
      ("(Pair (Nullable (Maybe X)) Cell)", "X", false),
      ("(Pair X (Maybe X))", "X", false),
      ("(Pair (array/T X) (array/T (Maybe X)))", "X", false),
      ("(Pair (Maybe X) (Maybe (array/T Y)))", "X Y", true),
      ("(Pair (Pair X Y) (Pair (array/T Y) (Maybe X)))", "X Y", false),
      ("(Pair (Pair X Y) (Pair (array/T Y) (Maybe i32/T)))", "X Y", true),
    ] {
    let second = "(impl Read (array/T " +
      shape +
      ") :params [" +
      params +
      "] (type Item X))"
    for rules in [first + second, second + first] {
      let forms = @dx.read(prefix + rules)
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        error,
        if overlap {
          Some(@dx.DuplicateImpl("Read", "array/T"))
        } else {
          None
        },
        msg=rules,
      )
    }
  }
}

///|
test "nominal receiver marker traits add no concrete layout" {
  let source =
    #|(struct (Pair K V) [(key K) (value V)])
    #|(enum (Maybe X) (None) (Some X))
    #|(trait Entries (type Value))
    #|(impl Entries (array/T (Pair K (Maybe V))) :params [K V] (type Value V))
    #|(trait Child :extends Entries)
    #|(impl Child (array/T (Pair K (Maybe V))) :params [K V])
  let main = "(fn main [] unit/T ())"
  for command in [true, false] {
    let plain = @dx.compile_source_with_loader(main, _ => "", command~)
    let marked = @dx.compile_source_with_loader(
      source + main,
      _ => "",
      command~,
    )
    assert_eq(marked, plain)
  }
}

///|
test "nominal receiver checks nested constructor arity and unused parameters" {
  let prefix =
    #|(struct (Pair K V) [])
    #|(type/alias (Ignore A) (Pair bool/T i32/T))
    #|(type/alias (Id A) A)
    #|(trait Items (type Item))
  for
    (pattern, expected) in [
      ("(Pair K)", @dx.WrongArity("Pair", 2)),
      (
        "(Ignore K)",
        @dx.InvalidAssociatedType(
          "expected receiver parameter 'K' in the pattern",
        ),
      ),
      ("(Nullable K)", @dx.ExpectedGCReference("K")),
      ("(Nullable (Id K))", @dx.ExpectedGCReference("K")),
      ("(Nullable i32/T)", @dx.ExpectedGCReference("i32/T")),
      ("(Nullable (Nullable (array/T K)))", @dx.ExpectedGCReference("Nullable")),
      ("(Nullable)", @dx.WrongArity("Nullable", 1)),
    ] {
    let forms = @dx.read(
      prefix +
      "(impl Items (array/T " +
      pattern +
      ") :params [K] (type Item K))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "nominal receiver requires the bound on the projected value only" {
  let prefix =
    #|(import std/pair :as p)
    #|(trait Flag (check [Self] bool/T))
    #|(fn identity [(b bool/T)] bool/T b)
    #|(impl Flag bool/T (check identity))
    #|(trait Check (valid [Self] bool/T))
    #|(fn (run K (V Flag)) [(entries (array/T (p/T K V)))] bool/T
    #|  (method Flag check (get (array/get entries 0) second)))
    #|(impl Check (array/T (p/T K V)) :params [K V] (valid run))
  for
    (fields, expected) in [
      ("text/T bool/T", None),
      ("bool/T text/T", Some(@dx.MissingImpl("Flag", "text/T"))),
    ] {
    let forms = @dx.read(
      prefix +
      "(fn test-items [(xs (array/T (p/T " +
      fields +
      ")))] bool/T (method Check valid xs))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, expected)
  }
}
