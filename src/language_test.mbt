///|
test "read comments, delimiters, sugar and scalar forms" {
  let forms = @dx.read(
    "; header\r\n(λ, [true false null] {:name \"a;\\\"b\"}) 1e2 😊",
  )
  assert_true(
    forms ==
    [
      List([
        Symbol("λ"),
        List([Symbol("list"), Boolean(true), Boolean(false), Null]),
        List([Symbol("map"), Keyword("name"), Text("a;\"b")]),
      ]),
      Number(100),
      Symbol("😊"),
    ],
  )
}

///|
test "reader reports the offending UTF-16 offset" {
  for
    pair in [
      ("(😊]", @dx.UnexpectedClose(3, ']')),
      ("([", @dx.Unclosed(1, ']')),
      (" \"a", @dx.InvalidString(1)),
      (":", @dx.InvalidKeyword(0)),
    ] {
    let (source, expected) = pair
    let error = try {
      ignore(@dx.read(source))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "addition lowers left and right operands in order" {
  let wat = @dx.compile_wat(@dx.read("(+ -2147483648 (+ 0 2147483647))"))
  assert_eq(
    wat, "(module (func (export \"main\") (result i32) (i32.add (i32.const -2147483648) (i32.add (i32.const 0) (i32.const 2147483647)))))",
  )
}

///|
test "empty and comment-only sources compile as empty modules" {
  for source in ["", "; no exports\n"] {
    assert_eq(@dx.compile_wat(@dx.read(source)), "(module)")
  }
}

///|
test "only complete i32 programs compile" {
  for
    pair in [
      ("1 2", @dx.ExpectedOneExpression),
      ("2147483648", @dx.ExpectedI32),
      ("-2147483649", @dx.ExpectedI32),
      ("1.5", @dx.ExpectedI32),
      ("(+ 1)", @dx.ExpectedBinaryAdd),
      ("(+ 1 2 3)", @dx.ExpectedBinaryAdd),
      ("(+ 1 x)", @dx.UnknownExpression),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "subtraction, parameters and forward calls" {
  let source = "(fn dec [(n i32/T)] i32/T (difference n 1)) (fn difference [(a i32/T) (b i32/T)] i32/T (- a b))"
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    "(module (func (export \"dec\") (param i32) (result i32) (return_call 1 (local.get 0) (i32.const 1))) (func (export \"difference\") (param i32) (param i32) (result i32) (i32.sub (local.get 0) (local.get 1))))",
  )
}

///|
test "declaration and expression type errors" {
  for
    pair in [
      ("(- 1)", @dx.WrongArity("-", 2)),
      ("(fn bad [(x i32/T) (x bool/T)] i32/T x)", @dx.DuplicateName("x")),
      ("(fn f [] i32/T 1) (fn f [] bool/T true)", @dx.DuplicateName("f")),
      ("(fn f [(x Missing)] i32/T 0)", @dx.UnknownType("Missing")),
      ("(fn f [(x)] i32/T 0)", @dx.InvalidParameter),
      ("(fn f [] bool/T 1)", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(fn f [] i32/T (if 1 2 3))", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(if false 1 true)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(if true 1)", @dx.WrongArity("if", 3)),
      ("(fn f [(x bool/T)] bool/T (f 1))", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(fn f [(x i32/T)] i32/T (f))", @dx.WrongArity("f", 1)),
      ("(fn f [] i32/T (* 2 true))", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(< 1 false)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(fn f [] i32/T x) (fn g [(x i32/T)] i32/T x)", @dx.UnknownExpression),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "record instructions use declared field order" {
  let source = "(struct Point [(x i32/T) (y i32/T)]) (fn main [] i32/T (get (new Point 4 9) y))"
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(
    wat.contains(
      "(struct.get $r0 1 (struct.new $r0 (i32.const 4) (i32.const 9)))",
    ),
  )
}

///|
test "nominal records and lexical scope" {
  let prefix = "(struct Point [(x i32/T)]) (struct Coord [(x i32/T)]) "
  for
    pair in [
      ("(fn f [] Point (new Coord 4))", @dx.TypeMismatch("Point", "Coord")),
      ("(fn f [] Point (new Point true))", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(fn f [] Point (new Point))", @dx.WrongArity("Point", 1)),
      ("(fn f [] Point (new Missing 1))", @dx.UnknownType("Missing")),
      ("(fn f [] i32/T (get (new Point 1) y))", @dx.UnknownField("Point", "y")),
      ("(fn f [] i32/T (get 0 y))", @dx.ExpectedRecord("i32/T")),
      ("(struct Bad [(f Point) (f i32/T)])", @dx.DuplicateName("f")),
      ("(struct Point [])", @dx.DuplicateName("Point")),
      ("(struct Bad [(f Missing)])", @dx.UnknownType("Missing")),
      ("(fn f [] i32/T (+ (let x 1 x) x))", @dx.UnknownExpression),
      ("(fn f [] i32/T (let x x x))", @dx.UnknownExpression),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "writes require a mutable field and return unit" {
  let prefix = "(struct Counter [(mut n i32/T) (tag bool/T)]) "
  for
    pair in [
      (
        "(fn f [(c Counter)] unit/T (set c tag true))",
        @dx.ImmutableField("Counter", "tag"),
      ),
      (
        "(fn f [(c Counter)] unit/T (set c n false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn f [(c Counter)] i32/T (set c n 2))",
        @dx.TypeMismatch("i32/T", "unit/T"),
      ),
      (
        "(fn f [(c Counter)] unit/T (set c other 1))",
        @dx.UnknownField("Counter", "other"),
      ),
      ("(fn f [] unit/T (while 0 ()))", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(fn f [] unit/T (while false 3))", @dx.TypeMismatch("unit/T", "i32/T")),
      ("(fn f [] unit/T (while true))", @dx.WrongArity("while", 2)),
      ("(fn f [] i32/T (do))", @dx.TypeMismatch("i32/T", "unit/T")),
      (
        "(fn f [] unit/T (do (+ false 1) ()))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [] unit/T (do 1 true))", @dx.TypeMismatch("unit/T", "bool/T")),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "a sequence can return any source type" {
  let forms = @dx.read(
    "(struct Token []) (fn token [] Token (do 7 (new Token))) (fn empty [] unit/T (do))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(
    wat.contains(
      "(block (result (ref $r0)) (drop (i32.const 7)) (struct.new $r0))",
    ),
  )
}

///|
test "enum constructors and match coverage are checked by nominal type" {
  let prefix = "(enum A (Empty) (Item i32/T bool/T)) (enum B (Empty) (Other)) "
  for
    pair in [
      (
        "(fn f [(a A)] i32/T (match a (_ 1) ((Empty) 2)))",
        @dx.UnreachablePattern,
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Empty) 0) (_ true)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [] A (variant B Empty))", @dx.TypeMismatch("A", "B")),
      ("(fn f [] A (variant A Other))", @dx.UnknownCase("A", "Other")),
      (
        "(fn f [] A (variant A Item true false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [] A (variant A Item 0))", @dx.WrongArity("Item", 2)),
      (
        "(fn f [(a A)] i32/T (match a ((Item _ _) 1)))",
        @dx.MissingCase("A", "Empty"),
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Other) 0)))",
        @dx.UnknownCase("A", "Other"),
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Empty) 0) ((Empty) 1)))",
        @dx.UnreachablePattern,
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Empty) 0) ((Item x x) x)))",
        @dx.DuplicateName("x"),
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Item x _) x) ((Empty) x)))",
        @dx.UnknownExpression,
      ),
      (
        "(fn f [(a A)] i32/T (match a ((Empty) 0) ((Item _ b) b)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [] i32/T (match 1 ((Empty) 0)))", @dx.InvalidPattern),
      ("(enum Void)", @dx.InvalidEnum),
      ("(enum Repeat (C) (C))", @dx.DuplicateName("C")),
      ("(struct A [])", @dx.DuplicateName("A")),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "recursive enum payloads use WasmGC subtypes" {
  let forms = @dx.read(
    "(enum Chain (End) (Link Chain)) (fn wrap [(x Chain)] Chain (variant Chain Link x))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(
    wat.contains("(sub final $e0 (struct (field i32) (field (ref $e0))))"),
  )
  assert_true(wat.contains("(struct.new $e0c1 (i32.const 1) (local.get 0))"))
}

///|
test "generic enum types preserve type arguments and check unused declarations" {
  let prefix = "(enum (Option T) (None) (Some T)) "
  for
    pair in [
      (
        "(fn bad [] (Option bool/T) (variant (Option i32/T) Some 1))",
        @dx.TypeMismatch("(Option bool/T)", "(Option i32/T)"),
      ),
      (
        "(fn bad [] (Option i32/T) (variant (Option i32/T) Some true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [(x Option)] i32/T 0)", @dx.WrongArity("Option", 1)),
      (
        "(fn f [(x (Option i32/T bool/T))] i32/T 0)",
        @dx.WrongArity("Option", 1),
      ),
      ("(enum (Bad A A) (Z))", @dx.DuplicateName("A")),
      ("(enum (Bad A) (Z Mispelled))", @dx.UnknownType("Mispelled")),
      ("(enum (Bad A) (Z (Option)))", @dx.WrongArity("Option", 1)),
      ("(enum (Grow A) (Z (Grow (Option A))))", @dx.ExpandingType("Grow")),
      (
        "(enum (A T) (X (B (Option T)))) (enum (B T) (Y (A T)))",
        @dx.ExpandingType("A"),
      ),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "recursive specialization may swap parameters or converge on a fixed type" {
  let src =
    #|(enum (Swap A B) (End) (Next A (Swap B A)))
    #|(enum (Fixed A) (End) (Next A (Fixed i32/T)))
    #|(struct Example [(x (Swap bool/T i32/T)) (y (Fixed bool/T))])
  let wat = @dx.compile_wat(@dx.read(src))
  assert_true(wat.contains("(type $e3 "))
  assert_false(wat.contains("(type $e4 "))
}

///|
test "generic calls share concrete functions and never export templates" {
  let forms = @dx.read(
    "(fn (id T) [(x T)] T x) (fn main [] i32/T (if (id true) (id 1) (id 2)))",
  )
  let wat = @dx.compile_wat(forms)
  assert_eq(
    wat, "(module (func (export \"main\") (result i32) (if (result i32) (call 1 (i32.const 1)) (then (return_call 2 (i32.const 1))) (else (return_call 2 (i32.const 2))))) (func (param i32) (result i32) (local.get 0)) (func (param i32) (result i32) (local.get 0)))",
  )
}

///|
test "generic definitions, inference and specialization growth diagnostics" {
  let prefix =
    #|(enum (Option T) (None) (Some T))
    #|(fn (none T) [] (Option T) (variant (Option T) None))
    #|(fn (fallback T) [(x (Option T)) (y T)] T y)
  for
    pair in [
      (
        "(fn f [] i32/T (fallback ((none bool/T)) 5))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      ("(fn f [] i32/T (let unused (none) 0))", @dx.CannotInfer("T")),
      ("(fn f [] i32/T ((none i32/T bool/T)))", @dx.WrongArity("none", 1)),
      ("(fn (bad A) [(x A)] A 0)", @dx.TypeMismatch("A", "i32/T")),
      ("(fn (bad A) [(x A)] A (+ x 1))", @dx.TypeMismatch("i32/T", "A")),
      ("(fn (bad A) [(x Missing)] A x)", @dx.UnknownType("Missing")),
      ("(fn (bad A A) [] unit/T ())", @dx.DuplicateName("A")),
      (
        "(fn (loop T) [(x T)] unit/T (loop (variant (Option T) Some x)))",
        @dx.ExpandingType("loop"),
      ),
      (
        "(fn (f T) [(x T)] unit/T (g (variant (Option T) Some x))) (fn (g U) [(y U)] unit/T (f y))",
        @dx.ExpandingType("f"),
      ),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "trait implementation signatures, coherence and bound propagation" {
  let prefix =
    #|(trait Eq (eq [Self Self] bool/T))
    #|(fn intEq [(a i32/T) (b i32/T)] bool/T (= a b))
    #|(impl Eq i32/T (eq intEq))
    #|(fn (same (T Eq)) [(x T) (y T)] bool/T (method Eq eq x y))
  for
    pair in [
      ("(impl Eq i32/T (eq intEq))", @dx.DuplicateImpl("Eq", "i32/T")),
      ("(impl Eq bool/T (eq intEq))", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(impl Eq bool/T)", @dx.MissingMethod("Eq", "eq")),
      ("(impl Eq bool/T (other intEq))", @dx.UnknownMethod("Eq", "other")),
      ("(impl Absent bool/T)", @dx.UnknownTrait("Absent")),
      ("(fn bad [] bool/T (same true false))", @dx.MissingImpl("Eq", "bool/T")),
      ("(fn (bad T) [(x T)] bool/T (same x x))", @dx.MissingImpl("Eq", "T")),
      (
        "(fn (bad T) [(x T)] bool/T (method Eq eq x x))",
        @dx.MissingImpl("Eq", "T"),
      ),
      ("(fn (bad (T Missing)) [] unit/T ())", @dx.UnknownTrait("Missing")),
      (
        "(fn (bad (T Eq)) [(x T)] bool/T (method Eq eq x 0))",
        @dx.TypeMismatch("T", "i32/T"),
      ),
      ("(trait Invalid (test [i32/T] bool/T))", @dx.InvalidTrait),
      (
        "(fn wrong [(a bool/T) (b bool/T)] i32/T 0) (impl Eq bool/T (eq wrong))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn short [(a bool/T)] bool/T a) (impl Eq bool/T (eq short))",
        @dx.WrongArity("short", 2),
      ),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(prefix + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "method ordering, multiple bounds and concrete generic enum implementations" {
  let program =
    #|(enum (Option T) (None) (Some T))
    #|(trait Read (read [Self] bool/T) (copy [Self] Self))
    #|(trait Keep (keep [Self] Self))
    #|(impl Read (Option bool/T) (copy copyOption) (read readOption))
    #|(impl Keep (Option bool/T) (keep copyOption))
    #|(fn copyOption [(x (Option bool/T))] (Option bool/T) x)
    #|(fn readOption [(x (Option bool/T))] bool/T (match x ((None) false) ((Some v) v)))
    #|(fn (check (T Read Keep)) [(x T)] bool/T (method Read read (method Read copy (method Keep keep x))))
    #|(fn main [] i32/T (if (check (variant (Option bool/T) Some true)) 1 0))
  let wat = @dx.compile_wat(@dx.read(program))
  assert_true(wat.contains("(return_call 1 (call 0 (call 0 (local.get 0))))"))
}

///|
test "bundled imports load dependencies once and bind direct references" {
  let source = "(import std/option) (import std/list) (import std/list) (option/value-or (list/head ((list/empty i32/T))) 19)"
  assert_true(@dx.compile_wat(@dx.read(source)).contains("(export \"main\")"))
  for
    pair in [
      ("(import std/unknown)", @dx.UnknownModule("std/unknown")),
      ("(import)", @dx.InvalidImport),
      ("(option/value-or 1 2)", @dx.UnknownExpression),
    ] {
    let (text, expected) = pair
    let forms = @dx.read(text)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "option collects successful results and result checks the error type" {
  let source =
    #|(import std/result)
    #|(import std/option)
    #|(option/value-or (option/of-result (variant (result/T i32/T text/T) Ok 7)) 42)
  assert_true(@dx.compile_wat(@dx.read(source)).contains("(export \"main\")"))
  let invalid = "(import std/result) (result/value-or (variant (result/T i32/T text/T) Err false) 0)"
  let forms = @dx.read(invalid)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("text/T", "bool/T")))
}

///|
test "closure bodies, application and signature inference are type checked" {
  for
    pair in [
      (
        "(fn f [] (-> bool/T) (lambda [] bool/T 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      ("(fn f [] i32/T (apply 7))", @dx.ExpectedCallable("i32/T")),
      (
        "(fn f [] i32/T (apply (lambda [(x i32/T)] i32/T x)))",
        @dx.WrongArity("apply", 1),
      ),
      (
        "(fn f [] i32/T (apply (lambda [(x i32/T)] i32/T x) true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn f [] (-> i32/T) (lambda [] i32/T missing))", @dx.UnknownExpression),
      (
        "(fn f [] i32/T (apply (lambda [(x i32/T) (x bool/T)] i32/T 0) 1 true))",
        @dx.DuplicateName("x"),
      ),
      ("(fn (bad T) [] (-> T) (lambda [] T 1))", @dx.TypeMismatch("T", "i32/T")),
      (
        "(fn (grow T) [(x T)] unit/T (grow (lambda [] T x)))",
        @dx.ExpandingType("grow"),
      ),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "capture only referenced values including repeated references" {
  let source = "(fn sum [(a i32/T) (b bool/T)] (-> i32/T) (lambda [] i32/T (+ a a)))"
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(
    wat.contains("(struct.new $env0 (ref.func $lambda0) (local.get 0))"),
  )
}

///|
test "tail positions propagate into match and let, preserving pending operations" {
  let source =
    #|(enum Nat (Zero) (Succ Nat))
    #|(fn again [(n Nat)] i32/T
    #|  (match n ((Zero) 0) ((Succ rest) (let x rest (do (again x) (again x))))))
    #|(fn pending [(n Nat)] i32/T (+ 1 (again n)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(drop (call 0 "))
  assert_true(wat.contains("(return_call 0 "))
  assert_true(wat.contains("(i32.add (i32.const 1) (call 0 "))
}

///|
test "closure application lowers according to the caller's continuation" {
  let source =
    #|(fn forward [(f (-> i32/T i32/T))] i32/T (apply f 3))
    #|(fn plusOne [(f (-> i32/T i32/T))] i32/T (+ (apply f 3) 1))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(return_call_ref $sig0 "))
  assert_true(wat.contains("(call_ref $sig0 "))
}

///|
test "array/repeat uses the contextual element without guessing unbound variants" {
  let header = "(import std/option :as o)\n(fn f [] (array/T (o/T i32/T)) (array/repeat "
  let implicit = @dx.compile_source_with_loader(
    header + "(variant _ None) 8))",
    _ => "",
  )
  let explicit = @dx.compile_source_with_loader(
    header + "(variant (o/T i32/T) None) 8))",
    _ => "",
  )
  assert_eq(implicit, explicit)
  let source = "(enum Flag (Set))\n(fn f [] unit/T (let v (array/repeat (variant _ Set) 2) ()))"
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.EnumContextAt("", 2, 47, None)))
}

///|
test "arrays are invariant and indices are signed i32 values" {
  for
    pair in [
      (
        "(fn f [(x (array/T i32/T))] (array/T bool/T) x)",
        @dx.TypeMismatch("(array/T bool/T)", "(array/T i32/T)"),
      ),
      (
        "(fn f [(x (array/T bool/T))] unit/T (array/set x 0 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(array/get (array/repeat 0 2) false)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(array/length 4)", @dx.ExpectedArray("i32/T")),
      ("(array/length)", @dx.WrongArity("array/length", 1)),
      (
        "(fn f [] (array/T i32/T) (array/literal i32/T 1 true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn f [(a (array/T i32/T)) (b (array/T bool/T))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn f [(x (array/T i32/T bool/T))] unit/T ())",
        @dx.WrongArity("array/T", 1),
      ),
      (
        "(fn (bad T) [(x T)] unit/T (bad (array/repeat x 1)))",
        @dx.ExpandingType("bad"),
      ),
      ("(enum (Grow T) (Next (Grow (array/T T))))", @dx.ExpandingType("Grow")),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "array layout specialization with recursion, empty literals and type inference" {
  let forms = @dx.read(
    (
      #|(struct Tree [(children (array/T Tree))])
      #|(fn (count T) [(xs (array/T T))] i32/T (array/length xs))
      #|(fn leaf [] Tree (new Tree (array/literal Tree)))
      #|(fn childCount [(t Tree)] i32/T (count (get t children)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(type $a0 (array (mut (ref $r0))))"))
  assert_true(wat.contains("(array.new_fixed $a0 0)"))
}

///|
test "text and mutable arrays are distinct source types" {
  for
    pair in [
      (
        "(fn bad [(s text/T)] unit/T (array/set s 0 5))",
        @dx.ExpectedArray("text/T"),
      ),
      ("(text/code-unit-at \"abc\" false)", @dx.TypeMismatch("i32/T", "bool/T")),
      (
        "(text/code-unit-length (array/literal i32/T))",
        @dx.TypeMismatch("text/T", "(array/T i32/T)"),
      ),
      ("(text/code-unit-at \"a\")", @dx.WrongArity("text/code-unit-at", 2)),
      ("(text/slice 1 0 0)", @dx.TypeMismatch("text/T", "i32/T")),
      (
        "(text/from-code-units (array/literal bool/T) 0 0)",
        @dx.TypeMismatch("(array/T i32/T)", "(array/T bool/T)"),
      ),
      ("(text/slice)", @dx.WrongArity("text/slice", 3)),
      ("(enum text/T (A))", @dx.DuplicateName("text/T")),
    ] {
    let (source, expected) = pair
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "text annotations require a heap type while literals share data" {
  let identity = @dx.compile_wat(
    @dx.read("(fn identity [(t text/T)] text/T t)"),
  )
  assert_true(identity.contains("(type $text (array (mut i16)))"))
  assert_false(identity.contains("(start "))
  let mixed = @dx.compile_wat(
    @dx.read(
      "(struct Label [(s text/T)]) (fn name [(x Label)] text/T (get x s))",
    ),
  )
  assert_true(mixed.contains("(type $text (array (mut i16))) (type $r0"))
  let repeated = @dx.compile_wat(
    @dx.read("(fn first [] text/T \"🙂\") (fn second [] text/T \"🙂\")"),
  )
  assert_true(repeated.contains("(data $textData0 \"\\3d\\d8\\42\\de\")"))
  assert_false(repeated.contains("$textData1"))
  assert_false(@dx.compile_wat(@dx.read("42")).contains("$text"))
}

///|
test "reader reports the first read error after scanner extraction" {
  for
    pair in [
      ("] \"unterminated", @dx.UnexpectedClose(0, ']')),
      ("(🙂 \"\\q\")", @dx.InvalidString(6)),
      ("\"🙂\\u1G34\"", @dx.InvalidString(6)),
      ("\"a\nb\"", @dx.InvalidString(2)),
      ("(🙂 \"a\\", @dx.InvalidString(4)),
      ("(🙂 [", @dx.Unclosed(4, ']')),
      (": \"unterminated", @dx.InvalidKeyword(0)),
    ] {
    let (source, expected) = pair
    let error = try {
      ignore(@dx.read(source))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "short circuit operators check skipped operands" {
  for source in ["(and false 7)", "(or true 7)"] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch("bool/T", "i32/T")))
  }
}

///|
test "explicit binary64 construction preserves types" {
  let wat = @dx.compile_wat(@dx.read("(fn half [] f64/T (f64/literal 0.5))"))
  assert_true(wat.contains("(result f64) (f64.const 0x10000000000000p-53)"))
  let words = @dx.compile_wat(@dx.read("(f64/high-bits (f64/from-bits 1 2))"))
  assert_true(words.contains("i32.wrap_i64 (i64.shr_u (i64.reinterpret_f64"))
  for
    (source, expected) in [
      (
        "(fn bad [] i32/T (f64/literal 0.5))",
        @dx.TypeMismatch("i32/T", "f64/T"),
      ),
      ("(fn bad [] f64/T 1)", @dx.TypeMismatch("f64/T", "i32/T")),
      ("(fn bad [] f64/T (f64/literal true))", @dx.ExpectedNumberLiteral),
      (
        "(fn bad [] f64/T (f64/from-bits 0 false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(f64/low-bits true)", @dx.TypeMismatch("f64/T", "bool/T")),
      ("(enum f64/T (A))", @dx.DuplicateName("f64/T")),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "signed division, remainder and widening check operands" {
  for
    (source, op) in [
      ("(i32/and -1 33)", "i32.and"),
      ("(i32/or -1 33)", "i32.or"),
      ("(i32/xor -1 33)", "i32.xor"),
      ("(i32/shift-left -1 33)", "i32.shl"),
      ("(i32/shift-right -1 33)", "i32.shr_s"),
      ("(i32/shift-right-unsigned -1 33)", "i32.shr_u"),
      ("(i32/rotate-left -1 33)", "i32.rotl"),
      ("(i32/rotate-right -1 33)", "i32.rotr"),
      ("(i32/div -7 3)", "i32.div_s"),
      ("(i32/rem -7 3)", "i32.rem_s"),
      ("(fn f [] f64/T (f64/from-i32 -7))", "f64.convert_i32_s"),
    ] {
    assert_true(@dx.compile_wat(@dx.read(source)).contains(op))
  }
  for source in ["(i32/div 7 true)", "(i32/rem false 3)", "(f64/from-i32 true)"] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch("i32/T", "bool/T")))
  }
}

///|
test "exact i32 literal checking can round-trip through f64" {
  let source =
    #|(fn exact [(n f64/T)] bool/T
    #|  (f64/equal n (f64/from-i32 (i32/truncate-saturating-f64 n))))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("f64.eq"))
  assert_true(wat.contains("i32.trunc_sat_f64_s"))
  for
    source in [
      "(i32/truncate-saturating-f64 1)", "(f64/equal (f64/literal 1) 0)",
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch("f64/T", "i32/T")))
  }
}

///|
test "library equality requires evidence for the caller's element type" {
  let prefix = "(import std/equal) (struct Box [(value i32/T)]) "
  let user =
    #|(fn same [(left Box) (right Box)] bool/T (equal/same left right))
  let forms = @dx.read(prefix + user)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.MissingImpl("equal/Eq", "Box")))
  let implementation =
    #|(impl equal/Eq Box (equal box-equal))
    #|(fn box-equal [(a Box) (b Box)] bool/T (equal/same (get a value) (get b value)))
  let wat = @dx.compile_wat(@dx.read(prefix + user + implementation))
  assert_true(wat.contains("(export \"same\")"))
}

///|
test "exact signed i64 literals and word conversions" {
  let forms = @dx.read(
    (
      #|(fn exact [] i64/T (i64/literal "+009007199254740993"))
      #|(fn words [(n i64/T)] i64/T (i64/from-bits (i64/high-bits n) (i64/low-bits n)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(i64.const 9007199254740993)"))
  assert_true(wat.contains("(i64.extend_i32_u"))
  assert_true(wat.contains("(i32.wrap_i64"))
  let bad = @dx.read("(fn f [] i64/T (i64/literal \"9223372036854775808\"))")
  let error = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.InvalidI64Literal))
}

///|
test "binary64 reinterpretation checks the source width" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn bits [(x i64/T)] i64/T (i64/reinterpret-f64 (f64/reinterpret-i64 x)))",
    ),
  )
  assert_true(wat.contains("i64.reinterpret_f64"))
  assert_true(wat.contains("f64.reinterpret_i64"))
  for
    (expr, expected, actual) in [
      ("(i64/reinterpret-f64 (f32/from-bits 0))", "f64/T", "f32/T"),
      ("(f64/reinterpret-i64 0)", "i64/T", "i32/T"),
    ] {
    let forms = @dx.read(expr)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.TypeMismatch(expected, actual)))
  }
}

///|
test "binary32 conversions retain source and target widths" {
  let forms = @dx.read(
    (
      #|(fn bits [(n i32/T)] i32/T (i32/reinterpret-f32 (f32/from-bits n)))
      #|(fn round [(n f64/T)] f64/T (f64/from-f32 (f32/from-f64 n)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  for
    op in [
      "i32.reinterpret_f32", "f32.reinterpret_i32", "f32.demote_f64", "f64.promote_f32",
    ] {
    assert_true(wat.contains(op))
  }
  let invalid = @dx.read(
    "(fn bad [(n f32/T)] f64/T (f32/add n (f64/literal 1)))",
  )
  let error = try {
    ignore(@dx.compile_wat(invalid))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("f32/T", "f64/T")))
}

///|
test "exact f32 decimal is rounded directly at a binary32 midpoint" {
  let forms = @dx.read(
    (
      #|(fn tie [] f32/T (f32/literal "1.000000059604644775390625"))
      #|(fn above [] f32/T (f32/literal "1.000000059604644775390625000001"))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("f32.const 0x10000000000000p-52"))
  assert_true(wat.contains("f32.const 0x10000020000000p-52"))
}

///|
test "supplied source modules resolve once per compilation" {
  let source = @dx.read("(import app/value) (import app/value) (value/get)")
  let modules : Map[String, String] = { "app/value": "(fn get [] i32/T 41)" }
  let first = @dx.compile_wat_with_modules(source, modules)
  assert_true(first.contains("(i32.const 41)"))
  modules["app/value"] = "(fn get [] i32/T 42)"
  let second = @dx.compile_wat_with_modules(source, modules)
  assert_true(second.contains("(i32.const 42)"))
}

///|
test "module private helper is checked and omitted from Wasm exports" {
  let modules = {
    "math": "(fn/private twice [(n i32/T)] i32/T (+ n n)) (fn value [] i32/T (twice 21))",
  }
  let forms = @dx.read("(import math) (math/value)")
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("(export \"math/value\")"))
  assert_false(wat.contains("(export \"twice\")"))
  let bad = @dx.read("(import math) (twice 21)")
  let error = try {
    ignore(@dx.compile_wat_with_modules(bad, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.UnknownExpression))
}

///|
test "private nominal records are local to the defining module" {
  let modules = {
    "a": "(struct/private S [(v i32/T)]) (fn a [] i32/T (get (new S 42) v))",
    "b": "(struct/private S []) (fn b [] unit/T (do (new S) ()))",
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read("(import a) (import b) (a/a)"),
    modules,
  )
  assert_true(wat.contains("struct.new"))
  let forms = @dx.read(
    "(struct/private S []) (fn f [(a (-> S i32/T))] unit/T ())",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.PrivateTypeInInterface("S")))
}

///|
test "direct callers cannot construct a private record by its internal name" {
  let modules = { "a": "(struct/private S [])" }
  let forms = @dx.read("(import a) (new S)")
  forms[1] = @dx.List([@dx.Symbol("new"), @dx.Symbol("{a}S")])
  let error = try {
    ignore(@dx.compile_wat_with_modules(forms, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.InvalidName("{a}S")))
}

///|
test "generic private enums retain recursion and reject leaks" {
  let library = "(enum/private (Tree T) (Empty) (Link T (Tree T)))"
  let forms = @dx.read(
    library +
    " (fn answer [] i32/T (match (variant (Tree i32/T) Empty) ((Empty) 42) ((Link n _) n)))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("struct.new"))
  let leak = @dx.read(
    library + " (struct Public [(f (-> (Tree bool/T) i32/T))])",
  )
  let error = try {
    ignore(@dx.compile_wat(leak))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.PrivateTypeInInterface("Tree")))
}

///|
test "opaque fields may contain a private type and remain inaccessible to clients" {
  let modules = {
    "counter": "(struct/private Cell [(v i32/T)]) (struct/opaque Counter [(cell Cell)]) (fn make [] Counter (new Counter (new Cell 42))) (fn value [(c Counter)] i32/T (get (get c cell) v))",
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read("(import counter) (counter/value (counter/make))"),
    modules,
  )
  assert_true(wat.contains("struct.get"))
  let forms = @dx.read("(import counter) (get (counter/make) cell)")
  let error = try {
    ignore(@dx.compile_wat_with_modules(forms, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.OpaqueRecord("counter/Counter")))
}

///|
test "packed byte literals check each expression and lower directly" {
  let forms = @dx.read(
    "(fn empty [] byte-array/T (byte-array/literal)) (fn make [(x i32/T)] byte-array/T (byte-array/literal 256 x -1))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("array.new_fixed $bytes 0"))
  assert_true(wat.contains("array.new_fixed $bytes 3"))
  let bad = @dx.read("(byte-array/literal 1 true 3)")
  let error = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "packed bytes lower to a mutable i8 heap with unsigned reads" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn make [] byte-array/T (byte-array/repeat 255 1)) (fn main [] i32/T (byte-array/get (make) 0))",
    ),
  )
  assert_true(wat.contains("(type $bytes (array (mut i8)))"))
  assert_true(wat.contains("(array.get_u $bytes"))
  let forms = @dx.read("(byte-array/get (array/repeat 255 1) 0)")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("byte-array/T", "(array/T i32/T)")))
}

///|
test "bundled utf8 codec resolves its generic result types" {
  let source = "(import std/utf8) (match (utf8/encode \"é\") ((Err at) at) ((Ok bytes) (match (utf8/decode bytes) ((Ok s) (text/code-unit-length s)) ((Err at) at))))"
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"utf8/decode\")"))
  assert_true(wat.contains("(array.get_u $bytes"))
}

///|
test "explicit host export uses UTF-8 bytes and resolves a private target" {
  let source = @dx.read(
    "(export \"名\" hidden) (fn/private hidden [] i32/T 42)",
  )
  let wat = @dx.compile_wat(source)
  assert_true(wat.contains("(export \"\\e5\\90\\8d\" (func 0))"))
  let bad = @dx.read("(export \"f\" f) (fn f [] i32/T 42)")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.DuplicateExport("f")))
}

///|
test "direct export forms cannot target another file's private symbol" {
  let forms = @dx.read("(import math) (export \"outside\" hidden)")
  forms[1] = @dx.List([
    @dx.Symbol("export"),
    @dx.Text("outside"),
    @dx.Symbol("[math]hidden"),
  ])
  let err = try {
    ignore(
      @dx.compile_wat_with_modules(forms, {
        "math": "(fn/private hidden [] i32/T 42)",
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.InvalidExport))
}

///|
test "module start composes literal initialization with a zero-result Wasm wrapper" {
  let forms = @dx.read(
    "(start boot) (fn/private boot [] unit/T (do (text/code-unit-length \"ok\") ()))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(
    wat.contains("(data.drop $textData0) (drop (call 0))) (start $initialize)"),
  )
  let invalid = @dx.read("(start boot) (fn boot [] bool/T true)")
  let err = try {
    ignore(@dx.compile_wat(invalid))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.InvalidStartSignature("boot")))
}

///|
test "host imports precede definitions in the function index space" {
  let forms = @dx.read(
    "(fn run [(x i32/T)] i32/T (twice x)) (import/fn twice \"env\" \"倍\" [i32/T] i32/T) (export \"call\" run)",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(
    wat.contains(
      "(import \"env\" \"\\e5\\80\\8d\" (func (param i32) (result i32)))",
    ),
  )
  assert_true(wat.contains("(export \"call\" (func 1))"))
  let invalid = @dx.read(
    "(import/fn twice \"env\" \"twice\" [i32/T] i32/T) (fn run [] i32/T (twice true))",
  )
  let err = try {
    ignore(@dx.compile_wat(invalid))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "boolean host imports use one adapter after all raw imports" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(type/alias Flag bool/T)
        #|(import/fn pred "host" "pred" [Flag] Flag)
        #|(import/fn next "host" "next" [] i32/T)
        #|(fn run [] bool/T (pred true))
        #|(export "again" pred)
      ),
    ),
  )
  assert_true(wat.contains("local.get 0 call 0 i32.eqz i32.eqz)"))
  assert_true(wat.contains("(return_call 2 (i32.const 1))"))
  assert_true(wat.contains("(export \"again\" (func $host2))"))
  assert_true(wat.contains("local.get 0 i32.eqz i32.eqz return_call 2)"))
  assert_false(wat.contains("(export \"pred\")"))
}

///|
test "boolean host entries keep internal tail calls direct" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn/private step [(flag bool/T)] bool/T flag)
        #|(fn relay [(flag bool/T)] bool/T (step flag))
        #|(export "again" relay)
      ),
    ),
  )
  assert_true(wat.contains("(return_call 0 (local.get 0))"))
  assert_false(wat.contains("$host0"))
  assert_true(wat.contains("(export \"again\" (func $host1))"))
  assert_true(wat.contains("(export \"relay\" (func $host1))"))
  assert_true(wat.contains("local.get 0 i32.eqz i32.eqz return_call 1)"))
}

///|
test "boolean host imports preserve static types and other ABI restrictions" {
  let prefix = "(import/fn testFlag \"m\" \"f\" [bool/T] bool/T) "
  for
    (source, expected) in [
      (
        prefix + "(fn bad [] bool/T (testFlag 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        prefix + "(fn bad [] i32/T (testFlag false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(import/fn bad \"m\" \"f\" [unit/T] bool/T)", @dx.InvalidImport),
      (
        "(import std/pair) (import/values bad \"m\" \"f\" [bool/T] (pair/T unit/T i32/T))",
        @dx.InvalidImport,
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "boolean native entries distinguish parameter and result boundaries" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(import/fn send "p" "send" [bool/T i32/T i32/T] unit/T)
        #|(import/values split "p" "split" [bool/T] (pair/T i32/T i32/T))
        #|(table slots funcref 1 :init (ref/values send))
        #|(fn notify [] unit/T (table/call slots 0 [bool/T i32/T i32/T] unit/T true 2 3))
        #|(export/values "notifyRaw" notify)
      ),
    ),
  )
  assert_true(
    wat.contains(
      "(type $valuesSig0 (func (param i32) (param i32) (param i32)))",
    ),
  )
  assert_true(
    wat.contains(
      "(type $valuesSig1 (func (param i32) (result i32) (result i32)))",
    ),
  )
  assert_true(wat.contains("return_call_indirect 0 (type $valuesSig0)"))
  assert_false(wat.contains("$valuesSig2"))
}

///|
test "boolean pair imports share the marked signature with tail calls and tables" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(type/alias Flag bool/T)
        #|(type/alias P (pair/T i32/T i64/T))
        #|(import/values split "p" "split" [Flag i32/T] P)
        #|(export "raw" split)
        #|(fn forward [(f Flag) (n i32/T)] P (split f n))
        #|(export/values "tail" forward)
        #|(table callbacks funcref 1 :init (ref/values split))
        #|(fn call [] P (table/call-values callbacks 0 [bool/T i32/T] P true 7))
      ),
    ),
  )
  assert_true(
    wat.contains(
      "(type $valuesSig0 (func (param i32) (param i32) (result i32) (result i64)))",
    ),
  )
  assert_true(wat.contains("(type (func (param i64 i32 i32 i32)))"))
  assert_true(wat.contains("(return_call 0 "))
  assert_true(wat.contains("call_indirect 0 (type $valuesSig0)"))
  assert_false(wat.contains("$valuesSig1"))
}

///|
test "boolean pair results share normalization across native calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(type/alias P (pair/T bool/T i64/T))
        #|(import/values read "m" "read" [] P)
        #|(fn direct [] P (read))
        #|(export/values "forward" direct)
        #|(table slots funcref 1 :init (ref/values read))
        #|(fn via [] P (table/call-values slots 0 [] P))
        #|(export/values "indirect" via)
      ),
    ),
  )
  assert_true(wat.contains("call 0 return_call $normalizePair0"))
  assert_true(wat.contains("local.get 0 i32.eqz i32.eqz local.get 1)"))
  assert_true(wat.contains("(return_call $host0)"))
  assert_true(wat.contains("(return_call_indirect 0 (type $valuesSig0)"))
  assert_true(wat.contains("(call $normalizePair0 (call_indirect"))
  assert_false(wat.contains("$normalizePair1"))
  assert_false(wat.contains("$valuesSig1"))
}

///|
test "boolean pair imports reject integer arguments" {
  let forms = @dx.read(
    (
      #|(import std/pair)
      #|(import/values split "p" "split" [bool/T] (pair/T i32/T i32/T))
      #|(fn bad [] (pair/T i32/T i32/T) (split 1))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "numeric Wasm import types retain parameter order and result width" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import/fn sample \"m\" \"s\" [i32/T i64/T f32/T f64/T] f32/T) (fn run [(n i64/T)] f32/T (sample 1 n (f32/literal \"2\") (f64/literal 3)))",
    ),
  )
  assert_true(
    wat.contains(
      "(import \"m\" \"s\" (func (param i32) (param i64) (param f32) (param f64) (result f32)))",
    ),
  )
}

///|
test "unit host import keeps the void Wasm ABI in start and direct calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(start ready) (import/fn ready \"env\" \"ready\" [] unit/T) (fn run [] unit/T (ready))",
    ),
  )
  assert_true(wat.contains("(import \"env\" \"ready\" (func))"))
  assert_true(wat.contains("(block (result i32) (call 0) (i32.const 0))"))
  assert_true(wat.contains("(func $initialize (call 0))"))
}

///|
test "generic records distinguish heap layouts and infer a field reader" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(struct (Box T) [(value T)])
        #|(fn (readBox T) [(b (Box T))] T (get b value))
        #|(fn flag [] bool/T (readBox (new (Box bool/T) true)))
        #|(fn wide [(n i64/T)] i64/T (readBox (new (Box i64/T) n)))
      ),
    ),
  )
  assert_true(wat.contains("(type $r0 (struct (field i32)))"))
  assert_true(wat.contains("(type $r1 (struct (field i64)))"))
}

///|
test "opaque generic owners can construct and read private generic storage" {
  let lib = "(struct/private (Cell T) [(v T)]) (struct/opaque (Container T) [(cell (Cell T))]) (fn (make T) [(x T)] (Container T) (new (Container T) (new (Cell T) x)))"
  let wat = @dx.compile_wat_with_modules(
    @dx.read("(import lib) (fn box [] (lib/Container i32/T) (lib/make 42))"),
    { "lib": lib },
  )
  assert_true(wat.contains("struct.new"))
  let forms = @dx.read("(import lib) (get (lib/make 1) cell)")
  let err = try {
    ignore(@dx.compile_wat_with_modules(forms, { "lib": lib }))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.OpaqueRecord("lib/Container")))
}

///|
test "an immutable global can be read before its definition" {
  let wat = @dx.compile_wat(
    @dx.read("(fn read [] i32/T (global/get limit)) (global limit i32/T -42)"),
  )
  assert_true(wat.contains("(global i32 (i32.const -42))"))
  assert_true(wat.contains("(global.get 0)"))
  let bad = @dx.read("(global limit i32/T 2147483648)")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.ExpectedI32))
}

///|
test "mutable globals produce a unit-valued store and diagnose immutable writes" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn setX [(x i32/T)] unit/T (global/set counter x)) (global (mut counter) i32/T 7)",
    ),
  )
  assert_true(wat.contains("(global (mut i32) (i32.const 7))"))
  assert_true(
    wat.contains(
      "(block (result i32) (global.set 0 (local.get 0)) (i32.const 0))",
    ),
  )
  let bad = @dx.read(
    "(global counter i32/T 7) (fn bad [] unit/T (global/set counter 9))",
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.ImmutableGlobal("counter")))
}

///|
test "a global and a function with the same source name are distinct export targets" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(export \"cell\" (global total)) (export \"read\" total) (fn total [] i32/T (global/get total)) (global (mut total) i32/T 1)",
    ),
  )
  assert_true(wat.contains("(export \"cell\" (global 0))"))
  assert_true(wat.contains("(export \"read\" (func 0))"))
}

///|
test "imported globals precede definitions in the global index space" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(global local i32/T 3) (export "local" (global local))
        #|(import/global (mut counter) "state" "cell" i32/T)
        #|(fn read [] i32/T (global/get counter))
      ),
    ),
  )
  assert_true(wat.contains("(import \"state\" \"cell\" (global (mut i32)))"))
  assert_true(wat.contains("(export \"local\" (global 1))"))
  assert_true(wat.contains("(global.get 0)"))
}

///|
test "i64 globals retain the exact constant and reject a narrow store" {
  let source =
    #|(global (mut count) i64/T (i64/literal "+009007199254740993"))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(global (mut i64) (i64.const 9007199254740993))"))
  let bad = @dx.read(source + " (fn bad [] unit/T (global/set count 7))")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i64/T", "i32/T")))
}

///|
test "floating globals preserve signed zero and check initializer width" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(global small f32/T (f32/literal "-0")) (global wide f64/T (f64/literal -0))
      ),
    ),
  )
  assert_true(wat.contains("(global f32 (f32.const -0))"))
  assert_true(wat.contains("(global f64 (f64.const -0))"))
  let bad = @dx.read("(global bad f32/T (f64/literal 0))")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.InvalidF32Literal))
}

///|
test "stores from imported float globals require the destination width" {
  for (width, other) in [("f32/T", "f64/T"), ("f64/T", "f32/T")] {
    let source = "(import/global input \"host\" \"input\" " + width + ") "
    let copy = "(fn copy [] unit/T (global/set output (global/get input)))"
    fn program(destination : String) -> String {
      source +
      "(import/global (mut output) \"host\" \"output\" " +
      destination +
      ") " +
      copy
    }
    let wat = @dx.compile_wat(@dx.read(program(width)))
    assert_true(wat.contains("(global.set 1 (global.get 0))"))
    let mismatched = @dx.read(program(other))
    let err = try {
      ignore(@dx.compile_wat(mismatched))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.TypeMismatch(other, width)))
  }
}

///|
test "vector globals lower byte literals in source order" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(global (mut lanes) v128/T (v128/literal [255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254]))
      ),
    ),
  )
  assert_true(
    wat.contains(
      "(global (mut v128) (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254))",
    ),
  )
}

///|
test "floating global word literals preserve NaN payloads and require constant words" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(global small f32/T (f32/from-bits 2139095041))
        #|(global wide f64/T (f64/from-bits -1048576 1))
      ),
    ),
  )
  assert_true(wat.contains("f32.const nan:0x1"))
  assert_true(wat.contains("f64.const -nan:0x1"))
  let err = try {
    ignore(
      @dx.compile_wat(@dx.read("(global wide f64/T (f64/from-bits 0 (+ 1 2)))")),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.ExpectedI32))
}

///|
test "wildcard alone evaluates the subject and emits the fallback directly" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(enum E (A) (B)) (fn pick [(e E)] i32/T (match e (_ 42)))
      ),
    ),
  )
  assert_true(wat.contains("(local.set 1 (local.get 0)) (i32.const 42)"))
}

///|
test "nested coverage distinguishes missing and covered inner constructors" {
  let prefix = "(enum Bit (A) (B)) (enum P (Pair Bit Bit)) (fn f [(v P)] i32/T (match v "
  for
    pair in [
      ("((Pair (A) _) 1) ((Pair (B) (A)) 2)", @dx.MissingCase("Bit", "B")),
      (
        "((Pair _ (A)) 1) ((Pair _ (B)) 2) ((Pair (A) _) 3)",
        @dx.UnreachablePattern,
      ),
    ] {
    let forms = @dx.read(prefix + pair.0 + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(pair.1))
  }
}

///|
test "or-patterns in enum payloads preserve coverage and shared binding types" {
  let prefix = "(enum N (A i32/T) (B i32/T) (C bool/T)) (enum E (Wrap N)) (fn run [(e E)] i32/T (match e "
  ignore(
    @dx.compile_wat(
      @dx.read(prefix + "((Wrap (:or (A x) (B x))) x) ((Wrap (C _)) 0)))"),
    ),
  )
  for
    (arms, expected) in [
      ("((Wrap (:or (A _) (B _))) 1)", @dx.MissingCase("N", "C")),
      (
        "((Wrap (:or (A _) (B _))) 1) ((Wrap (B _)) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((Wrap (:or (A _) (A 5))) 1) (_ 0)", @dx.UnreachablePattern),
      (
        "((Wrap (A _)) 0) ((Wrap (:or (A 5) (B _))) :when false 1) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((Wrap (:or (A x) (B _))) 1) (_ 0)", @dx.MissingPatternBinding("x")),
      (
        "((Wrap (:or (A x) (C x))) 1) (_ 0)",
        @dx.PatternBindingType("x", "i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=arms)
  }
}

///|
test "as-patterns capture a payload and retain the inner pattern's coverage" {
  let prefix = "(enum N (Some i32/T) (Absent)) (enum E (Wrap N)) (fn f [(v E)] i32/T (match v "
  ignore(
    @dx.compile_wat(
      @dx.read(
        prefix +
        "((Wrap (:as (Some x) item)) (match item ((Some _) x) ((Absent) 0))) ((Wrap (Absent)) 2)))",
      ),
    ),
  )
  for
    (arms, expected) in [
      ("((Wrap (:as (Some x) x)) x) (_ 0)", @dx.DuplicateName("x")),
      ("((Wrap (:as (Some x) item)) x)", @dx.MissingCase("N", "Absent")),
      (
        "((Wrap (:as (Some x) item)) x) ((Wrap (Some _)) 1) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((Wrap (:as (Some x) 1)) x) (_ 0)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "whole-pattern aliases preserve exhaustiveness, names and visibility" {
  let prefix = "(enum E (A i32/T) (B)) (fn pick [(e E)] i32/T (match e "
  for
    (arms, expected) in [
      ("((:as (A n) whole) n)", @dx.MissingCase("E", "B")),
      ("((:as (A n) n) n) (_ 0)", @dx.DuplicateName("n")),
      ("((:as _ whole) 1) ((B) 0)", @dx.UnreachablePattern),
      ("((:or (:as (A _) item) (B)) 1)", @dx.MissingPatternBinding("item")),
      ("((:as (B) 1) 1) (_ 0)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
  let modules = { "ticket": "(enum/opaque T (Secret))" }
  ignore(
    @dx.compile_wat_with_modules(
      @dx.read(
        "(import ticket) (fn keep [(x ticket/T)] ticket/T (match x ((:as _ original) original)))",
      ),
      modules,
    ),
  )
  let forms = @dx.read(
    "(import ticket) (fn reveal [(x ticket/T)] ticket/T (match x ((:as (Secret) original) original)))",
  )
  let err = try {
    ignore(@dx.compile_wat_with_modules(forms, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.OpaqueEnum("ticket/T")))
}

///|
test "reference aliases retain the original nullable type" {
  let prefix = "(struct R [(n i32/T)]) (fn f [(v (Nullable R))] i32/T (match v "
  for
    (arms, expected) in [
      ("((:as (non-null r) r) 1) (null 0)", @dx.DuplicateName("r")),
      (
        "((:as (non-null r) whole) (get whole n)) (null 0)",
        @dx.ExpectedRecord("(Nullable R)"),
      ),
      (
        "((:as (non-null r) whole) (get r n))",
        @dx.MissingCase("(Nullable R)", "null"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "scalar aliases check alternative bindings and preserve range coverage" {
  let prefix = "(fn f [(n i32/T)] i32/T (match n "
  for
    (arms, expected) in [
      (
        "((:as (:range -2147483648 2147483647) x) x) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((:as (:or (:as 1 x) (:as 2 x)) x) x) (_ 0)", @dx.DuplicateName("x")),
      ("((:or (:as 1 x) 2) x) (_ 0)", @dx.MissingPatternBinding("x")),
      ("((:as 1 7) 1) (_ 0)", @dx.InvalidPattern),
      ("((:as 1 x) x) (_ x)", @dx.UnknownExpression),
      ("((:as _ x) :when false x)", @dx.MissingCase("i32/T", "_")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=arms)
  }
}

///|
test "zip-with checks the callback even when both lists are empty" {
  let forms = @dx.read(
    (
      #|(import std/list)
      #|(fn bad [] (list/T i32/T)
      #|  (list/zip-with ((list/empty i32/T)) ((list/empty bool/T))
      #|    (lambda [(a bool/T) (b bool/T)] i32/T 1)))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "integer predicates lower at their declared width and return bool" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn zero [(n i64/T)] bool/T (i64/is-zero n))
        #|(fn ordered [(x i32/T) (y i32/T)] bool/T (i32/greater-equal-unsigned x y))
      ),
    ),
  )
  assert_true(wat.contains("(i64.eqz (local.get 0))"))
  assert_true(wat.contains("(i32.ge_u (local.get 0) (local.get 1))"))
  let forms = @dx.read("(fn bad [(x i64/T)] i64/T (i64/not-equal x x))")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i64/T", "bool/T")))
}

///|
test "bit counts keep the operand width and lower to single Wasm instructions" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn bits [(n i64/T)] i64/T (i64/count-leading-zeros (i64/count-ones n)))
        #|(fn trailing [(n i32/T)] i32/T (i32/count-trailing-zeros n))
      ),
    ),
  )
  assert_true(wat.contains("(i64.clz (i64.popcnt (local.get 0)))"))
  assert_true(wat.contains("(i32.ctz (local.get 0))"))
}

///|
test "i32 widening preserves the chosen signedness in WAT" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn signed [(x i32/T)] i64/T (i64/from-i32 x))
        #|(fn unsigned [(x i32/T)] i64/T (i64/from-i32-unsigned x))
      ),
    ),
  )
  assert_true(wat.contains("(i64.extend_i32_s (local.get 0))"))
  assert_true(wat.contains("(i64.extend_i32_u (local.get 0))"))
}

///|
test "try/result returns the enclosing specialization's error variant" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/result)
        #|(fn positive [(v (result/T i32/T text/T))] (result/T bool/T text/T)
        #|  (variant (result/T bool/T text/T) Ok (< 0 (try/result v))))
      ),
    ),
  )
  assert_true(wat.contains("(then (return (struct.new"))
  let bad = @dx.read(
    (
      #|(import std/result)
      #|(fn wrong [(v (result/T i32/T text/T))] i32/T (try/result v))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.ExpectedResultReturn("i32/T")))
}

///|
test "propagation supplies the error type independently of the success type" {
  let prelude =
    #|(import std/result :as r)
    #|(type/alias (Identity A) A)
    #|(type/alias (Outcome E A) (Identity (r/T A E)))
    #|(fn (visit A E) [(x A) (f (-> A (r/T A E)))] (Outcome E A) (f x))
  let run =
    #|(fn run [(x i32/T)] (r/T text/T bool/T)
    #|  (let _ (try/result (visit x (lambda [n]
    #|    (if (< n 0) (variant r/T Err false) (variant r/T Ok (+ n 1))))))
    #|    (variant r/T Ok "done")))
  assert_true(
    @dx.compile_wat(@dx.read(prelude + "\n" + run)).contains("(export \"run\")"),
  )
  for
    (from, to, expected) in [
      ("Err false", "Err 42", @dx.TypeMismatch("bool/T", "i32/T")),
      ("Ok (+ n 1)", "Ok true", @dx.TypeMismatch("i32/T", "bool/T")),
    ] {
    let forms = @dx.read(prelude + "\n" + run.replace(old=from, new=to))
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected))
  }
}

///|
test "propagation uses a known success context and leaves an unknown one open" {
  let source =
    #|(import std/result)
    #|(fn (fail A E) [(e E)] (result/T A E) (variant result/T Err e))
    #|(fn run [] (result/T text/T bool/T)
    #|  (let x (as i32/T (try/result (fail false))) (variant result/T Ok (text/of-i32 x))))
  let prelude = "(import std/text) "
  assert_true(
    @dx.compile_wat(@dx.read(prelude + source)).contains("(export \"run\")"),
  )
  let untyped = source.replace(
    old="(as i32/T (try/result (fail false)))",
    new="(try/result (fail false))",
  )
  let forms = @dx.read(prelude + untyped)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.CannotInfer("A")))
}

///|
test "direct result constructors can use the propagated error context" {
  let run =
    #|(import std/result :as r)
    #|(fn run [] (r/T text/T bool/T)
    #|  (let _ (try/result (variant r/T Ok 41)) (variant r/T Ok "finished")))
  ignore(@dx.compile_wat(@dx.read(run)))
  for
    (variant, expected) in [
      ("Err true", @dx.CannotInfer("Item")),
      ("Err 42", @dx.TypeMismatch("bool/T", "i32/T")),
    ] {
    let forms = @dx.read(run.replace(old="Ok 41", new=variant))
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected))
  }
}

///|
test "conditional propagation shares the success type across nested arms" {
  let prefix = "(import std/result :as r) (fn choose [(b bool/T)] (r/T bool/T text/T) (let x (try/result "
  let suffix = ") (variant r/T Ok (> x 0))))"
  let ok = "(variant r/T Ok 42)"
  let err = "(variant r/T Err \"bad\")"
  let annotated = prefix.replace(
    old="(try/result ",
    new="(as i32/T (try/result ",
  )
  ignore(
    @dx.compile_wat(
      @dx.read(annotated + "(if b " + err + " " + err + "))" + suffix),
    ),
  )
  for
    body in [
      "(if b " + ok + " " + err + ")",
      "(if/likely b (if/unlikely b " + err + " " + err + ") " + ok + ")",
    ] {
    ignore(@dx.compile_wat(@dx.read(prefix + body + suffix)))
  }
  for
    (body, expected) in [
      ("(if b " + err + " " + err + ")", @dx.CannotInfer("Item")),
      (
        "(if b (variant r/T Err 0) " + ok + ")",
        @dx.TypeMismatch("text/T", "i32/T"),
      ),
      (
        "(if b " + ok + " (variant r/T Ok false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(prefix + body + suffix)
    let problem = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(problem == Some(expected))
  }
}

///|
test "match infers propagated results in either arm order for each subject kind" {
  let prelude = "(import std/result :as r) (struct Box [(n i32/T)]) (enum Input (A) (B) (C)) "
  for
    (subject, arms) in [
      ("bool/T", "(false (variant r/T Err 0)) (true (variant r/T Ok true))"),
      (
        "i32/T", "(0 (variant r/T Err x)) (1 (variant r/T Ok false)) (2 (variant r/T Ok true)) (_ (variant r/T Ok false))",
      ),
      (
        "text/T", "(\"a\" :when true (variant r/T Ok false)) (_ (variant r/T Err 0))",
      ),
      (
        "Input", "((A) (variant r/T Err 0)) ((B) (variant r/T Ok false)) ((C) (variant r/T Ok true))",
      ),
      (
        "(Nullable Box)", "(null (variant r/T Err 0)) ((non-null b) (variant r/T Ok (> (get b n) 0)))",
      ),
    ] {
    let source = prelude +
      "(fn run [(x " +
      subject +
      ")] (r/T i64/T i32/T) (let b (try/result (match x " +
      arms +
      ")) (variant r/T Ok (i64/from-i32 (if b 1 0)))))"
    ignore(@dx.compile_wat(@dx.read(source)))
  }
}

///|
test "propagated match checks guards, coverage and payloads" {
  let prelude = "(import std/result :as r) (fn run [(x bool/T)] (r/T text/T bool/T) (let _ (try/result (match x "
  for
    (arms, problem) in [
      ("(false (variant r/T Err true))", @dx.MissingCase("bool/T", "true")),
      (
        "(_ :when true (variant r/T Err false))",
        @dx.MissingCase("bool/T", "false"),
      ),
      (
        "(_ :when 0 (variant r/T Err true)) (_ (variant r/T Ok 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(true (variant r/T Err 1)) (_ (variant r/T Ok 2))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(true (variant r/T Ok 1)) (_ (variant r/T Ok true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(true (variant r/T Err true)) (_ (variant r/T Err false))",
        @dx.CannotInfer("Item"),
      ),
    ] {
    let forms = @dx.read(prelude + arms + ")) (variant r/T Ok \"done\")))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(problem), msg=arms)
  }
}

///|
test "sibling arms infer the success type of an earlier generic result call" {
  let prefix =
    #|(import std/result :as r)
    #|(type/alias (Outcome E A) (r/T A E))
    #|(fn (fail A E) [(err E)] (Outcome E A) (variant r/T Err err))
    #|(fn choose [(b bool/T)] (r/T bool/T text/T) (let x (try/result
  let suffix = ") (variant r/T Ok (> x 0))))"
  let fail = "(fail \"missing\")"
  let ok = "(variant r/T Ok 42)"
  for
    expr in [
      "(if b " + fail + " " + ok + ")",
      "(match b (true " + fail + ") (_ " + ok + "))",
      "(if b (match b (true " + fail + ") (_ " + fail + ")) " + ok + ")",
      "(match b (true (if b " + fail + " " + fail + ")) (_ " + ok + "))",
      "(match b (true (match 2 (1 " +
      fail +
      ") (2 " +
      fail +
      ") (3 " +
      fail +
      ") (_ " +
      fail +
      "))) (_ " +
      ok +
      "))",
      "(if b " + ok + " " + fail + ")",
    ] {
    ignore(@dx.compile_wat(@dx.read(prefix + expr + suffix)))
  }
  for
    (expr, expected) in [
      (
        "(if b (match b (true " + fail + ") (_ " + fail + ")) " + fail + ")",
        @dx.CannotInfer("A"),
      ),
      ("(match b (true " + fail + ") (_ " + fail + "))", @dx.CannotInfer("A")),
      (
        "(if b (fail 0) " + ok + ")",
        @dx.TypeMismatch("(result/T i32/T i32/T)", "(result/T i32/T text/T)"),
      ),
    ] {
    let forms = @dx.read(prefix + expr + suffix)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "result inference crosses scoped arm tails and ignores unreachable witnesses" {
  let prefix =
    #|(import std/result :as r)
    #|(fn (fail A E) [(err E)] (r/T A E) (variant r/T Err err))
    #|(fn run [(b bool/T)] (r/T bool/T i32/T)
    #|  (let n (try/result (if b
  let suffix = ")) (variant r/T Ok (> n 0))))"
  for
    expr in [
      "(let/* [(x 6) (y (+ x 1))] (do () (fail y))) (variant r/T Ok 2)", "(let x 1 (match x (1 (fail x)) (_ (variant r/T Err x)))) (variant r/T Ok 2)",
      "(fail 1) (let x 2 (do () (variant r/T Ok x)))", "(do (return (variant r/T Ok false)) (variant r/T Ok true)) (variant r/T Ok 2)",
      "(let x (return (variant r/T Ok false)) (fail 3)) (variant r/T Ok 2)", "(variant r/T Ok 2) (do (return (variant r/T Ok false)) (variant r/T Ok true))",
    ] {
    ignore(@dx.compile_wat(@dx.read(prefix + expr + suffix)))
  }
  for
    (expr, missing) in [
      ("(let x (variant r/T Ok 1) (fail 1)) (variant r/T Ok 2)", "E"),
      ("(do (return (variant r/T Ok false)) (variant r/T Ok 1)) (fail 2)", "A"),
      ("(let/* [(x 1)] (do () (fail x))) (fail 2)", "A"),
    ] {
    let forms = @dx.read(prefix + expr + suffix)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.CannotInfer(missing)), msg=expr)
  }
}

///|
test "a sequence checks the entire tail and emits only through the first exit" {
  for
    body in [
      "(do (return 5) 12345 67890)", "(let/* [(x (return 5)) (y 12345)] 67890)",
    ] {
    let wat = @dx.compile_wat(@dx.read("(fn run [] i32/T " + body + ")"))
    assert_false(wat.contains("i32.const 12345"))
    assert_false(wat.contains("i32.const 67890"))
    let forms = @dx.read(
      "(fn run [] i32/T " +
      body.replace_all(old="67890", new="(+ true 1)") +
      ")",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.TypeMismatch("i32/T", "bool/T")))
  }
}

///|
test "only the tail of a sequence receives the propagated error context" {
  let prefix = "(import std/result :as r) (fn run [] (r/T bool/T text/T) (let x (try/result "
  let suffix = ") (variant r/T Ok (> x 0))))"
  for
    value in [
      "(do () (variant r/T Ok 41))", "(let n 40 (variant r/T Ok (+ n 1)))", "(let/* [(a 40) (b (+ a 1))] (do () (variant r/T Ok b)))",
    ] {
    ignore(@dx.compile_wat(@dx.read(prefix + value + suffix)))
  }
  for
    value in [
      "(do (variant r/T Ok 1) (variant r/T Ok 41))", "(let n (variant r/T Ok 1) (variant r/T Ok 41))",
      "(let/* [(n (variant r/T Ok 1))] (variant r/T Ok 41))",
    ] {
    let forms = @dx.read(prefix + value + suffix)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.CannotInfer("E")))
  }
}

///|
test "float truncation operations preserve source width, result width and signedness" {
  for
    (target, source, name, opcode) in [
      ("i32/T", "f32/T", "i32/truncate-f32", "i32.trunc_f32_s"),
      ("i32/T", "f32/T", "i32/truncate-f32-unsigned", "i32.trunc_f32_u"),
      ("i32/T", "f64/T", "i32/truncate-f64", "i32.trunc_f64_s"),
      ("i32/T", "f64/T", "i32/truncate-f64-unsigned", "i32.trunc_f64_u"),
      ("i64/T", "f32/T", "i64/truncate-f32", "i64.trunc_f32_s"),
      ("i64/T", "f32/T", "i64/truncate-f32-unsigned", "i64.trunc_f32_u"),
      ("i64/T", "f64/T", "i64/truncate-f64", "i64.trunc_f64_s"),
      ("i64/T", "f64/T", "i64/truncate-f64-unsigned", "i64.trunc_f64_u"),
      ("i32/T", "f32/T", "i32/truncate-saturating-f32", "i32.trunc_sat_f32_s"),
      (
        "i32/T", "f32/T", "i32/truncate-saturating-f32-unsigned", "i32.trunc_sat_f32_u",
      ),
      ("i32/T", "f64/T", "i32/truncate-saturating-f64", "i32.trunc_sat_f64_s"),
      (
        "i32/T", "f64/T", "i32/truncate-saturating-f64-unsigned", "i32.trunc_sat_f64_u",
      ),
      ("i64/T", "f32/T", "i64/truncate-saturating-f32", "i64.trunc_sat_f32_s"),
      (
        "i64/T", "f32/T", "i64/truncate-saturating-f32-unsigned", "i64.trunc_sat_f32_u",
      ),
      ("i64/T", "f64/T", "i64/truncate-saturating-f64", "i64.trunc_sat_f64_s"),
      (
        "i64/T", "f64/T", "i64/truncate-saturating-f64-unsigned", "i64.trunc_sat_f64_u",
      ),
    ] {
    let wat = @dx.compile_wat(
      @dx.read(
        "(fn convert [(x " + source + ")] " + target + " (" + name + " x))",
      ),
    )
    assert_true(wat.contains(opcode))
    let forms = @dx.read("(" + name + " 1)")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch(source, "i32/T")))
  }
}

///|
test "integer to float conversions lower directly at the declared widths" {
  for
    (target, source, name, opcode) in [
      ("f32/T", "i32/T", "f32/from-i32", "f32.convert_i32_s"),
      ("f32/T", "i32/T", "f32/from-i32-unsigned", "f32.convert_i32_u"),
      ("f32/T", "i64/T", "f32/from-i64", "f32.convert_i64_s"),
      ("f32/T", "i64/T", "f32/from-i64-unsigned", "f32.convert_i64_u"),
      ("f64/T", "i32/T", "f64/from-i32", "f64.convert_i32_s"),
      ("f64/T", "i32/T", "f64/from-i32-unsigned", "f64.convert_i32_u"),
      ("f64/T", "i64/T", "f64/from-i64", "f64.convert_i64_s"),
      ("f64/T", "i64/T", "f64/from-i64-unsigned", "f64.convert_i64_u"),
    ] {
    let wat = @dx.compile_wat(
      @dx.read(
        "(fn convert [(x " + source + ")] " + target + " (" + name + " x))",
      ),
    )
    assert_true(wat.contains(opcode))
    let forms = @dx.read("(" + name + " false)")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch(source, "bool/T")))
  }
}

///|
test "low-word sign extension preserves the register width" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn small [(x i32/T)] i32/T (i32/sign-extend-8 x)) (fn wide [(x i64/T)] i64/T (i64/sign-extend-32 x))",
    ),
  )
  assert_true(wat.contains("(i32.extend8_s (local.get 0))"))
  assert_true(wat.contains("(i64.extend32_s (local.get 0))"))
}

///|
test "branch targets belong to the nearest enclosing while body" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn run [] unit/T (while true (do (while true (break)) (continue))))",
    ),
  )
  assert_true(wat.contains("(br $break2)"))
  assert_true(wat.contains("(br $continue1)"))
  let forms = @dx.read("(while true (apply (lambda [] unit/T (break))))")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.OutsideLoop("break")))
}

///|
test "explicit return checks the function result and preserves tail calls" {
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(x i64/T)] i64/T (do (return (f x)) x))"),
  )
  assert_true(wat.contains("(return (return_call 0 (local.get 0)))"))
  let forms = @dx.read("(fn f [] bool/T (do (return 1) false))")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "returning arms leave the reachable branch type intact" {
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(b bool/T) (x f64/T)] f64/T (if b (return x) x))"),
  )
  assert_true(wat.contains("(if (result f64)"))
  let forms = @dx.read("(fn f [(b bool/T)] bool/T (if b (return true) 0))")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "an exiting call operand allows a later operand to determine its type" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn (pick T) [(a T) (b T)] T a) (fn main [] bool/T (pick (return true) 3))",
    ),
  )
  assert_true(wat.contains("(return (i32.const 1))"))
  let forms = @dx.read(
    "(fn f [(a i64/T) (b bool/T)] bool/T b) (fn bad [] bool/T (f (return true) 1))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "an integer operation with an exiting operand has no reachable result" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn run [] bool/T (i64/add (+ (return true) 1) (i64/literal \"1\")))",
    ),
  )
  assert_true(wat.contains("(return (i32.const 1))"))
  let forms = @dx.read("(fn bad [] bool/T (+ (return true) false))")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "a short-circuit operand can exit or leave a reachable boolean" {
  let wat = @dx.compile_wat(
    @dx.read("(fn first [] i64/T (or (return (i64/from-i32 7)) false))"),
  )
  assert_true(wat.contains("(return (i64.extend_i32_s"))
  let forms = @dx.read("(fn later [(b bool/T)] i32/T (or b (return 7)))")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "an explicit trap lowers to unreachable in a typed function" {
  let wat = @dx.compile_wat(@dx.read("(fn abort [] i64/T (trap))"))
  assert_true(wat.contains("(result i64) (unreachable)"))
}

///|
test "a numeric pair export declares two Wasm results in field order" {
  let source =
    #|(import std/pair)
    #|(export/values "words" words)
    #|(fn/private words [(a i32/T) (b i64/T)] (pair/T i32/T i64/T) (pair/make a b))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(result i32 i64) (local.get 0) (local.get 1)"))
  assert_false(wat.contains("struct.get $r0"))
  let existing = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(export/values "words" words)
        #|(fn/private words [(p (pair/T i32/T i64/T))] (pair/T i32/T i64/T) p)
      ),
    ),
  )
  assert_true(existing.contains("struct.get $r0 0"))
  assert_true(existing.contains("struct.get $r0 1"))
}

///|
test "a two-result import constructs a dX pair from one Wasm call" {
  let source =
    #|(import std/pair)
    #|(import/values take "env" "take" [] (pair/T i64/T f32/T))
    #|(fn use [] (pair/T i64/T f32/T) (take))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (result i64 f32))"))
  assert_true(wat.contains("(struct.new $r0 (call 0))"))
}

///|
test "destructured block exits pass fresh pair fields as native results" {
  let source =
    #|(import std/pair)
    #|(fn answer [(n i32/T)] i64/T
    #|  (let [a b]
    #|    (block :done (pair/T i32/T i64/T)
    #|      (leave :done (new pair/T n (i64/literal "2"))))
    #|    (i64/+ (i64/from-i32 a) b)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(block $block1 (result i32 i64)"))
  assert_false(wat.contains("struct.new $r0"))
  assert_false(wat.contains("struct.get $r0"))
  let fallback =
    #|(import std/pair)
    #|(fn keep [(p (pair/T i32/T i32/T)) (flag bool/T)] i32/T
    #|  (let [x y]
    #|    (block :done (pair/T i32/T i32/T)
    #|      (if flag (leave :done (new pair/T 4 2)) (leave :done p)))
    #|    (+ x y)))
  let ordinary = @dx.compile_wat(@dx.read(fallback))
  assert_true(ordinary.contains("struct.new $r0"))
  assert_true(ordinary.contains("struct.get $r0"))
}

///|
test "nested pair exits flatten only destructured fields in source order" {
  let source =
    #|(import std/pair)
    #|(fn answer [(x i32/T)] i32/T
    #|  (let [[a b] [c d]]
    #|    (block :done
    #|      (leave :done (new pair/T (new pair/T x (i64/literal "2")) (new pair/T 3 x))))
    #|    (+ (+ a (i64/low-bits b)) (+ c d))))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(block $block1 (result i32 i64 i32 i32)"))
  assert_false(wat.contains("struct.new $r0"))
  let invalid = @dx.read(
    (
      #|(import std/pair)
      #|(fn bad [] i32/T
      #|  (let [a [b c]] (block :done (leave :done (new pair/T 1 2))) a))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(invalid))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.ExpectedPair("i32/T")))
}

///|
test "native pair bindings preserve boolean adapters and skip allocation" {
  let source =
    #|(import std/pair)
    #|(type/alias Reply (pair/T bool/T i32/T))
    #|(import/values read "host" "read" [] Reply)
    #|(table slots funcref 1 :init (ref/values read))
    #|(fn direct [] bool/T (let [ok _] (read) ok))
    #|(fn indirect [] i32/T (let [_ n] (table/call-values slots 0 [] Reply) n))
    #|(fn ignored [] i32/T (let [_ _] (read) 42))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(call $host0) drop local.set"))
  assert_true(wat.contains("(call $host0) drop drop"))
  assert_true(wat.contains("(call $normalizePair0 (call_indirect"))
  assert_false(wat.contains("struct.new $r"))
  assert_false(wat.contains("struct.get $r"))
}

///|
test "fresh pair bindings flatten nested constructors and forwarding helpers" {
  let source =
    #|(import std/pair)
    #|(fn wrap [(a i32/T) (b i32/T)] (pair/T i32/T i32/T) (new pair/T a b))
    #|(fn sum [(x i32/T)] i32/T
    #|  (let [[a b] [c d]]
    #|    (pair/make (new pair/T x 1) (wrap 2 x))
    #|    (+ (+ a b) (+ c d))))
    #|(fn named [(x i32/T)] i32/T
    #|  (let [a b] (new pair/T {second (+ x 1) first x}) (+ a b)))
    #|(fn via-block [(x i32/T)] i32/T
    #|  (let [a b] (block :done (leave :done (pair/make x 2))) (+ a b)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_false(wat.contains("struct.get $r"))
  assert_true(wat.contains("(block $block1 (result i32 i32)"))
  let direct = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(fn sum [(n i32/T)] i32/T
        #|  (let [a [b c]] (new pair/T n (new pair/T 1 2)) (+ a (+ b c))))
      ),
    ),
  )
  assert_false(direct.contains("struct.new $r"))
  assert_false(direct.contains("struct.get $r"))
}

///|
test "pair bindings evaluate once and ignore wildcard fields" {
  let source =
    #|(import std/pair)
    #|(import/values split "env" "split" [] (pair/T i64/T i32/T))
    #|(fn use [] i64/T (let [first _] (split) first))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(call 0) drop local.set 0"))
  assert_false(wat.contains("struct.new $r"))
  assert_false(wat.contains("struct.get $r"))
  let forms = @dx.read("(let [first second] 42 first)")
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.ExpectedPair("i32/T")))
}

///|
test "a client can inspect Wasm custom sections by name" {
  let source =
    #|(import std/wasm)
    #|(fn count [(bytes byte-array/T)] i32/T
    #|  (match (wasm/custom-sections bytes "metadata")
    #|    ((Ok payloads) (array/length payloads))
    #|    ((Err (InvalidUtf8 offset)) (- 0 offset))
    #|    (_ -1)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "a client can read a bundled Wasm section descriptor" {
  let source =
    #|(import std/wasm)
    #|(fn first-id [(bytes byte-array/T)] i32/T
    #|  (match (wasm/sections bytes)
    #|    ((Ok (Link section _)) (get section id))
    #|    ((Ok (Empty)) 0)
    #|    ((Err _) -1)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"first-id\")"))
}

///|
test "a Wasm continuation type carries the index of its function signature" {
  let source =
    #|(import std/wasm)
    #|(fn signature-index [(b byte-array/T)] i32/T
    #|  (match (wasm/composite-type b 0 (byte-array/length b))
    #|    ((Ok entry) (let [ty _] entry (match ty ((Continuation i) i) (_ -1))))
    #|    ((Err _) -2)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "stack-switching instruction operands retain their types and handler order" {
  let source =
    #|(import std/wasm)
    #|(fn probe [(b byte-array/T) (body wasm/CodeBody)] i32/T
    #|  (match (wasm/body-instructions b body)
    #|    ((Ok (Link (ContNew t) (Link (ContBind src dst) _))) (if (= t src) dst -1))
    #|    ((Ok (Link (Resume _ (Link (OnLabel _ depth) _)) _)) depth)
    #|    ((Err (InvalidResumeHandler at)) at)
    #|    (_ -1)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "floating memory instructions expose their memory arguments" {
  let source =
    #|(import std/wasm)
    #|(fn offset [(op wasm/Instruction)] i64/T
    #|  (match op
    #|    ((:or (F32Load arg) (F64Load arg) (F32Store arg) (F64Store arg))
    #|      (get arg offset))
    #|    (_ (i64/from-i32 0))))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "wide instruction patterns expose byte offsets and pair projections" {
  let source =
    #|(import std/wasm)
    #|(fn inspect [(op wasm/Instruction)] i32/T
    #|  (match op
    #|    ((:or (I64Add128 at) (I64Sub128 at) (I64MulWideS at) (I64MulWideU at)) at)
    #|    ((StructNew ty) ty)
    #|    ((StructGet _ field) field)
    #|    (_ -1)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "Wasm module names expose optional text and typed errors" {
  let source =
    #|(import std/wasm)
    #|(fn name-size [(b byte-array/T)] i32/T
    #|  (match (wasm/module-name b)
    #|    ((Ok (Some name)) (text/code-unit-length name))
    #|    ((Ok (None)) 0)
    #|    ((Err (InvalidUtf8 at)) at)
    #|    ((Err (TrailingBytes at)) at)
    #|    ((Err (UnsortedIndex at)) at)
    #|    ((Err (Read _)) -1)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "debug name lookup accepts Wasm module entities and locals" {
  let source =
    #|(import std/wasm :as w)
    #|(fn probe [(b byte-array/T) (index i32/T)] i32/T
    #|  (match (w/function-name b index)
    #|    ((Ok (Some name)) (text/code-unit-length name))
    #|    ((Err (UnsortedIndex at)) at)
    #|    (_ -1)))
    #|(fn has-tag [(b byte-array/T) (index i32/T)] bool/T
    #|  (match (w/tag-name b index) ((Ok (Some _)) true) (_ false)))
    #|(fn has-global [(b byte-array/T) (index i32/T)] bool/T
    #|  (match (w/global-name b index) ((Ok (Some _)) true) (_ false)))
    #|(fn has-table [(b byte-array/T) (index i32/T)] bool/T
    #|  (match (w/table-name b index) ((Ok (Some _)) true) (_ false)))
    #|(fn has-memory [(b byte-array/T) (index i32/T)] bool/T
    #|  (match (w/memory-name b index) ((Ok (Some _)) true) (_ false)))
    #|(fn has-local [(b byte-array/T) (f i32/T) (local i32/T)] bool/T
    #|  (match (w/local-name b f local) ((Ok (Some _)) true) (_ false)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "each source module has at most one debug name and only the entry names the binary" {
  let deps = { "lib": "(module/name \"dependency\") (fn n [] i32/T 1)" }
  for
    (root, named) in [
      ("(module/name \"entry\")", true),
      ("(module/name \"entry\") (+ 1 2)", true),
      ("(import lib) (module/name \"entry\") (lib/n)", true),
      ("(import lib) (lib/n)", false),
    ] {
    let wat = @dx.compile_wat_with_modules(@dx.read(root), deps)
    assert_eq(wat.has_prefix("(module $\"entry\""), named)
    assert_false(wat.contains("dependency"))
  }
  for
    (decl, expected) in [
      ("(module/name)", @dx.InvalidModuleName),
      ("(module/name 1)", @dx.InvalidModuleName),
      ("(module/name \"\")", @dx.InvalidModuleName),
      ("(module/name \"x\") (module/name \"x\")", @dx.DuplicateModuleName),
    ] {
    let forms = @dx.read(decl)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
    let source = decl + " (fn n [] i32/T 1)"
    let importer = @dx.read("(import lib) (lib/n)")
    let linked = try {
      ignore(@dx.compile_wat_with_modules(importer, { "lib": source }))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(linked, Some(expected))
  }
}

///|
test "a Wasm export exposes its typed external kind and index" {
  let source =
    #|(import std/wasm)
    #|(fn first-tag [(b byte-array/T)] i32/T
    #|  (match (wasm/exports b)
    #|    ((Ok (Link e _)) (match (get e kind) ((Tag) (get e index)) (_ -1)))
    #|    (_ -1)))
  assert_true(
    @dx.compile_wat(@dx.read(source)).contains("(export \"first-tag\")"),
  )
}

///|
test "a client can match a numeric global import" {
  let source =
    #|(import std/wasm)
    #|(fn writable-double [(input byte-array/T)] bool/T
    #|  (match (wasm/imports input)
    #|    ((Ok (Link entry _)) (match (get entry descriptor) ((Global (F64) writable) writable) (_ false)))
    #|    (_ false)))
  assert_true(
    @dx.compile_wat(@dx.read(source)).contains("(export \"writable-double\")"),
  )
}

///|
test "a memory import exposes its full-width minimum" {
  let source =
    #|(import std/wasm)
    #|(fn minimum [(input byte-array/T)] i64/T
    #|  (match (wasm/imports input)
    #|    ((Ok (Link entry _)) (match (get entry descriptor)
    #|      ((Memory memory) (get (get memory limits) minimum)) (_ (i64/from-i32 0))))
    #|    (_ (i64/from-i32 0))))
  assert_true(
    @dx.compile_wat(@dx.read(source)).contains("(export \"minimum\")"),
  )
}

///|
test "a table import exposes its reference type" {
  let source =
    #|(import std/wasm)
    #|(fn external [(input byte-array/T)] bool/T
    #|  (match (wasm/imports input)
    #|    ((Ok (Link entry _)) (match (get entry descriptor)
    #|      ((Table ref _) (match (get ref heap) ((Extern) (get ref nullable)) (_ false))) (_ false)))
    #|    (_ false)))
  assert_true(
    @dx.compile_wat(@dx.read(source)).contains("(export \"external\")"),
  )
}

///|
test "a global import can carry a concrete reference type" {
  let source =
    #|(import std/wasm)
    #|(fn index [(input byte-array/T)] i32/T
    #|  (match (wasm/imports input)
    #|    ((Ok (Link entry _)) (match (get entry descriptor)
    #|      ((ReferenceGlobal ref _) (match (get ref heap) ((TypeIndex i) i) (_ -1))) (_ -1)))
    #|    (_ -1)))
  assert_true(@dx.compile_wat(@dx.read(source)).contains("(export \"index\")"))
}

///|
test "a compact import group retains the common descriptor even when empty" {
  let source =
    #|(import std/wasm)
    #|(fn shared-index [(b byte-array/T)] i32/T
    #|  (match (wasm/import-groups b)
    #|    ((Ok (Link (Shared _ (Function index) (Empty)) _)) index)
    #|    (_ -1)))
  assert_true(
    @dx.compile_wat(@dx.read(source)).contains("(export \"shared-index\")"),
  )
}

///|
test "integer match uses a saved local for equality and requires a fallback" {
  let wat = @dx.compile_wat(@dx.read("(match 12 (-2 1) (_ 0))"))
  assert_true(wat.contains("(i32.eq (local.get 0) (i32.const -2))"))
  let forms = @dx.read("(match 12 (-2 1))")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.MissingCase("i32/T", "_")))
}

///|
test "text matches compare decoded contents and require an unguarded fallback" {
  let prefix = "(fn f [(s text/T)] i32/T (match s "
  let wat = @dx.compile_wat(@dx.read(prefix + "(\"a\" 1) (\"b\" 2) (_ 0)))"))
  assert_true(wat.contains("(call $textEqual"))
  assert_false(
    @dx.compile_wat(@dx.read(prefix + "(_ 0)))")).contains("$textEqual"),
  )
  for
    (arms, expected) in [
      ("(\"a\" 1) (\"a\" :when false 2) (_ 0)", @dx.UnreachablePattern),
      ("(\"\" :when true 1) (_ :when true 2)", @dx.MissingCase("text/T", "_")),
      ("(1 0) (_ 1)", @dx.InvalidPattern),
      ("(\"x\" :when 1 2) (_ 0)", @dx.TypeMismatch("bool/T", "i32/T")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "text and i64 literal groups validate typed alternatives and coverage" {
  for
    (ty, arms, expected) in [
      (
        "text/T",
        "((:or \"a\" \"\\u0061\") :when false 1) (_ 2)",
        @dx.UnreachablePattern,
      ),
      (
        "text/T",
        "((:or \"a\" \"b\") 1) (\"b\" 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("text/T", "((:or \"a\" \"b\") 1)", @dx.MissingCase("text/T", "_")),
      ("text/T", "((:or \"a\") 1) (_ 2)", @dx.InvalidPattern),
      ("text/T", "((:or \"a\" 1) 1) (_ 2)", @dx.InvalidPattern),
      (
        "i64/T",
        "((:or (i64/literal \"-0\") (i64/literal \"+00\")) 1) (_ 2)",
        @dx.UnreachablePattern,
      ),
      (
        "i64/T",
        "((:or (i64/literal \"0\") (i64/literal \"9223372036854775808\")) 1) (_ 2)",
        @dx.InvalidI64Literal,
      ),
      ("i64/T", "((:or (i64/literal \"0\") _) 1) (_ 2)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read("(fn f [(x " + ty + ")] i32/T (match x " + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "nullable payload patterns narrow within an arm and check both presence cases" {
  let prefix = "(struct Box [(n i32/T)]) (enum E (P (Nullable Box) (Nullable Box))) (fn f [(v E)] i32/T (match v "
  for
    (arms, expected) in [
      ("((P null _) 0)", @dx.MissingCase("(Nullable Box)", "non-null")),
      ("((P (non-null _) _) 0)", @dx.MissingCase("(Nullable Box)", "null")),
      (
        "((P null _) 0) ((P (non-null x) _) :when true (get x n))",
        @dx.MissingCase("(Nullable Box)", "non-null"),
      ),
      ("((P _ null) 1) ((P (non-null _) null) 2) (_ 0)", @dx.UnreachablePattern),
      ("((P (non-null x) (non-null x)) 1) (_ 2)", @dx.DuplicateName("x")),
      ("((P (non-null x) _) 1) (_ (get x n))", @dx.UnknownExpression),
      ("((P (non-null) _) 1) (_ 2)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "text payload coverage tracks excluded literals per product field" {
  let prefix = "(enum E (Pair text/T text/T)) (fn f [(v E)] i32/T (match v "
  for
    (arms, expected) in [
      ("((Pair \"x\" _) 1) ((Pair _ \"y\") 2)", @dx.MissingCase("text/T", "_")),
      (
        "((Pair \"x\" _) 1) ((Pair \"\\u0078\" \"y\") 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((Pair _ \"y\") 1) ((Pair \"x\" \"y\") :when false 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((Pair \"x\" \"y\") 1) ((Pair \"x\" \"y\") 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((Pair \"x\" _) :when true 1)", @dx.MissingCase("E", "Pair")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
  let forms = @dx.read(
    "(enum E (Code i32/T)) (fn f [(v E)] i32/T (match v ((Code \"x\") 1) (_ 2)))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("text/T", "i32/T")))
}

///|
test "integer payload patterns track uncovered regions and reject covered products" {
  let prefix = "(enum E (P i32/T i64/T)) (fn f [(v E)] i32/T (match v "
  for
    (arms, expected) in [
      ("((P -2147483648 _) 0)", @dx.MissingCase("i32/T", "-2147483647")),
      (
        "((P _ (i64/literal \"-9223372036854775808\")) 0)",
        @dx.MissingCase("i64/T", "-9223372036854775807"),
      ),
      (
        "((P 1 _) 0) ((P 1e0 (i64/literal \"3\")) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((P _ (i64/literal \"-0\")) 0) ((P 0 (i64/literal \"+00\")) :when true 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((P 2147483648 _) 0) (_ 1)", @dx.ExpectedI32),
      ("((P 1.5 _) 0) (_ 1)", @dx.ExpectedI32),
      (
        "((P _ (i64/literal \"9223372036854775808\")) 0) (_ 1)",
        @dx.InvalidI64Literal,
      ),
      ("((P _ 0) 0) (_ 1)", @dx.TypeMismatch("i32/T", "i64/T")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "i64 match uses exact signed literals and requires a default" {
  let prefix = "(fn f [(n i64/T)] i32/T (match n "
  let wat = @dx.compile_wat(
    @dx.read(prefix + "((i64/literal \"9007199254740993\") 1) (_ 0)))"),
  )
  assert_true(
    wat.contains("(i64.eq (local.get 1) (i64.const 9007199254740993))"),
  )
  for
    (arms, expected) in [
      (
        "((i64/literal \"-0\") 1) ((i64/literal \"00\") :when false 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((i64/literal \"9223372036854775808\") 1) (_ 0)", @dx.InvalidI64Literal),
      ("(1 1) (_ 0)", @dx.InvalidPattern),
      ("(_ :when true 1)", @dx.MissingCase("i64/T", "_")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "exhaustive boolean match lowers to one conditional" {
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(b bool/T)] i32/T (match b (false 3) (true 7)))"),
  )
  assert_true(wat.contains("(if (result i32) (i32.eqz (local.get 0))"))
  let forms = @dx.read("(match false (false 1))")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.MissingCase("bool/T", "true")))
}

///|
test "vector memory lane indices are bounded literal immediates" {
  for
    (body, expected) in [
      ("(memory/load64-lane m 0 v 2)", @dx.InvalidLaneIndex),
      ("(memory/load32-lane m 0 v p)", @dx.InvalidLaneIndex),
      ("(memory/store16-lane m 0 v -1)", @dx.InvalidLaneIndex),
      ("(memory/store8-lane m 0 v 0.5)", @dx.InvalidLaneIndex),
      ("(memory/load64-lane m 0 1 0)", @dx.TypeMismatch("v128/T", "i32/T")),
    ] {
    let forms = @dx.read(
      "(memory m 1) (fn f [(v v128/T) (p i32/T)] v128/T " + body + ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "v128 constants require sixteen literal bytes" {
  for
    (body, expected) in [
      ("(v128/literal)", @dx.WrongArity("v128/literal", 1)),
      ("(v128/literal [] [])", @dx.WrongArity("v128/literal", 1)),
      ("(v128/literal 1)", @dx.InvalidV128Literal),
      ("(v128/literal [0 1 2])", @dx.InvalidV128Literal),
      (
        "(v128/literal [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16])",
        @dx.InvalidV128Literal,
      ),
      (
        "(v128/literal [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 -1])",
        @dx.InvalidV128Literal,
      ),
      (
        "(v128/literal [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 256])",
        @dx.InvalidV128Literal,
      ),
      (
        "(v128/literal [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 2.5])",
        @dx.InvalidV128Literal,
      ),
      (
        "(v128/literal [0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 n])",
        @dx.InvalidV128Literal,
      ),
    ] {
    let forms = @dx.read("(fn f [(n i32/T)] v128/T " + body + ")")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "indirect vector calls require a vector operand" {
  let forms = @dx.read(
    "(table t funcref 1) (fn f [] v128/T (table/call t 0 [v128/T] v128/T 1))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("v128/T", "i32/T")))
}

///|
test "table initializers read only immutable imported function reference globals" {
  let table = "(table slots funcref 2 :init (global/get seed))"
  let wat = @dx.compile_wat(
    @dx.read(
      table +
      " (import/global count \"env\" \"count\" i32/T) (import/global seed \"env\" \"seed\" funcref)",
    ),
  )
  assert_true(wat.contains("(table 2 funcref (global.get 1))"))
  for
    (source, expected) in [
      (table, @dx.UnknownGlobal("seed")),
      (
        "(global seed funcref (ref/null-func)) " + table,
        @dx.UnknownGlobal("seed"),
      ),
      (
        table + " (import/global (mut seed) \"env\" \"seed\" funcref)",
        @dx.MutableGlobalInitializer("seed"),
      ),
      (
        table + " (import/global seed \"env\" \"seed\" i32/T)",
        @dx.TypeMismatch("funcref", "i32/T"),
      ),
      ("(table t funcref 0 :init (global/get))", @dx.InvalidTable),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "local tables emit native initializers after resolving forward function names" {
  let source =
    #|(table slots funcref 0 3 :init (ref/func fallback))
    #|(fn/private fallback [] i32/T 42)
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(table 0 3 funcref (ref.func 0))"))
  assert_true(wat.contains("(elem declare func 0)"))
}

///|
test "named Wasm32 memory uses memory index zero and validates page limits" {
  let wat = @dx.compile_wat(
    @dx.read("(memory heap 1 3) (fn pages [] i32/T (memory/size heap))"),
  )
  assert_true(wat.contains("(memory 1 3)"))
  assert_true(wat.contains("(memory.size 0)"))
  let forms = @dx.read("(memory heap 65537)")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.InvalidMemory))
}

///|
test "recoverable Memory64 page queries lower at the declared width" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory m i64/T 0 281474976710656)
        #|(fn query [] i32/T (i64/low-bits (memory/size m)))
        #|(fn grow [] i32/T (i64/low-bits (memory/grow m (i64/literal "1"))))
      ),
    ),
  )
  assert_true(wat.contains("(memory i64 0 281474976710656)"))
  assert_true(wat.contains("(i32.wrap_i64 (memory.size 0))"))
  assert_true(wat.contains("(i32.wrap_i64 (memory.grow 0 (i64.const 1)))"))
}

///|
test "memory declarations check limits in units of their page size" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import std/i64 :as w) (import/memory a \"env\" \"a\" w/T 0 (w/literal \"-1\") :page-size 1) " +
      "(memory b 0 4294967295 :shared :page-size 1) (memory c 65536 :page-size 65536)",
    ),
  )
  assert_true(wat.contains("(memory i64 0 18446744073709551615 (pagesize 1))"))
  assert_true(wat.contains("(memory 0 4294967295 shared (pagesize 1))"))
  assert_true(wat.contains("(memory 65536 (pagesize 65536))"))
  for
    limits in [
      "4294967296 :page-size 1", "65537 :page-size 65536", "0 :page-size 2", "0 :page-size",
      "1 0 :page-size 1", "0 :shared :page-size 1", "0 :page-size 1 :page-size 1",
      "i64/T 9007199254740993 :page-size 1",
    ] {
    let forms = @dx.read("(memory heap " + limits + ")")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.InvalidMemory), msg=limits)
  }
}

///|
test "Memory64 load offsets preserve all unsigned bits" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory heap i64/T 1)
        #|(fn read [(p i64/T)] i32/T (memory/load-i32 heap :offset (i64/literal "-1") p))
        #|(fn byte [(p i64/T)] i32/T (memory/load-byte heap :offset 4294967296 p))
      ),
    ),
  )
  assert_true(wat.contains("i32.load offset=18446744073709551615"))
  assert_true(wat.contains("i32.load8_u offset=4294967296"))
  let forms = @dx.read(
    "(memory m i64/T 1) (fn read [(p i64/T)] i32/T (memory/load-i32 m :offset 9007199254740993 p))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.InvalidMemory))
}

///|
test "i32 memory accesses accept static offsets and byte alignments" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (fn read [(p i32/T)] i32/T (memory/load-i32 m :align 2 :offset 4294967295 p))",
    ),
  )
  assert_true(
    wat.contains("(i32.load offset=4294967295 align=2 (local.get 0))"),
  )
  for
    options in [
      ":align 3", ":align 8", ":offset -1", ":offset 4294967296", ":align 1 :align 2",
      ":offset",
    ] {
    let source = "(memory m 1) (fn f [] unit/T (memory/store-i32 m " +
      options +
      " 0 42))"
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.InvalidMemory))
  }
}

///|
test "subword accesses reject alignment above their physical width" {
  for (op, alignment) in [("memory/load-byte", 2), ("memory/load-i16", 4)] {
    let forms = @dx.read(
      "(memory m 1) (fn read [] i32/T (" +
      op +
      " m :align " +
      alignment.to_string() +
      " 0))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.InvalidMemory))
  }
}

///|
test "memory growth uses the Wasm32 address width for its operand" {
  let wat = @dx.compile_wat(
    @dx.read("(memory heap 0) (fn grow [(n i32/T)] i32/T (memory/grow heap n))"),
  )
  assert_true(wat.contains("(memory.grow 0 (local.get 0))"))
  let forms = @dx.read(
    "(memory heap 0) (fn grow [] i32/T (memory/grow heap (i64/from-i32 1)))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "i64/T")))
}

///|
test "linear memory byte access checks the value even after an exiting address" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (fn f [] i32/T (do (memory/store-byte m 2 300) (memory/load-byte m 2)))",
    ),
  )
  assert_true(wat.contains("(i32.store8 (i32.const 2) (i32.const 300))"))
  assert_true(wat.contains("(i32.load8_u (i32.const 2))"))
  let forms = @dx.read(
    "(memory m 1) (fn f [] i32/T (memory/store-byte m (return 1) false))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "four-byte linear-memory operations emit full-width Wasm instructions" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (fn f [(v i32/T)] i32/T (do (memory/store-i32 m 1 v) (memory/load-i32 m 1)))",
    ),
  )
  assert_true(wat.contains("(i32.store (i32.const 1) (local.get 0))"))
  assert_true(wat.contains("(i32.load (i32.const 1))"))
  let forms = @dx.read(
    "(memory m 1) (fn f [] unit/T (memory/store-i32 m 1 true))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "eight-byte memory access keeps the address narrow and the value wide" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (fn f [(p i32/T) (v i64/T)] i64/T (do (memory/store-i64 m p v) (memory/load-i64 m p)))",
    ),
  )
  assert_true(wat.contains("(i64.store (local.get 0) (local.get 1))"))
  assert_true(wat.contains("(i64.load (local.get 0))"))
  let forms = @dx.read("(memory m 1) (fn f [] unit/T (memory/store-i64 m 1 0))")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i64/T", "i32/T")))
}

///|
test "floating memory access preserves precision at each width" {
  for ty in ["f32", "f64"] {
    let source = "(memory m 1) (fn f [(p i32/T) (v " +
      ty +
      "/T)] " +
      ty +
      "/T (do (memory/store-" +
      ty +
      " m p v) (memory/load-" +
      ty +
      " m p)))"
    let wat = @dx.compile_wat(@dx.read(source))
    assert_true(wat.contains("(" + ty + ".store (local.get 0) (local.get 1))"))
    assert_true(wat.contains("(" + ty + ".load (local.get 0))"))
  }
  let forms = @dx.read(
    "(memory m 1) (fn f [] unit/T (memory/store-f32 m 0 (f64/literal 0)))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("f32/T", "f64/T")))
}

///|
test "mixed-width memory copies use the narrower length in both directions" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory a i64/T 1)
        #|(memory b 1)
        #|(fn copy [(wide i64/T) (small i32/T) (count i32/T)] unit/T
        #|  (do (memory/copy a b wide small count)
        #|    (memory/copy b a small wide count)))
      ),
    ),
  )
  assert_true(
    wat.contains("(memory.copy 0 1 (local.get 0) (local.get 1) (local.get 2))"),
  )
  assert_true(
    wat.contains("(memory.copy 1 0 (local.get 1) (local.get 0) (local.get 2))"),
  )
}

///|
test "bulk memory uses memory zero and checks the count" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (fn f [] unit/T (do (memory/fill m 2 3 4) (memory/copy m m 0 2 4)))",
    ),
  )
  assert_true(
    wat.contains("(memory.fill 0 (i32.const 2) (i32.const 3) (i32.const 4))"),
  )
  assert_true(
    wat.contains("(memory.copy 0 0 (i32.const 0) (i32.const 2) (i32.const 4))"),
  )
  let forms = @dx.read("(memory m 1) (fn f [] unit/T (memory/fill m 0 0 true))")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "exporting a named memory resolves a forward declaration" {
  let wat = @dx.compile_wat(
    @dx.read("(export \"bytes\" (memory heap)) (memory heap 1)"),
  )
  assert_true(wat.contains("(export \"bytes\" (memory 0))"))
  let forms = @dx.read("(export \"bytes\" (memory other)) (memory heap 1)")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.UnknownMemory("other")))
}

///|
test "imported memory uses the host descriptor and shares the memory namespace" {
  let source = "(import/memory heap \"env\" \"bytes\" 1 3)"
  let wat = @dx.compile_wat(
    @dx.read(source + " (fn pages [] i32/T (memory/size heap))"),
  )
  assert_true(wat.contains("(import \"env\" \"bytes\" (memory 1 3))"))
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory extra 1) " + source + " (fn pages [] i32/T (memory/size extra))",
    ),
  )
  assert_true(wat.contains("(memory.size 1)"))
}

///|
test "active data emits literal bytes and rejects non-byte elements" {
  let wat = @dx.compile_wat(@dx.read("(data m 16 [0 127 255]) (memory m 1)"))
  assert_true(
    wat.contains(
      (
        #|(data (i32.const 16) "\00\7f\ff")
      ),
    ),
  )
  let forms = @dx.read("(memory m 1) (data m 0 [256])")
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.InvalidData))
}

///|
test "integer data runs accept signed values and unsigned bit patterns" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(passive-data seed [(:i8 -128 255) (:i16 -32768 65535) (:i32 -2147483648 4294967295)])",
    ),
  )
  assert_true(
    wat.contains(
      (
        #|\80\ff\00\80\ff\ff\00\00\00\80\ff\ff\ff\ff
      ),
    ),
  )
  for
    run in [
      "(:i8 -129)", "(:i8 256)", "(:i16 -32769)", "(:i16 65536)", "(:i32 -2147483649)",
      "(:i32 4294967296)", "(:i16 1.5)", "(:i32 x)", "(:other 3)",
    ] {
    let error = try {
      ignore(@dx.compile_wat(@dx.read("(passive-data seed [" + run + "])")))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.InvalidData), msg=run)
  }
}

///|
test "i64 data runs retain exact decimal bits and reject overflow" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(passive-data seed [(:i64 1 "9007199254740993" "-9223372036854775808" "18446744073709551615")])
      ),
    ),
  )
  assert_true(
    wat.contains(
      (
        #|\01\00\00\00\00\00\00\00\01\00\00\00\00\00\20\00\00\00\00\00\00\00\00\80\ff\ff\ff\ff\ff\ff\ff\ff
      ),
    ),
  )
  for
    value in [
      "\"-9223372036854775809\"", "\"18446744073709551616\"", "9007199254740993",
      "-9007199254740993", "1.5", "\"3.0\"", "\"+\"", "\"\"",
    ] {
    let err = try {
      ignore(
        @dx.compile_wat(
          @dx.read("(memory m 1) (data m 0 [(:i64 " + value + ")])"),
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidData), msg=value)
  }
}

///|
test "float data runs preserve exact bits and validate the destination width" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(passive-data seed [(:f32 "-0" "1.000000059604644775390625000001" -nan:0x1) (:f64 -inf)])
      ),
    ),
  )
  assert_true(
    wat.contains(
      (
        #|\00\00\00\80\01\00\80\3f\01\00\80\ff\00\00\00\00\00\00\f0\ff
      ),
    ),
  )
  for
    run in [
      "(:f32 \"1e39\")", "(:f64 1e999)", "(:f32 nan:0x800000)", "(:f64 nan:0x10000000000000)",
      "(:f64 nan:0x0)", "(:f32 nan:0x)", "(:f32 -nan:0xZ)", "(:f32 0.1)", "(:f64 \"1.0\")",
    ] {
    let err = try {
      ignore(@dx.compile_wat(@dx.read("(memory m 1) (data m 0 [" + run + "])")))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidData), msg=run)
  }
}

///|
test "shaped data groups require one vector and accept surrounding UTF-8 text" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(passive-data seed ["é" (:i32x4 1 2 3 4) "🦀"])
      ),
    ),
  )
  assert_true(
    wat.contains(
      (
        #|\c3\a9\01\00\00\00\02\00\00\00\03\00\00\00\04\00\00\00\f0\9f\a6\80
      ),
    ),
  )
  for
    group in [
      "(:i32x4)", "(:i32x4 1 2 3)", "(:i64x2 1 2 3)", "(:i16x8 0 0 0 0 0 0 0 65536)",
      "(:f32x4 1 2 3 4)", "(:i32x4/extra 1 2 3 4)",
    ] {
    let err = try {
      ignore(@dx.compile_wat(@dx.read("(passive-data s [" + group + "])")))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidData), msg=group)
  }
}

///|
test "a named active segment can be dropped through a package import" {
  let modules = { "demo/blob": "(memory heap 1) (data seed heap 0 [1 2])" }
  let root = @dx.read(
    "(import demo/blob) (fn run [] unit/T (data/drop blob/seed))",
  )
  let wat = @dx.compile_wat_with_modules(root, modules)
  assert_true(wat.contains("data.drop $userData0"))
  assert_true(wat.contains("(data $userData0 (i32.const 0)"))
}

///|
test "passive data uses the same segment in init and drop" {
  let forms = @dx.read(
    "(memory m 1) (fn f [] unit/T (do (memory/init m seed 0 1 2) (data/drop seed))) (passive-data seed [0 42 255])",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("memory.init 0 $userData0"))
  assert_true(wat.contains("data.drop $userData0"))
  let missing = @dx.read("(data/drop absent)")
  let err = try {
    ignore(@dx.compile_wat(missing))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.UnknownData("absent")))
}

///|
test "Wasm reference-call instructions expose the signature type index" {
  let forms = @dx.read(
    (
      #|(import std/wasm)
      #|(fn signature [(op wasm/Instruction)] i32/T
      #|  (match op ((:or (CallRef _ i) (ReturnCallRef _ i)) i) (_ -1)))
    ),
  )
  ignore(@dx.compile_wat(forms))
}

///|
test "bundled Wasm reader exposes element modes, reference types and contents" {
  let forms = @dx.read(
    (
      #|(import std/wasm)
      #|(import std/list)
      #|(fn count [(b byte-array/T)] i32/T
      #|  (match (wasm/element-segments b)
      #|    ((Ok segments) (list/fold segments 0 (lambda [n s]
      #|      (+ n (match (get s items)
      #|        ((Functions xs) (list/fold xs 0 (lambda [n item] (+ n 1))))
      #|        ((Expressions xs) (list/fold xs 0 (lambda [n item] (+ n 1)))))))))
      #|    ((Err _) -1)))
    ),
  )
  ignore(@dx.compile_wat(forms))
}

///|
test "text fields compose through the bundled library" {
  let forms = @dx.read(
    (
      #|(import std/text)
      #|(fn value [(input text/T)] text/T
      #|  (match (text/split-once input "=") ((Some parts) (get parts second)) ((None) "")))
      #|(fn fields [(input text/T)] text/T (text/join (text/split input ",") " / "))
    ),
  )
  ignore(@dx.compile_wat(forms))
  let bad = @dx.read(
    "(import std/text) (text/join (array/literal i32/T 1) \"/\")",
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("text/T", "i32/T")))
}

///|
test "bundled signed decimal formatter takes an i32 and returns text" {
  let forms = @dx.read(
    "(import std/text) (text/code-unit-length (text/of-i32 -2147483648))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("i32.div_s"))
  let bad = @dx.read("(import std/text) (text/of-i32 true)")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "bundled signed decimal parser accepts text and returns an i32 option" {
  let forms = @dx.read(
    "(import std/text) (match (text/parse-i32 \"42\") ((Some n) n) ((None) 0))",
  )
  ignore(@dx.compile_wat(forms))
  let bad = @dx.read("(import std/text) (text/parse-i32 42)")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("text/T", "i32/T")))
}

///|
test "signed i64 formatting preserves width and checks its argument" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import std/text) (text/code-unit-length (text/of-i64 (i64/literal \"-9223372036854775808\")))",
    ),
  )
  assert_true(wat.contains("i64.div_s"))
  let bad = @dx.read("(import std/text) (text/of-i64 1)")
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i64/T", "i32/T")))
}

///|
test "signed i64 parsing produces a typed option" {
  let forms = @dx.read(
    "(import std/text) (match (text/parse-i64 \"-9223372036854775808\") ((Some n) (i64/low-bits n)) ((None) 1))",
  )
  ignore(@dx.compile_wat(forms))
}

///|
test "raise checks the error type in an unused generic function" {
  let bad = @dx.read(
    "(import std/result) (fn (reject T) [(value T)] (result/T T bool/T) (raise 1))",
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("bool/T", "i32/T")))
}

///|
test "result recovery preserves the success type when changing the error type" {
  let bad = @dx.read(
    (
      #|(import std/result)
      #|(fn wrong [(v (result/T i32/T bool/T))] (result/T text/T i32/T)
      #|  (result/or-else v (lambda [(e bool/T)] (result/T text/T i32/T) (raise 0))))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.TypeMismatch("i32/T", "text/T")))
}

///|
test "named table sizes refer to their declaration indices" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table a funcref 0) (fn count [] i32/T (table/size b)) (table b funcref 2 4294967295)",
    ),
  )
  assert_true(wat.contains("(table 0 funcref) (table 2 4294967295 funcref)"))
  assert_true(wat.contains("(table.size 1)"))
}

///|
test "table export resolves a forward reference in the table index space" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(export \"callbacks\" (table t)) (table unused funcref 0) (table t funcref 2 8)",
    ),
  )
  assert_true(wat.contains("(export \"callbacks\" (table 1))"))
}

///|
test "imports precede local tables in the table index space" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table local funcref 0) (import/table host \"env\" \"shared\" funcref 2 5) (export \"view\" (table host)) (fn pages [] i32/T (table/size local))",
    ),
  )
  assert_true(wat.contains("(export \"view\" (table 0))"))
  assert_true(wat.contains("(table.size 1)"))
}

///|
test "table copy emits destination and source indices in order" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table a funcref 2) (table b funcref 3) (fn copy [] unit/T (table/copy b a 1 0 2))",
    ),
  )
  assert_true(
    wat.contains("(table.copy 1 0 (i32.const 1) (i32.const 0) (i32.const 2))"),
  )
}

///|
test "active element segments resolve forward function references" {
  let wat = @dx.compile_wat(
    @dx.read("(elements t 2 [f]) (table t funcref 3) (fn/private f [] i32/T 7)"),
  )
  assert_true(wat.contains("(elem (table 0) (i32.const 2) func 0)"))
}

///|
test "active nullable function table initializers preserve mixed entry order" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table slots funcref 3) (elements slots 0 [f (ref/null-func) f]) (fn/private f [] i32/T 42)",
    ),
  )
  assert_true(
    wat.contains(
      "(elem (table 0) (i32.const 0) funcref (ref.func 0) (ref.null func) (ref.func 0))",
    ),
  )
}

///|
test "passive element instructions resolve a segment declared after its uses" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table t funcref 0) (fn use [] unit/T (do (table/init t callbacks 0 0 0) (elements/drop callbacks))) (passive-elements callbacks [])",
    ),
  )
  assert_true(wat.contains("(table.init 0 $segment0"))
  assert_true(wat.contains("(elem.drop $segment0)"))
  assert_true(wat.contains("(elem $segment0 (ref func))"))
}

///|
test "indirect calls use a numeric signature and preserve tail position" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table t funcref 0) (fn dispatch [(n i64/T)] i64/T (table/call t 0 [i64/T] i64/T n))",
    ),
  )
  assert_true(wat.contains("return_call_indirect 0 (param i64) (result i64)"))
}

///|
test "boolean indirect calls share the typed signature and preserve tail calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(type/alias Flag bool/T)
        #|(table t funcref 1)
        #|(table typed (Nullable (FnRef Flag Flag)) 1)
        #|(fn test-a [(flag Flag)] Flag (table/call t 0 [Flag] bool/T flag))
        #|(fn test-b [(flag Flag)] Flag (table/call typed 0 [bool/T] Flag flag))
        #|(fn nested [(flag Flag)] Flag (! (table/call t 0 [Flag] Flag flag)))
      ),
    ),
  )
  assert_true(wat.contains("return_call_indirect 0 (type $native0)"))
  assert_true(wat.contains("return_call_indirect 1 (type $native0)"))
  assert_true(wat.contains("i32.eqz (i32.eqz (call_indirect 0 (type $native0)"))
  assert_false(wat.contains("$native1"))
}

///|
test "indirect calls preserve typed callback signatures and nullability" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(type/alias Step (FnRef i32/T i32/T))
        #|(type/alias Maybe (Nullable Step))
        #|(table slots funcref 1)
        #|(fn factory [] Step (table/call slots 0 [] Step))
        #|(fn echo [(cb Maybe)] Maybe (table/call slots 0 [Maybe] Maybe cb))
        #|(fn send [(cb Step)] unit/T (table/call slots 0 [Step] unit/T cb))
      ),
    ),
  )
  assert_true(wat.contains("return_call_indirect 0 (result (ref $native0))"))
  assert_true(
    wat.contains(
      "return_call_indirect 0 (param (ref null $native0)) (result (ref null $native0))",
    ),
  )
  assert_true(
    wat.contains("(call_indirect 0 (param (ref $native0)) (local.get"),
  )
}

///|
test "indirect calls preserve exception reference nullability" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(table slots funcref 1)
        #|(fn echo [(e exception)] (Nullable exception)
        #|  (table/call slots 0 [exception] (Nullable exception) e))
      ),
    ),
  )
  assert_true(
    wat.contains(
      "return_call_indirect 0 (param (ref exn)) (result (ref null exn))",
    ),
  )
}

///|
test "zero-result indirect call supplies the dX unit value" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table t funcref 1) (fn send [] unit/T (table/call t 0 [] unit/T))",
    ),
  )
  assert_true(wat.contains("(call_indirect 0 (local.get"))
  assert_false(wat.contains("return_call_indirect"))
}

///|
test "native indirect pair results construct the standard dX pair" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import std/pair) (table t funcref 0) (fn split [(n i32/T)] (pair/T i32/T i64/T) (table/call-values t 0 [i32/T] (pair/T i32/T i64/T) n))",
    ),
  )
  assert_true(wat.contains("(call_indirect 0 (param i32) (result i32 i64)"))
  assert_false(wat.contains("return_call_indirect"))
}

///|
test "a native pair export forwards both table results in tail position" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(table t funcref 1)
        #|(fn/private forward [(a i32/T)] (pair/T i32/T i64/T)
        #|  (table/call-values t 0 [i32/T] (pair/T i32/T i64/T) a))
        #|(export/values "forward" forward)
      ),
    ),
  )
  assert_true(
    wat.contains("(return_call_indirect 0 (param i32) (result i32 i64)"),
  )
}

///|
test "table entries retain their nullable Wasm function reference type" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table t funcref 1) (fn entry [] funcref (table/get t 0)) (fn empty [] bool/T (ref/is-null (entry)))",
    ),
  )
  assert_true(wat.contains("(result funcref) (table.get 0 (i32.const 0))"))
  assert_true(wat.contains("ref.is_null"))
}

///|
test "table set accepts a typed null and selects the named table" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table a funcref 0) (table b funcref 1) (fn clear [] unit/T (table/set b 0 (ref/null-func)))",
    ),
  )
  assert_true(wat.contains("(table.set 1 (i32.const 0) (ref.null func))"))
}

///|
test "fill and grow lower to native operations on the selected table" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(table a funcref 0) (table b funcref 1) (fn fill [] unit/T (table/fill b 0 (ref/null-func) 1)) (fn grow [] i32/T (table/grow b (ref/null-func) 2))",
    ),
  )
  assert_true(
    wat.contains("(table.fill 1 (i32.const 0) (ref.null func) (i32.const 1))"),
  )
  assert_true(wat.contains("(table.grow 1 (ref.null func) (i32.const 2))"))
}

///|
test "ref/func declares a forward private target once without a table" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn first [] funcref (ref/func add)) (fn second [] funcref (ref/func add)) (fn/private add [(x i32/T)] i32/T (+ x 1))",
    ),
  )
  assert_true(wat.contains("(ref.func 2)"))
  assert_true(wat.contains("(elem declare func 2)"))
}

///|
test "host callbacks use native nullable function references" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import/fn lookup \"env\" \"lookup\" [i32/T funcref] funcref) (fn run [] funcref (lookup 7 (ref/null-func)))",
    ),
  )
  assert_true(
    wat.contains(
      "(import \"env\" \"lookup\" (func (param i32) (param funcref) (result funcref)))",
    ),
  )
}

///|
test "callback lookup uses the same result order for imports and indirect calls" {
  let source =
    #|(import std/pair)
    #|(import/values lookup "registry" "lookup" [] (pair/T i32/T funcref))
    #|(table callbacks funcref 1)
    #|(elements callbacks 0 [lookup])
    #|(export/values "fetch" fetch)
    #|(fn/private fetch [] (pair/T i32/T funcref) (table/call-values callbacks 0 [] (pair/T i32/T funcref)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(func (result i32 funcref))"))
  assert_true(wat.contains("(call_indirect 0 (result i32 funcref)"))
}

///|
test "global function references resolve forward private targets" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(global (mut g) funcref (ref/func f)) (global empty funcref (ref/null-func)) (fn/private f [] i32/T 42)",
    ),
  )
  assert_true(wat.contains("(global (mut funcref) (ref.func 0))"))
  assert_true(wat.contains("(global funcref (ref.null func))"))
}

///|
test "global initializers resolve imported and preceding immutable globals" {
  for width in ["i64", "f32", "f64"] {
    let ty = width + "/T"
    let source = "(global copy " +
      ty +
      " (global/get seed)) " +
      "(global (mut work) " +
      ty +
      " (global/get copy)) " +
      "(import/global seed \"env\" \"seed\" " +
      ty +
      ")"
    let wat = @dx.compile_wat(@dx.read(source))
    assert_true(wat.contains("(global " + width + " (global.get 0))"))
    assert_true(wat.contains("(global (mut " + width + ") (global.get 1))"))
  }
}

///|
test "active segments use immutable globals as offsets" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(memory m 1) (table t funcref 1) (data m (global/get base) [42]) (elements t (global/get base) []) (global base i32/T 0)",
    ),
  )
  assert_true(wat.contains("(data (global.get 0)"))
  assert_true(wat.contains("(elem (table 0) (global.get 0) func)"))
}

///|
test "segment offsets emit nested Wasm constant instructions" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import/global base \"env\" \"base\" i32/T) (memory m 1) (data m (+ (* (global/get base) 4) (- 0 1)) [42])",
    ),
  )
  assert_true(
    wat.contains(
      "(data (offset (i32.add (i32.mul (global.get 0) (i32.const 4)) (i32.sub (i32.const 0) (i32.const 1)))",
    ),
  )
}

///|
test "a private function stays out of the implicit exports" {
  let wat = @dx.compile_wat(
    @dx.read("(fn/private hidden [] i32/T 42) (fn entry [] i32/T (hidden))"),
  )
  assert_true(wat.contains("(export \"entry\")"))
  assert_false(wat.contains("(export \"hidden\")"))
}

///|
test "i32 globals use extended constant expressions" {
  let source =
    #|(import/global seed "env" "seed" i32/T)
    #|(global value i32/T (+ (- (* (global/get seed) 2) 2) 4))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(
    wat.contains(
      "(global i32 (i32.add (i32.sub (i32.mul (global.get 0) (i32.const 2)) (i32.const 2)) (i32.const 4)))",
    ),
  )
}

///|
test "qualified multiplication uses i64 operands and emits the named instruction" {
  let symbolic = @dx.read(
    "(fn product [(a i64/T) (b i64/T)] i64/T (i64/* a b))",
  )
  let named = @dx.read("(fn product [(a i64/T) (b i64/T)] i64/T (i64/mul a b))")
  let wat = @dx.compile_wat(symbolic)
  assert_eq(wat, @dx.compile_wat(named))
  assert_true(wat.contains("i64.mul"))
}

///|
test "module functions take local names and clients use the import basename" {
  let modules = {
    "lib/left": "(fn value [] i32/T (twice 10)) (fn twice [(n i32/T)] i32/T (+ n n))",
    "lib/right": "(fn value [] i32/T 22)",
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      "(import lib/left) (import lib/right) (+ (left/value) (right/value))",
    ),
    modules,
  )
  assert_true(wat.contains("(export \"lib/left/value\")"))
  assert_true(wat.contains("(export \"lib/right/value\")"))
}

///|
test "i64 global constant expressions preserve exact immediates" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(global scaled i64/T (i64/* (i64/literal "9007199254740993") (i64/literal "-2")))
      ),
    ),
  )
  assert_true(
    wat.contains("(i64.mul (i64.const 9007199254740993) (i64.const -2))"),
  )
}

///|
test "nested i64 initializers preserve import order and check operand widths" {
  let source =
    #|(import/global seed "host" "seed" i64/T)
    #|(global copy i64/T (i64/- (i64/literal "3") (global/get seed)))
    #|(global (mut work) i64/T (i64/+ (global/get copy) (i64/* (global/get seed) (global/get copy))))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(i64.sub (i64.const 3) (global.get 0))"))
  assert_true(
    wat.contains(
      "(i64.add (global.get 1) (i64.mul (global.get 0) (global.get 1)))",
    ),
  )
  let wrong = source.replace(old="seed\" i64/T", new="seed\" i32/T")
  let error = try {
    ignore(@dx.compile_wat(@dx.read(wrong)))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch("i64/T", "i32/T")))
}

///|
test "local enum names resolve in recursive payloads and public signatures" {
  let source = "(enum (T Item) (End) (More Item (T Item))) (fn (id T) [(x T)] T x) (fn (end Item) [] (T Item) (variant (T Item) End))"
  let forms = @dx.read(
    "(import model/seq) (fn f [] (seq/T bool/T) (seq/id ((seq/end bool/T))))",
  )
  let wat = @dx.compile_wat_with_modules(forms, { "model/seq": source })
  assert_true(wat.contains("(export \"f\")"))
}

///|
test "public record fields retain their defining module's nominal types" {
  let modules = {
    "data/point": "(struct T [(x i32/T)])",
    "data/box": "(import data/point) (struct T [(value point/T)])",
  }
  let forms = @dx.read(
    "(import data/box) (import data/point) (get (get (new box/T (new point/T 42)) value) x)",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("struct.get"))
}

///|
test "module qualification resolves a local trait bound and implementation" {
  let modules = {
    "data/size": "(fn (count (A Size)) [(x A)] i32/T (method Size size x)) (impl Size bool/T (size width)) (fn/private width [(x bool/T)] i32/T (if x 1 0)) (trait Size (size [Self] i32/T))",
  }
  let source = @dx.read(
    "(import data/size) (+ (method size/Size size true) (size/count false))",
  )
  assert_true(@dx.compile_wat_with_modules(source, modules).contains("(call"))
}

///|
test "local import aliases distinguish libraries with the same basename" {
  let deps = {
    "one/n": "(fn answer [] i32/T 12)",
    "two/n": "(fn answer [] i32/T 30)",
  }
  let forms = @dx.read(
    "(import one/n :as left) (import two/n :as right) (+ (left/answer) (right/answer))",
  )
  let wat = @dx.compile_wat_with_modules(forms, deps)
  assert_true(wat.contains("(export \"one/n/answer\")"))
  assert_true(wat.contains("(export \"two/n/answer\")"))
}

///|
test "an indirect import cannot supply a source-level function name" {
  let modules = { "a": "(fn value [] i32/T 42)", "b": "(import a)" }
  let forms = @dx.read("(import b) (a/value)")
  let result = try {
    ignore(@dx.compile_wat_with_modules(forms, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(result == Some(@dx.MissingImport("a/value")))
}

///|
test "sequential bindings locate malformed entries before expansion" {
  let arity = "let/* expects a binding list and a body. Use (let/* [(name value)] body)"
  let entry = "let/* entry expects a binding and a value. Use (name value)"
  let binder = "expected a name, (name type) or a destructuring pattern in let/*"
  for
    (before, after, message) in [
      ("(", "let/*)", arity),
      ("(", "let/* [(x 1)])", arity),
      ("(let/* ", "42 0)", "let/* expects a binding list. Use [(name value)]"),
      ("(let/* [(x 1) ", "(y)] x)", entry),
      ("(let/* [(x 1) ", "(y 2 3)] x)", entry),
      ("(let/* (list (x 1) ", "42) x)", entry),
      ("(let/* [", "() (42 1)] 0)", entry),
      ("(let/* [(x 1) (", ":x 2) (y)] x)", binder),
      ("(let/* (list (x 1) (", "42 2)) x)", binder),
      ("(let/* [(x 1)] (let/* [(x 1) ; comment", "(y)] x))", entry),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "dep" else { raise @dx.UnknownModule(name) }
      "(fn f [] i32/T\r\n  " + before + "\r\n    " + after + ")"
    }
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.InvalidPatternAt("dep", 3, 5, message)),
      msg=after,
    )
  }
  for
    (source, expected) in [
      ("(let/* 0)", @dx.WrongArity("let/*", 2)),
      ("(let/* [(x)] 0)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "sequential bindings have the same lexical scopes as nested let" {
  let sequential = @dx.read("(let/* [(x 20) (x (+ x 2)) (y (- x 2))] (+ x y))")
  let nested = @dx.read("(let x 20 (let x (+ x 2) (let y (- x 2) (+ x y))))")
  assert_eq(@dx.compile_wat(sequential), @dx.compile_wat(nested))
}

///|
test "two modules and the root can each declare the same global name" {
  let modules = { "a": "(global size i32/T 19)", "b": "(global size i32/T 23)" }
  let root = @dx.read(
    "(import a) (import b :as other) (global size i32/T (+ (global/get a/size) (global/get other/size))) (fn answer [] i32/T (global/get size))",
  )
  let wat = @dx.compile_wat_with_modules(root, modules)
  assert_true(wat.contains("(i32.add (global.get 0) (global.get 1))"))
  assert_true(wat.contains("(global.get 2)"))
}

///|
test "a package cannot capture an undeclared global from its importer" {
  let modules = { "dep": "(fn read [] i32/T (global/get seed))" }
  let root = @dx.read("(import dep) (global seed i32/T 42)")
  let err = try {
    ignore(@dx.compile_wat_with_modules(root, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.UnknownGlobal("dep/seed")))
}

///|
test "package host bindings preserve ABI labels and share the function namespace" {
  let modules = {
    "devices.v2/clock": "(import/fn ticks \"env\" \"now\" [] i32/T)",
  }
  let root = @dx.read(
    "(import devices.v2/clock :as time) (export \"read\" time/ticks)",
  )
  let wat = @dx.compile_wat_with_modules(root, modules)
  assert_true(wat.contains("(import \"env\" \"now\" (func"))
  assert_true(wat.contains("(export \"read\" (func 0))"))
}

///|
test "table copy resolves both package names independently" {
  let modules = {
    "a.v1/lib": "(table t funcref 1)",
    "b/lib": "(table t funcref 1)",
  }
  let root = @dx.read(
    "(import a.v1/lib :as a) (import b/lib :as b) (fn copy [] unit/T (table/copy b/t a/t 0 0 1))",
  )
  let wat = @dx.compile_wat_with_modules(root, modules)
  assert_true(wat.contains("table.copy 1 0"))
}

///|
test "memory and data resources require their own direct source import" {
  let modules = {
    "v1/blob": "(memory heap 1) (passive-data seed [42])",
    "bridge": "(import v1/blob)",
  }
  for
    entry in [
      ("(memory/size v1/blob/heap)", "heap"),
      ("(data/drop v1/blob/seed)", "seed"),
    ] {
    let (body, name) = entry
    let forms = @dx.read("(import bridge) " + body)
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.MissingImport("v1/blob/" + name)))
  }
}

///|
test "constructor context specializes the same nominal type as explicit arguments" {
  let prelude = "(import std/option :as o) (import std/pair :as p) "
  let contextual = "(fn (wrap A) [(x A) (b bool/T)] (p/T (o/T A) bool/T) (let/* [(flag b)] (do flag (new p/T (if flag (variant o/T Some x) (variant o/T None)) flag)))) (fn read [] i32/T (o/value-or (get (wrap 42 true) first) 0))"
  let explicit = contextual
    .replace_all(old="new p/T ", new="new (p/T (o/T A) bool/T) ")
    .replace_all(old="variant o/T ", new="variant (o/T A) ")
  assert_eq(
    @dx.compile_wat(@dx.read(prelude + contextual)),
    @dx.compile_wat(@dx.read(prelude + explicit)),
  )
}

///|
test "constructor inference respects payloads, opacity and the nearest result boundary" {
  let modules = { "lib": "(struct/opaque (Box A) [(x A)])" }
  for
    entry in [
      (
        "(import std/option) (fn bad [] (option/T bool/T) (variant option/T Some 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(import std/option) (fn bad [] (option/T i32/T) (let x (variant option/T None) x))",
        @dx.CannotInfer("Item"),
      ),
      (
        "(import lib) (fn bad [] (lib/Box i32/T) (new lib/Box 42))",
        @dx.OpaqueRecord("lib/Box"),
      ),
      (
        "(enum (A T) (Same)) (enum (B T) (Same)) (fn bad [] (B i32/T) (variant A Same))",
        @dx.CannotInfer("T"),
      ),
    ] {
    let (source, expected) = entry
    let forms = @dx.read(source)
    let outcome = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      error => Some(error)
    }
    assert_true(outcome == Some(expected), msg=source)
  }
}

///|
test "constructor payloads determine nominal arguments in source order" {
  let source =
    #|(import std/option :as o)
    #|(struct (Entry A) [(item A) (prior (o/T A))])
    #|(fn (pick B) [(missing (o/T bool/T)) (value B)] B value)
    #|(fn run [] i32/T
    #|  (let entry (new Entry (variant o/T Some 42) (variant o/T None))
    #|    (o/value-or (pick (variant o/T None) (get entry item)) 0)))
  let explicit = source
    .replace_all(old="new Entry ", new="new (Entry (o/T i32/T)) ")
    .replace_all(old="variant o/T Some", new="variant (o/T i32/T) Some")
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "constructor payload inference rejects conflicting, absent and inaccessible types" {
  let modules = { "pkg": "(struct/opaque (T A) [(item A)])" }
  for
    (source, expected) in [
      (
        "(enum (T A) (Pair A A)) (fn run [] i32/T (let v (variant T Pair 1 true) 0))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(struct (T A B) [(x A)]) (fn run [] i32/T (let v (new T 1) 0))",
        @dx.CannotInfer("B"),
      ),
      (
        "(import std/result) (fn run [] i32/T (let v (variant result/T Ok 1) 0))",
        @dx.CannotInfer("E"),
      ),
      (
        "(import pkg) (fn run [] i32/T (let v (new pkg/T 1) 0))",
        @dx.OpaqueRecord("pkg/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "generic calls infer from nested nominal and function result types" {
  let source =
    #|(import std/list :as l)
    #|(fn (identity T) [(x T)] T x)
    #|(fn (factory U) [] (-> U U) (lambda [(x U)] U x))
    #|(fn (wrap V) [] (l/T V) (identity (l/empty)))
    #|(fn numbers [] (l/T i64/T) (wrap))
    #|(fn callback [] (-> bool/T bool/T) (factory))
  let explicit = source
    .replace_all(
      old="(identity (l/empty))",
      new="((identity (l/T V)) ((l/empty V)))",
    )
    .replace_all(old="(wrap))", new="((wrap i64/T)))")
    .replace_all(old="(factory))", new="((factory bool/T)))")
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "result-directed calls enforce operand constraints and trait bounds" {
  let prefix =
    #|(trait Eq (eq [Self Self] bool/T))
    #|(fn int-eq [(a i32/T) (b i32/T)] bool/T (= a b))
    #|(impl Eq i32/T (eq int-eq))
    #|(enum (Opt A) (None) (Some A))
    #|(fn (empty (A Eq)) [] (Opt A) (variant Opt None))
    #|(fn (same A) [(x A)] A x)
  ignore(@dx.compile_wat(@dx.read(prefix + "(fn ok [] (Opt i32/T) (empty))")))
  for
    (body, expected) in [
      ("(fn failed [] (Opt bool/T) (empty))", @dx.MissingImpl("Eq", "bool/T")),
      ("(fn failed [] bool/T (same 1))", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(fn failed [] bool/T (let unknown (empty) true))", @dx.CannotInfer("A")),
    ] {
    let forms = @dx.read(prefix + body)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "typed bindings resolve imported and private types and erase to ordinary locals" {
  let modules = {
    "demo/items": "(struct/private Box [(item i32/T)]) (fn item [] i32/T (let (box Box) (new Box 40) (get box item)))",
  }
  let source =
    #|(import std/list :as seq)
    #|(import std/pair)
    #|(import demo/items)
    #|(fn (keep A) [(x A)] A (let (y A) x y))
    #|(fn value [] i32/T
    #|  (let/* [((xs (seq/T i64/T)) (seq/empty))
    #|          ((x i32/T) (items/item))
    #|          ([x y] (pair/make (keep x) 2))]
    #|    (+ x y)))
  let inferred = source
    .replace_all(old="(y A) x y", new="y x y")
    .replace_all(
      old="((xs (seq/T i64/T)) (seq/empty))",
      new="(xs ((seq/empty i64/T)))",
    )
    .replace_all(old="((x i32/T) (items/item))", new="(x (items/item))")
  assert_eq(
    @dx.compile_wat_with_modules(@dx.read(source), modules),
    @dx.compile_wat_with_modules(@dx.read(inferred), modules),
  )
}

///|
test "typed bindings check an initializer before shadowing and check unreachable bodies" {
  for
    (source, expected) in [
      ("(let (x i32/T) true 0)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(let/* [((x Missing) 1)] 0)", @dx.UnknownType("Missing")),
      ("(let (x i32/T) x 0)", @dx.UnknownExpression),
      (
        "(fn f [] i32/T (let (x bool/T) (return 42) (+ x 1)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "type ascription guides inference and erases before Wasm emission" {
  let modules = {
    "app/box": "(struct/private (Hidden A) [(value A)]) (fn (box-value A) [(x A)] A (get (as (Hidden A) (new Hidden x)) value))",
  }
  let source =
    #|(import app/box :as b)
    #|(import std/list :as l)
    #|(fn (id A) [(x A)] A (as A x))
    #|(fn empty [] (l/T i32/T) (let items (id (as (l/T i32/T) (l/empty))) items))
    #|(fn use [(x i64/T)] i64/T (as i64/T (b/box-value x)))
  let explicit = source
    .replace_all(old="(as A x)", new="x")
    .replace_all(old="(as (l/T i32/T) (l/empty))", new="((l/empty i32/T))")
    .replace_all(old="(as i64/T (b/box-value x))", new="(b/box-value x)")
  assert_eq(
    @dx.compile_wat_with_modules(@dx.read(source), modules),
    @dx.compile_wat_with_modules(@dx.read(explicit), modules),
  )
}

///|
test "type ascription checks source types, arity, and unreachable code" {
  for
    (source, expected) in [
      (
        "(fn bad [(f funcref)] (FnRef i32/T) (as (FnRef i32/T) f))",
        @dx.TypeMismatch("(FnRef i32/T)", "funcref"),
      ),
      (
        "(fn bad [(f funcref)] non-null-funcref (as non-null-funcref f))",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
      ("(as bool/T 1)", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(as Unknown 1)", @dx.UnknownType("Unknown")),
      ("(as i32/T)", @dx.WrongArity("as", 2)),
      ("(as i32/T 1 2)", @dx.WrongArity("as", 2)),
      ("(fn as [] i32/T 0)", @dx.InvalidName("as")),
      (
        "(fn run [] i32/T (let x (as i64/T (return 42)) (+ x 1)))",
        @dx.TypeMismatch("i32/T", "i64/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "type ascriptions preserve the constant expression grammar" {
  let source =
    #|(global seed i32/T (as i32/T (+ (as i32/T 2) 3)))
    #|(global ptr funcref (as funcref (ref/null-func)))
    #|(memory heap 1)
    #|(data heap (as i32/T (+ (global/get seed) (as i32/T 1))) [42])
  let explicit =
    #|(global seed i32/T (+ 2 3))
    #|(global ptr funcref (ref/null-func))
    #|(memory heap 1)
    #|(data heap (+ (global/get seed) 1) [42])
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
  for
    (source, expected) in [
      ("(global n i32/T (as i64/T 1))", @dx.TypeMismatch("i32/T", "i64/T")),
      ("(memory heap 1) (data heap (as i32/T -1) [42])", @dx.InvalidData),
      ("(global n i32/T (+ (as i32/T (i32/div 4 2)) 1))", @dx.InvalidGlobal),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "contextual lambdas share code with annotated callbacks and nested closures" {
  let source =
    #|(import std/list :as l)
    #|(fn mapped [(xs (l/T i32/T)) (offset i32/T)] (l/T i32/T)
    #|  (l/map xs (lambda [x] (+ x offset))))
    #|(fn make [(offset i32/T)] (-> i32/T (-> i32/T))
    #|  (lambda [x] (lambda [] (return (+ x offset)))))
    #|(fn apply-one [] i32/T
    #|  (apply (as (-> i32/T i32/T) (lambda [x] (+ x 1))) 41))
  let explicit = source
    .replace_all(
      old="(lambda [x] (+ x offset))",
      new="(lambda [(x i32/T)] i32/T (+ x offset))",
    )
    .replace_all(
      old="(lambda [x] (lambda []",
      new="(lambda [(x i32/T)] (-> i32/T) (lambda [] i32/T",
    )
    .replace_all(
      old="(lambda [x] (+ x 1))",
      new="(lambda [(x i32/T)] i32/T (+ x 1))",
    )
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "contextual lambda diagnostics check arity, binder names and source types" {
  for
    (source, expected) in [
      ("(lambda [x] x)", @dx.CannotInfer("x")),
      ("(lambda [] (trap))", @dx.CannotInfer("lambda result")),
      ("(as (-> bool/T bool/T) (lambda [] true))", @dx.WrongArity("lambda", 1)),
      ("(as (-> i32/T i32/T i32/T) (lambda [x x] x))", @dx.DuplicateName("x")),
      (
        "(as (-> bool/T i32/T) (lambda [x] x))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(as (-> i32/T i32/T) (lambda [(x bool/T)] 1))",
        @dx.TypeMismatch("(-> i32/T i32/T)", "(-> bool/T i32/T)"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "standalone closures infer explicit returns and fallthrough including generic types" {
  let source =
    #|(fn (choose A) [(x A) (flag bool/T)] A
    #|  (let f (lambda [(y A)] (if flag (return x) y))
    #|    (apply f x)))
    #|(fn outer [] i64/T
    #|  (let/* [(factory (lambda [] (lambda [] (return (i64/literal "42")))))
    #|    (f (apply factory))]
    #|    (choose (apply f) false)))
  let explicit = source
    .replace_all(old="(lambda [(y A)] (if", new="(lambda [(y A)] A (if")
    .replace_all(
      old="(lambda [] (lambda []",
      new="(lambda [] (-> i64/T) (lambda [] i64/T",
    )
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "inferred closures reject conflicting results and require evidence for a result type" {
  for
    (source, expected) in [
      (
        "(lambda [(x bool/T)] (if x (return 1) false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(lambda [(x bool/T)] (if x (return 1) (return false)))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(lambda [] (return (trap)))", @dx.CannotInfer("lambda result")),
      (
        "(lambda [] (do (lambda [] (return true)) (trap)))",
        @dx.CannotInfer("lambda result"),
      ),
      ("(lambda [] (raise 1))", @dx.CannotInfer("lambda result")),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "partially known callback signatures specialize the call and constructor" {
  let source =
    #|(import std/list)
    #|(import std/option)
    #|(struct (Mapper A B) [(seed A) (map (-> A B))])
    #|(fn test [(items (list/T i32/T))] bool/T
    #|  (let/* [(greater (new Mapper 0 (lambda [x] (> x 0))))
    #|    (flags (list/map items (lambda [n] (apply (get greater map) n))))]
    #|    (option/value-or (list/head flags) false)))
  let explicit = source
    .replace_all(old="(lambda [x]", new="(lambda [(x i32/T)] bool/T")
    .replace_all(old="(lambda [n]", new="(lambda [(n i32/T)] bool/T")
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "partial callback input types preserve arity, operand and trait checks" {
  let prefix =
    #|(trait Positive (positive [Self] bool/T))
    #|(fn (convert A (B Positive)) [(x A) (f (-> A B))] B (apply f x))
    #|(fn (binary A B) [(f (-> A B))] unit/T ())
  for
    (source, expected) in [
      (
        "(fn f [] unit/T (let y (convert 1 (lambda [x] (> x 0))) ()))",
        @dx.MissingImpl("Positive", "bool/T"),
      ),
      (
        "(fn f [] unit/T (let y (convert 1 (lambda [x y] 42)) ()))",
        @dx.WrongArity("lambda", 1),
      ),
      (
        "(fn f [] unit/T (let y (convert 1 (lambda [x] (if x 1 2))) ()))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      ("(fn f [] unit/T (binary (lambda [x] 1)))", @dx.CannotInfer("x")),
    ] {
    let forms = @dx.read(prefix + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "i64 ranges preserve exact bounds and diagnose coverage at the signed limits" {
  let prefix = "(fn f [(x i64/T)] i32/T (match x "
  let low = "(i64/literal \"-9223372036854775808\")"
  let high = "(i64/literal \"9223372036854775807\")"
  let first = "(i64/literal \"9007199254740992\")"
  let second = "(i64/literal \"9007199254740993\")"
  let range = fn(a, b) { "(:range " + a + " " + b + ")" }
  let wat = @dx.compile_wat(
    @dx.read(prefix + "(" + range(first, second) + " 1) (_ 0)))"),
  )
  assert_true(wat.contains("(i64.ge_s"))
  assert_true(wat.contains("(i64.le_s"))
  let full = @dx.compile_wat(
    @dx.read(prefix + "(" + range(low, high) + " 1)))"),
  )
  assert_true(full.length() < 500)
  for
    (arms, expected) in [
      ("(" + range(second, first) + " 1) (_ 0)", @dx.InvalidPattern),
      ("(" + range("0", high) + " 1) (_ 0)", @dx.InvalidPattern),
      (
        "(" + range(low, "(i64/literal \"9223372036854775808\")") + " 1) (_ 0)",
        @dx.InvalidI64Literal,
      ),
      (
        "(" + range(low, first) + " 1) (" + range(second, high) + " 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("(" + range(low, high) + " :when true 0)", @dx.MissingCase("i64/T", "_")),
      (
        "(" + range(first, second) + " 1) (" + second + " 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      (
        "(" + range(low, first) + " 1) (" + high + " 2)",
        @dx.MissingCase("i64/T", "_"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "inclusive i32 ranges track uncovered intervals without expanding them" {
  let prefix = "(fn classify [(n i32/T)] i32/T (match n "
  let full = @dx.compile_wat(
    @dx.read(prefix + "((:range -2147483648 2147483647) 1)))"),
  )
  assert_false(full.contains("br_table"))
  assert_true(full.length() < 500)
  for
    (arms, expected) in [
      ("((:range 3 1) 3) (_ 0)", @dx.InvalidPattern),
      ("((:range 1) 3) (_ 0)", @dx.InvalidPattern),
      ("((:range 0 2147483648) 3) (_ 0)", @dx.ExpectedI32),
      (
        "((:range -3 2) 1) ((:range 3 5) 2) ((:range -2 4) 3) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((:range 0 1) 1) (1 :when false 3) (_ 0)", @dx.UnreachablePattern),
      ("((:or (:range 2 3) 2) :when false 1) (_ 0)", @dx.UnreachablePattern),
      (
        "((:range -2147483648 -1) 1) ((:range 1 2147483647) 2)",
        @dx.MissingCase("i32/T", "_"),
      ),
      (
        "((:range -2147483648 2147483647) :when true 1)",
        @dx.MissingCase("i32/T", "_"),
      ),
      ("((:range -2147483648 2147483647) 1) (_ 2)", @dx.UnreachablePattern),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "dense i32 matches dispatch by label, with holes routed to the wildcard" {
  let wat = @dx.compile_wat(
    @dx.read("(fn run [(n i32/T)] i32/T (match n (2 12) (-1 9) (0 10) (_ 42)))"),
  )
  assert_true(
    wat.contains("(br_table 1 2 3 0 3 (i32.sub (local.get 0) (i32.const -1)))"),
  )
  assert_false(wat.contains("i32.eq"))
  let sparse = @dx.compile_wat(
    @dx.read(
      "(fn run [(n i32/T)] i32/T (match n (-2147483648 0) (0 1) (2147483647 2) (_ 3)))",
    ),
  )
  assert_false(sparse.contains("br_table"))
  assert_true(sparse.contains("i32.eq"))
}

///|
test "i32 alternatives share a dispatch target and check each literal for coverage" {
  let prefix = "(fn run [(n i32/T)] i32/T (match n "
  let wat = @dx.compile_wat(
    @dx.read(prefix + "((:or -2 0 1) 10) ((:or 2 3) 20) (_ 30)))"),
  )
  assert_true(wat.contains("(br_table 0 2 0 0 1 1 2 "))
  for
    (arms, expected) in [
      ("((:or -0 0) 1) (_ 2)", @dx.UnreachablePattern),
      ("((:or 1 2) 1) (2 :when true 2) (_ 3)", @dx.UnreachablePattern),
      ("((:or 1 1) :when false 2) (_ 3)", @dx.UnreachablePattern),
      ("((:or 0 1) 2)", @dx.MissingCase("i32/T", "_")),
      ("((:or 1) 0) (_ 1)", @dx.InvalidPattern),
      ("((:or 1 _) 0) (_ 1)", @dx.InvalidPattern),
      ("((:or 1 2147483648) 0) (_ 1)", @dx.ExpectedI32),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "dense match arms preserve tail calls and contextual result types" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(import std/option) (fn/private item [(n i32/T)] (option/T i32/T) (variant option/T Some n)) (fn run [(n i32/T)] (option/T i32/T) (match n (0 (item 42)) (1 (return (variant option/T None))) (2 (variant option/T Some n)) (_ (item 0))))",
    ),
  )
  assert_true(wat.contains("(br_table 0 1 2 3 (local.get 0))"))
  assert_true(wat.contains("(br 3 (return_call"))
}

///|
test "flat enum match uses constructor tag order and keeps nested matches ordered" {
  let decl = "(enum E (A i32/T) (B) (C i32/T) (D)) "
  let flat = @dx.compile_wat(
    @dx.read(
      decl +
      "(fn run [(e E)] i32/T (match e ((C x) x) ((D) 4) ((A x) x) (_ 2)))",
    ),
  )
  assert_true(flat.contains("(br_table 2 3 0 1 3 (struct.get $e0 0"))
  assert_false(flat.contains("i32.eq"))
  let exhaustive = @dx.compile_wat(
    @dx.read(
      decl +
      "(fn run [(e E)] i32/T (match e ((C x) x) ((D) 4) ((A x) x) ((B) 2)))",
    ),
  )
  assert_true(exhaustive.contains("(br_table 2 3 0 1 4 "))
  let nested = @dx.compile_wat(
    @dx.read(
      "(enum E (A) (B) (C) (Child E)) (fn run [(e E)] i32/T (match e ((A) 1) ((B) 2) ((Child (C)) 3) (_ 0)))",
    ),
  )
  assert_false(nested.contains("br_table"))
}

///|
test "flat enum dispatch checks missing, duplicate and unreachable arms" {
  let decl = "(enum E (A) (B) (C) (D)) (fn run [(e E)] i32/T (match e "
  for
    (arms, expected) in [
      ("((C) 1) ((B) 2) ((A) 3)", @dx.MissingCase("E", "D")),
      ("((C) 1) ((B) 2) ((C) 3) (_ 4)", @dx.UnreachablePattern),
      ("((C) 1) ((B) 2) ((A) 3) ((D) 4) (_ 5)", @dx.UnreachablePattern),
    ] {
    let forms = @dx.read(decl + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "default arrays lower to a typed allocation with a single length operand" {
  for
    element in [
      "i32/T", "i64/T", "f32/T", "f64/T", "bool/T", "unit/T", "funcref",
    ] {
    let source = "(fn make [(n i32/T)] (array/T " +
      element +
      ") (array/new-default " +
      element +
      " n))"
    let wat = @dx.compile_wat(@dx.read(source))
    assert_true(wat.contains("(array.new_default $a0 (local.get 0))"))
  }
}

///|
test "default arrays reject non-null elements and unconstrained type parameters" {
  for
    (source, expected) in [
      ("(array/new-default text/T 0)", @dx.NonDefaultableElement("text/T")),
      (
        "(array/new-default (array/T i32/T) 2)",
        @dx.NonDefaultableElement("(array/T i32/T)"),
      ),
      (
        "(array/new-default (-> i32/T) 1)",
        @dx.NonDefaultableElement("(-> i32/T)"),
      ),
      (
        "(fn (make T) [] (array/T T) (array/new-default T 0))",
        @dx.NonDefaultableElement("T"),
      ),
      ("(array/new-default Missing 0)", @dx.UnknownType("Missing")),
      ("(array/new-default i64/T true)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(array/new-default i32/T)", @dx.WrongArity("array/new-default", 2)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "packed byte operations resolve local and directly imported passive segments" {
  let modules = {
    "pkg/blobs": "(passive-data seed [5]) (fn local [] byte-array/T (byte-array/from-data seed 0 1))",
  }
  let forms = @dx.read(
    "(import pkg/blobs :as blobs) (passive-data seed [7]) (fn make [] byte-array/T (let b (blobs/local) (do (byte-array/init-data seed b 0 0 1) b))) (fn external [] byte-array/T (byte-array/from-data blobs/seed 0 1))",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("array.new_data $bytes $userData"))
  assert_true(wat.contains("array.init_data $bytes $userData"))
  assert_false(wat.contains("(memory "))
}

///|
test "packed byte data operations validate immediate names, arity, offsets and destination" {
  let modules = {
    "pkg/blobs": "(passive-data seed [5])",
    "bridge": "(import pkg/blobs)",
  }
  for
    (source, expected) in [
      ("(byte-array/from-data absent 0 0)", @dx.UnknownData("absent")),
      ("(byte-array/from-data 0 0 0)", @dx.InvalidData),
      ("(byte-array/from-data s 0)", @dx.WrongArity("byte-array/from-data", 3)),
      (
        "(passive-data s [0]) (fn f [] byte-array/T (byte-array/from-data s true 1))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(passive-data s [0]) (fn f [] unit/T (byte-array/init-data s 0 0 0 0))",
        @dx.TypeMismatch("byte-array/T", "i32/T"),
      ),
      (
        "(import bridge) (fn f [] byte-array/T (byte-array/from-data pkg/blobs/seed 0 0))",
        @dx.MissingImport("pkg/blobs/seed"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "numeric arrays load passive data using their element layout and direct module alias" {
  let modules = { "app/words": "(passive-data seed [1 2 3 4 5 6 7 8])" }
  for width in ["i32", "i64", "f32", "f64", "v128"] {
    let forms = @dx.read(
      "(import app/words :as w) (fn load [(n i32/T)] (array/T " +
      width +
      "/T) (array/from-data " +
      width +
      "/T w/seed 0 n)) (fn fill [(xs (array/T " +
      width +
      "/T))] unit/T (array/init-data w/seed xs 0 0 1))",
    )
    let wat = @dx.compile_wat_with_modules(forms, modules)
    assert_true(wat.contains("(array (mut " + width + "))"))
    assert_true(wat.contains("array.new_data $a0 $userData0"))
    assert_true(wat.contains("array.init_data $a0 $userData0"))
  }
}

///|
test "numeric data arrays reject invalid source types, segment names and counts" {
  for
    (body, expected) in [
      (
        "(array/from-data bool/T seed 0 1)",
        @dx.ExpectedNumericElement("bool/T"),
      ),
      (
        "(array/from-data unit/T seed 0 1)",
        @dx.ExpectedNumericElement("unit/T"),
      ),
      (
        "(array/from-data funcref seed 0 1)",
        @dx.ExpectedNumericElement("funcref"),
      ),
      ("(array/from-data Missing seed 0 1)", @dx.UnknownType("Missing")),
      ("(array/from-data i32/T absent 0 1)", @dx.UnknownData("absent")),
      (
        "(array/from-data i32/T seed 0 true)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(array/from-data i32/T seed 0)", @dx.WrongArity("array/from-data", 4)),
    ] {
    let forms = @dx.read(
      "(passive-data seed []) (fn f [] unit/T (do " + body + " ()))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "numeric data initialization infers destination layout and checks operands after an exit" {
  let prefix = "(passive-data seed []) (fn run [] unit/T "
  for
    (body, expected) in [
      ("(array/init-data seed 0 0 0 1)", @dx.ExpectedArray("i32/T")),
      (
        "(array/init-data seed (array/new-default bool/T 1) 0 0 1)",
        @dx.ExpectedNumericElement("bool/T"),
      ),
      (
        "(array/init-data seed (return ()) 0 true 1)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(array/init-data seed 0)", @dx.WrongArity("array/init-data", 5)),
    ] {
    let forms = @dx.read(prefix + body + ")")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "element arrays widen entries only on an explicitly typed fresh allocation" {
  let modules = {
    "app/hooks": "(fn/private first [] i32/T 42) (type/alias Slot funcref) (passive-elements hooks [first])",
  }
  let forms = @dx.read(
    "(import app/hooks :as h) (fn make [] (array/T funcref) (array/from-elements h/Slot h/hooks 0 1))",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("(array (mut funcref))"))
  assert_true(wat.contains("array.new_elem"))
  let bad = @dx.read(
    "(passive-elements hooks [(ref/null-func)]) (fn bad [] (array/T non-null-funcref) (array/from-elements non-null-funcref hooks 0 0))",
  )
  let error = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("non-null-funcref", "funcref")))
}

///|
test "element arrays resolve aliases and mix null and private function entries" {
  let modules = {
    "app/hooks": "(fn/private first [] i32/T 42) (passive-elements hooks [(ref/null-func) first])",
  }
  let forms = @dx.read(
    "(import app/hooks :as h) (fn make [] (array/T funcref) (array/from-elements h/hooks 0 2)) (fn patch [(a (array/T funcref))] unit/T (array/init-elements h/hooks a 0 1 1))",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(
    wat.contains("(elem $segment0 funcref (ref.null func) (ref.func "),
  )
  assert_true(wat.contains("array.new_elem $a0 $segment0"))
  assert_true(wat.contains("array.init_elem $a0 $segment0"))
  assert_false(wat.contains("(table "))
}

///|
test "element arrays reject invalid segments, entry expressions and destination types" {
  for
    (source, expected) in [
      ("(array/from-elements missing 0 0)", @dx.UnknownElements("missing")),
      ("(array/from-elements 1 0 0)", @dx.InvalidElements),
      ("(array/init-elements s 0 0)", @dx.WrongArity("array/init-elements", 5)),
      (
        "(passive-elements s []) (fn f [] unit/T (array/init-elements s (array/literal i32/T) 0 0 0))",
        @dx.TypeMismatch("i32/T", "non-null-funcref"),
      ),
      (
        "(passive-elements s [(ref/null-func 0)]) (fn f [] unit/T ())",
        @dx.InvalidElements,
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "array initialization and mapping infer distinct non-null element types" {
  let source =
    #|(import std/array :as a)
    #|(struct Box [(value i32/T)])
    #|(fn run [] bool/T
    #|  (let/* [(boxes (a/init 3 (lambda [i] (new Box i))))
    #|    (flags (a/map boxes (lambda [box] (> (get box value) 0))))]
    #|    (array/get flags 1)))
  let explicit = source
    .replace_all(old="(a/init 3", new="((a/init Box) 3")
    .replace_all(old="(a/map boxes", new="((a/map Box bool/T) boxes")
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "array fold and find infer the accumulator and option types through module aliases" {
  let source =
    #|(import std/array :as a)
    #|(import std/option :as o)
    #|(fn score [(items (array/T i32/T))] i64/T
    #|  (let value (o/value-or (a/find items (lambda [x] (> x 0))) 0)
    #|    (a/fold items (i64/from-i32 value) (lambda [total n] (i64/+ total (i64/from-i32 n))))))
  let explicit = source
    .replace_all(old="(a/find items", new="((a/find i32/T) items")
    .replace_all(old="(a/fold items", new="((a/fold i32/T i64/T) items")
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "loop labels resolve lexically and keep generated Wasm identifiers independent of spelling" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn f [(c bool/T)] unit/T (while :outer/path c (while :inner c (if c (break :outer/path) (continue :inner)))))",
    ),
  )
  assert_true(wat.contains("(br $break1)"))
  assert_true(wat.contains("(br $continue2)"))
  assert_false(wat.contains("outer/path"))
}

///|
test "labels are visible only in the loop body and never cross a lambda" {
  for
    (source, expected) in [
      ("(while :out (do (break :out) true) ())", @dx.UnknownLoopLabel("out")),
      (
        "(while :out true (apply (lambda [] unit/T (continue :out))))",
        @dx.UnknownLoopLabel("out"),
      ),
      (
        "(do (while :first false ()) (while :other true (break :first)))",
        @dx.UnknownLoopLabel("first"),
      ),
      ("(while name true ())", @dx.InvalidLoopLabel),
      ("(while :outer true (break :outer 1))", @dx.WrongArity("break", 1)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "typed blocks supply nominal result context to leaves and fallthrough" {
  let forms = @dx.read(
    "(import std/option :as o) (fn (choose A) [(x A) (flag bool/T)] (o/T A) (block :end (o/T A) (if flag (leave :end (variant o/T Some x)) (variant o/T None)))) (fn main [] i32/T (o/value-or (choose 42 true) 0))",
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(block $block1 (result (ref "))
  assert_true(wat.contains("(br $block1 "))
}

///|
test "named blocks check both exit paths and the nearest lexical target" {
  for
    (source, expected) in [
      ("(block :b i32/T true)", @dx.TypeMismatch("i32/T", "bool/T")),
      (
        "(block :b i32/T (if false (leave :b true) 1))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(block :b i32/T (block :b bool/T (leave :b 1)))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(block :b unit/T (apply (lambda [] unit/T (leave :b ()))))",
        @dx.UnknownBlockLabel("b"),
      ),
      ("(while :b true (leave :b 1))", @dx.UnknownBlockLabel("b")),
      ("(block b i32/T 42)", @dx.InvalidBlockLabel),
      ("(leave :b)", @dx.WrongArity("leave", 2)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "unannotated named blocks infer exits, fallthrough and nested nominal types" {
  let source =
    #|(import std/option :as o)
    #|(fn (pick A) [(x A) (b bool/T)] (o/T A)
    #|  (block :out (if b (leave :out (variant o/T None)) (variant o/T Some x))))
    #|(fn run [(b bool/T)] i64/T
    #|  (let v (block :out (if b
    #|    (block :inner (leave :out (i64/literal "42")))
    #|    (i64/literal "7"))) v))
  let explicit = source
    .replace_all(
      old="(block :out (if b (leave",
      new="(block :out (o/T A) (if b (leave",
    )
    .replace_all(
      old="(let v (block :out (if",
      new="(let v (block :out i64/T (if",
    )
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "inferred blocks check all value-producing exits and ignore diverging leave operands" {
  for
    (source, expected) in [
      (
        "(let v (block :b (if true (leave :b 1) true)) 0)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(let v (block :b (if true (leave :b true) (leave :b 1))) 0)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(import std/option) (fn f [] i32/T (let v (block :b (variant option/T None)) 0))",
        @dx.CannotInfer("Item"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
  ignore(
    @dx.compile_wat(
      @dx.read(
        "(fn f [] i64/T (block :b (leave :b (return (i64/literal \"7\")))))",
      ),
    ),
  )
}

///|
test "select specializes to the Wasm representation of its source result" {
  let source =
    #|(import std/option)
    #|(fn (choose T) [(a T) (b T) (flag bool/T)] T (select a b flag))
    #|(fn numeric [(a i64/T) (b i64/T)] i64/T (choose a b true))
    #|(fn reference [(a structref) (b (Nullable arrayref)) (flag bool/T)] (Nullable eq/T)
    #|  (select (ref/nullable (eq/of-ref a)) (eq/of-ref b) flag))
    #|(fn option [(b bool/T)] (option/T i32/T)
    #|  (select (variant option/T Some 42) (variant option/T None) b))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(
    wat.contains("(select (local.get 0) (local.get 1) (local.get 2))"),
  )
  assert_true(wat.contains("(select (result (ref $e"))
  assert_true(wat.contains("(select (result (ref null eq))"))
}

///|
test "select infers generic enum candidates from both payloads" {
  let prelude = "(import std/option :as o) (import std/result :as r) "
  for
    choices in [
      "(variant o/T None) (variant o/T Some 42)", "(variant o/T Some 42) (variant o/T None)",
    ] {
    ignore(
      @dx.compile_wat(
        @dx.read(
          prelude +
          "(fn f [] i32/T (match (select " +
          choices +
          " true) ((None) 0) ((Some x) x)))",
        ),
      ),
    )
  }
  for
    choices in [
      "(variant r/T Ok 42) (variant r/T Err false)", "(variant r/T Err false) (variant r/T Ok 42)",
    ] {
    ignore(
      @dx.compile_wat(
        @dx.read(
          prelude +
          "(fn f [] i32/T (match (select " +
          choices +
          " false) ((Ok x) x) ((Err e) (if e 1 2))))",
        ),
      ),
    )
  }
  let custom =
    #|(enum (Entry K V) (Key K) (Value V))
    #|(fn (choose K V) [(key K) (other (Entry K V)) (flag bool/T)] K
    #|  (match (select (variant Entry Key key) other flag)
    #|    ((Key k) k)
    #|    ((Value _) key)))
    #|(fn pick [(flag bool/T)] i32/T
    #|  (choose 5 (variant (Entry i32/T bool/T) Value true) flag))
  ignore(@dx.compile_wat(@dx.read(custom)))
  for
    (choices, expected) in [
      ("(variant o/T None) (variant o/T None)", @dx.CannotInfer("Item")),
      (
        "(variant r/T Ok 42) (variant (r/T bool/T text/T) Err \"no\")",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(
      prelude + "(fn f [] i32/T (let x (select " + choices + " true) 0))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=choices)
  }
}

///|
test "conditional leaves infer a shared enum application" {
  let imports = "(import std/option :as o) (import std/result :as r) "
  for tag in ["if", "if/likely", "if/unlikely"] {
    for
      choices in [
        "(variant o/T None) (variant o/T Some 42)", "(variant o/T Some 42) (variant o/T None)",
        "(if flag (variant o/T None) (variant o/T None)) (variant o/T Some 42)",
      ] {
      let forms = @dx.read(
        imports +
        "(fn f [(flag bool/T)] i32/T (match (" +
        tag +
        " flag " +
        choices +
        ") ((Some n) n) ((None) 0)))",
      )
      ignore(@dx.compile_wat(forms))
    }
  }
  let forms = @dx.read(
    imports +
    "(fn f [(v (r/T i32/T bool/T))] i32/T (match (if true (variant r/T Err false) v) ((Ok n) n) ((Err _) 0)))",
  )
  ignore(@dx.compile_wat(forms))
  for
    (choices, expected) in [
      ("(variant o/T None) (variant o/T None)", @dx.CannotInfer("Item")),
      (
        "(variant r/T Ok 1) (variant (r/T bool/T bool/T) Err false)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(
      imports + "(fn f [] i32/T (let x (if true " + choices + ") 0))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=choices)
  }
}

///|
test "match arms share enum arguments across guards, local bindings and nested branches" {
  let prelude = "(import std/result :as r) (import std/option :as o) "
  let source =
    #|(fn f [(arg (o/T i32/T)) (b bool/T)] i32/T
    #|  (match
    #|    (match arg
    #|      ((Some x) :when (< 0 x) (let y (+ 1 x) (variant r/T Ok y)))
    #|      ((Some x) (if b (variant r/T Err b) (variant r/T Ok x)))
    #|      ((None) (variant r/T Err false)))
    #|    ((Ok n) n)
    #|    ((Err e) (if e 1 2))))
  ignore(@dx.compile_wat(@dx.read(prelude + source)))
  let nested =
    #|(fn f [(b bool/T)] i32/T
    #|  (match
    #|    (if b
    #|      (match b
    #|        (true (do 1 (variant o/T None)))
    #|        (false (let x 2 (variant o/T None))))
    #|      (variant o/T Some 42))
    #|    ((Some n) n)
    #|    ((None) 0)))
  ignore(@dx.compile_wat(@dx.read(prelude + nested)))
  for
    (arms, expected) in [
      (
        "(true (variant o/T None)) (false (variant o/T None))",
        @dx.CannotInfer("Item"),
      ),
      ("(true (variant o/T None))", @dx.MissingCase("bool/T", "false")),
      (
        "(true :when b (variant o/T None)) (false (variant o/T Some 42))",
        @dx.MissingCase("bool/T", "true"),
      ),
      (
        "(true (variant r/T Ok 1)) (false (variant (r/T bool/T bool/T) Err false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(
      prelude + "(fn f [(b bool/T)] i32/T (let x (match b " + arms + ") 0))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "sibling branch results infer generic factory calls" {
  let prelude =
    #|(import std/result :as r)
    #|(import std/option :as o)
    #|(type/alias (Outcome E A) (r/T A E))
    #|(fn (absent T) [] (o/T T) (variant o/T None))
    #|(fn (bad A E) [(e E)] (Outcome E A) (variant r/T Err e))
    #|(fn (good T E) [(x T)] (r/T T E) (variant r/T Ok x))
  for
    body in [
      "(if flag (absent) (variant o/T Some 42))", "(match flag (true (variant o/T Some 42)) (false (absent)))",
      "(select (absent) (variant o/T Some 42) flag)",
    ] {
    ignore(
      @dx.compile_wat(
        @dx.read(
          prelude +
          "(fn f [(flag bool/T)] i32/T (match " +
          body +
          " ((None) 0) ((Some x) x)))",
        ),
      ),
    )
  }
  for
    body in [
      "(if flag (bad false) (good 42))", "(match flag (false (good 42)) (true (bad false)))",
      "(select (bad false) (variant r/T Ok 42) flag)",
    ] {
    ignore(
      @dx.compile_wat(
        @dx.read(
          prelude +
          "(fn f [(flag bool/T)] i32/T (match " +
          body +
          " ((Ok x) x) ((Err e) (if e 1 2))))",
        ),
      ),
    )
  }
  let conflicting = @dx.read(
    prelude +
    "(fn f [] i32/T (let x (if true (bad false) (variant (r/T i32/T text/T) Ok 42)) 0))",
  )
  let error = try {
    ignore(@dx.compile_wat(conflicting))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("bool/T", "text/T")))
}

///|
test "record constructors obtain phantom arguments from sibling expressions" {
  let prelude = "(struct (Tagged V Tag) [(value V)]) "
  for
    body in [
      "(if flag (new Tagged 1) existing)", "(if flag existing (new Tagged 1))", "(match flag (true (new Tagged 2)) (false existing))",
      "(select (new Tagged 3) existing flag)",
    ] {
    let source = prelude +
      "(fn f [(flag bool/T) (existing (Tagged i32/T bool/T))] i32/T (get " +
      body +
      " value))"
    ignore(@dx.compile_wat(@dx.read(source)))
  }
  for
    (arms, expected) in [
      ("(new Tagged 1) (new Tagged 2)", @dx.CannotInfer("Tag")),
      (
        "(new (Tagged i32/T bool/T) 1) (new (Tagged i32/T text/T) 2)",
        @dx.TypeMismatch("bool/T", "text/T"),
      ),
      (
        "(new Tagged true) (new (Tagged i32/T bool/T) 0)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(
      prelude + "(fn f [] i32/T (let x (if true " + arms + ") 0))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "later generic call operands supply missing constructor and factory arguments" {
  let prelude =
    #|(import std/option :as o)
    #|(type/alias (Opt T) (o/T T))
    #|(fn (absent T) [] (Opt T) (variant o/T None))
    #|(fn (choose T) [(a (Opt T)) (b (o/T T))] (o/T T) a)
    #|(fn (narrow T) [(a (o/T T)) (b T)] T b)
  for
    body in [
      "(choose (absent) (variant o/T Some 42))", "(choose (variant o/T Some 42) (absent))",
      "(choose (variant o/T None) (variant o/T Some 42))", "(choose (choose (absent) (variant o/T None)) (variant o/T Some 42))",
    ] {
    ignore(
      @dx.compile_wat(
        @dx.read(
          prelude +
          "(fn f [] i32/T (match " +
          body +
          " ((Some x) x) ((None) 0)))",
        ),
      ),
    )
  }
  ignore(
    @dx.compile_wat(
      @dx.read(prelude + "(fn f [] bool/T (= (narrow (absent) 42) 42))"),
    ),
  )
  let source = prelude +
    "\n(fn f [] i32/T (let x (choose (absent) (absent)) 0))"
  let err = try {
    ignore(
      @dx.compile_source_with_loader(source, name => {
        raise @dx.UnknownModule(name)
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.CannotInferTypeArgumentAt("", 6, 32, "absent", "T")))
  let conflict = @dx.read(
    "(import std/result :as r) (fn (both A E) [(l (r/T A E)) (r (r/T A E))] i32/T 0) " +
    "(fn f [] i32/T (both (variant r/T Ok 7) (variant (r/T bool/T text/T) Err \"no\")))",
  )
  let mismatch = try {
    ignore(@dx.compile_wat(conflict))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(mismatch, Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "later arguments determine bare and destructured lambda parameters" {
  let source =
    #|(import std/pair :as p)
    #|(type/alias (Mapper T U) (-> T U))
    #|(fn (invoke T U) [(f (Mapper T U)) (v T)] U (f v))
    #|(fn answer [] i32/T (invoke (lambda [x] (+ x 1)) 41))
    #|(fn unpack [(bias i32/T)] i32/T
    #|  (invoke (lambda [[a b]] (+ bias (+ a b))) (p/make 19 20)))
    #|(fn (choose T) [(left T) (right T)] T left)
    #|(fn same-signature [] i32/T
    #|  (apply (choose (lambda [x] (+ 1 x)) (lambda [(x i32/T)] x)) 41))
    #|(fn inferred [] bool/T (let value (invoke (lambda [x] (= x 41)) 41) value))
  ignore(@dx.compile_wat(@dx.read(source)))
  for
    (source, expected) in [
      (
        "(fn (consumer T) [(f (-> T i32/T))] unit/T ()) (fn f [] unit/T (consumer (lambda [x] 42)))",
        @dx.CannotInfer("x"),
      ),
      (
        "(fn (invoke T) [(f (-> T i32/T)) (v T)] i32/T (f v)) (fn f [] i32/T (invoke (lambda [x] x) true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "later operands specialize generic native references" {
  let provider = "(fn (id V) [(item V)] V item)"
  let prelude =
    #|(import helpers :as h)
    #|(type/alias (Mapper A B) (FnRef A B))
    #|(fn (invoke T U) [(callback (Mapper T U)) (item T)] U (callback item))
    #|(fn (compose A B C) [(g (FnRef B C)) (f (FnRef A B)) (x A)] C (g (f x)))
  let calls =
    #|(fn run [] i32/T (let x (invoke (ref/func h/id) 42) x))
    #|(fn flag [] bool/T (let b (compose (ref/func h/id) (ref/func h/id) true) b))
    #|(struct (Example T U) [(callback (Mapper T U)) (item T)])
    #|(fn record [] i32/T
    #|  (let e (new Example (ref/func h/id) 42) (apply (get e callback) (get e item))))
  ignore(
    @dx.compile_wat_with_modules(@dx.read(prelude + calls), {
      "helpers": provider,
    }),
  )
  let ambiguous = prelude +
    "\n(fn (ignore-f T) [(f (FnRef T T))] unit/T ())\n(fn f [] unit/T (ignore-f (ref/func h/id)))"
  let error = try {
    ignore(@dx.compile_source_with_loader(ambiguous, _ => provider))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.CannotInferTypeArgumentAt("", 6, 37, "h/id", "V")))
  let bounded =
    #|(import helpers :as h)
    #|(struct K [])
    #|(fn (invoke T U) [(f (FnRef T U)) (v T)] U (f v))
    #|(fn fail [] i32/T (let k (invoke (ref/func h/id) (new K)) 0))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(bounded, _ => {
        "(import std/equal :as e) (fn (id (V e/Eq)) [(v V)] V v)"
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.MissingImplAt("", 4, 44, "h/id", "equal/Eq", "K", required_by=[])),
  )
}

///|
test "conditional callbacks infer through generic aliases and locate mismatches" {
  let provider =
    #|(fn (invoke T U) [(step (-> T U)) (value T)] U (step value))
    #|(fn (id T) [(x T)] T x)
  let source =
    #|(import dep :as h)
    #|(fn run [(flag bool/T)] unit/T
    #|  (let answer (h/invoke
    #|    (if flag (lambda [x] x) (lambda [x] false)) 42) ()))
  let valid = source.replace_all(old="(lambda [x] false)", new="h/id")
  ignore(@dx.compile_source_with_loader(valid, _ => provider))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => provider))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(
      @dx.ArgumentTypeAt(
        "", 4, 29, "if", 3, "(-> i32/T i32/T)", "(-> i32/T bool/T)",
      ),
    ),
  )
}

///|
test "later call operands specialize named generic callbacks" {
  let provider = "(fn (id V) [(item V)] V item)"
  let prelude =
    #|(import helpers :as h)
    #|(type/alias (Mapper A B) (-> A B))
    #|(fn (invoke T U) [(callback (Mapper T U)) (item T)] U (callback item))
    #|(fn (compose A B C) [(g (-> B C)) (f (-> A B)) (x A)] C (g (f x)))
  let calls =
    #|(fn run [] i32/T (let x (invoke h/id 42) x))
    #|(fn flag [] bool/T (let b (compose h/id h/id true) b))
    #|(fn (left T) [(first T) (second T)] T first)
    #|(fn whole-type [] i32/T
    #|  (let callback (left h/id (lambda [(x i32/T)] x)) (callback 42)))
  ignore(
    @dx.compile_wat_with_modules(@dx.read(prelude + calls), {
      "helpers": provider,
    }),
  )
  let ambiguous = prelude +
    "\n(fn (ignore-f T) [(f (-> T T))] unit/T ())\n(fn f [] unit/T (ignore-f h/id))"
  let error = try {
    ignore(@dx.compile_source_with_loader(ambiguous, _ => provider))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.CannotInferTypeArgumentAt("", 6, 27, "h/id", "V")))
  let bounded =
    #|(import helpers :as h)
    #|(struct K [])
    #|(fn (invoke T U) [(f (-> T U)) (v T)] U (f v))
    #|(fn fail [] i32/T (let k (invoke h/id (new K)) 0))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(bounded, _ => {
        "(import std/equal :as e) (fn (id (V e/Eq)) [(v V)] V v)"
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.MissingImplAt("", 4, 34, "h/id", "equal/Eq", "K", required_by=[])),
  )
}

///|
test "generic constructor fields supply callback context" {
  let definitions =
    #|(fn (id T) [(x T)] T x)
    #|(type/alias (Fn A B) (-> A B))
    #|(struct (Mapper A B) [(callback (Fn A B)) (seed A)])
    #|(enum (Step A B) (Map (Fn A B) A) (End))
  let calls =
    #|(fn record [] i32/T
    #|  (let m (new Mapper (lambda [x] (+ x 1)) 41)
    #|    (apply (get m callback) (get m seed))))
    #|(fn choose [(b bool/T)] i32/T
    #|  (match (if b (variant Step End) (variant Step Map id 42))
    #|    ((Map f x) (f x)) ((End) 0)))
    #|(enum (Part A B) (Empty) (Callback (-> A B)) (Seed A))
    #|(fn from-arms [(b bool/T) (c bool/T)] i32/T
    #|  (match (if b (variant Part Empty)
    #|      (if c (variant Part Callback id) (variant Part Seed 42)))
    #|    ((Empty) 0) ((Callback f) (f 41)) ((Seed n) n)))
  ignore(@dx.compile_wat(@dx.read(definitions + calls)))
  let ambiguous = @dx.read(
    "(struct (F A B) [(f (-> A B))]) (fn f [] unit/T (let a (new F (lambda [x] x)) ()))",
  )
  let err = try {
    ignore(@dx.compile_wat(ambiguous))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.CannotInfer("x")))
}

///|
test "later fields specialize earlier factories and nested constructors" {
  let definitions =
    #|(import std/option :as o)
    #|(fn (absent T) [] (o/T T) (variant o/T None))
    #|(struct (Seed T) [(previous (o/T T)) (item T)])
    #|(enum (History T) (Empty) (Entry (o/T T) T))
    #|(struct (Tagged V Tag) [(value V)])
    #|(struct (Named V Tag) [(wrapped (Tagged V Tag)) (v V) (tag Tag)])
  for expr in ["(new Seed (absent) 42)", "(new Seed (variant o/T None) 42)"] {
    ignore(
      @dx.compile_wat(
        @dx.read(definitions + "(fn f [] i32/T (get " + expr + " item))"),
      ),
    )
  }
  let source =
    #|(fn read-tag [] bool/T (get (new Named (new Tagged 7) 3 true) tag))
    #|(fn choose [(b bool/T)] i32/T
    #|  (match (if b (variant History Empty) (variant History Entry (absent) 7))
    #|    ((Entry _ n) n) ((Empty) 0)))
  ignore(@dx.compile_wat(@dx.read(definitions + source)))
  for
    (extra, expected) in [
      (
        "(struct (Pair T) [(a (o/T T)) (b (o/T T))]) (fn f [] i32/T (let p (new Pair (absent) (absent)) 0))",
        @dx.CannotInfer("T"),
      ),
      (
        "(fn f [] i32/T (let p (new Named (new Tagged 7) true false) 0))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(definitions + extra)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
  let bounded =
    #|(import std/option :as o)
    #|(import std/equal :as e)
    #|(struct Key [])
    #|(struct (Seed T) [(old (o/T T)) (item T)])
    #|(fn (absent (T e/Eq)) [] (o/T T) (variant o/T None))
    #|(fn f [] i32/T (let s (new Seed (absent) (new Key)) 0))
  let err = try {
    ignore(
      @dx.compile_source_with_loader(bounded, name => {
        raise @dx.UnknownModule(name)
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    err,
    Some(@dx.MissingImplAt("", 6, 34, "absent", "e/Eq", "Key", required_by=[])),
  )
}

///|
test "select checks candidate source types and the condition including after an exit" {
  for
    (source, expected) in [
      ("(select 1 true false)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(select true false 1)", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(select 1 2)", @dx.WrongArity("select", 3)),
      ("(fn select [] i32/T 0)", @dx.InvalidName("select")),
      (
        "(fn f [] i32/T (select (return 42) missing true))",
        @dx.UnknownExpression,
      ),
      (
        "(fn f [] i32/T (select (return 42) (trap) 0))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "eq widening preserves nullability and rejects other heap hierarchies" {
  let wat = @dx.compile_wat(
    @dx.read("(fn widen [(xs (array/T i32/T))] eq/T (eq/of-ref xs))"),
  )
  assert_true(wat.contains("(result (ref eq)) (local.get 0)"))
  for
    (source, expected) in [
      ("(eq/of-ref 42)", @dx.ExpectedGCReference("i32/T")),
      ("(eq/of-ref (ref/null-func))", @dx.ExpectedGCReference("funcref")),
      (
        "(fn f [(v (FnRef i32/T i32/T))] eq/T (eq/of-ref v))",
        @dx.ExpectedGCReference("(FnRef i32/T i32/T)"),
      ),
      ("(fn (f A) [(x A)] eq/T (eq/of-ref x))", @dx.ExpectedGCReference("A")),
      (
        "(fn f [(v (Nullable i31/T))] eq/T (eq/of-ref v))",
        @dx.TypeMismatch("eq/T", "(Nullable eq/T)"),
      ),
      ("(fn f [(v i31/T)] eq/T v)", @dx.TypeMismatch("eq/T", "i31/T")),
      ("(eq/of-ref)", @dx.WrongArity("eq/of-ref", 1)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "checked reference casts preserve target nullability and abstract heap type" {
  for
    target in [
      "eq/T", "i31/T", "structref", "arrayref", "text/T", "byte-array/T", "(array/T text/T)",
      "(array/T (Nullable byte-array/T))",
    ] {
    for ty in [target, "(Nullable " + target + ")"] {
      let source = "(fn narrow [(v (Nullable eq/T))] " +
        ty +
        " (ref/cast " +
        ty +
        " v))"
      assert_true(@dx.compile_wat(@dx.read(source)).contains("ref.cast"))
      let predicate = "(fn check [(v (Nullable eq/T))] bool/T (ref/test " +
        ty +
        " v))"
      assert_true(@dx.compile_wat(@dx.read(predicate)).contains("ref.test"))
    }
  }
  for
    (source, expected) in [
      (
        "(struct Local []) (fn test [(v eq/T)] bool/T (ref/test Local v))",
        @dx.InvalidCastTarget("Local"),
      ),
      ("(ref/test eq/T)", @dx.WrongArity("ref/test", 2)),
      ("(ref/test i31/T false)", @dx.ExpectedGCReference("bool/T")),
      ("(ref/cast)", @dx.WrongArity("ref/cast", 2)),
      ("(ref/cast eq/T 0)", @dx.ExpectedGCReference("i32/T")),
      ("(ref/cast eq/T (ref/null-func))", @dx.ExpectedGCReference("funcref")),
      ("(ref/cast text/T (ref/null-func))", @dx.ExpectedGCReference("funcref")),
      (
        "(struct Local []) (fn bad [(v eq/T)] (array/T (-> Local byte-array/T)) (ref/cast (array/T (-> Local byte-array/T)) v))",
        @dx.InvalidCastTarget("(array/T (-> Local byte-array/T))"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "GC identity accepts concrete heap types and generic containers" {
  for
    ty in [
      "(array/T T)", "(Box T)", "(Choice T)", "(-> T T)", "text/T", "byte-array/T",
    ] {
    let source = "(struct (Box A) [(x A)]) (enum (Choice A) (Value A)) (fn (same T) [(a " +
      ty +
      ") (b " +
      ty +
      ")] bool/T (ref/same a b))"
    ignore(@dx.compile_wat(@dx.read(source)))
  }
  let wat = @dx.compile_wat(
    @dx.read(
      "(import std/option) (fn f [(x (option/T bool/T))] bool/T (ref/same x (variant option/T None)))",
    ),
  )
  assert_true(wat.contains("(ref.eq "))
}

///|
test "GC identity checks both source types even after an exiting operand" {
  for
    (source, expected) in [
      ("(ref/same 1 1)", @dx.ExpectedGCReference("i32/T")),
      (
        "(ref/same (ref/null-func) (ref/null-func))",
        @dx.ExpectedGCReference("funcref"),
      ),
      ("(fn (f T) [(x T)] bool/T (ref/same x x))", @dx.ExpectedGCReference("T")),
      (
        "(ref/same (array/literal bool/T) (array/literal i32/T))",
        @dx.TypeMismatch("(array/T bool/T)", "(array/T i32/T)"),
      ),
      (
        "(fn f [] bool/T (ref/same (return true) 42))",
        @dx.ExpectedGCReference("i32/T"),
      ),
      ("(ref/same)", @dx.WrongArity("ref/same", 2)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "nullable nominal references resolve imported aliases and infer generic payloads" {
  let modules = {
    "model/types": "(struct (Box A) [(item A)]) (fn (empty A) [] (Nullable (Box A)) (ref/null (Box A)))",
  }
  let forms = @dx.read(
    "(import model/types :as m) (fn (read A) [(x (Nullable (m/Box A)))] A (get (ref/require-non-null x) item)) (fn run [] i32/T (let b (new m/Box 42) (read (ref/nullable b)))) (fn missing [] (Nullable (m/Box bool/T)) (m/empty))",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("(ref null $r"))
  assert_true(wat.contains("(ref.null $r"))
  assert_true(wat.contains("(ref.as_non_null "))
}

///|
test "nullable values require an explicit operation before dereference" {
  for
    (source, expected) in [
      ("(ref/null i32/T)", @dx.ExpectedGCReference("i32/T")),
      ("(ref/null funcref)", @dx.ExpectedGCReference("funcref")),
      (
        "(fn (bad T) [] (Nullable T) (ref/null T))",
        @dx.ExpectedGCReference("T"),
      ),
      (
        "(ref/null (Nullable byte-array/T))",
        @dx.ExpectedGCReference("(Nullable byte-array/T)"),
      ),
      ("(ref/require-non-null 0)", @dx.ExpectedNullable("i32/T")),
      (
        "(struct R [(x i32/T)]) (fn bad [] i32/T (get (ref/null R) x))",
        @dx.ExpectedRecord("(Nullable R)"),
      ),
      (
        "(struct R []) (fn bad [] (Nullable R) (new R))",
        @dx.TypeMismatch("(Nullable R)", "R"),
      ),
      (
        "(enum (X T) (Item (Nullable bool/T))) (fn main [] i32/T 0)",
        @dx.ExpectedGCReference("bool/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "nullable conversion carries known result types into generic operands" {
  let forms = @dx.read(
    "(import std/option) (fn (empty A) [] (Nullable (option/T A)) (ref/nullable (variant option/T None))) (fn actual [] (option/T i32/T) (ref/require-non-null (empty)))",
  )
  assert_true(@dx.compile_wat(forms).contains("ref.as_non_null"))
}

///|
test "eq matches cover all three present reference kinds and nullable absence" {
  let kinds = "((struct _) 1) ((i31 _) 2) ((array _) 3)"
  let nested = "(enum E (P eq/T)) (fn f [(v E)] i32/T (match v "
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(v eq/T)] i32/T (match v " + kinds + "))"),
  )
  assert_true(wat.contains("ref.test (ref struct)"))
  assert_false(wat.contains("ref.cast (ref struct)"))
  for
    (source, expected) in [
      (
        "(fn f [(s structref)] i32/T (get s field))",
        @dx.ExpectedRecord("structref"),
      ),
      (
        "(fn f [(v (Nullable eq/T))] i32/T (match v " + kinds + "))",
        @dx.MissingCase("(Nullable eq/T)", "null"),
      ),
      (
        "(fn f [(v eq/T)] i32/T (match v " + kinds + " (_ 0)))",
        @dx.UnreachablePattern,
      ),
      (
        "(fn f [(v eq/T)] i32/T (match v ((struct _) :when true 1) ((i31 _) 2) ((array _) 3)))",
        @dx.MissingCase("eq/T", "struct"),
      ),
      (
        "(fn f [(v eq/T)] i32/T (match v ((i31 _) 1) ((struct _) 2)))",
        @dx.MissingCase("eq/T", "array"),
      ),
      (
        nested + "((P (array _)) 1) ((P (i31 _)) 2)))",
        @dx.MissingCase("eq/T", "struct"),
      ),
      (
        nested + "((P (struct _)) 1) ((P (struct _)) 2) (_ 0)))",
        @dx.UnreachablePattern,
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "abstract array references expose length and check array pattern coverage" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn f [(x eq/T)] i32/T (match x ((array a) (array/length a)) (_ 0)))",
    ),
  )
  assert_true(wat.contains("ref.test (ref array)"))
  assert_true(wat.contains("ref.cast (ref array)"))
  assert_true(wat.contains("array.len"))
  for
    (source, expected) in [
      (
        "(fn f [(a arrayref)] i32/T (array/get a 0))",
        @dx.ExpectedArray("arrayref"),
      ),
      (
        "(fn f [(a arrayref)] unit/T (array/set a 0 1))",
        @dx.ExpectedArray("arrayref"),
      ),
      (
        "(fn f [(a (Nullable arrayref))] i32/T (array/length a))",
        @dx.ExpectedArray("(Nullable arrayref)"),
      ),
      (
        "(fn f [(v eq/T)] i32/T (match v ((array _) 1) ((array a) :when true 2) (_ 0)))",
        @dx.UnreachablePattern,
      ),
      (
        "(fn f [(v eq/T)] i32/T (match v ((array _) 1) ((i31 _) 2)))",
        @dx.MissingCase("eq/T", "struct"),
      ),
      (
        "(enum E (P (Nullable eq/T))) (fn f [(v E)] i32/T (match v ((P (array _)) 1) ((P (array _)) 2) (_ 0)))",
        @dx.UnreachablePattern,
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "nested eq patterns distinguish i31, other references and null in each field" {
  let prefix = "(enum E (P (Nullable eq/T) eq/T)) (fn f [(e E)] i32/T (match e "
  for
    (arms, expected) in [
      (
        "((P null _) 1) ((P (i31 _) _) 2)",
        @dx.MissingCase("(Nullable eq/T)", "non-null"),
      ),
      (
        "((P (i31 _) _) 1) ((P (non-null _) _) 2)",
        @dx.MissingCase("(Nullable eq/T)", "null"),
      ),
      ("((P _ (i31 _)) 1)", @dx.MissingCase("eq/T", "non-null")),
      (
        "((P (non-null _) _) 1) ((P (i31 n) _) :when true 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      (
        "((P (i31 a) _) 1) ((P (i31 b) (i31 c)) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((P _ null) 1) (_ 0)", @dx.UnreachablePattern),
      ("((P (i31 a) _) :when a 1) (_ 0)", @dx.TypeMismatch("bool/T", "i31/T")),
      ("((P (i31 a) _) 1) (_ (i32/from-i31 a))", @dx.UnknownExpression),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
  let wat = @dx.compile_wat(
    @dx.read(
      prefix + "((P (i31 _) _) 1) ((P null _) 2) ((P (non-null _) _) 3)))",
    ),
  )
  assert_true(wat.contains("ref.test (ref i31)"))
  assert_false(wat.contains("ref.cast (ref i31)"))
}

///|
test "i31 reference patterns check coverage, guards and binding scope" {
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(x eq/T)] i32/T (match x ((i31 _) 1) (_ 0)))"),
  )
  assert_true(wat.contains("ref.test (ref i31)"))
  assert_false(wat.contains("ref.cast"))
  for
    (ty, arms, expected) in [
      (
        "eq/T",
        "((i31 x) (i32/from-i31 x))",
        @dx.MissingCase("eq/T", "non-null"),
      ),
      ("eq/T", "(null 0) (_ 1)", @dx.UnreachablePattern),
      (
        "eq/T",
        "((i31 _) 0) ((i31 y) :when false 1) (_ 2)",
        @dx.UnreachablePattern,
      ),
      ("eq/T", "((i31 x) :when x 0) (_ 2)", @dx.TypeMismatch("bool/T", "i31/T")),
      ("eq/T", "((i31 n) 1) (_ (i32/from-i31 n))", @dx.UnknownExpression),
      (
        "(Nullable eq/T)",
        "((non-null _) 0) ((i31 _) 1) (null 2)",
        @dx.UnreachablePattern,
      ),
      (
        "(Nullable eq/T)",
        "(null 0) ((i31 _) 1)",
        @dx.MissingCase("(Nullable eq/T)", "non-null"),
      ),
      (
        "(Nullable eq/T)",
        "((i31 _) 1) ((non-null _) 2)",
        @dx.MissingCase("(Nullable eq/T)", "null"),
      ),
      ("(Nullable eq/T)", "((i31) 1) (_ 2)", @dx.InvalidPattern),
      ("(Nullable (array/T i32/T))", "((i31 _) 1) (_ 2)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read("(fn f [(x " + ty + ")] i32/T (match x " + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "nullable matches narrow bindings and pass the result context to both arms" {
  let source =
    #|(import std/option)
    #|(struct (Box A) [(item A)])
    #|(fn (read A) [(x (Nullable (Box A)))] (option/T A)
    #|  (match x ((non-null x) (variant option/T Some (get x item))) (null (variant option/T None))))
    #|(fn run [] i32/T (option/value-or (read (ref/nullable (new Box 42))) 0))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("ref.is_null"))
  assert_true(wat.contains("ref.as_non_null"))
}

///|
test "nullable record coverage distinguishes absence from uncovered fields" {
  let prefix = "(struct Row [(ok bool/T)]) (fn read [(x (Nullable Row))] i32/T (match x "
  for
    (arms, expected) in [
      (
        "(null 0) ((non-null {ok true}) 1)",
        @dx.MissingCase("(Nullable Row)", "(non-null {ok false})"),
      ),
      (
        "((non-null {ok true}) 1) ((non-null {ok false}) 2)",
        @dx.MissingCase("(Nullable Row)", "null"),
      ),
      (
        "(null 0) ((non-null {}) 1) ((non-null {ok false}) 2)",
        @dx.UnreachablePattern,
      ),
      (
        "((non-null {ok true}) 1) ((non-null {ok (:or true false)}) 2) (null 0)",
        @dx.UnreachablePattern,
      ),
      ("((non-null {ok n}) n) (_ 0)", @dx.TypeMismatch("bool/T", "i32/T")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=arms)
  }
  let wat = @dx.compile_wat(
    @dx.read(
      prefix + "(null 0) ((non-null {ok true}) 1) ((non-null {ok false}) 2)))",
    ),
  )
  assert_eq(wat.split("ref.is_null").count(), 2)
}

///|
test "unguarded nullable matching uses one null test in either arm order" {
  for arms in ["(null 0) ((non-null _) 1)", "((non-null _) 1) (null 0)"] {
    let wat = @dx.compile_wat(
      @dx.read("(fn f [(x (Nullable i31/T))] i32/T (match x " + arms + "))"),
    )
    assert_true(
      wat.contains(
        "(if (result i32) (ref.is_null (local.get 1)) (then (i32.const 0)) (else (i32.const 1)))",
      ),
    )
  }
  let wat = @dx.compile_wat(
    @dx.read("(fn f [(x (Nullable i31/T))] i32/T (match x (_ 42)))"),
  )
  assert_false(wat.contains("ref.is_null"))
}

///|
test "nullable matches require complete coverage and keep bindings inside their arm" {
  let prefix = "(struct Box [(n i32/T)]) (fn f [(x (Nullable Box))] i32/T (match x "
  for
    (arms, expected) in [
      (
        "(null :when true 1) ((non-null _) 2)",
        @dx.MissingCase("(Nullable Box)", "null"),
      ),
      (
        "((non-null y) :when true (get y n)) (null 0)",
        @dx.MissingCase("(Nullable Box)", "non-null"),
      ),
      (
        "((non-null y) :when (get y n) 1) (_ 0)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      ("((non-null y) :when true 1) (_ (get y n))", @dx.UnknownExpression),
      ("(null 0) (null :when false 1) (_ 2)", @dx.UnreachablePattern),
      (
        "((non-null _) 1) ((non-null _) :when false 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("(null 0)", @dx.MissingCase("(Nullable Box)", "non-null")),
      ("((non-null _) 0)", @dx.MissingCase("(Nullable Box)", "null")),
      ("(null 0) (null 1)", @dx.UnreachablePattern),
      ("((non-null a) 0) ((non-null b) 1)", @dx.UnreachablePattern),
      ("(null 0) ((non-null _) 1) (_ 2)", @dx.UnreachablePattern),
      ("(_ 2) (null 0)", @dx.UnreachablePattern),
      ("((non-null) 0) (_ 1)", @dx.InvalidPattern),
      ("((non-null y) 0) (null (get y n))", @dx.UnknownExpression),
      ("(null true) (_ 2)", @dx.TypeMismatch("bool/T", "i32/T")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=arms)
  }
}

///|
test "i31 constructor and accessors have distinct reference and integer types" {
  let source =
    #|(fn pack [(n i32/T)] i31/T (i31/from-i32 n))
    #|(fn signed [(v i31/T)] i32/T (i32/from-i31 v))
    #|(fn unsigned [(v i31/T)] i32/T (i32/from-i31-unsigned v))
  let wat = @dx.compile_wat(@dx.read(source))
  for instruction in ["(ref i31)", "ref.i31", "i31.get_s", "i31.get_u"] {
    assert_true(wat.contains(instruction))
  }
  for
    (expr, expected) in [
      ("(i31/from-i32 (i64/from-i32 1))", @dx.TypeMismatch("i32/T", "i64/T")),
      ("(i32/from-i31 0)", @dx.TypeMismatch("i31/T", "i32/T")),
      (
        "(i32/from-i31-unsigned (ref/null i31/T))",
        @dx.TypeMismatch("i31/T", "(Nullable i31/T)"),
      ),
    ] {
    let forms = @dx.read(expr)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=expr)
  }
}

///|
test "packed i64 memory instructions lower directly at every width" {
  for bits in ["8", "16", "32"] {
    let source = "(memory m 1) (fn s [(p i32/T)] i64/T (memory/load-i" +
      bits +
      "-as-i64 m p)) (fn u [(p i32/T)] i64/T (memory/load-u" +
      bits +
      "-as-i64 m p)) (fn w [(p i32/T) (v i64/T)] unit/T (memory/store-i64-as-i" +
      bits +
      " m p v))"
    let wat = @dx.compile_wat(@dx.read(source))
    for
      op in [
        "i64.load" + bits + "_s",
        "i64.load" + bits + "_u",
        "i64.store" + bits,
      ] {
      assert_true(wat.contains("(" + op + " "))
    }
  }
}

///|
test "order requires an implementation for the inferred type" {
  let forms = @dx.read(
    "(import std/order) (struct Key [(n i32/T)]) (fn cmp [(a Key) (b Key)] order/T (order/compare a b))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.MissingImpl("order/Ord", "Key")))
}

///|
test "array lower-bound requires ordering for its element" {
  let src =
    #|(import std/array)
    #|(struct Item [(key i32/T)])
    #|(fn search [(items (array/T Item)) (key Item)] i32/T (array/lower-bound items key))
  let forms = @dx.read(src)
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.MissingImpl("order/Ord", "Item")))
}

///|
test "conditional trait evidence checks bounds, signatures and overlap" {
  let prefix = "(trait Show (value [Self] i32/T)) (struct (Box A) [(item A)]) "
  let generic = "(fn (value A) [(x (Box A))] i32/T 0) (impl Show Box (value value)) "
  let concrete = "(fn int [(x (Box i32/T))] i32/T 1) (impl Show (Box i32/T) (value int)) "
  for
    (source, expected) in [
      (
        "(trait P (n [Self] i32/T)) (fn (any A) [(v (array/T A))] i32/T 1) (fn ints [(v (array/T i32/T))] i32/T 0) (impl P array/T (n any)) (impl P (array/T i32/T) (n ints))",
        @dx.DuplicateImpl("P", "(array/T i32/T)"),
      ),
      (
        "(trait P (n [Self] i32/T)) (fn (any A) [(v (array/T A))] i32/T 1) (fn ints [(v (array/T i32/T))] i32/T 0) (impl P (array/T i32/T) (n ints)) (impl P array/T (n any))",
        @dx.DuplicateImpl("P", "(array/T i32/T)"),
      ),
      (
        "(trait Parent (value [Self] i32/T)) (trait Child :extends Parent) (trait Bound (m [Self] i32/T)) (fn (n (A Bound)) [(v (array/T A))] i32/T 0) (impl Parent array/T (value n)) (impl Child array/T)",
        @dx.MissingImpl("Bound", "Item"),
      ),
      (prefix + generic + concrete, @dx.DuplicateImpl("Show", "(Box i32/T)")),
      (prefix + concrete + generic, @dx.DuplicateImpl("Show", "(Box i32/T)")),
      (
        prefix + generic + "(impl Show Box (value value))",
        @dx.DuplicateImpl("Show", "Box"),
      ),
      (
        prefix +
        "(fn (wrong A) [(x (Box i32/T))] i32/T 0) (impl Show Box (value wrong))",
        @dx.TypeMismatch("(Box A)", "(Box i32/T)"),
      ),
      (
        "(import std/pair) (import std/equal) (struct X []) (fn f [] bool/T (equal/same (pair/make 1 (new X)) (pair/make 1 (new X))))",
        @dx.MissingImpl("equal/Eq", "X"),
      ),
      (
        prefix +
        "(fn (grow A) [(x (Box A))] i32/T (method Show value (new Box x))) (impl Show Box (value grow)) (fn f [] i32/T (method Show value (new Box 1)))",
        @dx.ExpandingType("grow"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "enum equality requires evidence even for payloads absent at runtime" {
  for
    annotation in [
      "(option/T Key)", "(result/T Key i32/T)", "(result/T i32/T Key)",
    ] {
    let source = "(import std/equal) (import std/option) (import std/result) (struct Key []) (fn compare [(x " +
      annotation +
      ")] bool/T (equal/same x x))"
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      error => Some(error)
    }
    assert_true(err == Some(@dx.MissingImpl("equal/Eq", "Key")), msg=annotation)
  }
}

///|
test "native throws check the declared tag signature" {
  let forms = @dx.read("(tag failed [i32/T]) (fn f [] bool/T (throw failed 1))")
  assert_true(@dx.compile_wat(forms).contains("(throw 0 (i32.const 1))"))
  for
    (source, expected) in [
      ("(throw missing)", @dx.UnknownTag("missing")),
      ("(tag x [bool/T])", @dx.InvalidTag),
      ("(tag x []) (tag x [])", @dx.DuplicateName("x")),
      ("(tag x []) (export \"missing\" (tag other))", @dx.UnknownTag("other")),
      ("(tag x [i32/T]) (fn f [] bool/T (throw x))", @dx.WrongArity("x", 1)),
      (
        "(tag x [i32/T i64/T]) (fn f [] i32/T (throw x (return 1) 3))",
        @dx.TypeMismatch("i64/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "tag imports precede local tags and validate their signatures" {
  let forms = @dx.read(
    (
      #|(tag local []) (import/tag received "provider" "event" [i32/T])
      #|(export "own" (tag local)) (fn f [] bool/T (throw received 5))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(throw 0 (i32.const 5))"))
  assert_true(wat.contains("(export \"own\" (tag 1))"))
  for
    (source, expected) in [
      ("(tag x []) (import/tag x \"p\" \"f\" [])", @dx.DuplicateName("x")),
      ("(import/tag x \"p\" [i32/T])", @dx.InvalidImport),
      ("(import/tag x \"p\" \"f\" [unit/T])", @dx.InvalidTag),
      (
        "(import/tag x \"p\" \"f\" [i64/T]) (fn f [] bool/T (throw x 42))",
        @dx.TypeMismatch("i64/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "nullable exception values lower directly to throw_ref" {
  let wat = @dx.compile_wat(
    @dx.read("(fn propagate [(e (Nullable exception))] i32/T (rethrow e))"),
  )
  assert_true(wat.contains("(ref null exn)"))
  assert_true(wat.contains("(throw_ref "))
  assert_false(wat.contains("ref.as_non_null"))
}

///|
test "tagged catches check bindings, scope and result types" {
  let prefix = "(tag issue [i32/T i64/T]) (fn run [] i32/T "
  for
    (expr, expected) in [
      (
        "(try 0 (catch issue [_ _] 1) (catch issue [_ n] n))",
        @dx.TypeMismatch("i32/T", "i64/T"),
      ),
      (
        "(try 0 (catch issue [n _] n) (catch issue [_ _] n))",
        @dx.UnknownExpression,
      ),
      (
        "(try 0 (catch issue [_ _] 1) (catch issue [] 2))",
        @dx.WrongArity("issue", 2),
      ),
      ("(try 0 (catch/all 1) (catch issue [_ _] 2))", @dx.InvalidCatch),
      ("(try 0 (catch/all 1) (catch/all 2))", @dx.InvalidCatch),
      ("(try 0 (catch/all [] 1))", @dx.InvalidCatch),
      ("(try 0 (catch/all false))", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(try 0 (catch/all [a b] 1))", @dx.InvalidCatch),
      ("(try 0 (catch/all [e] 1) (catch/all 2))", @dx.InvalidCatch),
      ("(try 0 (catch/all [e] e))", @dx.TypeMismatch("i32/T", "exception")),
      ("(do (try 0 (catch/all [e] 1)) (rethrow e))", @dx.UnknownExpression),
      ("(rethrow (ref/null-func))", @dx.TypeMismatch("exception", "funcref")),
      ("(rethrow)", @dx.WrongArity("rethrow", 1)),
      ("(try 0 (catch/ref issue [a b] 1))", @dx.WrongArity("issue", 3)),
      ("(try 0 (catch/ref issue [a b a] 1))", @dx.DuplicateName("a")),
      (
        "(try 0 (catch/ref issue [a b e] (rethrow b)))",
        @dx.TypeMismatch("exception", "i64/T"),
      ),
      (
        "(try 0 (catch/ref issue [a b e] e))",
        @dx.TypeMismatch("i32/T", "exception"),
      ),
      ("(try 0 (catch missing [] 1))", @dx.UnknownTag("missing")),
      ("(try 0 (catch issue [n] n))", @dx.WrongArity("issue", 2)),
      ("(try 0 (catch issue [n n] n))", @dx.DuplicateName("n")),
      ("(try 0 (catch issue [1 n] 0))", @dx.InvalidCatch),
      ("(try 0 (catch issue [_ n] n))", @dx.TypeMismatch("i32/T", "i64/T")),
      ("(try n (catch issue [n _] n))", @dx.UnknownExpression),
      ("(do (try 0 (catch issue [n _] n)) n)", @dx.UnknownExpression),
    ] {
    let forms = @dx.read(prefix + expr + ")")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=expr)
  }
}

///|
test "i32x4 lane operations check vector types and immediate indices" {
  let wat = @dx.compile_wat(
    @dx.read("(i32x4/extract-lane (i32x4/replace-lane (i32x4/splat 0) 1 2) 3)"),
  )
  for op in ["i32x4.splat", "i32x4.replace_lane 1", "i32x4.extract_lane 3"] {
    assert_true(wat.contains(op))
  }
  for
    (expr, expected) in [
      ("(i32x4/extract-lane 1 0)", @dx.TypeMismatch("v128/T", "i32/T")),
      ("(i32x4/extract-lane (i32x4/splat 1) -1)", @dx.InvalidLaneIndex),
      ("(i32x4/extract-lane (i32x4/splat 1) 4)", @dx.InvalidLaneIndex),
      ("(i32x4/replace-lane (i32x4/splat 1) 1.5 0)", @dx.InvalidLaneIndex),
      (
        "(i32x4/extract-lane (i32x4/splat 1) 18446744073709551616)",
        @dx.InvalidLaneIndex,
      ),
      ("(let n 1 (i32x4/extract-lane (i32x4/splat 1) n))", @dx.InvalidLaneIndex),
      (
        "(i32x4/replace-lane (return 42) 0 false)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(expr)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=expr)
  }
}

///|
test "i32x4 arithmetic lowers to native SIMD and checks both operands" {
  for (symbol, instruction) in [("+", "add"), ("-", "sub"), ("*", "mul")] {
    let name = "i32x4/" + symbol
    let source = "(fn f [(x v128/T) (y v128/T)] v128/T (" + name + " x y))"
    let wat = @dx.compile_wat(@dx.read(source))
    assert_true(
      wat.contains("(i32x4." + instruction + " (local.get 0) (local.get 1))"),
    )
    let forms = @dx.read("(" + name + " (return 2) 3)")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.TypeMismatch("v128/T", "i32/T")))
  }
}

///|
test "SIMD comparisons produce vector masks and require two vectors" {
  let wat = @dx.compile_wat(
    @dx.read(
      "(fn cmp [(a v128/T) (b v128/T)] v128/T (i32x4/greater-equal-unsigned a b))",
    ),
  )
  assert_true(wat.contains("(i32x4.ge_u (local.get 0) (local.get 1))"))
  for
    (source, expected) in [
      (
        "(fn f [(a v128/T)] bool/T (i32x4/= a a))",
        @dx.TypeMismatch("bool/T", "v128/T"),
      ),
      (
        "(fn f [(a v128/T)] v128/T (i32x4/< a 1))",
        @dx.TypeMismatch("v128/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "each SIMD shape rejects its first out-of-range lane" {
  for
    (shape, limit) in [
      ("i8x16", "16"),
      ("i16x8", "8"),
      ("i32x4", "4"),
      ("i64x2", "2"),
      ("f32x4", "4"),
      ("f64x2", "2"),
    ] {
    let forms = @dx.read(
      "(fn f [(v v128/T)] i32/T (" + shape + "/extract-lane v " + limit + "))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.InvalidLaneIndex), msg=shape)
  }
}

///|
test "SIMD shape arithmetic emits native width-specific instructions" {
  for
    (op, mnemonic) in [
      ("i8x16/-", "i8x16.sub"),
      ("i16x8/*", "i16x8.mul"),
      ("i64x2/*", "i64x2.mul"),
      ("f32x4//", "f32x4.div"),
      ("f64x2/+", "f64x2.add"),
    ] {
    let forms = @dx.read(
      "(fn f [(a v128/T) (b v128/T)] v128/T (" + op + " a b))",
    )
    assert_true(
      @dx.compile_wat(forms).contains(
        "(" + mnemonic + " (local.get 0) (local.get 1))",
      ),
    )
  }
}

///|
test "SIMD comparison availability follows lane shape" {
  for
    (name, mnemonic) in [
      ("i8x16/less-unsigned", "i8x16.lt_u"),
      ("i16x8/>=", "i16x8.ge_s"),
      ("i64x2/<", "i64x2.lt_s"),
      ("f32x4/!=", "f32x4.ne"),
      ("f64x2/<=", "f64x2.le"),
    ] {
    let forms = @dx.read(
      "(fn f [(a v128/T) (b v128/T)] v128/T (" + name + " a b))",
    )
    assert_true(
      @dx.compile_wat(forms).contains(
        "(" + mnemonic + " (local.get 0) (local.get 1))",
      ),
    )
  }
  for
    name in [
      "i64x2/less-unsigned", "f32x4/greater-unsigned", "f64x2/less-equal-unsigned",
    ] {
    let forms = @dx.read("(fn f [(a v128/T)] v128/T (" + name + " a a))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.UnknownExpression), msg=name)
  }
}

///|
test "SIMD shifts use a scalar i32 count at every lane width" {
  for shape in ["i8x16", "i16x8", "i32x4", "i64x2"] {
    let source = "(fn f [(x v128/T) (n i32/T)] v128/T (" + shape + "/>>> x n))"
    assert_true(
      @dx.compile_wat(@dx.read(source)).contains(
        "(" + shape + ".shr_u (local.get 0) (local.get 1))",
      ),
    )
  }
  for
    (source, expected) in [
      (
        "(fn f [(x v128/T)] v128/T (i64x2/<< x (i64/from-i32 1)))",
        @dx.TypeMismatch("i32/T", "i64/T"),
      ),
      ("(fn f [(x v128/T)] v128/T (f64x2/>> x 1))", @dx.UnknownExpression),
      (
        "(fn f [(x v128/T)] bool/T (i16x8/bitmask x))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "vector bit operations and relaxed swizzle check operand types and arity" {
  let forms = @dx.read(
    "(fn f [(a v128/T) (b v128/T)] v128/T (i8x16/relaxed-swizzle a b))",
  )
  assert_true(@dx.compile_wat(forms).contains("i8x16.relaxed_swizzle"))
  for
    (source, expected) in [
      (
        "(fn f [(a v128/T)] v128/T (i8x16/relaxed-swizzle a 1))",
        @dx.TypeMismatch("v128/T", "i32/T"),
      ),
      (
        "(fn f [(a v128/T)] v128/T (i8x16/relaxed-swizzle 1 a))",
        @dx.TypeMismatch("v128/T", "i32/T"),
      ),
      (
        "(fn f [(a v128/T)] v128/T (i8x16/relaxed-swizzle a))",
        @dx.WrongArity("i8x16/relaxed-swizzle", 2),
      ),
      ("(fn f [] v128/T (v128/~ 1))", @dx.TypeMismatch("v128/T", "i32/T")),
      ("(fn f [(a v128/T)] v128/T (v128/& a))", @dx.WrongArity("v128/&", 2)),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "shuffle requires a literal mask of sixteen byte selectors" {
  for
    (mask, expected) in [
      ("x", @dx.ExpectedShuffleMask),
      ("[0 1 2]", @dx.ExpectedShuffleMask),
      ("[0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16]", @dx.ExpectedShuffleMask),
      ("[0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 32]", @dx.InvalidLaneIndex),
      ("[-1 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15]", @dx.InvalidLaneIndex),
      ("[0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 x]", @dx.InvalidLaneIndex),
      ("[0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 1.5]", @dx.InvalidLaneIndex),
    ] {
    let forms = @dx.read(
      "(fn f [(x v128/T)] v128/T (i8x16/shuffle x x " + mask + "))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=mask)
  }
}

///|
test "saturating lane arithmetic requires narrow integer shapes and vectors" {
  for
    (name, expected) in [
      ("i8x16/add-saturating", @dx.TypeMismatch("v128/T", "i32/T")),
      ("i16x8/sub-saturating-unsigned", @dx.TypeMismatch("v128/T", "i32/T")),
      ("i32x4/add-saturating", @dx.UnknownExpression),
      ("f32x4/sub-saturating-unsigned", @dx.UnknownExpression),
    ] {
    let forms = @dx.read("(fn f [(x v128/T)] v128/T (" + name + " x 0))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=name)
  }
}

///|
test "generic native references specialize from the full expected signature" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn (id A) [(x A)] A x)
        #|(fn (factory T) [] (FnRef T T) (ref/func id))
        #|(fn read [] (FnRef i32/T i32/T) ((factory i32/T)))
        #|(fn unused [] i32/T (apply (as (FnRef i32/T i32/T) (ref/func id)) 42))
      ),
    ),
  )
  assert_true(wat.contains("(ref.func "))
  assert_false(wat.contains("$lambda"))
}

///|
test "nested native references preserve inner nullability and specialize from later operands" {
  let source =
    #|(type/alias (Step A) (FnRef A A))
    #|(type/alias (Relay A) (FnRef (Step A) (Step A)))
    #|(fn (id T) [(x T)] T x)
    #|(fn (through A) [(relay (Relay A)) (step (Step A)) (x A)] A
    #|  (apply (relay step) x))
    #|(fn run [] i32/T (through (ref/func id) (ref/func id) 42))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("return_call_ref"))
  let error = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          source.replace(
            old="(FnRef (Step A) (Step A))",
            new="(FnRef (Nullable (Step A)) (Step A))",
          ),
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "generic native references check bounds before escaping" {
  let base =
    #|(trait Mark (ok [Self] bool/T))
    #|(fn (keep (A Mark)) [(x A)] A x)
    #|(type/alias Step (FnRef i32/T i32/T))
  for
    (source, expected) in [
      ("(fn f [] Step (ref/func keep))", @dx.MissingImpl("Mark", "i32/T")),
      ("(global seed Step (ref/func keep))", @dx.MissingImpl("Mark", "i32/T")),
      (
        "(table t Step 1 :init (ref/func keep))",
        @dx.MissingImpl("Mark", "i32/T"),
      ),
      (
        "(passive-elements targets Step [keep])",
        @dx.MissingImpl("Mark", "i32/T"),
      ),
      (
        "(fn (f T) [] (FnRef T T) (ref/func keep))",
        @dx.MissingImpl("Mark", "T"),
      ),
      (
        "(fn (id A) [(x A)] A x) (fn f [] (FnRef i32/T bool/T) (ref/func id))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn (id A B) [(x A)] A x) (fn f [] Step (ref/func id))",
        @dx.CannotInfer("B"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "named generic callbacks share an adapter per concrete signature" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn (identity T) [(x T)] T x)
        #|(fn first [] (-> i32/T i32/T) identity)
        #|(fn again [] (-> i32/T i32/T) identity)
        #|(fn wide [] (-> i64/T i64/T) identity)
      ),
    ),
  )
  assert_true(wat.contains("(func $lambda0 "))
  assert_true(wat.contains("(func $lambda1 "))
  assert_false(wat.contains("(func $lambda2 "))
}

///|
test "aliases preserve nominal identity and generic parameter scope" {
  let source = @dx.read(
    "(type/alias Ref Cell) (struct Cell [(v i32/T)]) (fn (read-value Cell) [(x Ref) (unused Cell)] i32/T (get x v)) (fn answer [] i32/T (read-value (new Ref 42) true))",
  )
  let direct = @dx.read(
    "(struct Cell [(v i32/T)]) (fn (read-value A) [(x Cell) (unused A)] i32/T (get x v)) (fn answer [] i32/T (read-value (new Cell 42) true))",
  )
  assert_eq(@dx.compile_wat(source), @dx.compile_wat(direct))
}

///|
test "aliases through an imported module retain visibility and opaque representation" {
  let modules = {
    "pkg/types": "(struct/opaque Secret []) (type/alias T Secret)",
    "bridge": "(import pkg/types) (type/alias Wrapped types/T)",
  }
  for
    entry in [
      (
        "(import bridge) (fn f [(x pkg/types/T)] unit/T ())",
        @dx.MissingImport("pkg/types/T"),
      ),
      (
        "(import bridge) (fn f [] bridge/Wrapped (new bridge/Wrapped))",
        @dx.OpaqueRecord("pkg/types/Secret"),
      ),
    ] {
    let (source, expected) = entry
    let forms = @dx.read(source)
    let outcome = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(outcome == Some(expected), msg=source)
  }
}

///|
test "long forward alias chains resolve without recursive compiler calls" {
  let source = StringBuilder()
  for i in 0..<10000 {
    source.write_string("(type/alias A\{i} A\{i + 1}) ")
  }
  source.write_string("(type/alias A10000 i32/T) (fn answer [] A0 42)")
  assert_true(
    @dx.compile_wat(@dx.read(source.to_string())).contains("i32.const 42"),
  )
}

///|
test "an identity alias in a recursive enum preserves its Wasm layout" {
  let through_alias = @dx.read(
    "(type/alias (Id A) A) (enum (Tree T) (Leaf T) (Branch (Tree (Id T)))) (fn leaf [] (Tree i32/T) (variant (Tree i32/T) Leaf 42))",
  )
  let direct = @dx.read(
    "(enum (Tree T) (Leaf T) (Branch (Tree T))) (fn leaf [] (Tree i32/T) (variant (Tree i32/T) Leaf 42))",
  )
  assert_eq(@dx.compile_wat(through_alias), @dx.compile_wat(direct))
}

///|
test "a trait's parent must be visible in its declaring module" {
  let modules = { "traits/child": "(trait Child :extends Base)" }
  let forms = @dx.read("(import traits/child) (trait Base (f [Self] i32/T))")
  let err = try {
    ignore(@dx.compile_wat_with_modules(forms, modules))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err == Some(@dx.UnknownTrait("Base")))
}

///|
test "mutual prerequisites are rejected before checking implementations" {
  let forms = @dx.read(
    "(trait First :extends Second) (trait Second :extends First)",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.CyclicTrait("First" | "Second")))
}

///|
test "diamond and explicitly qualified calls emit identical Wasm" {
  let declarations = "(trait Root (n [Self] i32/T)) (trait L :extends Root) (trait R :extends Root) (trait Leaf :extends L R) (impl Leaf i32/T) (impl R i32/T) (impl L i32/T) (impl Root i32/T (n read)) (fn/private read [(x i32/T)] i32/T x)"
  let source = declarations + " (fn run [] i32/T (method Leaf n 42))"
  let direct = declarations + " (fn run [] i32/T (method Root n 42))"
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(direct)),
  )
}

///|
test "a default can name a generic function through a module alias" {
  let modules = {
    "data/defaults": "(fn (identity T) [(x T)] T x)",
    "data/api": "(import data/defaults :as d) (trait Copy (copy [Self] Self :default d/identity))",
  }
  let forms = @dx.read(
    "(import data/api) (impl api/Copy i32/T) (fn run [] i32/T (method api/Copy copy 42))",
  )
  let wat = @dx.compile_wat_with_modules(forms, modules)
  assert_true(wat.contains("i32.const 42"))
  assert_true(wat.contains("call"))
}

///|
test "map key operations check hashing, equality and ordering bounds" {
  for
    (body, trait_name) in [
      (
        "(import std/hash) (fn code [(k Key)] i32/T 0) (impl hash/Hash Key (hash code))",
        "equal/Eq",
      ),
      ("(fn make [] (m/T Key i32/T) (m/create))", "std/hash/Hash"),
      ("(fn keys [(t (m/T Key i32/T))] (array/T Key) (m/keys t))", "order/Ord"),
    ] {
    let forms = @dx.read("(import std/map :as m) (struct Key []) " + body)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.MissingImpl(trait_name, "Key")))
  }
}

///|
test "key enumeration needs no ordering on the value type" {
  let source =
    #|(import std/map :as m)
    #|(struct Payload [(n i32/T)])
    #|(fn names [(table (m/T text/T Payload))] (array/T text/T) (m/keys table))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"names\")"))
}

///|
test "module loader receives each reachable user module once across a cycle" {
  let calls = []
  let forms = @dx.read("(import a) (import b) (a/answer)")
  let _ = @dx.compile_wat_with_loader(forms, name => {
    calls.push(name)
    match name {
      "a" => "(import b) (fn answer [] i32/T (b/value))"
      "b" => "(import a) (import std/option) (fn value [] i32/T 42)"
      _ => raise @dx.UnknownModule(name)
    }
  })
  assert_eq(calls, ["a", "b"])
}

///|
test "relaxed lane selection checks three vector operands" {
  for shape in ["i8x16", "i16x8", "i32x4", "i64x2"] {
    let name = shape + "/relaxed-lane-select"
    let source = "(fn pick [(a v128/T) (b v128/T) (mask v128/T)] v128/T (" +
      name
    let wat = @dx.compile_wat(@dx.read(source + " a b mask))"))
    assert_true(wat.contains(shape + ".relaxed_laneselect"))
    for
      (args, expected) in [
        (" a b", @dx.WrongArity(name, 3)),
        (" a b mask a", @dx.WrongArity(name, 3)),
        (" 0 b mask", @dx.TypeMismatch("v128/T", "i32/T")),
        (" a 0 mask", @dx.TypeMismatch("v128/T", "i32/T")),
        (" a b 0", @dx.TypeMismatch("v128/T", "i32/T")),
      ] {
      let forms = @dx.read(source + args + "))")
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_true(err == Some(expected), msg=name + args)
    }
  }
}

///|
test "relaxed extrema use the native instruction for each float shape" {
  for shape in ["f32x4", "f64x2"] {
    for op in ["min", "max"] {
      let source = "(fn f [(a v128/T) (b v128/T)] v128/T (" +
        shape +
        "/relaxed-" +
        op +
        " a b))"
      assert_true(
        @dx.compile_wat(@dx.read(source)).contains(shape + ".relaxed_" + op),
      )
    }
  }
}

///|
test "relaxed truncation preserves source shape and signedness" {
  for
    (op, opcode) in [
      ("f32x4", "f32x4_s"),
      ("f32x4-unsigned", "f32x4_u"),
      ("f64x2-zero", "f64x2_s_zero"),
      ("f64x2-unsigned-zero", "f64x2_u_zero"),
    ] {
    let name = "i32x4/relaxed-truncate-" + op
    let forms = @dx.read("(fn convert [(x v128/T)] v128/T (" + name + " x))")
    assert_true(
      @dx.compile_wat(forms).contains("i32x4.relaxed_trunc_" + opcode),
    )
  }
}

///|
test "logical negation lowers a boolean operand to eqz" {
  let wat = @dx.compile_wat(@dx.read("(fn flip [(b bool/T)] bool/T (! b))"))
  assert_true(wat.contains("i32.eqz"))
}

///|
test "non-null tables reject nullable initialization and writes" {
  let prefix = "(fn f [] i32/T 42) (table dst non-null-funcref 2 :init (ref/func f)) (table src funcref 2) "
  for
    (decl, expected) in [
      ("(table empty non-null-funcref 0)", @dx.InvalidTable),
      ("(table bad non-null-funcref 1 :init (ref/null-func))", @dx.InvalidTable),
      (
        "(import/global seed \"env\" \"seed\" funcref) (table bad non-null-funcref 1 :init (global/get seed))",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
      ("(elements dst 0 [(ref/null-func)])", @dx.InvalidElements),
      (
        "(passive-elements seg [f (ref/null-func)]) (fn bad [] unit/T (table/init dst seg 0 0 0))",
        @dx.InvalidElements,
      ),
      ("(fn bad [] unit/T (table/copy dst src 0 0 0))", @dx.InvalidTable),
      (
        "(fn bad [] unit/T (table/set dst 0 (table/get src 0)))",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
      (
        "(fn bad [] unit/T (table/fill dst 0 (ref/null-func) 0))",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
      (
        "(fn bad [(seed funcref)] i32/T (table/grow dst seed 0))",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
    ] {
    let forms = @dx.read(prefix + decl)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=decl)
  }
}

///|
test "native function references check dX signatures and preserve tail position" {
  let base = "(fn add [(n i32/T)] i32/T (+ n 1)) (fn run [(f (FnRef i32/T i32/T))] i32/T (apply f 41)) "
  let wat = @dx.compile_wat(
    @dx.read(base + "(fn answer [] i32/T (run (ref/func add)))"),
  )
  assert_true(wat.contains("(return_call_ref $native"))
  for
    (source, expected) in [
      (
        "(fn bad [] (FnRef bool/T i32/T) (ref/func add))",
        @dx.TypeMismatch("(FnRef bool/T i32/T)", "(FnRef i32/T i32/T)"),
      ),
      (
        "(fn bad [] (FnRef i32/T bool/T) (ref/func add))",
        @dx.TypeMismatch("(FnRef i32/T bool/T)", "(FnRef i32/T i32/T)"),
      ),
      (
        "(fn bad [(p (FnRef i32/T i32/T))] i32/T (p true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn bad [(p (FnRef i32/T i32/T))] i32/T (p))", @dx.WrongArity("p", 1)),
      (
        "(fn bad [(p funcref)] i32/T (apply p 42))",
        @dx.ExpectedCallable("funcref"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "mixed recursion groups keep record and array positions through visibility changes" {
  for suffix in ["", "/private"] {
    for
      (element, ref_type) in [
        ("R0000000009", "(ref $r0)"),
        ("(Nullable R0000000009)", "(ref null $r0)"),
      ] {
      let source = "(struct" +
        suffix +
        " R0000000009 [(mut field0 (Nullable R0000000010))])" +
        "(type/alias" +
        suffix +
        " R0000000010 (array/T " +
        element +
        "))" +
        "(fn run [] unit/T (do (new R0000000009 (ref/null R0000000010)) ()))"
      let wat = @dx.compile_wat(@dx.read(source))
      assert_true(
        wat.contains(
          "(rec (type $r0 (struct (field (mut (ref null $a0))))) (type $a0 (array (mut " +
          ref_type +
          "))))",
        ),
        msg=wat,
      )
    }
  }
}

///|
test "recursive arrays sort by expanded width then spelling and reuse equal elements" {
  for suffix in ["", "/private"] {
    let source =
      #|(structSUFFIX R0000000009 [(a A) (b B) (c C) (d D) (again A2)])
      #|(type/aliasSUFFIX D (array/T B))
      #|(type/aliasSUFFIX C (array/T (Nullable A)))
      #|(type/aliasSUFFIX B (array/T (Nullable R0000000009)))
      #|(type/aliasSUFFIX A (array/T R0000000009))
      #|(type/aliasSUFFIX A2 (array/T R0000000009))
      #|(fn run [] i32/T (array/length (array/literal R0000000009)))
    let wat = @dx.compile_wat(
      @dx.read(source.replace_all(old="SUFFIX", new=suffix)),
    )
    assert_eq(wat.split("(array (mut ").count(), 5)
    assert_true(
      wat.contains(
        "(type $a2 (array (mut (ref $r0)))) (type $a0 (array (mut (ref null $r0)))) (type $a3 (array (mut (ref null $a2)))) (type $a1 (array (mut (ref $a0))))",
      ),
      msg=wat,
    )
  }
}

///|
test "native callbacks preserve nominal type identity in recursive records" {
  let source =
    #|(struct Box [(value i32/T) (read (FnRef Box (array/T i32/T)))])
    #|(struct Other [(value i32/T) (read (FnRef Other (array/T i32/T)))])
    #|(fn unbox [(item Box)] (array/T i32/T) (array/literal i32/T (get item value)))
  let wat = @dx.compile_wat(
    @dx.read(source + "(fn make [] Box (new Box 42 (ref/func unbox)))"),
  )
  assert_eq(wat.split("(rec ").count(), 3)
  assert_true(wat.contains("(export \"unbox\") (type $native"))
  let forms = @dx.read(
    source + "(fn bad [] Other (new Other 42 (ref/func unbox)))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(
    error ==
    Some(
      @dx.TypeMismatch(
        "(FnRef Other (array/T i32/T))", "(FnRef Box (array/T i32/T))",
      ),
    ),
  )
}

///|
test "function element segments accept only immutable matching globals" {
  let base =
    #|(import/global seed "m" "f" funcref)
    #|(global (mut current) funcref (global/get seed))
    #|(table hooks funcref 2)
  let wat = @dx.compile_wat(
    @dx.read(
      base +
      (
        #|(elements hooks 0 [(global/get seed)])
        #|(passive-elements callbacks [(global/get seed)])
      ),
    ),
  )
  assert_true(
    wat.contains("(elem (table 0) (i32.const 0) funcref (global.get 0))"),
  )
  assert_true(wat.contains("(elem $segment0 funcref (global.get 0))"))
  for
    (form, expected) in [
      (
        "(elements hooks 0 [(global/get current)])",
        @dx.MutableGlobalInitializer("current"),
      ),
      (
        "(passive-elements callbacks non-null-funcref [(global/get seed)])",
        @dx.TypeMismatch("non-null-funcref", "funcref"),
      ),
    ] {
    let forms = @dx.read(base + form)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "typed tables and element segments enforce dX function signatures" {
  let base =
    #|(type/alias Unary (FnRef i32/T i32/T))
    #|(fn id [(n i32/T)] i32/T n)
    #|(fn flag [(n bool/T)] i32/T (if n 1 0))
    #|(table slots Unary 2 :init (ref/func id))
    #|(table raw non-null-funcref 2 :init (ref/func flag))
  let mismatch = @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)")
  for
    (source, expected) in [
      ("(table bad Unary 0)", @dx.InvalidTable),
      ("(table bad Unary 1 :init (ref/func flag))", mismatch),
      ("(elements slots 0 [flag])", mismatch),
      ("(elements slots 0 [(ref/null-func)])", @dx.InvalidElements),
      ("(passive-elements bad Unary [flag])", mismatch),
      ("(fn bad [] unit/T (table/set slots 0 (ref/func flag)))", mismatch),
      ("(fn bad [] i32/T (table/grow slots (ref/func flag) 0))", mismatch),
      ("(fn bad [] unit/T (table/fill slots 0 (ref/func flag) 0))", mismatch),
      (
        "(fn bad [] i32/T (table/call slots (return 0) [bool/T] i32/T true))", mismatch,
      ),
      ("(fn bad [] unit/T (table/copy slots raw 0 0 0))", @dx.InvalidTable),
      (
        "(passive-elements untyped [id]) (fn bad [] unit/T (table/init slots untyped 0 0 0))",
        @dx.InvalidElements,
      ),
    ] {
    let forms = @dx.read(base + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "callback global signatures and initializer mutability" {
  let base =
    #|(type/alias F (FnRef i32/T i32/T))
    #|(import/global (mut cell) "p" "cell" F)
    #|(fn id [(n i32/T)] i32/T n)
    #|(fn flag [(n bool/T)] i32/T (if n 1 0))
    #|(global seed F (as F (ref/func id)))
  let mismatch = @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)")
  for
    (source, expected) in [
      ("(global bad F (ref/func flag))", mismatch),
      ("(global bad F (ref/null-func))", @dx.InvalidGlobal),
      ("(global bad F (global/get cell))", @dx.MutableGlobalInitializer("cell")),
      (
        "(table slots F 1 :init (global/get cell))",
        @dx.MutableGlobalInitializer("cell"),
      ),
      (
        "(fn bad [] unit/T (global/set seed (ref/func id)))",
        @dx.ImmutableGlobal("seed"),
      ),
      ("(fn bad [] unit/T (global/set cell (ref/func flag)))", mismatch),
      (
        "(global bad (FnRef i32/T bool/T) (global/get seed))",
        @dx.TypeMismatch("(FnRef i32/T bool/T)", "(FnRef i32/T i32/T)"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "imported callbacks preserve dX parameter and result types" {
  let base =
    #|(type/alias F (FnRef i32/T i32/T))
    #|(import/fn forward "env" "forward" [F] F)
    #|(fn flag [(x bool/T)] i32/T (if x 1 0))
  for
    (source, expected) in [
      (
        "(fn bad [] F (forward (ref/func flag)))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
      (
        "(fn bad [(f F)] (FnRef i32/T bool/T) (forward f))",
        @dx.TypeMismatch("(FnRef i32/T bool/T)", "(FnRef i32/T i32/T)"),
      ),
      (
        "(struct/private State [(n i32/T)]) (import/fn leak \"env\" \"leak\" [(FnRef State i32/T)] i32/T)",
        @dx.PrivateTypeInInterface("State"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "heap types emit in dependency order across a long chain" {
  let source = StringBuilder()
  for i in 0..<3000 {
    source.write_string("(struct S\{i} [(next S\{i+1})]) ")
  }
  source.write_string("(struct S3000 [(n i32/T)])")
  let wat = @dx.compile_wat(@dx.read(source.to_string()))
  assert_true(
    wat.has_prefix("(module (type $r3000 (struct (field i32))) (type $r2999"),
  )
  assert_false(wat.contains("(rec "))
}

///|
test "two-result calls preserve callback argument and field signatures" {
  let base =
    #|(import std/pair)
    #|(type/alias Step (FnRef i32/T i32/T))
    #|(import/values choose "env" "choose" [Step] (pair/T Step (FnRef bool/T i32/T)))
    #|(fn flag [(b bool/T)] i32/T (if b 1 0))
  for
    (body, expected) in [
      (
        "(fn bad [] unit/T (do (choose (ref/func flag)) ()))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
      (
        "(fn bad [(s Step)] i32/T (let [_ flag] (choose s) (flag 1)))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn bad [(s Step)] (pair/T Step unit/T) (pair/make s ())) (export/values \"bad-out\" bad)",
        @dx.ExpectedWasmResultPair("(pair/T (FnRef i32/T i32/T) unit/T)"),
      ),
    ] {
    let forms = @dx.read(base + body)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=body)
  }
}

///|
test "function reference tag payloads retain dX signatures in generic bodies" {
  let base =
    #|(tag callback [(FnRef i32/T i32/T)])
    #|(fn flag [(x bool/T)] i32/T (if x 1 0))
  let generic =
    #|(fn (recover A) [(input A) (predicate (FnRef A bool/T))] i32/T
    #|  (try 0 (catch callback [next] (next 41))))
  ignore(@dx.compile_wat(@dx.read(base + generic)))
  for
    (source, expected) in [
      (
        "(fn (bad A) [(x A)] i32/T (throw callback (ref/func flag)))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
      (
        "(fn (bad A) [(x A)] i32/T (try 0 (catch callback [f] (f false))))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn bad [] i32/T (throw callback (ref/null-func)))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "funcref"),
      ),
      (
        "(struct/private Inner []) (tag leak [(FnRef Inner i32/T)])",
        @dx.PrivateTypeInInterface("Inner"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "optional callback refinement preserves signatures and Wasm equality rules" {
  let base =
    #|(type/alias Step (FnRef i32/T i32/T))
    #|(type/alias Maybe (Nullable Step))
    #|(fn flag [(x bool/T)] i32/T (if x 1 0))
  for
    (source, expected) in [
      (
        "(fn bad [(f Maybe)] i32/T (apply f 0))",
        @dx.ExpectedCallable("(Nullable (FnRef i32/T i32/T))"),
      ),
      (
        "(fn bad [(f Maybe)] bool/T (ref/same f f))",
        @dx.ExpectedGCReference("(Nullable (FnRef i32/T i32/T))"),
      ),
      (
        "(fn bad [(f Maybe)] i32/T (match f (null 0) ((non-null step) (step true))))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn bad [] Maybe (ref/nullable (ref/func flag)))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(Nullable (FnRef bool/T i32/T))",
        ),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "nullable callback tables check signatures and transfer direction" {
  let base =
    #|(type/alias F (FnRef i32/T i32/T))
    #|(type/alias G (FnRef bool/T i32/T))
    #|(type/alias Slot (Nullable F))
    #|(fn id [(n i32/T)] i32/T n)
    #|(fn flag [(b bool/T)] i32/T (if b 1 0))
    #|(table slots Slot 1)
    #|(table full F 1 :init (ref/func id))
  for
    (source, expected) in [
      (
        "(table bad Slot 1 :init (ref/func flag))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
      (
        "(elements slots 0 [(ref/null G)])",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(Nullable (FnRef bool/T i32/T))",
        ),
      ),
      ("(elements slots 0 [(ref/null-func)])", @dx.InvalidElements),
      (
        "(fn bad [] unit/T (table/set slots 0 (ref/func flag)))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(FnRef bool/T i32/T)",
        ),
      ),
      ("(fn bad [] unit/T (table/copy full slots 0 0 0))", @dx.InvalidTable),
      (
        "(passive-elements patch Slot [id]) (fn bad [] unit/T (table/init full patch 0 0 0))",
        @dx.InvalidElements,
      ),
      (
        "(fn bad [] i32/T (table/call slots 0 [bool/T] i32/T true))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "nullable callback globals and imports enforce their declared types" {
  let base =
    #|(type/alias F (FnRef i32/T i32/T))
    #|(type/alias G (FnRef bool/T i32/T))
    #|(type/alias Slot (Nullable F))
    #|(global empty Slot (ref/null F))
    #|(import/fn lookup "p" "lookup" [Slot] Slot)
    #|(fn flag [(x bool/T)] i32/T (if x 1 0))
  for
    (source, expected) in [
      (
        "(global bad Slot (ref/null G))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(Nullable (FnRef bool/T i32/T))",
        ),
      ),
      (
        "(global bad Slot (ref/func flag))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
      ),
      (
        "(global bad F (global/get empty))",
        @dx.TypeMismatch(
          "(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [] F (lookup (global/get empty)))",
        @dx.TypeMismatch(
          "(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [(f (Nullable G))] Slot (lookup f))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(Nullable (FnRef bool/T i32/T))",
        ),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "element array instructions preserve segment signatures and mutable array invariance" {
  let base =
    #|(type/alias Step (FnRef i32/T i32/T))
    #|(type/alias Slot (Nullable Step))
    #|(fn inc [(x i32/T)] i32/T (+ x 1))
    #|(passive-elements full Step [inc])
    #|(passive-elements optional Slot [(ref/null Step) inc])
    #|(passive-elements inferred [inc])
  let ok = @dx.read(
    base +
    "(fn make [] (array/T non-null-funcref) (array/from-elements inferred 0 1))",
  )
  ignore(@dx.compile_wat(ok))
  for
    (source, expected) in [
      (
        "(fn bad [] (array/T Slot) (array/from-elements full 0 1))",
        @dx.TypeMismatch(
          "(array/T (Nullable (FnRef i32/T i32/T)))", "(array/T (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [(xs (array/T Step))] unit/T (array/init-elements optional xs 0 0 0))",
        @dx.TypeMismatch(
          "(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [(xs (array/T (FnRef bool/T i32/T)))] unit/T (array/init-elements full xs 0 0 0))",
        @dx.TypeMismatch("(FnRef bool/T i32/T)", "(FnRef i32/T i32/T)"),
      ),
      (
        "(fn bad [(xs (array/T Step))] unit/T (array/init-elements inferred xs 0 0 0))",
        @dx.TypeMismatch("(FnRef i32/T i32/T)", "non-null-funcref"),
      ),
      (
        "(fn bad [] i32/T (do (array/init-elements full (return 7) 0 true 0) 0))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "GC array copies widen elements but preserve mutable array invariance" {
  let forms = @dx.read(
    (
      #|(fn widen [(a (array/T (Nullable eq/T))) (b (array/T i31/T))] unit/T (array/copy a 0 b 0 1))
      #|(fn erase [(a (array/T arrayref)) (b (array/T byte-array/T))] unit/T (array/copy a 0 b 0 1))
      #|(fn nullable [(a (array/T (Nullable structref))) (b (array/T structref))] unit/T (array/copy a 0 b 0 1))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("array.copy"))
  for
    (body, expected) in [
      (
        "(fn bad [(a (array/T eq/T)) (b (array/T (Nullable i31/T)))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch("eq/T", "(Nullable i31/T)"),
      ),
      (
        "(fn bad [(a (array/T i31/T)) (b (array/T eq/T))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch("i31/T", "eq/T"),
      ),
      (
        "(fn bad [(a (array/T i31/T))] (array/T eq/T) a)",
        @dx.TypeMismatch("(array/T eq/T)", "(array/T i31/T)"),
      ),
      (
        "(fn bad [(a (array/T (array/T eq/T))) (b (array/T (array/T i31/T)))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch("(array/T eq/T)", "(array/T i31/T)"),
      ),
    ] {
    let input = @dx.read(body)
    let error = try {
      ignore(@dx.compile_wat(input))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "array writes check callback assignment without widening mutable arrays" {
  let base =
    #|(type/alias F (FnRef i32/T i32/T))
    #|(type/alias G (FnRef bool/T i32/T))
    #|(type/alias Slot (Nullable F))
    #|(fn flag [(value bool/T)] i32/T (if value 1 0))
  for
    (source, expected) in [
      (
        "(fn bad [(a (array/T F)) (b (array/T Slot))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch(
          "(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [(a (array/T Slot)) (b (array/T G))] unit/T (array/copy a 0 b 0 0))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(FnRef bool/T i32/T)",
        ),
      ),
      (
        "(fn bad [(a (array/T Slot))] unit/T (array/set a 0 (ref/func flag)))",
        @dx.TypeMismatch(
          "(Nullable (FnRef i32/T i32/T))", "(FnRef bool/T i32/T)",
        ),
      ),
      (
        "(fn bad [(a (array/T F))] unit/T (array/fill a 0 (ref/null F) 0))",
        @dx.TypeMismatch(
          "(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [(a (array/T F))] (array/T Slot) a)",
        @dx.TypeMismatch(
          "(array/T (Nullable (FnRef i32/T i32/T)))", "(array/T (FnRef i32/T i32/T))",
        ),
      ),
      (
        "(fn bad [] i32/T (do (array/copy (return 1) 0 false 0 0) 0))",
        @dx.ExpectedArray("bool/T"),
      ),
      (
        "(fn bad [(a (array/T F))] i32/T (do (array/fill a 0 (return 1) true) 0))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(base + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "vector clients preserve element types and cannot access capacity storage" {
  let prelude = "(import std/vector :as v) "
  for
    (source, expected) in [
      (
        "(import std/equal) (struct Token []) (fn bad [(xs (v/T Token))] bool/T (equal/same xs xs))",
        @dx.MissingImpl("equal/Eq", "Token"),
      ),
      (
        "(import std/order) (struct Token []) (fn bad [(xs (v/T Token))] order/T (order/compare xs xs))",
        @dx.MissingImpl("order/Ord", "Token"),
      ),
      (
        "(fn bad [(xs (v/T i32/T))] unit/T (v/push xs true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn bad [(xs (v/T i32/T))] i32/T (get xs size))",
        @dx.OpaqueRecord("vector/T"),
      ),
    ] {
    let forms = @dx.read(prelude + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "collecting an iterator preserves its item type through package aliases" {
  let base =
    #|(import std/iter :as cursor)
    #|(import std/array :as arrays)
    #|(fn (collect A) [(source (cursor/T A))] (array/T A) (arrays/of-iter source))
  let forms = @dx.read(
    base + "(fn bad [(xs (cursor/T bool/T))] (array/T i32/T) (collect xs))",
  )
  let actual = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_true(
    actual == Some(@dx.TypeMismatch("(array/T i32/T)", "(array/T bool/T)")),
  )
}

///|
test "a client can match Wasm function-section errors and index the result" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(fn first [(b byte-array/T)] i32/T
      #|  (match (w/function-type-indices b)
      #|    ((Ok ids) (if (= (array/length ids) 0) -1 (array/get ids 0)))
      #|    ((Err (TrailingBytes at)) at)
      #|    ((Err (Read _)) -2)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"first\")"))
}

///|
test "a client can inspect code body offsets and sizes" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(fn body-end [(bytes byte-array/T)] i32/T
      #|  (match (w/code-bodies bytes)
      #|    ((Ok xs) (if (= (array/length xs) 0) 0
      #|      (let body (array/get xs 0) (+ (get body offset) (get body length)))))
      #|    ((Err (TrailingBytes at)) at)
      #|    ((Err (Read _)) -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"body-end\")"))
}

///|
test "body locals expose a count and absolute instruction offset" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(fn first [(b byte-array/T) (body w/CodeBody)] i32/T
      #|  (match (w/body-locals b body)
      #|    ((Ok locals) (get locals instructions-offset))
      #|    ((Err (TooManyLocals at)) at)
      #|    ((Err _) -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"first\")"))
}

///|
test "standalone function type exposes ordered parameter and result vectors" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(import std/list)
      #|(fn arity [(bytes byte-array/T)] i32/T
      #|  (match (w/function-type bytes 0 (byte-array/length bytes))
      #|    ((Ok entry)
      #|      (let [sig next] entry (list/fold (get sig results) 0 (lambda [n ty] (+ n 1)))))
      #|    ((Err (ExpectedFunction at)) at)
      #|    ((Err _) -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"arity\")"))
}

///|
test "composite reader exposes mutable array element descriptors" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(fn mutable-array [(b byte-array/T)] bool/T
      #|  (match (w/composite-type b 0 (byte-array/length b))
      #|    ((Ok entry) (let [ty next] entry (match ty ((Array field) (get field mutable)) (_ false))))
      #|    ((Err _) false)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"mutable-array\")"))
}

///|
test "type section clients resolve a function signature by module type index" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(import std/list)
      #|(fn results [(b byte-array/T) (index i32/T)] i32/T
      #|  (match (w/type-section b)
      #|    ((Ok section) (match (w/function-type-at section index)
      #|      ((Ok sig) (list/fold (get sig results) 0 (lambda [n ty] (+ n 1))))
      #|      ((Err (NotFunctionType _)) -1)
      #|      ((Err (UnknownTypeIndex _)) -2)))
      #|    ((Err _) -3)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"results\")"))
}

///|
test "a dX client can reuse a Wasm function interface for named signature lookup" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(import std/list)
      #|(fn arity [(view w/FunctionInterface) (name text/T)] i32/T
      #|  (match (w/exported-function view name)
      #|    ((Ok sig) (list/fold (get sig parameters) 0 (lambda [n ty] (+ n 1))))
      #|    ((Err (UnknownExport _)) -1)
      #|    ((Err (NotFunctionExport _)) -2)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"arity\")"))
}

///|
test "opaque enum constructors and nested patterns belong to their declaring module" {
  let modules = {
    "vault": (
      #|(struct/private (Cell A) [(value A)])
      #|(enum/opaque (T A) (Empty) (Stored (Cell A)))
      #|(type/alias Number (T i32/T))
      #|(fn (make A) [(x A)] (T A) (variant T Stored (new (Cell A) x)))
      #|(fn (read A) [(v (T A)) (fallback A)] A
      #|  (match v ((Stored cell) (get cell value)) ((Empty) fallback)))
    ),
  }
  for
    expr in [
      "(fn forge [] vault/Number (variant vault/Number Empty))", "(fn forge [] (vault/T i32/T) (variant vault/T Empty))",
      "(fn forge [] i32/T (let x (variant vault/T Missing 42) 0))", "(fn forge [] (vault/T i32/T) (variant (vault/T i32/T) Empty))",
      "(fn read [(x vault/Number)] i32/T (match x ((Stored c) 1) (_ 0)))", "(fn read [(x vault/Number)] i32/T (match x ((:or (Empty) (Other)) 1) (_ 0)))",
      "(enum Box (Wrap vault/Number)) (fn read [(x Box)] bool/T (match x ((Wrap (Empty)) true) (_ false)))",
      "(fn (peek A) [(x (vault/T A))] bool/T (match x ((Empty) true) (_ false))) (fn read [] bool/T (peek (vault/make 1)))",
    ] {
    let error = try {
      ignore(
        @dx.compile_wat_with_modules(
          @dx.read("(import vault) " + expr),
          modules,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.OpaqueEnum("vault/T")))
  }
  let source =
    #|(import vault)
    #|(enum Box (Wrap vault/Number))
    #|(fn sum [(box Box)] i32/T
    #|  (match box ((Wrap v) (vault/read v 0))))
    #|(fn run [] i32/T (sum (variant Box Wrap (vault/make 42))))
  assert_true(
    @dx.compile_wat_with_modules(@dx.read(source), modules).contains(
      "struct.get",
    ),
  )
}

///|
test "queue collection preserves the iterator item type" {
  let source =
    #|(import std/iter)
    #|(import std/queue)
    #|(fn (collect A) [(items (iter/T A))] (queue/T A) (queue/of-iter items))
    #|(fn run [] (queue/T i32/T) (collect (iter/range 0 3)))
  ignore(@dx.compile_wat(@dx.read(source)))
  let bad =
    #|(import std/iter)
    #|(import std/queue)
    #|(fn bad [] (queue/T bool/T) (queue/of-iter (iter/range 0 3)))
  let error = try {
    ignore(@dx.compile_wat(@dx.read(bad)))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "queue clients use its public API and cannot forge an empty case" {
  let source =
    #|(import std/queue)
    #|(fn push-one [(q (queue/T i32/T))] (queue/T i32/T) (queue/push q 1))
    #|(fn first [(q (queue/T i32/T))] i32/T
    #|  (match (queue/peek q) ((Some x) x) ((None) -1)))
  assert_true(@dx.compile_wat(@dx.read(source)).contains("(export \"first\")"))
  let error = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          "(import std/queue) (fn fake [] (queue/T i32/T) (variant queue/T Empty))",
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.OpaqueEnum("queue/T")))
}

///|
test "two-result exports preserve enum heap types and nullability" {
  let source =
    #|(import std/pair)
    #|(enum/opaque Slot (Free) (Used i32/T))
    #|(fn/private values [(s Slot)] (pair/T Slot (Nullable Slot))
    #|  (pair/make s (ref/nullable s)))
    #|(export/values "values" values)
  let wat = @dx.compile_wat(@dx.read(source))
  // Importing other enums can change the emitted heap type index.
  let paired = wat
    .split("(result (ref $e")
    .any(part => {
      let index = part.split(")").next().unwrap_or("")
      index.length() > 0 &&
      part.has_prefix("\{index}) (ref null $e\{index}))") &&
      wat.contains(
        "(type $e\{index}c1 (sub final $e\{index} (struct (field i32) (field i32))))",
      )
    })
  assert_true(paired)
}

///|
test "wildcards can discard a monomorphic opaque value without disclosing its cases" {
  let modules = { "ticket": "(enum/opaque T (Secret))" }
  let forms = @dx.read(
    "(import ticket) (fn ignore [(x ticket/T)] bool/T (match x (_ true)))",
  )
  assert_true(
    @dx.compile_wat_with_modules(forms, modules).contains("(export \"ignore\")"),
  )
  for
    (pattern, expected) in [
      ("((Guess) true)", @dx.OpaqueEnum("ticket/T")),
      ("(_ :when true true)", @dx.MissingCase("ticket/T", "_")),
    ] {
    let forms = @dx.read(
      "(import ticket) (fn reveal [(x ticket/T)] bool/T (match x " +
      pattern +
      "))",
    )
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "queue comparisons require the corresponding trait on the element type" {
  let prelude = "(import std/queue) (import std/equal) (import std/order) (struct Key []) "
  for
    (expr, expected) in [
      (
        "(fn test [(q (queue/T Key))] bool/T (equal/same q q))",
        @dx.MissingImpl("equal/Eq", "Key"),
      ),
      (
        "(fn test [(q (queue/T Key))] order/T (order/compare q q))",
        @dx.MissingImpl("order/Ord", "Key"),
      ),
    ] {
    let forms = @dx.read(prelude + expr)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "iterator selections preserve item types with explicit and omitted sizes" {
  let source =
    #|(import std/iter)
    #|(struct Entry [(value text/T)])
    #|(fn rows [(items (array/T Entry))] (iter/T (array/T Entry))
    #|  (iter/chain (iter/combinations items :size 2) (iter/permutations items)))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "iterator prefix predicates infer the source item type" {
  let forms = @dx.read(
    (
      #|(import std/iter)
      #|(struct Token [(space bool/T)])
      #|(fn word [(xs (iter/T Token))] (iter/T Token)
      #|  (iter/take-while
      #|    (iter/skip-while xs (lambda [t] (get t space)))
      #|    (lambda [t] (! (get t space)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"word\")"))
}

///|
test "iterator scan infers a distinct accumulator type from the seed" {
  let forms = @dx.read(
    (
      #|(import std/iter)
      #|(fn flags [(xs (iter/T i32/T))] (iter/T bool/T)
      #|  (iter/scan xs false (lambda [seen n] (if seen true (= n 0)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"flags\")"))
}

///|
test "unfold tracks separate item and state types through the callback" {
  let forms = @dx.read(
    (
      #|(import std/iter)
      #|(import std/option)
      #|(import std/pair)
      #|(fn once [] (iter/T text/T)
      #|  (iter/unfold true (lambda [more]
      #|    (if more (variant option/T Some (pair/make "item" false)) (variant option/T None)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"once\")"))
}

///|
test "nested pair let patterns check every node and keep names unique" {
  let prelude = "(import std/pair) (struct Lookalike [(first i32/T) (second i32/T)]) "
  for
    (source, expected) in [
      ("(let [[x _] [_ x]] unknown x)", @dx.DuplicateName("x")),
      ("(let [a [b]] unknown a)", @dx.InvalidPattern),
      ("(let [[a b] _] (pair/make true 1) a)", @dx.ExpectedPair("bool/T")),
      (
        "(let [_ [a b]] (pair/make 0 (new Lookalike 1 2)) a)",
        @dx.ExpectedPair("Lookalike"),
      ),
    ] {
    let forms = @dx.read(prelude + "(fn test [] i32/T " + source + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "deep named calls preserve the type diagnostic at their innermost operand" {
  let source = StringBuilder()
  source.write_string("(fn (id A) [(x A)] A x) (fn bad [] i32/T ")
  for i = 0; i < 4000; i = i + 1 {
    source.write_string(if i % 2 == 0 { "(id " } else { "((id i32/T) " })
  }
  source.write_string("(as i32/T false)")
  for i = 0; i <= 4000; i = i + 1 {
    source.write_char(')')
  }
  let forms = @dx.read(source.to_string())
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "deep concrete constructors report an invalid innermost field" {
  for
    (declaration, prefix, inner, expected) in [
      (
        "(struct Box [(child Box)])",
        "(new Box ",
        "42",
        @dx.TypeMismatch("Box", "i32/T"),
      ),
      (
        "(enum Box (Leaf bool/T) (Wrap Box))",
        "(variant Box Wrap ",
        "(variant Box Leaf 42)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let source = StringBuilder()
    source.write_string(declaration + " (fn bad [] Box ")
    for i = 0; i < 400; i = i + 1 {
      source.write_string(prefix)
    }
    source.write_string(inner)
    for i = 0; i <= 400; i = i + 1 {
      source.write_char(')')
    }
    let forms = @dx.read(source.to_string())
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "deep projections diagnose the final field and exiting writes still check the RHS" {
  let source = StringBuilder()
  source.write_string(
    "(struct Node [(child Node)]) (fn bad [(n Node)] Node (get ",
  )
  for i = 0; i < 4000; i = i + 1 {
    source.write_string("(get ")
  }
  source.write_string("n")
  for i = 0; i < 4000; i = i + 1 {
    source.write_string(" child)")
  }
  source.write_string(" missing))")
  for
    (program, expected) in [
      (source.to_string(), @dx.UnknownField("Node", "missing")),
      (
        "(struct C [(mut n i32/T)]) (fn stop [] bool/T (set (as C (return true)) n false))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(program)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "deep closure and native reference calls diagnose the innermost argument" {
  for annotation in ["(-> i32/T i32/T)", "(FnRef i32/T i32/T)"] {
    let source = StringBuilder()
    source.write_string("(fn run [(f " + annotation + ")] i32/T ")
    for i = 0; i < 4000; i = i + 1 {
      source.write_string(if i % 2 == 0 { "(apply f " } else { "(f " })
    }
    source.write_string("false")
    for i = 0; i <= 4000; i = i + 1 {
      source.write_char(')')
    }
    let forms = @dx.read(source.to_string())
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.TypeMismatch("i32/T", "bool/T")))
    let tail = @dx.compile_wat(
      @dx.read("(fn relay [(f " + annotation + ")] i32/T (f 42))"),
    )
    assert_true(tail.contains("return_call_ref"))
  }
}

///|
test "module arithmetic operators respect arity, privacy and constant expression rules" {
  let library = "(fn (+ A) [(a A) (b A)] A a) (fn/private * [(a i32/T) (b i32/T)] i32/T a)"
  let modules = { "ops": library }
  let call = @dx.compile_wat_with_modules(
    @dx.read("(import ops :as o) (fn pick [] bool/T ((o/+ bool/T) true false))"),
    modules,
  )
  assert_true(call.contains("(export \"pick\")"))
  for
    (source, expected) in [
      ("(import ops) (fn wrong [] i32/T (ops/+ 1))", @dx.WrongArity("ops/+", 2)),
      ("(import ops) (fn wrong [] i32/T (ops/* 1 2))", @dx.UnknownExpression),
      ("(fn + [(a i32/T)] i32/T a)", @dx.InvalidName("+")),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
  let forms = @dx.read("(import ops)")
  let error = try {
    ignore(
      @dx.compile_wat_with_modules(forms, {
        "ops": library + " (global bad i32/T (i32/* 2 (+ 1 2)))",
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.InvalidGlobal))
}

///|
test "a Wasm instruction client can distinguish signed constants and local indices" {
  let forms = @dx.read(
    (
      #|(import std/list)
      #|(import std/wasm :as w)
      #|(fn first [(bytes byte-array/T) (body w/CodeBody)] i32/T
      #|  (match (w/body-instructions bytes body)
      #|    ((Ok (Link (F32Const bits) (Link (I32ReinterpretF32) _))) bits)
      #|    ((Ok (Link (F64Const bits) (Link (I64ReinterpretF64) _))) (i64/high-bits bits))
      #|    ((Ok (Link (I64Const n) (Link (I32WrapI64) _))) (i64/low-bits n))
      #|    ((Ok (Link (I64ExtendI32S) _)) 172)
      #|    ((Ok (Link (I64ExtendI32U) _)) 173)
      #|    ((Ok (Link (I32Const n) _)) n)
      #|    ((Ok (Link (LocalGet i) _)) i)
      #|    ((Ok (Link (GlobalGet i) _)) i)
      #|    ((Ok (Link (Call _ i) _)) i)
      #|    ((Ok (Link (ReturnCall _ i) _)) i)
      #|    ((Ok (Link (MemoryCopy dst src) _)) (- dst src))
      #|    ((Ok (Link (MemoryFill mem) _)) mem)
      #|    ((Ok (Link (CallIndirect _ ty table) _)) (- ty table))
      #|    ((Ok (Link (ReturnCallIndirect _ ty table) _)) (- ty table))
      #|    ((Ok (Link (TableGet table) _)) table)
      #|    ((Ok (Link (TableSet table) _)) table)
      #|    ((Ok (Link (TableSize table) _)) table)
      #|    ((Ok (Link (TableGrow table) _)) table)
      #|    ((Ok (Link (TableFill table) _)) table)
      #|    ((Ok (Link (TableCopy dst src) _)) (- dst src))
      #|    ((Ok (Link (TableInit segment table) _)) (- segment table))
      #|    ((Ok (Link (ElemDrop segment) _)) segment)
      #|    ((Ok (Link (MemorySize mem) _)) mem)
      #|    ((Ok (Link (MemoryGrow mem) _)) mem)
      #|    ((Ok (Link (Br i) _)) i)
      #|    ((Ok (Link (BrIf at depth) _)) (+ at depth))
      #|    ((Ok (Link (BrOnCast at depth _ _) _)) (+ at depth))
      #|    ((Ok (Link (BrOnCastFail _ depth _ target) _)) (if (get target nullable) depth -1))
      #|    ((Ok (Link (BrOnNull _ depth) _)) depth)
      #|    ((Ok (Link (BrOnNonNull _ depth) _)) depth)
      #|    ((Ok (Link (Block (Value (Reference ty)) (Link (BrOnNonNull _ depth) _)) _))
      #|      (if (get ty nullable) -1 depth))
      #|    ((Ok (Link (BrTable _ fallback) _)) fallback)
      #|    ((Ok (Link (Block (Empty) (Link (Loop _ (TypeIndex i) _) _)) _)) i)
      #|    ((Ok (Link (If _ (TypeIndex i) _ (Some _)) _)) i)
      #|    ((Ok (Link (GlobalSet i) _)) i)
      #|    ((Ok (Link (LocalSet i) _)) i)
      #|    ((Ok (Link (LocalTee i) _)) i)
      #|    ((Ok (Link (TryTable _ (Link (CatchRef tag depth) _) _) _)) (+ tag depth))
      #|    ((Ok (Link (TryTable _ (Link (Catch tag depth) _) _) _)) (+ tag depth))
      #|    ((Ok (Link (Throw index) _)) index)
      #|    ((Ok (Link (ThrowRef) _)) 10)
      #|    ((Ok (Link (Unreachable) _)) 0)
      #|    ((Ok (Link (Nop) _)) 1)
      #|    ((Ok (Link (Return) _)) 15)
      #|    ((Ok (Link (Drop) _)) 26)
      #|    ((Ok (Link (Select) _)) 27)
      #|    ((Ok (Link (I32Load arg) _)) (get arg memory))
      #|    ((Ok (Link (I64Load32U arg) _)) (get arg alignment-log2))
      #|    ((Ok (Link (I64Store32 arg) _)) (get arg memory))
      #|    ((Ok (Link (I64Load arg) _)) (get arg memory))
      #|    ((Ok (Link (I32Store arg) _)) (get arg alignment-log2))
      #|    ((Ok (Link (I64Store arg) _)) (get arg alignment-log2))
      #|    ((Ok (Link (RefNull (TypeIndex i)) _)) i)
      #|    ((Ok (Link (RefFunc i) _)) i)
      #|    ((Ok (Link (RefIsNull) _)) 209)
      #|    ((Ok (Link (RefEq) _)) 211)
      #|    ((Ok (Link (RefAsNonNull) _)) 212)
      #|    ((Ok (Link (ArrayLen) _)) 15)
      #|    ((Ok (Link (RefTest target) _)) (if (get target nullable) 21 20))
      #|    ((Ok (Link (RefCast target) _)) (match (get target heap) ((TypeIndex index) index) (_ -1)))
      #|    ((Ok (Link (TypedSelect (Numeric (I32))) _)) 28)
      #|    ((Ok (Link (TypedSelect (Reference ty)) _)) (if (get ty nullable) 1 0))
      #|    ((Ok (Link (I32Eqz) _)) 69)
      #|    ((Ok (Link (I64Eqz) _)) 80)
      #|    ((Ok (Link (I64Eq) _)) 81)
      #|    ((Ok (Link (I64Ne) _)) 82)
      #|    ((Ok (Link (I64LtS) _)) 83)
      #|    ((Ok (Link (I64LtU) _)) 84)
      #|    ((Ok (Link (I64GtS) _)) 85)
      #|    ((Ok (Link (I64GtU) _)) 86)
      #|    ((Ok (Link (I64LeS) _)) 87)
      #|    ((Ok (Link (I64LeU) _)) 88)
      #|    ((Ok (Link (I64GeS) _)) 89)
      #|    ((Ok (Link (I64GeU) _)) 90)
      #|    ((Ok (Link (I32Eq) _)) 70)
      #|    ((Ok (Link (I32Ne) _)) 71)
      #|    ((Ok (Link (I32LtS) _)) 72)
      #|    ((Ok (Link (I32LtU) _)) 73)
      #|    ((Ok (Link (I32GtS) _)) 74)
      #|    ((Ok (Link (I32GtU) _)) 75)
      #|    ((Ok (Link (I32LeS) _)) 76)
      #|    ((Ok (Link (I32LeU) _)) 77)
      #|    ((Ok (Link (I32GeS) _)) 78)
      #|    ((Ok (Link (I32GeU) _)) 79)
      #|    ((Ok (Link (I32Clz) _)) 103)
      #|    ((Ok (Link (I32Ctz) _)) 104)
      #|    ((Ok (Link (I32Popcnt) _)) 105)
      #|    ((Ok (Link (I64Add) _)) 124)
      #|    ((Ok (Link (I64Sub) _)) 125)
      #|    ((Ok (Link (I64Mul) _)) 126)
      #|    ((Ok (Link (I64DivS) _)) 127)
      #|    ((Ok (Link (I64DivU) _)) 128)
      #|    ((Ok (Link (I64RemS) _)) 129)
      #|    ((Ok (Link (I64RemU) _)) 130)
      #|    ((Ok (Link (I64And) _)) 131)
      #|    ((Ok (Link (I64Or) _)) 132)
      #|    ((Ok (Link (I64Xor) _)) 133)
      #|    ((Ok (Link (I64Shl) _)) 134)
      #|    ((Ok (Link (I64ShrS) _)) 135)
      #|    ((Ok (Link (I64ShrU) _)) 136)
      #|    ((Ok (Link (I64Rotl) _)) 137)
      #|    ((Ok (Link (I64Rotr) _)) 138)
      #|    ((Ok (Link (I64Clz) _)) 121)
      #|    ((Ok (Link (I64Ctz) _)) 122)
      #|    ((Ok (Link (I64Popcnt) _)) 123)
      #|    ((Ok (Link (I64Extend8S) _)) 194)
      #|    ((Ok (Link (I64Extend16S) _)) 195)
      #|    ((Ok (Link (I64Extend32S) _)) 196)
      #|    ((Ok (Link (I32DivS) _)) 109)
      #|    ((Ok (Link (I32DivU) _)) 110)
      #|    ((Ok (Link (I32RemS) _)) 111)
      #|    ((Ok (Link (I32RemU) _)) 112)
      #|    ((Ok (Link (I32And) _)) 113)
      #|    ((Ok (Link (I32Or) _)) 114)
      #|    ((Ok (Link (I32Xor) _)) 115)
      #|    ((Ok (Link (I32Shl) _)) 116)
      #|    ((Ok (Link (I32ShrS) _)) 117)
      #|    ((Ok (Link (I32ShrU) _)) 118)
      #|    ((Ok (Link (I32Rotl) _)) 119)
      #|    ((Ok (Link (I32Rotr) _)) 120)
      #|    ((Ok (Link (I32Extend8S) _)) 192)
      #|    ((Ok (Link (I32Extend16S) _)) 193)
      #|    ((Err (UnsupportedOpcode at)) at)
      #|    (_ -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"first\")"))
}

///|
test "a wasm reader client can recover an expression or an invalid local index" {
  let forms = @dx.read(
    (
      #|(import std/wasm :as w)
      #|(fn inspect [(b byte-array/T) (body w/CodeBody) (sig w/FunctionType)] i32/T
      #|  (match (w/expression b body sig)
      #|    ((Ok source) (text/code-unit-length source))
      #|    ((Err (UnknownLocal index)) index)
      #|    (_ -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"inspect\")"))
}

///|
test "a tail call may widen the nullability of a returned callback" {
  let forms = @dx.read(
    (
      #|(import/fn factory "host" "factory" [] (FnRef i32/T i32/T))
      #|(fn forward [] (Nullable (FnRef i32/T i32/T))
      #|  (ref/nullable (factory)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("return_call"))
  assert_true(wat.contains("(result (ref null "))
}

///|
test "a nullable callback parameter can leave a typed block before an indirect call" {
  let forms = @dx.read(
    (
      #|(fn run [(cb (Nullable (FnRef i32/T i32/T))) (x i32/T)] i32/T
      #|  (let f (block :found (FnRef i32/T i32/T)
      #|    (if (ref/is-null cb) (return -1)
      #|      (leave :found (ref/require-non-null cb))))
      #|    (apply f x)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("ref.as_non_null"))
  assert_true(wat.contains("call_ref"))
}

///|
test "a client can recover a named function or identify a re-exported import" {
  let forms = @dx.read(
    (
      #|(import std/text)
      #|(import std/wasm :as w)
      #|(fn recover [(bytes byte-array/T) (name text/T)] text/T
      #|  (match (w/declaration bytes name)
      #|    ((Ok source) source)
      #|    ((Err (DataSection pos)) (text/of-i32 pos))
      #|    ((Err (MemorySection pos)) (text/of-i32 pos))
      #|    ((Err (UnknownExport label)) label)
      #|    (_ "")))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"recover\")"))
}

///|
test "text in function imports and two-result exports shares the UTF-16 array type" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(import/fn id "p" "id" [text/T] text/T)
        #|(import/values split "p" "split" [text/T] (pair/T text/T text/T))
        #|(export/values "again" split)
      ),
    ),
  )
  assert_true(wat.contains("(type $text (array (mut i16)))"))
  assert_true(wat.contains("(result (ref $text) (ref $text))"))
}

///|
test "text global initializers require literals or earlier immutable text globals" {
  for
    (source, expected) in [
      ("(global s text/T 42)", @dx.InvalidGlobal),
      (
        "(global (mut seed) text/T \"\") (global copy text/T (global/get seed))",
        @dx.MutableGlobalInitializer("seed"),
      ),
      (
        "(global number i32/T 0) (global copy text/T (global/get number))",
        @dx.TypeMismatch("text/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected), msg=source)
  }
}

///|
test "command main has the WASI no-result ABI and runs after module initialization" {
  let program = @dx.read(
    "(fn init [] unit/T ()) (start init) (fn main [] unit/T ())",
  )
  let wat = @dx.compile_wat_with_loader(program, _ => "", command=true)
  assert_true(wat.contains("(start $initialize)"))
  assert_true(wat.contains("(func (export \"_start\") (drop (call 1)))"))
  for
    source in [
      "(fn other [] unit/T ())", "(fn main [(n i32/T)] unit/T ())", "(fn main [] i32/T 0)",
      "(import/fn main \"p\" \"f\" [] unit/T)", "(fn main [] unit/T ()) (start main)",
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat_with_loader(forms, _ => "", command=true))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.InvalidCommandMain), msg=source)
  }
}

///|
test "cli byte input exposes the read error separately from an empty chunk" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/cli)
        #|(fn size [] i32/T
        #|  (match (cli/read-bytes)
        #|    ((Err errno) (- 0 errno))
        #|    ((Ok chunk) (byte-array/length chunk))))
      ),
    ),
  )
  assert_true(wat.contains("(import \"wasi_snapshot_preview1\" \"fd_read\""))
}

///|
test "a decoder reports streaming offsets as i64" {
  let forms = @dx.read(
    (
      #|(import std/utf8)
      #|(fn feed [(d utf8/Decoder) (chunk byte-array/T)] i64/T
      #|  (match (utf8/decode-chunk d chunk)
      #|    ((Err problem) (get problem offset))
      #|    ((Ok t) (i64/from-i32 (text/code-unit-length t)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"feed\")"))
}

///|
test "environment lookup exposes an optional text value to dX scripts" {
  let forms = @dx.read(
    (
      #|(import std/cli)
      #|(fn env-length [] i32/T
      #|  (match (cli/env "DX_SAMPLE")
      #|    ((Some value) (text/code-unit-length value))
      #|    ((None) -1)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(
    wat.contains("(import \"wasi_snapshot_preview1\" \"environ_get\""),
  )
  assert_true(wat.contains("(export \"env-length\")"))
}

///|
test "command files expose bounded byte reads and a checked close" {
  let forms = @dx.read(
    (
      #|(import std/cli)
      #|(fn first-size [(path text/T)] i32/T
      #|  (match (cli/open-read path)
      #|    ((Err e) (- 0 e))
      #|    ((Ok f)
      #|      (let n (match (cli/read-file f) ((Ok b) (byte-array/length b)) ((Err e) (- 0 e)))
      #|        (do (cli/close-file f) n)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"first-size\")"))
}

///|
test "scoped file reading leaves staging operations out of a command" {
  let source =
    #|(import std/cli)
    #|(fn main [] unit/T
    #|  (match (cli/read-file-text "input" :follow false)
    #|    ((Ok value) (cli/print value))
    #|    (_ (cli/exit 1))))
  let wat = @dx.compile_source_with_loader(source, _ => "", command=true)
  assert_true(wat.contains("\"path_open\""))
  assert_false(wat.contains("\"path_rename\""))
  assert_false(wat.contains("\"path_unlink_file\""))
}

///|
test "scoped file callbacks infer the payload type from the callback" {
  let forms = @dx.read(
    (
      #|(import std/cli)
      #|(fn first-size [(path text/T)] i32/T
      #|  (match (cli/with-open-read path cli/read-file)
      #|    ((Ok chunk) (byte-array/length chunk))
      #|    ((Err e) (- 0 e))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("throw_ref"))
}

///|
test "a scoped writer cannot be used as a readable file" {
  let error = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          "(import std/cli) (fn bad [(w cli/Writer)] unit/T (do (cli/read-file w) ()))",
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "a parser can consume packed bytes through an aliased iterator package" {
  let forms = @dx.read(
    (
      #|(import std/iter :as cursor)
      #|(import std/lookahead :as la)
      #|(fn open [(data byte-array/T)] (la/T i32/T)
      #|  (la/of-iter (cursor/of-byte-array data)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("array.get_u"))
}

///|
test "lookahead preserves optional elements under a local import name" {
  let forms = @dx.read(
    (
      #|(import std/iter)
      #|(import std/option)
      #|(import std/lookahead :as la)
      #|(fn inspect [(xs (iter/T (option/T i64/T)))] (option/T (option/T i64/T))
      #|  (let cursor (la/of-iter xs)
      #|    (match (la/peek cursor) ((Some _) (la/next-if cursor (lambda [item] (match item ((Some _) true) ((None) false))))) ((None) (variant option/T None)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"inspect\")"))
}

///|
test "iterator range has signed i32 endpoints and items" {
  let prelude = "(import std/iter :as it) "
  let wat = @dx.compile_wat(
    @dx.read(prelude + "(fn span [] (it/T i32/T) (it/range -2 3))"),
  )
  assert_true(wat.contains("(export \"span\")"))
  for bounds in ["(i64/from-i32 0) 3", "0 (i64/from-i32 3)"] {
    let failure = try {
      ignore(
        @dx.compile_wat(
          @dx.read(
            prelude + "(fn span [] (it/T i32/T) (it/range " + bounds + "))",
          ),
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(failure is Some(@dx.TypeMismatch(_, _)), msg=bounds)
  }
}

///|
test "iterator predicates specialize for record items and require boolean results" {
  let prelude =
    #|(import std/iter :as it)
    #|(struct Item [(value i64/T)])
    #|(fn positive [(x Item)] bool/T (i64/> (get x value) (i64/literal "0")))
    #|(fn value [(x Item)] i64/T (get x value))
  for name in ["any", "all"] {
    let prefix = prelude +
      "\n(fn check [(xs (it/T Item))] bool/T (it/" +
      name +
      " xs "
    ignore(@dx.compile_wat(@dx.read(prefix + "positive))")))
    let failure = try {
      ignore(@dx.compile_wat(@dx.read(prefix + "value))")))
      None
    } catch {
      e => Some(e)
    }
    assert_true(failure is Some(@dx.TypeMismatch(_, _)), msg=name)
  }
}

///|
test "iterator try-fold infers accumulator and error from a named step" {
  let forms = @dx.read(
    (
      #|(import std/iter)
      #|(import std/result)
      #|(fn step [(acc i64/T) (x i32/T)] (result/T i64/T text/T)
      #|  (if (< x 0) (variant result/T Err "negative")
      #|    (variant result/T Ok (i64/+ acc (i64/from-i32 x)))))
      #|(fn sum [(xs (iter/T i32/T))] i64/T
      #|  (match (iter/try-fold xs (i64/from-i32 0) step)
      #|    ((Ok n) n) ((Err reason) (i64/from-i32 (text/code-unit-length reason)))))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"sum\")"))
}

///|
test "private traits resolve only within their source owner" {
  let hidden = "(trait/private Read (read [Self] i32/T))"
  let modules = { "data/types": hidden }
  for
    source in [
      "(import data/types :as d) (fn/private (f (A d/Read)) [(x A)] i32/T 0)", "(import data/types :as d) (trait Child :extends d/Read)",
      "(import data/types :as d) (impl d/Read i32/T)", "(import data/types :as d) (fn f [] i32/T (method d/Read read 1))",
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.UnknownTrait("data/types/Read")), msg=source)
  }
  for
    declaration in [
      "(fn (f (A Read)) [(x A)] i32/T 0)", "(trait Public :extends Read)", "(trait Public (score [Self] i32/T)) (struct (Box A) [(v A)]) (fn/private (score (A Read)) [(x (Box A))] i32/T 1) (impl Public Box (score score))",
    ] {
    let forms = @dx.read("(import data/types)")
    let error = try {
      ignore(
        @dx.compile_wat_with_modules(forms, {
          "data/types": hidden + declaration,
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(
      error == Some(@dx.PrivateTraitInInterface("Read")),
      msg=declaration,
    )
  }
}

///|
test "private aliases respect module and interface visibility" {
  let definition = "(type/alias/private Count i32/T)"
  for declaration in ["(fn expose [] Count 0)", "(type/alias Public Count)"] {
    let forms = @dx.read(definition + declaration)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(
      error == Some(@dx.PrivateTypeInInterface("Count")),
      msg=declaration,
    )
  }
  let forms = @dx.read(
    "(import data/numbers :as n) (fn expose [(x n/Count)] i32/T x)",
  )
  let error = try {
    ignore(@dx.compile_wat_with_modules(forms, { "data/numbers": definition }))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.UnknownType("data/numbers/Count")))
}

///|
test "zero-result exports share a native entry and re-export native imports directly" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import/fn sink "host" "sink" [i32/T] unit/T)
        #|(fn/private send [(n i32/T)] unit/T (sink n))
        #|(export/values "send" send)
        #|(export/values "again" send)
        #|(export/values "sink" sink)
      ),
    ),
  )
  assert_true(wat.contains("(export \"send\" (func $values1))"))
  assert_true(wat.contains("(export \"again\" (func $values1))"))
  assert_true(wat.contains("(export \"sink\" (func 0))"))
  assert_true(
    wat.contains(
      "(func $values1 (param i32) (drop (return_call 0 (local.get 0))))",
    ),
  )
}

///|
test "explicit pair returns forward an imported function's two native results" {
  let source =
    #|(import std/pair)
    #|(import/values split "host" "split" [i32/T] (pair/T i32/T i32/T))
    #|(fn/private pass [(n i32/T)] (pair/T i32/T i32/T) (return (split n)))
    #|(export/values "entry" pass)
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(return_call 0 (local.get 0))"))
  assert_true(wat.contains("(struct.new $r0 (call 0 (local.get 0)))"))
}

///|
test "source compilation locates an unbound occurrence after sequential binding expansion" {
  let source =
    #|(fn f [] i32/T
    #|  (let/* [(kept (let x 1 x))
    #|          (bad x)]
    #|    kept))
  let loader = fn(name : String) -> String raise @dx.CompileError {
    raise @dx.UnknownModule(name)
  }
  let error = try {
    ignore(@dx.compile_source_with_loader(source, loader))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.UnboundNameAt("", 3, 16, "x", None)))
  let forms = @dx.read(source)
  let original = try {
    ignore(@dx.compile_wat_with_loader(forms, loader))
    None
  } catch {
    e => Some(e)
  }
  assert_true(original == Some(@dx.UnknownExpression))
}

///|
test "both call spellings locate the original alias and preserve module visibility" {
  let load = fn(name : String) -> String raise @dx.CompileError {
    match name {
      "pkg/tools" => "(fn (id A) [(x A)] A x)"
      "bridge" => "(import pkg/tools)"
      _ => raise @dx.UnknownModule(name)
    }
  }
  for
    (call, col) in [
      ("(t/id (t/missing 1))", 8),
      ("((t/id i32/T) ((t/missing i32/T) 1))", 17),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import pkg/tools :as t)\n" + call,
          load,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(
      error == Some(@dx.UnboundNameAt("", 2, col, "t/missing", None)),
      msg=call,
    )
  }
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(import bridge) ((pkg/tools/id i32/T) 1)", load,
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error == Some(@dx.MissingImport("pkg/tools/id")))
}

///|
test "parent trait failures identify the child implementation and its missing bounds" {
  let traits = "(trait Base (score [Self] i32/T)) (trait Child :extends Base)"
  let prefix = "(import lib/traits :as t)\n(struct (Box A) [(item A)])\n"
  let base = "(fn (score (V t/Base)) [(x (Box V))] i32/T 0) (impl t/Base Box (score score))"
  for
    (target, rest, missing, parents) in [
      ("i32/T", "", "i32/T", []),
      ("Box", "", "Box", []),
      ("Box", base, "A", [("t/Base", "Box")]),
      ("(Box bool/T)", base, "bool/T", [("t/Base", "(Box bool/T)")]),
    ] {
    let source = prefix + "(impl ; child\n  t/Child " + target + ") " + rest
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => traits))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(
        @dx.MissingImplAt(
          "",
          4,
          3,
          "t/Child",
          "t/Base",
          missing,
          required_by=parents,
        ),
      ),
    )
  }
  ignore(
    @dx.compile_source_with_loader(
      prefix +
      "(impl t/Child i32/T) (fn score [(x i32/T)] i32/T x) (impl t/Base i32/T (score score))",
      _ => traits,
    ),
  )
}

///|
test "nested trait requirements retain distinct traits and the caller's names" {
  let lib =
    #|(trait Score (score [Self] i32/T))
    #|(trait Key (key [Self] i32/T))
    #|(struct (Box A) [(item A)])
    #|(fn (score-box (A Key)) [(x (Box A))] i32/T (method Key key (get x item)))
    #|(impl Score Box (score score-box))
    #|(fn (measure (A Score)) [(x A)] i32/T (method Score score x))
  let caller =
    #|(import pkg/lib :as metrics)
    #|(struct Item [])
    #|(fn run [(x (metrics/Box Item))] i32/T
    #|  (metrics/measure x))
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import caller)", name => {
        if name == "caller" {
          caller
        } else {
          lib
        }
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(
      @dx.MissingImplAt(
        "caller",
        4,
        4,
        "metrics/measure",
        "metrics/Key",
        "Item",
        required_by=[("metrics/Score", "(metrics/Box Item)")],
      ),
    ),
  )
}

///|
test "generic bound diagnostics identify the callee token and preserve operand errors" {
  for
    (source_body, expected) in [
      (
        "  (do \"🙂 s/values\" (s/values xs))",
        @dx.MissingImplAt("", 4, 21, "s/values", "order/Ord", "Key", required_by=[]),
      ),
      (
        "  ((s/values Key) xs)",
        @dx.MissingImplAt("", 4, 5, "s/values", "order/Ord", "Key", required_by=[]),
      ),
      (
        "  (s/values (do \"🙂 s/values\" missing))",
        @dx.UnboundNameAt("", 4, 30, "missing", None),
      ),
    ] {
    let source = "(import std/set :as s)\r\n(struct Key [])\r\n(fn f [(xs (s/T Key))] (array/T Key)\r\n" +
      source_body +
      ")"
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "contextual function values and uninferred generic calls locate their names" {
  for
    (source, expected) in [
      (
        "(import std/set :as s) (struct Key [])\n(fn f [] (-> (s/T Key) (array/T Key)) s/values)",
        @dx.MissingImplAt("", 2, 39, "s/values", "order/Ord", "Key", required_by=[]),
      ),
      (
        "(import std/list :as items)\n(fn f [] i32/T (let x (if true (items/empty) (items/empty)) 0))",
        @dx.CannotInferTypeArgumentAt("", 2, 33, "items/empty", "Item"),
      ),
      (
        "(import std/list :as items)\n(fn f [] i32/T (let unused (items/empty) 0))",
        @dx.CannotInferTypeArgumentAt("", 2, 29, "items/empty", "Item"),
      ),
      (
        "(import std/hash :as h) (import std/pair :as p) (struct Key [])\n(fn f [] i32/T (h/of (p/make 1 (new Key))))",
        @dx.MissingImplAt("", 2, 17, "h/of", "h/Hash", "Key", required_by=[
          ("h/Hash", "(p/T i32/T Key)"),
        ]),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "direct trait dispatch locates the method and checks its receiver as argument one" {
  let prefix = "(import std/equal :as e)\n(struct Key [])\n(fn bad [(k Key)] bool/T\n  "
  for
    (call, expected) in [
      ("(method e/Typo equal k k)", @dx.UnknownTraitAt("", 4, 11, "e/Typo")),
      ("(method e/Eq typo k k)", @dx.UnknownMethodAt("", 4, 16, "e/Eq", "typo")),
      (
        "(method e/Eq equal k k)",
        @dx.MissingImplAt("", 4, 16, "equal", "e/Eq", "Key", required_by=[]),
      ),
      (
        "(method e/Eq equal)",
        @dx.CallArityAt("", 4, 16, "equal", 2, 0, type_arguments=false),
      ),
      (
        "(method e/Eq equal 1 true)",
        @dx.ArgumentTypeAt("", 4, 24, "equal", 2, "i32/T", "bool/T"),
      ),
      (
        "(method e/Eq equal 1 unknown)",
        @dx.UnboundNameAt("", 4, 24, "unknown", None),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(prefix + call + ")", name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "named call mismatches identify the operand even when earlier tokens repeat" {
  let load = fn(name : String) -> String raise @dx.CompileError {
    if name == "lib/test" {
      "(fn pick [(x bool/T) (y i32/T)] i32/T y)"
    } else {
      raise @dx.UnknownModule(name)
    }
  }
  for
    (args, column, actual) in [
      ("true true", 16, "bool/T"),
      ("(do \")\" true) flag", 25, "bool/T"),
      ("true \"text\"", 16, "text/T"),
      ("true (if flag true false)", 16, "bool/T"),
    ] {
    let source = "(import lib/test :as t)\n(fn run [(flag bool/T)] i32/T\n  (t/pick " +
      args +
      "))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, load))
      None
    } catch {
      e => Some(e)
    }
    assert_true(
      error ==
      Some(@dx.ArgumentTypeAt("", 3, column, "t/pick", 2, "i32/T", actual)),
      msg=args,
    )
  }
}

///|
test "branch likelihood uses the ordinary conditional checker" {
  for tag in ["if/likely", "if/unlikely"] {
    for
      (body, expected) in [
        ("1 0 2", @dx.TypeMismatch("bool/T", "i32/T")),
        ("true 0 false", @dx.TypeMismatch("i32/T", "bool/T")),
        ("true 0", @dx.WrongArity(tag, 3)),
      ] {
      let forms = @dx.read("(" + tag + " " + body + ")")
      let error = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_true(error == Some(expected))
    }
    let forms = @dx.read("(fn f [] i32/T (" + tag + " (return 7) 1 2))")
    assert_false(@dx.compile_wat(forms).contains("branch_hint"))
  }
}

///|
test "source diagnostics locate nested conditional operands and missing alternatives" {
  let load = fn(name : String) -> String raise @dx.CompileError {
    raise @dx.UnknownModule(name)
  }
  for tag in ["if", "if/likely", "if/unlikely"] {
    let source = "(fn run [] i32/T (if true (" +
      tag +
      " ; condition follows\r\n  (do \"🙂\" 0) 1 2) 3))"
    let err = try {
      ignore(@dx.compile_source_with_loader(source, load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.ArgumentTypeAt("", 2, 3, tag, 1, "bool/T", "i32/T")),
    )
    let err = try {
      ignore(@dx.compile_source_with_loader("(" + tag + " true 1)", load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.CallArityAt("", 1, 2, tag, 3, 2, type_arguments=false)),
    )
  }
}

///|
test "boolean operands in loops, selection and short circuits retain source positions" {
  let load = fn(_ : String) -> String raise @dx.CompileError {
    raise @dx.InvalidModule("missing")
  }
  for
    (source, name, index, column) in [
      ("(while 0 ())", "while", 1, 8),
      ("(while :outer 0 ())", "while", 2, 15),
      ("(select 1 2 3)", "select", 3, 13),
      ("(and true false 1)", "and", 3, 17),
      ("(or 0 true)", "or", 1, 5),
      ("(while true (if 1 () ()))", "if", 1, 17),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("", 1, column, name, index, "bool/T", "i32/T")),
      msg=source,
    )
  }
}

///|
test "an incompatible conditional arm points into the original module" {
  for tag in ["if", "if/likely", "if/unlikely"] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "helper" else { raise @dx.UnknownModule(name) }
      "(fn choose [(flag bool/T)] i32/T\n  (if true (" +
      tag +
      " flag (do \"🙂\" 1) ; alternative\r\n    (do true)) 0))"
    }
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import helper) (helper/choose false)", load,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.ArgumentTypeAt("helper", 3, 5, tag, 3, "i32/T", "bool/T")),
    )
  }
}

///|
test "joining alternatives preserves terminating arms and inner diagnostics" {
  let load = fn(name : String) -> String raise @dx.CompileError {
    raise @dx.UnknownModule(name)
  }
  for
    (source, expected) in [
      (
        "(if true (and 0 true) 1)",
        @dx.ArgumentTypeAt("", 1, 15, "and", 1, "bool/T", "i32/T"),
      ),
      (
        "(if true 0 (and true 1))",
        @dx.ArgumentTypeAt("", 1, 22, "and", 2, "bool/T", "i32/T"),
      ),
      (
        "(select true 1 false)",
        @dx.ArgumentTypeAt("", 1, 14, "select", 2, "bool/T", "i32/T"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
  for arms in ["(return 7) 42", "42 (return 7)", "(return 1) (return 2)"] {
    ignore(
      @dx.compile_source_with_loader(
        "(fn choose [(c bool/T)] i32/T (if c " + arms + "))",
        load,
      ),
    )
  }
}

///|
test "joining unrelated nullable native signatures cannot invent a callable signature" {
  for
    source in [
      "(fn zero [] i32/T 0) (fn bad [(flag bool/T)] i32/T (let cb (if flag (ref/func zero) (ref/null (FnRef bool/T i32/T))) (apply cb)))",
      // These two dX signatures have the same Wasm parameter and result types.
       "(fn pred [(b bool/T)] bool/T b) (fn bad [(flag bool/T)] i32/T (let cb (if flag (ref/func pred) (ref/null (FnRef i32/T i32/T))) (apply cb 0)))",
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.ExpectedCallable("funcref")), msg=source)
  }
}

///|
test "abstract callback patterns check coverage and preserve signature erasure" {
  for
    (body, expected) in [
      ("(match f (null 0))", @dx.MissingCase("funcref", "non-null")),
      ("(match f ((non-null _) 1))", @dx.MissingCase("funcref", "null")),
      (
        "(match (variant Slot C f) ((C null) 0))",
        @dx.MissingCase("funcref", "non-null"),
      ),
      (
        "(match (variant Slot C f) ((C (non-null _)) 1))",
        @dx.MissingCase("funcref", "null"),
      ),
      (
        "(match f (null 0) ((non-null cb) (apply cb)))",
        @dx.ExpectedCallable("non-null-funcref"),
      ),
    ] {
    let forms = @dx.read(
      "(enum Slot (C funcref)) (fn test [(f funcref)] i32/T " + body + ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=body)
  }
}

///|
test "guard diagnostics identify the expression after each original :when" {
  for
    (decl, subject, pattern) in [
      ("", "42", "0"),
      ("(enum E (One))", "(variant E One)", "(One)"),
      ("(struct Box [(n i32/T)])", "(ref/null Box)", "(non-null _)"),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "helper" else { raise @dx.UnknownModule(name) }
      decl +
      "\n(fn choose [] i32/T (match " +
      subject +
      " (" +
      pattern +
      " :when false 1) (" +
      pattern +
      " :when ; 🙂\r\n  (do \"x\") 2) (_ 3)))"
    }
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import helper) (helper/choose)", load),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.GuardTypeAt("helper", 3, 3, "text/T")))
  }
  let load = fn(name : String) -> String raise @dx.CompileError {
    raise @dx.UnknownModule(name)
  }
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(match 0 (_ :when (and true 1) 0) (_ 1))", load,
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 1, 29, "and", 2, "bool/T", "i32/T")),
  )
}

///|
test "unreachable arms point at the shadowed pattern in the original file" {
  for
    (subject, first, second) in [
      ("0", "1", "1"),
      ("true", "false", "false"),
      ("\"x\"", "\"a\"", "\"a\""),
      ("0", "(:range 0 4)", "2"),
      ("(variant E A)", "(A)", "(A)"),
      ("(variant E A)", "_", "(A)"),
      ("(ref/null E)", "null", "null"),
      ("true", "_", "false"),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "helper" else { raise @dx.UnknownModule(name) }
      "(enum E (A) (B))\n(fn run [] i32/T (match " +
      subject +
      " (" +
      first +
      " 0) (;shadowed 🙂\r\n  " +
      second +
      " 1) (_ 2)))"
    }
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import helper) (helper/run)", load),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.UnreachablePatternAt("helper", 3, 3)),
      msg=subject,
    )
  }
}

///|
test "an as-pattern binding mismatch names its source token and both types" {
  let model =
    #|(enum N (A i32/T) (B bool/T))
    #|(fn f [(v N)] i32/T
    #|  (match v
    #|    ((:or (A x) (B (:as _
    #|      x))) 1)))
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import model)", name => {
        if name == "model" {
          model
        } else {
          raise @dx.UnknownModule(name)
        }
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.PatternBindingTypeAt("model", 5, 7, "x", "i32/T", "bool/T")),
  )
}

///|
test "redundant alternatives and guards use their own pattern positions" {
  let load = fn(name : String) -> String raise @dx.CompileError {
    raise @dx.UnknownModule(name)
  }
  for
    source in [
      "(match 42 ((:as (:range 0 20) x) x) ((:as (:or 25\n    5) y) y) (_ 0))", "(match true ((:or false\n    false) :when true 1) (_ 0))",
      "(match false (true 0) ((:or false\n    true) 1))", "(match 0 (1 0) ((:or 2\n    1) 1) (_ 2))",
      "(match 0 ((:range 1 3) 0) ((:or 4\n    2) 1) (_ 2))", "(enum E (A) (B)) (fn run [] i32/T (match (variant E A) ((A) 0) ((:or (B)\n    (A)) 1)))",
      "(enum N (A) (B)) (enum E (Wrap N)) (fn f [(e E)] i32/T (match e ((Wrap (:or (A)\n    (A))) 0) (_ 1)))",
      "(enum N (A) (B)) (struct R [(n N)]) (fn f [(r R)] i32/T (match r ({n (A)} 0) ({n (:or (B)\n    (A))} 1)))",
      "(enum E (Wrap eq/T)) (fn f [(e E)] i32/T (match e ((Wrap (:or (i31 _)\n    null)) 0) (_ 1)))",
      "(match true (true (match 1 (0 0) (\n    0 2) (_ 3))) (false 4))",
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.UnreachablePatternAt("", 2, 5)), msg=source)
  }
  ignore(
    @dx.compile_source_with_loader(
      "(match 0 (0 :when false 1) (0 2) (_ 3))", load,
    ),
  )
}

///|
test "a missing case keeps its witness and the innermost match location" {
  for
    (expr, ty, missing) in [
      ("(match true (true 0))", "bool/T", "false"),
      ("(match (variant E A) ((A) 0))", "E", "B"),
      ("(match (ref/null E) ((non-null _) 1))", "(Nullable E)", "null"),
      ("(match 42 (0 1))", "i32/T", "_"),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "helper" else { raise @dx.UnknownModule(name) }
      "(enum E (A) (B))\n(fn run [] i32/T (match false (true 1) (false\r\n    " +
      expr +
      ")))"
    }
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import helper) (helper/run)", load),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.MissingCaseAt("helper", 3, 6, ty, missing)),
      msg=expr,
    )
  }
}

///|
test "impl locates unknown traits in the declaring file with their original spelling" {
  for
    (source, dependency, expected) in [
      ("(impl Missing i32/T)", "", @dx.UnknownTraitAt("", 1, 7, "Missing")),
      (
        "(import pkg)",
        "(import std/equal :as e)\r\n(impl ; e/Typo\r\n  e/Typo i32/T)",
        @dx.UnknownTraitAt("pkg", 3, 3, "e/Typo"),
      ),
      (
        "(trait Missing (read [Self] i32/T)) (import pkg)",
        "(impl Missing i32/T)",
        @dx.UnknownTraitAt("pkg", 1, 7, "Missing"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          if name == "pkg" {
            dependency
          } else {
            raise @dx.UnknownModule(name)
          }
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "text iteration yields i32 scalars and requires a text argument" {
  let run = "(import std/iter :as it) (fn chars [] (it/T i32/T) (it/of-text "
  ignore(@dx.compile_wat(@dx.read(run + "\"🙂\"))")))
  let err = try {
    ignore(@dx.compile_wat(@dx.read(run + "42))")))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.TypeMismatch("text/T", "i32/T")))
}

///|
test "skip preserves the item type and requires an i32 count" {
  let prelude = "(import std/iter :as it) (fn rest [(xs (it/T text/T))] (it/T text/T) "
  ignore(@dx.compile_wat(@dx.read(prelude + "(it/skip xs 3))")))
  let error = try {
    ignore(@dx.compile_wat(@dx.read(prelude + "(it/skip xs false))")))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch("i32/T", "bool/T")))
}

///|
test "chain requires the same item type from both cursors" {
  let source =
    #|(import std/iter :as it)
    #|(fn join [(xs (it/T text/T)) (ys (it/T text/T))] (it/T text/T) (it/chain xs ys))
  ignore(@dx.compile_wat(@dx.read(source)))
  let bad = source.replace(old="ys (it/T text/T)", new="ys (it/T i32/T)")
  let error = try {
    ignore(@dx.compile_wat(@dx.read(bad)))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "flat-map infers the inner element type and requires a cursor from the transform" {
  let prelude = "(import std/iter) (fn expand [(xs (iter/T i32/T))] (iter/T bool/T) "
  let forms = @dx.read(
    prelude +
    "(iter/flat-map xs (lambda [i] (iter/of-array (array/literal bool/T (= i 0))))))",
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"expand\")"))
  let bad = @dx.read(prelude + "(iter/flat-map xs (lambda [_] true)))")
  let error = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("(iter/T bool/T)", "bool/T")))
}

///|
test "procedure references share the zero-result export entry in constants and expressions" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn/private p [] unit/T ())
        #|(export/values "notify" p)
        #|(table t funcref 1 :init (ref/values p))
        #|(global g funcref (ref/values p))
        #|(elements t 0 [(ref/values p)])
        #|(fn save [] unit/T (table/set t 0 (ref/values p)))
      ),
    ),
  )
  assert_true(wat.contains("(table 1 funcref (ref.func $values0))"))
  assert_true(wat.contains("(export \"notify\" (func $values0))"))
  let bad = @dx.read("(fn n [] i32/T 1) (fn bad [] funcref (ref/values n))")
  let error = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.ExpectedWasmResultPair("i32/T")))
}

///|
test "a table can take native pair results without an export" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(fn/private parts [(n i32/T)] (pair/T i32/T i64/T) (pair/make n (i64/literal "7")))
        #|(table slots funcref 1)
        #|(elements slots 0 [(ref/values parts)])
      ),
    ),
  )
  assert_true(wat.contains("(elem (table 0) (i32.const 0) func $values"))
  assert_true(wat.contains("(param i32) (result i32 i64)"))
}

///|
test "table defaults and overriding elements use native two-result entries" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(table slots funcref 3 5 :init (ref/values fallback))
        #|(elements slots 1 [(ref/values patch)])
        #|(fn/private fallback [] (pair/T i32/T i32/T) (pair/make 1 2))
        #|(fn/private patch [] (pair/T i32/T i32/T) (pair/make 3 4))
      ),
    ),
  )
  assert_true(wat.contains("(table 3 5 funcref (ref.func $values"))
  assert_true(wat.contains("(elem (table 0) (i32.const 1) func $values"))
}

///|
test "contextual pair parameters validate shapes and names across the lambda" {
  let prefix = "(import std/pair) (type/alias P (pair/T i32/T bool/T)) "
  for
    (expr, expected) in [
      ("(as (-> P i32/T) (lambda [[a a]] a))", @dx.DuplicateName("a")),
      ("(as (-> P i32/T i32/T) (lambda [[a _] a] a))", @dx.DuplicateName("a")),
      ("(as (-> i32/T P i32/T) (lambda [a [_ a]] a))", @dx.DuplicateName("a")),
      ("(as (-> P i32/T) (lambda [[a b c]] 0))", @dx.InvalidPattern),
      ("(as (-> i32/T i32/T) (lambda [[_ _]] 0))", @dx.ExpectedPair("i32/T")),
      ("(as (-> P i32/T) (lambda [[_ [_ _]]] 0))", @dx.ExpectedPair("bool/T")),
      ("(lambda [[a b]] a)", @dx.CannotInfer("pair parameter")),
      (
        "(as (-> P i32/T) (lambda [[a b] [_ _]] i32/T a))",
        @dx.WrongArity("lambda", 1),
      ),
    ] {
    let forms = @dx.read(prefix + "(fn bad [] unit/T (do " + expr + " ()))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "typed and contextual lambda pair binders lower like an explicit let" {
  let prefix = "(import std/pair) (type/alias P (pair/T i32/T i32/T)) "
  let expanded = prefix +
    "(fn make [] (-> P i32/T) (lambda [p] (let [a b] p (- a b))))"
  let wat = @dx.compile_wat(@dx.read(expanded))
  for params in ["[[a b]]", "[([a b] P)]"] {
    let source = prefix +
      "(fn make [] (-> P i32/T) (lambda " +
      params +
      " (- a b)))"
    assert_eq(@dx.compile_wat(@dx.read(source)), wat)
  }
  ignore(
    @dx.compile_wat(
      @dx.read(
        prefix + "(fn run [(p P)] i32/T (apply (lambda [([a b] P)] (+ a b)) p))",
      ),
    ),
  )
}

///|
test "named functions bind annotated pair parameters on entry" {
  let prefix = "(import std/pair) "
  let concise = "(fn sum [([a b] (pair/T i32/T i32/T))] i32/T (+ a b))"
  let expanded = "(fn sum [(p (pair/T i32/T i32/T))] i32/T (let [a b] p (+ a b)))"
  assert_eq(
    @dx.compile_wat(@dx.read(prefix + concise)),
    @dx.compile_wat(@dx.read(prefix + expanded)),
  )
  for
    (decl, expected) in [
      (
        "(fn bad [([x x] (pair/T i32/T i32/T))] i32/T x)",
        @dx.DuplicateName("x"),
      ),
      (
        "(fn bad [(y bool/T) ([x y] (pair/T i32/T i32/T))] i32/T x)",
        @dx.DuplicateName("y"),
      ),
      ("(fn (bad T) [([a b] T)] T a)", @dx.ExpectedPair("T")),
      (
        "(fn bad [([a [b _]] (pair/T i32/T bool/T))] i32/T a)",
        @dx.ExpectedPair("bool/T"),
      ),
    ] {
    let forms = @dx.read(prefix + decl)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "pattern shorthand preserves imported fields and ordinary map data" {
  let lib = "(struct (Row A) [(item A) (count i32/T)])"
  let source =
    #|(import model :as m)
    #|(fn (pick A) [({:item} (m/Row A))] A item)
    #|(fn sum [(r (m/Row i32/T))] i32/T (let {:count} r (+ count (pick r))))
  let explicit = source
    .replace(old=":item", new="item item")
    .replace(old=":count", new="count count")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => lib),
    @dx.compile_source_with_loader(explicit, _ => lib),
  )
  assert_true(@dx.read("{:x :y}") == @dx.read("(map :x :y)"))
  assert_true(@dx.form_ranges("{:x :y}") == [(1, 3), (4, 6), (0, 7)])
}

///|
test "pattern shorthand errors point to the original field in an imported module" {
  let model =
    #|(struct A [(id i32/T)])
    #|(struct B [(id bool/T)])
    #|(enum Event (Left A) (Right B))
    #|(fn f [(e Event)] i32/T (match e
    #|  ((:or (Left {:id}) (Right {
    #|    :id})) 1)))
  let error = try {
    ignore(@dx.compile_source_with_loader("(import model)", _ => model))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.PatternBindingTypeAt("model", 6, 5, "id", "i32/T", "bool/T")),
  )
}

///|
test "malformed pattern syntax points at the group or its offending child" {
  let keyword = "unexpected keyword ':x' in pair pattern. Use a name, _ or a nested pattern"
  let missing = "field 'x' needs a binding. Use {:x} or {x name}"
  for
    (before, after, message) in [
      (
        "(fn f [] i32/T (let ", "[] 0 1))", "pair pattern expects two entries, got 0. Use [left right]",
      ),
      (
        "(fn f [(", "[a b c] R)] i32/T 0)", "pair pattern expects two entries, got 3. Use [left right]",
      ),
      (
        "(fn f [] i32/T (let/* [([a ", "[b]] 0)] 1))", "pair pattern expects two entries, got 1. Use [left right]",
      ),
      ("(fn f [] i32/T (let [[_ _] ; next", ":x] 0 1))", keyword),
      ("(fn f [] i32/T (let (list a ", ":x) 0 1))", keyword),
      ("(fn f [] i32/T (let {", "x} 0 1))", missing),
      ("(fn f [] i32/T (let (map ", "x :y) 0 1))", missing),
      ("(fn f [(r R)] i32/T (match r ({x [a ", ":x]} 0)))", keyword),
      ("(fn f [(r R)] i32/T (match r ({", "x} 0)))", missing),
      ("(fn f [] i32/T (apply (lambda [({", "x} R)] 0) (new R 1)))", missing),
      (
        "(fn f [] i32/T (let {", "42} 0 1))", "expected a field name. Use {:field} or {field name}",
      ),
      (
        "(fn f [] i32/T (let {", ":true} 0 1))", "expected a binding name after ':' in a record pattern",
      ),
      (
        "(fn f [] i32/T (let [x ", "1] 0 1))", "expected a binding name, _ or a nested pattern",
      ),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "model" else { raise @dx.UnknownModule(name) }
      "(struct R [(x i32/T)])\r\n" + before + "\r\n  " + after
    }
    let error = try {
      ignore(@dx.compile_source_with_loader("(import model)", load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.InvalidPatternAt("model", 3, 3, message)),
      msg=before,
    )
  }
}

///|
test "duplicate pattern diagnostics follow written order in imported source" {
  for
    (before, after, field) in [
      ("(fn f [(r R)] i32/T (let {x n y ", "n} r n))", false),
      ("(fn f [(r R)] i32/T (let {x n ", ":n} r n))", false),
      ("(fn f [(r R)] i32/T (let {:n x ", "n} r n))", false),
      ("(fn f [(r R)] i32/T (let {n x ", ":n} r x))", true),
      ("(fn f [(r R)] i32/T (match r ({:n ", "n x} n)))", true),
      ("(fn f [(r R)] i32/T (let {x [n ", "n] x z} r 0))", false),
      ("(fn f [({:n} R) (", "n bool/T)] i32/T 0)", false),
      ("(fn f [(n bool/T) ({", ":n} R)] i32/T 0)", false),
      ("(fn f [] i32/T (apply (lambda [n ", "n] n) 1 2))", false),
      ("(fn f [(r R)] i32/T (match r ((:as {:n} ", "n) 0)))", false),
      ("(fn f [(e E)] i32/T (match e ((A (:as {:n} ", "n)) 0)))", false),
      ("(fn f [(e E)] i32/T (match e ((A {x n y ", "n}) 0)))", false),
      (
        "(fn f [(v (Nullable R))] i32/T (match v ((:as (non-null n) ", "n) 0) (null 1)))",
        false,
      ),
      (
        "(tag issue [i32/T i32/T]) (fn f [] i32/T (try 0 (catch issue [n ", "n] 1)))",
        false,
      ),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "model" else { raise @dx.UnknownModule(name) }
      "(struct R [(n i32/T) (x i32/T) (y i32/T)]) (enum E (A R))\r\n" +
      before +
      "\r\n  " +
      after
    }
    let error = try {
      ignore(@dx.compile_source_with_loader("(import model)", load))
      None
    } catch {
      e => Some(e)
    }
    let expected = if field {
      @dx.DuplicatePatternFieldAt("model", 3, 3, "n")
    } else {
      @dx.DuplicateBindingAt("model", 3, 3, "n")
    }
    assert_eq(error, Some(expected), msg=before)
  }
}

///|
test "pattern shape diagnostics locate the failing group in imported source" {
  for
    (before, after, expected, actual) in [
      ("(fn f [] i32/T (let {x ", "[a b]} (new R 1) a))", "pair/T", "i32/T"),
      ("(fn f [(r R)] i32/T (let {x ", "{}} r 0))", "a record", "i32/T"),
      (
        "(enum E (A)) (fn f [(v E)] i32/T (match v (", "[a b] 0)))", "pair/T", "E",
      ),
      ("(fn f [(v f64/T)] i32/T (match v (", "{} 0)))", "a record", "f64/T"),
      ("(fn f [(", "[a b] R)] i32/T 0)", "pair/T", "R"),
      ("(fn (f T) [(", "{:x} T)] i32/T 0)", "a record", "T"),
      (
        "(fn f [] i32/T (apply (lambda [(", "[a b] bool/T)] i32/T 0) true))", "pair/T",
        "bool/T",
      ),
      ("(fn f [(r R)] i32/T (match r ({x ", "[a b]} 0)))", "pair/T", "i32/T"),
      (
        "(fn f [] i32/T (match 1 ((:or 0 ", "{:x}) 1) (_ 0)))", "a record", "i32/T",
      ),
      (
        "(fn f [] i32/T (match true (false 0) (", "[a b] 1)))", "pair/T", "bool/T",
      ),
      (
        "(fn f [(r (Nullable R))] i32/T (match r (", "{:x} x)))", "a record", "(Nullable R)",
      ),
    ] {
    let load = fn(name : String) -> String raise @dx.CompileError {
      guard name == "model" else { raise @dx.UnknownModule(name) }
      "(struct R [(x i32/T)])\r\n" + before + "\r\n  " + after
    }
    let error = try {
      ignore(@dx.compile_source_with_loader("(import model)", load))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.PatternShapeAt("model", 3, 3, expected, actual)),
      msg=before,
    )
  }
}

///|
test "fresh record patterns preserve nested and packed field types without allocation" {
  let source =
    #|(struct (Box A) [(item A) (flags i32/T :packed 8)])
    #|(struct Entry [(amount i32/T :packed 16) (valid bool/T)])
    #|(fn read [(n i32/T)] i32/T
    #|  (let {flags bits item {:valid :amount}}
    #|    (new Box (new Entry n true) -1)
    #|    (if valid (+ amount bits) 0)))
    #|(fn reordered [(n i32/T)] i32/T
    #|  (let {:amount} (new Entry {valid true amount n}) amount))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_false(wat.contains("struct.new"))
  assert_false(wat.contains("struct.get"))
  assert_true(wat.contains("i32.const 255"))
  assert_true(wat.contains("i32.const 65535"))
}

///|
test "record patterns require visible fields and unique names" {
  let modules = {
    "model": "(struct/opaque Hidden [(x i32/T)]) (fn make [] Hidden (new Hidden 42)) (fn read [(p Hidden)] i32/T (let {x n} p n))",
  }
  for
    (source, expected) in [
      (
        "(import model) (let {:x} (model/make) x)",
        @dx.OpaqueRecord("model/Hidden"),
      ),
      (
        "(import model) (let {:x} (new model/Hidden 42) x)",
        @dx.OpaqueRecord("model/Hidden"),
      ),
      (
        "(struct P [(x i32/T)]) (fn f [] i32/T (let {missing _} (new P 1) 0))",
        @dx.UnknownField("P", "missing"),
      ),
      ("(let {:x x y} 1 x)", @dx.DuplicateName("x")),
      ("(let {x y :y} 1 y)", @dx.DuplicateName("y")),
      ("(let {:x y} 1 x)", @dx.InvalidPattern),
      (
        "(import std/pair) (enum Event (Item (pair/T i32/T i32/T))) (fn f [(evt Event)] i32/T (match evt ((Item [:x _]) x)))",
        @dx.InvalidPattern,
      ),
      ("(let {:true} 1 0)", @dx.InvalidPattern),
      ("(let {x :y} 1 0)", @dx.InvalidPattern),
      ("(let {i32/T} 1 0)", @dx.InvalidPattern),
      ("(let {x n} 1 n)", @dx.ExpectedRecord("i32/T")),
      (
        "(import model) (let {x _} (model/make) 0)",
        @dx.OpaqueRecord("model/Hidden"),
      ),
      (
        "(import model) (let {} (model/make) 0)",
        @dx.OpaqueRecord("model/Hidden"),
      ),
      (
        "(struct P [(x i32/T)]) (fn f [(p P)] i32/T (let {z _} p 0))",
        @dx.UnknownField("P", "z"),
      ),
      (
        "(struct P [(x i32/T)]) (fn f [(p P)] i32/T (let {x a x b} p a))",
        @dx.DuplicateName("x"),
      ),
      (
        "(struct P [(x i32/T) (y i32/T)]) (fn f [(p P)] i32/T (let {x a y a} p a))",
        @dx.DuplicateName("a"),
      ),
      (
        "(struct P [(x i32/T)]) (fn f [(p P)] i32/T (let {x a y} p a))",
        @dx.InvalidPattern,
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
  ignore(
    @dx.compile_wat_with_modules(
      @dx.read("(import model) (model/read (model/make))"),
      modules,
    ),
  )
}

///|
test "irrefutable record payload patterns cover a constructor and respect its module" {
  let prefix = "(struct Row [(x i32/T) (y i32/T)]) (enum E (None) (Some Row)) (fn read [(e E)] i32/T "
  for
    (expr, expected) in [
      (
        "(match e ((Some {x 1}) 1) ((None) 0))",
        @dx.MissingCase("Row", "{x -2147483648}"),
      ),
      ("(match e ((Some {x n}) n))", @dx.MissingCase("E", "None")),
      (
        "(match e ((Some {x n}) :when true n) ((None) 0))",
        @dx.MissingCase("E", "Some"),
      ),
      (
        "(match e ((None) 0) ((Some {}) 1) ((Some {x n}) n))",
        @dx.UnreachablePattern,
      ),
      ("(match e ((None) 0) ((Some {x n y n}) n))", @dx.DuplicateName("n")),
      ("(match e ((None) 0) ((Some {z _}) 1))", @dx.UnknownField("Row", "z")),
    ] {
    let forms = @dx.read(prefix + expr + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
  let owner = "(struct/opaque Row [(x i32/T)]) (enum E (None) (Some Row)) (fn read [(e E)] i32/T (match e ((Some {x n}) n) ((None) 0)))"
  let forms = @dx.read(
    "(import model) (fn read [(e model/E)] i32/T (match e ((Some {x n}) n) ((None) 0)))",
  )
  let error = try {
    ignore(@dx.compile_wat_with_modules(forms, { "model": owner }))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.OpaqueRecord("model/Row")))
  ignore(
    @dx.compile_wat_with_modules(
      @dx.read("(import model) (model/read (variant model/E None))"),
      { "model": owner },
    ),
  )
}

///|
test "record payload coverage uses field identity and distinguishes boolean values" {
  let prefix = "(struct Flags [(active bool/T) (ready bool/T)]) (enum E (None) (Some Flags)) (fn choose [(e E)] i32/T (match e ((None) 0) "
  for
    (arms, expected) in [
      ("((Some {active true}) 1)", @dx.MissingCase("Flags", "{active false}")),
      (
        "((Some {ready false}) 1) ((Some {active false ready true}) 2)",
        @dx.MissingCase("Flags", "{active true ready true}"),
      ),
      (
        "((Some {active true ready false}) 1) ((Some {ready false active true}) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((Some {active true}) :when true 1) ((Some {active false}) 2)",
        @dx.MissingCase("Flags", "{active true}"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "record fields use the declared enum type when checking nested alternatives" {
  let prefix = "(enum K (A) (B) (C i32/T)) (struct R [(kind K)]) (fn f [(r R)] i32/T (match r "
  ignore(
    @dx.compile_wat(
      @dx.read(prefix + "({kind (:or (A) (B))} 0) ({kind (C x)} x)))"),
    ),
  )
  for
    (arms, expected) in [
      ("({kind (:or (A) (B))} 1)", @dx.MissingCase("R", "{kind (C _)}")),
      ("({kind (B)} 1) ({kind (:or (A) (B))} 2) (_ 0)", @dx.UnreachablePattern),
      ("({other (A)} 1) (_ 0)", @dx.UnknownField("R", "other")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "guard fallthrough rechecks mutable record constraints" {
  let source =
    #|(struct Flags [(mut active bool/T)])
    #|(enum Box (Held Flags))
    #|(fn run [(r Flags)] i32/T
    #|  (match (variant Box Held r)
    #|    ((Held {active true}) 1)
    #|    ((Held {}) :when (do (set r active true) false) 2)
    #|    ((Held {active false}) 3)))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.MissingCase("Flags", "{active true}")))
}

///|
test "direct record matches check field coverage and module visibility" {
  let prefix = "(struct Flags [(enabled bool/T) (ready bool/T)]) (fn read [(r Flags)] i32/T (match r "
  for
    (arms, expected) in [
      ("((Some n) 1) (_ 0)", @dx.InvalidPattern),
      ("({ready true} 1)", @dx.MissingCase("Flags", "{ready false}")),
      (
        "({enabled true ready false} 0) ({ready false enabled true} 1) (_ 2)",
        @dx.UnreachablePattern,
      ),
      ("({} :when false 0)", @dx.MissingCase("Flags", "_")),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
  let model = {
    "model": "(struct/opaque Flags [(enabled bool/T)]) (fn read [(r Flags)] bool/T (match r ({enabled e} e)))",
  }
  let client = @dx.read(
    "(import model) (fn bad [(r model/Flags)] i32/T (match r ({} 0)))",
  )
  let error = try {
    ignore(@dx.compile_wat_with_modules(client, model))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.OpaqueRecord("model/Flags")))
  ignore(
    @dx.compile_wat_with_modules(
      @dx.read("(import model) (fn ok [(r model/Flags)] i32/T (match r (_ 0)))"),
      model,
    ),
  )
}

///|
test "intrinsic modules qualify their types and operations through imports" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/i64 :as n)
        #|(import std/array :as items)
        #|(import std/bool :as flag)
        #|(import std/unit :as u)
        #|(memory heap n/T 1)
        #|(fn square [(xs (items/T n/T)) (active flag/T)] n/T
        #|  (let x (items/get xs 0) (if active (n/* x x) x)))
        #|(fn done [] u/T ())
      ),
    ),
  )
  assert_true(wat.contains("i64.mul"))
  for old in ["i64", "bool", "unit", "Bytes", "(Array i32/T)"] {
    let err = try {
      ignore(@dx.compile_wat(@dx.read("(fn f [(x " + old + ")] unit/T ())")))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.UnknownType(_)), msg=old)
  }
}

///|
test "destination modules provide conversions under local import names" {
  let forms = @dx.read(
    (
      #|(import std/iter :as cursor)
      #|(import std/array :as a)
      #|(import std/list :as l)
      #|(import std/option :as o)
      #|(import std/result :as r)
      #|(fn collect [(xs (a/T i32/T))] (a/T i32/T)
      #|  (a/of-iter (cursor/of-list (l/of-iter (cursor/of-array xs)))))
      #|(fn first [(value (r/T i32/T text/T))] (o/T i32/T) (o/of-result value))
    ),
  )
  ignore(@dx.compile_wat(forms))
}

///|
test "enumerate preserves the item type and supplies an i32 index" {
  let prelude =
    #|(import std/iter)
    #|(import std/pair)
    #|(struct Item [(value bool/T)])
  let valid = prelude +
    "\n(fn run [(xs (iter/T Item))] (iter/T (pair/T i32/T Item)) (iter/enumerate xs))"
  ignore(@dx.compile_wat(@dx.read(valid)))
  let swapped = @dx.read(
    prelude +
    "\n(fn run [(xs (iter/T Item))] (iter/T (pair/T Item i32/T)) (iter/enumerate xs))",
  )
  let error = try {
    ignore(@dx.compile_wat(swapped))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(
      @dx.TypeMismatch(
        "(iter/T (pair/T Item i32/T))", "(iter/T (pair/T i32/T Item))",
      ),
    ),
  )
}

///|
test "iterator visitors check their success type even on an empty cursor" {
  for
    body in [
      "(fn bad [] unit/T (iter/for-each (iter/range 0 0) (lambda [i] i)))", "(fn bad [] (result/T unit/T bool/T) (iter/try-for-each (iter/range 0 0) (lambda [i] (variant result/T Ok i))))",
    ] {
    let forms = @dx.read("(import std/iter) (import std/result) " + body)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.TypeMismatch("unit/T", "i32/T")))
  }
}

///|
test "lambda result diagnostics point to the body or explicit return operand" {
  for
    (parameters, body, col) in [
      ("[n]", "    n", 5),
      ("[(n i32/T)] unit/T", "    (+ n 1)", 5),
      ("[n]", "    (return n)", 13),
    ] {
    let code = "(import std/iter)\n(fn run [] unit/T\n  (iter/for-each (iter/range 0 1) (lambda " +
      parameters +
      " ; result follows\r\n" +
      body +
      ")))"
    for imported in [false, true] {
      let source = if imported {
        "(import visitor) (fn main [] unit/T (visitor/run))"
      } else {
        code
      }
      let error = try {
        ignore(
          @dx.compile_source_with_loader(source, path => {
            if path == "visitor" {
              code
            } else {
              raise @dx.UnknownModule(path)
            }
          }),
        )
        None
      } catch {
        e => Some(e)
      }
      let doc = if imported { "visitor" } else { "" }
      assert_eq(
        error,
        Some(@dx.LambdaResultTypeAt(doc, 4, col, "unit/T", "i32/T")),
      )
    }
  }
}

///|
test "iter exposes no source-side collection conversions" {
  for name in ["iter/to-list", "iter/to-array"] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import std/iter)\n(" + name + " (iter/range 0 3))",
          path => raise @dx.UnknownModule(path),
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(@dx.UnboundNameAt("", 2, 2, name, None)))
  }
}

///|
test "qualified boolean operators check skipped operands and retain branch lowering" {
  let prelude = "(import std/bool :as b) "
  let wat = @dx.compile_wat(
    @dx.read(prelude + "(fn f [(x b/T)] b/T (b/|| x (b/&& (b/! x) true)))"),
  )
  assert_true(wat.contains("(if (result i32)"))
  for expr in ["(b/&& false 1)", "(b/|| true 1)", "(b/! 0)"] {
    let forms = @dx.read(prelude + "(fn f [] b/T " + expr + ")")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(@dx.TypeMismatch("bool/T", "i32/T")))
  }
}

///|
test "derived record equality checks field evidence even without a call" {
  for
    (source, expected) in [
      (
        "(struct Token []) (struct Row [(ticket Token)] :derive [e/Eq])",
        @dx.DerivedFieldMissingImpl("Row", "ticket", "equal/Eq", "Token"),
      ),
      (
        "(import std/option) (struct Key []) (struct Row [(key (option/T Key))] :derive [e/Eq])",
        @dx.DerivedFieldMissingImpl("Row", "key", "equal/Eq", "Key"),
      ),
      (
        "(struct Row [] :derive [e/Eq]) (fn same [(a Row) (b Row)] bool/T true) (impl e/Eq Row (equal same))",
        @dx.DuplicateImpl("equal/Eq", "Row"),
      ),
      (
        "(struct Row [] :derive [another/Eq])",
        @dx.UnsupportedDerive("another/Eq"),
      ),
    ] {
    let forms = @dx.read("(import std/equal :as e) " + source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "derived equality follows module ownership and forward record declarations" {
  let source =
    #|(import std/equal :as e)
    #|(struct/opaque T [(secret Secret)] :derive [e/Eq])
    #|(struct/private Secret [(value i32/T)] :derive [e/Eq])
    #|(fn make [(n i32/T)] T (new T (new Secret n)))
  let forms = @dx.read(
    (
      #|(import lib/value :as v)
      #|(import std/equal)
      #|(fn check [] bool/T (equal/same (v/make 1) (v/make 1)))
    ),
  )
  let wat = @dx.compile_wat_with_modules(forms, { "lib/value": source })
  assert_true(wat.contains("struct.get"))
  assert_false(wat.contains("(export \"[lib/value]"))
}

///|
test "derived families propagate field evidence through aliases and forward declarations" {
  let declarations =
    #|(import std/equal :as e)
    #|(struct NoEq [])
    #|(struct (Outer A B) [(child (Nest A B))] :derive [e/Eq])
    #|(type/alias (Nest X Y) (Inner Y X))
    #|(struct (Inner Phantom Item) [(item Item)] :derive [e/Eq])
  for
    (signature, expected) in [
      ("(Outer i32/T NoEq)", None),
      ("(Outer NoEq i32/T)", Some(@dx.MissingImpl("equal/Eq", "NoEq"))),
    ] {
    let source = declarations +
      "(fn compare [(x " +
      signature +
      ")] bool/T (e/same x x))"
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, expected)
  }
}

///|
test "derived record bounds retain the trait required by a custom field implementation" {
  let declarations =
    #|(import std/equal :as e)
    #|(import std/order :as o)
    #|(struct OnlyEq [] :derive [e/Eq])
    #|(struct (Key A) [(value A)])
    #|(fn/private (same (A o/Ord)) [(x (Key A)) (y (Key A))] bool/T
    #|  (e/same (get x value) (get y value)))
    #|(impl e/Eq Key (equal same))
    #|(struct (Row A) [(key (Key A))] :derive [e/Eq])
  let forms = @dx.read(
    declarations + "(fn bad [(r (Row OnlyEq))] bool/T (e/same r r))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.MissingImpl("order/Ord", "OnlyEq")))
}

///|
test "an unused generic derive identifies a concrete field without equality" {
  let forms = @dx.read(
    (
      #|(import std/equal)
      #|(struct Token [])
      #|(struct (Row Item) [(value Item) (token Token)] :derive [equal/Eq])
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.DerivedFieldMissingImpl("Row", "token", "equal/Eq", "Token")),
  )
}

///|
test "derived enum equality checks every payload and preserves phantom parameters" {
  for
    (declaration, expected) in [
      (
        "(enum Bad (Empty) (Pair bool/T Token) :derive [e/Eq])",
        Some(@dx.DerivedFieldMissingImpl("Bad", "Pair[2]", "equal/Eq", "Token")),
      ),
      (
        "(enum (Bad A) (Ok A) (Err Token) :derive [e/Eq])",
        Some(@dx.DerivedFieldMissingImpl("Bad", "Err[1]", "equal/Eq", "Token")),
      ),
      (
        "(enum (Choice A Mark) (Value A) :derive [e/Eq]) (fn same [(x (Choice i32/T Token))] bool/T (e/same x x))",
        None,
      ),
      (
        "(enum (Choice A Mark) (Value A) :derive [e/Eq]) (fn same [(x (Choice Token i32/T))] bool/T (e/same x x))",
        Some(@dx.MissingImpl("equal/Eq", "Token")),
      ),
      ("(enum Empty :derive [e/Eq])", Some(@dx.InvalidEnum)),
    ] {
    let forms = @dx.read(
      "(import std/equal :as e) (struct Token []) " + declaration,
    )
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, expected)
  }
}

///|
test "an imported opaque enum derives equality inside its defining module" {
  let source =
    #|(import std/equal :as e)
    #|(enum/opaque T (Hidden Secret) :derive [e/Eq])
    #|(enum/private Secret (A) (B) :derive [e/Eq])
    #|(fn make [] T (variant T Hidden (variant Secret A)))
  let forms = @dx.read(
    (
      #|(import lib/status :as s)
      #|(import std/equal)
      #|(fn same [] bool/T (equal/same (s/make) (s/make)))
    ),
  )
  ignore(@dx.compile_wat_with_modules(forms, { "lib/status": source }))
}

///|
test "derived record hashes reject mutable fields and require Hash and parent equality" {
  for
    (declaration, expected) in [
      (
        "(struct Key [(mut id i32/T)] :derive [e/Eq h/Hash])",
        @dx.MutableDerivedHashField("Key", "id"),
      ),
      (
        "(struct Key [(id OnlyEq)] :derive [h/Hash e/Eq])",
        @dx.DerivedFieldMissingImpl("Key", "id", "std/hash/Hash", "OnlyEq"),
      ),
      ("(struct Key [] :derive [h/Hash])", @dx.MissingImpl("equal/Eq", "Key")),
      (
        "(struct Key [] :derive [e/Eq h/Hash h/Hash])",
        @dx.DuplicateImpl("std/hash/Hash", "Key"),
      ),
      (
        "(enum Key (Only i32/T OnlyEq) :derive [e/Eq h/Hash])",
        @dx.DerivedFieldMissingImpl("Key", "Only[2]", "std/hash/Hash", "OnlyEq"),
      ),
      (
        "(struct (Tagged Item Mark) [(value Item)] :derive [h/Hash e/Eq]) (fn bad [(x (Tagged OnlyEq i32/T))] i32/T (h/of x))",
        @dx.MissingImpl("std/hash/Hash", "OnlyEq"),
      ),
    ] {
    let forms = @dx.read(
      "(import std/hash :as h) (import std/equal :as e) (struct OnlyEq [] :derive [e/Eq]) " +
      declaration,
    )
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(actual, Some(expected))
  }
}

///|
test "opaque records can derive hashing with a handwritten equality implementation" {
  let source =
    #|(import std/equal :as e)
    #|(import std/hash :as h)
    #|(struct/opaque T [(id i32/T)] :derive [h/Hash])
    #|(fn/private same [(x T) (y T)] bool/T (= (get x id) (get y id)))
    #|(impl e/Eq T (equal same))
    #|(fn key [(id i32/T)] T (new T id))
  let forms = @dx.read(
    "(import lib/key :as k) (import std/hash) (fn code [] i32/T (hash/of (k/key 7)))",
  )
  ignore(@dx.compile_wat_with_modules(forms, { "lib/key": source }))
}

///|
test "derived enum hash bounds follow payloads and leave phantom parameters unconstrained" {
  let source =
    #|(import std/hash :as h)
    #|(import std/equal :as e)
    #|(enum (Event Value Mark) (Empty) (Data Value) :derive [h/Hash e/Eq])
    #|(struct Marker [])
    #|(struct OnlyEq [] :derive [e/Eq])
  let good = @dx.read(
    source + "(fn code [(x (Event text/T Marker))] i32/T (h/of x))",
  )
  ignore(@dx.compile_wat(good))
  let bad = @dx.read(
    source + "(fn code [(x (Event OnlyEq Marker))] i32/T (h/of x))",
  )
  let err = try {
    ignore(@dx.compile_wat(bad))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.MissingImpl("std/hash/Hash", "OnlyEq")))
}

///|
test "derived record ordering checks the parent, field bounds and mutability" {
  let prefix = "(import std/equal :as e) (import std/order :as o) (struct OnlyEq [] :derive [e/Eq]) "
  for
    (source, expected) in [
      (
        "(struct Key [(id OnlyEq)] :derive [e/Eq o/Ord])",
        Some(@dx.DerivedFieldMissingImpl("Key", "id", "order/Ord", "OnlyEq")),
      ),
      (
        "(struct Key [(mut id i32/T)] :derive [e/Eq o/Ord])",
        Some(@dx.MutableDerivedOrderField("Key", "id")),
      ),
      (
        "(struct Key [] :derive [o/Ord])",
        Some(@dx.MissingImpl("equal/Eq", "Key")),
      ),
      (
        "(struct (Key A Mark) [(id A)] :derive [o/Ord e/Eq]) (fn cmp [(x (Key i32/T OnlyEq))] o/T (o/compare x x))",
        None,
      ),
      (
        "(struct (Key A Mark) [(id A)] :derive [o/Ord e/Eq]) (fn cmp [(x (Key OnlyEq i32/T))] o/T (o/compare x x))",
        Some(@dx.MissingImpl("order/Ord", "OnlyEq")),
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(actual, expected)
  }
}

///|
test "derived enum ordering infers payload bounds and preserves phantom parameters" {
  let prefix = "(import std/equal :as e) (import std/order :as o) (struct OnlyEq [] :derive [e/Eq]) "
  for
    (source, expected) in [
      (
        "(enum One (Only) :derive [e/Eq o/Ord]) (fn cmp [(a One)] o/T (o/compare a a))",
        None,
      ),
      (
        "(enum Bad (Good) (Bad i32/T OnlyEq) :derive [e/Eq o/Ord])",
        Some(
          @dx.DerivedFieldMissingImpl("Bad", "Bad[2]", "order/Ord", "OnlyEq"),
        ),
      ),
      (
        "(enum (Token A Mark) (One A) :derive [e/Eq o/Ord]) (fn cmp [(x (Token i32/T OnlyEq))] o/T (o/compare x x))",
        None,
      ),
      (
        "(enum (Token A Mark) (One A) :derive [e/Eq o/Ord]) (fn cmp [(x (Token OnlyEq i32/T))] o/T (o/compare x x))",
        Some(@dx.MissingImpl("order/Ord", "OnlyEq")),
      ),
    ] {
    let forms = @dx.read(prefix + source)
    let actual = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(actual, expected)
  }
}

///|
test "derive traces nested obligations at the declared field" {
  for header in ["Row", "(Row A)"] {
    let source = "(import std/equal :as eqs) (import std/list :as xs)\n(struct Token [])\n(struct " +
      header +
      " [\n  (items (xs/T Token))] :derive [eqs/Eq])"
    let failure = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      failure,
      Some(
        @dx.DerivedFieldMissingImplAt(
          "",
          4,
          11,
          "Row",
          "items",
          "eqs/Eq",
          "Token",
          required_by=[("eqs/Eq", "(xs/T Token)")],
        ),
      ),
    )
  }
}

///|
test "derive errors locate the written record field or enum payload in its module" {
  let imports = "(import std/order :as o) (import std/equal :as e) (struct OnlyEq [] :derive [e/Eq])\r\n"
  for
    (decl, field, line, column) in [
      (
        "(struct Row [(first i32/T)\r\n  (second OnlyEq)] :derive [e/Eq o/Ord])",
        "second", 3, 11,
      ),
      (
        "(enum (Row A) (One A) (Other i32/T ; OnlyEq\r\n  OnlyEq) :derive [e/Eq o/Ord])",
        "Other[2]", 3, 3,
      ),
    ] {
    let actual = try {
      ignore(
        @dx.compile_source_with_loader("(import app/data)", _ => imports + decl),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      actual,
      Some(
        @dx.DerivedFieldMissingImplAt(
          "app/data",
          line,
          column,
          "Row",
          field,
          "o/Ord",
          "OnlyEq",
          required_by=[],
        ),
      ),
    )
  }
}

///|
test "text conversion reports a missing Display implementation at the written call" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(import std/text :as t) (struct Token [])\n(fn run [] text/T (t/of (new Token)))",
        name => raise @dx.UnknownModule(name),
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.MissingImplAt("", 2, 20, "t/of", "t/Display", "Token", required_by=[]),
    ),
  )
}

///|
test "printing a result requires Display for both possible payload types" {
  let prefix =
    #|(import std/cli :as io)
    #|(import std/result :as r)
    #|(struct Token [])
  for annotation in ["(r/T i32/T Token)", "(r/T Token bool/T)"] {
    let source = prefix +
      "\n(fn report [(x " +
      annotation +
      ")] unit/T\n  (io/eprintln x))"
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(
        @dx.MissingImplAt("", 5, 4, "io/eprintln", "text/Display", "Token", required_by=[
          ("text/Display", annotation),
        ]),
      ),
    )
  }
}

///|
test "array Display requires its element to implement Display" {
  let forms = @dx.read(
    (
      #|(import std/text :as t)
      #|(struct Token [])
      #|(fn render [(xs (array/T (array/T Token)))] text/T (t/of xs))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.MissingImpl("text/Display", "Token")))
}

///|
test "sorting nested arrays requires Ord on their elements" {
  let forms = @dx.read(
    (
      #|(import std/array) (import std/equal)
      #|(struct OnlyEq [] :derive [equal/Eq])
      #|(fn sort-rows [(rows (array/T (array/T OnlyEq)))] unit/T (array/sort rows))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.MissingImpl("order/Ord", "OnlyEq")))
}

///|
test "scalar memory immediates check access width and preserve Memory64 offsets" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory heap i64/T 1)
        #|(fn load [(p i64/T)] f64/T (memory/load-f64 heap :align 8 :offset (i64/literal "-1") p))
      ),
    ),
  )
  assert_true(wat.contains("f64.load offset=18446744073709551615 align=8"))
  for
    (op, alignment) in [
      ("load-i64", 16),
      ("load-f32", 8),
      ("load-u32-as-i64", 8),
      ("load-i16-as-i64", 4),
      ("load-u8-as-i64", 2),
    ] {
    let forms = @dx.read(
      "(memory m 1) (fn bad [] unit/T (do (memory/" +
      op +
      " m :align " +
      alignment.to_string() +
      " 0) ()))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.InvalidMemory))
  }
}

///|
test "typed continuations retain the native signature through generic resumption" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/cont :as c)
        #|(fn/private id [(x i32/T)] i32/T x)
        #|(fn (run A) [(k (c/T A A)) (x A)] A (c/resume k x))
        #|(fn f [(x i32/T)] i32/T (run (c/new (ref/func id)) x))
      ),
    ),
  )
  assert_true(wat.contains("(type $cont0 (cont $native0))"))
  assert_true(wat.contains("(cont.new $cont0 (ref.func 0))"))
  assert_true(wat.contains("(resume $cont0"))
}

///|
test "continuation imports preserve nullability and signature privacy" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import/fn pass "host" "pass" [(cont/T i32/T i32/T)] (Nullable (cont/T i32/T i32/T)))
        #|(fn run [(k (cont/T i32/T i32/T))] i32/T (cont/resume (pass k) 42))
      ),
    ),
  )
  assert_true(wat.contains("(param (ref $cont0)) (result (ref null $cont0))"))
  for
    (source, expected) in [
      (
        (
          #|(struct/private State [(n i32/T)])
          #|(import/fn leak "host" "leak" [(cont/T State i32/T)] i32/T)
        ),
        @dx.PrivateTypeInInterface("State"),
      ),
      (
        (
          #|(import/fn pass "host" "pass" [(cont/T i32/T)] i32/T)
          #|(fn run [(k (cont/T bool/T))] i32/T (pass k))
        ),
        @dx.ArgumentTypeAt(
          "", 2, 43, "pass", 1, "(cont/T i32/T)", "(cont/T bool/T)",
        ),
      ),
    ] {
    let err = try {
      ignore(
        @dx.compile_source_with_loader(source, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=source)
  }
}

///|
test "continuation construction checks the full dX signature" {
  let err = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          (
            #|(fn/private id [(n i32/T)] i32/T n)
            #|(fn f [] (cont/T bool/T i32/T) (cont/new (ref/func id)))
          ),
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(
    err
    is Some(@dx.TypeMismatch("(cont/T bool/T i32/T)", "(cont/T i32/T i32/T)")),
  )
}

///|
test "resumption and binding check the continuation, argument count and argument type" {
  let cases : Array[(String, @dx.CompileError)] = [
    ("(cont/resume 0)", @dx.TypeMismatch("continuation", "i32/T")),
    (
      "(cont/new k)",
      @dx.TypeMismatch("typed function reference", "(cont/T bool/T i32/T)"),
    ),
    ("(cont/resume k)", @dx.WrongArity("cont/resume", 1)),
    ("(cont/resume k 1)", @dx.TypeMismatch("bool/T", "i32/T")),
    ("(cont/bind)", @dx.WrongArity("cont/bind", 1)),
    ("(cont/bind 0)", @dx.TypeMismatch("continuation", "i32/T")),
    ("(cont/bind k false true)", @dx.WrongArity("cont/bind", 1)),
    ("(cont/bind k 1)", @dx.TypeMismatch("bool/T", "i32/T")),
  ]
  for entry in cases {
    let (body, expected) = entry
    let forms = @dx.read(
      "(fn f [(k (cont/T bool/T i32/T))] i32/T " + body + ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "binding preserves the unbound parameter types and result across specialization" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/cont :as c)
        #|(fn (prefix A B R) [(k (c/T A B R)) (a A)] (c/T B R) (c/bind k a))
        #|(fn/private pick [(keep bool/T) (x i64/T)] i64/T (if keep x (i64/literal "0")))
        #|(fn run [(x i64/T)] i64/T (c/resume (prefix (c/new (ref/func pick)) true) x))
      ),
    ),
  )
  assert_true(wat.contains("(cont.bind $cont"))
}

///|
test "a suspension handler sees the tag payload and a fresh zero-argument continuation" {
  let modules = {
    "worker": (
      #|(import std/cont :as c)
      #|(tag pause [i32/T])
      #|(fn step [(n i32/T)] i32/T (do (c/suspend pause n) (+ n 1)))
    ),
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      (
        #|(import worker :as w)
        #|(import std/cont :as c)
        #|(fn run [] i32/T
        #|  (c/resume (c/new (ref/func w/step)) 20
        #|    (:on w/pause [value rest] (+ value (c/resume rest)))))
      ),
    ),
    modules,
  )
  assert_true(wat.contains("(suspend 0"))
  assert_true(wat.contains("(on 0 $paused0)"))
}

///|
test "suspension checks tag arguments, handler bindings and handler result" {
  let cases : Array[(String, @dx.CompileError)] = [
    ("(cont/suspend missing)", @dx.UnknownTag("missing")),
    (
      "(cont/resume k true (:on yield [n _] n) (:on yield [_ _] n))",
      @dx.UnknownExpression,
    ),
    ("(cont/suspend yield)", @dx.WrongArity("yield", 1)),
    ("(cont/suspend yield true)", @dx.TypeMismatch("i32/T", "bool/T")),
    ("(cont/resume k true (:on yield [rest] 1))", @dx.WrongArity("yield", 2)),
    ("(cont/resume k true (:on yield [v v] 1))", @dx.DuplicateName("v")),
    ("(cont/resume k true (:on yield [v 42] 1))", @dx.InvalidResumeHandler),
    (
      "(cont/resume k true (:on yield [_ rest] (cont/resume rest true)))",
      @dx.WrongArity("cont/resume", 0),
    ),
    (
      "(cont/resume k true (:on yield [_ _] false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
  ]
  for entry in cases {
    let (body, expected) = entry
    let forms = @dx.read(
      "(tag yield [i32/T]) (fn f [(k (cont/T bool/T i32/T))] i32/T " +
      body +
      ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "reply annotation resolves in its module and survives generic checking" {
  let modules = {
    "dialog": (
      #|(type/alias Reply i64/T)
      #|(tag ask [i32/T] Reply)
      #|(fn (work A) [(value A)] A (do (cont/suspend ask 1) value))
      #|(fn start [] i32/T (work 42))
    ),
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      (
        #|(import dialog :as d)
        #|(fn run [] i32/T
        #|  (cont/resume (cont/new (ref/func d/start))
        #|    (:on d/ask [n k] (cont/resume k (i64/from-i32 n)))))
      ),
    ),
    modules,
  )
  assert_true(wat.contains("(tag (param i32) (result i64))"))
}

///|
test "result-bearing tags enforce the reply type and reject exception uses" {
  let cases : Array[(String, @dx.CompileError)] = [
    ("(throw ask 1)", @dx.ExpectedExceptionTag("ask")),
    ("(try 0 (catch ask [_] 1))", @dx.ExpectedExceptionTag("ask")),
    ("(try 0 (catch/ref ask [_ _] 1))", @dx.ExpectedExceptionTag("ask")),
    ("(cont/suspend ask 1)", @dx.TypeMismatch("i32/T", "i64/T")),
    (
      "(cont/resume k (:on ask [_ rest] (cont/resume rest)))",
      @dx.WrongArity("cont/resume", 1),
    ),
    (
      "(cont/resume k (:on ask [_ rest] (cont/resume rest 1)))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
  ]
  for entry in cases {
    let (body, expected) = entry
    let forms = @dx.read(
      "(tag ask [i32/T] i64/T) (fn f [(k (cont/T i32/T))] i32/T " + body + ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "nullable exception references are accepted only for exceptional resumption" {
  let source =
    #|(fn forward [(k (cont/T i32/T)) (e (Nullable exception))] i32/T
    #|  (cont/resume-throw-ref k e))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(resume_throw_ref $cont"))
  let forms = @dx.read(
    (
      #|(fn ordinary [(k (cont/T exception i32/T)) (e (Nullable exception))] i32/T
      #|  (cont/resume k e))
    ),
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(
    error is Some(@dx.TypeMismatch("exception", "(Nullable exception)")),
  )
}

///|
test "exceptional resumption resolves the imported exception tag and checks its payload" {
  let modules = { "signaling": "(tag failed [i32/T]) (tag request [] i64/T)" }
  let prelude = "(import signaling :as s) (import std/cont :as c) (fn run [(k (c/T i64/T i32/T))] i32/T "
  let wat = @dx.compile_wat_with_modules(
    @dx.read(prelude + "(c/resume-throw k s/failed 42))"),
    modules,
  )
  assert_true(wat.contains("(resume_throw $cont"))
  let cases : Array[(String, @dx.CompileError)] = [
    ("(c/resume-throw-ref k 1)", @dx.TypeMismatch("exception", "i32/T")),
    ("(c/resume-throw-ref k)", @dx.WrongArity("cont/resume-throw-ref", 1)),
    ("(c/resume-throw k s/failed)", @dx.WrongArity("cont/resume-throw", 1)),
    (
      "(c/resume-throw k s/failed (i64/literal \"42\"))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(c/resume-throw k s/request)",
      @dx.ExpectedExceptionTag("signaling/request"),
    ),
  ]
  for entry in cases {
    let (body, expected) = entry
    let forms = @dx.read(prelude + body + ")")
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=body)
  }
}

///|
test "switch resolves imported tags for the transfer and its enclosing resume" {
  let modules = {
    "events": "(tag move [] i32/T)",
    "worker": (
      #|(import events :as e)
      #|(import std/cont :as c)
      #|(fn/private peer [(rest (c/T i64/T i32/T))] i32/T (c/resume rest (i64/literal "42")))
      #|(fn work [] i32/T (i64/low-bits (c/switch (c/new (ref/func peer)) e/move)))
    ),
  }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      "(import worker) (import events :as e) (fn run [] i32/T (cont/resume (cont/new (ref/func worker/work)) (:on e/move :switch)))",
    ),
    modules,
  )
  assert_true(wat.contains("(switch $cont"))
  assert_true(wat.contains("(on 0 switch)"))
}

///|
test "switch binds native replies but preserves escaping pairs" {
  let prelude =
    #|(import std/pair)
    #|(tag move [] i32/T)
    #|(fn/private peer [(back (cont/T i64/T bool/T i32/T i32/T))] i32/T
    #|  (cont/resume back (i64/literal "30") true 12))
  let direct = @dx.compile_wat(
    @dx.read(
      prelude +
      "\n" +
      (
        #|(fn receive [] i32/T
        #|  (let [a [flag b]] (cont/switch (cont/new (ref/func peer)) move)
        #|    (if flag (+ (i64/low-bits a) b) 0)))
        #|(fn ignored [] i32/T
        #|  (let [_ _] (cont/switch (cont/new (ref/func peer)) move) 42))
      ),
    ),
  )
  assert_true(direct.contains(") local.set 3 local.set 2 local.set 1"))
  assert_true(direct.contains(") drop drop drop"))
  assert_false(direct.contains("struct.new $r"))
  assert_false(direct.contains("struct.get $r"))
  let kept = @dx.compile_wat(
    @dx.read(
      prelude +
      "\n" +
      (
        #|(fn receive [] (pair/T bool/T i32/T)
        #|  (let [_ tail] (cont/switch (cont/new (ref/func peer)) move) tail))
        #|(fn whole [] (pair/T i64/T (pair/T bool/T i32/T))
        #|  (cont/switch (cont/new (ref/func peer)) move))
      ),
    ),
  )
  assert_true(kept.contains("(struct.new $r0) local.set"))
  assert_true(kept.contains("(struct.new $r0) (struct.new $r1)"))
}

///|
test "switch checks the tag and both continuation results in dX types" {
  let cases : Array[(String, @dx.CompileError)] = [
    ("(cont/switch peer missing 1)", @dx.UnknownTag("missing")),
    ("(cont/switch peer payload 1)", @dx.InvalidSwitchTag),
    ("(cont/switch peer empty 1)", @dx.TypeMismatch("[]", "i32/T")),
    ("(cont/switch peer wrong 1)", @dx.TypeMismatch("i64/T", "i32/T")),
    ("(cont/switch peer move true)", @dx.TypeMismatch("i32/T", "bool/T")),
    ("(cont/switch bad move)", @dx.TypeMismatch("bool/T", "i32/T")),
    ("(cont/switch simple move)", @dx.InvalidSwitchTarget),
    ("(cont/switch multi move)", @dx.MissingImport("std/pair")),
    (
      "(cont/resume simple (:on wrong :switch))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
  ]
  for entry in cases {
    let (expr, expected) = entry
    let forms = @dx.read(
      "(tag move [] i32/T) (tag payload [i32/T] i32/T) (tag empty []) (tag wrong [] i64/T) " +
      "(fn f [(peer (cont/T i32/T (cont/T i64/T i32/T) i32/T)) (bad (cont/T (cont/T bool/T) i32/T)) (simple (cont/T i32/T)) (multi (cont/T (cont/T i64/T bool/T i32/T) i32/T))] i32/T " +
      expr +
      ")",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err == Some(expected), msg=expr)
  }
}

///|
test "aliased wide arithmetic checks pair imports, arity and word types" {
  let prelude = "(import std/i64 :as n) "
  let pair = "(import std/pair) "
  let wat = @dx.compile_wat(
    @dx.read(
      prelude +
      pair +
      "(fn product [(a n/T) (b n/T)] n/T (get (n/mul-wide a b) second))",
    ),
  )
  assert_true(wat.contains("i64.mul_wide_s"))
  for
    (imports, body, expected) in [
      ("", "(n/mul-wide x x)", @dx.MissingImport("std/pair")),
      (pair, "(n/add128 x x)", @dx.WrongArity("i64/add128", 4)),
      (pair, "(n/sub128 x x x true)", @dx.TypeMismatch("i64/T", "bool/T")),
    ] {
    let forms = @dx.read(
      prelude + imports + "(fn probe [(x n/T)] n/T (get " + body + " first))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "trait object packing checks bounds, method shape and nominal identity" {
  let api = "(trait/object Score :type T :pack pack (score [Self] i32/T))"
  let modules = { "lib/value": api, "lib/other": api }
  for
    (source, expected) in [
      (
        "(import lib/value :as v) (fn bad [] v/T (v/pack true))",
        @dx.MissingImpl("lib/value/Score", "bool/T"),
      ),
      (
        "(import lib/value :as v) (fn bad [(x v/T)] (-> i32/T) (get x score))",
        @dx.OpaqueRecord("lib/value/T"),
      ),
      (
        "(import lib/value :as v) (import lib/other :as o) (fn bad [(x v/T)] o/T x)",
        @dx.TypeMismatch("lib/other/T", "lib/value/T"),
      ),
      (
        "(trait/object Score :type Score :pack pack (score [Self] i32/T))",
        @dx.InvalidTraitObject("the trait and packed type need distinct names"),
      ),
      (
        "(trait/object Run :type T :pack pack (run [Self (-> Self i32/T)] i32/T))",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
      (
        "(trait/object Copy :type T :pack pack (copy [Self] (array/T Self)))",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
      (
        "(trait/object Equal :type T :pack pack (same [Self Self] bool/T))",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "trait object default and fixed result types share ordinary trait checking" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(struct Receiver [(n i32/T)])
        #|(trait/object Make :type Made :pack pack (make [Self] Receiver :default make-default))
        #|(fn/private (make-default A) [(value A)] Receiver (new Receiver 42))
        #|(impl Make bool/T)
        #|(fn result [] i32/T (get (make (pack true)) n))
      ),
    ),
  )
  assert_true(wat.contains("call_ref"))
}

///|
test "multi-method objects check every entry before packing" {
  let declaration = "(trait/object Count :type T :pack pack (current [Self] i32/T) (add [Self i32/T] unit/T))"
  for
    (source, expected) in [
      (
        declaration +
        " (fn read [(n i32/T)] i32/T n) (impl Count i32/T (current read))",
        @dx.MissingMethod("Count", "add"),
      ),
      (
        "(trait/object C :type T :pack pack (current [Self] i32/T) (current [Self] bool/T))",
        @dx.DuplicateName("current"),
      ),
      (
        declaration + " (fn wrong [(c T)] unit/T (add c true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(trait/object C :type T :pack pack (read [Self] i32/T) (copy [Self] Self))",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "private trait object modifiers commute and hide the generated API" {
  for spelling in ["object&private", "private&object"] {
    let module_source = "(trait/" +
      spelling +
      " Read :type T :pack pack (current [Self] i32/T)) (fn/private read-int [(n i32/T)] i32/T n) (impl Read i32/T (current read-int)) (fn run [] i32/T (current (pack 42)))"
    let modules = { "app/count": module_source }
    let wat = @dx.compile_wat_with_modules(
      @dx.read("(import app/count :as c) (fn run [] i32/T (c/run))"),
      modules,
    )
    assert_false(wat.contains("(export \"app/count/pack\""))
    for
      (input, expected) in [
        ("(fn bad [(obj c/T)] i32/T 0)", @dx.UnknownType("app/count/T")),
        (
          "(fn (bad (A c/Read)) [(x A)] i32/T 0)",
          @dx.UnknownTrait("app/count/Read"),
        ),
      ] {
      let forms = @dx.read("(import app/count :as c) " + input)
      let error = try {
        ignore(@dx.compile_wat_with_modules(forms, modules))
        None
      } catch {
        err => Some(err)
      }
      assert_eq(error, Some(expected), msg=input)
    }
  }
  for spelling in ["object&object", "private&object&private", "object&unknown"] {
    let forms = @dx.read(
      "(trait/" + spelling + " Read :type T :pack pack (current [Self] i32/T))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_true(error is Some(@dx.InvalidTraitObject(_)), msg=spelling)
  }
}

///|
test "packed children check inherited signatures and receiver implementations" {
  for
    (source, expected) in [
      (
        "(trait A (value [Self] i32/T)) (trait B (value [Self] bool/T)) (trait/object C :type T :pack pack :extends A B) (fn bad [(x T)] i32/T (method C value x))",
        @dx.AmbiguousMethod("C", "value"),
      ),
      (
        "(trait Parent (copy [Self] (array/T Self))) (trait/object Child :type T :pack pack :extends Parent)",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
      (
        "(trait A :extends B) (trait/object B :type T :pack pack :extends A)",
        @dx.CyclicTrait("A"),
      ),
      (
        "(trait Parent (n [Self] i32/T)) (trait/object Child :type T :pack pack :extends Parent) (impl Child i32/T)",
        @dx.MissingImpl("Parent", "i32/T"),
      ),
      (
        "(trait Parent (n [Self] i32/T)) (trait/object Child :type T :pack pack :extends Parent Parent)",
        @dx.InvalidTrait,
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    match error {
      Some(@dx.CyclicTrait(_)) if expected is @dx.CyclicTrait(_) => ()
      _ => assert_eq(error, Some(expected), msg=source)
    }
  }
}

///|
test "display/of requires evidence for the original value" {
  let forms = @dx.read(
    "(import std/display :as d) (struct Missing []) (fn bad [] d/T (d/of (new Missing)))",
  )
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.MissingImpl("text/Display", "Missing")))
}

///|
test "views check object safety, trait visibility and nominal identity" {
  for
    (source, expected) in [
      (
        "(trait Read (n [Self] i32/T)) (trait/view Read :of Read :pack of)",
        @dx.InvalidTraitObject("the trait and packed type need distinct names"),
      ),
      (
        "(trait Copy (copy [Self] Self)) (trait/view T :of Copy :pack of)",
        @dx.InvalidTraitObject(
          "Self is only allowed as the first object method parameter",
        ),
      ),
      ("(trait/view T :of Missing :pack of)", @dx.UnknownTrait("Missing")),
      (
        "(trait/private Read (n [Self] i32/T)) (trait/view T :of Read :pack of)",
        @dx.PrivateTraitInInterface("Read"),
      ),
      (
        "(trait Read (n [Self] i32/T)) (trait/view X :of Read :pack first) (trait/view Y :of Read :pack second) (fn bad [(x X)] Y x)",
        @dx.TypeMismatch("Y", "X"),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "an imported record factory returns one reference for a concrete cast" {
  let wat = @dx.compile_source_with_loader(
    (
      #|(import app/point :as p)
      #|(import/fn make "host" "make" [] p/T)
      #|(fn get-point [] p/T (ref/cast p/T (eq/of-ref (make))))
    ),
    _ => "(struct T [(x i32/T)])",
  )
  assert_true(wat.contains("ref.cast (ref $r0)"))
  assert_false(wat.contains("struct.new $r0 (call 0"))
}

///|
test "checked record patterns partition one heap type and leave other structs open" {
  let decl = "(struct Row [(ok bool/T)]) (type/alias Alias Row)"
  let prefix = "(import app/model :as m) (fn read [(v eq/T)] i32/T (match v "
  let yes = "((:is m/Row {ok true}) 1) "
  let no = "((:is m/Alias {ok false}) 2) "
  for
    arms in [
      yes + no + "((:is m/Row _) 3) (_ 4)",
      yes + "((:is m/Alias {ok (:or true false)}) 2) (_ 3)",
      "((struct _) 1) " + yes + "(_ 2)",
      "((:is m/Row {}) 1) " + no + "(_ 2)",
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(prefix + arms + "))", _ => decl))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.UnreachablePatternAt(_, _, _)), msg=arms)
  }
  let err = try {
    ignore(
      @dx.compile_source_with_loader(
        prefix + yes + no + "((array _) 3) ((i31 _) 4)))",
        _ => decl,
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.MissingCaseAt("", _, _, "eq/T", "struct")))
  let wat = @dx.compile_source_with_loader(
    prefix + yes + no + "((struct _) 3) ((non-null _) 4)))",
    _ => decl,
  )
  assert_true(wat.contains("ref.test (ref $r0)"))
  assert_true(wat.contains("struct.get $r0"))
}

///|
test "record type patterns respect nominal identity and abstract struct coverage" {
  let decl = "(struct Point [(x i32/T)]) (type/alias P Point)"
  let prefix = "(import app/geometry :as g) (fn read [(v eq/T)] i32/T (match v "
  for
    arms in [
      "((:is g/Point p) (get p x)) ((:is g/P _) 1) (_ 2)", "((struct _) 0) ((:is g/Point _) 1) (_ 2)",
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(prefix + arms + "))", _ => decl))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.UnreachablePatternAt(_, _, _)), msg=arms)
  }
  let wat = @dx.compile_source_with_loader(
    prefix +
    "((:is g/P p) (get p x)) ((struct _) 1) ((array _) 2) ((i31 _) 3)))",
    _ => decl,
  )
  assert_true(wat.contains("struct.get"))
  assert_true(wat.contains("ref.test (ref $r0)"))
}

///|
test "concrete enum payload patterns leave the remaining struct references open" {
  let prelude = "(import app/geo :as g) (enum E (Box eq/T)) (fn f [(x E)] i32/T (match x "
  let decl = "(struct Point [(x i32/T)]) (type/alias P Point)"
  for
    (arms, redundant) in [
      ("((Box (:is g/P _)) 1) ((Box (:is g/Point _)) 2) (_ 3)", true),
      ("((Box (struct _)) 1) ((Box (:is g/P _)) 2) (_ 3)", true),
      ("((Box (:is g/P _)) 1) ((Box (i31 _)) 2) ((Box (array _)) 3)", false),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(prelude + arms + "))", _ => decl))
      None
    } catch {
      e => Some(e)
    }
    if redundant {
      assert_true(err is Some(@dx.UnreachablePatternAt(_, _, _)), msg=arms)
    } else {
      assert_true(err is Some(@dx.MissingCaseAt("", _, _, "eq/T", "struct")))
    }
  }
}

///|
test "concrete array patterns distinguish scalar elements sharing i32 storage" {
  let prefix = "(struct Local []) (type/alias Flags (array/T bool/T)) (fn f [(v eq/T)] i32/T (match v "
  let wat = @dx.compile_wat(
    @dx.read(
      prefix +
      "((:is Flags xs) (array/length xs)) ((:is (array/T i32/T) _) 2) ((:is (array/T unit/T) _) 3) (_ 4)))",
    ),
  )
  assert_true(wat.contains("ref.test (ref $a"))
  for
    (arms, expected) in [
      (
        "((:is Flags _) 1) ((:is (array/T bool/T) _) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      ("((array _) 1) ((:is Flags _) 2) (_ 3)", @dx.UnreachablePattern),
      ("((:is (array/T (-> text/T Local)) _) 1) (_ 2)", @dx.InvalidPattern),
      ("((array _) 1) ((:is text/T _) 2) (_ 3)", @dx.UnreachablePattern),
      (
        "((:is byte-array/T _) 1) ((:is byte-array/T _) 2) (_ 3)",
        @dx.UnreachablePattern,
      ),
      (
        "((:is text/T _) 1) ((:is byte-array/T _) 2) ((struct _) 3) ((i31 _) 4)",
        @dx.MissingCase("eq/T", "array"),
      ),
      (
        "((:is Flags _) 1) ((struct _) 2) ((i31 _) 3)",
        @dx.MissingCase("eq/T", "array"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "concrete array patterns preserve nested callback and reference identity" {
  let source =
    #|(import app/types :as t)
    #|(import/fn load "p" "load" [] t/Slots)
    #|(fn accepts [(v eq/T)] bool/T (ref/test (array/T (Nullable i31/T)) v))
    #|(fn read [(v eq/T)] i32/T
    #|  (match v
    #|    ((:is t/Slots xs) (apply (ref/require-non-null (array/get xs 0)) 42))
    #|    ((:is (array/T funcref) xs) (array/length xs))
    #|    (_ -1)))
    #|(fn use [(f funcref)] t/Slots (apply (ref/cast (FnRef t/Slots t/Slots) f) (load)))
  let types =
    #|(type/alias Step (FnRef i32/T i32/T))
    #|(type/alias Slots (array/T (Nullable Step)))
  ignore(@dx.compile_wat_with_modules(@dx.read(source), { "app/types": types }))
  for part in ["Local", "(array/T Local)", "(-> Local i32/T)"] {
    let target = "(array/T (Nullable (FnRef " + part + " i32/T)))"
    let forms = @dx.read(
      "(struct Local []) (fn f [(x eq/T)] bool/T (ref/test " + target + " x))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.InvalidCastTarget(target)))
  }
}

///|
test "concrete array patterns follow nested mutable elements to a package record" {
  let library = "(struct Point [(x i32/T)])"
  let source =
    #|(import geometry :as g)
    #|(type/alias Row (array/T (Nullable g/Point)))
    #|(fn read [(v eq/T)] i32/T
    #|  (match v
    #|    ((:is (array/T (Nullable Row)) rows) (array/length rows))
    #|    ((:is (array/T Row) rows) (array/length rows))
    #|    (_ 0)))
  let wat = @dx.compile_source_with_loader(source, _ => library)
  assert_true(wat.contains("ref.test (ref $a"))
  for element in ["Local", "(Nullable Local)", "(array/T Local)", "(Box i32/T)"] {
    let source = "(struct Local []) (struct (Box T) [(value T)]) (fn read [(v eq/T)] bool/T (ref/test (array/T " +
      element +
      ") v))"
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidCastTarget(_)), msg=element)
  }
}

///|
test "recovering an opaque enum reference preserves its package boundary" {
  let library = "(enum/opaque T (Value i32/T))"
  let source = "(import app/secret :as s) (fn f [(v eq/T)] i32/T (match v ((:is s/T x) "
  ignore(
    @dx.compile_source_with_loader(
      source + "(if (ref/same x x) 1 0)) (_ -1)))",
      _ => library,
    ),
  )
  let err = try {
    ignore(
      @dx.compile_source_with_loader(
        source + "(match x ((Value n) n) (_ 0))) (_ -1)))",
        _ => library,
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.OpaqueEnum(_)))
  for
    (decl, target) in [
      ("(enum E (A))", "E"),
      ("(enum (E T) (A T))", "(E i32/T)"),
    ] {
    let forms = @dx.read(
      decl + " (fn f [(x eq/T)] bool/T (ref/test " + target + " x))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidCastTarget(_)))
  }
}

///|
test "scalar enum applications can be narrowed through aliases and matched" {
  let source =
    #|(import std/option :as o)
    #|(type/alias Flag (o/T bool/T))
    #|(fn classify [(v eq/T)] i32/T
    #|  (match v
    #|    ((:is Flag x) (match x ((Some b) (if b 1 0)) ((None) -1)))
    #|    ((:is (o/T i32/T) x) (match x ((Some n) n) ((None) -2)))
    #|    (_ -3)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("ref.test (ref $e"))
  let forms = @dx.read(
    "(import std/option :as o) (struct Local []) (fn f [(v eq/T)] bool/T (ref/test (o/T (FnRef Local)) v))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.InvalidCastTarget(_)))
}

///|
test "a scalar pair import keeps its object ABI and can expose two native results" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/pair)
        #|(type/alias P (pair/T i32/T i64/T))
        #|(import/fn pair-source "p" "make" [i32/T] P)
        #|(export/values "split" pair-source)
        #|(fn id [(p P)] P (ref/cast P (eq/of-ref p)))
      ),
    ),
  )
  assert_true(wat.contains("(export \"split\" (func $values0))"))
  assert_true(wat.contains("(func $values0 (param i32) (result i32 i64)"))
  let forms = @dx.read(
    (
      #|(import std/pair)
      #|(import/fn flags "p" "flags" [] (pair/T bool/T i32/T))
      #|(export/values "split" flags)
    ),
  )
  let flags = @dx.compile_wat(forms)
  assert_true(
    flags.contains("(func $values0 (type $valuesSig0) (result i32 i32)"),
  )
  assert_false(flags.contains("$normalizePair"))
}

///|
test "generic identity preserves a package reference through nullable and array arguments" {
  let source =
    #|(import app/tree :as t)
    #|(import std/option :as o)
    #|(fn f [(v eq/T)] i32/T
    #|  (match v
    #|    ((:is (o/T (array/T (Nullable t/Node))) _) 1)
    #|    ((:is (o/T (Nullable (array/T t/Node))) _) 2)
    #|    (_ 0)))
  let wat = @dx.compile_source_with_loader(source, _ => "(struct Node [])")
  assert_true(wat.contains("ref.test (ref $e"))
  let forms = @dx.read(
    (
      #|(import std/option)
      #|(struct Local [])
      #|(fn f [(v eq/T)] bool/T (ref/test (option/T (array/T Local)) v))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.InvalidCastTarget(_)))
}

///|
test "callable arguments distinguish native, closure and continuation applications" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/option :as o)
        #|(fn classify [(v eq/T)] i32/T
        #|  (match v
        #|    ((:is (o/T (FnRef bool/T i32/T)) _) 1)
        #|    ((:is (o/T (FnRef i32/T bool/T)) _) 2)
        #|    ((:is (o/T (-> i32/T bool/T)) _) 3)
        #|    ((:is (o/T (cont/T i32/T bool/T)) _) 4)
        #|    (_ 0)))
      ),
    ),
  )
  assert_true(wat.contains("ref.test (ref $e"))
}

///|
test "direct exports and typed callbacks share markers for erased scalar positions" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(fn direct [(flag bool/T) (u unit/T)] i32/T 42)
        #|(fn factory [] (FnRef bool/T unit/T i32/T) (ref/func direct))
        #|(fn integer [(a i32/T) (b i32/T)] i32/T a)
      ),
    ),
  )
  assert_true(wat.contains("(type (func (param i64 f32 i32)))"))
  assert_true(wat.contains("(export \"direct\" (func $host0))"))
  assert_true(wat.contains("(func $host0 (type $native"))
  assert_true(wat.contains("(ref.func $host0)"))
  assert_true(
    wat.contains("local.get 0 i32.eqz i32.eqz i32.const 0 return_call 0)"),
  )
  assert_true(wat.contains("(export \"integer\") (param i32) (param i32)"))
}

///|
test "native callback casts enforce the function heap hierarchy" {
  for
    (source, expected) in [
      (
        "(ref/test (FnRef i32/T) (ref/null eq/T))",
        @dx.TypeMismatch("funcref", "(Nullable eq/T)"),
      ),
      ("(ref/cast (FnRef i32/T) 42)", @dx.TypeMismatch("funcref", "i32/T")),
      (
        "(ref/cast (-> i32/T i32/T) (ref/null-func))",
        @dx.ExpectedGCReference("funcref"),
      ),
    ] {
    let forms = @dx.read(source)
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(type/alias Callback (FnRef bool/T i64/T))
        #|(fn recover [(v funcref)] (Nullable Callback) (ref/cast (Nullable Callback) v))
        #|(fn accepts [(v non-null-funcref)] bool/T (ref/test Callback v))
      ),
    ),
  )
  assert_true(wat.contains("ref.cast (ref null $native"))
  assert_true(wat.contains("ref.test (ref $native"))
}

///|
test "packed reference imports preserve nullability and array element identity" {
  let source =
    #|(import std/pair)
    #|(type/alias Lines (array/T text/T))
    #|(import/fn first "p" "first" [Lines] (Nullable text/T))
    #|(import/fn echo "p" "echo" [(Nullable byte-array/T)] byte-array/T)
    #|(import/values split "p" "split" [byte-array/T] (pair/T (Nullable text/T) byte-array/T))
    #|(fn get-buffer [(b (Nullable byte-array/T))] byte-array/T (echo b))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(param (ref null $bytes)) (result (ref $bytes))"))
  assert_true(wat.contains("(result (ref null $text))"))
}

///|
test "callback casts preserve packed storage and nullability in nested aliases" {
  let source =
    #|(import app/codecs :as c)
    #|(fn accepts [(f funcref)] bool/T (ref/test c/Codec f))
    #|(fn cast [(f funcref)] (Nullable c/Codec) (ref/cast (Nullable c/Codec) f))
    #|(fn classify [(f funcref)] i32/T
    #|  (match f
    #|    ((:is c/Encode _) 1)
    #|    ((:is c/Decode _) 2)
    #|    ((:is c/Codec _) 3)
    #|    (_ 0)))
  let codecs =
    #|(type/alias Encode (FnRef text/T (Nullable byte-array/T)))
    #|(type/alias Decode (FnRef byte-array/T (Nullable text/T)))
    #|(type/alias Codec (FnRef Encode Decode))
  let wat = @dx.compile_wat_with_modules(@dx.read(source), {
    "app/codecs": codecs,
  })
  assert_true(wat.contains("(type $bytes (array (mut i8)))"))
  assert_true(wat.contains("(type $text (array (mut i16)))"))
  assert_true(wat.contains("(param (ref $text)) (result (ref null $bytes))"))
  assert_true(wat.contains("(param (ref $bytes)) (result (ref null $text))"))
}

///|
test "callback casts and patterns check the whole nested signature" {
  let source =
    #|(import api :as a)
    #|(fn supports [(f funcref)] bool/T (ref/test a/Relay f))
    #|(fn cast [(f funcref)] (Nullable a/Relay) (ref/cast (Nullable a/Relay) f))
    #|(fn lookup [(f funcref)] bool/T
    #|  (match f ((:is a/Relay _) true) (_ false)))
  let api =
    #|(type/alias Step (FnRef (Nullable eq/T) (Nullable i31/T) structref arrayref))
    #|(type/alias Relay (FnRef (Nullable Step) funcref non-null-funcref exception (Nullable Step)))
  let wat = @dx.compile_wat_with_modules(@dx.read(source), { "api": api })
  assert_true(wat.contains("ref.test (ref $native"))
  assert_true(wat.contains("ref.cast (ref null $native"))
  for bad in ["(Nullable (-> byte-array/T Local))", "(-> Local i32/T)"] {
    let nested = "(FnRef (Nullable (FnRef " + bad + ")) i32/T)"
    for
      (body, expected) in [
        ("(ref/test " + nested + " f)", @dx.InvalidCastTarget(nested)),
        (
          "(match f ((:is " + nested + " _) true) (_ false))",
          @dx.InvalidPattern,
        ),
      ] {
      let forms = @dx.read(
        "(struct Local []) (fn probe [(f funcref)] bool/T " + body + ")",
      )
      let err = try {
        ignore(@dx.compile_wat(forms))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(err, Some(expected))
    }
  }
}

///|
test "direct imports and exports reuse their recursive callback type" {
  let source =
    #|(import app/shapes :as m)
    #|(import/fn echo "provider" "echo" [m/Node] m/Node)
    #|(fn pass [(v m/Node)] m/Node (echo v))
  let wat = @dx.compile_wat_with_modules(@dx.read(source), {
    "app/shapes": "(struct Node [(visit (FnRef Node Node))])",
  })
  assert_true(
    wat.contains("(import \"provider\" \"echo\" (func (type $native0)"),
  )
  assert_true(wat.contains("(func (export \"pass\") (type $native0)"))
}

///|
test "callback casts require concrete heap identity at every depth" {
  let shapes =
    #|(struct Point [(x i32/T)])
    #|(enum (Token A) (Only))
  let client =
    #|(import app/model :as m)
    #|(type/alias Read (FnRef (Nullable m/Point) (m/Token bool/T)))
    #|(fn accept [(f funcref)] bool/T (ref/test (FnRef Read Read) f))
    #|(fn cast [(f funcref)] Read (ref/cast Read f))
    #|(fn accepts-array [(f funcref)] bool/T
    #|  (match f ((:is (FnRef (array/T m/Point) Read) _) true) (_ false)))
    #|(type/alias Make (FnRef (-> m/Point (Nullable m/Point))))
    #|(fn narrow [(f funcref)] Make (ref/cast Make f))
    #|(fn accepts [(f funcref)] bool/T
    #|  (match f ((:is (FnRef (Nullable (-> Read m/Point)) Make) _) true) (_ false)))
  ignore(
    @dx.compile_wat_with_modules(@dx.read(client), { "app/model": shapes }),
  )
  for
    part in [
      "Point", "(Token bool/T)", "(array/T Point)", "(Nullable Point)", "(FnRef Point)",
      "(-> Point i32/T)", "(-> i32/T Point)", "(Nullable (-> (FnRef Point) bool/T))",
      "(-> (-> Point) i32/T)", "(array/T (-> (Nullable Point)))",
    ] {
    let target = "(FnRef " + part + " i32/T)"
    let forms = @dx.read(
      shapes + "\n(fn test-f [(f funcref)] bool/T (ref/test " + target + " f))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.InvalidCastTarget(_)), msg=part)
  }
}

///|
test "erased callback patterns preserve null and unlisted signatures in coverage" {
  let prefix = "(struct Local []) (type/alias Flag (FnRef bool/T bool/T)) (fn read [(f funcref)] i32/T (match f "
  for
    (arms, error) in [
      (
        "((:is Flag _) 1) ((:is (FnRef bool/T bool/T) _) 2) (_ 0)",
        @dx.UnreachablePattern,
      ),
      ("((non-null _) 1) ((:is Flag _) 2) (null 0)", @dx.UnreachablePattern),
      ("((:is Flag _) 1) (null 0)", @dx.MissingCase("funcref", "non-null")),
      ("((non-null _) 1)", @dx.MissingCase("funcref", "null")),
      ("((:is (FnRef (-> i32/T Local)) _) 1) (_ 0)", @dx.InvalidPattern),
      ("((:is (array/T bool/T) _) 1) (_ 0)", @dx.InvalidPattern),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(error))
  }
  let forms = @dx.read(
    (
      #|(enum E (Item funcref))
      #|(fn f [(e E)] i32/T
      #|  (match e ((Item (:is (FnRef bool/T) _)) 1) ((Item null) 0)))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.MissingCase("funcref", "non-null")))
}

///|
test "native imports preserve i31 parameter and result nullability" {
  let source =
    #|(import/fn maybe "m" "maybe" [i31/T] (Nullable i31/T))
    #|(import/fn present "m" "present" [(Nullable i31/T)] i31/T)
    #|(fn f [(value i31/T)] i31/T (present (maybe value)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(param (ref i31)) (result (ref null i31))"))
  assert_true(wat.contains("(param (ref null i31)) (result (ref i31))"))
}

///|
test "i31 globals use typed constant expressions" {
  let base =
    #|(import/global seed "m" "seed" i32/T)
    #|(global first i31/T (i31/from-i32 (+ (global/get seed) 1)))
    #|(global (mut slot) (Nullable i31/T) (ref/nullable (global/get first)))
    #|(global empty (Nullable i31/T) (ref/null i31/T))
  let wat = @dx.compile_wat(@dx.read(base))
  assert_true(wat.contains("(ref.i31 (i32.add (global.get 0) (i32.const 1)))"))
  for
    (decl, expected) in [
      ("(global bad i31/T (ref/null i31/T))", @dx.InvalidGlobal),
      (
        "(global bad i31/T (i31/from-i32 (global/get first)))",
        @dx.TypeMismatch("i32/T", "i31/T"),
      ),
      (
        "(global bad (Nullable i31/T) (ref/nullable (global/get slot)))",
        @dx.MutableGlobalInitializer("slot"),
      ),
    ] {
    let forms = @dx.read(base + "\n" + decl)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "equality reference global initializers check payload type and visibility" {
  let base =
    #|(global packed i31/T (i31/from-i32 42))
    #|(global (mut cell) eq/T (eq/of-ref (as i31/T (global/get packed))))
    #|(global absent (Nullable eq/T) (eq/of-ref (ref/null i31/T)))
  ignore(@dx.compile_wat(@dx.read(base)))
  for
    (declaration, expected) in [
      (
        "(global bad eq/T (eq/of-ref (ref/null i31/T)))",
        @dx.TypeMismatch("eq/T", "(Nullable eq/T)"),
      ),
      (
        "(global bad eq/T (eq/of-ref (global/get cell)))",
        @dx.MutableGlobalInitializer("cell"),
      ),
      (
        "(global bad eq/T (eq/of-ref (global/get bad)))",
        @dx.UnknownGlobal("bad"),
      ),
      (
        "(global bad eq/T (eq/of-ref (as i32/T 42)))",
        @dx.ExpectedGCReference("i32/T"),
      ),
      (
        "(global bad (Nullable eq/T) (eq/of-ref (ref/null (Nullable i31/T))))",
        @dx.ExpectedGCReference("(Nullable i31/T)"),
      ),
      (
        "(global bad (Nullable eq/T) (eq/of-ref (ref/nullable (ref/null i31/T))))",
        @dx.ExpectedGCReference("(Nullable i31/T)"),
      ),
    ] {
    let forms = @dx.read(base + "\n" + declaration)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error == Some(expected))
  }
}

///|
test "result of an option preserves both inferred types under package aliases" {
  let source =
    #|(import std/option :as o)
    #|(import std/result :as r)
    #|(fn wrap [(item (o/T i31/T)) (reason text/T)] (r/T i31/T text/T)
    #|  (r/of-option item reason))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "checking source validates imported generic bodies without emitting a module" {
  let main = "(import sample) (fn answer [] i32/T (sample/id 42))"
  let library = "(fn (id Item) [(value Item)] Item value)"
  assert_eq(
    @dx.compile_source_with_loader(main, _ => library, emit_wat=false),
    "",
  )
  let invalid = library + "\n(fn (unused Item) [(value Item)] Item missing)"
  for emit_wat in [true, false] {
    let err = try {
      ignore(@dx.compile_source_with_loader(main, _ => invalid, emit_wat~))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.UnboundNameAt("sample", 2, _, "missing", None)))
  }
}

///|
test "a wasm recovery client can select named exports and handle an empty selection" {
  let source =
    #|(import std/text)
    #|(import std/wasm)
    #|(fn recover [(bytes byte-array/T) (names (array/T text/T))] text/T
    #|  (match (wasm/declarations bytes names)
    #|    ((Ok source) source)
    #|    ((Err (UnknownExport name)) name)
    #|    ((Err (UnsupportedTag index)) (text/of-i32 index))
    #|    ((Err (TagSection at)) (text/of-i32 at))
    #|    ((Err (EmptySelection)) "empty")
    #|    (_ "invalid")))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"recover\")"))
}

///|
test "explicit module exports cover local and dependency functions" {
  let deps = { "lib": "(module/exports explicit) (fn helper [] i32/T 42)" }
  let wat = @dx.compile_wat_with_modules(
    @dx.read(
      "(import lib) (fn answer [] i32/T (lib/helper)) (module/exports explicit) (export \"answer\" answer)",
    ),
    deps,
  )
  assert_false(wat.contains("(export \"lib/helper\""))
  assert_true(wat.contains("(export \"answer\" (func"))
  let ordinary = @dx.compile_wat_with_modules(@dx.read("(import lib)"), deps)
  assert_true(ordinary.contains("(export \"lib/helper\""))
  for
    source in [
      "(module/exports)", "(module/exports other)", "(module/exports explicit) (module/exports explicit)",
    ] {
    let err = try {
      ignore(@dx.compile_wat(@dx.read(source)))
      None
    } catch {
      e => Some(e)
    }
    assert_true(err is Some(@dx.InvalidModuleExports))
  }
}

///|
test "function and global imports retain source order with independent indices" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import/global seed "env" "seed" i32/T)
        #|(import/fn step "env" "step" [i32/T] i32/T)
        #|(import/global (mut result) "env" "result" i32/T)
        #|(fn run [] unit/T (global/set result (step (global/get seed))))
      ),
    ),
  )
  assert_true(
    wat.contains(
      "(import \"env\" \"seed\" (global i32)) (import \"env\" \"step\" (func (param i32) (result i32))) (import \"env\" \"result\" (global (mut i32)))",
    ),
  )
}

///|
test "native exports of host functions retain import indices across result arities" {
  let source =
    #|(import std/pair)
    #|(import/fn put "host" "put" [i32/T] unit/T)
    #|(import/fn sample "host" "sample" [f32/T] f64/T)
    #|(import/values split "host" "split" [i64/T] (pair/T i64/T i32/T))
    #|(export "put" put)
    #|(export "sample" sample)
    #|(export "split" split)
    #|(export "alias" split)
  let wat = @dx.compile_wat(@dx.read(source))
  for
    entry in [
      "(export \"put\" (func 0))", "(export \"sample\" (func 1))", "(export \"split\" (func 2))",
      "(export \"alias\" (func 2))",
    ] {
    assert_true(wat.contains(entry), msg=entry)
  }
}

///|
test "record copies use declared field types and respect representation privacy" {
  let modules = {
    "model": "(struct/opaque Hidden [(x i32/T)]) (fn make [] Hidden (new Hidden 1)) (fn copy [(p Hidden)] Hidden (with p {x 2}))",
  }
  for
    (expr, expected) in [
      ("(with p {missing 1})", @dx.UnknownField("Row", "missing")),
      ("(with p {x 1 x 2})", @dx.DuplicateName("x")),
      ("(with p {x true})", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(with p {x})", @dx.InvalidRecord),
      ("(with p {1 2})", @dx.InvalidRecord),
      ("(with 1 {})", @dx.ExpectedRecord("i32/T")),
      ("(with (model/make) {})", @dx.OpaqueRecord("model/Hidden")),
      ("(with p {x (return p) enabled 9})", @dx.TypeMismatch("bool/T", "i32/T")),
    ] {
    let forms = @dx.read(
      "(import model) (struct Row [(x i32/T) (enabled bool/T)]) (fn change [(p Row)] Row " +
      expr +
      ")",
    )
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "field shorthand expands only in label positions and keeps written ranges" {
  assert_true(
    @dx.read("(with base {:x y 1})") == @dx.read("(with base {x x y 1})"),
  )
  assert_true(@dx.read("(with base {:x})") != @dx.read("(with base (map :x))"))
  assert_true(
    @dx.read("(new R {:x y (new {:z}) :a})") ==
    @dx.read("(new R {x x y (new {z z}) a a})"),
  )
  assert_true(@dx.read("(new R {x :y})") == @dx.read("(new R (:fields x :y))"))
  assert_true(@dx.read("{:x 1} (f :x 1)") == @dx.read("(map :x 1) (f :x 1)"))
  assert_true(
    @dx.form_ranges("(new {:x})") == [(1, 4), (6, 8), (5, 9), (0, 10)],
  )
}

///|
test "field shorthand in imported generic constructors produces ordinary lexical references" {
  let library =
    #|(struct (Box A) [(item A) (flag bool/T :default true)])
    #|(fn (wrap A) [(item A)] (Box A) (new {:item}))
  let source =
    #|(import model :as m)
    #|(fn get-item [(item i32/T)] i32/T
    #|  (let box (new m/Box {:item})
    #|    (get (m/wrap (get box item)) item)))
  let short = @dx.compile_source_with_loader(source, _ => library)
  let full = @dx.compile_source_with_loader(
    source.replace(old=":item", new="item item"),
    _ => library.replace(old=":item", new="item item"),
  )
  let locations = []
  let queried = @dx.compile_source_with_loader(
    source,
    _ => library,
    type_at=(2, 16, fn(ty) { locations.push(ty) }),
    definition_at=(
      3,
      24,
      fn(owner, line, col) { locations.push("\{owner}:\{line}:\{col}") },
    ),
  )
  assert_eq(locations, ["i32/T", "model:1:19"])
  assert_eq(queried, short)
  assert_eq(short, full)
}

///|
test "field shorthand diagnoses field and value at the same written keyword" {
  for
    (entries, expected) in [
      (":typo", @dx.UnknownFieldAt("", 3, 5, "R", "typo", None)),
      (":item", @dx.UnboundNameAt("", 3, 5, "item", None)),
      ("item 1 :item", @dx.DuplicateFieldAt("", 3, 12, "R", "item")),
      (":item item 1", @dx.DuplicateFieldAt("", 3, 11, "R", "item")),
    ] {
    let source = "(struct R [(item i32/T)])\n(fn make [] R (new {\n    " +
      entries +
      "}))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=entries)
  }
}

///|
test "optional fields lower like explicit options across imports" {
  let library =
    #|(import std/option :as o)
    #|(type/alias (Maybe X) (o/T X))
    #|(struct (Entry A) [(value (Maybe A) :optional) (active bool/T :default true)])
  let source =
    #|(import model :as m)
    #|(import std/option)
    #|(fn missing [] (m/Entry i32/T) (new {}))
    #|(fn supplied [(value bool/T)] (m/Entry bool/T) (new m/Entry {:value}))
  let explicit = source
    .replace(old="(new {})", new="(new m/Entry (variant option/T None) true)")
    .replace(
      old="(new m/Entry {:value})",
      new="(new m/Entry (variant option/T Some value) true)",
    )
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => {
      library.replace(old=" :optional", new="")
    }),
  )
}

///|
test "optional fields check the declared option type and named payload" {
  let decl = "(import std/option) (struct R [(x (option/T i32/T) :optional)]) "
  let invalid = @dx.InvalidParameterDefault(
    "optional field 'x' expects (option/T Item)",
  )
  for
    (source, expected) in [
      ("(struct R [(x i32/T :optional)])", invalid),
      ("(struct (R A) [(mut x A :optional)])", invalid),
      (
        "(type/alias (Same A) A) (struct (R A) [(x (Same A) :optional)])", invalid,
      ),
      (
        "(import std/option) (struct R [(x (option/T i32/T) :optional :default 1)])",
        @dx.InvalidRecord,
      ),
      (
        decl + "(fn f [] R (new R {x false}))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (decl + "(fn f [] R (new R))", @dx.WrongArity("R", 1)),
      (decl + "(fn f [] R (new R {x 1 x 2}))", @dx.DuplicateName("x")),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "record defaults lower like explicit literals across imports" {
  let lib =
    #|(type/alias Count i32/T)
    #|(struct (Job A) [(mut attempts Count :default 3) (item A) (ready bool/T :default true)])
    #|(struct Config [(name text/T :default "dx")])
  let source =
    #|(import model :as m)
    #|(fn job [] (m/Job i32/T) (new {item 42}))
    #|(fn config [] m/Config (new m/Config {}))
    #|(fn inferred [] i32/T (get (new m/Job {item true}) attempts))
  let explicit = source
    .replace(old="{item 42}", new="{attempts 3 item 42 ready true}")
    .replace(old="{}", new="{name \"dx\"}")
    .replace(old="{item true}", new="{attempts 3 item true ready true}")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => lib),
    @dx.compile_source_with_loader(explicit, _ => lib),
  )
}

///|
test "record defaults reject invalid declarations and incomplete constructors" {
  let header = "(struct R [(n i32/T :default 1) (active bool/T)]) "
  for
    (source, expected) in [
      (
        "(struct Bad [(n i32/T :default false)])",
        @dx.InvalidParameterDefault("default for 'n' expects i32/T, got bool/T"),
      ),
      (
        "(struct (Bad A) [(n A :default 1)])",
        @dx.InvalidParameterDefault("default for 'n' needs a concrete type"),
      ),
      (
        "(struct (Bad A) [(item A) (mut n i32/T :default (+ 1 2))])",
        @dx.InvalidParameterDefault("default for 'n' must be a literal"),
      ),
      (header + "(fn f [] R (new R {}))", @dx.MissingField("R", "active")),
      (header + "(fn f [] R (new R 1))", @dx.WrongArity("R", 2)),
      (
        header + "(fn f [] R (new R {n 2 n 3 active true}))",
        @dx.DuplicateName("n"),
      ),
      (
        header + "(fn f [] R (new R {n false active true}))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "named record fields are complete unique typed and visible" {
  let modules = {
    "model": "(struct/opaque (T A) [(secret A)]) (fn create [] (T i32/T) (new T {secret 17}))",
  }
  for
    (source, expected) in [
      ("(new R {x 1})", @dx.MissingField("R", "enabled")),
      ("(new R {y true x 1})", @dx.UnknownField("R", "y")),
      ("(new R {enabled true x 1 x 2})", @dx.DuplicateName("x")),
      ("(new R {enabled 1 x 2})", @dx.TypeMismatch("bool/T", "i32/T")),
      ("(new R {enabled true x})", @dx.InvalidRecord),
      ("(new R {1 true x 2})", @dx.InvalidRecord),
      ("(new model/T {secret 1})", @dx.OpaqueRecord("model/T")),
    ] {
    let forms = @dx.read(
      "(import model) (struct R [(x i32/T) (enabled bool/T)]) (fn trial [] R " +
      source +
      ")",
    )
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "contextual record constructors require a known accessible record" {
  let modules = { "model": "(struct/opaque T [(x i32/T)])" }
  for
    (decl, expected) in [
      ("(fn bad [] i32/T (new {x 1}))", @dx.ExpectedRecord("i32/T")),
      (
        "(fn bad [] i32/T (let p (new {x 1}) (get p x)))",
        @dx.CannotInfer("record type"),
      ),
      ("(fn bad [] model/T (new {x 1}))", @dx.OpaqueRecord("model/T")),
    ] {
    let forms = @dx.read("(import model) (struct Point [(x i32/T)]) " + decl)
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "anonymous record branches require one concrete accessible owner" {
  let modules = {
    "model": "(struct/opaque T [(x i32/T)]) (fn make [] T (new {x 1}))",
  }
  for
    (expr, expected) in [
      ("(if flag (new {x 1}) (new {x 2}))", @dx.CannotInfer("record type")),
      ("(if flag (new {x false}) p)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(if flag p (new {other 1}))", @dx.UnknownField("P", "other")),
      ("(if flag (new {x 2}) (model/make))", @dx.OpaqueRecord("model/T")),
      (
        "(if flag (new {x 1}) (do (return 42) p))",
        @dx.CannotInfer("record type"),
      ),
    ] {
    let forms = @dx.read(
      "(import model) (struct P [(x i32/T)]) (fn test [(flag bool/T) (p P)] i32/T (let value " +
      expr +
      " 7))",
    )
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "partially known generic records retain opacity and reject missing or conflicting evidence" {
  let modules = {
    "lib": "(struct/opaque (T X) [(value X)]) (fn (accept A) [(v (T A))] i32/T 0)",
  }
  for
    (decl, expected) in [
      (
        "(fn (f A) [(r (R A bool/T))] i32/T 0) (fn bad [] i32/T (f (new {value 1 tag 2})))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn (f A) [(r (R A A))] i32/T 0) (fn bad [] i32/T (f (new {value 1 tag false})))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn (f A B) [(r (Token A B))] i32/T 0) (fn bad [] i32/T (f (new {value 1})))",
        @dx.CannotInfer("Phantom"),
      ),
      (
        "(fn bad [] i32/T (lib/accept (new {value 1})))",
        @dx.OpaqueRecord("lib/T"),
      ),
      (
        "(fn (f A) [(r (Token (R A bool/T) bool/T))] i32/T 0) (fn bad [] i32/T (f (new {value (new {value 1 tag 2})})))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn (f A) [(r (Token (lib/T A) bool/T))] i32/T 0) (fn bad [] i32/T (f (new {value (new {value 1})})))",
        @dx.OpaqueRecord("lib/T"),
      ),
      (
        "(fn (f A) [(r (Token A bool/T))] i32/T 0) (fn bad [(flag bool/T)] i32/T (f (if flag (new {value 1}) (new {value false}))))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(fn bad [(flag bool/T)] i32/T (lib/accept (if flag (new {value 1}) (new {value 2}))))",
        @dx.OpaqueRecord("lib/T"),
      ),
      (
        "(fn (f A) [(r (R A bool/T))] i32/T 0) (fn bad [(flag bool/T)] i32/T (f (if flag (new {value 1 tag 2}) (new {value 1 tag true}))))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn (f A B) [(r (Token A B))] i32/T 0) (fn bad [(flag bool/T)] i32/T (f (if flag (new {value 1}) (new {value 2}))))",
        @dx.CannotInfer("Phantom"),
      ),
      (
        "(fn (f A B) [(r (Token A B)) (tag B)] i32/T 0) (fn bad [(flag bool/T)] i32/T (f (if flag (new {value true}) (new {value 2})) 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(
      "(import lib) (struct (R Item Tag) [(value Item) (tag Tag)]) (struct (Token Item Phantom) [(value Item)]) " +
      decl,
    )
    let err = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected))
  }
}

///|
test "named result diagnostics retain the defining file and inner errors" {
  for
    (declaration, error) in [
      (
        "(fn run [] bool/T\n  17)",
        @dx.FunctionResultTypeAt("helper", 2, 3, "bool/T", "i32/T"),
      ),
      (
        "(fn/private bad [] bool/T\n  (return 17)) (fn run [] bool/T (bad))",
        @dx.FunctionResultTypeAt("helper", 2, 11, "bool/T", "i32/T"),
      ),
      (
        "(fn (bad T) [(x T)] bool/T\n  17) (fn run [] bool/T (bad 1))",
        @dx.FunctionResultTypeAt("helper", 2, 3, "bool/T", "i32/T"),
      ),
      (
        "(fn run [] bool/T\n  missing)",
        @dx.UnboundNameAt("helper", 2, 3, "missing", None),
      ),
    ] {
    let seen = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import helper) (fn main [] bool/T (helper/run))",
          _ => declaration,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(seen, Some(error))
  }
}

///|
test "incremental generic checks agree with fresh checks across module edits" {
  let cache = @dx.CompileSession::new()
  let entry = "(import helper) (fn run [] i32/T (helper/value))"
  let header = "(import std/equal) (enum (Box A) (Wrap A)) (fn (id A) [(x A)] A x) "
  let good = header + "(fn value [] i32/T (id 41))"
  for
    (source, valid) in [
      (good, true),
      (header + "(fn value [] i32/T (let x 42 (id x)))", true),
      (header + "(fn value [] i32/T\n  false)", false),
      (good, true),
      (good + "(fn (unused A) [(x A)] A 0)", false),
      (
        good + "(fn (grow A) [(x A)] unit/T (grow (variant (Box A) Wrap x)))",
        false,
      ),
      (
        "(import std/equal) (fn (id (A equal/Eq)) [(x A)] A x) (fn (wrap B) [(x B)] B (id x)) (fn value [] i32/T 42)",
        false,
      ),
      (header + "(fn value [] i32/T 43)", true),
    ] {
    let fresh = Ok(@dx.compile_source_with_loader(entry, _ => source)) catch {
      e => Err(e)
    }
    let incremental = Ok(
      @dx.compile_source_with_loader(entry, _ => source, session=cache),
    ) catch {
      e => Err(e)
    }
    assert_eq(incremental, fresh)
    assert_eq(fresh is Ok(_), valid)
  }
}

///|
test "changing a callee bound invalidates a previous symbolic success" {
  let cache = @dx.CompileSession::new()
  let entry = "(import helper) (fn (wrap B) [(x B)] B (helper/id x))"
  let unbounded = "(import std/equal) (fn (id A) [(x A)] A x)"
  let bounded = "(import std/equal) (fn (id (A equal/Eq)) [(x A)] A x)"
  ignore(@dx.compile_source_with_loader(entry, _ => unbounded, session=cache))
  let seen = try {
    ignore(@dx.compile_source_with_loader(entry, _ => bounded, session=cache))
    None
  } catch {
    e => Some(e)
  }
  assert_true(seen is Some(@dx.MissingImplAt(_, _, _, _, _, _, ..)))
  let fresh = try {
    ignore(@dx.compile_source_with_loader(entry, _ => bounded))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(seen, fresh)
}

///|
test "Wasm instruction clients can distinguish scalar float arithmetic and comparison instructions" {
  let source =
    #|(import std/wasm)
    #|(fn code [(op wasm/Instruction)] i32/T
    #|  (match op ((F32Eq) 91) ((F32Ne) 92) ((F32Lt) 93) ((F32Gt) 94) ((F32Le) 95) ((F32Ge) 96)
    #|    ((F32Abs) 139) ((F32Neg) 140) ((F32CopySign) 152)
    #|    ((F32Ceil) 141) ((F32Floor) 142) ((F32Trunc) 143) ((F32Nearest) 144) ((F32Sqrt) 145)
    #|    ((F32Add) 146) ((F32Sub) 147) ((F32Mul) 148) ((F32Div) 149) ((F32Min) 150) ((F32Max) 151)
    #|    ((F64Eq) 97) ((F64Ne) 98) ((F64Lt) 99) ((F64Gt) 100) ((F64Le) 101) ((F64Ge) 102)
    #|    ((F64Abs) 153) ((F64Neg) 154) ((F64CopySign) 166)
    #|    ((F64Ceil) 155) ((F64Floor) 156) ((F64Trunc) 157) ((F64Nearest) 158) ((F64Sqrt) 159)
    #|    ((F64Add) 160) ((F64Sub) 161) ((F64Mul) 162) ((F64Div) 163) ((F64Min) 164) ((F64Max) 165)
    #|    ((F32ConvertI32S) 178) ((F32ConvertI32U) 179) ((F32ConvertI64S) 180) ((F32ConvertI64U) 181)
    #|    ((F64ConvertI32S) 183) ((F64ConvertI32U) 184) ((F64ConvertI64S) 185) ((F64ConvertI64U) 186)
    #|    ((I32TruncSatF32S) 0) ((I32TruncSatF32U) 1) ((I32TruncSatF64S) 2) ((I32TruncSatF64U) 3)
    #|    ((I64TruncSatF32S) 4) ((I64TruncSatF32U) 5) ((I64TruncSatF64S) 6) ((I64TruncSatF64U) 7)
    #|    ((I32TruncF32S) 168) ((I32TruncF32U) 169) ((I32TruncF64S) 170) ((I32TruncF64U) 171)
    #|    ((I64TruncF32S) 174) ((I64TruncF32U) 175) ((I64TruncF64S) 176) ((I64TruncF64U) 177)
    #|    ((F32DemoteF64) 182) ((F64PromoteF32) 187)
    #|    ((F32ReinterpretI32) 190) ((F64ReinterpretI64) 191) (_ 0)))
  ignore(@dx.compile_wat(@dx.read(source)))
}

///|
test "text builder clients cannot access its fragment storage" {
  let client = "(import std/text :as t) (fn inspect [(b t/Builder)] unit/T (do (get b fragments) ()))"
  let error = try {
    ignore(@dx.compile_wat(@dx.read(client)))
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.OpaqueRecord("text/Builder")))
}

///|
test "JSON string writing requires text through a module alias" {
  let err = try {
    ignore(@dx.compile_wat(@dx.read("(import std/json :as j) (j/quote 42)")))
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.TypeMismatch("text/T", "i32/T")))
}

///|
test "JSON object member values retain the JSON value type" {
  let err = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          "(import std/json) (fn name [(m json/Member)] text/T (get m value))",
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.TypeMismatch("text/T", "std/json/T")))
}

///|
test "result diagnostics display nominal types in the failing module's scope" {
  let modules = {
    "lib/items": "(struct T [])",
    "lib/other": "(enum T (Empty))",
    "app/helper": "(import lib/items :as inner) (struct Local [])\n(fn bad [] inner/T\n  (new Local))",
  }
  for
    (entry, doc, line, column, expected, actual) in [
      (
        "(import lib/items) (import lib/other :as o)\n(fn bad [(x o/T)] items/T\n  x)",
        "", 3, 3, "items/T", "o/T",
      ),
      (
        "(import lib/items :as a) (import lib/other :as b)\n(fn bad [(x (array/T a/T))] (array/T b/T)\n  (return x))",
        "", 3, 11, "(array/T b/T)", "(array/T a/T)",
      ),
      (
        "(import lib/items :as z) (import lib/items :as a)\n(fn bad [(x z/T)] bool/T\n  x)",
        "", 3, 3, "bool/T", "a/T",
      ),
      (
        "(struct/private Secret [])\n(fn/private bad [] bool/T\n  (new Secret))",
        "", 3, 3, "bool/T", "Secret",
      ),
      (
        "(import app/helper :as entry) (import lib/items :as outer) (fn run [] outer/T (entry/bad))",
        "app/helper", 3, 3, "inner/T", "Local",
      ),
    ] {
    let err = try {
      ignore(@dx.compile_source_with_loader(entry, name => modules[name]))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      err,
      Some(@dx.FunctionResultTypeAt(doc, line, column, expected, actual)),
    )
  }
}

///|
test "match diagnostics use the visible enum and record names" {
  let prelude = "(import pkg/model :as m)\n(fn run [(v m/T)] i32/T\n  "
  let model = "(struct A []) (struct B []) (enum T (Left A) (Right B))"
  for
    (expr, error) in [
      ("(match v ((Left _) 1))", @dx.MissingCaseAt("", 3, 4, "m/T", "Right")),
      ("(match v (_ :when v 1) (_ 0))", @dx.GuardTypeAt("", 3, 21, "m/T")),
      (
        "(match v ((:or (Left x) (Right x)) 0))",
        @dx.PatternBindingTypeAt("", 3, 34, "x", "m/A", "m/B"),
      ),
    ] {
    let seen = try {
      ignore(@dx.compile_source_with_loader(prelude + expr + ")", _ => model))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(seen, Some(error))
  }
}

///|
test "array projected bounds require ordering on the projected key" {
  let forms = @dx.read(
    (
      #|(import std/array)
      #|(struct Key [])
      #|(struct Item [(key Key)])
      #|(fn search [(items (array/T Item)) (key Key)] i32/T
      #|  (array/upper-bound-by items key (lambda [item] (get item key))))
    ),
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.MissingImpl("order/Ord", "Key")))
}

///|
test "wasm source map URL reader requires bytes" {
  let err = try {
    ignore(
      @dx.compile_wat(
        @dx.read("(import std/wasm :as w) (w/source-map-url \"main.wasm\")"),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(err is Some(@dx.TypeMismatch("byte-array/T", "text/T")))
}

///|
test "command mapping reports a defined body ordinal and entry source offset" {
  let source = "(import/fn tick \"env\" \"tick\" [] unit/T)\r\n(fn helper [] unit/T (tick))\n(fn main [] unit/T\n  (helper))"
  let positions = []
  ignore(
    @dx.compile_source_with_loader(
      source,
      name => raise @dx.UnknownModule(name),
      command=true,
      command_body=fn(index, owner, offset) {
        positions.push((index, owner, source[offset:offset + 3].to_owned()))
      },
    ),
  )
  assert_eq(positions, [(0, "", "(ti"), (1, "", "(he")])
}

///|
test "command mappings retain the source of each emitted generic specialization" {
  let library = "(fn/private (id A) [(v A)] A v) (fn a [] bool/T (id true)) (fn b [] i32/T (id 1))"
  let unused = "(import pkg/lib :as l) (fn main [] unit/T (do (l/a) (l/b) ()))"
  let dead = []
  ignore(
    @dx.compile_source_with_loader(unused, _ => library, command=true, command_body=fn(
      _,
      owner,
      _,
    ) {
      dead.push(owner)
    }),
  )
  assert_eq(dead, [""])
  let source =
    #|(import pkg/lib :as l)
    #|(import/fn observe "host" "observe" [bool/T i32/T] unit/T)
    #|(fn main [] unit/T (observe (l/a) (l/b)))
  let origins = []
  ignore(
    @dx.compile_source_with_loader(source, _ => library, command=true, command_body=fn(
      index,
      owner,
      offset,
    ) {
      origins.push((index, owner, offset))
    }),
  )
  let private_bodies = origins.filter(record => {
    record.1 == "pkg/lib" && library[record.2:].has_prefix("v)")
  })
  assert_eq(private_bodies.length(), 2)
  assert_true(private_bodies[0].0 < private_bodies[1].0)
  assert_eq(private_bodies[0].2, private_bodies[1].2)
}

///|
test "nested source lambdas report their own body offsets in emitted order" {
  let source =
    #|(fn main [] unit/T
    #|  (let f (lambda [(x i32/T)] (-> i32/T i32/T)
    #|    (lambda [y]
    #|      (+ x y)))
    #|    (do (apply (f 40) 2) ())))
  let starts = []
  ignore(
    @dx.compile_source_with_loader(
      source,
      name => raise @dx.UnknownModule(name),
      command=true,
      command_body=fn(i, owner, offset) {
        starts.push((i, owner, @dx.source_position(source, offset)))
      },
    ),
  )
  assert_eq(starts, [(0, "", (2, 3)), (1, "", (3, 5)), (2, "", (4, 7))])
}

///|
test "command trap markers use the opener and UTF-16 source columns" {
  let source =
    #|(fn main [] unit/T
    #|  (do "🙂" (  trap)))
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(wat.contains("unreachable (;dx.trap 1 11;)"))
}

///|
test "direct call trap markers distinguish repeated calls and skip tail calls" {
  let source =
    #|(fn (id A) [(x A)] A x)
    #|(fn both [] i32/T
    #|  (+ (id 1)
    #|    ((id i32/T) 2)))
    #|(fn tail [] i32/T (both))
    #|(export "tail" tail)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(wat.contains("call (;dx.trap 2 5;)"))
  assert_true(wat.contains("call (;dx.trap 3 4;)"))
  assert_true(wat.contains("return_call "))
  assert_false(wat.contains("return_call (;dx.trap"))
}

///|
test "repeated trap markers retain nested and reordered generic calls" {
  let source =
    #|(fn (pick A) [(x A) (y A)] A x)
    #|(fn (run A) [(v A)] A
    #|  (pick :y (pick v v)
    #|    :x (pick (pick v v) (pick v v))))
    #|(fn number [] i32/T (run 1))
    #|(fn flag [] bool/T (run true))
    #|(export "number" number)
    #|(export "flag" flag)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  // Each specialization must report each inner call exactly once.
  for marker in ["2 11", "3 7", "3 13", "3 24"] {
    assert_eq(wat.split("call (;dx.trap " + marker + ";)").count(), 3)
  }
  assert_false(wat.contains("dx.trap 2 2;"))
}

///|
test "cached checks can enable trap markers for both entry and imported bodies" {
  let session = @dx.CompileSession::new()
  let source = "(import math) (fn main [] unit/T (do (math/divide 1) ()))"
  let math = "(fn divide [(x i32/T)] i32/T (i32// 42 x))"
  ignore(
    @dx.compile_source_with_loader(source, _ => math, session~, emit_wat=false),
  )
  for _ in 0..<2 {
    let mapped = @dx.compile_source_with_loader(
      source,
      _ => math,
      session~,
      command=true,
      command_body=fn(_, _, _) { () },
    )
    assert_true(mapped.contains("call (;dx.trap "))
    assert_true(mapped.contains("i32.div_s (;dx.trap "))
    let plain = @dx.compile_source_with_loader(
      source,
      _ => math,
      session~,
      command=true,
    )
    assert_false(plain.contains("dx.trap"))
  }
}

///|
test "closure trap markers survive direct lowering and skip tail references" {
  let source =
    #|(fn twice [(f (-> i32/T i32/T))] i32/T
    #|  (do (f 1)
    #|    (apply f 2)))
    #|(fn lifted [(n i32/T)] i32/T
    #|  (let f (lambda [(x i32/T)] i32/T (i32// n x))
    #|    (+ (f 1) (apply f 2))))
    #|(export "twice" twice)
    #|(export "lifted" lifted)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(wat.contains("call_ref (;dx.trap 1 6;) $sig"))
  assert_true(wat.contains("return_call_ref $sig"))
  assert_true(wat.contains("call (;dx.trap 5 7;) $direct"))
  assert_true(wat.contains("call (;dx.trap 5 13;) $direct"))
}

///|
test "table trap markers follow dispatch through tail and procedure lowering" {
  let source =
    #|(table first funcref 0)
    #|(table slots funcref 1)
    #|(fn invoke [(i i32/T)] i32/T
    #|  (do (table/call slots i [] unit/T)
    #|    (+ 1 (table/call slots i [] i32/T))))
    #|(fn tail [(i i32/T)] i32/T
    #|  (do 0 (table/call slots i [] i32/T)))
    #|(export "invoke" invoke)
    #|(export "tail" tail)
    #|(fn main [] unit/T ())
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(wat.contains("(call_indirect (;dx.trap 3 6;) 1"))
  assert_true(wat.contains("(call_indirect (;dx.trap 4 9;) 1"))
  assert_true(wat.contains("(return_call_indirect (;dx.trap 6 8;) 1"))
}

///|
test "arithmetic trap markers retain nested heads and skip ordinary compilation" {
  let source =
    #|(fn divide [(x i32/T) (y i32/T)] i32/T
    #|  (do "🙂" (  i32// x
    #|    (i32/% y 3))))
    #|(fn main [] unit/T (do (divide 1 2) ()))
    #|(export "divide" divide)
  let mapped = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(mapped.contains("i32.div_s (;dx.trap 1 11;)"))
  assert_true(mapped.contains("i32.rem_s (;dx.trap 2 4;)"))
  let plain = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
  )
  assert_false(plain.contains("dx.trap"))
  assert_eq(
    mapped
    .replace_all(old=" (;dx.trap 1 11;)", new="")
    .replace_all(old=" (;dx.trap 2 4;)", new="")
    .replace_all(old=" (;dx.trap 3 23;)", new=""),
    plain,
  )
}

///|
test "conversion trap markers distinguish saturating and trapping truncation" {
  let source =
    #|(fn convert [(x f64/T)] i32/T
    #|  (i32// (i32/truncate-saturating-f64 x)
    #|    (i32/truncate-f64-unsigned x)))
    #|(fn main [] unit/T ())
    #|(export "convert" convert)
  let wat = @dx.compile_source_with_loader(
    source,
    name => raise @dx.UnknownModule(name),
    command=true,
    command_body=fn(_, _, _) { () },
  )
  assert_true(wat.contains("i32.div_s (;dx.trap 1 2;)"))
  assert_true(wat.contains("i32.trunc_f64_u (;dx.trap 2 4;)"))
  assert_true(wat.contains("i32.trunc_sat_f64_s (local.get"))
  assert_eq(wat.split("dx.trap").count(), 3)
}

///|
test "impl signatures point to the written target and explain each mismatch" {
  let library =
    #|(struct Key [])
    #|(trait Read (read [Self Key] Key))
    #|(fn wrong [(x i32/T) (k Key)] bool/T true)
  let prefix = "(import lib/example :as e)\n"
  for
    (declaration, receiver, target, reason) in [
      ("(fn f [] bool/T true)", "i32/T", "f", @dx.ParameterCount(2, 0)),
      (
        "(fn/private f [(x bool/T) (k e/Key)] e/Key k)",
        "i32/T",
        "f",
        @dx.ParameterType(1, "i32/T", "bool/T"),
      ),
      (
        "(fn f [(x i32/T) (k bool/T)] bool/T k)",
        "i32/T",
        "f",
        @dx.ParameterType(2, "e/Key", "bool/T"),
      ),
      ("", "i32/T", "e/wrong", @dx.ReturnType("e/Key", "bool/T")),
      (
        "(struct (Box A) [(v A)]) (fn (f X) [(x X) (k e/Key)] e/Key k)",
        "Box",
        "f",
        @dx.ParameterType(1, "(Box A)", "A"),
      ),
    ] {
    let source = prefix +
      declaration +
      "\n(impl e/Read " +
      receiver +
      " (read ; target\r\n  " +
      target +
      "))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => library))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.ImplSignatureAt("", 4, 3, "e/Read", "read", target, reason)),
    )
  }
}

///|
test "default method mismatches point at the target even with an override" {
  let prefix = "(import lib/model :as m)\n(trait Read (read [Self] m/Key :default ; fallback\r\n  "
  let library =
    #|(struct Key [])
    #|(trait Bound (bound [Self] bool/T))
    #|(fn (wrong T) [(x T)] bool/T true)
    #|(fn (restricted (T Bound)) [(x T)] Key (new Key))
  for
    (target, declaration, reason) in [
      ("missing", "", @dx.UnknownTarget),
      ("mono", "(fn mono [] i32/T 0)", @dx.TypeParameterCount(1, 0)),
      ("bad", "(fn/private (bad T) [] i32/T 0)", @dx.ParameterCount(1, 0)),
      ("m/wrong", "", @dx.ReturnType("m/Key", "bool/T")),
      ("m/restricted", "", @dx.UnsatisfiedBound("m/Bound")),
    ] {
    for
      overrides in [
        "", "(fn ok [(x i32/T)] m/Key (new m/Key)) (impl Read i32/T (read ok))",
      ] {
      let source = prefix + target + ")) " + declaration + " " + overrides
      let error = try {
        ignore(@dx.compile_source_with_loader(source, _ => library))
        None
      } catch {
        e => Some(e)
      }
      assert_eq(
        error,
        Some(@dx.ImplSignatureAt("", 3, 3, "Read", "read", target, reason)),
      )
    }
  }
}

///|
test "json field returns an optional JSON value" {
  let forms = @dx.read(
    (
      #|(import std/json :as j)
      #|(import std/option)
      #|(fn lookup [(v j/T)] (option/T j/T) (j/field v "k"))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"lookup\")"))
}

///|
test "CSV rows accept arrays of text fields" {
  let forms = @dx.read(
    (
      #|(import std/csv)
      #|(fn encode [(s text/T)] text/T (csv/write-row (array/literal text/T s "")))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"encode\")"))
}

///|
test "CSV rows expose a typed result for each record" {
  let forms = @dx.read(
    (
      #|(import std/csv)
      #|(import std/iter)
      #|(import std/result)
      #|(fn read [(chunks (iter/T text/T))] (iter/T (result/T csv/Row i64/T))
      #|  (csv/rows chunks))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"read\")"))
}

///|
test "stdin chunks expose a typed stream of I/O and UTF-8 results" {
  let forms = @dx.read(
    (
      #|(import std/cli)
      #|(import std/iter)
      #|(import std/result)
      #|(fn chunks [] (iter/T (result/T text/T cli/TextReadError))
      #|  (cli/stdin-chunks))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"chunks\")"))
}

///|
test "CSV try-rows preserves the source error type" {
  let forms = @dx.read(
    (
      #|(import std/csv)
      #|(import std/iter)
      #|(import std/result)
      #|(fn (read E) [(chunks (iter/T (result/T text/T E)))]
      #|  (iter/T (result/T csv/Row (csv/ReadError E)))
      #|  (csv/try-rows chunks))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(module"))
}

///|
test "maybe-get returns optional items across indexed collections" {
  let forms = @dx.read(
    (
      #|(import std/array)
      #|(import std/byte-array)
      #|(import std/vector)
      #|(import std/option)
      #|(fn byte [(xs byte-array/T)] (option/T i32/T) (byte-array/maybe-get xs 0))
      #|(fn fixed [(xs (array/T bool/T))] (option/T bool/T) (array/maybe-get xs 0))
      #|(fn growable [(xs (vector/T text/T))] (option/T text/T) (vector/maybe-get xs 0))
    ),
  )
  let wat = @dx.compile_wat(forms)
  for name in ["byte", "fixed", "growable"] {
    assert_true(wat.contains("(export \"" + name + "\""))
  }
}

///|
test "streamed lines preserve the input error type" {
  let forms = @dx.read(
    (
      #|(import std/cli)
      #|(import std/iter)
      #|(import std/result)
      #|(import std/text)
      #|(type/alias Lines (iter/T (result/T text/T cli/TextReadError)))
      #|(fn stdin [] Lines (cli/stdin-lines))
      #|(fn split [(source (iter/T (result/T text/T bool/T)))]
      #|  (iter/T (result/T text/T bool/T))
      #|  (text/try-lines source))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"stdin\")"))
  assert_true(wat.contains("(export \"split\")"))
}

///|
test "text format checks every part in the importing module" {
  let source =
    #|(import std/text :as t)
    #|(fn (render (A t/Display)) [(x A)] text/T (t/format "got " x))
    #|(fn answer [] text/T (render 42))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_true(wat.contains("(export \"answer\")"))
  for
    (decl, part, ty) in [
      ("(struct Token []) (fn bad [] text/T", "(new Token)", "Token"),
      ("(fn (bad A) [(v A)] text/T", "v", "A"),
    ] {
    let bad = "(import std/text :as t)\n" +
      decl +
      "\n  (t/format \"ok\" 1 ; value\r\n    " +
      part +
      "))"
    let error = try {
      ignore(@dx.compile_source_with_loader(bad, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(
        @dx.MissingImplAt("", 4, 5, "t/format", "t/Display", ty, required_by=[]),
      ),
    )
  }
}

///|
test "text format requires a direct import and respects other modules named text" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(import std/cli) (fn f [] text/T (text/format 1))",
        _ => "",
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.MissingImport("text/format")))
  let wat = @dx.compile_source_with_loader(
    "(import lib/other :as text) (fn f [] i32/T (text/format))",
    _ => "(fn format [] i32/T 42)",
  )
  assert_true(wat.contains("(export \"f\")"))
}

///|
test "JSON-RPC requests expose typed metadata without importing a host" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/json)
      #|(fn expects-reply [(value json/T)] bool/T
      #|  (match (rpc/read-request value)
      #|    ((Err _) false)
      #|    ((Ok request) (! (rpc/is-notification request)))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"expects-reply\")"))
  assert_false(wat.contains("(import "))
}

///|
test "JSON-RPC replies carry a typed outcome and can be absent" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/option)
      #|(import std/result)
      #|(import std/json)
      #|(fn reply [(r rpc/Request) (v json/T)] (option/T rpc/Response)
      #|  (rpc/reply r (variant result/T Ok v)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"reply\")"))
}

///|
test "JSON-RPC message handling compiles with a pure handler" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/json)
      #|(import std/option)
      #|(import std/result)
      #|(fn invoke [(r rpc/Request)] (result/T json/T rpc/Error)
      #|  (variant result/T Ok (variant json/T String (get r method))))
      #|(fn process [(message text/T)] (result/T (option/T text/T) json/WriteError)
      #|  (rpc/handle message invoke))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"process\")"))
  assert_false(wat.contains("(import "))
}

///|
test "JSON-RPC distinguishes malformed responses from remote errors" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/json)
      #|(fn status [(value json/T)] i32/T
      #|  (match (rpc/read-response value)
      #|    ((Err _) -1)
      #|    ((Ok response)
      #|      (match (get response outcome)
      #|        ((Err error) (get error code))
      #|        ((Ok _) 0)))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"status\")"))
  assert_false(wat.contains("(import "))
}

///|
test "JSON-RPC completion and map take retain the stored context type" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/option)
      #|(import std/map)
      #|(struct Context [(label text/T)])
      #|(fn take [(m (map/T rpc/Id Context)) (id rpc/Id)] (option/T Context)
      #|  (map/take m id))
      #|(fn complete [(p (rpc/Pending Context)) (r rpc/Response)] (option/T Context)
      #|  (rpc/complete p r))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"complete\")"))
}

///|
test "JSON-RPC batch errors carry the index and item error" {
  let forms = @dx.read(
    (
      #|(import std/jsonrpc :as rpc)
      #|(import std/json)
      #|(fn missing [(value json/T)] i32/T
      #|  (match (rpc/read-batch value)
      #|    ((Err (InvalidItem i (MissingId))) i)
      #|    (_ -1)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"missing\")"))
}

///|
test "WebSocket header reads expose partial input without host imports" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(fn needed [(data byte-array/T)] i32/T
      #|  (match (ws/read-header (variant ws/Role Server) data (i64/from-i32 1024))
      #|    ((Err (Incomplete n)) n)
      #|    ((Ok header) (get header size))
      #|    (_ -1)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"needed\")"))
  assert_false(wat.contains("(import "))
}

///|
test "WebSocket senders supply a client key and carry mask position between chunks" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(fn send [(key i32/T) (chunk byte-array/T)] byte-array/T
      #|  (let length (i64/from-i32 (byte-array/length chunk))
      #|    (match (ws/write-header (variant ws/Sender FromClient key) true (variant ws/Opcode Binary) length)
      #|      ((Ok h) h)
      #|      ((Err _) (trap)))))
      #|(fn next [(key i32/T) (a byte-array/T) (b byte-array/T)] i32/T
      #|  (get (ws/mask-chunk key (get (ws/mask-chunk key 0 a) next) b) next))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"send\")"))
  assert_false(wat.contains("(import "))
}

///|
test "WebSocket message tracking exposes the original kind and cumulative length" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(fn total [(s ws/Messages) (h ws/Header)] i64/T
      #|  (match (ws/advance s h)
      #|    ((Ok step)
      #|      (match (get step part)
      #|        ((Data (TextMessage) n true) n)
      #|        (_ (i64/from-i32 0))))
      #|    ((Err (MessageTooLarge used _)) used)
      #|    (_ (i64/from-i32 -1))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"total\")"))
  assert_false(wat.contains("(import "))
}

///|
test "form ranges retain written brackets and ignore synthetic heads and comments" {
  let source = "(f [x] ; )\n \"🙂\")"
  assert_true(
    @dx.form_ranges(source) == [(1, 2), (4, 5), (3, 6), (12, 16), (0, 17)],
  )
}

///|
test "WebSocket receiver composes header validation and bounded payload chunks" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(import std/result)
      #|(fn chunk [(s ws/Receiver) (h ws/Header) (data byte-array/T)] (result/T ws/Chunk ws/ReceiveError)
      #|  (ws/receive (try/result (ws/begin-frame s h)) data))
      #|(fn complete [(c ws/Chunk)] bool/T
      #|  (match (get c payload)
      #|    ((TextChunk _ end) end)
      #|    ((BinaryChunk _ end) end)
      #|    (_ false)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"chunk\")"))
  assert_false(wat.contains("(import "))
}

///|
test "WebSocket close payloads distinguish absent status from a wire code" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(import std/result)
      #|(fn code [(data byte-array/T)] i32/T
      #|  (match (ws/read-close data)
      #|    ((Ok (NoStatus)) 0)
      #|    ((Ok (Status code _)) code)
      #|    ((Err (BadCode code)) (- 0 code))
      #|    (_ -1)))
      #|(fn normal [] (result/T byte-array/T ws/CloseError)
      #|  (ws/write-close (variant ws/ClosePayload Status 1000 "done")))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"normal\")"))
  assert_false(wat.contains("(import "))
}

///|
test "tree adapters expose lazy children and graph traversal accepts typed keys" {
  let forms = @dx.read(
    (
      #|(import std/digraph)
      #|(import std/sexp)
      #|(import std/iter)
      #|(import std/equal)
      #|(import std/hash)
      #|(struct Id [(name text/T)] :derive [equal/Eq hash/Hash])
      #|(fn nodes [(root sexp/T)] (iter/T sexp/T) (iter/of-tree root sexp/children))
      #|(fn connected [(g (digraph/T Id))] bool/T (digraph/is-strongly-connected g))
      #|(fn related [(g (digraph/T Id)) (a Id) (b Id)] (iter/T Id)
      #|  (do (digraph/connect g a b) (digraph/reverse-breadth-first g b)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"related\")"))
  assert_false(wat.contains("(import "))
}

///|
test "WebSocket close transitions consume a validated peer payload without host I/O" {
  let forms = @dx.read(
    (
      #|(import std/websocket :as ws)
      #|(import std/result)
      #|(fn reply [(body byte-array/T)] (result/T ws/CloseStep ws/CloseError)
      #|  (ws/close-step (ws/closing (variant ws/Role Server))
      #|    (variant ws/CloseEvent PeerClose (try/result (ws/read-close body)))))
      #|(fn stop [(step ws/CloseStep)] bool/T (get step stop-writes))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"reply\")"))
  assert_false(wat.contains("(import "))
}

///|
test "TCP exchange uses a dedicated buffer and typed host calls" {
  let forms = @dx.read(
    (
      #|(import std/tcp :as socket)
      #|(fn size [(data byte-array/T)] i32/T
      #|  (match (socket/exchange-loopback 9000 data)
      #|    ((Ok reply) (byte-array/length reply))
      #|    ((Err _) -1)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(import \"dx_tcp_v1\" \"exchange\""))
  assert_true(wat.contains("(export \"dx_tcp_memory\""))
  assert_false(wat.contains("wasi_snapshot_preview1"))
}

///|
test "module header edits need no host imports" {
  let source =
    #|(import std/comment)
    #|(import std/option)
    #|(fn edit [(s text/T)] (option/T text/T)
    #|  (comment/maybe-replace-header s "Summary."))
    #|(fn count [(s text/T)] i32/T
    #|  (array/length (comment/fields s 0)))
    #|(fn update [(s text/T) (at i32/T)] (option/T text/T)
    #|  (comment/maybe-replace-block s at "Updated."))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "Unicode scalar edits need no host imports" {
  let source =
    #|(import std/text)
    #|(fn near [(a text/T) (b text/T)] bool/T (text/one-edit-apart a b))
    #|(fn distance [(a text/T) (b text/T)] i32/T (text/levenshtein a b))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "radix trie lookup returns stored keys without host imports" {
  let source =
    #|(import std/radix-trie :as trie)
    #|(fn lookup [(key text/T) (query text/T)] text/T
    #|  (let tree (trie/create)
    #|    (do
    #|      (trie/insert tree key)
    #|      (match (trie/maybe-longest-prefix tree query :offset 0)
    #|        ((Some name) name)
    #|        (_ "")))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "typed validation projects fields and array elements without host imports" {
  let source =
    #|(import std/validation :as v)
    #|(struct Config [(ports (array/T i32/T))])
    #|(fn valid [(c Config)] bool/T
    #|  (v/accepts
    #|    (v/field "ports" (lambda [config] (get config ports))
    #|      (v/each (v/between 1 65535 "invalid port")))
    #|    c))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "sorted array snapshots preserve key and element types without imports" {
  let source =
    #|(import std/sorted-array :as s)
    #|(import std/order)
    #|(struct Row [(rank i32/T) (name text/T)])
    #|(fn latest [(rows (array/T Row)) (incoming Row)] text/T
    #|  (let/* [
    #|    (index (s/of-array-with rows (lambda [row] (get row rank)) (order/reverse order/compare)))
    #|    (updated (s/insert index incoming))]
    #|    (match (s/maybe-get updated (get incoming rank))
    #|      ((Some row) (get row name))
    #|      (_ (trap)))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "composed ordering infers the projection source from the result" {
  let source =
    #|(import std/order)
    #|(struct Row [(rank i32/T) (name text/T)])
    #|(fn ranking [] (-> Row Row order/T)
    #|  (order/then
    #|    (order/reverse (order/by (lambda [row] (get row rank))))
    #|    (order/by (lambda [row] (get row name)))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "bounded broadcast delivers without host imports" {
  let source =
    #|(import std/broadcast :as bus)
    #|(fn run [(event i32/T)] bool/T
    #|  (match (bus/subscribe ((bus/create i32/T)) 1)
    #|    ((Subscribed key state)
    #|      (match (bus/publish state event)
    #|        ((Published next)
    #|          (match (bus/receive next key)
    #|            ((Received value _) (= event value))
    #|            (_ false)))
    #|        (_ false)))
    #|    (_ false)))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "sorted streams and sparse ranges need no host imports" {
  let source =
    #|(import std/diff)
    #|(import std/iter)
    #|(import std/range-set :as span)
    #|(import std/range-map :as label)
    #|(fn run [(n i32/T)] bool/T
    #|  (let/* [
    #|    (labels (label/put ((label/empty i32/T text/T)) 0 n "seen"))
    #|    (seen (span/union (span/single 0 n) (span/single 9 12)))
    #|    (rows (diff/sorted (iter/range 0 n) (iter/range 2 4)))]
    #|    (match (iter/next rows)
    #|      ((Some (Left key)) (and (span/contains seen key) (match (label/get labels key) ((Some "seen") true) (_ false))))
    #|      (_ false))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "typed parser combinators infer dependent field and item types" {
  let source =
    #|(import std/parser :as p)
    #|(fn run [(s text/T)] bool/T
    #|  (let/* [
    #|    (size (p/left (p/natural 64) (p/literal ":")))
    #|    (item (p/and-then size p/take))
    #|    (batch (p/and-then size (lambda [n] (p/repeat item n))))]
    #|    (match (p/run batch s) ((Ok (:array "x")) true) (_ false))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "typed parser combinators infer heterogeneous sequence fields" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/parser :as p)
        #|(import std/ascii)
        #|(fn run [(s text/T)] i32/T
        #|  (let/* [
        #|    (digit (p/satisfy "digit" ascii/is-digit))
        #|    (fields (p/pair (p/literal "n=") (p/pair digit (p/optional (p/literal "!")))))
        #|    (value (p/map fields (lambda [[_ [c _]]] (- c 48))))]
        #|    (match (p/run value s) ((Ok n) n) (_ -1))))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "persistent ordered snapshots compile without host imports" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/rb-tree :as tree)
        #|(import std/bag)
        #|(fn run [(key text/T)] i32/T
        #|  (let/* [
        #|    (items (bag/add ((bag/empty text/T)) key))
        #|    (index (tree/put ((tree/empty text/T i32/T)) key (bag/size items)))
        #|    (removed (tree/remove index key))]
        #|    (- (tree/size index) (tree/size removed))))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "local calendar resolution uses explicit zone data without host access" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/datetime)
        #|(import std/tzif)
        #|(import std/zoned)
        #|(fn run [(name text/T) (text text/T) (data byte-array/T)] i32/T
        #|  (match (datetime/try-parse text)
        #|    ((Ok t) (match (tzif/try-parse data)
        #|      ((Ok z) (match (zoned/try-of-datetime (new zoned/Zone name z) t)
        #|        ((Ok value) (zoned/offset-seconds value))
        #|        (_ -1)))
        #|      (_ -1)))
        #|    (_ -1)))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "calendar and zone operations have no host imports" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/timestamp :as instant)
        #|(import std/tzif :as zone)
        #|(fn run [(text text/T) (data byte-array/T)] i32/T
        #|  (match (instant/try-parse text)
        #|    ((Ok t) (match (zone/try-parse data)
        #|      ((Ok z) (zone/offset-seconds z (instant/unix-seconds t)))
        #|      (_ -1)))
        #|    (_ -1)))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "compression writers need no host imports" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/deflate)
        #|(import std/gzip)
        #|(import std/zlib)
        #|(fn run [(data byte-array/T) (limit i32/T)] i32/T
        #|  (match (deflate/encode data limit)
        #|    ((Ok raw) (match (gzip/encode raw limit)
        #|      ((Ok member) (match (zlib/encode member limit)
        #|        ((Ok out) (byte-array/length out))
        #|        (_ -1)))
        #|      (_ -1)))
        #|    (_ -1)))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "compression libraries decode and checksum without host access" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/adler32 :as adler)
        #|(import std/crc32 :as crc)
        #|(import std/deflate :as raw)
        #|(import std/gzip :as gz)
        #|(import std/zlib :as z)
        #|(fn run [(input byte-array/T)] i32/T
        #|  (match (gz/decode input 512)
        #|    ((Ok data) (crc/checksum data))
        #|    (_ (match (z/decode input 512)
        #|      ((Ok data) (adler/checksum data))
        #|      (_ (match (raw/decode input 512)
        #|        ((Ok data) (byte-array/length data))
        #|        (_ -1)))))))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "standard codecs support aliased hex, URL and UUID imports without host calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/hex :as base16)
        #|(import std/url :as uri)
        #|(import std/uuid :as id)
        #|(fn run [(s text/T)] text/T
        #|  (match (uri/decode-component s)
        #|    ((Ok value)
        #|      (match (id/try-parse value)
        #|        ((Ok key) (base16/encode (id/bytes key)))
        #|        (_ "")))
        #|    (_ "")))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "HTTP reader and writer handle an aliased import without host calls" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/http :as wire)
        #|(fn run [(chunk byte-array/T)] bool/T
        #|  (match (wire/feed (wire/reader) chunk)
        #|    ((Ok (Complete request _))
        #|      (match (wire/write-response (get request method) 200 (get request body))
        #|        ((Ok _) true)
        #|        (_ false)))
        #|    (_ false)))
      ),
    ),
  )
  assert_false(wat.contains("(import "))
}

///|
test "TCP listener accepts a fallible handler and a default ready callback" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/result)
        #|(import std/tcp)
        #|(fn echo [(data byte-array/T)] (result/T byte-array/T i32/T) (variant _ Ok data))
        #|(fn run [] (result/T unit/T (tcp/ServeError i32/T))
        #|  (tcp/serve-loopback 9000 echo :count 2))
      ),
    ),
  )
  for name in ["listen", "accept", "read", "reply", "close"] {
    assert_true(wat.contains("(import \"dx_tcp_v1\" \"" + name + "\""))
  }
  assert_false(wat.contains("wasi_snapshot_preview1"))
}

///|
test "process commands expose only a typed host call and separate argument memory" {
  let forms = @dx.read(
    (
      #|(import std/process)
      #|(fn run [(args (array/T text/T))] i32/T
      #|  (match (process/run "/bin/echo" args)
      #|    ((Ok (Exited n)) n)
      #|    ((Ok (Signaled n)) (+ 128 n))
      #|    ((Err (Denied)) -1)
      #|    ((Err _) -2)))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(import \"dx_process_v1\" \"run\""))
  assert_true(wat.contains("(export \"dx_process_memory\""))
  assert_false(wat.contains("wasi_snapshot_preview1"))
}

///|
test "repeatable integer options decode to typed arrays without a host" {
  let forms = @dx.read(
    (
      #|(import std/argument)
      #|(fn columns [(argv (array/T text/T))] (array/T i32/T)
      #|  (let specs (array/literal _ (argument/integers "column" "c" :min 0 :required true))
      #|    (match (argument/parse "select" "" specs argv)
      #|      ((Ok (Run opts)) (argument/numbers opts "column"))
      #|      (_ (array/literal _)))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"columns\")"))
  assert_false(wat.contains("(import "))
}

///|
test "command arguments parse declarations, version and generated help without a host" {
  let forms = @dx.read(
    (
      #|(import std/argument)
      #|(fn verbose [(argv (array/T text/T))] i32/T
      #|  (let specs (array/literal argument/Spec (argument/flag "verbose" "v" "Trace work.") (argument/version "1.2"))
      #|    (match (argument/parse "demo" "" specs argv)
      #|      ((Ok (Run options)) (argument/count options "verbose"))
      #|      ((Ok (Version value)) (text/code-unit-length value))
      #|      ((Ok (Help _)) -1)
      #|      ((Err (UnknownOption _ (Some hint))) (text/code-unit-length hint))
      #|      ((Err _) -2))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"verbose\")"))
  assert_false(wat.contains("(import "))
}

///|
test "captured output keeps process status and bytes distinct" {
  let forms = @dx.read(
    (
      #|(import std/process)
      #|(fn count [(path text/T)] i32/T
      #|  (match (process/capture path (array/literal text/T) 32)
      #|    ((Ok output) (byte-array/length (get output stdout)))
      #|    ((Err (OutputLimit)) -1)
      #|    (_ -2)))
    ),
  )
  assert_true(@dx.compile_wat(forms).contains("(export \"count\")"))
}

///|
test "command arguments dispatch a typed subcommand without a host" {
  let forms = @dx.read(
    (
      #|(import std/argument)
      #|(enum Mode (Build) (Run))
      #|(fn route [(argv (array/T text/T))] i32/T
      #|  (let commands (array/literal (argument/Command Mode)
      #|    (argument/command (variant Mode Build) "build" "" (array/literal argument/Spec))
      #|    (argument/command (variant Mode Run) "run" "" (array/literal argument/Spec (argument/rest "args" ""))))
      #|    (match (argument/dispatch "demo" "" (array/literal argument/Spec (argument/flag "trace" "t" "")) commands argv)
      #|      ((Ok (Selected (Build) _)) 0)
      #|      ((Ok (Selected (Run) opts)) (argument/count opts "args"))
      #|      ((Ok (Version _)) -3)
      #|      ((Ok (Usage _)) -1)
      #|      ((Err _) -2))))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"route\")"))
  assert_false(wat.contains("(import "))
}

///|
test "contextual array literals share explicit layouts and check every item" {
  let source =
    #|(fn (wrap A) [(x A)] (array/T A) (array/literal _ x))
    #|(fn nested [] (array/T (array/T i32/T))
    #|  (array/literal _ (array/literal _) (wrap 42)))
  let inferred = @dx.compile_wat(@dx.read(source))
  let explicit = source
    .replace(old="literal _ x", new="literal A x")
    .replace(
      old="literal _ (array/literal _)",
      new="literal (array/T i32/T) (array/literal i32/T)",
    )
  assert_eq(inferred, @dx.compile_wat(@dx.read(explicit)))
  for
    pair in [
      ("(let xs (array/literal _) 0)", @dx.CannotInfer("array element type")),
      (
        "(let xs (array/literal _ (trap)) 0)",
        @dx.CannotInfer("array element type"),
      ),
      (
        "(let xs (array/literal _ 1 true) 0)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(fn bad [] i32/T (array/literal _))", @dx.ExpectedArray("i32/T")),
      (
        "(fn bad [] (array/T i32/T) (array/literal _ 1 true))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
    ] {
    let forms = @dx.read(pair.0)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(pair.1))
  }
}

///|
test "contextual array literals in imported modules preserve the inference marker" {
  let provider =
    #|(struct/private Item [(id i32/T)])
    #|(fn/private items [] (array/T Item) (array/literal _ (new Item 42)))
    #|(fn answer [] i32/T (get (array/get (items) 0) id))
  let wat = @dx.compile_source_with_loader(
    "(import provider) (fn answer [] i32/T (provider/answer))",
    _ => provider,
  )
  assert_true(wat.contains("array.new_fixed"))
}

///|
test "command arguments complete choices without a host or command handler" {
  let forms = @dx.read(
    (
      #|(import std/argument)
      #|(fn candidates [(words (array/T text/T))] (array/T text/T)
      #|  (argument/complete
      #|    (array/literal _
      #|      (argument/one-of (argument/option "mode" "m" "MODE" "")
      #|        (array/literal _ "slow" "fast")))
      #|    words))
      #|(fn commands [(words (array/T text/T))] (array/T text/T)
      #|  (argument/complete-commands (array/literal argument/Spec)
      #|    (array/literal (argument/Command i32/T) (argument/command 1 "build" "" (array/literal _)))
      #|    words))
    ),
  )
  let wat = @dx.compile_wat(forms)
  assert_true(wat.contains("(export \"candidates\")"))
  assert_true(wat.contains("(export \"commands\")"))
  assert_false(wat.contains("(import "))
}

///|
test "argument labels preserve direct generic call inference and WAT" {
  let source =
    #|(fn (choose A) [(flag bool/T) (first A) (second A)] A
    #|  (if flag first second))
    #|(fn pick [] i32/T
    #|  (choose :flag true 42 :second ((choose i32/T) false :first 1 :second 2)))
  let plain = source
    .replace(old=":flag ", new="")
    .replace(old=":first ", new="")
    .replace(old=":second ", new="")
  assert_eq(@dx.compile_wat(@dx.read(source)), @dx.compile_wat(@dx.read(plain)))
}

///|
test "argument labels reorder imported generic calls and keep tail calls" {
  let lib = "(fn (choose A) [(flag bool/T) (value A)] A value)"
  for
    call in [
      "(k/choose :value 42 :flag true)", "((k/choose i32/T) :value 42 :flag true)",
    ] {
    let wat = @dx.compile_source_with_loader(
      "(import pick :as k)\n(fn run [] i32/T " + call + ")",
      _ => lib,
    )
    assert_true(wat.contains("return_call"))
  }
}

///|
test "argument labels locate incorrect names and shifted values in imported calls" {
  let lib = "(fn (choose A) [(flag bool/T) (value A)] A value)"
  for
    (call, expected) in [
      (
        "(k/choose :unknown true 1)",
        @dx.ArgumentLabelAt(
          "", 3, 13, "k/choose", "unknown argument label :unknown",
        ),
      ),
      (
        "(k/choose :flag true :flag 1)",
        @dx.ArgumentLabelAt(
          "", 3, 24, "k/choose", "argument :flag supplied twice",
        ),
      ),
      (
        "(k/choose true :flag false)",
        @dx.ArgumentLabelAt(
          "", 3, 18, "k/choose", "argument :flag supplied twice",
        ),
      ),
      (
        "((k/choose i32/T) :value\n    false :flag true)",
        @dx.LabeledArgumentTypeAt(
          "", 4, 5, "k/choose", "value", "i32/T", "bool/T",
        ),
      ),
      (
        "((k/choose i32/T) :flag true\n    false)",
        @dx.ArgumentTypeAt("", 4, 5, "k/choose", 2, "i32/T", "bool/T"),
      ),
      (
        "(k/choose true :value)",
        @dx.ArgumentLabelAt("", 3, 18, "k/choose", "missing value for :value"),
      ),
      (
        "(k/choose :flag :value 1)",
        @dx.ArgumentLabelAt("", 3, 13, "k/choose", "missing value for :flag"),
      ),
      (
        "(k/choose :flag true)",
        @dx.ArgumentLabelAt(
          "", 3, 4, "k/choose", "missing required argument :value",
        ),
      ),
      (
        "(k/choose true)",
        @dx.CallArityAt("", 3, 4, "k/choose", 2, 1, type_arguments=false),
      ),
      (
        "((k/choose i32/T) :flag true :value\n    false)",
        @dx.LabeledArgumentTypeAt(
          "", 4, 5, "k/choose", "value", "i32/T", "bool/T",
        ),
      ),
    ] {
    let source = "(import pick :as k)\n(fn run [] i32/T\n  " + call + ")"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => lib))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=call)
  }
}

///|
test "parameter defaults lower to the same operands in generic and imported calls" {
  let library =
    #|(type/alias Count i32/T)
    #|(fn (pick A) [(x A) (n Count :default 2) (active bool/T :default true)] Count
    #|  (if active n 0))
  let source =
    #|(import lib :as l)
    #|(fn main [] i32/T (+ (l/pick 1) ((l/pick bool/T) false :active false)))
  let explicit =
    #|(import lib :as l)
    #|(fn main [] i32/T (+ (l/pick 1 2 true) ((l/pick bool/T) false 2 false)))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "parameter defaults reject invalid declarations and omitted callback operands" {
  for
    (source, expected) in [
      (
        "(fn unused [(n i32/T :optional)] i32/T n)",
        @dx.InvalidParameterDefault(
          "optional parameter 'n' expects (option/T Item)",
        ),
      ),
      (
        "(fn unused [(n i32/T :default true)] i32/T n)",
        @dx.InvalidParameterDefault("default for 'n' expects i32/T, got bool/T"),
      ),
      (
        "(fn unused [(n i32/T :default 1.5)] i32/T n)",
        @dx.InvalidParameterDefault("invalid literal default for 'n'"),
      ),
      (
        "(fn (unused A) [(x A :default 1)] A x)",
        @dx.InvalidParameterDefault("default for 'x' needs a concrete type"),
      ),
      (
        "(fn unused [(n i32/T :default (+ 1 2))] i32/T n)",
        @dx.InvalidParameterDefault("default for 'n' must be a literal"),
      ),
      (
        "(fn unused [(n i32/T :default 1) (x i32/T)] i32/T n)",
        @dx.InvalidParameterDefault("required parameter follows a default"),
      ),
      (
        "(fn f [(a i32/T :default 1)] i32/T a) (fn bad [] i32/T (let g f (g)))",
        @dx.WrongArity("g", 1),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "parameter defaults locate the declaration and values after skipped slots" {
  let library = "(fn sample [(a i32/T) (b bool/T :default true) (c i32/T :default 3) (d text/T :default \"\")] i32/T a)"
  for
    (call, expected) in [
      ("(l/sample)", @dx.CallArityRangeAt("", 3, 4, "l/sample", 1, 4, 0)),
      (
        "(l/sample 1 true 2 \"\" 3)",
        @dx.CallArityRangeAt("", 3, 4, "l/sample", 1, 4, 5),
      ),
      (
        "(l/sample 1 :d\n    false)",
        @dx.LabeledArgumentTypeAt("", 4, 5, "l/sample", "d", "text/T", "bool/T"),
      ),
      (
        "(l/sample :c 3)",
        @dx.ArgumentLabelAt(
          "", 3, 13, "l/sample", "missing required argument :a",
        ),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn main [] i32/T\n  " + call + ")",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=call)
  }
}

///|
test "named tests retain original ranges and stay out of ordinary Wasm" {
  let source = "(import dep)\r\n(fn/private next [(x i32/T)] i32/T (+ x 1))\r\n(test \"🙂\" (= (next 1) 2) ; comment\r\n)\r\n(test \"other\"\n  true)"
  let dep = "(test \"ignored\" false) (fn id [(x bool/T)] bool/T x)"
  let cases = []
  let wat = @dx.compile_source_with_loader(source, _ => dep, test_case=fn(
    name,
    _,
    line,
    column,
    expr,
  ) {
    cases.push((name, line, column, expr))
  })
  assert_eq(cases, [("🙂", 3, 11, "(= (next 1) 2)"), ("other", 6, 3, "true")])
  assert_true(wat.contains("dx.test:other"))
  assert_false(wat.contains("ignored"))
  let normal = @dx.compile_source_with_loader(source, _ => dep)
  assert_false(normal.contains("dx.test:"))
  assert_eq(
    normal,
    @dx.compile_source_with_loader(
      "(import dep)\n(fn/private next [(x i32/T)] i32/T (+ x 1))",
      _ => dep,
    ),
  )
}

///|
test "named tests reject duplicates empty names and wrong result types" {
  for
    (source, expected) in [
      (
        "(test \"one\" true)\n(test \"one\" false)",
        @dx.InvalidTestAt("", 2, 2, "duplicate test 'one'"),
      ),
      (
        "(test \" \" true)",
        @dx.InvalidTestAt(
          "", 1, 2, "expected (test \"name\" boolean-expression)",
        ),
      ),
      (
        "(test \"bad\"\n  3)",
        @dx.InvalidTestAt("", 2, 3, "test expects bool/T, got i32/T"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "named tests capture only direct primitive comparisons" {
  let source =
    #|(test "first" (= 1 2))
    #|(test "second" (i32/= 3 4))
    #|(test "text" (text/= "🙂" ""))
    #|(test "nested" (! (i64/= (i64/literal "5") (i64/literal "6"))))
  let wat = @dx.compile_source_with_loader(source, _ => "", test_case=fn(
    _,
    _,
    _,
    _,
    _,
  ) {
    ()
  })
  assert_true(wat.contains("call $testEqual_i32"))
  assert_true(wat.contains("dx.failure:text"))
  assert_false(wat.contains("dx.failure:i64"))
  assert_false(
    @dx.compile_source_with_loader(source, _ => "").contains("dx.failure:"),
  )
}

///|
test "named tests dispatch generic equality by resolved module and optional display" {
  let source =
    #|(import std/equal :as e)
    #|(import std/text :as t)
    #|(struct Key [(id i32/T)] :derive [e/Eq])
    #|(test "keys" (e/same (new Key 1) (new Key 2)))
  let compile = fn(program) raise {
    @dx.compile_source_with_loader(program, _ => "", test_case=fn(
      _,
      _,
      _,
      _,
      _,
    ) {
      ()
    })
  }
  assert_false(compile(source).contains("$testEqual_same_"))
  let display =
    #|(fn show [(key Key)] text/T (t/of (get key id)))
    #|(impl t/Display Key (display show))
  let wat = compile(source + "\n" + display)
  assert_true(wat.contains("$testEqual_same_"))
  assert_true(wat.contains("dx.failure:text"))
  assert_false(
    compile(
      "(fn same [(a i32/T) (b i32/T)] bool/T false) (test \"local\" (same 1 2))",
    ).contains("dx.failure:"),
  )
}

///|
test "array literals infer the first item and propagate it to later items" {
  let source =
    #|(fn (size A) [(x A)] i32/T
    #|  (let rows (array/literal _ (array/literal _ x) (array/literal _))
    #|    (array/length rows)))
    #|(fn main [] i32/T (size "ok"))
  let explicit = source.replace(
    old="literal _ (array/literal _ x) (array/literal _)",
    new="literal (array/T A) (array/literal A x) (array/literal A)",
  )
  assert_eq(
    @dx.compile_wat(@dx.read(source)),
    @dx.compile_wat(@dx.read(explicit)),
  )
}

///|
test "optional parameters wrap direct calls across module aliases and generics" {
  let library =
    #|(import std/option :as o)
    #|(fn (pick A) [(x A) (y (o/T A) :optional) (active bool/T :default true)] A
    #|  (if active (o/value-or y x) x))
  let calls =
    #|(import lib :as l)
    #|(fn main [] i32/T (+ (l/pick 1 :active false) ((l/pick i32/T) 2 :y 3)))
  let explicit =
    #|(import lib :as l)
    #|(import std/option :as o)
    #|(fn main [] i32/T (+ (l/pick 1 (variant o/T None) false) ((l/pick i32/T) 2 (variant o/T Some 3) true)))
  assert_eq(
    @dx.compile_source_with_loader(calls, _ => library),
    @dx.compile_source_with_loader(explicit, _ => {
      library.replace(old=" :optional", new="")
    }),
  )
}

///|
test "source map segments are embedded and usable without host imports" {
  let source =
    #|(import std/source-map :as sm)
    #|(fn location [(offset i32/T)] text/T
    #|  (let m (sm/create)
    #|    (match (sm/try-map m offset 0 0 0)
    #|      ((Ok _) (sm/mappings m))
    #|      ((Err _) (trap)))))
    #|(fn lookup [(data text/T) (offset i32/T)] i32/T
    #|  (match (sm/try-decode data)
    #|    ((Ok index)
    #|      (match (sm/maybe-lookup index offset)
    #|        ((Some {:line}) line)
    #|        ((None) -1)))
    #|    ((Err _) -2)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"location\")"))
  assert_true(wat.contains("(export \"lookup\")"))
  assert_false(wat.contains("(import "))
}

///|
test "unsigned LEB128 is embedded and usable without host imports" {
  let source =
    #|(import std/leb128 :as leb)
    #|(fn next [(v i32/T)] i32/T
    #|  (match (leb/read-u32 (leb/encode-u32 v) 0 (leb/size-u32 v))
    #|    ((Ok n) (get n end))
    #|    ((Err _) (trap))))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"next\")"))
  assert_false(wat.contains("(import "))
}

///|
test "LEB128 wide fields keep the full i64 payload" {
  let source =
    #|(import std/leb128)
    #|(fn roundtrip [(value i64/T)] i64/T
    #|  (let buf (leb128/encode-u64 value)
    #|    (match (leb128/read-u64 buf 0 (byte-array/length buf))
    #|      ((Ok n) (get n value))
    #|      (_ (trap)))))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"roundtrip\") (param i64) (result i64)"))
}

///|
test "optional parameter aliases from imports lower to explicit options" {
  let library =
    #|(import std/option :as o)
    #|(type/alias (Maybe A) (o/T A))
    #|(type/alias Count (Maybe i32/T))
  let decl =
    #|(import lib :as l)
    #|(import std/option)
    #|(fn (pick A) [(x A) (y (l/Maybe A) :optional)] A (option/value-or y x))
    #|(fn count [(n l/Count :optional)] i32/T (option/value-or n 0))
  let calls =
    #|(fn main [] i32/T (+ (count) (pick 1 :y 41)))
  let explicit =
    #|(fn main [] i32/T (+ (count (variant option/T None)) (pick 1 (variant option/T Some 41))))
  assert_eq(
    @dx.compile_source_with_loader(decl + calls, _ => library),
    @dx.compile_source_with_loader(
      decl.replace_all(old=" :optional", new="") + explicit,
      _ => library,
    ),
  )
}

///|
test "optional parameter aliases reject invalid arity and shadowed names" {
  let decl =
    #|(import std/option)
    #|(type/alias (Maybe A) (option/T A))
    #|(type/alias Count (Maybe i32/T))
    #|(type/alias (Identity A) A)
  let invalid = @dx.InvalidParameterDefault(
    "optional parameter 'n' expects (option/T Item)",
  )
  for
    (param, expected) in [
      ("(Maybe i32/T bool/T)", @dx.WrongArity("Maybe", 1)),
      ("(Maybe)", @dx.WrongArity("Maybe", 1)),
      ("(Identity (Maybe A A))", @dx.WrongArity("Maybe", 1)),
      ("Count", invalid),
      ("(Identity Count)", invalid),
    ] {
    let forms = @dx.read(
      decl + "(fn (unused Count A) [(n " + param + " :optional)] i32/T 0)",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=param)
  }
}

///|
test "partial type arguments share specializations across imported calls" {
  let library =
    #|(import std/option :as o)
    #|(fn (pick A B) [(x A) (tag B) (y (o/T A) :optional)] A (o/value-or y x))
    #|(fn (forward T) [(v T)] T ((pick _ bool/T) v true))
  let source =
    #|(import lib :as l)
    #|(fn run [] i32/T
    #|  (+ ((l/pick _ bool/T) :tag true :x 1)
    #|    ((l/pick i32/T _) 2 :y 41 :tag false)))
  let full = source
    .replace(old=" _ bool/T", new=" i32/T bool/T")
    .replace(old="i32/T _", new="i32/T bool/T")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(full, _ => {
      library.replace(old="pick _", new="pick T")
    }),
  )
}

///|
test "partial type arguments preserve bounds consistency and growth checks" {
  for
    (source, expected) in [
      (
        "(trait Eq (eq [Self Self] bool/T)) (fn (f (A Eq) B) [(x A) (y B)] B y) (fn bad [] i32/T ((f _ i32/T) true 0))",
        @dx.MissingImpl("Eq", "bool/T"),
      ),
      (
        "(fn (f A B) [(x A) (y A) (z B)] B z) (fn bad [] i32/T ((f _ i32/T) true 1 0))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn (f A B) [(x A)] B (trap)) (fn bad [] bool/T ((f _ i32/T) 1))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(fn (f A B) [(x A)] A x) (fn bad [] i32/T ((f _) 0))",
        @dx.WrongArity("f", 2),
      ),
      (
        "(fn (f A) [(x A)] A x) (fn bad [] i32/T ((f (array/T _)) 0))",
        @dx.ExpectedArray("i32/T"),
      ),
      (
        "(enum (Box A) (Wrap A)) (fn (grow A) [(x A)] unit/T ((grow _) (variant Box Wrap x)))",
        @dx.ExpandingType("grow"),
      ),
    ] {
    let forms = @dx.read(source)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "partial type arguments locate holes and reordered values" {
  let library = "(fn (f A B) [(x A)] A x) (fn (g A B) [(x A) (y B)] A x)"
  for
    (expr, expected) in [
      (
        "((l/f i32/T\n    _) 42)",
        @dx.CannotInferTypeArgumentAt("", 4, 5, "l/f", "B"),
      ),
      (
        "((l/g _ bool/T) :y\n    0 :x 42)",
        @dx.LabeledArgumentTypeAt("", 4, 5, "l/g", "y", "bool/T", "i32/T"),
      ),
      (
        "((l/g _) 42 true)",
        @dx.CallArityAt("", 3, 5, "l/g", 2, 1, type_arguments=true),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn run [] i32/T\n  " + expr + ")",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "partial constructors lower like fully specified imported records and enums" {
  let library =
    #|(import std/option :as o)
    #|(struct (Entry A B) [(first A) (second (o/T B) :optional)])
    #|(enum (Choice A B) (Left A) (Right B))
    #|(fn (wrap A) [(v A)] (Choice A bool/T) (variant (Choice _ bool/T) Left v))
  let source =
    #|(import lib :as l)
    #|(fn record [] (l/Entry bool/T i32/T) (new (l/Entry bool/T _) {second 42 first true}))
    #|(fn choice [] (l/Choice i32/T bool/T) (variant (l/Choice _ bool/T) Left 42))
  let full = source
    .replace(old="bool/T _", new="bool/T i32/T")
    .replace(old="_ bool/T", new="i32/T bool/T")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(full, _ => {
      library.replace(old="Choice _", new="Choice A")
    }),
  )
}

///|
test "partial constructors reject invalid slots and conflicting branch evidence" {
  let prefix =
    #|(import std/result :as r)
    #|(struct (Tag A B) [(item A)])
  for
    (expr, expected) in [
      ("(new (Tag _) 1)", @dx.WrongArity("Tag", 2)),
      ("(variant (r/T _ _ _) Ok 1)", @dx.WrongArity("result/T", 2)),
      ("(new (Tag _ _) 1)", @dx.CannotInfer("B")),
      ("(variant (r/T _ _) Ok 1)", @dx.CannotInfer("E")),
      ("(new (Tag bool/T _) 1)", @dx.TypeMismatch("bool/T", "i32/T")),
      (
        "(if true (new (Tag _ bool/T) 1) (new (Tag _ i32/T) 2))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(if true (variant (r/T _ bool/T) Ok 1) (variant (r/T _ i32/T) Ok 2))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(try/result (if true (variant (r/T bool/T _) Err \"bad\") (variant (r/T _ _) Ok 42)))",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read(
      prefix +
      "(fn f [] (r/T i32/T text/T) (let x " +
      expr +
      " (variant r/T Ok 0)))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=expr)
  }
}

///|
test "partial constructors check opacity and locate unresolved slots" {
  let library =
    #|(struct/opaque (Box A) [(value A)])
    #|(enum/opaque (Secret B) (Hide B))
    #|(struct (Tag A B) [(item A)])
    #|(enum (Choice A B) (Left A) (Right B))
  for
    (expr, expected) in [
      ("(new (l/Box _) 1)", @dx.OpaqueRecord("lib/Box")),
      ("(variant (l/Secret _) Hide 1)", @dx.OpaqueEnum("lib/Secret")),
      (
        "(new (l/Tag i32/T\n    _) 1)",
        @dx.CannotInferTypeArgumentAt("", 3, 5, "l/Tag", "B"),
      ),
      (
        "(variant (l/Choice i32/T\n    _) Left 1)",
        @dx.CannotInferTypeArgumentAt("", 3, 5, "l/Choice", "B"),
      ),
    ] {
    let err = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn f [] i32/T (let x " + expr + " 0))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(expected), msg=expr)
  }
}

///|
test "partial alias constructors lower to the declared nominal application" {
  let library =
    #|(import std/result :as r)
    #|(import std/pair :as p)
    #|(type/alias (Swapped A B) (p/T B A))
    #|(type/alias (Reply A) (r/T A text/T))
    #|(fn (make A) [(x A)] (Reply A) (variant (Reply _) Ok x))
  let calls =
    #|(import lib :as l)
    #|(fn record [] (l/Swapped i32/T bool/T) (new (l/Swapped _ bool/T) true 42))
    #|(fn reply [] (l/Reply i32/T) (variant (l/Reply _) Ok 42))
  assert_eq(
    @dx.compile_source_with_loader(calls, _ => library),
    @dx.compile_source_with_loader(calls.replace_all(old=" _", new=" i32/T"), _ => {
      library.replace(old="Reply _", new="Reply A")
    }),
  )
}

///|
test "partial alias constructors reject inconsistent and inaccessible types" {
  let modules = {
    "lib": (
      #|(struct/opaque (Secret A) [(item A)])
      #|(enum/opaque (Hidden A) (Hide A))
      #|(type/alias (Box A) (Secret A))
      #|(type/alias (Token A) (Hidden A))
    ),
  }
  let prefix =
    #|(import lib :as l)
    #|(import std/pair :as p)
    #|(type/alias (Both A) (p/T A A))
    #|(type/alias (Entry A) (p/T text/T A))
    #|(type/alias (Nested A) (p/T (array/T A) A))
  for
    (expr, expected) in [
      ("(new (Both _) 1 true)", @dx.TypeMismatch("i32/T", "bool/T")),
      ("(new (Entry _) 42 true)", @dx.TypeMismatch("text/T", "i32/T")),
      (
        "(new (Nested _) (array/literal i32/T 42) false)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(new (Both _ _) 1 2)", @dx.WrongArity("Both", 1)),
      ("(new (l/Box _) 1)", @dx.OpaqueRecord("lib/Secret")),
      ("(new l/Box 1)", @dx.OpaqueRecord("lib/Secret")),
      ("(variant l/Token Hide 1)", @dx.OpaqueEnum("lib/Hidden")),
      ("(variant (l/Token _) Hide 1)", @dx.OpaqueEnum("lib/Hidden")),
    ] {
    let forms = @dx.read(prefix + "(fn f [] i32/T (let x " + expr + " 0))")
    let error = try {
      ignore(@dx.compile_wat_with_modules(forms, modules))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "partial alias constructors locate the caller slot after permutation" {
  let library =
    #|(enum (Either A B) (Left A) (Right B))
    #|(type/alias (Reverse R L) (Either L R))
  let source =
    #|(import lib :as l)
    #|(fn f [] i32/T
    #|  (let x (variant (l/Reverse
    #|    _ i32/T) Left 42) 0))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => library))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.CannotInferTypeArgumentAt("", 4, 5, "l/Reverse", "R")),
  )
}

///|
test "bare alias constructors infer imported and module-local arguments" {
  let library =
    #|(import std/pair :as p)
    #|(import std/result :as r)
    #|(type/alias (Entry A) (p/T text/T A))
    #|(type/alias (Reply A) (r/T A text/T))
    #|(fn (wrap A) [(x A)] (Reply A) (variant Reply Ok x))
  let calls =
    #|(import lib :as l)
    #|(fn run [] (l/Reply i32/T)
    #|  (let x (new l/Entry "count" 42) (variant l/Reply Ok (get x second))))
  let explicit = calls
    .replace(old="new l/Entry", new="new (l/Entry i32/T)")
    .replace(old="variant l/Reply", new="variant (l/Reply i32/T)")
  assert_eq(
    @dx.compile_source_with_loader(calls, _ => library),
    @dx.compile_source_with_loader(explicit, _ => {
      library.replace(old="variant Reply", new="variant (Reply A)")
    }),
  )
}

///|
test "bare alias constructors retain explicit arity and annotation checks" {
  let prefix =
    #|(struct (Box A) [(item A)])
    #|(type/alias (Entry Item) (Box Item))
    #|(type/alias (Unused Item Tag) (Box Item))
  for
    (expr, expected) in [
      ("(fn f [(x Entry)] i32/T 1)", @dx.WrongArity("Entry", 1)),
      ("(fn f [] Entry (new Entry 1))", @dx.WrongArity("Entry", 1)),
      ("(fn f [] (Box i32/T) (new (Entry) 1))", @dx.WrongArity("Entry", 1)),
      ("(fn f [] (Box i32/T) (new (Entry _ _) 1))", @dx.WrongArity("Entry", 1)),
      ("(fn f [] (Box i32/T) (new Unused 1))", @dx.CannotInfer("Tag")),
    ] {
    let forms = @dx.read(prefix + expr)
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "bare alias constructors locate a missing record parameter at the owner" {
  let library =
    #|(struct (Tagged A Tag) [(item A)])
    #|(type/alias (Entry Kind) (Tagged i32/T Kind))
  let source =
    #|(import lib :as model)
    #|(fn main [] i32/T
    #|  (let row (new
    #|    model/Entry 42) 0))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => library))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.CannotInferTypeArgumentAt("", 4, 5, "model/Entry", "Kind")),
  )
}

///|
test "directory decoding is independent of the WASI directory reader" {
  let decoder =
    #|(import std/directory)
    #|(fn count [(data byte-array/T)] i32/T
    #|  (match (directory/decode-page data 4096 (i64/from-i32 0))
    #|    ((Ok page) (array/length (get page entries)))
    #|    ((Err _) -1)))
  assert_false(@dx.compile_wat(@dx.read(decoder)).contains("(import "))
  let host =
    #|(import std/cli)
    #|(fn count [] i32/T
    #|  (match (cli/read-directory ".")
    #|    ((Ok entries) (array/length entries))
    #|    ((Err (Io code)) (- 0 code))
    #|    (_ -1)))
  assert_true(
    @dx.compile_wat(@dx.read(host)).contains(
      "(import \"wasi_snapshot_preview1\" \"fd_readdir\"",
    ),
  )
}

///|
test "semantic versions compare without host imports" {
  let source =
    #|(import std/semver :as v)
    #|(fn newer [(a text/T) (b text/T)] bool/T
    #|  (match (v/try-parse a)
    #|    ((Ok x)
    #|      (match (v/try-parse b)
    #|        ((Ok y) (match (v/compare x y) ((Greater) true) (_ false)))
    #|        (_ false)))
    #|    (_ false)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"newer\")"))
  assert_false(wat.contains("(import "))
}

///|
test "glob patterns compile without filesystem imports" {
  let source =
    #|(import std/glob :as g)
    #|(fn accepts [(path text/T)] bool/T
    #|  (match (g/try-compile "**/*.dx")
    #|    ((Ok pattern) (g/matches pattern path))
    #|    (_ false)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"accepts\")"))
  assert_false(wat.contains("(import "))
}

///|
test "directory traversal takes an injected reader without host imports" {
  let source =
    #|(import std/directory :as dir)
    #|(import std/iter)
    #|(fn nodes [(read dir/Reader) (descend dir/Descend)] (iter/T dir/Step)
    #|  (dir/walk "." read :descend descend))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("(export \"nodes\")"))
  assert_false(wat.contains("(import "))
}

///|
test "typed CLI parsers check the handler against the declared arguments" {
  let source =
    #|(import std/cli)
    #|(fn run [(verbose bool/T) (path text/T)] i32/T
    #|  (if verbose (text/code-unit-length path) 0))
    #|(fn count [] i32/T
    #|  (cli/parse-as "demo" "Read a path."
    #|    (cli/combine (cli/flag "verbose") (cli/required "path") run)))
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("args_get"))
  let error = try {
    ignore(
      @dx.compile_wat(
        @dx.read(
          source.replace(old="cli/required ", new="cli/required-integer "),
        ),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "typed CLI text options distinguish optional and guaranteed values" {
  let source =
    #|(import std/cli)
    #|(fn size [(path text/T) (format text/T)] i32/T
    #|  (+ (text/code-unit-length path) (text/code-unit-length format)))
    #|(fn count [] i32/T
    #|  (cli/parse-as "render" "Render a file."
    #|    (cli/combine (cli/required-option "input") (cli/option-or "format" "csv") size) :version "1.0"))
  ignore(@dx.compile_wat(@dx.read(source)))
  for
    invalid in [
      source.replace(old="cli/required-option", new="cli/option"),
      source.replace(
        old="cli/option-or \"format\" \"csv\"",
        new="cli/option \"format\"",
      ),
    ] {
    let error = try {
      ignore(@dx.compile_wat(@dx.read(invalid)))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.TypeMismatch(_, _)))
  }
}

///|
test "two-result array calls share the concrete reference ABI" {
  let source =
    #|(import std/pair)
    #|(struct Local [(x i32/T)])
    #|(type/alias Slots (array/T (Nullable (FnRef i32/T i32/T))))
    #|(type/alias Reply (pair/T Slots (Nullable (array/T bool/T))))
    #|(import/values fetch "p" "fetch" [Slots] Reply)
    #|(table calls funcref 1)
    #|(elements calls 0 [fetch])
    #|(fn/private relay [(xs Slots)] Reply (table/call-values calls 0 [Slots] Reply xs))
    #|(export/values "relay" relay)
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("call_indirect"))
  let closures = source.replace(
    old="(Nullable (FnRef i32/T i32/T))",
    new="(-> i32/T i32/T)",
  )
  assert_true(@dx.compile_wat(@dx.read(closures)).contains("call_indirect"))
  for invalid in ["Local", "(-> i32/T Local)", "(array/T Local)"] {
    let error = try {
      ignore(
        @dx.compile_wat(
          @dx.read(
            source.replace(old="(Nullable (FnRef i32/T i32/T))", new=invalid),
          ),
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.InvalidImport))
  }
}

///|
test "exception references in module signatures retain nullability" {
  let source =
    #|(import std/pair)
    #|(type/alias Reply (pair/T exception (Nullable exception)))
    #|(global (mut last) (Nullable exception) (ref/null exception))
    #|(tag saved [exception])
    #|(import/fn echo "p" "echo" [exception] exception)
    #|(import/values fetch "p" "fetch" [exception] Reply)
    #|(fn/private relay [(e exception)] Reply (fetch (echo e)))
    #|(export/values "relay" relay)
  let wat = @dx.compile_wat(@dx.read(source))
  assert_true(wat.contains("ref.null exn"))
  let error = try {
    ignore(
      @dx.compile_wat(
        @dx.read(source.replace(old="(echo e)", new="(echo (global/get last))")),
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_true(error is Some(@dx.TypeMismatch(_, _)))
}

///|
test "typed CLI routes share options and select distinct local values" {
  let source =
    #|(import std/cli)
    #|(fn show [(verbose bool/T) (name text/T)] unit/T ())
    #|(fn count [(verbose bool/T) (n i32/T)] unit/T ())
    #|(fn main [] unit/T
    #|  (cli/run-with "demo" "Demo." (cli/flag "verbose")
    #|    (array/literal _
    #|      (cli/command "show" "Show." (cli/required "name") show)
    #|      (cli/command "count" "Count." (cli/required-integer "n") count))))
  ignore(@dx.compile_wat(@dx.read(source)))
  for
    invalid in [
      source.replace(old="(n i32/T)", new="(n text/T)"),
      source.replace(old="(verbose bool/T)", new="(verbose i32/T)"),
    ] {
    let error = try {
      ignore(@dx.compile_wat(@dx.read(invalid)))
      None
    } catch {
      e => Some(e)
    }
    assert_true(error is Some(@dx.TypeMismatch(_, _)))
  }
}

///|
test "nested call and constructor holes preserve specializations across packages" {
  let library =
    #|(struct (Box T) [(item T)])
    #|(fn (keep A) [(x A)] A x)
    #|(type/alias (Items A) (array/T A))
  let source =
    #|(import lib :as l)
    #|(fn run [] (l/Box (array/T i32/T))
    #|  ((l/keep (l/Box (l/Items _)))
    #|    (new (l/Box (array/T _)) (array/literal i32/T 42))))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(source.replace_all(old="_", new="i32/T"), _ =>
      library),
  )
}

///|
test "nested type holes check fixed components in calls and constructors" {
  let prefix =
    #|(struct (Entry A B) [(left A) (right B)])
    #|(enum (Maybe A) (Yes A) (No))
    #|(fn (keep T) [(x T)] T x)
  for
    expr in [
      "((keep (Entry _ bool/T)) (new Entry 1 2))", "(variant (Maybe (Entry _ bool/T)) Yes (new Entry 1 2))",
      "(new (Entry (Entry _ bool/T) _) (new Entry 1 2) true)",
    ] {
    let forms = @dx.read(prefix + "(fn bad [] i32/T (let item " + expr + " 0))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.TypeMismatch("bool/T", "i32/T")), msg=expr)
  }
}

///|
test "nested holes report the original unresolved token inside imported type slots" {
  let library =
    #|(enum (Maybe T) (Yes T) (No))
    #|(fn (empty A) [] i32/T 0)
    #|(type/alias (First X Y) X)
    #|(fn (keep A) [(x A)] A x)
  for
    (expr, name, param) in [
      ("((l/empty (array/T\n    _)))", "l/empty", "A"),
      ("(variant (l/Maybe (array/T\n    _)) No)", "l/Maybe", "T"),
      ("((l/keep (l/First _\n    _)) 42)", "l/keep", "A"),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn run [] i32/T\n  (let value " + expr + " 0))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.CannotInferTypeArgumentAt("", 4, 5, name, param)),
      msg=expr,
    )
  }
}

///|
test "nested aliases constrain either branch before a generic call is specialized" {
  let library =
    #|(enum (Outcome A E) (Ok A) (Err E))
    #|(type/alias (Reversed E A) (Outcome A E))
    #|(fn (keep T) [(value T)] T value)
  let prefix =
    #|(import lib :as l)
    #|(fn run [(b bool/T)] i32/T
    #|  (let x ((l/keep (l/Reversed text/T _))
  let good = "(variant l/Outcome Ok 1)"
  let bad = "(variant l/Outcome Err 2)"
  for (left, right) in [(good, good), (good, bad), (bad, good)] {
    let source = prefix + "(if b " + left + " " + right + ")) 0))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => library))
      None
    } catch {
      e => Some(e)
    }
    if left == good && right == good {
      assert_true(error is None)
    } else {
      assert_eq(
        error,
        Some(@dx.TypeArgumentMismatchAt("", 3, 31, "text/T", "text/T", "i32/T")),
      )
    }
  }
}

///|
test "nested hole inside a dependency points into the declaring file" {
  let library =
    #|(fn (empty T) [] i32/T 0)
    #|(fn run [] i32/T
    #|  ((empty (array/T
    #|    _))))
  let error = try {
    ignore(
      @dx.compile_source_with_loader(
        "(import lib) (fn main [] i32/T (lib/run))",
        _ => library,
      ),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.CannotInferTypeArgumentAt("lib", 4, 5, "empty", "T")),
  )
}

///|
test "nested holes do not let a contextual return type overwrite a fixed argument" {
  let source =
    #|(enum (Outcome A E) (Ok A) (Err E))
    #|(fn (keep T) [(x T)] T x)
    #|(fn bad [(b bool/T)] (Outcome i32/T bool/T)
    #|  ((keep (Outcome _ text/T)) (if b (variant Outcome Ok 1) (variant Outcome Ok 2))))
  let forms = @dx.read(source)
  let error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.TypeMismatch("text/T", "bool/T")))
}

///|
test "partial type conflicts locate nested components in calls and constructors" {
  let library =
    #|(struct (Entry A B) [(a A) (b B)])
    #|(enum (Choice A B) (Left A) (Right B))
    #|(type/alias Flag bool/T)
    #|(type/alias (Reverse A B) (Entry B A))
    #|(fn (keep T) [(x T)] T x)
    #|(fn (make A B) [(x A) (y B)] (Entry A B) (new Entry x y))
  for
    expr in [
      "((d/keep (d/Reverse\n    d/Flag _)) (d/make 1 2))", "((d/keep (d/Reverse\n    d/Flag _)) (new d/Entry 1 2))",
      "(new (d/Entry (d/Entry _\n    d/Flag) _) (d/make 1 2) 3)", "(variant (d/Choice (d/Entry _\n    d/Flag) _) Left (d/make 1 2))",
      "((d/keep (d/Choice _\n    d/Flag)) (if true (variant d/Choice Left 1) (variant d/Choice Right 2)))",
      "((d/keep (d/Entry _\n    d/Flag)) (if true (d/make 1 2) (d/make 3 4)))", "((d/keep (d/Entry _ (array/T\n    d/Flag))) (new d/Entry 1 (array/literal i32/T 2)))",
      "((d/keep (d/Entry _ (array/T\n    d/Flag))) (d/make 1 (array/literal i32/T 2)))",
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import dep :as d)\n(fn run [] i32/T\n  (let item " + expr + " 0))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(@dx.TypeArgumentMismatchAt("", 4, 5, "d/Flag", "bool/T", "i32/T")),
      msg=expr,
    )
  }
}

///|
test "partial type conflicts use the written slot despite a result hint" {
  let library =
    #|(enum (Choice A B) (Left A) (Right B))
    #|(fn (keep T) [(x T)] T x)
    #|(fn bad [] (Choice i32/T bool/T)
    #|  ((keep (Choice _
    #|    text/T)) (variant Choice Left 42)))
  let error = try {
    ignore(@dx.compile_source_with_loader("(import dep)", _ => library))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(
    error,
    Some(@dx.TypeArgumentMismatchAt("dep", 5, 5, "text/T", "text/T", "bool/T")),
  )
}

///|
test "array literals infer complementary enum fields across imported items" {
  let library =
    #|(enum (Choice A B) (Left A) (Right B))
    #|(fn (left A B) [(x A)] (Choice A B) (variant Choice Left x))
  let source =
    #|(import lib :as l)
    #|(fn run [] i32/T
    #|  (let items (array/literal _ (l/left 42) (variant l/Choice Right true))
    #|    (array/length items)))
  let explicit = source.replace(
    old="literal _",
    new="literal (l/Choice i32/T bool/T)",
  )
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "array literals reject conflicting later evidence and check past exits" {
  for
    (items, expected) in [
      ("(array/literal _ (array/literal _) 42)", @dx.ExpectedArray("i32/T")),
      (
        "(array/literal _ (return 1) 2 true)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(array/literal bool/T (return 1) 2)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
      (
        "(array/literal _ (variant Choice Left 42) (variant Choice Left true) (variant Choice Right 2))",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(array/literal _ (variant Choice Left 42) (variant Choice Left 0))",
        @dx.CannotInfer("B"),
      ),
    ] {
    let forms = @dx.read(
      "(enum (Choice A B) (Left A) (Right B)) (fn main [] i32/T (let items " +
      items +
      " 0))",
    )
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=items)
  }
}

///|
test "an empty array literal can wait for a later type argument in a dependency" {
  let source =
    #|(import lib)
    #|(fn main [] i32/T (lib/run))
  let library =
    #|(fn (measure A) [(items (array/T A)) (seed A)] i32/T (array/length items))
    #|(fn run [] i32/T
    #|  (measure (array/literal
    #|    _) 42))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(source, _ => {
      library.replace(old="_", new="i32/T")
    }),
  )
  let error = try {
    ignore(
      @dx.compile_source_with_loader(source, _ => {
        library.replace(old="seed A", new="seed i32/T")
      }),
    )
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.CannotInferArrayAt("lib", 4, 5)))
}

///|
test "empty array defaults lower like explicit arguments through imported aliases" {
  let library =
    #|(type/alias (Items T) (array/T T))
    #|(type/alias (Alias A) (Items A))
    #|(struct (Batch A) [(mut items (Alias A) :default (array/literal _)) (seed A)])
    #|(fn (fresh A) [(items (Alias A) :default (array/literal _))] (Alias A) items)
  let source =
    #|(import lib :as l)
    #|(fn fresh [] (array/T bool/T) (l/fresh))
    #|(fn size [] i32/T (array/length (get (new l/Batch {seed 42}) items)))
  let explicit = source
    .replace(old="(l/fresh)", new="(l/fresh (array/literal bool/T))")
    .replace(old="{seed 42}", new="{items (array/literal i32/T) seed 42}")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "empty array defaults validate unused declarations before specialization" {
  for
    source in [
      "(fn bad [(xs bool/T :default (array/literal _))] unit/T ())", "(fn (bad T) [(xs T :default (array/literal _))] unit/T ())",
      "(struct Bad [(xs i32/T :default (array/literal _))])", "(type/alias (Id A) A) (struct (Bad T) [(mut xs (Id T) :default (array/literal _))])",
      "(type/alias Rows (Nullable (array/T i32/T))) (fn bad [(xs Rows :default (array/literal _))] unit/T ())",
    ] {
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
        @dx.InvalidParameterDefault(
          "empty array default for 'xs' needs an array type",
        ),
      ),
      msg=source,
    )
  }
}

///|
test "empty array defaults report missing element types at the use site" {
  let library =
    #|(struct (Bag A) [(items (array/T A) :default (array/literal _))])
    #|(fn (fresh A) [(items (array/T A) :default (array/literal _))] (array/T A) items)
  for
    (expr, expected) in [
      ("(l/fresh)", @dx.CannotInferTypeArgumentAt("", 3, 5, "l/fresh", "A")),
      ("(new l/Bag {})", @dx.CannotInferTypeArgumentAt("", 3, 9, "l/Bag", "A")),
      (
        "((l/fresh _))",
        @dx.CannotInferTypeArgumentAt("", 3, 14, "l/fresh", "A"),
      ),
      (
        "(new (l/Bag _) {})",
        @dx.CannotInferTypeArgumentAt("", 3, 16, "l/Bag", "A"),
      ),
      ("(l/fresh (array/literal _))", @dx.CannotInferArrayAt("", 3, 28)),
      (
        "(new l/Bag {items (array/literal _)})",
        @dx.CannotInferArrayAt("", 3, 37),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import lib :as l)\n(fn main [] i32/T (let x\n   " + expr + " 42))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "array branch hints preserve hole queries through locals and guarded matches" {
  let source =
    #|(import std/pair :as p)
    #|(fn (choose A B) [(row (p/T A B)) (other A)] A (get row first))
    #|(fn run [(n i32/T)] i32/T
    #|  (let xs (choose
    #|    (p/make (let/* [(n (+ n 1))]
    #|      (match n
    #|        (1 :when true (array/literal
    #|          _))
    #|        (_ (if false (return 1) (array/literal
    #|          _))))) true)
    #|    (array/literal _ false))
    #|    (array/length xs)))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  let answers = []
  for line in [8, 10] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        type_at=(line, 11, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["bool/T", "bool/T"])
}

///|
test "array branch hints stay out of initializers, conditions and guards" {
  let missing = @dx.CannotInferArrayAt("dep", 5, 5)
  let condition = @dx.ArrayLiteralContextAt("dep", 5, 5, "bool/T")
  for
    (before, after, expected) in [
      ("(let x (array/literal ", "_) (array/literal _))", missing),
      ("(let/* [(x (array/literal ", "_))] (array/literal _))", missing),
      (
        "(if (", "array/literal _) (array/literal _) (array/literal _))", condition,
      ),
      (
        "(match true (true :when (", "array/literal _) (array/literal _)) (_ (array/literal _)))",
        condition,
      ),
      (
        "(if true (array/literal _) (array/literal _ 1))",
        "",
        @dx.ArrayElementTypeAt("dep", 5, 29, 1, "i32/T", "bool/T"),
      ),
    ] {
    let dep = "(import std/pair :as p)\n(fn (choose A B) [(row (p/T A B)) (other A)] A (get row first))\n(fn run [] i32/T\n  (let xs (choose (p/make " +
      before +
      "\n    " +
      after +
      " true) (array/literal _ false)) (array/length xs)))"
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=before)
  }
}

///|
test "complementary field hints cross a reversed imported alias and do tails" {
  let dep =
    #|(import std/pair :as p)
    #|(struct (Rows A B) [(left (p/T A B)) (right (p/T A B))])
    #|(type/alias (Reversed B A) (Rows A B))
  let source =
    #|(import std/pair :as p)
    #|(import dep)
    #|(fn run [] i32/T
    #|  (let r (new (dep/Reversed _ _)
    #|    {right (p/make (do () (array/literal
    #|      _)) (array/literal _ true))
    #|      left (p/make (array/literal _ 42) (array/literal
    #|        _))})
    #|    (array/length (get (get r right) first))))
  let wat = @dx.compile_source_with_loader(source, _ => dep)
  let answers = []
  for (line, column) in [(6, 7), (8, 9)] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => dep,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["i32/T", "bool/T"])
}

///|
test "complementary field hints preserve conflicts and missing element locations" {
  let header =
    #|(import std/pair :as p)
    #|(struct (Rows A B) [(left (p/T A B)) (right (p/T A B))])
    #|(fn run [] i32/T
  for
    (before, after, expected) in [
      (
        "(p/make (array/literal _) (array/literal _ true)) (p/make (array/literal _ 42) (array/literal _ ",
        "1))",
        @dx.ArrayElementTypeAt("dep", 5, 5, 1, "bool/T", "i32/T"),
      ),
      (
        "(p/make (do () (array/literal ",
        "_)) (array/literal _ true)) (p/make (array/literal _) (array/literal _))",
        @dx.CannotInferArrayAt("dep", 5, 5),
      ),
      (
        "(p/make (do (array/literal ",
        "_) (array/literal _)) (array/literal _ true)) (p/make (array/literal _ 42) (array/literal _))",
        @dx.CannotInferArrayAt("dep", 5, 5),
      ),
    ] {
    let dep = header +
      "\n  (let r (new Rows " +
      before +
      "\n    " +
      after +
      ") 42))"
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=after)
  }
}

///|
test "deferred calls exchange component types through an imported alias" {
  let dep =
    #|(import std/pair :as p)
    #|(type/alias (Row Y X) (p/T X Y))
    #|(fn (join A B) [(l (Row B A)) (r (Row B A))] A (get l first))
  let source =
    #|(import std/pair :as p)
    #|(import dep)
    #|(fn run [] i32/T
    #|  (let xs (dep/join
    #|    (p/make (array/literal _) (array/literal bool/T true))
    #|    (p/make (array/literal i32/T 42) (array/literal _)))
    #|    (array/length xs)))
  let wat = @dx.compile_source_with_loader(source, _ => dep)
  let answers = []
  for (line, column) in [(5, 28), (6, 53)] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => dep,
        type_at=(line, column, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["i32/T", "bool/T"])
}

///|
test "deferred calls locate missing and conflicting sibling evidence" {
  for
    (before, after, expected) in [
      (
        "(choose (p/make (array/literal ",
        "_) true) (array/literal _))",
        @dx.CannotInferArrayAt("dep", 5, 5),
      ),
      (
        "(choose (p/make (",
        "array/literal _) true) false)",
        @dx.ArrayLiteralContextAt("dep", 5, 5, "bool/T"),
      ),
      (
        "(choose (p/make (array/literal _ 42) true) (array/literal _ ",
        "false))",
        @dx.ArrayElementTypeAt("dep", 5, 5, 1, "i32/T", "bool/T"),
      ),
    ] {
    let dep = "(import std/pair :as p)\n(fn (choose A B) [(row (p/T A B)) (fallback A)] A (get row first))\n(fn run [] i32/T\n  (let xs " +
      before +
      "\n    " +
      after +
      " (array/length xs)))"
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=after)
  }
}

///|
test "compound argument hints preserve imported aliases and shadowed types" {
  let dep =
    #|(import std/pair :as p)
    #|(type/alias (Flip B A) (p/T A B))
    #|(fn (first A B) [(row (Flip B A))] A (get row first))
  let source =
    #|(import std/pair :as p)
    #|(import dep :as d)
    #|(struct Item [(n i32/T)])
    #|(type/alias Items (array/T Item))
    #|(fn (closed Item) [(x Item)] Items
    #|  (d/first (p/make (array/literal _) x)))
    #|(fn (open B) [(x B)] (array/T B)
    #|  (d/first (p/make (array/literal _) x)))
    #|(fn run [] i32/T
    #|  (+ (array/length (open true)) (array/length (closed 42))))
  let answers = []
  let wat = @dx.compile_source_with_loader(source, _ => dep)
  for line in [6, 8] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => dep,
        type_at=(line, 35, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["Item", "B"])
}

///|
test "compound argument hints locate incomplete and conflicting inputs" {
  for
    (before, after, expected) in [
      (
        "(fn run [] (array/T i32/T) (first (p/make (array/literal _ ",
        "true) true)))",
        @dx.ArrayElementTypeAt("dep", 4, 5, 1, "i32/T", "bool/T"),
      ),
      (
        "(fn run [] i32/T (array/length (first (p/make (array/literal ",
        "_) true))))",
        @dx.CannotInferArrayAt("dep", 4, 5),
      ),
      (
        "(fn run [] (array/T i32/T) ((first (array/T ",
        "i32/T) _) ((p/make (array/T bool/T) _) (array/literal _) true)))",
        @dx.TypeArgumentMismatchAt("dep", 4, 5, "i32/T", "i32/T", "bool/T"),
      ),
    ] {
    let dep = "(import std/pair :as p)\n(fn (first A B) [(row (p/T A B))] A (get row first))\n" +
      before +
      "\n    " +
      after
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=after)
  }
}

///|
test "forwarded partial results keep distinct holes across imported aliases" {
  let dep =
    #|(type/alias (Id A) A)
    #|(fn (keep A) [(x A)] (Id A) x)
  let source =
    #|(import std/pair :as p)
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (let ([[xs n] ok] (p/T (p/T (array/T i32/T)
    #|    _)
    #|    _)) (d/keep (p/make (d/keep (p/make (array/literal _) 42)) true))
    #|    (if ok (+ n (array/length xs)) 0)))
  let explicit = source.replace_all(
    old="array/literal _",
    new="array/literal i32/T",
  )
  let wat = @dx.compile_source_with_loader(explicit, _ => dep)
  let answers = []
  for line in [5, 6] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => dep,
        type_at=(line, 5, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["i32/T", "bool/T"])
}

///|
test "forwarded partial results retain written constraints and unresolved holes" {
  let header =
    #|(import std/pair :as p)
    #|(type/alias (Lost A B C) (p/T A B))
    #|(fn (id A) [(x A)] A x)
    #|(fn (dup A) [(x A)] (p/T A A) (p/make x x))
    #|(fn run [] i32/T
  for
    (before, after, expected) in [
      (
        "(let ([xs n] (p/T (array/T bool/T) _)) ((id (Lost _ _ ",
        "_)) (p/make (array/literal _) 42)) n)",
        @dx.CannotInferTypeArgumentAt("dep", 7, 5, "id", "A"),
      ),
      (
        "(let ([xs n] (p/T (array/T ",
        "i32/T) _)) ((id (p/T (array/T bool/T) _)) (p/make (array/literal _) 42)) n)",
        @dx.TypeArgumentMismatchAt("dep", 7, 5, "i32/T", "i32/T", "bool/T"),
      ),
      (
        "(let ([[xs n] _] (p/T (p/T (array/T i32/T) _) (p/T (array/T ",
        "bool/T) _))) (dup (p/make (array/literal _) 42)) n)",
        @dx.TypeArgumentMismatchAt("dep", 7, 5, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(let ([[xs n] _] (p/T (p/T _ _) _)) (p/make (p/make (array/literal ",
        "_) 42) true) n)",
        @dx.CannotInferArrayAt("dep", 7, 5),
      ),
    ] {
    let dep = header + "\n  " + before + "\n    " + after + ")"
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=after)
  }
}

///|
test "annotated patterns use partial call results through imported aliases" {
  let library =
    #|(struct (Row A B) [(x A) (y B)])
    #|(type/alias (Swap B A) (Row A B))
    #|(fn (make X Y) [(xs X) (n Y)] (Swap Y X) (new Row xs n))
  let source =
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (let/* [(({x items :y} (d/Swap _ (array/T bool/T)))
    #|      (d/make (array/literal _) 42))]
    #|    (+ (array/length items) y)))
  let explicit =
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (let {x items :y} (d/make (array/literal bool/T) 42)
    #|    (+ (array/length items) y)))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
  assert_eq(
    @dx.compile_wat_with_modules(@dx.read(source), { "dep": library }),
    @dx.compile_wat_with_modules(@dx.read(explicit), { "dep": library }),
  )
}

///|
test "annotated patterns retain separate hole queries after specialization" {
  let source =
    #|(import std/pair :as p)
    #|(fn (keep A) [(x A)] A
    #|  (let ([value flag] (p/T
    #|    _
    #|    _)) (p/make x true) value))
    #|(fn one [] i32/T (keep 1))
    #|(fn two [] bool/T (keep true))
  let session = @dx.CompileSession::new()
  let wat = @dx.compile_source_with_loader(source, _ => "", session~)
  let answers = []
  for line in [4, 5] {
    assert_eq(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        session~,
        type_at=(line, 5, fn(ty) { answers.push(ty) }),
      ),
      wat,
    )
  }
  assert_eq(answers, ["A", "bool/T"])
}

///|
test "annotated patterns preserve imported error locations and reject conflicts" {
  for
    (before, after, expected) in [
      (
        "(let ([x ",
        "x] (p/T _ _)) (p/make 1 2) 0)",
        @dx.DuplicateBindingAt("dep", 4, 5, "x"),
      ),
      (
        "(let (",
        "[a b] i32/T) 42 a)",
        @dx.PatternShapeAt("dep", 4, 5, "pair/T", "i32/T"),
      ),
      (
        "(let/* [(([a b] (p/T ",
        "bool/T _)) (p/make 1 2))] b)",
        @dx.TypeArgumentMismatchAt("dep", 4, 5, "bool/T", "bool/T", "i32/T"),
      ),
      (
        "(let ([a b] (p/T (array/T ",
        "i32/T) _)) ((p/make (array/T bool/T) _) (array/literal _) 2) b)",
        @dx.TypeArgumentMismatchAt("dep", 4, 5, "i32/T", "i32/T", "bool/T"),
      ),
      (
        "(let ([a b] (p/T _ _)) (p/make (array/literal ",
        "_) 2) b)",
        @dx.CannotInferArrayAt("dep", 4, 5),
      ),
    ] {
    let dep = "(import std/pair :as p)\n(fn run [] i32/T\n  " +
      before +
      "\n    " +
      after +
      ")"
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=after)
  }
}

///|
test "partial locals lower like complete annotations through reordered aliases" {
  let library =
    #|(struct (Entry A B) [(a A) (b B)])
    #|(type/alias (Reverse A B) (Entry B A))
  let source =
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (let/* [((x (d/Reverse bool/T _)) (new {a 41 b true}))
    #|    ((step (-> i32/T _)) (lambda [n] (+ n 1)))]
    #|    (step (get x a))))
  let explicit = source.replace_all(old="_", new="i32/T")
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(explicit, _ => library),
  )
}

///|
test "partial locals locate unresolved holes and written conflicts" {
  let library =
    #|(struct (Entry A B) [(a A) (b B)])
    #|(type/alias (Reverse A B) (Entry B A))
    #|(type/alias (Lost A B) (array/T A))
    #|(type/alias Flag bool/T)
  for
    (expr, expected) in [
      (
        "(let (x (array/T\n    _)) (array/literal _) 0)",
        @dx.CannotInferAnnotationAt("", 4, 5, Some("x")),
      ),
      (
        "(let (x (d/Lost _\n    _)) (array/literal _ 42) 0)",
        @dx.CannotInferAnnotationAt("", 4, 5, Some("x")),
      ),
      (
        "(let/* [((x (d/Reverse\n    d/Flag _)) (new d/Entry 1 2))] 0)",
        @dx.TypeArgumentMismatchAt("", 4, 5, "d/Flag", "bool/T", "i32/T"),
      ),
      (
        "(let (x (array/T _)) (array/literal\n    _) 0)",
        @dx.CannotInferAnnotationAt("", 3, 20, Some("x")),
      ),
      (
        "(let (x (array/T _)) (do (array/literal\n    _) (array/literal _ 42)) 0)",
        @dx.CannotInferArrayAt("", 4, 5),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import dep :as d)\n(fn run [] i32/T\n  " + expr + ")",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "partial locals keep holes out of signatures and reject exiting evidence" {
  for
    (source, expected) in [
      ("(fn f [(xs (array/T _))] i32/T 0)", @dx.UnknownTypeAt("", 1, 21, "_")),
      (
        "(fn f [] (array/T _) (array/literal _ 42))",
        @dx.UnknownTypeAt("", 1, 19, "_"),
      ),
      (
        "(fn f [] i32/T (let (v (array/T _)) (return 42) 0))",
        @dx.CannotInferAnnotationAt("", 1, 33, Some("v")),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "partial ascriptions erase like explicit annotations through imported aliases" {
  let library =
    #|(struct (Pair A B) [(x A) (y B)])
    #|(type/alias (Reverse A B) (Pair B A))
    #|(type/alias (Step A) (-> i32/T A))
    #|(fn answer [] i32/T (apply (as (Step _) (lambda [x] (+ x 1))) 41))
  let source =
    #|(import model :as m)
    #|(fn run [] i32/T
    #|  (get (as (m/Reverse bool/T _) (new {x (m/answer) y true})) x))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(source.replace_all(old="_", new="i32/T"), _ => {
      library.replace_all(old="_", new="i32/T")
    }),
  )
}

///|
test "partial ascriptions locate unresolved and incompatible components" {
  let library =
    #|(struct (Entry A B) [(a A) (b B)])
    #|(type/alias (Lost A B) (array/T A))
    #|(type/alias Flag bool/T)
  for
    (expr, expected) in [
      (
        "(as (array/T\n    _) (array/literal _))",
        @dx.CannotInferAnnotationAt("", 4, 5, None),
      ),
      (
        "(as (d/Lost _\n    _) (array/literal _ 42))",
        @dx.CannotInferAnnotationAt("", 4, 5, None),
      ),
      (
        "(as (array/T\n    _) (return 42))",
        @dx.CannotInferAnnotationAt("", 4, 5, None),
      ),
      (
        "(as (d/Entry _\n    d/Flag) (new d/Entry 1 2))",
        @dx.TypeArgumentMismatchAt("", 4, 5, "d/Flag", "bool/T", "i32/T"),
      ),
      (
        "(as (array/T _) (do (array/literal\n    _) (array/literal _ 42)))",
        @dx.CannotInferArrayAt("", 4, 5),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import dep :as d)\n(fn run [] i32/T\n  (let x " + expr + " 0))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "partial ascriptions stay out of global and data constant expressions" {
  for
    (source, expected) in [
      ("(global n i32/T (as _ 1))", @dx.UnknownTypeAt("", 1, 21, "_")),
      (
        "(memory heap 1) (data heap (as _ 0) [42])",
        @dx.TypeMismatch("i32/T", "_"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "partial array annotations infer through imported aliases in calls and locals" {
  let library =
    #|(enum (Reply A E) (Ok A) (Err E))
    #|(type/alias (Rows E A) (array/T (Reply A E)))
    #|(fn (keep A) [(xs A)] A xs)
  let source =
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (let/* [((xs (d/Rows bool/T _)) (array/literal _ (variant d/Reply Ok 1)))
    #|    (ys ((d/keep (d/Rows bool/T _)) (array/literal _ (variant d/Reply Ok 2))))
    #|    (zs (as (d/Rows bool/T _) (array/literal _ (variant d/Reply Ok 3))))]
    #|    (+ (array/length xs) (+ (array/length ys) (array/length zs)))))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(
      source.replace_all(old="bool/T _", new="bool/T i32/T"),
      _ => library,
    ),
  )
}

///|
test "partial array annotations distinguish written conflicts and item failures" {
  let library =
    #|(enum (Reply A E) (Ok A) (Err E))
    #|(type/alias (Rows E A) (array/T (Reply A E)))
    #|(type/alias Flag bool/T)
    #|(type/alias (Flags A) (Rows bool/T A))
  for
    (expr, expected) in [
      (
        "(as (d/Rows\n    d/Flag _) (array/literal _ (variant d/Reply Err 1) (variant d/Reply Ok 2)))",
        @dx.TypeArgumentMismatchAt("", 4, 5, "d/Flag", "bool/T", "i32/T"),
      ),
      (
        "(as (d/Flags _) (array/literal _\n    (variant d/Reply Err 1) (variant d/Reply Ok 2)))",
        @dx.ArgumentTypeAt("", 4, 26, "Err", 1, "bool/T", "i32/T"),
      ),
      (
        "(as (d/Rows d/Flag _) (array/literal _ (variant d/Reply Ok 2)\n    (variant d/Reply Err 1)))",
        @dx.ArgumentTypeAt("", 4, 26, "Err", 1, "bool/T", "i32/T"),
      ),
      (
        "(as (d/Rows d/Flag\n    _) (array/literal _))",
        @dx.CannotInferAnnotationAt("", 4, 5, None),
      ),
      (
        "(array/literal bool/T\n    1)",
        @dx.ArrayElementTypeAt("", 4, 5, 1, "bool/T", "i32/T"),
      ),
      (
        "(array/literal _ true\n    1)",
        @dx.ArrayElementTypeAt("", 4, 5, 2, "bool/T", "i32/T"),
      ),
      (
        "(array/literal _ (return 0) 1\n    false)",
        @dx.ArrayElementTypeAt("", 4, 5, 3, "i32/T", "bool/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import dep :as d)\n(fn run [] i32/T\n  (let x " + expr + " 0))",
          _ => library,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "partial array element types honor imported aliases and expected types" {
  let library =
    #|(enum (Reply A E) (Ok A) (Err E))
    #|(type/alias (Reverse E A) (Reply A E))
    #|(type/alias Flag bool/T)
  let source =
    #|(import dep :as d)
    #|(fn run [] i32/T
    #|  (array/length (array/literal (d/Reverse d/Flag _) (variant d/Reply Ok 42))))
  assert_eq(
    @dx.compile_source_with_loader(source, _ => library),
    @dx.compile_source_with_loader(
      source.replace_all(old="d/Flag _", new="d/Flag i32/T"),
      _ => library,
    ),
  )
  for
    (expr, expected) in [
      (
        "(fn bad [] i32/T (array/length (array/literal (d/Reverse bool/T\n    _))))",
        @dx.CannotInferArrayAt("", 3, 5),
      ),
      (
        "(fn bad [] (array/T (d/Reply i32/T text/T)) (array/literal (d/Reverse\n    d/Flag _)))",
        @dx.TypeArgumentMismatchAt("", 3, 5, "d/Flag", "bool/T", "text/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import dep :as d)\n" + expr, _ =>
          library),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=expr)
  }
}

///|
test "array sampling preserves element types without importing a host" {
  let source =
    #|(import std/random)
    #|(fn sample [(seed i32/T) (items (array/T text/T))] text/T
    #|  (let [copy rest] (random/shuffled (random/seed seed) items)
    #|    (match (random/maybe-sample rest copy 1)
    #|      ((Some [(:array item) _]) item)
    #|      (_ ""))))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "seeded tests accept a signed seed and compile pure random draws without host imports" {
  let source =
    #|(import std/random)
    #|(test "sample" [seed]
    #|  (match (random/below (random/seed seed) 10) ((Some [n _]) (< n 10)) (_ false)))
    #|(test "ordinary" true)
  let cases = []
  let wat = @dx.compile_source_with_loader(source, _ => "", test_case=fn(
    name,
    _,
    line,
    column,
    _,
  ) {
    cases.push((name, line, column))
  })
  assert_eq(cases, [("sample", 3, 3), ("ordinary", 4, 18)])
  assert_true(wat.contains("dx.test:sample"))
  assert_true(wat.contains("i32.rem_u"))
  assert_false(wat.contains("(import "))
  let ordinary = @dx.compile_source_with_loader(source, _ => "")
  assert_false(ordinary.contains("dx.test:"))
  let dep = "(test \"skip\" [seed] false) (fn ok [] bool/T true)"
  let entry = @dx.compile_source_with_loader(
    "(import dep) (test \"main\" (dep/ok))",
    _ => dep,
    test_case=fn(_, _, _, _, _) { () },
  )
  assert_false(entry.contains("dx.test:skip"))
}

///|
test "seeded tests validate the binder, result and shared name namespace" {
  for
    (source, expected) in [
      (
        "(test \"x\" [a b] true)",
        @dx.InvalidTestAt(
          "", 1, 2, "expected (test \"name\" [seed] boolean-expression)",
        ),
      ),
      (
        "(test \"x\" [seed]\n  seed)",
        @dx.InvalidTestAt("", 2, 3, "test expects bool/T, got i32/T"),
      ),
      (
        "(test \"x\" [seed] true)\n(test \"x\" false)",
        @dx.InvalidTestAt("", 2, 2, "duplicate test 'x'"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => "", emit_wat=false))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=source)
  }
}

///|
test "shrinking generated arrays stays pure and preserves the element type" {
  let source =
    #|(import std/gen)
    #|(import std/shrink)
    #|(fn reduced [(seed i32/T)] (array/T i32/T)
    #|  (get (shrink/sample (gen/array (gen/below 512) 16) seed
    #|    (shrink/array shrink/integer) (lambda [xs] (= (array/length xs) 0))) value))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_false(wat.contains("(import "))
}

///|
test "typed generators compose without host imports and preserve element types" {
  let source =
    #|(import std/gen)
    #|(fn flags [(seed i32/T)] (array/T bool/T)
    #|  (gen/sample (gen/array (gen/map (gen/below 2) (lambda [n] (= n 0))) 12) seed))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  assert_true(wat.contains("(export \"flags\")"))
  assert_false(wat.contains("(import "))
  let invalid = source.replace_all(
    old="(array/T bool/T)",
    new="(array/T i32/T)",
  )
  let error = try {
    ignore(@dx.compile_source_with_loader(invalid, _ => ""))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(error, Some(@dx.LambdaResultTypeAt("", 3, 61, "i32/T", "bool/T")))
}

///|
test "documentation test detection uses top-level heads and skips fragments" {
  for
    source in [
      "(fn helper [] bool/T true)\n(test \"x\" (helper))", "( ; testing\r\n ,test \"x\" [n] true)",
      "(test \"unfinished\"", "(test)",
    ] {
    assert_true(@dx.has_test_declaration(source), msg=source)
  }
  for
    source in [
      "; (test \"comment\" false)", "(fn nested [] bool/T (test \"nested\" true))",
      "(fn sample [] text/T \"(test \\\"quoted\\\" false)\")", "(test-data true)",
      "[test true]", "(fn test [] i32/T 0)", "(fn unfinished",
    ] {
    assert_false(@dx.has_test_declaration(source), msg=source)
  }
}

///|
test "local type queries use scalar columns and preserve generated code" {
  let source = "(fn f [(x i32/T)] bool/T\r\n  (let s \"🙂\" (let inner true inner)))"
  let answers = []
  let ordinary = @dx.compile_source_with_loader(source, _ => "")
  for column in [16, 17, 21, 22, 28, 32, 33] {
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      type_at=(2, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(wat, ordinary)
  }
  assert_eq(answers, ["bool/T", "bool/T", "bool/T", "bool/T"])
}

///|
test "local type queries retain symbolic types across checks" {
  let session = @dx.CompileSession::new()
  let source = "(fn (id A) [(x A)] A (let y x y))\n(fn main [] i32/T (id 1))"
  let answers = []
  ignore(
    @dx.compile_source_with_loader(source, _ => "", session~, emit_wat=false),
  )
  for column in [14, 27, 29, 31] {
    ignore(
      @dx.compile_source_with_loader(
        source,
        _ => "",
        session~,
        emit_wat=false,
        type_at=(1, column, fn(ty) { answers.push(ty) }),
      ),
    )
  }
  assert_eq(answers, ["A", "A", "A", "A"])
}

///|
test "try/option uses the enclosing option specialization across aliases" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(import std/option :as o)
        #|(type/alias (Maybe A) (o/T A))
        #|(fn positive [(v (Maybe i32/T))] (Maybe bool/T)
        #|  (variant o/T Some (< 0 (try/option v))))
      ),
    ),
  )
  assert_true(wat.contains("(if (i32.eqz (struct.get"))
  assert_true(wat.contains("(then (return (struct.new"))
}

///|
test "function type queries distinguish declarations and specialized uses without altering WAT" {
  let source =
    #|(import std/pair :as p)
    #|(fn/private (id A) [(x A)] A x)
    #|(fn (via B) [(x B)] B (id x))
    #|(fn answer [] i32/T
    #|  (get (p/make (via 42) ((id bool/T) true)) first))
  let ordinary = @dx.compile_source_with_loader(source, _ => "")
  let session = @dx.CompileSession::new()
  for
    (line, column, expected) in [
      (2, 14, "(-> A A)"),
      (3, 24, "(-> B B)"),
      (4, 5, "(-> i32/T)"),
      (5, 11, "(-> i32/T bool/T (p/T i32/T bool/T))"),
      (5, 17, "(-> i32/T i32/T)"),
      (5, 27, "(-> bool/T bool/T)"),
    ] {
    let answers = []
    let wat = @dx.compile_source_with_loader(
      source,
      _ => "",
      session~,
      type_at=(line, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [expected])
    assert_eq(wat, ordinary)
  }
}

///|
test "record field type queries keep abstract layouts out of emitted code" {
  let source =
    #|(struct (Wrap A) [(items (array/T A))])
    #|(fn wrap [] (Wrap i32/T) (new Wrap {items (array/literal _ 42)}))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  let answers = []
  for (line, column) in [(1, 20), (2, 37)] {
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      type_at=(line, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(queried, wat)
  }
  assert_eq(answers, ["(array/T A)", "(array/T i32/T)"])
}

///|
test "enum type queries show declaration and inferred payloads without changing WAT" {
  let source =
    #|(import std/option :as o)
    #|(enum (Pick A B) (Left A) (Right B) (Skip))
    #|(type/alias (Flip A B) (Pick B A))
    #|(fn (wrap A) [(x A)] (Flip bool/T A) (variant Flip Left x))
    #|(fn number [] i32/T
    #|  (let v (variant o/T Some 42)
    #|    (match v ((Some n) n) ((None) 0))))
    #|(fn read [(v (Pick i32/T i32/T))] i32/T
    #|  (match v
    #|    ((:or (Left x) (Right x)) x)
    #|    ((Skip) 0)))
    #|(fn nested [(v (o/T (o/T i32/T)))] i32/T
    #|  (match v ((Some (Some n)) n) (_ 0)))
    #|(fn empty [] (Flip bool/T i32/T) (variant Flip Skip))
  let wat = @dx.compile_source_with_loader(source, _ => "")
  let session = @dx.CompileSession::new()
  for
    (line, column, expected) in [
      (4, 52, 19),
      (10, 12, 19),
      (10, 21, 28),
      (11, 7, 38),
      (14, 48, 38),
    ] {
    let locations = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      session~,
      definition_at=(
        line,
        column,
        fn(owner, row, col) { locations.push((owner, row, col)) },
      ),
    )
    assert_eq(locations, [("", 2, expected)])
    assert_eq(queried, wat)
  }
  for
    (line, column, expected) in [
      (2, 19, "(-> A (Pick A B))"),
      (2, 38, "(-> (Pick A B))"),
      (4, 52, "(-> A (Pick A bool/T))"),
      (6, 23, "(-> i32/T (o/T i32/T))"),
      (7, 16, "(-> i32/T (o/T i32/T))"),
      (7, 29, "(-> (o/T i32/T))"),
      (10, 12, "(-> i32/T (Pick i32/T i32/T))"),
      (10, 21, "(-> i32/T (Pick i32/T i32/T))"),
      (11, 7, "(-> (Pick i32/T i32/T))"),
      (13, 14, "(-> (o/T i32/T) (o/T (o/T i32/T)))"),
      (13, 20, "(-> i32/T (o/T i32/T))"),
      (14, 48, "(-> (Pick i32/T bool/T))"),
    ] {
    let answers = []
    let queried = @dx.compile_source_with_loader(
      source,
      _ => "",
      session~,
      type_at=(line, column, fn(ty) { answers.push(ty) }),
    )
    assert_eq(answers, [expected])
    assert_eq(queried, wat)
  }
}

///|
test "enum default locations are independent of the type cursor" {
  let source =
    #|(enum Choice (Yes) (No))
    #|(struct Flags [(a Choice :default (variant _ Yes))
    #|  (b Choice :default (variant _ No))])
    #|(fn pass [(flag Choice)] Choice flag)
  let plain = @dx.compile_source_with_loader(source, _ => "")
  let answers = []
  let queried = @dx.compile_source_with_loader(
    source,
    _ => "",
    type_at=(4, 34, fn(ty) { answers.push(ty) }),
    definition_at=(
      3,
      33,
      fn(owner, row, col) { answers.push("\{owner}:\{row}:\{col}") },
    ),
  )
  assert_eq(answers, ["Choice", ":1:21"])
  assert_eq(queried, plain)
}

///|
test "enum case diagnostics point at constructor names and individual arguments" {
  let header = "(import std/option :as o)\n(fn f [] (o/T i32/T)\n  "
  for
    (body, expected) in [
      (
        "(variant o/T Other)",
        @dx.UnknownCaseAt("", 3, 16, "(o/T i32/T)", "Other", None),
      ),
      (
        "(variant o/T Some)",
        @dx.CallArityAt("", 3, 16, "Some", 1, 0, type_arguments=false),
      ),
      (
        "(variant o/T Some\n    true)",
        @dx.ArgumentTypeAt("", 4, 5, "Some", 1, "i32/T", "bool/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          header + body + ")",
          _ => "",
          emit_wat=false,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "contextual variant uses the expected enum and preserves diagnostics" {
  let header = "(import std/option :as o)\n(fn f [] (o/T i32/T) "
  let explicit = @dx.compile_source_with_loader(
    header + "(variant o/T Some 42))",
    _ => "",
  )
  let answers = []
  let implicit = @dx.compile_source_with_loader(
    header + "(variant _ Some 42))",
    _ => "",
    type_at=(2, 33, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["(-> i32/T (o/T i32/T))"])
  assert_eq(implicit, explicit)
  for
    (source, expected) in [
      (
        "(enum Flag (Set))\n(fn f [] unit/T (let v (variant _ Set) ()))",
        @dx.EnumContextAt("", 2, 33, None),
      ),
      (
        "(fn f [] bool/T (variant _ Set))",
        @dx.EnumContextAt("", 1, 26, Some("bool/T")),
      ),
      (
        "(import dep :as d)\n(fn f [] (d/T i32/T) (variant _ Hidden 42))",
        @dx.OpaqueEnum("dep/T"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, _ => {
          "(enum/opaque (T A) (Hidden A))"
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "variant functions share one adapter per concrete case and expose their callable type" {
  let source =
    #|(enum (Choice A) (Left A) (Right A))
    #|(fn left [] (-> i32/T (Choice i32/T)) (variant/fn _ Left))
    #|(fn again [] (-> i32/T (Choice i32/T)) (variant/fn Choice Left))
    #|(fn right [] (-> i32/T (Choice i32/T)) (variant/fn (Choice i32/T) Right))
    #|(fn wide [] (-> i64/T (Choice i64/T)) (variant/fn Choice Left))
  let answers = []
  let wat = @dx.compile_source_with_loader(
    source,
    _ => "",
    type_at=(2, 53, fn(ty) { answers.push(ty) }),
  )
  assert_eq(answers, ["(-> i32/T (Choice i32/T))"])
  assert_true(wat.contains("(func $lambda2 "))
  assert_false(wat.contains("(func $lambda3 "))
  assert_eq(wat, @dx.compile_source_with_loader(source, _ => ""))
}

///|
test "variant functions check opacity and reject unrelated callback types" {
  for
    (expr, expected) in [
      ("(variant/fn (d/T i32/T) Secret)", @dx.OpaqueEnum("dep/T")),
      ("(variant/fn d/T Secret)", @dx.OpaqueEnum("dep/T")),
      ("(variant/fn _ Secret)", @dx.OpaqueEnum("dep/T")),
    ] {
    let source = "(import dep :as d) (fn f [] (-> i32/T (d/T i32/T)) " +
      expr +
      ")"
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, _ => {
          "(enum/opaque (T A) (Secret A))"
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
  let forms = @dx.read(
    "(enum Flag (Set bool/T)) (fn wrong [] (-> i32/T Flag) (variant/fn Flag Set))",
  )
  let err = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    e => Some(e)
  }
  assert_eq(err, Some(@dx.TypeMismatch("(-> i32/T Flag)", "(-> bool/T Flag)")))
}

///|
test "SIMD memory immediates respect the accessed byte width" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory m 1)
        #|(fn f [(v v128/T)] unit/T
        #|  (memory/store-v128 m :align 16 :offset 17 0
        #|    (memory/load16-lane m :offset 3 :align 2 8 v 7)))
      ),
    ),
  )
  assert_true(wat.contains("v128.store offset=17 align=16"))
  assert_true(wat.contains("v128.load16_lane 0 offset=3 align=2 7"))
  for
    expr in [
      "memory/load8-splat m :align 2 0", "memory/load8x8-signed m :align 16 0", "memory/load32-zero m :align 8 0",
      "memory/store64-lane m :align 16 0 v 0", "memory/load16-lane m :offset 1 :offset 2 0 v 0",
      "memory/load-v128 m :offset 4294967296 0",
    ] {
    let forms = @dx.read(
      "(memory m 1) (fn f [(v v128/T)] unit/T (do (" + expr + ") ()))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.InvalidMemory))
  }
}

///|
test "atomic memory immediates require natural alignment and exact offsets" {
  let wat = @dx.compile_wat(
    @dx.read(
      (
        #|(memory heap i64/T 1 2 :shared)
        #|(fn read [(p i64/T)] i64/T
        #|  (memory/atomic-load-u16-as-i64 heap :offset (i64/literal "-1") :align 2 p))
        #|(fn write [(p i64/T) (v i32/T)] unit/T
        #|  (memory/atomic-store-i32 heap :align 4 :offset 12 p v))
        #|(fn add [(p i64/T) (v i64/T)] i64/T
        #|  (memory/atomic-add-u32-as-i64 heap :offset 4 :align 4 p v))
      ),
    ),
  )
  assert_true(
    wat.contains("i64.atomic.load16_u offset=18446744073709551615 align=2"),
  )
  assert_true(wat.contains("i32.atomic.store offset=12 align=4"))
  assert_true(wat.contains("i64.atomic.rmw32.add_u offset=4 align=4"))
  for
    op in [
      "load-i32 m :align 2 0", "store-byte m :align 2 0 0", "load-u16 m :offset 4294967296 0",
      "add-u16-as-i32 m :align 1 0 1", "compare-exchange-i64 m :align 4 0 1 2", "notify m :align 8 0 1",
      "wait-i64 m :align 4 0 0 0",
    ] {
    let forms = @dx.read(
      "(memory m 1 1 :shared) (fn f [] unit/T (do (memory/atomic-" +
      op +
      ") ()))",
    )
    let err = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(err, Some(@dx.InvalidMemory))
  }
}

///|
test "packed record fields preserve narrow storage through generic imports and copies" {
  let forms = @dx.read(
    (
      #|(import model)
      #|(struct Flags [(bits i32/T :packed 8 :default 255)])
      #|(fn read [] i32/T (get (new Flags {}) bits))
      #|(fn change [(r (model/Row bool/T))] i32/T
      #|  (do (set r count 65537)
      #|    (let {:count} (with r {flag true}) count)))
    ),
  )
  let wat = @dx.compile_wat_with_modules(forms, {
    "model": "(struct (Row T) [(mut count i32/T :packed 16) (flag T)])",
  })
  assert_true(wat.contains("(field i8)"))
  assert_true(wat.contains("(field (mut i16))"))
  assert_true(wat.contains("struct.get_u"))
  let generic = @dx.read("(struct (Bad A) [(n A :packed 8)])")
  let invalid = try {
    ignore(@dx.compile_wat(generic))
    None
  } catch {
    e => Some(e)
  }
  let wrong_type = @dx.InvalidField("packed field 'n' requires i32/T")
  let wrong_width = @dx.InvalidField(
    "packed field 'n' expects a width of 8 or 16",
  )
  assert_eq(invalid, Some(wrong_type))
  for
    (field, expected) in [
      ("n i32/T :packed 32", wrong_width),
      ("n i64/T :packed 8", wrong_type),
      ("n bool/T :packed 16", wrong_type),
      ("n i32/T :packed", wrong_width),
      (
        "n i32/T :packed 8 :packed 16",
        @dx.InvalidField("duplicate :packed on field 'n'"),
      ),
    ] {
    let forms = @dx.read("(struct Row [(" + field + ")])")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "packed record patterns track unsigned domains across guards and alternatives" {
  let prefix =
    #|(struct Data [(mut tag i32/T :packed 8) (size i32/T :packed 16) (n i32/T)])
    #|(fn f [(d Data)] i32/T (match d
  for
    (arms, expected) in [
      ("({tag (:range 0 254)} 1)", @dx.MissingCase("Data", "{tag 255}")),
      ("({size (:range 1 65535)} 1)", @dx.MissingCase("Data", "{size 0}")),
      ("({n (:range 0 65535)} 1)", @dx.MissingCase("Data", "{n -2147483648}")),
      ("({tag 256} 0) (_ 1)", @dx.InvalidPattern),
      ("({size (:or 0 65536)} 0) (_ 1)", @dx.InvalidPattern),
      ("({size (:range -1 42)} 0) (_ 1)", @dx.InvalidPattern),
      ("({tag (:or (:range 0 255) _)} 0)", @dx.UnreachablePattern),
      (
        "({size (:range 0 32767)} 0) ({size (:range 32768 65535)} 1) (_ 2)",
        @dx.UnreachablePattern,
      ),
      (
        "({tag 255} 0) ({} :when (do (set d tag 255) false) 1) ({tag (:range 0 254)} 2)",
        @dx.MissingCase("Data", "{tag 255}"),
      ),
    ] {
    let forms = @dx.read(prefix + arms + "))")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected), msg=arms)
  }
}

///|
test "packed record patterns point to invalid bounds in an imported record match" {
  for
    (field, column, message) in [
      ("tag 256", 11, "expected a byte pattern from 0 through 255"),
      (
        "size (:range 1 65536)", 22, "expected a packed field pattern from 0 through 65535",
      ),
    ] {
    let dep =
      $|(struct Data [(tag i32/T :packed 8) (size i32/T :packed 16)])
      $|(fn f [(d Data)] i32/T
      $|  (match d
      $|    ({\{field}} 0)
      $|    (_ 1)))
    let error = try {
      ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.InvalidPatternAt("dep", 4, column, message)))
  }
}

///|
test "packed record diagnostics retain marker locations through private and derived declarations" {
  for
    (entry, dep, expected) in [
      (
        "(struct Row [\n  (mut count i32/T :packed 0)])",
        "",
        @dx.InvalidFieldAt(
          "", 2, 20, "packed field 'count' expects a width of 8 or 16",
        ),
      ),
      (
        "(import dep :as d)",
        "(struct/private (Row A) [\n  (tag A :packed 8)])",
        @dx.InvalidFieldAt("dep", 2, 10, "packed field 'tag' requires i32/T"),
      ),
      (
        "(import dep :as d)",
        "(import std/equal)\n(struct Row [\n  (tag i32/T :packed 8 :packed 16)] :derive [equal/Eq])",
        @dx.InvalidFieldAt("dep", 3, 24, "duplicate :packed on field 'tag'"),
      ),
      (
        "(struct Row [(tag i32/T)\n  (mut tag bool/T)])",
        "",
        @dx.InvalidFieldAt("", 2, 8, "duplicate field 'tag'"),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(entry, _ => dep, emit_wat=false))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "sibling callback annotations supply inputs without hiding conflicts" {
  let source =
    #|(fn run [(flag bool/T)] unit/T
    #|  (let step (if flag
    #|    (lambda [x] x)
    #|    (lambda [(x i32/T)] x))
    #|    ()))
  ignore(@dx.compile_source_with_loader(source, _ => ""))
  let conflict = source.replace_all(old="[x]", new="[(x bool/T)]")
  let ambiguous = source.replace_all(old="[(x i32/T)]", new="[x]")
  for
    (input, expected) in [
      (ambiguous, @dx.CannotInferLambdaParameterAt("", 3, 14, "x")),
      (
        conflict,
        @dx.ArgumentTypeAt(
          "", 4, 5, "if", 3, "(-> bool/T bool/T)", "(-> i32/T i32/T)",
        ),
      ),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(input, _ => ""))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "named sibling callbacks retain imported diagnostics and generic ambiguity" {
  let provider =
    #|(fn known [(x i32/T)] i32/T x)
    #|(fn (id A) [(x A)] A x)
  let source =
    #|(import dep :as h)
    #|(fn run [(flag bool/T)] unit/T
    #|  (let step (if flag (lambda [x] x) h/known) ()))
  ignore(@dx.compile_source_with_loader(source, _ => provider))
  let conflict = source.replace_all(old="[x] x", new="[x] false")
  let ambiguous = source.replace_all(
    old="(lambda [x] x) h/known",
    new="h/id h/id",
  )
  for
    (input, expected) in [
      (
        conflict,
        @dx.ArgumentTypeAt(
          "", 3, 41, "if", 3, "(-> i32/T bool/T)", "(-> i32/T i32/T)",
        ),
      ),
      (ambiguous, @dx.CannotInferTypeArgumentAt("", 3, 22, "h/id", "A")),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(input, _ => provider))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "generic sibling callbacks report conflicts at the arm or imported call" {
  let provider =
    #|(fn inc [(n i32/T)] i32/T (+ n 1))
    #|(fn (twice A) [(step (-> A A))] (-> A A) (lambda [x] (step (step x))))
  let source =
    #|(import dep :as h)
    #|(fn run [(flag bool/T)] unit/T
    #|  (let f (h/twice (if flag h/inc (lambda [x] x))) ()))
  ignore(@dx.compile_source_with_loader(source, _ => provider))
  let conflict = source.replace_all(old="[x] x", new="[x] false")
  let wrong = conflict.replace_all(old="h/inc", new="(lambda [(n i32/T)] true)")
  for
    (input, column, name, position) in [
      (conflict, 34, "if", 3),
      (wrong, 19, "h/twice", 1),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(input, _ => provider))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(
        @dx.ArgumentTypeAt(
          "", 3, column, name, position, "(-> i32/T i32/T)", "(-> i32/T bool/T)",
        ),
      ),
    )
  }
}

///|
test "scoped callback dependencies use declared names and report the later match arm" {
  let provider =
    #|(fn inc [(n i32/T)] i32/T n)
    #|(fn (compose A B C) [(g (-> B C)) (f (-> A B))] (-> A C)
    #|  (lambda [x] (g (f x))))
  let source =
    #|(import dep :as h)
    #|(fn run [(flag bool/T)] unit/T
    #|  (let step (h/compose
    #|    (lambda [x] x)
    #|    (let base h/inc
    #|      (match flag (true (lambda [n] n)) (false base)))) ()))
  ignore(@dx.compile_source_with_loader(source, _ => provider))
  let guarded =
    #|(fn run [(x i32/T)] i32/T
    #|  (match x
    #|    (0 1)
    #|    (_ :when (> x 1) false)
    #|    (_ 2)))
  for
    (input, expected) in [
      (
        source.replace_all(old="[n] n", new="[n] true"),
        @dx.MatchArmTypeAt(
          "", 6, 51, 2, "(-> i32/T bool/T)", "(-> i32/T i32/T)",
        ),
      ),
      (
        source.replace_all(old="false base", new="false (lambda [z] z)"),
        @dx.CannotInferLambdaParameterAt("", 4, 14, "x"),
      ),
      (guarded, @dx.MatchArmTypeAt("", 4, 22, 2, "i32/T", "bool/T")),
    ] {
    let error = try {
      ignore(@dx.compile_source_with_loader(input, _ => provider))
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "immediate apply checks deeply nested inferred arguments on the work stack" {
  let source = StringBuilder()
  source.write_string("(fn run [] i32/T ")
  for _ in 0..<4000 {
    source.write_string("(apply (lambda [x] x) ")
  }
  source.write_string("42")
  for _ in 0..<4001 {
    source.write_char(')')
  }
  let wat = @dx.compile_wat(@dx.read(source.to_string()))
  assert_true(wat.contains("return_call_ref"))
}

///|
test "immediate apply checks annotated arguments, unreachable operands and lambda body" {
  for
    (expr, expected) in [
      ("(apply (lambda [x] x))", @dx.WrongArity("apply", 1)),
      (
        "(apply (lambda [x (n i32/T)] n) false true)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      ("(apply (lambda [x] x) (trap))", @dx.CannotInfer("x")),
      ("(apply (lambda [(_ i32/T) x] x) (trap) missing)", @dx.UnknownExpression),
      (
        "(apply (lambda [(_ i32/T) x] (if x 1 2)) (trap) 42)",
        @dx.TypeMismatch("bool/T", "i32/T"),
      ),
    ] {
    let forms = @dx.read("(fn run [] i32/T " + expr + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_true(error == Some(expected), msg=expr)
  }
}

///|
test "generic apply specializes without an adapter and uses the explicit work stack" {
  let prefix = "(fn (identity A) [(x A)] A x) (fn run [] i32/T "
  let direct = @dx.compile_wat(@dx.read(prefix + "(identity 42))"))
  let applied = @dx.compile_wat(@dx.read(prefix + "(apply identity 42))"))
  assert_eq(applied, direct)
  let source = StringBuilder()
  source.write_string(prefix)
  for _ in 0..<4000 {
    source.write_string("(apply identity ")
  }
  source.write_string("42")
  for _ in 0..<4001 {
    source.write_char(')')
  }
  let wat = @dx.compile_wat(@dx.read(source.to_string()))
  assert_true(wat.contains("return_call "))
}

///|
test "generic apply enforces trait bounds and positional function value arity" {
  let declarations =
    #|(trait Positive (positive [Self] bool/T))
    #|(fn (require-positive (A Positive)) [(x A)] A x)
    #|(fn (first A) [(x A) (n i32/T :default 0)] A x)
    #|(fn (unused A) [] i32/T 42)
  for
    (expr, expected) in [
      ("(apply require-positive true)", @dx.MissingImpl("Positive", "bool/T")),
      ("(apply first 42)", @dx.WrongArity("apply", 2)),
      ("(apply first :x 42 :n 0)", @dx.WrongArity("apply", 2)),
      ("(apply unused)", @dx.CannotInfer("A")),
      ("(let first 42 (apply first 1 2))", @dx.ExpectedCallable("i32/T")),
      ("(apply first (return 42) false)", @dx.TypeMismatch("i32/T", "bool/T")),
    ] {
    let forms = @dx.read(declarations + "(fn run [] i32/T " + expr + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "generic native apply matches an explicit reference and keeps deep calls iterative" {
  let prefix = "(fn (identity A) [(x A)] A x) (fn run [] i32/T "
  let explicit = @dx.compile_wat(
    @dx.read(
      prefix + "(apply (as (FnRef i32/T i32/T) (ref/func identity)) 42))",
    ),
  )
  let applied = @dx.compile_wat(
    @dx.read(prefix + "(apply (ref/func identity) 42))"),
  )
  assert_eq(applied, explicit)
  assert_true(applied.contains("return_call_ref"))
  let source = StringBuilder()
  source.write_string(prefix)
  for _ in 0..<4000 {
    source.write_string("(apply (ref/func identity) ")
  }
  source.write_string("42")
  for _ in 0..<4001 {
    source.write_char(')')
  }
  let wat = @dx.compile_wat(@dx.read(source.to_string()))
  assert_true(wat.contains("return_call_ref"))
}

///|
test "generic native apply checks trait bounds, arity and unreachable arguments" {
  let declarations =
    #|(trait Positive (positive [Self] bool/T))
    #|(fn (checked (A Positive)) [(x A)] A x)
    #|(fn (first A) [(x A) (n i32/T :default 0)] A x)
    #|(fn (unused A) [] i32/T 42)
  for
    (expr, expected) in [
      ("(apply (ref/func checked) true)", @dx.MissingImpl("Positive", "bool/T")),
      ("(apply (ref/func first) 42)", @dx.WrongArity("apply", 2)),
      ("(apply (ref/func unused))", @dx.CannotInfer("A")),
      (
        "(apply (ref/func first) (return 42) false)",
        @dx.TypeMismatch("i32/T", "bool/T"),
      ),
      (
        "(let f (ref/func first) (apply f 42 0))",
        @dx.GenericElementTarget("first"),
      ),
    ] {
    let forms = @dx.read(declarations + "(fn run [] i32/T " + expr + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "immediate variant functions lower to ordinary construction and keep positional arity" {
  let prefix = "(enum (Choice A) (Left A) (Empty)) (fn pick [] (Choice i32/T) "
  for
    (expr, direct) in [
      ("(apply (variant/fn Choice Left) 42)", "(variant Choice Left 42)"),
      ("(apply (variant/fn _ Empty))", "(variant _ Empty)"),
    ] {
    assert_eq(
      @dx.compile_wat(@dx.read(prefix + expr + ")")),
      @dx.compile_wat(@dx.read(prefix + direct + ")")),
    )
  }
  for
    (expr, expected) in [
      ("(apply (variant/fn Choice Left))", @dx.WrongArity("apply", 1)),
      ("(apply (variant/fn _ Empty) 42)", @dx.WrongArity("apply", 0)),
      ("(apply (variant/fn Choice Left) :item 42)", @dx.WrongArity("apply", 1)),
    ] {
    let forms = @dx.read(prefix + expr + ")")
    let error = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "immediate variant functions enforce opacity through inferred owners and partial slots" {
  for owner in ["d/T", "(d/T _)", "_"] {
    let source =
      #|(import dep :as d)
      $|(fn attempt [] (d/T i32/T) (apply (variant/fn \{owner} Secret) 42))
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, _ => {
          "(enum/opaque (T A) (Secret A))"
        }),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.OpaqueEnum("dep/T")))
  }
}
