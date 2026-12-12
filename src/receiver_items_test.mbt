///|
test "receiver item constraints check imported sources and unused implementations" {
  let library =
    #|(trait Source (type Item))
    #|(impl Source array/T :params [A] (type Item A))
  let header =
    #|(import dep :as d)
    #|(trait Sink (type Item) ((copy (S (d/Source (Item Item)))) [Self S] unit/T))
    #|(struct (Box S) [(mut value S)])
  for
    (constraint, call, expected) in [
      (
        "i32/T",
        "",
        @dx.AssociatedTypeAt(
          "", 5, 43, "implementation requires an additional constraint on associated type 'Item'",
        ),
      ),
      (
        "A",
        "(fn run [] unit/T (method Sink copy (new Box 42) (array/literal _ false)))",
        @dx.AssociatedTypeAt(
          "", 6, 32, "expected 'Item' of 'd/Source' to be i32/T, got bool/T",
        ),
      ),
    ] {
    let body =
      $|(fn (write A (B (d/Source (Item \{constraint})))) [(x (Box A)) (y B)] unit/T ())
      #|(impl Sink Box :params [X] (type Item X) (copy write))
    let error = try {
      ignore(
        @dx.compile_source_with_loader(header + "\n" + body + "\n" + call, _ =>
          library),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "receiver item constraints carry Self through earlier projected bounds" {
  let source =
    #|(import dep :as d)
    #|(trait Sink
    #|  (type Item)
    #|  ((copy (S (d/Source (Item Item))) (T (d/Source (Item (type/of d/Source Item S))))) [Self S T] unit/T))
  let answers = []
  ignore(
    @dx.compile_source_with_loader(
      source,
      _ => "(trait Source (type Item))",
      type_at=(4, 60, fn(ty) { answers.push(ty) }),
    ),
  )
  assert_eq(answers, ["(type/of Sink Item Self)"])
  let bad =
    #|(trait Source (type Item))
    #|(trait Sink
    #|  (type Item)
    #|  ((copy (S (Source (Item Item))) X (T (Source (Item (type/of Source Item X))))) [Self S T X] unit/T))
  let error = try {
    ignore(@dx.compile_source_with_loader(bad, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.MissingImplAt("", 4, 70, "Item", "Source", "X", required_by=[])),
  )
}

///|
test "method projections require a bound even without targets or calls" {
  let source =
    #|(import dep :as d)
    #|(trait Inspect
    #|  ((map S A) [Self (-> (type/of d/Source Item S) A) S] A))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(source, _ => "(trait Source (type Item))"),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.MissingImplAt("", 3, 42, "Item", "d/Source", "S", required_by=[])),
  )
}

///|
test "method projections recheck a callback against a later argument" {
  let library =
    #|(trait Source (type Item) (read [Self] Item))
    #|(fn (head A) [(xs (array/T A))] A (array/get xs 0))
    #|(impl Source array/T :params [A] (type Item A) (read head))
  let prefix =
    #|(import dep :as d)
    #|(trait Inspect
    #|  ((map (S d/Source) A) [Self (-> (type/of d/Source Item S) A) S] A))
    #|(fn (apply-source (X d/Source) B) [(n i32/T) (f (-> (type/of d/Source Item X) B)) (xs X)] B
    #|  (f (method d/Source read xs)))
    #|(impl Inspect i32/T (map apply-source))
    #|(fn flag [(x bool/T)] i32/T (if x 1 2))
    #|(fn run [] i32/T
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        prefix + "\n  (method Inspect map 0 flag (array/literal _ 42)))",
        _ => library,
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt(
        "", 9, 25, "map", 2, "(-> i32/T i32/T)", "(-> bool/T i32/T)",
      ),
    ),
  )
  let source = prefix +
    "\n  (method Inspect map 0 flag (array/literal _ true)))\n(fn main [] unit/T (do (run) ()))"
  for command in [true, false] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    for
      (line, col, expected) in [
        (3, 37, "(type/of d/Source Item S)"),
        (9, 19, "(-> i32/T (-> bool/T i32/T) (array/T bool/T) i32/T)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => library,
        command~,
        type_at=(line, col, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected])
      assert_eq(queried, wat)
    }
  }
}

///|
test "trait member queries distinguish receiver and method parameters without emitting extra types" {
  let source =
    #|(import dep :as d)
    #|(trait Task
    #|  (type Output)
    #|  ((run A) [Self (-> Output A)] A)
    #|  ((build A) [A Output] Self :static))
    #|
    #|(struct (Box X) [(value X)])
    #|(fn (run-box X Y) [(box (Box X)) (f (-> X Y))] Y (f (get box value)))
    #|(fn (build-box X Y) [(n Y) (x X)] (Box X) (new Box x))
    #|(impl Task Box :params [A]
    #|  (type Output A)
    #|  (run run-box)
    #|  (build build-box))
    #|(impl d/Source Box :params [E]
    #|  (type Item E)
    #|  (read value))
    #|(fn (value X) [(box (Box X))] X (get box value))
    #|(fn main [] unit/T ())
  let library = "(trait Source (type Item) (read [Self] Item))"
  for command in [false, true] {
    let wat = @dx.compile_source_with_loader(source, _ => library, command~)
    for
      (line, column, expected) in [
        (3, 9, "(type/of Task Output Self)"),
        (4, 5, "(-> Self (-> (type/of Task Output Self) A) A)"),
        (5, 5, "(-> A (type/of Task Output Self) Self)"),
        (11, 9, "A"),
        (12, 4, "(-> (Box A) (-> A A') A')"),
        (13, 4, "(-> A' A (Box A))"),
        (16, 4, "(-> (Box E) E)"),
      ] {
      let answers = []
      let queried = @dx.compile_source_with_loader(
        source,
        _ => library,
        command~,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      )
      assert_eq(answers, [expected], msg=line.to_string())
      assert_eq(queried, wat)
    }
  }
}
