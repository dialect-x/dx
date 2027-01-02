# Running scripts

[Documentation](../index.md#walkthroughs) · [Quick start](../../README.md#quick-start) · [Glossary](../glossary.md)

With a current checkout on your `PATH`, save this script as `greet` or `greet.dx`.
Use LF line endings so the operating system can find the interpreter.

```dx
#!/usr/bin/env dx
(import std/cli)

; Greets the caller.
(fn main [] unit/T (cli/println "Hello from dX!"))
```

```sh
chmod +x greet
./greet
```

Arguments after the script name go to `cli/args`.
For explicit host access, put grants before the filename as in `dx run --env USER greet`.
You can also use `dx check greet` and `dx build greet`.

## Run a command or build an artifact

Use `dx run --list-examples` to find [installed scripts](installation.md#run-an-installed-example) and `dx build --example NAME -o FILE` to compile one.
With dX v0.24.0 or later, [copy a script](installation.md#copy-an-example-to-edit) and its dependencies with `dx example NAME DIR`.
The [hello script](../../examples/hello.dx) prints its first argument and has a greeting for the no-argument case.
Commands automatically omit unreachable functions, types and text literals.
Public dX helpers stay available to other dX modules.
Use `export` or `export/values` to expose additional Wasm entry points.
See the [command size measurements](../../bench/size.md#command-size).

To compile generated command source without saving it first, pipe it to `./dx build -`.
For example, `./dx build - --format wat < examples/hello.dx` prints the command as WebAssembly text.
Use `-o FILE` to save the result and `--workspace DIR` before `-` to allow local imports.

For a library called by a Wasm host, use `./dx build --module FILE.dx`.
A module needs no `main` and adds no command wrapper.
See the [embedded text extension](wasm.md#embed-a-text-extension) and the [module round trip](wasm.md).
To expose a typed interface to a component host, declare a [component target](../../wit/README.md#motion) with a versioned WIT world.
From `tests/fixtures/component/motion`, run `../../../../dx build --workspace ../../../.. --target motion` with wasm-tools on the search path.

```sh
./dx fmt --check examples/hello.dx
./dx check examples/hello.dx
./dx run examples/hello.dx "hello 🙂"
./dx build examples/hello.dx -o hello.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y hello.wasm "hello 🙂"
```

On Linux x86-64, [inspect and run a built Wasm command](../../.claude/skills/dx/references/commands/grants.md) with explicit WASI and native grants.
The restricted linker currently accepts a monotonic clock read, a random-number operation and a SQLite version probe.
Use the source runner above for Preview 1 scripts such as Hello World.

The self-hosted compiler emits Wasm directly.
The [command size benchmark](../../bench/size.md#command-size) compares an empty command with a fixed greeting.
It verifies that adding unused JSON and WebSocket imports leaves the greeting byte for byte unchanged.

## Run project tasks

The [tasks example](../../examples/tasks/main.dx) lists distinct names, reports duplicates or saves the distinct names to a file.
Each task sorts the input and streams it to `uniq`.
No shell parses the arguments.

Use a current checkout for all three tasks.
The [v0.53.0 walkthrough](../../releases/v0.53.0.md#install-a-project-toolchain) covers the two terminal reports on earlier releases.
To run child processes, [set up the native build tools](#native-build-tools) or use a launcher with the embedded runners already installed.
The example expects `/usr/bin/sort` and `/usr/bin/uniq`.
If your system uses other locations, change the paths in [task.dx](../../examples/tasks/task.dx) and the matching grants.

From the checkout root, copy the project and inspect the tasks.

```sh
project_dx="$PWD/dx"
"$project_dx" example tasks 'name reports'
cd 'name reports'
"$project_dx" test .
"$project_dx" run . --help
```

For a [project installation](installation.md#install-dx-for-one-project), set `project_dx="$PWD/.local/bin/dx"` inside the copied project.
Pin its release and [keep the archive with its checksum](installation.md#install-from-a-saved-archive) to reproduce it offline.
An ordinary `upgrade` selects the latest release.

Grant the two programs and select the directory that contains `data`.
Each stage starts in `data`, as requested by the [pipeline](../../.claude/skills/dx/references/commands/processes.md#streaming-a-pipeline).
Only grant executables you trust.
They run with your operating system permissions and can access files outside the granted directory.

```sh
run_report() {
  "$project_dx" run --read-dir . --allow-run /usr/bin/sort --allow-run /usr/bin/uniq . "$@"
}
run_report list
run_report duplicates
```

The first report prints `Ada`, `Lin` and `Sam` on separate lines.
The second prints just `Ada` and `Lin`.
Edit `data/names.txt` and run either report again.
The launcher can [reuse the compiled command](../spec/launcher.md#library-commands) while the programs read the new data and the launcher checks the current grants.

To save the distinct names, grant write access to the project.
This task replaces `data/report.txt` if it exists.

```sh
"$project_dx" run --write-dir . --allow-run /usr/bin/sort --allow-run /usr/bin/uniq . save
cat data/report.txt
```

The [configured stages](../../.claude/skills/dx/references/commands/processes.md#configuring-individual-stages) set `LC_ALL=C` only for `sort`.
The host opens `names.txt` as its stdin and `report.txt` as stdout for `uniq`.
Both paths are relative to the selected `data` directory.

Use the same reports in a batch or at an [editable prompt](../../.claude/skills/dx/references/commands/streams.md#editing-terminal-input).

```sh
printf 'list\nduplicates\n' | run_report batch
"$project_dx" run --allow-terminal --write-dir . --allow-run /usr/bin/sort --allow-run /usr/bin/uniq . prompt
```

At `tasks> `, type `duplicates` and press Enter.
Press Up and Enter to repeat the report, then type half a command and press Ctrl-C.
Use `save` to write the report and `quit` or Ctrl-D on an empty line to leave.
Only recognized report names enter the in-memory history.
The prompt reads the controlling terminal independently of stdin.
Batch mode reads one report name per line from stdin and needs no terminal grant.
It skips blank lines, stops on an invalid task or launch error and returns the last nonzero report status.

To see an upstream failure, run the same task with an empty data directory.

```sh
mkdir -p empty/data
"$project_dx" run --read-dir empty --allow-run /usr/bin/sort --allow-run /usr/bin/uniq . list
```

Here `sort` reports a missing file while `uniq` sees an empty stream and succeeds.
The task returns the rightmost nonzero status, like a shell with `pipefail` enabled.
It reports a signal as 128 plus the signal number.
The [tests](../../examples/tasks/task.test.dx) cover these rules without launching any executables.

### Read a report and its names from one pipe

In the checkout, use `stream` to read one UTF-8 report name followed by names to sort.
From inside the copied project, run it from another directory with its own data.
The project path selects the command and the directory grant selects the files it can open through dX.

```sh
report_project="$PWD"
mkdir incoming
mkdir incoming/data
cd incoming
printf 'duplicates\nLin\nAda\nLin\n' |
  "$project_dx" run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq \
    --project "$report_project" --target tasks stream
```

Expect `Lin` on its own line.
The [record read](../../.claude/skills/dx/references/commands/processes.md#handing-off-stdin-after-a-header) stops at the first newline so `sort` sees the very next byte.
The header can be `list` or `duplicates`.
The command [captures up to 1 MiB](../../.claude/skills/dx/references/commands/processes.md#capturing-a-pipeline) of output and writes it only after both stages succeed.

### Combine several report files

Stay in `incoming` and create two files with the same header format as `stream`.
Use `files` to process them in the order given and create one new output file.

```sh
printf 'list\nLin\nAda\nLin\n' >'north west'
printf 'duplicates\nSam\nLin\nSam\n' >south
"$project_dx" run --write-dir . --allow-run /usr/bin/sort --allow-run /usr/bin/uniq \
  --project "$report_project" --target tasks files \
  --timeout-ms 5000 --output combined.txt 'north west' south
cat combined.txt
```

Expect one heading per file.

```text
==> north west <==
Ada
Lin
==> south <==
Sam
```

Omit `--output` to write to stdout with just `--read-dir .`.
Use `--` before the first input if a name starts with a dash.
The command [shares each open input](../../.claude/skills/dx/references/commands/processes.md#sharing-open-streams-with-a-callback) between the dX header reader and `sort`.
The positive `--timeout-ms` budget [covers both stages](../../.claude/skills/dx/references/commands/processes.md#giving-a-batch-pipeline-a-deadline) for one file and defaults to 5000.
The [1 MiB output limit](../../.claude/skills/dx/references/commands/processes.md#capturing-a-whole-callback) includes every heading and the results of all pipelines.

A bad header, missing input or failed pipeline names the file on stderr and exits with status 2.
These errors and an oversized batch leave stdout empty and create no output file.
After all inputs succeed, `--output` opens the destination once with exclusive creation.
An existing path is never overwritten.
A write error such as a full disk can still leave a partial file.

### Suspend one report while another runs

Stay in `incoming` and create a name list for the background report.
Build the [name filter](../../examples/tasks/name.dx) for the interactive reports.
The first stage reads and sorts UTF-8 names in dX and the second selects distinct or repeated names.
Both stages use `process/read-record` to retry a read interrupted by a stop.
Some programs, including the system `sort` on macOS, can exit with an error when resumed during a terminal read.
The background save still uses `sort` and `uniq` on files.

```sh
printf 'Zoe\nAda\nZoe\n' > data/names.txt
filter="$PWD/name-filter"
"$project_dx" build "$report_project/name.dx" --format native -o "$filter"
"$project_dx" run --allow-terminal --write-dir . \
  --allow-run /usr/bin/sort --allow-run /usr/bin/uniq --allow-run "$filter" \
  --project "$report_project" --target tasks jobs "$filter"
```

1. At `jobs> `, enter `list`, type `Lin` and press Enter.
   Press Ctrl-Z while the filter waits for another name.
   Use `jobs` to see both stages stopped.
2. Enter `save`, then `wait save`.
   Both stages should report `exit 0`.
   The background job reads `incoming/data/names.txt` and replaces `incoming/data/report.txt`.
3. Enter `fg list`, type `Ada` and press Enter, then press Ctrl-D on an empty line.
   The terminal should show `Ada` and `Lin` followed by both exit statuses.
4. Enter `count`, type `Lin`, `Ada` and `Lin` on separate lines and press Ctrl-D on an empty line.
   The report prints `2`.
   Run `count` again and press Ctrl-Z while it waits for names.
   The command cancels the count and returns to the prompt.
5. Enter `jobs` to confirm the list is empty, then `quit`.
   In your shell, run `cat data/report.txt` to see `Ada` and `Zoe`.

The [session](../../examples/tasks/session.dx) maps each report name to a job handle.
Use `bg NAME` to resume without handing over the terminal.
A background job that needs terminal input can stop again until you use `fg NAME`.
Ctrl-C during `wait NAME` leaves the job running.
The `count` command uses [foreground capture](../../.claude/skills/dx/references/commands/processes.md#capturing-a-foreground-job) to count lines after both stages succeed.
Ctrl-C or Ctrl-Z during that capture discards the partial count and leaves no job to resume.
Quitting closes the [job scope](../../.claude/skills/dx/references/commands/processes.md#terminal-jobs) and cleans up unfinished work.

## Reuse builds and inspect failures

For repeated edits, keep `./dx build --stdio examples/hello.dx -o hello.wasm` running.
For a library or plugin, keep `./dx build --module --stdio FILE.dx` running instead.
Type `build` and press Enter after each save.
Restart the session after changing the compiler itself.
The [build session](../../.claude/skills/dx/references/commands/check.md#build-sessions) reports success or a diagnostic as one JSON line and keeps the last successful output on failure.

The standalone launcher reuses compiled Wasm across runs and builds without source maps.
Mapped builds and runs of loose WASI commands share a separate cache.
It checks the compiler, workspace and source contents before each reuse.
Arguments, input and runtime permissions still apply separately to each run.
See [warm command measurements](../../bench/launch.md#warm-command-launches).

Use `./dx run --source-map script.dx` to see dX source locations after a Wasmtime trap.
The original backtrace stays on stderr.
A mapped run leaves no sidecar on disk.
For a command that imports a sibling library, run `./dx run --workspace . --source-map app/main.dx` from the workspace root.
Put the flag before the script name so it goes to the launcher.

Add `--source-map` to a portable build to map Wasm byte offsets back to dX.
Copy the offsets from a runtime backtrace into [`dx locate`](../../.claude/skills/dx/references/commands/wasm.md#source-maps).
For example, if the first two frames report `0x2c0` and `0x7ab`, run `./dx locate 0x2c0 0x7ab < hello.wasm.map`.
Use the map from the same build.
Each output line gives a source path, line and column or `unmapped` for a frame without dX source.

## Keep a checker running

For repeated checks from an editor, start `./dx check --stdio FILE`, send a line containing `check` after each save and read one JSON reply.
For unsaved edits, send `check-source` followed by a JSON string with the complete source on the same line.
Each revision uses the file’s import paths and applies only to that request.
Append a query to inspect the revision without saving it.

```sh
./dx check --stdio examples/hello.dx <<'EOF'
check-source "(fn answer [] i32/T 42)" type --with-definition --select (atom answer)
check
EOF
```

The process exits on EOF.
To [check several named buffers](../spec/commands.md#checking-several-named-buffers) in order, use `check-entry` with a JSON path and source for each file.
[Command reference](../../.claude/skills/dx/references/commands.md)

## Choose a distribution format

| What to distribute | Build command | What the recipient needs |
| --- | --- | --- |
| One module across CPU architectures | `./dx build examples/hello.dx -o hello.wasm` | A WasmGC runtime with WASI Preview 1 and tail calls |
| One executable for Apple Silicon | `./dx build examples/hello.dx --format native -o hello` | A compatible Apple Silicon Mac |
| One executable for Linux x86-64 or ARM64 | `./dx build examples/hello.dx --format native -o hello` | A Linux system with glibc and the same CPU architecture |

The standalone compiler builds portable Wasm directly.
For WAT output and the runtime test suite, install wasm-tools 1.264.0.
Use `--format wat` to inspect the generated command.
Without a library manifest, file imports resolve relative to the entry file.
The command forwards arguments, standard streams and the guest exit status.

For portable scripts use `cli/exit` with a status from 0 through 125.
The standalone Wasmtime runner used by plain `dx run` rejects higher statuses.
Use `--format native` to return any Unix exit status from 0 through 255.
Scripts that run a child through `std/process` also use this [embedded runner](../../tools/native-command.c).
They can forward an `Exited` code directly or pass `128 + signal` to report a signal as a shell status.

Scripts start with an empty guest environment.
Use `./dx run --env LANG script.dx` to make `(cli/env "LANG")` available.
The embedded runner gives each child the same granted variables as the script.
Repeat `--env` for additional names.
When packaging, `./dx build --env LANG script.dx --format native` records the name and reads its value at launch.

## Native build tools

On Apple Silicon macOS, Linux x86-64 and Linux ARM64, `--format native` embeds the command and Wasmtime in one executable for the build platform.
On ARM64, use v0.15.0 or a current checkout.
An installation with [private native tools](installation.md#choose-the-host-tools) needs a C compiler and xxd locally.
For a checkout or system installation, install wasm-tools, a C compiler, xxd and the [Wasmtime v48.0.11 C API SDK](https://github.com/bytecodealliance/wasmtime/releases/tag/v48.0.11) for your host.
On Apple Silicon, unpack `wasmtime-v48.0.11-aarch64-macos-c-api.tar.xz`.
On Linux ARM64, unpack `wasmtime-v48.0.11-aarch64-linux-c-api.tar.xz`.
Set `WASMTIME_C_API` to the absolute path of the unpacked SDK or place it in `~/.local/share/dx/wasmtime-v48.0.11`.

```sh
./dx build examples/hello.dx --format native -o hello
./hello "hello 🙂"
```

The recipient needs only the system libraries on a compatible machine.
Native builds work without Node on Apple Silicon, on Linux ARM64 and with the [native Linux hosts](installation.md#native-sessions-on-linux-amd64).
Rebuild the executable to change its grants, even when dX can reuse the same compiled Wasm.
Use the same SDK for `./dx run --read-dir DIR script.dx` or `./dx run --write-dir DIR script.dx`.
The script sees that directory at `.` and can combine the grant with `--env`, `--allow-clock` and `--source-map`.
Use the same tools to [run a child or capture its output](cli.md#run-a-child-process) with `--allow-run`.
On ARM64 this requires v0.16.0 or later.
Interactive children require Linux.
With v0.36.0 or later, use the same SDK for [TCP grants](rpc.md#connect-over-tcp) on all three platforms.
The embedded runner does not support stack switching.

On Apple Silicon and Linux ARM64, run `bash tools/build-host.sh` once in a checkout or an unpacked toolchain to [reuse the script runners](../spec/launcher.md#installed-script-grants).
This saves a C build on each `dx run` with a directory grant or a process import.
The runners read the grants again on each launch and need no SDK at run time.
Rebuild them after updating the host sources or the SDK.
To return to temporary runners, remove the generated `lib/darwin-arm64` or `lib/linux-arm64` directory.

For faster repeat launches, the host can store compiled guest code in the user's Wasmtime cache.
Each launch sets up a fresh guest with its own grants.
Set `DX_NATIVE_CACHE=0` when running the executable to skip the cache.
To distribute the same build across CPU architectures, ship the `.wasm` file and run it with a compatible WasmGC/WASI runtime on each machine.
Run `tests/commands.sh --native packaging files clock run-map` to exercise packaging and directory grants from a checkout.
On Linux x86-64, run `tests/commands.sh --native` for the full command suite.
