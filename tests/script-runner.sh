#!/usr/bin/env bash
# Exercises focused shell groups independently of the checkout compiler.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-script-runner.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
# Check the real inventory before exercising selection in a disposable repository.
entries=" "
registered=" "
native_scripts=" "
browser=" "
source_names=()
source_scripts=()
while read -r scope name kind script flag; do
  if [[ $scope == all && ( $kind == node || $kind == wasi ) ]]; then
    entries+="$script=$name "
  fi
  if [[ $scope == all && $kind == node && $script == --test && $flag == *.test.mjs ]]; then
    [[ -f $repo/$flag && ! -L $repo/$flag ]] || exit 1
    browser+="$name "
    script=$flag
  elif [[ $scope == native && $kind == bash && -z $flag ]]; then
    [[ -f $repo/$script && ! -L $repo/$script ]] || exit 1
    native_scripts+="$name "
  elif [[ $kind == script ]]; then
    [[ $scope == all && -f $repo/$script && ( -z $flag || $flag == --native || $flag == --exports || $flag == --check || $flag == --compiler ) ]] || {
      echo "Invalid script group $name" >&2
      exit 1
    }
    registered+="$name "
  else continue
  fi
  # Read each script once and retain only possible application consumers.
  source_text=$(<"$repo/$script")
  # This script creates its application files in the disposable repository below.
  if [[ $name != script-runner && ( $source_text == *examples/* || $source_text == *tests/fixtures/cli/* || $source_text == *tests/fixtures/component/* ) ]]; then
    source_names+=("$name")
    source_scripts+=("$source_text")
  fi
done < "$repo/tests/command-groups.txt"

# An exported CDPATH can redirect cd or add its path to command output.
# Scripts that find the checkout from their own location must clear it first.
for script in "$repo"/tools/*.sh "$repo"/tests/*.sh; do
  cleared=
  while IFS= read -r line; do
    case $line in
      'unset '*CDPATH*) cleared=1 ;;
      *'cd '*'dirname '*'"$0"'*|*'cd '*'BASH_SOURCE['*)
        if [[ -z $cleared ]]; then
          echo "Clear CDPATH before changing directory in ${script#"$repo/"}" >&2
          exit 1
        fi ;;
    esac
  done < <(if IFS= read -r line < "$script" && [[ $line == '#!'* ]]; then cat "$script"; fi)
done

# Without a template, mktemp on macOS ignores TMPDIR and leaves files outside the directory chosen for the job.
# Split the pattern so this script does not match itself.
untemplated=$(find "$repo"/{bench,tests,tools,verify} -name '*.sh' -type f -exec grep -lF '$(mktemp -d'')' {} + 2>/dev/null || :)
if [[ -n $untemplated ]]; then
  printf 'Pass mktemp a template under TMPDIR in %s\n' "$untemplated" >&2
  exit 1
fi

# Match literal path bytes without changing the locale for the runner checks below.
check_consumers() {
  local LC_ALL=C path=$1 consumers=$2 i
  for i in "${!source_names[@]}"; do
    [[ ${source_scripts[i]} == *"$path"* ]] || continue
    if [[ " $consumers " != *" ${source_names[i]} "* ]]; then
      echo "Missing command group ${source_names[i]} for $path" >&2
      exit 1
    fi
  done
}

while read -r path consumers; do
  [[ -f $repo/$path && -n $consumers ]] || { echo "Invalid command input $path" >&2; exit 1; }
  # New literal consumers must join the selection even when a fixture already has other users.
  if [[ $path == examples/* || $path == tests/fixtures/cli/* || $path == tests/fixtures/component/* ]]; then check_consumers "$path" "$consumers"; fi
  read -r -a groups <<< "$consumers"
  for group in "${groups[@]}"; do
    [[ $registered == *" $group "* || ( ( $path == tests/fixtures/* || $path == examples/* ||
         $path == tools/example.sh || $path == tools/examples.txt ) && $native_scripts == *" $group "* ) ||
       ( ( $path == examples/* || $path == host/* || $path == support/vendor/* ) && $browser == *" $group "* ) ||
       ( $path == tests/*.mjs && $entries == *" $path=$group "* ) ]] || { echo "Unknown command group $group for $path" >&2; exit 1; }
  done
done < "$repo/tests/command-inputs.txt"
# Keep every invocation independent of a caller using a temporary index or object directory.
while read -r variable; do unset "$variable"; done < <(git rev-parse --local-env-vars)
cd "$work"
mkdir -p 'sample suite/tests' bin
cp "$repo/tests/"{commands,command-time,group-runner,run-wasm}.sh 'sample suite/tests/'
source "$repo/tests/command-time.sh"
{
  report_command_time first 0.99
  report_command_time second 0.:0
  report_command_time third 12,34
  report_command_time total 19.:0
} 2> durations
printf 'first 0.99s\nsecond 1.00s\nthird 12.34s\ntotal 20.00s\n' | cmp - durations
runner="$work/sample suite/tests/commands.sh"
cat > bin/node <<'SH'
#!/bin/sh
printf '%s\n' "$@" > "$calls"
exit 39
SH
chmod +x bin/node
export PATH="$work/bin:$PATH" calls="$work/calls" DX_COMPILER=stale.wasm
: > 'candidate compiler.wasm'
cd 'sample suite/tests'
cat > command-groups.txt <<'GROUPS'
all before node --test tests/view.test.mjs
all first script tests/first.sh --native
all second script tests/second.sh
all bad script tests/bad.sh
all proof script tests/flags.sh --check
all model script tests/flags.sh --compiler
all script-runner script tests/inventory.sh
all slow script tests/slow.sh
all silent script tests/silent.sh
all command-exports script tests/run-wasm.sh --exports
native extra bash extra.sh
all after wasi tests/after.mjs
GROUPS
printf '%s\n' '[[ $# == 0 && -f $DX_COMPILER ]] && echo extra' > ../extra.sh
printf '%s\n' 'echo inventory' > inventory.sh
printf '%s\n' 'printf "%s\\n" "$@"' > flags.sh
cat > slow.sh <<'SH'
for ((n=0; n<500; n++)); do
  if [[ -f release ]]; then echo slow; exit 0; fi
  sleep 0.01
done
exit 91
SH
printf '%s\n' 'exit 9' > silent.sh
cat > first.sh <<'SH'
set -eu
test -f "$DX_COMPILER"
test "$DX_CACHE_DIR" != "$PWD"
printf '%s\n' "$DX_COMPILER" "$@"
printf '%s\n' "$DX_CACHE_DIR" > "$PWD/cache"
SH
printf '%s\n' 'test "$#" = 0 || exit 8' 'echo second' > second.sh
printf '%s\n' 'echo diagnostic >&2' 'exit 7' > bad.sh
cd "$work"

selected=(--compiler 'candidate compiler.wasm')
bash "$runner" first --native "${selected[@]}" second first > actual
printf '%s\n' "$work/candidate compiler.wasm" --native second 'dX command checks passed' | cmp - actual
[[ ! -e $(< 'sample suite/cache') ]] || exit 1
bash "$runner" "${selected[@]}" proof model > flags
printf '%s\n' --check --compiler "$work/candidate compiler.wasm" 'dX command checks passed' | cmp - flags
bash "$runner" --native "${selected[@]}" proof model | cmp - flags
# A native Bash group needs the native selection even when the flag follows the name.
bash "$runner" "${selected[@]}" extra --native second extra > named
printf '%s\n' extra second 'dX command checks passed' | cmp - named
status=0
calls="$work/disabled" bash "$runner" "${selected[@]}" extra || status=$?
[[ $status == 39 ]] || exit 1
printf '%s\n' "${runner%.sh}.mjs" "${selected[@]}" extra | cmp - disabled
status=0
calls="$work/native-mix" bash "$runner" --native "${selected[@]}" extra before || status=$?
[[ $status == 39 ]] || exit 1
printf '%s\n' "${runner%.sh}.mjs" --native "${selected[@]}" extra before | cmp - native-mix
status=0
bash "$runner" "${selected[@]}" --jobs 1 bad second > continued 2> errors || status=$?
[[ $status == 1 ]] || exit 1
printf 'second\n' | cmp - continued
printf 'diagnostic\nbad failed (7)\n' | cmp - errors
# A late parse error must fail the group even when cleanup succeeds on Bash 3.2.
printf '%s\n' 'set -e' "trap ':' EXIT" 'true' 'if )' >| 'sample suite/tests/bad.sh'
status=0
bash "$runner" "${selected[@]}" bad > invalid-output 2> invalid-error || status=$?
[[ $status == 1 && ! -s invalid-output ]] || exit 1
grep -Fxq 'bad failed (2)' invalid-error
# Bash 3.2 can also return success when an EXIT trap follows a failed variable expansion.
printf '%s\n' 'set -eu' "trap ':' EXIT" 'unset absent' 'true' ': "$absent"' >| 'sample suite/tests/bad.sh'
status=0
LC_ALL=C bash "$runner" "${selected[@]}" --timings bad second > expansion-output 2> expansion-error || status=$?
[[ $status == 1 ]] || exit 1
printf 'second\n' | cmp - expansion-output
grep -Fq 'absent: unbound variable' expansion-error
grep -Fxq 'bad failed (1)' expansion-error
status=0
bash "$runner" --compiler absent.wasm first 2> missing || status=$?
[[ $status == 2 && ! -e calls ]] || exit 1
printf '%s\n' '--compiler requires a standalone compiler file' | cmp - missing

status=0
bash "$runner" --jobs 0 second 2> invalid || status=$?
[[ $status == 2 && ! -e calls ]] || exit 1
printf '%s\n' '--jobs requires a positive integer' | cmp - invalid

# A free slot must run the third group while the first is still waiting.
bash "$runner" "${selected[@]}" --timings --jobs=2 slow second silent > live 2> times &
child=$!
for ((n=0; n<500; n++)); do
  if [[ -s times ]] && grep -Fq 'silent failed (9)' times; then break; fi
  sleep 0.01
done
: > 'sample suite/release'
status=0
wait "$child" || status=$?
[[ $status == 1 && ! -e calls ]] || exit 1
printf 'second\nslow\n' | cmp - live
sed -E 's/ [0-9]+[.][0-9]{2}s$//' times > labels
printf 'second\nsilent\nsilent failed (9)\nslow\ntotal\n' | cmp - labels

# Exercise the Wasm runner with a third group that releases the first worker.
wasm="$work/sample suite/tests/run-wasm.sh"
candidate="$work/candidate compiler.wasm"
# Publish only completed helper builds and isolate copies and subsequent invocations.
check_helper_builds() (
  mkdir -p 'helper suite/tests/wasm/reuse'
  cd 'helper suite'
  cp "$repo/tests/"{run-wasm,group-runner}.sh tests/
  cp "$repo/tests/wasm/"{group,recovery}.sh tests/wasm/
  mkdir tests/commands
  cp "$repo/tests/commands/binary.sh" tests/commands/
  printf 'reuse module\n' >tests/wasm-groups.txt
  : > tests/wasm/inputs.txt
  : > tests/wasm/reuse/check.dx
  cat > tests/wasm/reuse/run.sh <<'SH'
produce() {
  echo built >> builds
  printf 'first'
  if [[ -e fail ]]; then rm fail; return 7; fi
  sleep 0.02
  printf ' second'
}
build_helper sample produce
[[ $(<"$work/sample.wasm") == 'first second' ]] || exit 1
echo changed >>"$work/sample.wasm"
SH
  for jobs in 1 2; do
    bash tests/run-wasm.sh --compiler "$candidate" --jobs "$jobs" reuse reuse reuse >"success-$jobs"
    printf 'reuse passed\nreuse passed\nreuse passed\n' | cmp - "success-$jobs"
    # Without a lock, up to one build per worker can start before the first publication.
    limit=$jobs
    if command -v flock >/dev/null; then limit=1; fi
    count=$(wc -l < builds)
    if (( count < 1 || count > limit )); then
      printf 'Unexpected helper count for --jobs %d (got %d, limit %d)\n' "$jobs" "$count" "$limit" >&2
      exit 1
    fi
    rm builds
  done
  : > fail
  status=0
  bash tests/run-wasm.sh --compiler "$candidate" --jobs 1 reuse reuse >retry 2>error || status=$?
  [[ $status == 1 && $(wc -l < builds) -eq 2 ]] || exit 1
  printf 'reuse passed\n' | cmp - retry
  printf 'reuse failed (7)\n' | cmp - error

  # An expansion error in a sourced fixture must never print a passing group.
  printf '%s\n' 'unset absent_fixture' 'echo "$absent_fixture"' >| tests/wasm/reuse/run.sh
  if bash tests/run-wasm.sh --compiler "$candidate" reuse >incomplete 2>diagnostic; then exit 1; fi
  [[ ! -s incomplete ]] || exit 1
  grep -Fq absent_fixture diagnostic

  # Check repeated and partial rows after a fixture switches its work directory.
  cat >| tests/wasm/reuse/run.sh <<'SH'
work=$work/nested
mkdir "$work"
printf '%032d\000\001\177\200\377' 0 >"$work/test bytes.wasm"
row='"\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30\30"'
binary_module 'test bytes' '$sample' >"$work/module.wast"
printf '%s\n' '(module $sample binary' "$row" "$row" '"\00\01\7f\80\ff"' ')' | cmp - "$work/module.wast"
if binary_module missing >/dev/null 2>&1; then exit 1; fi
SH
  bash tests/run-wasm.sh --compiler "$candidate" reuse >encoded
  printf 'reuse passed\n' | cmp - encoded

  # Test the counter with a padded result and a utility that fails after writing its count.
  cat >| tests/wasm/reuse/run.sh <<'SH'
build_helper() { :; }
source tests/wasm/recovery.sh
wc() {
  local n
  n=$(command wc "$@") || return 1
  printf '%8d\n' "$n"
  return "$counter_status"
}
printf '%s\n' '(fn a)(fn b)' > "$work/two.dx"
count_forms two '(fn ' 2
count_forms two '(struct ' 0
SH
  counter_status=0 bash tests/run-wasm.sh --compiler "$candidate" reuse >counted
  printf 'reuse passed\n' | cmp - counted
  if counter_status=1 bash tests/run-wasm.sh --compiler "$candidate" reuse >partial; then exit 1; fi
  [[ ! -s partial ]] || exit 1
)
check_helper_builds

for group in bytes calls new-group; do
  mkdir -p "sample suite/tests/wasm/$group"
  : > "sample suite/tests/wasm/$group/check.dx"
  : > "sample suite/tests/wasm/$group/run.sh"
done
cat > 'sample suite/tests/wasm/group.sh' <<'SH'
set -eu
[[ -f $3 ]] || exit 1
case $2 in
  --compiler)
    case $1 in
      bytes)
        for ((n=0; n<500; n++)); do
          if [[ -f released ]]; then exit 0; fi
          sleep 0.01
        done
        exit 92 ;;
      export-bytes) echo export-bytes >> export-calls ;;
      calls) echo 'unexpected call' >&2; exit 8 ;;
      new-group) : > released ;;
    esac ;;
  --adapter)
    case $1 in
      export-bytes) exit 91 ;;
      bytes) : > first ;;
      new-group) test -f first ;;
    esac ;;
  *) exit 93 ;;
esac
SH
status=0
bash "$wasm" --compiler "$candidate" --jobs 2 bytes calls new-group > wasm-out 2> wasm-err || status=$?
[[ $status == 1 && ! -e calls ]] || exit 1
printf 'bytes passed\nnew-group passed\n' | cmp - wasm-out
printf 'unexpected call\ncalls failed (8)\n' | cmp - wasm-err
bash "$wasm" --adapter "$candidate" --jobs 1 bytes new-group > adapter-out
printf 'bytes passed\nnew-group passed\n' | cmp - adapter-out

# A checker without its build script leaves the entire request with the shared runner.
mkdir 'sample suite/tests/wasm/other'
: > 'sample suite/tests/wasm/other/check.dx'
status=0
calls="$work/wasm-calls" bash "$wasm" --adapter "$candidate" --jobs 2 bytes other > wasm-mixed || status=$?
[[ $status == 39 && ! -s wasm-mixed ]] || exit 1
printf '%s\n' --disable-warning=ExperimentalWarning tests/focused.mjs --adapter "$candidate" --jobs 2 bytes other | cmp - wasm-calls

# Only shared groups run, and a malformed inventory must fail before the first job.
inventory='sample suite/tests/wasm-groups.txt'
printf '%s\n' 'bytes module export-bytes' 'calls focused' 'other command' 'new-group module' > "$inventory"
# A command-only group stays unavailable to adapters after it gains a dX checker.
: > 'sample suite/tests/wasm/other/run.sh'
status=0
calls="$work/adapter-only" bash "$wasm" --adapter "$candidate" other > adapter-only-out || status=$?
[[ $status == 39 && ! -s adapter-only-out ]] || exit 1
grep -qx 'tests/focused.mjs' adapter-only
rm 'sample suite/tests/wasm/other/run.sh'
bash "$wasm" --shared --list > shared-list
printf 'bytes\nnew-group\n' | cmp - shared-list
bash "$wasm" --shared --adapter "$candidate" --jobs 1 > shared-adapter
bash "$wasm" --shared --compiler "$candidate" --jobs 2 > shared-command
cmp shared-adapter shared-command
printf 'bytes passed\nnew-group passed\n' | cmp - shared-command
bash "$wasm" --exports --list | grep -qx export-bytes
bash "$wasm" --exports --compiler "$candidate" | grep -qx 'export-bytes passed'
bash "$wasm" --compiler "$candidate" export-bytes | grep -qx 'export-bytes passed'
grep -qx export-bytes 'sample suite/export-calls'
rm 'sample suite/export-calls'
bash "$runner" --native --compiler "$candidate" --jobs 1 command-exports > exports-output
printf 'export-bytes passed\ndX command checks passed\n' | cmp - exports-output
printf 'export-bytes\n' | cmp - 'sample suite/export-calls'
rm 'sample suite/export-calls'
if bash "$wasm" --exports --adapter "$candidate" --list 2>/dev/null; then exit 1; fi
for row in 'other module' 'bytes module' 'bad unknown' 'new-group focused alias' \
    'new-group module bytes' 'new-group module bad extra'; do
  printf '%s\n' 'bytes module' "$row" >| "$inventory"
  if bash "$wasm" --shared --compiler "$candidate" >| unexpected 2>/dev/null; then exit 1; fi
  [[ ! -s unexpected && ! -e calls ]] || exit 1
done
printf 'calls focused\n' >| "$inventory"
if bash "$wasm" --shared --list 2>/dev/null; then exit 1; fi
if bash "$wasm" --exports --list 2>/dev/null; then exit 1; fi
printf '%s\n' 'bytes module export-bytes' 'calls module' 'new-group module' 'cli-sample command' >| "$inventory"

# Exercise change discovery in an isolated repository with a space in its path.
check_change_discovery() (
  cd 'sample suite'
  git init -q
  printf '%s\n' 'one.dx first' 'both.dx second first' 'missing.dx absent' > tests/command-inputs.txt
  mkdir -p docs/guide
  : >docs/guide/example.md
  echo 'docs/guide/example.md second first' >>tests/command-inputs.txt
  mkdir -p plugins/vscode/src plugins/dx-language/skills/dx
  : >plugins/vscode/README.md
  : >plugins/dx-language/skills/dx/SKILL.md
  printf '%s\n' 'plugins/vscode/README.md first' 'plugins/dx-language/skills/dx/SKILL.md second' >>tests/command-inputs.txt
  mkdir tests/fixtures
  : >tests/fixtures/existing.dx
  : >tests/fixtures/command.dx
  echo 'tests/fixtures/command.dx extra' >>tests/command-inputs.txt
  : >tests/fixtures/shared.dx
  echo 'tests/fixtures/shared.dx first second' >>tests/command-inputs.txt
  : >tests/fixtures/known.dx
  printf '%s\n' 'tests/fixtures/known.dx first' >>tests/command-inputs.txt
  mkdir -p tests/commands
  : >tests/commands/common.sh
  printf '%s\n' 'tests/commands/common.sh first second' >>tests/command-inputs.txt
  : >tests/after.mjs
  : >tests/view.test.mjs
  mkdir -p host support/vendor/frame
  : >host/drawing.dx
  : >support/lib.dx
  : >support/vendor/frame/lib.dx
  : >support/vendor/frame/canvas.dx
  printf '%s\n' 'host/drawing.dx before' 'support/vendor/frame/canvas.dx second before' >>tests/command-inputs.txt
  mkdir -p examples/scene tools
  : >tools/examples.txt
  : >tools/example.sh
  echo 'tools/examples.txt first extra' >>tests/command-inputs.txt
  : >examples/scene/lib.dx
  : >examples/tasks.dx
  echo 'examples/tasks.dx first extra' >> tests/command-inputs.txt
  printf '%s\n' 'tests/after.mjs after' >>tests/command-inputs.txt
  : >one.dx
  mkdir tests/wasm/cli-sample
  : >tests/wasm/cli-sample/check.dx
  : >tests/wasm/cli-sample/run.sh
  : >tests/wasm/cli-sample/input.wat
  printf '%s\n' 'tests/wasm/wasi.wast bytes new-group' 'tests/wasm/trace.dx bytes other' > tests/wasm/inputs.txt
  echo 'plugins/vscode/sample.dx bytes' >>tests/wasm/inputs.txt
  printf 'sample\n' > tests/wasm/bytes/input.dx
  git add -f .
  git -c user.name=Fixture -c user.email=test@example.invalid -c commit.gpgSign=false commit -qm base
  : > spec.md
  : > docs/guide/notes.md
  bash "$runner" --list > ../portable
  printf '%s\n' before first second bad proof model script-runner slow silent command-exports after | cmp - ../portable
  bash "$runner" --native --list > ../native
  printf '%s\n' before first second bad proof model script-runner slow silent command-exports extra after | cmp - ../native
  bash "$runner" --list --changed > ../empty
  [[ ! -s ../empty ]] || exit 1
  # Match a native-only fixture without dispatching unrelated portable groups.
  echo change >>tests/fixtures/command.dx
  bash "$runner" --list --changed 2> ../native-hint | cmp - ../empty
  grep -Fq 'Use --native to include extra' ../native-hint
  bash "$runner" --native --list --changed | cmp - <(printf 'extra\n')
  bash "$runner" --native --compiler "$candidate" --changed | cmp - <(printf 'extra\ndX command checks passed\n')
  git restore -- tests/fixtures/command.dx
  # An example may feed both packaging and a native terminal check.
  echo change >>examples/tasks.dx
  bash "$runner" --list --changed 2> ../native-example | cmp - <(printf 'first\n')
  grep -Fq 'Use --native to include extra for examples/tasks.dx' ../native-example
  bash "$runner" --native --list --changed | cmp - <(printf 'first\nextra\n')
  git restore -- examples/tasks.dx
  # The catalog and the native script itself must select the same terminal checks.
  echo change >>tools/examples.txt
  bash "$runner" --list --changed 2> ../native-catalog | cmp - <(printf 'first\n')
  grep -Fq 'Use --native to include extra for tools/examples.txt' ../native-catalog
  bash "$runner" --native --list --changed | cmp - <(printf 'first\nextra\n')
  git restore -- tools/examples.txt
  echo 'tools/example.sh extra' >>tests/command-inputs.txt
  bash "$runner" --native --list --changed | cmp - <(printf 'script-runner\nextra\n')
  git restore -- tests/command-inputs.txt
  echo '# Change the native command group.' >>extra.sh
  bash "$runner" --list --changed 2> ../native-script | cmp - ../empty
  grep -Fq 'Use --native to include extra for extra.sh' ../native-script
  bash "$runner" --native --list --changed | cmp - <(printf 'extra\n')
  git restore -- extra.sh
  # The editor runs its own tests, but an explicitly mapped input still selects its consumers.
  : >plugins/vscode/src/editor.ts
  bash "$runner" --list --changed | cmp - ../empty
  bash "$wasm" --list --changed | cmp - ../empty
  echo edited >>plugins/dx-language/skills/dx/SKILL.md
  echo edited >>plugins/vscode/README.md
  bash "$runner" --list --changed | cmp - <(printf 'second\nfirst\n')
  bash "$wasm" --list --changed | cmp - ../empty
  rm plugins/vscode/README.md
  bash "$runner" --list --changed 2> ../missing-editor | cmp - ../portable
  grep -Fq 'plugins/vscode/README.md' ../missing-editor
  git restore plugins/vscode/README.md plugins/dx-language/skills/dx/SKILL.md
  : >plugins/vscode/sample.dx
  bash "$wasm" --adapter "$candidate" --list --changed | cmp - <(printf 'bytes\n')
  rm plugins/vscode/sample.dx
  : >shared.dx
  bash "$runner" --list --changed 2> ../editor-shared | cmp - ../portable
  bash "$wasm" --list --changed 2> ../wasm-shared | grep -qx '@full'
  rm shared.dx plugins/vscode/src/editor.ts
  # Editing a browser asset selects the test that packages it.
  echo edited >>host/drawing.dx
  bash "$runner" --list --changed | cmp - <(printf 'before\n')
  git restore host/drawing.dx
  echo edited >>support/vendor/frame/canvas.dx
  bash "$runner" --list --changed | cmp - <(printf 'second\nbefore\n')
  git restore support/vendor/frame/canvas.dx
  # A guide can supply a fixture even when adjacent prose needs no command checks.
  echo edited >>docs/guide/example.md
  bash "$runner" --list --changed | cmp - <(printf 'second\nfirst\n')
  rm docs/guide/example.md
  bash "$runner" --list --changed 2> ../missing-guide | cmp - ../portable
  grep -Fq 'docs/guide/example.md' ../missing-guide
  git restore docs/guide/example.md
  # A mixed selection reaches the existing runner with the original options and no base revision.
  echo edited >>tests/after.mjs
  echo edited >>tests/first.sh
  bash "$runner" --list --changed HEAD | cmp - <(printf 'after\nfirst\n')
  status=0
  calls="$work/mixed-entry" bash "$runner" --native --compiler "$candidate" --changed HEAD || status=$?
  [[ $status == 39 ]] || exit 1
  printf '%s\n' "$PWD/tests/commands.mjs" --native --compiler "$candidate" after first | cmp - ../mixed-entry
  # A second, unclassified input must still broaden the entire request.
  : >tests/shared.mjs
  bash "$runner" --list --changed 2> ../shared-reason | cmp - ../portable
  grep -Fq 'tests/shared.mjs' ../shared-reason
  rm tests/shared.mjs
  git restore tests/first.sh tests/after.mjs
  # An existing application can add a WIT pilot and share the manifest with a browser scene.
  mkdir examples/scene/wit
  : >examples/scene/pilot.test.dx
  : >examples/scene/wit/lib.wit
  printf '%s\n' 'examples/scene/lib.dx second before' 'examples/scene/pilot.test.dx second' \
    'examples/scene/wit/lib.wit second' >> tests/command-inputs.txt
  bash "$runner" --list --changed | cmp - <(printf 'script-runner\nsecond\nbefore\n')
  echo edited >>examples/scene/lib.dx
  bash "$runner" --list --changed | cmp - <(printf 'second\nbefore\nscript-runner\n')
  status=0
  calls="$work/scene-entry" bash "$runner" --compiler "$candidate" --changed || status=$?
  [[ $status == 39 ]] || exit 1
  printf '%s\n' "$PWD/tests/commands.mjs" --compiler "$candidate" second before script-runner | cmp - ../scene-entry
  git restore examples/scene/lib.dx
  mv examples/scene/wit ../other-wit
  ln -s "$work/other-wit" examples/scene/wit
  bash "$runner" --list --changed 2>../linked-wit | cmp - ../portable
  grep -Fq 'Changed command mapping' ../linked-wit
  rm examples/scene/wit examples/scene/pilot.test.dx
  git restore tests/command-inputs.txt
  # New scripts and fixture mappings can land together without running unrelated groups.
  mkdir -p tests/commands
  printf '%s\n' 'echo "added $*"' >tests/commands/added.sh
  file=tests/command-groups.txt
  {
    head -n 1 "$file"
    echo 'all added script tests/commands/added.sh --compiler'
    tail -n +2 "$file"
  } >../groups
  cp ../groups "$file"
  git add "$file"
  bash "$runner" --list --changed >../new-script
  printf 'script-runner\nadded\n' | cmp - ../new-script
  printf 'all another script tests/commands/added.sh --native\n' >>"$file"
  printf 'tests/fixtures/existing.dx added second\n' >>tests/command-inputs.txt
  # Insert a group between the old consumers without touching the shared helper.
  sed 's/common.sh first second/common.sh first added second/' tests/command-inputs.txt >../expanded
  cp ../expanded tests/command-inputs.txt
  bash "$runner" --list --changed >../new-both
  printf 'script-runner\nadded\nanother\nsecond\n' | cmp - ../new-both
  bash "$runner" --native --jobs 1 --compiler "$candidate" --changed >../new-run
  printf 'inventory\nadded --compiler %s\nadded --native\nsecond\ndX command checks passed\n' "$candidate" |
    cmp - ../new-run
  git restore --staged --worktree "$file" tests/command-inputs.txt
  # Verify the inventory itself triggers fallback before untracked files are considered.
  expect_broad_inventory() {
    bash "$runner" --list --changed >|../group-list 2>|../group-why
    grep -q 'Changed command mapping requires the full command suite' ../group-why
    bash "$runner" --list | cmp - ../group-list
    git restore "$file"
  }
  ln -s added.sh tests/commands/alias.sh
  for row in 'all first script tests/commands/added.sh' 'all before script tests/commands/added.sh' \
      'all new script tests/commands/absent.sh' 'all new script tests/commands/alias.sh' \
      'all new script tests/commands/added.sh --unknown' 'native new script tests/commands/added.sh' \
      'all new node tests/commands/added.sh' 'all new script tests/first.sh'; do
    printf '%s\n' "$row" >>"$file"
    expect_broad_inventory
  done
  rm tests/commands/alias.sh
  cp ../groups "$file"
  printf 'all added script tests/commands/added.sh\n' >>"$file"
  expect_broad_inventory
  # Inserting a valid group cannot mask a removed, reordered or replaced row.
  for change in '1d' '1h;1d;3G' 's/first.sh/second.sh/'; do
    sed "$change" ../groups >|"$file"
    expect_broad_inventory
  done
  rm tests/commands/added.sh
  # Existing support tools and vendored libraries can introduce new fixtures without selecting unrelated groups.
  : >support/README.md
  : >support/trace.dx
  : >support/trace.test.dx
  : >support/vendor/frame/label.dx
  printf '%s\n' 'support/README.md first' 'support/trace.dx first second' 'support/trace.test.dx second' \
    'support/vendor/frame/label.dx second before' >>tests/command-inputs.txt
  bash "$runner" --list --changed | cmp - <(printf 'script-runner\nfirst\nsecond\nbefore\n')
  git restore tests/command-inputs.txt
  rm support/README.md support/trace.dx support/trace.test.dx support/vendor/frame/label.dx
  # New library roots, linked directories and manifests still require integration.
  mkdir support/vendor/fresh
  : >support/vendor/fresh/lib.dx
  : >support/vendor/fresh/sample.dx
  ln -s frame support/vendor/alias
  for input in support/lib.dx support/vendor/frame/lib.dx support/vendor/fresh/sample.dx support/vendor/alias/canvas.dx; do
    echo "$input first" >>tests/command-inputs.txt
    bash "$runner" --list --changed 2>|../support-why | cmp - ../portable
    grep -Fq 'Changed command mapping' ../support-why
    git restore tests/command-inputs.txt
  done
  rm support/vendor/alias support/vendor/fresh/sample.dx support/vendor/fresh/lib.dx
  rmdir support/vendor/fresh
  # A verifier and its tests can share an existing consumer.
  mkdir -p verify
  : >verify/answer.dx
  : >verify/answer.test.dx
  printf '%s\n' 'verify/answer.dx first second' 'verify/answer.test.dx second' >>tests/command-inputs.txt
  bash "$runner" --list --changed | cmp - <(printf 'script-runner\nfirst\nsecond\n')
  : >verify/answer.sh
  echo 'verify/answer.sh first' >>tests/command-inputs.txt
  bash "$runner" --list --changed 2>../unlisted-verifier | cmp - ../portable
  grep -Fq 'Changed command mapping' ../unlisted-verifier
  git restore tests/command-inputs.txt
  rm verify/answer.dx verify/answer.test.dx verify/answer.sh
  # The staged command and its untracked shared reader select each consumer once.
  mkdir -p examples/shared
  : >examples/README.md
  : >examples/filter.dx
  : >examples/shared/input.dx
  printf '%s\n' 'examples/filter.dx second' 'examples/shared/input.dx first second' >>tests/command-inputs.txt
  git add examples/filter.dx tests/command-inputs.txt
  bash "$runner" --list --changed | cmp - <(printf 'second\nscript-runner\nfirst\n')
  bash "$runner" --jobs 1 --compiler "$candidate" --changed >../app-run
  printf 'second\ninventory\n%s\ndX command checks passed\n' "$candidate" | cmp - ../app-run
  git restore cache
  git restore --staged examples/filter.dx
  mkdir examples/widget
  : >examples/widget/lib.dx
  ln -s filter.dx examples/alias.dx
  for path in examples/widget/lib.dx examples/alias.dx; do
    echo "$path second" >>tests/command-inputs.txt
    bash "$runner" --list --changed 2>|../app-why | cmp - ../portable
    grep -Fq 'Changed command mapping' ../app-why
    git restore tests/command-inputs.txt
  done
  git restore --staged --worktree tests/command-inputs.txt
  rm examples/widget/lib.dx examples/alias.dx
  bash "$runner" --list --changed 2>../app-unlisted | cmp - ../portable
  grep -Fq 'examples/filter.dx' ../app-unlisted
  rm examples/README.md examples/filter.dx examples/shared/input.dx
  # Adding a new fixture mapping runs the inventory check and each consumer once.
  printf '%s\n' 'tests/fixtures/existing.dx second first' >>tests/command-inputs.txt
  git add tests/command-inputs.txt
  bash "$runner" --list --changed > ../added
  printf 'script-runner\nsecond\nfirst\n' | cmp - ../added
  : >tests/fixtures/new.dx
  printf '%s\n' 'tests/fixtures/new.dx first' >>tests/command-inputs.txt
  bash "$runner" --list --changed | cmp - ../added
  bash "$runner" --jobs 1 --compiler "$candidate" --changed > ../added-run
  printf 'inventory\nsecond\n%s\ndX command checks passed\n' "$candidate" | cmp - ../added-run
  git restore cache
  rm tests/fixtures/new.dx
  git restore --staged --worktree tests/command-inputs.txt
  # A new helper and additions to existing mappings only select the added consumers.
  : >tests/commands/helper.sh
  {
    sed 's/known.dx first/known.dx second first/;s/common.sh first second/common.sh first second proof/' tests/command-inputs.txt
    echo 'tests/commands/helper.sh second proof'
  } >../more-inputs
  cp ../more-inputs tests/command-inputs.txt
  bash "$runner" --list --changed >../extra-consumers
  printf 'script-runner\nsecond\nproof\n' | cmp - ../extra-consumers
  # Editing the shared file itself must still run every consumer.
  printf '\n' >>tests/commands/common.sh
  bash "$runner" --list --changed >../changed-helper
  printf 'script-runner\nsecond\nproof\nfirst\n' | cmp - ../changed-helper
  git restore tests/commands/common.sh tests/command-inputs.txt
  rm tests/commands/helper.sh
  # Moving a consumer selects it once regardless of which mapping comes first.
  for order in before after; do
    sed 's/common.sh first second/common.sh first/' tests/command-inputs.txt >|../reduced
    {
      if [[ $order == before ]]; then echo 'tests/fixtures/existing.dx second'; fi
      cat ../reduced
      if [[ $order == after ]]; then echo 'tests/fixtures/existing.dx second'; fi
    } >|tests/command-inputs.txt
    bash "$runner" --list --changed >|../moved-consumer
    printf 'script-runner\nsecond\n' | cmp - ../moved-consumer
    bash "$runner" --jobs 1 --compiler "$candidate" --changed >|../moved-run
    printf 'inventory\nsecond\ndX command checks passed\n' | cmp - ../moved-run
    git restore tests/command-inputs.txt
  done
  # Moving a consumer to an existing input still checks the remaining users of an edited helper.
  sed 's/known.dx first/known.dx first second/;s/common.sh first second/common.sh first/' tests/command-inputs.txt >../moved-existing
  cp ../moved-existing tests/command-inputs.txt
  printf '\n' >>tests/commands/common.sh
  bash "$runner" --list --changed >../moved-helper
  printf 'script-runner\nsecond\nfirst\n' | cmp - ../moved-helper
  git restore tests/commands/common.sh tests/command-inputs.txt
  # Unmatched removals and reordered consumers still require integration.
  for change in replaced deleted shared duplicate missing unknown reordered dropped removed unrelated unmatched repeated unregistered; do
    case $change in
      reordered|dropped|repeated|unregistered)
        case $change in
          reordered) groups='second first proof' ;;
          dropped) groups='first proof' ;;
          repeated) groups='first second first' ;;
          unregistered) groups='first absent second' ;;
        esac
        sed "s/common.sh first second/common.sh $groups/" tests/command-inputs.txt > "../$change.inventory" ;;
      unmatched)
        sed 's/common.sh first second/common.sh first/;s/shared.dx first second/shared.dx first/;s/known.dx first/known.dx first second/' tests/command-inputs.txt > "../$change.inventory" ;;
      removed|unrelated)
        sed 's/common.sh first second/common.sh first/' tests/command-inputs.txt > "../$change.inventory"
        if [[ $change == unrelated ]]; then echo 'tests/fixtures/existing.dx proof' >> "../$change.inventory"; fi ;;
      replaced) sed 's/^one.dx first$/one.dx second/' tests/command-inputs.txt > "../$change.inventory" ;;
      deleted) sed '1d' tests/command-inputs.txt > "../$change.inventory" ;;
      shared|duplicate|missing|unknown)
        case $change in
          shared) row='tests/first.sh first' ;;
          duplicate) row='tests/fixtures/known.dx second' ;;
          missing) row='tests/fixtures/absent.dx first' ;;
          unknown) row='tests/fixtures/existing.dx absent' ;;
        esac
        { cat tests/command-inputs.txt; echo "$row"; } > "../$change.inventory" ;;
    esac
    cp "../$change.inventory" tests/command-inputs.txt
    bash "$runner" --list --changed > "../$change.out" 2> "../$change.why"
    cmp ../portable "../$change.out"
    grep -q 'full command suite' "../$change.why"
    git restore tests/command-inputs.txt
  done
  printf '\n' >> one.dx
  git add one.dx
  : >both.dx
  bash "$runner" --list --changed > ../mapped
  printf 'first\nsecond\n' | cmp - ../mapped
  git restore --staged --worktree one.dx
  bash "$runner" --list --changed > ../shared-input
  printf 'second\nfirst\n' | cmp - ../shared-input
  : >missing.dx
  if bash "$runner" --list --changed > ../unknown 2> ../invalid-map; then exit 1; fi
  grep -Fq 'Unknown command group absent for missing.dx' ../invalid-map
  rm missing.dx both.dx
  printf '\n' >> tests/second.sh
  git add tests/second.sh
  printf '\n' >> tests/first.sh
  bash "$runner" --list --changed HEAD > ../focused
  printf 'first\nsecond\n' | cmp - ../focused
  bash "$runner" --native --compiler "$candidate" --changed > ../selected
  printf '%s\n' "$candidate" --native second 'dX command checks passed' | cmp - ../selected
  git restore cache
  : > tests/$'other\nscript.sh'
  status=0
  bash "$runner" --native --list --changed HEAD 2> ../preview-why | cmp - ../native
  calls="$work/broad" bash "$runner" --native --compiler "$candidate" --changed HEAD > ../out 2> ../why || status=$?
  [[ $status == 39 && ! -s ../out ]] || exit 1
  printf '%s\n' "$PWD/tests/commands.mjs" --native --compiler "$candidate" | cmp - ../broad
  grep -q 'full command suite' ../why
  rm tests/$'other\nscript.sh'
  if bash "$runner" --changed missing-revision 2>/dev/null; then exit 1; fi
  git restore --staged --worktree tests/first.sh tests/second.sh
  bash "$wasm" --list --changed > ../empty-wasm
  [[ ! -s ../empty-wasm ]] || exit 1
  bash "$wasm" --compiler "$candidate" --changed | grep -qx 'No changed Wasm checks'
  # A staged deletion and an untracked replacement must select the group once.
  git rm --cached -q tests/wasm/cli-sample/input.wat
  bash "$wasm" --list --changed | grep -qx cli-sample
  bash "$wasm" --adapter "$candidate" --list --changed 2> ../why-cli | grep -qx '@runtime'
  : > tests/wasm/wasi.wast
  bash "$wasm" --list --changed > ../mixed-plan
  printf '%s\n' cli-sample bytes export-bytes new-group | cmp - ../mixed-plan
  bash "$wasm" --compiler "$candidate" --changed > ../mixed-output
  sed 's/ passed$//' ../mixed-output | cmp - ../mixed-plan
  printf 'export-bytes\n' | cmp - export-calls
  rm export-calls
  git restore --staged tests/wasm/cli-sample/input.wat
  : > tests/cli-helper.mjs
  bash "$wasm" --list --changed 2> ../why-helper | grep -qx '@full'
  rm tests/cli-helper.mjs
  bash "$wasm" --list --changed > ../planned
  printf 'bytes\nexport-bytes\nnew-group\n' | cmp - ../planned
  bash "$wasm" --compiler "$candidate" --changed > ../consumers
  sed 's/ passed$//' ../consumers | cmp - ../planned
  printf 'export-bytes\n' | cmp - export-calls
  rm export-calls
  rm tests/wasm/wasi.wast
  git mv tests/wasm/{bytes,new-group}/input.dx
  : > tests/wasm/wasi.wast
  printf 'edited\n' >> tests/wasm/bytes/check.dx
  bash "$wasm" --compiler "$candidate" --list --changed HEAD | cmp - ../planned
  bash "$wasm" --adapter "$candidate" --list --changed HEAD > ../adapter-plan
  printf 'bytes\nnew-group\n' | cmp - ../adapter-plan
  bash "$wasm" --adapter "$candidate" --changed HEAD > ../moved
  printf 'bytes passed\nnew-group passed\n' | cmp - ../moved
  : > tests/wasm/calls/$'new\nfixture.dx'
  status=0
  bash "$wasm" --compiler "$candidate" --changed > ../partial 2> ../partial-errors || status=$?
  [[ $status == 1 ]] || exit 1
  grep -qx 'calls failed (8)' ../partial-errors
  rm export-calls
  : > tests/wasm/trace.dx
  status=0
  bash "$wasm" --list --changed 2> ../why-full | grep -qx '@full'
  bash "$wasm" --adapter "$candidate" --list --changed 2> ../why-runtime | grep -qx '@runtime'
  grep -q 'trace.dx' ../why-full
  grep -q 'trace.dx' ../why-runtime
  if bash "$wasm" --list --changed missing-revision 2>/dev/null; then exit 1; fi
  if bash "$wasm" --shared --list --changed 2>/dev/null; then exit 1; fi
  calls="$work/shared-calls" bash "$wasm" --adapter "$candidate" --changed > ../shared 2> ../notice || status=$?
  [[ $status == 39 && ! -s ../shared ]] || exit 1
  grep -qx 'tests/runtime.mjs' ../shared-calls
  grep -q 'trace.dx' ../notice
  if bash "$wasm" --compiler "$candidate" --changed missing-revision 2>/dev/null; then exit 1; fi
)
check_change_discovery

# Select every script once, retaining manifest order and native flags.
bash "$runner" --list --scripts > script-list
printf '%s\n' first second bad proof model script-runner slow silent command-exports | cmp - script-list
for args in '--scripts first' 'first --scripts' '--scripts --changed' '--scripts after' 'after --scripts'; do
  status=0
  read -r -a flags <<< "$args"
  bash "$runner" "${flags[@]}" 2>/dev/null || status=$?
  [[ $status == 2 && ! -e calls ]] || exit 1
done
cat >| 'sample suite/tests/command-groups.txt' <<'GROUPS'
all before node before.mjs
all first script tests/first.sh --native
all second script tests/second.sh
all model script tests/flags.sh --compiler
native extra bash extra.sh
linux-amd64 local-host bash extra.sh
GROUPS
# A named Linux group stays in Bash only on a supported host.
status=0
calls="$work/local-calls" bash "$runner" "${selected[@]}" local-host --native > local-output || status=$?
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  [[ $status == 0 && ! -e local-calls ]] || exit 1
  printf '%s\n' extra 'dX command checks passed' | cmp - local-output
else
  [[ $status == 39 && ! -s local-output ]] || exit 1
  printf '%s\n' "${runner%.sh}.mjs" "${selected[@]}" local-host --native | cmp - local-calls
fi
bash "$runner" --scripts --native "${selected[@]}" --jobs 2 > scripts
printf '%s\n' "$candidate" --native second --compiler "$candidate" 'dX command checks passed' | cmp - scripts
# An attempted fallback must fail this run even if a script ignores the error.
printf '%s\n' 'node unexpected.mjs || true' >> 'sample suite/tests/second.sh'
status=0
bash "$runner" --scripts "${selected[@]}" > blocked 2> attempted || status=$?
[[ $status == 1 && ! -e calls ]] || exit 1
grep -Fxq unexpected.mjs attempted

# A mixed request must reach the full runner exactly once before any group starts.
status=0
bash "$runner" "${selected[@]}" first other > mixed || status=$?
[[ $status == 39 && ! -s mixed ]] || exit 1
printf '%s\n' "$work/sample suite/tests/commands.mjs" "${selected[@]}" first other | cmp - calls
