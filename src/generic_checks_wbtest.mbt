///|
test "generic inputs omit exactly one body per monomorphic declaration" {
  let a = "(fn/private f [] text/T \"a\")\n(fn (g T) [(x T)] T x)"
  let b = "(fn/private f [] text/T (do ; )\n () \"b)\"))\n(fn (g T) [(x T)] T x)"
  assert_true(same_generic_input(a, b))
  for
    changed in [
      "(fn/private f [] text/T \"a\")\n(fn (g T) [(x T)] T 0)",
      "(fn/private f [] bool/T true)\n(fn (g T) [(x T)] T x)",
      "(fn/private f [] text/T \"a\" 2)\n(fn (g T) [(x T)] T x)",
      "(import other) " + a,
      a + " (fn q [] i32/T 1)",
    ] {
    assert_false(same_generic_input(a, changed))
  }
}

///|
test "session reuses syntax and locations only for reached unchanged modules" {
  let session = CompileSession::new()
  let sources = Map([
    ("leaf", "(fn value [] i32/T 41)"),
    ("other", "(fn value [] i32/T 7)"),
  ])
  let loads = []
  fn compile(
    entry : String,
    session : CompileSession?,
  ) -> Result[String, CompileError] {
    Ok(
      compile_source_with_loader(
        entry,
        name => {
          loads.push(name)
          guard sources.get(name) is Some(source) else {
            raise UnknownModule(name)
          }
          source
        },
        session?,
      ),
    ) catch {
      e => Err(e)
    }
  }
  let entry = "(import dep) (fn run [] i32/T (dep/answer))"
  let dep = "(import leaf :as n)\n(fn answer [] i32/T\n  (n/value))"
  sources["dep"] = dep
  let first = compile(entry, Some(session))
  assert_true(first is Ok(_))
  let (_, forms) = session.parsed["dep"]
  let (original, _) = session.parsed["leaf"]
  for
    (replacement, valid) in [
      (Some("(fn value [] i32/T 42)"), true),
      (Some("(fn value [] bool/T true)"), false),
      (None, false),
      (Some("("), false),
      (Some(original.source), true),
    ] {
    match replacement {
      Some(s) => sources["leaf"] = s
      None => sources.remove("leaf")
    }
    loads.clear()
    let got = compile(entry, Some(session))
    assert_eq(loads, ["dep", "leaf"])
    assert_eq(got, compile(entry, None))
    assert_eq(got is Ok(_), valid)
    let (_, reused) = session.parsed["dep"]
    assert_true(physical_equal(forms, reused))
    match replacement {
      Some("(fn value [] bool/T true)") =>
        assert_true(got is Err(FunctionResultTypeAt("dep", 3, _, _, _)))
      None | Some("(") => assert_false(session.parsed.contains("leaf"))
      _ => ()
    }
  }
  sources["dep"] = dep.replace(old="leaf :as n", new="other :as n")
  let switched = compile(entry, Some(session))
  assert_eq(switched, compile(entry, None))
  assert_true(switched is Ok(_) && switched != first)
  let renamed = "(import other :as lib)\n(fn answer [] i32/T\n  (lib/value))"
  sources["dep"] = renamed.replace(old="lib/value", new="n/value")
  let stale_alias = compile(entry, Some(session))
  assert_eq(stale_alias, compile(entry, None))
  assert_true(stale_alias is Err(_))
  sources["dep"] = renamed
  let repaired = compile(entry, Some(session))
  assert_eq(repaired, compile(entry, None))
  assert_true(repaired is Ok(_))
  assert_false(session.parsed.contains("leaf"))
  assert_true(session.parsed.contains("other"))
  assert_true(compile("(", Some(session)) is Err(_))
  assert_eq(session.parsed.length(), 0)
}

///|
test "concrete body reuse tracks private edits and retries new specializations without reloading" {
  let session = CompileSession::new()
  let mut loads = 0
  let mut dep = "(fn (id A) [(v A)] A v) (fn value [] i32/T 1)"
  fn check(body : String, other : String) -> Bool raise {
    let source = "(import dep)\n(fn/private f [] i32/T " +
      body +
      ")\n(fn g [] i32/T " +
      other +
      ")"
    let before = loads
    let actual = Ok(
      compile_source_with_loader(
        source,
        _ => {
          loads += 1
          dep
        },
        emit_wat=false,
        session~,
      ),
    ) catch {
      e => Err(e)
    }
    let fresh = Ok(compile_source_with_loader(source, _ => dep, emit_wat=false)) catch {
      e => Err(e)
    }
    assert_eq(actual, fresh)
    assert_eq(loads, before + 1)
    actual is Ok(_)
  }
  assert_true(check("1", "(f)"))
  let first = session.checked.unwrap()
  assert_true(first.additions["[]f"].is_empty())
  assert_true(check("(+ 1 2)", "(+ (f) 4)"))
  assert_true(physical_equal(first, session.checked.unwrap()))
  assert_false(check("false", "(f)"))
  assert_false(check("1", "false"))
  assert_true(physical_equal(first, session.checked.unwrap()))
  dep = dep.replace(old="i32/T 1", new="i32/T false")
  assert_false(check("1", "(f)"))
  assert_false(check("2", "(f)"))
  dep = dep.replace(old="i32/T false", new="i32/T 1")
  assert_true(check("(dep/id 3)", "(f)"))
  assert_false(session.checked.unwrap().additions["[]f"].is_empty())
  let specialized = session.checked.unwrap()
  assert_true(check("(dep/id (+ 2 3))", "(f)"))
  assert_true(physical_equal(specialized, session.checked.unwrap()))
  assert_false(check("(dep/id true)", "(f)"))
  assert_true(physical_equal(specialized, session.checked.unwrap()))
  assert_true(check("1", "(f)"))
  assert_true(session.checked.unwrap().additions["[]f"].is_empty())
}

///|
test "private result inference reuses only structural annotations until a signature changes" {
  let session = CompileSession::new()
  let entry =
    #|(import dep)
    #|(fn/private (pair A) [(x A)] _ (array/literal A x))
    #|(fn value [] i32/T (+ (array/get (pair 1) 0) (dep/read)))
  let dep =
    #|(fn/private (pick A B) [(a A) (b B)] _ a)
    #|(fn read [] i32/T (pick 40 true))
  fn compare(
    source : String,
    module_source : String,
    valid : Bool,
  ) -> Unit raise {
    fn compile(cache : CompileSession?) -> Result[String, CompileError] {
      Ok(compile_source_with_loader(source, _ => module_source, session?=cache)) catch {
        err => Err(err)
      }
    }
    let current = compile(Some(session))
    assert_eq(current, compile(None))
    assert_eq(current is Ok(_), valid)
  }
  compare(entry, dep, true)
  let first = session.inferred.unwrap().annotations
  let edited = entry.replace(old="pair 1", new="pair 2")
  compare(edited, dep, true)
  compare(edited, dep.replace(old="pick 40", new="pick 41"), true)
  assert_true(physical_equal(first, session.inferred.unwrap().annotations))
  // A valid signature can be inferred even if a caller later fails.
  compare(edited, dep.replace(old="_ a", new="_ b"), false)
  let changed = session.inferred.unwrap().annotations
  assert_false(physical_equal(first, changed))
  compare(edited, dep.replace(old="_ a", new="_ (pick a b)"), false)
  compare(edited, dep, true)
  assert_false(physical_equal(changed, session.inferred.unwrap().annotations))
  compare(
    edited.replace(old="array/literal A x", new="array/literal bool/T true"),
    dep,
    false,
  )
  compare(entry, dep, true)
}

///|
test "concrete body reuse compares ordered specializations and their type arguments" {
  let session = CompileSession::new()
  let prefix =
    #|(trait Measure (read [Self] i32/T :default fallback))
    #|(struct (Box A) [(v A)])
    #|(impl Measure Box)
    #|(impl Measure bool/T)
    #|(fn plain [(x i32/T)] i32/T x)
    #|(impl Measure i32/T (read plain))
    #|(fn (fallback (A Measure)) [(x A)] i32/T (method Measure read (new Box x)))
    #|(fn (use (A Measure)) [(x A)] i32/T (method Measure read x))
    #|(fn (size A) [(x A)] i32/T 1)
    #|
  fn check(left : String, right : String) -> CompileError? raise {
    let source = prefix +
      "(fn first [] i32/T " +
      left +
      ") (fn second [] i32/T " +
      right +
      ")"
    fn run(cache : CompileSession?) -> CompileError? {
      ignore(
        compile_source_with_loader(
          source,
          _ => "",
          session?=cache,
          emit_wat=false,
        ),
      ) catch {
        err => return Some(err)
      }
      None
    }
    let actual = run(Some(session))
    assert_eq(actual, run(None))
    actual
  }
  assert_eq(check("(+ (use 1) (size true))", "0"), None)
  let first = session.checked.unwrap()
  assert_eq(check("(+ (use 2) (size false))", "1"), None)
  assert_true(physical_equal(first, session.checked.unwrap()))
  assert_eq(check("(+ (size false) (use 2))", "1"), None)
  let reordered = session.checked.unwrap()
  assert_false(physical_equal(first, reordered))
  // The same target now dispatches to a growing default. A later entry
  // body error must still precede that queued specialization error.
  assert_true(
    check("(+ (size false) (use true))", "false")
    is Some(FunctionResultTypeAt(_, _, _, _, _)),
  )
  assert_eq(check("(+ (size false) (use 2))", "1"), None)
  assert_eq(
    check("(+ (size false) (use true))", "1"),
    Some(ExpandingType("fallback")),
  )
  assert_eq(check("(+ (size true) (use 3))", "1"), None)
  let repaired = session.checked.unwrap()
  // Move a request across parents without changing the combined queue.
  assert_eq(check("(size true)", "(use 3)"), None)
  assert_false(physical_equal(repaired, session.checked.unwrap()))
}

///|
test "concrete body reuse distinguishes same-named imported and private functions" {
  let session = CompileSession::new()
  let entry = "(import a) (import b) (fn value [] i32/T (+ (a/value) (b/value)))"
  fn check(a : String, b : String) -> CompileError? raise {
    let sources = Map([
      ("a", "(fn/private local [] i32/T " + a + ") (fn value [] i32/T (local))"),
      ("b", "(fn/private local [] i32/T 2) (fn value [] i32/T " + b + ")"),
    ])
    let mut loads = 0
    fn run(cache : CompileSession?) -> CompileError? {
      ignore(
        compile_source_with_loader(
          entry,
          name => {
            loads += 1
            sources[name]
          },
          emit_wat=false,
          session?=cache,
        ),
      ) catch {
        err => return Some(err)
      }
      None
    }
    let actual = run(Some(session))
    assert_eq(loads, 2)
    assert_eq(actual, run(None))
    actual
  }
  assert_eq(check("1", "(local)"), None)
  let first = session.checked.unwrap()
  assert_eq(check("1234", "(+ 3 (local))"), None)
  assert_true(physical_equal(first, session.checked.unwrap()))
  assert_true(
    check("false", "false") is Some(FunctionResultTypeAt("a", _, _, _, _)),
  )
  assert_true(
    check("5", "false") is Some(FunctionResultTypeAt("b", _, _, _, _)),
  )
  assert_eq(check("6", "(local)"), None)
  assert_true(physical_equal(first, session.checked.unwrap()))
}
