///|
test "Git library imports cannot fall through to unlisted source files" {
  let commit = "0123456789abcdef0123456789abcdef01234567"
  let provider = "(library \"numbers\" (expose api))"
  let api = "(import detail) (fn answer [] i32/T (detail/value))"
  let digest = sha256(
    sha256(api) + "  api.dx\n" + sha256(provider) + "  dx.lib\n",
  )
  let cache = "app/_build/dx-deps/" + digest
  let files = Map([])
  files["app/dx.lib"] = "(library \"app\" (depend n (git \"../numbers\" \"" +
    commit +
    "\")))"
  files["app/dx.lock"] = (
    $|{"version":1,"libraries":{"n":{"repository":"../numbers","commit":"\{commit}","name":"numbers","digest":"\{digest}","files":["api.dx","dx.lib"]}}}
  )
  files[cache + "/dx.lib"] = provider
  files[cache + "/api.dx"] = api
  files[cache + "/detail.dx"] = "(fn value [] i32/T 42)"
  let reads = Set([])
  let result = compile(
    "(import n/api) (fn answer [] i32/T (api/answer))",
    "app/main.dx",
    Some(@path.Path("app")),
    Map([]),
    path => {
      reads.insert(path)
      files[path]
    },
    has_manifest=path => files.contains(path),
  ) catch {
    Diagnostic(message) => message
  }
  assert_eq(result, cache + "/detail.dx: namespace is missing from dx.lock")
  assert_false(reads.contains(cache + "/detail.dx"))
}

///|
test "Git library inventory rejects escaping paths before reading them" {
  let entry : LockedLibrary = {
    name: "a",
    repository: "../a",
    commit: "",
    digest: "",
    files: ["../escape.dx"],
  }
  let reads = []
  let reason = try {
    ignore(
      read_snapshot(@path.Path("cache"), entry, path => {
        reads.push(path)
        ""
      }),
    )
    ""
  } catch {
    @language.SourceFileError(_, reason) => reason
    _ => ""
  }
  assert_eq(reads.length(), 0)
  assert_eq(reason, "invalid dx.lock file inventory")
}
