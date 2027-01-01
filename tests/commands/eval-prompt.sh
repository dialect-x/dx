#!/usr/bin/env bash
# Replays the guide with the installed Readline editor and real terminal descriptors.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory eval-prompt)
work=$(cd -P -- "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT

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

# Drive the host one line per prompt so pasted input cannot hide a missing reply.
sed -n 's/^dx> //p' session > commands
[[ $(tail -n 1 commands) == :quit ]]
if ! python3 -IS "$repo/tests/terminal.py" "$bundle/dx" --replay < commands > actual; then
  diff -u session actual >&2 || :
  exit 1
fi
diff -u session actual

[[ ! -e $HOME/calls ]]
