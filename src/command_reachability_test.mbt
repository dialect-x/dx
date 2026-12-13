///|
test "explicit commands prune dead bodies and literals after checking" {
  let source =
    #|(module/exports explicit)
    #|(fn unused [] text/T "not needed")
    #|(fn cycle [] unit/T (cycle))
    #|(fn unused-factory [] (-> text/T) (lambda [] text/T "dead"))
    #|(fn main [] unit/T ())
  let offsets = []
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true, command_body=fn(
    i,
    _,
    offset,
  ) {
    offsets.push((i, source[offset:offset + 2].to_owned()))
  })
  assert_eq(offsets, [(0, "()")])
  assert_false(wat.contains("$textData"))
  assert_false(wat.contains("$initialize"))
  assert_false(wat.contains("$lambda"))
  assert_false(wat.contains("$env"))
  assert_true(wat.contains("(drop (call 0))"))
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("$textData"))
  assert_true(library.contains("$lambda"))
  let rejected = try {
    ignore(
      @dx.compile_source_with_loader(
        source + " (fn bad [] bool/T 0)",
        _ => "",
        command=true,
      ),
    )
    false
  } catch {
    @dx.FunctionResultTypeAt(_, _, _, "bool/T", "i32/T") => true
    _ => false
  }
  assert_true(rejected)
}

///|
test "explicit commands keep shared literals and recursive callees" {
  let source =
    #|(module/exports explicit)
    #|(fn dead [] text/T "shared")
    #|(fn answer [(again bool/T)] text/T
    #|  (if again (answer false) "shared"))
    #|(fn main [] unit/T (do (answer true) ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("(data $textData0"))
  assert_false(wat.contains("$textData1"))
  assert_true(wat.contains("(return_call 0"))
}

///|
test "explicit commands ignore dead layouts and quoted heap names" {
  let source =
    #|(module/exports explicit)
    #|(struct Ghost [(name text/T) (raw byte-array/T)])
    #|(fn dead [(g Ghost)] bool/T
    #|  (text/= (text/slice (get g name) 0 1)
    #|    (text/from-code-units (array/literal i32/T 42) 0 1)))
    #|(fn main [] unit/T ())
    #|(export "$r0 $a0 $text $bytes" main)
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for name in ["$r0", "$a0", "$bytes", "$text"] {
    assert_false(wat.contains("(type " + name + " "), msg=wat)
  }
  for name in ["$sliceText", "$textFromUnits", "$textEqual"] {
    assert_false(wat.contains(name))
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("(type $r0 "))
  assert_true(library.contains("(func $textEqual "))
}

///|
test "explicit commands keep recursive groups and their transitive fields" {
  let source =
    #|(module/exports explicit)
    #|(struct Head [(links (array/T Link))])
    #|(enum Link (End) (Next Head text/T byte-array/T))
    #|(struct Dead [(link Link)])
    #|(fn root [] (Nullable Head) (ref/null Head))
    #|(export "root" root)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for name in ["$r0", "$e0", "$e0c0", "$e0c1", "$a0", "$text", "$bytes"] {
    assert_true(wat.contains("(type " + name + " "), msg=wat)
  }
  assert_false(wat.contains("(type $r1 "))
}

///|
test "command roots exclude public helpers while library exports stay public" {
  let source =
    #|(fn helper [] text/T "unused")
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let explicit = @dx.compile_source_with_loader(
    "(module/exports explicit) " + source,
    _ => "",
    command=true,
  )
  assert_eq(command, explicit)
  assert_false(command.contains("$text"))
  assert_false(command.contains("(export \"main\""))
  assert_true(command.contains("(export \"_start\""))
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("(export \"helper\""))
  assert_true(library.contains("(export \"main\""))
}

///|
test "command reachability includes calls and literals in suspension handlers" {
  let source =
    #|(tag pause [])
    #|(fn work [] i32/T (do (cont/suspend pause) 1))
    #|(fn size [(s text/T)] i32/T (text/code-unit-length s))
    #|(fn fallback [] i32/T (size "fallback"))
    #|(fn main [] unit/T
    #|  (do (cont/resume (cont/new (ref/func work))
    #|      (:on pause [_] (fallback)))
    #|    ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("(data $textData0"))
}

///|
test "command checks accept explicitly exported public names" {
  let source =
    #|(fn answer [] i32/T 42)
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  assert_eq(@dx.compile_source_with_loader(source, _ => "", emit_wat=false), "")
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("(export \"answer\" (func 0))"))
}

///|
test "command imports retain handler calls but omit dead function references" {
  let source =
    #|(import/fn ignored "unused" "wrong" [] i32/T)
    #|(import/fn dead "unused" "notify" [bool/T] unit/T)
    #|(import/fn read "host" "read" [] i32/T)
    #|(tag pause [])
    #|(fn unused [] unit/T (do (ref/func ignored) (ref/values dead) ()))
    #|(fn work [] i32/T (do (cont/suspend pause) 1))
    #|(fn main [] unit/T
    #|  (do (cont/resume (cont/new (ref/func work))
    #|      (:on pause [_] (read)))
    #|    ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("unused"), msg=wat)
  assert_false(wat.contains("$valuesSig"), msg=wat)
  assert_true(wat.contains("(import \"host\" \"read\""))
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("(import \"unused\""))
}

///|
test "command imports are validated before pruning" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(import/fn bad \"host\" \"bad\" [unit/T] i32/T) (fn main [] unit/T ())",
        _ => "",
        command=true,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.InvalidImport))
}

///|
test "command globals discard dead chains and their text startup work" {
  let source =
    #|(global hidden text/T "unused")
    #|(global alias text/T (global/get hidden))
    #|(global count i32/T 123)
    #|(fn unused [] text/T (global/get alias))
    #|(fn main [] unit/T ())
    #|(export "$global0" main)
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("(global "), msg=wat)
  assert_false(wat.contains("$text"))
  assert_false(wat.contains("(data "))
  assert_false(wat.contains("$initialize"))
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("$globalTextData0"))
  assert_true(library.contains("global.get 0"))
  assert_true(library.contains("i32.const 123"))
}

///|
test "command globals retain writes and validate dead initializers" {
  let wat = @dx.compile_source_with_loader(
    "(global (mut sink) i32/T 0) (fn main [] unit/T (global/set sink 1))",
    _ => "",
    command=true,
  )
  assert_true(wat.contains("(global $global0 (mut i32)"))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(global dead i32/T (global/get missing)) (fn main [] unit/T ())",
        _ => "",
        command=true,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.UnknownGlobal("missing")))
}

///|
test "command globals reject host calls even in unused initializers" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        (
          #|(import/fn observe "host" "observe" [] i32/T)
          #|(global unused i32/T (observe))
          #|(fn main [] unit/T ())
        ),
        _ => "",
        command=true,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.ExpectedI32))
}

///|
test "command globals discard callback cycles, host adapters and values entries" {
  let source =
    #|(import/fn lost "missing" "lost" [bool/T] i32/T)
    #|(global foreign funcref (ref/func lost))
    #|(global loopback (FnRef i32/T) (ref/func again))
    #|(fn again [] i32/T (apply (global/get loopback)))
    #|(global native funcref (ref/values report))
    #|(fn report [(flag bool/T)] unit/T (do (lost flag) ()))
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    unused in [
      "(import ", "(global ", "ref.func", "$host", "$values", "call_ref",
    ] {
    assert_false(wat.contains(unused), msg=wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("(import \"missing\""))
  assert_true(library.contains("(ref.func $hostValues"))
}

///|
test "command globals check discarded callback names" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(global dead funcref (ref/func missing)) (fn main [] unit/T ())",
        _ => "",
        command=true,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.UnknownElementTarget("missing")))
}

///|
test "command direct calls do not retain dead address-taking adapters" {
  let source =
    #|(fn live [(flag bool/T)] i32/T (if flag 42 0))
    #|(fn send [(flag bool/T)] unit/T (do (live flag) ()))
    #|(fn unused [] (FnRef bool/T i32/T) (ref/func live))
    #|(fn unused-values [] funcref (ref/values send))
    #|(fn main [] unit/T (send true))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for unused in ["(elem ", "$host", "$values", "ref.func"] {
    assert_false(wat.contains(unused), msg=wat)
  }
  let exported = @dx.compile_source_with_loader(
    source + " (export \"callback\" unused) (export \"native\" unused-values)",
    _ => "",
    command=true,
  )
  assert_true(exported.contains("ref.func $hostValues"))
  assert_true(exported.contains("ref.func $host0"))
  assert_true(exported.contains("(elem declare func"))
}

///|
test "command sequences flatten bindings, writes and tail calls" {
  let source =
    #|(global (mut state) i32/T 0)
    #|(fn countdown [(n i32/T)] i32/T
    #|  (let next (- n 1)
    #|    (if (= n 0)
    #|      (global/get state)
    #|      (do (global/set state n) (countdown next)))))
    #|(fn main [] unit/T (do (countdown 10) ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("(block (result"), msg=wat)
  assert_true(wat.contains("(return_call 0"))
  assert_true(wat.contains("(global.set $global0"))
  assert_false(wat.contains("(drop (global.set"))
  assert_true(
    @dx.compile_source_with_loader(source, _ => "").contains("(block (result"),
  )
}

///|
test "command literal branches prune after checking regardless of hints" {
  let source =
    #|(import/fn missing "absent" "missing" [] bool/T)
    #|(fn dead [] unit/T (do "discard" ()))
    #|(fn main [] unit/T
    #|  (if/likely false (dead)
    #|    (if/unlikely true (do (and false (missing)) (or true (missing)) ()) (dead))))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for absent in ["(import ", "$text", "(if ", "branch_hint"] {
    assert_false(wat.contains(absent), msg=wat)
  }
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(fn main [] unit/T (if true () unknown))",
        _ => "",
        command=true,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.UnboundNameAt("", 1, 32, "unknown", None)))
}

///|
test "command local slots omit dead types and preserve parameter indices" {
  let source =
    #|(fn increment [(n i32/T)] i32/T
    #|  (if false (let hidden "discard" 0) (let value (+ n 1) value)))
    #|(export "inc" increment)
    #|(fn main [] unit/T (if false (let x "never" ()) ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("$text"), msg=wat)
  assert_true(wat.contains("(local.set 1 (i32.add (local.get 0)"))
  assert_true(wat.contains("(local.get 1)"))
  assert_false(wat.contains("local.get 2"))
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("(local (ref $text))"))
  assert_true(library.contains("(local.get 2)"))
}

///|
test "command local slots erase unread aliases but evaluate effectful initializers" {
  let source =
    #|(import/fn missing "absent" "missing" [] i32/T)
    #|(import/fn read "host" "read" [] i32/T)
    #|(global title text/T "discard")
    #|(fn main [] unit/T
    #|  (let/* [(a (global/get title))
    #|      (b a)
    #|      (callback (ref/func missing))
    #|      (effect (read))]
    #|    (do b callback "literal" ())))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    unused in [
      "(local ", "local.set", "$text", "absent", "ref.func", "(global ",
    ] {
    assert_false(wat.contains(unused), msg=wat)
  }
  assert_true(wat.contains("(drop (call 0))"))
}

///|
test "command captures keep values used by suspension handlers" {
  let source =
    #|(tag pause [])
    #|(fn work [] i32/T (do (cont/suspend pause) 1))
    #|(fn main [] unit/T
    #|  (let/* [(dead "discard")
    #|      (live 42)
    #|      (f (lambda [] i32/T
    #|          (if false (text/code-unit-length dead)
    #|            (cont/resume (cont/new (ref/func work))
    #|              (:on pause [_] live)))))]
    #|    (do (f) ())))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("$text"), msg=wat)
  assert_false(wat.contains("$env"), msg=wat)
  assert_true(wat.contains("(func $direct0 (param i32) (result i32)"), msg=wat)
  assert_true(wat.contains("(br $resumeDone (local.get 0))"), msg=wat)
  // Escaping through a function parameter still needs the compacted field.
  let escaped = source.replace(old="(do (f) ())", new="(do (invoke f) ())") +
    " (fn invoke [(callback (-> i32/T))] i32/T (callback))"
  let indirect = @dx.compile_source_with_loader(escaped, _ => "", command=true)
  assert_false(indirect.contains("$text"), msg=indirect)
  assert_true(indirect.contains("struct.get $env0 1"), msg=indirect)
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("struct.get $env0 2"))
}

///|
test "command local slots discard unused lambdas and named adapters" {
  let source =
    #|(import/fn missing "absent" "missing" [] i32/T)
    #|(fn main [] unit/T
    #|  (let/* [(n 41)
    #|      (f (lambda [] i32/T (+ n (missing))))
    #|      (g missing)]
    #|    (do f g ())))
  let starts = []
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true, command_body=fn(
    i,
    _,
    _,
  ) {
    starts.push(i)
  })
  assert_eq(starts, [0])
  for unused in ["$lambda", "$env", "(import ", "(local ", "(elem "] {
    assert_false(wat.contains(unused), msg=wat)
  }
}

///|
test "command scalar discards release dependencies but retain possible traps and calls" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(global unused i32/T 41)
    #|(fn execute [(n i32/T) (x f64/T)] unit/T
    #|  (let/* [(a (global/get unused))
    #|    (b (+ (* a 2) 1))
    #|    (_ (i64/count-ones (i64/from-i32 b)))
    #|    (d (i32/truncate-saturating-f64 (f64/sqrt x)))]
    #|    (do
    #|      (! (< (+ a b) d))
    #|      (+ (i32/rem 42 n) 1)
    #|      (* 0 (i32/div 42 n))
    #|      (+ 1 (i32/truncate-f64 x))
    #|      (i32/count-ones (observe n))
    #|      ())))
    #|(export "run" execute)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    removed in [
      "global.get", "(global ", "local.set", "i64.popcnt", "f64.sqrt", "i32.lt_s",
    ] {
    assert_false(wat.contains(removed), msg=wat)
  }
  for kept in ["i32.rem_s", "i32.div_s", "i32.trunc_f64_s", "call 0"] {
    assert_true(wat.contains(kept), msg=wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("i64.popcnt"))
  assert_true(library.contains("f64.sqrt"))
}

///|
test "command mixed discards retain effect operands only through the first exit" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(import/fn skipped "absent" "skipped" [] i32/T)
    #|(global dead i32/T 5)
    #|(fn run [] i32/T
    #|  (let/* [(x (global/get dead))
    #|    (ignored (+ (observe 1) (* x (observe 2))))
    #|    (_ (+ x (observe 3)))]
    #|    (+ (+ x (observe 4)) (+ (return (observe 5)) (skipped)))))
    #|(export "execute" run)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    removed in [
      "absent", "global.get", "(global ", "local.set", "i32.add", "i32.mul",
    ] {
    assert_false(wat.contains(removed), msg=wat)
  }
  for n in 1..<=5 {
    assert_true(wat.contains("call 0 (i32.const \{n}))"), msg=wat)
  }
}

///|
test "command mixed discards keep values needed by trapping operands and live results" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(global live i32/T 40)
    #|(fn run [(n i32/T)] i32/T
    #|  (let/* [(v (+ (global/get live) (observe 1)))
    #|    (_ (+ (i32/div (+ n 1) v) 10))]
    #|    v))
    #|(export "execute" run)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("(local.set 1 (i32.add (global.get"), msg=wat)
  assert_true(wat.contains("(drop (i32.div_s (i32.add"), msg=wat)
  assert_false(wat.contains("i32.const 10"), msg=wat)
}

///|
test "command discarded sequences retain prefix effects and required tail inputs" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(global dead i32/T 13)
    #|(global live i32/T 42)
    #|(fn main [] unit/T
    #|  (let ignored
    #|    (let/* [(v (+ 1 (global/get live))) (w (global/get dead))]
    #|      (do (observe 2) (* w (observe v))))
    #|    ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("i32.const 13"), msg=wat)
  assert_false(wat.contains("i32.mul"), msg=wat)
  assert_true(wat.contains("i32.const 42"), msg=wat)
  assert_true(wat.contains("(local.set 0 (i32.add"), msg=wat)
  assert_true(wat.contains("(call 0 (i32.const 2))"), msg=wat)
  assert_true(wat.contains("(call 0 (local.get 0))"), msg=wat)
}

///|
test "command discarded conditionals separate selected effects from unused values" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(global dead i32/T 10)
    #|(fn run [(flag bool/T)] unit/T
    #|  (do
    #|    (if flag (+ 2 (global/get dead)) (* 3 (observe 1)))
    #|    ()))
    #|(export "run" run)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for removed in ["(global ", "global.get", "i32.add", "i32.mul", "(if (result"] {
    assert_false(wat.contains(removed), msg=wat)
  }
  assert_true(wat.contains("(else"), msg=wat)
  assert_true(wat.contains("(drop (call 0 (i32.const 1)))"), msg=wat)
}

///|
test "command discarded pure conditionals drop their hint and condition dependencies" {
  let source =
    #|(global dead i32/T 13)
    #|(fn main [] unit/T
    #|  (let v (global/get dead)
    #|    (let _ (if/likely (> v 2) (* v v) (+ 1 v)) ())))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for removed in ["(global ", "local.", "branch_hint", "(if ", "i32.mul"] {
    assert_false(wat.contains(removed), msg=wat)
  }
}

///|
test "command discarded nested conditionals release enclosing tests and hints" {
  let source =
    #|(global dead i32/T 10)
    #|(fn main [] unit/T
    #|  (let v (global/get dead)
    #|    (do
    #|      (if/likely (> v 2)
    #|        (+ 3 (if/unlikely (< v 9) (* v 2) 1))
    #|        (do v (if (= v 4) 7 (+ 1 v))))
    #|      ())))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for removed in ["(if ", "(global ", "local.", "branch_hint"] {
    assert_false(wat.contains(removed), msg=wat)
  }
}

///|
test "command discarded deep conditional chains keep only selected effects" {
  let prefix = "(if flag ".repeat(512)
  let suffix = " 0)".repeat(512)
  for leaf in ["1", "(observe 1)"] {
    let source =
      #|(import/fn observe "host" "observe" [i32/T] i32/T)
      $|(fn run [(flag bool/T)] unit/T (do \{prefix}\{leaf}\{suffix} ()))
      #|(export "run" run)
      #|(fn main [] unit/T ())
    let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
    let expected = if leaf == "1" { 0 } else { 512 }
    assert_eq(wat.split("(if ").count(), expected + 1)
    assert_eq(wat.contains("observe"), expected > 0)
  }
}

///|
test "command immediate lambdas reuse local slots without a closure" {
  let prefix = "(fn answer [(x i32/T)] i32/T "
  let end = ") (export \"answer\" answer) (fn main [] unit/T ())"
  fn command(body : String) -> String raise @dx.CompileError {
    @dx.compile_source_with_loader(prefix + body + end, _ => "", command=true)
  }
  let inline = command("(apply (lambda [n] (+ x n)) 41)")
  assert_eq(inline, command("(let n 41 (+ x n))"))
  for unwanted in ["$lambda", "$env", "call_ref", "ref.func"] {
    assert_false(inline.contains(unwanted))
  }
  let deep = command(
    "(apply (lambda [n] n) ".repeat(4000) + "x" + ")".repeat(4000),
  )
  assert_false(deep.contains("call_ref"))
}

///|
test "command immediate lambdas keep type checking after an argument exits" {
  let source =
    #|(fn main [] unit/T
    #|  (apply (lambda [(_ i32/T) (_ bool/T)] ()) (return ()) 1))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", command=true))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 2, 57, "apply", 2, "bool/T", "i32/T")),
  )
}

///|
test "command known aliases keep the positional contract and type queries" {
  let prefix =
    #|(fn (identity A) [(x A)] A x)
    #|(fn inc [(x i32/T)] i32/T (+ x 1))
    #|(fn answer [] i32/T
    #|
  let suffix = ") (export \"answer\" answer) (fn main [] unit/T ())"
  fn build(body : String) -> String raise @dx.CompileError {
    @dx.compile_source_with_loader(
      prefix + body + suffix,
      _ => "",
      command=true,
    )
  }
  for
    body in [
      "(let add inc (add 41))", "(let/* [(a inc) (b a) (c b)] (apply c 41))", "(apply (lambda [f] (apply f 41)) inc)",
    ] {
    let wat = build(body)
    assert_false(wat.contains("call_ref"))
    assert_false(wat.contains("$lambda"))
    assert_false(wat.contains("(local "))
    assert_true(wat.contains("(return_call "))
  }
  let body = "(let (f (-> i32/T i32/T)) identity (f 42))"
  let types = []
  let queried = @dx.compile_source_with_loader(
    prefix + body + suffix,
    _ => "",
    command=true,
    type_at=(4, 37, fn(ty) { types.push(ty) }),
  )
  assert_eq(types, ["(-> i32/T i32/T)"])
  assert_eq(queried, build(body))
  assert_false(queried.contains("call_ref"))
}

///|
test "command known aliases retain positional arity and check unreachable operands" {
  let prefix =
    #|(fn pick [(x i32/T) (extra i32/T :default 0)] i32/T x)
    #|(fn main [] unit/T (let f pick (do
    #|
  for
    (body, expected) in [
      ("(f 42)", @dx.CallArityAt("", 3, 2, "f", 2, 1, type_arguments=false)),
      (
        "(apply f (return ()) false)",
        @dx.ArgumentTypeAt("", 3, 22, "apply", 2, "i32/T", "bool/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          prefix + body + " ())))",
          _ => "",
          command=true,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "command alias effects keep initializer and callee prefixes without adapters" {
  let prefix =
    #|(import/fn log "host" "log" [i32/T] unit/T)
    #|(fn inc [(n i32/T)] i32/T (+ n 1))
    #|(fn answer [(flag bool/T)] i32/T
  let suffix = ") (export \"answer\" answer) (fn main [] unit/T ())"
  for
    body in [
      "(let f (do (log 1) inc) (f 41))", "(apply (let f inc (do (log 1) f)) 41)",
      "(let f (if flag (do (log 1) inc) inc) (apply f 41))", "(apply (lambda [f] (f 41)) (do (log 1) inc))",
      "(let f (if true (do (log 1) inc) (lambda [x] 7)) (f 41))",
    ] {
    let wat = @dx.compile_source_with_loader(
      prefix + body + suffix,
      _ => "",
      command=true,
    )
    assert_true(wat.contains("\"log\""), msg=body)
    assert_false(wat.contains("call_ref"), msg=body)
    assert_false(wat.contains("$lambda"), msg=body)
  }
}

///|
test "command alias effects keep dispatch for distinct constructors with the same signature" {
  let source =
    #|(enum Either (Left i32/T) (Right i32/T))
    #|(fn choose [(flag bool/T)] Either
    #|  (let f (if flag (variant/fn Either Left) (variant/fn Either Right))
    #|    (f 42)))
    #|(export "choose" choose)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("call_ref"))
}

///|
test "command local lambda calls keep binder and call queries without an adapter" {
  let source =
    #|(fn/private answer [(offset i32/T)] i32/T
    #|  (let (add (-> i32/T i32/T)) (lambda [x] (+ offset x))
    #|    (add 41)))
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for marker in ["$env", "$lambda", "call_ref", "ref.func"] {
    assert_false(wat.contains(marker), msg=wat)
  }
  for (line, column) in [(2, 9), (3, 6)] {
    let types = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { types.push(ty) }),
    )
    assert_eq(types, ["(-> i32/T i32/T)"])
    assert_eq(queried, wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("call_ref"))
}

///|
test "command local lambda calls preserve argument diagnostics" {
  for
    (expr, expected) in [
      (
        "(let f (lambda [x] (do x)) (do (f 42) (f false)))",
        @dx.ArgumentTypeAt("", 2, 42, "f", 1, "i32/T", "bool/T"),
      ),
      (
        "(let f (lambda [(x i32/T)] x) (f false))",
        @dx.ArgumentTypeAt("", 2, 34, "f", 1, "i32/T", "bool/T"),
      ),
      (
        "(let f (lambda [(x i32/T)] x) (apply f false))",
        @dx.ArgumentTypeAt("", 2, 40, "apply", 1, "i32/T", "bool/T"),
      ),
    ] {
    let source = "(fn answer [] i32/T\n" + expr + ") (fn main [] unit/T ())"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command=true))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "command shared lambda keeps types and emits a single environment-free body" {
  let source =
    #|(fn/private answer [] i32/T
    #|  (let (add (-> i32/T i32/T)) (lambda [x] (+ x 1))
    #|    (add (apply add 40))))
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for marker in ["$env", "$lambda", "call_ref", "ref.func", "elem declare"] {
    assert_false(wat.contains(marker), msg=wat)
  }
  assert_true(wat.contains("return_call $direct0 (call $direct0"), msg=wat)
  assert_true(wat.contains("(func $direct0 (param i32) (result i32)"), msg=wat)
  for (line, column) in [(2, 9), (3, 6), (3, 17)] {
    let types = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { types.push(ty) }),
    )
    assert_eq(types, ["(-> i32/T i32/T)"])
    assert_eq(queried, wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_false(library.contains("$direct"))
  assert_true(library.contains("call_ref"))
}

///|
test "command shared lambda uses an adapter only when a value escapes" {
  let source =
    #|(fn invoke [(f (-> i32/T i32/T)) (n i32/T)] i32/T (f n))
    #|(fn answer [] i32/T
    #|  (let add (lambda [(x i32/T)] (+ x 1))
    #|    (invoke add (add 40))))
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    marker in [
      "ref.func $lambda0", "call $direct0", "return_call $direct0 (local.get 1)",
      "call_ref",
    ] {
    assert_true(wat.contains(marker), msg=wat)
  }
}

///|
test "command lifted lambda keeps the written type through a local alias" {
  let source =
    #|(fn/private answer [(n i32/T) (m i32/T)] i32/T
    #|  (let/* [((add (-> i32/T i32/T)) (lambda [x] (+ x (- n m))))
    #|      (again add)
    #|      (n 40)]
    #|    (again (apply add n))))
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for marker in ["$env", "$lambda", "call_ref", "ref.func", "struct.get"] {
    assert_false(wat.contains(marker), msg=wat)
  }
  assert_true(
    wat.contains(
      "(func $direct0 (param i32) (param i32) (param i32) (result i32)",
    ),
    msg=wat,
  )
  for (line, column) in [(2, 13), (3, 8), (5, 6), (5, 19)] {
    let types = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { types.push(ty) }),
    )
    assert_eq(types, ["(-> i32/T i32/T)"])
    assert_eq(queried, wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_false(library.contains("$direct"))
  assert_true(library.contains("call_ref"))
}

///|
test "command lifted lambda hidden captures do not change argument diagnostics" {
  let source =
    #|(fn answer [(n i32/T)] i32/T
    #|  (let add (lambda [(x i32/T)] (+ n x))
    #|    (add (add false))))
    #|(fn main [] unit/T ())
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => "", command=true))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 3, 15, "add", 1, "i32/T", "bool/T")),
  )
}

///|
test "command total calls disappear through scalar chains and conditional arms" {
  let source =
    #|(global unused i32/T 41)
    #|(fn inc [(x i32/T)] i32/T (+ x 1))
    #|(fn choose [(x i32/T)] i32/T (if (< x 0) (inc x) (inc (inc x))))
    #|(fn main [] unit/T
    #|  (let v (global/get unused)
    #|    (do (choose v) (if (= v 0) (inc v) (choose v)) ())))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  for op in ["i32.add", "i32.lt_s", "global.get", "(global ", "local.set"] {
    assert_false(command.contains(op), msg=command)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("i32.add"))
  assert_true(library.contains("i32.lt_s"))
  assert_true(library.contains("global.get"))
}

///|
test "command total calls retain cycles and potentially trapping operations" {
  let source =
    #|(fn first [(x i32/T)] i32/T (second x))
    #|(fn second [(x i32/T)] i32/T (if (= x 0) x (first x)))
    #|(fn divide [(x i32/T)] i32/T (i32/div 42 x))
    #|(fn wrapped [(x i32/T)] i32/T (+ (divide x) 1))
    #|(fn main [] unit/T (do (first 0) (second 0) (wrapped 2) ()))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    op in [
      "i32.div_s", "i32.add", "(drop (call 0", "(drop (call 1", "(drop (call 3",
    ] {
    assert_true(command.contains(op), msg=command)
  }
}

///|
test "command total calls with local bindings retain only live source mappings" {
  let helpers =
    #|(fn twice [(n i32/T)] i32/T (let t (+ n 1) (+ t t)))
    #|(fn step [(n i32/T)] i32/T
    #|  (let/* [(x (twice n)) (y (+ x 1))]
    #|    (do (twice y) (if (< x 0) (return x) y))))
  for live in [false, true] {
    let entry = if live {
      "(fn main [] unit/T (do (step 20) ())) (export \"step\" step)"
    } else {
      "(fn main [] unit/T (do (step 20) ()))"
    }
    let source = helpers + "\n" + entry
    let lines = []
    let wat = @dx.compile_source_with_loader(source, _ => "", command=true, command_body=fn(
      _,
      _,
      offset,
    ) {
      lines.push(@dx.source_position(source, offset).0)
    })
    assert_eq(lines, if live { [1, 3, 5] } else { [5] })
    assert_eq(wat.contains("i32.add"), live)
    assert_eq(wat.contains("local.set"), live)
  }
  let library = @dx.compile_source_with_loader(helpers, _ => "")
  assert_true(library.contains("local.set"))
}

///|
test "command total calls inspect initializer and prefix dependencies across lambdas" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(fn wrap [(n i32/T)] i32/T
    #|  (let f (lambda [(x i32/T)] (let unused (observe x) n))
    #|    (do (f 1) (f 2))))
    #|(fn trap-if-zero [(n i32/T)] i32/T
    #|  (do (i32/div 42 n) (return 1)))
    #|(fn main [] unit/T (do (wrap 41) (trap-if-zero 1) ()))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for op in ["i32.div_s", "call $direct", "call 0", "observe"] {
    assert_true(wat.contains(op), msg=wat)
  }
}

///|
test "command discarded constructors release heap groups and initializer dependencies" {
  let source =
    #|(struct (Box A) [(value A)])
    #|(enum Choice (Some (Box text/T)) (Empty))
    #|(global label text/T "unused")
    #|(fn build [(x text/T)] Choice (variant Choice Some (new Box x)))
    #|(fn main [] unit/T
    #|  (let unused (build (global/get label))
    #|    (do (new Box (variant Choice Empty))
    #|      (variant Choice Some (new Box "dead")) ())))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  for
    op in [
      "struct.new $e", "struct.new $r", "(type $e", "(type $r", "$textData", "global.get",
    ] {
    assert_false(command.contains(op), msg=command)
    assert_true(library.contains(op), msg=library)
  }
}

///|
test "command discarded constructors keep stack packing for native wide results" {
  let source =
    #|(import std/pair)
    #|(struct Wrap [(value (pair/T i64/T i64/T))])
    #|(fn main [] unit/T
    #|  (do (new Wrap (i64/mul-wide (i64/from-i32 6) (i64/from-i32 7))) ()))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(command.contains("struct.new $r"), msg=command)
  assert_true(command.contains("i64.mul_wide_s"), msg=command)
}

///|
test "command discarded constructors flatten a returning payload but keep a trap" {
  let source =
    #|(struct Point [(x i32/T) (y i32/T)])
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(fn run [] i32/T (do (new Point (observe 1) (return 42)) (observe 2)))
    #|(export "run" run)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_false(wat.contains("struct.new"))
  assert_false(wat.contains("drop (return"))
  assert_false(wat.contains("i32.const 2)"))
  assert_true(wat.contains("(return (i32.const 42))"))
  let trap = source.replace(old="(return 42)", new="(trap)")
  let trapped = @dx.compile_source_with_loader(trap, _ => "", command=true)
  assert_true(trapped.contains("unreachable"))
  assert_true(trapped.contains("(call 0 (i32.const 1))"))
}

///|
test "command fixed literals remove callback, text and nested heap dependencies" {
  let source =
    #|(import/fn missing "absent" "missing" [i32/T] i32/T)
    #|(fn make [] (array/T byte-array/T) (array/literal byte-array/T (byte-array/literal 1 2)))
    #|(fn main [] unit/T
    #|  (let unused (array/literal (-> i32/T i32/T) missing (lambda [x] (missing x)))
    #|    (do (make) (array/literal text/T "unused") (byte-array/literal) ())))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  for
    op in [
      "array.new_fixed", "$bytes", "$lambda", "$env", "$textData", "absent", "(type $a",
    ] {
    assert_false(command.contains(op), msg=command)
    assert_true(library.contains(op), msg=library)
  }
}

///|
test "command fixed literal lengths retain effects but no allocation" {
  let source =
    #|(import/fn observe "host" "observe" [i32/T] i32/T)
    #|(fn size [] i32/T
    #|  (+ (byte-array/length (byte-array/literal (observe 1) 2))
    #|    (array/length (array/literal bool/T true false true))))
    #|(export "size" size)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  for op in ["array.new_fixed", "array.len", "$bytes", "(type $a"] {
    assert_false(command.contains(op), msg=command)
  }
  for op in ["(call 0 (i32.const 1))", "(i32.const 2)", "(i32.const 3)"] {
    assert_true(command.contains(op), msg=command)
  }
  let library = @dx.compile_source_with_loader(
    source.replace(old="(export \"size\" size)", new=""),
    _ => "",
  )
  assert_true(library.contains("array.len"))
  assert_true(library.contains("array.new_fixed $bytes 2"))
}

///|
test "command fixed literal reads preserve bounds and packed byte semantics" {
  let source =
    #|(fn run [] i32/T
    #|  (+ (array/get (array/literal i32/T 1 42) 1)
    #|    (+ (byte-array/get (byte-array/literal -1) 0) (byte-array/get-signed (byte-array/literal 255) 0))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  for
    op in [
      "array.new_fixed", "array.get", "$bytes", "(type $a", "i32.and", "i32.extend8_s",
    ] {
    assert_false(command.contains(op), msg=command)
  }
  for op in ["i32.const 255", "i32.const -1", "i32.const 42"] {
    assert_true(command.contains(op), msg=command)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  for op in ["array.get ", "array.get_u", "array.get_s"] {
    assert_true(library.contains(op), msg=library)
  }
}

///|
test "command fresh field reads keep type queries and omit generic heap types" {
  let source =
    #|(struct (Entry A) [(value A) (ok bool/T)])
    #|(fn read [] i32/T
    #|  (get (new Entry {ok true value 42}) value))
    #|(export "answer" read)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  for op in ["struct.new", "struct.get", "(type $r", "local.set"] {
    assert_false(command.contains(op), msg=command)
    assert_true(library.contains(op), msg=library)
  }
  for
    (column, expected, field) in [
      (20, "bool/T", 31),
      (28, "i32/T", 21),
      (39, "i32/T", 21),
    ] {
    let answers = []
    let locations = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      definition_at=(
        3,
        column,
        fn(owner, row, col) { locations.push((owner, row, col)) },
      ),
      type_at=(3, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [expected])
    assert_eq(locations, [("", 1, field)])
    assert_eq(wat, command)
  }
}

///|
test "command fresh field reads check unused components and preserve live packed reads" {
  let source =
    #|(struct Flags [(tag i32/T :packed 8) (count i32/T :packed 16)])
    #|(fn byte [] i32/T (get (new Flags -1 0) tag))
    #|(fn word [] i32/T (get (new Flags 0 -1) count))
    #|(fn live [(f Flags)] i32/T (get f count))
    #|(export "byte" byte)
    #|(export "word" word)
    #|(export "live" live)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for op in ["i32.const 255", "i32.const 65535", "struct.get_u"] {
    assert_true(wat.contains(op), msg=wat)
  }
  assert_false(wat.contains("struct.new"), msg=wat)
  let invalid = source.replace(old="Flags -1 0", new="Flags -1 false")
  let rejected = try {
    ignore(@dx.compile_source_with_loader(invalid, _ => "", command=true))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    rejected,
    Some(@dx.FieldTypeAt("", 2, 38, "Flags", "count", "i32/T", "bool/T")),
  )
}

///|
test "command discarded record reads omit packed and mutable projections through helpers" {
  let source =
    #|(struct Row [(mut n i32/T) (tag i32/T :packed 8)])
    #|(fn read-tag [(r Row)] i32/T (get r tag))
    #|(fn read [(r Row)] i32/T (do (get r n) (read-tag r) 42))
    #|(export "answer" read)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_false(command.contains("struct.get"), msg=command)
  assert_true(library.contains("struct.get_u"), msg=library)
  assert_true(library.contains("struct.get "), msg=library)
}

///|
test "command discarded vector cursor drops closure and heap types" {
  let source =
    #|(import std/iter :as cursor)
    #|(import std/vector :as v)
    #|(fn (walk A) [(items (v/T A))] (cursor/T A) (cursor/of-vector items))
    #|(fn main [] unit/T (do (walk ((v/create i32/T))) ()))
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  for op in ["struct.", "array.", "ref.func", "call 1", "(type $r"] {
    assert_false(command.contains(op), msg=command)
  }
}

///|
test "command discarded lengths omit direct and helper reads of non-null arrays" {
  for
    (ty, op) in [
      ("(array/T i32/T)", "array/length"),
      ("arrayref", "array/length"),
      ("byte-array/T", "byte-array/length"),
      ("text/T", "text/code-unit-length"),
    ] {
    let source =
      $|(fn size [(xs \{ty})] i32/T (\{op} xs))
      $|(fn read [(xs \{ty})] unit/T (do (\{op} xs) (size xs) ()))
      $|(export "probe" read)
      $|(fn main [] unit/T ())
    let command = @dx.compile_source_with_loader(source, _ => "", command=true)
    let library = @dx.compile_source_with_loader(source, _ => "")
    assert_false(command.contains("array.len"), msg=command)
    assert_true(library.contains("array.len"), msg=library)
  }
}

///|
test "command literal text reads and comparisons fold after type checking" {
  let source =
    #|(fn answer [] i32/T
    #|  (text/code-unit-at (as _ "A🙂") 1))
    #|(fn size [] i32/T (text/code-unit-length "A🙂"))
    #|(fn same [] bool/T (text/= "A🙂" "A🙂"))
    #|(export "unit" answer)
    #|(export "length" size)
    #|(export "matches" same)
    #|(fn main [] unit/T ())
  let plain = @dx.compile_source_with_loader(source, _ => "", command=true)
  let types = []
  let command = @dx.compile_source_with_loader(
    source,
    _ => "",
    command=true,
    type_at=(2, 26, fn(t) { types.push(t) }),
  )
  assert_eq(types, ["text/T"])
  assert_eq(command, plain)
  assert_true(command.contains("i32.const 55357"), msg=command)
  let library = @dx.compile_source_with_loader(source, _ => "")
  for
    op in [
      "$text", "array.len", "array.get_u", "call $textEqual", "$initialize",
    ] {
    assert_false(command.contains(op), msg=command)
    assert_true(library.contains(op), msg=library)
  }
}

///|
test "command literal text keeps shared dynamic reads and rejects invalid operands" {
  let source =
    #|(fn size [] i32/T (text/code-unit-length "A🙂"))
    #|(fn read [(i i32/T)] i32/T (text/code-unit-at "A🙂" i))
    #|(export "count" size)
    #|(export "unit" read)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("(data $textData0"), msg=wat)
  assert_false(wat.contains("$textData1"), msg=wat)
  assert_true(wat.contains("array.get_u $text"), msg=wat)
  assert_false(wat.contains("array.len"), msg=wat)
  for
    (operand, expected) in [
      ("false", @dx.TypeMismatch("i32/T", "bool/T")),
      ("0.5", @dx.ExpectedI32),
      ("2147483648", @dx.ExpectedI32),
    ] {
    let invalid = source.replace(old="🙂\" i)", new="🙂\" " + operand + ")")
    let error = try {
      ignore(@dx.compile_source_with_loader(invalid, _ => "", command=true))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "command literal text aliases fold through captures and respect shadowing" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(s "A🙂") (t s)
    #|    (size (lambda [] (text/code-unit-length t)))
    #|    (t "different")]
    #|    (if (text/= s t) 0 (size))))
    #|(export "run" answer)
    #|(fn main [] unit/T ())
  let answers = []
  let command = @dx.compile_source_with_loader(
    source,
    _ => "",
    command=true,
    type_at=(3, 45, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["text/T"])
  assert_true(command.contains("i32.const 3"), msg=command)
  for op in ["$text", "array.len", "$env", "call_ref"] {
    assert_false(command.contains(op), msg=command)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("array.len"))
  assert_true(library.contains("$textEqual"))
}

///|
test "command literal text matches check nonmatching arms before pruning" {
  let source =
    #|(fn run [] i32/T
    #|  (let s "run"
    #|    (match s
    #|      ("dead" :when false 3)
    #|      ((:as (:or "run" "exec") alias) (text/code-unit-length alias))
    #|      (_ 0))))
    #|(export "answer" run)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_false(command.contains("$text"), msg=command)
  assert_true(command.contains("i32.const 3"), msg=command)
  assert_true(library.contains("call $textEqual"), msg=library)
  for
    (first, expected) in [
      ("(\"dead\" :when 0 3)", @dx.GuardTypeAt("", 4, 21, "i32/T")),
      ("(\"dead\" true)", @dx.MatchArmTypeAt("", 5, 39, 2, "bool/T", "i32/T")),
      ("(\"exec\" 2)", @dx.UnreachablePatternAt("", 5, 24)),
    ] {
    let invalid = source.replace(old="(\"dead\" :when false 3)", new=first)
    let error = try {
      ignore(@dx.compile_source_with_loader(invalid, _ => "", command=true))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "command i32 comparisons prune branches after checking both arms" {
  let source =
    #|(import/fn unused "absent" "unused" [] i32/T)
    #|(fn answer [] i32/T
    #|  (if (= (text/code-unit-length "A🙂") 3) 42 (unused)))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let command = @dx.compile_source_with_loader(source, _ => "", command=true)
  let library = @dx.compile_source_with_loader(source, _ => "")
  for op in ["absent", "i32.eq", "$textData"] {
    assert_false(command.contains(op), msg=command)
    assert_true(library.contains(op), msg=library)
  }
  for
    body in [
      "(if (= 1 1) 42 false)", "(if (< 2 1) false 42)", "(if (= true 1) 42 0)",
    ] {
    let rejected = try {
      ignore(
        @dx.compile_source_with_loader(
          "(fn main [] unit/T (do " + body + " ()))",
          _ => "",
          command=true,
        ),
      )
      false
    } catch {
      _ => true
    }
    assert_true(rejected, msg=body)
  }
}

///|
test "command i32 aliases preserve queries and prune captured indices" {
  let source =
    #|(fn answer [] i32/T
    #|  (let/* [(n 1) (i n)
    #|    (read (lambda [] (text/code-unit-at "AB" i)))
    #|    (i 0)]
    #|    (if (= i n) 0 (read))))
    #|(export "probe" answer)
    #|(fn main [] unit/T ())
  let answers = []
  let command = @dx.compile_source_with_loader(
    source,
    _ => "",
    command=true,
    type_at=(5, 12, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["i32/T"])
  assert_eq(
    command,
    @dx.compile_source_with_loader(source, _ => "", command=true),
  )
  assert_true(command.contains("i32.const 66"), msg=command)
  for op in ["$text", "local.get", "local.set", "$env", "i32.eq"] {
    assert_false(command.contains(op), msg=command)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("i32.eq"))
  assert_true(library.contains("array.get_u"))
}

///|
test "command i32 aliases share large constants across dynamic reads" {
  let source =
    #|(fn sum [(i i32/T)] i32/T
    #|  (let n 2147483647
    #|    (+ (+ (+ i n) (+ i n)) (+ (+ i n) (+ i n)))))
    #|(export "probe" sum)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_eq(wat.split("i32.const 2147483647").count(), 2, msg=wat)
}

///|
test "command local lambda inlining crosses bindings without changing source queries" {
  let source =
    #|(fn/private answer [(base i32/T)] i32/T
    #|  (let/* [(add (lambda [(x i32/T)] (+ base x)))
    #|      (base 2)]
    #|    (apply add base)))
    #|(export "answer" answer)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  for marker in ["$direct", "$lambda", "$env", "call_ref"] {
    assert_false(wat.contains(marker), msg=wat)
  }
  for (line, column) in [(2, 12), (4, 12)] {
    let types = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      type_at=(line, column, fn(ty) { types.push(ty) }),
    )
    assert_eq(types, ["(-> i32/T i32/T)"])
    assert_eq(queried, wat)
  }
  for
    (line, column, row, col) in [
      (2, 39, 1, 22),
      (2, 44, 2, 26),
      (4, 12, 2, 12),
      (4, 16, 3, 8),
    ] {
    let definitions = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      command=true,
      definition_at=(
        line,
        column,
        fn(owner, l, c) { definitions.push((owner, l, c)) },
      ),
    )
    assert_eq(definitions, [("", row, col)], msg="\{line}:\{column}")
    assert_eq(queried, wat)
  }
  let library = @dx.compile_source_with_loader(source, _ => "")
  assert_true(library.contains("call_ref"))
}

///|
test "command local lambda inlining rejects earlier uses and respects shadowing" {
  fn build(body : String) -> String raise @dx.CompileError {
    @dx.compile_source_with_loader(
      "(fn answer [] i32/T (let/* [(f (lambda [(x i32/T)] (+ x 1))) " +
      body +
      ")) (export \"answer\" answer) (fn main [] unit/T ())",
      _ => "",
      command=true,
    )
  }
  let shared = build("(n (f 40))] (f n)")
  assert_true(shared.contains("call $direct0"), msg=shared)
  assert_true(shared.contains("return_call $direct0"), msg=shared)
  let replaced = build("(f (lambda [(x i32/T)] (- x 1))) (n 43)] (f n)")
  assert_true(replaced.contains("i32.sub"), msg=replaced)
  assert_false(replaced.contains("i32.add"), msg=replaced)
  assert_false(replaced.contains("$direct"), msg=replaced)
}
