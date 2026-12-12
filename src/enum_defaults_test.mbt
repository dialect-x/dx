///|
test "enum parameter defaults lower like explicit cases across imports" {
  let library =
    #|(enum (Mode A) (Fixed A) (Quick))
    #|(type/alias (Choice A) (Mode A))
    #|(fn (pick A) [(mode (Choice A) :default (variant _ Quick))] (Mode A) mode)
  let source =
    #|(import lib :as l)
    #|(fn pick [] (l/Mode i32/T) (l/pick))
  let explicit = source.replace(
    old="(l/pick)",
    new="(l/pick (variant _ Quick))",
  )
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "enum parameter defaults validate unused declarations" {
  for
    (arg, message) in [
      (
        "(Mode A) :default (variant _ Missing)", "unknown case 'Missing' in default for 'mode'",
      ),
      (
        "(Mode A) :default (variant _ Fixed)", "case 'Fixed' in default for 'mode' requires a payload",
      ),
      (
        "(Mode i32/T) :default (variant _ Fixed 1)", "default for 'mode' must be a literal",
      ),
      (
        "A :default (variant _ Quick)", "variant default for 'mode' needs an enum type",
      ),
      (
        "i32/T :default (variant _ Quick)", "variant default for 'mode' needs an enum type",
      ),
    ] {
    let forms = @dx.read(
      "(enum (Mode A) (Fixed A) (Quick)) (fn (unused A) [(mode " +
      arg +
      ")] unit/T ())",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.InvalidParameterDefault(message)), msg=arg)
  }
}

///|
test "enum parameter defaults do not grant access to opaque cases" {
  let library =
    #|(enum/opaque Mode (Quick))
    #|(type/alias Choice Mode)
    #|(fn pick [(mode Choice :default (variant _ Quick))] Choice mode)
  for
    source in [
      "(fn (unused A) [(x A) (mode lib/Choice :default (variant _ Quick))] A x)",
      "(fn pick [] lib/Mode (lib/pick (variant _ Quick)))", "(fn pick [] lib/Mode (lib/pick :mode (variant _ Quick)))",
    ] {
    let forms = @dx.read("(import lib) " + source)
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, { "lib": library }))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.OpaqueEnum("lib/Mode")), msg=source)
  }
}

///|
test "enum parameter defaults supply no evidence for missing type arguments" {
  for (call, column) in [("(pick)", 24), ("((pick _))", 30)] {
    let source =
      $|(enum (Mode A) (Fixed A) (Quick))
      $|(fn (pick A) [(mode (Mode A) :default (variant _ Quick))] (Mode A) mode)
      $|(fn run [] unit/T (do \{call} ()))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.CannotInferTypeArgumentAt("", 3, column, "pick", "A")),
    )
  }
}

///|
test "enum parameter defaults leave function values at full arity" {
  let forms = @dx.read(
    "(enum Mode (Quick)) (fn pick [(mode Mode :default (variant _ Quick))] Mode mode) (fn run [] Mode (let f pick (f)))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.WrongArity("f", 1)))
}
