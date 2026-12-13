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

///|
test "local projection callback queries follow the receiving type" {
  let source =
    #|(fn (invoke A) [(f (-> A A)) (item A)] A (f item))
    #|(fn main [] unit/T
    #|  (let id (lambda [x] x)
    #|    (do (invoke id true) (invoke id 42) ())))
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> T0 T0)"),
        (4, 17, "(-> bool/T bool/T)"),
        (4, 34, "(-> i32/T i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, plain)
    }
  }
}

///|
test "local projection callbacks respect result constraints" {
  let source =
    #|(fn (invoke A) [(f (-> A A)) (item A)] A (f item))
    #|(fn answer [] bool/T
    #|  (let id (lambda [x] x)
    #|    (and (invoke id true) (invoke id 42))))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 4, 38, "invoke", 2, "bool/T", "i32/T")),
  )
}

///|
test "local projection callback errors point to the current lambda" {
  let source =
    #|(fn (invoke A) [(f (-> A A)) (value A)] A (f value))
    #|(fn answer [] i32/T
    #|  (let/* [(first (lambda [x] x))
    #|    (ok (and (first true) (first true)))
    #|    (next (lambda [item] item))]
    #|    (do (invoke next (trap)) (invoke next (trap)) 42)))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(err, Some(@dx.CannotInferLambdaParameterAt("", 5, 20, "item")))
}

///|
test "local projection callbacks resolve fixed receiver aliases before shadowing" {
  let source =
    #|(fn flag [(f (-> bool/T bool/T))] bool/T (f true))
    #|(fn number [(f (-> i32/T i32/T))] i32/T (f 42))
    #|(fn answer [] i32/T
    #|  (let/* [(id (lambda [x] x))
    #|    (run flag)
    #|    (flag number)]
    #|    (if (run id) (flag id) 0)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (col, expected) in [(14, "(-> bool/T bool/T)"), (24, "(-> i32/T i32/T)")] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(7, col, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(wat, plain)
    }
    for
      (annotation, col, name, wanted, got) in [
        ("bool/T", 24, "flag", "i32/T", "bool/T"),
        ("i32/T", 14, "run", "bool/T", "i32/T"),
      ] {
      let fixed = source.replace(old="[x]", new="[(x \{annotation})]")
      let err = try {
        ignore(@dx.compile_source_with_loader(fixed, _ => "", command~))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(
        err,
        Some(
          @dx.ArgumentTypeAt(
            "",
            7,
            col,
            name,
            1,
            "(-> \{wanted} \{wanted})",
            "(-> \{got} \{got})",
          ),
        ),
      )
    }
  }
}

///|
test "local enum lambdas report abstract and specialized signatures" {
  let source =
    #|(enum (Box A) (Put A))
    #|(fn run [] (Box i32/T)
    #|  (let wrap (lambda [x] (variant Box Put x))
    #|    (let _ (wrap true) (wrap 42))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> A (Box A))"),
        (3, 22, "A"),
        (3, 38, "(-> A (Box A))"),
        (3, 42, "A"),
        (4, 13, "(-> bool/T (Box bool/T))"),
        (4, 25, "(-> i32/T (Box i32/T))"),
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
  }
}

///|
test "local enum lambdas preserve nominal result and payload types" {
  for want in ["(Other i32/T)", "(Box bool/T)"] {
    let source =
      $|(enum (Box A) (Put A))
      $|(enum (Other A) (Put A))
      $|(fn run [] \{want}
      $|  (let wrap (lambda [x] (variant Box Put x))
      $|    (let _ (wrap true) (wrap 42))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.FunctionResultTypeAt("", 4, 3, want, "(Box i32/T)")),
    )
  }
}

///|
test "local enum lambdas respect opaque constructor ownership" {
  let modules = {
    "vault": (
      #|(enum/opaque (T A) (Store A))
      #|(fn make [] (T i32/T)
      #|  (let wrap (lambda [x] (variant T Store x))
      #|    (let _ (wrap true) (wrap 42))))
    ),
  }
  let valid = "(import vault) (fn run [] (vault/T i32/T) (vault/make))"
  ignore(@dx.compile_wat_with_modules(@dx.read(valid), modules))
  let invalid =
    #|(import vault)
    #|(fn run [] (vault/T i32/T)
    #|  (let wrap (lambda [x] (variant vault/T Store x))
    #|    (let _ (wrap true) (wrap 42))))
  let err = try {
    ignore(@dx.compile_wat_with_modules(@dx.read(invalid), modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.OpaqueEnum("vault/T")))
}

///|
test "local enum lambdas enforce shared payload types and exclude captures" {
  let repeated =
    #|(enum (Twice A) (Both A A))
    #|(fn run [] (Twice bool/T)
    #|  (let wrap (lambda [x y] (variant Twice Both x y))
    #|    (let _ (wrap true true) (wrap true 42))))
  let captured =
    #|(enum (Box A) (Put A i32/T))
    #|(fn run [] (Box bool/T)
    #|  (let/* [(seed (array/literal i32/T 0))
    #|    (wrap (lambda [x] (variant Box Put x (array/get seed 0))))
    #|    (_ (wrap 42))]
    #|    (wrap true)))
  for
    (source, line, column, slot, expected, actual) in [
      (repeated, 4, 40, 2, "bool/T", "i32/T"),
      (captured, 6, 11, 1, "i32/T", "bool/T"),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", line, column, "wrap", slot, expected, actual)),
    )
  }
}

///|
test "local record lambdas distinguish field, parameter and type order" {
  let source =
    #|(struct (Row B C A) [(last C) (first A) (middle B)])
    #|(fn run [] (Row bool/T bool/T bool/T)
    #|  (let row (lambda [x y z] (new Row z x y))
    #|    (let _ (row true 42 (i64/from-i32 0)) (row true true true))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> A B C (Row B C A))"),
        (3, 37, "C"),
        (3, 39, "A"),
        (4, 13, "(-> bool/T i32/T i64/T (Row i32/T i64/T bool/T))"),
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
  }
}

///|
test "local record lambdas enforce shared type parameters" {
  let source =
    #|(struct (Pair A) [(left A) (right A)])
    #|(fn run [] (Pair bool/T)
    #|  (let make (lambda [x y] (new Pair x y))
    #|    (let _ (make 1 2) (make true 42))))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 4, 34, "make", 2, "bool/T", "i32/T")),
  )
}

///|
test "local record lambdas respect opaque ownership even with a cached template" {
  let modules = {
    "vault": (
      #|(struct/opaque (T A) [(item A)])
      #|(fn make [] (T i32/T)
      #|  (let wrap (lambda [x] (new T x))
      #|    (let _ (wrap true) (wrap 42))))
    ),
  }
  let valid = "(import vault) (fn run [] (vault/T i32/T) (vault/make))"
  ignore(@dx.compile_wat_with_modules(@dx.read(valid), modules))
  let invalid =
    #|(fn forge [] (vault/T i32/T)
    #|  (let wrap (lambda [x] (new vault/T x))
    #|    (let _ (wrap true) (wrap 42))))
  let err = try {
    ignore(
      @dx.compile_wat_with_modules(@dx.read(valid + " " + invalid), modules),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.OpaqueRecord("vault/T")))
}

///|
test "nested constructor lambdas check shared and missing evidence per call" {
  let shared =
    #|(enum (Group A) (Chunk (array/T A) (array/T A)))
    #|(fn run [] (Group bool/T)
    #|  (let wrap (lambda [a b] (variant Group Chunk a b))
    #|    (let _ (wrap (array/literal i32/T 0) (array/literal i32/T 1))
    #|      (wrap (array/literal bool/T true) (array/literal i32/T 1)))))
  let missing =
    #|(struct (Batch A) [(items (array/T A))])
    #|(fn run [] (Batch i32/T)
    #|  (let wrap (lambda [xs] (new Batch xs))
    #|    (let _ (wrap (array/literal _))
    #|      (wrap (array/literal i32/T 42)))))
  let phantom =
    #|(type/alias (Ignore A B) (array/T A))
    #|(type/alias (Fixed X) (Ignore i32/T X))
    #|(struct (Hidden A) [(items (Fixed A))])
    #|(fn run [] (Hidden bool/T)
    #|  (let wrap (lambda [xs] (new Hidden xs))
    #|    (let _ (wrap (array/literal i32/T 42))
    #|      (wrap (array/literal i32/T 1)))))
  for
    (source, expected) in [
      (
        shared,
        @dx.ArgumentTypeAt(
          "", 5, 41, "wrap", 2, "(array/T bool/T)", "(array/T i32/T)",
        ),
      ),
      (missing, @dx.CannotInferArrayAt("", 4, 33)),
      (phantom, @dx.CannotInferTypeArgumentAt("", 5, 31, "Hidden", "A")),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "local record lambdas locate missing fields and omitted type evidence" {
  let required =
    #|(struct (Entry A) [(value A) (mut visits i32/T) (limit i32/T :default 5)])
    #|(fn run [] (Entry bool/T)
    #|  (let wrap (lambda [value] (new Entry {:value}))
    #|    (let _ (wrap 42) (wrap true))))
  let absent =
    #|(import std/option :as o)
    #|(struct (Entry A B) [(value A) (note (o/T B) :optional)])
    #|(fn run [] (Entry bool/T i32/T)
    #|  (let wrap (lambda [value] (new Entry {:value}))
    #|    (let _ (wrap 42) (wrap true))))
  for
    (source, expected) in [
      (required, @dx.MissingFieldAt("", 3, 40, "Entry", "visits")),
      (absent, @dx.CannotInferTypeArgumentAt("", 4, 34, "Entry", "B")),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "local record lambdas distinguish optional storage and payload queries" {
  let source =
    #|(import std/option :as o)
    #|(struct (Entry A) [(value (o/T A) :optional)])
    #|(fn run [] (Entry i32/T)
    #|  (let wrap (lambda [x] (new Entry {value x}))
    #|    (let _ (wrap true) (wrap 42))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (column, expected) in [
        (8, "(-> A (Entry A))"),
        (37, "(o/T A)"),
        (43, "A"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(4, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, plain)
    }
  }
}

///|
test "local constructor aliases keep fixed arguments and diagnose discarded parameters" {
  let fixed =
    #|(struct (Pair A B) [(first A) (second B)])
    #|(type/alias (Tagged A) (Pair A bool/T))
    #|(fn run [] (Pair i32/T bool/T)
    #|  (let row (lambda [x y] (new Tagged x y))
    #|    (let _ (row true true) (row 42 1))))
  let discarded =
    #|(struct (Box A) [(value A)])
    #|(type/alias (Wrapper A Tag) (Box A))
    #|(fn run [] bool/T
    #|  (let/* [(wrap (lambda [x] (new Wrapper x)))
    #|    (a (wrap 42))
    #|    (b (wrap true))]
    #|    (and (= (get a value) 42) (get b value))))
  for
    (source, expected) in [
      (fixed, @dx.ArgumentTypeAt("", 5, 36, "row", 2, "bool/T", "i32/T")),
      (discarded, @dx.CannotInferTypeArgumentAt("", 4, 34, "Wrapper", "Tag")),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "local constructor aliases cannot expose an opaque representation" {
  for
    (declaration, build, expected) in [
      (
        "(struct/opaque (T A) [(item A)])",
        "(new Box x)",
        @dx.OpaqueRecord("vault/T"),
      ),
      (
        "(enum/opaque (T A) (Store A))",
        "(variant Box Store x)",
        @dx.OpaqueEnum("vault/T"),
      ),
    ] {
    let library =
      $|\{declaration}
      $|(type/alias (Box X) (T X))
      $|(fn make [] (T i32/T)
      $|  (let wrap (lambda [x] \{build})
      $|    (let _ (wrap true) (wrap 42))))
    let source = "(import vault) (fn run [] (vault/T i32/T) (vault/make))"
    ignore(@dx.compile_source_with_loader(source, _ => library))
    let forged = build.replace(old="Box", new="vault/Box")
    let invalid =
      $|\{source}
      $|(fn forge [] (vault/T i32/T)
      $|  (let wrap (lambda [x] \{forged})
      $|    (let _ (wrap true) (wrap 42))))
    let err = try {
      ignore(@dx.compile_source_with_loader(invalid, _ => library))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "local case references expose generic and concrete types without a direct-call closure" {
  let source =
    #|(enum (Box A) (Put A))
    #|(fn run [] (Box i32/T)
    #|  (let wrap (variant/fn Box Put)
    #|    (let _ (wrap true) (wrap 42))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_false(plain.contains("ref.func"))
    assert_false(plain.contains("call_ref"))
    for
      (line, column, expected) in [
        (3, 8, "(-> A (Box A))"),
        (3, 14, "(-> A (Box A))"),
        (3, 29, "(-> A (Box A))"),
        (4, 13, "(-> bool/T (Box bool/T))"),
        (4, 25, "(-> i32/T (Box i32/T))"),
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
  }
}

///|
test "local case references report missing ownership evidence and arity at source" {
  for
    body in [
      "()", "(let _ (empty) ())", "(let alias empty (let _ (apply alias) ()))",
    ] {
    let source =
      $|(import std/option :as o)
      $|(fn run [] unit/T
      $|  (let empty (variant/fn o/T None)
      $|    \{body}))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.CannotInferTypeArgumentAt("", 3, 26, "o/T", "Item")),
    )
  }
  let wrong =
    #|(enum (Box A) (Put A))
    #|(fn run [] (Box i32/T)
    #|  (let wrap (variant/fn Box Put)
    #|    (let _ (wrap true) (wrap true 42))))
  let error = try {
    ignore(@dx.compile_source_with_loader(wrong, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.CallArityAt("", 4, 25, "wrap", 1, 2, type_arguments=false)),
  )
}

///|
test "local case references respect opaque enums through imported aliases" {
  let library =
    #|(enum/opaque (T A) (Put A))
    #|(type/alias (Box X) (T X))
    #|(fn make [] (T i32/T)
    #|  (let wrap (variant/fn Box Put) (wrap 42)))
  let valid = "(import vault) (fn run [] (vault/T i32/T) (vault/make))"
  ignore(@dx.compile_source_with_loader(valid, _ => library))
  for owner in ["vault/Box", "vault/T"] {
    let invalid =
      $|\{valid}
      $|(fn forge [] (vault/T i32/T)
      $|  (let wrap (variant/fn \{owner} Put) (wrap 42)))
    let error = try {
      ignore(@dx.compile_source_with_loader(invalid, _ => library))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.OpaqueEnum("vault/T")))
  }
}

///|
test "partial case references retain enclosing parameters in queries" {
  let source =
    #|(import std/result :as r)
    #|(fn (run E) [(error E)] (r/T bool/T E)
    #|  (let ok (variant/fn (r/T _ E) Ok)
    #|    (let _ (ok 42) (ok true))))
    #|(fn a [] (r/T bool/T text/T) (run "failed"))
    #|(fn b [] (r/T bool/T i32/T) (run 5))
    #|(fn main [] unit/T (do (a) (b) ()))
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> T0 (r/T T0 E))"),
        (3, 28, "T0"),
        (3, 33, "(-> T0 (r/T T0 E))"),
        (4, 13, "(-> i32/T (r/T i32/T E))"),
        (4, 21, "(-> bool/T (r/T bool/T E))"),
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
  }
}

///|
test "partial case references diagnose each written hole and fixed result" {
  let missing =
    #|(import std/result :as r)
    #|(fn run [] unit/T
    #|  (let ok (variant/fn (r/T _ _) Ok)
    #|    (let _ (ok 42) ())))
  let discarded =
    #|(import std/result :as r)
    #|(type/alias (First A B) A)
    #|(fn run [] unit/T
    #|  (let ok (variant/fn (r/T (First _ _) text/T) Ok)
    #|    (let _ (ok 42) ())))
  let fixed =
    #|(import std/result :as r)
    #|(fn run [] (r/T i32/T bool/T)
    #|  (let ok (variant/fn (r/T _ text/T) Ok)
    #|    (ok 42)))
  for
    (source, expected) in [
      (missing, @dx.CannotInferTypeArgumentAt("", 3, 30, "r/T", "E")),
      (discarded, @dx.CannotInferTypeArgumentAt("", 4, 37, "r/T", "Item")),
      (
        fixed,
        @dx.FunctionResultTypeAt(
          "", 3, 3, "(r/T i32/T bool/T)", "(r/T i32/T text/T)",
        ),
      ),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "partial record lambdas preserve enclosing types and reordered fields" {
  let source =
    #|(struct (Row B C A) [(last C) (first A) (middle B)])
    #|(fn (run E) [(seed E)] bool/T
    #|  (let row (lambda [x y z] (new (Row E _ _) {middle y last z first x}))
    #|    (let a (row 42 seed false)
    #|      (let b (row true seed 42)
    #|        (and (get b first) (= (get a first) (get b last)))))))
    #|(fn a [] bool/T (run 0))
    #|(fn b [] bool/T (run true))
    #|(fn main [] unit/T (do (a) (b) ()))
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (column, expected) in [
        (8, "(-> T1 E T0 (Row E T0 T1))"),
        (21, "T1"),
        (23, "E"),
        (25, "T0"),
        (40, "T0"),
        (42, "T1"),
        (46, "E"),
        (53, "E"),
        (55, "T0"),
        (68, "T1"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        type_at=(3, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg="column \{column}")
      assert_eq(queried, plain)
    }
  }
}

///|
test "record lambdas never generalize fixed owner arguments" {
  let fixed =
    #|(struct (Box A) [(value A)])
    #|(fn run [] unit/T
    #|  (let wrap (lambda [x] (new (Box i32/T) x))
    #|    (do (wrap 42) (wrap true) ())))
  let partial =
    #|(struct (Box A B) [(value A) (tag B)])
    #|(fn run [] unit/T
    #|  (let wrap (lambda [x y] (new (Box _ i32/T) x y))
    #|    (do (wrap 42 1) (wrap true false) ())))
  for (source, column, slot) in [(fixed, 25, 1), (partial, 32, 2)] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", 4, column, "wrap", slot, "i32/T", "bool/T")),
    )
  }
}

///|
test "local constructors require independent evidence for each result" {
  for
    (init, column) in [
      ("(variant/fn r/T Ok)", 23),
      ("(lambda [x] (variant r/T Ok x))", 32),
      ("(lambda [x] (variant (r/T _ _) Ok x))", 39),
    ] {
    let source =
      $|(import std/result :as r)
      $|(fn run [] unit/T
      $|  (let ok \{init}
      $|    (do (as (r/T i32/T text/T) (ok 42)) (ok true) ())))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.CannotInferTypeArgumentAt("", 3, column, "r/T", "E")),
    )
  }
}

///|
test "expected result specializes constructor lambdas like case references" {
  for command in [false, true] {
    for init in ["(lambda [x] (variant r/T Ok x))", "(variant/fn r/T Ok)"] {
      let source =
        $|(import std/result :as r)
        $|(fn run [] bool/T
        $|  (let/* [(ok \{init})
        $|    ((a (r/T i32/T text/T)) (ok 42))
        $|    ((b (r/T bool/T i32/T)) (ok true))]
        $|    (and (= (r/value-or a 0) 42)
        $|      (r/value-or b false))))
        $|(fn main [] unit/T (do (run) ()))
      let plain = @dx.compile_source_with_loader(source, _ => "", command~)
      for
        (line, column, expected) in [
          (3, 12, "(-> Item (r/T Item E))"),
          (4, 30, "(-> i32/T (r/T i32/T text/T))"),
          (5, 30, "(-> bool/T (r/T bool/T i32/T))"),
        ] {
        let answers = []
        let queried = @dx.compile_source_with_loader(
          source,
          _ => "",
          command~,
          type_at=(line, column, fn(ty) { answers.push(ty) }),
        )
        assert_eq(answers, [expected], msg="\{init} at \{line}:\{column}")
        assert_eq(queried, plain)
      }
      assert_false(plain.contains("call_ref"))
    }
  }
}

///|
test "a nullary constructor lambda retains a generic binding and concrete calls" {
  let source =
    #|(struct (Buffer A) [(items (array/T A) :default (array/literal _))])
    #|(fn run [] bool/T
    #|  (let/* [(make (lambda [] (new Buffer {})))
    #|    ((a (Buffer i32/T)) (make))
    #|    ((b (Buffer i32/T)) (apply make))
    #|    ((c (Buffer bool/T)) (make))]
    #|    (and (! (ref/same (get a items) (get b items)))
    #|      (= (array/length (get c items)) 0))))
  for
    (line, column, expected) in [
      (3, 12, "(-> (Buffer A))"),
      (4, 26, "(-> (Buffer i32/T))"),
      (6, 27, "(-> (Buffer bool/T))"),
    ] {
    let answers = []
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      ),
    )
    assert_eq(answers, [expected])
  }
}

///|
test "repeated constructor parameters distinguish the lambda and case signatures" {
  let source =
    #|(enum (Box A B) (Put A B))
    #|(fn run [] (Box i32/T i32/T)
    #|  (let wrap (lambda [x] (variant Box Put x x))
    #|    (let _ (wrap true) (wrap 42))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (3, 8, "(-> A (Box A A))"),
        (3, 22, "A"),
        (3, 38, "(-> A A (Box A A))"),
        (3, 42, "A"),
        (3, 44, "A"),
        (4, 13, "(-> bool/T (Box bool/T bool/T))"),
        (4, 25, "(-> i32/T (Box i32/T i32/T))"),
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
  }
}

///|
test "repeated constructor parameters reject incompatible or recursive field types" {
  for
    (fields, expected) in [
      ("(left i32/T) (right bool/T)", "bool/T"),
      ("(left A) (right (array/T A))", "(array/T i32/T)"),
    ] {
    let source =
      $|(struct (Bad A) [\{fields}])
      $|(fn run [] (Bad i32/T)
      $|  (let dup (lambda [x] (new Bad x x))
      $|    (let _ (dup 1) (dup 2))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.FieldTypeAt("", 3, 35, "Bad", "right", expected, "i32/T")),
    )
  }
}

///|
test "repeated constructor parameters unify type holes at their written positions" {
  let source =
    #|(struct (Duo A B) [(left A) (right B)])
    #|(fn run [] (Duo i32/T i32/T)
    #|  (let dup (lambda [x] (new (Duo _ _) x x))
    #|    (let _ (dup true) (dup 42))))
  let plain = @dx.compile_source_with_loader(source, _ => "")
  for column in [21, 34, 36, 39, 41] {
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      type_at=(3, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, ["T0"], msg="column \{column}")
    assert_eq(queried, plain)
  }
}

///|
test "local field getters preserve generic and specialized type queries" {
  let source =
    #|(struct (Box A) [(value A)])
    #|(fn run [] bool/T
    #|  (let read (lambda [(item (Box _))] (get item value))
    #|    (and (= (read (new (Box i32/T) 42)) 42)
    #|      (apply read (new (Box bool/T) true)))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_false(plain.contains("ref.func"), msg=plain)
    for
      (line, column, expected) in [
        (3, 8, "(-> (Box T0) T0)"),
        (3, 14, "(-> (Box T0) T0)"),
        (3, 23, "(Box T0)"),
        (3, 33, "T0"),
        (3, 43, "(Box T0)"),
        (3, 48, "T0"),
        (4, 14, "(-> (Box i32/T) i32/T)"),
        (5, 14, "(-> (Box bool/T) bool/T)"),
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
    for (column, line, col) in [(43, 3, 23), (48, 1, 19)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(3, column, fn(_, l, c) { answers.push((l, c)) }),
      )
      assert_eq(answers, [(line, col)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "local field getters reject unrelated records and incompatible fixed types" {
  for (owner, tag) in [("Other", "bool/T"), ("Box", "i32/T")] {
    let source =
      $|(struct (Box A B) [(value A) (tag B)])
      $|(struct (Other A B) [(value A) (tag B)])
      $|(fn run [(bad (\{owner} i32/T \{tag}))] i32/T
      $|  (let read (lambda [(item (Box _ bool/T))] (get item value))
      $|    (do (read (new (Box bool/T bool/T) true false)) (read bad))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(
        @dx.ArgumentTypeAt(
          "",
          5,
          59,
          "read",
          1,
          "(Box i32/T bool/T)",
          "(\{owner} i32/T \{tag})",
        ),
      ),
    )
  }
}

///|
test "local field getters respect opaque ownership through aliases" {
  let lib =
    #|(struct/opaque (T A) [(value A)])
    #|(type/alias (Box X) (T X))
    #|(fn run [] i32/T
    #|  (let read (lambda [(item (Box _))] (get item value))
    #|    (do (read (new (T bool/T) true)) (read (new (T i32/T) 42)))))
  ignore(
    @dx.compile_source_with_loader(
      "(import vault) (fn run [] i32/T (vault/run))",
      _ => lib,
    ),
  )
  let source =
    #|(import vault)
    #|(fn run [(n (vault/T i32/T)) (b (vault/T bool/T))] i32/T
    #|  (let read (lambda [(item (vault/Box _))] (get item value))
    #|    (do (read b) (read n))))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => lib))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.OpaqueRecord("vault/T")))
}

///|
test "local field setters keep value-first signatures and definitions" {
  let source =
    #|(struct (Cell A) [(mut value A)])
    #|(fn run [(n (Cell i32/T)) (b (Cell bool/T))] unit/T
    #|  (let put (lambda [x (item (Cell _))] (set item value x))
    #|    (do (put 42 n) (apply put true b))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_false(plain.contains("ref.func"), msg=plain)
    for
      (line, column, expected) in [
        (3, 8, "(-> T0 (Cell T0) unit/T)"),
        (3, 21, "T0"),
        (3, 24, "(Cell T0)"),
        (3, 35, "T0"),
        (3, 45, "(Cell T0)"),
        (3, 50, "T0"),
        (3, 56, "T0"),
        (4, 10, "(-> i32/T (Cell i32/T) unit/T)"),
        (4, 27, "(-> bool/T (Cell bool/T) unit/T)"),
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
    for (column, line, col) in [(45, 3, 24), (50, 1, 24), (56, 3, 21)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(3, column, fn(_, l, c) { answers.push((l, c)) }),
      )
      assert_eq(answers, [(line, col)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "local field setters reject incompatible values and immutable fields" {
  let source =
    #|(struct (Cell A) [(mut value A)])
    #|(fn run [(n (Cell i32/T)) (b (Cell bool/T))] unit/T
    #|  (let put (lambda [(item (Cell _)) x] (set item value x))
    #|    (do (put n true) (apply put b true))))
  for
    (input, expected) in [
      (source, @dx.ArgumentTypeAt("", 4, 16, "put", 2, "i32/T", "bool/T")),
      (
        source.replace(old="mut value", new="value"),
        @dx.ImmutableFieldAt("", 3, 50, "Cell", "value"),
      ),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(input, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "local field setters enforce opaque ownership before reusing a specialization" {
  let lib =
    #|(struct/opaque (T A) [(mut value A)])
    #|(fn write [(n (T i32/T)) (b (T bool/T))] unit/T
    #|  (let put (lambda [(item (T _)) x] (set item value x))
    #|    (do (put n 42) (put b true))))
  let source =
    #|(import vault)
    #|(fn run [(n (vault/T i32/T)) (b (vault/T bool/T))] unit/T
    #|  (let put (lambda [(item (vault/T _)) x] (set item value x))
    #|    (do (vault/write n b) (put n 42) (put b true))))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => lib))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.OpaqueRecord("vault/T")))
}

///|
test "local array operations preserve rotated signatures and definitions" {
  let source =
    #|(fn run [(n (array/T i32/T)) (b (array/T bool/T))] unit/T
    #|  (let put (lambda [x (xs (array/T _)) i] (array/set xs i x))
    #|    (do (put 42 n 0) (apply put true b 0))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    assert_false(plain.contains("ref.func"), msg=plain)
    for
      (line, column, expected) in [
        (2, 8, "(-> T0 (array/T T0) i32/T unit/T)"),
        (2, 21, "T0"),
        (2, 24, "(array/T T0)"),
        (2, 36, "T0"),
        (2, 40, "i32/T"),
        (2, 54, "(array/T T0)"),
        (2, 57, "i32/T"),
        (2, 59, "T0"),
        (3, 10, "(-> i32/T (array/T i32/T) i32/T unit/T)"),
        (3, 29, "(-> bool/T (array/T bool/T) i32/T unit/T)"),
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
    for (column, col) in [(54, 24), (57, 40), (59, 21)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(2, column, fn(_, l, c) { answers.push((l, c)) }),
      )
      assert_eq(answers, [(2, col)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "local array operations enforce index and element types" {
  for
    (args, slot, expected, actual) in [
      ("42 n false", 3, "i32/T", "bool/T"),
      ("true n 0", 2, "(array/T bool/T)", "(array/T i32/T)"),
    ] {
    let source =
      $|(fn run [(n (array/T i32/T)) (b (array/T bool/T))] unit/T
      $|  (let put (lambda [x (xs (array/T _)) i] (array/set xs i x))
      $|    (do (put \{args}) (apply put true b 0))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", 3, 19, "put", slot, expected, actual)),
    )
  }
}

///|
test "local array copy checks independent element types even in unused generic bodies" {
  for
    (dst, src) in [
      ("i32/T", "bool/T"),
      ("eq/T", "(Nullable i31/T)"),
      ("i31/T", "eq/T"),
      ("(array/T eq/T)", "(array/T i31/T)"),
      ("T", "bool/T"),
    ] {
    for
      call in [
        "(copy dst 0 src 0 0)", "(apply copy dst 0 src 0 0)", "(invoke copy dst src)",
      ] {
      let source =
        $|(fn (invoke A B) [(f (-> (array/T A) i32/T (array/T B) i32/T i32/T unit/T))
        $|  (a (array/T A)) (b (array/T B))] unit/T (f a 0 b 0 0))
        $|(fn (bad T) [(xs (array/T T)) (dst (array/T \{dst})) (src (array/T \{src}))] unit/T
        $|  (let copy (lambda [(d (array/T _)) i s j n] (array/copy d i s j n))
        $|    (do (copy xs 0 xs 0 0) \{call})))
      let forms = @dx.read(source)
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(err, Some(@dx.TypeMismatch(dst, src)), msg=source)
    }
  }
}

///|
test "local array copy checks a forwarded source before code generation" {
  let source =
    #|(fn (bad T) [(xs (array/T T)) (d (array/T i31/T)) (s (array/T eq/T))] unit/T
    #|  (let/* [(copy (lambda [(dst (array/T _)) i src j n] (array/copy dst i src j n)))
    #|    (reverse (lambda [x a y b n] (copy y b x a n)))]
    #|    (do (copy xs 0 xs 0 0) (reverse xs 0 xs 0 0) (reverse s 0 d 0 0))))
  let forms = @dx.read(source)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.TypeMismatch("i31/T", "eq/T")))
}

///|
test "local array literal signature keeps source locations across specializations" {
  let source =
    #|(fn run [] bool/T
    #|  (let wrap (lambda [x] (array/literal _ x))
    #|    (do (wrap 42) (array/get (apply wrap true) 0))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (2, 8, "(-> T0 (array/T T0))"),
        (2, 22, "T0"),
        (2, 40, "T0"),
        (2, 42, "T0"),
        (3, 10, "(-> i32/T (array/T i32/T))"),
        (3, 37, "(-> bool/T (array/T bool/T))"),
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
    let definitions = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      command~,
      definition_at=(2, 42, fn(_, l, c) { definitions.push((l, c)) }),
    )
    assert_eq(definitions, [(2, 22)])
    assert_eq(wat, plain)
  }
}

///|
test "local array literals reject mixed elements in unused generic bodies" {
  let source =
    #|(fn (bad T) [(x T)] unit/T
    #|  (let both (lambda [a b] (array/literal _ b a b))
    #|    (do (both x x) (both 42 true) ())))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 3, 29, "both", 2, "i32/T", "bool/T")),
  )
}

///|
test "local array repeat keeps counts concrete and seed types independent" {
  let source =
    #|(fn run [] bool/T
    #|  (let copies (lambda [n x] (array/repeat x n))
    #|    (do (copies 2 42) (array/get (apply copies 1 true) 0))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  let plain = @dx.compile_source_with_loader(source, _ => "")
  for
    (line, column, expected) in [
      (2, 8, "(-> i32/T T0 (array/T T0))"),
      (2, 24, "i32/T"),
      (2, 26, "T0"),
      (2, 43, "T0"),
      (2, 45, "i32/T"),
      (3, 10, "(-> i32/T i32/T (array/T i32/T))"),
      (3, 41, "(-> i32/T bool/T (array/T bool/T))"),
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
}

///|
test "local array repeat rejects a boolean count in an unused generic body" {
  let source =
    #|(fn (bad T) [(x T)] unit/T
    #|  (let copies (lambda [x n] (array/repeat x n))
    #|    (do (copies x 1) (apply copies 42 true) ())))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 3, 39, "copies", 2, "i32/T", "bool/T")),
  )
}

///|
test "local array fixed indices stay outside the inferred callback signature" {
  let source =
    #|(fn run [] bool/T
    #|  (let head (lambda [xs] (array/get xs 0))
    #|    (do (head (array/literal _ 42)) (head (array/literal _ true)))))
  for
    (line, column, expected) in [
      (2, 8, "(-> (array/T T0) T0)"),
      (2, 22, "(array/T T0)"),
      (2, 37, "(array/T T0)"),
      (3, 10, "(-> (array/T i32/T) i32/T)"),
    ] {
    let answers = []
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        type_at=(line, column, fn(t) { answers.push(t) }),
      ),
    )
    assert_eq(answers, [expected], msg="\{column}")
  }
}

///|
test "local array fixed copy checks the source even at zero length" {
  let source =
    #|(fn (bad T) [(xs (array/T T)) (dst (array/T bool/T)) (src (array/T i32/T))] unit/T
    #|  (let copy (lambda [a b] (array/copy a 0 b 0 0))
    #|    (do (copy xs xs) (copy dst src))))
  let forms = @dx.read(source)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "local invocation queries preserve callback types and lexical definitions" {
  let source =
    #|(fn positive [(n i32/T)] bool/T (> n 0))
    #|(fn count [(b bool/T)] i32/T (if b 42 0))
    #|(fn run [] i32/T
    #|  (let invoke (lambda [f x] (apply f x))
    #|    (invoke count (apply invoke positive 1))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (4, 8, "(-> (-> T0 T1) T0 T1)"),
        (4, 24, "(-> T0 T1)"),
        (4, 26, "T0"),
        (4, 36, "(-> T0 T1)"),
        (4, 38, "T0"),
        (5, 6, "(-> (-> bool/T i32/T) bool/T i32/T)"),
        (5, 26, "(-> (-> i32/T bool/T) i32/T bool/T)"),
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
    for (column, target) in [(36, 24), (38, 26)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(
          4,
          column,
          fn(_, line, col) { answers.push((line, col)) },
        ),
      )
      assert_eq(answers, [(4, target)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "local invocation rejects mismatched arguments in unused generic bodies" {
  let source =
    #|(fn (bad T) [(f (-> T bool/T)) (x T)] bool/T
    #|  (let invoke (lambda [f x] (apply f x))
    #|    (do (invoke f x) (invoke f true))))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.ArgumentTypeAt("", 3, 32, "invoke", 2, "T", "bool/T")),
  )
}

///|
test "local invocation callback input must agree with its argument" {
  let source =
    #|(fn accept [(f (-> (-> i32/T bool/T) bool/T bool/T))] bool/T
    #|  (f (lambda [n] (> n 0)) true))
    #|(fn (bad T) [(f (-> T bool/T)) (x T)] bool/T
    #|  (let relay (lambda [f x] (apply f x))
    #|    (do (relay f x) (accept relay))))
  let forms = @dx.read(source)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "local composition queries retain the shared intermediate and original binders" {
  let source =
    #|(fn positive [(n i32/T)] bool/T (> n 0))
    #|(fn score [(b bool/T)] i32/T (if b 42 0))
    #|(fn run [] bool/T
    #|  (let pipe (lambda [x f g] (g (apply f x)))
    #|    (and (= (pipe 1 positive score) 42)
    #|      (pipe true score positive))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (4, 8, "(-> T0 (-> T0 T1) (-> T1 T2) T2)"),
        (4, 24, "(-> T0 T1)"),
        (4, 26, "(-> T1 T2)"),
        (4, 30, "(-> T1 T2)"),
        (4, 39, "(-> T0 T1)"),
        (4, 41, "T0"),
        (5, 14, "(-> i32/T (-> i32/T bool/T) (-> bool/T i32/T) i32/T)"),
        (6, 8, "(-> bool/T (-> bool/T i32/T) (-> i32/T bool/T) bool/T)"),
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
    for (column, target) in [(30, 26), (39, 24), (41, 22)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(
          4,
          column,
          fn(_, line, col) { answers.push((line, col)) },
        ),
      )
      assert_eq(answers, [(4, target)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "local composition locates an incompatible callback in either parameter order" {
  for
    (params, args, column, slot, want) in [
      ("x f g", "1 positive positive", 26, 3, "(-> bool/T bool/T)"),
      ("g f x", "positive positive 1", 24, 2, "(-> i32/T i32/T)"),
    ] {
    let source =
      $|(fn positive [(n i32/T)] bool/T (> n 0))
      $|(fn run [] bool/T
      $|  (let pipe (lambda [\{params}] (g (f x)))
      $|    (do (pipe \{args}) (pipe \{args}))))
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(
        @dx.ArgumentTypeAt(
          "", 4, column, "pipe", slot, want, "(-> i32/T bool/T)",
        ),
      ),
    )
  }
}

///|
test "local composition checks the intermediate in an unused generic final call" {
  let source =
    #|(fn (bad T) [(x T) (f (-> T bool/T)) (g (-> i32/T bool/T))] bool/T
    #|  (let pipe (lambda [x f g] (g (f x)))
    #|    (pipe x f g)))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(
      @dx.ArgumentTypeAt(
        "", 3, 15, "pipe", 3, "(-> bool/T bool/T)", "(-> i32/T bool/T)",
      ),
    ),
  )
}

///|
test "repeated callbacks share the seed and result type at every occurrence" {
  let source =
    #|(fn inc [(x i32/T)] i32/T (+ x 1))
    #|(fn flip [(b bool/T)] bool/T (! b))
    #|(fn run [] bool/T
    #|  (let twice (lambda [f x] (f (apply f x)))
    #|    (and (= (twice inc 40) 42)
    #|      (twice flip true))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (4, 8, "(-> (-> T0 T0) T0 T0)"),
        (4, 23, "(-> T0 T0)"),
        (4, 29, "(-> T0 T0)"),
        (4, 38, "(-> T0 T0)"),
        (4, 40, "T0"),
        (5, 14, "(-> (-> i32/T i32/T) i32/T i32/T)"),
        (6, 8, "(-> (-> bool/T bool/T) bool/T bool/T)"),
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
    for column in [29, 38] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(
          4,
          column,
          fn(_, line, col) { answers.push((line, col)) },
        ),
      )
      assert_eq(answers, [(4, 23)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "repeated callbacks reject inconsistent signatures and recursive inputs" {
  let nested =
    #|(fn (bad T) [(f (-> T bool/T)) (x T)] bool/T
    #|  (let twice (lambda [f x] (f (f x)))
    #|    (twice f x)))
  let sibling =
    #|(fn (bad T) [(f (-> T i32/T)) (join (-> i32/T i32/T i32/T)) (x T)] i32/T
    #|  (let both (lambda [f g a b] (g (f a) (f b)))
    #|    (both f join x false)))
  let arity =
    #|(fn run [(f (-> i32/T i32/T))] i32/T
    #|  (let twice (lambda [f x] (f (f x) x))
    #|    (twice f 42)))
  let recursive =
    #|(fn run [(f (-> i32/T i32/T))] i32/T
    #|  (let recur (lambda [f] (f f))
    #|    (recur f)))
  for
    (source, expected) in [
      (
        nested,
        @dx.ArgumentTypeAt("", 3, 12, "twice", 1, "(-> T T)", "(-> T bool/T)"),
      ),
      (sibling, @dx.ArgumentTypeAt("", 3, 20, "both", 4, "T", "bool/T")),
      (arity, @dx.CallArityAt("", 2, 29, "f", 1, 2, type_arguments=false)),
      (
        recursive,
        @dx.ArgumentTypeAt("", 2, 29, "f", 1, "i32/T", "(-> i32/T i32/T)"),
      ),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=source)
  }
}

///|
test "repeated callbacks plan deep invocations on the work stack" {
  let source = StringBuilder()
  source.write_string(
    "(fn inc [(n i32/T)] i32/T (+ n 1)) (fn run [] i32/T (let many (lambda [f x] ",
  )
  for _ in 0..<2000 {
    source.write_string("(f (apply f ")
  }
  source.write_char('x')
  for _ in 0..<4000 {
    source.write_char(')')
  }
  source.write_string(") (many inc 0)))")
  let wat = @dx.compile_wat(@dx.read(source.to_string()))
  assert_true(wat.contains("call_ref"))
}

///|
test "returned composition queries distinguish captured and delayed parameters" {
  let source =
    #|(fn positive [(n i32/T)] bool/T (> n 0))
    #|(fn score [(b bool/T)] i32/T (if b 42 0))
    #|(fn run [] bool/T
    #|  (let/* [(compose (lambda [g f] (lambda [x] (g (f x)))))
    #|    (a (compose score positive))
    #|    (b (compose positive score))]
    #|    (and (= (a 7) 42) (b true))))
    #|(export "probe" run)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let plain = @dx.compile_source_with_loader(source, _ => "", command~)
    for
      (line, column, expected) in [
        (4, 12, "(-> (-> T1 T2) (-> T0 T1) (-> T0 T2))"),
        (4, 21, "(-> (-> T1 T2) (-> T0 T1) (-> T0 T2))"),
        (4, 29, "(-> T1 T2)"),
        (4, 31, "(-> T0 T1)"),
        (4, 35, "(-> T0 T2)"),
        (4, 43, "T0"),
        (4, 47, "(-> T1 T2)"),
        (4, 50, "(-> T0 T1)"),
        (4, 52, "T0"),
        (5, 9, "(-> (-> bool/T i32/T) (-> i32/T bool/T) (-> i32/T i32/T))"),
        (6, 9, "(-> (-> i32/T bool/T) (-> bool/T i32/T) (-> bool/T bool/T))"),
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
    for (column, target) in [(47, 29), (50, 31), (52, 43)] {
      let answers = []
      let wat = @dx.compile_source_with_loader(
        source,
        _ => "",
        command~,
        definition_at=(
          4,
          column,
          fn(_, line, col) { answers.push((line, col)) },
        ),
      )
      assert_eq(answers, [(4, target)])
      assert_eq(wat, plain)
    }
  }
}

///|
test "returned composition rejects incompatible captures in an unused generic body" {
  let source =
    #|(fn (bad T) [(g (-> i32/T T)) (f (-> T bool/T))] (-> T T)
    #|  (let compose (lambda [g f] (lambda [x] (g (f x))))
    #|    (compose g f)))
  let err = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(
      @dx.ArgumentTypeAt(
        "", 3, 16, "compose", 2, "(-> T i32/T)", "(-> T bool/T)",
      ),
    ),
  )
}
