# dX for VS Code

[Create a command or a library](#start-a-project) or open a `.dx` file to get syntax highlighting, snippets and compiler diagnostics.
The extension runs its own dX language server in a worker on desktop and on the web.
It includes the editor compiler, standard library and [Copilot skill](https://github.com/dialect-x/dx/blob/main/plugins/dx-language/skills/dx/SKILL.md).
Editing requires no download, shell command or local Wasmtime installation.

## Install

Use VS Code 1.110 or later.
If you installed the earlier `dialect-x.dx` preview, uninstall that preview in this window first so only one dX server starts.
In the Extensions view, search for `@id:dialect-x.dialect-x` and install **dialect-X**.
For [Remote SSH](https://code.visualstudio.com/docs/remote/ssh#_managing-extensions), connect first and install dX in the SSH window.

For a local project, you can also install from a terminal on the machine running the editor.
Use `code-insiders` in place of `code` for VS Code Insiders.

```sh
code --install-extension dialect-x.dialect-x
```

For an offline installation, download the [released VSIX](https://github.com/dialect-x/dx/releases/latest/download/dx.vsix) and its [checksum](https://github.com/dialect-x/dx/releases/latest/download/dx.vsix.sha256).
Run `shasum -a 256 -c dx.vsix.sha256` in the download directory before installing the file.
Run **Extensions: Install from VSIX…** and choose the downloaded file.

To try a preview, sign in to GitHub and download `dx.vsix` from a successful [VS Code build](https://github.com/dialect-x/dx/actions/workflows/vscode.yml) or [build it locally](#build-from-source).
Install it with `code --install-extension ./dx.vsix`.

Open a trusted workspace folder to resolve imports, including unsaved dX files and library projects with `lib.dx` and `dx.lock`.
In Restricted Mode you can edit a single buffer and use the bundled standard library.
The extension does not fetch project dependencies.

Opening a `.dx` file starts the bundled language server automatically.
Check that the status bar shows **dX**.
To check navigation in the dX checkout, press **F12** on `greeting/arguments` in `examples/greet/main.dx`.
VS Code should open the declaration in `examples/greet/greeting.dx`.

## Start a project

Open a trusted, writable folder and run **dX: New Project...** from the Command Palette.
In a workspace with multiple folders, first choose where to create the project.
Choose **Command** and enter `hello`, or choose **Library** and enter `labels`.
The name becomes a new child folder and the library name in `lib.dx`.
Choose a name starting with a lowercase letter and use lowercase letters, digits and single hyphens.
An existing file or folder with that name stops creation.

The bundled [`dx new` generator](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md#create-a-named-project) runs offline on desktop and the web.
A command opens `main.dx`, ready to [run](#run-a-command).
Press **F12** on `greeting/message` to open the function.
A library opens `greeting.dx` directly.
In either project, open `greeting.test.dx` and [run the test](#run-tests) or use `dx test` from the new directory.
The first Test Explorer run offers a separate compiler download.
For the next step, [try a local library and a Git package](https://github.com/dialect-x/dx/blob/main/docs/guide/first-package.md) from the parent folder.

## Find a workspace package

Open the folder containing your packages and run **dX: Find Workspace Package...** from the Command Palette in dialect-X 0.15.0 or later.
Type a library name, exposed module, subject, target or part of its path.
For example, type `view` to find packages exposing that module and compare their folders before choosing one.
The command opens the selected `lib.dx` or goes straight to it when there is only one package.

The search uses saved and unsaved manifests in trusted workspace folders on desktop and web.
It follows the [registry directory rules](https://github.com/dialect-x/dx/blob/main/docs/spec/dependencies.md#discovering-packages).
An ordinary source file named `lib.dx` permits discovery below it, while a library declaration hides any fixtures inside that package.
A malformed reachable declaration stops the search and identifies the file.
No package code runs and the search never contacts Git.

The editor accepts up to 8,192 manifest paths per folder and 8,388,608 UTF-16 code units across requested paths and declarations.
For a larger collection, open a subfolder or run `dx deps --registry --exposes view .` with dX v0.55.0 or later.

### Follow a local dependency

In dialect-X 0.16.0 or later, open a trusted folder containing both packages.
In `shop/lib.dx`, place the cursor on `prices` or inside the quoted path in this declaration.

```dx
(library "shop" (depend prices (path "../rates")))
```

Press **F12** to select the library name in `rates/lib.dx`.
Use **Find All References** on that name or either part of the dependency to see each direct consumer at its nickname.
The language server follows saved and unsaved paths within one workspace folder.
It distinguishes packages by directory even if both declare the same name.

References use the discovery limits above and skip broken declarations and their subtrees.
For indirect consumers or Git pins, use `dx deps --why NAME PROJECT` in dX v0.56.0 or later.

## Run a command

Open `hello/main.dx` from [Start a project](#start-a-project) and choose **dX: Run Active File...**.
The first run offers to install the [release compiler](#build-webassembly) in the extension's private storage.
Your edits stay in memory.
The **dX Commands** output channel shows standard output, any standard error and the exit status.

| Enter | Result |
| --- | --- |
| Leave the input blank | `Hello, world!` |
| `Ada & Lin 🐾` | `Hello, Ada & Lin 🐾!` |
| `--help` | Usage and options for `hello` |
| `--unknown` | An unknown option on standard error and exit status 2 |

One argument is literal, including spaces and shell characters.
For multiple arguments, enter a JSON array of strings such as `["--loud", "Ada Lovelace"]` for a command that accepts that option.
An array also lets you pass an empty string or an argument starting with `[`.
The input limit is 8192 UTF-16 units.
No shell interprets the input.

Change `Hello` to `Welcome` in `greeting.dx`, leave it unsaved and run `main.dx` again.
With no arguments, expect `Welcome, world!`.
Running a command leaves the project files and build outputs alone.

Each run starts a disposable Wasm worker with arguments, UTF-8 text output and an exit status.
Use the progress notification to cancel it.
Execution stops after ten seconds or one MiB of combined output.
For programs that need standard input, files, environment variables, clocks, sockets or other host imports, use [`dx run` in a terminal](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md).

## Navigate code

Open the folder containing these two files.
Save this declaration in `price.dx`.

```dx
; Counts the price in cents.
(export/fn cost [] i32/T 12)
```

Save the caller in `order.dx`.

```dx
(import price :as p)

(export/fn total [] i32/T
  (+ (p/cost) (p/cost)))
```

- Hover over `p/cost` to see its signature, type and documentation.
- Use **Go to Definition** to open `price.dx` or follow a standard import into the bundled source.
- Use **Find All References** to see checked references throughout the folder.
  **Show Call Hierarchy** groups calls by caller or callee and retains both ranges in `total`.
  Calls through a known immutable alias can be resolved while dynamically chosen functions remain indirect.
- Use **Go to Symbol in Workspace** to find `cost` by name, including declarations in unopened files.
  The search matches part of a top-level name regardless of case and includes unsaved changes.
- Type `p/` for public members or open the document outline to see local declarations.
- Use **Rename Symbol** on a local binding, [a named parameter](#rename-a-named-parameter) or [an exported function](#rename-an-exported-function).
  The compiler refuses a rename that changes what a reference means.
- Use **Format Document** for dX indentation.
  A quick fix can insert missing delimiters when the dX reader accepts the repair.

References and call hierarchies consider checkable `.dx` files, including unopened callers.
Caller and symbol searches skip `.git`, `.local`, `node_modules`, `_build` and `target` during file discovery.
A reference search also checks the defining module itself, including sources from `dx fetch` and the bundled standard library.
Open a smaller folder if a search exceeds 8,192 files.
A file with unresolved imports or type errors can be missing from results.
Each project graph accepts up to 512 requested inputs and 8,388,608 UTF-16 code units of project source.
Each file read from disk is limited to 2 MiB.
The server reuses checked references and call sites across edits to unrelated files.
Changing an import, adding a missing manifest or closing an unsaved dependency refreshes the affected callers.

## Add a missing import

With dialect-X 0.12.0 or later, open a folder and save a public function in `price.dx`.

```dx
; Returns the price in cents.
(export/fn cost [] i32/T 42)
```

In a second file, type `(fn total [] i32/T (price/co` and request completion.
Choose **cost** from **price**.
The editor finishes the name and adds `(import price)` in one step.
Close the two parentheses and use **Go to Definition** on `price/cost` to inspect the function before saving.

For a complete call such as `(fn main [] unit/T (cli/println "Hello"))`, open **Quick Fix** on `cli/println` and choose **Import std/cli**.
A fix appears only if the revised file checks with the current unsaved modules.
If both `cli.dx` in your project and the standard library supply a suitable function, choose the module by its import path.

This works on qualified calls in a function or test body.
A library can also suggest an exposed module from the project or a direct dependency.
For example, `price/cost` can come from `shop/price` when your project calls the dependency `shop` and that dependency exposes `price`.
An existing alias stays in effect.
The editor skips private functions, strings, comments and examples inside comments.
Suggestions use the project's available sources and the bundled standard library without downloading packages or changing a manifest.

## Try an expression

In [dialect-X 0.9.0 or later](#install), open `order.dx` from [Navigate code](#navigate-code) in a trusted folder.
With no text selected, run **dX: Try Expression** from the Command Palette or the editor context menu.
Press Enter to list the public API with `:help`.
Results appear in **Output → dX Expressions**.

1. Run the command again and enter `(order/total)`.
   The output is `24 : i32/T`.
2. In `price.dx`, change `12` to `15` without saving.
3. Return to `order.dx` and run the command again.
   Press Enter to repeat the call and see `30 : i32/T`.

If you select text, the command tries that selection immediately.
Each expression is a separate caller of the open module.
Use its name in a call, such as `order/total`.
Private names, the function's local bindings and the module's own import aliases stay out of scope.

| Input | Result |
|---|---|
| `:help order/total` | Read the signature, documentation and source location. |
| `:search total` | Find public names or documentation in this module. |
| `:type (order/total)` | Check the result type without running the function. |
| `:take 3 (offer/quantities)` | Preview three items with the [offer module](https://github.com/dialect-x/dx/blob/main/.claude/skills/dx/references/commands/evaluate.md#try-a-project-module) open. |

The command uses the bundled Wasm compiler on desktop and the web.
Each value runs in a fresh worker without host imports.
Cancel from the progress notification or let the ten-second execution limit stop the worker.
Use [the terminal prompt](https://github.com/dialect-x/dx/blob/main/.claude/skills/dx/references/commands/evaluate.md#try-a-project-module) to combine several imports.

## Check a call as you type

Starting in 0.6.0, type a space or comma after a function name or argument to see the signature.
Use **Trigger Parameter Hints** to open it again.
The editor highlights the current parameter and shows its `@param` documentation when available.

```dx
(import std/array)

(test "look up the second value"
  (let items (array/literal i32/T 12 42)
    (match (|> items (array/maybe-get :index 1))
      ((Some 42) true)
      (_ false))))
```

Place the cursor before `1` and trigger parameter hints.
The pipeline supplies `items`, so the editor highlights `(index i32/T)` and explains that the index starts at zero.
You can also use a direct call such as `(array/maybe-get items 1)`.
If a label changes the argument order, the highlight follows the label.

To see available argument names, delete `:index` and type the colon again.
The editor offers `:index` with its type and documentation.
It leaves out `:items` because the pipeline already supplies that argument.
You can also trigger suggestions in the middle of a label to replace it without changing the value.

The server uses the current buffer, open dependencies and marked examples.
A missing closing delimiter at the end of a call can be supplied temporarily for the lookup.
Your file stays unchanged.
An unknown label, a duplicate argument or a private member of an imported module yields no hint.

## Insert an argument label

With dialect-X 0.11.0 or later, try the [array example](#check-a-call-as-you-type) with its label removed.
The call should read `(|> items (array/maybe-get 1))`.
The editor shows `:index` before `1` because the pipeline already supplies `items`.
This hint is not part of the file.
Double-click the hint to insert `:index 1` and use **F12** on `:index` to jump to its declaration.

To label a whole call, put the cursor on its function name and choose **Refactor…** then **Add argument labels**.
For example, `(array/maybe-get items 1)` becomes `(array/maybe-get :items items :index 1)`.
Select the outer call when the cursor is inside a nested expression.
The action works with hints hidden and leaves existing labels in place.

Set `dx.inlayHints.parameterNames` to control where names appear.

| Value | Effect |
| --- | --- |
| `literals` (default) | Show names before numbers, text, booleans and null. |
| `all` | Include variables, calls and other positional expressions. |
| `none` | Hide parameter names while keeping signature help and label completion. |

If no hints appear, check **Editor: Inlay Hints** and fix any errors in the call or its imports.
Only direct calls to dX functions accept labels.
The editor skips discarded and destructured parameters, omitted values and arguments that already have labels.
When names change the order, the next positional value goes to the parameter after the most recent label.

## Explore a service

Use [dX v0.43.0 or later](https://github.com/dialect-x/dx/blob/main/docs/guide/installation.md) to create a project with `dx example catalog demo`.
Open the `demo` folder in a trusted workspace.
Open `greet.dx` and press **F12** on `catalog/create` to see how the bundled service library checks the method list.
Run **dX: Select Affected Tests...** from the declaration to find the greeting test through the dependency.
In a terminal in `demo`, run `dx cli greet.dx greet --name Ada` to call the method.

Version 0.3.1 includes the [service commands](https://github.com/dialect-x/dx/blob/main/docs/guide/service.md) in the Copilot skill.
Its bundled standard library also resolves `tcp/send-interim` in listeners that reply before the next client message arrives.

## Rename an exported function

Use [extension 0.2.0 or later](#install) for project renames.
Earlier versions support local bindings only.

In the [navigation example](#navigate-code), press **F2** on `p/cost` in `order.dx`, type `charge` and review the edits.
The declaration in `price.dx` changes to `charge` and both calls become `p/charge`.
The preview flags the automatic Wasm export name change that would occur when building `price.dx` as a module.
To preserve a host name, use `(module/exports explicit)` and `(export "cost" cost)` before renaming.
The result is `(export "cost" charge)`.
List any other exports the host needs when switching to explicit exports.

The server checks one trusted workspace folder, including unsaved buffers and unopened files.
Starting in 0.5.0, you can start F2 on a call inside a [marked example](#run-tests) or on the declaration.
Both previews include calls from unopened examples, even when the import appears only in the example.
Go to Definition, hover, completion, Find All References and Call Hierarchy also work inside these examples.
If an example cannot be checked on its own, fix it before renaming.
For a large project, follow the file count in the editor's progress indicator.
Cancelling the check discards the whole preview.
The server refuses a partial rename when a caller cannot be checked, the folder changes during analysis or an edit would redirect a reference.
Other language clients need support for versioned document edits.
Check callers outside the folder separately.

## Rename a named parameter

With dialect-X 0.11.0 or later, [create a library](#start-a-project) called `labels` and open its folder.
In `greeting.test.dx`, replace `(greeting/message "Ada")` with `(let name "Ada" (greeting/message :name name))`.
Leave the change unsaved.

Press **F12** on `:name` to see the parameter in `greeting.dx`.
Press **F12** on the following `name` to see the local variable in the test.
Hover over the label to see the type expected at the call and any matching `@param` description.
**Find All References** on the label shows the parameter, its body reads and calls that name it.

Press **F2** on the label or the parameter and enter `person`.
The declaration and the greeting change together.
The call becomes `(greeting/message :person name)` and the test still greets Ada.
The preview includes attached parameter tags and calls in [test examples](#run-tests).
Positional calls and Wasm export names stay the same.
You can also [review these edits in a terminal](https://github.com/dialect-x/dx/blob/main/docs/guide/inspection.md#rename-a-named-parameter).

## Check a project before saving

**dX: Check Workspace** is available starting with extension 0.2.0.
If you have an older version, [update the extension](#install) first.

1. Keep `order.dx` from the [navigation example](#navigate-code) closed.
   In `price.dx`, replace the declaration with `(export/fn cost [] bool/T true)` and leave it unsaved.
2. Run **dX: Check Workspace** from the Command Palette in a trusted folder.
   In **Problems**, open the error in `order.dx` to see the first `(p/cost)` that now returns a Boolean where `+` expects an integer.
3. Undo the edit in `price.dx` and check again.
   The error disappears without saving either file.

To check the same edit in a terminal, run this in the example directory.
The compiler reads the proposed import from standard input and reports the error at line 4, column 6 of `order.dx`.

```sh
printf '%s\n' '(export/fn cost [] bool/T true)' | dx check --stdin-import price.dx order.dx
```

The command checks open and unopened `.dx` files, including test suites, without running the code.
It validates library manifests, reads `dx.lock` as a project input and follows the [workspace search limits](#navigate-code).
An ordinary module named `lib.dx` counts as a source.
To [check the whole folder from a terminal](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md#check-all-callers-before-saving), use `dx check --all` with dX v0.40.0 or later.
Callers in the same folder can share checks of unchanged helper functions.
Each caller still resolves its own imports, including unsaved changes.

Starting in 0.7.0, a nested module without a manifest can use the folder of a file that imports it.
For example, open the dX checkout and press **F12** on `input/describe` in `examples/shared/csv-input.dx`.
If two caller folders both supply valid import roots, the editor reports the ambiguity and withholds fixes.
Open the whole checkout to check all the examples because Dusk also imports `support/vendor/frame`.

The first error per entry appears at its source, so callers that share a broken import produce one report for that error.
The summary counts unreadable or oversized entries as skipped and includes an error for each in **Problems**.
It treats a file with a colon, backslash or control character in its name the same way because dX cannot import it.
Workspace searches skip the file even when it is open.
The standalone server also skips a directory that it has no permission to read and reports it once.
A project rename stops and names such a file or directory because it could contain a caller.
Cancel a long check from the notification.
An edit during the scan also stops it before it can publish partial results.

### Find unread names before saving

In 0.7.0 or later, turn on `dx.lint.unusedLocals` in Settings to see warnings as you type.
This check is disabled by default.
Try `(fn double [(x i32/T)] i32/T (+ 1 1))` in a new dX file.
The editor marks `x` with an `unused-local` warning.
Replace the body with `(+ x x)` and the warning disappears without saving.

Try `(fn answer [] i32/T (let spare 1 42))` and open **Quick Fix** on `spare`.
Choose **Replace unread 'spare' with '_'** to keep the initializer and discard its result.
The editor checks the proposed change against the current imports before offering it.
Parameters and names bound by patterns get warnings only.

To fix the whole file, run **Source Action** and choose **Replace all unread local bindings with '_'**.
The editor checks all replacements together and applies them as one undoable edit.
The action also responds to **Fix All** requests, including those from a configured save action.

With dX v0.47.0 or later, use `dx lint --preview-fix FILE.dx` to print a checked copy with all eligible names replaced.
Use `dx lint --preview-fix --stdin-file FILE.dx` to try the same edit on an unsaved buffer.

**dX: Check Workspace** also checks closed files and counts warnings separately from errors.
Use `dx lint FILE.dx` for the same check on disk.
For [unsaved input](https://github.com/dialect-x/dx/blob/v0.47.0/.claude/skills/dx/references/commands/analysis.md#binding-snapshots), pipe the text to `dx lint --stdin-file FILE.dx`.

The warning means that nothing reads this particular binding.
An initializer can still have effects and callers can use a parameter name as an argument label.

### Trace units and repeated encoding

In dialect-X 0.8.0 or later, enable `dx.lint.flow` in Settings to check annotated calls.
This option starts off and works independently of `dx.lint.unusedLocals`.
Try this in `timeout.dx`.

```dx
(import std/json)

; @returns-unit ms
(fn elapsed [] i32/T 1500)

; @param-unit seconds s
(fn expired [(seconds i32/T)] bool/T (>= seconds 2))

; @encode label json
(fn quote [(label text/T)] text/T (json/quote label))

(fn status [] text/T
  (let duration (elapsed)
    (if (expired duration)
      (quote (quote "late"))
      (quote "ready"))))
```

Open **Problems** and expand the `unit-mismatch` warning at `(elapsed)`.
The related locations start at `@returns-unit ms` and follow the read of `duration` through `(expired duration)` to `@param-unit seconds s`.
Select a location to open the declaration even when it lives in another file.
The result is in milliseconds but the function expects seconds.

To trace a parameter instead, add the following function to the same file.

```dx
; @param-unit elapsed-ms ms
(fn overdue [(elapsed-ms i32/T)] bool/T
  (let delay elapsed-ms (expired delay)))
```

Expand the warning at `(elapsed-ms i32/T)` to follow the alias to `expired`.
The warning appears even before you add a caller.
Edit the unit or its conversion in the open buffer to recheck the path.

To compare milliseconds throughout, use `; @param-unit duration ms` and `(fn expired [(duration i32/T)] bool/T (>= duration 2000))`.

The inner `(quote "late")` already returns JSON.
The outer call would quote the result a second time.
Both calls refer to the same `@encode` tag, so the editor lists that location once.
Remove one call to clear `double-encoding`.

Run **dX: Check Workspace** to include closed files.
On the command line, run `dx lint --rule flow --explain timeout.dx` for the warnings and any inputs the rules could not trace.
For example, dX v0.48.0 shows the same path as **Problems**.

```text
timeout.dx:13:17 warning [unit-mismatch] Result in ms reaches parameter 1 expecting s.
  timeout.dx:3:3 Result unit declared here. @returns-unit ms
  timeout.dx:14:18 Read here.
  timeout.dx:14:9 Received as parameter 1.
  timeout.dx:6:3 Parameter unit declared here. @param-unit seconds s
```

The CLI counts lines, Unicode scalar columns and parameters from one.
The checker cannot infer an encoding from a string literal.
An incomplete trace alone produces no warning.
Use `--rule all` to include unread names.

For a runnable example with no custom annotations, open the [JSON timestamp command](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md#check-a-json-timestamp).
Follow the warning from `duration/milliseconds` to the seconds parameter in `std/timestamp`.
The second warning points into `std/json`, where `json/quote` marks its input and result.
The guide includes a checked edit for both problems.

In [the URL example](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md#encode-a-url-component-once), follow the first call through `escaped` and `try/result` to the second encoder.
The `@encode-ok` link in `std/url` describes the encoded payload on success.
If you unpack the result with `match` or `if/let`, the related locations include both the `Ok` pattern and the read that sends its value to the encoder.
Returning the first result preserves any error and clears the warning.

## Run tests

In a trusted folder, open `order.dx` from the navigation example and add a test.

```lisp
(test "two orders" (= (total) 24))
```

Open Test Explorer to run a single test or a group.
You can also run **dX: Run Tests in Active File** from the Command Palette.
By default, Test Explorer lists named tests in open dX files and removes a file when you close it.
Discovery reads the declarations without executing them.
Starting in 0.3.0, Test Explorer also includes tests in [marked examples](https://github.com/dialect-x/dx/blob/main/docs/spec/tests.md#unsaved-native-tests).
The test range points to the expression in the original comment.
An import inside an example counts when finding affected tests and stays local to the test run.

Change `24` to `25` and run the test to see the failure at the expression.
Correct the number and rerun without saving.
The compiler uses unsaved dX buffers, including imported modules.
Cancel a run in Test Explorer or edit the source to stop it.

The extension runs tests only on request in a separate WebAssembly worker.
A test with a seed runs up to 100 trials starting at zero and reports the first failing seed.
Each test has a ten-second limit including all its trials.
If the suite needs host imports, run `dx test order.dx` in a terminal.

### Rerun after a save

Starting in 0.4.0, use **Continuous Run** in Test Explorer with the **Run dX Tests** profile.
Keep the suite open and turn the option on for a single test, a file or all open dX tests.
With `order.dx` open, change the price in `price.dx` to `13` and save.
Check the failure in **Test Results**, then restore `12` and save again.

The first pass starts immediately.
Saving a dX document or changing a watched input on disk starts another pass in the selected workspace folder.
This includes JSON and CSV files read by a dependency, even when those files are closed.
For a closed input, the editor cancels stale work immediately and sends the file change to the language server before starting the next pass.
Several saves during a run schedule one more pass with the latest buffers.
The selection remembers the file and test name even if you have to repair a syntax error.
Turn off **Continuous Run** to stop.
For tests in closed files, use the [affected test commands](#run-affected-tests) or [`dx test --watch`](https://github.com/dialect-x/dx/blob/main/docs/spec/tests.md#watching-a-project).

### Run affected tests

With [dialect-X 0.3.0 or later](#install), save this example as `order.test.dx` next to `price.dx` and `order.dx`.
Close the test file.

```lisp
(import order)

(test "price of two" (= (order/total) 24))
```

1. In `price.dx`, change `12` to `13` without saving.
2. Run **dX: Select Affected Tests...** from the Command Palette.
   The picker includes `price of two` because `order.test.dx` imports `order.dx`, which imports `price.dx`.
   Search by name or path and tick the cases you want.
   Press Escape to close the preview without installing the compiler or running tests.
3. Run **dX: Run Affected Tests** to run the whole selection.
   Test Explorer shows the failure in the closed file.
4. Restore `12` in `price.dx` and run the command again to see the test pass.

By default the commands find `*.test.dx` files under the active editor’s workspace folder, including unsaved tests.
They follow dX imports and library metadata and skip hidden files and [generated directories](#navigate-code).
Use **dX: Run Tests in Active File** for tests in the current module.
To compare [saved edits in a terminal](https://github.com/dialect-x/dx/blob/main/docs/guide/cli.md#test-a-change), run `dx test --list --affected price.dx` from the project folder.

Starting in 0.4.0, enable **dX › Tests › Include Inline** in Settings to include tests in ordinary modules.
You can set `"dx.tests.includeInline": true` for one workspace folder.
Close `order.dx` from the [test example](#run-tests) and repeat the selection in `price.dx`.
The picker now includes `two orders` from `order.dx` alongside `price of two` from `order.test.dx`.
Discovery also reads marked examples in these modules.
Compare with `dx test --inline --list --affected price.dx` when your CLI supports `--inline`.

Cancel discovery from the notification or stop execution in Test Explorer.
A source edit or another selection invalidates the preview and removes the temporary entries for closed suites.
An unresolved import stops discovery because it can hide a caller.
If the folder exceeds the scan limit, open a smaller folder containing the suites and their dependencies.

## Build WebAssembly

Run **dX: Build Active File as a WebAssembly Module** on `order.dx`.
For a command with `(fn main [] unit/T ...)`, use **dX: Build Active File to WebAssembly**.
Choose a `.wasm` destination after the build succeeds.

Without a [workspace selection](#select-a-workspace-compiler) or installed default, the first build, command or test run asks to download the latest stable dX release from GitHub.
You can decline and continue editing.
If a browser blocks the download, save `dx-tools.tar.gz` from the [latest release](https://github.com/dialect-x/dx/releases/latest) and use **Choose Archive**.
Both options read GitHub release metadata, verify the size and SHA-256 digest and run a trial build before switching versions.
Builds run the release compiler in memory against the supplied sources and its matching standard library.
A build never starts the resulting program.

Use **dX: Install or Update Compiler** to update the default compiler.
The editor compiler updates with the extension and can differ from the selected release.
The [terminal installer](https://github.com/dialect-x/dx/blob/main/docs/guide/installation.md) and `dx upgrade` manage the CLI separately.
The Copilot skill explains how to use that CLI.

## Select a workspace compiler

For a project that needs a particular dX release, open its folder or workspace and run **dX: Select Workspace Compiler...**.
Enter a stable tag such as `v0.54.0` or [use a saved archive offline](#install-a-compiler-offline).
To match a project installation, copy the tag from `.local/bin/dx --version`.
The selection applies to all folders in this workspace on this machine.

- Accept the installed version to pin a private copy without network access.
- For another version by tag, choose **Download** or **Choose Archive**.
  Both check the exact stable release and its published digest on GitHub.
  The extension verifies the bytes and tries the compiler before changing the selection.
- Clear the field and press Enter to follow the default compiler again.
  Escape keeps your current selection.

Builds, [command runs](#run-a-command) and [tests](#run-tests) use the pinned compiler and standard library offline.
**dX: Install or Update Compiler** updates the default independently.
Language features such as navigation, completion and diagnostics still use the compiler bundled with the extension.

If the pinned copy is missing or damaged, the extension stops the build.
Select its version again and use **Choose Archive** to restore `dx-tools.tar.gz` against the saved digest offline.
A different release needs its own selection.
The extension keeps the pin in private workspace storage and leaves the project's files and terminal installation untouched.

## Install a compiler offline

To start on a machine without GitHub access, [save an offline installation](https://github.com/dialect-x/dx/blob/main/docs/guide/installation.md#save-dx-for-an-offline-machine) with dX v0.54.0 or later.
Keep the line beginning with `--release` separately from the tar file.
It contains the version and SHA-256 of the inner `dx-tools.tar.gz` archive.
The outer tar file and the compiler Wasm each have a different digest.

1. Check the tar file's digest on the destination and extract it.
2. In a trusted workspace, run **dX: Select Workspace Compiler...** and paste the whole `--release vX.Y.Z --sha256 HEX` line.
3. Compare the displayed digest with the saved value and choose **Choose Archive**.
   Open `dx-offline/dx-tools.tar.gz`.

The extension checks the digest, the version inside the archive and a trial build without contacting GitHub.
It stores a copy for this workspace and leaves the default compiler alone.
You can also get the version and archive digest from the first and third columns of the [release records](https://github.com/dialect-x/dx/blob/main/releases/downloads.txt).

## Use another LSP client

Download the [released language server](https://github.com/dialect-x/dx/releases/latest/download/dx-lsp.tar.gz) and its [checksum](https://github.com/dialect-x/dx/releases/latest/download/dx-lsp.tar.gz.sha256).
Verify the download with `shasum -a 256 -c dx-lsp.tar.gz.sha256`.
For preview features, use `dx-lsp.tar.gz` from the corresponding [VS Code build](https://github.com/dialect-x/dx/actions/workflows/vscode.yml).
Extract it into a fresh directory and configure your client's language ID as `dx` and file pattern as `*.dx`.
Use Node.js 26 to start the server and substitute the absolute path in your client settings.

```sh
tar -xzf dx-lsp.tar.gz
node /path/to/dx-lsp/dist/server.js --stdio
```

The server in v0.52.0 supports [missing imports](#add-a-missing-import) through `textDocument/completion` and `textDocument/codeAction`.
Enable `workspace.workspaceEdit.documentChanges` for versioned Quick Fixes.
The server supports [signature help](#check-a-call-as-you-type) through `textDocument/signatureHelp`.
It accepts clients with either text labels or UTF-16 label offsets.
The server returns [argument labels](#insert-an-argument-label) through `textDocument/inlayHint`.
Use `initializationOptions.inlayHints.parameterNames` at startup or `settings.dx.inlayHints.parameterNames` in `workspace/didChangeConfiguration`.
Clients with versioned document edits can request `refactor.rewrite.dx.argumentLabels` through `textDocument/codeAction` even with hints disabled.
Clients can apply the hint's `textEdits` while the source and its imports are current.

Keep the extracted `dist/` and `std/` directories together.
Definitions in the bundled standard library point to ordinary files under `dx-lsp/std/`.
Keep those files in the same language-server session as the project to find their callers.
Supply a workspace folder or root URI for project navigation.
Folder names can contain characters such as `@` and parentheses.
Replies for open files keep the URI spelling from `textDocument/didOpen` even if a file watcher escapes those characters differently.
The server uses UTF-16 positions and supports full and incremental document changes.
A [character past its line](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#position) refers to the line end.
A line past the document refers to its end.
The server rejects reversed ranges before adjusting either endpoint.
An edit can leave an unpaired surrogate in an open document while you type.
The server retains the original code units and checks each subsequent range against the preceding edit, including earlier edits in the same notification.
Compiler queries use a replacement character at the same offset until the pair is complete.
Formatting and delimiter repair wait for complete characters before replacing the document.
Send `workspace/didChangeWatchedFiles` when a dependency changes outside the editor.

If the server advertises `dx.listPackages`, send `workspace/executeCommand` with `{"command":"dx.listPackages"}` to [discover libraries](#find-a-workspace-package).
The result is an array of packages in directory order within each workspace folder.
Each includes its manifest `uri`, `name`, `directory`, `source`, `expose`, `targets` and any explicit `subjects`.
Use the URI to distinguish packages with the same name.

If the server advertises `dx.checkWorkspace`, send `workspace/executeCommand` with `{"command":"dx.checkWorkspace"}` and an optional `workDoneToken`.
The server checks saved inputs again even if a file notification was missed.
It sends `textDocument/publishDiagnostics` for affected files and returns a summary such as `{"checked":2,"errors":1,"skipped":0}`.

With server 0.7.0 or later, set `initializationOptions` to `{"lint":{"unusedLocals":true}}` for [unread name warnings](#find-unread-names-before-saving).
To change it later, send `workspace/didChangeConfiguration` with `{"settings":{"dx":{"lint":{"unusedLocals":false}}}}` or the corresponding `true` value.
With this option enabled the summary also includes a `warnings` count.
For fixes, advertise `workspace.workspaceEdit.documentChanges` and request `textDocument/codeAction`.
For a single name, include the published diagnostic and its range.
For the whole buffer, use `"context":{"only":["source.fixAll.dx"],"diagnostics":[]}`.
Apply the returned document change only if the open buffer still has the indicated version.

With dialect-X 0.8.0 or later, set `initializationOptions` to `{"lint":{"flow":true}}` for [unit and encoding checks](#trace-units-and-repeated-encoding).
Advertise `textDocument.publishDiagnostics.relatedInformation` for clickable locations from the result annotation through the receiving call to its parameter annotation.
Set both `flow` and `unusedLocals` to `true` to run them together.
Changing one flag through `workspace/didChangeConfiguration` preserves the other.
When a referenced function has an invalid annotation, `flow-annotation` selects the invalid tag during a workspace check.
For duplicate tags, it selects the later one.

To [try an expression](#try-an-expression) with server 0.9.0 or later, send `dx/prepareExpression` for an open source in a workspace folder.
For example, send `{"uri":"file:///project/order.dx","version":1,"expression":":type (order/total)"}` to receive `{"type":"i32/T"}`.
Help and search return a `help` string.
A value request returns a [compiled preview](https://github.com/dialect-x/dx/blob/main/docs/spec/evaluator.md#expressions-in-the-editor) for the client to run.
The server never executes the expression.

For test discovery, send `dx/testList` with the open document's `{"uri":"file:///project/order.dx","version":1}`.
Each result has a `name` such as `dx.test:two orders` and UTF-16 offsets `start` and `end` for its expression, excluding the end.
The server returns an empty list for malformed test declarations and rejects requests for stale versions.
With server 0.3.0 or later, send `dx/affectedTests` with the same parameters for an open input such as `price.dx`.
With server 0.4.0 or later, include `"inline":true` in the request to search ordinary modules alongside `*.test.dx` files.
The response contains a numeric `selection` and an ordered `suites` array.
Each suite has a `uri` and a `tests` array of the same test records with an additional LSP `range` in UTF-16.
A new request replaces the selection.
The standalone server provides discovery only and leaves execution to the client.

### Connect Neovim

In [Neovim](https://neovim.io/doc/user/lsp/) 0.11 or later, add this to `init.lua` and replace the path.
Start Neovim in your project directory so it uses one workspace for the project and imported definitions.

```lua
vim.filetype.add({ extension = { dx = "dx" } })
vim.lsp.config("dx", {
  cmd = { "node", "/path/to/dx-lsp/dist/server.js", "--stdio" },
  capabilities = { workspace = { workspaceEdit = { documentChanges = true } } },
  filetypes = { "dx" },
  root_dir = vim.fn.getcwd(),
})
vim.lsp.enable("dx")
```

Open `order.dx` from the example and move the cursor to `p/cost`.
Use `:lua vim.lsp.buf.definition()` to jump to the declaration.
Use `:lua vim.lsp.buf.references()` to find both calls and the declaration.
Use `:lua vim.lsp.buf.incoming_calls()` to see the two call sites in `total`.
To see [positional argument names](#insert-an-argument-label) in this buffer, use `:lua vim.lsp.inlay_hint.enable(true, { bufnr = 0 })`.
The `documentChanges` setting tells the server that Neovim can apply versioned edits.
With a [project rename preview](#rename-an-exported-function), try `:lua vim.lsp.buf.rename("charge")` on `p/cost`.
Review both changed buffers before saving.
With a server that supports [workspace checks](#check-a-project-before-saving), run the following from a dX buffer.
Use `:lua vim.diagnostic.setqflist()` to list errors across files.

```vim
:lua vim.lsp.get_clients({ name = "dx", bufnr = 0 })[1]:exec_cmd({ title = "Check workspace", command = "dx.checkWorkspace" })
```

## Build from source

Use Bash, tar, Node.js 26 and [the dX checkout prerequisites](https://github.com/dialect-x/dx/blob/main/docs/guide/compiler.md#bootstrap-the-standalone-compiler).
Run `tools/seed.sh` from the repository root if `lib/dx.wasm` is absent.
Then run the following commands.

```sh
cd plugins/vscode
npm ci --ignore-scripts
npm run package
```

The package script builds the Wasm modules and both extension hosts.
It checks the grammar and compiler, runs the LSP tests against a freshly extracted `dx-lsp.tar.gz` and creates `dx.vsix`.
The dX archive writer fixes file order, permissions and timestamps for the server and bundled standard library.
The VSIX packager normalizes a temporary copy of its inputs.
Use the same Node.js version and locked dependencies to compare both outputs from clean checkouts.
For the real editor tests, set `CODE_BIN` to the VS Code executable inside the application, set `DX_VSIX` to the absolute path to the package and run `bash tests/editor.sh` and `bash tests/editor.sh web` with a display.
Each test uses a temporary profile.
For project creation, command execution and Test Explorer also run `bash tests/editor.sh desktop --testing` and `bash tests/editor.sh web --testing`.
These runs preload a compiler in a disposable copy using the checkout seed or the release archive named by `DX_VSCODE_ARCHIVE`.
