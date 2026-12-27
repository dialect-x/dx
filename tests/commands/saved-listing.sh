# Checks that a warm request or editor buffer leaves the saved listing untouched.
check_saved_listing() {
  local -a records=("$DX_CACHE_DIR"/dx-tests-v4/*.bin)
  local record=${records[0]}
  if [[ $OSTYPE == darwin* ]] && ! type -P sha256sum >/dev/null; then
    # The portable reader can still run the suite without saving a listing.
    [[ ! -e $record && ! -L $record ]] || { echo 'Unexpected saved listing on macOS' >&2; exit 1; }
    return 0
  fi
  [[ ${#records[@]} == 1 && -s $record ]] || { echo 'Expected one saved listing' >&2; exit 1; }
  if [[ ${1-} == --save ]]; then
    cp "$record" saved
    touch -t 200001010000 "$record" saved
    ln "$record" original
  else
    [[ $record -ef original && ! $record -nt saved && ! saved -nt $record ]] || exit 1
    cmp saved "$record"
  fi
}
