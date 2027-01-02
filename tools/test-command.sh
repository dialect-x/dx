# The launcher loads these functions only for dx test.
test_usage() {
  command_help synopsis test >&2
  exit 2
}
# Read decimal operands before using Bash arithmetic so leading zeroes never select octal.
test_number() {
  local min=1
  if [[ $1 == --seed ]]; then min=-2147483648; fi
  if [[ $2 =~ ^(-?)0*([0-9]{1,10})$ ]]; then
    number=${BASH_REMATCH[1]}$((10#${BASH_REMATCH[2]}))
    if (( number >= min && number <= 2147483647 )); then return 0; fi
  fi
  printf '%s expects an integer in %s..2147483647\n' "$1" "$min" >&2
  exit 2
}
test_needs_session() {
  (( resident )) || [[ -n $test_workspace || -f ${label%/*}/lib.dx || ( $label != */* && -f lib.dx ) ]]
}
# Resolve the page reader and directory walker before consuming test input.
select_test_reader() {
  if ! fifo_sessions; then
    linux_tools || return 1
    (( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )) || return 1
  fi
  if [[ -f $repo/tools/bootstrap.sh ]] && ! native_host "$repo/lib/test-host"; then
    apple_tools || can_cache_tool || return 1
    portable_checkout=1
  else
    [[ -f $repo/lib/test-files.wasm && ! -L $repo/lib/test-files.wasm ]] || return 1
  fi
}
# Use the portable wrapper and reporter when the native host is absent or stale.
select_portable_tests() {
  { fifo_sessions || { linux_tools && [[ $BASH_VERSINFO -ge 5 ]] &&
      type -P sha256sum >/dev/null; }; } &&
    type -P wasmtime >/dev/null && scalar_commands || return 1
  if [[ -f $repo/tools/bootstrap.sh ]]; then
    # A resident worker formats its own replies and only needs the wrapper.
    [[ -f $repo/compiler/test-wrapper.dx && ( $resident == 1 || -f $repo/compiler/test-output.dx ) ]] || return 1
    portable_checkout=1
  else
    [[ -f $repo/lib/test-wrapper.wasm && ! -L $repo/lib/test-wrapper.wasm &&
       -f $repo/lib/test-output.wasm && ! -L $repo/lib/test-output.wasm ]] || return 1
    DX_CACHE_DIR=${DX_CACHE_DIR:-$repo/_build}/portable
  fi
  source "$repo/tools/test-portable.sh" || return 1
  portable_tests=1
}
# Read each path list completely before starting discovery.
read_test_inputs() {
  local LC_ALL=C path= kind=$1 option=$2
  while IFS= read -r -d '' path; do
    if [[ -z $path ]]; then
      printf 'Empty %s path in %s input.\n' "$kind" "$option" >&2
      return 1
    fi
    if [[ $option == --affected0-from ]]; then
      if [[ $path == */ ]]; then
        printf 'Expected a changed file path without a trailing slash: %s\n' "$path" >&2
        return 1
      fi
      test_affected+=("$path")
    else test_roots+=("$path")
    fi
  done
  if [[ -n $path ]]; then
    printf 'Expected a NUL byte after the last %s path.\n' "$kind" >&2
    return 1
  fi
}
read_test_path_list() {
  if [[ $3 == - ]]; then read_test_inputs "$1" "$2"
  elif [[ -f $3 ]]; then read_test_inputs "$1" "$2" <"$3"
  else
    printf 'Expected a regular %s path list: %s\n' "$1" "$3" >&2
    return 1
  fi
}
# Parse once so focused tests, listings and discovery accept the same options.
test_request() {
  local list=0 has_page=0 number path root changes0= given_workspace=
  local -a after=()
  test_compiler=$repo/lib/dx.wasm
  if [[ ${1-} == --compiler && -n ${2-} ]]; then
    test_compiler=$2
    if [[ $test_compiler != /* ]]; then test_compiler=$PWD/${test_compiler#./}; fi
    shift 2
  fi
  workspace= filter= label= first_seed=0 cases=100 test_jobs=0 resident=0 unsaved= buffer_import= test_candidate= find_library=0 library_option=
  candidate_project=
  test_watch=-1
  test_roots=() test_grants=() test_selection= test_affected=() test_explain=0 test_changed=0 test_base= input_page=0 test_inputs0= test_draft=
  while (( $# )); do
    case $1 in
      --workspace)
        [[ -z $given_workspace && -n ${2-} ]] || test_usage
        given_workspace=1 workspace=$2
        shift ;;
      --list) list=1 ;;
      --explain) test_explain=1 ;;
      --watch)
        (( test_watch < 0 )) || test_usage
        test_watch=$((${#test_args[@]}-$#)) ;;
      --changed)
        (( ! test_changed )) || test_usage
        test_changed=1 ;;
      --base)
        [[ -z $test_base && -n ${2-} && $2 != -* ]] || test_usage
        test_base=$2
        shift ;;
      --affected)
        [[ -n ${2-} && $2 != -* && $2 != */ ]] || test_usage
        if [[ -n $changes0 ]]; then after+=("$2")
        else test_affected+=("$2")
        fi
        shift ;;
      --affected0-from)
        [[ -z $changes0 && -n ${2-} ]] || test_usage
        changes0=$2
        shift ;;
      --files0-from)
        [[ -z $test_inputs0 && -n ${2-} ]] || test_usage
        test_inputs0=$2
        shift ;;
      --find-library|--as-module) (( ! find_library )) || test_usage; enable_library_search "$1" ;;
      --markdown|--inline)
        [[ -z $test_selection || $test_selection == "$1" ]] || test_usage
        test_selection=$1 ;;
      --stdio) (( ! resident )) || test_usage; resident=1 ;;
      --filter) (( $# >= 2 )) || test_usage; filter=$2; shift ;;
      --seed|--cases|--jobs)
        test_number "$1" "${2-}"
        case $1 in
          --seed) first_seed=$number ;;
          --cases) cases=$number ;;
          --jobs) test_jobs=$number ;;
        esac
        shift ;;
      -) [[ -z $unsaved ]] || test_usage; label='<stdin>'; unsaved=stdin ;;
      --candidate)
        [[ -z $test_candidate && -n ${2-} && ( $2 != -* || $2 == - ) ]] || test_usage
        test_candidate=$2
        shift ;;
      --stdin-import)
        [[ -z $unsaved && -z $test_draft && ${2-} == *.dx && $2 != -* && -n ${3-} && $3 != -* ]] || test_usage
        if [[ -d $3 ]]; then test_draft=$2; test_roots+=("$3")
        elif [[ $3 == *.dx ]]; then unsaved=import; buffer_import=$2; label=$3
        else test_usage
        fi
        shift 2 ;;
      --stdin-file)
        [[ -z $unsaved ]] || test_usage
        case ${2-} in
          *.dx) unsaved=block ;;
          *.[mM][dD]) unsaved=page; input_page=1 ;;
          *) test_usage ;;
        esac
        label=$2; shift ;;
      --help|-h) command_help synopsis test; exit 0 ;;
      --) shift; test_roots+=("$@"); break ;;
      -*) test_usage ;;
      *) test_roots+=("$1") ;;
    esac
    shift
  done
  if [[ -n $test_candidate && -n $unsaved ]]; then
    [[ $unsaved == block && $test_candidate != - && -d $test_candidate && $label != -* ]] || test_usage
  elif [[ -n $test_candidate ]]; then
    unsaved=candidate
    (( ${#test_roots[@]} )) || test_usage
    label=${test_roots[0]}
    [[ -n $label && $label != -* ]] || test_usage
    if [[ -d $label ]]; then
      [[ ${#test_roots[@]} == 1 && $library_option != --as-module && $label != *::* ]] || test_usage
      candidate_project=$label
      workspace=${workspace:-$label}
      (( find_library )) || enable_library_search
    elif [[ $label != *.dx && $label != *.[mM][dD] ]]; then test_usage
    fi
  fi
  if [[ $test_selection == --inline && ( ( -n $unsaved && -z $candidate_project ) || $resident != 0 ) ]]; then test_usage; fi
  if (( test_changed )); then
    [[ -z $changes0 && ${#test_affected[@]} == 0 ]] || test_usage
    # Route even a single suite through the same affected discovery and grant checks.
    test_affected=(--changed)
  elif [[ -n $test_base ]]; then test_usage
  fi
  if [[ -n $test_draft ]]; then
    [[ -z $changes0 && -z $test_inputs0 && ${#test_affected[@]} == 0 && ${#test_roots[@]} == 1 ]] || test_usage
    test_affected=("$test_draft")
  fi
  if (( ${#test_affected[@]} )) || [[ -n $changes0 ]]; then
    [[ -z $unsaved && $resident == 0 && $test_selection != --markdown ]] || test_usage
  elif (( test_explain )); then test_usage
  fi
  if (( test_watch >= 0 )); then
    commands_available mkfifo stat sleep || { echo 'dx test --watch requires mkfifo, stat and sleep.' >&2; exit 1; }
    [[ -z $unsaved && -z $test_draft && -z $test_inputs0 && -z $changes0 &&
       $resident == 0 && $test_selection != --markdown ]] || test_usage
    # Even a single file needs its parent grant for the observer.
    if (( ! ${#test_affected[@]} )); then test_affected=(--watch); fi
  fi
  if [[ -n $test_inputs0 ]]; then
    [[ -z $unsaved && $resident == 0 && ${#test_roots[@]} == 0 ]] || test_usage
  fi
  if [[ -n $test_inputs0 || -n $changes0 ]]; then
    [[ $test_inputs0 != - || $changes0 != - ]] || test_usage
    # The macOS checkout relaunches with a private compiler, so only that process should read the lists.
    if [[ -n $local_seed && $OSTYPE == darwin* ]]; then return 0; fi
    if [[ -n $test_inputs0 ]]; then read_test_path_list test --files0-from "$test_inputs0" || exit 1; fi
    if [[ -n $changes0 ]]; then
      read_test_path_list 'changed input' --affected0-from "$changes0" || exit 1
      if (( ${#after[@]} )); then test_affected+=("${after[@]}"); fi
      # An empty union uses the ordinary empty suite list, including its name filter diagnostic.
      if (( ! ${#test_affected[@]} )); then test_roots=(); test_inputs0=$changes0; fi
    fi
  fi
  if (( ${#test_affected[@]} )); then stream_arguments "${test_affected[@]}" || return 1; fi
  if (( find_library )) && [[ $unsaved == stdin ]]; then test_usage; fi
  if [[ $library_option == --as-module ]]; then
    # A module must have a source path inside its library.
    [[ -z $test_selection ]] || test_usage
    if [[ -z $unsaved ]]; then
      [[ -n $test_inputs0 ]] || (( ${#test_roots[@]} )) || test_usage
      for path in ${test_roots[@]+"${test_roots[@]}"}; do
        [[ $path == *.dx && ! -d $path ]] || test_usage
      done
    elif [[ $unsaved != block && $unsaved != import && $unsaved != candidate ]]; then test_usage
    fi
  fi
  if [[ ( $unsaved == import || ( -n $test_candidate && -z $candidate_project ) ) && -n $test_selection ]]; then test_usage; fi
  test_workspace=$workspace discovery_workspace=$workspace
  if [[ -n $unsaved ]]; then
    (( ! resident )) || test_usage
    if [[ $unsaved == candidate ]]; then
      if [[ -n $candidate_project ]]; then
        unsaved=page input_page=1 action=--discover
      elif [[ $label == *.[mM][dD] || ${#test_roots[@]} != 1 ]]; then
        for path in "${test_roots[@]}"; do
          [[ $path != -* && ( $path == *.dx || ( $library_option != --as-module && $path == *.[mM][dD] ) ) && ! -d $path ]] || test_usage
        done
        unsaved=page input_page=1 action=--discover
      fi
    elif (( ${#test_roots[@]} )); then test_usage
    fi
    if [[ -n $test_candidate ]]; then readable_candidate "$test_candidate" || exit 1; fi
  elif (( resident )); then
    [[ $list == 0 && ${#test_roots[@]} == 1 && ${test_roots[0]} == *.dx ]] || test_usage
  fi
  if (( list )); then type -P cat >/dev/null || return 1; fi
  [[ -f $test_compiler ]] && stream_arguments "$filter" "$test_compiler" "$repo" "$workspace" || return 1
  if [[ -n $unsaved ]]; then
    if (( list )); then listing=$unsaved; fi
    stream_arguments "$label" || return 1
    if (( input_page )); then
      select_test_reader || return 1
      if [[ -z $test_candidate ]]; then test_roots=("$label"); fi
      stream_arguments "${test_roots[@]}" || return 1
    fi
  elif [[ ${#test_affected[@]} == 0 && ${#test_roots[@]} == 1 && ${test_roots[0]} == *.dx && ! -d ${test_roots[0]} ]]; then
    label=${test_roots[0]}
    stream_arguments "$label" || return 1
    if (( list )); then
      if [[ -n $workspace ]] && linux_tools; then
        listing=workspace; return 0
      elif linux_tools && [[ $BASH_VERSINFO -ge 5 && -f $repo/tools/bootstrap.sh &&
              -f $label && ! -L $label ]] && ! native_host "$repo/lib/test-host"; then
        listing=workspace; return 0
      elif [[ $compiler_choice == default && ! -f $repo/lib/test-files.wasm &&
              $label -nt ${DX_CACHE_DIR:-$repo/_build}/dx-tests-v4 ]]; then
        listing=saved; return 0
      fi
    fi
  fi
  if (( ! list && test_watch < 0 )); then
    local host=$repo/lib/test-host
    if (( find_library && resident )) || [[ ! -e $host ]]; then
      select_portable_tests || return 1
    elif [[ ! -x $host || -L $host ]]; then return 1
    elif ! native_host "$host" || { (( resident )) && [[ -f $repo/tools/bootstrap.sh ]] &&
        ! "$repo/tools/test-host.sh" --check-eval </dev/null 2>/dev/null; }; then
      # A foreign executable or an older request parser must never consume the first request.
      select_portable_tests || return 1
    elif [[ ! -f $repo/lib/test-output.wasm || -L $repo/lib/test-output.wasm ]]; then return 1
    fi
    if [[ -n $unsaved || $resident == 1 ]]; then return 0; fi
    if [[ -n $label && $test_jobs == 0 ]]; then
      # Without a resident host, prepare a library file like a discovered suite.
      if (( ! find_library )) && { (( ! portable_tests )) || ! test_needs_session; }; then return 0; fi
      test_jobs=1
    fi
  elif [[ -n $unsaved ]]; then return 0
  fi
  # Give the dX walker one preopen per directory and explicit files as labels only.
  [[ ! -L $repo/std && ! -L $repo/tools ]] && select_test_reader || return 1
  if [[ -z $test_inputs0 ]] && (( ! ${#test_roots[@]} )); then test_roots=(.); fi
  stream_arguments "$PWD" ${test_roots[@]+"${test_roots[@]}"} || return 1
  action=--discover
  if [[ -n $workspace ]]; then action=--discover-workspace; fi
  if (( ! list )); then action=--selected; fi
  for path in "${!test_roots[@]}"; do
    root=${test_roots[path]}
    # Keep links to the toolchain directories on the host path before starting any workers.
    if (( portable_checkout )); then
      [[ ! -L $root ]] || return 1
      if [[ $root == */* && -L ${root%/*} ]]; then
        [[ $root == *.dx && -f $root ]] && can_resolve_directory "${root%/*}" || return 1
      fi
    fi
    if [[ -d $root && $root != *::* ]]; then
      # Keep a leading dash out of the runtime option parser without changing the display name.
      if [[ $root == -* ]]; then root=./$root; fi
      test_grants+=(--dir "$root::root$path")
      test_roots[path]+=/
      if [[ $test_selection == --markdown ]]; then has_page=1; fi
    elif [[ $root == *.[mM][dD] && -f $root && ! -L $root ]]; then
      has_page=1
    else
      [[ $root == *.dx && -f $root ]] || return 1
    fi
  done
  if (( has_page )); then
    (( ! ${#test_affected[@]} )) || test_usage
    label=${test_roots[0]} unsaved=page
    if (( list )); then listing=page; fi
    return 0
  fi
  discover=1 label=.
}
# Keep Node's experimental WASI notice out of guest diagnostics and session replies.
test_reference=(node --disable-warning=ExperimentalWarning "$repo/tools/test.mjs")

# A source checkout can retry with the general runner.
test_fallback() {
  if (( ${#test_affected[@]} )); then
    echo 'Cannot select affected test suites. Check the source paths and the selected compiler.' >&2
    exit 1
  fi
  if [[ -n ${test_candidate-} ]]; then
    echo 'Cannot prepare tests for --candidate with the selected compiler and test host.' >&2
    exit 1
  fi
  if [[ ${unsaved-} == import ]]; then
    echo 'Cannot prepare tests for --stdin-import with the selected compiler and test host.' >&2
    exit 1
  fi
  if (( ${find_library:-0} )); then
    echo 'Cannot prepare native tests with library discovery. Check the source paths and the selected compiler.' >&2
    exit 1
  fi
  # Bash 3 treats an empty array as unset under nounset.
  if [[ $test_selection != --inline && -z $test_inputs0 && -f $repo/tools/test.mjs ]]; then exec "${test_reference[@]}" ${test_args[@]+"${test_args[@]}"}; fi
  if [[ ! -f $test_compiler ]]; then
    printf 'Missing test compiler: %s\n' "$test_compiler" >&2
  elif [[ -n $test_workspace && ! -d $test_workspace ]]; then
    printf 'Missing test workspace: %s\n' "$test_workspace" >&2
  else
    local path
    if [[ -z $unsaved ]]; then
      for path in ${test_roots[@]+"${test_roots[@]}"}; do
        if [[ ! -e $path ]]; then printf 'Missing test input: %s\n' "$path" >&2; exit 1; fi
      done
    fi
    if [[ ! -f $repo/lib/test-output.wasm ]] || { ! native_host "$repo/lib/test-host" && [[ ! -f $repo/lib/test-wrapper.wasm ]]; }; then
      echo 'Missing test helpers. Reinstall the dX toolchain.' >&2
    else
      echo 'Cannot prepare tests. Check the source paths, compiler and test imports.' >&2
    fi
  fi
  exit 1
}
# Keep the original bytes if the diagnostic stream is not text.
page_errors() {
  "${compiler_runner[@]}" "${portable_reader:-$repo/lib/test-files.wasm}" --page-errors "$label" "${source[1]}" <"$1" 2>/dev/null || cat "$1"
}
page_root=
test_diagnostic() {
  if [[ -n $page_root ]]; then
    local message
    message=$(<"$1")
    if [[ $label == *.[mM][dD] && $message == "${source[1]}:"* ]]; then
      page_errors "$1" >&2
      return
    fi
    case $message in
      "No tests found"|"No tests match "*|*"$label"*) ;;
      *) printf '%s: ' "$label" >&2 ;;
    esac
  fi
  cat "$1" >&2
}
# Pass the reporter arguments separately so labels cannot become host options.
report_tests() {
  local stage=$1
  shift
  if (( portable_tests )); then portable_report "$@"; return; fi
  if "$repo/lib/test-host" --report "$stage" "$((1 + ${#report[@]}))" "$repo/lib/test-output.wasm" "${report[@]}" "$@" </dev/null; then return 0
  elif [[ $? == 2 ]]; then return 2
  else return 1
  fi
}
# Both hosts consume the compiler's counted suite after any scalar requests.
prepare_test_module() {
  if (( portable_tests )); then
    bash "$repo/tools/scalar-stream.sh" "$work" "$repo/tools" --tests "$@"
  else
    "$repo/lib/test-host" --prepare "$repo/tools" "$@"
  fi
}
# Keep the entry snapshot on descriptor 5 while the host exchanges evaluation requests on stdin.
prepare_stream_suite() {
  local root=$1
  shift
  prepare_test_module "${plain_compiler[@]}" --env DX_SCALAR_HOST=binary \
    --dir "$root::." --dir "$repo/std::std" --dir "$work/stream::stream" \
    "$session_image" --std-preopen ${source[@]+"${source[@]}"} tests -- --table --stream "${page_root:-$root}" "${page_root:-$repo}" "$filter" "$@" \
    >"$work/suite.wasm" 2>"$work/log"
}
# Check helper proofs against the same compiler used to produce the table.
prepare_test_helpers() {
  (( portable_checkout )) || return 0
  local compiler_choice=default run_module image=${1:-$test_compiler} fd
  # A cached suite can skip compilation and still need the compiler for its helpers.
  if [[ -z ${1-} && -n $local_seed ]]; then
    # A compiler diagnostic terminates this suite before a fallback can repeat it.
    prepare_checkout "$work/dx.wasm" --capture || exit $?
    image=$work/dx.wasm
  fi
  if [[ $image == /proc/${BASHPID:-$$}/fd/* ]]; then
    # The input proof hashes filenames, so omit the owning PID from the inherited descriptor path.
    image=/proc/self/fd/${image##*/}
  elif [[ $image != /proc/self/fd/* && $BASH_VERSINFO -ge 5 && -d /proc/self/fd ]] && linux_tools; then
    # Checked edits pass a new private filename each time, even for identical compiler bytes.
    exec {fd}<"$image" || return 1
    image=/proc/self/fd/$fd
  fi
  # Build the two independent helpers together and report the wrapper failure first.
  local reporter failed=0
  prepare_compiler_tool "$image" test-output </dev/null 2>"$work/reporter-error" &
  reporter=$!
  prepare_compiler_tool "$image" test-wrapper </dev/null || failed=1
  if ! wait "$reporter"; then
    if (( ! failed )); then cat "$work/reporter-error" >&2; fi
    return 1
  fi
  (( ! failed )) || return 1
  portable_wrapper=$run_module
  portable_output=$work/test-output.wasm
  portable_image=$image
}

# Resolve each saved suite at its own library before opening the proposed inputs.
candidate_entry() {
  workspace_entry --saved-test "$label: " || { echo "Cannot read entry: $label" >&2; exit 1; }
  [[ ${source[2]-} == --library ]] || { echo 'Expected a library source file for --candidate.' >&2; exit 1; }
}
# A change to the dependencies keeps the suite's own path, contents and workspace.
test_change_layout() {
  if [[ $unsaved == import ]]; then
    import_layout "$label"
    change=(--import-buffer "$buffer_import")
  else
    candidate_entry
    change=(--candidate)
    if [[ $test_candidate != - && -d $test_candidate ]]; then
      change=(--proposal)
      exec </dev/null
    elif [[ $test_candidate != - ]]; then exec <"$test_candidate" || exit 1
    fi
  fi
  workspace=$dir
}
# A named block supplies its own bytes even when the graph comes from a proposal.
test_block_layout() {
  workspace_entry --test-block || return 2
  if [[ -n $test_candidate ]]; then
    [[ ${source[2]-} == --library ]] || { echo 'Expected a library source file for --candidate.' >&2; exit 1; }
    change=(--proposal)
  fi
  source+=(--test-block)
  workspace=$dir
}
# Resolve usage errors before entering the host where status 2 requests a fallback.
run_input_test() {
  local compiler=$test_compiler workspace=$test_workspace dir entry heap suite_snapshot=input
  local -a source=() change=()
  [[ ! -d /dev/stdin && ! -L $repo/std && ! -L $repo/tools ]] || return 2
  if [[ $unsaved == import || $unsaved == candidate ]]; then
    test_change_layout
    suite_snapshot=suite
  elif [[ $unsaved == block ]]; then
    test_block_layout || return 2
  fi
  run_input_snapshot
}
# An unsaved input gets one source snapshot and no saved test record.
run_input_snapshot() (
  local session_image=$test_compiler work= root
  if [[ -n $local_seed ]]; then session_image=; session_compiler; fi
  stdin_workspace "$workspace" || exit 2
  prepare_test_helpers "$session_image" || exit 2
  mkdir -- "$work/stream" || exit 1
  # Keep exactly the suite the compiler sees for failure locations, even if it changes during execution.
  if [[ $suite_snapshot == suite ]]; then cat <"$entry" >"$work/stream/suite" || exit 1; fi
  if [[ ${change[0]-} == --proposal ]]; then
    stage_proposal "$test_candidate" "$work/stream" || exit 1
  fi
  if [[ ${change[0]-} != --proposal || $suite_snapshot == input ]]; then
    cat >"$work/stream/input" || exit 1
  fi
  if prepare_input_snapshot "$suite_snapshot" "$root" ${change[@]+"${change[@]}"}; then
    local -a report=("$label" "$filter" "$first_seed" "$cases")
    if report_tests "$work" "$work/suite.wasm" "$first_seed" "$cases"; then exit 0
    elif [[ $? != 2 ]]; then exit 1
    fi
  elif [[ $? != 2 ]]; then exit 1
  fi
  # Older compilers and suites with host imports must receive the same test source.
  if [[ $suite_snapshot != suite && -z $test_candidate ]] && (( ! find_library )) && [[ -f $repo/tools/test.mjs ]]; then
    "${test_reference[@]}" "${test_args[@]}" <"$work/source" || exit 1
  else exit 2
  fi
)
# Compile against one private stream and keep the suite alongside its table for the reporter.
prepare_input_snapshot() {
  local snapshot=$work/stream/$1 status=0
  shift
  expand_input_examples "$snapshot" "$session_image" || return 1
  prepare_stream_suite "$@" || status=$?
  if [[ $status == 1 && -s $work/log ]]; then test_diagnostic "$work/log"; return 1; fi
  mv -- "$snapshot" "$work/source" || return 1
  [[ $status == 0 ]] && core_binary <"$work/suite.wasm" || return 2
}
# Only a checkout can verify installed helpers against their source inputs.
test_helpers_stale() {
  [[ -f $repo/tools/bootstrap.sh ]] && ! "$repo/tools/test-host.sh" --check </dev/null 2>/dev/null
}
# Keep source coordinates identical in a single suite and a mixed proposal.
expand_input_examples() {
  local snapshot=$1 session_image=$2
  # Markdown fences already have their own scope and padded source coordinates.
  if [[ $label != *.[mM][dD] ]] && ! file_excludes '@example' "$snapshot"; then
    if read_module_examples "$snapshot" "$work/expanded" "$session_image"; then
      mv -- "$work/expanded" "$snapshot" || return 1
    elif [[ $? != 3 ]]; then
      printf 'Cannot read test examples in %s\n' "$label" >&2
      return 1
    fi
  fi
}
# Status 3 tells the caller to compile the original bytes.
read_module_examples() {
  local reader=$repo/lib/test-files.wasm snapshot_compiler=${3-}
  if [[ -z $portable_reader && $portable_checkout == 0 ]] && test_helpers_stale; then
    # Drafts already have a compiler snapshot and saved files can prepare one here.
    select_portable_tests && prepare_test_helpers "$snapshot_compiler" </dev/null || return 1
  fi
  if [[ -n $portable_reader ]]; then reader=$portable_reader
  elif (( portable_checkout )); then
    local compiler_choice=default run_module
    prepare_compiler_tool "$portable_image" test-files tools </dev/null || return 1
    reader=$run_module
  fi
  [[ -f $reader && ! -L $reader ]] || return 1
  "${compiler_runner[@]}" "$reader" --module <"$1" >"$2" 2>/dev/null
}
# Keep the physical module for edit detection and compile its examples as one private block.
expand_module_examples() {
  mkdir -- "$work/stream" || return 1
  if read_module_examples "$work/source" "$work/stream/input"; then
    page_block=$work/stream/input
    mv -- "$work/source" "$work/module" && cp -- "$page_block" "$work/source" || return 1
  elif [[ $? != 3 ]]; then return 1
  fi
}
# A cold macOS discovery can save library proofs before the first reader is built.
prepare_file_suite() {
  local compiler_sum=$1 reader=$test_record page_root=. kind=${2:-library}
  local -a identity=("$dir" "${source[1]}" "$repo/std" "$compiler_sum" "$filter")
  if [[ -z $page_block || $page_block != "$work/stream/input" ]]; then
    mkdir -p -- "$work/stream" && cp -- "$work/source" "$work/stream/input" || return 2
  fi
  if [[ -z $compiler_sum || ! -f $reader || -L $reader ]]; then reader=
  elif [[ -f $base.$kind && ! -L $base.$kind ]] &&
      "${compiler_runner[@]}" --dir "$dir::." --dir "$repo/std::std" --dir "$work/stream::stream" \
        "$reader" "--load-$kind" "${identity[@]}" 2>/dev/null <"$base.$kind" >"$run_module" &&
      core_binary <"$run_module"; then return 0
  fi
  local -a save=()
  if [[ -n $compiler_sum && ( -n $reader || -n $checkout_identity ) ]]; then
    save=("--save-$kind" "$dir" "$repo/std" "$compiler_sum")
  fi
  source+=(--test-block)
  prepare_stream_suite "$dir" ${save[@]+"${save[@]}"} || {
    [[ $? == 1 && -s $work/log ]] || return 2
    test_diagnostic "$work/log"
    return 1
  }
  local proof
  proof=$(<"$work/log")
  if (( ${#save[@]} )) && [[ $proof =~ ^[0-9a-f]{64}$ ]] &&
      { printf '%s' "$proof" && cat "$run_module"; } >"$work/staged"; then
    rename_output "$work/staged" "$base.$kind" 2>/dev/null || :
  fi
  return 0
}
# Keep full suites and the last filtered selection separate on portable installations.
portable_suite_record() {
  local script_reader=$test_record
  [[ -z $target && -z $page_block && -z $local_seed && $compiler_choice == default &&
     ! -f $repo/tools/bootstrap.sh && -f $test_record && ! -L $test_record &&
     ${#source[@]} == 2 && -f $entry && ! -L $entry && ! -L $cache &&
     ! -e $dir/lib.dx && ! -L $dir/lib.dx && ${source[1]} != std/* ]] &&
    stream_arguments "$entry" "$repo" "$filter" || return 1
  key=$(printf '%s\0%s' "$entry" "${filter:+selected}" | portable_digest) || return 1
  cp -- "$test_compiler" "$work/dx.wasm" && sum=$(portable_digest < "$work/dx.wasm") || return 1
  base=$cache/$key
  session_image=$work/dx.wasm
}
# The quoted filter selects a slot and verify_inputs checks the original filter and module.
has_test_filter() {
  local first
  [[ -f $1 && ! -L $1 ]] && IFS= read -r first <"$1" && [[ $first == "$filter_hint "* ]]
}
# Keep two loose selections and replace the older build when both slots are occupied.
test_slot() {
  local first=$cache/$key${local_seed:+.local}.inputs second=$cache/$key.next${local_seed:+.local}.inputs
  if ! has_test_filter "$first" && { has_test_filter "$second" || [[ $first -nt $second ]]; }; then
    key+=.next
  fi
}
# Only the canonical key may receive a new build after a miss.
cached_test() {
  # Keep full suites separate from filtered selections.
  local selection=${filter:+selected} hint= tried= verify=
  # Page proofs hash the extracted fence under its original source path.
  if [[ -n $page_block ]]; then
    page_digest=$(sha256sum <"$page_block") || exit 2
    page_digest=${page_digest%% *}
  elif [[ -n $local_seed && -z $target && -z $test_stamp ]]; then verify=--parallel
  fi
  if [[ -n $page_snapshot ]]; then selection+=.${target##*/}; fi
  # Give nested libraries a separate module slot for each import grant.
  if [[ ${source[2]-} == --library ]]; then selection+=":$dir"; fi
  if [[ -z $page_block && ${#source[@]} == 2 ]]; then
    if [[ -n $filter ]]; then printf -v filter_hint '%q' "$filter"; fi
    if [[ -z $target ]]; then hint=$cache/${entry##*/}${selection:+.selected}.key; fi
  fi
  if [[ -n $hint ]] && entry_hint; then
    if [[ -n $filter_hint ]]; then test_slot; fi
    cached_inputs --key "$key" "$verify" 2>/dev/null && return 0
    tried=$key
  fi
  key=$(printf '%s\0%s' "$entry" "$selection" | sha256sum) || exit 2
  key=${key%% *}
  if [[ -n $filter_hint ]]; then test_slot; fi
  base=$cache/$key${local_seed:+.local}
  [[ $tried != "$key" && ${#source[@]} == 2 ]] || return 1
  # Without the batch verifier, check each fence against the same compiler snapshot.
  if [[ -n $page_snapshot ]]; then
    [[ ! -f $test_record ]] || return 1
    local test_stamp=$page_snapshot
  fi
  if [[ -n $hint ]]; then save_entry_hint "$base" "${selection:+.selected}"; fi
  cached_inputs --key "$key" "$verify" 2>/dev/null
}
# Cache code and its input hashes, never test outcomes.
run_focused_test() (
  local cache=${DX_CACHE_DIR:-$repo/_build}/$test_table_dir work= snapshot key base sum dir entry heap
  local standalone=$test_compiler compiler=$test_compiler run_module status=0 record target=${1-} fence=${2-}
  local page_block=$fence page_snapshot=${3-} page_digest=
  local -a source=() grant=()
  [[ ! -L $repo/std && ! -L $repo/tools ]] &&
    inspection_file "${5-$discovery_workspace}" --defer-heap && [[ ${#source[@]} == 2 || -n $target ]] &&
    commands_available mktemp cp cmp grep rm mv wasmtime &&
    { apple_tools || type -P sha256sum >/dev/null; } || exit 2
  umask 077
  # Keep the proof and its module together even when the shared cache cannot hold the suite.
  if [[ $cache == */../* ]] || { [[ ! -d $cache ]] && ! mkdir -p -- "$cache" 2>/dev/null; } ||
      ! stream_work "$cache/.suite-XXXXXXXX"; then
    stream_work || exit 2
    local DX_CACHE_DIR=$work/cache
    cache=$DX_CACHE_DIR/$test_table_dir
    mkdir -p -- "$cache" || exit 2
  fi
  run_module=$work/suite.wasm
  cp -- "${page_block:-$entry}" "$work/source" || exit 2
  if [[ -n $checkout_identity && -z $test_stamp ]]; then
    # Discovery already has a private image and digest for all its suites.
    if [[ -n ${4-} ]]; then
      test_compiler=$session_image sum=$4
    else
      cp -- "$test_compiler" "$work/dx.wasm" || exit 2
      test_compiler=$work/dx.wasm
      sum=$(sha256sum <"$test_compiler") || exit 2
    fi
    test_stamp="${sum%% *}  $checkout_identity"
  fi
  # The macOS stream path runs before cache lookup and the helpers can reuse the suite's heap.
  if apple_tools; then inspection_heap --focused-test; fi
  if [[ -z $portable_reader ]]; then prepare_test_helpers || exit 2; fi
  if [[ -z $page_block ]]; then
    if [[ -n $target ]]; then mkdir -p -- "$target" || exit 2; fi
    if ! file_excludes '@example' "$work/source"; then
      local was_portable=$portable_tests
      expand_module_examples || exit 2
      # Keep tables built for the portable reporter separate from native literal pools.
      if (( ! was_portable && portable_tests )); then
        cache=${DX_CACHE_DIR:-$repo/_build}/portable/$test_table_dir
        mkdir -p -- "$cache" || exit 2
      fi
    fi
  fi
  local filter_hint= prepared=${7-}
  if [[ -n $page_snapshot ]]; then prepared=$target; fi
  if [[ -n $prepared ]] && { [[ ! -f $prepared.source ]] || ! cmp -s -- "$work/source" "$prepared.source"; }; then
    prepared=
  fi
  if fifo_sessions && [[ -z $checkout_identity ]]; then
    local session_image=${session_image:-$test_compiler}
    if [[ -n $page_block && -n $prepared ]]; then run_module=$prepared.wasm
    elif portable_suite_record; then prepare_file_suite "$sum" test || exit $?
    else prepare_file_suite "" || exit $?
    fi
    core_binary < "$run_module" || exit 2
  elif DX_CACHE_DIR=${cache%/*} cached_test; then :
  elif (( ${#source[@]} != 2 )); then
    inspection_heap --saved-test "${6-}"
    prepare_file_suite "${4-}" || exit $?
  else
    if [[ -z $target && -z $page_block ]]; then inspection_heap --focused-test
    else inspection_heap --saved-test "${6-}"
    fi
    local image=$work/dx.wasm
    if [[ -n $page_snapshot ]]; then
      image=$session_image
      snapshot=$page_snapshot
    elif [[ -n $test_stamp ]]; then
      image=$test_compiler snapshot=$test_stamp
    # Discovery already hashed its private compiler copy or open descriptor.
    elif [[ -n ${4-} && $session_image != "$standalone" ]]; then
      image=$session_image snapshot="$4  $standalone"
    elif [[ -n $local_seed ]]; then
      if (( ! portable_checkout )); then prepare_checkout "$work/dx.wasm" --capture || exit $?; fi
      local command_hash=${snapshot%% *}
      snapshot=${snapshot#*$'\n'}
      (( ${#snapshot} <= 65536 )) || exit 2
      # A changed checkout command needs its own Wasmtime compilation before the first test.
      # Keep the bootstrap engine cache when a source edit reproduces the seed.
      if [[ -n $filter && -z $target && -z $page_block && ${entry%/*} -ef $repo/compiler && $command_hash != "${snapshot%% *}" ]]; then
        plain_compiler+=(-O opt-level=0)
      fi
    else
      local compiler=$standalone
      if [[ -n $target ]]; then compiler=$session_image; fi
      cp -- "$compiler" "$work/dx.wasm" && sum=$(sha256sum < "$work/dx.wasm") || exit 2
      snapshot="${sum%% *}  $standalone"
    fi
    local log=$work/log
    if [[ -n $prepared ]]; then
      run_module=$prepared.wasm log=$prepared.inputs
    elif [[ -n $page_block ]]; then
      [[ $page_block == /* && $page_block != *::* ]] || exit 2
      grant=(--dir "${page_block%/*}::stream")
      source+=(--test-block)
    else
      "${plain_compiler[@]}" --env DX_SCALAR_HOST=defer --env DX_TEST_POOL=$((1 - portable_tests)) --dir "$dir::." --dir "$repo/std::std" \
        "$image" --std-preopen "${source[@]}" --test-block tests -- --table \
        --proof "$dir" "$repo" "$snapshot" "$label" "$filter" <"$work/source" >"$run_module" 2>"$work/log" || status=$?
    fi
    if (( ${#grant[@]} || status == 4 )); then
      prepare_test_module "${plain_compiler[@]}" --env DX_SCALAR_HOST=binary \
        --dir "$dir::." --dir "$repo/std::std" ${grant[@]+"${grant[@]}"} \
        "$image" --std-preopen "${source[@]}" tests -- --table \
        --proof "$dir" "$repo" "$snapshot" "$label" "$filter" >"$run_module" 2>"$work/log" || {
          [[ $? == 1 && -s $work/log ]] || exit 2
          if [[ $label == *.[mM][dD] ]]; then page_errors "$work/log" >&2
          else print_diagnostic <"$work/log" >&2
          fi
          exit 1
        }
    elif [[ $status == 3 ]]; then print_diagnostic <"$work/log" >&2; exit 1
    elif [[ $status != 0 ]]; then exit 2
    fi
    core_binary < "$run_module" || exit 2
    record=$(<"$log")
    sum=$(sha256sum < "$run_module") || exit 2
    [[ ${record%%$'\n'*} == "dx-test-v1 ${sum%% *}" ]] || exit 2
    printf '%s%s%s\n' "${filter_hint:+$filter_hint }" "${page_digest:+$page_digest }" "${record#*$'\n'}" >"$work/inputs"
    cp -- "$run_module" "$work/staged" && rename_output "$work/staged" "$base.wasm" &&
      rename_output "$work/inputs" "$base.inputs" || :
    # The evaluator read the entry from disk, so verify its proof against the captured source.
    if [[ $status == 4 ]]; then DX_CACHE_DIR=${cache%/*} cached_inputs --key "$key" || exit 2; fi
  fi
  cmp -s -- "${page_block:-$entry}" "$work/source" || exit 2
  if [[ -f $work/module ]]; then cmp -s -- "$entry" "$work/module" || exit 2; fi
  if [[ -n $target ]]; then
    cmp -s -- "$standalone" "$session_image" || exit 2
    # Only Markdown fences already have a source snapshot in the page directory.
    if [[ -z $fence ]]; then cp -- "$work/source" "$target/" || exit 2; fi
    cp -- "$run_module" "$target/suite.wasm" || exit 2
    exit 0
  fi
  local -a report=("$label" "$filter" "$first_seed" "$cases")
  report_tests "$work" "$run_module" "$first_seed" "$cases"
)
# Keep the compiler worker on the same verified checkout generation as the fallback.
session_test() {
  local session_image=$test_compiler compiler=$test_compiler heap dir entry
  local -a source=() helper=() host=("$repo/lib/test-host")
  [[ ! -L $repo/std && ! -L $repo/tools ]] && inspection_file "$test_workspace" --focused-test || return 2
  if [[ -n $local_seed ]]; then
    session_image=
    session_compiler
  fi
  if (( portable_tests || find_library )); then
    (( resident )) || return 2
    local standalone=$session_image local_seed= workspace=$test_workspace test_label=$label
    try_portable_session
    return 2
  fi
  if (( resident )); then
    host+=(--stdio)
    if [[ -f $repo/tools/test.mjs ]]; then
      helper=("${test_reference[@]}" --compiler "$session_image" ${test_workspace:+--workspace "$test_workspace"} --stdio --filter "$filter"
        --seed "$first_seed" --cases "$cases" "$label")
    fi
  else
    host+=(--report "" 2 "$repo/lib/test-output.wasm" --reply --once)
    if [[ -f $repo/lib/test-record.wasm && ! -L $repo/lib/test-record.wasm ]]; then
      local layout=loose
      if (( ${#source[@]} == 3 )); then layout=library; fi
      helper=("${compiler_runner[@]}" --dir "$dir::." --dir "$repo/std::std" "$repo/lib/test-record.wasm"
        --run "${source[1]}" "$layout" "$label" "$first_seed" "$cases")
    fi
  fi
  local cache=${DX_CACHE_DIR:-$repo/_build}/dx-resident-v1
  [[ -d $cache ]] || mkdir -p -- "$cache" 2>/dev/null || cache=
  export DX_TEST_CACHE=$cache
  host+=("$first_seed" "$cases" "$dir" "$repo/std" "${entry%/*}/lib.dx" "$test_workspace" "$repo/tools"
    "${#helper[@]}" ${helper[@]+"${helper[@]}"} "${plain_compiler[@]}" --env DX_SCALAR_HOST=binary --env DX_TEST_POOL=1 --env DX_TEST_IMPORT_POOL=1
    --dir "$dir::." --dir "$repo/std::std" "$session_image" --std-preopen "${source[@]}"
    session -- tests "$label" "$filter" "$first_seed" "$cases")
  if (( resident )); then exec "${host[@]}"; fi
  "${host[@]}" </dev/null
}
discover=0 listing=run test_stamp= portable_tests=0 portable_checkout=0
test_args=("$@")
test_request "$@" || test_fallback
# Share helper proofs with checkout commands but isolate portable tables from native literal pools.
test_table_dir=dx-test-v1
test_list_dir=dx-tests-v4
checkout_identity=
if (( portable_checkout )); then
  test_table_dir=portable/dx-test-v1
  # Each macOS checkout command has a different path even when the compiler bytes match.
  if apple_tools && type -P sha256sum >/dev/null; then checkout_identity=$repo/compiler/lookup.dx; fi
fi
if (( find_library )); then
  test_table_dir+=-${library_option#--}
  test_list_dir+=-${library_option#--}
fi
portable_reader=
test_record=$repo/lib/test-record.wasm
if [[ $listing == run && $discover == 0 && $unsaved != page ]]; then return 0; fi
# The source and compiler snapshots identify the exact request that produced this listing.
list_saved() (
  local cache=${DX_CACHE_DIR:-$repo/_build}/$test_list_dir key record snapshot sum encoded status=0 heap=
  local work compiler=$repo/lib/dx.wasm dir entry
  local -a source=()
  [[ $OSTYPE == linux* && $cache != */../* && ! -L $repo/tools && ! -L $repo/std &&
     ! -L $repo/tools/standalone.mjs && ! -L $repo/tools/local-compiler.mjs &&
     ! -L $repo/tools/test.mjs && ! -L $repo/tools/test-compiler.mjs ]] &&
    commands_available sha256sum mktemp grep base64 cp cmp mkdir mv cat rm stat wasmtime &&
    stream_arguments "$filter" "$label" "$repo" && inspection_file "" --saved-test &&
    [[ ${#source[@]} == 2 && -n $heap ]] || exit 1
  key=$(printf 'standalone\0%s\0%s' "$repo/std" "$entry" | sha256sum) || exit 1
  record=$cache/${key%% *}.bin
  umask 077
  mkdir -p -- "$cache" && work=$(mktemp -d "$cache/.list.XXXXXXXX") || exit 1
  cleanup_on_exit "$work"
  cp -- "$entry" "$work/source" && file_excludes '@example' "$work/source" || exit 1
  if [[ -e $record || -L $record ]]; then
    # Even a timestamp-only edit can reuse a full module.
    [[ -f $record && ! -L $record ]] && cp -l -- "$record" "$work/old" &&
      sum=$(sha256sum < "$work/source") && file_excludes "${sum%% *}" "$work/old" || exit 1
  fi
  if [[ -z $local_seed ]] || ! cached_checkout "$work/dx.wasm" --capture; then
    if [[ -n $local_seed ]]; then compiler=$(node "$repo/tools/local-compiler.mjs" --save-run </dev/null) || exit 1; fi
    cp -- "$compiler" "$work/dx.wasm" && snapshot=$(sha256sum < "$work/dx.wasm") || exit 1
  fi
  "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" "$work/dx.wasm" --std-preopen \
    "${source[@]}" test-list -- --record "$dir" "$repo" "$label" "$filter" \
    "${snapshot%% *}" "gc-heap-initial-size=$heap" <"$work/source" >"$work/lines" 2>"$work/encoded" || status=$?
  [[ ( $status == 0 && -s $work/encoded || $status == 3 ) && -s $work/lines &&
     ! -L $entry ]] && cmp -s -- "$work/source" "$entry" || exit 1
  # Another process may have published a full module while the compiler was running.
  if [[ -s $work/encoded ]]; then
    IFS= read -r encoded <"$work/encoded" && [[ $encoded == 'DXTEST4 '* ]] &&
      base64 --decode <<< "${encoded#* }" >"$work/record" || exit 1
    if [[ -e $work/old ]]; then [[ $record -ef $work/old ]] && mv -T -- "$work/record" "$record"
    else mv -nT -- "$work/record" "$record"
    fi
  fi
  if [[ $status == 3 ]]; then cat "$work/lines" >&3; exit 3; fi
  cat "$work/lines"
)
# A loose file uses its containing directory and a library keeps its workspace-relative entry.
list_workspace() (
  local compiler=$test_compiler work dir entry heap=134217728 status=0
  local -a source=()
  [[ ! -L $repo/std && ! -L $repo/tools && ! -L $repo/tools/test.mjs ]] &&
    stream_arguments "$workspace" "$label" "$filter" "$repo" "$compiler" || exit 2
  workspace_entry --saved-test "$label: " || exit 2
  stream_work || exit 2
  if [[ -n $local_seed ]]; then checkout_for_query; fi
  local cache=${DX_CACHE_DIR:-$repo/_build}/$test_list_dir digest=
  local -a grant=()
  if [[ ${source[2]-} == --library && $cache != *::* && ! -L $cache ]] &&
      type -P sha256sum >/dev/null && { [[ -d $cache ]] || mkdir -p -- "$cache" 2>/dev/null; } &&
      { [[ -n $local_seed ]] || { cp -- "$compiler" "$work/dx.wasm" && compiler=$work/dx.wasm; }; } &&
      digest=$(sha256sum <"$compiler"); then
    digest=${digest%% *}
    grant=(--dir "$cache::cache")
    if [[ -f $repo/lib/test-record.wasm && ! -L $repo/lib/test-record.wasm ]] &&
        "${compiler_runner[@]}" "${grant[@]}" --dir "$repo/std::std" --dir "$dir::." \
        "$repo/lib/test-record.wasm" --workspace "$dir" "$repo/std" "$entry" "$digest" "$label" "$filter" \
        </dev/null >"$work/list" 2>/dev/null; then
      cat "$work/list" || exit 1
      exit 0
    fi
  else digest=
  fi
  "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" "${grant[@]}" "$compiler" --std-preopen \
    "${source[@]}" test-list -- --list-file "$dir" "$repo" "$digest" "gc-heap-initial-size=$heap" "$filter" "$label" \
    </dev/null >"$work/list" 2>"$work/error" || status=$?
  case $status in
    0) cat "$work/list" ;;
    3) cat "$work/error" >&2; exit 1 ;;
    *) exit 2 ;;
  esac
)
# Unsaved listings never create or reuse a saved test artifact.
list_input() {
  local work root probe compiler=$test_compiler status=0 dir entry heap
  local -a source=() change=()
  if [[ $listing == import || $listing == candidate ]]; then
    test_change_layout
  elif [[ $listing == block ]]; then
    stream_arguments "$workspace" && test_block_layout || return 0
  fi
  # A write-only descriptor can still name a readable file.
  if (( BASH_VERSINFO[0] >= 5 )); then
    IFS= read -r -n 0 probe 2>/dev/null || return 0
  fi
  [[ ! -d /dev/stdin && -f $compiler && -r $compiler &&
     ! -L $repo/tools/test.mjs && ! -L $repo/tools/test-compiler.mjs ]] &&
    stream_arguments "$filter" "$label" "$workspace" "$repo" && stdin_workspace "$workspace" || return 0
  # Earlier Bash consumes the whole first line for -n 0.
  # Save a single byte, including NUL, and let cat copy the rest unchanged.
  if (( BASH_VERSINFO[0] < 5 )); then
    if LC_ALL=C IFS= read -r -d '' -n 1 probe 2>"$work/read-error"; then
      if [[ -z $probe ]]; then printf '\0'; else printf '%s' "$probe"; fi >"$work/source"
      cat >>"$work/source"
      exec <"$work/source"
    elif [[ -s $work/read-error ]]; then
      rm -rf -- "$work"
      trap - EXIT
      return 0
    fi
  fi
  if [[ -n $local_seed ]]; then checkout_for_query; fi
  local -a grants=(--dir "$root::." --dir "$repo/std::std")
  if [[ ${change[0]-} == --proposal ]]; then
    mkdir "$work/proposal" && stage_proposal "$test_candidate" "$work/proposal" || exit 1
    grants+=(--dir "$work/proposal::proposal")
  fi
  "${plain_compiler[@]}" "${grants[@]}" "$compiler" --std-preopen \
    ${source[@]+"${source[@]}"} test-list -- --display "$root" "$repo" "$label" "$filter" \
    ${change[@]+"${change[@]}"} 2>"$work/error" || status=$?
  if [[ $status == 0 ]]; then exit 0; fi
  if [[ $listing == block && -n $test_candidate ]] && proposal_buffer_error test-list; then exit 1; fi
  if [[ $status == 3 ]]; then cat "$work/error" >&2
  else source_error "$root" "${source[1]-$label}" "Standalone compiler exited with $status" < "$work/error"
  fi
  exit 1
}
# Wait for every worker before removing scratch files or redirecting the complete request.
collect_listings() {
  local pid
  for pid in ${pids[@]+"${pids[@]}"}; do
    if wait "$pid"; then :
    elif [[ $? == 3 ]]; then failed=1
    else retry=1
    fi
  done
  pids=()
  (( ! retry ))
}
# Bash 5.1 can identify the process that finished first with wait -n -p.
can_wait_for_any() {
  (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) ))
}
# Refill one worker slot while slower listings or module builds finish.
collect_listing_slot() {
  local finished status=0 i
  if (( limit > 1 )) && can_wait_for_any; then
    wait -n -p finished "${pids[@]}" 2>/dev/null || status=$?
    if [[ -n ${finished-} ]]; then
      for i in "${!pids[@]}"; do
        if [[ ${pids[i]} == "$finished" ]]; then
          unset 'pids[i]'
          if (( status == 3 )); then failed=1
          elif (( status != 0 )); then retry=1; break
          fi
          return 0
        fi
      done
    fi
  fi
  # Drain the batch on fallback, on older Bash or when wait could not select a child.
  collect_listings
}
# Bound compiler processes and test threads by the available CPUs and memory.
test_limit() {
  local value cpus
  if [[ $OSTYPE == darwin* ]]; then
    cpus=$(sysctl -n hw.logicalcpu 2>/dev/null) || cpus=1
  else
    cpus=$(nproc 2>/dev/null) || cpus=1
  fi
  [[ $cpus =~ ^[1-9][0-9]{0,5}$ ]] || cpus=1
  limit=$cpus
  (( test_jobs > 0 && test_jobs < limit )) && limit=$test_jobs
  if (( ! test_jobs )); then
    (( limit > 32 )) && limit=32
    if available_memory 2>/dev/null; then
      (( limit > value / 1048576 )) && limit=$((value / 1048576))
    else limit=1
    fi
  fi
  execution_limit=$limit
  # Keep automatic compilation serial on macOS while separate Wasmtime instances run suites.
  if (( ! test_jobs && portable_tests )) && [[ $OSTYPE == darwin* ]]; then
    execution_limit=$((cpus < 4 ? cpus : 4))
  fi
  if (( ! test_jobs && limit > 12 )); then limit=12; fi
  return 0
}
# Publish in input order and diagnose an empty selection once across all files.
finish_listings() {
  if (( ${#out[@]} )); then
    cat "${out[@]}" >"$work/list" || exit 2
    if (( ${#err[@]} )) && [[ $action != --selected || $test_explain == 1 || ! -s $work/list ]]; then
      cat "${err[@]}" >&2 || exit 1
    fi
    if [[ $action == --selected && -s $work/list ]]; then run_plan; exit $?; fi
    if [[ -s $work/list ]]; then cat "$work/list" || exit 1; exit "$failed"; fi
  fi
  if (( test_changed && ! failed )) && [[ -z $filter ]]; then finish_unchanged; fi
  if (( ! failed )); then printf '%s\n' "${files[0]}" >&2; fi
  exit 1
}
# Share one compiler heap across siblings while recording each suite's focused build heap.
list_suites() {
  local selection=$1
  shift
  local label=$1 dir entry heap=134217728 compiler=$session_image
  local -a source=() draft=()
  inspection_file "${discovery_workspace:-}" --saved-test || return 2
  if [[ -n $test_draft ]]; then
    # A loose suite cannot read a project import outside its own directory.
    [[ $test_draft == "${dir%/}/"* ]] || return 0
    draft=(--import-buffer "${test_draft#"${dir%/}/"}")
  fi
  if [[ -n ${page_heap-} && ! $dir -ef $repo/compiler ]]; then
    plain_compiler=("${compiler_runner[@]}" -O gc-heap-initial-size="$page_heap")
  elif (( ( $# > 1 || shared_heap ) && group_heap > heap )); then
    plain_compiler=("${compiler_runner[@]}" -O gc-heap-initial-size="$group_heap")
  fi
  "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" ${listing_grant[@]+"${listing_grant[@]}"} "$session_image" --std-preopen \
    "${source[@]}" test-list -- ${test_affected[@]+"${test_affected[@]}"} ${draft[@]+"${draft[@]}"} \
    "$action" "$dir" "$repo" "$digest" "gc-heap-initial-size=$heap" "$filter" "$@" <"$selection"
}
# Each worker sees only its own source directory and the standard library.
list_test_file() (
  local label=$1 entry dir heap compiler=$test_compiler
  if [[ $label == *.dx && -z $page_lock ]]; then
    local session_image=$test_compiler digest= shared_heap=0 group_heap=0
    local -a listing_grant=()
    list_suites /dev/null "$label"
    exit $?
  fi
  local -a source=() grant=() change=()
  page_entry || exit 2
  if [[ -n $page_lock ]]; then
    grant=(--dir "$page_lock::stream")
    if [[ -f $page_lock/lib.dx ]]; then change=(--proposal)
    else change=(--candidate)
    fi
  fi
  if [[ $label == *.dx ]]; then
    local input=/dev/null status=0
    if [[ ${change[0]} == --candidate ]]; then input=$page_lock/candidate; fi
    "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" "${grant[@]}" "$test_compiler" --std-preopen \
      "${source[@]}" test-list -- --partial-display "$dir" "$repo" "$label" "$filter" "${change[@]}" <"$input" || status=$?
    if (( status == 1 || status == 3 )); then exit 3; fi
    exit "$status"
  fi
  read_page --examples >"$work/$2.blocks" || exit $?
  "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" ${grant[@]+"${grant[@]}"} "$test_compiler" --std-preopen \
    "${source[@]}" --test-block test-list -- "$3" "$label" "$filter" ${change[@]+"${change[@]}"} \
    <"$work/$2.blocks" 2>"$work/$2.diagnostics" || {
      [[ $? == 3 ]] || exit 2
      page_errors "$work/$2.diagnostics" >&2
      exit 3
    }
)
# Reuse a single reader and compiler snapshot across discovery, extraction and reporting.
prepare_test_reader() {
  local compiler_choice=default run_module fd image=$1
  # The proof needs a stable name for both a session descriptor and a private compiler copy.
  if ! fifo_sessions; then
    if [[ $1 == /proc/$$/fd/* ]]; then fd=${1##*/}
    else exec {fd}<"$1" || return 2
    fi
    image=/proc/self/fd/$fd
  fi
  prepare_compiler_tool "$image" test-files tools </dev/null || return 2
  portable_reader=$run_module
  # A loose checkout only needs the record reader once there are listings to verify.
  if (( discover )) && [[ ( $portable_tests == 1 && -n $discovery_workspace ) ||
      ( -n $checkout_identity && -d ${DX_CACHE_DIR:-$repo/_build}/$test_list_dir ) ]]; then
    prepare_compiler_tool "$image" test-record </dev/null || return 2
    test_record=$run_module
  fi
  if (( portable_tests )); then prepare_test_helpers "$image" </dev/null || return 2; fi
}
# Read NUL-separated names without losing empty slots on Apple's Bash.
read_test_records() {
  if (( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )); then
    mapfile -d '' -t "$1"
    return
  fi
  local index=0
  case $1 in
    files) files=() ;;
    items) items=() ;;
    fields) fields=() ;;
    chunk) chunk=() ;;
    *) return 1 ;;
  esac
  while IFS= read -r -d '' "$1[$index]"; do index=$((index+1)); done
  unset "$1[$index]"
}
# Bound both preopened directories and argument bytes for a file or stdin selection.
walk_test_batches() {
  local LC_ALL=C reader=$1 limit=$2 start=0 first=0 count=0 bytes=0 i
  local -a grants=()
  for ((i=0; i<${#test_roots[@]}; i++)); do
    # A directory can appear twice, once as a label and again as a runtime grant.
    bytes=$((bytes+2*${#test_roots[i]}+64))
    if [[ ${test_roots[i]} == */ ]]; then count=$((count+2)); fi
    if (( i+1 == ${#test_roots[@]} || i-start+1 == limit || bytes >= 65536 )); then
      if (( count )); then grants=("${test_grants[@]:first:count}"); else grants=(); fi
      "${compiler_runner[@]}" ${grants[@]+"${grants[@]}"} "$reader" ${test_selection:+"$test_selection"} \
        --batch "$PWD" "${test_roots[@]:start:i-start+1}" </dev/null 2>/dev/null || return 2
      start=$((i+1)) first=$((first+count)) count=0 bytes=0
    fi
  done
}
# Prepare the same verified walker for Git input lists and directory discovery.
ensure_test_reader() {
  if (( discover )) && [[ -z $portable_reader ]] && test_helpers_stale; then
    prepare_test_reader "$session_image" || return 2
  fi
}
# Only the walker gets directory grants, and each compiler gets its own source directory.
discover_test_files() {
  local reader maximum=128 ceiling
  # A cached single-file listing skips the walk and Markdown has already checked its reader.
  ensure_test_reader || return 2
  reader=${portable_reader:-$repo/lib/test-files.wasm}
  # Leave room for inherited descriptors and the runtime on hosts with a low soft limit.
  if (( ${#test_grants[@]} > 32 )); then
    ceiling=$(ulimit -n) || ceiling=unlimited
    if [[ $ceiling =~ ^[0-9]+$ ]] && (( ceiling < 2*maximum )); then
      maximum=$((ceiling > 1 ? ceiling/2 : 1))
    fi
  fi
  if [[ -n $test_inputs0 ]] || (( ${#test_roots[@]} > maximum )); then
    walk_test_batches "$reader" "$maximum" >"$work/walk-parts" || return 2
    "${compiler_runner[@]}" "$reader" --merge "$PWD" "$filter" <"$work/walk-parts" >"$work/files" 2>/dev/null || return 2
  else
    local input=/dev/null
    if [[ -n $test_draft ]]; then input=$work/draft; fi
    "${compiler_runner[@]}" ${test_grants[@]+"${test_grants[@]}"} "$reader" ${test_draft:+--import-buffer} \
      ${candidate_project:+--project} ${test_selection:+"$test_selection"} "$PWD" "$filter" "${test_roots[@]}" \
      >"$work/files" <"$input" 2>/dev/null || {
        if [[ $? == 3 && -n $test_draft ]]; then printf '<stdin>: invalid UTF-8\n' >&2; exit 1; fi
        return 2
      }
  fi
  read_test_records files <"$work/files" || return 2
  (( ${#files[@]} )) || return 2
}
discover_pages() {
  if [[ -n $candidate_project && ${#test_grants[@]} == 0 ]]; then
    files=("" "${test_roots[@]}")
    return 0
  fi
  discover_test_files || return 2
  if (( ${#files[@]} == 1 )); then
    printf '%s\n' "${files[0]}" >&2
    return 1
  fi
}
read_page() {
  local mode=$1
  shift
  "${compiler_runner[@]}" "$@" "${portable_reader:-$repo/lib/test-files.wasm}" "$mode" <"${page_input:-$label}" 2>/dev/null || {
    if [[ $? == 3 && -n $page_input ]]; then
      printf '%s: invalid UTF-8\n' "$label" >&2
      return 3
    fi
    return 2
  }
}
extract_page() {
  count=$(read_page --extract --dir "$1::.") || return $?
  [[ $count =~ ^[0-9]{1,10}$ ]]
}
# Stage all replies so an unsupported page can redirect the entire request.
list_test_files() {
  local i limit execution_limit retry=0 failed=0
  local -a files=() out=() err=() pids=()
  if (( ${#test_roots[@]} == 1 && ! ${#test_grants[@]} )); then
    if list_test_file "$label" 0 --display-blocks >"$work/list" 2>"$work/error"; then :
    elif [[ $? == 3 ]]; then failed=1
    else return 2
    fi
    cat "$work/list" || return 1
    if (( failed )); then cat "$work/error" >&2; return 1; fi
    return 0
  fi
  if [[ -z $test_stamp ]]; then
    cp -- "$test_compiler" "$work/dx.wasm" || return 2
    test_compiler=$work/dx.wasm
  fi
  discover_pages || return $?
  test_limit
  for (( i=1; i<${#files[@]}; i++ )); do
    out+=("$work/$i.out")
    err+=("$work/$i.err")
    list_test_file "${files[i]}" "$i" --partial-blocks >"$work/$i.out" 2>"$work/$i.err" &
    pids+=("$!")
    if (( ${#pids[@]} == limit )); then collect_listings || return 2; fi
  done
  collect_listings || return 2
  finish_listings
}
# Build the reader and list explicit examples with one Wasmtime engine configuration.
page_listing_heap() {
  local file value
  page_heap=134217728
  if ! available_memory 2>/dev/null || (( test_jobs > value / 1048576 )); then
    page_heap=33554432
  else
    for file in "${test_roots[@]}"; do
      if [[ $file == *.test.dx && -f $file && ! -L $file && ! ${file%/*} -ef $repo/compiler &&
            $(stat -c %s -- "$file" 2>/dev/null) -ge 65536 ]]; then
        page_heap=268435456
        break
      fi
    done
  fi
  plain_compiler=("${compiler_runner[@]}" -O gc-heap-initial-size="$page_heap")
}
# Keep the private checkout compiler outside the writable block directory.
page_test() (
  local work= snapshot test_stamp= page_heap=
  # Keep one explicit compiler selection without evicting the default compiler's suites.
  if [[ $compiler_choice == explicit ]]; then
    local DX_CACHE_DIR=${DX_CACHE_DIR:-$repo/_build}/explicit
  fi
  if (( ! portable_checkout )) && test_helpers_stale; then
    select_portable_tests || exit 2
    test_table_dir=portable/$test_table_dir
  fi
  if [[ -n $local_seed ]]; then
    stream_work || exit 2
    prepare_checkout "$work/dx.wasm" --capture || exit $?
    test_compiler=$work/dx.wasm
    # A private path changes on every invocation, so key the digest by its source entry.
    test_stamp="${snapshot%% *}  $repo/compiler/lookup.dx"
    local_seed=
  elif (( portable_checkout )); then
    stream_work || exit 2
    cp -- "$test_compiler" "$work/dx.wasm" || exit 2
    if apple_tools; then
      snapshot=$(shasum -a 256 <"$work/dx.wasm") || exit 2
      # The macOS launcher also passes a temporary compiler when only shasum is available.
      test_stamp="${snapshot%% *}  $repo/compiler/lookup.dx"
    else
      snapshot=$(sha256sum <"$work/dx.wasm") || exit 2
      test_stamp="${snapshot%% *}  $test_compiler"
    fi
    test_compiler=$work/dx.wasm
  fi
  if (( portable_checkout )); then
    if [[ $listing == page ]]; then page_listing_heap; fi
    prepare_test_reader "$test_compiler" || exit 2
  fi
  page_request
)
# Keep the single page snapshot or resolve each explicit file within the original workspace.
page_entry() {
  if [[ -n $page_lock && -n $page_dir ]]; then
    dir=$page_dir
    source=("${page_source[@]}")
  elif [[ -n $page_lock ]]; then
    inspection_file "$discovery_workspace" --saved-test 2>/dev/null && [[ ${source[2]-} == --library ]]
  else
    inspection_file "$discovery_workspace" --test-block 2>/dev/null
  fi
}
page_request() (
  local work= page_root=. page_input= status=0 page_lock= page_dir=
  local -a page_source=()
  stream_work || exit 2
  if [[ -n $test_candidate ]]; then
    local compiler=$test_compiler workspace=$test_workspace dir entry heap
    local -a source=() change=()
    local label root
    if [[ -n $candidate_project ]]; then
      local -a files=()
      project_entry "$workspace" "$candidate_project"
      [[ -f $candidate_project/lib.dx && ! -L $candidate_project/lib.dx ]] || {
        echo "Expected a project with lib.dx: $candidate_project" >&2
        exit 1
      }
      test_grants=(--dir "$candidate_project::root0")
      test_roots=("$candidate_project/")
      discover_pages || exit $?
      test_roots=("${files[@]:1}")
      test_grants=()
    fi
    # Validate all remaining entries before the first entry opens a streamed lock.
    for label in "${test_roots[@]:1}"; do candidate_entry; done
    label=${test_roots[0]}
    test_change_layout
    if [[ ${#test_roots[@]} == 1 && -z $candidate_project ]]; then
      page_dir=$dir
      page_source=("${source[@]}")
      page_input=$work/document
      cat <"$entry" >"$page_input" || exit 1
    fi
    page_lock=$work/proposal
    mkdir -- "$page_lock" || exit 1
    if [[ ${change[0]-} == --proposal ]]; then stage_proposal "$test_candidate" "$page_lock" || exit 1
    else cat >"$page_lock/candidate" || exit 1
    fi
  elif (( input_page )); then
    page_input=$work/document
    cat >"$page_input" || exit 1
  fi
  process_page || status=$?
  # Retry with the complete page if the host cannot prepare a fence.
  if (( ! find_library )) && [[ $status == 2 && -n $page_input && -z $page_lock && -f $repo/tools/test.mjs ]]; then
    "${test_reference[@]}" "${test_args[@]}" <"$page_input" || exit 1
    exit 0
  fi
  exit "$status"
)
process_page() {
  local count
  if [[ $listing == page ]]; then list_test_files; return $?; fi
  [[ $work == /* && $work != *::* ]] || return 2
  if [[ -n $candidate_project ]] || (( ${#test_roots[@]} > 1 || ${#test_grants[@]} )); then run_pages; return $?; fi
  if extract_page "$work"; then :
  elif [[ $? == 3 ]]; then return 1
  else return 2
  fi
  if (( input_page || count != 1 )); then run_pages "$count"; return $?; fi
  if run_focused_test "" "$work/input"; then return 0
  elif [[ $? != 2 ]]; then return 1
  fi
  unsaved=block
  run_input_test <"$work/input"
}
# Each root argument corresponds to a distinct directory descriptor in the reader.
suite_grant() {
  local dir=$1 other
  if (( BASH_VERSINFO[0] >= 4 )); then
    [[ -z ${seen[$dir]-} ]] || return 0
    seen[$dir]=1
  else
    # The system Bash on macOS has indexed arrays only.
    for other in ${roots[@]+"${roots[@]}"}; do [[ $other != "$dir" ]] || return 0; done
  fi
  if [[ ${2-} == --proof ]]; then proof_directory "$dir" || return 1; fi
  physical_paths_match "$dir" || return 1
  roots+=("$dir")
  grants+=(--dir "$dir::suite${#roots[@]}")
}
# A filtered batch needs a matching module even for its first suite.
# This hint can skip an unlikely attempt, but only the verifier can accept a module.
try_suite_batch() {
  [[ -n $digest ]] || return 1
  local entry=${files[1]} key filter_hint modules=$test_tables
  [[ -n $filter ]] || return 0
  [[ $entry == /* ]] || entry=$PWD/${entry#./}
  [[ ! -e ${entry%/*}/lib.dx ]] || return 0
  key=$(printf '%s\0selected' "$entry" | sha256sum) || return 1
  key=${key%% *}
  printf -v filter_hint '%q' "$filter"
  has_test_filter "$modules/$key.inputs" || has_test_filter "$modules/$key.next.inputs"
}
# Check each directory once and let dX merge consecutive cache hits in discovery order.
cached_listings() {
  [[ -n $digest ]] || return 1
  local file dir
  if (( BASH_VERSINFO[0] >= 4 )); then local -A seen=(); fi
  (( ${#files[@]} > 1 )) || return 1
  local total=0 weight
  local -a roots=() grants=() costs=(0)
  local reader_action=$action
  if [[ -n $discovery_workspace ]]; then
    if [[ $action == --selected ]]; then reader_action=--selected-workspace; fi
    local root
    workspace_root "$discovery_workspace" || return 1
    roots+=("$root")
    grants+=(--dir "$root::workspace")
    if (( BASH_VERSINFO[0] >= 4 )); then seen[$root]=1; fi
  fi
  [[ -n $digest && -f $test_record && ! -L $test_record ]] || return 1
  for file in "${files[@]:1}"; do
    [[ $file == /* ]] || file=$PWD/${file#./}
    dir=${file%/*}
    [[ -n $dir && $dir != *::* ]] || return 1
    if [[ -n $discovery_workspace ]]; then
      [[ $file == "${root%/}/"* && ! -L $file ]] || return 1
    fi
    # Compiler suites link much of the compiler and cluster together in discovery order.
    weight=1
    if [[ $dir == "$repo/compiler" || $dir == "$PWD/compiler" ]]; then weight=16; fi
    total=$((total+weight))
    costs+=("$total")
    suite_grant "$dir" || return 1
  done
  local count=$((${#files[@]}-1)) start width index error=0 workers=$limit
  local end
  local -a starts=() readers=() chunk=() ready=() result=("${files[0]}")
  local -a reader=("${compiler_runner[@]}" --dir "$cache::cache" --dir "$repo/std::std" "${grants[@]}"
    "$test_record" ${test_affected[@]+"${test_affected[@]}"} "$reader_action" "$PWD" "$repo/std" "$digest" "$filter" "${roots[@]}")
  if (( count < 32 || limit == 1 )); then
    local request=$work/files
    if (( ${#test_affected[@]} )); then
      request=$work/selected-files
      cat "$test_prefix" "$work/files" >"$request" || return 1
    fi
    if "${reader[@]}" <"$request" >"$work/plan"; then
      read_test_records files <"$work/plan"
      return
    elif [[ $? == 3 && $action != --selected && -s $work/plan ]]; then
      complete=("$work/plan")
      return 0
    fi
    return 1
  fi
  # Readers are smaller than compiler workers and share the CPU and memory budget.
  if [[ $action != --selected || -n $filter ]] && (( ! test_jobs && execution_limit > workers )); then
    workers=$execution_limit
    (( workers <= 16 )) || workers=16
  fi
  width=$(((total+workers-1)/workers))
  (( width >= 16 )) || width=16
  for (( start=1; start<=count; start=end )); do
    for (( end=start+1; end<=count; end++ )); do
      (( costs[end-1]-costs[start-1] < width )) || break
    done
    starts+=("$start")
    (
      set -o pipefail
      {
        if (( ${#test_affected[@]} )); then cat "$test_prefix" || exit 2; fi
        printf '%s\0' "${files[0]}" "${files[@]:start:end-start}"
      } | "${reader[@]}"
    ) >"$work/read-$start" &
    readers+=("$!")
  done
  # Status 3 carries a complete nonempty listing with no plan framing.
  for index in "${!readers[@]}"; do
    start=${starts[index]}
    if wait "${readers[index]}"; then continue
    elif [[ $? == 3 && $action != --selected && -s $work/read-$start ]]; then
      ready[index]=$work/read-$start
    else error=1
    fi
  done
  (( ! error )) || return 1
  if (( ${#ready[@]} == ${#readers[@]} )); then
    complete=("${ready[@]}")
    return 0
  fi
  for index in "${!starts[@]}"; do
    start=${starts[index]}
    if [[ -n ${ready[index]-} ]]; then
      # Keep the verified range on disk even when a sibling needs recompilation.
      staged[${#result[@]}]=${ready[index]}
      result+=("" "")
    else
      read_test_records chunk <"$work/read-$start" || return 1
      [[ ${chunk[0]-} == "${files[0]}" ]] || return 1
      result+=("${chunk[@]:1}")
    fi
  done
  files=("${result[@]}")
}
# Share a reader only when the page has its own directory and standard library grants.
loose_page() {
  local compiler=$test_compiler
  inspection_file "$discovery_workspace" --saved-test && [[ ${#source[@]} == 2 &&
    ! -e $dir/lib.dx && ! -L $dir/lib.dx ]] && proof_directory "$dir"
}
page_cache_ready() {
  [[ $cache == /* && $cache != *::* && -d $cache && -f $test_record && ! -L $test_record ]]
}
# Verify all cached modules against one snapshot and one set of import hashes.
restore_page() {
  local entry dir cache=$DX_CACHE_DIR/$test_table_dir
  local -a source=()
  page_cache_ready && loose_page || return 1
  "${compiler_runner[@]}" --dir "$cache::cache" --dir "$repo/std::std" --dir "$dir::." --dir "$stage::stage" \
    "$test_record" --page "$entry" "$repo/std" "$snapshot" "$filter" "$count" </dev/null
}
# Compile a module or padded fence under its logical label without opening a saved suite.
prepare_input_block() {
  local work=$1 compiler=$test_compiler dir entry heap status=0
  local -a source=() change=()
  page_entry || return 2
  source+=(--test-block)
  mkdir -- "$work/stream" && cp -- "$2" "$work/stream/input" || return 2
  if [[ -n $page_lock ]]; then
    if [[ -f $page_lock/lib.dx ]]; then
      stage_proposal "$page_lock" "$work/stream" || return 2
      change=(--proposal)
    else
      cp -- "$page_lock/candidate" "$work/stream/candidate" || return 2
      change=(--candidate)
    fi
  fi
  prepare_stream_suite "$dir" ${change[@]+"${change[@]}"} || status=$?
  if [[ $status == 1 && -s $work/log ]]; then
    test_diagnostic "$work/log" 2>"$work/error" || return 2
  elif [[ $status != 0 ]] || ! core_binary <"$work/suite.wasm"; then return 2
  fi
}
# Share the compiler and parsed imports across missing fences from one saved page.
prepare_fences() (
  local k dir entry heap compiler=$session_image width cache=$DX_CACHE_DIR/$test_table_dir
  local -a source=() pending=() pids=()
  for (( k=0; k<count; k++ )); do
    [[ -f $stage/$k/suite.wasm ]] || pending+=("$k")
  done
  (( ${#pending[@]} >= 2 * limit )) || return 0
  inspection_file "$discovery_workspace" --saved-test && (( ${#source[@]} == 2 )) || return 1
  width=$(( (${#pending[@]} + limit - 1) / limit ))
  if (( width > 16 )); then width=16; fi
  for (( k=0; k+1<${#pending[@]}; k+=width )); do
    "${plain_compiler[@]}" --dir "$dir::." --dir "$repo/std::std" --dir "$stage::stage" \
      "$compiler" --std-preopen "${source[@]}" --test-block tests -- --table \
      --fences "$dir" "$repo" "$snapshot" "$label" "$filter" "${pending[@]:k:width}" </dev/null &
    pids+=("$!")
    if (( ${#pids[@]} == limit )); then collect_listings || return 1; fi
  done
  collect_listings || return 1
  # A missing compiler result or failed publication leaves the focused path available.
  if page_cache_ready && loose_page; then
    umask 077
    "${compiler_runner[@]}" --dir "$cache::cache" --dir "$repo/std::std" --dir "$dir::." --dir "$stage::stage" \
      "$test_record" --save-fences "$entry" "$repo/std" "$snapshot" "$filter" "$count" </dev/null
  fi
)
# A single fence uses the same cache key as a focused page invocation.
prepare_page() {
  local k retry=0 failed=0 proof=$snapshot
  local -a pids=()
  if (( count && ! input_page )) && [[ ${1-} != --staged ]]; then restore_page 2>/dev/null || :; fi
  if (( count == 1 )); then proof=
  elif (( ! input_page && count >= 2 * limit )); then
    prepare_fences >/dev/null 2>&1 || :
  fi
  for (( k=0; k<count; k++ )); do
    [[ -f $stage/$k/suite.wasm ]] && continue
    (
      local block=$stage/input
      if (( count != 1 )); then block=$stage/$k.block; fi
      if (( input_page )); then
        prepare_input_block "$stage/$k" "$block"
        exit $?
      fi
      if (( count != 1 )); then
        cp -- "$block" "$stage/$k/input" || exit 2
        block=$stage/$k/input
      fi
      if run_focused_test "$stage/$k" "$block" "$proof" 2>"$stage/$k.log"; then exit 0
      elif [[ $? == 1 && -s $stage/$k.log ]]; then mv -- "$stage/$k.log" "$stage/$k/error" || exit 2
      else exit 2
      fi
    ) &
    pids+=("$!")
    if (( ${#pids[@]} == limit )); then collect_listings || return 2; fi
  done
  collect_listings || return 2
}
# Group adjacent pages under a single directory grant without changing report positions.
stage_siblings() {
  local first=$1 label=${files[$1]} dir entry j cache=$DX_CACHE_DIR/$test_table_dir
  local -a source=() names=()
  (( first+1 < ${#files[@]} )) && [[ $label != *.dx ]] && loose_page || return 1
  for (( j=first; j<${#files[@]} && j<first+32; j++ )); do
    label=${files[j]}
    [[ $label != *.dx ]] || break
    case $label in
      /*) entry=$label ;;
      ../*) break ;;
      *) entry=$PWD/${label#./} ;;
    esac
    [[ ${entry%/*} == "$dir" ]] || break
    names+=("${entry##*/}")
  done
  (( ${#names[@]} >= 2 )) || return 1
  "${compiler_runner[@]}" --dir "$pages::stage" --dir "$dir::." "${portable_reader:-$repo/lib/test-files.wasm}" \
    --pages "$first" "${names[@]}" </dev/null || {
      group_end=0
      return 1
    }
  if page_cache_ready; then
    "${compiler_runner[@]}" --dir "$cache::cache" --dir "$repo/std::std" --dir "$dir::." --dir "$pages::stage" \
      "$test_record" --pages "$first" "$dir" "$repo/std" "$snapshot" "$filter" "${names[@]}" </dev/null || :
  fi
  group_end=$j
}
# The reporter and the page workers use the same fence count.
read_page_count() {
  count=$(<"$1/count") && [[ $count =~ ^[0-9]{1,10}$ ]]
}
stage_page() (
  local stage=$pages/$1 label=${files[$1]} count limit=$2
  if (( $1 < group_end )); then
    read_page_count "$stage" || exit 2
    prepare_page --staged
    exit $?
  fi
  # Keep any partial output from a failed group separate from the individual retry.
  if [[ -d $stage ]]; then mv -- "$stage" "$stage.partial" || exit 2; fi
  mkdir -- "$stage" || exit 2
  if [[ -n $page_lock && $label == *.dx ]]; then
    count=1
    local work=$stage
    mkdir -- "$stage/0" && cat <"$label" >"$stage/input" || exit 2
    expand_input_examples "$stage/input" "$session_image" || exit 2
    prepare_input_block "$stage/0" "$stage/input" || exit 2
  elif [[ $label == *.dx ]]; then
    # A module contributes one suite with its expanded examples as the diagnostic source.
    count=1
    if run_focused_test "$stage/0" 2>"$stage/log"; then
      mv -- "$stage/0/source" "$stage/input" || exit 2
    elif [[ $? == 1 && -s $stage/log ]]; then
      mv -- "$stage/log" "$stage/0/error" || exit 2
    else exit 2
    fi
  else
    extract_page "$stage" && prepare_page || exit 2
  fi
  printf '%s' "$count" >"$stage/count" || exit 2
)
append_suites() {
  local k
  for (( k=0; k<count; k++ )); do
    if [[ ! -f $stage/$k/error ]]; then suites+=("$stage/$k"); fi
  done
}
# Preflight every module and Markdown fence together before executing any test.
run_pages() {
  local count=${1-} stage=$work session_image=$work/dx.wasm limit execution_limit snapshot
  local -a suites=() report=()
  local pages=$work
  test_limit
  local DX_CACHE_DIR=${DX_CACHE_DIR:-$repo/_build}
  # A cold checkout can publish batched fences before the first cache lookup.
  if (( portable_checkout && ! input_page )) &&
      { [[ -z $count || -d $DX_CACHE_DIR/$test_table_dir ]] || (( count >= 2 * limit )); }; then
    local run_module
    if work=${portable_reader%/*} compiler_choice=default \
        prepare_compiler_tool "$portable_image" test-record </dev/null 2>/dev/null; then
      test_record=$run_module
    fi
  fi
  if (( input_page )); then DX_CACHE_DIR=$stage/cache
  elif [[ $DX_CACHE_DIR == */../* ]] || ! mkdir -p -- "$DX_CACHE_DIR/$test_table_dir" 2>/dev/null; then
    DX_CACHE_DIR=$stage/cache
  fi
  if [[ -n $test_stamp ]]; then
    session_image=$test_compiler snapshot=$test_stamp
  else
    cp -- "$test_compiler" "$session_image" || return 2
    if apple_tools; then snapshot=$(shasum -a 256 <"$session_image") || return 2
    else snapshot=$(sha256sum <"$session_image") || return 2
    fi
    snapshot="${snapshot%% *}  $test_compiler"
  fi
  if [[ -n $count ]]; then
    prepare_page || return 2
    append_suites
    report=(--page "$label" "$filter" "$first_seed" "$cases" "$count")
  else
    local -a files=() pids=()
    local i k retry=0 failed=0 workers group_end=1
    discover_pages || return $?
    pages=$work/pages
    mkdir -- "$pages" || return 2
    # Divide the job budget between pages and their independent fences.
    workers=$((limit / (${#files[@]} - 1)))
    if (( workers < 1 )); then workers=1; fi
    for (( i=1; i<${#files[@]}; i++ )); do
      if (( ! input_page && group_end && i >= group_end )); then stage_siblings "$i" 2>/dev/null || :; fi
      if (( i < group_end )); then
        read_page_count "$pages/$i" || return 2
        for (( k=0; k<count; k++ )); do [[ -f $pages/$i/$k/suite.wasm ]] || break; done
        if (( k == count )); then continue; fi
      fi
      stage_page "$i" "$workers" &
      pids+=("$!")
      if (( ${#pids[@]} == limit )); then collect_listings || return 2; fi
    done
    collect_listings || return 2
    for (( i=1; i<${#files[@]}; i++ )); do
      stage=$pages/$i
      read_page_count "$stage" || return 2
      append_suites
    done
    report=(--pages "$filter" "$first_seed" "$cases" "${files[@]:1}")
  fi
  cmp -s -- "$test_compiler" "$session_image" || return 2
  report_tests "$pages" --page "$first_seed" "$cases" "$execution_limit" ${suites[@]+"${suites[@]}"}
}
# Share import hashes within each reader and preserve the plan positions across readers.
restore_suites() {
  local root modules=$test_tables reader=$test_record
  local compiler=${checkout_identity:-$test_compiler} k entry dir
  local -a slots=() roots=() grants=()
  [[ -n $digest && -d $modules && $modules != *::* && -f $reader && ! -L $reader && $stage != *::* ]] || return 1
  if (( BASH_VERSINFO[0] >= 4 )); then local -A seen=(); fi
  for k in "${!items[@]}"; do
    [[ ${items[k]} == T?* ]] || continue
    slots+=("$stage/$k")
    if [[ -z $discovery_workspace ]]; then
      entry=${items[k]:1}
      [[ $entry == /* ]] || entry=$PWD/${entry#./}
      dir=${entry%/*}
      [[ -n $dir && $dir != *::* ]] || return 1
      suite_grant "$dir" --proof || return 1
    fi
  done
  (( ${#slots[@]} > 1 )) && mkdir -- "${slots[@]}" || return 1
  if [[ -n $discovery_workspace ]]; then
    workspace_root "$discovery_workspace" || return 1
    "${compiler_runner[@]}" --dir "$root::." --dir "$repo/std::std" --dir "$modules::modules" --dir "$stage::stage" \
      "$reader" --libraries "$PWD" "$root" "$repo/std" "$digest" "$filter" <"$stage/plan" >/dev/null 2>/dev/null
  else
    if [[ -n $local_seed ]]; then compiler=$standalone; fi
    local count=$((${#slots[@]} / 16)) index pid error=0
    local -a readers=() command=("${compiler_runner[@]}" --dir "$modules::modules" --dir "$repo/std::std"
      "${grants[@]}" --dir "$stage::stage" "$reader" --local-suites)
    local -a inputs=("$PWD" "$repo/std" "$digest  $compiler" "$filter" "${roots[@]}")
    (( count <= limit )) || count=$limit
    if (( count < 2 )); then
      "${command[@]}" 0 1 "${inputs[@]}" <"$stage/plan" >/dev/null 2>/dev/null
      return
    fi
    for (( index=0; index<count; index++ )); do
      "${command[@]}" "$index" "$count" "${inputs[@]}" <"$stage/plan" >/dev/null 2>/dev/null &
      readers+=("$!")
    done
    for pid in "${readers[@]}"; do wait "$pid" || error=1; done
    (( ! error ))
  fi
}
# Check for one GiB per worker before sharing the larger Wasmtime heap setting.
test_batch_memory() {
  local value
  available_memory 2>/dev/null && (( value / 1048576 >= limit ))
}
# Grant one physical source directory and a private output directory for small siblings.
prepare_siblings() {
  local label=${items[$1]:1} dir entry compiler=$session_image heap=$minimum_heap
  local -a source=() labels=()
  inspection_file "" --defer-heap && (( ${#source[@]} == 2 )) && [[ ${source[1]} != std/* ]] || return 1
  local k
  for k in "$@"; do labels+=("${items[k]:1}"); done
  mkdir -- "$shared" || return 1
  if (( ! heap )); then large_inspection "$entry" --saved-test || heap=134217728; fi
  "${compiler_runner[@]}" -O gc-heap-initial-size="$heap" --dir "$dir::." --dir "$repo/std::std" \
    --dir "$shared::stage" "$session_image" --std-preopen "${source[@]}" tests -- --table \
    --siblings "$dir" "$repo" "$digest  ${checkout_identity:-$test_compiler}" "${labels[@]}" </dev/null
}
# Drafts never read or publish a saved suite table.
prepare_selected() {
  if [[ -z $test_draft ]]; then
    run_focused_test "$1" "" "" "$digest" "$discovery_workspace" "$minimum_heap" "$prepared"
    return
  fi
  (
    local draft=$work/draft work=$1 workspace=$discovery_workspace buffer_import=$test_draft
    local dir entry heap compiler=$session_image
    local -a source=()
    mkdir -p -- "$work/stream" || exit 2
    import_layout "$label"
    cat <"$entry" >"$work/stream/suite" && cp -- "$draft" "$work/stream/input" || exit 2
    prepare_input_snapshot suite "$dir" --import-buffer "$buffer_import"
  )
}
# Each worker publishes its slots independently and leaves errors in plan order.
prepare_group() (
  local k offset=0 shared= prepared= status=0 label
  if [[ -n $local_seed ]]; then test_compiler=$standalone; local_seed=; fi
  if (( $# > 1 )); then
    shared=$stage/siblings-$1
    prepare_siblings "$@" >/dev/null 2>&1 || shared=
  fi
  for k in "$@"; do
    label=${items[k]:1}
    if [[ -n $shared ]]; then prepared=$shared/$offset; fi
    if prepare_selected "$stage/$k" >"$stage/$k.compile" 2>&1; then :
    elif [[ $? == 1 && -s $stage/$k.compile ]]; then
      mv -- "$stage/$k.compile" "$stage/$k/error" || exit 2
      status=3
    else exit 2
    fi
    (( ++offset ))
  done
  exit "$status"
)
# Prepare every module before tests start so a later host requirement can redirect the whole request.
run_plan() {
  local stage=$work item k message failed=0 minimum_heap=0 limit=$limit
  local -a items=() suites=() missing=()
  if [[ ${1-} == --verified-only ]]; then
    stage=$work/verified
    mkdir -- "$stage" && printf 'T%s\0' "${files[@]:1}" >"$stage/list" || return 2
  fi
  read_test_records items <"$stage/list" || return 2
  mv -- "$stage/list" "$stage/plan" || return 2
  local restored=0
  # A module miss can leave the selected paths and positions unchanged.
  if (( verified_ready )) && cmp -s -- "$stage/plan" "$work/verified/plan"; then
    stage=$work/verified
    restored=1
  elif restore_suites; then
    restored=1
    if [[ ${1-} == --verified-only ]]; then verified_ready=1; fi
  fi
  for k in "${!items[@]}"; do
    item=${items[k]}
    case $item in
      E*) continue ;;
      T?*) ;;
      *) return 2 ;;
    esac
    suites+=("$stage/$k")
    if (( restored )) && [[ -s $stage/$k/suite.wasm && -f $stage/$k/source ]]; then continue; fi
    if [[ ${1-} == --verified-only ]]; then return 2; fi
    missing+=("$k")
  done
  # Preparing separate modules scales beyond the listing pool on broad misses.
  if (( ! test_jobs && ${#missing[@]} > 16 && execution_limit > limit )) && ! fifo_sessions; then
    limit=$(( execution_limit < 24 ? execution_limit : 24 ))
  fi
  # Match discovery on broad misses without changing the heap for a single edited suite.
  local i=0 first label dir siblings=0
  if (( ${#missing[@]} > 16 )); then
    if [[ -n $checkout_identity ]]; then
      siblings=$(( (${#missing[@]} + limit - 1) / limit ))
      (( siblings <= 12 )) || siblings=12
    elif (( limit > 1 )) && test_batch_memory; then
      minimum_heap=536870912
      if ! fifo_sessions; then siblings=4; fi
    fi
  fi
  local -a lengths=() paths=()
  # A failed bulk reader can still leave individually reusable modules.
  if (( siblings > 1 )) &&
      [[ -z $filter && -z $discovery_workspace && -n $digest && $stage != *::* ]] &&
      { (( restored )) || [[ ! -d $test_tables ]]; }; then
    for k in "${missing[@]}"; do paths+=("${items[k]:1}"); done
    source_lengths "${paths[@]}" || lengths=()
  fi
  while (( i < ${#missing[@]} )); do
    first=$i
    (( ++i ))
    if (( ${lengths[first]:-65536} < 65536 )); then
      label=${paths[first]}
      dir=${label%/*}
      while (( i < ${#missing[@]} && i-first < siblings && lengths[i] < 65536 )); do
        [[ ${paths[i]%/*} == "$dir" || ( $label != */* && ${paths[i]} != */* ) ]] || break
        (( ++i ))
      done
    fi
    prepare_group "${missing[@]:first:i-first}" &
    pids+=("$!")
    if (( ${#pids[@]} == limit )); then collect_listing_slot || return 2; fi
  done
  collect_listings || return 2
  # Evaluation errors take the same position as errors found while listing the suite.
  if (( failed )); then
    suites=()
    for k in "${!items[@]}"; do
      if [[ -f $stage/$k/error ]]; then
        if IFS= read -r -d '' message <"$stage/$k/error"; then return 2; fi
        items[k]=E${message%$'\n'}
      elif [[ ${items[k]} == T* ]]; then suites+=("$stage/$k")
      fi
    done
    printf '%s\0' "${items[@]}" >"$stage/plan" || return 2
  fi
  local -a report=(--batch "$first_seed" "$cases")
  report_tests "$stage" --batch "$first_seed" "$cases" "$execution_limit" ${suites[@]+"${suites[@]}"}
}
write_git_inputs() {
  local root
  changed_paths test "$test_base" || return 1
  if [[ -s $work/git-inputs ]]; then
    ensure_test_reader || return 1
    "${compiler_runner[@]}" "${portable_reader:-$repo/lib/test-files.wasm}" --git-inputs "$root" "$test_explain" \
      <"$work/git-inputs" || { echo 'Invalid Git test input list.' >&2; return 1; }
  fi
}
# A clean tree or an edit with no callers is a successful check.
finish_unchanged() {
  if [[ $action == --selected || $test_explain == 1 ]]; then echo 'No affected tests' >&2; fi
  exit 0
}
# Keep changed inputs off the process command line, including when several readers share the selection.
write_test_inputs() {
  if (( test_changed )); then write_git_inputs; return; fi
  local input resolved parent= root
  for input in "${test_affected[@]}"; do
    lexical_source "$input"
    if [[ $parent != "${resolved%/*}/" ]]; then
      parent=${resolved%/*}/
      if ! physical_directory "$parent"; then
        printf 'Expected a test input path with an existing parent: %s\n' "$input" >&2
        return 1
      fi
    fi
    resolved=${root%/}/${resolved##*/}
    if [[ -L $resolved || ( -e $resolved && ! -f $resolved ) ]]; then
      printf 'Expected a test input path with an existing parent: %s\n' "$input" >&2
      return 1
    fi
    if [[ -n $test_draft ]]; then
      if [[ -n $discovery_workspace ]] && ! { physical_directory "$discovery_workspace" && [[ $resolved == "${root%/}/"* ]]; }; then
        printf 'Expected --stdin-import inside the workspace: %s\n' "$discovery_workspace" >&2
        return 1
      fi
      test_draft=$resolved
    fi
    printf '%s\0' "$resolved" || return 1
    if (( test_explain )); then printf '%s\0' "$input" || return 1; fi
  done
  printf '\0'
}
# Each watch cycle owns the worker until its directory identities change.
close_test_watch() {
  if [[ -n ${watch_pid-} ]]; then
    exec 7>&- 8<&-
    if [[ $(jobs -p %+ 2>/dev/null) == "$watch_pid" ]]; then kill -TERM "$watch_pid" 2>/dev/null || :; fi
    wait "$watch_pid" 2>/dev/null || :
    watch_pid=
  fi
}
# Keep the saved command's arguments and grants independent of the observation process.
watch_tests() {
  local work= path dir root old= current reply status index initial=1 quiet=0
  local git_root= last_commit= commit burst=4
  local -a paths=() roots=() grants=() tracked=() stats=(-L -c '%d:%i' --)
  if (( test_changed )); then
    changed_base test "$test_base" || exit 1
    git_root=$root
  fi
  if [[ $OSTYPE == darwin* ]]; then stats=(-L -f '%d:%i'); fi
  if [[ -n $discovery_workspace ]]; then paths=("$discovery_workspace")
  else paths=("${test_roots[@]}")
  fi
  for path in "${paths[@]}"; do
    dir=$path
    if [[ ! -d $path ]]; then
      dir=.
      if [[ $path == */* ]]; then dir=${path%/*}/; fi
    fi
    if [[ $dir != /* ]]; then dir=$PWD/$dir; fi
    if [[ $dir == *::* || ! -d $dir ]]; then printf 'Cannot watch directory: %s\n' "$dir" >&2; exit 1; fi
    # Keep the requested path so replacing a linked directory also replaces the reader.
    root=${dir%/}
    root=${root:-/}
    for old in ${roots[@]+"${roots[@]}"}; do if [[ $old == "$root" ]]; then continue 2; fi; done
    index=${#roots[@]}
    roots+=("$root")
    grants+=(--dir "$root::watch$index")
  done
  create_work || exit 1
  if (( portable_checkout )); then prepare_test_reader "$session_image" || exit 1; fi
  ensure_test_reader || exit 1
  mkfifo "$work/scan" "$work/reply" || exit 1
  trap 'close_test_watch; cleanup_directories' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
  trap 'exit 1' PIPE
  unset 'test_args[test_watch]'
  # The child selects its own installed compiler unless the caller supplied one.
  if [[ $compiler_choice == default && ${test_args[0]-} == --compiler ]]; then
    unset 'test_args[0]' 'test_args[1]'
  fi
  watch_pid= old=
  while :; do
    if ! current=$(stat "${stats[@]}" "${roots[@]}" 2>/dev/null); then
      if [[ -z $old ]]; then echo 'Cannot identify the watched directories.' >&2; exit 1; fi
      if [[ -n $watch_pid ]]; then
        close_test_watch
        echo 'Waiting for the watched directories to return.' >&2
      fi
      sleep 0.25
      continue
    fi
    if [[ -z $watch_pid || $current != "$old" ]]; then
      close_test_watch
      "${compiler_runner[@]}" "${grants[@]}" "${portable_reader:-$repo/lib/test-files.wasm}" \
        --watch "${roots[@]}" <"$work/scan" >"$work/reply" &
      watch_pid=$!
      exec 7>"$work/scan" 8<"$work/reply"
      old=$current initial=1
    fi
    if ! printf 'scan\n' >&7 || ! IFS= read -r reply <&8 || [[ $reply != same && $reply != changed ]]; then
      echo 'Cannot read the watched test sources.' >&2
      exit 1
    fi
    # Compare only the revision between edits and leave the diff to the child command.
    if (( test_changed )) && [[ $reply == changed || $initial == 1 || $quiet -ge $burst ]]; then
      commit=$(changed_commit "$git_root" "$test_base" 2>/dev/null) || commit=
      if [[ $commit != "$last_commit" ]]; then reply=changed; fi
      last_commit=$commit
    fi
    if [[ $initial == 1 || $reply == changed ]]; then
      status=0
      "$repo/dx" test ${test_args[@]+"${test_args[@]}"} </dev/null 7>&- 8<&- || status=$?
      if (( status > 1 )); then exit "$status"; fi
      echo 'Watching for dX changes. Press Ctrl+C to stop.' >&2
      # Check immediately for a save that arrived while the tests were running.
      initial=0 quiet=0
    elif (( quiet < burst )); then
      quiet=$((quiet+1))
      sleep 0.05
    else
      sleep 0.25
    fi
  done
}
# Delay publication so fallback cannot duplicate output from earlier files.
list_discovered() (
  local work= i=1 j=0 limit execution_limit=1 size value failed=0 retry=0 dir file verified_ready=0
  local -a files=() group=() pids=() out=() err=() complete=() staged=()
  local cache=${DX_CACHE_DIR:-$repo/_build}/$test_list_dir digest=
  local test_tables=${DX_CACHE_DIR:-$repo/_build}/$test_table_dir
  local -a listing_grant=()
  local test_prefix=/dev/null
  stream_work || exit 2
  if [[ -z $local_seed ]]; then
    cp -- "$session_image" "$work/dx.wasm" || exit 2
    session_image=$work/dx.wasm
  fi
  if (( portable_checkout )); then prepare_test_reader "$session_image" || exit 2; fi
  if (( ${#test_affected[@]} )); then
    test_prefix=$work/changed-inputs
    write_test_inputs >"$test_prefix" || exit 1
    if (( test_changed )) && [[ ! -s $test_prefix ]]; then
      if [[ -z $filter ]]; then finish_unchanged; fi
      # Preserve the walker's quoted no-match diagnostic for explicit filters.
      test_roots=() test_grants=() test_inputs0=$work/git-inputs
    fi
    if [[ -n $test_draft ]]; then
      # Read once before starting workers and reuse the exact bytes for every selected suite.
      cat >"$work/draft" && cat "$work/draft" >>"$test_prefix" || exit 1
    fi
    if (( test_explain )); then test_affected=(--explain-inputs)
    else test_affected=(--inputs)
    fi
  fi
  if [[ -z $test_draft ]] && { [[ -n $checkout_identity ]] || { (( BASH_VERSINFO[0] >= 4 )) && can_cache_tool; }; } &&
      [[ $cache != *::* && $cache != */../* && ! -L $cache ]] &&
      { [[ -d $cache ]] || mkdir -p -- "$cache" 2>/dev/null; } &&
      digest=$(sha256sum <"$session_image"); then
    listing_grant=(--dir "$cache::cache")
    digest=${digest%% *}
  else digest=
  fi
  if [[ $action == --discover && ${#test_roots[@]} == 1 && ${test_roots[0]} == *.dx && -f ${test_roots[0]} ]]; then
    # A single explicit label needs no directory walk or worker pool.
    limit=1
    files=("" "${test_roots[0]}")
    if [[ -n $digest ]] && printf '%s\0' "${files[@]}" >"$work/files" && cached_listings 2>/dev/null; then
      if (( ${#complete[@]} )); then
        cat "${complete[@]}" || exit 1
        exit 0
      elif (( ${#files[@]} == 1 )); then
        # Only the header remains after a verified miss, so ask the walker for its diagnostic.
        discover_test_files || exit 2
        finish_listings
      fi
    fi
    discover_test_files || exit 2
  else
    limit=1
    if [[ $action == --selected ]]; then test_limit; fi
    # Verify explicit library modules before walking and fall through on duplicates or misses.
    if [[ $action == --selected && ${#test_affected[@]} == 0 && -n $discovery_workspace && ${#test_grants[@]} == 0 && ${#test_roots[@]} -gt 1 ]]; then
      files=("" "${test_roots[@]}")
      if run_plan --verified-only; then exit 0
      elif [[ $? != 2 ]]; then exit 1
      fi
    fi
    discover_test_files || exit 2
    if [[ $action != --selected ]] && (( ${#files[@]} > 2 )); then test_limit; fi
    # Once the walker has resolved duplicates, a complete set of nonempty modules is a test plan.
    if [[ $action == --selected && ${#test_affected[@]} == 0 && -z $discovery_workspace && ${#files[@]} -gt 2 ]] && try_suite_batch; then
      if run_plan --verified-only; then exit 0
      elif [[ $? != 2 ]]; then exit 1
      fi
    fi
    if cached_listings 2>/dev/null && (( ${#complete[@]} )); then
      cat "${complete[@]}" || exit 1
      exit 0
    fi
  fi
  local index group_heap=134217728 shared_heap=0 position=0
  local -a pending=() lengths=()
  # A hit carries an empty marker, a label or listing and an optional explanation.
  local hit=$((2+test_explain))
  for (( index=1; index<${#files[@]}; index++ )); do
    if [[ -z ${files[index]} ]]; then index=$((index+hit-1))
    else pending+=("${files[index]}")
    fi
  done
  if [[ $action == --selected || $test_explain == 1 ]] && (( ! ${#pending[@]} && ${#files[@]} > 1 )); then
    # Every selected label is already verified, so write the plan without per-suite files.
    for (( index=2; index<${#files[@]}; index+=hit )); do
      if (( test_explain )); then printf '%s\n' "${files[index+1]}" >&2 || exit 1; fi
      if [[ $action == --selected ]]; then printf 'T%s\0' "${files[index]}" || exit 2
      else printf '%s' "${files[index]}" || exit 2
      fi
    done >"$work/list" || exit 2
    if [[ $action == --selected ]]; then run_plan
    else cat "$work/list"
    fi
    exit $?
  fi
  # Give shared imports room to survive collection within the worker memory budget.
  if (( ${#pending[@]} > 1 )) && test_batch_memory; then
    group_heap=536870912
  fi
  if (( ${#pending[@]} > 16 && limit > 1 )) && ! fifo_sessions; then
    # Warm one engine cache entry for both single suites and batches.
    shared_heap=1
    "${compiler_runner[@]}" -O gc-heap-initial-size="$group_heap" "$session_image" --help </dev/null >/dev/null 2>&1 || :
    # Sizes guide scheduling only, so discard incomplete results after an edit or argument overflow.
    source_lengths "${pending[@]}" || lengths=()
  fi
  size=$(( (${#files[@]}-2+limit)/limit ))
  (( size > 16 )) && size=16
  while (( i < ${#files[@]} )); do
    file=${files[i]}
    if [[ -z $file ]]; then
      if [[ -n ${staged[i]-} ]]; then
        out+=("${staged[i]}")
      else
        out+=("$work/$j.out")
        if [[ $action == --selected ]]; then printf 'T%s\0' "${files[i+1]}" >"$work/$j.out" || exit 2
        else printf '%s' "${files[i+1]}" >"$work/$j.out" || exit 2
        fi
        if (( test_explain )); then
          err+=("$work/$j.err")
          printf '%s\n' "${files[i+2]}" >"$work/$j.err" || exit 2
        fi
      fi
      i=$((i+hit))
      j=$((j+1))
      continue
    fi
    dir=${file%/*}
    [[ $dir != "$file" ]] || dir=.
    group=("$file")
    i=$((i+1))
    # Keep large suites independent even when the installed compiler lives outside the project.
    position=$((position+1))
    if [[ ! $dir -ef $repo/compiler ]] && (( ${lengths[position-1]:-0} < 65536 )); then
      while (( i < ${#files[@]} && ${#group[@]} < size )); do
        file=${files[i]}
        [[ -n $file && ( ${file%/*} == "$dir" || ( $file != */* && $dir == . ) ) && ! -L $file ]] || break
        (( ${lengths[position]:-0} < 65536 )) || break
        group+=("$file")
        position=$((position+1))
        i=$((i+1))
      done
    fi
    out+=("$work/$j.out")
    err+=("$work/$j.err")
    list_suites "$test_prefix" "${group[@]}" >"$work/$j.out" 2>"$work/$j.err" &
    pids+=("$!")
    j=$((j+1))
    if (( ${#pids[@]} == limit )); then collect_listing_slot || exit 2; fi
  done
  collect_listings || exit 2
  finish_listings
)
