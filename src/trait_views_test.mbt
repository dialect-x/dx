///|
test "fixed trait views enforce every binding before packing" {
  let header = "(trait Read (type Item) (type Error) (get [Self] Item))\n"
  for
    (bound, column, message) in [
      (
        "(Read (Item i32/T))", 20, "missing definition of associated type 'Error'",
      ),
      (
        "(Read (Item i32/T) (Item bool/T))", 39, "duplicate constraint on associated type 'Item'",
      ),
      (
        "(Read (Item i32/T) (Error bool/T) (Other i32/T))", 54, "unknown associated type 'Other'",
      ),
    ] {
    let source = header + "(trait/view V :of " + bound + " :pack pack)"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.AssociatedTypeAt("", 2, column, message)))
  }
}

///|
test "fixed trait views still require safe object methods" {
  for
    (declaration, column, message) in [
      (
        "((apply A) [Self Item A] A)", 27, "generic methods cannot be packed into a trait object",
      ),
      (
        "(get [Self Item] Self)", 42, "Self is only allowed as the first object method parameter",
      ),
    ] {
    let source = "(trait Read (type Item) " +
      declaration +
      ")\n(trait/view V :of (Read (Item i32/T)) :pack pack)"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.InvalidTraitObjectAt("", 1, column, message)))
  }
}

///|
test "fixed trait views check imported receiver items even in unused code" {
  let library =
    #|(trait Source (type Item) (read [Self] Item))
    #|(fn (head A) [(xs (array/T A))] A (array/get xs 0))
    #|(impl Source array/T :params [E] (type Item E) (read head))
  let source =
    #|(import dep :as d)
    #|(trait/view IntSource :of (d/Source (Item i32/T)) :pack pack)
    #|(fn dead [] unit/T (do (pack (array/literal _ true)) ()))
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => library, command~))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(
        @dx.AssociatedTypeAt(
          "", 3, 25, "expected 'Item' of 'd/Source' to be i32/T, got bool/T",
        ),
      ),
    )
  }
}

///|
test "fixed trait views require a unique declaring trait for each item" {
  let source =
    #|(trait Base (type Item) (base [Self] Item))
    #|(trait Child :extends Base (type Item) (child [Self] Item))
    #|(trait/view V :of (Child (Item i32/T)) :pack pack)
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.AssociatedTypeAt(
        "", 3, 27, "multiple traits declare the packed associated type 'Item'",
      ),
    ),
  )
}

///|
let generic_source_view =
  #|(trait Source (type Item) (read [Self] Item))
  #|(trait/view (T E) :of (Source (Item E)) :pack of)
  #|(fn (head A) [(xs (array/T A))] A (array/get xs 0))
  #|(impl Source array/T :params [A] (type Item A) (read head))

///|
test "generic trait views keep imported item specializations distinct" {
  for
    (body, expected) in [
      (
        "(fn bad [] (v/T bool/T) (v/of (array/literal _ 42)))",
        @dx.FunctionResultTypeAt("", 2, 25, "(v/T bool/T)", "(v/T i32/T)"),
      ),
      (
        "(fn bad [] (v/T bool/T) ((v/of bool/T _) (array/literal _ 42)))",
        @dx.AssociatedTypeAt(
          "", 2, 27, "expected 'Item' of 'v/Source' to be bool/T, got i32/T",
        ),
      ),
      (
        "(fn bad [] unit/T (do (array/literal _ (v/of (array/literal _ true)) (v/of (array/literal _ 42))) ()))",
        @dx.ArrayElementTypeAt("", 2, 70, 2, "(v/T bool/T)", "(v/T i32/T)"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import dep :as v)\n" + body, _ =>
          generic_source_view),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "generic trait views preserve symbolic and concrete types through an imported pack function" {
  let source =
    #|(import dep :as v)
    #|(fn (wrap E (T (v/Source (Item E)))) [(x T)] (v/T E) (v/of x))
    #|(fn main [] unit/T
    #|  (let/* [(x (wrap (array/literal _ 42)))
    #|    (y (v/of (array/literal _ true)))]
    #|    (if (and (= (method v/Source read x) 42) (method v/Source read y)) () (trap))))
  for command in [true, false] {
    let wat = @dx.compile_source_with_loader(
      source,
      _ => generic_source_view,
      command~,
    )
    for
      (line, col, expected) in [
        (2, 55, "(-> T (v/T E))"),
        (4, 15, "(-> (array/T i32/T) (v/T i32/T))"),
        (5, 10, "(-> (array/T bool/T) (v/T bool/T))"),
        (6, 34, "(-> (v/T i32/T) i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => generic_source_view,
        command~,
        type_at=(line, col, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, wat)
    }
  }
}

///|
test "generic trait views reject ambiguous receiver parameter names" {
  for (params, column) in [("E E", 21), ("Self", 19), ("_", 19), ("i32/T", 19)] {
    let source =
      #|(trait Source (type Item))
      $|(trait/view (View \{params}) :of (Source (Item E)) :pack pack)
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(
        @dx.AssociatedTypeAt(
          "", 2, column, "expected a distinct receiver type parameter",
        ),
      ),
    )
  }
}

///|
test "a generated view keeps the original trait method query generic" {
  let source =
    #|(trait Read (type Item) (get [Self] Item))
    #|(trait/view (View E) :of (Read (Item E)) :pack pack)
  let answers = []
  let wat = @dx.compile_source_with_loader(source, _ => "")
  let queried = @dx.compile_source_with_loader(
    source,
    _ => "",
    type_at=(1, 26, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["(-> Self (type/of Read Item Self))"])
  assert_eq(queried, wat)
}
