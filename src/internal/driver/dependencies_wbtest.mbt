///|
test "library report is portable, sorted and readable as dX data" {
  fn render(base : String, reverse : Bool) -> String raise Diagnostic {
    let fields = if reverse {
      "(depend z (path \"../other\")) (depend a (path \"../shared\"))"
    } else {
      "(depend a (path \"../shared\")) (depend z (path \"../other\"))"
    }
    let files = Map([])
    files[base + "/app/dx.lib"] = "(library \"client\" (source \"./\") " +
      fields +
      ")"
    files[base + "/shared/dx.lib"] = "(library \"a\\\"b\" (source \"src dir/\") (expose z a))"
    files[base + "/other/dx.lib"] = "(library \"third\" (depend common (path \"../shared/\")))"
    dependencies(@path.Path(base + "/app"), path => files[path])
  }
  let report = render("/checkout one", false)
  assert_eq(report, render("/elsewhere/checkout", true))
  let expected =
    #|(dependencies "client"
    #|  (library "a\"b"
    #|    (manifest "../shared/dx.lib")
    #|    (source "../shared/src dir")
    #|    (expose "a" "z"))
    #|  (library "client"
    #|    (manifest "dx.lib")
    #|    (source ".")
    #|    (depend "a" "a\"b")
    #|    (depend "z" "third"))
    #|  (library "third"
    #|    (manifest "../other/dx.lib")
    #|    (source "../other")
    #|    (depend "common" "a\"b")))
  assert_eq(report, expected)
  assert_true(
    @language.read(report)
    is [
      List(
        [
          Symbol("dependencies"),
          Text("client"),
          List([Symbol("library"), Text("a\"b"), ..]),
          ..,
        ],
      ),
    ],
  )
}
