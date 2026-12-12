///|
test "inherited items retain the declaring alias through a diamond and a generic callback" {
  let library =
    #|(trait Base (type Item))
    #|(impl Base i32/T (type Item bool/T))
  let source =
    #|(import dep :as d)
    #|(trait Child :extends Left Right
    #|  (type Other)
    #|  ((map A) [Self (-> Item Other A)] A))
    #|(trait Left :extends d/Base)
    #|(trait Right :extends d/Base)
    #|(impl Child i32/T (type Other i32/T) (map run-map))
    #|(impl Right i32/T)
    #|(impl Left i32/T)
    #|(fn (run-map A) [(x i32/T) (f (-> bool/T i32/T A))] A (f true x))
    #|(fn (read (T Child)) [(x T)] (type/of d/Base Item T)
    #|  (method Child map x (lambda [v _] v)))
    #|(fn main [] unit/T (if (read 0) () (trap)))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => library,
      command~,
      type_at=(12, 17, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [
      "(-> T (-> (type/of d/Base Item T) (type/of Child Other T) (type/of d/Base Item T)) (type/of d/Base Item T))",
    ])
    assert_eq(queried, wat)
  }
}

///|
test "inherited items require a unique declaration only when referenced" {
  let prefix =
    #|(trait A (type Item))
    #|(trait B (type Item))
  let unused = prefix + "\n(trait Child :extends A B (count [Self] i32/T))"
  ignore(@dx.compile_source_with_loader(unused, _ => ""))
  let source = prefix + "\n(trait Child :extends A B (read [Self] Item))"
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.AssociatedTypeAt("", 3, 40, "ambiguous associated type 'Item'")),
  )
}

///|
test "inherited items in a default method come from the parent implementation" {
  let source =
    #|(import dep :as d)
    #|(impl d/Child i32/T)
    #|(fn main [] unit/T (if (method d/Child read 0) () (trap)))
  let library =
    #|(trait Child :extends Parent (read [Self] Item :default fetch))
    #|(fn/private (fetch (T Parent)) [(x T)] (type/of Parent Item T)
    #|  (method Parent first x))
    #|(trait Parent (type Item) (first [Self] Item))
    #|(fn/private yes [(x i32/T)] bool/T true)
    #|(impl Parent i32/T (type Item bool/T) (first yes))
  ignore(@dx.compile_source_with_loader(source, _ => library, command=true))
}
