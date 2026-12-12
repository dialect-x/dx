///|
test "item equalities are checked even when the function ignores its argument" {
  let library =
    #|(trait Read (type Item))
    #|(fn (accept (T (Read (Item i32/T)))) [(x T)] unit/T ())
    #|(impl Read i32/T (type Item bool/T))
  for
    (body, column, message) in [
      (
        "(fn run [] unit/T (d/accept 0))", 20, "expected 'Item' of 'd/Read' to be i32/T, got bool/T",
      ),
      (
        "(fn (run (T d/Read)) [(x T)] unit/T (d/accept x))", 38, "expected 'Item' of 'd/Read' to be i32/T, got (type/of d/Read Item T)",
      ),
      (
        "(fn (run (T (d/Read (Item bool/T)))) [(x T)] unit/T (d/accept x))", 54,
        "expected 'Item' of 'd/Read' to be i32/T, got bool/T",
      ),
      (
        "(fn (run (T (d/Read (Other bool/T)))) [(x T)] unit/T ())", 22, "unknown associated type 'Other'",
      ),
      (
        "(fn (run (T (d/Read (Item bool/T) (Item bool/T)))) [(x T)] unit/T ())",
        36, "duplicate constraint on associated type 'Item'",
      ),
      (
        "(fn (run (T (d/Read (Item T)))) [(x T)] unit/T ())", 22, "associated type constraint requires a concrete type",
      ),
      (
        "(trait Use ((use (T d/Read)) [Self T] unit/T)) (fn (handle (X (d/Read (Item i32/T)))) [(n i32/T) (x X)] unit/T ()) (impl Use i32/T (use handle))",
        133, "implementation requires an additional constraint on associated type 'Item'",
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
    assert_eq(
      error,
      Some(@dx.AssociatedTypeAt("", 2, column, message)),
      msg=body,
    )
  }
}

///|
test "item equalities simplify projections and inferred results in their own scope" {
  let library =
    #|(trait Read (type Item) (read [Self] Item))
    #|(fn pick [(n i32/T)] i32/T n)
    #|(impl Read i32/T (type Item i32/T) (read pick))
  let source =
    #|(import lib :as d)
    #|(fn/private (take (T (d/Read (Item i32/T)))) [(x T)] _
    #|  (method d/Read read x))
    #|(fn (flag (T (d/Read (Item bool/T)))) [(x T)] (type/of d/Read Item T)
    #|  (method d/Read read x))
    #|(fn run [] i32/T (take 42))
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    for (line, column, expected) in [(2, 54, "i32/T"), (4, 63, "bool/T")] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => library,
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, wat)
    }
  }
}

///|
test "item equalities apply to method calls even with an unrestricted implementation" {
  let source =
    #|(import lib :as d)
    #|(trait Use ((use (T (d/Read (Item i32/T)))) [Self T] unit/T))
    #|(fn (handle X) [(n i32/T) (x X)] unit/T ())
    #|(impl Use i32/T (use handle))
    #|(fn (call (T d/Read)) [(x T)] unit/T (method Use use 0 x))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(source, _ => "(trait Read (type Item))"),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.AssociatedTypeAt(
        "", 5, 50, "expected 'Item' of 'd/Read' to be i32/T, got (type/of d/Read Item T)",
      ),
    ),
  )
}
