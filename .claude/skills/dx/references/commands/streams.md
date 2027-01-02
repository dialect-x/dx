# Arguments, streams and file access

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

`(cli/stdin-chunks)` returns `(iter/T (result/T text/T cli/TextReadError))`.
`cli/TextReadError` names `(utf8/ReadError i32/T)`.
The [stream decoder](../standard-library/encoding.md#streaming-utf-8) also works with custom readers.
Construction performs no reads.
Each pull returns nonempty decoded text, reading again if a scalar straddles two reads.
EOF ends the cursor.
A malformed sequence yields its valid prefix first if present, then one `Err (InvalidUtf8 byte-offset)`.
The zero-based i64 offset counts bytes from the start of the stream, including when EOF cuts a scalar short.
A failed read yields `Err (Io errno)`.
The cursor stops after either error and leaves stdin open.
Use one cursor throughout a stream because it can hold pending bytes.

Use `cli/format-stdin-error` for errors from `cli/stdin-chunks`, `cli/stdin-lines` or `cli/read-stdin-text`.
File readers share the error type and need their own source label.
The [JSON Lines reader](../standard-library/decoding.md) can apply this formatter to just the input cause.

```dx
(import std/cli)
(import std/text)

(test "stdin diagnostics distinguish host errors from absolute byte offsets"
  (and
    (text/= (cli/format-stdin-error (variant _ Io 5)) "stdin error 5")
    (text/= (cli/format-stdin-error (variant _ InvalidUtf8 (i64/literal "4294967297")))
      "invalid UTF-8 at byte 4294967297")))
```

Read a whole UTF-8 file with `(cli/read-file-text path)` or stdin with `(cli/read-stdin-text)`.
When the host provides multiple WASI directories, use `(cli/read-file-text-at directory path)` with the corresponding descriptor.
Both file readers follow a final symlink by default.
Pass `:follow false` to reject one when reading an entry for replacement.
Intermediate directory links still depend on host resolution inside the grant.
Both return `(result/T text/T cli/TextReadError)`.
A successful read preserves every scalar, including a BOM, NUL and the original line terminators.
Match `(Io errno)` for I/O failures or `(InvalidUtf8 byte-offset)` for the first malformed sequence.
File reads use the directory grant and close the descriptor before returning.
A failed close replaces a successful read.
An earlier read or decoding error takes precedence.

## Editing terminal input

Use [`std/terminal`](../../../../../std/terminal.dx) for a command that needs an editable prompt while keeping stdin available for data.
Grant the controlling terminal explicitly with `dx run --allow-terminal greet.dx` or `dx build --allow-terminal greet.dx --format native -o greet`.
This lets the command read keys and write to the terminal even if stdin and stdout point elsewhere.
Only give that access to a command you trust.
See [native build tools](../../../../../docs/guide/scripts.md#native-build-tools) for host requirements.

Save this command as `greet.dx`.

```dx
(import std/cli)
(import std/result)
(import std/terminal)
(import std/text)

(fn greet [(input terminal/Input)] (result/T unit/T terminal/Error)
  (match (try/result (terminal/read-line input "Name> "))
    ((Eof) (variant _ Ok ()))
    ((Cancelled) (greet input))
    ((Text "") (greet input))
    ((Text name)
      (do
        (try/result (terminal/remember input name))
        (cli/println (text/format "Hello, " name "!"))
        (greet input)))))

(fn main [] unit/T
  (match (terminal/with-input greet :limit 256 :history 8)
    ((Ok _) ())
    ((Err (Denied)) (cli/eprintln "Pass --allow-terminal."))
    ((Err (Unavailable)) (cli/eprintln "No controlling terminal."))
    ((Err _) (cli/eprintln "Cannot read the terminal."))))
```

Enter a name and press Up to recall it.
Press Ctrl-C partway through a new name to discard the draft.
Up still recalls the first name.
Ctrl-D on an empty line ends the session.

`terminal/with-input` opens the foreground controlling terminal for one callback.
It closes the handle and discards pending input and history when the callback returns, including an error return.
A nested session reports `Busy`, a stale handle reports `Closed` and a background process gets `Background`.
An operating system failure carries its error number as `(Host code)`.

`terminal/read-line` restores the original terminal modes before returning `(Text line)`, `Cancelled`, `Eof` or an error.
The single-row display uses ANSI cursor controls and clips long lines without shortening the value.
It estimates two cells per non-ASCII character.
The arrow keys move by grapheme or browse history.
Backspace removes the preceding grapheme and Delete or Ctrl-D removes the following one.
Home and End jump to either edge.
Ctrl-U deletes to the start and Ctrl-K deletes to the end.
Returning past the newest history entry restores the unfinished draft.

The application chooses when to call `terminal/remember`.
To collect a multiline command, change the prompt on each continuation and join the lines with LF before remembering the complete text.
Up retrieves that text as one entry.
The display shows line feeds as `↵` and tabs as `⇥` while retaining the original characters.
The [interactive fixture](../../../../../tests/fixtures/cli/terminal.dx) demonstrates continuation and cancellation.

The default limit is 65,536 UTF-16 code units per line or remembered entry.
Set `:limit` from 1 through 65,536 and `:history` from 0 through 256.
History defaults to the last 64 entries and zero disables storage.
A prompt takes at most 512 UTF-16 units of plain text.
Invalid settings return `InvalidArgument` and exceeding the line limit returns `LineLimit`.
Invalid UTF-8 input, malformed UTF-16 in a supplied string and disallowed control characters in a prompt or remembered entry return `InvalidText`.
A failed read discards the draft and any remaining bytes of that input chunk.

## Read a file or stdin

Use `(cli/fold-input path initial step)` to process binary chunks with a typed consumer error.
Pass `"-"` for stdin or a path relative to the granted directory for a file.
Use `"./-"` for a file named `-`.
The callback receives the accumulator and up to 4096 bytes per step.
An empty input returns the initial value without calling the step.

A step returning `(result/T Acc E)` gives the fold type `(result/T Acc (cli/InputError E))`.
Match `(Io path code)` for an open, read or close failure or `(Consumer path cause)` for the first step error.
The file closes on success, error or exception and stdin stays open.
An earlier failure takes precedence over a close failure.
When `E` implements `text/Display`, `cli/or-exit` includes the file name and keeps the original message for stdin.
See the [session report](../../../../../docs/guide/session-report.md#rebuild-after-disconnecting) for a binary parser that can reject a chunk.

For a pull parser, use `(cli/with-input path use)` and consume the input inside the callback.
The supplied `cli/Reader` takes no arguments and returns `(result/T byte-array/T i32/T)`.
An empty array marks EOF.
The [JSON filters](../../../../../examples/shared/json-input.dx) pass this reader to `utf8/read-chunks`.
They can stop after a decoding error without reading the rest of the file.
In `with-input`, `Io` covers opening and closing, while `Consumer` carries any callback error, including a read failure the callback returns.
An escaped file reader returns error 8 after the callback ends.

Use `(cli/fold-stdin initial step)` to process binary stdin in chunks.
Each successful step supplies the accumulator for the next chunk.
EOF returns the last accumulator, including the initial value for empty input.
A read or step error stops the fold immediately and leaves stdin open.

Use `(cli/stdin-lines)` for a lazy cursor of `(result/T text/T cli/TextReadError)`.
It reads on demand and leaves stdin open.
A CR completes the current line immediately.
The next pull skips a following LF, even across a read boundary.
A clean EOF delivers a final unterminated line.
On a read or UTF-8 failure, completed lines remain available, the partial line is discarded and the cursor yields one error before stopping.

Use `(cli/file-lines file)` for the same line and error rules starting at the current position of an open `cli/File`.
The iterator borrows the file and can read ahead by a chunk.
Consume it inside `cli/with-open-read` and avoid other reads on that file while the iterator is active.
A read after closing the file yields `Io 8` even if the host has reused the descriptor.
The [paste command](../../../../../tests/fixtures/cli/paste.dx) uses two line cursors with `iter/try-zip-longest` to preserve unmatched lines.

Use `(cli/fold-stdin-lines initial step)` to process UTF-8 lines.
The callback receives the accumulator and one line without its LF, CRLF or CR terminator.
Empty input returns the initial value.
A final unterminated line is delivered at EOF.
A line may span many reads.
The fold stores fragments of the current line and joins them when the line ends.

A step returning `(result/T Acc E)` gives the fold result type `(result/T Acc (cli/LineError E))`.
Match `(Io errno)`, `(InvalidUtf8 byte-offset)` or `(Consumer error)`.
The offset is a zero-based i64 from the start of the fold.
Completed lines reach the consumer before a later decoding error, even in the same read.
A consumer error takes precedence over any pending error and prevents further reads.
The decoder may already have processed more bytes from the current read.

At the command boundary, use `(cli/or-exit (cli/fold-stdin-lines initial step))` when the consumer error implements `text/Display`.
It returns the final accumulator on success.
On failure it writes one diagnostic line to stderr and exits with status 1.
The diagnostic keeps the consumer's message, the invalid UTF-8 byte offset or the host code in `input error CODE`.
The [integer reader](../../../../../tests/fixtures/cli/read-integers.dx) formats a typed error with the offending word, line and column.
Propagate errors through callbacks and finish cleanup before calling `cli/or-exit`.

Use `(cli/fold-file-lines path initial step)` for a file under a granted directory.
It has the same UTF-8 and line-ending rules as stdin.
The file closes after the fold, including on a consumer exception.
A failed open skips the consumer.
An open, read or close failure carries the WASI errno in `Io`.
A close failure takes precedence only when the fold succeeded.

Grant one directory with `--read-dir DIR` for read-only access or `--write-dir DIR` for read and write access.
Place the grant before the entry file in `dx run` or a native build.
The embedded Linux x86-64 host preopens DIR as guest `.` with the selected permissions.
Relative host paths resolve from the process working directory.
The default guest has no directory.

Read a complete binary file with `(cli/read-file-bytes path limit)` or `(cli/read-file-bytes-at directory path limit)`.
Use `(cli/read-stdin-bytes limit)` for standard input.
The limit is inclusive and a negative limit fails before opening a file or reading stdin.
A whole-stream read combines short reads in the existing scratch page.
If stdin exceeds the limit, the reader consumes one extra byte and leaves the rest of the stream unread.
These calls return `(result/T byte-array/T cli/ByteReadError)` with `InputLimit` for a size violation or `(Io errno)` for a host failure.
Set `:follow false` on a file read to reject a final symlink.
For hashes and packaged assets, test a file larger than 4,096 bytes and compare the final bytes.

Read a file header with `(cli/read-file-range "image.png" (i64/from-i32 0) 8)`.
Use `(cli/read-file-range-at directory path offset count)` to select a directory grant.
Both calls return `(result/T byte-array/T i32/T)` and accept `:follow false` to reject a final symlink.
The offset is a zero-based `i64` byte position and the count is an `i32` maximum.
The reader uses WASI `fd_pread` to skip the prefix and retries short reads until it has the requested bytes or reaches EOF.
It returns fewer bytes at EOF, including an empty array for a range starting past the end.
A count of zero still opens and closes the file without reading it.
A negative offset or count fails with errno 28 and a last byte beyond the signed 64-bit range fails with errno 61 before opening the file.
The first open, read or close error returns its WASI errno.

Use `(cli/file-equals-at directory path bytes)` for a single exact comparison.
For repeated comparisons, save `(cli/file-content bytes)` once and pass the result to `(cli/file-matches-at directory path saved)`.
The saved contents are independent of later mutations to the byte array.
Saved file comparisons use Wasm SIMD for complete 16-byte blocks and check partial blocks byte by byte.
Both comparisons return `(result/T bool/T i32/T)` and accept `:follow false` to reject a final symlink.

Use `(cli/read-file-snapshot-at directory path)` to read UTF-8 text and save the original bytes from the same descriptor.
It returns `(result/T cli/FileSnapshot cli/TextReadError)` and accepts `:follow false`.
On success, read `(get snapshot text)` and pass `(get snapshot saved)` to `cli/file-matches-at`.
The comparison distinguishes a BOM, line endings and composed or decomposed spellings.

`(cli/open-read "relative/path")` returns `(result/T cli/File i32/T)`.
`cli/read-file` reads up to 4,096 bytes, with an empty successful chunk at EOF.
`cli/close-file` releases the descriptor.
Errors carry a WASI errno, including a bad-descriptor error when reusing a closed handle.

Use `(cli/write-file path bytes)` to create or truncate a file under a writable grant.
Use `(cli/overwrite-file-at directory path bytes)` to truncate an existing file in place under a specific grant.
It rejects a missing file or final symbolic link and preserves hard links.
A failed write can leave a partial file.
It returns `(result/T unit/T i32/T)` and handles short writes.
Empty input creates an empty file.
The file closes before the call returns.
A write error takes precedence over a close error.
A failure after opening can leave a truncated or partially written file.

Use `(cli/replace-file path bytes)` to stage a complete buffer in a trusted writable directory with no competing writers.
It returns `(result/T unit/T cli/ReplaceError)`.
Use `text/of` to display the failed step and error code, including a secondary cleanup failure.
It creates `path.dx-stage` exclusively and writes all bytes before closing and renaming that sibling over `path`.
The rename can create a missing destination or replace an existing directory entry, including a final symlink.
The [replace example](../../../../../tests/fixtures/cli/replace.dx) first reads an existing file with `:follow false` and skips an unchanged result.

- `Create` reports a staging open failure and leaves any existing sibling untouched.
- `Save` reports a write or close failure, preferring the write error when both fail.
- `Rename` reports a failed commit.
- `Cleanup` carries the original error and the errno from failing to remove the stage.

A successful same-directory rename on a local Linux filesystem changes the visible entry in one operation.
Existing open handles and other hard links retain the old file.
The new file inherits creation defaults, including the host umask.
Permissions, ownership, ACLs and other metadata from the old file are not copied.
Use a private directory and a restrictive umask for sensitive input.
There is no lock or check for concurrent changes between reading and renaming.
Another writer could change the destination or substitute a different staging entry.
There is no file or directory sync for crash durability.
An interrupted process can leave a sibling behind.
Inspect it before removing it or retrying.

## Publish a stream after success

Use `(cli/with-replacement path callback)` for the same sibling rename when the data arrives in pieces.
The callback borrows a `cli/Writer` and returns `(result/T Item E)`.
Return any input or output error from the callback so the writer closes and the partial file is discarded.
Call `cli/or-exit` only after the scope returns.
Calling `cli/exit` inside it bypasses cleanup.

```dx
(import std/cli)
(import std/result)
(import std/text)

; Writes both lines or leaves the previous report intact.
(fn main [] unit/T
  (cli/or-exit (cli/with-replacement "report.csv" (lambda [(out cli/Writer)] (result/T unit/T text/T)
    (do
      (try/result (cli/write-line out "name,total") :map-error (lambda [e] (text/format "header error " e)))
      (result/map-error (cli/write-line out "Ada,42") (lambda [e] (text/format "row error " e))))))))
```

`cli/write-line` writes a display value as UTF-8 followed by LF and retries short writes.
Use `cli/write-chunk` for raw bytes.
Both return a result with an integer error code and also work with `(cli/stdout)`.

On success the callback's value becomes available after the rename.
A failure returns `(cli/OutputError E)`.
`Io` carries a `cli/ReplaceError` for creation, close or rename.
`Consumer` preserves the callback's error even if closing also failed.
`Cleanup` retains both the callback error and the error code from removing the sibling.
An exception closes the writer and attempts removal before propagating the original exception.
Keep the path returned by `(cli/replacement-stage path)` out of the inputs while the writer is open.

## Stream to an open file

Use `(cli/with-open-write path callback)` to create or truncate a file once and pass a `cli/Writer` to the callback.
Call `(cli/write-chunk writer bytes)` for each chunk in order.
An empty chunk succeeds while the writer is open.
The callback returns `(result/T Item i32/T)` and follows the same cleanup and error rules as a scoped read.
A writer retained past the callback returns WASI error 8 on any write.

Use `(cli/with-create-new path callback)` to reserve a new destination in a single exclusive open.
If the path already exists, it returns WASI error 20, preserves the file and skips the callback.
After creation the writer follows the same cleanup rules as `cli/with-open-write`.
A callback error can leave a partially written new file.

Use `(cli/with-open-read path callback)` to scope an open file to a callback.
For example, `(cli/with-open-read path cli/read-file)` reads one chunk and closes the file.
The callback returns `(result/T Item i32/T)`.
An open error skips the callback.
A callback error takes precedence over a close error, and a thrown dX exception is rethrown after cleanup.
A close error replaces a successful result.
A callback may close the file early.
All aliases refer to the same handle and observe it as closed when the scope exits.
Wasm traps and process exit terminate execution outside this exception-handling protocol.

For chunk-by-chunk processing, use `(cli/fold-file path initial step)`.
Each successful nonempty read calls `step` with the current accumulator and the bytes.
EOF returns the accumulator, including the initial value for an empty file.
A read or callback error stops the fold immediately.
The file follows the same cleanup rules as `cli/with-open-read`.

Read a granted environment variable with `(cli/env "NAME")`.
The result is `(option/T text/T)`: `None` means absent and `Some ""` means present with an empty value.
Use `./dx run --env NAME FILE` to forward one host variable.
Repeat the flag for additional names.
Arguments after FILE belong to the script.
For packaged programs, `./dx build --env NAME FILE --format native` embeds the allowed names and looks up their values each time the executable starts.
For portable modules, pass `--env NAME` to Wasmtime at launch.
Grants accept conventional ASCII environment identifiers.

Use `(cli/read-bytes)` for one synchronous stdin read of up to 4,096 bytes.
It returns `(result/T byte-array/T i32/T)`.
An empty successful chunk marks EOF.
A nonempty chunk can be short.
An error carries the WASI errno.
Each successful read returns its own byte buffer.
`(cli/write-bytes chunk)` writes the bytes to stdout and retries partial writes.
Use `(cli/write-chunk (cli/stdout) chunk)` to handle a write error instead of exiting.
The borrowed writer remains available across writes and never closes stdout.
A UTF-8 sequence can straddle reads.

## Decoding UTF-8 chunks

Create a `utf8/Decoder` with `(utf8/decoder)`.
Feed chunks in order with `(utf8/decode-chunk decoder bytes)`.
This returns `(result/T text/T utf8/ChunkError)`.
A successful call yields the available text and retains up to three trailing bytes for the next chunk.
Empty chunks are allowed.
On failure, `(get error offset)` is the absolute zero-based i64 byte offset of the first malformed sequence.
`(get error prefix)` holds the valid text decoded during this call before that sequence.
Further feeds return the same offset with an empty prefix.
At EOF, `(utf8/finish decoder)` returns `(result/T unit/T i64/T)` and reports the same offset or the start of an incomplete scalar.
