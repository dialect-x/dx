# Fault injection

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

Use these checks for launchers, native hosts and commands that write files or listings.
In one review of this repository they exposed four defects, while comparing the standard library, formatter and compiler with independent results on generated inputs exposed none.
Start here when a change touches the boundary with the operating system and use generated inputs for pure dX code.

## Choose a fault

| Question | Fault |
| --- | --- |
| Does a command report output it could not write? | Redirect stdout to `/dev/full` on Linux and expect a failing status with a diagnostic. |
| Does a listing stay quiet when its reader stops? | Close the reading end of a pipe before starting the command, as in the [search checks](../../../../../tests/commands/search.sh). |
| Does a failed write preserve the original file? | Fill a private filesystem, as shown below. |
| Does a command need a writable home? | Set `HOME` and `XDG_CACHE_HOME` to paths that cannot be created. |
| Does a command wait on a special file? | Pass a named pipe as each output path and run the command under `timeout`, as in the [build checks](../../../../../tests/commands/checkout-build.sh). |
| Does a worker exit if it misses EOF? | macOS can leave a reader blocked after the last writer closes a named pipe. Withhold the first EOF with a relay as in the [evaluator check](../../../../../tests/commands/eval-prompt.sh). |
| Can other users read the result? | Run under `umask 027` and compare the mode of each new file across every route that writes it. |
| Does a tool depend on how a path is spelled? | Run its existing tests in an [unusual directory](#rename-the-test-directory). |
| Does a Bash script find its own files? | Export `CDPATH=.` and start it through a relative path such as `tools/check-docs.sh`, since an absolute path or a leading `./` hides the problem. |
| Does one bad neighbor break a whole directory? | Put an unreadable directory, a dangling link, a named pipe and a file with invalid UTF-8 beside a valid module. Query the valid module through the command line and the language server. |
| Does a host handle a rare system call error? | Preload a library that returns the error once and then calls the real function. |

Try every command that shares the boundary before fixing the first failure.
A command that prints nothing for the chosen input passes the `/dev/full` check without writing, so compare its normal output first.

On Wasmtime 48 a closed pipe reaches a guest as `EIO` (29) and a full device as `ENOSPC` (51).
Treat only the closed pipe as an early reader because a command that ignores every write error reports success for lost output.

Copying a private cached file with `cp` carries its mode to a new output, so a cached build and an uncached one can differ.
Cover a new file separately from a replacement, which keeps the permissions of the existing file.

## Rename the test directory

An existing suite becomes a path check when its temporary directory has an unusual name.

```sh
odd=$(mktemp -d)/"t [a-b]* \$x 'q' (1)@ é & ;"
mkdir -- "$odd"
TMPDIR=$odd tests/commands.sh new-project select launcher
```

The standalone language server passed every test in a folder named `dx lsp-` and failed 42 of 55 in `dx lsp@(1)-`.
Clients may leave characters such as `@` unescaped in a file URI while a URI library escapes them, so compare both spellings whenever a path becomes a URI.

Run the same groups in an ordinary directory first to separate existing failures.
Leave double quotes and percent escapes such as `%20` out of the name.
Some tests write the path into expected JSON or a module URL without escaping it and fail even when the command is correct.

## Block a directory

Cover a missing parent, a regular file in the path, an existing read-only directory and a dangling symbolic link.
In Bash `-e` is false for a dangling link, so test `-L` as well before concluding that a path is free.
When the launcher passes a choice to another script, export it and start that script directly in the test.
Sourced helpers see the launcher's arrays, while a script in its own process sees only the environment.

## Fill a private filesystem

On Linux with unprivileged user namespaces, mount a small filesystem that disappears with the process.

```sh
(
  set -eu
  full=$(mktemp -d "${TMPDIR:-/tmp}/dx-full.XXXXXXXX")
  trap 'rmdir -- "$full"' EXIT
  unshare -rm bash -euc '
    mount -t tmpfs -o size=64k tmpfs "$1"
    cp source.dx "$1/source.dx"
    dd if=/dev/zero of="$1/fill" bs=4096 count=16 || :
    status=0
    ./dx fmt "$1/source.dx" || status=$?
    test "$status" = 1
    cmp source.dx "$1/source.dx"
  ' bash "$full"
)
```

Choose a source whose revision needs at least one more page because a shorter addition can still fit in the last page of the file.
Keep `TMPDIR` outside the small filesystem so staging succeeds and the final write fails.
Repeat for each [write path](../../../../../docs/spec/formatting.md), including larger batches and the native build host, because each can publish files differently.
If `unshare -rm true` fails, exercise the recovery path in a Bash subshell with `trap '' XFSZ` and a soft file size limit such as `ulimit -S -f 64`.
Choose an input below the limit whose formatted output exceeds it and restore the original soft limit in a private Wasmtime wrapper so staging can finish.
Require the destination write diagnostic and compare the original bytes.
This checks a partial write with `EFBIG`, so retain the separate full filesystem check for `ENOSPC`.

## Preload a failing call

`LD_PRELOAD` splits its value at spaces and the loader ignores an entry it cannot open.
Change to the directory that holds the library and preload it by a relative path such as `./fault.so`.
Assert that the fault occurred, for example by checking that the peer saw its connection close, because a library that never loaded leaves the ordinary path running.

## Check the negative control

Run the new case on the original implementation and read its failure message.
A setup error can produce the expected failing status for the wrong reason.
For example, under `set -C` a second redirection to an existing log fails before the command starts.
Then run the unchanged case with the fix.
