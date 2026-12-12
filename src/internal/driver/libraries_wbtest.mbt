///|
test "local library scopes hide internal namespaces even after loading them" {
  let files = {
    "app/dx.lib": "(library \"app\" (depend numbers (path \"../lib\")))",
    "lib/dx.lib": "(library \"lib\" (source \"src\") (expose math))",
    "lib/src/math.dx": "(import detail) (fn twice [(x i32/T)] i32/T (detail/add x x))",
    "lib/src/detail.dx": "(fn add [(x i32/T) (y i32/T)] i32/T (+ x y))",
  }
  fn check(source : String) -> String raise Diagnostic {
    compile(
      source,
      "app/main.dx",
      Some(@path.Path("app")),
      Map([]),
      path => files[path],
      has_manifest=path => files.contains(path),
    )
  }
  let client = "(import numbers/math :as m) (fn answer [] i32/T (m/twice 21))"
  assert_true(check(client).contains("i32.add"))
  for
    suffix in [
      "(import numbers/detail)", "(namespace numbers/math)", "(import numbers/../math)",
    ] {
    let rejected = try {
      ignore(check(client + suffix))
      false
    } catch {
      Diagnostic(_) => true
    }
    assert_true(rejected, msg=suffix)
  }
}

///|
test "local library rejects duplicate identities, invalid roots and reserved prefixes" {
  for
    body in [
      "(source \"../escape\")", "(source \"/absolute\")", "(source \"src\") (source \"src\")",
      "(expose a a)", "(expose std/text)", "(depend std (path \"../lib\"))", "(depend a (path \"../lib\")) (depend a (path \"../other\"))",
      "(depend a (path \"../lib\")) (depend b (path \"../lib\"))", "(depend a (path \".\"))",
    ] {
    let rejected = try {
      ignore(
        libraries(@path.Path("app"), path => {
          if path == "app/dx.lib" {
            "(library \"app\" " + body + ")"
          } else {
            "(library \"other\")"
          }
        }),
      )
      false
    } catch {
      @language.SourceFileError(_, _) => true
      _ => false
    }
    assert_true(rejected, msg=body)
  }
}
