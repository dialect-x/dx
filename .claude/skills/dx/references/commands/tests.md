# Running tests and checking examples

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx test [--workspace DIR] [--find-library | --as-module] [--list] [--affected FILE]... [--affected0-from FILE] [--changed [--base REV]] [--explain] [--watch] [--inline | --markdown] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ... | --files0-from FILE | - | --stdin-file FILE.dx | --stdin-file FILE.md | --stdin-import MODULE.dx SUITE.dx|DIR | --candidate DIR|LOCK|- (FILE ... | PROJECT) | --candidate DIR --stdin-file FILE.dx | --stdio FILE.dx]`.
On Linux amd64 with Bash 5 and the checkout build tools, use `printf '(test "sum" (= (+ 1 2) 3))\n' | ./dx test -` to [run an unsaved suite](../../../../../docs/spec/tests.md#portable-test-execution) before installing the native test host.
The same checkout can list suites with `./dx test --list DIR` and run loose suites with `./dx test --filter TEXT FILE.test.dx DIR`.
Directory listings and batch runs build the walker on demand and reuse it while its inputs match.
Use `./dx test --workspace . consumer` to run a library directory that imports a sibling provider.
With no paths the runner searches the working directory.
By default it walks directories in sorted order for `*.test.dx` files and skips hidden entries, `_build`, `node_modules` and symlinks encountered during traversal.
Use `./dx test --inline DIR` to also discover [tests in ordinary dX sources](../../../../../docs/spec/tests.md#discovering-inline-tests), including runnable `@example` blocks.
Use `./dx test --workspace . --inline --watch --changed app` to follow callers of saved edits in a Git workspace.
Installed distributions use a bundled dX module for traversal.
The Node host passes filenames through the [WebAssembly string builtins](https://www.w3.org/TR/wasm-js-api/Overview.html) and preserves their UTF-16 ordering.
For directory execution through the Node host, prepare the walker with `node tools/test-discovery.mjs`.
Directory tests reuse the prepared module while its inputs match and use the host walker on a cache miss.
An explicit source file can have any name.
A `.md` path selects [documentation tests](#testing-markdown).
Use `--` before a path starting with a dash.

Use `./dx test --changed --list --explain` to preview the [tests selected by Git](../../../../../docs/spec/tests.md#testing-a-git-working-tree) and omit `--list` to run them.
Pass `--base REV` with `--changed` to compare current files against a specific commit.
Discovery uses the supplied roots and explanations name inputs from the repository root.
Use the [checkout selector](../../../../../docs/spec/tests.md#native-test-discovery) for compiler or test infrastructure changes.

Use [`dx test --watch`](../../../../../docs/spec/tests.md#watching-a-project) to keep a selection open across saves and Ctrl+C to stop.
Use `dx test --watch --changed` to follow working tree edits, or name a suite to repeat its tests without Git.
It follows source, `dx.lock` and quoted JSON and CSV imports within watched directories.
With `--changed`, moving `HEAD` or the chosen `--base` also refreshes the selection.
Put `--workspace DIR` first when the selection uses sibling libraries.

Preview tests for a saved edit with `./dx test --list --affected src/item.dx` and omit `--list` to run them.
Repeat `--affected FILE` to match any of several inputs and add `--filter TEXT` to narrow the test names.
Add `--explain` to show one matching input per suite on standard error while keeping the listing or test report on standard output.
The [input selector](../../../../../docs/spec/tests.md#selecting-tests-by-input) follows current imports, manifests and lockfiles without Git.
To find callers of a draft before saving, run `./dx test --list --stdin-import src/item.dx . < draft.dx`.
Omit `--list` to run the selected suites with the same draft and add `--explain` to show the import for each suite.
For unsaved input in a trusted folder, [select affected tests in VS Code](../../../../../plugins/vscode/README.md#run-affected-tests).
The editor also finds imports inside [marked examples](#testing-source-examples) in the suite.
Enable `dx.tests.includeInline` in the workspace folder to include ordinary modules as with `--inline`.
Use a full run to check unrelated suites or to test Markdown pages.

For a [NUL-terminated path list](../../../../../docs/spec/tests.md#reading-test-paths), use `--affected0-from FILE` for changed inputs and `--files0-from FILE` for the suites to search.
Supply either list on stdin with `-` and give a path for the other if you need both.
An empty list selects no tests.
For example, run `dx deps --registry --print0 . | dx test --workspace . --files0-from -` at the collection root.

```dx
(test "addition"
  (= (+ 20 22) 42))
```

Pass `-` to run one suite of named tests from standard input.
Use `./dx test --list --filter sum -` to check the entire suite and list only names containing `sum`.
Listing shows the position of each test body and skips execution.
An anonymous suite can import standard modules and uses `--workspace DIR` as the root for loose imports.
Use `--stdin-file FILE.dx` or `--stdin-file FILE.md` to give the buffer a path under an existing directory.
The runner uses that directory's `lib.dx` and the usual workspace grants.
The file may be absent or contain a saved version.
For example, `./dx test --workspace . --list --stdin-file app/check.test.dx` lists the tests you pipe in under their original file name.
Neither mode writes the source or uses the saved test cache.
A dX buffer includes [marked examples](#testing-source-examples) alongside ordinary tests.
Try `./dx test --stdin-file tests/fixtures/cli/in-range.dx < tests/fixtures/cli/in-range.dx` to run the upper bound example before editing the comparison.
Use a saved path or [discover Markdown pages](#testing-markdown) with `--markdown`.

To [try a proposed lock](../../../../../docs/spec/tests.md#testing-a-proposed-lock), use `./dx test --candidate LOCK SUITE.dx README.md` with one or more saved files.
Pass a directory in place of `LOCK` for a new manifest and its matching lock.
Parallel workers reuse the same proposed inputs for every file.
Each Markdown fence keeps its own scope and line numbers.
Use `-` for a lock on stdin or add `--list` to check imports and list matching tests.
When `./dx test --help` lists `--candidate LOCK PROJECT`, run `./dx test --workspace . --candidate review shop` for all suites in one library.
Discovery skips nested libraries and accepts `--inline` or `--markdown`.
The test skips saved results and leaves the installed lock untouched.

To require a specific suite to use a draft, pass the import path and one saved dX suite to [`--stdin-import`](../../../../../docs/spec/commands.md#checking-a-change-to-an-imported-module).
The suite must import that module directly or through another module.
Its [marked examples](#testing-source-examples) run alongside ordinary tests and can block a [checked write](../../../../../docs/guide/inspection.md#test-a-module-before-saving-it).
The runner reads the replacement from stdin, keeps both files intact and skips the saved test cache.

```sh
./dx test --workspace . --find-library --filter total \
  --stdin-import shop/src/price.dx shop/tests/order.test.dx < draft.dx
```

Add `--list` to check the imports and list matching tests without running them.
A failed assertion shows the original test expression and the value produced by the draft.

```sh
printf '%s\n' '(test "sum" (= (+ 20 22) 42))' | ./dx test -
printf '%s\n' '(test "sum" (= (+ 20 21) 42))' |
  ./dx select --source '(replace (atom 21) 22 :expect 1)' - |
  ./dx test --stdin-file sum.test.dx
```

For [repeated runs](#test-sessions), use `./dx test --stdio --filter TEXT FILE.dx` and send `test` after each save.

Put `--compiler FILE.wasm` immediately after `./dx test` to use a trusted [standalone compiler](../../../../../docs/guide/compiler.md#bootstrap-the-standalone-compiler).
Changing the granted workspace, a manifest, the lockfile or a verified Git snapshot invalidates the affected library suites.
With `--list` the standalone compiler checks the entire file and returns names and source ranges without emitting Wasm.
Rebuild the local compiler from this checkout if an older seed lacks test input metadata.
A type error in an unselected test still prevents listing that file.
The test runner reports the operands of failed primitive numeric and text equalities and supports the `equal/same` diagnostics below.

On Linux amd64, run `tools/test-host.sh` with the Wasmtime 48.0.11 C API SDK in `WASMTIME_C_API` to build the optional native test host.
If focused tests run without Node but discovery falls back to Node, check `tools/test-host.sh --check` and rebuild the host if its inputs changed.
Repeat `./dx test` with a fresh absolute `DX_CACHE_DIR` and Node blocked to exercise discovery without cached suites.
It runs loose files and library suites without Node, including tests that use WASI Preview 1.
Use `dx test --workspace . app/value.test.dx` when the suite imports sibling libraries.
Use [`--find-library`](../../../../../docs/spec/commands.md#finding-the-library-for-a-nested-entry) to resolve nested suites through their nearest enclosing library, including named buffers and batches spanning multiple packages.
Use [`--as-module`](../../../../../docs/spec/commands.md#checking-a-file-as-a-library-module) for tests inside the library module itself.
For example, `dx test --workspace . --as-module app/src/menu/items.dx` runs tests with the same qualified names that callers import.
Name the `.dx` files explicitly or use a named dX buffer or test session.
Use `dx test --workspace . --list --filter value app/value.test.dx` to inspect matching names and positions without running the tests.
With the native walker installed, `dx test --workspace . --list app/ provider/value.test.dx` combines a directory and a saved suite.
Focused tests can use compile-time expressions, including calls to imported dX functions.
The same host runs [unsaved suites](../../../../../docs/spec/tests.md#unsaved-native-tests) with `-`, `--stdin-file FILE.dx` or `--stdin-file FILE.md`.
Use `dx test --workspace . --stdin-file app/value.test.dx` to check a draft that imports sibling libraries.
Use `--filter`, `--seed` and `--cases` as usual.
For loose files without an explicit workspace or expanded examples, the [native cache](../../../../../docs/spec/tests.md#native-focused-tests) stores one full suite and up to two filtered selections per entry.
Single-file library and explicit workspace runs share the [resident cache](#test-sessions) for the same import root, entry and filter.
A single run can skip compiler startup after verifying the cached module and all source inputs.
It still runs the selected tests with the requested seed and case count.
Use [native discovery](../../../../../docs/spec/tests.md#native-test-discovery) with `./dx test --list` or pass files and directories in the order to visit them.
Repeated listings check the selected compiler and all source inputs before reusing names, even when an edit preserves file timestamps.
Run `./dx test` with optional directories and filters to execute suites without Node.
Discovered loose files and library suites support compile-time expressions, including calls to imported functions.
Use `dx test --workspace . app/ provider/value.test.dx` to run a directory and an explicit suite that import sibling libraries.
Repeated directory runs can reuse verified modules while running every selected test again with the requested seed and case count.
Discovery still reports errors in files with no matching tests.
The native host checks imports for the entire batch before executing a test.

The compiler can compile uncached files and Markdown blocks in parallel.
The default uses up to 12 CPUs for compilation and budgets one GiB of available memory per worker with a minimum of one worker.
On Linux amd64, preparing more than 16 uncached suites after discovery raises the default compiler limit to 24 under the same budget.
On Linux amd64 the native runner can use up to 32 CPUs under the same memory budget to load and execute prepared batches.
Use `--jobs 1` for serial compilation and execution or `--jobs N` for a positive limit.
The portable Wasmtime runner can run several suites at once and reports the results in discovery order.
On Apple Silicon it compiles serially by default and runs up to four suites at once.
Native discovery checks all selected modules before running tests and shares the execution limit across suites.
On Linux amd64 the native single-file runner can execute independent tests concurrently even in a small module.
It keeps every seed of a property on the same thread.
The general runner prepares at most 32 suites at a time.
Up to four uncached loose files in one directory can share a compiler invocation.
A serial run compiles each file independently.
Spare workers can run independent tests from several ready suites without Wasm imports.
The general runner keeps small selections on the main thread.
Suites with imports, including WASI, execute in discovery order.
Each property checks seeds in order and stops at its first failure.
If a worker exhausts its smaller stack, the main thread retries from the affected seed.
Output and diagnostics always follow discovery order.
The cache stores compiled suites and source locations.
Every selected case runs again, including on a cache hit.
See the [test runner benchmark](../../../../../bench/tests.md#test-runner-feedback).

Test names must be nonblank strings, unique within a source file or a single documentation block.
Each body is one expression of type `bool/T`.
Use a `let` or a helper for setup.
Tests can call private definitions and import modules.
Only entry-file tests run.
The compiler checks entry-file test bodies with `./dx check FILE` and omits them from regular builds.
Use `./dx type` and `./dx definition` inside tests to inspect expressions or follow references to a seed or helper.

For `=`, `i32/=`, `i64/=`, `f32/=`, `f64/=` and `text/=`, put the actual expression on the left and the expected expression on the right.
The compiler evaluates each operand once, left to right.
For example, `(test "sum" (= (+ 20 21) 42))` reports

```text
  (= (+ 20 21) 42)
  expected: 42
    actual: 41
```

Text failures show quoted excerpts around the first difference and its zero-based UTF-16 offset, adjusted to the start of the differing Unicode scalar.
A surrogate pair stays together if either operand contains a pair across the difference.
An unpaired unit counts as one character.
If the shorter text ends at a character boundary in both strings and is a prefix of the longer text, the offset is the end of the shorter text.

The runner shows comparison details for the test result and for the first false operand of a final `and`.
This works through nested `and` expressions and the final values of `let`, `let/*` and `do`.
For example, `(and (= 2 2) (= 3 4) (trap))` reports an expected value of 4 and an actual value of 3 without reaching the trap.
Comparisons under `or` or `!` can fail in a passing test, so the runner omits their values.
Other failed predicates and traps retain the expression report alone.

Use `equal/same` to compare arrays, records and other types implementing `equal/Eq`.
The compiler follows import aliases.
For example,

```dx
(import std/equal :as e)
(import std/text)

(test "numbers"
  (let items (array/literal _ 2 3)
    (e/same items (array/literal _ 2 3))))
```

The runner calls the selected equality implementation once.
On failure it shows integers, booleans and text directly.
Other values use `text/of` if the program includes `std/text` and the type implements `text/Display`.
The renderer sees each value after comparison, in operand order.
Two unequal values may share a rendering.
The report then shows that rendering once.
Types without a renderer still get location and expression diagnostics.

For a [validation assertion](../standard-library/validation.md), compare `validation/diagnostics` with the empty string.

```dx
(import std/text)
(import std/validation :as v)

(test "server ports"
  (let ports (v/collect-each (v/between 1 65535 "invalid port"))
    (text/= (v/diagnostics ports (array/literal _ 443 8080)) "")))
```

Changing the second port to zero gives this line on stderr with the standalone compiler.

```text
  validation: {"issues":[{"path":[1],"reason":"invalid port"}],"truncated":false}
```

The JSON includes the full path of each retained issue even when a key exceeds the normal text excerpt length.
The comparison must use `text/=` with the direct call on the left and the literal `""` on the right.
Import aliases work and setup can use `let`, `let/*` or `do`.
Other comparisons retain ordinary text diagnostics.

The runner reserves the export prefix `dx.failure:` in test builds.

The filter is a case-sensitive substring of the name.
The compiler checks all tests, including those the filter skips.
An excluded test can call a custom host function without requiring that function for a selected pure test.
The module still retains imported globals, memories, tables and tags.
If a selected test or module startup needs an unavailable import, the runner reports its kind, module and name before instantiation.
`--list` reports the selected names with one-based expression locations and runs no tests.
A false result or a trap prints the original expression and its location.
Remaining tests continue.
Exit status is 0 on success, 1 on test or file errors or no matches and 2 for invalid options.

On Linux amd64, dX compiles and runs tests with Wasmtime on native installations.
With Bash 5, the [portable runner](../../../../../docs/spec/tests.md#portable-test-execution) also handles saved tests, stdin and Markdown pages, including tests that print or exit through `std/cli`.
With procfs available, portable Linux amd64 packages and seed-only checkouts can also keep a compiler worker open for `dx test --stdio`.
Both runners report missing host imports directly, including in resident sessions.
Tests can exercise `std/cli` filesystem errors without Node.
For [WASI Preview 1 clock calls](../../../../../docs/spec/tests.md#check-a-monotonic-clock), export the memory that receives the result.
The runner grants no directories to the guest, even when the compiler reads sources from a workspace.
For WASI Preview 1 calls outside the portable adapter's subset, use the native Linux amd64 host or a source checkout with Node.
Each test gets a fresh module instance, including fresh globals and memory.
A module start function runs on each instantiation.
A function called `main` is not invoked automatically.
For WASI Preview 1 the host provides no directory or environment grants and no user arguments.
An explicit exit fails that test.
Run trusted code only.
Use separate host fixtures for custom imports and unsupported Wasm proposals.

The general runner stores compiled modules and test locations under `_build/dx-tests-v4`.
The runner reads a failed expression from the same source text it checked against the cache.
When two installations share `DX_CACHE_DIR`, each standard library root gets its own entries for external tests and documentation examples.
A listing-only record contains no executable bytes and can serve only another listing.
If a saved suite needs an unavailable host, a filtered run can keep a separate compiled selection beside the complete suite.
Changing the filter replaces only that selection.
A cache hit checks the compiler, entry file, transitive file imports and saved record by content.
Every selected test executes again.
See [runner checks](../../../../../tests/dx-test.mjs).

## Test sessions

Keep one saved `.dx` file open while editing it or its imports.
Start `./dx test --stdio --filter TEXT FILE.dx` once and send `test`, `list` or `results` on its own line after each edit.
Omit `--filter TEXT` to select the whole suite.
The filter, seed, case count and workspace stay fixed until stdin closes.
Use `list` as a request in place of the `--list` flag.

```sh
printf 'list\ntest\n' | ./dx test --stdio --filter 'UTF-8 sizing' tests/utf8-stream.test.dx
```

Each request returns one JSON object with the numeric `status` and the text of `stdout` and `stderr`.
Read a reply before making the next edit.
A failed test or invalid source leaves the session ready for another request.
An unknown request returns status 2.
Close stdin to end the session.

Send `results` to run the saved suite once and read the outcome of each named test.
For example, save `(test "probe" false)` as `probe.test.dx` and run the following command.

```sh
printf 'results\n' | ./dx test --stdio probe.test.dx
```

The reply includes the same status and streams as `test` and adds two fields.

```json
{
  "status": 1,
  "stdout": "0 passed, 1 failed, 0 file errors\n",
  "stderr": "probe.test.dx:1:15: FAIL probe (returned false)\n  false\n",
  "outcome": "failed",
  "results": [{"label": "probe", "line": 1, "column": 15, "outcome": "false"}]
}
```

Use the row’s `label` and `outcome` to tell a returned `false` from a `trap` or a `pass`.
The one-based `line` and `column` point to the test expression shown by `list`.
A compilation failure gives `"outcome":"compile-error"` and a filter with no matches gives `"outcome":"empty"`.
Both have an empty `results` array.
See the [full set of outcomes](../../../../../docs/spec/tests.md#resident-test-execution) for property tests, guest exits and host errors.

To try several revisions of a dependency without saving them, send `test-import`, `list-import` or `results-import` followed by two JSON strings on the same line.
Give the direct or transitive import's project path first and its complete replacement source second.
Use `results-import` to compare the outcome of the same test across drafts, including a returned `false` or a trap.
Use the same [import root as the checker](check.md).
For a loose suite, use paths relative to its directory.
For a library, use the workspace if given or the suite's directory by default.
With `--find-library` or `--as-module`, use the workspace or the working directory.

After creating the [quantity discount project](../../../../../docs/guide/inspection.md#test-a-module-before-saving-it), try two implementations of the price rule.

```sh
dx test --workspace . --find-library --stdio --filter "five at a discount" shop/tests/order.test.dx <<'EOF'
list-import "shop/src/price.dx" "(fn unit-price [(count i32/T)] i32/T 10)"
results-import "shop/src/price.dx" "(fn unit-price [(count i32/T)] i32/T 10)"
results-import "shop/src/price.dx" "(fn unit-price [(count i32/T)] i32/T (if (>= count 5) 8 10))"
test
EOF
```

The first request checks the draft and lists the matching test without running it.
The second reports `false` because the total is 50 where the test expected 40.
The corrected draft reports `pass` at the same source position and the last request runs the saved project.
Each draft applies to one request and leaves the files and saved test records unchanged.

Use a matching compiler and tools from [v0.16.0](../../../../../releases/v0.16.0.md) or later.
The portable Wasmtime runner and the Linux amd64 native host support `results` and all three draft requests.
The general Node runner accepts only `test` and `list`.

The [command test](../../../../../tests/dx-test.mjs) shows how a client can change a library with `dx select --write`, rerun the same filter and repair the edit.
After a save, `list` and `test` can reuse dependencies checked by the [compiler](../../../../../docs/spec/tests.md) in that session.
Both commands check the entire suite, including tests outside the filter.
A listing returns names and locations without emitting a module.
Each run creates fresh test instances.
Close unused sessions to release the compiler heap even if you only requested listings.

A Linux amd64 checkout uses the portable session if its optional native test host is out of date.
Run `tools/test-host.sh --refresh` to update the host after a checkout change.
For a loose file or a library, the [native session](../../../../../docs/spec/tests.md#resident-test-execution) keeps the compiled suite in memory and runs compile-time expressions through isolated Wasmtime processes.
Use `dx test --workspace . --stdio app/value.test.dx` to let a library import sibling dependencies inside the workspace.
A loose test file still resolves local imports under its own directory.
Both `list` and `test` pick up edits to `@example` fences in the entry module without restarting the session.
If the first run uses `test`, the host can reuse a saved module after checking the compiler, filter and every source by content.
Cases run again with the current seed and case count.
Restart it to select a new checkout compiler after changing compiler sources.
The compiler watches the local library manifest and lockfile for changes, including creation or removal of the lockfile.
Restart a native session after adding or removing the manifest or replacing a granted directory.
Under memory pressure the runner can use a separate compiler process for each cache miss.
Both Wasmtime hosts give WASI tests empty stdin so a guest cannot consume the next session request.
Each host captures output separately for each test and includes both streams in the JSON reply.
The Node session runner uses a child process for selections that retain WASI imports.

## Testing source examples

Run `./dx test tests/fixtures/cli/in-range.dx` to exercise the [inclusive bound example](../../../../../tests/fixtures/cli/in-range.dx).
Place `@example` on its own line immediately before a fenced dX test in the module header or documentation of a top-level declaration.

````text
; Doubles an integer.
; @example
; ```dx
; (test "double" (= (twice 21) 42))
; ```
(fn twice [(x i32/T)] i32/T (+ x x))
````

All marked examples share the file’s imports, private declarations and ordinary tests.
On Linux amd64 with Bash 5, `./dx test --list tests/fixtures/cli/in-range.dx` discovers them and `./dx test tests/fixtures/cli/in-range.dx` runs them without Node.
A [seed-only checkout](../../../../../docs/spec/tests.md#portable-test-execution) lists examples directly in the compiler and builds the example reader on demand for execution.
The cache tracks the expanded module and its imports by content.
Ordinary builds ignore the examples.
Use distinct test names in that file.
`--list` and failures report the original source coordinates.
Unmarked fences, detached comments and tail comments stay inert.
Pass a module explicitly to run its marked source examples.

## Testing Markdown

Run `./dx test README.md` to check the introductory example.
To check an editor buffer, pipe the entire Markdown document to `./dx test --stdin-file guide.md`.
On Linux amd64 with Bash 5, a [checkout with only the seed](../../../../../docs/spec/tests.md#portable-test-execution) supports both saved pages and buffers without Node.
The parent directory supplies sibling imports even if the page does not yet exist.
A fence error starts with the page location, such as `guide/notes.md:4:15`.
If an imported module fails to compile, its own location follows the page name.
Use `--list` to see the positions in the original buffer or `--filter TEXT` to run matching tests across fences.
For example, this lists a test on the third line without creating `guide.md`.

```sh
printf '%s\n' '# Draft' '~~~dx' '(test "sum" (= (+ 2 3) 5))' '~~~' |
  ./dx test --list --stdin-file guide.md
```

Use `./dx test --markdown README.md .claude/skills/dx/references` for the introduction and all nested dX guides.
With `--markdown`, directories contribute Markdown pages with a case-insensitive `.md` extension.
Explicit files still run in the same request, including dX sources.
Run `./dx test --markdown --list` to preview named examples below the current directory.
On Linux amd64 the native hosts list tests across all fences in a loose Markdown page with `dx test --list guide.md`.
A source checkout uses the current compiler and checks the native helpers before running the page.
After changing helper sources or the standard library, rebuild with `tools/test-host.sh` to resume native execution.
Use `--filter` to match names across fences.
List several pages together with `dx test --list guide.md examples.md`.
Include loose dX files in the same listing with `dx test --list guide.md sample.dx`.
Repeated paths keep their first position and use the last spelling supplied.
A page with errors still contributes its valid listings and the command exits with status 1.
Run one or more pages with `dx test guide.md examples.md` and use `--jobs N` to limit parallel work.
Mix pages, loose modules and directories with `dx test guide.md sample.dx tests/` to get one summary in request order.
Without `--markdown`, directories contribute only `*.test.dx` files.
Pass an absolute path with `dx test --compiler "$PWD/lib/dx.wasm" guide.md tests/` or set `DX_COMPILER` to use a prebuilt compiler.
The native host checks every selected module and fence before running any test.
A native installation rejects unsupported imports before running the batch.
Each fence has its own namespace and cache entry.
Loose pages in one directory share import verification for the duration of the request.
Reports follow fence order and count a page with several compilation errors as one file error.

Use a closed code fence of at least three backticks or tildes with `dx` as its first info word.
The opening and closing lines can have up to three leading spaces.
The closing fence needs the same character and at least the opening length.
Only blocks with a top-level `test` declaration enter the test compiler.
Prose, comments, strings, other languages and examples without tests do not create tests.
Here is a complete example.

````markdown
```dx
(fn twice [(x i32/T)] i32/T (+ x x))

(test "doubling" [n]
  (= (twice n) (* 2 n)))
```
````

Each block is a separate compilation unit.
Repeat imports and helper declarations where needed.
Relative imports resolve from the document's directory.
A broken block reports its error and leaves other blocks runnable.
`--list` and failures use the original Markdown file and coordinates.
Use distinct names across blocks to select one example with `--filter`.
Seeded cases accept the usual replay flags.

The cache checks each block's source, line position, compiler and transitive imports.
Editing one block leaves unrelated blocks reusable if their contents and positions stay the same.
`./dx fmt FILE.md` formats the contents of closed `dx` and `lisp` fences.
Both commands skip fences quoted inside longer examples.

## Seeded tests

Give a named test one binder in brackets to run its boolean expression for a series of signed i32 seeds.
Use the seed directly, [sample a typed generator](../standard-library/generation.md#typed-generators) or start a [random stream](../standard-library/generation.md).

```dx
(import std/random)

(test "a die roll stays in range" [seed]
  (match (random/below (random/seed seed) 6)
    ((Some [n _]) (and (>= n 0) (< n 6)))
    ((None) false)))
```

The default is 100 cases starting at 0.
Each case adds one to the seed, wrapping from 2147483647 to -2147483648.
`--seed N` sets the first seed.
`--cases N` sets a positive count up to 2147483647.
These flags apply to every selected property.
Ordinary tests still run once.
A property counts as one named test in lists and summaries.

Each case gets a fresh module instance.
A false result or trap stops that property at its first failure and reports the case number and replay flags.
Other tests continue.
To rerun just one seed, use the reported flags with the file and a name filter.
For example, `./dx test --filter equal-range --seed -7 --cases 1 tests/random.test.dx`.
Reproduction assumes the same code and deterministic inputs.
For stateful failures, [shrink the operation trace](../standard-library/generation.md#shrinking-operation-traces) inside the seeded test.
Use the reported seed to regenerate the original and repeat the same reductions.
See the [generated array property](../../../../../tests/random.test.dx).
