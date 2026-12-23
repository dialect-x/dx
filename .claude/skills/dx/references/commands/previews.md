# Evaluator previews

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use [`dx eval`](evaluate.md) to display a value and its type or `dx eval --type` for just the type.
A preview shares a budget of 16 slots across nested values and clips nested text at 128 UTF-16 code units.
The outermost string is complete.

## Text and formatted values

Text results include their JSON quotes and escapes.
The evaluator uses the same quoting for dates, local datetimes, durations, UTC timestamps, zoned timestamps, UUIDs, semantic versions, JSON Pointers and random generator states.
These values retain their inferred type and use their standard `text/Display` spelling.
A nested value costs one slot and a missing nullable value displays as `null`.

```console
$ ./dx eval --import std/semver '(semver/try-parse "1.2.3-rc.1+linux.42")'
(Ok "1.2.3-rc.1+linux.42") : (std/result/T semver/T semver/Error)
```

A [JSON Pointer](../standard-library/json-pointer.md) keeps its original spelling, including the escapes for slashes and tildes.

```console
$ ./dx eval --import std/json-pointer '(json-pointer/try-parse "/a~1b/~0")'
(Ok "/a~1b/~0") : (std/result/T json-pointer/T i32/T)
```

A [random draw](../standard-library/generation.md) shows the word and the signed decimal state for the next draw.
Pass that quoted state to `i64/literal` and `random/of-i64` to resume the same stream.

```console
$ ./dx eval --import std/random '(random/next (random/seed 0))'
(Pair -2152535657050944081 "-7046029254386353131") : (std/pair/T i64/T random/T)
$ ./dx eval --import std/random '(random/next (random/of-i64 (i64/literal "-7046029254386353131")))'
(Pair 7960286522194355700 "4354685564936845354") : (std/pair/T i64/T random/T)
```

A [text builder](../standard-library/text.md) shows the text assembled when the expression finishes.
An outer builder shows the entire string.
A nested builder uses one slot and the same 128-unit limit as nested text, even when a surrogate pair spans two fragments.

```console
$ ./dx eval --import std/text '(let b (text/builder) (do (text/append b "hello") b))'
"hello" : text/Builder
```

## Scalars and references

Results can be `i31/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T`, `unit/T`, `text/T`, `v128/T`, packed arrays or nested arrays of these types.
Standard pairs, options and results can contain any displayable type, including nested pairs, options and results.
An `i31/T` result displays the low 31 bits as a signed integer from -1073741824 through 1073741823.
Nullable integer references, text and arrays show `null` for an absent value.
Present values keep their usual display, so the text `"null"` remains distinct from `null`.
Widening an integer reference to `eq/T` loses its display type.

```console
$ ./dx eval '(i31/from-i32 1073741824)'
-1073741824 : i31/T
$ ./dx eval '(array/literal _ (ref/null i31/T) (ref/nullable (i31/from-i32 0)))'
[null 0] : (array/T (Nullable i31/T))
```

The type `v128/T` preserves the bits without recording which lane shape produced them.
The evaluator shows all 16 bytes in increasing byte-lane order, starting with the low byte of the first lane.
For example, each copy of `42` below occupies four bytes.

```console
$ ./dx eval '(i32x4/splat 42)'
[0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00 0x2a 0x00 0x00 0x00] : v128/T
```

## Arrays and collections

Mutable and immutable packed arrays display each unsigned byte with two hexadecimal digits and each unsigned 16-bit element with four.
For example, `./dx eval '(byte-array/literal 0 10 255)'` prints `[0x00 0x0a 0xff] : byte-array/T`.
Each packed element costs one slot in the same budget as an ordinary array element.
A preview reads up to 16 slots in total, visiting children from left to right before advancing to the next sibling.
A growable `std/vector` displays its items in order and reports the logical length even when some items are omitted.
Each item uses one slot before the evaluator visits its contents.
The outermost vector costs no slots.

```console
$ ./dx eval --import std/vector --import std/iter '(vector/of-iter (iter/range 0 3))'
(vector 0 1 2) : (vector/T i32/T)
```

A [line index](../standard-library/source.md#source-positions) shows one zero-based UTF-16 start offset per slot.
The first line starts at zero and a final line break starts an empty line.
A supplementary character and a CRLF each occupy two units.

```console
$ ./dx eval --import std/line-index '(line-index/create "🙂\r\na\n")'
(line-index 0 4 6) : line-index/T
```

A [sorted array](../standard-library/ordered.md#sorted-array-snapshots) shows one item per slot in snapshot order, including ties.
The evaluator reads only the visible prefix without projecting keys or calling the comparator.

```console
$ ./dx eval --import std/sorted-array '(sorted-array/of-array (array/literal _ 3 1 2) (lambda [x] x))'
(sorted-array 1 2 3) : (sorted-array/T i32/T i32/T)
```

An ordered bag shows one item per occurrence in ascending order.
Each occurrence uses one slot before the evaluator visits its contents.
The preview reports the exact number of omitted occurrences without expanding the whole bag.

```console
$ ./dx eval --import std/bag '(bag/add (bag/add (bag/add ((bag/empty i32/T)) 3) 1) 3)'
(bag 1 3 3) : (bag/T i32/T)
```

[Bitsets](../standard-library/maps.md#bit-sets-and-equality) show ascending member indices and charge one slot per index.
The preview scans only the first 64 words, covering indices 0 through 2,047.
The total counts all present indices, including any beyond the scan.

```console
$ ./dx eval --import std/bitset '(match (bitset/create 4096) ((Some a) (do (bitset/insert a 5) (bitset/insert a 2048) a)) (_ (trap)))'
(bitset 5 … 1 more) : bitset/T
```

Hash maps show `[key value]` entries and hash sets show individual members.
Each key, value or member costs one slot.
When only the key fits, the pair ends in `…` and the omitted count covers subsequent entries.
Order stays consistent while the table remains unchanged.
The preview scans at most 64 buckets, so a sparse table can report omitted entries even with slots left.
For top-level maps and sets with scalar fields, the native evaluator displays up to eight pairs or sixteen members.
Each text field has a separate limit.

```console
$ ./dx eval --import std/map '(let m ((map/create text/T i32/T)) (do (map/put m "answer" 42) m))'
(map ["answer" 42]) : (map/T text/T i32/T)
$ ./dx eval --import std/set '(let s ((set/create text/T)) (do (set/insert s "hello") s))'
(set "hello") : (set/T text/T)
```

A [directed graph](../standard-library/graphs.md) shows node keys only, including isolated nodes.
Each distinct key uses one slot before its contents and the preview never follows edges.
Order stays consistent while the graph remains unchanged.
As with hash sets, a key outside the first 64 buckets still contributes to the omitted count.

```console
$ ./dx eval --import std/digraph '(let g ((digraph/create i32/T)) (do (digraph/connect g 2 1) (digraph/add-node g 4) g))'
(digraph 1 2 4) : (digraph/T i32/T)
```

A [radix trie](../standard-library/source.md) shows distinct keys with each stored prefix before its extensions.
Each key uses one slot and sibling order is unspecified.
The preview visits at most 64 nodes and scans at most 64 buckets per branch, so it can omit keys even with slots left.

```console
$ ./dx eval --import std/radix-trie --import std/iter '(radix-trie/of-iter (iter/of-array (array/literal _ "/api/" "/" "/")))'
(radix-trie "/" "/api/") : radix-trie/T
```

An ordered tree shows one `[key value]` per occurrence in ascending key order.
The key and value each cost one slot before the evaluator visits their contents.
When only the key fits, the pair ends in `…` and the omitted count covers subsequent entries.
An empty tree displays as `(rb-tree)`.

```console
$ ./dx eval --import std/rb-tree '(rb-tree/put ((rb-tree/empty i32/T text/T)) 2 "two")'
(rb-tree [2 "two"]) : (rb-tree/T i32/T text/T)
```

Range sets and maps show normalized intervals in ascending order.
Each `(range start end)` includes its start and excludes its end.
A map adds the associated value after the end.
Each endpoint and each value uses one slot, so a partially displayed interval can have multiple `…` placeholders.
The JSON `length` counts intervals.
With six scalar intervals a range map shows five complete ranges followed by `(range start … …)`.
The reply sets `truncated` to true and counts only later intervals as omitted.

```console
$ ./dx eval --import std/range-set '(range-set/single 2 5)'
(range-set (range 2 5)) : (range-set/T i32/T)
$ ./dx eval --import std/range-map '(range-map/put ((range-map/empty i32/T text/T)) 1 4 "tag")'
(range-map (range 1 4 "tag")) : (range-map/T i32/T text/T)
```

## Lists, records and variants

A standard list shows `(list)` when empty and `(list 3 1 2)` for three items in that order.
Each item uses one slot before the evaluator visits its contents.
An unvisited tail appears as `…` without a count, so a nonempty list with no slots left displays as `(list …)`.
List replies include `truncated` and omit `length` so displaying a prefix never requires traversing the whole list.

```console
$ ./dx eval --import std/list '(list/of-array (array/literal i32/T 3 1 2))'
(list 3 1 2) : (list/T i32/T)
```

Public records show named fields in declaration order.
Each field costs one slot before its contents are visited.
A single `…` marks any remaining fields when the budget runs out.
Every field must have a displayable type, even if it falls outside the preview.
Opaque representations stay hidden.
Use `--type` to inspect the type of a value without displaying it.

```console
$ ./dx eval --import std/diagnostic '(new diagnostic/Counts 8 2)'
{:processed 8 :failed 2} : diagnostic/Counts
```

Public enums show the active constructor followed by its positional values.
The evaluator checks every constructor’s payload types before execution and reads only the selected values.
The tag costs no slots, so an empty constructor stays visible at the limit.
Recursive records and enums share the same budget, even when a value points back to itself.

```console
$ ./dx eval --import std/diff '(variant (diff/T i32/T text/T) Both 7 "λ")'
(Both 7 "λ") : (diff/T i32/T text/T)
$ ./dx eval --import std/json '(json/read "[1,true,null]")'
(Ok (Array [(Number "1") (Bool true) (Null)])) : (std/result/T json/T i32/T)
```

A standard pair shows `(Pair first second)`.
The evaluator spends one slot per field and finishes the first field before reading the second.
A field that no longer fits appears as `…`, as in `(Pair 42 …)` or `(Pair … …)`.
A standard option shows `(Some value)` or `(None)`.
A present null reference displays as `(Some null)`, distinct from the text value `(Some "null")`.
Reading a present payload costs one slot and the constructor remains visible as `(Some …)` when the budget runs out.
An absent option costs no payload slot and still requires a displayable payload type.
A standard result shows `(Ok value)` or `(Err error)`.
Both types must be displayable even when the expression always returns one branch.
Only the selected payload consumes a slot.
At the limit the tag remains visible as `(Ok …)` or `(Err …)`.

## JSON and preview limits

An outer record, enum, pair, option or result includes `truncated` in its JSON reply and omits `length`.
An array stored in a slot costs one slot even when empty or absent.
The outermost array costs no slots.
Each unfinished array reports its own omitted count and the next request gets a fresh budget.
Each text element shows up to 128 UTF-16 code units without splitting a surrogate pair.
An isolated surrogate within that budget appears as a JSON escape.
A clipped string has an ellipsis outside its closing quote.
A Wasm SIMD value inside an array or growable vector costs one slot for the value and one per displayed byte.
An absent outer reference has value `null` in display text and omits length and truncation metadata.
For example, `(ref/null (array/T i32/T))` and `(ref/nullable (array/literal i32/T))` have the same type.
Only the second reports a length of zero and `truncated: false`.
Present arrays, vectors, line indexes, sorted arrays, bags, bitsets, hash sets, hash maps, directed graphs, radix tries, ordered trees, range sets and range maps report the outermost `length` and a `truncated` flag for omitted elements or clipped text anywhere in the preview.
For bags and ordered trees, `length` counts occurrences including duplicates.

```sh
printf '%s\n' '(array/literal i32/T)' '(array/repeat 7 18)' '(array/repeat (array/repeat 7 8) 3)' | ./dx eval --stdio
```

```jsonl
{"ok":true,"type":"(array/T i32/T)","length":0,"truncated":false,"value":"[]"}
{"ok":true,"type":"(array/T i32/T)","length":18,"truncated":true,"value":"[7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 … 2 more]"}
{"ok":true,"type":"(array/T (array/T i32/T))","length":3,"truncated":true,"value":"[[7 7 7 7 7 7 7 7] [7 7 7 7 7 7 … 2 more] … 1 more]"}
```
