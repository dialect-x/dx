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
