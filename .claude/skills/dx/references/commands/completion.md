# Shell completion

[Documentation](../../../../../docs/index.md) · [Commands and scripts](../commands.md) · [Glossary](../../../../../docs/glossary.md)

## Complete the launcher

[Set up Tab completion](../../../../../docs/guide/installation.md#complete-commands-with-tab) with `dx completion bash`, `dx completion zsh` or `dx completion fish` from a trusted development build.
The launcher reads the [command catalog](../../../../../docs/spec/documentation.md) and the packaged module and example names.
Type a dash for options or start a name after `--example`, `--import` or `--target`.
Complete an exported name or built-in operation with `dx help std/array/ma`, `dx help std/array ma` or `dx help std array ma`.
Matching uses the exact case and lists each spelling once in help order, including after `--sexp`.
Completion stops at `--` or a guest entry so the launcher leaves program arguments alone.
Ordinary paths still use the shell's file completion.

For `--target`, the reader only opens a regular `lib.dx` in the current directory or in the directory selected by `dx run --project DIR`.
For example, type `dx run --project demo --target ` and press Tab to list the commands in `demo/lib.dx`.
It offers command and component names for `check` and `build`.
For `run` it suggests commands and for `deps` and `build --module` it suggests components.
It skips selections from dependencies and candidate manifests.
Tab skips malformed, linked and oversized manifests and suggests names made of ASCII letters, digits, dots, hyphens or underscores.
Use [`dx help --targets`](../../../../../docs/spec/documentation.md#project-targets) for diagnostics and the full list, including quoted names and manifests above the 1 MiB completion limit.

## Complete your own command

`cli/parse-as`, `cli/run-with`, `cli/parse`, `cli/dispatch` and `cli/run` handle completion from their existing declarations.
To try the report command, source [test-report.bash](../../../../../tools/test-report.bash), [test-report.zsh](../../../../../tools/test-report.zsh) or [test-report.fish](../../../../../tools/test-report.fish) in the corresponding shell.
Type `test-report list pro` and press Tab.
The `show` command gets its choices from the test catalog so adding a row updates validation, help and completions together.

Each request starts a trusted executable.
Register a fixed command, keep setup before parsing free of side effects and let the CLI exit before dispatching a handler.
For a script, replace `greet` in the adapter call with the launcher and script as separate arguments, for example `_dx_complete /path/to/dx run /path/to/greet.dx`.
The following examples configure the current shell for an installed command named `greet`.

## Bash

```bash
source tools/dx-completion.bash
_greet_complete() { _dx_complete greet; }
complete -F _greet_complete greet
```

The [Bash adapter](../../../../../tools/dx-completion.bash) rejoins assignments that Readline splits at the equals sign.
It does not implement arbitrary shell expansion or file completion.

## Zsh

If the completion system is not initialized, run `autoload -Uz compinit` followed by `compinit -D` first.

```zsh
source tools/dx-completion.zsh
_greet_complete() { _dx_complete greet; }
compdef _greet_complete greet
```

The [Zsh adapter](../../../../../tools/dx-completion.zsh) passes the current word prefix and the preceding arguments.
Zsh quotes the returned candidates during insertion.
Attached option values stay in one word.

## Fish

```fish
source tools/dx-completion.fish
complete -c greet -f -k -a '(_dx_complete greet)'
```

The [Fish adapter](../../../../../tools/dx-completion.fish) uses `commandline -pcx` for completed arguments and `commandline -ct` for the current prefix.
It skips candidates containing a tab or line break because Fish uses these characters to separate descriptions and matches.
Tested with Fish 4.9.3.

## Completion protocol

For other shells or editor integrations, pass `--dx-complete` first, followed by argument words through the cursor.
Exclude the program name.
Include an empty last word after a space.
Stdout contains NUL-terminated candidates.
Use `cli/write-completions` to send a custom list in this format.
It skips entries containing NUL.

- `(argument/complete specs words)` returns an array of matching words for one command.
- `(argument/complete-commands shared commands words)` also resolves subcommands without calling their handlers.
- A leading dash requests options.
  Otherwise the parser suggests command names or declared positional choices.
  Value-taking options suggest their declared choices, including attached forms such as `-fn` and `--format=n`.
  A completed `--` stops option suggestions.
  Invalid preceding arguments, an unconstrained value or an exhausted positional list yield no suggestions.

Run `tests/run-wasm.sh args` for pure parsing and `tests/commands.sh completion` for Bash plus Zsh and Fish when installed.
Check insertion with the Zsh editor and Fish’s `complete -C` in addition to inspecting raw candidates.
Include an attached value, a space and literal shell metacharacters.
