///|
test "receiver item constraints check imported sources and unused implementations" {
  let library =
    #|(trait Source (type Item))
    #|(impl Source array/T :params [A] (type Item A))
  let header =
    #|(import dep :as d)
    #|(trait Sink (type Item) ((copy (S (d/Source (Item Item)))) [Self S] unit/T))
    #|(struct (Box S) [(mut value S)])
  for
    (constraint, call, expected) in [
      (
        "i32/T",
        "",
        @dx.AssociatedTypeAt(
          "", 5, 43, "implementation requires an additional constraint on associated type 'Item'",
        ),
      ),
      (
        "A",
        "(fn run [] unit/T (method Sink copy (new Box 42) (array/literal _ false)))",
        @dx.AssociatedTypeAt(
          "", 6, 32, "expected 'Item' of 'd/Source' to be i32/T, got bool/T",
        ),
      ),
    ] {
    let body =
      $|(fn (write A (B (d/Source (Item \{constraint})))) [(x (Box A)) (y B)] unit/T ())
      #|(impl Sink Box :params [X] (type Item X) (copy write))
    let error = try {
      ignore(
        @dx.compile_source_with_loader(header + "\n" + body + "\n" + call, _ =>
          library),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "receiver item constraints carry Self through earlier projected bounds" {
  let source =
    #|(import dep :as d)
    #|(trait Sink
    #|  (type Item)
    #|  ((copy (S (d/Source (Item Item))) (T (d/Source (Item (type/of d/Source Item S))))) [Self S T] unit/T))
  let answers = []
  ignore(
    @dx.compile_source_with_loader(
      source,
      _ => "(trait Source (type Item))",
      type_at=(4, 60, fn(ty) { answers.push(ty) }),
    ),
  )
  assert_eq(answers, ["(type/of Sink Item Self)"])
  let bad =
    #|(trait Source (type Item))
    #|(trait Sink
    #|  (type Item)
    #|  ((copy (S (Source (Item Item))) X (T (Source (Item (type/of Source Item X))))) [Self S T X] unit/T))
  let error = try {
    ignore(@dx.compile_source_with_loader(bad, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.MissingImplAt("", 4, 70, "Item", "Source", "X", required_by=[])),
  )
}
