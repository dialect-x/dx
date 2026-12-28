# Anchor the scratch root before release checks change directories or start child processes.
TMPDIR=${TMPDIR:-/tmp}
if [[ $TMPDIR != /* ]]; then TMPDIR=$PWD/$TMPDIR; fi
TMPDIR=$(cd -P -- "$TMPDIR" && pwd)
export TMPDIR

# Creates a private directory with an explicit template because macOS can ignore TMPDIR without one.
scratch_directory() {
  mktemp -d "${TMPDIR%/}/dx-$1-XXXXXXXX"
}
