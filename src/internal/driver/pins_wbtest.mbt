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
    $|{"version":2,"roots":{"n":"numbers"},"libraries":{"numbers":{"repository":"../numbers","commit":"\{commit}","dependencies":{},"digest":"\{digest}","files":["api.dx","dx.lib"]}}}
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
    dependencies: Map([]),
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

///|
test "Git library repository names resolve against the declaring repository" {
  let manifest = "lib/dx.lib"
  assert_eq(
    git_repository("../repos/left", "../shared/", manifest),
    "../repos/shared",
  )
  assert_eq(
    git_repository(
      "https://example.org/team/left.git", "../shared.git", manifest,
    ),
    "https://example.org/team/shared.git",
  )
  for
    raw in [
      "/escape", "//elsewhere/path", "../../../outside", "file:///tmp/dep", "https://user@example.org/repo",
    ] {
    let rejected = try {
      ignore(git_repository("https://example.org/team/left", raw, manifest))
      false
    } catch {
      @language.SourceFileError(_, _) => true
      _ => false
    }
    assert_true(rejected, msg=raw)
  }
}

///|
test "Git library manifest cannot authorize another repository from a snapshot" {
  let text = "(library \"provider\" (allow-git \"../escape\"))"
  let entry : LockedLibrary = {
    repository: "../provider",
    commit: "",
    dependencies: Map([]),
    digest: sha256(sha256(text) + "  dx.lib\n"),
    files: ["dx.lib"],
  }
  let reason = try {
    ignore(read_snapshot(@path.Path("cache"), entry, _ => text))
    ""
  } catch {
    @language.SourceFileError(_, reason) => reason
    _ => ""
  }
  assert_true(
    reason.contains("cannot declare editable paths or grant repository access"),
  )
}
