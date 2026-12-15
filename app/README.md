# Applications

Run a loose command from the repository root with `./dx run app/hello.dx "Hello!"`.
Build the [text extension](extension.dx) with `./dx build --module app/extension.dx`.

## Format a directory of JSON files

[format-json](format-json.dx) previews the quoted path and proposed contents of each changed file.
It follows the same [file selection rules](#validate-a-directory-of-server-configurations) as the directory checker.
It accepts any JSON document and changes only whitespace outside tokens.
Each formatted file ends in one LF.

```sh
./dx run --read-dir ./configs app/format-json.dx
./dx run --read-dir ./configs app/format-json.dx --check
./dx run --write-dir ./configs app/format-json.dx --write
```

Use `--check` in CI to list changed paths without their contents and exit 1 if formatting is needed.
The command checks all selected files before printing a preview or starting replacements.
A listing, reading or JSON syntax error leaves every file untouched.
Check mode retains just the changed paths between files.
Preview and write modes keep the proposed outputs in memory until the scan completes.

Use `--write` only in a trusted directory without concurrent writers.
Unchanged files keep their inode.
Each changed file gets a new inode with default permissions through [staged replacement](../.claude/skills/dx/references/commands.md#arguments-streams-and-file-access).
A replacement failure stops the command and leaves earlier successful replacements in place.

## Validate a directory of server configurations

[check-directory](check-directory.dx) applies the [stdin checker](check-config.dx) to visible `.json` files under a read-only directory grant.
Each file should contain a nonempty `servers` array whose entries have a nonempty string `host` and an integer `port` from 1 through 65535.

```sh
./dx run --read-dir ./configs app/check-directory.dx --json
```

Run the command from the repository root with the directory containing your configurations in place of `./configs`.
An optional positional path selects a subtree relative to the grant.
The checker visits siblings in name order and finishes each subtree before the next sibling.
It skips symlinks, dot-prefixed entries and directories named `node_modules` or `_build`.

The checker continues after a listing, reading or validation failure and exits with status 1 if any failed.
With `--json` it writes one JSON line per failing path to stderr.
Each line carries the file name, up to eight issues with typed paths and a truncation flag.
Without `--json` it prefixes each diagnostic with the quoted path.
Success is silent unless progress reporting is enabled.

## Directory diagnostics and progress

Both directory commands accept `--json` and `--progress` independently.
Diagnostics go to stderr so they never become part of a preview or a list of paths on stdout.
Use `--json` for one event per line.
A failure identifies the phase and file, with an array of issues and a truncation flag.

```sh
./dx run --read-dir ./configs app/check-directory.dx --json --progress
```

For a single file with an empty server list this prints two events.

```jsonl
{"event":"failure","phase":"check","file":"server.json","issues":[{"path":["servers"],"reason":"expected at least one server"}],"truncated":false}
{"event":"progress","phase":"check","processed":1,"failed":1}
```

Progress counts appear every 100 operations and at the end of the phase, including an empty phase.
The checker uses `check` and the formatter uses `scan` followed by `write` only when replacements were requested and the scan succeeded.
Scan and check count selected files and failed directory listings.
Each failing path counts once regardless of its issue count.
Formatting differences alone do not count as errors, even when `--check` exits 1.
Write counts attempted replacements, including the first failure that stops the phase.

## Latest event per UUID

[latest-event](latest-event.dx) reads one JSON object per line and selects the latest instant for each UUID.
Each result contains the canonical `id`, the UTC timestamp `at` and the winning JSON value `data`.
Other envelope fields are ignored.
Equal instants keep the first record.

```sh
./dx run app/latest-event.dx <<'JSON'
{"id":"01234567-89AB-4CDE-8012-3456789ABCDE","at":"2024-03-01T00:30:00+01:00","data":"old"}
{"id":"01234567-89ab-4cde-8012-3456789abcde","at":"2024-02-29T23:45:00Z","data":"new"}
JSON
```

```json
{"id":"01234567-89ab-4cde-8012-3456789abcde","at":"2024-02-29T23:45:00Z","data":"new"}
```

The command keeps one winning record per UUID and prints results in UUID order after reading all input.
Malformed input reports its line and stops the command before it prints any records.

## Reindent

Use [reindent](reindent.dx) to move a code sample into a Markdown quote.
The command reads all of stdin, removes the common margin and adds the optional prefix to nonblank lines.
It preserves line endings and leaves whitespace-only lines alone.

```sh
printf '    (fn answer [] i32/T\n      42)\n' | ./dx run app/reindent.dx --prefix '> '
```

```text
> (fn answer [] i32/T
>   42)
```

## Motion

The [motion module](motion/motion.dx) models a point bouncing between two walls.
Its [manifest](motion/dx.lib) declares the component target and WIT directory.
Follow the [component walkthrough](../wit/README.md#motion) to call it through a versioned WebAssembly interface.

## Outline

The [outline command](outline/main.dx) lists the line number and name of each public declaration in a dX source file.
It imports the [documentation package](../pkg/documentation) through its [manifest](outline/dx.lib).
With a self-hosted compiler, start at the repository root.

```sh
./dx deps --workspace . app/outline
cd app/outline
../../dx check --workspace ../.. --target outline
../../dx run --workspace ../.. --target outline < ../../std/comment.dx
```

The compiler needs the shared workspace to follow the package dependency.
The running command only reads standard input.

## Viewport

The [widget](viewport/widget.dx) centers a rectangle using a width supplied by its host.
Follow the [host walkthrough](../host/README.md#viewport) to try the same component with and without the grant.

## Label

The [label component](label/label.dx) counts Unicode scalars, checks a prefix and returns the first scalar as text.
Its `inspect` export accepts arbitrary bytes and reports the offset of malformed UTF-8.
The [walkthrough](../wit/README.md#label) shows how to pass UTF-8 in both directions through a single memory page.

## Replay

The [replay command](replay/main.dx) advances 257 independent points in the [motion package](../pkg/physics/motion.dx) at 64 ticks per second.
Run from the checkout root with the self-hosted compiler.

```sh
(cd app/replay && ../../dx run --workspace ../.. --target replay --ticks 256)
```

The command prints `(replay (ticks "256") (checksum "1696810863"))`.
Changing the tick count changes the state before the command hashes the bit patterns of all four fields in input order.
The last vector contains a single active lane.
The [tests](../pkg/physics/motion.test.dx) also cover two and three active lanes and compare each tick with scalar arithmetic.

This example models gravity and a bounce when a point crosses the floor.
Points pass through one another and the model has no rotation, friction or resting contacts.
