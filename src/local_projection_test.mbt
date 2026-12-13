///|
test "local projection queries separate abstract inputs from call specializations" {
  let source =
    #|(fn answer [] i32/T
    #|  (let keep (lambda [x] x)
    #|    (if (keep true) (keep 42) 0)))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (2, 8, "(-> T0 T0)"),
        (2, 14, "(-> T0 T0)"),
        (2, 22, "T0"),
        (2, 25, "T0"),
        (3, 10, "(-> bool/T bool/T)"),
        (3, 22, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg="\{line}:\{column}")
      assert_eq(queried, plain)
    }
    assert_false(plain.contains("call_ref"))
    assert_false(plain.contains("ref.func"))
  }
}

///|
test "local projections preserve annotations and captured values" {
  for
    init in [
      "(lambda [(x i32/T)] x)", "(lambda [x] i32/T x)", "(lambda [x] (do (array/set state 0 x) x))",
      "(lambda [x] (array/get state 0))",
    ] {
    let source =
      $|(fn run [] bool/T
      $|  (let/* [(state (array/literal i32/T 0)) (keep \{init})]
      $|    (do (keep 1) (keep false))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", 3, 24, "keep", 1, "i32/T", "bool/T")),
      msg=init,
    )
  }
}

///|
test "local projections check caller result and parameter names" {
  let err = try {
    ignore(
      @dx.compile_source_with_loader(
        "(fn run [] bool/T (let k (lambda [x] x) (and (k true) (k 1))))",
        _ => "",
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 1, 55, "and", 2, "bool/T", "i32/T")),
  )
  let forms = @dx.read(
    "(fn run [] i32/T (let k (lambda [x x] x) (do (k 1 true) (k 2 3))))",
  )
  let duplicate = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(duplicate, Some(@dx.DuplicateName("x")))
}
