# Formatting and delimiter repair

[Specification](../../spec.md) · [Reader and developer tools](index.md#reader-and-developer-tools) · [Glossary](../glossary.md)

Delimiter repair, `dx fmt` and the repository formatting check use [std/formatter](../../.claude/skills/dx/references/standard-library/source.md#source-formatting).
A checkout builds the cached Wasm editing module with `lib/dx.wasm` by default.
An installation uses `lib/preview.wasm` for `dx fix` previews of stdin and regular files, `dx fmt -` and `dx fmt --check` on stdin or lists of regular files.
The launcher can use this command for `.dx` and `.md` files, `lib.dx` manifests, `.sexp` files and [extensionless scripts](launcher.md#loose-scripts) beginning with `#!`.
Use `dx fmt --check DIR` to check a directory tree without Node.
The [walker](../../tools/repository-path.dx) includes regular `.dx` and Markdown files, including hidden files.
It skips symlinks, `_build`, `node_modules` and hidden directories except `.claude`.
Each directory has a separate WASI grant and the formatter receives explicitly named files through stdin.
Checks report all problems in argument order and leave the sources untouched.
Use `dx fmt DIR...` to write changes in one or more directory trees.
Write mode takes directories separately from explicit files so it never needs to grant access to their siblings.
The formatter validates every source and rechecks the contents of each changed file before the first write.
It overwrites existing files in place, preserving executable permissions and hard links.
It rejects final symlinks.
After a failed directory write, the formatter checks whether the same file still holds a strict byte prefix of the revision.
If that prefix differs from the saved source, it tries to restore the original bytes and reports the outcome.
It leaves a complete revision or unrelated content alone.
Concurrent changes after validation and failures during restoration can still leave a file changed.
The combined repository checker also enforces dX file naming conventions.
Use `tools/check-docs.sh --source` to check formatting before public documentation in one [dX command](../../support/check-source.dx) built by the checkout compiler.
When a Linux check combines multiple files in one stream, the launcher supplies a byte boundary for each source.
The command verifies the last boundary against the complete stream before reporting any errors.
For more than 16 files on Linux amd64 the optional native host reads NUL-separated paths and prefixes each regular file with a four-byte little-endian length.
The formatter accepts up to 8 MiB including the lengths and checks that every requested file has exactly one complete frame.
An incomplete or oversized stream falls back to groups of up to 64 files totaling at most 512 KiB each.
The same groups work without the native host.
An individual file over 512 KiB or containing a NUL can be checked separately between groups.
With Wasmtime the same dX command checks explicitly named files of any extension, including lists with missing paths.
Only Markdown filenames select the Markdown reader.
Diagnostics retain the original order and a later clean file cannot cancel an earlier failure.
`dx fmt` requires Wasmtime and reports a missing runtime before reading stdin or editing files.
An explicit `--compiler FILE.wasm` selects the editing module built with that compiler.
With Wasmtime, the launcher builds this module once before reading stdin or checking any named inputs.
Stdin uses the diagnostic label `<stdin>` and each named file keeps its original spelling.
[`std/markdown`](../../std/markdown.dx) locates the closed fences that [`formatter/format-examples`](../../std/formatter.dx) can edit.
A `.md` extension selects Markdown formatting regardless of case.
Stdin and delimiter repair always use the dX reader.
On Linux the launcher can stage changes to regular dX and Markdown files without granting the formatter access to their directories.
On Linux amd64 with the native build host, multi-file writes use one stream of up to 8 MiB including four bytes per path.
An explicit compiler uses the same batch writer for one or more regular files on Linux.
Without that host, Bash 4.4 or newer can combine two to sixteen files of at most 64 KiB each and 256 KiB in total.
The formatter holds each revision until every file has passed.
It writes changed bytes to stdout and one status per input followed by a completion marker to stderr.
The launcher validates all byte counts and rechecks every source before publishing the first change.
The native host holds open descriptors from capture through publication and rejects changed bytes or replaced files before writing.
It opens every changed destination through its original descriptor and writes each repeated spelling once.
The check cannot prevent concurrent edits after validation or roll back earlier writes if a later write fails.
A failed write retries the full revision through that descriptor.
If the retry also fails, for example on a full disk, the formatter tries to restore the saved source, reports whether it succeeded and exits with status 1.
Earlier successful writes in the batch remain in place.
`dx recover` uses the same formatter for whole modules and named selections before writing source to stdout.
The `std/wasm` declaration functions keep their compact output.
`dx fmt` checks every input before writing changes.

When a batch cannot use the Linux fast paths, the launcher saves each source and revision in a private temporary directory.
It sends one snapshot at a time to the same dX preview module and verifies the reported byte count.
It compares every snapshot with the current file before the first write.
Explicitly named symbolic links update their targets in place.
On Linux the launcher rechecks each open destination before writing through its descriptor.

[Batch formatting](../../.claude/skills/dx/references/commands/check.md) handles mixed source and Markdown inputs in argument order.
The [formatter checks](../../tests/format-errors.sh) cover failed batches and the [packaged launcher](../../tests/launcher.mjs) accepts paths containing spaces.

[Delimiter repair](../../.claude/skills/dx/references/commands/patch.md#repairing-missing-closers) shares the dX formatter’s scanner and preserves every original character.
The [repair command](../../tools/repair.dx) runs inside the bundled preview module and can also build independently with a selected compiler.
This lets `dx fix` preview a repair to the preview module itself with Node blocked.
The reader checks both the original and the proposed source.
Validation keeps each unmatched opener’s UTF-16 offset so a missing or unexpected closer can be diagnosed in one pass.
A keyword inside braces can depend on the enclosing form, so ambiguous shorthand still goes through the full parser.
`dx fix --edits FILE` and `dx fix --edits -` list only validated insertions at their original one-based lines and Unicode scalar columns.
The full preview, the list and `--write` use the same scanner and original source offsets.
An invalid proposal produces a diagnostic without a partial list.
A readable source produces an empty list.

[`dx fix --suggest-import`](../guide/inspection.md#find-a-missing-import) checks a complete caller without publishing edits.
For a [qualified call](editor-reuse.md#missing-imports) at the first error in the entry, the compiler reads the token directly from the failed check.
For each candidate module it checks a fresh revision and reports the selected public function with its written signature and documentation.
The terminal escapes control characters in suggestions.
The JSON form retains the documentation in a string.
A valid file needs no import.
An error in another file or an error that persists under every candidate keeps the original diagnostic.

[`dx fix --import MODULE`](../../.claude/skills/dx/references/commands/patch.md#add-a-checked-import) plans a single file-level insertion with [`std/import-edit`](../../std/import-edit.dx).
This mode requires a complete source and checks the entire revision with the compiler before printing or writing it.
It checks an existing binding too, so an unrelated type error prevents even an unchanged preview.
A saved path or `--stdin-file FILE` preserves the entry name for module lookup.

Both import modes accept `--candidate DIR` for a named source in a library.
The [proposal directory](dependencies.md#checking-the-proposal-offline) provides only `lib.dx` and its optional `dx.lock`.
The initial check and every revision use the proposed dependencies, their declared nicknames and the project's verified snapshots.
A missing or stale snapshot fails before any import is offered.
The preview rejects `--write` and leaves the accepted project untouched.

`dx fix --write` and `dx select --write` stage edits beside a regular file with one link.
They preserve its read, write and execute permissions even under a restrictive umask.
They recheck the original contents before replacing the file by rename.

`dx fix --write FILE` uses the dX repair command with Wasmtime for both default and explicit compiler selection.
The launcher uses a private directory beside the source for the original snapshot and proposed revision.
The dX command reads only the snapshot on stdin and reports the byte count separately.
The launcher verifies the revision length, the original file identity and its contents before renaming the new file.
An unchanged file retains its timestamp.
If the parent directory cannot hold a stage, the launcher can still recognize an unchanged source using temporary storage.
It reports a failure if a repair needs to be published there.
The [launcher regression](../../tests/local-compiler.mjs) repairs the compiler entry itself using the installed seed.

[Source formatting](../../.claude/skills/dx/references/commands/check.md) now uses dX for source files and documentation fragments.
The optional [`formatter/try-format-forms`](../../.claude/skills/dx/references/standard-library/source.md#source-formatting) separates top-level forms that touch or have only spaces or tabs between them.
It inserts the first line ending found in the source or LF when the source has none.
It uses the original offsets for diagnostics and starts the next form at column one.
`dx fmt`, Markdown formatting and delimiter repair keep their existing treatment of adjacent forms.
The [formatter tests](../../tests/formatter.test.dx) check original offsets, shebangs, mixed line endings, nested bindings, modifier ordering and idempotence.
