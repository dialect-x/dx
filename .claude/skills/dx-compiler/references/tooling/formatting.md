# Source formatting

[Documentation](../../../../../docs/index.md) · [Compiler tooling](../tooling.md) · [Glossary](../../../../../docs/glossary.md)

Keep source layout in [std/formatter.dx](../../../../../std/formatter.dx).
The [source reader](../../../../../tools/span.dx) and [preview command](../../../../../tools/preview.dx) share `formatter/try-format-file` for named files.
Keep complete dX files strict and allow fragments inside examples.
Use the reader’s lexical boundaries and report every diagnostic against the original input.
Check both output and a second pass with `./dx test tests/formatter.test.dx`.
Run `bash tests/format-errors.sh` to check the launcher with Node blocked.
Use `tests/commands.sh --compiler FILE.wasm format-errors select packaging launcher` for paths, unchanged files on errors, Markdown fences and distributed entry points.
Check several edited files together with `./dx fmt --check FILE...` to amortize startup.
Use `tools/check-docs.sh --source` to check formatting and public documentation across the checkout.
It runs [the dX source checker](../../../../../support/check-source.dx) with the checkout compiler and stops on formatting errors.
It also flags [unguarded shell assertions](../../../../../support/shell-assertion.dx) in `tests/` and `verify/` that Bash 3.2 can skip.
A checker build failure or file access failure selects separate formatting and documentation checks.
Run `./dx fmt --compiler FILE.wasm --check .` for formatting alone with a specific compiler.
The [installed checks](../../../../../tests/release-loop.sh) compare mixed file and directory arguments with both default and explicit compiler selection.
When changing reader selection, time both input orders with empty caches and test the installed command with an explicit compiler.
In a checkout, `dx fmt` ignores `DX_COMPILER` and uses `lib/dx.wasm` unless given `--compiler`.
For recursive writes, test a later invalid tree and compare stderr exactly so launcher cleanup errors cannot hide behind an expected failure.
Keep formatting and repair buildable with the pinned seed so both stay available while editing the compiler.
Bundled `dx fix` previews, `dx fmt -` and `dx fmt --check` on stdin or [file lists](../../../dx/references/commands/check.md) use the preview command without directory grants.
For large read-only batches, test both the native `--sources` stream and the shell groups with the host absent.
Check duplicate labels, empty files, embedded NULs and a failing file followed by a clean group.
For each new kind of path, check one file and a mixed batch with Node blocked.
Run `node tests/launcher.mjs --compiler FILE.wasm --previews` for the direct path and the full `launcher` group for the missing Wasmtime diagnostic and write retries.
Use a named symbolic link to exercise private file staging even when the native host is available.
On Linux, `dx fmt` can pass private snapshots to that same formatter for one regular file or a [short list](../../../dx/references/commands/check.md).
For a staged batch, reject incomplete reports and unexpected trailing bytes before writing any file.
Check mixed Markdown and source, an error after a valid change, repeated destinations and a same-length edit with only the letter case changed.
Check revisions shorter than their source, a removed input and a short final write in the launcher tests.
Keep the retry on the original descriptor so the host never reformats a partial source or recreates a removed input.
For multi-file checks, compare a clean last file after a failure and a later file that changes while an earlier one is reported.
Measure both checkout and installed launchers before adjusting the cutoffs for switching to one reader across the whole list.
On Linux with `sha256sum`, a checkout can reuse the preview command after checking its seed and source hashes.
Keep stdin untouched while building so the [repair entry](../../../../../tools/repair.dx) can repair a broken preview tool.
Check warm reuse and dependency edits in the `local-compiler` group.
For a direct stdin path, start with its own empty cache and count Node launches on the first and second calls.
Use distinct input on each call so replaying a cached result or consuming stdin twice fails the test.
Compare file labels, invalid UTF-8, byte order marks and early pipe closure with the live reader in the `launcher` and `select` groups.
Use a compiler built from the current sources for launcher and guide checks because they exercise newer syntax.
Run `tests/commands.sh --compiler FILE.wasm markdown-fences format-errors packaging` in a checkout without `lib/dx.wasm` to catch accidental use of the seed.
These fixtures pass the selected compiler to `dx fmt` with `--compiler`.
Use `tests/commands.sh --compiler FILE.wasm cold-tools` to check formatter reuse and reader selection with an explicit seed.
In a warm Wasmtime cache test, permit the prepared tool to execute and reject compiler launches separately.
Pass the seed explicitly to selection tests under `DX_COMPILER` so that replacing its bytes actually exercises invalidation.
Run the `local-compiler` command group to verify that `dx fix` can restore an unreadable compiler entry without rebuilding it.
For repair writes, run `select` to exercise a failed permission change and `launcher` to cover a new hard link during validation.
