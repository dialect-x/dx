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
      @dx.ArgumentTypeAt(
        "", 3, 22, "set", 2, "(type/of Read Item T)", "(type/of Read Item U)",
      ),
    ),
  )
}

///|
let projection_library =
  #|(trait Read (type Item) (get [Self] Item))
  #|(trait First :extends Read)
  #|(fn (read E) [(xs (array/T E))] E (array/get xs 0))
  #|(impl Read array/T :params [E] (type Item E) (get read))
  #|(impl First array/T)

///|
test "trait definitions separate inherited contracts from the written trait" {
  let source =
    #|(import lib :as r)
    #|(fn (head (T r/First)) [(xs T)] (type/of r/First Item T)
    #|  (method r/First get xs))
    #|(trait Child :extends r/First (copy [Self Item] Item))
  let session = @dx.CompileSession::new()
  let plain = @dx.compile_source_with_loader(source, _ => projection_library)
  for
    (line, column, row, col) in [
      (2, 14, 2, 8),
      (2, 42, 2, 8),
      (2, 50, 1, 19),
      (3, 11, 2, 8),
      (3, 19, 1, 26),
      (4, 23, 2, 8),
      (4, 43, 1, 19),
      (4, 49, 1, 19),
    ] {
    let locations = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => projection_library,
      session~,
      definition_at=(
        line,
        column,
        fn(owner, l, c) { locations.push((owner, l, c)) },
      ),
    )
    assert_eq(locations, [("lib", row, col)], msg="\{line}:\{column}")
    assert_eq(wat, plain)
  }
}

///|
test "associated types preserve declaring trait aliases and structural private results" {
  let source =
    #|(import lib :as r)
    #|(fn (head (T r/First)) [(xs T)] (type/of r/First Item T)
    #|  (method r/Read get xs))
    #|(fn/private (pick (T r/First)) [(xs T)] _ (head xs))
    #|(fn/private (wrap (T r/First)) [(xs T)] _ (lambda [] (array/literal _ (pick xs))))
    #|(fn run [] bool/T (array/get (apply (wrap (array/literal _ true))) 0))
    #|(fn main [] unit/T (if (run) () (trap)))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(
      source,
      _ => projection_library,
      command~,
    )
    for
      (line, column, signature) in [
        (2, 6, "(-> T (type/of r/Read Item T))"),
        (2, 34, "(type/of r/Read Item T)"),
        (2, 50, "(type/of r/Read Item T)"),
        (4, 41, "(type/of r/Read Item T)"),
        (5, 41, "(-> (array/T (type/of r/Read Item T)))"),
        (6, 38, "(-> (array/T bool/T) (-> (array/T bool/T)))"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => projection_library,
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [signature])
      assert_eq(queried, wat)
    }
  }
}

///|
test "associated types check receiver obligations and recheck nested projected inputs" {
  for
    (source, expected) in [
      (
        "(import lib :as r) (fn (f T) [(xs T)] (type/of r/First Item T) (trap))",
        @dx.MissingImplAt("", 1, 56, "Item", "r/First", "T", required_by=[]),
      ),
      (
        "(import lib :as r) (fn (f (T r/First)) [(xs T)] (type/of r/First Nope T) (trap))",
        @dx.AssociatedTypeAt("", 1, 66, "unknown associated type 'Nope'"),
      ),
      (
        "(import lib :as r) (fn f [] (type/of r/First Item i32/T) (trap))",
        @dx.MissingImplAt("", 1, 46, "Item", "r/First", "i32/T", required_by=[]),
      ),
      (
        "(import lib :as r) (fn (f (T r/First)) [(x (type/of r/First Item T))] unit/T ()) (fn g [] unit/T (f true))",
        @dx.CannotInferTypeArgumentAt("", 1, 99, "f", "T"),
      ),
      (
        "(import lib :as r) (fn (f (T r/First)) [(x (-> (type/of r/First Item T) T))] unit/T ()) (fn g [] unit/T (f (lambda [(x bool/T)] (array/literal _ 42))))",
        @dx.ArgumentTypeAt(
          "", 1, 108, "f", 1, "(-> i32/T (array/T i32/T))", "(-> bool/T (array/T i32/T))",
        ),
      ),
      (
        "(import lib :as r) (fn (f (T r/First)) [(x (array/T (type/of r/First Item T))) (xs T)] unit/T ()) (fn g [] unit/T (f (array/literal _ true) (array/literal _ 42)))",
        @dx.ArrayElementTypeAt("", 1, 135, 1, "i32/T", "bool/T"),
      ),
      (
        "(import lib :as r) (fn (f (T r/First)) [(x (-> (type/of r/First Item T))) (xs T)] unit/T ()) (fn g [] unit/T (f (lambda [] true) (array/literal _ 42)))",
        @dx.LambdaResultTypeAt("", 1, 124, "i32/T", "bool/T"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => projection_library))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}
