#!/usr/bin/env zsh
set -eu
repo=${0:A:h:h}
autoload -Uz compinit
compinit -i -D
source "$repo/tools/test-report.zsh"
[[ $_comps[test-report] == _dx_report_complete ]]
export PATH="$repo:$PATH"
source <("$repo/dx" completion zsh)
[[ $_comps[dx] == _dx_launcher_complete ]]

_greet_complete() { _dx_complete "$repo/dx" run "$repo/tests/fixtures/completion.dx"; }
compdef _greet_complete greet

# Inspect multiple matches before the editor reduces them to a common prefix.
(
  typeset -a matches
  compadd() { matches=("${@[4,-1]}"); }
  words=(test-report '')
  CURRENT=2 PREFIX=''
  _dx_report_complete
  [[ ${#matches} == 2 && $matches[1] == list && $matches[2] == show ]]
  words=(greet -s ve)
  CURRENT=3 PREFIX=ve
  _greet_complete
  [[ ${#matches} == 2 && $matches[1] == 'very formal' && $matches[2] == 'very casual' ]]

  # Ignore incomplete records and output produced before a failed exit.
  incomplete() { printf partial; }
  failed() { printf 'partial\0'; return 1; }
  if _dx_complete incomplete || _dx_complete failed; then exit 1; fi
)

# Exercise Zsh's quoting and insertion in a real editor.
# vared returns the buffer as a string without executing the completed command.
check_line() {
  local line=$1 expected=$2 suffix=${3-}
  local offset=$(( ${#line} - ${#suffix} ))
  zle -C dx-test complete-word "$_comps[${line%% *}]"
  vared line || return 1
  if [[ $line != "$expected" ]]; then
    print -ru2 -- "Expected <$expected>, got <$line> for <$1>"
    return 1
  fi
}
editor_checks() {
  stty rows 24 cols 100
  TERM=dumb
  bindkey -e
  bindkey '^I' dx-test
  bindkey '^M' accept-line
  zle-line-init() { CURSOR=$offset; zle -U $'\t\r'; }
  zle -N zle-line-init
  check_line 'dx te' 'dx test'
  check_line 'dx test --wa' 'dx test --watch'
  check_line 'dx lint --rule unused-local --pr' 'dx lint --rule unused-local --preview-fix'
  check_line 'dx lint --preview-fix --s' 'dx lint --preview-fix --stdin-file'
  check_line 'dx bindings --or' 'dx bindings --origins'
  check_line 'dx test --filter "a b" --wa ignored' 'dx test --filter "a b" --watch ignored' ' ignored'
  check_line 'dx run --example json-p' 'dx run --example json-patch'
  check_line 'dx help std/arr' 'dx help std/array'
  check_line 'dx help std/array/maybe' 'dx help std/array/maybe-get'
  check_line 'dx help --sexp std array ge' 'dx help --sexp std array get'
  cd "$repo/examples/viewer"
  check_line 'dx build --workspace .. --target vi' 'dx build --workspace .. --target viewer'
  cd "$repo"
  check_line 'test-report li' 'test-report list'
  check_line 'test-report --ver' 'test-report --version'
  check_line 'test-report show arg' 'test-report show args'
  check_line 'test-report --format=n' 'test-report --format=names'
  check_line 'test-report list -- --f' 'test-report list -- --f'
  check_line 'test-report list --filter "a b" pro ignored' 'test-report list --filter "a b" protocols ignored' ' ignored'
  check_line 'greet -s very\ f' 'greet -s very\ formal'
  check_line 'greet --style=lit' 'greet --style=literal\ \$\(echo\ surprise\)'
  print -r -- 'Zsh completion passed'
}
zmodload zsh/zpty
zpty editor editor_checks
log=$(zpty -r editor) || true
zpty -d editor
if [[ $log != *'Zsh completion passed'* ]]; then
  print -ru2 -- "$log"
  exit 1
fi
