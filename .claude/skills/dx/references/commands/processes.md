# Loopback TCP, child processes and captured output

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

The embedded command host supports [bounded TCP exchanges](../standard-library/tcp.md) through `std/tcp` on Linux amd64, Linux ARM64 and Apple Silicon macOS.
On ARM64 use v0.36.0 or later with the [native build tools](../../../../../docs/guide/scripts.md#native-build-tools).
The [server](../../../../../examples/serve.dx) and [client](../../../../../examples/request.dx) use the [JSON-RPC codec](../standard-library/jsonrpc.md).
Each peer sends one document and closes its write side.
Start the server in one terminal and run the client in another after the readiness message.

```sh
./dx run --allow-listen 127.0.0.1:9000 examples/serve.dx 9000 --timeout 30000
./dx run --allow-connect 127.0.0.1:9000 examples/request.dx 9000 hello
```

Place grants before the source name.
Each direction accepts at most one exact `127.0.0.1:PORT` with a decimal port from 1 through 65535 without leading zeros.
An absent or mismatched grant returns `Denied` before socket creation.
The host never resolves names.
A program that needs both operations must receive both grants.
A connection grant permits repeated exchanges with any service occupying that port.
A listener accepts local clients without authenticating them.

With the [native hosts installed](../../../../../docs/guide/installation.md#native-sessions-on-linux-amd64), `dx run` reads the current port grants on each invocation, including cached runs.
It needs neither Node nor a C compiler to run these commands.
Native packaging embeds the grants on the recipient’s machine.

```sh
./dx build --allow-listen 127.0.0.1:9000 examples/serve.dx --format native -o server
./dx build --allow-connect 127.0.0.1:9000 examples/request.dx --format native -o request
```

Portable builds reject embedded grants.
Other hosts must implement the retained imports from the dX core Wasm module `dx_tcp_v1`.
The restricted prebuilt Wasm runner does not supply this adapter.
All arguments and return values below are i32.
The host transfers bytes at offset zero of the exported `dx_tcp_memory` page.

| Import | Operation |
| --- | --- |
| `exchange(port, size, timeout_ms)` | Sends the first `size` bytes and reads a reply through EOF into the same page. Returns the reply length. |
| `listen(port, count, timeout_ms)` | Checks the inbound grant and opens the sole listener for this instance. |
| `accept()` | Accepts one peer and starts its exchange deadline. |
| `read()` | Reads up to 65,536 bytes and returns the byte count or zero at EOF. |
| `reply(size, last)` | Sends the first `size` bytes. Set `last` to zero to continue writing or one to release the peer. The final peer also releases the listener. |
| `close()` | Releases any pending peer and listener. Repeated calls succeed. |

After accepting a peer, read until the protocol has a complete request or the peer sends EOF.
The host rejects reads after EOF or the first reply chunk.
Only a final reply chunk can be empty.
Each chunk fits one page and the host caps each direction at 1,064,960 bytes per accepted peer.
A read or reply timeout or connection reset releases the peer and leaves the listener available if the count allows another accept.
The guest must then call `accept` or `close`.
Other read or reply errors close both sockets.
An accept failure always closes the listener.
All chunks share the original peer deadline.

Operations without a byte count return zero on success.
Codes −1 through −5 mean denied access, invalid argument, oversized request, oversized reply and timeout respectively.
For `read` and `reply`, code −6 reports a disconnected peer.
The host maps ECONNRESET, EPIPE, ENOTCONN and ECONNABORTED to this code.
An orderly EOF still returns zero from `read`.
Other OS failures return `-256 - errno`.
Run `tests/commands.sh --native tcp listener` to exercise the library and direct host calls.

## Child processes

Import `std/process`.
The following example passes an argument literally to the executable.

```lisp
(import std/process)
(import std/result)
(fn echo [(message text/T)] (result/T process/Status process/Error)
  (process/run "/bin/echo" (array/literal text/T message)))
```

Add `--allow-run /bin/echo` before the script name in `dx run`.
Repeat the flag for additional exact absolute paths.
No PATH search or shell expansion occurs.
The child inherits stdin, stdout, stderr, the working directory and only the environment names granted with `--env`.
The command waits for termination.
Match `(Ok (Exited code))` even on nonzero exit, `(Ok (Signaled number))` for a signal, or `Err` for a launch failure.
Errors include `Denied`, `InvalidArgument`, `TooLarge` and `(Host errno)`.

To forward a child's status, pass its `Exited` code or 128 plus its `Signaled` number to `cli/exit`.
The embedded process runner supports the full Unix status byte.
For scripts without process imports, check the [runner's exit range](../../../../../docs/guide/scripts.md#choose-a-distribution-format).

`process/shell` invokes `/bin/sh -c SCRIPT dx ARG...`.
Supply data through positional parameters such as `"$1"` or `"$@"` and keep it out of the script string.
See [shell.dx](../../../../../tests/fixtures/cli/shell.dx).
Empty arguments are preserved.
Embedded NUL characters and malformed text are rejected.
The adapter caps the full argument vector at 4,096 strings and 1 MiB of UTF-8 including terminators.
The OS can impose smaller limits.

**Use these grants only with trusted scripts and executables.**
A child runs with host user privileges, independently of the Wasm directory grants.
An executable may open other files or start more processes.
In particular, `--allow-run /bin/sh` permits arbitrary shell commands.
When building with `--format native`, the allowed paths are embedded in the binary and apply on the recipient's machine.

The embedded host runs and captures processes on Linux x86-64, Linux ARM64 and Apple Silicon macOS.
On ARM64, use v0.16.0 or later with the [Wasmtime C SDK](../../../../../docs/guide/scripts.md#native-build-tools).
Even a denied call needs the embedded host.
Standalone modules using `std/process` retain all seven `dx_process_v1` imports and export `dx_process_memory`.
Runnable commands keep only the functions they call.
Ordinary WASI Preview 1 runtimes need an additional adapter for these imports.
Portable builds reject embedded grants.
For `run` and capture operations the host reads a NUL-terminated sequence of program and arguments from byte zero, checks the path against the grants and closes nonstandard descriptors for the child.

## Streaming a pipeline

Use `process/pipeline` when one command should read another's output as it arrives.
Each stage receives an argument vector with an absolute path first.
This example passes two lines to `wc` through a pipe and checks both statuses.

```dx
(import std/array)
(import std/cli)
(import std/process)

(fn main [] unit/T
  (let stages (array/literal _
    (array/literal text/T "/usr/bin/printf" "red\nblue\n")
    (array/literal text/T "/usr/bin/wc" "-l"))
    (match (process/pipeline stages)
      ((Ok (:array (Exited 0) (Exited 0))) ())
      (_ (cli/exit 1)))))
```

Save this as `lines.dx` and grant both executables.

```sh
./dx run --allow-run /usr/bin/printf --allow-run /usr/bin/wc lines.dx
```

The first program inherits stdin, the last writes to stdout and each writes directly to stderr.
Intermediate bytes stay in operating system pipes.
All stages start before the host waits and the returned array follows the input order.
An early reader can leave the producer with `(Signaled 13)` for a broken pipe even when the reader exits successfully.
A pipeline runs in the foreground without a deadline or a capture limit.
Use [timed capture](#limiting-a-childs-lifetime) when one process needs both.

Omit `:cwd` or pass an empty string to inherit the command's working directory.
With `--read-dir project` or `--write-dir project`, pass `:cwd "."` for the granted directory or `:cwd "build files"` for a subdirectory.
Absolute paths, parent components and symbolic links below the grant are rejected.
The working directory selects where each executable starts.
A child still has the host user's filesystem permissions.
Each stage receives the same environment names granted with `--env`.

Use one to 32 stages and up to 4,096 strings across all argument vectors.
The packed request, including the directory and stage offsets, must fit in 1 MiB.
The host checks every executable grant before starting any stage.
If a later launch fails, it stops and reaps all direct children already started and returns a host error.
Earlier programs may already have written output or changed files.
See the [pipeline protocol](../../../../../docs/spec/launcher.md#process-pipeline-protocol) for the wire layout and validation rules.

### Handing off stdin after a header

Use `process/read-record` when a child must inherit the rest of the same pipe or file.
Choose a delimiter byte and a maximum number of payload bytes.
This command reads a short line and sends only the remaining input to `cat`.

```dx
(import std/array)
(import std/cli)
(import std/process)

(fn main [] unit/T
  (match (process/read-record 10 4096)
    ((Ok (Some header)) :when (get header terminated)
      (match (process/pipeline (array/literal _ (array/literal _ "/bin/cat")))
        ((Ok (:array (Exited 0))) ())
        (_ (cli/exit 1))))
    (_ (cli/exit 2))))
```

Save it as `header.dx` and run the following command.
It prints `payload`.

```sh
printf 'header\npayload\n' | ./dx run --allow-run /bin/cat header.dx
```

Call this operation before any buffered reads from stdin.
Even a one-byte WASI read can move the underlying stream past the delimiter.
Use the ordinary [stream readers](streams.md) for bulk input that stays in the command.

The [native operation](../../../../../docs/spec/launcher.md#stdin-record-protocol) consumes the delimiter and excludes it from `bytes`.
A delimiter on its own returns an empty payload with `terminated` set to true.
Immediate EOF returns `None`.
EOF after data returns the last record with `terminated` set to false.
A limit of zero accepts an empty record and the largest supported limit is 1 MiB.
An oversized payload consumes one extra byte and returns `OutputLimit` without scanning the rest of the record.
Stop or explicitly discard the rest of that record before handing off stdin after an overflow.
`Host` carries the operating system error if the read fails.

### Configuring individual stages

Use `process/pipeline-stages` to change a child’s environment or redirect a stream.
Each `process/Stage` needs an `argv` array.
The optional `env` and `streams` arrays default to empty.

Save this as `sort.dx` to sort a file and send any diagnostics to the same open output file.

```dx
(import std/array)
(import std/cli)
(import std/process)

(fn main [] unit/T
  (let/* [
    (input (variant process/Stream Stdin))
    (output (variant process/Stream Stdout))
    (errors (variant process/Stream Stderr))
    (sort (new process/Stage {
      argv (array/literal _ "/usr/bin/sort")
      env (array/literal _ (variant _ Set "LC_ALL" "C"))
      streams (array/literal _
        (variant _ Read input "names.txt")
        (variant _ Write output "sorted names.txt")
        (variant _ Duplicate errors output))}))]
    (match (process/pipeline-stages (array/literal _ sort) :cwd ".")
      ((Ok (:array (Exited 0))) ())
      (_ (cli/exit 1)))))
```

Run it in a fresh directory with a writable grant for the two files.

```sh
mkdir data
printf 'Sam\nAda\n' > data/names.txt
dx run --write-dir data --allow-run /usr/bin/sort sort.dx
cat 'data/sorted names.txt'
```

Each stage starts with the variables selected by `--env`.
Apply `(variant _ Set "KEY" "value")` or `(variant _ Unset "KEY")` in order.
A set with an empty value keeps the name.
An unset removes the name even if it came from the caller.
Use ASCII letters or an underscore at the start of a name and allow digits after the first character.
No edit grants access to another host variable or changes the next stage.

The host connects the pipes first, then applies the stream actions in order.
`Read` opens an existing file and `Write` creates or truncates a file.
`Append` creates the file if necessary and writes at its end.
`Duplicate` takes the **target first** and shares the current source descriptor’s file offset.
Move the duplication before `Write` in this example and diagnostics go to the original stdout instead.
Redirecting a middle stage’s stdout can leave the next stage reading an empty pipe.

Use regular files below the granted directory.
With `:cwd`, file names start there, and with an empty `:cwd` they start at the grant itself even though the child inherits the caller’s working directory.
Only `--write-dir` permits `Write` and `Append`.
Each stage accepts at most 128 environment edits and 128 stream actions within the shared 1 MiB limit.

A launch failure identifies the stage with `Command`, the stage and edit with `Environment` or the stage and stream action with `Redirect`.
Indices start at zero.
`Setup` covers errors such as a missing working directory.
A later failure leaves earlier file operations in place.
See the [project tasks](../../../../../docs/guide/scripts.md#run-project-tasks) for a two-stage report and an exit policy.

### Feeding generated bytes to a pipeline

Use `(variant _ Input bytes)` to give a stage its own stdin without opening a file or consuming the caller’s input.
For example, save this as `generated.dx`.

```dx
(import std/array)
(import std/cli)
(import std/process)
(import std/utf8)

(fn main [] unit/T
  (let/* [
    (names (match (utf8/encode "Sam\nAda\nSam\n") ((Ok bytes) bytes) (_ (trap))))
    (sort (new process/Stage {argv (array/literal _ "/usr/bin/sort")
      streams (array/literal _ (variant _ Input names))}))
    (uniq (new process/Stage {argv (array/literal _ "/usr/bin/uniq")}))]
    (match (process/pipeline-stages (array/literal _ sort uniq))
      ((Ok (:array (Exited 0) (Exited 0))) ())
      (_ (cli/exit 1)))))
```

Run it with just the two program grants.
It prints `Ada` and `Sam` on separate lines.

```sh
dx run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq generated.dx
```

The host supplies the exact bytes, including any NUL bytes, without adding a newline.
An empty array supplies immediate EOF.
A later `Read` replaces that input and a later `Input` replaces a file or a pipe.
An earlier file open can still fail and a producer whose pipe loses its last reader can receive `SIGPIPE`.

Each `Input` uses six bytes plus its payload within the 1 MiB budget for the whole request.
The first action that exceeds it fails with `Redirect stage index TooLarge` in a pipeline or `Action index TooLarge` in a [callback](#sharing-open-streams-with-a-callback).
Inside a callback, use `process/read-record` for a header and let an inheriting child read the remaining bytes.
The host stages the bytes before starting the reader, using an anonymous file on Linux or an unlinked temporary file on macOS.

### Sharing open streams with a callback

Use `process/with-streams` to redirect a command and the children it starts together.
Each [stream action](#configuring-individual-stages) runs once on entry.
For example, an input file can supply the command’s header and a child’s payload without a second open.

Save this as `report.dx`.

```dx
(import std/array)
(import std/cli)
(import std/process)
(import std/result)

(fn report [] (result/T bool/T process/Error)
  (match (try/result (process/read-record 10 80))
    ((Some {:bytes terminated true})
      (do
        (cli/print "read <")
        (cli/write-bytes bytes)
        (cli/println ">")
        (let status (try/result (process/run "/bin/cat" (array/literal text/T)))
          (variant _ Ok (match status ((Exited 0) true) (_ false))))))
    (_ (variant _ Ok false))))

(fn main [] unit/T
  (let input (variant process/StreamAction Read (variant _ Stdin) "records")
    (do
      (match (process/with-streams (array/literal _ input) report :base "data")
        ((Ok true) ())
        (_ (cli/exit 1)))
      (match (process/run "/bin/cat" (array/literal text/T))
        ((Ok (Exited 0)) ())
        (_ (cli/exit 2))))))
```

Run the command with a read grant and a separate pipe on stdin.
It prints `read <one>`, `two` and `caller` on successive lines.

```sh
mkdir data
printf 'one\ntwo\n' >data/records
printf 'caller\n' | ./dx run --read-dir . --allow-run /bin/cat report.dx
```

Use `process/read-record` throughout an input handoff.
Buffered CLI and WASI reads can fetch bytes from the old stream that survive a descriptor change.
Leaving the callback restores the caller’s descriptors and preserves any advances to shared file positions.
A child can still [redirect a stage](#configuring-individual-stages) independently.

The optional `:base` resolves file names below the directory grant without changing the working directory or the base for child stages.
Use `--write-dir` with a single `Write` around a loop to truncate once and share the output position across iterations.
Use `Append` to keep existing file contents.
File actions alone need no executable grant.

The [host](../../../../../docs/spec/launcher.md#scoped-stream-protocol) accepts up to 16 nested scopes.
A failed setup skips the callback and returns `Setup` or `Action` with a zero-based action index.
Earlier file creations or truncations can remain after an open fails.
A callback error becomes `Consumer` after restoration.
If restoration fails, `Restore` carries the host error or `Cleanup` carries both the callback and host errors.
A thrown exception leaves the scope before it propagates.

### Capturing a whole callback

Use `process/with-capture` to collect the dX command’s writes and the output of successive programs into one byte array.
For example, save this as `rows.dx`.

```dx
(import std/array)
(import std/cli)
(import std/process)
(import std/result)

(fn report [] (result/T process/Status process/Error)
  (do
    (cli/print "rows ")
    (process/run "/bin/cat" (array/literal text/T))))

(fn main [] unit/T
  (match (process/with-capture 64 report)
    ((Ok {value (Exited 0) :stdout}) (cli/write-bytes stdout))
    ((Err (Collect (OutputLimit))) (do (cli/eprintln "report exceeds 64 bytes") (cli/exit 2)))
    (_ (cli/exit 1))))
```

This prints `rows 17`.
The five bytes written by dX and the three bytes copied by `cat` count toward the same inclusive limit.

```sh
printf '17\n' | dx run --allow-run /bin/cat rows.dx
```

On success, `value` holds the callback’s result and `stdout` holds the exact bytes in write order.
Use `process/pipeline-stages` inside the callback when the last stage should write directly into the collection.
A nested capture has its own byte limit and returns its own bytes.
No directory or program grant is needed for dX writes alone.

To include diagnostics, enter [`process/with-streams`](#sharing-open-streams-with-a-callback) **inside** the capture and duplicate stdout onto stderr.
A later `Write` on stdout sends only the subsequent stdout writes to the file.
Reversing the two actions sends both streams there.
A duplication performed outside the capture keeps its earlier destination.

A failed setup returns `Setup` without calling the callback.
A collection error such as `Collect OutputLimit` takes precedence over a callback error and discards all captured bytes.
Otherwise, a failed callback returns `Consumer`.
Restoration errors take precedence over both, with `Cleanup` retaining a callback error or `Restore` reporting the failure alone.
A thrown exception still restores stdout before propagating.
Side effects such as writing a separate file remain visible.

Use this operation for synchronous batch work.
The host starts direct programs and pipeline stages in private process groups and stops remaining members as each leader exits.
Programs that leave these groups are outside that cleanup.
Starting terminal jobs inside a capture returns `Setup Denied`, including for `capture-job`.
Existing jobs keep their original streams.
The byte limit cannot interrupt arbitrary dX code or a silent child.
Use a [pipeline deadline](#giving-a-batch-pipeline-a-deadline) to bound a slow batch.

### Capturing a pipeline

Use `process/capture-stages` to collect a small binary result with the same grants, directory and stage records as `process/pipeline-stages`.
This example requests exactly ten bytes for the uppercase value and its newline.

```dx
(import std/array)
(import std/cli)
(import std/process)

(fn main [] unit/T
  (let stages (array/literal process/Stage
    (new {argv (array/literal _ "/usr/bin/printenv" "REPORT")
      env (array/literal _ (variant _ Set "REPORT" "two words"))})
    (new {argv (array/literal _ "/usr/bin/tr" "a-z" "A-Z")}))
    (match (process/capture-stages stages 10)
      ((Ok {statuses (:array (Exited 0) (Exited 0)) :stdout}) (cli/write-bytes stdout))
      ((Err (Command 1 (OutputLimit))) (cli/exit 2))
      (_ (cli/exit 1)))))
```

Save this as `report.dx` and grant only the two executables.

```sh
dx run --allow-run /usr/bin/printenv --allow-run /usr/bin/tr report.dx
```

Read `stdout` as raw bytes and check `statuses` in launch order, including nonzero exits and signals.
The host connects the final stdout to the capture pipe before applying the stage’s stream actions.
Writing stdout to a file leaves the capture empty.
Duplicating stdout onto stderr first sends the diagnostics to the capture even after stdout changes.
Stdin and stderr stay inherited unless an action replaces them.

The limit is inclusive.
With nine bytes the example exits with status 2 and prints nothing.
An overflow stops the pipeline, reaps its direct children and returns `Command` with the final stage index and `OutputLimit`.
See the [capture protocol](../../../../../docs/spec/launcher.md#pipeline-output-capture) for the result layout.

### Giving a batch pipeline a deadline

Use `process/pipeline-stages-with-timeout` for inherited output and `process/capture-stages-with-timeout` to collect the last stdout.
Pass one positive millisecond budget for the entire pipeline.
For capture, put the byte limit before the time budget.

Save this as `unique.dx` to give both stages two seconds to finish and collect at most 4096 bytes.

```dx
(import std/array)
(import std/cli)
(import std/process)

(fn main [] unit/T
  (let plan (array/literal process/Stage
    (new {argv (array/literal _ "/usr/bin/sort")})
    (new {argv (array/literal _ "/usr/bin/uniq")}))
    (match (process/capture-stages-with-timeout plan 4096 2000)
      ((Ok {statuses (:array (Exited 0) (Exited 0)) :stdout}) (cli/write-bytes stdout))
      ((Err (Setup (TimeLimit))) (cli/exit 124))
      ((Err (Command _ (OutputLimit))) (cli/exit 2))
      (_ (cli/exit 1)))))
```

This command prints `Ada` and `Lin` on separate lines.

```sh
printf 'Lin\nAda\nLin\n' | ./dx run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq unique.dx
```

The [same deadline](../../../../../docs/spec/launcher.md#batch-pipeline-deadlines) covers launch, output collection and stage exits.
A successful call returns each status even if some stages failed.
Check the statuses before using the output.
On timeout or overflow the host stops the stage groups and discards the capture.
Bytes already sent to a file or an inherited stream stay written.

Use files or pipes for batch input.
Each stage starts in its own process group without taking control of the terminal.
For keyboard input, suspension and cancellation, use [terminal jobs](#terminal-jobs).

## Terminal jobs

Choose `process/pipeline-stages` for a batch command and `process/with-jobs` for an interactive command that lets a user suspend and resume work.
A job scope requires `--allow-terminal` and a controlling terminal owned by the command’s foreground group.
Each stage still needs its own `--allow-run` grant.
The [same directory, environment and stream rules](#configuring-individual-stages) apply.

Call `process/with-jobs` with a callback from `process/Jobs` to `(result/T A process/Error)`.
Inside it, start a job with `(process/start-job scope stages)`.
The result is a `process/Job` or an indexed `process/PipelineError`.
The call gives the terminal to the pipeline and returns when every stage has stopped or finished.
For an immediate return use `(process/start-job scope stages :foreground false)`.
Pass `:cwd` to either form to work inside a granted directory.

Keep a job handle next to the label or number that your command shows the user.
The handle stays valid until the command forgets the job or leaves the scope.

| Operation | Result inside the scope |
| --- | --- |
| `(process/job-state job)` | Polls without waiting or consuming statuses. |
| `(process/wait-job job)` | Waits for every stage to stop or finish while the caller keeps the terminal. |
| `(process/background job)` | Continues stopped stages without handing over the terminal. |
| `(process/foreground job)` | Restores the job’s terminal modes, continues it and waits for a stop or completion. |
| `(process/forget-job job)` | Frees a slot after every stage has finished. |
| `(process/take-interrupt scope)` | Reports and clears a pending Ctrl-C received by the command. |

Poll, wait and foreground return `(result/T process/JobState process/Error)`.
Read the `statuses` array in launch order.
Each stage is `Running`, `(Stopped signal)` or `(Finished status)` with an `Exited` or `Signaled` status.
An earlier snapshot stays unchanged after another poll.
A background reader can stop with SIGTTIN until you bring it to the foreground.
The host reaps finished children while the command is [editing a line](streams.md#editing-terminal-input) and retains their results.

Ctrl-C normally goes to the foreground group.
A blocked `wait-job` consumes a caller interrupt, sets the snapshot’s `interrupted` field and leaves the background group running.
A [record read](#handing-off-stdin-after-a-header) returns `Err (Interrupted)` without a partial record and leaves the interrupt pending.
Take it before reading again.
During long computations, poll `take-interrupt` at convenient boundaries.
An explicit child exit of 130 remains an ordinary exit.

One scope can hold 32 jobs including completed ones.
Call `forget-job` after reporting the result of a finished job.
Leaving the callback cleans up all remaining jobs, including stopped groups.
See the [job protocol](../../../../../docs/spec/launcher.md#terminal-job-protocol) for launch failures and cleanup.

### Capturing a foreground job

Use `process/capture-job` for an interactive command that needs the result before it can continue.
It gives the terminal to the pipeline, captures its final stdout with the [same inclusive limit](#capturing-a-pipeline) and returns the terminal before reporting the outcome.
`process/capture-stages` is a batch operation and keeps the caller and its children in the same process group even inside `with-jobs`.

Here the caller has already opened a job scope and granted the programs in `stages`.

```dx
(import std/array)
(import std/byte-array)
(import std/cli)
(import std/process)
(import std/text)

(fn count-lines [(scope process/Jobs) (stages (array/T process/Stage))] unit/T
  (match (process/capture-job scope stages 1048576)
    ((Ok (Captured {:statuses :stdout}))
      (if (array/all statuses (lambda [s] (match s ((Exited 0) true) (_ false))))
        (cli/println (text/format (byte-array/count stdout 10)))
        (cli/eprintln "Report failed.")))
    ((Ok (Interrupted)) (cli/eprintln "Interrupted."))
    ((Ok (Stopped signal)) (cli/eprintln (text/format "Cancelled on signal " signal)))
    ((Err (Command _ (OutputLimit))) (cli/eprintln "Report exceeds 1 MiB."))
    (_ (cli/eprintln "Cannot run the report."))))
```

A stage killed by SIGINT yields `Interrupted`.
An explicit exit of 130 stays an exit in the ordered statuses.
If a stage stops, the result is `Stopped` with the signal number.
In both cancellation cases, the host discards partial stdout, terminates the group and reaps its direct children.
No job handle remains to resume or forget.
Use `process/start-job` when you want to keep a stopped job.
Other jobs in the scope continue independently.
Try `count` at the [tasks prompt](../../../../../docs/guide/scripts.md#suspend-one-report-while-another-runs).

## Capturing stdout

Use `(process/capture program arguments limit)` or `(process/capture-shell script arguments limit)` with the same grants as above.
The result is `(result/T process/Output process/Error)`.
Read `(get out stdout)` as exact bytes and `(get out status)` for exit or signal status.
Nonzero exits preserve output.
Both functions inherit stdin and stderr.

Use `(process/capture-input program arguments input limit)` to supply a `byte-array/T` on stdin with the same grant, result and stdout limit.
An empty array gives immediate EOF.
NUL bytes and invalid UTF-8 pass through unchanged.
The host prepares stdin before starting the child so the child can write a response before reading any input.
Linux seals an anonymous file.
On macOS the host needs space in its temporary directory for the input.
It unlinks the temporary file before writing the bytes and gives the child a read-only handle.
The input is seekable and stderr remains inherited.
The argument byte count plus the input length must fit a signed i32.
The 1 MiB argument limit applies only to the argument vector.

The inclusive byte limit ranges from 0 through 2147483643.
Choose a small bound because the guest reserves space up front.
One byte over the limit produces `(Err (OutputLimit))` and discards the output.
The host drains the pipe before waiting and kills and reaps the direct child on overflow.
There is no timeout.
A descendant holding stdout open can delay completion.

The `run(size, limit)` import takes limit -1 for inherited stdout.
The `capture(size, limit, length)` import requires a nonnegative limit and reads `length` input bytes immediately after the `size` bytes of packed arguments.
For capture it reuses argument memory for a little-endian four-byte length followed by the payload.
See [capture.dx](../../../../../tests/fixtures/cli/capture.dx) for a complete command.

## Capturing stdout and stderr

Use `process/capture-streams` when a command writes data to stdout and diagnostics to stderr.
Pass the absolute executable path, arguments, binary stdin, stdout limit and stderr limit in that order.
The same `--allow-run` grant applies.
The result is `(result/T process/Streams process/Error)`.
Each successful result includes `status`, `stdout` and `stderr`, even for a nonzero exit code or a signal.
The two byte arrays preserve each stream independently without recording the order between streams.

```dx
(import std/process)

; Checks that the child emitted a diagnostic before exiting with status three.
(fn reported [(program text/T) (input byte-array/T)] bool/T
  (match (process/capture-streams program (array/literal text/T) input 65536 4096)
    ((Ok {status (Exited 3) stderr diagnostic}) (> (byte-array/length diagnostic) 0))
    (_ false)))
```

Each limit is inclusive and may be zero.
The guest reserves both bounds and two length words up front, so the sum of the limits must be at most 2147483639.
A negative or excessive bound returns `InvalidArgument`.
If either stream exceeds its bound, the host kills and reaps the direct child and returns `OutputLimit` without partial output.
A descendant holding either pipe open can delay normal completion.
See the [binary stream fixture](../../../../../tests/fixtures/process-streams.dx) and [native checks](../../../../../tests/process-host.sh) for complete examples.

The `capture-streams(size, stdout-limit, length, stderr-limit)` import uses the same argument and stdin layout as `capture`.
The first length and payload start at byte zero.
The stderr length starts at byte `4 + stdout-limit`, even when stdout is empty.
Each length is an unsigned little-endian four-byte count followed by that stream’s bytes.

## Limiting a child's lifetime

In v0.36.0 or later, use `process/capture-with-timeout` with the five arguments of `process/capture-streams` and a positive timeout in milliseconds.
The same `--allow-run` grant suffices on Linux amd64, Linux ARM64 and Apple Silicon macOS.
A checkout with old native runners needs `bash tools/build-host.sh` after updating.

```dx
(import std/process)
(import std/result)

; Gives a trusted formatter up to two seconds to format its input.
(fn format [(program text/T) (input byte-array/T)]
  (result/T process/Streams process/Error)
  (process/capture-with-timeout program (array/literal text/T) input 1048576 4096 2000))
```

The budget starts just before launch, after staging stdin.
It covers draining both pipes and observing the direct child's exit.
A nonzero exit still returns the status and both streams.
On expiry the host stops the process group and returns `TimeLimit` without either partial stream.
An output overflow also stops the group and returns `OutputLimit`.
Cleanup can take additional time.
Only run trusted programs because a child can start a process outside the group or change files before the deadline.
See the [host protocol](../../../../../docs/spec/launcher.md#timed-process-capture) for the import and return codes.

## Measuring one invocation

Use `process/measure-streams` with the same five arguments, inclusive limits and executable grant as `process/capture-streams`.
The result is `(result/T process/Measurement process/Error)`.
Its `streams` field contains the ordinary `process/Streams` value.
Read `elapsed` with [`duration/microseconds`](../../../../../std/duration.dx) or `duration/nanoseconds`.
The monotonic interval starts immediately before launch and ends after the host drains both pipes and reaps the child.
The measurement needs no separate clock grant.

Save this example as `sizes.dx` and run `dx run --allow-run /usr/bin/printf sizes.dx`.
Only `fixture` goes to stdout.
The elapsed time goes to stderr.

```dx
(import std/cli)
(import std/duration)
(import std/process)
(import std/text)

; Preserves the child's stdout while reporting the duration separately.
(fn main [] unit/T
  (match (process/measure-streams "/usr/bin/printf" (array/literal _ "fixture") (byte-array/literal) 7 0)
    ((Ok {streams {status (Exited 0) :stdout} :elapsed})
      (do
        (cli/write-bytes stdout)
        (cli/eprintln (text/format (duration/microseconds elapsed) " us"))))
    (_ (cli/exit 1))))
```

`peak-resident-bytes` is `(Some bytes)` with a signed 64-bit count or `(None)` if the host lacks a peak reading.
Linux [`wait4`](https://man7.org/linux/man-pages/man2/wait4.2.html) returns usage for the child just reaped.
Its [maximum resident set size](https://man7.org/linux/man-pages/man2/getrusage.2.html) can come from a descendant the child waited for.
It is the largest individual peak in that invocation.
Concurrent processes are never added together and earlier invocations do not contribute.
On macOS the host reads the peak in bytes directly from `wait4`.

The ordinary and measured calls discard the streams on failure and run without a deadline.
For a time limit use [timed capture](#limiting-a-childs-lifetime) or [an interactive child](#interactive-children) on Linux.
See the [host protocol](../../../../../docs/spec/launcher.md#measured-process-capture) for the counter layout.

## Interactive children

On Linux x86-64 and Linux ARM64, use `process/with-child` when the next request depends on the previous reply.
On macOS this call returns `Err (Host code)` with `ENOTSUP` before invoking the callback.
Pass an absolute executable path, an argument array, a combined output limit in bytes, a positive lifetime in milliseconds and a callback.
The same executable and environment grants apply as for `process/run`.
Run the [interactive fixture](../../../../../tests/fixtures/interactive.dx) with just one executable grant.

```sh
./dx run --allow-run /usr/bin/cat tests/fixtures/interactive.dx echo
```

The fixture waits for the first reply before it writes any part of the next line.
It splits the UTF-8 encoding of 雪 across two exchanges, closes stdin and checks for a clean exit.

| Call | Behavior |
| --- | --- |
| `(process/write child bytes)` | Sends all bytes while collecting pending stdout and stderr or returns an error after a possible partial write. |
| `(process/close-input child)` | Delivers EOF after the last write. |
| `(process/read child wait-ms)` | Returns the next event within a nonnegative wait, with zero for a poll. |
| `(process/interrupt child)` | Sends SIGINT. |
| `(process/terminate child)` | Sends SIGTERM. |

Match `Stdout` and `Stderr` on independent byte arrays of 1 to 16384 bytes.
Preserve framing state for each stream across reads because a chunk can end anywhere in a line or code point.
`Idle` means the read wait elapsed and the caller can try again.
`Done` carries the existing `Exited` or `Signaled` status after both streams drain.
Read through `Done` to verify the exit status and all remaining output.

The [session driver](../../../../../verify/stdio.dx) waits for each complete reply before sending the next request.
Pass one line per argument.
The driver forwards the complete batch after EOF and rejects missing replies, extra output and diagnostics on stderr.
It limits output to 1 MiB, waits up to 20 seconds between chunks and limits the session to one minute.
Run this example from a checkout with the native hosts installed.
On Linux amd64, substitute `compiler/lookup.dx` for `tests/fixtures/cli/capture.dx` to check the compiler itself without Node.

```sh
./dx run --allow-run "$PWD/dx" --env PATH --env HOME verify/stdio.dx "$PWD/dx" check tests/fixtures/cli/capture.dx check check
```

The host counts both streams together, including bytes buffered during writes.
Exceeding the inclusive limit returns `OutputLimit`.
The monotonic lifetime applies even when the callback is busy elsewhere.
Expiry kills the child and subsequent I/O returns `TimeLimit`.
The callback itself can keep running.

Nest `process/with-child` calls to keep several peers open and use any live handle inside the inner callback.
The Linux host supports 16 live scopes and returns `TooLarge` for another start until a scope ends.
Each child has its own output budget, deadline, input and pending events.
A long wait on one handle leaves less time on the others, so use short waits or poll with zero when serving multiple peers.
Handles retained after their scope ends return `InvalidArgument`, even after another child takes the slot.
The callback returns a result with `process/Error` and can return early without closing stdin.
The host kills and reaps an unfinished direct child on scope exit, including errors, exceptions and traps.
A parent-death signal also stops the direct child if the host is killed.
Descendants have independent lifetimes.
