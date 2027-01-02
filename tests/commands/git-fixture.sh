# Shares compiler selection and command checks for temporary Git libraries.
compiler=()
if (( $# )); then
  [[ $# == 2 && $1 == --compiler && -f $2 ]] || false
  if [[ $2 == /* ]]; then compiler=(--compiler "$2"); else compiler=(--compiler "$PWD/$2"); fi
fi

fixture_git() {
  git -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
    -c core.hooksPath=/dev/null "$@"
}

# Runs from the client directory and leaves both streams outside the library.
check() {
  local expected=$1 mode=$2 status=0
  shift 2
  "$repo/dx" "$mode" ${compiler[@]+"${compiler[@]}"} "$@" > ../out 2> ../err || status=$?
  if [[ $status != "$expected" ]]; then
    cat ../out ../err >&2
    echo "$mode $* returned $status, expected $expected" >&2
    exit 1
  fi
}
