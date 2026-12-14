///|
test "local generic alias type queries distinguish a binding from its uses" {
  let source =
    #|(fn (identity A) [(x A)] A x)
    #|(fn answer [] i32/T
    #|  (let pass identity
    #|    (if (pass true) (pass 42) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let plain = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    (line, column, expected) in [
      (3, 8, "(-> A A)"),
      (3, 13, "(-> A A)"),
      (4, 10, "(-> bool/T bool/T)"),
      (4, 22, "(-> i32/T i32/T)"),
    ] {
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [expected])
    assert_eq(queried, plain)
  }
}

///|
test "local generic alias preserves bounds and rejects ambiguous escapes" {
  let prefix = "(fn (identity A) [(x A)] A x) "
  for
    (source, expected) in [
      (
        "(fn f [] i32/T (let pass identity (let _ pass 42)))",
        @dx.CannotInfer("A"),
      ),
      (
        "(fn f [] i32/T (let pass (do identity) (pass 42)))",
        @dx.CannotInfer("A"),
      ),
      (
        "(fn f [] bool/T (let (pass (-> i32/T i32/T)) identity (pass true)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn f [] bool/T (let (identity (-> i32/T i32/T)) identity ((identity bool/T) true)))",
        @dx.WrongArity("identity", 0),
      ),
      (
        "(import std/equal) (struct Token []) (fn f [(x Token)] bool/T (let same equal/same (same x x)))",
        @dx.MissingImpl("equal/Eq", "Token"),
      ),
      (
        "(import std/equal) (fn (f T) [(x T)] bool/T (let same equal/same (same x x)))",
        @dx.MissingImpl("equal/Eq", "T"),
      ),
      (
        "(import std/option :as o) (fn f [] bool/T (let pass option/value-or true))",
        @dx.MissingImport("option/value-or"),
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected))
  }
}

///|
test "local generic alias needs no specialization until used" {
  let source =
    #|(fn (id T) [(x T)] T x)
    #|(fn main [] unit/T (let untyped id ()))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(command.contains("ref.func"), msg=command)
  assert_false(command.contains("call 1"), msg=command)
}

///|
test "forwarding lambdas preserve named specialization and type queries" {
  let source =
    #|(fn (id A) [(v A)] A v)
    #|(fn answer [] i32/T
    #|  (let keep (lambda [x] (id x))
    #|    (if (keep true) (keep 42) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let named = source.replace(old="(lambda [x] (id x))", new="id")
  for command in [true, false] {
    let expected = @dx.compile_source_with_loader(named, _ => "", command~)
    for
      (line, column, ty) in [
        (3, 8, "(-> A A)"),
        (3, 14, "(-> A A)"),
        (3, 22, "A"),
        (3, 26, "(-> A A)"),
        (3, 29, "A"),
        (4, 10, "(-> bool/T bool/T)"),
        (4, 22, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty], msg="\{line}:\{column}")
      assert_eq(wat, expected)
    }
  }
}

///|
test "forwarding lambdas check bounds at each call including symbolic bodies" {
  for
    (signature, ty) in [("bad [(t Token)]", "Token"), ("(bad T) [(t T)]", "T")] {
    let source =
      $|(import std/hash)
      $|(struct Token [])
      $|(fn \{signature} i32/T
      $|  (let code (lambda [x] (hash/of x))
      $|    (do (code 42) (code t))))
    for
      input in [
        source,
        source.replace(old="(lambda [x] (hash/of x))", new="hash/of"),
      ] {
      let forms = @dx.read(input)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(err, Some(@dx.MissingImpl("std/hash/Hash", ty)))
    }
  }
}

///|
test "forwarding lambdas require plain arguments and positional uses" {
  for
    (body, expected) in [
      (
        "(let f (lambda [x] (id (do x))) (do (f true) (f 42)))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(let f (lambda [x] (id x)) (do (f true) (f 42) (let a (array/literal _ f) 42)))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(let f (lambda [id] (id id)) (do (f true) (f 42)))",
        @dx.ExpectedCallable("bool/T"),
      ),
      (
        "(let f (lambda [x] (id :v x)) (do (f 1) (f :v 2)))",
        @dx.WrongArity("f", 1),
      ),
      (
        "(let f (lambda [x] (id x)) (do (f 1) (f :v 2)))",
        @dx.WrongArity("f", 1),
      ),
      (
        "(let/* [(id (lambda [(n i32/T)] n)) (f (lambda [x] (id x)))] (do (f 1) (f true)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(
      "(fn (id A) [(v A)] A v) (fn run [] i32/T " + body + ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=body)
  }
}

///|
test "reordered forwarding lambdas distinguish the local and target signatures" {
  let source =
    #|(fn (choose A B) [(a A) (b B)] A a)
    #|(fn answer [] i32/T
    #|  (let pick (lambda [x y] (choose y x))
    #|    (if (pick 0 true) (apply pick false 42) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  for (call, x, y) in [("choose y x", 37, 35), ("choose :b x :a y", 38, 43)] {
    let positional = source
    let source = positional.replace(old="choose y x", new=call)
    for command in [true, false] {
      let plain = @dx.compile_source_with_loader(positional, _ => "", command~)
      assert_eq(
        @dx.compile_source_with_loader(source, _ => "", command~),
        plain,
      )
      for
        (line, column, row, col) in [
          (3, 28, 1, 6),
          (3, y, 3, 24),
          (3, x, 3, 22),
          (4, 10, 3, 8),
          (4, 30, 3, 8),
        ] {
        let answers = []
        let wat = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          definition_at=(line, column, fn(_, l, c) { answers.push((l, c)) }),
        )
        assert_eq(answers, [(row, col)], msg="\{line}:\{column}")
        assert_eq(wat, plain)
      }
      for
        (line, column, expected) in [
          (3, 8, "(-> B A A)"),
          (3, 14, "(-> B A A)"),
          (3, 22, "B"),
          (3, 24, "A"),
          (3, 28, "(-> A B A)"),
          (3, y, "A"),
          (3, x, "B"),
          (4, 10, "(-> i32/T bool/T bool/T)"),
          (4, 30, "(-> bool/T i32/T i32/T)"),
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
}

///|
test "reordered forwarding lambdas check the bound on the moved argument" {
  for (header, ty) in [("bad [(t Token)]", "Token"), ("(bad T) [(t T)]", "T")] {
    for args in ["y x", ":other x :x y"] {
      let source =
        $|(import std/hash)
        $|(struct Token [])
        $|(fn (code (A hash/Hash) B) [(x A) (other B)] i32/T (hash/of x))
        $|(fn \{header} i32/T
        $|  (let f (lambda [x y] (code \{args}))
        $|    (do (f t 42) (apply f 42 t))))
      let forms = @dx.read(source)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(err, Some(@dx.MissingImpl("std/hash/Hash", ty)))
    }
  }
}

///|
test "reordered forwarding lambdas cannot drop a parameter or capture a value" {
  for args in ["x x", "x captured", ":b x :a x", ":b captured :a x"] {
    let source =
      $|(fn (choose A B) [(a A) (b B)] A a)
      $|(fn answer [(captured bool/T)] i32/T
      $|  (let f (lambda [x y] (choose \{args}))
      $|    (do (f true 0) (f 42 0))))
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.TypeMismatch("bool/T", "i32/T")))
  }
}

///|
test "labeled forwarding lambdas diagnose the written imported call" {
  let lib = "(fn (choose A B) [(a A) (b B)] A a)"
  for
    (args, col, message) in [
      (":b x :b y", 42, "argument :b supplied twice"),
      (":b x :c y", 42, "unknown argument label :c"),
      (":b x", 37, "missing required argument :a"),
      (":a x", 28, "missing required argument :b"),
      (":b x :a", 42, "missing value for :a"),
    ] {
    let source =
      $|(import pick :as k)
      $|(fn answer [] i32/T
      $|  (let pick (lambda [x y] (k/choose \{args}))
      $|    (if (pick 0 true) (pick false 42) 0)))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => lib))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentLabelAt("", 3, col, "k/choose", message)),
      msg=args,
    )
  }
}

///|
test "forwarding lambdas supply imported defaults without inheriting omissions" {
  let lib =
    #|(fn (pick A) [(x A) (y A) (first bool/T :default true)] A
    #|  (if first x y))
  for
    (params, args, first, second, signature) in [
      (
        "a b flag", "a b flag", "true false true", "0 42 false", "(-> A A bool/T A)",
      ),
      (
        "flag a b", ":first flag :y b :x a", "true true false", "false 0 42", "(-> bool/T A A A)",
      ),
    ] {
    let source =
      $|(import pick :as p)
      $|(fn answer [] i32/T
      $|  (let f (lambda [\{params}] (p/pick \{args}))
      $|    (if (f \{first}) (f \{second}) 0)))
      $|(export "probe" answer)
      $|(fn main [] unit/T ())
    for command in [false, true] {
      let types = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => lib,
        command~,
        type_at=(3, 8, fn(t) { types.push(t) }),
      )
      assert_eq(types, [signature])
      assert_eq(
        wat,
        @dx.compile_source_with_loader(
          source,
          _ => lib.replace(old=" :default true", new=""),
          command~,
        ),
      )
      let missing = source.replace(
        old="(f " + first + ")",
        new="(f true false)",
      )
      let err = try {
        ignore(@dx.compile_source_with_loader(missing, _ => lib, command~))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(
        err,
        Some(@dx.CallArityAt("", 4, 10, "f", 3, 2, type_arguments=false)),
      )
    }
  }
}

///|
test "optional forwarding lambdas distinguish payloads from option values through aliases" {
  let lib =
    #|(import std/option :as o)
    #|(fn (box A) [(item (o/T A) :optional)] (o/T A) item)
  for
    (body, target, input, flag, number) in [
      ("w/box :item x", 30, "A", "true", "42"),
      (
        "apply w/box x", 36, "(o/T A)", "(variant (o/T bool/T) None)", "(variant o/T Some 42)",
      ),
    ] {
    let source =
      $|(import boxes :as w)
      $|(import std/option :as o)
      $|(fn main [] unit/T
      $|  (let/* [(pack (lambda [x] (\{body})))
      $|    (again pack)]
      $|    (do (again \{flag}) (apply again \{number}) ())))
    for command in [true, false] {
      let plain = @dx.compile_source_with_loader(source, _ => lib, command~)
      // In-order forwarding should need no extra stores or wrapper body.
      let invoke = if input == "A" { "again" } else { "apply again" }
      let direct =
        $|(import boxes :as w)
        $|(import std/option :as o)
        $|(fn main [] unit/T
        $|  (let/* [(pack w/box) (again pack)]
        $|    (do (\{invoke} \{flag}) (\{invoke} \{number}) ())))
      assert_eq(
        plain,
        @dx.compile_source_with_loader(direct, _ => lib, command~),
      )
      for
        (line, column, expected) in [
          (4, 12, "(-> " + input + " (o/T A))"),
          (4, 26, input),
          (4, target, "(-> (o/T A) (o/T A))"),
          (4, 42, input),
          (
            6,
            10,
            "(-> " + input.replace(old="A", new="bool/T") + " (o/T bool/T))",
          ),
        ] {
        let answers = []
        let queried = @dx.compile_source_with_loader(
          source,
          _ => lib,
          command~,
          type_at=(line, column, fn(ty) { answers.push(ty) }),
        )
        assert_eq(answers, [expected], msg="\{body} at \{line}:\{column}")
        assert_eq(queried, plain)
      }
      let missing = source.replace(old="(again " + flag + ")", new="(again)")
      let err = try {
        ignore(@dx.compile_source_with_loader(missing, _ => lib, command~))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(
        err,
        Some(@dx.CallArityAt("", 6, 10, "again", 1, 0, type_arguments=false)),
      )
    }
  }
}

///|
test "forwarding lambdas use imported opaque defaults at each specialization" {
  let lib =
    #|(enum/opaque Mode (Last) (First))
    #|(fn (pick A) [(x A) (y A) (mode Mode :default (variant _ First))] A
    #|  (match mode ((First) x) ((Last) y)))
  let source =
    #|(import selection :as s)
    #|(fn answer [] i32/T
    #|  (let pick (lambda [x y] (s/pick x y))
    #|    (if (pick true false) (apply pick 42 0) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let named = source
    .replace(old="(lambda [x y] (s/pick x y))", new="s/pick")
    .replace(old="apply pick", new="pick")
  for command in [false, true] {
    let types = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => lib,
      command~,
      type_at=(3, 8, fn(t) { types.push(t) }),
    )
    assert_eq(types, ["(-> A A A)"])
    assert_eq(wat, @dx.compile_source_with_loader(named, _ => lib, command~))
    let missing = source.replace(old="apply pick 42 0", new="apply pick 42")
    let err = try {
      ignore(@dx.compile_source_with_loader(missing, _ => lib, command~))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.CallArityAt("", 4, 28, "apply", 2, 1, type_arguments=false)),
    )
  }
}

///|
test "forwarding lambdas cannot omit a default inside apply" {
  let source =
    #|(fn (pick A) [(x A) (y A) (first bool/T :default true)] A (if first x y))
    #|(fn main [] unit/T
    #|  (let f (lambda [x y] (apply pick x y))
    #|    (do (f true false) (f 42 0) ())))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.CallArityAt("", 3, 25, "apply", 3, 2, type_arguments=false)),
  )
}

///|
test "repeated forwarding inputs retain the bound on the second type" {
  for (header, ty) in [("bad [(t Token)]", "Token"), ("(bad T) [(t T)]", "T")] {
    let source =
      $|(import std/hash)
      $|(struct Token [])
      $|(fn (code A (B hash/Hash)) [(other A) (x B)] i32/T (hash/of x))
      $|(fn \{header} i32/T
      $|  (let f (lambda [x] (code :x x :other x))
      $|    (do (f 42) (apply f t))))
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.MissingImpl("std/hash/Hash", ty)))
  }
}

///|
test "repeated forwarding inputs distinguish target and local type queries" {
  let source =
    #|(fn (choose A B) [(a A) (b B)] B b)
    #|(fn answer [] i32/T
    #|  (let pick (lambda [x] (choose x x))
    #|    (if (pick true) (apply pick 42) 0)))
  let plain = @dx.compile_source_with_loader(source, _ => "")
  for
    (line, column, expected) in [
      (3, 8, "(-> A A)"),
      (3, 22, "A"),
      (3, 26, "(-> A B B)"),
      (3, 33, "A"),
      (3, 35, "A"),
      (4, 10, "(-> bool/T bool/T)"),
      (4, 28, "(-> i32/T i32/T)"),
    ] {
    let answers = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      type_at=(line, column, fn(t) { answers.push(t) }),
    )
    assert_eq(answers, [expected], msg="\{line}:\{column}")
    assert_eq(wat, plain)
  }
  let definitions = []
  ignore(
    @dx.compile_source_with_loader(
      source,
      _ => "",
      definition_at=(3, 35, fn(_, l, c) { definitions.push((l, c)) }),
    ),
  )
  assert_eq(definitions, [(3, 22)])
}

///|
test "forwarding callbacks use local signatures and allocate only for value uses" {
  let source =
    #|(fn (choose A B) [(a A) (b B)] B b)
    #|(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))
    #|(fn answer [] i32/T
    #|  (let pick (lambda [x] (choose x x))
    #|    (if (invoke pick true) (invoke pick 42) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, ty) in [
        (4, 8, "(-> A A)"),
        (4, 26, "(-> A B B)"),
        (5, 17, "(-> bool/T bool/T)"),
        (5, 36, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(t) { answers.push(t) }),
      )
      assert_eq(answers, [ty], msg="\{line}:\{column}")
      assert_eq(wat, plain)
    }
    let direct = source.replace_all(old="invoke pick", new="pick")
    let wat = @dx.compile_source_with_loader(direct, _ => "", command~)
    assert_false(wat.contains("struct.new $env"), msg=wat)
    assert_false(wat.contains("ref.func"), msg=wat)
  }
}

///|
test "forwarding callbacks enforce bounds on repeated inputs" {
  let source =
    #|(import std/hash)
    #|(struct Token [])
    #|(fn (code A (B hash/Hash)) [(other A) (x B)] i32/T (hash/of x))
    #|(fn (invoke A B) [(f (-> A B)) (x A)] B (f x))
    #|(fn bad [(item Token)] i32/T
    #|  (let f (lambda [x] (code x x))
    #|    (do (invoke f 42) (invoke f item))))
  let forms = @dx.read(source)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.MissingImpl("std/hash/Hash", "Token")))
}
