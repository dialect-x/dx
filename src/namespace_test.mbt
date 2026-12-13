///|
test "inline namespace extracts to identical command and library output" {
  let body =
    #|(import std/option)
    #|(struct/opaque T [(value i32/T)])
    #|(fn/private inc [(n i32/T)] i32/T (+ n 1))
    #|(fn make [(n i32/T)] T (new T n))
    #|(fn answer [(item T)] i32/T
    #|  (option/value-or (variant option/T Some (inc (get item value))) 0))
  let client =
    #|(fn/private inc [(n i32/T)] i32/T (- n 1))
    #|(fn answer [] i32/T (m/answer (m/make (inc 42))))
    #|(export "result" answer)
    #|(fn main [] unit/T ())
  for command in [false, true] {
    let loaded = []
    let inline_wat = @dx.compile_source_with_loader(
      "(namespace app/math :as m\n" + body + ")\n" + client,
      name => {
        loaded.push(name)
        ""
      },
      command~,
    )
    assert_eq(loaded, [])
    let extracted = @dx.compile_source_with_loader(
      "(import app/math :as m)\n" + client,
      name => {
        loaded.push(name)
        body
      },
      command~,
    )
    assert_eq(loaded, ["app/math"])
    assert_eq(inline_wat, extracted)
  }
}

///|
test "inline namespace siblings share an imported type and can refer forward" {
  let source =
    #|(namespace view
    #|  (import model)
    #|  (fn read [(m model/T)] i32/T (get m n)))
    #|(namespace model (struct T [(n i32/T)]))
    #|(fn answer [] i32/T (view/read (new model/T 42)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("view/read"))
}

///|
test "inline namespace source queries and body offsets use the containing file" {
  let source =
    #|(namespace math
    #|  (fn/private inc [(x i32/T)] i32/T (+ x 1))
    #|  (fn answer [] i32/T (inc 41)))
    #|(fn main [] unit/T (do (math/answer) ()))
    #|(export "run" math/answer)
  for
    (line, column, ty) in [
      (2, 15, "(-> i32/T i32/T)"),
      (3, 7, "(-> i32/T)"),
      (4, 25, "(-> i32/T)"),
    ] {
    let answers = []
    let files = []
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        command=true,
        type_at=(line, column, fn(t) { answers.push(t) }),
        command_body=fn(_, file, offset) {
          files.push((file, source[offset:offset + 2].to_owned()))
        },
      ),
    )
    assert_eq(answers, [ty])
    assert_eq(files, [("", "(+"), ("", "(i"), ("", "(d")])
  }
}

///|
test "inline namespaces reject duplicate, reserved and inaccessible declarations" {
  for
    source in [
      "(namespace a) (namespace a)", "(namespace a/math) (namespace b/math)", "(namespace std/option)",
      "(namespace ../outside)", "(namespace math :as)", "(namespace math (fn/private hidden [] i32/T 1)) (math/hidden)",
      "(namespace math (fn read [] i32/T (parent))) (fn parent [] i32/T 42)", "(namespace math 42)",
    ] {
    let forms = @dx.read(source)
    let failed = try {
      ignore(@dx.compile_wat(forms))
      false
    } catch {
      _ => true
    }
    assert_true(failed, msg=source)
  }
}

///|
test "warm queries replay generic functions in inline namespaces" {
  let source =
    #|(namespace example
    #|  (fn (id A) [(value A)] A value))
  let session = @dx.CompileSession::new()
  let answers = []
  for column in [8, 8, 28] {
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        session~,
        emit_wat=false,
        type_at=(2, column, fn(t) { answers.push(t) }),
      ),
    )
  }
  assert_eq(answers, ["(-> A A)", "(-> A A)", "A"])
}

///|
test "definition queries resolve generic calls across inline and imported namespaces" {
  let source =
    #|(import lib/math :as a)
    #|(namespace local :as b
    #|  (fn (id A) [(n A)] A n))
    #|(fn (use A) [(n A)] A
    #|  (a/id (b/id n)))
  let session = @dx.CompileSession::new()
  let answers = []
  for column in [5, 10, 15, 1, 4] {
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "(fn (id A) [(n A)] A n)",
        session~,
        emit_wat=false,
        type_at=(4, 6, fn(ty) { answers.push(ty) }),
        definition_at=(
          5,
          column,
          fn(owner, line, col) { answers.push("\{owner}:\{line}:\{col}") },
        ),
      ),
    )
  }
  assert_eq(answers, [
    "(-> A A)", "lib/math:1:6", "(-> A A)", ":3:8", "(-> A A)", ":4:15", "(-> A A)",
    "(-> A A)", "lib/math:1:6",
  ])
}

///|
test "definition queries resolve standalone type annotations without changing WAT" {
  let source =
    #|(struct T [(n i32/T)])
    #|(enum (Wrap A) (Item A))
    #|(fn (id T) [(x (Wrap T))] (Wrap T) x)
    #|(fn build [(x T)] (Wrap T)
    #|  (let (y T) x (variant Wrap Item y)))
    #|(fn make [] T (new T 42))
  let plain = @dx.compile_source_with_loader(source, _ => "")
  let session = @dx.CompileSession::new()
  for
    (line, column, row, col) in [
      (2, 22, 2, 13),
      (3, 28, 2, 8),
      (3, 33, 3, 9),
      (4, 25, 1, 9),
      (5, 11, 1, 9),
      (5, 25, 2, 8),
      (6, 20, 1, 9),
    ] {
    let locations = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      session~,
      definition_at=(
        line,
        column,
        fn(owner, l, c) { locations.push((owner, l, c)) },
      ),
    )
    assert_eq(locations, [("", row, col)], msg="\{line}:\{column}")
    assert_eq(queried, plain)
  }
}

///|
test "definition queries resolve inline and private type annotations without changing WAT" {
  let source =
    #|(namespace lib :as m
    #|  (enum (T E) (Some E) (None)))
    #|(type/alias/private (Maybe A) (m/T A))
    #|(struct/private Hidden [(v (Maybe i32/T))])
    #|(fn/private read [(r Hidden)] (Maybe i32/T) (get r v))
  let plain = @dx.compile_source_with_loader(source, _ => "")
  let session = @dx.CompileSession::new()
  for
    (line, column, row, col) in [
      (2, 21, 2, 12),
      (3, 32, 2, 10),
      (3, 36, 3, 28),
      (4, 29, 3, 22),
      (5, 22, 4, 17),
      (5, 32, 3, 22),
    ] {
    let locations = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      session~,
      definition_at=(
        line,
        column,
        fn(owner, l, c) { locations.push((owner, l, c)) },
      ),
    )
    assert_eq(locations, [("", row, col)], msg="\{line}:\{column}")
    assert_eq(queried, plain)
  }
}

///|
test "definition queries honor method, receiver and constrained type parameters" {
  let source =
    #|(struct E [])
    #|(trait Reader (type Item))
    #|(impl Reader array/T :params [E] (type Item E))
    #|(trait Map ((map E) [Self E] E))
    #|(fn (keep (E Reader)) [(x E)] E x)
  for (line, column, target) in [(3, 45, 31), (4, 30, 18), (5, 31, 12)] {
    let locations = []
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        emit_wat=false,
        definition_at=(line, column, fn(_, l, c) { locations.push((l, c)) }),
      ),
    )
    assert_eq(locations, [(line, target)], msg="\{line}:\{column}")
  }
}
