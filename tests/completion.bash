#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$repo/tools/test-report.bash"
[[ $(complete -p test-report) == 'complete -F _dx_report_complete test-report' ]] || exit 1

check_candidates() {
  local expected=$1
  shift
  local -a COMP_WORDS=(test-report "$@") COMPREPLY=()
  local COMP_CWORD=$#
  _dx_report_complete test-report "${COMP_WORDS[COMP_CWORD]}" "${COMP_WORDS[COMP_CWORD-1]}"
  local actual=${COMPREPLY[*]-}
  if [[ $actual != "$expected" ]]; then
    printf 'Expected [%s], got [%s] for %s\n' "$expected" "$actual" "$*" >&2
    exit 1
  fi
}
check_candidates 'list show' ''
check_candidates '--version' --ver
check_candidates '--version' list --ver
check_candidates '' list -- --ver
check_candidates '--filter --format' list --f
check_candidates 'csv names description' --format =
check_candidates 'names' --format = n
check_candidates '--format=names' list --format=n
check_candidates 'protocols' --format = csv list pro
check_candidates 'args' show arg
check_candidates '' list -- --f
check_candidates '' -- list --f
check_candidates '' list --filter --f

# Only include words through the cursor, preserving empty words and whitespace.
COMP_WORDS=(test-report list --filter 'a b' pr ignored)
COMP_CWORD=4
_dx_report_complete test-report pr 'a b'
[[ ${COMPREPLY[*]-} == protocols ]] || exit 1

# A single-command program must also stop before its handler and preserve whitespace in one candidate through the NUL-delimited protocol.
COMP_WORDS=(greet -s ve)
COMP_CWORD=2
_dx_complete "$repo/dx" run "$repo/tests/fixtures/completion.dx"
[[ ${#COMPREPLY[@]} == 2 && ${COMPREPLY[0]} == 'very\ formal' && ${COMPREPLY[1]} == 'very\ casual' ]] || exit 1

# The launcher itself completes from the packaged help reader without starting the compiler.
export PATH="$repo:$PATH"
eval "$("$repo/dx" completion bash)"
[[ $(complete -p dx) == 'complete -o default -F _dx_launcher_complete dx' ]] || exit 1
check_launcher() {
  local expected=$1
  shift
  local -a COMP_WORDS=(dx "$@") COMPREPLY=()
  local COMP_CWORD=$#
  _dx_launcher_complete
  if [[ ${COMPREPLY[*]-} != "$expected" ]]; then
    printf 'Expected [%s], got [%s] for dx %s\n' "$expected" "${COMPREPLY[*]-}" "$*" >&2
    exit 1
  fi
}
check_launcher 'test' te
check_launcher 'new' ne
check_launcher '--lib' new --li
check_launcher '--name' new --na
check_launcher 'doctor' doc
check_launcher '--compiler' doctor --com
check_launcher '--version' --ve
check_launcher '--watch' test --wa
check_launcher '--base' test --changed --b
check_launcher '' test --inline --mark
check_launcher '' test --markdown --in
check_launcher '' check --find-library --as
check_launcher '--candidate' check --all --ca
check_launcher '--all' check --candidate review --al
check_launcher '--stdin-file' check --all --candidate review --st
check_launcher '' check --all --stdio --ca
check_launcher '' check --find-library --al
check_launcher '' check --all --candidate review --tar
check_launcher '' eval --timeout 10 --ty
check_launcher '--workspace' eval --wor
check_launcher '--project' eval --workspace . --pro
check_launcher '' eval --cand
check_launcher '--candidate' eval --workspace . --cand
check_launcher '--candidate' eval --workspace . --project shop --cand
check_launcher '' eval --workspace . --candidate review --cand
check_launcher 'std/byte-array' eval --workspace . --project shop --candidate review --import std/byt
check_launcher 'std/byte-array' eval --workspace . --project shop --import std/byt
check_launcher '' select --source --js
check_launcher '--source-map' build --module --sour
check_launcher '--select-provider --select' deps --select triple profile --sel
check_launcher '--why' deps --wh
check_launcher '--why' deps --json --candidate draft --wh
check_launcher '--workspace --json --candidate' deps --why data --
check_launcher '--compare-lock' deps --candidate draft --compare-l
check_launcher '' deps --compare-lock --candidate draft --wh
check_launcher '' deps --why data --wi
check_launcher '' deps --json --registry --wh
check_launcher '--exposes' deps --registry --name page --ex
check_launcher '--exposes --subject' deps --json --registry --name page --
check_launcher '--affected' deps --registry --affected module --print0 --
check_launcher '' deps --registry --pin-group module --name
check_launcher '--with-lock' fetch --registry ../store revision --propose math review --wi
check_launcher '' fetch --registry ../store revision --wi
check_launcher '' fetch --su
check_launcher '' fetch --ca
check_launcher '' fetch --plan hello --su
check_launcher '--candidate' fetch --print-lock --ca
check_launcher '--candidate' fetch --locked --from snapshots --from extras --ca
check_launcher '' fetch --locked --from snapshots --candidate review --fr
check_launcher '--since-lock' fetch --locked --export snapshots --candidate review --si
check_launcher '' fetch --locked --unpack-tree name target --si
check_launcher '--min-age' fetch --accept-update review --m
check_launcher '--as-of' fetch --accept-update review --min-age 1d --a
check_launcher '--observations' fetch --accept-update review --min-age 1d --as-of now --o
check_launcher '' fetch --resolve-update review --mi
check_launcher '--summary' fetch --plan --su
check_launcher '' fetch --locked --plan --su
check_launcher '--compare --candidate' fetch --plan --summary --c
check_launcher '' fetch --plan --candidate proposal --su
check_launcher '' fetch --add
check_launcher '--add-path --add-git' fetch --prepare-update proposal --add
check_launcher '' fetch --prepare-update proposal --add-path ui ../ui --dir
check_launcher '--add-path --add-git' fetch --prepare-update proposal --add-path ui ../ui --add
check_launcher '--directory' fetch --prepare-update proposal --add-git ui repo rev --directory sub --add-git api repo rev --dir
check_launcher '--directory' fetch --prepare-update proposal --add-git ui repo commit --dir
check_launcher '' fetch --locked --unpack nickname --ca
check_launcher '' test --filter --wa
check_launcher '' test -- --wa
check_launcher '' run app.dx --ex
check_launcher 'std/array' help std/arr
check_launcher 'array' help std arr
check_launcher 'array' help --sexp std arr
check_launcher 'std/array/maybe-get' help std/array/maybe
check_launcher 'get' help std/array ge
check_launcher 'maybe-get' help --sexp std array maybe
check_launcher 'std/f64/\*' help 'std/f64/*'
check_launcher '' help std/array/copy-r
check_launcher '--targets' help --sexp --ta
check_launcher '' help --targets here --se
check_launcher '' example --list j
check_launcher 'std/byte-array' eval --import std/byt
check_launcher 'catalog' example ca
check_launcher 'json-csv json-patch' run --example j
check_launcher '' run --example catalog --ex
check_launcher 'wasm wat' build --format w
check_launcher '--allow-terminal' run --allow-t
check_launcher '--project' run --proj
check_launcher '--target' run --project here --
check_launcher '--allow-terminal' build --allow-t
check_launcher '--sexp --stdin-file' lint --s
check_launcher 'unused-local unit' lint --rule un
check_launcher 'unit' lint --rule uni
check_launcher '--suggest-import' fix --su
check_launcher '--json' fix --suggest-import --j
check_launcher '--candidate' fix --suggest-import --json --ca
check_launcher '--candidate' fix --import page/view --ca
check_launcher '' fix --import page/view --candidate review --wr
check_launcher '--import' fix --im
check_launcher 'std/byte-array' fix --import std/byt
check_launcher '--as --as-module' fix --import lib/cart --as
check_launcher '--stdin-file' fix --import std/text --std
check_launcher '--preview-fix' lint --rule unused-local --p
check_launcher '' lint --rule flow --p
check_launcher '' lint --sexp --p
check_launcher '--stdin-file' lint --preview-fix --s
check_launcher 'unused-local' lint --preview-fix --rule ''
check_launcher '--changed' lint --ch
check_launcher '--base' lint --changed --b
check_launcher '--list' lint --changed --base HEAD --l
check_launcher '--print0' lint --changed --pr
check_launcher '--explain' lint --changed --list --ex
check_launcher '--print0' lint --changed --explain --pr
check_launcher '' lint --changed --print0 --explain --ex
check_launcher '--sexp' lint --changed --s
check_launcher '--origins' bindings --as-module --o
check_launcher '--candidate' type --as-module --ca
check_launcher '' type --with-definition --ca
check_launcher '--offsets' type --candidate review --with-definition --stdin-file main.dx --off
check_launcher '--select' definition --candidate review main.dx --se
check_launcher '' type --candidate review main.dx --offset 2 --
check_launcher '' references --candidate review --al
check_launcher '' references --all --ca
check_launcher '' rename --ca
check_launcher '--candidate' calls --ca
check_launcher '--bindings' calls --candidate review --b
check_launcher '--candidate' effects --ca
check_launcher '--stdin-file' bindings --origins --
check_launcher 'show' skill sh
check_launcher '--copilot' skill install --co
check_launcher 'fish' completion f
check_launcher '--check' update --ch
check_launcher 'native' upgrade --tools n
check_launcher 'linux-amd64 linux-arm64' update --save 'kit file' --target l
check_launcher 'darwin-arm64' upgrade --save kit --target d
check_launcher '' upgrade --save kit --tools s
check_launcher '' upgrade --in
check_launcher '--installed' upgrade --save 'my kit' --tools runtime --in
check_launcher '' update --save kit --installed --
check_launcher '--tools-from' upgrade --tools runtime --to
check_launcher '--release' upgrade --check --
check_launcher '' search --he
check_viewer() (
  cd "$repo/examples/viewer"
  check_launcher 'viewer' build --workspace .. --target vi
  check_launcher '' run --workspace .. --target vi
)
check_viewer

# Bash supplies each word as typed, so quoted project names must match the directory on disk.
check_quoted_project() (
  work=$(mktemp -d "${TMPDIR:-/tmp}/dx-completion.XXXXXXXX")
  trap 'rm -rf -- "$work"' EXIT
  cd "$work"
  mkdir "it's a \$HOME"
  printf '%s\n' '(library "demo" (target greet (command "main.dx")))' > "it's a \$HOME/lib.dx"
  check_launcher 'greet' run --project "it\\'s\\ a\\ \\\$HOME" --target ''
  check_launcher 'greet' run --project "\"it's a \\\$HOME\"" --target gr
  check_launcher 'greet' run --project "'it'\\''s a \$HOME'" --target ''
  # Completion must not run a substitution from an unfinished command.
  check_launcher '' run --project '"$(touch ran)"' --target ''
  [[ ! -e ran ]] || exit 1
)
check_quoted_project
COMP_WORDS=(dx test --filter 'part one' --wa ignored)
COMP_CWORD=4
_dx_launcher_complete
[[ ${COMPREPLY[*]-} == '--watch' ]] || exit 1

if command -v zsh >/dev/null; then
  zsh -f "$repo/tests/completion.zsh"
fi
if command -v fish >/dev/null; then
  fish --no-config "$repo/tests/completion.fish"
fi
