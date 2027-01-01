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

# Let an enclosing manifest supply the import root for every view of the same draft.
(
  cd "$work"
  mkdir -p nested/src/ui
  echo '(library "nested" (source "src"))' > nested/lib.dx
  echo '(export/fn count [] i32/T 42)' > nested/src/value.dx
  echo '(import value) (fn f [] i32/T (let spare (value/count) 7))' > nested/src/ui/view.dx
  sed 's/spare/_/' nested/src/ui/view.dx > revised
  expect_status 3 dx lint --deny-warnings nested > warnings 2> errors
  [[ ! -s errors ]]
  grep -Fq "nested/src/ui/view.dx:" warnings
  grep -Fq "No read of 'spare'" warnings
  dx lint --workspace . --preview-fix --stdin-file nested/src/ui/new.dx < nested/src/ui/view.dx | cmp - revised
  [[ ! -e nested/src/ui/new.dx ]]
  dx lint --workspace . --rule all --sexp nested/src/ui/view.dx > saved
  dx lint --workspace . --rule all --sexp --stdin-file nested/src/ui/view.dx < nested/src/ui/view.dx | cmp - saved
  grep -Fq '"nested/src/value.dx"' saved
  expect_status 1 dx lint --workspace nested/src --preview-fix nested/src/ui/view.dx > denied 2> no-library
  [[ ! -s denied ]]
  grep -Fq 'value.dx: not found' no-library

  # The project and toolchain can each supply a file called std/cli.dx.
  mkdir -p local/std
  echo '(library "local")' > local/lib.dx
  echo '(import std/cli) (fn run [] unit/T (let extra 1 (cli/println "hello")))' > local/std/cli.dx
  dx lint --workspace local --rule all --sexp local/std/cli.dx > both
  grep -Fq '"./std/cli.dx"' both
  grep -Fq '"std/cli.dx"' both
  dx lint --workspace local --rule all --sexp --stdin-file local/std/cli.dx < local/std/cli.dx | cmp - both
)

# The source stays a module when a loose caller establishes its import root.
(
  cd "$work"
  mkdir -p loose/app/shared
  cd loose
  echo '(import bridge)' > app/main.dx
  echo '(import shared/price)' > app/bridge.dx
  echo '(export/fn cost [] i32/T 3)' > app/shared/cost.dx
  echo '(import shared/cost) (export/fn price [] i32/T (let spare (cost/cost) 7))' > app/shared/price.dx
  sed 's/spare/_/' app/shared/price.dx > revised
  expect_status 3 dx lint --deny-warnings app > warnings 2> errors
  [[ ! -s errors ]]
  grep -Fq "No read of 'spare'" warnings
  dx lint --workspace . --preview-fix app/shared/price.dx | cmp - revised
  dx lint --workspace . --rule all --sexp app/shared/price.dx > saved
  grep -Fq '"app/shared/cost.dx"' saved
  dx lint --workspace . --rule all --sexp --stdin-file app/shared/price.dx < app/shared/price.dx | cmp - saved
  mv app/shared/price.dx draft
  dx lint --workspace . --preview-fix --stdin-file app/shared/price.dx < draft | cmp - revised
  [[ ! -e app/shared/price.dx ]]
  mv draft app/shared/price.dx
  expect_status 1 dx lint --workspace app/shared --preview-fix app/shared/price.dx > denied 2> no-caller
  [[ ! -s denied ]]
  grep -Fq 'shared/cost.dx: not found' no-caller

  # A file at the expected path does not prove which caller, if any, supplies the root.
  mkdir shared
  echo '(export/fn cost [] i32/T 5)' > shared/cost.dx
  echo '(import app/shared/price)' > other.dx
  expect_status 1 dx lint --workspace . --preview-fix app/shared/price.dx > rejected 2> conflict
  [[ ! -s rejected ]]
  grep -Fq 'different import roots' conflict
  mv other.dx unrelated
  mv app/bridge.dx moved
  expect_status 1 dx lint --workspace . --rule all app/shared/price.dx > orphan 2> missing
  [[ ! -s orphan ]]
  grep -Fq 'shared/cost.dx: not found' missing
)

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
