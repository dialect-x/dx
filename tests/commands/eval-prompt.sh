#!/usr/bin/env bash
# Replays the guide with the installed Readline editor and real terminal descriptors.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory eval-prompt)
work=$(cd -P -- "$work" && pwd)
session=
cleanup() {
  if [[ -n $session ]]; then
    kill "$session" 2>/dev/null || :
    wait "$session" 2>/dev/null || :
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
[[ $# == 2 ]] || exit 2
case $1 in
  --compiler)
    bundle="$work/installed tools"
    "$repo/tools/distribute.sh" "$2" "$bundle" ;;
  --package) bundle=$(cd -P -- "$2" && pwd) ;;
  *) exit 2 ;;
esac

unset DX_COMPILER
mkdir "$work/bin" "$work/home"
export HOME=$work/home DX_CACHE_DIR=$work/cache TERM=dumb INPUTRC=/dev/null SHELL=/bin/bash
printf '%s\n' '#!/bin/sh' 'echo node >> "$HOME/calls"' 'exit 99' > "$work/bin/node"
chmod +x "$work/bin/node"
export PATH="$work/bin:$PATH"
cd "$work"
"$bundle/dx" run "$repo/tools/release-example.dx" console 1 'Explore the prompt' \
  < "$repo/.claude/skills/dx/references/commands/evaluate.md" > session

# Wait for the prompt before sending each line so no command can be mistaken for pasted input.
mkfifo keys replies
if [[ $OSTYPE == darwin* ]]; then
  script -q /dev/null "$bundle/dx" < keys > replies &
else
  export DX_PROMPT_LAUNCHER="$bundle/dx"
  script -qefc 'exec "$DX_PROMPT_LAUNCHER"' /dev/null < keys > replies &
fi
session=$!
exec 3> keys 4< replies
fail() {
  printf 'Prompt check after %q expected %q, received %q\n' "$command" "$1" "${actual-}" >&2
  exit 1
}
command=
while IFS= read -r expected; do
  if [[ $expected == 'dx> '* ]]; then
    IFS= read -r -t 20 -n 4 actual <&4 && [[ $actual == 'dx> ' ]] || fail 'dx> '
    command=${expected#dx> }
    printf '%s\r' "$command" >&3
    expected=$command
  fi
  IFS= read -r -t 20 actual <&4 || fail "$expected"
  actual=${actual%$'\r'}
  [[ $actual == "$expected" ]] || fail "$expected"
done < session
[[ $command == :quit ]]
exec 3>&-
status=0
IFS= read -r -t 10 -n 1 actual <&4 || status=$?
[[ $status == 1 ]] || fail 'end of session'
exec 4<&-
wait "$session"
session=
[[ ! -e $HOME/calls ]]
