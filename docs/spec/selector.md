# Selectors and literal search

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

The [dX selector](../../tools/select.dx) reads [JSON and CSV files](../../.claude/skills/dx/references/commands/search.md#inspecting-data-files) and [Markdown](../../.claude/skills/dx/references/commands/markdown.md) as read-only S-expressions.
Name the file directly or give its exact basename in a directory query.
Both the launcher and the [live reader](../../tools/span.dx) use the same UTF-8 byte budget in [`selector/try-data-view`](../../std/selector.dx).

The Markdown view nests sections under ATX headings and includes each block’s original opening line as a string.
Paragraphs preserve inline code as a separate node and fences keep their bodies as quoted text.
Queries use positions in the generated view.

For a CSV view, [table queries](../../.claude/skills/dx/references/commands/search.md#filtering-csv-columns-by-name) treat the first record as a header and select from the remaining rows.
A structural query such as `(form row)` also includes the header and accepts uneven records.

The [dX selector](../../tools/select.dx) previews directory patches in sorted order and keeps matches from earlier files on a later error.
An optional [`:expect N`](../../.claude/skills/dx/references/commands/patch.md) on `replace`, `rewrite`, `splice` or `remove` checks the original match count for that clause in each selected document.
Any mismatch rejects the whole patch for that document before it can be written.
The [launcher tests](../../tests/launcher.mjs) check previews without Node, read-only access and partial output on a filesystem error.

Use [`(exact FORM)`](../../.claude/skills/dx/references/commands/select.md) for a complete written expression, including calls with a nested head.
It compares delimiters, child order and leaf spellings as for `clause` values.
Each shorthand field has one written position even when the reader supplies both a label and a value.
A minimum width computed from the delimiters and leaves rules out short candidates before the selector compares their children.
[Query tests](../../tests/selector.test.dx) cover deeply nested groups, projections and repeated searches.

For a single atom query on an uncached input, [the reader](../../std/reader.dx) records the starts of matching tokens during validation.
The scanner checks the first UTF-16 unit it already has for each token and compares the length and remaining units only on a match.
It decodes the spelling once and returns a separate form for each occurrence in source order.
A single command goes straight to this scan because even a missing substring would require validation.
A session keeps literal filters to avoid parsing or indexing an input until a query can match.
An ambiguous field label needs the ordinary parser to distinguish a keyword from an invalid shorthand.
A syntax error anywhere in the source still rejects the query.

The [selector](../../std/selector.dx) keeps candidate owners and targets as it reads the source for common `inside`, `child` and `enclosing` queries.
For a single search such as `(form fn check)` or `(inside (form fn check) (atom index))`, [the reader](../../std/reader.dx) can collect candidate ranges while checking the full source.
An enclosing range replaces its nested candidates so each written form is parsed at most once.
The parser reads each range at its original UTF-16 offsets and the selector verifies the complete match.
Dense matches, ambiguous fields and `with` groups that can depend on an enclosing pipeline use the ordinary filtered read.
[Selector tests](../../tests/selector.test.dx) compare these queries with document scans and check invalid input after the final match.

The [dX selector](../../tools/select.dx) and the [live reader](../../tools/span.dx) use [`selector/required-token-groups`](../../std/selector.dx) to skip matching when a required literal is missing.
Both use [`selector-input/try-prepare`](../../std/selector-input.dx) to render data views, validate skipped inputs and choose whether to retain a tree.
Generated forms can contain names absent from the original bytes, so only plain source can use the host’s literal search on the original text.
[Prepared input tests](../../tests/selector-input.test.dx) check the byte and code unit limits, later queries after a miss and positions after a patch preview.
The session counts the original and converted text against its [cache limits](../../.claude/skills/dx/references/commands/selectors.md#selector-sessions) before building a reusable document.
A source beyond either limit still goes through the ordinary single-query matcher.
A single-step `any` with two or three alternatives can check their mandatory spellings separately.
Larger choices and nested scopes use shared requirements to bound the number of source scans.
A patch can skip a document only when every alternative of every clause lacks a required token.
A positive `:expect` always requires a count check.
A replacement atom beginning with `#!` becomes a script header when read on its own, so a missing match must still report the invalid replacement.
The [reader](../../std/reader.dx) checks its syntax without retaining forms and uses the ordinary parser for ambiguous keywords.
[Command tests](../../tests/commands/select-output.sh) cover escaped names, malformed field shorthand and missing closers after a successful match.

The [dX selector](../../tools/select.dx) lists matches and previews simultaneous edits in a source stream or directory.
It supports filename filters, JSON output and `--source`.
The [launcher](../../dx) verifies the compiler, tool and imported sources on Linux and uses the bundled selector in an installation.
The same command can [search directories](../../.claude/skills/dx/references/commands/search.md#directory-and-data-queries) for files and forms.
It streams matches in sorted depth-first order and reports the failing path on a directory error.
The first unreadable directory stops the query before any of its entries are published.
A [mixed list](launcher.md) can share one dX process across regular files and directories.
With an explicit compiler the launcher builds the same dX selector for directories, regular files and stdin, including mixed lists and single-input patch previews.
The [cache checks](../../tests/commands/cold-tools.sh) run each output mode with Node blocked and reject stale commands after compiler replacement.
The launcher uses the dX selector for all edits.
The [JavaScript reader](../../tools/select.mjs) remains in the checkout for independent comparisons and is omitted from distributions.
The [selector command parser](../../tools/selector-command.dx) checks flag combinations before parsing the query and validates the operation before reading source bytes.
The launcher passes single read modes directly to the selector.
For combined options and edits it requests a plan with fixed operation tags and argument positions for the workspace and first input.
The plan distinguishes a saved path from `--stdin-file FILE` and carries any library lookup flag.
The [live reader](../../tools/span.dx) passes the option prefix and query through its UTF-16 transfer page to the same parser.
The comparison host keeps the file names and handles filesystem access.
Both paths use the same [structural queries](../../std/selector.dx) and fail quietly when a pipe closes before the complete revised source is written.
The [checkout tests](../../tests/local-compiler.mjs) check invalidation and the [launcher tests](../../tests/launcher.mjs) exercise edits without Node.

On Linux and Apple Silicon macOS, `dx select --write PATCH FILE` applies an edit to one regular file with the same dX selector used for previews.
The selector takes a source snapshot on stdin without a directory grant.
It stages the new source and the match listing separately.
The launcher verifies both lengths before [replacing the file](formatting.md) and prints the listing only after success.
Writes use a private directory beside the target with a short name independent of the target basename.
A staging or publication failure ends the command with status 2 without retrying the edit or printing a listing.
A match that leaves the text unchanged still prints its row and preserves the file timestamp.
No match returns status 1 and an error returns status 2.
Use `--json` with `--write` to receive the same structured match rows as a preview.
With `--compiler FILE.wasm`, the launcher prepares the selector with that compiler before reading the file.

For one regular `.dx` file, `dx select --check PATCH FILE` checks the complete staged revision before printing the match listing.
Use `--source --check` to print the checked source or `--json --check --write` to apply it and print structured matches.
The [launcher](launcher.md) supplies the revision on stdin to `check-source` with the same entry path and import roots as a file inspection.
Add `--find-library` to use the nearest library's imports or [`--as-module`](commands.md#checking-a-file-as-a-library-module) to check under the module's import name.
Both options require a named source and stop at the workspace boundary.
The checker validates even an unchanged match against current dependencies.
A miss skips the checker and a failed check leaves the file untouched without printing a listing.

With `--against ENTRY`, a successful module check is followed by an [import check](commands.md#checking-a-change-to-an-imported-module) using the same compiler and staged text.
The saved entry must reach the changed `.dx` module through an editable import.
Both checks use the same workspace boundary.
When the edited source uses `--find-library` or `--as-module`, `--against` and `--test` use `--find-library` for other files.
A rejected import check suppresses the match rows and revised source and leaves the original file in place.

Use `--test SUITE.dx` to [run a suite](tests.md#unsaved-native-tests) with the staged revision.
If the suite names the edited file, the launcher runs its tests and `@example` blocks under the same name and library options as the check.
This also works with a named `--stdin-file` buffer before its first save.
The launcher resolves parent directories on disk for both paths, including a directory link followed by `..`.
Any other suite must import the edited module directly or indirectly.

Use `--against-module FILE.dx` to check a saved caller as a [library module](commands.md#checking-a-file-as-a-library-module).
Use `--test-module FILE.dx` to run tests in that namespace.
Each option applies `--as-module` to just that caller and requires a path under its library’s source directory.
For example, a cart may export `select` as `shop/cart/select` while using the built-in `select` in its own code.
Use `--as-module` separately for the edited file.

Repeat or combine these options to check several callers in the same edit.
The launcher resolves every caller path within the workspace before reading a named input buffer.
After checking the edited source it reopens the same staged bytes for each request in the order given.
A failure skips the remaining checks.
A missing test or failed assertion stops the edit and writes its diagnostic to stderr.
On success only the selector writes to stdout, so the output keeps its requested format.
The launcher itself replaces the file after the checks succeed.
Terminating the launcher during a check leaves the source unchanged even if the child process finishes successfully.
Before replacing the file the launcher still compares the open source with its original contents and checks that the path names the same file.
See the [quantity discount example](../guide/inspection.md#test-a-module-before-saving-it) for a change that type-checks but fails a test.

Use `dx select QUERY --stdin-file FILE` to give one source stream a name.
File filters and match rows use that name and source offsets refer to the supplied text.
Read-only [data views](../../.claude/skills/dx/references/commands/search.md#inspecting-data-files) use the suffix of the supplied filename.
With `--check`, the launcher resolves the parent of the named `.dx` file and checks the workspace boundary before reading stdin.
Imports come from disk and the named entry comes from the stream even if the entry has never been saved.
The launcher rejects `--write` for a buffer.

The [search command](../../tools/search.dx) reads one regular file or stdin directly without a directory grant.
It checks for NUL bytes before printing any matches and preserves split UTF-8 sequences while writing long rows.
An unsigned minimum across four SIMD vectors finds a zero in any of 64 bytes.
Installed tools use a bundled command and Linux checkouts verify the compiler, tool and library inputs before reusing a cached build.
The same command walks the requested directories in order or the current tree followed by `.claude/skills` for a default repository search.

A [literal search session](../../.claude/skills/dx/references/commands/search.md#search-sessions) keeps the requested directory descriptors open and reads each term from stdin.
With `--stdio DIR -- PATH ...`, only `DIR` is a preopen and the command resolves its relative paths on each request.
The dX matcher reuses the same scratch offset after memory growth.
A second linear memory starts empty, holds the current reply and reuses its pages for later queries.
Only ASCII bytes require JSON escaping, so the command can copy all other runs directly and [repair malformed UTF-8](../../std/utf8.dx) one page at a time once every file succeeds.
The [byte checks](../../tools/search.test.dx) compare every SIMD lane and the scalar tail with the JSON writer.
The [search tests](../../tests/commands/search.sh) cover edits, read failures, repeated paths and recovery.

A directory list shares one pattern and reads successive regular files into the same linear memory.
A [bounded file list](launcher.md) shares one pattern across files and resets the line number and partial match at each boundary.
A list of up to five paths containing regular files can also run the same verified command once per path.
It streams each explicit file without any grants and grants each directory separately in argument order.
On a failed directory read, the dX search command reports the failing path and exits with status 2.
Rows published for earlier files remain on stdout.
Only an explicit dash selects stdin, so a discovered file named `-` cannot consume input for a later argument.
The [search benchmark](../../bench/search.dx) checks the output of the public command on each timed run.

A [selector session](../../.claude/skills/dx/references/commands/selectors.md#selector-sessions) accepts one request per line and publishes matches only after every selected input succeeds.
For `--stdio DIR ...`, [the dX command](../../tools/select.dx) retains one descriptor per directory in argument order, including repeated roots.
With `--stdio DIR -- PATH ...`, it checks all paths under one descriptor.
Both forms use the [same traversal](../../tools/repository.dx) as literal search.
A failed request discards its buffered matches across all roots and leaves the session ready for another query.
It can list files from metadata alone and filters unrelated names before sorting a directory for a scoped query.
The [cache](../../tools/selector-cache.dx) compares complete byte snapshots and drops missing entries only after a successful source scan in their scope.
The [cache tests](../../tools/selector-cache.test.dx) check that two queries reuse the same prepared JSON document and that later revisions recover from parse errors.
Run `tests/commands.sh select-session` to check both document identity and the [resident command output](../../tests/commands/select-session.sh).
On Linux amd64 with the native write host, a [dX driver](../../tests/fixtures/selector-child.dx) waits for each complete reply before applying the next edit.
It checks the same [session steps](../../tests/fixtures/select-session.txt) as the portable runner and rejects extra output at EOF.
When any argument names a file, the [launcher](../../tools/stream.sh) reserves descriptor 3 for a private snapshot directory.
Explicit directory grants then start at descriptor 4.
The selector requests metadata or contents by argument index over a control pipe and labels each result with the original path.
The launcher checks that the index names an explicit file, stages a copy without following the final link and publishes only regular files.
A missing or invalid file, a failed copy or a failed rename rejects the current request.
The next request checks the path again and cannot reuse an earlier snapshot in place of an unreadable file.
The selector receives no grant for the parent of an individual file.
All session modes retain the validated text of skipped files up to the same limits.
A projected document costs the UTF-16 units in the original and rendered text plus one for the host newline.
The [reader checks](../../tests/fixtures/span/range.dx) exercise a skipped JSON view at that exact limit and one unit below it.
[`reader/try-validate`](../../std/reader.dx) keeps the UTF-16 offsets of open delimiters on a reusable stack.
A run of matching closers stops at the first mismatch, leaving its original offset available for the diagnostic.
A bare colon always needs a name, while only keywords directly inside braces can be field shorthand.
The ordinary reader resolves ambiguous cases.
Both paths report the first error at its original offset.
The first query that could match a file builds its tree and subsequent queries reuse it until the contents change.
The [reader module](../../tools/span.dx) shares `selector/may-match` with the dX command and calls the host’s native substring search on the original string.
The [reader](../../tools/span.dx) builds a line index for detailed hits and reuses it with the parsed tree.
The [selector](../../std/selector.dx) indexes written atoms and decoded text on the second query that uses only indexable patterns against a document.
Once that index exists, a resident reader can use it directly for one-step atom, exact text or headed form queries, including choices of up to three such patterns.
An empty string is a valid index key for `(text "")`.
The unrestricted `(text)` selector still scans the document.
An atom and a string with the same contents share a bucket and the matcher checks each candidate's kind.
Each clause of an edit must qualify and literal replacements retain the source filter to avoid reparsing them on misses.
Exact subtrees, larger choices and scoped queries still use the literal filter.
For `inside`, `child` and `enclosing` steps it walks indexed candidates in source order to find matching ancestors.
An `any` query over exact patterns checks each relevant bucket once and preserves the written order of matching atoms and groups.
For two or three alternatives the selector compares bucket numbers directly.
Larger choices keep a visited flag per bucket.
Indexed queries verify each spelling and preserve source order even when unrelated tokens share a hash.
Requests for forms, spans or revised source use offsets alone.
Larger scans still read and validate every selected file without displacing earlier entries.
The [cache checks](../../tools/selector-cache.test.dx) exercise both limits, same-length edits, malformed input and deleted files.
Run `tests/commands.sh select-resident` to compare [resident replies](../../tests/commands/select-resident.sh) with fresh commands over the same revisions.
When the second file fails, a fresh command has already emitted 1,500 rows from the first file.
Both resident modes return only the diagnostic and include all 1,501 rows after the file is repaired.

The [reader](../../tools/span.dx) prepares read-only JSON documents without copying the rendered text back into the parser through JavaScript.
The [reader bridge checks](../../tests/fixtures/span/check.dx) exercise the UTF-8 byte budget for JSON, Markdown and CSV with `tests/commands.sh span-pages`.
The host appends a newline to the projected text.
Both the output budget and the retained UTF-16 size reserve space for it.

[`sexp/json-view`](../../std/sexp.dx) writes a single S-expression directly from validated JSON, preserving duplicate keys, number spellings and the depth limit of the tagged tree.
For JSON details, the renderer records both pairs of UTF-16 boundaries as each value closes.
Field ranges begin at the opening quote of the key and end immediately after the value.
Keys and string values include the original quotes and escapes.
Number and boolean payloads share the range of the enclosing value.
The [prepared input](../../std/selector-input.dx) looks up a generated range by binary search on the ordered end offsets and checks the start before returning a match.
This keeps repeated values distinct and excludes generated tags.
The index stores four consecutive integers per entry and constructs a range only for a returned match.
Both the native selector and the reader bridge use this index for [structured results](../../.claude/skills/dx/references/commands/search.md#inspecting-data-files).

For CSV, [`csv/visit-rows`](../../std/csv.dx) delivers one located record at a time.
The renderer indexes the entire input for the `csv` form, each record without its line terminator for `row` and each field with its original quoting for a text match.
A range with both offsets equal to zero can identify a blank first record, an empty first field or an empty file.
The reader bridge uses negative offsets for an absent range.
Both formats remain read-only.

The 64 MiB budget includes a final newline.
Near that boundary [`utf8/encoded-length`](../../std/utf8.dx) counts the bytes in an i64 without allocating a byte array.
The [distribution tests](../../tests/launcher.mjs) check exact number spellings and diagnostic offsets outside the checkout.

The structural reader compiles listings, source selectors and patches once with `selector/try-parse-request`.
The [selector library](../../std/selector.dx) checks that every replacement has the same file scope and keeps each replacement's original spelling.

[Structural edits](../../.claude/skills/dx/references/commands/patch.md) support `(remove SELECTOR)` alone or alongside `(replace SELECTOR FORM)` in a patch.
Removals keep the surrounding comments and whitespace and reject token merges and newly exposed script headers.
The [JSON-RPC checks](../../tests/commands/selector-rpc.sh) replay mixed edits and compare them with CLI writes.
The [typed patch checks](../../tests/commands/select-typed.sh) verify the complete edit and compare the file after every preview, rejection and write.
The [project checks](../../tests/release-loop.sh) rebuild a sibling command after an edit that preserves the module's length and timestamp.
They compare the preview with the saved source and check the executable result before and after the write.

The [structural reader](../../tools/span.dx) prints span records in packed batches and sends raw form offsets one page at a time.
The host slices the original source at those offsets so overlapping forms retain their exact spelling.
Source-only edits return the count and revised text without reporting individual ranges.
The [source output checks](../../tests/commands/select-source.sh) verify line endings, workspace imports and empty stdout on rejected edits.
[Projection tests](../../tests/commands/select-output.sh) check quoted file names, ordered output, partial failures and closed pipes.
Run `tests/commands.sh select-calls` for [field shorthand, optional form names and nested call edits](../../tests/commands/select-calls.sh).
The [dX fixture](../../tests/fixtures/select-call.dx) checks UTF-16 ranges separately from scalar columns after a supplementary character.
Run `tests/commands.sh select-output` to check large source files, JSON and CSV projections and a query split inside a surrogate pair without Node.
The same group checks the JSON path and point results inside a supplementary character and rejects invalid offsets before producing output.
Both the handbook file and its containing directory must yield the same fence under the selected heading.
A simultaneous swap must print identical JSON for its preview and write, with both replacements referring to the original source.
The [dX fixture](../../tests/fixtures/select-output.dx) computes expected UTF-16 spans for 8,193 forms and distinguishes scalar columns from code unit offsets.

Run `tests/commands.sh select-patch` for [patch previews and writes](../../tests/commands/select-patch.sh) without Node.
The [dX fixture](../../tests/fixtures/select-patch.dx) replays the preview in reverse order and compares the result with the expected source.
The runner checks the same bytes after a write and requires rejected edits to leave the original file intact.
The [table fixture](../../tests/fixtures/select-table.dx) checks ordered rows and projected topics before editing a single count.
A numeric filter matches a literal of the same spelling and leaves an arithmetic expression unevaluated.
Replacing an atom with itself reports a match and exits successfully.
An unmatched selector prints no rows and exits with status 1.

The [dX reader](../../tools/span.dx) formats default selector rows and patch previews in batches.
Long overlapping matches use slices of the original source at UTF-16 offsets.
JSON replies and resident queries retain their structured fields.
The [typed reader checks](../../tests/fixtures/span/check.dx) verify all 8,193 span and preview rows with an escaped label and CRLF inside each form.
The [launcher checks](../../tests/commands/select-output.sh) also compare absolute and relative file names.

The [search scanner](../../tools/search.dx) batches complete command-line rows in one page of scratch memory per scanner.
It copies the path prefix and writes the line number alongside the original bytes, then reports the number of matches.
Oversized rows, path listings and custom printers keep individual callbacks.
Use the [search benchmark](../../bench/launch.md#cached-repository-search) to compare path listings with dense output.

[One-shot selectors](../../.claude/skills/dx/references/commands/select.md) can match exact atoms and forms while the reader parses the source.
Both `dx select` and the [dX span tool](../../tools/select-span.dx) use this path.
Run `tests/commands.sh select-spans` to compare the [standalone and resident results](../../tests/commands/select-spans.sh) without Node.
The [client](../../tests/fixtures/span/selection.dx) checks each match against the reader’s written ranges and the exact source slice.
The [queries](../../tests/fixtures/span/example.dx) include empty cursor results, escaped atoms, 4,000 nested vectors and projected table columns.
The client computes all 4,002 expected path spans from the nesting depth.
The command checks reject overlapping edits and compare the ordered replacements after narrowing the selector.
The reader still checks skipped files and preserves the context needed by shorthand fields.
Repeated queries reuse their original documents and token indexes.

The [dX search scanner](../../tools/search.dx) skips 16 bytes at a time with standard Wasm SIMD when no partial match is in progress.
For an exact term of at least two bytes, it compares the first two bytes and the final byte at sixteen possible starts.
All three vectors must fit inside the input.
If there is no candidate, the scanner counts line endings in the block and resumes after the last break.
A CR at the end of a block stays with the ordinary line reader so an LF in the next block cannot count twice.
The [line tests](../../tools/search.test.dx) compare these counts and byte ranges with a scalar scan.
A partial match uses the prefix table, including overlapping matches.
Case-insensitive searches return to the scalar matcher for a possible start, a line ending or a non-ASCII byte.
The [search tests](../../tests/commands/search.sh) cross every vector lane and stop at the last byte of a memory page.

[Literal text search](../../std/text.dx) scans a one-unit needle without allocating a prefix table.
[Tests](../../tests/text.test.dx) check the first matching UTF-16 offset even when the needle is one half of a surrogate pair.
Longer needles first try the earliest possible match ending with the final unit.
For `text/index-of-from`, add the inclusive start to the final unit’s offset in the needle.
The sum can exceed the signed 32-bit range.
Subtracting it from the source length gives the remaining width after the start minus the final unit’s offset.
Both lengths are nonnegative signed integers, so their difference fits in a signed 32-bit value.
The scan checks four consecutive units in order when at least four remain.
It checks shorter tails one unit at a time and stops before reading when the difference is zero or negative.
If the comparison fails at offset `k` in the needle, every later match needs a later occurrence of that unit.
Subtracting `k` from the next occurrence gives the first window worth checking.
A 64-bit mask records up to 63 units immediately before the needle’s final unit.
If the unit at the end of the current window is absent from the mask, the search can advance by the marked length plus one.
The [window proof](../../verify/search-window.md) checks that every shorter shift would place that unit inside the marked part of the needle.
A collision in the low six bits only keeps extra candidates for exact comparison.
Full comparisons in this window scan stay disjoint until the last possible start or a switch to linear prefix search.
Splitting at every occurrence of a single UTF-16 unit also uses the direct scan.

`text/last-index-of` compares candidate starts from right to left and accepts the empty needle at the end.
For longer needles it checks the suffix first, then the preceding occurrence of the first unit.
If a candidate fails at offset `k` in the needle, an earlier match needs an earlier occurrence of the unit at that same offset.
The reverse scan keeps the furthest mismatch seen so far and subtracts its offset from each occurrence to recover the candidate start.
Starts decrease and the offset can only increase by one needle length in total, so the scans take linear time.
After the initial checks, the search allows one needle length plus half the remaining source length in matched units across rejected starts.
On reaching this limit it switches to a forward prefix search.
After each match the prefix search keeps the longest proper prefix that is also a suffix, so it can find a later overlapping match.

The [resident selector](../../tools/select.dx) compares every file with its last successful byte sequence before decoding it again.
It checks through the end of the file on each request so a same-length edit is visible even with unchanged timestamps.
[Session tests](../../tests/commands/select-session.sh) cover a split UTF-8 character, invalid input, recovery, truncation and growth.
They also check Markdown heading changes, quoted CSV cells, malformed rows and reordered columns with [projected source ranges](../../tests/fixtures/select-view.dx).
Run `tests/commands.sh select-data` to compare [JSON and CSV source ranges](../../tests/fixtures/select-data.dx) across directory sessions, explicit path sessions and fresh commands.
The same escaped JSON value keeps its projected offset when an initial CRLF shifts its source range by two units.
The [directory view checks](../../tests/commands/select-tree.sh) compare projected JSON fields with their original spans and preserve the exact text of multiline library targets.
The [directory session checks](../../tests/commands/select-directory.sh) follow repeated roots through syntax errors, deletion of all matches and creation of a new file.
They replay the same three-file sequence as the cache tests, which check every snapshot read with room for two files or six UTF-16 units.

The [`nth` selector](../../.claude/skills/dx/references/commands/select.md) extracts children by written position, counting backward from the end for negative indices.
For example, `(nth (form export/fn filter-map) 2 1 0)` selects the name of the second parameter in [`array/filter-map`](../../std/array.dx).
[Selector tests](../../tests/selector.test.dx) check nested groups and edits whose projected children appear in a different order from their parents.

[`std/selector`](../../std/selector.dx) resolves `rows`, `where` and `column` against the same indexed document as other selectors.
Use `selector/try-select` for spans and `selector/try-select-forms` for parsed forms.
Both report schema and row errors before returning matches.
The CLI and editor service can combine cell edits with ordinary replacements in one patch.

[`./dx search -i`](../../tools/search.dx) matches Unicode case folds while reporting original lines.
The scanner keeps the byte offsets of each line, folds an ASCII prefix directly and decodes the remaining UTF-8 with replacement.
The default scanner matches literal bytes and omits Unicode conversion.
