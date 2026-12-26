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

if command -v zsh >/dev/null; then
  zsh -f "$repo/tests/completion.zsh"
fi
if command -v fish >/dev/null; then
  fish --no-config "$repo/tests/completion.fish"
fi
