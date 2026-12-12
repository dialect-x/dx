///|
let source_library =
  #|(trait Source (type Item) (read [Self] Item))
  #|(fn (first A) [(xs (array/T A))] A (array/get xs 0))
  #|(impl Source array/T :params [A] (type Item A) (read first))
  #|(fn (read-value E (T (Source (Item E)))) [(x T)] E
  #|  (method Source read x))
  #|(fn (accept E (T (Source (Item E)))) [(xs T) (v E)] unit/T ())
  #|(fn (accept-first E (T (Source (Item E)))) [(v E) (xs T)] unit/T ())
  #|(fn (make E (T (Source (Item E)))) [(v E)] T (trap))

///|
test "item inference checks independent evidence and never guesses a receiver" {
  for
    (body, expected) in [
      (
        "(fn run [] unit/T (d/accept (array/literal _ true) 1))",
        @dx.ArgumentTypeAt("", 2, 52, "d/accept", 2, "bool/T", "i32/T"),
      ),
      (
        "(fn run [] unit/T (d/accept-first 1 (array/literal _ true)))",
        @dx.AssociatedTypeAt(
          "", 2, 20, "expected 'Item' of 'd/Source' to be i32/T, got bool/T",
        ),
      ),
      (
        "(fn run [] bool/T ((d/read-value bool/T _) (array/literal _ 42)))",
        @dx.AssociatedTypeAt(
          "", 2, 21, "expected 'Item' of 'd/Source' to be bool/T, got i32/T",
        ),
      ),
      (
        "(fn run [] unit/T (do (d/make 42) ()))",
        @dx.CannotInferTypeArgumentAt("", 2, 24, "d/make", "T"),
      ),
      (
        "(fn run [] unit/T (do (d/read-value 42) ()))",
        @dx.MissingImplAt("", 2, 24, "d/read-value", "d/Source", "i32/T", required_by=[]),
      ),
      (
        "(fn (run (T (d/Source (Item E))) E) [(x T)] unit/T ())",
        @dx.AssociatedTypeAt(
          "", 2, 29, "associated type constraint requires an earlier type parameter",
        ),
      ),
      (
        "(trait Use ((use E (T d/Source)) [Self T E] unit/T)) (fn (handle X (Y (d/Source (Item X)))) [(n i32/T) (y Y) (v X)] unit/T ()) (impl Use i32/T (use handle))",
        @dx.AssociatedTypeAt(
          "", 2, 145, "implementation requires an additional constraint on associated type 'Item'",
        ),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import lib :as d)\n" + body, _ =>
          source_library),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "item inference supplies callback inputs from result context and preserves private projections" {
  let source =
    #|(import lib :as d)
    #|(fn (factory E (T (d/Source (Item E)))) [(f (-> E E))] T (trap))
    #|(fn build [] (array/T i32/T) (factory (lambda [x] (+ x 1))))
    #|(fn/private (wrap (T d/Source)) [(xs T)] _ (d/read-value xs))
    #|(fn run [] bool/T (wrap (array/literal _ true)))
    #|(fn main [] unit/T (if (run) () (trap)))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(
      source,
      _ => source_library,
      command~,
    )
    for
      (line, column, expected) in [
        (3, 31, "(-> (-> i32/T i32/T) (array/T i32/T))"),
        (4, 42, "(type/of d/Source Item T)"),
        (5, 20, "(-> (array/T bool/T) bool/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => source_library,
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg=line.to_string())
      assert_eq(queried, wat)
    }
  }
}

///|
test "compound item inference checks shapes, earlier binders and explicit elements" {
  let library = source_library +
    "\n(fn (head E (T (Source (Item (array/T E))))) [(x T)] E (array/get (method Source read x) 0))"
  for
    (body, expected) in [
      (
        "(fn run [] unit/T (do (d/head (array/literal _ 42)) ()))",
        @dx.AssociatedTypeAt(
          "", 2, 24, "expected 'Item' of 'd/Source' to be (array/T E), got i32/T",
        ),
      ),
      (
        "(fn run [] unit/T (do ((d/head bool/T _) (array/literal _ (array/literal _ 42))) ()))",
        @dx.AssociatedTypeAt(
          "", 2, 25, "expected 'Item' of 'd/Source' to be (array/T bool/T), got (array/T i32/T)",
        ),
      ),
      (
        "(fn (f (T (d/Source (Item (array/T E)))) E) [(x T)] unit/T ())",
        @dx.AssociatedTypeAt(
          "", 2, 36, "associated type constraint requires an earlier type parameter",
        ),
      ),
      (
        "(trait Foo ((foo E (T (d/Source (Item (Bogus E))))) [Self T] unit/T))",
        @dx.UnknownTypeAt("", 2, 40, "Bogus"),
      ),
      (
        "(fn (f E (T (d/Source (Item (-> E E))))) [(x T)] unit/T ()) (fn run [] unit/T (f (array/literal _ (lambda [(n i32/T)] bool/T true))))",
        @dx.AssociatedTypeAt(
          "", 2, 80, "expected 'Item' of 'd/Source' to be (-> E E), got (-> i32/T bool/T)",
        ),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import lib :as d)\n" + body, _ =>
          library),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}
