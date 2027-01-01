# Isolates command edits and compares exact output including final newlines.
source "$(dirname -- "$0")/project-fixture.sh"

invoke() {
  local code=$1 output=$2 stdin=$3 status=0
  shift 3
  "$repo/dx" "$@" <"$stdin" >|out 2>|err || status=$?
  if [[ $status != "$code" ]] || ! printf %s "$output" | cmp - out; then
    printf 'Unexpected result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}

# Distinguish a full output device from a pipeline whose reader already has enough data.
full_output() {
  local code=$1 stdin=$2 status=0
  shift 2
  [[ -c /dev/full ]] || return 0
  "$repo/dx" "$@" <"$stdin" >/dev/full 2>|full || status=$?
  [[ $status == "$code" ]] || { echo "Expected status $code from a full device, got $status" >&2; exit 1; }
  printf 'stdout error 51\n' | cmp - full
}

# Opens the writer before closing the only reader without a race with a background process.
closed_output() (
  local code=$1 stdin=$2 status=0
  shift 2
  mkfifo pipe
  exec 6<>pipe
  exec 5>pipe
  exec 6>&-
  rm pipe
  "$repo/dx" "$@" <"$stdin" >&5 2>err || status=$?
  if [[ $status != "$code" || -s err ]]; then
    printf 'Unexpected closed pipe result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
)
