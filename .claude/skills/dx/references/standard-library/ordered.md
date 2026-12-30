# Ordered collections, sparse ranges and sorted streams

[Documentation](../../../../../docs/index.md) · [Standard library](../standard-library.md) · [Glossary](../../../../../docs/glossary.md)

Use `std/rb-tree` for an ordered key and value index and `std/bag` for a collection of items with duplicate counts.
Both use `order/Ord` to identify equivalent keys.
Every update returns a new collection and shares unchanged branches.
Keep earlier values for snapshots or branch from any previous version.
Sharing extends to the keys and values themselves, so keep their ordering stable.

```dx
(import std/rb-tree :as tree)
(import std/bag)

(test "one snapshot keeps a key after another removes it"
  (let/* [
    (before (tree/put ((tree/empty text/T i32/T)) "pear" 4))
    (after (tree/remove before "pear"))]
    (and (tree/contains before "pear") (! (tree/contains after "pear")))))

(test "duplicate items occupy separate positions"
  (let/* [
    (one (bag/add ((bag/empty i32/T)) 7))
    (items (bag/add (bag/add one 3) 3))]
    (and
      (= (bag/rank items 7) 2)
      (= (bag/count-range items 3 7) 2)
      (match (bag/maybe-at items 1) ((Some 3) true) (_ false)))))
```

`rb-tree/put` sets one copy of a value and `rb-tree/remove` removes the entire entry.
`rb-tree/of-iter` takes key and value pairs and keeps the last value for each key.
Use `rb-tree/maybe-put-count` to set a multiplicity explicitly.
Zero removes the entry.
`bag/add` and `bag/remove` change the count by one.
`bag/maybe-add` and `bag/maybe-remove` take `:copies` and removal stops at zero.
The checked operations return `None` for negative counts or totals above 2147483647.
Unchecked insertion traps on overflow.

`size` counts all occurrences in constant time.
Lookup, updates, rank, zero-based selection and half-open range counts take logarithmic time in the number of distinct keys.
`rb-tree/entries` lists one pair per distinct key and `rb-tree/entries-range` visits just the requested key interval and its search paths.
`bag/entries` lists item and count pairs.
Both return fresh arrays in ascending order.
`rb-tree/is-valid` checks the ordering, balancing and cached sizes in one traversal.
See the [sliding window example](https://github.com/dialect-x/app/blob/main/app/median.dx) for a queue and bag updated together.

## Sorted array snapshots

Use `std/sorted-array` for repeated lookups on a read-heavy collection with a derived key.
`of-array` computes each key once in input order and keeps equal keys in that order.
`of-array-with` also accepts a comparator on keys, such as `(order/reverse order/compare)`.
The index owns its array slots and shares the items and keys.
Keep them stable while snapshots are in use.

```dx
(import std/sorted-array :as index)

(struct Stock [(sku text/T) (units i32/T)])

(test "receive stock without changing the earlier inventory"
  (let/* [
    (rows (array/literal _ (new Stock "A" 2) (new Stock "B" 5)))
    (before (index/of-array rows (lambda [row] (get row sku))))
    (delivery (new Stock "A" 3))
    (after (index/try-upsert before delivery (lambda [old incoming]
      (with old {units (+ (get old units) (get incoming units))}))))]
    (and
      (match (index/maybe-get before "A") ((Some {units 2}) true) (_ false))
      (match (index/maybe-at before 1) ((Some {sku "B"}) true) (_ false))
      (match after
        ((Ok updated) (match (index/maybe-get updated "A") ((Some {units 5}) true) (_ false)))
        (_ false)))))
```

`maybe-get` finds the first item with a matching key.
`maybe-at` reads the item at a zero-based position in constant time without calling either the projection or comparator.
It returns `None` outside the snapshot.
`lower-bound`, `upper-bound` and `equal-range` return indices in comparator order.
Searches take logarithmic time and use cached keys.
`size` includes duplicates and `values` returns a fresh array in sorted order.

`insert` places a new item after all equal keys.
`insert-if-absent` returns the original snapshot for an existing key.
`try-upsert` inserts a missing item or calls the merge function on the first match and the incoming item.
It returns `Err KeyChanged` if the merged key compares unequal to the incoming key.
Each change copies the array slots in linear time.
For frequent updates, consider the [persistent tree](ordered.md).

## Sparse ranges

Use `std/range-set` for intervals over any stable `order/Ord` keys.
Each `(range-set/Range Key)` includes its start and excludes its end.
`range-set/single` and `range-set/of-array` skip reversed and empty intervals.
Overlaps and touching intervals merge into one range.
`range-set/size` counts the normalized ranges and `range-set/ranges` returns a fresh array in order.
`range-set/maybe-at` reads a single interval by zero-based position in constant time and returns `None` outside the set.
Membership uses binary search.
Union, intersection and difference preserve the inputs and take at most linear time in the number of ranges.
The [merge](../../../../../std/range-set.dx) skips leading intervals before the other set begins and copies or discards the remaining endpoints when one set runs out.

```dx
(import std/range-set :as r)

(test "subtract a meeting from the available hours"
  (let/* [
    (hours (r/of-array (array/literal _ (new r/Range 9 12) (new r/Range 12 17))))
    (free (r/difference hours (r/single 11 13)))]
    (and
      (match (r/maybe-at free 1) ((Some {start 13 end 17}) true) (_ false))
      (r/contains hours 11)
      (! (r/contains free 11))
      (r/contains free 13)
      (match (r/ranges free)
        ((:array {start 9 end 11} {start 13 end 17}) true)
        (_ false)))))
```

### Labeling ranges

Use `std/range-map` for source labels, schedules or other values that apply over half-open intervals.
`put` replaces the covered values and joins touching ranges whose values compare equal.
`remove` clears an interval.
Both operations preserve the old map, split ranges at the edit boundaries and ignore empty or reversed edits.
Keep key ordering and value equality stable across snapshots.
A lookup takes logarithmic time and an edit touching *k* ranges takes O((*k* + 1) log(*n* + 1)) time for *n* stored ranges.

Use `get` for the value at a point and `maybe-range` for its full stored interval.
Both return `None` in gaps.
Use `maybe-at` to read a range by zero-based position in logarithmic time.
It returns `None` for an index outside the map.
`size` counts intervals and `ranges` returns them in a fresh array in key order.

```dx
(import std/range-map :as label)

(test "a token overrides part of a line"
  (let/* [
    (line (label/put ((label/empty i32/T text/T)) 0 12 "code"))
    (marked (label/put line 4 8 "name"))]
    (and
      (= (label/size marked) 3)
      (match (label/maybe-at marked 1)
        ((Some {start 4 end 8 value "name"}) true)
        (_ false))
      (match (label/get line 4) ((Some "code") true) (_ false))
      (match (label/maybe-range marked 8)
        ((Some {start 8 end 12 value "code"}) true)
        (_ false)))))
```

## Sorted stream comparison

Use `diff/sorted` on two ascending iterators or `diff/sorted-with` with a comparator of type `(-> A B order/T)` when the element types or ordering differ.
Both streams must already follow the same key order.
Pulling the result buffers at most one item from each stream.
Equal keys pair in encounter order and each extra occurrence appears separately.
The diff owns both iterators, so consuming either source independently can skip values.

```dx
(import std/array)
(import std/diff)
(import std/iter)

(test "compare two sorted inventories"
  (let/* [
    (before (iter/of-array (array/literal _ "a" "a" "b")))
    (after (iter/of-array (array/literal _ "a" "b" "c")))]
    (match (array/of-iter (diff/sorted before after))
      ((:array (Both "a" "a") (Left "a") (Both "b" "b") (Right "c")) true)
      (_ false))))
```
