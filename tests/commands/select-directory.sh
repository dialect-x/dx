#!/usr/bin/env bash
# Checks ordered directory roots and recovery during a live selector session.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
session=(select --compiler "$compiler" --stdio)
invalid() {
  invoke 2 '' /dev/null "${session[@]}" "$@"
  grep -q '^Usage: dx select ' err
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
python3 -I - "$repo/dx" "${session[@]}" <<'PY'
import json
import subprocess
import sys
import tempfile
from pathlib import Path

first, second = [Path(tempfile.mkdtemp(dir=Path.cwd(), prefix=prefix)) for prefix in ('one ', 'two ')]
one, two = first / 'item.dx', second / 'item.dx'
one.write_bytes(b'(read one)')
two.write_bytes(b'(read two)')
query = b'(inside (file "item.dx") (form read))\n'


def match(path, name):
    return dict(path=str(path), line=1, column=1, start=0, end=10,
                text=f'(read {name})', head='read', name=name)


with subprocess.Popen(['timeout', '15', *sys.argv[1:], second, first, second],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
    def ask(expected):
        child.stdin.write(query)
        child.stdin.flush()
        actual = json.loads(child.stdout.readline())
        assert actual == expected, (actual, expected)

    def rows(*matches):
        ask(dict(ok=True, matches=list(matches)))

    try:
        rows(match(two, 'two'), match(one, 'one'), match(two, 'two'))
        one.write_bytes(b'(')
        ask(dict(ok=False, diagnostic=f'{one}:1:1: unclosed delimiter, expected )'))
        one.write_bytes(b'(read new)')
        rows(match(two, 'two'), match(one, 'new'), match(two, 'two'))
        two.unlink()
        rows(match(one, 'new'))
        one.unlink()
        rows()
        two.write_bytes(b'(read end)')
        rows(match(two, 'end'), match(two, 'end'))
    finally:
        child.stdin.close()
    assert child.stdout.read() == b''
    assert child.wait() == 0
PY
[[ ! -e node-called ]]
