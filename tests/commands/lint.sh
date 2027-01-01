#!/usr/bin/env bash
# Exercises the installed-command lint examples directly against a checkout.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH"
cd "$repo"
./dx test support/vendor/analysis/*.test.dx support/flow-{lint,source}.test.dx
source "$repo/tests/release-loop.sh"
mkdir "$work/rules"
check_lint_example "$repo/releases/v0.5.0.md"
check_lint_rules "$work/rules"

# An unmodified source has already passed the checked binding query.
(
  mkdir "$work/preview" "$work/bin"
  cd "$work/preview"
  export engine="$(command -v wasmtime)" trace="$work/checks" lint_source="$PWD/value.dx"
  cat >"$work/bin/wasmtime" <<'SH'
#!/usr/bin/env bash
set -eu
case " $* " in
  *" --entry draft.dx inspect "*) echo bindings >> "$trace" ;;
  *" --entry draft.dx check "*)
    echo check >> "$trace"
    if [[ -f $lint_source.changed ]]; then
      mv "$lint_source.changed" "$lint_source"
    fi ;;
esac
exec "$engine" "$@"
SH
  chmod 700 "$work/bin/wasmtime"
  export PATH="$work/bin:$PATH"
  echo '(export/fn count [] i32/T 5)' > value.dx
  echo '(import value) (fn f [(p i32/T)] i32/T (let (n i32/T) (value/count) 42))' > draft.dx
  sed 's/(n i32\/T)/(_ i32\/T)/' draft.dx > expected
  dx lint --preview-fix draft.dx | cmp expected -
  dx lint --preview-fix --stdin-file draft.dx < expected | cmp expected -
  printf '%s\n' bindings check bindings | cmp - "$trace"
  # A dependency can change between obtaining the binding report and checking the proposal.
  echo '(export/fn count [] bool/T false)' > "$lint_source.changed"
  expect_status 1 dx lint --preview-fix draft.dx > rejected 2> error
  [[ ! -s rejected ]]
  grep -Fq 'bool/T' error
  printf '%s\n' bindings check bindings bindings check | cmp - "$trace"
)

# Check the source mappings from the flow example against a live report.
(
  set -- std/map.dx std/cli.dx std/array.dx std/text.dx std/command.dx
  for path in support/check-flow.dx support/flow-source.dx support/vendor/analysis/*.dx; do
    set -- "$@" "${path#support/}=$path"
  done
  ./dx calls --bindings support/check-flow.dx |
    ./dx run --read-dir . support/check-flow.dx "$@"
) >"$work/self"
grep -q '^unit checked ' "$work/self"
grep -q '^encoding checked ' "$work/self"
