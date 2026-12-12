///|
test "option fallback diagnostics distinguish the input, error and return type" {
  let prefix = "(import std/option :as o)\n(import std/result :as r)\n"
  for
    (body, expected) in [
      (
        "(fn run [(v (o/T i32/T))] (r/T i32/T text/T) (variant r/T Ok (try-option v :error false)))",
        @dx.LabeledArgumentTypeAt(
          "", 3, 83, "try-option", "error", "text/T", "bool/T",
        ),
      ),
      (
        "(fn run [(v (o/T i32/T))] (o/T i32/T) (variant o/T Some (try-option v :error false)))",
        @dx.PropagationReturnAt("", 3, 58, "try-option", "r/T", "(o/T i32/T)"),
      ),
      (
        "(fn run [] (r/T i32/T text/T) (variant r/T Ok (try-option true :error \"bad\")))",
        @dx.ArgumentTypeAt("", 3, 59, "try-option", 1, "o/T", "bool/T"),
      ),
      (
        "(fn run [(v (o/T i32/T))] (r/T i32/T text/T) (variant r/T Ok (try-option v :error)))",
        @dx.ArgumentLabelAt(
          "", 3, 76, "try-option", "expected :error followed by one expression",
        ),
      ),
    ] {
    for command in [false, true] {
      let error = try {
        ignore(
          @dx.compile_source_with_loader(
            prefix + body + "\n(fn main [] unit/T ())",
            _ => "",
            command~,
          ),
        )
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=body)
    }
  }
}

///|
test "option fallback types flow into the inferred private result across imports" {
  let source =
    #|(import dep :as d)
    #|(import std/result :as r)
    #|(import std/option :as o)
    #|(fn/private (required T) [(v (o/T T))] _
    #|  (let x (try-option v :error (d/reason))
    #|    (variant r/T Ok x)))
    #|(fn run [] (r/T i32/T text/T) (required (variant o/T Some 42)))
    #|(fn main [] unit/T ())
  let library = "(fn reason [] text/T \"missing\")"
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => library,
      command~,
      type_at=(4, 40, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, ["(r/T T text/T)"])
    assert_eq(queried, wat)
  }
}

///|
test "known success still checks the fallback and mapper in command builds" {
  let prefix =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn bad [] (r/T i32/T i32/T)
  for
    (expression, label, want, got) in [
      (
        "(try-option (variant o/T Some 42) :error false)", "error", "i32/T", "bool/T",
      ),
      (
        "(try-result (variant (r/T i32/T i32/T) Ok 42) :map-error false)", "map-error",
        "(-> i32/T i32/T)", "bool/T",
      ),
    ] {
    let source = prefix +
      "\n  (variant r/T Ok " +
      expression +
      "))\n(fn main [] unit/T (do (bad) ()))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command=true))
      None
    } catch {
      err => Some(err)
    }
    guard error
      is Some(@dx.LabeledArgumentTypeAt(_, 4, _, _, actual, expected, received)) else {
      fail("expected a labeled argument error")
    }
    assert_eq((actual, expected, received), (label, want, got))
  }
}

///|
test "known failure checks the continuation with its declared success type" {
  let source =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn required [] (r/T i32/T i32/T)
    #|  (let n (try-option (variant (o/T i32/T) None) :error 42)
    #|    (variant r/T Ok (if n 0 1))))
    #|(fn main [] unit/T (do (required) ()))
  for command in [true, false] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", command~))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 5, 25, "if", 1, "bool/T", "i32/T")),
    )
  }
}

///|
test "lazy defaults require the success type at the fallback body" {
  for
    (module_name, ty, param, column) in [
      ("option", "(m/T i32/T)", "", 33),
      ("result", "(m/T i32/T bool/T)", "e", 34),
    ] {
    let source =
      $|(import std/\{module_name} :as m)
      $|(fn wrong [(x \{ty})] i32/T
      $|  (m/value-or-else x (lambda [\{param}] true)))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.LambdaResultTypeAt("", 3, column, "i32/T", "bool/T")),
    )
  }
}

///|
test "lazy defaults on known failures call captured lambdas without allocating closures" {
  for
    body in [
      "(o/value-or-else (variant (o/T i32/T) None) (lambda [] (+ x y)))", "(r/value-or-else (variant (r/T i32/T i32/T) Err (observe x)) (lambda [e] (+ (- x y) e)))",
    ] {
    let source =
      #|(import std/option :as o)
      #|(import std/result :as r)
      #|(import-fn observe "host" "observe" [i32/T] i32/T)
      $|(fn read [(x i32/T) (y i32/T)] i32/T \{body})
      #|(fn main [] unit/T (do (observe (read 41 1)) ()))
    let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
    assert_true(wat.contains("$direct"))
    for op in ["struct.new", "call_ref", "ref.func"] {
      assert_false(wat.contains(op))
    }
  }
}

///|
test "lazy defaults dispatch directly for literal handlers on dynamic inputs" {
  let source =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn read [(x (o/T i32/T)) (y (r/T i32/T bool/T)) (n i32/T)] i32/T
    #|  (+ (o/value-or-else x (lambda [] n))
    #|    (r/value-or-else y (lambda [flag] (if flag n (trap))))))
    #|(fn main [] unit/T
    #|  (if (= (read (variant _ None) (variant _ Err true) 21) 42) () (trap)))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("$direct"))
  for op in ["struct.new $env", "call_ref", "ref.func"] {
    assert_false(wat.contains(op))
  }
}

///|
test "lazy defaults keep the original option and call the alternative directly" {
  let source =
    #|(import std/option :as o)
    #|(fn choose [(x (o/T i32/T)) (n i32/T)] (o/T i32/T)
    #|  (o/or-else x (lambda [] (variant _ Some n))))
    #|(fn main [] unit/T
    #|  (if (= (o/value-or (choose (variant _ None) 42) 0) 42) () (trap)))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("$direct"))
  for op in ["struct.new $env", "call_ref", "ref.func"] {
    assert_false(wat.contains(op))
  }
}

///|
test "lazy defaults reject an alternative with another option payload" {
  let source =
    #|(import std/option :as o)
    #|(fn wrong [(x (o/T i32/T)) (y (o/T bool/T))] (o/T i32/T)
    #|  (o/or-else x (lambda [] y)))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.LambdaResultTypeAt("", 3, 27, "(o/T i32/T)", "(o/T bool/T)")),
  )
}

///|
test "lazy defaults call recovery directly across error types" {
  let source =
    #|(import std/result :as r)
    #|(fn recover [(input (r/T i32/T i32/T)) (limit i32/T)] (r/T i32/T bool/T)
    #|  (r/or-else input (lambda [code] (variant _ Err (> code limit)))))
    #|(fn main [] unit/T
    #|  (match (recover (variant _ Err 5) 3)
    #|    ((Err flag) (if flag () (trap)))
    #|    (_ (trap))))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("$direct"))
  for op in ["struct.new $env", "call_ref", "ref.func"] {
    assert_false(wat.contains(op))
  }
}
