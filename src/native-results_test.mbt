///|
test "native results allocate only a retained suffix" {
  let prelude =
    #|(import std/pair)
    #|(type/alias Tail (pair/T f64/T i32/T))
    #|(type/alias Reply (pair/T i64/T Tail))
    #|(import/values read "host" "read" [] Reply)
  let direct = @dx.compile_wat(
    @dx.read(
      prelude +
      "\n" +
      (
        #|(fn use [] i32/T (let [a [_ b]] (read) (+ (i64/low-bits a) b)))
        #|(fn discard [] i32/T (let [_ _] (read) 42))
      ),
    ),
  )
  assert_true(direct.contains("(result i64 f64 i32)"))
  assert_true(direct.contains("(call 0) drop drop drop"))
  assert_false(direct.contains("struct.new $r"))
  let suffix = @dx.compile_wat(
    @dx.read(prelude + "\n(fn keep [] Tail (let [_ rest] (read) rest))"),
  )
  assert_eq(suffix.split("struct.new $r").count() - 1, 1)
  let whole = @dx.compile_wat(@dx.read(prelude + "\n(fn keep [] Reply (read))"))
  assert_eq(whole.split("struct.new $r").count() - 1, 2)
}

///|
test "native results reject a unit hidden in a nested pair" {
  let forms = @dx.read(
    (
      #|(import std/pair)
      #|(import/values bad "host" "bad" [] (pair/T i32/T (pair/T unit/T i64/T)))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.InvalidImport))
}

///|
test "native results emit fresh right-nested fields directly" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(type/alias Reply (pair/T i32/T (pair/T i64/T f64/T)))
        #|(fn make [(n i32/T)] Reply
        #|  (let a (+ n 1)
        #|    (pair/make a (new pair/T (i64/from-i32 a) (f64/literal 1.5)))))
        #|(export/values "fields" make)
      ),
    ),
  )
  let entries = wat.split(" (func $values").to_array()
  let native = entries[entries.length() - 1]
  assert_true(native.contains("(result i32 i64 f64)"))
  assert_true(native.contains("i64.extend_i32_s"))
  assert_false(native.contains("struct.new"))
  assert_false(native.contains("struct.get"))
  assert_false(native.contains("$pair"))
  assert_true(wat.contains("struct.new $r"))
}

///|
test "native results skip unreachable unpacking after tail calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(module/exports explicit)
        #|(import std/pair)
        #|(type/alias Reply (pair/T i64/T (pair/T i32/T f64/T)))
        #|(import/values read "host" "read" [i32/T] Reply)
        #|(table slots funcref 1 :init (ref/values read))
        #|(fn direct [(v i32/T)] Reply (read v))
        #|(fn indirect [(v i32/T)] Reply (table/call-values slots 0 [i32/T] Reply v))
        #|(fn chain [(v i32/T)] Reply (direct v))
        #|(export/values "indirect" indirect)
        #|(export/values "chain" chain)
      ),
    ),
  )
  assert_true(wat.contains("(return_call $values"))
  assert_true(wat.contains("(return_call 0 "))
  assert_true(wat.contains("(return_call_indirect 0 "))
  assert_false(wat.contains("$valuesDone"))
  assert_false(wat.contains("(local $pair"))
}

///|
test "conditional native results require a complete plan for both arms" {
  let prefix =
    #|(import std/pair)
    #|(type/alias Reply (pair/T i32/T (pair/T i64/T byte-array/T)))
    #|(export/values "fields" choose)
    #|(fn choose [(n i32/T) (data byte-array/T) (saved Reply)] Reply
    #|  (let x (+ n 1)
    #|    (if/likely (> n 0)
    #|      (pair/make x (pair/make (i64/from-i32 n) data))
  let fresh = @dx.compile_wat(
    @dx.read(prefix + "\n(new pair/T n (new pair/T (i64/from-i32 x) data)))))"),
  )
  let entries = fresh.split(" (func $values").to_array()
  let native = entries[entries.length() - 1]
  assert_true(native.contains("branch_hint"))
  assert_true(native.contains("(if (result i32 i64 (ref $bytes))"))
  assert_false(native.contains("struct.new"))
  assert_false(native.contains("struct.get"))
  let existing = @dx.compile_wat(@dx.read(prefix + "\nsaved)))"))
  assert_true(existing.contains("$valuesDone"))
  assert_true(existing.contains("struct.get $r"))
  assert_false(existing.contains("(if (result i32 i64 (ref $bytes))"))
}

///|
test "generic callbacks infer distinct native result slots" {
  let source =
    #|(import std/pair)
    #|(fn (invoke A B) [(f (FnRef i32/T [A B]))] (pair/T A B) (apply f 40))
    #|(fn/private split [(x i32/T)] (pair/T i32/T i64/T) (pair/make x (i64/literal "2")))
    #|(fn run [] (pair/T i32/T i64/T) (invoke (ref/values split)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (param i32) (result i32 i64))"))
  assert_true(wat.contains("call_ref "))
}

///|
test "a pair reference differs from two native results" {
  let source =
    #|(import std/pair)
    #|(fn/private split [] (pair/T i32/T i64/T) (pair/make 40 (i64/literal "2")))
    #|(fn make [] (FnRef [i32/T i64/T]) (ref/func split))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(
      @dx.TypeMismatch("(FnRef [i32/T i64/T])", "(FnRef (pair/T i32/T i64/T))"),
    ),
  )
}

///|
test "generic native results share one entry across imported reference sites" {
  let modules = {
    "app/copy": (
      #|(import std/pair)
      #|(fn (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    ),
  }
  let source =
    #|(import std/pair)
    #|(import app/copy :as c)
    #|(type/alias F (FnRef i32/T [i32/T i32/T]))
    #|(global seed F (ref/values c/duplicate))
    #|(table slots F 2 :init (ref/values c/duplicate))
    #|(elements slots 1 [(ref/values c/duplicate)])
    #|(fn make [] F (ref/values c/duplicate))
    #|(fn run [] i32/T
    #|  (let [a b] (apply (ref/values c/duplicate) 21) (+ a b)))
  let wat = @dx.compile_wat_with_modules(@dx.read(source), modules)
  assert_eq(wat.split(" (func $values").count(), 2)
  assert_true(wat.contains("call_ref "))
}

///|
test "generic native results reject conflicts, erasure and unsatisfied bounds" {
  let source =
    #|(import std/pair)
    #|(trait Positive (positive [Self] bool/T))
    #|(fn (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    #|(fn (check (A Positive)) [(x A)] unit/T ())
  for
    (site, expected) in [
      (
        "(fn make [] (FnRef i32/T [i32/T bool/T]) (ref/values duplicate))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(global seed funcref (ref/values duplicate))",
        @dx.GenericElementTarget("duplicate"),
      ),
      (
        "(fn make [] funcref (ref/values duplicate))",
        @dx.GenericElementTarget("duplicate"),
      ),
      (
        "(global seed (FnRef bool/T []) (ref/values check))",
        @dx.MissingImpl("Positive", "bool/T"),
      ),
      (
        "(fn run [] unit/T (apply (ref/values check) true))",
        @dx.MissingImpl("Positive", "bool/T"),
      ),
    ] {
    let forms = @dx.read(source + "\n" + site)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=site)
  }
}

///|
test "a continuation signature constrains a generic native reference" {
  let source =
    #|(import std/pair)
    #|(fn (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    #|(fn make [] (cont/T i32/T [i32/T bool/T]) (cont/new (ref/values duplicate)))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "partial native results reject conflicting and unconstrained callback types" {
  let prelude =
    #|(import std/pair)
    #|(import std/option)
    #|(fn (empty-three A) [] (pair/T (option/T A) (pair/T (option/T A) (option/T A)))
    #|  (let x (variant (option/T A) None)
    #|    (pair/make x (pair/make x x))))
  for
    (slots, expected) in [
      (
        "B (option/T i32/T) (option/T bool/T)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("B B B", @dx.CannotInfer("A")),
    ] {
    let source =
      $|(fn (consume B) [(f (FnRef [\{slots}]))] i32/T 42)
      $|(fn run [] i32/T (consume (ref/values empty-three)))
    let forms = @dx.read(prelude + "\n" + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=slots)
  }
}

///|
test "a fully known suffix specializes a single pair parameter" {
  let source =
    #|(import std/pair)
    #|(fn/private (fail A) [] (pair/T i32/T A) (trap))
    #|(fn/private (consume B) [(f (FnRef [B i64/T f64/T]))] i32/T 42)
    #|(fn run [] i32/T (consume (ref/values fail)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (result i32 i64 f64))"))
}

///|
test "a partial continuation signature rejects inconsistent native slots" {
  let source =
    #|(import std/pair)
    #|(import std/option)
    #|(fn (three A) [] (pair/T (option/T A) (pair/T i32/T (option/T A)))
    #|  (let x (variant (option/T A) None)
    #|    (pair/make x (pair/make 0 x))))
    #|(fn (consume B) [(k (cont/T [(option/T i32/T) B (option/T bool/T)]))] i32/T 42)
    #|(fn run [] i32/T (consume (cont/new (ref/values three))))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("i32/T", "bool/T")))
}
