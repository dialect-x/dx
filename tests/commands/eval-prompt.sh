#!/usr/bin/env bash
# Replays the guide with the installed Readline editor and real terminal descriptors.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory eval-prompt)
source "$repo/tests/stdio-session.sh"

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
guide=$repo/.claude/skills/dx/references/commands/evaluate.md
example() {
  "$bundle/dx" run "$repo/tools/release-example.dx" "$1" "${3-1}" "$2" < "$guide"
}
replay() {
  local name=$1
  shift
  # Drive the host one line per prompt so pasted input cannot hide a missing reply.
  sed -n 's/^dx> //p' "$name" > "$name.in"
  [[ $(tail -n 1 "$name.in") == :quit ]]
  if ! python3 -IS "$repo/tests/terminal.py" "$bundle/dx" --replay "$@" < "$name.in" > "$name.out"; then
    diff -u "$name" "$name.out" >&2 || :
    exit 1
  fi
  diff -u "$name" "$name.out"
}
example console 'Explore the prompt' > session
replay session

project='shop floor'
mkdir "$project" "$project/std"
printf '%s\n' 'invalid' > "$project/std/iter.dx"
example dx 'Try a project module' > "$project/offer.dx"
example console 'Try a project module' > project-session
replay project-session eval --workspace "$project"
eval_offer=("$bundle/dx" eval --workspace "$project" --import offer)
[[ $("${eval_offer[@]}" '(get (offer/today) cents)') == '125 : i32/T' ]]
[[ $("${eval_offer[@]}" --type '(offer/today)') == 'offer/Quote' ]]
if (cd "$project" && "$bundle/dx" eval --import offer 0) > out 2> err; then exit 1; fi
[[ ! -s out ]] && grep -Fq 'standard library namespace' err || exit 1
if "$bundle/dx" eval --workspace "$project" --import ../offer 0 >| out 2>| err; then exit 1; fi
[[ ! -s out ]] && grep -Fq 'expects a module name' err || exit 1

# Keep the type and expression fixed while changing the declaration order and both values.
start_timed_session 90 "${eval_offer[@]}" --stdio
quote() {
  printf '%s\n' '(offer/today)' >&3
  expect_line "{\"ok\":true,\"type\":\"offer/Quote\",\"truncated\":false,\"value\":\"$1\"}" 30
}
quote '{:cents 125 :stock 9}'
quote '{:cents 125 :stock 9}'
printf '%s\n' '(export/struct Quote [(stock i32/T) (cents i32/T)])' \
  '(export/fn today [] Quote (new Quote 8 140))' >| "$project/offer.dx"
quote '{:stock 8 :cents 140}'
printf '%s\n' '(get (offer/today) cents)' >&3
expect_line '{"ok":true,"type":"i32/T","value":"140"}'

# A new source root takes effect even when the former module remains unchanged.
mkdir "$project/src"
printf '%s\n' '(import price)' '(export/struct Quote [(cents i32/T) (stock i32/T)])' \
  '(export/fn today [] Quote (new Quote (price/current) 4))' > "$project/src/offer.dx"
leaf="$project/src/price.dx"
printf '%s\n' '(export/fn current [] i32/T 105)' > "$leaf"
printf '%s\n' '(fn ordinary [] i32/T 0)' > "$project/lib.dx"
quote '{:stock 8 :cents 140}'
printf '%s\n' '(library "store" (source "src"))' >| "$project/lib.dx"
quote '{:cents 105 :stock 4}'
# The transitive edit preserves both size and modification time.
cp -p "$leaf" saved-price
printf '%s\n' '(export/fn current [] i32/T 106)' >| "$leaf"
touch -r saved-price "$leaf"
quote '{:cents 106 :stock 4}'
mv saved-price "$leaf"
quote '{:cents 105 :stock 4}'
printf '%s\n' '{}' > "$project/dx.lock"
printf '%s\n' '(offer/today)' >&3
expect_line '{"ok":false,"diagnostic":"dx.lock: remove stale dx.lock after removing the last Git dependency"}'
mv "$project/dx.lock" bad-lock
quote '{:cents 105 :stock 4}'
stop_session

# Both directory options start at the caller, including through a link out of the workspace.
mkdir -p group/season 'group/test shop'
example dx 'Try a project module' > group/season/offer.dx
printf '%s\n' '(library "catalog" (expose offer))' > group/season/lib.dx
printf '%s\n' '(library "store" (depend spring (path "../season")))' > 'group/test shop/lib.dx'
example console 'Try a project module' 2 > browse-session
replay browse-session eval --workspace group --project 'group/test shop'
nested=(--workspace group --project 'group/test shop' --import spring/offer)
[[ $("$bundle/dx" eval "${nested[@]}" '(offer/today)') == '{:cents 125 :stock 9} : offer/Quote' ]]
start_timed_session 90 "$bundle/dx" eval "${nested[@]}" --type --stdio
printf '%s\n' '(offer/today)' >&3
expect_line '{"ok":true,"type":"offer/Quote"}' 30
printf '%s\n' '(library "catalog")' >| group/season/lib.dx
printf '%s\n' '(offer/today)' >&3
expect_line "{\"ok\":false,\"diagnostic\":\"<eval>:1:1: namespace 'spring/offer' is not exposed by library 'catalog'\"}"
printf '%s\n' '(library "catalog" (expose offer))' >| group/season/lib.dx
printf '%s\n' '(offer/today)' >&3
expect_line '{"ok":true,"type":"offer/Quote"}'
stop_session
ln -s "../$project" group/outside
if "$bundle/dx" eval --workspace group --project group/outside --import offer 0 >| out 2>| err; then exit 1; fi
[[ ! -s out ]] && grep -Fq 'Expected the project inside the workspace' err || exit 1

[[ ! -e $HOME/calls ]]
