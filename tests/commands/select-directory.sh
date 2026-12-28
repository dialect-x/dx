#!/usr/bin/env bash
# Checks ordered directory roots and recovery during a live selector session.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx directory.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/select-directory.dx -o "$work/expect.wasm"
cd "$work"
session=(select --compiler "$compiler" --stdio)
invalid() {
  invoke 2 "${session[@]}" "$@"
  grep -q '^Usage: dx select ' error
}
invalid
invalid -
invalid --write .
invalid absent.dx --forms

root=$(mktemp -d "$work/session XXXXXX")
cd "$root"
printf '#!/bin/sh\ntouch node-called\nexit 91\n' >node
chmod +x node
export PATH="$root:$PATH"
first=$(mktemp -d "$root/one XXXXXX")
second=$(mktemp -d "$root/"$'two\nwords XXXXXX')
one=$first/item.dx
two=$second/item.dx
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . ../expect.wasm "$one" "$two"
printf '(read one)' >"$one"
printf '(read two)' >"$two"
query='(inside (file "item.dx") (form read))'
# Fail one copy or rename after a successful read so a stale snapshot cannot supply the answer.
mkdir faults
cat > faults/cp <<'SH'
#!/bin/sh
if [ -f "$0.fail" ]; then
  rm "$0.fail" || exit 1
  exit 38
fi
command -p "${0##*/}" "$@"
SH
chmod +x faults/cp
ln -s cp faults/mv
# Preserve the newline in each named file when mixing files and directory roots.
start_timed_session 15 env PATH="$root/faults:$PATH" "$query_dx" "${session[@]}" "$two" "$first" "$two"
ask matches initial "$query"
for tool in cp mv; do
  : > "faults/$tool.fail"
  ask_exact unreadable "$query"
  test ! -e "faults/$tool.fail"
  ask matches initial "$query"
done
stop_session
start_timed_session 15 "$query_dx" "${session[@]}" "$second" "$first" "$second"
ask matches initial "$query"
printf '(' >|"$one"
ask_exact broken "$query"
printf '(read new)' >|"$one"
ask matches recovered "$query"
rm "$two"
ask matches remaining "$query"
rm "$one"
ask matches empty "$query"
printf '(read end)' >"$two"
ask matches restored "$query"
stop_session

# Mirror the small-cache tests with real directory changes and the default limits.
mkdir scan
for name in a b c; do printf '(x)' >"scan/$name.dx"; done
start_timed_session 15 "$query_dx" "${session[@]}" scan
query='(atom x)'
ask matches abc "$query"
ask matches listing '(file)'
ask matches only-b '(inside (file "b.dx") (atom x))'
ask matches abc "$query"
printf '(y)' >|scan/a.dx
ask matches bc "$query"
ask matches only-y '(inside (file "a.dx") (atom y))'
printf '(z' >|scan/a.dx
ask_exact failure "$query"
rm scan/a.dx
ask matches bc "$query"
rm scan/b.dx
ask matches only-c "$query"
printf '(x)' >scan/a.dx
ask matches ac "$query"
ask matches ac "$query"
stop_session
[[ ! -e node-called ]] || exit 1
