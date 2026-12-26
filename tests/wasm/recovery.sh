# Recover whole modules or selected exports and compile the generated dX again.
fixtures=tests/wasm/$group
validate_recovery=(wasm-tools validate)
if [[ $kind == --adapter ]]; then cp tools/recover.dx tools/recovery.dx "$work/"; fi

build_recovery_entry() {
  local entry=$1
  if [[ $kind == --adapter ]]; then
    if [[ $entry == batch-recovery ]]; then
      build_helper batch-recovery compile_fixture --command batch-recovery.dx recover.dx recovery.dx std/*.dx
    else
      build_helper recover compile_fixture --command recover.dx recovery.dx std/*.dx
    fi
  else
    build_helper "$entry" "${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry "$entry.dx" build
  fi
}

# Groups that queue requests can reuse the same driver for individual diagnostics.
if [[ ${1-} == --batch ]]; then
  build_recovery_entry batch-recovery
  single_recovery=("$work/batch-recovery.wasm" --stdin)
else
  build_recovery_entry recover
  single_recovery=("$work/recover.wasm")
fi

# Count declarations even when several members share one source line.
# Use fixed strings by default and pass -E for an extended regular expression.
count_forms() {
  local actual
  # Only grep can return one to indicate a successful search with no matches.
  actual=$({ grep "${4:--F}" -o -- "$2" "$work/$1.dx" || test "$?" = 1; } | wc -l) || exit 1
  if [[ $actual -ne $3 ]]; then
    echo "Expected $3 occurrences of '$2' in $1.dx, found $actual" >&2
    exit 1
  fi
}

# Queue only independent requests and flush before reading any output.
recovery_requests=()
queue_recovery() {
  local before=$1 after=$2
  shift 2
  recovery_requests+=("$before" "$after" "$#" "$@")
}

recover_queued() {
  if (( ${#recovery_requests[@]} == 0 )); then return 0; fi
  local -a requests=("${recovery_requests[@]}")
  recovery_requests=()
  if [[ ! -f $work/batch-recovery.wasm ]]; then build_recovery_entry batch-recovery || return; fi
  "${engine[@]}" --dir "$work::." "$work/batch-recovery.wasm" --files "${requests[@]}"
}

recover_source() {
  local before=$1 after=$2
  shift 2
  recover_queued || return
  "${engine[@]}" "${single_recovery[@]}" "$@" <"$work/$before.wasm" >"$work/$after.dx"
}

recover_module() {
  local after=$2
  recover_source "$@"
  compile_fixture "$after.dx" std/*.dx >"$work/$after.wasm"
  "${validate_recovery[@]}" "$work/$after.wasm"
}

# Batch independent module builds, then validate every output before it is used.
compile_recovered() {
  local name
  recover_queued || return
  # The batch writer does not inherit the shell's noclobber setting.
  for name in "$@"; do
    if [[ -e $work/$name.wasm || -L $work/$name.wasm ]]; then
      echo "Recovery output already exists: $name.wasm" >&2
      exit 1
    fi
  done
  if [[ $kind == --adapter ]]; then
    compile_fixture --modules "$@" -- std/*.dx
  else
    compile_batch "$@"
  fi
  for name in "$@"; do "${validate_recovery[@]}" "$work/$name.wasm"; done
}

expect_failure() {
  local name=$1 message=$2 status=0 output
  shift 2
  recover_queued || return
  output=$(mktemp -d "$work/$name.XXXXXX")
  {
    "${engine[@]}" "${single_recovery[@]}" "$@" || status=$?
  } <"$work/$name.wasm" >"$output/stdout" 2>"$output/stderr"
  if [[ $status != 1 || -s $output/stdout ]] || ! printf '%s\n' "$message" | cmp - "$output/stderr"; then
    echo "Unexpected recovery result for $name (exit $status)" >&2
    cat "$output/stderr" >&2
    exit 1
  fi
}

# Checks validation and the exact recovery diagnostic for a malformed export.
expect_invalid() {
  local name=$1 status=0
  "${validate_recovery[@]}" "$work/$name.wasm" 2>"$work/$name.validation" || status=$?
  if [[ $status != 1 || ! -s $work/$name.validation ]]; then
    echo "Expected validation failure for $name" >&2
    exit 1
  fi
  expect_failure "$@"
}

reject_recovery() {
  local before=$1 status=0
  shift
  recover_queued || return
  {
    "${validate_recovery[@]}" "$work/$before.wasm" || status=$?
  } 2>"$work/$before.validation"
  if [[ $status != 1 ]]; then echo "Expected validation failure for $before" >&2; exit 1; fi
  status=0
  {
    "${engine[@]}" "${single_recovery[@]}" "$@" || status=$?
  } <"$work/$before.wasm" >"$work/$before.out" 2>"$work/$before.err"
  if [[ $status != 1 || -s $work/$before.out || ! -s $work/$before.err ]]; then
    echo "Expected recovery failure for $before" >&2
    cat "$work/$before.err" >&2
    exit 1
  fi
}

# Checks input:result pairs on the original module, one recovered export and a third build.
check_scalar_calls() {
  local name=$1 method=$2 third=$3 version pair
  shift 3
  for version in "$name" "$name-one" "$name-$third"; do
    binary_module "$version"
    for pair in "$@"; do
      echo "(assert_return (invoke \"$method\" (i32.const ${pair%:*})) (i32.const ${pair#*:}))"
    done
  done
}
