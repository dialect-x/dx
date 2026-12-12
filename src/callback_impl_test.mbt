///|
test "callback receiver queries preserve parameter order and resolve concrete signatures" {
  let source =
    #|(trait Invoke (type Input) (type Output) (run [Self Input] Output))
    #|(fn (first A B) [(xs (array/T (-> A B))) (x A)] B (apply (array/get xs 0) x))
    #|(impl Invoke (array/T (-> I O)) :params [I O] (type Input I) (type Output O) (run first))
    #|(fn main [] unit/T
    #|  (if (method Invoke run (array/literal (-> i32/T bool/T) (lambda [n] (> n 0))) 1) () (trap)))
  check_receiver_queries(source, [
    (3, 53, "I"),
    (3, 68, "O"),
    (3, 79, "(-> (array/T (-> I O)) I O)"),
    (5, 22, "(-> (array/T (-> i32/T bool/T)) i32/T bool/T)"),
  ])
}

///|
test "callback receiver overlap accounts for arity, aliases and finite substitutions" {
  let prefix =
    #|(type/alias (Endo A) (-> A A))
    #|(type/alias Same (-> bool/T bool/T))
    #|(type/alias Other (-> bool/T i32/T))
    #|(trait Read (type Item))
  let first = "(impl Read (array/T (Endo X)) :params [X] (type Item X))"
  for
    (shape, params, overlap) in [
      ("(-> X)", "X", false),
      ("(-> X X X)", "X", false),
      ("(-> X Y)", "X Y", true),
      ("(-> X Same)", "X", true),
      ("(-> X (-> X))", "X", false),
      ("(-> (-> X Y) (-> Y (array/T X)))", "X Y", false),
      ("(-> (-> X Y) (-> Y (array/T Z)))", "X Y Z", true),
      ("(-> (-> X X) Same)", "X", true),
      ("(-> (-> X X) Other)", "X", false),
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
test "callback receiver marker implementations add no runtime layouts" {
  let source =
    #|(trait Source (type Item))
    #|(impl Source (array/T (-> I O)) :params [I O] (type Item O))
    #|(trait Child :extends Source)
    #|(impl Child (array/T (-> I I)) :params [I])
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
test "callback receiver rejects unequal slots, native callbacks and malformed signatures" {
  let prefix =
    #|(trait Endo (type Item))
    #|(impl Endo (array/T (-> X X)) :params [X] (type Item X))
  for
    ty in [
      "(-> bool/T i32/T)", "(-> bool/T)", "(-> bool/T bool/T bool/T)", "(FnRef bool/T bool/T)",
    ] {
    let array = "(array/T " + ty + ")"
    let forms = @dx.read(
      prefix +
      "(fn bad [(xs " +
      array +
      ")] (type/of Endo Item " +
      array +
      ") true)",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.MissingImpl("Endo", array)), msg=ty)
  }
  let forms = @dx.read(
    prefix + "(impl Endo (array/T (->)) :params [X] (type Item X))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.InvalidFunction))
}

///|
test "callback receiver conflicts with exactly the matching concrete implementations" {
  let prefix =
    #|(type/alias Callback (-> i32/T i32/T))
    #|(trait Endo (type Item))
  let generic = "(impl Endo (array/T (-> A A)) :params [A] (type Item A))"
  for
    (ty, conflict) in [
      ("Callback", Some("(array/T (-> i32/T i32/T))")),
      ("(-> bool/T bool/T)", Some("(array/T (-> bool/T bool/T))")),
      ("(-> i32/T bool/T)", None),
      ("(-> i32/T)", None),
      ("(-> i32/T i32/T i32/T)", None),
      ("(FnRef i32/T i32/T)", None),
    ] {
    let concrete = "(impl Endo (array/T " + ty + ") (type Item i32/T))"
    for rules in [generic + concrete, concrete + generic] {
      let forms = @dx.read(prefix + rules)
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        error,
        conflict.map(name => @dx.DuplicateImpl("Endo", name)),
        msg=rules,
      )
    }
  }
}

///|
test "direct callable receiver queries preserve projected types and code" {
  let source =
    #|(type/alias (Handler A B) (-> A B))
    #|(trait Invoke (type Input) (type Output) (run [Self Input] Output))
    #|(fn (perform A B) [(f (Handler A B)) (x A)] B (trap))
    #|(impl Invoke (Handler I O) :params [I O] (type Input I) (type Output O) (run perform))
    #|(fn use [(f (Handler i32/T bool/T))] bool/T (method Invoke run f 42))
    #|(fn main [] unit/T ())
  for kind in ["->", "FnRef", "cont/T"] {
    check_receiver_queries(source.replace_all(old="->", new=kind), [
      (4, 48, "I"),
      (4, 63, "O"),
      (4, 74, "(-> (\{kind} I O) I O)"),
      (5, 60, "(-> (\{kind} i32/T bool/T) i32/T bool/T)"),
    ])
  }
}

///|
test "direct callable receiver overlap checks signatures in both declaration orders" {
  for kind in ["->", "FnRef", "cont/T"] {
    let prefix = "(type/alias (Endo A) (\{kind} A A))(trait Read (type Item))"
    let first = "(impl Read (Endo A) :params [A] (type Item A))"
    for
      (shape, conflict) in [
        ("(Endo bool/T)", Some("(\{kind} bool/T bool/T)")),
        ("(\{kind} X Y) :params [X Y]", Some(kind)),
        ("(\{kind} X) :params [X]", None),
        ("(\{kind} X X X) :params [X]", None),
        ("(\{kind} X (array/T X)) :params [X]", None),
        ("(\{kind} i32/T bool/T)", None),
        ("(\{kind} i32/T)", None),
      ] {
      let other = "(impl Read " + shape + " (type Item bool/T))"
      for rules in [first + other, other + first] {
        let forms = @dx.read(prefix + rules)
        let error = try {
          ignore(@dx.compile_wat(forms))
          None
        } catch {
          err => Some(err)
        }
        assert_eq(
          error,
          conflict.map(name => @dx.DuplicateImpl("Read", name)),
          msg=rules,
        )
      }
    }
  }
}

///|
test "direct callable receiver marker implementations add no layouts" {
  let source =
    #|(trait Source (type Item))
    #|(trait Child :extends Source)
    #|(impl Source (-> I O) :params [I O] (type Item O))
    #|(impl Child (-> I I) :params [I])
    #|(impl Source (FnRef I O) :params [I O] (type Item O))
    #|(impl Child (FnRef I I) :params [I])
    #|(impl Source (cont/T I O) :params [I O] (type Item O))
    #|(impl Child (cont/T I I) :params [I])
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
test "direct closure receiver requires equal slots and the same callable kind" {
  let prefix =
    #|(trait Endo (type Item))
    #|(impl Endo (-> A A) :params [A] (type Item A))
  for
    ty in [
      "(-> bool/T i32/T)", "(-> bool/T)", "(-> bool/T bool/T bool/T)", "(FnRef bool/T bool/T)",
      "(cont/T bool/T bool/T)",
    ] {
    let forms = @dx.read(
      prefix + "(fn bad [(f " + ty + ")] (type/of Endo Item " + ty + ") true)",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.MissingImpl("Endo", ty)), msg=ty)
  }
}
