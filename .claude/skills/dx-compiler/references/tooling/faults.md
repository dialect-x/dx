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
| Does a host handle a rare system call error? | Preload a library that returns the error once and then calls the real function. |

Try every command that shares the boundary before fixing the first failure.
A command that prints nothing for the chosen input passes the `/dev/full` check without writing, so compare its normal output first.

On Wasmtime 48 a closed pipe reaches a guest as `EIO` (29) and a full device as `ENOSPC` (51).
Treat only the closed pipe as an early reader because a command that ignores every write error reports success for lost output.

## Block a directory

Cover a missing parent, a regular file in the path, an existing read-only directory and a dangling symbolic link.
In Bash `-e` is false for a dangling link, so test `-L` as well before concluding that a path is free.
When the launcher passes a choice to another script, export it and start that script directly in the test.
Sourced helpers see the launcher's arrays, while a script in its own process sees only the environment.

## Fill a private filesystem

On Linux with unprivileged user namespaces, mount a small filesystem that disappears with the process.

```sh
unshare -rm bash -euc '
  mkdir full
  mount -t tmpfs -o size=64k tmpfs full
  cp source.dx full/source.dx
  cat /dev/zero > full/fill || :
  status=0
  ./dx fmt full/source.dx || status=$?
  echo "status $status"
  cmp source.dx full/source.dx
'
```

Choose a source whose revision needs at least one more page because a shorter addition can still fit in the last page of the file.
Keep `TMPDIR` outside the small filesystem so staging succeeds and the final write fails.
Repeat for each [write path](../../../../../docs/spec/formatting.md), including larger batches and the native build host, because each can publish files differently.
Skip the case where `unshare -rm true` fails.

## Preload a failing call

`LD_PRELOAD` splits its value at spaces and the loader ignores an entry it cannot open.
Change to the directory that holds the library and preload it by a relative path such as `./fault.so`.
Assert that the fault occurred, for example by checking that the peer saw its connection close, because a library that never loaded leaves the ordinary path running.

## Check the negative control

Run the new case on the original implementation and read its failure message.
A setup error can produce the expected failing status for the wrong reason.
For example, under `set -C` a second redirection to an existing log fails before the command starts.
Then run the unchanged case with the fix.
