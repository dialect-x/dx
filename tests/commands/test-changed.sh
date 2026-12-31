#!/usr/bin/env bash
# Compares Git selection with explicit inputs across a workspace and a clean checkout.
set -euCo pipefail
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
[[ $# == 2 ]] || exit 2
case $1 in
  --compiler)
    [[ -f $2 ]] || exit 2
    export DX_COMPILER=$2
    if [[ $2 != /* ]]; then export DX_COMPILER=$PWD/$2; fi
    dx=$repo/dx ;;
  --package)
    unset DX_COMPILER
    dx=$(cd -P -- "$2" && pwd)/dx ;;
  *) exit 2 ;;
esac
shift 2
source "$repo/tests/commands/git-fixture.sh"
source "$repo/tools/scratch.sh"
work=$(scratch_directory test-changed)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_CEILING_DIRECTORIES=${work%/*}
run_test() {
  local expected=$1 status=0
  shift
  "$dx" test "$@" >|"$work/out" 2>|"$work/err" || status=$?
  if [[ $status != "$expected" ]]; then
    printf 'dx test %s returned %s, expected %s\n' "$*" "$status" "$expected" >&2
    cat "$work/out" "$work/err" >&2
    exit 1
  fi
}
run_test 1 --changed --list
grep -Fq 'inside a Git working tree' err
mkdir 'one λ'
cd 'one λ'
fixture_git init -q
mkdir app provider old
printf '%s\n' '(library "provider" (expose word))' > provider/lib.dx
printf '%s\n' '(export/fn value [] i32/T 8)' > provider/word.dx
printf '%s\n' '(library "app" (depend view (path "../provider")))' > app/lib.dx
printf '%s\n' '(import view/word)' '(test "consumer" (= (word/value) 8))' > app/main.test.dx
printf '%s\n' '(test "unrelated" false)' > app/other.test.dx
printf '%s\n' 'ignored.test.dx' > .gitignore
printf '%s\n' 'old' > old/file
select_app() {
  run_test "$1" --workspace . --changed --explain "${@:2}" app
}
# Untracked and staged tests both count before the first commit.
select_app 0 --list
grep -Fq 'consumer' "$work/out"
grep -Fq 'unrelated' "$work/out"
fixture_git add .
select_app 0 --list
grep -Fq 'consumer' "$work/out"
fixture_git commit -qm initial
select_app 0 --list
[[ ! -s $work/out ]]
printf 'No affected tests\n' | cmp - "$work/err"
select_app 1 --filter 'no "name"'
printf '%s\n' 'No tests match "no \"name\""' | cmp - "$work/err"

# A removed parent and a tracked move must not hide a dependency outside the suite directory.
fixture_git mv old/file moved
rmdir old
printf '%s\n' '(test "ignored" false)' > app/ignored.test.dx
printf '\n' >> provider/word.dx
for pass in unstaged staged; do
  select_app 0 --list --jobs 2
  printf '%s\n' 'app/main.test.dx:2:18 consumer' | cmp - "$work/out"
  printf '%s\n' 'app/main.test.dx: input provider/word.dx' | cmp - "$work/err"
  select_app 0
  grep -Fxq '1 passed, 0 failed, 0 file errors' "$work/out"
  fixture_git add provider/word.dx
done
fixture_git commit -qm edit
# The loader verifies the provider manifest even for a suite without imports.
printf '\n' >> provider/lib.dx
select_app 0 --list
grep -Fxq 'app/other.test.dx: input provider/lib.dx' "$work/err"
fixture_git show HEAD:provider/lib.dx >| provider/lib.dx
select_app 0
[[ ! -s $work/out ]]
cd app
run_test 0 --workspace .. --list --changed --base HEAD^ --explain main.test.dx
printf '%s\n' 'main.test.dx: input provider/word.dx' | cmp - "$work/err"
grep -Fq 'consumer' "$work/out"
cd ..
printf 'app\0' | run_test 0 --workspace . --changed --base HEAD^ --files0-from -
grep -Fxq '1 passed, 0 failed, 0 file errors' "$work/out"

# Git records are NUL delimited and explanations use repository paths.
odd=$'app/new\ncase.test.dx'
printf '%s\n' '(test "new" true)' > "$odd"
select_app 0 --list
printf '%s:1:13 new\n' "$odd" | cmp - "$work/out"
printf '%s\n' '"app/new\ncase.test.dx": input "app/new\ncase.test.dx"' | cmp - "$work/err"
fixture_git add "$odd"
fixture_git commit -qm new
fixture_git mv "$odd" app/renamed.test.dx
select_app 0
grep -Fxq 'app/renamed.test.dx: input app/renamed.test.dx' "$work/err"
fixture_git commit -qm rename
# A partial Git result must never run a subset or fall back to the entire project.
(
  export TEST_GIT=$(type -P git)
  mkdir "$work/bin"
  cat >"$work/bin/git" <<'SH'
#!/usr/bin/env bash
if [[ ${3-} == ls-files ]]; then
  printf 'app/main.test.dx\0partial'
  exit "$GIT_RESULT"
fi
exec "$TEST_GIT" "$@"
SH
  chmod +x "$work/bin/git"
  export PATH="$work/bin:$PATH"
  for GIT_RESULT in 0 75; do
    export GIT_RESULT
    select_app 1
    [[ ! -s $work/out ]]
    if [[ $GIT_RESULT == 0 ]]; then grep -Fq 'Invalid Git test input list' "$work/err"; fi
  done
  run_test 0 --workspace . --list --affected app/main.test.dx app
  grep -Fq 'consumer' "$work/out"
)
rm provider/word.dx
select_app 1 --list
grep -Fq 'word.dx' "$work/err"
[[ ! -s $work/out ]]
printf '%s\n' '(export/fn value [] i32/T 9)' > provider/word.dx
select_app 1
grep -Fxq '0 passed, 1 failed, 0 file errors' "$work/out"
grep -Fq 'FAIL consumer' "$work/err"

run_test 1 --changed --base unknown-revision --list
grep -Fq 'Cannot resolve test base commit: unknown-revision' "$work/err"
run_test 2 --base HEAD
run_test 2 --changed --base --help
run_test 2 --changed --changed
run_test 2 --changed --affected provider/word.dx
run_test 2 --changed --affected0-from - </dev/null
run_test 2 --changed --markdown
run_test 2 --changed --stdin-import provider/word.dx app </dev/null
echo 'Git changes selected the same suites before and after staging, moving and committing files'
