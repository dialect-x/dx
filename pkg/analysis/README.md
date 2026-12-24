# Checked local names and calls

The analysis library reads [binding snapshots](../../.claude/skills/dx/references/commands/analysis.md#binding-snapshots) and [call snapshots](../../.claude/skills/dx/references/commands/analysis.md#call-snapshots) from the self-hosted dX compiler.
It has no compiler imports or host dependencies.

## Finding unread names

Run `./dx lint FILE` to check one source file and report unread parameters and local names.
The command uses the binding snapshot and source digest described below.
It ignores `_` and distinguishes declarations that share a name.
Use `./dx lint --sexp FILE` for a single versioned report.
For the source below, running the command in the source directory produces this line.

```text
(lint 1 (file "example.dx" "sha256:73cbb93412e96e87d60b2202c2e7831f92d902c875d9eb18b5d3bbafd2acbdf3") (warning unused-local (at 22 23) "No read of 'y' in this snapshot."))
```

The file row preserves the supplied path and identifies the exact UTF-8 source including its final newline.
Each warning names its rule and gives a half-open UTF-16 range and a message.
A clean report contains only the file row.
Use `./dx lint --deny-warnings FILE` for automation.
The command prints the same report and exits with status 3 if there are warnings.
Clean files return zero, and a failed source check reports an error on standard error.
Combine the flag with `--sexp` in either order.

The [command](check.dx) reads a snapshot from standard input and reads the source from a directory you grant.

From the repository root, try a file with an unused name.

```sh
dir=$(mktemp -d)
printf '%s\n' '(fn first [(x i32/T) (y i32/T)] i32/T x)' > "$dir/example.dx"
./dx bindings "$dir/example.dx" | ./dx run --read-dir "$dir" pkg/analysis/check.dx example.dx
rm "$dir/example.dx"
rmdir "$dir"
```

The warning points to the second parameter.
The program being checked never runs.

```text
example.dx:22..23 warning [unused-local] No read of 'y' in this snapshot.
```

## Checking several files

Run `./dx lint --sexp app/hello.dx app/time.dx` to check two entries in order.
Run `./dx lint --sexp pkg/analysis` to check a [directory tree](../../docs/spec/bindings.md).
The same batch format applies even when a directory contains only one source file.
Each successful check writes a single line of the form `(source "PATH" REPORT)`, including clean checks.
The outer path keeps the exact spelling from the command line.
The inner report uses the same format as a single-file check.
Repeated paths produce repeated reports.
Failed checks write diagnostics to standard error and processing continues.
Any failed check makes the command exit with status 1, including when other files have warnings and `--deny-warnings` is set.

Pass each line to [`batch/try-parse`](batch.dx) to get its display path and nested report text.
The batch reader validates only the outer form and report kind.
Validate each nested report against sources you selected independently of the reported path.

If you expect a complete batch, pass the original array of paths and all output text to `batch/try-reports`.
It checks record count and order and returns the nested reports in the same order.
The [unread name script](../unread.dx) takes its file list from its arguments and checks every revision before writing any output.
Pass the same paths to both commands, relative to the granted directory.

```sh
./dx lint --sexp app/hello.dx app/time.dx |
  ./dx run --read-dir . pkg/unread.dx app/hello.dx app/time.dx
```

The script prints `PATH: NAME` for each unread binding.
An empty result indicates success only when the script exits with status zero.

## Reading lint reports

Use [`lint/try-parse`](lint.dx) with source text and the output of `dx lint --sexp FILE`.
The [unread name example](../unread.dx) prints `y` for the example above.

```sh
dir=$(mktemp -d)
printf '%s\n' '(fn first [(x i32/T) (y i32/T)] i32/T x)' > "$dir/example.dx"
./dx lint --sexp "$dir/example.dx" | ./dx run --read-dir "$dir" pkg/unread.dx example.dx
rm "$dir/example.dx"
rmdir "$dir"
```

The reader checks the source revision, the version and shape of the report and the ordered ranges of complete name tokens.
The reported path is a display label.
Use a trusted producer for binding identity and the warning itself.
The reader does not repeat type checking or infer whether a name is used.
For `--rule flow`, use the separate [flow reader](#reading-flow-diagnostics).

## Checking a repository file

For a repository file, use a directory relative to the checkout.

```sh
./dx bindings tools/find-files.dx | ./dx run --read-dir tools pkg/analysis/check.dx find-files.dx
```

Warnings go to standard output and leave the exit status at zero by default.
Invalid input produces a diagnostic on standard error and a nonzero exit status.
An empty report of warnings means the rule found no unread names in the supplied facts.

## Reusing a snapshot

Import `binding` and `lint` through a [local library](../../.claude/skills/dx/references/language/namespaces.md#local-libraries).
Pass the source text and compiler output to `binding/try-parse`.
It verifies the entry digest, exact identifier ranges, unique declarations and read targets.
Rows may arrive in any order.
IDs are meaningful only within a snapshot.

Pass the resulting value to `lint/unused` to get findings sorted by source offset.
Each finding carries a rule ID, severity, message and half-open UTF-16 span.
The rule includes function and lambda parameters, pattern variables and local names.
Captures count as reads and explicit discards named `_` are ignored.
An unread binding can still perform I/O or trap while evaluating its initializer.
The rule offers no deletion fix.

Use snapshots from a trusted compiler and regenerate them when dependencies change.
The digest covers the entry text only.
The reader cannot establish completeness or independently prove which of two shadowed names a use refers to.
The command opens only the caller-supplied file, never the path embedded in a report.

## Linking nested results to parameters

Import `call` through the same library and pass a map of source paths to text plus the output of `dx calls FILE` to `call/try-parse`.
Alternatively, pass the report and a source loader to `call/try-load`.
The loader receives a snapshot-local file ID and a compiler path and returns source text or an error.
Validate paths against the intended source roots before reading and treat snapshot paths as untrusted input.
Use the compiler paths from the report as keys, including the entry file and any referenced standard library files.
Only populate this map from sources you intended to analyze.
Every reported digest must match before the reader inspects documentation.
Duplicate identities, ambiguous result spans, invalid slots and partial argument forms are errors.

Each site carries a checked target, its own result form and the arguments in written order followed by omissions.
A direct target includes the defining file, declaration, name token and any attached leading top-level comment.
Nested declarations without a top-level comment record have no documentation in this view.
An indirect target keeps the callee expression so clients can explain gaps in coverage.

In `(|> (clock) same wait)`, the result of `clock` spans `(clock)` and the intermediate result spans `(clock) same`.
The final result spans the whole pipeline.
Use both endpoints to distinguish sites, including when consuming diagnostic paths or grouping coverage gaps.
Ordinary stages receive the preceding result in slot zero before their written arguments.
An `apply` stage uses that result as its callee and assigns slots only to the written arguments.
In `(|> 1 make (apply 2))` the indirect target spans `1 make` and slot zero spans `2`.
A bare `apply` invokes the preceding result without arguments.
The compiler reports the inner value of an `as` annotation on a callee or supplied argument.
The reader follows those annotations while still rejecting partial argument spans.
For an inline lambda the whole lambda form is the indirect target and the preceding result is its only argument.
Its body has a separate scope and can forward an unchanged parameter through a checked summary.
A stage that performs arithmetic stops the trace as an unknown expression.

Build `(call/index facts)` once and reuse the resulting index for all rules on that snapshot.
Use `(call/origins index (call/default-budget))` to obtain one result per supplied input.
Each result contains the consumer, zero-based parameter slot, possible flows, an optional `unknown` path and an independent `exhausted` flag.
A `Some` path identifies the first gap reached in breadth-first order.
Its `span` locates the stopping point and its `steps` lead from there to the argument.
For example, tracing `(save (if fast (now) (+ 1 (now))))` finds the first call to `now` and an `Expression` gap at the addition with an `Else` step.
When a helper forwards a defaulted argument that the caller left out, `(Omitted slot)` points to the helper invocation.
An exhausted search can still have a gap and known producers.
A zero budget reports exhaustion alone because the search has visited no expression.
The optional `:include` argument accepts `Some` of a predicate on the consumer and slot so rules can skip unrelated arguments.
In `(wait :delay (now) :id 0)`, the `now` invocation supplies the slot named `delay`, even if `id` is the first parameter.
Two uses of `now` share a declaration but have separate call IDs.
In `(wait :delay (+ 1 (now)) :id 0)`, the addition supplies the value and there is no direct edge from `now` to `wait`.
To follow immutable aliases, pass `dx calls --bindings FILE` output to the same reader.
It checks the nested binding report against the entry path and digest and reuses the entry’s parsed forms.
Each simple `let` or `let/*` local exposes its initializer through `initial`, including a name with an explicit type.
In a `match` arm or an `if/let`, each `:as` wrapper around the whole pattern exposes the subject through the same field.
Only a checked read of that binding can lead to its initializer or subject.
The `steps` list records intermediate reads, conditional arms, sequence tails and binding bodies in producer-to-consumer order.
For a direct nested call the list is empty.
A captured alias keeps the original binding ID even if a later declaration shadows its name.
Projections, mutable field reads and arithmetic stop the trace.

The search follows both branches of `if`, `if/likely`, `if/unlikely` and `if/let`, every `match` arm body, the final expression of `do` and the result body of `let` or `let/*`.
For `try`, the search visits the protected expression first and then each `catch`, `catch/ref` or `catch/all` handler in source order.
A `Body` step spans the enclosing `try` when a result comes from the protected expression.
An `Arm` step spans the entire written match arm or exception handler.
Only the body forwards a result.
A direct `throw`, `rethrow` or `trap` produces no value on that path.
Direction and frequency annotations never exclude a possible result or influence the order of the search.
In `(match (load) ((:as (Some item) box) box) (_ (other)))`, the read of `box` leads to `(load)` while `item` is a projection.
The path from `(load)` contains a `Read` step followed by the enclosing `Arm` step.
An alias around `:or` names the whole subject across alternatives.
Bindings inside `:or` stay unknown because the checked token comes from the first alternative and another alternative can bind a field instead.
In `(if/let (:as 1 x) (load) :when (positive x) x fallback)`, both reads of `x` lead to `(load)`.
The returned value uses the read in the successful branch.
Other pattern variables stay unknown even when they shadow a local with a known initializer.
Breadth-first traversal visits each distinct form once per argument and retains one shortest path per producer.
On equal-length paths the first arm wins.
Flow paths share immutable list tails.
A known origin in one arm can coexist with an unsupported expression in the other.
An indirect call remains an explicit producer unless a summary proves that its lambda returns an argument unchanged.
An edge describes a checked expression and makes no claim about runtime reachability.

To follow results through direct helpers, inline lambdas and local callbacks, pass `:returns (variant _ Some summaries)` to `call/origins`.
Each value identifies the zero-based parameter slot returned unchanged.
Named helpers use their nonnegative declaration ID as the key.
Lambdas use `-1 - lambda.start` so calls to one definition share a summary without colliding with declaration IDs.
The start is the UTF-16 offset of the opening parenthesis in the entry file.
Build it from the same checked snapshot as the calls.
Build the map with `(call/returned-slots index)` for helpers returning a parameter unchanged, including helpers with a written host effect bound.
Pass `:include` with a predicate on declarations to stop inference at results labeled by your rule.
The predicate applies at every depth.
A caller can follow a direct helper through a nested call or pipeline only when that helper has a proven slot and the invocation supplies it.
An unresolved call, an omitted selected argument or a cycle in the return dependencies leaves the caller without a summary.
An explicit stack lets each helper suspend while its callee is checked, independent of source order.
In a named helper a bare parameter needs no binding rows.
In a lambda even a bare parameter requires a checked read of its exact binding.
A callback read can follow immutable local bindings and aliases for an entire `match` subject back to a lambda.
Ordinary calls, `apply` and pipeline stages share that lookup.
A function parameter with no initializer stays unresolved even if a local lambda has the same name.
For example, `(apply (lambda [a b] b) 2 (clock))` forwards slot 1 and `(|> (clock) (lambda [x] x) wait)` forwards slot 0.
A lambda may inspect a capture to choose a branch, but returning the capture cannot prove an argument unchanged.
More complex bodies require entry-file bindings and follow each read back to the exact parameter token.
The summary follows immutable aliases, local binding bodies and the final expression of `do`.
Every completing arm of `match`, `if`, `if/likely`, `if/unlikely` or `if/let` must reach the same parameter.
The same rule covers a protected expression and its exception handlers.
For example, `(try (throw stop) (catch stop [] x))` forwards `x`.
If every alternative exits without a result, there is no summary.
Hints and guards never eliminate an arm.
In `(match x ((:as _ x) x))` the inner `x` has a distinct binding that leads back to the parameter.
In `(match 0 ((:as _ x) x))` the same spelling leads to the constant and proves no slot.
In `(if/let (:as 0 x) x x x)` both branches forward the parameter, even though only the successful branch sees the new `x`.
The summary visits a shared initializer once even when several branches read it.
Every explicit `return` in the helper must also lead to the same parameter.
For example, `(if flag (return x) x)` forwards `x`.
In `(let a (if flag (return y) 0) x)` the early result can be `y` even though the body never reads `a`.
The checker keeps both paths and leaves the summary unknown.

A missing link, a transformation or an implicit result from `raise`, `try/option` or `try/result` also prevents a summary.
The checker looks for these exits even in a discarded initializer or pipeline stage.
For example, `(do (try/option guard) x)` can return `None` without reaching `x`.
A return inside a nested lambda stops that lambda and does not prevent the surrounding function from forwarding a parameter.
Each flow rule computes its slots once per declaration after validating all annotations.
Each `Returned` step records the invocation span and slot.
An `Applied` step also retains the written lambda span for explanations.
For local callbacks the definition precedes the invocation and `--explain` prints both locations.
The diagnostic reader checks span shapes and ordering.
Only the checked binding report establishes which local definition a name denotes.
These applications still count as indirect calls.
The search follows only the argument supplied by that invocation, using checked slots even when named arguments appear out of order.
A missing argument leaves the origin unknown.
Without a summary the call remains a producer.

After indexing, the search spends its shared budget in consumer source order and then written input order.
Consumers with the same start offset use the shorter span first.
The default allows 65,536 visits.
Each first visit to a form costs one unit, including a producer or an unknown expression.
A nonpositive budget leaves every selected input exhausted.
An input that finishes on the last available visit is complete.
Unfinished inputs keep all flows found so far.
See the [flow checker](../README.md#running-the-flow-rules) for a complete consumer.

## Checking typed annotations

Import `flow` from this library.
Pass `(flow/try-prepare facts annotations)` the parsed call snapshot and a function from `call/Declaration` to `(result/T (array/T flow/Annotation) text/T)`.
Each referenced declaration is queried once, including when reached through several immutable aliases.
The [tag reader](../flow-tag.dx) is one such provider.
A tool can also supply annotations directly from its own metadata.

| Annotation | Meaning |
| --- | --- |
| `(ResultUnit unit)` | Labels this result for the unit rule. |
| `(ParameterUnit name unit)` | Checks the named parameter against the expected unit. |
| `(Encode name codec)` | Marks the named parameter as input to an encoder and the result as encoded. |
| `(Decode codec)` | Marks this result as decoded for one codec. |

Use `(flow/units state budget)` and `(flow/encoding state budget)` on the prepared state.
The rules share a call index and keep separate summaries of which functions return a parameter unchanged.
Each invocation starts with a fresh budget.
A unit mismatch has different actual and expected labels.
A repeated encoding has the same codec in both fields.
Inspect `Report.details` for a stopped trace, an unlabeled producer, a different codec or budget exhaustion.
Treat a report with unknown or exhausted inputs as incomplete even when it has no warnings.

## Writing a flow rule

Start with a receiving argument and a question about the value it receives.
For example, a duration rule asks whether a function expecting seconds can receive a value labeled in milliseconds.
Use the [unit checker](../README.md#checking-unit-annotations) as a runnable example and [flow.dx](flow.dx) as a reference for the steps below.

1. Parse one `dx calls --bindings` snapshot with `call/try-parse` and reuse `call/index` across rules.
   Rebuild models when a source revision changes, even if only a comment changed.
2. Read tags from `Declaration.leading` and resolve parameter names against the declaration.
   Key the rule by declaration ID and parameter slot within this snapshot so aliases and reordered arguments work.
3. Pass a predicate through `:include` to `call/origins` to spend the visit budget on relevant arguments.
   Supply a `:returns` summary only when following an unchanged argument preserves the property being checked.
   A decoder can preserve a unit while changing the encoding.
4. Inspect each producer in `Origins.flows` and keep its ordered steps for the diagnostic.
   Report unresolved targets, `unknown` and `exhausted` separately from known findings.

For a regression test, bind a millisecond result to `elapsed` and pass `(if fast elapsed (+ elapsed 1))` to a seconds parameter.
Expect a warning through the first branch and an unknown input through the second because the analysis has no rule for arithmetic.
Changing the expected unit to milliseconds should clear only the warning.
Also try two calls to the same forwarding helper with different units to catch paths that cross between invocations.
See the [flow tests](../flow-lint.test.dx) for snapshot fixtures and assertions.

## Reading combined lint reports

Run `./dx lint --rule all --sexp FILE` to receive `(all 1 LINT DIAGNOSTICS)`.
The two nested reports match the separate default and `--rule flow` commands.
In a batch, unwrap each source record with `batch/try-parse` first.
Use `(combined/try-parse sources wire)` to check both reports against the same entry text and verify the imported revisions.
The returned `locals` retains the command-line label and `flow` uses compiler-relative paths.
A warning in any rule triggers status 3 with `--deny-warnings`.

## Reading flow diagnostics

Import `diagnostic` to collect findings with `(diagnostic/collect state budget)` and serialize them with `diagnostic/write`.
Pass `:rule (variant _ Some (variant _ Unit))` or select `Encoding` to run just one rule.
Use `(diagnostic/try-parse sources wire)` to read a report against a map from source paths to current text.
Supply the entry and all referenced files, since a dependency edit can invalidate a finding without moving its spans.

The [unit example](../README.md#checking-unit-annotations) produces this report with `--sexp --rule unit`.

```lisp
(diagnostics 1
  (files (file 0 "units.dx" "sha256:a2b5e988cdfd8aadaf52a867d593d456e073996cde6b0dfd314421cdc0f9fbd4"))
  (unit
    (counts 1 0 0 0)
    (warning unit-mismatch (at 144 149) (input 150 177 1)
      (via (read 163 170 2)) "ms" "s")))
```

The entry is file zero and all spans are half-open UTF-16 offsets in that file.
Each `unit` or `encoding` group counts checked comparisons, unknown inputs, exhausted inputs and indirect calls in that order.
One input can contribute both a warning and a note.

Each finding starts with its severity and ID.
The `at` span locates the producer or the place where tracing stopped.
The `input` span covers the receiving call and the final number identifies its zero-based parameter slot.
The `via` list runs from producer to use.
Each step has a start and end followed by a binding ID for `read` or a forwarded parameter slot for `returned`.
An `applied` step stores the invocation range, written lambda range and forwarded slot in that order.
The other steps are `then`, `else`, `arm`, `last` and `body`.

| Severity | ID | Payload after the path |
| --- | --- | --- |
| warning | `unit-mismatch` | Actual and expected unit strings |
| warning | `double-encoding` | Codec string |
| note | `unit-incomplete` or `encoding-incomplete` | `expression`, `unlabeled`, `omitted SLOT` or `budget` |
| note | `encoding-incomplete` | `other-codec "LABEL"` |

A budget note points at the consumer and has an empty path.
The reader verifies the listed revisions, form boundaries, path ordering and consistency of the reported notes with the counts.
Use a trusted producer for binding identities, parameter slots and rule decisions.
Reading the report does not rerun the compiler or the rules.
