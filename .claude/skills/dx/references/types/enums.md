# Enums and matching

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Start with [constructors and matching](match.md) for the syntax of `enum`, `variant` and `match`.

An unannotated `match` can infer an enum result from its arms.
With `std/option` imported as `o` and `std/result` as `r`, this expression has type `(r/T i32/T bool/T)` when `item` has type `(o/T i32/T)`.

```dx
(match item
  ((Some n) :when (< 0 n) (variant r/T Ok n))
  ((Some _) (variant r/T Err true))
  ((None) (variant r/T Err false)))
```

For zero or a negative value, the guard falls through and the second arm returns `Err true`.
The result context extends into nested `if` and `match` arms and the last expression of a `let` or `do`.
If every arm returns `(variant o/T None)`, supply the element type through an annotation.

Generic functions returning enums participate in the same inference.
Given `(fn (absent T) [] (o/T T) (variant o/T None))`, the expression `(if flag (absent) (variant o/T Some 42))` has type `(o/T i32/T)`.
Two calls returning the same result enum can supply complementary type arguments through their operands, even when a function declares its result through a type alias that reorders the arguments.
Calls in `select` still evaluate both candidates.
If neither arm supplies the missing argument, the compiler reports it at the call site.

A later argument of a generic function can also supply missing type arguments for an earlier constructor or factory call.
Given `choose` with parameters `(o/T T)` and `(o/T T)`, both `(choose (absent) (variant o/T Some 42))` and `(choose (variant o/T None) (variant o/T Some 42))` infer `T` as `i32/T`.
The checker uses the parameter types at each position, so a plain `T` parameter can also supply the element type of an earlier `(o/T T)`.
At runtime the arguments evaluate left to right.

The same call can supply types for bare lambda parameters.
For example, with `invoke` taking `(-> T U)` and `T`, `(invoke (lambda [x] (+ x 1)) 41)` returns 42.
A pair argument can supply the types for a destructured lambda parameter.
In `(compose g f x)` where the body computes `(g (f x))`, the type of `x` can determine the input of a lambda passed as `f`, and its result can determine the input of a lambda passed as `g`.
If a bare parameter’s type remains unknown, annotate it, for example `(lambda [(x i32/T)] (+ x 1))`.

In `(let (step (-> _ i32/T)) (lambda [x] (+ x 1)) (step (step 40)))`, the innermost call supplies the missing input type.
Both calls use the same signature and the expression evaluates to 42.
An argument that always exits, such as `(trap)`, supplies no input type.

A named generic function can use this context too.
If `h/id` is an imported identity function, `(let n (invoke h/id 42) n)` specializes it to `(-> i32/T i32/T)`.
A captured or local binding named `id` remains the value of an unqualified `id`.
If no operand determines the specialization, the diagnostic names the unresolved type parameter at the callback’s use site.
Trait requirements are checked at that site as well.

A constructor can likewise infer a callback from another field.
For a generic `Mapper` record with fields `(callback (-> A B))` and `(seed A)`, write `(new Mapper (lambda [x] (+ x 1)) 41)` or `(new Mapper h/id 42)`.
An enum case with the same payload types uses the same rule.
All fields evaluate in source order, and creating a record or variant containing a callback leaves its body to run when called.

Later fields can also determine missing arguments of a generic factory or nested constructor.
With fields `(previous (o/T T))` and `(item T)`, both `(new Seed (absent) 42)` and `(new Seed (variant o/T None) 42)` infer `(Seed i32/T)`.
The same rule applies to enum payloads.
The factory’s trait bounds and the nested constructor’s field types are checked against the inferred type.

An enum without payloads can [derive `enum/Values`](../standard-library/defaults.md#enumerating-cases) to list every case in declaration order.

With `std/order` and `std/equal` imported, an enum can use `:derive [equal/Eq order/Ord]`.
Constructor declaration order determines the ordering between different constructors.
Within the same constructor, comparison visits payloads in source order and stops on the first `Less` or `Greater`.
Matching nullary constructors compare `Equal`.
Generic enums infer bounds from payloads, including recursive ones.
For example, `option/T` orders `None` before every `Some`, and `result/T` orders `Ok` before every `Err`.

Import `std/hash` and `std/equal` to use `:derive [equal/Eq hash/Hash]` on an enum.
The initial hash is the constructor’s zero-based index in declaration order.
Each payload contributes its own hash using the same wrapping multiply-by-31 and addition as record fields.
Different constructors can still collide, and maps use equality to distinguish their keys.
A parameter used only as a phantom acquires no hash bound.
Every stored payload must support hashing.

An enum can derive `equal/Eq` inside its defining module.
For example, after `(import std/equal :as e)`, write `(enum (Reply A) (Waiting) (Received A A) :derive [e/Eq])`.
Different constructors compare unequal.
Matching constructors compare each payload through its own equality implementation, in declaration order, stopping at the first difference.
A matching constructor with zero payloads compares equal.
Recursive, private and opaque enums follow the same rules.
The compiler infers bounds across all constructors, including in unused generic declarations.
A missing implementation for the second payload of `Received` is reported as `Received[2]`.

Match a record directly with `(match flags ({active true value v} v) ({active false} fallback))`.
The subject runs once.
Coverage, guards and alternative patterns follow the same rules as for record payloads.
Outside the module defining an opaque record a wildcard arm can match the whole value; projecting its fields requires the owner.

An enum constructor pattern can bind fields of a record payload.
For example, `((Some {count n}) :when (> n 0) n)` binds the current count and runs the body when it is positive.
An unguarded `((Some {}) body)` covers every `Some` containing that record.
A field can bind a name, use `_`, or test a pattern for its declared type.
For example, `{kind (:or (I32) (I64))}` matches either integer kind.
Pair and record fields can themselves be destructured.
Visibility and duplicate-name checks match those for `let`.
A guard and its body observe the same bound values, including object identity if the guard replaces a mutable reference field.
A failed guard leaves subsequent arms free to inspect the updated record.

To test a boolean field, write arms such as `((Some {active true}) 1)` and `((Some {active false}) 0)`.
Unlisted fields can take either value.
Coverage compares fields in declaration order, so reordering two tests in braces yields the same pattern.
An uncovered combination is printed as a record pattern, including the relevant field names.
For an enum field, `{kind (Data false _)}` matches the constructor and its first payload while leaving the second payload unrestricted.
Keep the parentheses even for a constructor without payloads, since `{kind Empty}` binds a variable named `Empty` and `{kind (Empty)}` tests the constructor.
A failed guard may change mutable fields reachable through the matched record.
When checking subsequent arms the compiler allows for those changes, even if the guard happened to leave the field alone.

Use `(:or (North) (South))` to share an enum match arm.
The self-hosted compiler accepts adjacent groups such as `(:or (:or 1 2) (:or 3 4))`.
This matches the same values in the same order as `(:or 1 2 3 4)`.
Each group needs at least two choices and all choices share the arm's bindings and guard.
An enum payload can also contain its own alternatives.
For example, `((Numeric (:or (I32) (I64))) true)` recognizes two numeric kinds.
In `(Pair (:or (Left x) (Right x)) (:or (Left y) (Right y)))`, each field selects its binding independently.
Alternatives may use the same outer constructor.
Alternatives can inspect payloads recursively.
In `(:or (Left (Number x)) (Right true (Number x)))`, the arm receives `x` only when the nested value is a `Number` and the other listed tests pass.
Every alternative must bind the same names with the same types.
Bindings can come from different field positions.
An unguarded arm covers the union of the listed patterns.
The first matching alternative supplies the bindings.
For example, if both flags are true in `(:or (Entry true x _ _) (Entry _ _ true x))`, the guard and body receive the second field.
A false guard continues to the next arm without retrying later alternatives.
A fully covered alternative is rejected even in a guarded arm.
The scrutinee is evaluated once.

```lisp
(enum IntList (Nil) (Cons i32/T IntList))
(fn sum [(xs IntList)] i32/T
  (match xs
    ((Nil) 0)
    ((Cons head tail) (+ head (sum tail)))))
```
