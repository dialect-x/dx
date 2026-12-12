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

///|
test "local library diamond shares one opaque type and keeps namespace cycles local" {
  let files = {
    "app/dx.lib": "(library \"app\" (depend a (path \"../left\")) (depend b (path \"../right\")))",
    "left/dx.lib": "(library \"left\" (depend model (path \"../shared\")) (expose factory))",
    "right/dx.lib": "(library \"right\" (depend data (path \"../left/../shared\")) (expose query))",
    "shared/dx.lib": "(library \"common\" (expose item))",
    "left/factory.dx": "(import model/item) (fn produce [] item/T (item/make 42))",
    "right/query.dx": "(import data/item :as v) (fn consume [(x v/T)] i32/T (v/read x))",
    "shared/item.dx": "(import helper) (struct/opaque T [(n i32/T)]) (fn make [(n i32/T)] T (new T (helper/id n))) (fn read [(x T)] i32/T (get x n))",
    "shared/helper.dx": "(import item) (fn id [(n i32/T)] i32/T n)",
    "app/common/item.dx": "(fn local [] i32/T 0)",
  }
  let reads = Set([])
  let source =
    #|(import a/factory)
    #|(import b/query)
    #|(import common/item)
    #|(fn answer [] i32/T (+ (item/local) (query/consume (factory/produce))))
  let wat = compile(
    source,
    "app/main.dx",
    Some(@path.Path("app")),
    Map([]),
    path => {
      if reads.contains(path) {
        raise @language.SourceFileError(path, "duplicate read")
      }
      reads.insert(path)
      files[path]
    },
    has_manifest=path => files.contains(path),
  )
  assert_true(wat.contains("i32.const 42"))
  assert_eq(reads.length(), files.length())
}

///|
test "local library graph reports the dependency chain for a cycle" {
  let files = {
    "app/dx.lib": "(library \"app\" (depend one (path \"../a\")))",
    "a/dx.lib": "(library \"first\" (depend two (path \"../b\")))",
    "b/dx.lib": "(library \"second\" (depend one (path \"../a\")))",
  }
  let message = try {
    ignore(libraries(@path.Path("app"), path => files[path]))
    ""
  } catch {
    @language.SourceFileError(path, reason) => path + ": " + reason
    _ => ""
  }
  assert_eq(
    message, "b/dx.lib: library dependency cycle: app -> first -> second -> first",
  )
}

///|
test "local library rebinding invalidates inferred results and checked entry bodies" {
  let files = {
    "app/dx.lib": "(library \"app\" (depend a (path \"../left\")) (depend b (path \"../right\")) (depend c (path \"../bridge\")))",
    "left/dx.lib": "(library \"left\" (expose api))",
    "right/dx.lib": "(library \"right\" (expose api))",
    "left/api.dx": "(fn value [] i32/T 1)",
    "right/api.dx": "(fn value [] bool/T true)",
    "bridge/api.dx": "(import chosen/api) (fn/private inferred [] _ (api/value)) (fn read [] i32/T (inferred))",
  }
  let entry = "(import a/api :as a) (import b/api :as b) (import c/api :as c) (fn main [] i32/T (c/read))"
  fn check(target : String, session : @language.CompileSession) -> String {
    files["bridge/dx.lib"] = "(library \"bridge\" (expose api) (depend chosen (path \"../" +
      target +
      "\")))"
    compile(
      entry,
      "app/main.dx",
      Some(@path.Path("app")),
      Map([]),
      path => files[path],
      session~,
      emit_wat=false,
      has_manifest=path => files.contains(path),
    ) catch {
      Diagnostic(message) => message
    }
  }
  let session = @language.CompileSession::new()
  for
    body in [
      files["bridge/api.dx"],
      "(import chosen/api) (fn read [] i32/T (api/value))",
    ] {
    files["bridge/api.dx"] = body
    assert_eq(check("left", session), "")
    let fresh = check("right", @language.CompileSession::new())
    assert_true(fresh.contains("expects i32/T, got bool/T"), msg=fresh)
    assert_eq(check("right", session), fresh)
    assert_eq(check("left", session), "")
  }
}
