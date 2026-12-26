# Embeds the emitted Wasm bytes in a WAST script with an optional module identifier.
binary_module() {
  echo "(module ${2-} binary"
  od -An -v -tx1 "$1.wasm" | sed 's/[[:space:]]//g;/^$/d;s/../\\&/g;s/^/"/;s/$/"/'
  echo ')'
}
