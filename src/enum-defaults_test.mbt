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
        "(Mode A) :default (variant _ Quik)", "unknown case 'Quik' in default for 'mode'. Did you mean 'Quick'?",
      ),
      (
        "(Mode A) :default (variant _ Fixd)", "unknown case 'Fixd' in default for 'mode'",
      ),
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

///|
test "enum field defaults lower like explicit cases across imports" {
  let library =
    #|(struct Config [(mode Choice :default (variant _ Quick))])
    #|(struct (Task A) [(state (Status A) :default (variant _ Pending)) (item A)])
    #|(type/alias Choice Mode)
    #|(type/alias (Status A) (Progress A))
    #|(enum Mode (Full) (Quick))
    #|(enum (Progress A) (Ready A) (Pending))
  let source =
    #|(import lib :as l)
    #|(fn config [] l/Config (new l/Config {}))
    #|(fn task [] (l/Task i32/T) (new l/Task {item 42}))
  let explicit = source
    .replace(old="{}", new="{mode (variant _ Quick)}")
    .replace(old="{item", new="{state (variant _ Pending) item")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "enum field defaults validate unused records before construction" {
  for
    (decl, message) in [
      (
        "(struct R [(mode Mode :default (variant _ Quik))])", "unknown case 'Quik' in default for 'mode'. Did you mean 'Quick'?",
      ),
      (
        "(struct R [(mode Mode :default (variant _ Ful))])", "unknown case 'Ful' in default for 'mode'",
      ),
      (
        "(struct R [(mode Mode :default (variant _ Unknown))])", "unknown case 'Unknown' in default for 'mode'",
      ),
      (
        "(struct (R A) [(mode Mode :default (variant _ Full))])", "case 'Full' in default for 'mode' requires a payload",
      ),
      (
        "(struct (R A) [(mode (State A) :default (variant _ Ready))])", "case 'Ready' in default for 'mode' requires a payload",
      ),
      (
        "(struct (R A) [(mode A :default (variant _ Quick))])", "variant default for 'mode' needs an enum type",
      ),
    ] {
    let forms = @dx.read(
      decl + " (enum Mode (Quick) (Full i32/T)) (enum (State A) (Ready A))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.InvalidParameterDefault(message)), msg=decl)
  }
}

///|
test "enum field defaults keep opaque constructors private" {
  let library =
    #|(struct Box [(mode Choice :default (variant _ Quick))])
    #|(enum/opaque Mode (Quick))
    #|(type/alias Choice Mode)
  for
    source in [
      "(struct R [(mode lib/Choice :default (variant _ Quick))])", "(struct (R A) [(mode lib/Choice :default (variant _ Quick))])",
      "(fn box [] lib/Box (new lib/Box {mode (variant _ Quick)}))", "(fn box [] lib/Box (with (new lib/Box {}) {mode (variant _ Quick)}))",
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
test "enum field defaults report missing arguments at the constructor" {
  let library =
    #|(struct (Bag A) [(state (State A) :default (variant _ Empty))])
    #|(enum (State A) (Ready A) (Empty))
  for (expr, column) in [("(new l/Bag {})", 9), ("(new (l/Bag _) {})", 16)] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn main [] i32/T (let x\n   " + expr + " 42))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.CannotInferTypeArgumentAt("", 3, column, "l/Bag", "A")),
    )
  }
}
