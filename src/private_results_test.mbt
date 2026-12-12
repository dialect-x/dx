///|
test "private result inference keeps forward calls, type queries and generated code" {
  let source =
    #|(fn answer [] i32/T (plus 40))
    #|(fn/private plus [(x i32/T)] _ (step (step x)))
    #|(fn/private step [(x i32/T)] _ (+ x 1))
    #|(fn main [] unit/T ())
  let explicit = source.replace(old=" _ ", new=" i32/T ")
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_eq(wat, @dx.compile_source_with_loader(explicit, _ => "", command~))
    for
      (line, column, expected) in [
        (1, 22, "(-> i32/T i32/T)"),
        (2, 13, "(-> i32/T i32/T)"),
        (2, 30, "i32/T"),
        (2, 33, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg="\{line}:\{column}")
      assert_eq(queried, wat)
    }
  }
}

///|
test "private result inference requires evidence and concrete public signatures" {
  for
    (source, expected) in [
      (
        "(fn/private f [] _ (trap))",
        @dx.CannotInferFunctionResultAt("", 1, 18, "f"),
      ),
      (
        "(fn/private f [] _ (f))",
        @dx.CannotInferFunctionResultAt("", 1, 18, "f"),
      ),
      (
        "(fn/private f [] _ (g)) (fn/private g [] _ (f))",
        @dx.CannotInferFunctionResultAt("", 1, 18, "f"),
      ),
      (
        "(fn/private bad [] _ (if true (return 42) false))",
        @dx.FunctionResultTypeAt("", 1, 22, "i32/T", "bool/T"),
      ),
      (
        "(fn/private bad [] _ (if true (return 42) (return false)))",
        @dx.FunctionResultTypeAt("", 1, 51, "i32/T", "bool/T"),
      ),
      ("(fn f [] _ 42)", @dx.UnknownTypeAt("", 1, 10, "_")),
      (
        "(fn/private f [] _ 42) (export \"f\" f)",
        @dx.UnknownTypeAt("", 1, 18, "_"),
      ),
      ("(fn (f A) [(x A)] _ x)", @dx.UnknownTypeAt("", 1, 19, "_")),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "private result inference respects imported ownership and private nominal types" {
  let dep =
    #|(struct/private (Box A) [(value A)])
    #|(fn/private boxed [(n i32/T)] _ (new Box (array/literal i32/T n)))
    #|(fn read [] i32/T (array/get (get (boxed 42) value) 0))
  let source = "(import dep) (fn/private boxed [] _ false) (fn run [] i32/T (dep/read))"
  let wat = @dx.compile_source_with_loader(source, _ => dep)
  assert_eq(
    wat,
    @dx.compile_source_with_loader(source, _ => {
      dep.replace(old=" _ ", new=" (Box (array/T i32/T)) ")
    }),
  )
}

///|
test "private result inference keeps deep forward dependencies off the host stack" {
  let out = StringBuilder()
  for i in 0..<1200 {
    out.write_string("(fn/private next\{i} [] _ (next\{i+1}))\n")
  }
  out.write_string("(fn/private next1200 [] _ 42)")
  ignore(
    @dx.compile_source_with_loader(out.to_string(), _ => "", emit_wat=false),
  )
}

///|
test "generic private result inference resolves rigid and specialized queries" {
  let source =
    #|(fn/private (wrap A) [(item A)] _ (id item))
    #|(fn/private (id B) [(x B)] _ x)
    #|(fn answer [] i32/T (wrap 42))
    #|(fn flag [] bool/T (wrap true))
    #|(fn main [] unit/T ())
  let explicit = source
    .replace(old="_ (id", new="A (id")
    .replace(old="_ x)", new="B x)")
  for command in [true, false] {
    let expected = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for
      (line, column, ty) in [
        (1, 14, "(-> A A)"),
        (1, 33, "A"),
        (1, 36, "(-> A A)"),
        (2, 28, "B"),
        (3, 22, "(-> i32/T i32/T)"),
        (4, 21, "(-> bool/T bool/T)"),
      ] {
      let answers = []
      let code = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty], msg="\{line}:\{column}")
      assert_eq(code, expected)
    }
  }
}

///|
test "generic private result inference checks unused bodies, bounds, recursion and defaults" {
  for
    (source, expected) in [
      (
        "(fn/private (id A) [(x A)] _ (+ x 1))",
        @dx.ArgumentTypeAt("", 1, 33, "+", 1, "i32/T", "A"),
      ),
      (
        "(fn/private (id A) [(x A)] _ (id x))",
        @dx.CannotInferFunctionResultAt("", 1, 28, "id"),
      ),
      (
        "(fn/private (f i32/T) [(x i32/T)] _ 42)",
        @dx.CannotInferFunctionResultAt("", 1, 35, "f"),
      ),
      (
        "(fn/private (f _) [(x _)] _ x)",
        @dx.CannotInferFunctionResultAt("", 1, 27, "f"),
      ),
      (
        "(import std/equal)\n(fn/private (bad A) [(x A)] _ (equal/same x x))",
        @dx.MissingImplAt("", 2, 32, "equal/same", "equal/Eq", "A", required_by=[]),
      ),
      (
        "(trait Measure (read [Self] i32/T :default fallback))\n(fn/private (fallback A) [(x A)] _ true)",
        @dx.ImplSignatureAt(
          "",
          1,
          44,
          "Measure",
          "read",
          "fallback",
          ReturnType("i32/T", "bool/T"),
        ),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg="\{source}")
  }
}

///|
test "partial private result inference preserves alias hole queries and checked output" {
  let source =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(type/alias (Flip E A) (r/T A E))
    #|(fn/private (wrap A) [(x A)] (o/T _) (variant _ Some x))
    #|(fn/private split [(x i32/T)] (Flip _ _)
    #|  (if (= x 0) (return (variant _ Err false)) (variant _ Ok x)))
    #|(fn answer [] i32/T (o/value-or (wrap (r/value-or (split 42) 0)) 0))
    #|(fn main [] unit/T (do (answer) ()))
  let explicit = source
    .replace(old="(o/T _)", new="(o/T A)")
    .replace(old="(Flip _ _)", new="(Flip bool/T i32/T)")
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(explicit, _ => "", command~)
    for
      (line, column, expected) in [
        (4, 35, "A"),
        (5, 37, "bool/T"),
        (5, 39, "i32/T"),
        (4, 14, "(-> A (o/T A))"),
        (5, 13, "(-> i32/T (r/T i32/T bool/T))"),
      ] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg="\{line}:\{column}")
      assert_eq(got, wat)
    }
  }
}

///|
test "partial private result inference locates the missing slot or fixed mismatch" {
  let prefix = "(import std/option) (import std/result) (type/alias (Flip E A) (result/T A E))\n"
  for
    (body, expected) in [
      (
        "(fn/private f [] (option/T _) (variant _ None)) (fn use [] (option/T i32/T) (f))",
        @dx.CannotInferFunctionResultAt("", 2, 28, "f"),
      ),
      (
        "(fn/private f [] (Flip _ _) (variant _ Err false))",
        @dx.CannotInferFunctionResultAt("", 2, 26, "f"),
      ),
      (
        "(fn/private f [] (result/T _ _) (variant _ Ok 42))",
        @dx.CannotInferFunctionResultAt("", 2, 30, "f"),
      ),
      (
        "(fn/private f [] (array/T _) (if true (return (array/literal _)) (array/literal _)))",
        @dx.CannotInferFunctionResultAt("", 2, 27, "f"),
      ),
      (
        "(fn/private f [] (array/T _) (select (array/literal _) (array/literal _) true))",
        @dx.CannotInferFunctionResultAt("", 2, 27, "f"),
      ),
      (
        "(fn/private f [] (array/T (result/T bool/T _)) (if true (array/literal _) (array/literal _ (variant (result/T i32/T bool/T) Ok 1))))",
        @dx.TypeArgumentMismatchAt("", 2, 37, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(fn/private f [] (array/T _) (array/literal _))",
        @dx.CannotInferFunctionResultAt("", 2, 27, "f"),
      ),
      (
        "(fn/private f [] (option/T _) (f))",
        @dx.CannotInferFunctionResultAt("", 2, 28, "f"),
      ),
      (
        "(fn/private f [] (result/T bool/T _) (variant _ Ok 42))",
        @dx.TypeArgumentMismatchAt("", 2, 28, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(fn f [] (option/T _) (variant _ Some 42))",
        @dx.UnknownTypeAt("", 2, 20, "_"),
      ),
      (
        "(fn/private f [] (option/T _) (variant _ Some 42)) (export \"f\" f)",
        @dx.UnknownTypeAt("", 2, 28, "_"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(prefix + body, _ => "", emit_wat=false),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "private array exits preserve generic result and literal queries" {
  let source =
    #|(type/alias (Items A) (array/T A))
    #|(fn/private (pick A) [(flag bool/T) (x A)] (Items _)
    #|  (if flag (return (array/literal _)) (array/literal _ x)))
    #|(fn main [] unit/T (do (pick true 42) ()))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => "", command~)
    for (line, column) in [(2, 51), (3, 35)] {
      let answers = []
      let got = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, ["A"])
      assert_eq(got, wat)
    }
  }
}
