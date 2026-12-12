///|
test "associated types in inherited methods preserve signatures across imports" {
  let library =
    #|(import std/array)
    #|(trait Fold
    #|  ((fold A) [Self A (-> A Item A)] A)
    #|  (type Item)
    #|  (size [Self] i32/T :default count))
    #|(fn (count (T Fold)) [(xs T)] i32/T
    #|  (method Fold fold xs 0 (lambda [n _] (+ n 1))))
    #|(impl Fold array/T :params [E]
    #|  (type Item E)
    #|  (fold array/fold))
  let source =
    #|(import lib :as seq)
    #|(trait Count :extends seq/Fold)
    #|(impl Count array/T)
    #|(fn run [] i32/T
    #|  (let xs (array/literal _ 20 22)
    #|    (+ (method Count size xs)
    #|      (method Count fold xs 0 (lambda [s n] (+ s n))))))
    #|(fn main [] unit/T (if (= (run) 44) () (trap)))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    for
      (line, column, signature) in [
        (6, 22, "(-> (array/T i32/T) i32/T)"),
        (7, 21, "(-> (array/T i32/T) i32/T (-> i32/T i32/T i32/T) i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => library,
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [signature])
      assert_eq(queried, wat)
    }
  }
}

///|
test "associated types reject invalid declarations and unused implementations" {
  for
    (source, expected) in [
      (
        "(trait Read (type Item) (get [Self] Item)) (impl Read i32/T)",
        @dx.AssociatedTypeAt(
          "", 1, 45, "missing definition of associated type 'Item'",
        ),
      ),
      (
        "(trait Read (type Item)) (impl Read i32/T (type Item i32/T) (type Item bool/T))",
        @dx.AssociatedTypeAt(
          "", 1, 67, "duplicate definition of associated type 'Item'",
        ),
      ),
      (
        "(trait Read (type Item)) (impl Read i32/T (type Nope i32/T))",
        @dx.AssociatedTypeAt("", 1, 49, "unknown associated type 'Nope'"),
      ),
      (
        "(trait Read (type Item) (type Item))",
        @dx.AssociatedTypeAt("", 1, 31, "duplicate associated type 'Item'"),
      ),
      (
        "(trait Read (type Item)) (impl Read array/T :params [E F] (type Item E))",
        @dx.AssociatedTypeAt(
          "", 1, 27, "expected 1 receiver type parameter, got 2",
        ),
      ),
      (
        "(trait Read (type Item)) (impl Read array/T :params [E] (type Item X))",
        @dx.UnknownTypeAt("", 1, 68, "X"),
      ),
      (
        "(trait Read (type Item)) (impl Read i32/T (type Item bool/T)) (fn f [(a Item)] unit/T ())",
        @dx.UnknownTypeAt("", 1, 73, "Item"),
      ),
      (
        "(trait Read (type Item) (get [Self] Item)) (impl Read i32/T (type Item bool/T) (get bad)) (fn bad [(x i32/T)] i32/T x)",
        @dx.ImplSignatureAt(
          "",
          1,
          85,
          "Read",
          "get",
          "bad",
          @dx.ReturnType("bool/T", "i32/T"),
        ),
      ),
      (
        "(struct/private Hidden []) (trait Read (type Item)) (impl Read i32/T (type Item Hidden))",
        @dx.PrivateTypeInInterface("Hidden"),
      ),
      (
        "(trait Read (type Item)) (trait/view V :of Read :pack pack)",
        @dx.InvalidTraitObjectAt(
          "", 1, 14, "associated types cannot be packed into a trait object",
        ),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "associated types of independent bounded receivers stay distinct" {
  let source =
    #|(trait Read (type Item) (get [Self] Item) (set [Self Item] unit/T))
    #|(fn (transfer (T Read) (U Read)) [(x T) (y U)] unit/T
    #|  (method Read set x (method Read get y)))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt("", 3, 22, "set", 2, "(Read T Item)", "(Read U Item)"),
    ),
  )
}
