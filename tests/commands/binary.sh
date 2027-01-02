# Embeds the emitted Wasm bytes in a WAST script with an optional module identifier.
# Some Wasm fixtures enter a different work directory for each set of modules.
binary_module_in_work=
binary_module() {
  local file=$1.wasm
  if [[ -n $binary_module_in_work ]]; then file=$work/$file; fi
  echo "(module ${2-} binary"
  # Rebuild each nonempty row with one escape per byte, ignoring padding from BSD od.
  od -An -v -tx1 "$file" | LC_ALL=C awk '
    BEGIN { OFS = "\\" }
    NF {
      $1 = "\\" $1
      print "\"" $0 "\""
    }
  ' || return 1
  echo ')'
}

# Runs a script that needs stack switching after the caller has validated its modules.
# Wasmtime 48 cannot execute continuations on ARM64.
run_continuations() {
  case $MACHTYPE in
    arm64-*|aarch64-*) echo "Skipped ${1##*/} because Wasmtime cannot run continuations on ARM64" ;;
    *) wasmtime wast -W stack-switching=y,exceptions=y "$1" ;;
  esac
}
