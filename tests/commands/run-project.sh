#!/usr/bin/env bash
# Runs a named command from a different project with the caller's streams, arguments and grants.
set -EeuCo pipefail
trap 'echo "Project launch failed at $LINENO (status $?)." >&2' ERR
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=$repo/dx
if [[ -n ${TMPDIR-} && $TMPDIR != /* ]]; then export TMPDIR=$PWD/$TMPDIR; fi
if [[ -n ${DX_COMPILER-} && $DX_COMPILER != /* ]]; then export DX_COMPILER=$PWD/$DX_COMPILER; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-run-project.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd -P -- "$work"
mkdir workspace outside
cd workspace
workspace=$PWD
mkdir -p "report tools/src" "report tools/data" "report tools/caller/data"
project="$workspace/report tools"
cat > "$project/lib.dx" <<'DX'
(library "reports"
  (target read (command "src/read.dx"))
  (target where (command "src/where.dx")))
DX
printf '%s\n' '; Identifies the declaring project.' '(export/fn name [] text/T "project")' > "$project/label.dx"
printf '%s\n' '; Identifies the loose entry directory.' '(export/fn name [] text/T "loose")' > "$project/src/label.dx"
cat > "$project/src/read.dx" <<'DX'
(import label)
(import std/array)
(import std/cli)
(import std/text)

(fn main [] unit/T
  (let input (match (cli/read-stdin-text) ((Ok s) s) (_ (return (cli/exit 1))))
    (do
      (cli/println (text/format (label/name) "/" input))
      (array/for-each (cli/args) (lambda [s] (cli/println s)))
      (cli/exit 23))))
DX
cat > "$project/src/where.dx" <<'DX'
(import std/cli)
(import std/process)

(fn main [] unit/T
  (do
    (match (cli/read-file-text "mark")
      ((Ok data) (cli/println data))
      (_ (cli/println "no file")))
    (match (process/run "/bin/pwd" (array/literal text/T))
      ((Ok (Exited 0)) ())
      ((Err (Denied)) (cli/println "no program"))
      (_ (cli/exit 1)))))
DX

# Warm the loose file first so a cached build has a different import.
expect_read() {
  local name=$1 status=0
  shift
  printf 'request' | "$dx" run "$@" --compose-providers 'one two' '' --project --target >| got || status=$?
  [[ $status == 23 ]] || return 1
  printf '%s\n' "$name/request" --compose-providers 'one two' '' --project --target | cmp - got
}
expect_read loose "$project/src/read.dx"
cd "$project/caller"
printf '%s\n' '(library "caller" (target read (command "absent.dx")))' > lib.dx
printf '%s\n' '(' > label.dx
printf 'wrong directory' > ../data/mark
printf 'caller data' > data/mark
expect_read project --project "$project" --target read
expect_read project --workspace .. --project .. --target read
if [[ ${1-} == --native ]]; then
  "$dx" run --allow-run /bin/pwd --read-dir data --project .. --target where |
    cmp - <(printf 'caller data\n%s\n' "$PWD")
  "$dx" run --allow-run /usr/bin/sort --project .. --target where |
    cmp - <(printf 'no file\nno program\n')
fi
cd -P -- "$work/outside"
printf '%s\n' '(' > lib.dx
expect_read project --workspace ../workspace --project '../workspace/report tools' --target read
expect_read project --project "$project" --target read

reject() {
  local expected=$1 reason=$2 status=0
  shift 2
  "$dx" run "$@" >| out 2>| err || status=$?
  [[ $status == "$expected" && ! -s out ]] || return 1
  grep -Fq -- "$reason" err || { cat err >&2; return 1; }
}
reject 1 'project inside the workspace' --workspace . --project "$project" --target read
ln -s "$project" alias
reject 1 'Cannot open workspace' --workspace alias/.. --project "$project" --target read
reject 1 'Cannot open project directory' --project nowhere --target read
reject 1 absent --project "$project" --target absent
reject 2 'Usage:' --project "$project"
reject 2 'Usage:' --project "$project" read
reject 2 'Usage:' --project "$project" --target
reject 2 'Usage:' --project "$project" --project . --target read
reject 2 'Usage:' --project '' --target read

# The source workspace may contain a sibling dependency while the caller lives elsewhere.
mkdir "$workspace/shared"
printf '%s\n' '(library "shared" (expose prefix))' > "$workspace/shared/lib.dx"
printf '%s\n' '; Identifies the workspace sibling.' '(export/fn name [] text/T "sibling")' > "$workspace/shared/prefix.dx"
cat >| "$project/lib.dx" <<'DX'
(library "reports"
  (depend labels (path "../shared"))
  (target read (command "src/read.dx")))
DX
printf '%s\n' '(import labels/prefix)' '; Reads the sibling label.' '(export/fn name [] text/T (prefix/name))' >| "$project/label.dx"
expect_read sibling --workspace "$workspace" --source-map --project "$project" --target read

# Re-read the chosen manifest when the same target moves or becomes a symlink.
printf '%s\n' '(library "reports" (target read (command "other.dx")))' >| "$project/lib.dx"
printf '%s\n' '(import std/cli) (fn main [] unit/T (cli/println "moved"))' > "$project/other.dx"
"$dx" run --project "$project" --target read | cmp - <(printf 'moved\n')
mv "$project/other.dx" "$project/actual.dx"
ln -s actual.dx "$project/other.dx"
reject 1 'regular command entry' --project "$project" --target read
echo 'Verified project selection, caller streams, guest arguments and exit status'
