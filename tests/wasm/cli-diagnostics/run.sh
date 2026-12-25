# Replay ordered revisions in a fresh project for each diagnostic family.
[[ $kind == --compiler ]] || exit 2
build_checker
"${engine[@]}" "$work/check.wasm" "$family" >"$work/plan"
root="$work/source project"
mkdir "$root"
query() {
  "${engine[@]}" --dir "$root::." --dir std::std "$selected" --std-preopen --entry "$1" "$2" </dev/null
}
reject() {
  local status=0
  query "$1" check >|"$work/out" 2>|"$work/err" || status=$?
  if [[ $status != 1 || -s $work/out ]] || ! printf '%s\n' "$2" | cmp - "$work/err"; then
    printf 'Expected rejection of %s with %s\n' "$1" "$2" >&2
    cat "$work/err" >&2
    exit 1
  fi
}
# Require the final marker so a truncated plan cannot silently skip the remaining checks.
while IFS= read -r -d '' action; do
  if [[ $action == end ]]; then exit 0; fi
  IFS= read -r -d '' path
  IFS= read -r -d '' value
  case $action in
    save)
      if [[ $path == */* ]]; then mkdir -p "$root/${path%/*}"; fi
      printf '%s' "$value" >|"$root/$path" ;;
    reject) reject "$path" "$value" ;;
    override)
      mv "$root/one/math.dx" "$work/saved"
      printf '%s' "$path" >"$root/one/math.dx"
      reject main.dx "$value"
      mv "$work/saved" "$root/one/math.dx" ;;
    answer|classify)
      query "$path" module >|"$work/guest.wasm"
      if [[ $action == answer ]]; then
        binary_module guest >|"$work/guest.wast"
        printf '(assert_return (invoke "answer") (i32.const %s))\n' "$value" >>"$work/guest.wast"
      else
        {
          cat "tests/wasm/$group/host.wast"
          binary_module guest '$guest'
          cat "tests/wasm/$group/classify.wast"
        } >|"$work/guest.wast"
      fi
      wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/guest.wast" </dev/null ;;
    *) exit 1 ;;
  esac
done <"$work/plan"
echo "Incomplete diagnostic plan for $family" >&2
exit 1
