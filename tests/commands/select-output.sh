#!/usr/bin/env bash
# Checks large selector listings, edits, diagnostics and early reader exit.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
query=(select --compiler "$compiler")
name=$'odd "\\ 🙂\t\n.dx'
# Compute UTF-16 offsets independently of the selector and quote both paths as JSON.
broken=$work/broken.sexp
python3 -I - "$name" "$broken" <<'PYTHON'
import json
import sys
from pathlib import Path

name, broken = sys.argv[1:]
form = '(f ; 🙂\r\n  x)'
count = 8193
width = len(form.encode('utf-16-le')) // 2
quoted = json.dumps(name, ensure_ascii=False)
Path(name).write_bytes(((form + '\n') * count).encode())
with open('spans', 'xb') as spans, open('preview', 'xb') as preview:
    for i in range(count):
        start = (width + 1) * i
        spans.write(f'(span {quoted} {start} {start + width})\n'.encode())
        preview.write(f'{name}:{2*i+1}:1: {form}\n'.encode())
with open('both', 'xb') as both:
    both.write(Path('spans').read_bytes())
    both.write(f'(span {json.dumps(broken, ensure_ascii=False)} 0 3)\n'.encode())
PYTHON

listing() {
  local code=$1 expected=$2 status=0
  shift 2
  "$repo/dx" "${query[@]}" "$@" </dev/null >out 2>err || status=$?
  if [[ $status != "$code" ]] || ! cmp "$expected" out; then
    printf 'Unexpected listing (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}

listing 0 spans --spans '(form f)' "$name"
listing 0 preview '(form f)' "$name"
listing 0 "$name" --forms '(form f)' "$name"
# A partial listing is usable but a partial source document is not.
closed_output 0 /dev/null "${query[@]}" '(form f)' "$name"
closed_output 0 /dev/null "${query[@]}" --spans '(form f)' "$name"
closed_output 1 /dev/null "${query[@]}" --source '(replace (atom x) y)' "$name"

# A parse error in the second input must preserve complete rows from the first.
printf '(f)' >"$broken"
listing 0 both --spans '(form f)' "$name" "$broken"
printf '(f) (' >"$broken"
listing 2 spans --spans '(form f)' "$name" "$broken"
grep -Fq 'unclosed delimiter' err
mv err diagnostic
listing 2 preview '(form f)' "$name" "$broken"
cmp diagnostic err
listing 2 /dev/null --forms '(form absent)' "$name" "$broken"
cmp diagnostic err

# Literal filtering must preserve escaped matches and diagnostics from other files.
printf %s '(test "\u0061" true)' >"$name"
printf '; ignored )\r\n  [value' >"$broken"
invoke 2 $'(test "\\u0061" true)\n' /dev/null "${query[@]}" --forms '(form test "a")' "$name" "$broken"
printf '%s:2:3: unclosed delimiter, expected ]\n' "$broken" | cmp - err
printf '(new T {:true})' >"$broken"
invoke 2 '' /dev/null "${query[@]}" '(atom absent)' "$broken"
printf "%s:1:9: expected a name after ':'\n" "$broken" | cmp - err

# The original form crosses a transfer page between its location and replacement.
long=$(printf '(g "'; for ((i=0; i<17000; i++)); do printf '🙂'; done; printf '")')
printf '(f) 🙂 %s\r\n  (g 2)' "$long" >"$name"
printf '%s\n' "$name:1:1: (f) => <removed>" "$name:1:7: $long => (h λ)" "$name:2:3: (g 2) => (h λ)" >changes
listing 0 changes --write '(patch (replace (form g) (h λ)) (remove (form f)))' "$name"
printf ' 🙂 (h λ)\r\n  (h λ)' | cmp - "$name"
