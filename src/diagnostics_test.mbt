///|
test "compiler diagnostics" {
  let modules = {
    "bridge": "(import hidden/source) (fn ok [] i32/T 1)",
    "hidden/source": "(fn inc [(n i32/T)] i32/T (+ n 1))",
    "other": "(fn/private boot [] unit/T ())",
    "setup": "(start boot) (fn/private boot [] unit/T ())",
  }
  let nested = "(enum (Outcome T) (Ok T) (Err i32/T)) (enum (Maybe T) (None) (Some T)) (enum Bit (Zero) (One)) (enum Grid (Cell Bit Bit) (Void)) (fn/private bit [(n i32/T)] Bit (if (= n 0) (variant Bit Zero) (variant Bit One))) "
  let wildcard = "(enum Choice (First i32/T) (Second) (Third)) "
  let pair = "(enum Item (A i32/T bool/T) (B bool/T i32/T)) "
  let hierarchy = "(trait Base (f [Self] i32/T)) (trait Child :extends Base (g [Self] i32/T)) "
  let family = hierarchy +
    "(struct (Box T) [(x T)]) (fn (base (T Base)) [(x (Box T))] i32/T 0) (impl Base Box (f base)) "
  let parents = "(trait A (code [Self] i32/T)) (trait B (code [Self] i32/T)) (trait Both :extends A B) "
  let box_parents = parents +
    "(struct (Box T) [(x T)]) (fn (a T) [(x (Box T))] i32/T 1) (impl A Box (code a)) (fn (b (T B)) [(x (Box T))] i32/T 2) (impl B Box (code b)) "
  let default_method = "(trait Measure (read [Self] i32/T :default fallback)) "
  let only_eq = "(import std/equal) (struct OnlyEq [] :derive [equal/Eq]) "
  let cases : Array[(String, @dx.CompileError)] = [
    (
      only_eq +
      "(import std/array) (fn f [(xs (array/T i32/T))] (array/T i32/T) (array/sorted-by xs (lambda [x] (new OnlyEq))))",
      @dx.MissingImpl("order/Ord", "OnlyEq"),
    ),
    (
      only_eq +
      "(import std/array) (fn f [] (array/T OnlyEq) (array/sorted (array/literal OnlyEq (new OnlyEq))))",
      @dx.MissingImpl("order/Ord", "OnlyEq"),
    ),
    (default_method, @dx.InvalidMethodDefault("Measure", "read", "fallback")),
    (
      default_method + "(fn fallback [(x i32/T)] i32/T x)",
      @dx.InvalidMethodDefault("Measure", "read", "fallback"),
    ),
    (
      default_method +
      "(trait Other (f [Self] i32/T)) (fn (fallback (T Other)) [(x T)] i32/T 0)",
      @dx.InvalidMethodDefault("Measure", "read", "fallback"),
    ),
    (
      default_method + "(fn (fallback T) [(x T)] bool/T true)",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      default_method + "(fn (fallback T) [(x T) (y T)] i32/T 0)",
      @dx.WrongArity("fallback", 1),
    ),
    ("(trait Measure (read [Self] i32/T :default 7))", @dx.InvalidTrait),
    (
      "(trait Measure (read [Self] i32/T) (calc [Self] i32/T :default fallback)) (fn (fallback (T Measure)) [(x T)] i32/T 0) (impl Measure i32/T)",
      @dx.MissingMethod("Measure", "read"),
    ),
    (
      default_method +
      "(struct (Box T) [(x T)]) (impl Measure Box) (impl Measure i32/T) (fn (fallback (T Measure)) [(x T)] i32/T (method Measure read (new Box x))) (fn start-here [] i32/T (method Measure read 0))",
      @dx.ExpandingType("fallback"),
    ),
    (
      parents + "(fn (f (T Both)) [(x T)] i32/T (method Both code x))",
      @dx.AmbiguousMethod("Both", "code"),
    ),
    (
      parents +
      "(impl Both i32/T) (impl A i32/T (code n)) (fn n [(x i32/T)] i32/T x)",
      @dx.MissingImpl("B", "i32/T"),
    ),
    (box_parents + "(impl Both Box)", @dx.MissingImpl("B", "T")),
    ("(trait A (f [Self] i32/T)) (trait B :extends A A)", @dx.InvalidTrait),
    ("(trait A (f [Self] i32/T)) (trait B :extends A B)", @dx.CyclicTrait("B")),
    (
      "(trait A (f [Self] i32/T)) (trait B :extends A Missing)",
      @dx.UnknownTrait("Missing"),
    ),
    ("(trait Bad :extends Bad)", @dx.CyclicTrait("Bad")),
    ("(trait Bad :extends Missing)", @dx.UnknownTrait("Missing")),
    ("(trait Bad :extends 1)", @dx.InvalidTrait),
    (
      hierarchy + "(fn id [(x i32/T)] i32/T x) (impl Child i32/T (g id))",
      @dx.MissingImpl("Base", "i32/T"),
    ),
    (
      hierarchy + "(fn (bad (T Base)) [(x T)] i32/T (method Child f x))",
      @dx.MissingImpl("Child", "T"),
    ),
    (
      family + "(fn (child T) [(x (Box T))] i32/T 0) (impl Child Box (g child))",
      @dx.MissingImpl("Base", "T"),
    ),
    (
      family +
      "(fn child [(x (Box bool/T))] i32/T 0) (impl Child (Box bool/T) (g child))",
      @dx.MissingImpl("Base", "bool/T"),
    ),
    ("(type/alias A (array/T A))", @dx.CyclicTypeAlias(["A", "A"])),
    ("(type/alias (Pair A A) A)", @dx.DuplicateName("A")),
    (
      "(type/alias (Items A) (array/T A)) (fn f [(x Items)] unit/T ())",
      @dx.WrongArity("Items", 1),
    ),
    (
      "(type/alias (Items A) (array/T A)) (type/alias X (Items i32/T bool/T))",
      @dx.WrongArity("Items", 1),
    ),
    (
      "(type/alias (Bad T) (array/T (Bad (array/T T))))",
      @dx.CyclicTypeAlias(["Bad", "Bad"]),
    ),
    ("(type/alias (Bad T) Missing)", @dx.UnknownType("Missing")),
    (
      "(type/alias (Wrap T) (Grow (array/T T))) (struct (Grow X) [(x (Wrap X))])",
      @dx.ExpandingType("Grow"),
    ),
    (
      "(type/alias (Keep A) i32/T) (type/alias Bad (Keep Missing))",
      @dx.UnknownType("Missing"),
    ),
    (
      "(type/alias (Id A) A) (type/alias (Bad T) (Nullable (Id T)))",
      @dx.ExpectedGCReference("T"),
    ),
    ("(type/alias (Box) i32/T)", @dx.InvalidTypeAlias),
    ("(type/alias A Missing)", @dx.UnknownType("Missing")),
    ("(type/alias A i32/T) (type/alias A bool/T)", @dx.DuplicateName("A")),
    ("(type/alias bool/T i32/T)", @dx.DuplicateName("bool/T")),
    ("(type/alias A i32/T) (struct A [])", @dx.DuplicateName("A")),
    ("(enum A (Unit)) (type/alias A i32/T)", @dx.DuplicateName("A")),
    (
      "(struct/private S []) (type/alias A (array/T S))",
      @dx.PrivateTypeInInterface("S"),
    ),
    ("(type/alias A i32/T) (type/alias X (A bool/T))", @dx.WrongArity("A", 0)),
    (
      "(memory m 1 2 :shared) (fn f [] i32/T (memory/atomic-wait-i32 m 0 0 0))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m i64/T 1 2 :shared) (fn f [] i32/T (memory/atomic-notify m 0 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    ("(atomic/fence 0)", @dx.WrongArity("atomic/fence", 0)),
    (
      "(memory m 1 1 :shared) (fn f [] i64/T (memory/atomic-add-u8-as-i64 m 0 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m 1 1 :shared) (fn f [] i32/T (memory/atomic-add-u32-as-i32 m 0 1))",
      @dx.UnknownExpression,
    ),
    (
      "(memory m 1 2 :shared) (fn f [(n i32/T)] i64/T (memory/atomic-exchange-i64 m 0 n))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m 1 2 :shared) (fn f [] i32/T (memory/atomic-xor-i32 m 0))",
      @dx.WrongArity("memory/atomic-xor-i32", 3),
    ),
    (
      "(memory m i64/T 1 1 :shared) (fn f [] i32/T (memory/atomic-add-i32 m 0 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m 1 1 :shared) (fn f [(n i64/T)] i64/T (memory/atomic-compare-exchange-i64 m 0 n 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    ("(memory m 1 :shared) (fn f [] unit/T ())", @dx.InvalidMemory),
    (
      "(import-memory m \"env\" \"heap\" i64/T 1 :shared) (fn f [] unit/T ())",
      @dx.InvalidMemory,
    ),
    (
      "(memory m i64/T 1 2 :shared) (fn f [] i32/T (memory/atomic-load-i32 m 0))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m 1 2 :shared) (fn f [] unit/T (memory/atomic-store-i64 m 0 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory w i64/T 1) (fn f [] i32/T (memory/load-byte w 0))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory w i64/T 1) (memory s 1) (fn f [(p i64/T)] unit/T (memory/copy w s p p 1))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory w i64/T 1) (memory s 1) (fn f [(p i64/T)] unit/T (memory/copy s w 0 p p))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory w i64/T 1) (passive-data d [1]) (fn f [(p i64/T)] unit/T (memory/init w d p 0 p))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    ("(memory w i64/T 281474976710657) (fn f [] unit/T ())", @dx.InvalidMemory),
    (
      "(import std/iter) (fn bad [(items (iter/T i32/T))] (iter/T i32/T) (iter/take items true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(import std/iter) (fn bad [(xs (iter/T i32/T))] bool/T (iter/fold xs true (lambda [acc item] item)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(import std/iter) (import std/option) (fn bad [(xs (iter/T i32/T))] (-> (option/T i32/T)) (get xs pull))",
      @dx.OpaqueRecord("iter/T"),
    ),
    (
      "(import std/pair) (import std/hash) (struct Key []) (fn bad [] i32/T (hash/of (pair/make 1 (new Key))))",
      @dx.MissingImpl("std/hash/Hash", "Key"),
    ),
    (
      "(import std/set) (struct Key []) (fn bad [(xs (set/T Key))] (array/T Key) (set/values xs))",
      @dx.MissingImpl("order/Ord", "Key"),
    ),
    (
      "(import std/set) (fn bad [(xs (set/T text/T))] (set/T text/T) (set/union xs true))",
      @dx.TypeMismatch("set/T", "bool/T"),
    ),
    (
      "(import std/set) (fn bad [(s (set/T text/T))] bool/T (get s members))",
      @dx.OpaqueRecord("set/T"),
    ),
    (
      "(import std/set) (fn bad [(s (set/T text/T))] bool/T (set/insert s 42))",
      @dx.TypeMismatch("text/T", "i32/T"),
    ),
    (
      "(import std/list) (import std/equal) (struct Missing []) (fn bad [(xs (list/T Missing))] bool/T (equal/same xs xs))",
      @dx.MissingImpl("equal/Eq", "Missing"),
    ),
    (
      only_eq +
      "(import std/list) (import std/order) (fn bad [(xs (list/T OnlyEq))] order/T (order/compare xs xs))",
      @dx.MissingImpl("order/Ord", "OnlyEq"),
    ),
    (
      "(import std/pair) (import-values both \"m\" \"both\" [] (pair/T i32/T i32/T)) (fn bad [] (FnRef (pair/T i32/T i32/T)) (ref/func both))",
      @dx.TypeMismatch("(FnRef (pair/T i32/T i32/T))", "non-null-funcref"),
    ),
    (
      "(struct/private Hidden []) (fn/private read [(x Hidden)] i32/T 0) (table callbacks (FnRef Hidden i32/T) 1 :init (ref/func read))",
      @dx.PrivateTypeInInterface("Hidden"),
    ),
    (
      "(fn f [] i32/T 1) (fn bad [(f i32/T)] i32/T (f))",
      @dx.ExpectedCallable("i32/T"),
    ),
    (
      "(fn bad [(step (-> bool/T i32/T))] i32/T (step 9))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn bad [(step (-> bool/T i32/T))] i32/T (step))",
      @dx.WrongArity("step", 1),
    ),
    (
      "(import std/equal) (struct Missing []) (fn f [] (-> Missing Missing bool/T) equal/same)",
      @dx.MissingImpl("equal/Eq", "Missing"),
    ),
    (
      "(fn (id T) [(x T)] T x) (fn bad [] i32/T (let untyped id (do untyped 1)))",
      @dx.CannotInfer("T"),
    ),
    (
      "(fn (id T) [(x T)] T x) (fn bad [] (-> bool/T i32/T) id)",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn (grow T) [] (-> (array/T T) i32/T) next) (fn (next U) [(x U)] i32/T (do ((grow U)) 1))",
      @dx.ExpandingType("grow"),
    ),
    (
      "(import bridge) (apply hidden/source/inc 1)",
      @dx.MissingImport("hidden/source/inc"),
    ),
    ("(import other) (apply other/boot)", @dx.UnknownExpression),
    (
      "(fn f [(n i32/T)] i32/T n) (fn bad [] (-> bool/T bool/T) f)",
      @dx.TypeMismatch("(-> bool/T bool/T)", "(-> i32/T i32/T)"),
    ),
    (
      "(import std/list) (fn bad [] (list/T bool/T) (list/filter-map ((list/empty i32/T)) (lambda [x] x)))",
      @dx.TypeMismatch("(option/T bool/T)", "i32/T"),
    ),
    (
      "(import std/list) (list/partition ((list/empty i32/T)) (lambda [n] (+ n 1)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      pair +
      "(fn f [(i Item)] i32/T (match i ((:or (A 1 _) (A 1 true)) :when false 0) (_ 1)))",
      @dx.UnreachablePattern,
    ),
    (
      pair +
      "(fn f [(i Item)] i32/T (match i ((:or (A _ true) (A _ false)) 1)))",
      @dx.MissingCase("Item", "B"),
    ),
    (
      pair +
      "(fn f [(i Item)] i32/T (match i ((:or (A _ true) (B true _)) 1) ((A _ false) 2)))",
      @dx.MissingCase("bool/T", "false"),
    ),
    (
      pair +
      "(fn f [(i Item)] i32/T (match i ((:or (A _ true) (B true _)) 1) ((B true _) 2) (_ 3)))",
      @dx.UnreachablePattern,
    ),
    (
      pair + "(fn f [(i Item)] i32/T (match i ((:or (A x _) (B _ _)) 0)))",
      @dx.MissingPatternBinding("x"),
    ),
    (
      pair + "(fn f [(i Item)] i32/T (match i ((:or (A _ _) (B _ x)) 0)))",
      @dx.MissingPatternBinding("x"),
    ),
    (
      pair + "(fn f [(i Item)] i32/T (match i ((:or (A x _) (B x _)) 0)))",
      @dx.PatternBindingType("x", "i32/T", "bool/T"),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((:or (Second) (Third)) 1)))",
      @dx.MissingCase("Choice", "First"),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((:or (Second) (Other)) 1) (_ 0)))",
      @dx.UnknownCase("Choice", "Other"),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((:or (Second) (Second)) :when true 1) (_ 0)))",
      @dx.UnreachablePattern,
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((:or (First) (Second)) 1) (_ 0)))",
      @dx.WrongArity("First", 1),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((First n) :when true n) ((Second) 2) ((Third) 3)))",
      @dx.MissingCase("Choice", "First"),
    ),
    (
      wildcard + "(fn f [(v Choice)] i32/T (match v (_ :when true 1)))",
      @dx.MissingCase("Choice", "First"),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((First n) :when n 1) (_ 0)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((First n) :when true n) (_ n)))",
      @dx.UnknownExpression,
    ),
    (
      nested +
      "(fn f [(v Grid)] i32/T (match v ((Cell (One) _) 1) ((Cell (One) _) :when true 2) (_ 3)))",
      @dx.UnreachablePattern,
    ),
    (
      "(match true (true :when true 1) (false 0))",
      @dx.MissingCase("bool/T", "true"),
    ),
    (
      "(match true (_ :when true 1) (true 1))",
      @dx.MissingCase("bool/T", "false"),
    ),
    ("(match true (false 0) (true 1) (_ :when true 3))", @dx.UnreachablePattern),
    (
      "(match true (true 1) (true :when false 2) (false 3))",
      @dx.UnreachablePattern,
    ),
    (
      "(match 1 (1 :when true 0) (_ :when true 1))",
      @dx.MissingCase("i32/T", "_"),
    ),
    ("(match 0 (-0 1) (0 :when true 2) (_ 3))", @dx.UnreachablePattern),
    ("(match 1 (1.25 :when true 1) (_ 3))", @dx.ExpectedI32),
    (
      "(match true (false :when 1 3) (_ 2))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(match 1 (_ :when 0 1) (_ 2))", @dx.TypeMismatch("bool/T", "i32/T")),
    (
      "(import std/option) (fn f [(v (option/T bool/T))] i32/T (match v ((Some true) :when true 1) ((Some false) 2) ((None) 3)))",
      @dx.MissingCase("bool/T", "true"),
    ),
    (
      "(import std/option) (fn f [(v (option/T bool/T))] i32/T (match v ((Some true) 1) ((Some true) 2) (_ 3)))",
      @dx.UnreachablePattern,
    ),
    (
      "(import std/option) (fn f [(v (option/T i32/T))] i32/T (match v ((Some true) 1) (_ 2)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(memory m 1) (fn f [] i32/T (memory/load32-zero m 0))",
      @dx.TypeMismatch("i32/T", "v128/T"),
    ),
    (
      "(memory m 1) (fn f [] v128/T (memory/load16-splat m false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory m 1) (fn f [] i64/T (memory/load32x2-unsigned m 0))",
      @dx.TypeMismatch("i64/T", "v128/T"),
    ),
    (
      "(memory m 1) (fn f [] v128/T (memory/load16x4-signed m false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i8x16/narrow v))",
      @dx.WrongArity("i8x16/narrow", 2),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i16x8/narrow-unsigned v 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [] v128/T (i32x4/widen-add-pairwise-unsigned false))",
      @dx.TypeMismatch("v128/T", "bool/T"),
    ),
    (
      "(fn f [(a v128/T)] v128/T (f64x2/pseudo-min a 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(a v128/T)] v128/T (f64x2/relaxed-min 1 a))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(a v128/T)] v128/T (f32x4/relaxed-max a 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(a v128/T)] v128/T (f32x4/relaxed-min a))",
      @dx.WrongArity("f32x4/relaxed-min", 2),
    ),
    (
      "(fn f [(a v128/T)] v128/T (i32x4/relaxed-max a a))",
      @dx.UnknownExpression,
    ),
    (
      "(fn f [(a v128/T)] v128/T (f64x2/relaxed-neg-mul-add a a 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(a v128/T)] v128/T (f32x4/relaxed-mul-add a a))",
      @dx.WrongArity("f32x4/relaxed-mul-add", 3),
    ),
    (
      "(fn f [] v128/T (i32x4/relaxed-truncate-f32x4 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [] v128/T (i32x4/relaxed-truncate-f64x2-unsigned-zero))",
      @dx.WrongArity("i32x4/relaxed-truncate-f64x2-unsigned-zero", 1),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i16x8/relaxed-mul-q15-rounded 1 v))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i16x8/relaxed-dot v 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i32x4/relaxed-dot-add v v))",
      @dx.WrongArity("i32x4/relaxed-dot-add", 3),
    ),
    ("(fn f [] bool/T (! 1))", @dx.TypeMismatch("bool/T", "i32/T")),
    ("(fn f [] bool/T (! true false))", @dx.WrongArity("!", 1)),
    ("(fn f [(a v128/T)] v128/T (f32x4/max a))", @dx.WrongArity("f32x4/max", 2)),
    (
      "(fn f [] v128/T (i32x4/truncate-saturating-f64x2-zero 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [] v128/T (f64x2/from-low-i32x4))",
      @dx.WrongArity("f64x2/from-low-i32x4", 1),
    ),
    ("(fn f [] v128/T (i64x2/abs 1))", @dx.TypeMismatch("v128/T", "i32/T")),
    (
      "(fn f [(v v128/T)] v128/T (i8x16/neg v v))",
      @dx.WrongArity("i8x16/neg", 1),
    ),
    (
      "(fn f [(v v128/T)] v128/T (f64x2/relaxed-lane-select v v v))",
      @dx.UnknownExpression,
    ),
    ("(fn f [(v v128/T)] v128/T (i16x8/count-ones v))", @dx.UnknownExpression),
    (
      "(fn f [(v v128/T)] v128/T (i32x4/average-unsigned v v))",
      @dx.UnknownExpression,
    ),
    (
      "(fn f [(v v128/T)] v128/T (i8x16/mul-q15-rounded-saturating v v))",
      @dx.UnknownExpression,
    ),
    ("(fn f [(a v128/T)] v128/T (i64x2/min a a))", @dx.UnknownExpression),
    (
      "(fn f [(a v128/T)] v128/T (i8x16/min-unsigned false a))",
      @dx.TypeMismatch("v128/T", "bool/T"),
    ),
    ("(fn f [] v128/T (f32x4/nearest 1))", @dx.TypeMismatch("v128/T", "i32/T")),
    ("(fn f [] v128/T (f64x2/truncate))", @dx.WrongArity("f64x2/truncate", 1)),
    ("(fn f [(v v128/T)] v128/T (i32x4/dot v))", @dx.WrongArity("i32x4/dot", 2)),
    (
      "(fn f [(v v128/T)] v128/T (i64x2/widen-add-pairwise v))",
      @dx.UnknownExpression,
    ),
    (
      "(fn f [(v v128/T)] v128/T (i16x8/widen-low 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    (
      "(fn f [(v v128/T)] v128/T (i64x2/widen-mul-high v))",
      @dx.WrongArity("i64x2/widen-mul-high", 2),
    ),
    ("(fn f [(v v128/T)] v128/T (i8x16/widen-high v))", @dx.UnknownExpression),
    (
      "(fn f [(v v128/T)] v128/T (f64x2/widen-low-unsigned v))",
      @dx.UnknownExpression,
    ),
    ("(match true)", @dx.MissingCase("bool/T", "false")),
    ("(match true (true 0))", @dx.MissingCase("bool/T", "false")),
    ("(match true (false 0))", @dx.MissingCase("bool/T", "true")),
    ("(match false (false 0) (false 1))", @dx.UnreachablePattern),
    ("(match true (false 1) (true 2) (_ 0))", @dx.UnreachablePattern),
    ("(match true (_ 0) (true 1))", @dx.UnreachablePattern),
    ("(match true (false 0) (1 1))", @dx.InvalidPattern),
    ("(match true (0 1) (_ 0))", @dx.InvalidPattern),
    ("(match true (false 1) (true false))", @dx.TypeMismatch("i32/T", "bool/T")),
    ("(match 1 (1 5))", @dx.MissingCase("i32/T", "_")),
    ("(match 1 (1 5) (1e0 6) (_ 0))", @dx.UnreachablePattern),
    ("(match 0 (-0 5) (0 6) (_ 0))", @dx.UnreachablePattern),
    ("(match 0 (_ 5) (1 0))", @dx.UnreachablePattern),
    ("(match 0 (2147483648 5) (_ 0))", @dx.ExpectedI32),
    ("(match 0 (-2147483649 5) (_ 0))", @dx.ExpectedI32),
    ("(match 0 (0.5 5) (_ 0))", @dx.ExpectedI32),
    ("(match 0 (0 5) (_ false))", @dx.TypeMismatch("i32/T", "bool/T")),
    (
      nested + "(fn f [(v Grid)] i32/T (match v ((Cell (One) _) 1)))",
      @dx.MissingCase("Grid", "Void"),
    ),
    (
      nested +
      "(fn f [(v Grid)] i32/T (match v ((Cell _ _) 1) ((Cell (Zero) _) 2) (_ 3)))",
      @dx.UnreachablePattern,
    ),
    (
      nested +
      "(enum Pair (Both (Outcome i32/T) i32/T)) (fn f [(v Pair)] i32/T (match v ((Both (Ok x) x) 1) (_ 0)))",
      @dx.DuplicateName("x"),
    ),
    (
      nested +
      "(fn f [(v (Maybe (Outcome i32/T)))] i32/T (match v ((None) 0) ((Some (Ok x)) x)))",
      @dx.MissingCase("(Outcome i32/T)", "Err"),
    ),
    (
      nested +
      "(fn f [(v Grid)] i32/T (match v ((Cell (Zero) _) 1) ((Cell _ (Zero)) 2) ((Cell (Zero) (One)) 3) (_ 4)))",
      @dx.UnreachablePattern,
    ),
    (
      nested +
      "(fn f [(v Grid)] i32/T (match v ((Cell (Zero) _) 1) ((Cell (One) _) 2) ((Cell _ _) 3) (_ 4)))",
      @dx.UnreachablePattern,
    ),
    (
      nested +
      "(fn f [(v (Maybe i32/T))] i32/T (match v ((Some (Ok x)) x) (_ 0)))",
      @dx.ExpectedEnum("i32/T"),
    ),
    (
      nested + "(fn f [(v Grid)] i32/T (match v ((Cell (Typo) _) 1) (_ 2)))",
      @dx.UnknownCase("Bit", "Typo"),
    ),
    (
      nested + "(fn f [(v Grid)] i32/T (match v ((Cell (One x) _) 1) (_ 2)))",
      @dx.WrongArity("One", 0),
    ),
    (
      nested +
      "(fn f [(v (Maybe (Outcome bool/T)))] i32/T (match v ((Some (Ok x)) x) (_ 0)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      wildcard + "(fn f [(v Choice)] i32/T (match v (_ 1) ((Second) 2)))",
      @dx.UnreachablePattern,
    ),
    (
      wildcard +
      "(fn f [(v Choice)] i32/T (match v ((First x) x) ((Second) 2) ((Third) 3) (_ 4)))",
      @dx.UnreachablePattern,
    ),
    (
      wildcard + "(fn f [(v Choice)] i32/T (match v ((Second) 2)))",
      @dx.MissingCase("Choice", "First"),
    ),
    (
      wildcard + "(fn f [(v Choice)] i32/T (match v ((Second) 2) (_ false)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      wildcard + "(fn f [(v Choice)] i32/T (match v ((First x) x) (_ x)))",
      @dx.UnknownExpression,
    ),
    (
      "(enum E (A) (B) (C)) (fn f [(x E)] i32/T (match x ((A) (return 1)) ((B) true) (_ 0)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn f [] i64/T (if true (return (i64/literal \"1\")) 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(fn f [] i32/T (do (return 1) (i64/from-i32 false)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(fn f [(a i64/T) (b bool/T)] bool/T b) (fn bad [] bool/T (f (return true) 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn f [(a i64/T) (b i64/T)] i64/T a) (fn bad [] bool/T (f (return true) missing))",
      @dx.UnknownExpression,
    ),
    (
      "(fn (id T) [(x T)] T x) (fn bad [] bool/T (do (id (return true)) false))",
      @dx.CannotInfer("T"),
    ),
    (
      "(fn (pick T) [(x T) (y T)] T x) (fn bad [] bool/T ((pick bool/T) (return true) 2))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn f [(g (-> i64/T bool/T bool/T))] i32/T (apply g (return 1) 3))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn bad [] bool/T (+ (return false) true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(fn bad [] bool/T (+ false (return false)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(fn bad [] bool/T (+ (return true) (+)))", @dx.ExpectedBinaryAdd),
    (
      "(fn bad [] bool/T (f32/min (return true) (f64/literal 1)))",
      @dx.TypeMismatch("f32/T", "f64/T"),
    ),
    (
      "(fn bad [] bool/T (i64/from-bits (return true) missing))",
      @dx.UnknownExpression,
    ),
    (
      "(fn f [] i32/T (and (return 7) true 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(fn f [] i32/T (or false (return 7) missing))", @dx.UnknownExpression),
    (
      "(fn f [(b bool/T)] i32/T (and b (return 7)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(fn f [] i32/T (if (return 7) 0 false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(fn f [] i32/T (while (return 7) 1))",
      @dx.TypeMismatch("unit/T", "i32/T"),
    ),
    ("(trap 1)", @dx.WrongArity("trap", 0)),
    ("(fn trap [] unit/T ())", @dx.InvalidName("trap")),
    ("(fn bad [] f64/T (do (trap) missing))", @dx.UnknownExpression),
    ("(return)", @dx.WrongArity("return", 1)),
    ("(return 1 2)", @dx.WrongArity("return", 1)),
    ("(fn return [] unit/T ())", @dx.InvalidName("return")),
    (
      "(fn bad [] bool/T (do (return 0) true))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn bad [] i32/T (do (apply (lambda [] bool/T (do (return 1) true))) 2))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(fn bad [] i32/T (do (return 1) missing))", @dx.UnknownExpression),
    ("(break)", @dx.OutsideLoop("break")),
    ("(while (do (break) true) ())", @dx.OutsideLoop("break")),
    (
      "(while true (apply (lambda [] unit/T (break))))",
      @dx.OutsideLoop("break"),
    ),
    ("(while true (break 1))", @dx.InvalidLoopLabel),
    ("(fn break [] unit/T ())", @dx.InvalidName("break")),
    ("(while true (do (break) missing))", @dx.UnknownExpression),
    ("(continue)", @dx.OutsideLoop("continue")),
    ("(while (do (continue) true) ())", @dx.OutsideLoop("continue")),
    (
      "(while true (apply (lambda [] unit/T (continue))))",
      @dx.OutsideLoop("continue"),
    ),
    ("(while true (continue 1))", @dx.InvalidLoopLabel),
    ("(fn continue [] unit/T ())", @dx.InvalidName("continue")),
    ("(while true (do (continue) missing))", @dx.UnknownExpression),
    ("(i32/count-leading-zeros)", @dx.WrongArity("i32/count-leading-zeros", 1)),
    ("(i64/count-ones 1 2)", @dx.WrongArity("i64/count-ones", 1)),
    ("(i64/count-trailing-zeros 0)", @dx.TypeMismatch("i64/T", "i32/T")),
    (
      "(fn bad [] bool/T (i32/count-ones -1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(fn i64/count-leading-zeros [] i32/T 0)",
      @dx.InvalidName("i64/count-leading-zeros"),
    ),
    ("(i32/is-zero)", @dx.WrongArity("i32/is-zero", 1)),
    ("(i64/from-i32)", @dx.WrongArity("i64/from-i32", 1)),
    ("(i64/from-i32-unsigned 1 2)", @dx.WrongArity("i64/from-i32-unsigned", 1)),
    ("(i64/from-i32 (i64/literal \"0\"))", @dx.TypeMismatch("i32/T", "i64/T")),
    (
      "(fn bad [] i32/T (i64/from-i32-unsigned -1))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(fn bad [(x i64/T) (y i32/T)] i64/T (i64/add x y))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(fn i64/from-i32 [] i64/T (i64/literal \"0\"))",
      @dx.InvalidName("i64/from-i32"),
    ),
    ("(i64/is-zero 1 2)", @dx.WrongArity("i64/is-zero", 1)),
    ("(i64/is-zero 0)", @dx.TypeMismatch("i64/T", "i32/T")),
    ("(i32/greater-equal 1)", @dx.WrongArity("i32/greater-equal", 2)),
    (
      "(i64/greater-unsigned (i64/literal \"1\") 2)",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    ("(fn f [] i32/T (i32/not-equal 1 2))", @dx.TypeMismatch("i32/T", "bool/T")),
    (
      "(fn i64/less-equal-unsigned [] i32/T 1)",
      @dx.InvalidName("i64/less-equal-unsigned"),
    ),
    ("(fn i32/is-zero [] bool/T true)", @dx.InvalidName("i32/is-zero")),
    (
      "(import std/result) (fn f [] (result/T i32/T bool/T) (result/and-then (variant (result/T i32/T bool/T) Err false) (lambda [(n i32/T)] (result/T i32/T i32/T) (variant (result/T i32/T i32/T) Ok n))))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(import std/result) (fn f [] (result/T i32/T bool/T) (result/map-error (variant (result/T i32/T bool/T) Ok 1) (lambda [(n text/T)] bool/T true)))",
      @dx.TypeMismatch("bool/T", "text/T"),
    ),
    (
      "(import std/result) (fn gather [(xs (array/T (result/T text/T bool/T)))] (result/T (array/T text/T) i32/T) (result/collect xs))",
      @dx.TypeMismatch(
        "(result/T (array/T text/T) i32/T)", "(result/T (array/T text/T) bool/T)",
      ),
    ),
    ("(raise)", @dx.WrongArity("raise", 1)),
    ("(raise 1 2)", @dx.WrongArity("raise", 1)),
    ("(raise 1)", @dx.ExpectedResultReturn("i32/T")),
    (
      "(import std/result) (fn f [] (result/T i32/T bool/T) (raise 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(import std/result) (fn f [] (result/T i32/T bool/T) (raise (apply (lambda [] bool/T (raise true)))))",
      @dx.ExpectedResultReturn("bool/T"),
    ),
    (
      "(enum (result/T A B) (Ok A) (Err B)) (fn f [] (result/T i32/T bool/T) (raise true))",
      @dx.ExpectedResultReturn("(result/T i32/T bool/T)"),
    ),
    ("(fn raise [] unit/T ())", @dx.InvalidName("raise")),
    ("(try-option)", @dx.WrongArity("try-option", 1)),
    ("(fn try-option [] i32/T 0)", @dx.InvalidName("try-option")),
    ("(import std/option) (try-option 1)", @dx.ExpectedOption("i32/T")),
    (
      "(enum (option/T A) (None) (Some A)) (fn f [(v (option/T i32/T))] (option/T i32/T) (try-option v))",
      @dx.ExpectedOption("(option/T i32/T)"),
    ),
    (
      "(import std/option) (fn f [(v (option/T i32/T))] (option/T i32/T) (variant option/T Some (apply (lambda [] i32/T (try-option v)))))",
      @dx.ExpectedOptionReturn("i32/T"),
    ),
    (
      "(import std/option) (fn f [(v (option/T i32/T))] (option/T bool/T) (variant option/T Some (try-option v)))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(try-result)", @dx.WrongArity("try-result", 1)),
    ("(import std/result) (try-result 1)", @dx.ExpectedResult("i32/T")),
    (
      "(import std/result) (try-result (variant (result/T i32/T bool/T) Ok 7))",
      @dx.ExpectedResultReturn("i32/T"),
    ),
    (
      "(import std/result) (fn (bad T) [(r (result/T T bool/T))] (result/T T i32/T) (variant (result/T T i32/T) Ok (try-result r)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(import std/result) (fn f [(r (result/T i32/T bool/T))] (result/T i32/T bool/T) (variant (result/T i32/T bool/T) Ok (apply (lambda [] i32/T (try-result r)))))",
      @dx.ExpectedResultReturn("i32/T"),
    ),
    (
      "(enum (result/T A B) (Err) (Ok)) (fn f [(r (result/T bool/T i32/T))] (result/T bool/T i32/T) (try-result r))",
      @dx.ExpectedResult("(result/T bool/T i32/T)"),
    ),
    ("(fn try-result [] i32/T 0)", @dx.InvalidName("try-result")),
    (
      "(struct Local []) (type/alias Buffer (array/T (-> text/T Local))) (import-fn f \"env\" \"f\" [Buffer] i32/T)",
      @dx.InvalidImport,
    ),
    (
      "(type/alias Flag bool/T) (import-fn f \"env\" \"f\" [] Flag) (fn run [] i32/T (f))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(type/alias Done unit/T) (import-fn f \"env\" \"f\" [Done] unit/T)",
      @dx.InvalidImport,
    ),
    (
      "(import std/pair) (type/alias P (pair/T i64/T unit/T)) (import-values f \"env\" \"f\" [] P)",
      @dx.InvalidImport,
    ),
    (
      "(type/alias Message text/T) (tag t [Message]) (fn bad [] unit/T (throw t 42))",
      @dx.TypeMismatch("text/T", "i32/T"),
    ),
    (
      "(type/alias Flag bool/T) (table t funcref 1) (fn f [] unit/T (table/call t 0 [Flag] unit/T 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(type/alias Flag bool/T) (global x Flag 1)", @dx.InvalidGlobal),
    (
      "(type/alias Flag bool/T) (import-global x \"m\" \"x\" Flag)",
      @dx.InvalidImport,
    ),
    (
      "(type/alias N i32/T) (table t funcref 1) (fn (f N) [] unit/T (table/call t 0 [N] unit/T 7))",
      @dx.InvalidTableCall,
    ),
    ("(import-fn)", @dx.InvalidImport),
    (
      "(import-fn f \"env\" \"f\" [bool/T] i32/T) (fn run [] i32/T (f 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(import-fn f \"env\" \"f\" [] bool/T) (fn run [] bool/T (f true))",
      @dx.WrongArity("f", 0),
    ),
    ("(import-fn f env \"f\" [] i32/T)", @dx.InvalidImport),
    (
      "(import-fn f \"env\" \"f\" [i32/T] i32/T) (fn run [] i32/T (f true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(import-fn f \"env\" \"f\" [] i32/T) (fn run [] i32/T (f 1))",
      @dx.WrongArity("f", 0),
    ),
    (
      "(import-fn f \"env\" \"f\" [] i32/T) (fn f [] i32/T 0)",
      @dx.DuplicateName("f"),
    ),
    (
      "(fn/private f [] i32/T 0) (import-fn f \"\" \"\" [] i32/T)",
      @dx.DuplicateName("f"),
    ),
    (
      "(import-fn f \"m\" \"f\" [i64/T] f32/T) (fn run [] f32/T (f 7))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(import-fn f \"m\" \"f\" [] f32/T) (fn run [] f64/T (f))",
      @dx.TypeMismatch("f64/T", "f32/T"),
    ),
    (
      "(import-fn send \"m\" \"f\" [] unit/T) (fn run [] i32/T (+ 1 (send)))",
      @dx.TypeMismatch("i32/T", "unit/T"),
    ),
    ("(import-fn f \"m\" \"f\" [unit/T] unit/T)", @dx.InvalidImport),
    (
      "(struct (Box T) [(v T)]) (fn run [] (Box bool/T) (new (Box bool/T) 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(struct (Box T) [(v T)]) (fn run [] i32/T (get (new (Box i32/T bool/T) 1) v))",
      @dx.WrongArity("Box", 1),
    ),
    (
      "(struct (Box T) [(v T)]) (fn run [] unit/T (set (new (Box i32/T) 1) v 2))",
      @dx.ImmutableField("(Box i32/T)", "v"),
    ),
    (
      "(struct (Bad T) [(mut value (Bad (array/T T)))])",
      @dx.ExpandingType("Bad"),
    ),
    (
      "(struct (Leaky T) [(hidden Secret)]) (struct/private Secret [])",
      @dx.PrivateTypeInInterface("Secret"),
    ),
    (
      "(struct (Box T) [(v T)]) (fn (grow T) [(v T)] unit/T (grow (new (Box T) v)))",
      @dx.ExpandingType("grow"),
    ),
    (
      "(struct (Box T) [(v T)]) (fn run [] (Box i32/T) (new (Box bool/T) true))",
      @dx.TypeMismatch("(Box i32/T)", "(Box bool/T)"),
    ),
    ("(struct (Box T) [(v T) (mut v i32/T)])", @dx.DuplicateName("v")),
    ("(import-global x \"m\" \"x\" bool/T)", @dx.InvalidImport),
    ("(import-global (mut) \"m\" \"x\" i32/T)", @dx.InvalidImport),
    ("(import-global x m \"x\" i32/T)", @dx.InvalidImport),
    (
      "(import-global x \"m\" \"x\" i32/T) (fn write [] unit/T (global/set x 1))",
      @dx.ImmutableGlobal("x"),
    ),
    (
      "(global x i32/T 0) (import-global x \"m\" \"x\" i32/T)",
      @dx.DuplicateName("x"),
    ),
    (
      "(import-global x \"m\" \"x\" i32/T) (global (mut x) i32/T 0)",
      @dx.DuplicateName("x"),
    ),
    ("(import-table t env \"callbacks\" funcref 0)", @dx.InvalidImport),
    ("(import-table t \"env\" callbacks funcref 0)", @dx.InvalidImport),
    ("(import-table t \"env\" \"callbacks\" externref 0)", @dx.InvalidTable),
    ("(import-table t \"env\" \"callbacks\" funcref 2 1)", @dx.InvalidTable),
    (
      "(table t funcref 0) (import-table t \"env\" \"callbacks\" funcref 0)",
      @dx.DuplicateName("t"),
    ),
    (
      "(table t funcref 0 :init (ref/func missing))",
      @dx.UnknownElementTarget("missing"),
    ),
    (
      "(table t funcref 1 :init (ref/func id)) (fn (id T) [(v T)] T v)",
      @dx.GenericElementTarget("id"),
    ),
    (
      "(import-table t \"env\" \"t\" funcref 1 :init (ref/func f))",
      @dx.InvalidTable,
    ),
    ("(table t funcref 2 1 :init (ref/func f))", @dx.InvalidTable),
    ("(table t funcref 1 :init 42)", @dx.InvalidTable),
    ("(table t externref 1)", @dx.InvalidTable),
    ("(table t funcref)", @dx.InvalidTable),
    ("(table t funcref -1)", @dx.InvalidTable),
    ("(table t funcref 1.5)", @dx.InvalidTable),
    ("(table t funcref 2 1)", @dx.InvalidTable),
    ("(table t funcref 4294967296)", @dx.InvalidTable),
    ("(table t funcref 2147483648 2147483647)", @dx.InvalidTable),
    ("(table t funcref 0) (table t funcref 0)", @dx.DuplicateName("t")),
    ("(export \"t\" (table missing))", @dx.UnknownTable("missing")),
    (
      "(table t funcref 0) (export-values \"wrong\" (table t))",
      @dx.InvalidExport,
    ),
    ("(export \"bad\" (table t 1))", @dx.InvalidExport),
    (
      "(table t funcref 0) (fn e [] i32/T 0) (export \"e\" (table t))",
      @dx.DuplicateExport("e"),
    ),
    (
      "(table t funcref 0) (export \"e\" (table t)) (export \"e\" (table t))",
      @dx.DuplicateExport("e"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call-values t 0 [] i32/T))",
      @dx.InvalidTableCall,
    ),
    (
      "(import std/pair) (table t funcref 0) (fn f [] (pair/T unit/T i32/T) (table/call-values t 0 [] (pair/T unit/T i32/T)))",
      @dx.InvalidTableCall,
    ),
    (
      "(import std/pair) (table t funcref 0) (fn f [] (pair/T i32/T i64/T) (table/call-values t 0 [i64/T] (pair/T i32/T i64/T) 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(import-fn save \"env\" \"save\" [funcref] unit/T) (fn bad [] unit/T (save (lambda [] i32/T 1)))",
      @dx.TypeMismatch("funcref", "(-> i32/T)"),
    ),
    (
      "(import-fn lookup \"env\" \"lookup\" [] funcref) (fn bad [] i32/T (lookup))",
      @dx.TypeMismatch("i32/T", "funcref"),
    ),
    (
      "(memory m 1) (data m (+ 1 (global/get missing)) [])",
      @dx.UnknownGlobal("missing"),
    ),
    (
      "(table t funcref 0) (elements t (+ 0 (global/get g)) []) (global (mut g) i32/T 0)",
      @dx.MutableGlobalInitializer("g"),
    ),
    ("(memory m 1) (data m (* 0 4294967296) [])", @dx.InvalidData),
    (
      "(table t funcref 0) (elements t (- 0 -2147483649) [])",
      @dx.InvalidElements,
    ),
    ("(memory m 1) (data m (+ 1) [])", @dx.InvalidData),
    ("(memory m 1) (data m (i32/div 0 1) [])", @dx.InvalidData),
    (
      "(memory m 1) (data m (global/get missing) [])",
      @dx.UnknownGlobal("missing"),
    ),
    (
      "(table t funcref 0) (elements t (global/get g) []) (global (mut g) i32/T 0)",
      @dx.MutableGlobalInitializer("g"),
    ),
    (
      "(memory m 1) (data m (global/get g) []) (global g i64/T (i64/literal \"0\"))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    ("(table t funcref 0) (elements t (global/get) [])", @dx.InvalidElements),
    ("(memory m 1) (data m (global/get 1) [])", @dx.InvalidData),
    ("(global g i32/T (global/get g))", @dx.UnknownGlobal("g")),
    (
      "(global g i32/T (global/get later)) (global later i32/T 7)",
      @dx.UnknownGlobal("later"),
    ),
    (
      "(import-global (mut src) \"m\" \"src\" i32/T) (global g i32/T (global/get src))",
      @dx.MutableGlobalInitializer("src"),
    ),
    (
      "(global (mut src) i32/T 1) (global g i32/T (global/get src))",
      @dx.MutableGlobalInitializer("src"),
    ),
    (
      "(import-global src \"m\" \"src\" i32/T) (global g f32/T (global/get src))",
      @dx.TypeMismatch("f32/T", "i32/T"),
    ),
    ("(global g i32/T (global/get 0))", @dx.InvalidGlobal),
    ("(global g funcref (ref/null-func 0))", @dx.InvalidGlobal),
    (
      "(global g funcref (ref/func missing))",
      @dx.UnknownElementTarget("missing"),
    ),
    (
      "(global g funcref (ref/func id)) (fn/private (id T) [(x T)] T x)",
      @dx.GenericElementTarget("id"),
    ),
    (
      "(global g funcref (ref/null-func)) (fn f [] unit/T (global/set g (ref/null-func)))",
      @dx.ImmutableGlobal("g"),
    ),
    (
      "(global (mut g) funcref (ref/null-func)) (fn f [] unit/T (global/set g 0))",
      @dx.TypeMismatch("funcref", "i32/T"),
    ),
    ("(ref/func)", @dx.WrongArity("ref/func", 1)),
    ("(ref/func 1)", @dx.UnknownExpression),
    ("(ref/func missing)", @dx.UnknownElementTarget("missing")),
    (
      "(fn/private (id T) [(x T)] T x) (fn take [] funcref (ref/func id))",
      @dx.GenericElementTarget("id"),
    ),
    (
      "(fn (unused T) [(x T)] funcref (ref/func missing))",
      @dx.UnknownElementTarget("missing"),
    ),
    ("(ref/null-func 1)", @dx.WrongArity("ref/null-func", 0)),
    ("(table/fill t 0 0)", @dx.WrongArity("table/fill", 4)),
    ("(table/grow t 0)", @dx.WrongArity("table/grow", 3)),
    ("(table/fill missing 0 (ref/null-func) 0)", @dx.UnknownTable("missing")),
    ("(table/grow 0 (ref/null-func) 0)", @dx.InvalidTable),
    (
      "(table t funcref 0) (fn f [] unit/T (table/fill t true (ref/null-func) 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/fill t (return 42) 0 0))",
      @dx.TypeMismatch("funcref", "i32/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/grow t (return 42) false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(table/set t 0)", @dx.WrongArity("table/set", 3)),
    ("(table/set missing 0 (ref/null-func))", @dx.UnknownTable("missing")),
    ("(table/set 1 0 (ref/null-func))", @dx.InvalidTable),
    (
      "(table t funcref 0) (fn f [] unit/T (table/set t false (ref/null-func)))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/set t (return 0) true))",
      @dx.TypeMismatch("funcref", "bool/T"),
    ),
    ("(table/get missing 0)", @dx.UnknownTable("missing")),
    ("(table/get t)", @dx.WrongArity("table/get", 2)),
    (
      "(table t funcref 0) (fn f [] funcref (table/get t false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(ref/is-null 0)", @dx.ExpectedNullable("i32/T")),
    (
      "(fn f [] funcref (lambda [(x i32/T)] i32/T x))",
      @dx.TypeMismatch("funcref", "(-> i32/T i32/T)"),
    ),
    ("(struct funcref [])", @dx.DuplicateName("funcref")),
    ("(table/call absent 0 [] i32/T)", @dx.UnknownTable("absent")),
    (
      "(table t funcref 1) (fn f [(cb (FnRef bool/T i32/T))] i32/T (table/call t 0 [(FnRef i32/T i32/T)] i32/T cb))",
      @dx.TypeMismatch("(FnRef i32/T i32/T)", "(FnRef bool/T i32/T)"),
    ),
    (
      "(type/alias Step (FnRef i32/T i32/T)) (table t funcref 1) (fn f [] Step (table/call t 0 [] (Nullable Step)))",
      @dx.TypeMismatch("(FnRef i32/T i32/T)", "(Nullable (FnRef i32/T i32/T))"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t 0 [bool/T] i32/T 1))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    (
      "(table t funcref 0) (fn f [] unit/T (table/call t 0 [unit/T] unit/T ()))",
      @dx.InvalidTableCall,
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t 0 [] unit/T))",
      @dx.TypeMismatch("i32/T", "unit/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t false [] i32/T))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t 0 [i64/T] i32/T 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t (return 1) [i64/T] i32/T 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (table/call t 0 [i32/T] i32/T))",
      @dx.WrongArity("table/call", 5),
    ),
    ("(passive-elements s []) (passive-elements s [])", @dx.DuplicateName("s")),
    ("(passive-elements s [missing])", @dx.UnknownElementTarget("missing")),
    ("(elements/drop gone)", @dx.UnknownElements("gone")),
    ("(elements/drop 1)", @dx.InvalidElements),
    (
      "(table t funcref 0) (fn f [] unit/T (table/init t missing 0 0 0))",
      @dx.UnknownElements("missing"),
    ),
    (
      "(table t funcref 0) (passive-elements s []) (fn f [] unit/T (table/init t s 0 true 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(elements missing 0 [])", @dx.UnknownTable("missing")),
    ("(table t funcref 0) (elements t -1 [])", @dx.InvalidElements),
    ("(table t funcref 0) (elements t 4294967296 [])", @dx.InvalidElements),
    ("(table t funcref 0) (elements t 0 [1])", @dx.InvalidElements),
    (
      "(table t funcref 0) (elements t 0 [nope])",
      @dx.UnknownElementTarget("nope"),
    ),
    (
      "(table t funcref 1) (fn/private (id T) [(x T)] T x) (elements t 0 [id])",
      @dx.GenericElementTarget("id"),
    ),
    ("(table/copy t t 0 0)", @dx.WrongArity("table/copy", 5)),
    ("(table/copy 1 t 0 0 0)", @dx.InvalidTable),
    ("(table/copy dst src 0 0 0)", @dx.UnknownTable("dst")),
    (
      "(table dst funcref 0) (fn f [] unit/T (table/copy dst src 0 0 0))",
      @dx.UnknownTable("src"),
    ),
    (
      "(table t funcref 0) (fn f [] i32/T (do (table/copy t t (return 3) 0 false) 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(table/size missing)", @dx.UnknownTable("missing")),
    ("(table/size)", @dx.WrongArity("table/size", 1)),
    ("(table/size 1)", @dx.InvalidTable),
    ("(import-memory heap env \"x\" 0)", @dx.InvalidImport),
    ("(import-memory heap \"env\" 1 0)", @dx.InvalidImport),
    ("(import-memory 3 \"env\" \"x\" 0)", @dx.InvalidImport),
    ("(import-memory heap \"env\" \"x\")", @dx.InvalidMemory),
    ("(import-memory heap \"env\" \"x\" 0 65537)", @dx.InvalidMemory),
    ("(import-memory heap \"env\" \"x\" 2 1)", @dx.InvalidMemory),
    ("(import-memory heap \"env\" \"x\" -1)", @dx.InvalidMemory),
    (
      "(import-memory heap \"env\" \"x\" 0) (memory heap 1)",
      @dx.DuplicateName("heap"),
    ),
    ("(passive-data seed [256])", @dx.InvalidData),
    ("(passive-data seed 1)", @dx.InvalidData),
    ("(passive-data seed []) (passive-data seed [])", @dx.DuplicateName("seed")),
    ("(data/drop unknown)", @dx.UnknownData("unknown")),
    ("(data/drop)", @dx.WrongArity("data/drop", 1)),
    (
      "(memory heap 1) (fn f [] unit/T (memory/init heap bad 0 0 0))",
      @dx.UnknownData("bad"),
    ),
    (
      "(passive-data s []) (fn f [] unit/T (memory/init bad s 0 0 0))",
      @dx.UnknownMemory("bad"),
    ),
    (
      "(memory heap 1) (passive-data s []) (fn f [] i32/T (memory/init heap s (return 1) 0 false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(data other 0 []) (memory heap 1)", @dx.UnknownMemory("other")),
    ("(memory heap 1) (data heap -1 [])", @dx.InvalidData),
    ("(memory heap 1) (data heap 4294967296 [])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0.5 [])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0 [0 256])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0 [1.5])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0 [-1])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0 [true])", @dx.InvalidData),
    ("(memory heap 1) (data heap 0 \"abc\")", @dx.InvalidData),
    ("(memory heap)", @dx.InvalidMemory),
    ("(memory \"heap\" 0)", @dx.InvalidMemory),
    ("(memory heap -1)", @dx.InvalidMemory),
    ("(memory heap 65537)", @dx.InvalidMemory),
    ("(memory heap 0 65537)", @dx.InvalidMemory),
    ("(memory heap 2 1)", @dx.InvalidMemory),
    ("(memory heap 0 0.5)", @dx.InvalidMemory),
    ("(memory heap 0 1 2)", @dx.InvalidMemory),
    ("(memory heap 0) (memory heap 1)", @dx.DuplicateName("heap")),
    (
      "(memory heap 1) (fn f [(p f32/T)] f32/T (memory/load-f32 heap p))",
      @dx.TypeMismatch("i32/T", "f32/T"),
    ),
    (
      "(memory heap 1) (fn f [] unit/T (memory/store-f32 heap 0 (f64/literal 1)))",
      @dx.TypeMismatch("f32/T", "f64/T"),
    ),
    (
      "(memory heap 1) (fn f [(x f32/T)] unit/T (memory/store-f64 heap 0 x))",
      @dx.TypeMismatch("f64/T", "f32/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-f64 heap (return 3) 0))",
      @dx.TypeMismatch("f64/T", "i32/T"),
    ),
    (
      "(memory heap 1) (fn f [] f32/T (memory/load-f64 heap 0))",
      @dx.TypeMismatch("f32/T", "f64/T"),
    ),
    ("(memory/copy unknown unknown 0 1 2)", @dx.UnknownMemory("unknown")),
    ("(memory/fill heap 0 1)", @dx.WrongArity("memory/fill", 4)),
    (
      "(memory heap 1) (fn f [] unit/T (memory/copy heap heap false 0 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/copy heap heap (return 1) false 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/fill heap 0 (return 1) false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(memory/load-i64 heap 0)", @dx.UnknownMemory("heap")),
    ("(memory/store-i64 heap 0)", @dx.WrongArity("memory/store-i64", 3)),
    (
      "(memory heap 1) (fn f [] i64/T (memory/load-i64 heap (i64/from-i32 0)))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory heap 1) (fn f [] unit/T (memory/store-i64 heap (i64/from-i32 0) (i64/from-i32 0)))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory heap 1) (fn f [] unit/T (memory/store-i64 heap 0 0))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-i64 heap (return 3) 0))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/load-i64 heap 0))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    ("(memory/load-i32 heap 1)", @dx.UnknownMemory("heap")),
    ("(memory/store-i32 heap 1)", @dx.WrongArity("memory/store-i32", 3)),
    (
      "(memory heap 1) (fn f [] i32/T (memory/load-i32 heap true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] unit/T (memory/store-i32 heap 0 (i64/from-i32 1)))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-i32 heap (return 2) false))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/load-i16 heap true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-i16 heap (return 1) (i64/from-i32 1)))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory m 1) (fn f [(p i64/T)] i64/T (memory/load-u32-as-i64 m p))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory m 1) (fn f [] unit/T (memory/store-i64-as-i8 m 0 1))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(memory m 1) (fn f [(p i64/T)] v128/T (memory/load-v128 m p))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    (
      "(memory m 1) (fn f [] unit/T (memory/store-v128 m 0 1))",
      @dx.TypeMismatch("v128/T", "i32/T"),
    ),
    ("(memory/load-byte heap 0)", @dx.UnknownMemory("heap")),
    ("(memory/load-byte heap)", @dx.WrongArity("memory/load-byte", 2)),
    ("(memory/store-byte heap 0)", @dx.WrongArity("memory/store-byte", 3)),
    (
      "(memory heap 1) (fn f [] i32/T (memory/load-byte heap true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] unit/T (memory/store-byte heap false 0))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-byte heap (return 0) true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(memory heap 1) (fn f [] i32/T (memory/store-byte heap 0 1))",
      @dx.TypeMismatch("i32/T", "unit/T"),
    ),
    ("(memory/grow heap 1)", @dx.UnknownMemory("heap")),
    (
      "(memory heap 0) (fn f [] i32/T (memory/grow other 1))",
      @dx.UnknownMemory("other"),
    ),
    ("(memory/grow 0 1)", @dx.InvalidMemory),
    ("(memory/grow heap)", @dx.WrongArity("memory/grow", 2)),
    ("(memory/grow heap 1 1)", @dx.WrongArity("memory/grow", 2)),
    (
      "(memory heap 0) (fn f [] i32/T (memory/grow heap true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    ("(memory/size heap)", @dx.UnknownMemory("heap")),
    ("(memory a 0) (fn f [] i32/T (memory/size b))", @dx.UnknownMemory("b")),
    ("(memory/size 0)", @dx.InvalidMemory),
    ("(memory/size)", @dx.WrongArity("memory/size", 1)),
    ("(memory/size a b)", @dx.WrongArity("memory/size", 1)),
    ("(global x)", @dx.InvalidGlobal),
    ("(global x i64/T 7)", @dx.InvalidI64Literal),
    (
      "(global x i64/T (i64/literal \"9223372036854775808\"))",
      @dx.InvalidI64Literal,
    ),
    (
      "(global x i64/T (i64/literal \"-9223372036854775809\"))",
      @dx.InvalidI64Literal,
    ),
    ("(global x i64/T (i64/literal))", @dx.WrongArity("i64/literal", 1)),
    (
      "(import-global (mut x) \"m\" \"x\" i64/T) (fn bad [] unit/T (global/set x 7))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(global x i64/T (i64/literal \"0\")) (fn bad [] i32/T (global/get x))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    ("(global x f32/T (f32/literal 1))", @dx.InvalidF32Literal),
    ("(global x f32/T (f64/literal 1))", @dx.InvalidF32Literal),
    ("(global x f64/T (f64/literal \"1\"))", @dx.ExpectedNumberLiteral),
    ("(global x f64/T (f64/literal 1 2))", @dx.WrongArity("f64/literal", 1)),
    (
      "(import-global (mut x) \"m\" \"x\" f32/T) (fn bad [(v f64/T)] unit/T (global/set x v))",
      @dx.TypeMismatch("f32/T", "f64/T"),
    ),
    ("(global x bool/T true)", @dx.InvalidGlobal),
    ("(global x i32/T false)", @dx.ExpectedI32),
    ("(global x i32/T (+ 1 2147483648))", @dx.ExpectedI32),
    ("(global x i32/T (* 0 (+ 1 (global/get x))))", @dx.UnknownGlobal("x")),
    (
      "(global x i32/T (- (global/get later) 1)) (global later i32/T 9)",
      @dx.UnknownGlobal("later"),
    ),
    (
      "(global (mut x) i32/T 1) (global y i32/T (+ 0 (global/get x)))",
      @dx.MutableGlobalInitializer("x"),
    ),
    (
      "(global x i64/T (i64/literal \"9\")) (global y i32/T (* 0 (global/get x)))",
      @dx.TypeMismatch("i32/T", "i64/T"),
    ),
    ("(global x i64/T (i64/+ 1 (i64/literal \"2\")))", @dx.InvalidGlobal),
    (
      "(global x i32/T 1) (global y i64/T (i64/* (global/get x) (i64/literal \"2\")))",
      @dx.TypeMismatch("i64/T", "i32/T"),
    ),
    (
      "(global x i64/T (i64/- (i64/literal \"1\") (global/get x)))",
      @dx.UnknownGlobal("x"),
    ),
    (
      "(global x i64/T (i64/+ (i64/literal \"9223372036854775808\") (i64/literal \"1\")))",
      @dx.InvalidI64Literal,
    ),
    ("(global x i32/T (+ 1))", @dx.InvalidGlobal),
    ("(global x i32/T (+ 0 (i32/div 4 2)))", @dx.InvalidGlobal),
    ("(global x i32/T 2147483648)", @dx.ExpectedI32),
    ("(global x i32/T 0.5)", @dx.ExpectedI32),
    ("(global x i32/T 1) (global x i32/T 2)", @dx.DuplicateName("x")),
    ("(global/get missing)", @dx.UnknownGlobal("missing")),
    ("(global/get)", @dx.WrongArity("global/get", 1)),
    ("(global/get 1)", @dx.InvalidGlobal),
    (
      "(global x i32/T 1) (fn (bad T) [(v T)] bool/T (global/get x))",
      @dx.TypeMismatch("bool/T", "i32/T"),
    ),
    ("(global (mut) i32/T 1)", @dx.InvalidGlobal),
    ("(global (mut x y) i32/T 1)", @dx.InvalidGlobal),
    ("(global (other x) i32/T 1)", @dx.InvalidGlobal),
    ("(global (mut x) i32/T 1) (global x i32/T 1)", @dx.DuplicateName("x")),
    (
      "(global x i32/T 1) (fn run [] unit/T (global/set x 2))",
      @dx.ImmutableGlobal("x"),
    ),
    (
      "(global (mut x) i32/T 1) (fn (bad T) [(v T)] unit/T (global/set x true))",
      @dx.TypeMismatch("i32/T", "bool/T"),
    ),
    (
      "(global (mut x) i32/T 1) (fn run [] i32/T (global/set x 1))",
      @dx.TypeMismatch("i32/T", "unit/T"),
    ),
    ("(global/set x 2)", @dx.UnknownGlobal("x")),
    ("(global/set x)", @dx.WrongArity("global/set", 2)),
    ("(export \"m\" (memory missing))", @dx.UnknownMemory("missing")),
    (
      "(memory heap 1) (export \"m\" (memory other))",
      @dx.UnknownMemory("other"),
    ),
    ("(memory heap 1) (export \"m\" (memory))", @dx.InvalidExport),
    ("(memory heap 1) (export \"m\" (memory heap heap))", @dx.InvalidExport),
    ("(memory heap 1) (export-values \"m\" (memory heap))", @dx.InvalidExport),
    (
      "(export \"f\" (memory heap)) (memory heap 1) (fn f [] i32/T 0)",
      @dx.DuplicateExport("f"),
    ),
    (
      "(memory heap 1) (global x i32/T 0) (export \"x\" (global x)) (export \"x\" (memory heap))",
      @dx.DuplicateExport("x"),
    ),
    (
      "(memory heap 1) (export \"x\" (memory heap)) (export \"x\" (memory heap))",
      @dx.DuplicateExport("x"),
    ),
    ("(export \"cell\" (global missing))", @dx.UnknownGlobal("missing")),
    ("(export \"cell\" (global))", @dx.InvalidExport),
    (
      "(export \"read\" (global v)) (global v i32/T 1) (fn read [] i32/T 0)",
      @dx.DuplicateExport("read"),
    ),
    (
      "(export \"same\" (global v)) (export \"same\" f) (global v i32/T 1) (fn/private f [] i32/T 2)",
      @dx.DuplicateExport("same"),
    ),
    ("(start)", @dx.InvalidStart),
    ("(start \"boot\")", @dx.InvalidStart),
    ("(start absent)", @dx.UnknownStartTarget("absent")),
    ("(import other) (start boot)", @dx.UnknownStartTarget("boot")),
    ("(start run) (fn run [] i32/T 1)", @dx.InvalidStartSignature("run")),
    (
      "(start run) (fn/private run [(n i32/T)] unit/T ())",
      @dx.InvalidStartSignature("run"),
    ),
    (
      "(start run) (fn/private (run T) [] unit/T ())",
      @dx.InvalidStartSignature("run"),
    ),
    (
      "(import setup) (start second) (fn second [] unit/T ())",
      @dx.DuplicateStart,
    ),
  ]
  for entry in cases {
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
test "cyclic aliases report only the cycle and locate the closing reference" {
  let source =
    #|(type/alias/private (Start X) (A X))
    #|(type/alias/private (A X) (B X))
    #|(type/alias/private (B X) (array/T
    #|  (A X)))
  let path = ["A", "B", "A"]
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
  assert_eq(error, Some(@dx.CyclicTypeAliasAt("", 4, 4, path)))
  let forms = @dx.read(source)
  let form_error = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(form_error, Some(@dx.CyclicTypeAlias(path)))
}

///|
test "alias targets locate omitted and excess arguments at the written name" {
  for
    (target, column, supplied) in [
      ("Names", 4, 0),
      ("(Names)", 5, 0),
      ("(Names i32/T bool/T)", 5, 2),
    ] {
    let source = "(type/alias/private (Names T) (array/T T))\n(type/alias/private More (array/T\n   " +
      target +
      "))"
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
      Some(@dx.TypeAliasArityAt("", 3, column, "Names", 1, supplied)),
    )
  }
}

///|
test "signature alias arity uses the written token before specialization" {
  let prelude = "(type/alias (Items T) (array/T T))\n"
  for
    signature in [
      "(fn (unused T) [(x (array/T\n  (Items i32/T bool/T)))] T (trap))", "(fn make [] (-> i32/T\n  (Items i32/T bool/T)) (trap))",
      "(import-fn read \"m\" \"read\" [(array/T\n  (Items i32/T bool/T))] unit/T)",
      "(trait Read (read [Self] (array/T\n  (Items i32/T bool/T))))", "(fn make [] unit/T (do (lambda [(x\n  (Items i32/T bool/T))] unit/T ()) ()))",
    ] {
    let source = prelude + signature
    let error = try {
      ignore(
        @dx.compile_source_with_loader(source, n => raise @dx.UnknownModule(n)),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.TypeAliasArityAt("", 3, 4, "Items", 1, 2)),
      msg=source,
    )
  }
  ignore(
    @dx.compile_source_with_loader(
      prelude +
      "(fn (identity Items) [(x Items)] Items x) (fn answer [] i32/T (identity 42))",
      n => raise @dx.UnknownModule(n),
    ),
  )
}

///|
test "object safety points at the escaping Self inside an imported signature" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import sample/scoring)", _ => {
        "(trait/object Copy :type T :pack pack\n  (copy [Self] (array/T Self)))"
      }),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.InvalidTraitObjectAt(
        "sample/scoring", 2, 25, "Self is only allowed as the first object method parameter",
      ),
    ),
  )
}

///|
test "file-local object functions stay hidden and repeated modifiers identify the head" {
  let module_source = "(trait/object&private Read :type T :pack pack (current [Self] i32/T))"
  for name in ["c/current", "c/pack"] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import counters :as c) (fn f [] i32/T (" + name + " 3))",
          _ => module_source,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.UnboundNameAt("", 1, 41, name, None)))
  }
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import counters)", _ => {
        "(trait/private&object&private Read :type T :pack pack (current [Self] i32/T))"
      }),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.InvalidTraitObjectAt(
        "counters", 1, 2, "repeated trait modifier 'private'",
      ),
    ),
  )
}

///|
test "object safety identifies the inherited Self in the parent module" {
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import roles/child)", name => {
        match name {
          "roles/child" =>
            "(import roles/base :as b) (trait/object Child :type T :pack pack :extends b/Base)"
          "roles/base" => "(trait Base\n  (copy [Self] (array/T Self)))"
          _ => raise @dx.UnknownModule(name)
        }
      }),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.InvalidTraitObjectAt(
        "roles/base", 2, 25, "Self is only allowed as the first object method parameter",
      ),
    ),
  )
}

///|
test "missing view traits point to the written bound in its source module" {
  for spelling in ["missing", "base/Missing"] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import sample)", name => {
          match name {
            "sample" =>
              "(import lib/base)\n(trait/view T :of " +
              spelling +
              " :pack make)"
            "lib/base" => "(trait Exists (value [Self] i32/T))"
            _ => raise @dx.UnknownModule(name)
          }
        }),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(error, Some(@dx.UnknownTraitAt("sample", 2, 19, spelling)))
  }
}

///|
test "record access points to the unknown field in the owning source file" {
  for
    expression in [
      "(get (s/point)\n    absent)", "(set (s/point)\n    absent 1)",
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import app/client)", name => {
          match name {
            "app/client" =>
              "(import shape :as s)\n(fn oops [] unit/T\n  (do " +
              expression +
              " ()))"
            "shape" =>
              "(struct Point [(mut x i32/T)]) (fn point [] Point (new Point 42))"
            _ => raise @dx.UnknownModule(name)
          }
        }),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.UnknownFieldAt("app/client", 4, 5, "s/Point", "absent", None)),
    )
  }
}

///|
test "named record construction and copying point to the bad field label" {
  for
    (expression, column) in [
      ("(new s/Box {nope 1})", 15),
      ("(new {nope 1})", 9),
      ("(with b {nope 1})", 12),
    ] {
    for is_opaque in [false, true] {
      let error = try {
        ignore(
          @dx.compile_source_with_loader(
            "(import shape :as s)\n(fn bad [(b (s/Box i32/T))] (s/Box i32/T)\n  " +
            expression +
            ")",
            _ => {
              if is_opaque {
                "(struct/opaque (Box A) [(value A)])"
              } else {
                "(struct (Box A) [(value A)])"
              }
            },
          ),
        )
        None
      } catch {
        err => Some(err)
      }
      let expected = if is_opaque {
        @dx.OpaqueRecord("shape/Box")
      } else {
        @dx.UnknownFieldAt("", 3, column, "(s/Box i32/T)", "nope", None)
      }
      assert_eq(error, Some(expected))
    }
  }
}

///|
test "record field binders retain source positions" {
  for
    (declaration, column) in [
      ("(fn bad [({nope n} s/Row)] i32/T n)", 12),
      ("(fn bad [(e E)] i32/T (match e ((Some {nope n}) n)))", 40),
      ("(fn bad [(r s/Row)] i32/T (let {nope n} r n))", 33),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import shape :as s)\n(enum E (Some s/Row))\n" + declaration,
          _ => "(struct Row [(x i32/T)])",
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.UnknownFieldAt("", 3, column, "s/Row", "nope", None)),
    )
  }
}

///|
test "unknown annotation types point to their written spelling" {
  let entry = "(import dep) (dep/run)"
  let session = @dx.CompileSession::new()
  for
    (declaration, column, written) in [
      ("(fn run [(x Missing)] i32/T 0)", 13, "Missing"),
      ("(fn run [] lib/Missing 0)", 12, "lib/Missing"),
      ("(fn (unused T) [(x (array/T (lib/Absent T)))] T x)", 30, "lib/Absent"),
    ] {
    let result = try {
      ignore(
        @dx.compile_source_with_loader(
          entry,
          name => {
            if name == "dep" {
              "(import pkg/lib :as lib)\n" + declaration
            } else {
              "(struct Actual [])"
            }
          },
          session~,
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(result, Some(@dx.UnknownTypeAt("dep", 2, column, written)))
  }
}

///|
test "record initializer diagnostics use the caller's alias and the offending brace or label" {
  let header =
    #|(import shape :as s)
    #|(fn good [] (s/Box i32/T) (new {item 2}))
    #|(fn f [(b (s/Box i32/T)) (item i32/T)] (s/Box i32/T)
  let box = "(s/Box i32/T)"
  for
    (expr, expected) in [
      ("(new {})", @dx.MissingFieldAt("client", 4, 8, box, "item")),
      (
        "(new s/Box {item 1 :item})",
        @dx.DuplicateFieldAt("client", 4, 22, box, "item"),
      ),
      (
        "(new {flag true :flag})",
        @dx.DuplicateFieldAt("client", 4, 19, box, "flag"),
      ),
      (
        "(with b {:item item 2})",
        @dx.DuplicateFieldAt("client", 4, 18, box, "item"),
      ),
      (
        "(let q (new s/Box {flag true}) b)",
        @dx.MissingFieldAt("client", 4, 21, "s/Box", "item"),
      ),
      (
        "(new {item 1 item 2})",
        @dx.DuplicateFieldAt("client", 4, 16, box, "item"),
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader("(import client)", name => {
          match name {
            "client" => header + "\n  " + expr + ")"
            "shape" =>
              "(import std/option) (struct (Box A) [(n i32/T :default 42) (flag (option/T bool/T) :optional) (item A)])"
            _ => raise @dx.UnknownModule(name)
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
test "named record field mismatches follow written labels through defaults and reordering" {
  let box = "(d/Box i32/T)"
  for
    (expr, column, record, label, expected, actual) in [
      ("(new {item 1 n false})", 16, box, "n", "i32/T", "bool/T"),
      ("(new {note true item 1})", 9, box, "note", "i32/T", "bool/T"),
      ("(with b {note 1})", 12, box, "note", "(o/T i32/T)", "i32/T"),
      ("(new {:item})", 9, box, "item", "i32/T", "bool/T"),
      ("(with b {:item})", 12, box, "item", "i32/T", "bool/T"),
      (
        "(let q (new d/Box {item 1 note true}) b)", 29, "d/Box", "note", "i32/T",
        "bool/T",
      ),
      (
        "(let q (new d/Box {note (array/literal _)\n    n true item (array/literal i32/T)}) b)",
        5, "d/Box", "n", "i32/T", "bool/T",
      ),
      (
        "(let q (new d/Batch {items false}) b)", 24, "d/Batch", "items", "(array/T A)",
        "bool/T",
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          "(import client)",
          name => {
            match name {
              "client" =>
                "(import dep :as d) (import std/option :as o)\n(fn f [(b (d/Box i32/T)) (item bool/T)] (d/Box i32/T)\n  " +
                expr +
                ")"
              "dep" =>
                "(import std/option) (struct (Box A) [(n i32/T :default 3) (note (option/T A) :optional) (item A)]) (struct (Batch A) [(items (array/T A))])"
              _ => raise @dx.UnknownModule(name)
            }
          },
          emit_wat=false,
        ),
      )
      None
    } catch {
      e => Some(e)
    }
    assert_eq(
      error,
      Some(
        @dx.FieldTypeAt(
          "client",
          if expr.contains("\n") {
            4
          } else {
            3
          },
          column,
          record,
          label,
          expected,
          actual,
        ),
      ),
      msg=expr,
    )
  }
}

///|
test "try-result error types use the operand location and module imports" {
  let dep =
    #|(import std/result :as r)
    #|(import std/option :as maybe)
    #|(import std/pair :as p)
    #|(fn (forward A) [(x (r/T A (maybe/T bool/T)))] (r/T A (p/T i32/T text/T))
    #|  (variant r/T Ok (try-result x)))
  let error = try {
    ignore(@dx.compile_source_with_loader("(import dep)", _ => dep))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.PropagationErrorTypeAt(
        "dep",
        5,
        31,
        "(p/T i32/T text/T)",
        "(maybe/T bool/T)",
        lambda=false,
      ),
    ),
  )
}

///|
test "try-result error types use the immediate lambda and retain raw mismatch" {
  let source =
    #|(import std/result :as r)
    #|(fn make [(v (r/T i32/T bool/T))] (-> (r/T i32/T text/T))
    #|  (lambda [] (r/T i32/T text/T)
    #|    (variant r/T Ok (try-result v))))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.PropagationErrorTypeAt("", 4, 33, "text/T", "bool/T", lambda=true)),
  )
  let forms = @dx.read(source)
  let raw = try {
    ignore(@dx.compile_wat(forms))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(raw, Some(@dx.TypeMismatch("text/T", "bool/T")))
}

///|
test "raise locates the actual payload without masking nested errors" {
  let source =
    #|(import std/result :as r)
    #|(fn run [] (r/T i32/T text/T)
    #|  (raise false))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 3, 10, "raise", 1, "text/T", "bool/T")),
  )
  let inner = try {
    ignore(
      @dx.compile_source_with_loader(
        source.replace(old="false", new="(+ 1 false)"),
        _ => "",
      ),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    inner,
    Some(@dx.ArgumentTypeAt("", 3, 15, "+", 2, "i32/T", "bool/T")),
  )
}

///|
test "binary operator diagnostics distinguish nested operands from nested results" {
  for
    (expr, column, symbol, position) in [
      ("(+ (+ 1 2) (+ 4 false))", 19, "+", 2),
      ("(+ 42 (= 1 2))", 9, "+", 2),
      ("(+ 1 (i32/* false 2))", 15, "i32/*", 1),
      ("(i32/count-ones false)", 19, "i32/count-ones", 1),
    ] {
    let source = "(fn bad [] i32/T\n  " + expr + ")"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(
        @dx.ArgumentTypeAt("", 2, column, symbol, position, "i32/T", "bool/T"),
      ),
    )
  }
}

///|
test "inferred lambda exits preserve raise and propagation diagnostics" {
  let prefix = "(import std/result :as r)\n(import std/option :as o)\n"
  let cases : Array[(String, @dx.CompileError)] = [
    (
      "(lambda [(bad bool/T)]\n  (if bad (raise (variant o/T None)) (variant r/T Ok 42)))",
      @dx.CannotInferTypeArgumentAt("", 4, 27, "o/T", "Item"),
    ),
    (
      "(lambda [(x (r/T i32/T text/T)) (y (r/T i32/T bool/T))]\n  (do (try-result x) (variant r/T Ok (try-result y))))",
      @dx.PropagationErrorTypeAt("", 4, 50, "text/T", "bool/T", lambda=true),
    ),
    (
      "(lambda [(bad bool/T)]\n  (if bad (raise 1) (if bad (raise false) (variant r/T Ok 42))))",
      @dx.ArgumentTypeAt("", 4, 36, "raise", 1, "i32/T", "bool/T"),
    ),
    (
      "(lambda [(bad bool/T)]\n  (if bad (raise (variant _ Some 1)) (variant r/T Ok 42)))",
      @dx.CannotInferTypeArgumentAt("", 4, 47, "r/T", "E"),
    ),
    (
      "(lambda [(bad bool/T)]\n  (let v (if bad (raise \"stop\") (variant r/T Ok 42)) (variant (r/T i32/T text/T) Ok 1)))",
      @dx.CannotInferTypeArgumentAt("", 4, 42, "r/T", "E"),
    ),
    (
      "(lambda [(bad bool/T)] (if bad (raise 1) (raise 2)))",
      @dx.CannotInferLambdaResultAt("", 3, 50),
    ),
    (
      "(lambda [(bad bool/T)]\n  (if bad (raise false) (variant (r/T i32/T text/T) Ok 42)))",
      @dx.ArgumentTypeAt("", 4, 18, "raise", 1, "text/T", "bool/T"),
    ),
    (
      "(lambda [(bad bool/T)]\n  (if bad (raise 1) 42))",
      @dx.PropagationReturnAt("", 4, 12, "raise", "r/T", "i32/T"),
    ),
    (
      "(lambda [(v (r/T i32/T bool/T))]\n  (let n (try-result v) (variant (r/T i32/T text/T) Ok n)))",
      @dx.PropagationErrorTypeAt("", 4, 22, "text/T", "bool/T", lambda=true),
    ),
    (
      "(lambda [(v (o/T i32/T))]\n  (let n (try-option v) n))",
      @dx.PropagationReturnAt("", 4, 11, "try-option", "o/T", "i32/T"),
    ),
  ]
  for (body, expected) in cases {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(
          prefix + "(fn main [] unit/T (let f " + body + " ()))",
          _ => "",
        ),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "partial callback results retain the error slot and locate a conflicting variant payload" {
  let source =
    #|(import std/result :as r)
    #|(fn run [(x (r/T i32/T text/T))] (r/T bool/T text/T)
    #|  (let changed (r/and-then x
    #|    (lambda [n] (variant r/T Err false)))
    #|    changed))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.ArgumentTypeAt("", 4, 34, "Err", 1, "text/T", "bool/T")),
  )
}

///|
test "sibling callbacks retain the original missing and conflicting result locations" {
  let prefix =
    #|(import std/result :as r)
    #|(fn (choose A E) [(first (-> i32/T (r/T A E))) (second (-> i32/T (r/T A E))) (ok bool/T)] (r/T A E)
    #|  (if ok (first 42) (second 0)))
    #|(fn run [(ok bool/T)] (r/T i32/T text/T)
    #|  (let changed (choose (lambda [n] (variant r/T Ok n))
  let cases : Array[(String, @dx.CompileError)] = [
    ("0", @dx.CannotInferTypeArgumentAt("", 5, 45, "r/T", "E")),
    ("false", @dx.ArgumentTypeAt("", 6, 33, "Ok", 1, "i32/T", "bool/T")),
  ]
  for (payload, expected) in cases {
    let source = prefix +
      "\n    (lambda [n] (variant r/T Ok " +
      payload +
      ")) ok) changed))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "callback fields preserve named constructor order in result diagnostics" {
  let prefix =
    #|(import std/result :as r)
    #|(struct (Cases A E) [(ok (-> i32/T (r/T A E))) (bad (-> text/T (r/T A E)))])
    #|(fn run [] unit/T
    #|  (let cases (new Cases {
    #|    bad (lambda [s] (variant r/T Err s))
  let cases : Array[(String, @dx.CompileError)] = [
    ("\"also\"", @dx.CannotInferTypeArgumentAt("", 5, 30, "r/T", "Item")),
    ("n", @dx.ArgumentTypeAt("", 6, 37, "Err", 1, "text/T", "i32/T")),
  ]
  for (payload, expected) in cases {
    let source = prefix +
      "\n    ok (lambda [n] (variant r/T Err " +
      payload +
      "))}) ()))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "array callbacks keep independent holes and locate conflicting parameters and payloads" {
  let prefix =
    #|(import std/result :as r)
    #|(fn run [] unit/T
    #|  (let actions (array/literal (-> i32/T (r/T _ _))
    #|    (lambda [n] (variant r/T Ok n))
  let cases : Array[(String, @dx.CompileError)] = [
    (
      "[n] (variant r/T Ok 42)",
      @dx.CannotInferTypeArgumentAt("", 4, 26, "r/T", "E"),
    ),
    (
      "[n] (variant r/T Ok false)",
      @dx.ArgumentTypeAt("", 5, 33, "Ok", 1, "i32/T", "bool/T"),
    ),
    (
      "[(n bool/T)] (variant r/T Err \"bad\")",
      @dx.ArrayElementTypeAt(
        "", 5, 5, 2, "(-> i32/T (r/T i32/T text/T))", "(-> bool/T (r/T i32/T text/T))",
      ),
    ),
  ]
  for (body, expected) in cases {
    let source = prefix + "\n    (lambda " + body + ")) ()))"
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected))
  }
}

///|
test "discard parameters do not introduce names or labels and retain argument checks" {
  let prefix = "(fn keep [(_ i32/T) (x i32/T)] i32/T x)\n"
  let cases : Array[(String, @dx.CompileError)] = [
    ("(fn run [(_ i32/T)] i32/T _)", @dx.UnboundNameAt("", 2, 27, "_", None)),
    (
      "(fn run [(_ i32/T)] (-> i32/T) (lambda [] _))",
      @dx.UnboundNameAt("", 2, 43, "_", None),
    ),
    ("(fn run [] i32/T (let _ 42 _))", @dx.UnboundNameAt("", 2, 28, "_", None)),
    (
      "(fn run [] i32/T (let f (lambda [(_ i32/T)] _) (f 42)))",
      @dx.UnboundNameAt("", 2, 45, "_", None),
    ),
    (
      "(fn run [] i32/T (keep :_ 1 :x 2))",
      @dx.ArgumentLabelAt("", 2, 24, "keep", "unknown argument label :_"),
    ),
    (
      "(fn run [] i32/T (keep :x 2))",
      @dx.ArgumentLabelAt("", 2, 24, "keep", "missing required argument 1"),
    ),
    (
      "(fn run [] i32/T (keep false :x 2))",
      @dx.ArgumentTypeAt("", 2, 24, "keep", 1, "i32/T", "bool/T"),
    ),
    (
      "(fn run [] i32/T (keep 42))",
      @dx.CallArityAt("", 2, 19, "keep", 2, 1, type_arguments=false),
    ),
    (
      "(fn run [(x i32/T) (x bool/T)] i32/T x)",
      @dx.DuplicateBindingAt("", 2, 21, "x"),
    ),
    (
      "(fn run [] unit/T (let f (lambda [(x i32/T) (x bool/T)] x) ()))",
      @dx.DuplicateBindingAt("", 2, 46, "x"),
    ),
  ]
  for (body, expected) in cases {
    let error = try {
      ignore(@dx.compile_source_with_loader(prefix + body, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(expected), msg=body)
  }
}

///|
test "ambiguous lambda parameters locate the written binder in the defining module" {
  for
    (binder, label) in [
      ("x", "x"),
      ("_", "_"),
      ("[left right]", "pair parameter"),
      ("{:value}", "record parameter"),
    ] {
    let dependency =
      #|(fn visit [] unit/T
      #|  (do
      #|    (lambda [(x i32/T)] x)
      #|    (lambda [(first i32/T) ; skip this comment
      $|      \{binder}] ())
      #|    ()))
    let error = try {
      ignore(@dx.compile_source_with_loader("(import helper)", _ => dependency))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.CannotInferLambdaParameterAt("helper", 5, 7, label)),
    )
    let forms = @dx.read(dependency)
    let plain = try {
      ignore(@dx.compile_wat(forms))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(plain, Some(@dx.CannotInfer(label)))
  }
}

///|
test "ambiguous lambda results locate the inner body" {
  let source =
    #|(fn run [] unit/T
    #|  (let f (lambda [(x i32/T)]
    #|    (lambda []
    #|      (trap))) ()))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.CannotInferLambdaResultAt("", 4, 7)))
}

///|
test "ambiguous lambda parameters count the written list head and Unicode columns" {
  let source =
    #|(fn run [] unit/T
    #|  (do "🌱" (lambda (list (_ i32/T) x) x) ()))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.CannotInferLambdaParameterAt("", 2, 35, "x")))
}

///|
test "lambda signature arity points to the parameter list even with explicit results" {
  for
    (params, count) in [
      ("[]", 0),
      ("[x y]", 2),
      ("(list (x i32/T) (_ bool/T))", 2),
    ] {
    let source =
      #|(fn make [] (-> i32/T i32/T)
      #|  (lambda
      $|    \{params} i32/T 42))
    let error = try {
      ignore(@dx.compile_source_with_loader(source, _ => ""))
      None
    } catch {
      err => Some(err)
    }
    assert_eq(error, Some(@dx.LambdaArityAt("", 3, 5, 1, count)))
  }
}

///|
test "lambda signature annotation follows the entire pattern and preserves module aliases" {
  let helper =
    #|(import std/pair :as p)
    #|(fn run [(f (-> bool/T (p/T i32/T i32/T) i32/T))] i32/T 42)
    #|(fn demo [] i32/T
    #|  (run (lambda (list _ ([x y] ; skip
    #|    (p/T bool/T i32/T))) y)))
  let error = try {
    ignore(
      @dx.compile_source_with_loader("(import helper)", name => {
        if name == "helper" {
          helper
        } else {
          "(struct (T A B) [(left A) (right B)])"
        }
      }),
    )
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(
      @dx.LambdaParameterTypeAt(
        "helper", 5, 5, 2, "(p/T i32/T i32/T)", "(p/T bool/T i32/T)",
      ),
    ),
  )
}

///|
test "lambda signature local annotation checks a discarded parameter" {
  let source =
    #|(fn run [] unit/T
    #|  (let (f (-> i32/T i32/T))
    #|    (lambda [(_ bool/T)] 42)
    #|    ()))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(
    error,
    Some(@dx.LambdaParameterTypeAt("", 3, 17, 1, "i32/T", "bool/T")),
  )
}

///|
test "lambda signature checks the explicit result before the body" {
  let source =
    #|(fn make [] (-> i32/T i32/T)
    #|  (lambda [n]
    #|    bool/T true))
  let error = try {
    ignore(@dx.compile_source_with_loader(source, _ => ""))
    None
  } catch {
    err => Some(err)
  }
  assert_eq(error, Some(@dx.LambdaResultTypeAt("", 3, 5, "i32/T", "bool/T")))
}

///|
test "local suggestions respect lexical scope and Unicode edits" {
  for
    (prefix, token, suffix, suggestion) in [
      ("(fn f [(count i32/T)] i32/T", "coutn", ")", Some("count")),
      ("(fn f [(count i32/T)] i32/T", "cont", ")", Some("count")),
      ("(fn f [(count i32/T)] i32/T", "counts", ")", Some("count")),
      ("(fn f [(count i32/T)] i32/T", "cound", ")", Some("count")),
      ("(fn f [(count i32/T)] i32/T", "cxxnt", ")", None),
      ("(fn f [(count i32/T) (court i32/T)] i32/T", "coust", ")", None),
      ("(fn f [(a𐐀b i32/T)] i32/T", "a🙂b", ")", Some("a𐐀b")),
      ("(fn f [(ab🙂c i32/T)] i32/T", "abc", ")", Some("ab🙂c")),
      ("(fn f [(ab i32/T)] i32/T", "ax", ")", None),
      ("(fn f [(_ i32/T)] i32/T", "_", ")", None),
      ("(fn f [] i32/T (do (let count 1 count)", "cont", "))", None),
      ("(fn f [] i32/T (let/* [(total 1) (count", "cont", ")] count))", None),
      (
        "(fn f [] i32/T (let/* [(total 1) (count",
        "ttoal",
        ")] count))",
        Some("total"),
      ),
      (
        "(fn f [(count i32/T)] (-> i32/T) (lambda []",
        "cont",
        "))",
        Some("count"),
      ),
      (
        "(fn f [(count i32/T)] (-> i32/T i32/T) (lambda [count]",
        "cont",
        "))",
        Some("count"),
      ),
      ("(fn f [(count (FnRef i32/T))] i32/T (", "cont", "))", Some("count")),
      ("(fn f [(count (-> i32/T))] i32/T ((", "cont", " i32/T)))", None),
      (
        "(fn (id A) [(x A)] A x) (fn f [] i32/T (let identity id ((",
        "identty",
        " i32/T) 42)))",
        Some("identity"),
      ),
      ("(fn f [(count (-> i32/T))] i32/T (", "cont", "))", Some("count")),
      (
        "(fn f [(count (-> i32/T))] (-> i32/T i32/T) (lambda [count] (",
        "cont",
        ")))",
        None,
      ),
    ] {
    let error = try {
      ignore(
        @dx.compile_source_with_loader(prefix + "\n  " + token + suffix, name => {
          raise @dx.UnknownModule(name)
        }),
      )
      None
    } catch {
      err => Some(err)
    }
    assert_eq(
      error,
      Some(@dx.UnboundNameAt("", 2, 3, token, suggestion)),
      msg=prefix + token,
    )
  }
}

///|
test "record field suggestions follow access mode, visibility and supplied labels" {
  for
    (before, token, after, suggestion) in [
      ("(get box", "coust", ")", None),
      ("(set box", "coust", " 1)", Some("count")),
      ("(set box", "cort", " 1)", None),
      ("(get box", "cort", ")", Some("court")),
      ("(get box", "na🙂e", ")", Some("name")),
      ("(get box", "cot", ")", None),
      ("(new (s/Box i32/T) {", "coust", " 1 court 2 name 3})", Some("count")),
      ("(new (s/Box i32/T) {court 1", "cort", " 2 name 3})", None),
      ("(with box {", "coust", " 1 count 2})", Some("court")),
      ("(with box {", ":cort", " court 1})", None),
      ("(let {:court", "coust", " n} box n)", Some("count")),
      ("(let {", ":cort", "} box 0)", Some("court")),
    ] {
    let source = "(import shape :as s)\n(fn f [(box (s/Box i32/T))] unit/T (do " +
      before +
      "\n  " +
      token +
      after +
      " ()))"
    for is_opaque in [false, true] {
      let error = try {
        ignore(
          @dx.compile_source_with_loader(source, _ => {
            let kind = if is_opaque { "struct/opaque" } else { "struct" }
            "(" + kind + " (Box A) [(mut count A) (court A) (name A)])"
          }),
        )
        None
      } catch {
        err => Some(err)
      }
      let label = if token.has_prefix(":") {
        token[1:].to_owned()
      } else {
        token
      }
      let expected = if is_opaque {
        @dx.OpaqueRecord("shape/Box")
      } else {
        @dx.UnknownFieldAt("", 3, 3, "(s/Box i32/T)", label, suggestion)
      }
      assert_eq(error, Some(expected), msg=source)
    }
  }
}

///|
test "enum case suggestions use the visible owner for construction and patterns" {
  let applied = "(d/T i32/T)"
  for
    (before, token, after, owner, suggestion) in [
      (
        "(fn make [] (d/T i32/T) (variant _",
        "Itme",
        " 1))",
        applied,
        Some("Item"),
      ),
      (
        "(fn make [] unit/T (let x (variant d/T",
        "Itme",
        " 1) ()))",
        "d/T",
        Some("Item"),
      ),
      (
        "(fn make [] unit/T (let x (variant/fn d/T",
        "Itme",
        ") ()))",
        "d/T",
        Some("Item"),
      ),
      (
        "(fn make [] (-> i32/T (d/T i32/T)) (variant/fn _",
        "Itme",
        "))",
        applied,
        Some("Item"),
      ),
      ("(fn make [] (d/T i32/T) (variant _", "Coust", "))", applied, None),
      (
        "(fn make [] (d/T i32/T) (variant _",
        "R🙂ady",
        "))",
        applied,
        Some("Ready"),
      ),
      (
        "(fn read [(v Wrap)] i32/T (match v ((Box (",
        "Itme",
        " x)) x) (_ 0)))",
        applied,
        Some("Item"),
      ),
      (
        "(fn read [(v (d/T i32/T))] i32/T (match v ((:or (Count) (",
        "Raedy",
        ")) 1) (_ 0)))",
        applied,
        Some("Ready"),
      ),
    ] {
    let source = "(import data :as d) (enum Wrap (Box (d/T i32/T)) (Time))\n" +
      before +
      "\n  " +
      token +
      after
    for is_opaque in [false, true] {
      let error = try {
        ignore(
          @dx.compile_source_with_loader(source, _ => {
            let kind = if is_opaque { "enum/opaque" } else { "enum" }
            "(" + kind + " (T A) (Item A) (Count) (Court) (Ready))"
          }),
        )
        None
      } catch {
        err => Some(err)
      }
      let expected = if is_opaque {
        @dx.OpaqueEnum("data/T")
      } else {
        @dx.UnknownCaseAt("", 3, 3, owner, token, suggestion)
      }
      assert_eq(error, Some(expected), msg=source)
    }
  }
}
