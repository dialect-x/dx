# Selects a checkout command or an installed test runner for the same Git workspace cases.
repo=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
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
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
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
