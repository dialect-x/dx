# Storing callbacks in records and enums

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A record can keep a callback for later use.
The checker can follow an immutable field through an early return in a guard, even when the other path constructs a different record.
A lambda that only forwards the arguments to a captured function can defer that call until the field is invoked.
Code that runs before the record is returned still contributes to the factory's effects.

For a fixed permission list, put the bound on the field and supply its value explicitly.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (-> i32/T :effects [read]))])

(fn/private make [(offset i32/T)] Hooks :effects []
  (new Hooks (lambda [] (+ offset (read)))))

(fn/private invoke [(hooks Hooks)] i32/T :effects [read]
  (let {run f} hooks (f)))

(fn run [] i32/T :effects [read]
  (invoke (make 1)))
```

Here `make` captures the offset and `invoke` needs permission to call `read`.
Writing `(apply (get hooks run))` has the same requirement.
Replacing the field with `(with hooks {run read})` checks the new value even if nobody invokes it.
Keep records with checked fields inside dX and export an entry point such as `run`.

For a hook that may be absent, wrap its callback type in one or more standard options.
The following initializer checks the guard immediately and saves the call to `read` for later.

```dx
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(import/fn enabled "env" "enabled" [] bool/T)

(struct Settings [(hook (o/T (o/T (-> i32/T :effects [read]))))])

(fn/private configure [(flag bool/T)] Settings :effects [enabled]
  (new Settings
    (match flag
      (true :when (enabled) (variant _ Some (variant _ Some (lambda [] (read)))))
      (_ (variant _ None)))))
```

With a single option layer, `:optional` lets the caller omit the field.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(run (option/T (-> i32/T :effects [read])) :optional)])

(fn/private invoke [(hooks Hooks)] i32/T :effects [read]
  (match (get hooks run)
    ((Some f) (f))
    ((None) 0)))

(fn run [] i32/T :effects [read]
  (let/* [
    (empty (new Hooks {}))
    (active (new Hooks {run read}))
    (cleared (with active {run (variant _ None)}))]
    (+ (invoke empty) (+ (invoke active) (invoke cleared)))))
```

Here named construction wraps `read` in `Some`.
Use `:default (variant _ None)` instead of `:optional` to accept a full option by name.
A positional initializer or a replacement in `with` always takes the full option.
The checker verifies the callback even if the field is cleared before its first use.

Declare a mutable field when existing references should see a new hook.

```dx
(import/fn read "env" "read" [] i32/T)

(struct Hooks [(mut run (-> i32/T :effects [read]))])

(fn/private install [(hooks Hooks) (offset i32/T)] unit/T :effects []
  (set hooks run (lambda [] (+ offset (read)))))

(fn run [] i32/T :effects [read]
  (let hooks (new Hooks (lambda [] 0))
    (do
      (install hooks 3)
      (apply (get hooks run)))))
```

Here `install` stores a closure without calling the host.
Every assignment must satisfy the field’s bound, including writes through another reference.
An expression that calls the host to compute the receiver or replacement needs permission at the write site.
For an optional field, assign `(variant _ Some callback)` or clear it with `(variant _ None)`.
A local that already holds the previous callback keeps it after assignment.

A record field or enum payload can store a standard result with independent callback bounds in one or both cases.
The bound survives field reads, pattern matching and error propagation.
Choosing a callback requires permission for the setup calls at the write site.
Invoking the stored callback later requires its declared permissions.
This applies to a direct lambda, a lambda inside consecutive standard options and a lambda in either standard result case.
Conditions, match subjects, guards, binding initializers and earlier expressions in a `do` run at the write site.
The bound still applies when the caller discards the record or enum.

```dx
(import std/result :as r)

(type/alias Lookup (r/T i32/T (-> i32/T :effects [])))
(struct Cache [(mut entry Lookup)])
(enum Event (Loaded Lookup))

(fn/private resolve [(event Event)] i32/T :effects []
  (match event
    ((Loaded (Ok n)) n)
    ((Loaded (Err fallback)) (fallback))))

(test "a cached fallback survives a write through an alias"
  (let/* [
    (cache (new Cache (variant _ Ok 5)))
    (alias cache)
    (before (variant Event Loaded (get cache entry)))
    (_ (set alias entry (variant _ Err (lambda [] 42))))
    (after (variant Event Loaded (get cache entry)))]
    (and (= (resolve before) 5) (= (resolve after) 42))))
```

An enum can store a callback in one case and have no callback in another.
Declare the bound on the payload that carries it.

```dx
(import/fn read "env" "read" [] i32/T)

(enum Event
  (Run i32/T (-> i32/T :effects [read]))
  (Idle))

(fn/private make [(k (-> i32/T (-> i32/T :effects [read]) Event))] Event
  (k 3 read))

(fn/private handle [(event Event)] i32/T :effects [read]
  (match event
    ((Run offset f) (+ offset (f)))
    ((Idle) 0)))

(fn run [] i32/T :effects [read]
  (handle (make (variant/fn Event Run))))
```

Here the second payload of `Run` may call `read`.
The helper `make` must check what it supplies to the constructor.
For direct construction, write `(variant Event Run 3 read)` or `(apply (variant/fn Event Run) 3 read)`.
The checker verifies the payload even if the program never calls `handle`.
You can also use a `FnRef` or wrap either callback in consecutive `option/T` layers.
Keep these enums inside dX and expose entry points that take and return ordinary values.

A local constructor alias checks each supplied callback at its call site.
The first payload can have a different type on each call while the second retains the same permission list.

```dx
(import/fn read "env" "read" [] i32/T)

(enum (Event A) (Run A (-> i32/T :effects [read])))

(fn run [] i32/T :effects [read]
  (let/* [
    (make (variant/fn Event Run))
    (alias make)
    (_ (make true (lambda [] 0)))
    (event (apply alias 3 read))]
    (match event
      ((Run n f) (+ n (f))))))
```

You can forward `alias` to a matching helper.
A plain function annotation cannot remove its requirements.
