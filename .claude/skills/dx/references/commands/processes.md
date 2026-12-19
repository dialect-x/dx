# Loopback TCP, child processes and captured output

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

The Linux x86-64 embedded command host supports [bounded TCP exchanges](../standard-library/tcp.md) through `std/tcp`.
The [server](../../../../../app/serve.dx) and [client](../../../../../app/request.dx) use the [JSON-RPC codec](../standard-library/jsonrpc.md).
Each peer sends one document and closes its write side.
Start the server in one terminal and run the client in another after the readiness message.

```sh
./dx run --allow-listen 127.0.0.1:9000 app/serve.dx 9000 --timeout 30000
./dx run --allow-connect 127.0.0.1:9000 app/request.dx 9000 hello
```

Place grants before the source name.
Each direction accepts at most one exact `127.0.0.1:PORT` with a decimal port from 1 through 65535 without leading zeros.
An absent or mismatched grant returns `Denied` before socket creation.
The host never resolves names.
A program that needs both operations must receive both grants.
A connection grant permits repeated exchanges with any service occupying that port.
A listener accepts local clients without authenticating them.

Native packaging embeds the grants on the recipient’s machine.

```sh
./dx build --allow-listen 127.0.0.1:9000 app/serve.dx --format native -o server
./dx build --allow-connect 127.0.0.1:9000 app/request.dx --format native -o request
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
The Linux host maps ECONNRESET, EPIPE, ENOTCONN and ECONNABORTED to this code.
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

`process/shell` invokes `/bin/sh -c SCRIPT dx ARG...`.
Supply data through positional parameters such as `"$1"` or `"$@"` and keep it out of the script string.
See [shell.dx](../../../../../app/shell.dx).
Empty arguments are preserved.
Embedded NUL characters and malformed text are rejected.
The adapter caps the full argument vector at 4,096 strings and 1 MiB of UTF-8 including terminators.
The OS can impose smaller limits.

**Use these grants only with trusted scripts and executables.**
A child runs with host user privileges, independently of the Wasm directory grants.
An executable may open other files or start more processes.
In particular, `--allow-run /bin/sh` permits arbitrary shell commands.
When building with `--format native`, the allowed paths are embedded in the binary and apply on the recipient's machine.

The first implementation uses the Linux x86-64 embedded host with the Wasmtime C SDK and glibc's `posix_spawn_file_actions_addclosefrom_np`.
Even a denied call needs that host.
Portable modules import `dx_process_v1.run(size, limit)` and export `dx_process_memory`.
Ordinary WASI Preview 1 runtimes need an additional adapter for this import.
Portable builds reject embedded grants.
The host reads a NUL-terminated sequence of program and arguments from byte zero, checks the path against the grants and closes nonstandard descriptors for the child.

## Capturing stdout

Use `(process/capture program arguments limit)` or `(process/capture-shell script arguments limit)` with the same grants as above.
The result is `(result/T process/Output process/Error)`.
Read `(get out stdout)` as exact bytes and `(get out status)` for exit or signal status.
Nonzero exits preserve output.
Stdin and stderr remain inherited.

The inclusive byte limit ranges from 0 through 2147483643.
Choose a small bound because the guest reserves space up front.
One byte over the limit produces `(Err (OutputLimit))` and discards the output.
The host drains the pipe before waiting and kills and reaps the direct child on overflow.
There is no timeout.
A descendant holding stdout open can delay completion.

The host takes limit -1 for inherited stdout.
For capture it reuses argument memory for a little-endian four-byte length followed by the payload.
See [capture.dx](../../../../../app/capture.dx) for a complete command.
