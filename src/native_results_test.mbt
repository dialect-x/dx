///|
test "native results allocate only a retained suffix" {
  let prelude =
    #|(import std/pair)
    #|(type/alias Tail (pair/T f64/T i32/T))
    #|(type/alias Reply (pair/T i64/T Tail))
    #|(import-values read "host" "read" [] Reply)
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
      #|(import-values bad "host" "bad" [] (pair/T i32/T (pair/T unit/T i64/T)))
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
