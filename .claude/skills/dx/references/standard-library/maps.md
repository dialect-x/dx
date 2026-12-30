# Maps, sets and ordering

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `(lookup/get source key)` when a caller can accept several kinds of key-value collection.
The source determines both the key type and the value type through [lookup/Lookup](../../../../../std/lookup.dx).
A map uses its existing hash table and requires `hash/Hash`.
An array, list or vector of pairs needs only `equal/Eq` on the key.
It scans in order and stops at the first match.
Lookup leaves each collection intact.

```dx
(import std/list)
(import std/lookup)
(import std/map)
(import std/pair)

(fn (port (S (lookup/Lookup (Key text/T) (Value i32/T)))) [(settings S)] i32/T
  (match (lookup/get settings "port")
    ((Some value) value)
    ((None) 8080)))

(test "read settings from ordered entries or a map"
  (let/* [
    (entries (array/literal _ (pair/make "port" 9000) (pair/make "port" 9001)))
    (defaults ((map/create text/T i32/T)))]
    (and (= (port entries) 9000)
      (= (port (list/of-array entries)) 9000)
      (= (port defaults) 8080))))
```

The outer option records whether the key exists.
With optional values, `(Some (None))` means the key exists and stores `None`.
See the [lookup tests](../../../../../tests/lookup.test.dx) for custom keys and nested options.

## Bounded caches

Use [std/lru](../../../../../std/lru.dx) to limit the number of entries in a mutable cache.
Reading a key with `get` or updating its value with `put` makes it the most recently used key.
Use `peek` to inspect a value without changing eviction order.
A miss leaves the order alone.

```dx
(import std/lru)

(test "a cache hit keeps the first entry alive"
  (let cache ((lru/create text/T i32/T) 2)
    (do
      (lru/put cache "first" 1)
      (lru/put cache "second" 2)
      (lru/get cache "first")
      (lru/put cache "third" 3)
      (and
        (= (lru/size cache) 2)
        (match (lru/peek cache "second") ((None) true) (_ false))
        (lru/remove cache "first")))))
```

A nonpositive capacity disables storage.
The limit counts keys and places no bound on the size of any single value.

## Layered lookup

Use `lookup/of` to give different sources the same read-only [trait view](../types/views.md#generic-trait-views).
It infers both parameters of `(lookup/T K V)`.
Put the views in an array, list or vector, highest priority first.
Use a vector when more sources can be appended after the group is created.
Each lookup sees the layers present at its start.
The collection itself supports `lookup/get`, so a group can also be a layer.

```dx
(import std/lookup)
(import std/map)
(import std/option)
(import std/pair)

(test "overrides stay live after the layers are assembled"
  (let/* [
    (overrides ((map/create text/T i32/T)))
    (defaults (array/literal _ (pair/make "port" 8080)))
    (settings (array/literal _ (lookup/of overrides) (lookup/of defaults)))]
    (and
      (= (option/value-or (lookup/get settings "port") 0) 8080)
      (do
        (map/put overrides "port" 9000)
        (= (option/value-or (lookup/get settings "port") 0) 9000)))))
```

Only a missing key advances the search.
A stored `None` shadows later defaults.
An empty group returns `None` for every key.
All layers must agree on key and value types.
For a single source, call `lookup/get` directly.

## Maps, sets and ordering

Use `(hash/of key)` for an i32 hash code.
The `hash/Hash` trait extends `equal/Eq`.
Equal keys must yield equal hashes, and their equality and hash must stay stable while stored.
Distinct keys may share a hash.
Booleans hash to zero for `false` and one for `true`.
Text hashes its UTF-16 code units, and i32 uses its own bits.
The i64 hash mixes both halves of the integer and folds high bits into the bucket index.
Use `i64/T` keys directly for file offsets or timestamps, including values beyond the exact integer range of f64.
See the [collision and growth tests](../../../../../tests/i64-hash.test.dx).
Pairs hash their fields in order when both field types implement `hash/Hash`.
For example, `(pair/T text/T i32/T)` can be a map key or a set member.
A custom key supplies equality and a `hash` method.
[Hash trait](../../../../../std/hash.dx)

Import `std/map` for a mutable `(map/T K V)` keyed by any type implementing `hash/Hash`.
`((map/create text/T i64/T))` makes an empty `(map/T text/T i64/T)`.
`map/put` inserts or replaces, `map/get` returns an option, `map/contains` tests membership, `map/size` counts distinct keys and `map/remove` returns true if it removed a key.
Use `(map/contains-entry table key expected)` to check the key and its value in a single lookup.
The value type must implement `equal/Eq`.
dX evaluates `expected` before lookup and compares it with the stored value only when the key exists.
A missing key returns `false`, even when `expected` is null.
Use `(map/get-or table key fallback)` to read a value with a ready default.
It returns a stored null unchanged and leaves a missing key absent.
As with any ordinary argument, dX evaluates `fallback` before lookup, even on a hit.
Use `(map/take table key)` to remove a key and retrieve its value in one lookup.
It returns `Some value` or `None` if the key was absent.
With a nullable value type, both `map/get` and `map/take` return `Some` for a stored null.
Text keys compare by UTF-16 code units.
The table grows automatically.
After a change to the map layout, rebuild any Wasm modules that exchange maps or values containing them, including sets.
[Map library](../../../../../std/map.dx)

Use `(map/update-or-insert table key initial change)` to accumulate a value.
A missing key receives `initial`.
For an existing key, including one mapped to null, the map calls `change` once with the old value.
The callback can update the same map.
Its return value becomes the final mapping even if the callback deleted or replaced the key.
Other changes made by the callback remain visible.
As with any ordinary argument, dX evaluates `initial` before the call.

The [group counters](../../../../../std/fold.dx) and [file summary](https://github.com/dialect-x/app/blob/main/app/file-summary.dx) create the increment function once before the traversal.

```dx
(import std/map)

(test "the first visit counts as one"
  (let/* [
    (visits ((map/create text/T i32/T)))
    (increment (lambda [(n i32/T)] (+ n 1)))]
    (do
      (map/update-or-insert visits "index" 1 increment)
      (map/update-or-insert visits "index" 1 increment)
      (= (map/get-or visits "index" 0) 2))))
```

Use `(map/push table key item)` to group items as they arrive.
A missing key gets a fresh vector and an existing vector grows in place.
Use [`fold/group-by`](../../../../../std/fold.dx) to group a whole collection by a key function.

```dx
(import std/map)
(import std/vector)

(test "grouping keeps the original vector"
  (let/* [
    (bins ((map/create text/T (vector/T i32/T))))
    (sizes (vector/single 12))]
    (do
      (map/put bins "large" sizes)
      (map/push bins "small" 3)
      (map/push bins "large" 15)
      (and (= (vector/get sizes 1) 15)
        (match (map/get bins "small")
          ((Some items) (= (vector/get items 0) 3))
          (_ false))))))
```

For a record key, base both operations on the same identifying fields.
This example lets separately constructed user IDs address the same entry.

```lisp
(import std/equal)
(import std/hash)
(import std/map)

(struct UserId [(number i32/T)])
(fn same [(a UserId) (b UserId)] bool/T (= (get a number) (get b number)))
(fn code [(id UserId)] i32/T (hash/of (get id number)))
(impl equal/Eq UserId (equal same))
(impl hash/Hash UserId (hash code))

(fn users [] (map/T UserId text/T)
  (let table ((map/create UserId text/T))
    (do (map/put table (new UserId 42) "Ada") table)))
```

Use `(map/clone table)` to copy a table without hashing or comparing keys.
The copy starts with the same iteration order and preview, including when several keys share a bucket.
Adding, replacing or removing a mapping in one table leaves the other table’s mappings intact.
Both tables share the original key and value objects.

```dx
(import std/map)

(test "a draft can replace a mapping independently"
  (let scores ((map/create text/T i32/T))
    (do
      (map/put scores "Ada" 7)
      (let draft (map/clone scores)
        (do
          (map/put draft "Ada" 8)
          (and (map/contains-entry scores "Ada" 7)
            (map/contains-entry draft "Ada" 8)
            (! (map/contains-entry scores "Lin" 0))))))))
```

Use `(map/union left right)` to combine two maps of the same type.
When keys compare equal, the result keeps the key and value from the left map.
Use `(map/intersection left right)` to keep left mappings whose keys occur on the right.
Use `(map/difference left right)` to keep the remaining left mappings.
All three operations return fresh maps and share the selected key and value objects.

`(map/is-key-subset left right)` checks that every left key also occurs in the right map.
Like intersection and difference, it ignores the right values, which may have a different type.

```dx
(import std/map)

(test "apply overrides and find unknown settings"
  (let/* [
    (defaults ((map/create text/T i32/T)))
    (settings ((map/create text/T i32/T)))
    (known ((map/create text/T text/T)))]
    (do
      (map/put defaults "port" 8080)
      (map/put settings "port" 9000)
      (map/put settings "debug" 1)
      (map/put known "port" "listen port")
      (let valid (map/intersection settings known)
        (and
          (map/is-key-subset valid defaults)
          (map/contains-entry (map/union valid defaults) "port" 9000)
          (map/contains-entry (map/difference settings known) "debug" 1))))))
```

Use `(map/keys table)` for a fresh `(array/T K)` of the live keys sorted using `order/Ord`.
Overwriting a value keeps one key.
Removing a key excludes it from later snapshots.
Editing the returned array or mutating the table after the call leaves the other independent.

Use `(map/entries table)` for a snapshot of key and value pairs sorted by ascending key.
Only keys need `order/Ord`.
The [file summary example](https://github.com/dialect-x/app/blob/main/app/file-summary.dx) destructures each pair to produce CSV rows without looking up the values again.

Use `(map/values-unsorted table)` for a snapshot of every value in unspecified order.
Equal values under different keys appear once per key.
Changing the table leaves the array slots intact and mutable values are shared.

Use `(map/entries-unsorted table)` for a fresh `(array/T (pair/T K V))` containing each key and its current value.
Enumeration visits each entry once and requires no ordering.
A later insert, replacement or removal leaves the returned array and pairs intact.
When a stored value is a mutable object, the pair holds the same object.

Import `std/set` for a mutable `(set/T Item)`.
For example, `((set/create i32/T))` makes an empty integer set.
Members use `hash/Hash` for lookup and its inherited `equal/Eq` for equality.
Both `set/insert` and `set/remove` return true exactly when membership changes.
Use `set/contains` for membership and `set/size` for the number of distinct values.
Use `(set/clone items)` for an independent mutable copy with the same iteration order and preview.
Cloning shares the member objects and calls neither their hash nor their equality functions.
`(set/values items)` returns a fresh array sorted using `order/Ord`.
Use `set/values-unsorted` to enumerate any element type.
Editing that array leaves the set intact.

Use `(map/preview table limit)` or `(set/preview items limit)` for a bounded prefix in the same order as `map/entries-unsorted` or `set/values-unsorted`.
The snapshot includes at most `limit` pairs or members without hashing or comparing keys.
A nonpositive limit returns an empty array.
The scan stops after at most `max(64, limit)` buckets, so a sparse table can yield fewer entries or none.
Subtract the array length from `map/size` or `set/size` to count the omitted entries.

Use `map/preview-keys` or `map/preview-values` to snapshot just one column without creating pairs.
Both use the same limits and order as `map/preview`.
Keys and values at the same index correspond as long as the table stays unchanged between calls.
Editing a returned array leaves the table intact.

```dx
(import std/map)
(import std/set)

(test "a preview leaves the remaining entries in place"
  (let/* [
    (scores ((map/create text/T i32/T)))
    (players ((set/create text/T)))]
    (do
      (map/put scores "Ada" 7)
      (set/insert players "Ada")
      (set/insert players "Ben")
      (and
        (match (map/preview scores 1) ((:array ["Ada" 7]) true) (_ false))
        (match (map/preview-keys scores 1) ((:array "Ada") true) (_ false))
        (match (map/preview-values scores 1) ((:array 7) true) (_ false))
        (= 1 (- (set/size players) (array/length (set/preview players 1))))))))
```

Use `(equal/same xs ys)` on two lists when their element type implements `equal/Eq`.
Matching heads call element equality once before the tails are compared.
A mismatched head or an unmatched trailing element ends the comparison.
For elements implementing `order/Ord`, `(order/compare xs ys)` gives lexicographic order.
The first unequal heads determine the result, and a proper prefix sorts first.
Both traversals use bounded call-stack space for list length.

`(set/union left right)` keeps members present in either input.
When both sets contain equal objects, the union keeps the object from the left input.
`set/intersection` keeps members present in both.
`(set/difference left right)` keeps members of the left input that are absent from the right.
Each returns a fresh set, even when both inputs refer to the same set.

`(set/is-subset left right)` returns true when every member of `left` occurs in `right`, including when the sets are equal.
`(set/T Item)` implements `equal/Eq` when `Item` implements `hash/Hash`.
Import `std/equal` and call `(equal/same left right)` to compare current membership across distinct set instances, regardless of insertion order.

Use `map/keys-unsorted` when any enumeration order suffices.
It returns a fresh array even for keys with no ordering implementation.

Pairs and options implement `order/Ord` when their components do.
Pairs compare their first fields, then their second fields on a tie.
Options order `None` before `Some` and compare payloads when both are present.
Use `(pair/make priority optional-name)` as a composite key for `array/sorted-by`.

Import `std/order` to compare signed integers, text or other types implementing `order/Ord`.
Ord extends `equal/Eq`, so a custom ordered type also supplies equality.
Match the result of `(order/compare x y)` with `((Less) ...)`, `((Equal) ...)` and `((Greater) ...)`.
See [order.dx](../../../../../std/order.dx) for the trait signature and two implementations.

### Bit sets and equality

Import `std/bitset` for a fixed-capacity mutable set of nonnegative i32 indices.
`(bitset/create capacity)` returns `Some` of an empty set or `None` for a negative capacity.
`bitset/capacity` returns the exclusive upper bound.
`bitset/contains` tests membership.
`bitset/insert` and `bitset/remove` return true when membership changes.
All three operations return false for out-of-range indices.
`bitset/count` returns the current number of members in constant time.
Values sharing the same set see its updates.

Use `bitset/union`, `bitset/intersection` and `bitset/difference` to combine two sets without changing either input.
Each result owns its storage.
The union takes the larger capacity, the intersection takes the smaller capacity and the difference keeps the left capacity.
An index outside either input's range is absent from that input.
`(bitset/is-subset left right)` checks whether every member of `left` belongs to `right`, even if the capacities differ.

```dx
(import std/bitset)

(test "repaint only the newly visible lines"
  (match (bitset/create 33)
    ((Some visible)
      (match (bitset/create 16)
        ((Some painted)
          (do
            (bitset/insert visible 7)
            (bitset/insert visible 32)
            (bitset/insert painted 7)
            (let pending (bitset/difference visible painted)
              (and
                (= (bitset/count pending) 1)
                (bitset/contains pending 32)
                (bitset/is-subset visible (bitset/union painted pending))
                (= (bitset/count (bitset/intersection visible painted)) 1)))))
        (_ false)))
    (_ false)))
```

Use `(bitset/first-at-or-after bits start)` to find the least member at or above a signed index.
A negative start includes all members and a start at or above the capacity returns `None`.
The [search](../../../../../std/bitset.dx) skips empty words and finds the next set bit by counting trailing zeros.
Use [`iter/of-bitset`](iterators.md) to visit members in ascending order without allocating an array of indices.

For a bounded snapshot, `(bitset/preview bits limit)` copies at most `limit` members in ascending order.
It examines only the first `max(64, limit)` words of 32 bits each and can return an empty array even when later words contain members.
A nonpositive limit returns an empty array.

```dx
(import std/array)
(import std/bitset)
(import std/iter)

(test "redraw the first two marked lines in order"
  (match (bitset/create 100)
    ((Some lines)
      (do
        (bitset/insert lines 95)
        (bitset/insert lines 32)
        (bitset/insert lines 7)
        (match (array/of-iter (iter/take (iter/of-bitset lines) 2))
          ((:array 7 32) true)
          (_ false))))
    (_ false)))
```

Import `std/equal` to compare values with `(equal/same left right)`.
Implement `equal/Eq` for a custom type by supplying an `equal` method of type `[Self Self] -> bool/T`.
Built-in implementations cover i31, i32, i64, bool, text and mutable byte arrays.
An i31 key compares by its 31 payload bits.
Its hash, ordering and decimal display use the signed value, so keys in a map sort from −1073741824 through 1073741823.
Pairs, options and results implement structural equality when every payload type implements `equal/Eq`.
Option and result compare payloads only for matching constructors.
Text comparison checks UTF-16 code units in order.
