///|
test "partial lambda inputs preserve independent symbolic types and generated code" {
  let source =
    #|(import std/pair)
    #|(fn (pick A) [(a A)] A
    #|  (apply (lambda [([ok x] (pair/T _ _)) (y _)] (if ok x y))
    #|    (pair/make true a) a))
    #|(fn main [] unit/T (do (pick 42) (pick false) ()))
  let explicit = source
    .replace(old="(pair/T _ _)", new="(pair/T bool/T A)")
    .replace(old="(y _)", new="(y A)")
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (column, expected) in [(35, "bool/T"), (37, "A"), (44, "A")] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(got, wat)
    }
  }
}

///|
test "partial lambda inputs report unresolved or conflicting components" {
  let prefix = "(import std/option) (import std/pair)\n(fn run [] unit/T "
  for
    (body, expected) in [
      (
        "(let f (lambda [(x (option/T _))] x) ())",
        @dx.CannotInferLambdaInputAt("", 2, 48),
      ),
      (
        "(apply (lambda [(_ (array/T _))] ()) (array/literal _))",
        @dx.CannotInferLambdaInputAt("", 2, 47),
      ),
      (
        "(apply (lambda [(_ (option/T _))] ()) (variant _ None))",
        @dx.CannotInferLambdaInputAt("", 2, 48),
      ),
      (
        "(apply (lambda [(_ (option/T _))] ()) (trap))",
        @dx.CannotInferLambdaInputAt("", 2, 48),
      ),
      (
        "(apply (lambda [(_ (pair/T _ bool/T))] ()) (pair/make true 1))",
        @dx.TypeArgumentMismatchAt("", 2, 48, "bool/T", "bool/T", "i32/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          prefix + body + ")",
          _ => "",
          emit_wat=false,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "immediate local lambda queries keep the signature without changing emitted code" {
  let source =
    #|(fn answer [] i32/T
    #|  (let add (lambda [x] (+ x 1))
    #|    (add 41)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, ty) in [
        (2, 8, "(-> i32/T i32/T)"),
        (2, 21, "i32/T"),
        (3, 6, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty])
      assert_eq(wat, plain)
    }
  }
}

///|
test "immediate local lambda conflicts point at the supplied argument" {
  for
    (call, name, column) in [
      ("(f 1 false)", "f", 61),
      ("(apply f 1 false)", "apply", 67),
    ] {
    let source = "(fn test-call [] i32/T (let f (lambda [x (y i32/T)] x) " +
      call +
      "))"
    let actual = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      actual,
      Some(@dx.ArgumentTypeAt("", 1, column, name, 2, "i32/T", "bool/T")),
    )
  }
}

///|
test "local lambda needs independent input evidence" {
  for
    body in [
      "(let run (lambda [(f (-> bool/T bool/T))] (do (f true) (f false))) 0)", "(let run (lambda [] (let f (lambda [(x bool/T)] x) (do (f true) (f false)))) 0)",
      "(let v 1 (let run (lambda [v] (do (f v) (f v))) 0))", "(let f (lambda [(x bool/T)] x) (do (f true) (f false)))",
      "(apply f f)", "(let f 1 f)", "(f (trap))", "(f (lambda [] f))", "(let run (lambda [] (apply f f)) (run))",
      "(let f (lambda [(n i32/T)] n) (f 1))", "(let g f (let g (lambda [(x i32/T)] x) (do (g 1) (g 2))))",
      "(let g f (let run (lambda [] (g f)) (run)))", "(let g f (let g (lambda [(x i32/T)] x) (g 1)))",
      "(do (f (do (return 7) 41)) 0)", "(do (f (if true (trap) (return 7))) 0)",
      "(let if f (if true 1 0))",
    ] {
    let forms = @dx.read(
      "(struct Box [(f i32/T)]) (fn run [] i32/T (let f (lambda [x] (do x)) " +
      body +
      "))",
    )
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(@dx.CannotInfer("x")), msg=body)
  }
}

///|
test "local arguments use branch and sequence results in both call forms" {
  for
    input in [
      "(if flag 41 0)", "(if/likely flag (return 7) 41)", "(if/unlikely flag 41 (trap))",
      "(select 41 0 flag)", "(do () (let step 41 step))", "(let/* [(n 41) (saved n) (n false)] (do n saved))",
      "(match flag (true 41) (false 0))", "(if flag (let x (return 7) false) 41)",
      "(id (if flag 41 0))",
    ] {
    for op in ["step", "apply step"] {
      let source =
        $|(fn (id A) [(x A)] A x)
        $|(fn answer [(flag bool/T)] i32/T
        $|  (let step (lambda [n] (+ n 1))
        $|    (+ 0 (\{op} \{input}))))
        $|(export "compute" answer)
        $|(fn main [] unit/T ())
      let explicit = source.replace(old="[n]", new="[(n i32/T)]")
      for command in [false, true] {
        let types = []
        let got = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(3, 22, fn(t) { types.push(t) }),
        )
        assert_eq(types, ["i32/T"], msg=input)
        assert_eq(
          got,
          @dx.compile_source_with_loader(explicit, _ => "", command~),
          msg=input,
        )
      }
    }
  }
}

///|
test "local arguments preserve branch and shorthand field diagnostics" {
  for
    (body, expected) in [
      (
        "(+ (f (if true 1 false)) 1)",
        @dx.ArgumentTypeAt("", 1, 82, "if", 3, "i32/T", "bool/T"),
      ),
      (
        "(+ (apply f (select 1 false true)) 1)",
        @dx.ArgumentTypeAt("", 1, 87, "select", 2, "i32/T", "bool/T"),
      ),
      (
        "(f (new Box {:f}))",
        @dx.FieldTypeAt("", 1, 78, "Box", "f", "i32/T", "(-> Box Box)"),
      ),
      (
        "(let g f (let h g (h (new Box {:f}))))",
        @dx.FieldTypeAt("", 1, 96, "Box", "f", "i32/T", "(-> Box Box)"),
      ),
    ] {
    let source =
      $|(struct Box [(f i32/T)]) (fn run [] i32/T (let f (lambda [x] x) \{body}))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "special form aliases cannot provide repeated call evidence" {
  let forms = @dx.read(
    (
      #|(fn run [] i32/T
      #|  (let/* [(pick (lambda [x y z] z))
      #|    (if pick)]
      #|    (+ (if true 1 0) (if false 1 0))))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.CannotInfer("x")))
}

///|
test "immediate local lambda cannot take arguments from a special form" {
  for name in ["if", "if/likely", "if/unlikely", "select"] {
    let forms = @dx.read(
      (
        $|(fn run [] i32/T (let \{name} (lambda [x y z] z) (\{name} true 42 0)))
      ),
    )
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(@dx.CannotInfer("x")), msg=name)
  }
}

///|
test "partial local lambda bindings expose each symbolic hole and preserve code" {
  let source =
    #|(import std/pair)
    #|(fn (pick A) [(a A)] A
    #|  (let (f (-> (pair/T _ _) _))
    #|    (lambda [[ok x]] (if ok x a))
    #|    (f (pair/make true a))))
    #|(fn main [] unit/T (do (pick 1) (pick false) ()))
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 9, "(-> (pair/T bool/T A) A)"),
        (3, 23, "bool/T"),
        (3, 25, "A"),
        (3, 28, "A"),
        (5, 6, "(-> (pair/T bool/T A) A)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(wat, plain)
    }
  }
}

///|
test "partial local lambda bindings keep fixed parts and reject missing evidence" {
  for
    (expr, expected) in [
      (
        "(let (f (-> _ bool/T i32/T)) (lambda [x (b i32/T)] x) (f 1 2))",
        @dx.TypeArgumentMismatchAt("", 1, 32, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(let (f (-> _ bool/T)) (lambda [x] i32/T x) (f 1))",
        @dx.TypeArgumentMismatchAt("", 1, 32, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(let (f (-> _ i32/T)) (lambda [x] 42) (f (trap)))",
        @dx.CannotInferAnnotationAt("", 1, 30, Some("f")),
      ),
      (
        "(let (f (-> _ i32/T)) (lambda [x] x) (f (f 42)))",
        @dx.CannotInferLambdaParameterAt("", 1, 49, "x"),
      ),
    ] {
    let actual = try {
      ignore(
        @dx.compile_source_with_loader(
          "(fn run [] i32/T " + expr + ")",
          _ => "",
          emit_wat=false,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected))
  }
}

///|
test "partial local lambda bindings reject a phantom alias parameter" {
  let source =
    #|(type/alias (Fn A B) (-> A A))
    #|(fn run [] i32/T
    #|  (let (pass (Fn _ _)) (lambda [x] x) (pass 42)))
  let actual = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(actual, Some(@dx.CannotInferAnnotationAt("", 3, 20, Some("pass"))))
}

///|
test "partial ascriptions on immediate lambdas retain the ascription token" {
  let source =
    #|(fn run [] i32/T
    #|  (apply (as (-> _ i32/T) (lambda [x] 42)) 1))
  let answers = []
  let plain = @dx.compile_source_with_loader(source, _ => "")
  let queried = @dx.compile_source_with_loader(
    source,
    _ => "",
    type_at=(2, 18, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["i32/T"])
  assert_eq(queried, plain)
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        source.replace(old=" 1))", new=" (trap)))"),
        _ => "",
        emit_wat=false,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.CannotInferAnnotationAt("", 2, 18, None)))
}

///|
test "local lambda across bindings checks the definition and call in distinct scopes" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(base 42)
    #|      (pick (lambda [x] (if x base 0)))
    #|      (base true)]
    #|    (pick base)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> bool/T i32/T)"),
        (3, 22, "bool/T"),
        (3, 31, "i32/T"),
        (5, 6, "(-> bool/T i32/T)"),
        (5, 11, "bool/T"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [expected], msg="\{line}:\{column}")
      assert_eq(wat, plain)
    }
  }
}

///|
test "local lambda across bindings uses partial annotations and later generic arguments" {
  let source =
    #|(import std/pair)
    #|(fn (pick A) [(a A)] A
    #|  (let (f (-> (pair/T _ _) _))
    #|    (lambda [[ok x]] (if ok x a))
    #|    (let arg (pair/make true a)
    #|      (apply f arg))))
    #|(fn main [] unit/T (do (pick 1) (pick false) ()))
  for command in [false, true] {
    for (column, expected) in [(23, "bool/T"), (25, "A"), (28, "A")] {
      let answers = []
      ignore(
        @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(3, column, fn(t) { answers.push(t) }),
        ),
      )
      assert_eq(answers, [expected])
    }
  }
}

///|
test "single use lambda aliases expose one signature at every name" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(base 42)
    #|    (pick (lambda [x] (if x base 0)))
    #|    (step pick)
    #|    (base true)
    #|    (run step)]
    #|    (apply run base)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for (line, column) in [(3, 6), (4, 6), (4, 11), (6, 6), (6, 10), (7, 12)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["(-> bool/T i32/T)"])
      assert_eq(wat, plain)
    }
  }
}

///|
test "single use lambda aliases report arguments at the written call" {
  for
    (body, name, column) in [
      ("(run 42 false)", "run", 13),
      ("(apply run 42 false)", "apply", 19),
    ] {
    let source =
      $|(fn answer [] i32/T
      $|  (let/* [(f (lambda [x (y i32/T)] x))
      $|    (run f)]
      $|    \{body}))
    let actual = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      actual,
      Some(@dx.ArgumentTypeAt("", 4, column, name, 2, "i32/T", "bool/T")),
    )
  }
}

///|
test "annotated lambda aliases expose generic holes at their original locations" {
  let source =
    #|(type/alias (Flip B A) (-> A B))
    #|(fn (pick A) [(a A)] A
    #|  (let/* [(keep (lambda [x] (if x a a)))
    #|    ((step (Flip _ bool/T)) keep)
    #|    ((run (-> _ _)) step)]
    #|    (apply run true)))
    #|(fn main [] unit/T (do (pick 1) (pick false) ()))
  let plain = source
    .replace(old="(step (Flip _ bool/T))", new="step")
    .replace(old="(run (-> _ _))", new="run")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(plain, _ => "", command~)
    for
      (line, column, ty) in [
        (4, 7, "(-> bool/T A)"),
        (4, 18, "A"),
        (5, 7, "(-> bool/T A)"),
        (5, 15, "bool/T"),
        (5, 17, "A"),
      ] {
      let answers = []
      let result = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty])
      assert_eq(result, expected)
    }
  }
}

///|
test "annotated lambda aliases check every written constraint" {
  for (slot, column) in [("(-> _ bool/T)", 17), ("(-> i32/T bool/T)", 21)] {
    let source =
      $|(fn answer [] i32/T
      $|  (let/* [(f (lambda [x] x))
      $|    ((step (-> _ i32/T)) f)
      $|    ((run \{slot}) step)]
      $|    (run 41)))
    let actual = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      actual,
      Some(
        @dx.TypeArgumentMismatchAt("", 4, column, "bool/T", "bool/T", "i32/T"),
      ),
    )
  }
}

///|
test "annotated lambda aliases preserve missing and phantom inputs" {
  for
    (slot, arg, column) in [
      ("(-> _ i32/T)", "(trap)", 15),
      ("(Phantom _ _)", "42", 22),
    ] {
    let source =
      $|(type/alias (Phantom A B) (-> A A))
      $|(fn answer [] i32/T
      $|  (let/* [(f (lambda [x] x))
      $|    ((run \{slot}) f)]
      $|    (run \{arg})))
    let actual = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      actual,
      Some(@dx.CannotInferAnnotationAt("", 4, column, Some("run"))),
    )
  }
}

///|
test "annotated lambda aliases locate the wrong arity at the alias" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(f (lambda [x] x))
    #|    ((run (-> _ _ _)) f)]
    #|    (run 42)))
  let actual = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(actual, Some(@dx.LambdaArityAt("", 3, 7, 2, 1)))
}

///|
test "a fixed callback parameter supplies a local lambda signature" {
  let source =
    #|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T
    #|  (action n))
    #|(fn answer [] i32/T
    #|  (let add (lambda [x] (+ x 1))
    #|    (invoke add 41)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  let explicit = source.replace(old="[x]", new="[(x i32/T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for
      (line, column, ty) in [
        (4, 8, "(-> i32/T i32/T)"),
        (4, 21, "i32/T"),
        (5, 13, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty])
      assert_eq(wat, expected)
    }
  }
}

///|
test "one named receiver determines a captured callback signature" {
  for
    body in [
      "(let run (lambda [] (invoke step)) (run))", "(let run (lambda [(n i32/T)] (through step n)) (run 41))",
      "(let other step (invoke step))", "(select (invoke step) 0 true)", "(select 0 (invoke step) false)",
      "(select 42 0 (= (invoke step) 42))", "(let next step (let run (lambda [] (through next 41)) (run)))",
    ] {
    let source =
      $|(fn invoke [(f (-> i32/T i32/T))] i32/T (f 41))
      $|(fn (through A) [(f (-> A A)) (n A)] A (f n))
      $|(fn answer [] i32/T
      $|  (let step (lambda [x] (+ x 1))
      $|    \{body}))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(4, 8, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T i32/T)"], msg=body)
      assert_eq(
        got,
        @dx.compile_source_with_loader(explicit, _ => "", command~),
        msg=body,
      )
    }
  }
}

///|
test "a known callback input exposes the conflicting second argument" {
  let source =
    #|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))
    #|(fn answer [] i32/T (let f (lambda [x] x)
    #|    (invoke f f)))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt("", 3, 15, "invoke", 2, "i32/T", "(-> i32/T i32/T)"),
    ),
  )
}

///|
test "local receivers supply the visible callback type in both binding orders" {
  let receiver = "(lambda [(action (-> bool/T bool/T)) (n bool/T)] (if (action n) 42 0))"
  for
    body in [
      "(let f (lambda [x] x) (apply " + receiver + " f true))",
      "(let f (lambda [x] x) (let invoke " +
      receiver +
      " (+ (invoke f true) (invoke f false))))",
      "(let invoke " +
      receiver +
      " (let f (lambda [x] x) (apply invoke f true)))",
      "(let f (lambda [x] x) (let invoke " +
      receiver +
      " (let use invoke (apply use f true))))",
      "(let f (lambda [x] x) (let (invoke (-> (-> bool/T bool/T) bool/T i32/T)) " +
      receiver +
      " (invoke f true)))",
    ] {
    let source =
      $|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))
      $|(fn answer [] i32/T
      $|  \{body})
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(old="[x]", new="[(x bool/T)]")
    for command in [false, true] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, body.find("let f").unwrap() + 7, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> bool/T bool/T)"], msg=body)
      assert_eq(
        got,
        @dx.compile_source_with_loader(explicit, _ => "", command~),
        msg=body,
      )
    }
  }
}

///|
test "indexed named callbacks follow written labels before fixing inputs" {
  let source =
    #|(fn run [(f (-> i32/T i32/T)) (n i32/T)] i32/T (f n))
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [x] x))
    #|    (step (lambda [x] i32/T 42))]
    #|    (do (first 1)
    #|      (run :n (step true) :f step))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.LabeledArgumentTypeAt(
        "", 6, 30, "run", "f", "(-> i32/T i32/T)", "(-> bool/T i32/T)",
      ),
    ),
  )
}

///|
test "indexed named callbacks preserve fixed and independent generic inputs" {
  let source =
    #|(fn run [(f (-> i32/T i32/T)) (n i32/T :default 41)] i32/T (f n))
    #|(fn (through A) [(f (-> A i32/T)) (n A)] i32/T (f n))
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [x] x))
    #|    (add (lambda [n] (+ n 1)))
    #|    (pick (lambda [ok] (if ok 42 0)))
    #|    (inc (lambda [v] (+ v 1)))]
    #|    (do (run first) (run :f add) (through pick true) (through inc 41))))
    #|(export "compute" answer)
    #|(fn main [] unit/T ())
  let explicit = source
    .replace(old="[x]", new="[(x i32/T)]")
    .replace(old="[n]", new="[(n i32/T)]")
    .replace(old="[ok]", new="[(ok bool/T)]")
    .replace(old="[v]", new="[(v i32/T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (line, ty) in [(5, "i32/T"), (6, "bool/T"), (7, "i32/T")] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, 6, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> " + ty + " i32/T)"])
      assert_eq(got, expected)
    }
  }
}

///|
test "indexed generic calls infer separate inputs and open results" {
  let source =
    #|(fn (through A B) [(f (-> A B)) (x A)] B (f x))
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [n] (+ n 1)))
    #|    (positive (lambda [v] (> v 0)))
    #|    (pick (lambda [ok] (if ok 42 0)))
    #|    (same (lambda [s] s))]
    #|    (do
    #|      (through first 1)
    #|      (through :x 41 :f positive)
    #|      (through same "text")
    #|      (through :f pick :x true))))
    #|(export "compute" answer)
    #|(fn main [] unit/T ())
  let explicit = source
    .replace(old="[n]", new="[(n i32/T)]")
    .replace(old="[v]", new="[(v i32/T)]")
    .replace(old="[ok]", new="[(ok bool/T)]")
    .replace(old="[s]", new="[(s text/T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for
      (line, ty) in [
        (4, "(-> i32/T bool/T)"),
        (5, "(-> bool/T i32/T)"),
        (6, "(-> text/T text/T)"),
      ] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, 6, fn(t) { types.push(t) }),
      )
      assert_eq(types, [ty])
      assert_eq(got, expected)
    }
  }
}

///|
test "indexed local callbacks keep earlier evidence and conflict locations" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [x] x))
    #|    (step (lambda [x] i32/T 42))
    #|    (run (lambda [(f (-> i32/T i32/T))] (f 42)))]
    #|    (do (first 1) (step true) (run step))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt(
        "", 5, 36, "run", 1, "(-> i32/T i32/T)", "(-> bool/T i32/T)",
      ),
    ),
  )
}

///|
test "indexed local callbacks keep distinct types across receiver rebinding" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [x] x))
    #|    (pick (lambda [flag] (if flag 20 0)))
    #|    (add (lambda [n] (+ n 1)))
    #|    (run (lambda [(f (-> bool/T i32/T))] (f true)))
    #|    (base (apply run pick))
    #|    (run (lambda [(f (-> i32/T i32/T))] (f 21)))
    #|    (increment (run add))]
    #|    (do (first false) (+ base increment))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  let explicit = source
    .replace(old="[x]", new="[(x bool/T)]")
    .replace(old="[flag]", new="[(flag bool/T)]")
    .replace(old="[n]", new="[(n i32/T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (line, ty) in [(3, "(-> bool/T i32/T)"), (4, "(-> i32/T i32/T)")] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, 6, fn(t) { types.push(t) }),
      )
      assert_eq(types, [ty])
      assert_eq(got, expected)
    }
  }
}

///|
test "local receiver arguments report errors at the written call" {
  for
    (call, name, column) in [
      ("(run step false)", "run", 17),
      ("(apply run step false)", "apply", 23),
    ] {
    let source =
      $|(fn answer [] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (let run (lambda [(f (-> i32/T i32/T)) (x i32/T)] (f x))
      $|      \{call})))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 4, column, name, 2, "i32/T", "bool/T")),
    )
  }
}

///|
test "a fixed callback needs a visible callee and independent evidence" {
  for
    body in [
      "(let run (lambda [(invoke i32/T)] (invoke f 2)) (run 1))", "(let run (lambda [] (let invoke 0 (invoke f 2))) (run))",
      "(let invoke (lambda [(n i32/T)] n) (invoke f 2))", "(let f 42 (invoke f 2))",
      "(let invoke (lambda [action n] 42) (invoke f true))",
    ] {
    let source =
      $|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))
      $|(fn answer [] i32/T (let f (lambda [x] x) \{body}))
    let forms = @dx.read(source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(@dx.CannotInfer("x")), msg=body)
  }
}

///|
test "a fixed callback parameter locates a conflicting lambda result" {
  let source =
    #|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T
    #|  (action n))
    #|(fn answer [] i32/T
    #|  (let add (lambda [x] bool/T true)
    #|    (invoke add 41)))
  let actual = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(actual, Some(@dx.LambdaResultTypeAt("", 4, 24, "i32/T", "bool/T")))
}

///|
test "generic receiver infers local callback from a sibling in either argument order" {
  for
    (call, column) in [
      ("(invoke add 41)", 13),
      ("(invoke :n 41 :action add)", 27),
    ] {
    let source =
      $|(fn (invoke A) [(action (-> A A)) (n A)] A (action n))
      $|(fn answer [] i32/T
      $|  (let add (lambda [x] (+ x 1))
      $|    \{call}))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      for
        (line, at, ty) in [
          (3, 8, "(-> i32/T i32/T)"),
          (3, 21, "i32/T"),
          (4, column, "(-> i32/T i32/T)"),
        ] {
        let answers = []
        let wat = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(line, at, fn(t) { answers.push(t) }),
        )
        assert_eq(answers, [ty])
        assert_eq(wat, expected)
      }
    }
  }
}

///|
test "operator results guide local callbacks without changing code" {
  for
    (ty, arg) in [
      ("i32/T", "(+ 40 2)"),
      ("bool/T", "(< 1 2)"),
      ("i64/T", "(i64/* (i64/literal \"6\") (i64/literal \"7\"))"),
      ("bool/T", "(i64/= (i64/literal \"6\") (i64/literal \"7\"))"),
      ("f32/T", "(f32/+ (f32/literal \"40\") (f32/literal \"2\"))"),
      ("bool/T", "(f64/< (f64/literal 1) (f64/literal 2))"),
      ("i64/T", "(i64/from-i32 42)"),
    ] {
    for
      call in [
        "(keep " + arg + ")",
        "(apply keep " + arg + ")",
        "(through keep " + arg + ")",
      ] {
      let source =
        $|(fn (through A B) [(f (-> A B)) (x A)] B (f x))
        $|(fn answer [] \{ty}
        $|  (let keep (lambda [n] n)
        $|    (do () \{call})))
        $|(export "compute" answer)
        $|(fn main [] unit/T ())
      let explicit = source.replace(old="[n]", new="[(n " + ty + ")]")
      for command in [false, true] {
        let types = []
        let got = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(3, 8, fn(t) { types.push(t) }),
        )
        assert_eq(types, ["(-> " + ty + " " + ty + ")"], msg=call)
        assert_eq(
          got,
          @dx.compile_source_with_loader(explicit, _ => "", command~),
          msg=call,
        )
      }
    }
  }
}

///|
test "operator input inference preserves the original operand diagnostic" {
  let source =
    #|(fn answer [] bool/T (let keep (lambda [n] n) (= (keep (+ 40 false)) 42)))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 1, 62, "+", 2, "i32/T", "bool/T")),
  )
}

///|
test "generic receiver needs independent evidence for a local callback" {
  for
    body in [
      "(let alias f (invoke alias f))", "(let invoke 0 (invoke f n))", "(invoke f f)",
      "(do (invoke f (trap)) (invoke f (trap)))",
    ] {
    // Keep the function result from supplying the missing input type.
    let source =
      $|(fn (invoke A) [(action (-> A A)) (n A)] A (action n))
      $|(fn answer [(n i32/T)] i32/T (let out (let f (lambda [x] x) \{body}) out))
    let forms = @dx.read(source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(@dx.CannotInfer("x")), msg=body)
  }
}

///|
test "generic receiver uses later literal aliases in their defining scopes" {
  let source =
    #|(fn (invoke A B) [(action (-> A B)) (n A)] B (action n))
    #|(fn answer [(n i32/T)] i32/T
    #|  (let/* [(add (lambda [x] (if x (+ n 2) 0)))
    #|    (step add)
    #|    (n true)
    #|    (arg n)
    #|    (n 0)]
    #|    (invoke :n arg :action step)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  let explicit = source.replace(old="[x]", new="[(x bool/T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for
      (line, column, ty) in [
        (3, 25, "bool/T"),
        (3, 37, "i32/T"),
        (4, 6, "(-> bool/T i32/T)"),
        (8, 16, "bool/T"),
        (8, 28, "(-> bool/T i32/T)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty], msg=line.to_string() + ":" + column.to_string())
      assert_eq(wat, expected)
    }
  }
}

///|
test "generic receiver reads a later annotation in the enclosing generic scope" {
  let source =
    #|(fn (invoke A B) [(action (-> A B)) (n A)] B (action n))
    #|(fn (relay T) [(value T)] T
    #|  (let/* [(keep (lambda [x] x))
    #|    ((seed T) (if true value value))
    #|    (arg seed)]
    #|    (invoke keep arg)))
    #|(fn answer [] i32/T (relay 42))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  let explicit = source.replace(old="[x]", new="[(x T)]")
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    let actual = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_eq(actual, expected)
  }
}

///|
test "local callback uses the supplied optional payload across default slots" {
  for
    call in [
      "(invoke step)", "(invoke :bias 1 :action step)", "(invoke step 1 41)",
    ] {
    let source =
      $|(import std/option :as o)
      $|(fn invoke [(action (-> i32/T i32/T)) (bias i32/T :default 1) (seed (o/T i32/T) :optional)] i32/T
      $|  (match seed ((Some v) (action v)) (_ (action bias))))
      $|(fn answer [] i32/T (let step (lambda [x] (+ x 1)) \{call}))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(4, 40, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"])
      assert_eq(wat, expected)
    }
  }
}

///|
test "expected result supplies an omitted input for a direct or local callback" {
  for
    body in [
      "(map (lambda [x] (+ x 1)))", "(let step (lambda [x] (+ x 1)) (map step))",
    ] {
    let source =
      $|(import std/option :as o)
      $|(fn (map A) [(step (-> A A)) (value (o/T A) :optional)] (o/T A)
      $|  (match value ((Some x) (variant o/T Some (step x))) (_ (variant o/T None))))
      $|(fn answer [] (o/T i32/T) \{body})
      $|(fn main [] unit/T (do (answer) ()))
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let actual = @dx.compile_source_with_loader(source, _ => "", command~)
      assert_eq(actual, expected)
    }
  }
}

///|
test "array constructors supply a local callback input without evaluating elements" {
  for
    (items, ty) in [
      ("(array/literal i32/T 41)", "i32/T"),
      ("(array/literal bool/T)", "bool/T"),
      ("(array/literal _ true false)", "bool/T"),
      ("(array/repeat 42 2)", "i32/T"),
      ("(array/new-default i64/T 1)", "i64/T"),
      ("(array/from-data i32/T seed 0 1)", "i32/T"),
      ("(array/from-elements funcref hooks 0 1)", "funcref"),
      (
        "(array/literal (array/T bool/T) (array/literal _ true))", "(array/T bool/T)",
      ),
    ] {
    let source =
      $|(passive-data seed [1 2 3 4])
      $|(passive-elements hooks [(ref/null-func)])
      $|(fn (visit A B) [(items (array/T A)) (f (-> A B))] B (f (array/get items 0)))
      $|(fn answer [] i32/T
      $|  (let step (lambda [x] 42)
      $|    (visit :f step :items \{items})))
      $|(export "run" answer)
      $|(fn main [] unit/T (do (answer) ()))
    let explicit = source.replace(old="[x]", new="[(x \{ty})]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(5, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty], msg=items)
      assert_eq(wat, expected, msg=items)
    }
  }
}

///|
test "local callback input follows the resolved sibling declaration" {
  let source =
    #|(import data :as d)
    #|(fn (through A B) [(step (-> A B)) (value A)] B (step value))
    #|(fn sample [] i32/T 1)
    #|(fn answer [] i32/T
    #|  (let step (lambda [x] (if x 42 0))
    #|    (through step (d/sample))))
    #|(export "run" answer)
    #|(fn main [] unit/T (do (answer) ()))
  let explicit = source.replace(old="[x]", new="[(x bool/T)]")
  for command in [false, true] {
    let dep = "(fn sample [] bool/T true)"
    let expected = @dx.compile_source_with_loader(explicit, _ => dep, command~)
    let answers = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => dep,
      command~,
      type_at=(5, 22, fn(t) { answers.push(t) }),
    )
    assert_eq(answers, ["bool/T"])
    assert_eq(wat, expected)
  }
}

///|
test "later local blocks stale declaration evidence for a callback" {
  let source =
    #|(fn (through A B) [(step (-> A B)) (value A)] B (step value))
    #|(fn sample [] i32/T 1)
    #|(fn answer [] i32/T
    #|  (let/* [(step (lambda [x] 42))
    #|    (sample (lambda [] true))]
    #|    (through step (sample))))
  let forms = @dx.read(source)
  let actual = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(actual, Some(@dx.CannotInfer("x")))
}

///|
test "generic sibling results supply queried callback inputs without changing code" {
  for
    arg in [
      "(d/choose :right true :left flag)", "((d/choose bool/T) flag true)", "(d/choose flag true)",
      "(d/choose (d/choose flag true) false)",
    ] {
    let source =
      $|(import data :as d)
      $|(fn (through A B) [(step (-> A B)) (value A)] B (step value))
      $|(fn answer [(flag bool/T)] i32/T
      $|  (let step (lambda [x] (if x 42 0))
      $|    (through step \{arg})))
      $|(export "run" answer)
      $|(fn main [] unit/T (do (answer true) ()))
    let explicit = source.replace(old="[x]", new="[(x bool/T)]")
    let dep = "(fn (choose A) [(left A) (right A)] A left)"
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(
        explicit,
        _ => dep,
        command~,
      )
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => dep,
        command~,
        type_at=(4, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["bool/T"])
      assert_eq(wat, expected)
    }
  }
}

///|
test "generic sibling conflicts still point to the mismatched argument" {
  let source =
    #|(fn (same A) [(x A) (y A)] A x)
    #|(fn (transform A B) [(value A) (step (-> A B))] B (step value))
    #|(fn answer [] i32/T
    #|  (let double (lambda [n] (* n 2))
    #|    (transform (same 21 true) double)))
    #|(fn main [] unit/T (do (answer) ()))
  for command in [false, true] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command~))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", 5, 25, "same", 2, "i32/T", "bool/T")),
    )
  }
}

///|
test "generic sibling predictions respect later shadowing" {
  let source =
    #|(fn (sample A) [(x A)] A x)
    #|(fn (through A B) [(step (-> A B)) (value A)] B (step value))
    #|(fn answer [] i32/T
    #|  (let/* [(step (lambda [x] 42))
    #|    (sample (lambda [(n i32/T)] true))]
    #|    (through step (sample 1))))
  let forms = @dx.read(source)
  let actual = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(actual, Some(@dx.CannotInfer("x")))
}

///|
test "generic sibling predictions share repeated dependencies" {
  let chain = StringBuilder()
  for i in 1..<40 {
    chain.write_string("(v\{i} (first v\{i - 1} v\{i - 1})) ")
  }
  let source =
    $|(fn (first A B) [(x A) (y B)] A x)
    $|(fn (through A B) [(step (-> A B)) (value A)] B (step value))
    $|(fn answer [] i32/T
    $|  (let/* [(step (lambda [x] (+ x 1))) (v0 41) \{chain.to_string()}]
    $|    (through step v39)))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  let explicit = source.replace(old="[x]", new="[(x i32/T)]")
  assert_eq(wat, @dx.compile_source_with_loader(explicit, _ => ""))
}

///|
test "enum siblings supply callback inputs through owners and payloads" {
  for
    input in [
      "(variant o/T Some 41)", "(variant _ Some 41)", "(variant (o/T _) Some 41)",
      "(variant (o/T i32/T) None)", "(variant Maybe Some 41)", "(apply (variant/fn o/T Some) 41)",
    ] {
    let source =
      $|(import std/option :as o)
      $|(type/alias (Maybe A) (o/T A))
      $|(fn answer [] (o/T i32/T)
      $|  (let step (lambda [x] (+ x 1))
      $|    (o/map \{input} step)))
      $|(fn main [] unit/T (do (answer) ()))
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(4, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"], msg=input)
      assert_eq(wat, expected, msg=input)
    }
  }
}

///|
test "enum siblings preserve payload diagnostics and require evidence for empty cases" {
  for command in [false, true] {
    let source =
      #|(import std/option :as o)
      #|(fn answer [] (o/T i32/T)
      #|  (let step (lambda [x] (+ x 1))
      #|    (o/map (variant (o/T i32/T) Some true) step)))
      #|(fn main [] unit/T (do (answer) ()))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command~))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 4, 38, "Some", 1, "i32/T", "bool/T")),
    )
  }
  for owner in ["_", "o/T"] {
    let source =
      $|(import std/option :as o)
      $|(fn answer [] (o/T i32/T)
      $|  (let step (lambda [x] 42)
      $|    (o/map (variant \{owner} None) step)))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.CannotInferLambdaParameterAt("", 3, 22, "x")))
  }
}

///|
test "enum siblings share known payloads before the surrounding result fixes the error" {
  for owner in ["_", "r/T", "(r/T _ _)"] {
    let source =
      $|(import std/result :as r)
      $|(fn answer [] (r/T i32/T text/T)
      $|  (let step (lambda [x] (+ x 1))
      $|    (r/map (variant \{owner} Ok 41) step)))
      $|(fn main [] unit/T (do (answer) ()))
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"])
      assert_eq(wat, expected)
    }
  }
}

///|
test "record siblings supply local callback inputs and retain field queries" {
  for
    (input, fields) in [
      ("(new Box true 41)", []),
      ("(new Box {item 41 flag true})", [(24, "i32/T"), (32, "bool/T")]),
      ("(new Box {item 41})", [(24, "i32/T")]),
      ("(new {item 41})", [(20, "i32/T")]),
      ("(new (Box _) {item 41})", [(28, "i32/T")]),
    ] {
    let source =
      $|(struct (Box A) [(flag bool/T :default true) (item A)])
      $|(fn (through A B) [(box (Box A)) (step (-> A B))] B (step (get box item)))
      $|(fn answer [] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let queries = [(4, 22, "i32/T")]
      for (column, ty) in fields {
        queries.push((5, column, ty))
      }
      for (line, column, ty) in queries {
        let answers = []
        let wat = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(line, column, fn(t) { answers.push(t) }),
        )
        assert_eq(answers, [ty], msg=input)
        assert_eq(wat, expected, msg=input)
      }
    }
  }
}

///|
test "record siblings preserve field errors after skipped defaults" {
  let source =
    #|(struct (Box A) [(flag bool/T :default true) (item A)])
    #|(fn (through A B) [(box (Box A)) (step (-> A B))] B (step (get box item)))
    #|(fn answer [] i32/T
    #|  (let step (lambda [n] (+ n 1))
    #|    (through (new (Box i32/T) {item true}) step)))
    #|(fn main [] unit/T (do (answer) ()))
  for command in [false, true] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command~))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.FieldTypeAt("", 5, 32, "(Box i32/T)", "item", "i32/T", "bool/T")),
    )
  }
}

///|
test "record siblings report invalid field lists before a missing callback input" {
  for
    (fields, expected) in [
      ("flag true", @dx.MissingFieldAt("", 5, 23, "Box", "item")),
      ("typo 1", @dx.UnknownFieldAt("", 5, 24, "Box", "typo", None)),
      ("item 1 item 2", @dx.DuplicateFieldAt("", 5, 31, "Box", "item")),
    ] {
    let source =
      $|(struct (Box A) [(flag bool/T :default true) (item A)])
      $|(fn (through A B) [(box (Box A)) (step (-> A B))] B (step (get box item)))
      $|(fn answer [] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through (new Box {\{fields}}) step)))
      $|(fn main [] unit/T (do (answer) ()))
    for input in [source, source.replace(old="[n]", new="[(n i32/T)]")] {
      let error = try {
        ignore(@dx.compile_source_with_loader(input, _ => "", command=true))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected))
    }
  }
}

///|
test "conditional siblings infer local callback inputs in both arm orders" {
  for
    input in [
      "(if flag 41 0)", "(if flag 0 41)", "(if/likely flag (return 42) 41)", "(if/unlikely flag 41 (trap))",
      "(if flag (if flag 41 0) (return 7))", "(select 41 0 flag)",
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(flag bool/T)] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer true) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"], msg=input)
      assert_eq(wat, expected, msg=input)
    }
  }
}

///|
test "conditional siblings report the first invalid operand before callback errors" {
  for
    (input, expected) in [
      (
        "(if flag 41 false)",
        @dx.ArgumentTypeAt("", 4, 26, "if", 3, "i32/T", "bool/T"),
      ),
      (
        "(if flag false 41)",
        @dx.ArgumentTypeAt("", 4, 29, "if", 3, "bool/T", "i32/T"),
      ),
      (
        "(if 0 41 false)",
        @dx.ArgumentTypeAt("", 4, 18, "if", 1, "bool/T", "i32/T"),
      ),
      (
        "(select 41 false flag)",
        @dx.ArgumentTypeAt("", 4, 25, "select", 2, "i32/T", "bool/T"),
      ),
      (
        "(if flag (trap) (return 42))",
        @dx.CannotInferLambdaParameterAt("", 3, 22, "n"),
      ),
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(flag bool/T)] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer true) ()))
    for command in [false, true] {
      let error = try {
        ignore(@dx.compile_source_with_loader(source, _ => "", command~))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=input)
    }
  }
}

///|
test "computed branch conflicts preserve annotated operand diagnostics" {
  for
    (input, op, index) in [
      ("(if true (do () 1) false)", "if", 3),
      ("(if true false (let n 1 n))", "if", 3),
      ("(if/likely true (+ 1 2) false)", "if/likely", 3),
      ("(select (do () 1) false true)", "select", 2),
      ("(if true (do (+ false 1) 1) false)", "+", 1),
      ("(if (< false 2) 1 false)", "<", 1),
    ] {
    for call in ["keep", "apply keep", "through keep"] {
      let source =
        $|(fn (through A B) [(f (-> A B)) (x A)] B (f x))
        $|(fn answer [] i32/T
        $|  (let keep (lambda [x] 42)
        $|    (+ (\{call} \{input}) 1)))
        $|(fn main [] unit/T ())
      let explicit = source.replace(old="[x]", new="[(x i32/T)]")
      for command in [false, true] {
        fn diagnostic(text : String) -> @dx.CompileError? {
          try {
            ignore(@dx.compile_source_with_loader(text, _ => "", command~))
            None
          } catch {
            err => Some(err)
          }
        }
        let expected = diagnostic(explicit)
        assert_true(
          expected is Some(@dx.ArgumentTypeAt(_, 4, _, name, arg, _, _)) &&
          name == op &&
          arg == index,
          msg=source,
        )
        assert_eq(diagnostic(source), expected, msg=source)
      }
    }
  }
}

///|
test "strict operand exits leave evidence to the other branch" {
  for
    stop in [
      "(+ 1 (return 7))", "(pass (+ (return 7) 1))", "(let n (+ 1 (return 7)) n)",
      "(do (pass (return 7)) 1)", "(select 1 (return 7) true)", "(if (return 7) 1 0)",
      "(choose 1 (return 7))", "((choose i32/T) 1 (return 7))",
    ] {
    for call in ["keep", "apply keep", "through keep"] {
      let source =
        $|(fn pass [(n i32/T)] i32/T n) (fn (choose A) [(x A) (y i32/T)] A x)
        $|(fn (through A B) [(f (-> A B)) (x A)] B (f x))
        $|(fn answer [(flag bool/T)] i32/T
        $|  (let keep (lambda [x] (if x 42 0))
        $|    (+ 0 (\{call} (if flag \{stop} true)))))
        $|(export "compute" answer)
        $|(fn main [] unit/T ())
      let explicit = source.replace(old="[x]", new="[(x bool/T)]")
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        type_at=(4, 8, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> bool/T i32/T)"], msg=source)
      assert_eq(
        wat,
        @dx.compile_source_with_loader(explicit, _ => ""),
        msg=source,
      )
    }
  }
}

///|
test "conditional siblings share a parameter enum with both arms" {
  for
    input in [
      "(if flag (variant _ Some 41) (variant _ None))", "(if flag (variant _ None) (variant _ Some 41))",
      "(select (variant _ None) (variant _ Some 41) flag)", "(select (variant _ Some 41) (variant _ None) flag)",
    ] {
    let source =
      $|(import std/option :as o)
      $|(fn answer [(flag bool/T)] (o/T i32/T)
      $|  (let step (lambda [n] (+ n 1))
      $|    (o/map \{input} step)))
      $|(fn main [] unit/T (do (answer true) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"], msg=input)
      assert_eq(wat, expected, msg=input)
    }
  }
}

///|
test "match siblings infer local callbacks without capturing pattern bindings" {
  for name in ["x", "step"] {
    let source =
      $|(import std/option :as o)
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(input (o/T i32/T)) (x bool/T)] i32/T
      $|  (let step (lambda [n] (if x (+ n 1) 0))
      $|    (through (match input ((Some \{name}) :when (> \{name} 0) \{name}) (_ (return 7))) step)))
      $|(fn main [] unit/T (do (answer (variant _ Some 41) true) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      for
        (line, column, ty) in [
          (4, 22, "i32/T"),
          (4, 29, "bool/T"),
          (5, 34, "i32/T"),
        ] {
        let answers = []
        let wat = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(line, column, fn(t) { answers.push(t) }),
        )
        assert_eq(answers, [ty])
        assert_eq(wat, expected)
      }
    }
  }
}

///|
test "match siblings preserve coverage, guard and arm diagnostics" {
  for
    (arms, expected) in [
      ("(true 41)", @dx.MissingCaseAt("", 4, 15, "bool/T", "false")),
      (
        "(true 41) (false false)",
        @dx.MatchArmTypeAt("", 4, 43, 2, "i32/T", "bool/T"),
      ),
      ("(true :when 0 41) (_ 0)", @dx.GuardTypeAt("", 4, 38, "i32/T")),
      (
        "(true (return 42)) (false (trap))",
        @dx.CannotInferLambdaParameterAt("", 3, 22, "n"),
      ),
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(flag bool/T)] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through (match flag \{arms}) step)))
      $|(fn main [] unit/T (do (answer true) ()))
    for command in [false, true] {
      let error = try {
        ignore(@dx.compile_source_with_loader(source, _ => "", command~))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=arms)
    }
  }
}

///|
test "sequence siblings infer callback inputs from the final lexical scope" {
  for
    input in [
      "(do () 41)", "(let/* [(n true) (n (+ 20 21))] n)", "(let n 41 n)", "(let step 41 step)",
      "(let (step i32/T) (+ 20 21) step)", "(let/* [(step 41) (step step)] step)",
      "(let/* [(n 41) (saved n) (n false)] (do n saved))", "(if flag (do (return 7) false) 41)",
      "(if flag 41 (let x (return 7) false))", "(if flag (do (do (return 7) ()) false) 41)",
      "(if flag 41 (let x (let y (return 7) 1) false))",
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(flag bool/T)] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer true) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    for command in [false, true] {
      let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, 22, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["i32/T"], msg=input)
      assert_eq(wat, expected, msg=input)
    }
  }
}

///|
test "sequence siblings reject missing or unreachable input evidence" {
  for
    input in [
      "(do (return 7) 41)", "(let n (trap) 41)", "(let x (let y (do (trap) 41) y) 41)",
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer) ()))
    for command in [false, true] {
      let error = try {
        ignore(@dx.compile_source_with_loader(source, _ => "", command~))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        error,
        Some(@dx.CannotInferLambdaParameterAt("", 3, 22, "n")),
        msg=input,
      )
    }
  }
}

///|
test "sequence siblings traverse long alias chains iteratively" {
  let chain = StringBuilder()
  for i in 1..<1024 {
    chain.write_string("(v\{i} v\{i - 1}) ")
  }
  let source =
    $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
    $|(fn answer [] i32/T
    $|  (let step (lambda [n] (+ n 1))
    $|    (through (let/* [(v0 41) \{chain.to_string()}] v1023) step)))
  let explicit = source.replace(old="[n]", new="[(n i32/T)]")
  let expected = @dx.compile_source_with_loader(explicit, _ => "")
  assert_eq(@dx.compile_source_with_loader(source, _ => ""), expected)
}

///|
test "sequence siblings check nested initializers without recursive descent" {
  for
    (prefix, suffix) in [
      ("(let x ", " x)"),
      ("(let/* [(x ", ")] x)"),
      ("(let (x i32/T) ", " x)"),
      ("(let (x i32/T) (do () ", ") x)"),
    ] {
    let input = prefix.repeat(1024) + "x" + suffix.repeat(1024)
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [(x i32/T)] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer 41) ()))
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    let answers = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(3, 22, fn(t) { answers.push(t) }),
    )
    assert_eq(answers, ["i32/T"])
    assert_eq(
      wat,
      @dx.compile_source_with_loader(explicit, _ => "", command=true),
    )
  }
}

///|
test "repeated local lambda calls infer the same signature and code as an annotation" {
  let source =
    #|(fn answer [] i32/T
    #|  (let add (lambda [x] (+ x 1))
    #|    (+ (add 19) (apply add 21))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    let wat = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (line, column) in [(2, 8), (3, 9), (3, 24)] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, ["(-> i32/T i32/T)"])
      assert_eq(got, wat)
    }
  }
}

///|
test "one direct call determines a local signature across captures and aliases" {
  for
    body in [
      "(let run (lambda [] (step 41)) (run))", "(let run (lambda [(n i32/T)] (apply step n)) (run 41))",
      "(let next step (apply step 41))", "(let next step (let saved (lambda [] step) (next 41)))",
      "(+ 1 (step 40))",
    ] {
    let source =
      $|(fn answer [] i32/T
      $|  (let step (lambda [x] (+ x 1))
      $|    \{body}))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    for command in [false, true] {
      let types = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(2, 8, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T i32/T)"], msg=body)
      assert_eq(
        got,
        @dx.compile_source_with_loader(explicit, _ => "", command~),
        msg=body,
      )
    }
  }
}

///|
test "repeated captured calls use typed parameters and restore shadowed names" {
  let source =
    #|(fn answer [] i32/T
    #|  (let step (lambda [n] (+ n 1))
    #|    (let run (lambda [(value i32/T)] i32/T
    #|      (let hidden (lambda [(step (-> bool/T bool/T))] (do (step true) (step false)))
    #|        (+ (step value) (apply step value))))
    #|      (run 20))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let explicit = source.replace(old="[n]", new="[(n i32/T)]")
    let types = []
    let got = @dx.compile_source_with_loader(
      source,
      _ => "",
      command~,
      type_at=(2, 8, fn(t) { types.push(t) }),
    )
    assert_eq(types, ["(-> i32/T i32/T)"])
    assert_eq(got, @dx.compile_source_with_loader(explicit, _ => "", command~))
  }
}

///|
test "repeated calls through aliases share inferred types and annotated code" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(step (lambda [x] (+ x 1)))
    #|    (next step)
    #|    (advance next)]
    #|    (+ (step 19) (apply advance 21))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let expected = @dx.compile_source_with_loader(
      source.replace(old="[x]", new="[(x i32/T)]"),
      _ => "",
      command~,
    )
    for
      (line, column) in [
        (2, 12),
        (3, 6),
        (3, 11),
        (4, 6),
        (4, 14),
        (5, 9),
        (5, 25),
      ] {
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T i32/T)"])
      assert_eq(wat, expected)
    }
  }
}

///|
test "repeated alias conflicts point at the written argument" {
  for
    (first, last, name, column) in [
      ("(step 1)", "(next false)", "next", 13),
      ("(next 1)", "(apply step false)", "apply", 19),
    ] {
    let source =
      $|(fn answer [] i32/T
      $|  (let/* [(step (lambda [x] (do x))) (next step)]
      $|    (do \{first}
      $|      \{last})))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 4, column, name, 1, "i32/T", "bool/T")),
    )
  }
}

///|
test "a callback can also be called while computing its sibling argument" {
  for
    input in [
      "(do (step 7) 41)", "(let step (step 41) step)", "(let/* [(step (step 41)) (n step)] n)",
      "(let/* [(n (step 41)) (step 0)] n)", "(match true (true :when (= (step 0) 1) 41) (_ 0))",
    ] {
    let source =
      $|(fn (through A B) [(value A) (step (-> A B))] B (step value))
      $|(fn answer [] i32/T
      $|  (let step (lambda [n] (+ n 1))
      $|    (through \{input} step)))
      $|(fn main [] unit/T (do (answer) ()))
    for command in [false, true] {
      let explicit = source.replace(old="[n]", new="[(n i32/T)]")
      assert_eq(
        @dx.compile_source_with_loader(source, _ => "", command~),
        @dx.compile_source_with_loader(explicit, _ => "", command~),
        msg=input,
      )
    }
  }
}

///|
test "repeated callback aliases share one input in type queries and generated code" {
  let source =
    #|(fn invoke [(action (-> i32/T i32/T)) (n i32/T)] i32/T (action n))
    #|(fn answer [] i32/T
    #|  (let/* [(add (lambda [x] (+ x 1)))
    #|    (next add)]
    #|    (+ (invoke add 19) (invoke :n 21 :action next))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let explicit = source.replace(old="[x]", new="[(x i32/T)]")
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for (line, column) in [(3, 12), (4, 6), (5, 16), (5, 46)] {
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T i32/T)"])
      assert_eq(wat, expected)
    }
  }
}

///|
test "conflicting callback signatures blame the labeled alias" {
  let source =
    #|(fn count [(step (-> i32/T i32/T))] i32/T (step 42))
    #|(fn flag [(step (-> bool/T i32/T))] i32/T (step true))
    #|(fn answer [] i32/T
    #|  (let/* [(f (lambda [x] 21))
    #|    (g f)]
    #|    (+ (count f) (flag :step g))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.LabeledArgumentTypeAt(
        "", 6, 30, "flag", "step", "(-> bool/T i32/T)", "(-> i32/T i32/T)",
      ),
    ),
  )
}

///|
test "repeated receivers guide enum results with inferred and annotated inputs" {
  for param in ["x", "(x i32/T)"] {
    let source =
      $|(import std/option)
      $|(fn use [(f (-> i32/T (option/T i32/T)))] i32/T (option/value-or (f 21) 0))
      $|(fn answer [] i32/T
      $|  (let/* [(wrap (lambda [\{param}] (variant _ Some x)))
      $|    (next wrap)]
      $|    (+ (use wrap) (use :f next))))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(
      old="variant _",
      new="variant (option/T i32/T)",
    )
    for command in [false, true] {
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(5, 6, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T (option/T i32/T))"])
      assert_eq(
        wat,
        @dx.compile_source_with_loader(explicit, _ => "", command~),
      )
    }
  }
}

///|
test "a repeated callback result conflict points to the second argument" {
  let source =
    #|(import std/option)
    #|(fn use [(f (-> i32/T (option/T i32/T)))] i32/T (option/value-or (f 42) 0))
    #|(fn raw [(f (-> i32/T i32/T))] i32/T (f 42))
    #|(fn answer [] i32/T
    #|  (let wrap (lambda [x] (variant _ Some x))
    #|    (+ (use wrap) (raw wrap))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt(
        "", 6, 24, "raw", 1, "(-> i32/T i32/T)", "(-> i32/T (option/T i32/T))",
      ),
    ),
  )
}

///|
test "repeated partial callback results retain generic scopes and query types" {
  for param in ["x", "(x i32/T)"] {
    let source =
      $|(import std/result :as r)
      $|(fn (run A) [(f (-> i32/T (r/T A text/T))) (n i32/T)] (r/T A text/T) (f n))
      $|(fn answer [] i32/T
      $|  (let/* [(wrap (lambda [\{param}] (variant _ Ok x)))
      $|    (next wrap)]
      $|    (+ (r/value-or (run wrap 19) 0) (r/value-or (run :n 23 :f next) 0))))
      $|(export "run" answer)
      $|(fn main [] unit/T ())
    let explicit = source.replace(
      old="variant _",
      new="variant (r/T i32/T text/T)",
    )
    for command in [true, false] {
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(5, 6, fn(t) { types.push(t) }),
      )
      assert_eq(types, ["(-> i32/T (r/T i32/T text/T))"])
      assert_eq(
        wat,
        @dx.compile_source_with_loader(explicit, _ => "", command~),
      )
    }
  }
}

///|
test "partial receiver conflicts and unresolved slots blame the original tokens" {
  for
    (first, second, expected) in [
      ("open", "open", @dx.CannotInferTypeArgumentAt("", 6, 34, "_", "E")),
      (
        "run",
        "other",
        @dx.ArgumentTypeAt(
          "", 7, 66, "other", 1, "(-> i32/T (result/T i32/T bool/T))", "(-> i32/T (result/T i32/T text/T))",
        ),
      ),
    ] {
    let source =
      $|(import std/result)
      $|(fn (run A) [(f (-> i32/T (result/T A text/T))) (n i32/T)] (result/T A text/T) (f n))
      $|(fn (other A) [(f (-> i32/T (result/T A bool/T))) (n i32/T)] (result/T A bool/T) (f n))
      $|(fn (open A E) [(f (-> i32/T (result/T A E))) (n i32/T)] (result/T A E) (f n))
      $|(fn answer [] i32/T
      $|  (let wrap (lambda [x] (variant _ Ok x))
      $|    (+ (result/value-or (\{first} wrap 19) 0) (result/value-or (\{second} wrap 23) 0))))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}
