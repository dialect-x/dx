#!/usr/bin/env bash
# Checks large selector listings, edits, diagnostics and early reader exit.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
query=(select --compiler "$compiler")
name=$'odd "\\ 🙂\t\n.dx'
broken=$work/broken.sexp
(cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/select-output.dx -o "$work/expect.wasm")
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm "$name" "$broken" "$work/code.dx" "$work/$name"

# Keep the absolute JSON path and the relative span paths distinct.
success() {
  local expected=$1
  shift
  invoke 0 "$expected"$'\n' /dev/null "${query[@]}" "$@"
  [[ ! -s err ]] || { cat err >&2; exit 1; }
}
success "$(<atom)" --json --json "$(<argument)" "$work/code.dx"
success "$(<parents)"$'\n'"$(<point)" --json '(path 6)' code.dx
success "$(<atom)" --json '(atom x)' "$work/code.dx"
# Named buffers project the incoming text and retain its original source offsets.
printf '%s\n' '{"kind":"apple"}' >fruit
printf '%s\n' '{}' >item.json
item='{"path":"item.json#sexp","line":1,"column":23,"start":22,"end":29,"text":"\"apple\"","original":{"path":"item.json","start":8,"end":15}}'
invoke 0 "$item"$'\n' fruit "${query[@]}" --json '(text "apple")' --stdin-file item.json
invoke 2 '' fruit "${query[@]}" --source '(remove (text "apple"))' --stdin-file item.json
grep -Fq 'JSON views are read-only' err
printf '%s\n' '{}' | cmp - item.json
printf '# Title\n' >heading
invoke 0 $'(heading "Title" "1" "1")\n' heading "${query[@]}" --forms '(form heading)' --stdin-file 'new page.md'
[[ ! -e 'new page.md' ]]
# The selector and the launcher's offline help must describe the same options.
"$repo/dx" select --help | awk 'NR > 1 && !/^    / { done=1 } !done' >usage
for flag in --json --forms --write; do
  invoke 2 '' /dev/null "${query[@]}" --spans "$flag" '(path 6)' code.dx
  cmp usage err
done
for flag in --against --test --against-module --test-module; do
  invoke 2 '' /dev/null "${query[@]}" --check "$flag"
  cmp usage err
done
for expression in '(file "code.dx")' '(replace (at 6) name)'; do
  invoke 2 '' /dev/null "${query[@]}" --spans "$expression" code.dx
  grep -Fq -- '--spans requires a read-only query over source forms' err
done
invalid_position() {
  invoke 2 '' /dev/null "${query[@]}" --json "$1" code.dx
  printf 'Expected a nonnegative decimal i32 offset\n' | cmp - err
}
invalid_position '(path -1)'
success "$(<point)" --json '(at 6)' code.dx
for offset in -1 -0 1.2 2147483648 '"2"'; do
  invalid_position "(at $offset)"
done

success $'(span "code.dx" 1 11)\n(span "code.dx" 4 10)\n(span "code.dx" 5 7)' --spans '(path 6)' code.dx
success '(span "value.json#sexp" 19 46)' --spans '(form number)' value.json
success 'value.json:1:20: (number "9007199254740993")' '(form number)' value.json
success '(span "values.csv#sexp" 23 41)' --spans '(form row "0012")' values.csv
success 'large.dx:2:1: (fn name [] unit/T ())' '(form fn name)' large.dx

heading='(inside (form heading "Read this 🍋") (form fence "dx"))'
body='(fence "dx" "3" "(trap)\n")'
success "$body" --forms "$heading" handbook.md
success "$body" --forms "(inside (file \"handbook.md\") $heading)" .

# Both edits use the original source and the preview leaves it intact.
swap='(patch (replace (atom y) x) (replace (atom x) y))'
printf 'x y' >code.dx
success "$(<swap)" --json "$swap" code.dx
printf 'x y' | cmp - code.dx
success "$(<swap)" --write --json "$swap" code.dx
for flag in --forms --spans; do
  invoke 2 '' /dev/null "${query[@]}" "$flag" "$swap" code.dx
  grep -Fq -- "$flag requires a read-only query" err
done
printf 'y x' | cmp - code.dx

cp nested code.dx
success '(g 1)' --forms '(nth (form fn h) -1)' code.dx
success "$(<matches)" --json '(inside (child (form fn f) (form do)) (form g))' code.dx
cmp nested code.dx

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

listing 0 "$name" --forms '(form f)' "$work/$name"
listing 0 absolute '(form f)' "$work/$name"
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
# A full device must not look like a reader that closed the pipe early.
if [[ -c /dev/full ]]; then
  for view in --spans --forms; do
    status=0
    "$repo/dx" "${query[@]}" "$view" '(form f)' "$name" </dev/null >/dev/full 2>full || status=$?
    [[ $status == 2 ]] || { echo "Expected status 2 from a full device, got $status" >&2; exit 1; }
    printf 'stdout error 51\n' | cmp - full
  done
fi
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
long=$(<long)
printf '(f) 🙂 %s\r\n  (g 2)' "$long" >"$name"
printf '%s\n' "$name:1:1: (f) => <removed>" "$name:1:7: $long => (h λ)" "$name:2:3: (g 2) => (h λ)" >changes
listing 0 changes --write '(patch (replace (form g) (h λ)) (remove (form f)))' "$name"
printf ' 🙂 (h λ)\r\n  (h λ)' | cmp - "$name"
