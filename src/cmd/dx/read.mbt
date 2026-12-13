///|
/// Emit one event per form, with a closing event after each list.
/// Keeping the traversal iterative also lets the inspection command handle deeply nested input.
fn print_forms(forms : Array[@language.Form]) -> Unit {
  let stack : Array[(Array[@language.Form], Int32)] = [(forms, 0)]
  while stack.pop() is Some((items, i)) {
    if i == items.length() {
      if !stack.is_empty() {
        println("[\"end\"]")
      }
      continue
    }
    stack.push((items, i + 1))
    match items[i] {
      List(children) => {
        println("[\"list\"]")
        stack.push((children, 0))
      }
      Null => println("[\"null\"]")
      Boolean(b) => println("[\"boolean\",\{b}]")
      Number(n) => {
        let bits = n.reinterpret_as_uint64().to_string(radix=16)
        println("[\"number\",\"\{bits}\"]")
      }
      Text(s) => println("[\"text\",\{@json.Json::string(s).stringify()}]")
      Keyword(s) =>
        println("[\"keyword\",\{@json.Json::string(s).stringify()}]")
      Symbol(s) => println("[\"symbol\",\{@json.Json::string(s).stringify()}]")
    }
  }
}
