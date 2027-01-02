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
  [[ $(tail -n 1 "$name.in") == :quit ]] || false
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
[[ $("${eval_offer[@]}" '(get (offer/today) cents)') == '125 : i32/T' ]] || false
[[ $("${eval_offer[@]}" --type '(offer/today)') == 'offer/Quote' ]] || false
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
[[ $("$bundle/dx" eval "${nested[@]}" '(offer/today)') == '{:cents 125 :stock 9} : offer/Quote' ]] || false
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

# The proposal lives outside the workspace and has a plausible sibling of its own.
mkdir group/summer group/winter summer
for library in group/summer group/winter summer; do
  printf '%s\n' '(library "sale" (expose offer))' > "$library/lib.dx"
done
sed 's/125 9/100 3/' group/season/offer.dx > group/summer/offer.dx
sed 's/125 9/200 4/' group/season/offer.dx > group/winter/offer.dx
sed 's/125 9/300 5/' group/season/offer.dx > summer/offer.dx
"$bundle/dx" fetch --workspace group --prepare-update 'review draft' --add-path sale ../summer 'group/test shop'
example console 'Try a proposed dependency' > candidate-session
preview=(--workspace group --project 'group/test shop' --candidate 'review draft')
replay candidate-session eval "${preview[@]}"
proposal=("${preview[@]}" --import sale/offer)
[[ $("$bundle/dx" eval "${proposal[@]}" --type '(offer/today)') == 'offer/Quote' ]] || exit 1
start_timed_session 90 "$bundle/dx" eval "${proposal[@]}" --stdio
quote '{:cents 100 :stock 3}'
quote '{:cents 100 :stock 3}'
manifest='review draft/lib.dx'
cp -p "$manifest" saved-manifest
sed 's/summer/winter/' saved-manifest >| "$manifest"
touch -r saved-manifest "$manifest"
quote '{:cents 200 :stock 4}'
printf '%s\n' '{}' > 'review draft/dx.lock'
printf '%s\n' '(offer/today)' >&3
expect_line '{"ok":false,"diagnostic":"candidate: test shop/dx.lock: remove stale dx.lock after removing the last Git dependency"}'
mv 'review draft/dx.lock' stale-lock
quote '{:cents 200 :stock 4}'
mv "$manifest" withdrawn
printf '%s\n' '(offer/today)' >&3
expect_line '{"ok":false,"diagnostic":"candidate lib.dx: not found"}'
mv saved-manifest "$manifest"
quote '{:cents 100 :stock 3}'
stop_session
cmp 'group/test shop/lib.dx' 'review draft/base/lib.dx'
[[ $("$bundle/dx" eval "${nested[@]}" '(offer/today)') == '{:cents 125 :stock 9} : offer/Quote' ]] || exit 1

# A proposal requires a workspace and a directory with its own regular inputs.
reject_preview() {
  local code=$1 reason=$2 status=0
  shift 2
  "$bundle/dx" eval "$@" >| out 2>| err || status=$?
  [[ $status == "$code" && ! -s out ]] && grep -Fq -- "$reason" err || { cat out err >&2; exit 1; }
}
reject_preview 2 'Usage: dx eval' --candidate 'review draft' 0
reject_preview 2 'Usage: dx eval' --workspace group --candidate -
reject_preview 2 'Usage: dx eval' "${preview[@]}" --candidate other 0
reject_preview 1 'Cannot open evaluation proposal directory' --workspace group --candidate "$manifest" 0
# Project grants never extend to a function called from an expression.
printf '%s\n' '(import std/cli)' '(export/fn send [] unit/T (cli/println "unreachable"))' >| group/summer/offer.dx
reject_preview 1 'cannot verify :effects []' "${proposal[@]}" '(offer/send)'
# Keep the link targets inside the proposal so crossing the grant boundary cannot explain rejection.
mv stale-lock 'review draft/original-lock'
ln -s original-lock 'review draft/dx.lock'
reject_preview 1 'candidate dx.lock:' "${proposal[@]}" '(offer/today)'
mv 'review draft/dx.lock' bad-link
mv "$manifest" 'review draft/original'
ln -s original "$manifest"
reject_preview 1 'candidate lib.dx:' "${proposal[@]}" '(offer/today)'
[[ ! -e $HOME/calls ]] || false

# macOS can leave a reader blocked after the last writer closes a named pipe.
# The relay withholds the first EOF from the real worker until the launcher opens the pipe again.
if [[ $OSTYPE == darwin* ]]; then
  scratch="$work/relay files"
  mkdir "$scratch"
  DX_TEST_ENGINE=$(type -P wasmtime)
  export DX_TEST_ENGINE
  cat > "$work/relay.pl" <<'PERL'
use strict;
pipe(my $in, my $out) or die;
my $child = fork // die;
if (!$child) { close $out; open STDIN, '<&', $in or die; exec $ENV{DX_TEST_ENGINE}, @ARGV; }
close $in;
while (sysread STDIN, my $bytes, 4096) { syswrite $out, $bytes; }
$SIG{ALRM} = sub { open my $mark, '>', "$ENV{HOME}/missed"; kill 'KILL', $child; exit 1 };
alarm 15;
# Perl's glob splits a pattern on spaces, so keep the temporary path out of it.
chdir $ENV{TMPDIR} or die;
my ($wake) = glob '.dx-tool-*/send';
# This open returns only when another process opens the pipe for writing.
if (defined $wake && -p $wake) { open my $again, '<', $wake or die; } else { sleep 20; }
alarm 0;
close $out;
waitpid $child, 0;
exit $? >> 8;
PERL
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/sh
case " $* " in
  *' DX_EVAL_HELPERS='*) echo relay >> "$HOME/relayed"; exec perl "$HOME/../relay.pl" "$@" ;;
esac
exec "$DX_TEST_ENGINE" "$@"
SH
  chmod +x "$work/bin/wasmtime"
  printf '%s\n' '(+ 40 2)' '(+ 1' > unfinished
  status=0
  TMPDIR=$scratch "$bundle/dx" eval < unfinished >| out 2>| err || status=$?
  [[ -s $HOME/relayed && ! -e $HOME/missed ]] || { echo 'The evaluator missed the end of its input' >&2; exit 1; }
  # The worker must still report an unfinished expression after the delayed EOF.
  [[ $status == 1 && $(<out) == '42 : i32/T' ]] && grep -Fq 'unclosed delimiter' err || { cat out err >&2; exit 1; }
  [[ -z $(ls -A "$scratch") ]] || exit 1
  rm "$work/bin/wasmtime"
fi
