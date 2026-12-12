///|
test "std/iter of-cursor infers the lookahead item across import aliases" {
  let source =
    #|(import std/iter :as i)
    #|(import std/lookahead :as l)
    #|(fn wrap [] (i/T bool/T)
    #|  (i/of-cursor (l/of-iter (i/range 0 3))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.FunctionResultTypeAt("", 4, 3, "(i/T bool/T)", "(i/T i32/T)")),
  )
}
