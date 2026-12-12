///|
test "generic trait methods resolve imported bounds and query specialized signatures" {
  let library =
    #|(trait Fold ((fold A) [Self A (-> A i32/T A)] A))
    #|(fn (sum (T Fold)) [(x T)] i32/T
    #|  (method Fold fold x 0 (lambda [s n] (+ s n))))
  let source =
    #|(import lib :as l)
    #|(struct Two [(first i32/T) (second i32/T)])
    #|(fn/private (step B) [(xs Two) (seed B) (f (-> B i32/T B))] B
    #|  (f (f seed (get xs first)) (get xs second)))
    #|(impl l/Fold Two (fold step))
    #|(fn run [] bool/T
    #|  (let xs (new Two 20 22)
    #|    (and (= (l/sum xs) 42)
    #|      (method l/Fold fold xs true (lambda [ok n] (and ok (> n 0)))))))
    #|(fn main [] unit/T (if (run) () (trap)))
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => library,
      command~,
      type_at=(9, 22, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, ["(-> Two bool/T (-> bool/T i32/T bool/T) bool/T)"])
    assert_eq(queried, wat)
  }
  let bad = source.replace(old="(and ok (> n 0))", new="42")
  let error = try {
    ignore(@dx.compile_source_with_loader(bad, _ => library))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.LambdaResultTypeAt("", 9, 50, "bool/T", "i32/T")))
}

///|
test "generic trait methods check unused implementations with rigid parameters" {
  let prefix =
    #|(trait Check (ok [Self] bool/T))
    #|(trait Keep ((keep A) [Self A] A))
  for
    (target, reason) in [
      ("(fn bad [(n i32/T) (x i32/T)] i32/T x)", @dx.TypeParameterCount(1, 0)),
      ("(fn (bad B) [(n i32/T) (x B)] i32/T n)", @dx.ReturnType("A", "i32/T")),
      (
        "(fn (bad (B Check)) [(n i32/T) (x B)] B x)",
        @dx.StrongerMethodBound("A", "Check"),
      ),
    ] {
    let source = prefix + "\n" + target + "\n(impl Keep i32/T (keep bad))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command=false))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ImplSignatureAt("", 4, 24, "Keep", "keep", "bad", reason)),
    )
  }
}

///|
test "generic trait methods keep binders local and reject packed dispatch" {
  for
    (source, expected) in [
      (
        "(trait T ((copy A) [Self A] A)) (trait/view V :of T :pack pack)",
        @dx.InvalidTraitObjectAt(
          "", 1, 12, "generic methods cannot be packed into a trait object",
        ),
      ),
      (
        "(trait T ((copy A) [Self A] A) (bad [Self] A))",
        @dx.UnknownTypeAt("", 1, 44, "A"),
      ),
      ("(trait T ((copy Self) [Self Self] Self))", @dx.DuplicateName("Self")),
      ("(trait T ((copy A A) [Self A] A))", @dx.DuplicateName("A")),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "generic trait methods keep receiver and method arguments distinct in unused targets" {
  let source =
    #|(trait Keep ((keep A) [Self A] A))
    #|(struct (Box A) [(value A)])
    #|(fn (bad X B) [(box (Box X)) (item X)] X item)
    #|(impl Keep Box (keep bad))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ImplSignatureAt(
        "",
        4,
        22,
        "Keep",
        "keep",
        "bad",
        @dx.ParameterType(2, "A'", "A"),
      ),
    ),
  )
}

///|
test "generic trait methods enforce declared bounds even for unconstrained targets" {
  let source =
    #|(trait Check (ok [Self] bool/T))
    #|(trait Keep ((keep (A Check)) [Self A] A))
    #|(fn (pick B) [(n i32/T) (b B)] B b)
    #|(impl Keep i32/T (keep pick))
    #|(fn run [] bool/T (method Keep keep 1 true))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.MissingImplAt("", 5, 32, "keep", "Check", "bool/T", required_by=[]),
    ),
  )
}
