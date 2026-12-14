///|
test "one leaf edit with warm generic checks" (bench : @bench.T) {
  let modules : Map[String, String] = Map([])
  for index = 1; index < 64; index = index + 1 {
    let previous = "step" + (index - 1).to_string()
    modules["step" + index.to_string()] = "(import " +
      previous +
      ") (fn value [] i32/T (+ 1 (" +
      previous +
      "/value)))"
  }
  let root = "(import step63) (import std/cli) (import std/text) (fn main [] unit/T (cli/println (text/of-i32 (step63/value))))"
  let revisions = ["(fn value [] i32/T 41)", "(fn value [] i32/T 42)"]
  let expected = revisions.map(source => {
    modules["step0"] = source
    compile_source_with_loader(root, name => modules[name], command=true) catch {
      _ => abort("invalid benchmark fixture")
    }
  })
  for reuse in [false, true] {
    let session = CompileSession::new()
    let mut index = 0
    fn edit() -> Unit {
      modules["step0"] = revisions[index]
      if !reuse {
        session.parsed.clear()
      }
      let actual = compile_source_with_loader(
        root,
        name => modules[name],
        command=true,
        session~,
      ) catch {
        _ => abort("failed to compile edited fixture")
      }
      if actual != expected[index] {
        abort("incremental output differs from fresh build")
      }
      index = 1 - index
    }
    edit()
    bench.bench(name=if reuse { "reuse syntax" } else { "reparse" }, edit)
  }
}
