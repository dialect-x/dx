# Creating, listing and walking directories

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

## Creating directories

Run a script with `dx run --write-dir DIR script.dx` to create directories inside an existing grant.
Use `(cli/create-directory "reports")` to create one directory.
The parent must exist and the final name must be unused.
Use `(cli/ensure-directory "reports/2026/daily")` to create missing directories and accept existing directories.
Both calls return `(result/T unit/T i32/T)` with a WASI error number on failure.
The `create-directory-at` and `ensure-directory-at` variants take a directory descriptor first.

`ensure-directory` ignores repeated separators and dot components.
It rejects an empty path, absolute paths, NUL bytes and parent steps before creating anything.
It checks each existing component without following its final symlink.
If a later step fails, earlier directories remain in place.

## Renaming files and directories

Use `(cli/rename "work/report" "saved/report")` under a write grant or pass a directory descriptor first with `cli/rename-at`.
Both paths are relative to the same grant and their parents must exist.
The destination is the exact new path, even when it names a directory.
The host may replace an existing file or empty directory.
A nonempty destination directory causes an error and leaves the source in place.
The result is `(result/T unit/T i32/T)` with a WASI error number on failure.

## Removing entries and creating symbolic links

Use a write grant for these operations.
Each returns `(result/T unit/T i32/T)` with a WASI error number on failure.
The `-at` variants take the directory descriptor first.

| First grant | Explicit descriptor | Effect |
| --- | --- | --- |
| `(cli/unlink "notes")` | `(cli/unlink-at fd "notes")` | Removes a file or a symbolic link and leaves a link’s target intact. |
| `(cli/remove-directory "drafts")` | `(cli/remove-directory-at fd "drafts")` | Removes an empty directory and fails if it still has entries. |
| `(cli/symlink "./notes" "latest")` | `(cli/symlink-at fd "./notes" "latest")` | Creates the link `latest` with target text `./notes`. |

The target comes first and can name a file that does not exist yet.
A relative target is interpreted from the link’s parent when the link is followed.
Creating a link fails if the link path already exists.
Neither removal operation walks a directory tree.

## File identity and hard links

Use `(cli/inspect "notes")` or `(cli/inspect-at fd "notes")` for a snapshot of type `(result/T cli/FileInfo i32/T)`.
Pass `:follow true` to inspect the target of a final symlink.
The `kind` field uses `directory/Kind`.
Read `device`, `id`, `links` and byte `size` as unsigned 64-bit values.
The `accessed`, `modified` and `changed` fields preserve the host’s nanoseconds since the Unix epoch as `i64/T`.
The last field records a status change, including a change to the link count.

Use `(cli/same-file a b)` to compare the device and file identifiers of two observations in one runtime.
A runtime may virtualize identifiers and a filesystem may reuse an identifier after deletion.
Use `(cli/hardlink "notes" "alias")` or `(cli/hardlink-at source-fd "notes" target-fd "alias")` to add a name for the same entry.
A final source symlink is linked directly.
The destination must be unused and both directories must permit the operation on the same filesystem.
The result is `(result/T unit/T i32/T)` with the host error number on failure.

## Listing directories

`(cli/read-directory path)` returns `(result/T (array/T directory/Entry) directory/Error)`.
Use `"."` for the granted root.
Use `(cli/read-directory-at descriptor path)` to list entries relative to another granted WASI directory.
Each entry has a UTF-8 `name` and a `kind` of `Directory`, `File`, `Symlink` or `(Other code)`.
The array preserves host order and includes hidden entries except `.` and `..`.
The open requests a directory without following its final symlink.
The descriptor closes after reading, including on failure.
A read error takes precedence over a close error.

Use `(cli/path-kind-at descriptor path)` to inspect a single path without opening its contents.
It returns `(result/T directory/Kind i32/T)` with the host’s file type or WASI error number.
A final symlink gives `Symlink` by default.
Pass `:follow true` to inspect its target.
For a raw WASI file type byte, `directory/kind` decodes the same three kinds and preserves every other code in `Other`.

The [example](../../../../../tests/fixtures/cli/list-directory.dx) sorts by name for display.
On Linux x86-64 run it from the repository root with `./dx run --read-dir . tests/fixtures/cli/list-directory.dx std`.
For a portable module, build with `./dx build tests/fixtures/cli/list-directory.dx -o list.wasm` and supply the directory when launching, for example `wasmtime run --dir std::. list.wasm`.

`(directory/decode-page data capacity cookie)` is pure.
Supply the bytes actually read, the requested capacity and the starting cookie (initially zero).
Consume the page’s complete `entries` before matching `next`.
`Done` ends the listing.
`(More cookie)` requests another read at the supplied opaque i64 cookie.
`(Grow needed)` retries at the original cookie with a larger buffer.
A full page can split any part of a [WASI Preview 1 directory record](https://github.com/WebAssembly/wasi-libc/blob/main/libc-bottom-half/headers/public/wasi/wasip1.h).
The first read uses the 65,520 bytes available after the header in the initial memory page.
This reduces retries on hosts that scan earlier names again to resume a listing.
The adapter limits a single record including its header to 1 MiB.

Match `(Io errno)` for host failures, `(Malformed offset)` for invalid records, `(InvalidUtf8 offset)` for invalid names and `TooLarge` for excessive record lengths.
Offsets count bytes from the beginning of the failing page.

## Walking a directory

`(directory/walk root cli/read-directory)` returns a lazy `(iter/T directory/Step)` over descendants.
The first pull lists the root.
Each visited directory is sorted by name without modifying the reader’s array.
Entries appear in depth-first order, with directories before children.
A visit has `path`, `name` and `kind` fields.
Paths include the supplied root except for `"."`, which yields names without a leading `./`.

```dx
(import std/cli)
(import std/directory)
(import std/iter)
(import std/text)

(fn visible [(visit directory/Visit)] bool/T
  (! (text/starts-with (get visit name) ".")))

(fn main [] unit/T
  (let items (directory/walk "." cli/read-directory :descend visible)
    (iter/for-each items (lambda [step]
      (match step
        ((Ok visit) (cli/println (get visit path)))
        ((Err error) (cli/eprintln (text/format "Cannot list " (get error path)))))))))
```

The optional `:descend` predicate runs for each child directory only when another item is requested.
Returning false skips its children.
The directory itself has already been yielded.
To hide entries from output too, use `iter/filter` as in [find-files](../../../../../tools/find-files.dx).
Symlinks are yielded without descent.
Use `iter/take` or `iter/find` to stop before opening later directories.

Each failed listing produces one `Err` containing `path` and the original `cause`.
Pull again to continue with siblings.
A root failure ends the walk after the error.
Inject a `directory/Reader` for virtual trees and tests.
It takes a path and returns the same result as `cli/read-directory` with entry names that are single path components.
Use `(directory/read-files steps read :select predicate)` to process regular files as you pull the stream.
The optional predicate receives a `directory/Visit` and the reader receives its path.
The reader returns `(result/T A E)` and each `(directory/Read A E)` pairs the path with a result.
Match `(Err (Listing cause))` for a directory error or `(Err (Reading cause))` for a reader error.
Both errors leave later siblings available.
The traversal skips symlink entries.
For host reads, also pass `:follow false` to `cli/read-file-text` to reject a final component replaced by a symlink after listing.

```dx
(import std/array)
(import std/directory :as dir)
(import std/iter)
(import std/json)
(import std/result)

(fn entries [(path text/T)] (result/T (array/T dir/Entry) dir/Error)
  (variant _ Ok (array/literal dir/Entry
    (new dir/Entry "b.json" (variant _ File))
    (new dir/Entry "a.json" (variant _ File)))))

(fn read [(path text/T)] (result/T i32/T json/ReadError)
  ((json/read-as i32/T) (match path ("a.json" "null") (_ "42"))))

(test "a bad file leaves its sibling available"
  (let rows (dir/read-files (dir/walk "." entries) read)
    (match (array/of-iter rows)
      ((:array
        {path "a.json" result (Err (Reading (Decode (UnexpectedKind (Number) (Null)))))}
        {path "b.json" result (Ok 42)}) true)
      (_ false))))
```

See [check-directory](https://github.com/dialect-x/app/blob/main/app/check-directory.dx) for typed validation with a real directory grant.
The [walk tests](../../../../../tests/directory-walk.test.dx) count reads and pruning decisions.
