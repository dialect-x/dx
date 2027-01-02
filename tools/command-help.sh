# The launcher loads command syntax only for help or a command synopsis.
command_forms() {
  local mode
  local -a forms
  syntax=(
    'dx eval [--compiler FILE.wasm] [--workspace DIR [--project DIR] [--candidate DIR]] [--import NAME]... [--type | --timeout MS] [EXPR | --stdio]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] [--locked | --plan [--summary] [--compare FILE | --candidate DIR] | --print-lock [--candidate DIR] | --accept-lock FILE] [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --registry REPOSITORY COMMIT [--name NAME] [--exposes NAMESPACE] [--subject NAME] [--json | --propose NICKNAME DIR [--directory PATH] [--with-lock]] [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --prepare-update DIR [--pin NICKNAME COMMIT ...] [--remove NICKNAME ...] [--add-path NAME PATH ...] [--add-git NAME REPOSITORY COMMIT [--directory DIR] ...] [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] (--resolve-update DIR [--offline] | --accept-update DIR [--min-age AGE --as-of TIME --observations FILE]) [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --locked --from SNAPSHOTS [--from SNAPSHOTS ...] [--candidate FILE] [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --locked (--plan | --export SNAPSHOTS) [--since-lock FILE] [DIR ...]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --locked (--plan | --export SNAPSHOTS) --candidate FILE [--since-lock FILE] [DIR]'
    'dx fetch [--compiler FILE.wasm] [--workspace DIR] --locked (--unpack | --unpack-tree) NICKNAME DEST [--candidate FILE] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json] [--candidate DIR|FILE|-] [--why NAME] [DIR]'
    'dx deps [--compiler FILE.wasm [--workspace DIR]] [--json] [--wit [--provider-dependency NAME | [--target NAME] [--provider FILE ... | --discover-providers | --plan-providers TRIPLE PROFILE | --plan-provider-build TRIPLE PROFILE ID | --check-provider-artifacts TRIPLE PROFILE ID FILE]] | --target NAME [--resolve PLATFORM ABI [--feature NAME]... [--provider FILE ... | --discover-providers] [--provider-dependency NAME]... [--artifacts TRIPLE PROFILE [--provider-target NAME TARGET]... [--composition-plan]] [--select-provider ID]... [--grant NAME]...]] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json | --print0] --registry [[--name NAME] [--exposes NAMESPACE] [--subject NAME] | --affected PACKAGE [--affected PACKAGE ...] | --pin-group PACKAGE [--pin-group PACKAGE ...]] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json] --compare-lock (FILE [--candidate FILE] | --candidate FILE) [--observe-at TIME | [--files | --api] [--min-age AGE --as-of TIME --observations FILE]] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --json --package-index [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME --import-declarations [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME --export-stubs [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json] --wit --dependency NICKNAME [--candidate FILE] [--target NAME] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json] --wit --candidate FILE [--target NAME] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] [--json] --wit [--dependency NICKNAME] [--candidate FILE] [--target NAME] (--api | --compare-api FILE) [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--dependency NICKNAME] [--candidate FILE] --target NAME --check-component FILE [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--dependency NICKNAME] [--candidate FILE] [--target NAME] --export DEST [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--dependency NICKNAME] [--candidate FILE] --target NAME --export DEST --docs [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME --export-adapters MODULE [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME --type-declarations [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME (--print-contract [--docs] | --check-contract [--adapters]) [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit --target NAME --write-contract [--adapters] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit --target NAME --write-adapters MODULE [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --wit [--candidate FILE] --target NAME --check-adapters MODULE [--check-component FILE] [DIR]'
    'dx deps [--compiler FILE.wasm] [--workspace DIR] --json --provider-variants NAME TARGET ID [--select TRIPLE PROFILE]... FILE ...'
    'dx deps [--compiler FILE.wasm] [--json] --compare-plan BEFORE AFTER'
    'dx deps --bundle DIR --json'
    'dx deps --bundle DIR --wit [--json]'
    'dx inspect|run [--allow-wasi ID] [--deny-wasi ID] [--allow-ffi ID] [--deny-ffi ID] FILE.wasm'
    'dx test [--compiler FILE.wasm] [--workspace DIR] [--find-library | --as-module] [--list] [--affected FILE]... [--affected0-from FILE] [--changed [--base REV]] [--explain] [--watch] [--inline | --markdown] [--filter TEXT] [--seed N] [--cases N] [--jobs N] [FILE | DIR ... | --files0-from FILE | - | --stdin-file FILE.dx | --stdin-file FILE.md | --stdin-import MODULE.dx SUITE.dx|DIR | --candidate DIR|LOCK|- (FILE ... | PROJECT) | --candidate DIR --stdin-file FILE.dx | --stdio FILE.dx]'
    'dx recover [--compiler FILE.wasm] [--wat] [--custom-descriptors] [--exports-json JSON] (FILE.wasm | FILE.wat | -) [EXPORT ...]'
    'dx size [--compiler FILE.wasm] [--json] [--functions] [FILE.wasm | -]'
    'dx locate [--compiler FILE.wasm] [--json] (OFFSET... | --segments | --source URL LINE) < FILE.map'
    'dx search [--compiler FILE.wasm] [-i] [-l] [--] TERM [PATH ...]'
    'dx search [--compiler FILE.wasm] [-i] [-l] --stdio [DIR ...]'
    'dx search [--compiler FILE.wasm] [-i] [-l] --stdio DIR -- PATH [PATH ...]'
    'dx fix [--compiler FILE.wasm] ([--edits] (FILE | -) | --write FILE)'
    'dx fix [--compiler FILE.wasm] --import MODULE [--as NAME] [--workspace DIR] [--find-library | --as-module] ([--candidate DIR] (FILE | --stdin-file FILE) | - | --write FILE)'
    'dx fix [--compiler FILE.wasm] --suggest-import [--json] [--workspace DIR] [--find-library | --as-module] ([--candidate DIR] (FILE | --stdin-file FILE) | -)'
    'dx select [--compiler FILE.wasm] {--stdio FILE... | [--json|--forms|--spans|--source] [--check [--workspace DIR] [--find-library | --as-module] [--against ENTRY | --test SUITE.dx | --against-module FILE.dx | --test-module FILE.dx]...] [--write] QUERY (FILE... | --stdin-file FILE)}'
    'dx select [--compiler FILE.wasm] --stdio DIR -- PATH [PATH ...]'
    'dx fmt [--compiler FILE.wasm] (FILE... | DIR... | --check PATH... | [--check] -)'
  )
  for mode in lint calls bindings effects type definition references rename; do
    inspection_forms "$mode"
    syntax+=("${forms[@]}")
  done
  syntax+=(
    'dx check [--compiler FILE.wasm] [--workspace DIR] [--find-library | --as-module] ([--stdio] FILE | --stdin-file FILE.dx | --stdin-import MODULE.dx ENTRY | -)'
    'dx check [--compiler FILE.wasm] [--workspace DIR] [--find-library | --as-module] --candidate DIR|LOCK|- FILE.dx'
    'dx check [--compiler FILE.wasm] [--workspace DIR] [--find-library | --as-module] --candidate DIR --stdin-file FILE.dx'
    'dx check [--compiler FILE.wasm] [--workspace DIR] (DIR | --target NAME)'
    'dx check [--compiler FILE.wasm] [--workspace DIR] --all [--stdio | --stdin-file FILE.dx] [DIR]'
    'dx check [--compiler FILE.wasm] [--workspace DIR] --all --candidate DIR|LOCK|- [PROJECT]'
    'dx check [--compiler FILE.wasm] [--workspace DIR] --all --candidate DIR --stdin-file FILE.dx [PROJECT]'
    'dx cli [--workspace DIR] FILE.dx [ARG ...]'
    'dx jsonrpc [--workspace DIR] [--port PORT [--count N] [--timeout MS]] FILE.dx'
    'dx mcp [--workspace DIR] FILE.dx'
    'dx rest [--workspace DIR] --port PORT [--count N] [--timeout MS] FILE.dx'
    'dx run [--compiler FILE.wasm] [--workspace DIR] [GRANT ...] (DIR | [--project DIR] --target NAME) [ARG ...]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] (DIR | --target NAME) [-o OUTPUT]'
    'dx run [--compiler FILE.wasm [--workspace DIR]] [--source-map] [--allow-clock] [--allow-terminal] [--allow-connect 127.0.0.1:PORT] [--allow-listen 127.0.0.1:PORT] [--allow-run /PATH]... [--env NAME]... [--read-dir DIR | --write-dir DIR] FILE [ARG ...]'
    'dx new [--lib] [--name NAME] DIR'
    'dx example --list'
    'dx example NAME DIR'
    'dx doctor [--compiler FILE.wasm]'
    'dx completion {bash|zsh|fish}'
    'dx skill install [--claude | --copilot] [--global | DIR]'
    'dx skill show'
    'dx compose CLIENT.wasm --with PROVIDER.wasm [--with PROVIDER.wasm]... -o OUTPUT'
    'dx run --list-examples'
    'dx run [--compiler FILE.wasm] [GRANT ...] --example NAME [ARG ...]'
    'dx build [--compiler FILE.wasm] [GRANT ...] --example NAME -o OUTPUT [--format wasm|wat|native]'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --module --target NAME [-o OUTPUT]'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --target NAME --out-dir DIR'
    'dx run [--compiler FILE.wasm [--workspace DIR]] --target NAME --compose-providers PLATFORM TRIPLE PROFILE [--feature NAME]... [--discover-providers] [--provider-dependency NAME]... [--provider-target NAME TARGET]... [--select-provider ID]... [--grant NAME]... [--verify-plan FILE] --invoke CALL'
    'dx run --bundle DIR --invoke CALL'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --target NAME --compose-providers PLATFORM TRIPLE PROFILE [--feature NAME]... [--discover-providers] [--provider-dependency NAME]... [--provider-target NAME TARGET]... [--select-provider ID]... [--grant NAME]... [--verify-plan FILE] (-o OUTPUT | --out-dir DIR)'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --publish-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --export-pinned-provider NAME TARGET TRIPLE PROFILE ID DIR [--inventory-only|--verify-inventory REVIEWED]'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --import-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE [--verify-inventory REVIEWED]'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --target NAME --build-provider TRIPLE PROFILE ID'
    'dx build [--compiler FILE.wasm [--workspace DIR]] --target NAME --publish-provider TRIPLE PROFILE ID FILE'
    'dx build [--compiler FILE.wasm] [--workspace DIR] --module ([--stdio] FILE | -) [-o OUTPUT] [--format wasm|wat] [--source-map]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--find-library] [--module | GRANT ...] --candidate DIR|FILE|- ENTRY.dx [-o NEW] [--format wasm|wat|native]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--find-library] [--module | GRANT ...] --candidate DIR --stdin-file ENTRY.dx [-o NEW] [--format wasm|wat|native]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--module] --candidate DIR|FILE|- --target NAME -o NEW'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--find-library] --module (--stdin-file FILE.dx | --stdin-import MODULE.dx ENTRY) [-o OUTPUT] [--format wasm|wat]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--find-library] [GRANT ...] (--stdin-file FILE.dx | --stdin-import MODULE.dx ENTRY) [-o OUTPUT] [--format wasm|wat|native]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] --stdio FILE [-o OUTPUT] [--format wasm|wat]'
    'dx build [--compiler FILE.wasm] [--workspace DIR] [--allow-clock] [--allow-terminal] [--allow-connect 127.0.0.1:PORT] [--allow-listen 127.0.0.1:PORT] [--allow-run /PATH]... [--env NAME]... [--read-dir DIR | --write-dir DIR] (FILE | -) [-o OUTPUT] [--format wasm|wat|native] [--source-map]'
  )
  syntax+=('dx upgrade [--check | --tools {system|runtime|native} [--tools-from DIR]] [--release vX.Y.Z [--sha256 HEX [--archive FILE]]]  (quick installs only)'
    'dx upgrade --save FILE [--target {linux-amd64|linux-arm64|darwin-arm64}] [--tools {runtime|native} [--tools-from DIR]] [--installed | --release vX.Y.Z [--sha256 HEX [--archive FILE]]]'
    "dx help [COMMAND | [--sexp] {std[/MODULE[/SYMBOL]] | --search TERM | --file FILE [SYMBOL | --search TERM] | --library DIR [--dependency NAME [--candidate FILE] [--workspace DIR]] [--search TERM]}]"
    'dx help [--sexp] --commands [TERM]'
    'dx help [--sexp] --targets [DIR]')
}
# Share every command spelling between its topic and direct help flags.
print_command_forms() {
  local topic=$1 prefix=$2 form names found=1 ending=$'\n'
  if [[ ${3-} == catalog ]]; then ending=; fi
  for form in "${syntax[@]}"; do
    # Share forms such as inspect|run with usage errors.
    form=${form#dx }
    names=${form%% *}
    names=${names#\{}
    names=${names%\}}
    if [[ "|$names|" == *"|$topic|"* ]]; then
      printf '%sdx %s %s%s' "$prefix" "$topic" "${form#* }" "$ending"
      found=0
      if [[ ${3-} == synopsis ]]; then break; fi
    fi
  done
  return "$found"
}
project_note='Use a directory for the only command in its lib.dx, or . for the current project.
In a project with several commands, use --target NAME.'
if [[ $1 == direct || $1 == synopsis ]]; then
  command_forms
  print_command_forms "$2" 'Usage: ' "$1" || exit 2
  if [[ $1 == synopsis ]]; then return; fi
  case $2 in
    check) printf '%s\n' "$project_note" 'Use --all to check every source and test in a directory without running it.' \
      'Use --all --candidate DIR to check a proposed project, including an optional --stdin-file edit.' ;;
    build) printf '%s\n' "$project_note" ;;
    compose) printf '%s\n' \
      'Link a client component with provider files without running them.' \
      'Repeat --with for additional providers and use -o - to write the validated component to stdout.' ;;
    new) printf '%s\n' \
      'Create a command with tests in a new directory. Use --lib to start a library.' \
      'The directory name supplies the project name unless you pass --name.' ;;
    example) printf '%s\n' \
      'Copy an example and its source dependencies into a new directory.' \
      'Use dx example --list to see all examples, including projects that need a host.' ;;
    eval) printf '%s\n' \
      'In a terminal, use :help for commands and :search TERM to find standard library functions.' \
      'Try :import std/NAME, :type EXPR to check an expression or :take N EXPR to see iterator items.' \
      'Repeat --import std/NAME to use standard library functions in each expression.' \
      'With --workspace DIR the compiler can also read project modules and locked imports.' \
      'Use :modules to discover available import paths before adding a module.' \
      'Add --project DIR to choose a library inside the workspace.' \
      'Use --candidate DIR to try a proposed lib.dx and its optional dx.lock before acceptance.' \
      'All three paths start at the current directory.' \
      'Use --type to check the expression and print its type without running it.' \
      'Use --timeout to limit each expression to MS milliseconds of execution after compilation.' ;;
    fetch) printf '%s\n' \
      'Fetch pinned Git libraries declared by DIR/lib.dx and write dx.lock.' \
      'Use --registry REPOSITORY COMMIT to list packages at an exact revision without changing the project.' \
      'Add --name, --exposes or --subject to narrow the search and --json for a machine-readable result.' \
      'Use --propose NICKNAME DIR to stage one match for review and --directory PATH to choose between matches.' \
      'Add --with-lock to resolve the proposed graph now and reuse the registry fetch without accepting the update.' \
      'Use --plan to print direct dependencies as JSON without fetching or writing a lock.' \
      'Use --plan --summary for a readable list of paths, Git revisions and repository permissions.' \
      'Use --plan --compare FILE to review changes to dependencies and repository grants since an earlier lib.dx, or - for stdin.' \
      'Use --plan --candidate DIR to compare the project with DIR/lib.dx offline before approving its Git access.' \
      'Use --print-lock to fetch and verify packages and print the proposed lock without replacing dx.lock.' \
      'Add --candidate DIR to resolve a trusted DIR/lib.dx relative to the project without editing it.' \
      'Use --accept-lock FILE to verify a reviewed lock offline and install its exact bytes, or - for stdin.' \
      'Use --prepare-update DIR to copy the project manifest and optional lock into a new directory with a separate base.' \
      'Repeat --pin NICKNAME COMMIT during preparation to change selected Git dependencies and their aliases.' \
      'Use --remove NICKNAME to drop one direct dependency from the proposed manifest.' \
      'Use --add-path NAME PATH during preparation for a library path relative to the project.' \
      'Use --add-git NAME REPOSITORY COMMIT and optional --directory DIR to propose a new pin offline.' \
      'Use --resolve-update DIR to fetch approved pins and update only the proposed lock after verification.' \
      'Add --offline to resolve exact pins from the accepted lock and local snapshots without Git.' \
      'Use --accept-update DIR to verify the update offline and install both files if the project still matches that base.' \
      'Add --min-age AGE --as-of TIME --observations FILE to check changed pins before installing the update.' \
      'Use --locked to reproduce an existing lock from Git without changing it.' \
      'Use --locked --from SNAPSHOTS to restore missing packages offline.' \
      'Repeat --from to search in order and use the first directory for each snapshot.' \
      'Use --locked --unpack NICKNAME DEST to copy one direct Git dependency into a new directory offline.' \
      'Use --locked --unpack-tree NICKNAME DEST to preserve repository paths and include dependencies at the same revision.' \
      'Add --candidate FILE after the destination to unpack a proposed lock offline, or - for stdin.' \
      'Use --locked --plan to print the verified pins and distinct file and byte counts as JSON.' \
      'Use --locked --export SNAPSHOTS to copy the verified packages into a new directory.' \
      'Both forms accept several project directories and count shared snapshots once.' \
      'Add --since-lock FILE to either form to skip snapshots in an earlier lock, or - for stdin.' \
      'For one project, add --candidate FILE after --plan, the export path or the last --from path to transfer a proposal without installing its lock.' \
      'On transfers and both unpack commands, --candidate DIR uses DIR/lib.dx and DIR/dx.lock without installing either file.' \
      'Only one of --candidate and --since-lock can read from stdin.' ;;
    size) printf '%s\n' 'List top-level Wasm section offsets and payload sizes in bytes.' \
      'Read stdin when FILE is omitted or -. Use --json for one JSON object per row.' \
      'Use --functions to list core function body sizes.' ;;
    recover) printf '%s\n' \
      'Write dX source for the whole module or selected exports to stdout.' \
      'Use - for binary stdin or --wat - for text stdin (WAT requires wasm-tools on PATH).' \
      'Use --exports-json with a nonempty JSON array of names instead of positional exports.' \
      'Use --custom-descriptors for cast branches between types in the same reference hierarchy.' ;;
    deps)
      printf '%s\n' \
      'List the libraries and dependency names resolved from DIR/lib.dx (default current directory).' \
      'Use --why NAME to show the chains that lead to a declared library name through local nicknames.' \
      'Combine --why with --candidate to explain the proposal or add --json for full paths and snapshot digests.' \
      'Use --registry to list libraries under DIR and --subject NAME to match a parent directory or package label.' \
      'Combine --name NAME and --exposes NAMESPACE with --subject to match exact declarations.' \
      'Repeat --affected PACKAGE to list changed directories and all packages that depend on them through local paths.' \
      'Repeat --pin-group PACKAGE to list libraries connected by local paths in either direction.' \
      'Add --print0 to --registry to write just the relative package directories, each followed by a NUL byte.' \
      'Use --compare-lock FILE to compare verified Git dependencies with an earlier lock offline, or - for stdin.' \
      'Use --compare-lock --candidate DIR to compare with the project lock or start with no pins if it is absent.' \
      'Add --candidate FILE to verify a proposed lock in place of dx.lock and use - for at most one file.' \
      'Use --candidate DIR for the graph, --compare-lock or --wit to read a separate lib.dx and its lock.' \
      'Add --files to verify earlier snapshots and list edits to existing files.' \
      'Use --compare-lock FILE --api to include file edits and changes to exposed dX modules and signatures.' \
      'Add --observe-at TIME to record new and replaced pins as one JSON line at a trusted RFC 3339 time.' \
      'Add --min-age 48h --as-of TIME --observations FILE to require enough history before printing the comparison.' \
      'Use --json --package-index to check every package in the offline library graph.' \
      'Use --json --provider-variants to list inventories for a locked provider and repeat --select TRIPLE PROFILE to require one match per build.' \
      'Use --compare-plan BEFORE AFTER to review two saved composition plans offline without verifying a build.' \
      'Use --bundle DIR --json to verify a composed bundle and print its stored plan.' \
      'Use --bundle DIR --wit to print the verified component WIT and add --json for its machine-readable graph.' \
      'Use --wit to list interfaces and worlds in DIR/wit or the package selected by --target NAME.' \
      'Use --wit --target NAME --import-declarations to generate dX imports for supported WIT functions.' \
      'Use --wit --target NAME --export-stubs to print dX functions for an existing WIT world with trap bodies to replace.' \
      'Use --wit --api to list the interfaces and worlds of the root package, even without a component target.' \
      'Use --wit --target NAME --api to list the imports, exports and public types of one world.' \
      'Use --compare-api FILE to compare a package or world with its saved --json report.' \
      'Use --wit --target NAME --check-component FILE to check an existing component against the selected world without running it.' \
      'Use --wit [--candidate FILE] [--target NAME] --export DEST to copy the checked WIT package and its dependencies into a new directory.' \
      'For a generated target, add --docs after DEST to verify the selected contract and include summaries for functions and named types.' \
      'Use --dependency NICKNAME to inspect, export or check the WIT contract of a direct dependency.' \
      'Use --candidate FILE to inspect a proposed lock offline or use - for stdin.' \
      'After --wit, put --dependency, --target and --candidate in any order before the operation.' \
      'After --wit, use --candidate FILE to review the client world, component or generated adapters without writing.' \
      'Use --wit --target NAME --export-adapters MODULE to generate WIT exports backed by a dX module.' \
      'Use --wit --target NAME --type-declarations to generate the shared dX types used by WIT adapters.' \
      'Use --wit --target NAME --print-contract to preview the WIT generated from wasm.dx beside the component entry.' \
      'Add --docs to print a standalone contract with summaries for functions and named types and no regeneration marker.' \
      'Targets sharing one local world use wit/lib.wit and distinct local worlds use wit/world-NAME.wit.' \
      'Use --write-contract to update the file or --check-contract to check it without writing.' \
      'Add --adapters to either command to include the generated modules for the adjacent wasm.dx.' \
      'Use --wit --target NAME --write-adapters MODULE to write every generated adapter module beside the target entry.' \
      'Use --wit --target NAME --check-adapters MODULE with optional --check-component FILE to verify the generated files and binary against the same WIT.' \
      'Use --json --wit --provider-dependency NAME to index providers owned by an editable or pinned dependency.' \
      'Use --wit with --provider FILE or --discover-providers to check complete implementations.' \
      'With --json --wit --target NAME, use --plan-providers TRIPLE PROFILE to list provider output paths.' \
      'Use --plan-provider-build TRIPLE PROFILE ID to read a declared builder command without running it.' \
      'Use --check-provider-artifacts TRIPLE PROFILE ID FILE to check a candidate inventory and its staged files.' \
      'Use --target NAME to report declared and retained host functions of a component.' \
      'Use --resolve PLATFORM ABI to compare local providers with explicit features and grants.' \
      'With --resolve, use --discover-providers to consider implementations in DIR/host.' \
      'Repeat --provider-dependency NAME with --resolve to include editable and pinned dependency providers.' \
      'Use --json with --resolve and --artifacts TRIPLE PROFILE to report published provider files.' \
      'Add --composition-plan to validate the complete component graph and report its bindings without running it.' \
      'Use --provider-target NAME TARGET to locate builds in a selected editable dependency.' ;;
  esac
  return
fi
unknown_topic() {
  printf '%s %s\n' 'Unknown help topic.' \
    'Try dx help.' >&2
  exit 2
}

# A fresh checkout can list modules before it has a reader or a compiler.
list_modules() {
  local LC_ALL=C GLOBIGNORE= path name i count=0
  local -a names=()
  set +f
  shopt -u failglob nocaseglob
  shopt -s dotglob nullglob
  for path in "$repo"/std/*.dx; do
    name=${path##*/}
    [[ $name != *.test.dx ]] || continue
    name=${name%.dx}
    # The glob is nearly sorted but byte-array.dx precedes byte.dx.
    i=$count
    while (( i > 0 )) && [[ ${names[i-1]} > $name ]]; do
      names[i]=${names[i-1]}
      i=$((i - 1))
    done
    names[i]=$name
    count=$((count + 1))
  done
  local format='std/%s\n'
  case ${1-} in
    words) ;;
    bare) format='%s\n' ;;
    *) printf 'Use dx help std/MODULE or dx help std/MODULE/SYMBOL.\n\n' ;;
  esac
  if (( count )); then printf "$format" "${names[@]}"; fi
  exit
}

# Use a prebuilt reader on Tab, even in a checkout with a compiler.
if [[ $1 == complete ]]; then
  shift
  requested=-
  if (( $# >= 2 )); then requested=$1; fi
  reader=$repo/lib/help.wasm
  if [[ ! -f $reader ]]; then reader=$repo/tools/offline/help.wasm; fi
  [[ -f $reader ]] && type -P wasmtime >/dev/null && stream_arguments "$@" || exit 0
  previous=
  if (( $# >= 2 )); then index=$(($#-1)); previous=${!index}; fi
  grant=()
  case $requested in
    help)
      # The reader uses the same preopens as a full catalog, only for a member lookup.
      if [[ ${!#} == std/*/* || $previous == std/* || ( $# == 4 && ${2-} == std ) || ( $# == 5 && ${3-} == std ) ]]; then
        operations=$repo/tools/operation
        if [[ $reader == "$repo/tools/offline/help.wasm" ]]; then operations=$repo/tools/builtin; fi
        [[ $repo != *::* && -d $repo/std && ! -L $repo/std && -d $operations && ! -L $operations ]] || exit 0
        grant=(--dir "$repo/std::std" --dir "$operations::operation")
      fi ;;
    run|check|build|deps)
      if [[ $previous == --target ]]; then
        directory=.
        if [[ $requested == run && $# -ge 5 ]]; then
          index=$(($#-3))
          if [[ ${!index} == --project ]]; then
            index=$(($#-2))
            directory=${!index}
            [[ -n $directory && $directory != -* && $directory != *::* ]] || exit 0
          fi
        fi
        if [[ -f $directory/lib.dx && ! -L $directory/lib.dx ]]; then grant=(--dir "$directory::project"); fi
      fi ;;
  esac
  set -o pipefail
  {
    (source "$repo/tools/command-help.sh" catalog "$requested")
    printf '\n'
    case "$requested:$previous" in
      example:example|run:--example|build:--example)
        source "$repo/tools/example.sh"
        if [[ $requested == example ]]; then example_inventory list; else example_inventory commands; fi ;;
      help:std) list_modules bare ;;
      help:*) if [[ ${!#} == std/* && ${!#} != std/*/* ]]; then list_modules words; fi ;;
      eval:--import|fix:--import) list_modules words ;;
    esac
  } | "${plain_compiler[@]}" ${grant[@]+"${grant[@]}"} "$reader" complete "$@"
  exit
fi

library_help_usage() {
  echo 'Usage: dx help [--sexp] --library DIR [--dependency NAME [--candidate FILE] [--workspace DIR]] [--search TERM]' >&2
  exit 2
}

# Reject invalid requests before building the reader or opening stdin.
module_help() {
  local LC_ALL=C format=plain kind name symbol path i=0 status=0
  local -a examples=()
  local help_command=$repo/lib/help.wasm operations=
  local -a reader=()
  shopt -u nocasematch
  if [[ $1 == --sexp ]]; then format=sexp; shift; fi
  case ${1-} in
    --commands)
      if [[ $# != 1 && ( $# != 2 || -z $2 ) ]]; then
        echo 'Usage: dx help [--sexp] --commands [TERM]' >&2
        exit 2
      fi
      kind=commands ;;
    --targets)
      if [[ $# != 1 && ( $# != 2 || -z $2 || $2 == -* ) ]]; then
        echo 'Usage: dx help [--sexp] --targets [DIR]' >&2
        exit 2
      fi
      kind=targets path=${2-.}
      if [[ ! -f $path/lib.dx || -L $path/lib.dx ]]; then
        printf 'Expected a regular file at %s/lib.dx.\n' "${path%/}" >&2
        exit 2
      fi ;;
    --search)
      [[ $# == 2 && -n $2 ]] || unknown_topic
      kind=library ;;
    --library)
      if [[ -z ${2-} || $2 == -* ]]; then library_help_usage; fi
      kind=exposed path=$2 name= symbol=
      dx_help_paths=("$path")
      shift 2
      if [[ ${1-} == --dependency ]]; then
        [[ -n ${2-} && $2 != -* ]] || library_help_usage
        name=$2
        shift 2
        if [[ ${1-} == --candidate ]]; then
          [[ -n ${2-} && ( $2 == - || $2 != -* ) ]] || library_help_usage
          dx_help_paths=(--candidate "$2" "$path")
          shift 2
        fi
        if [[ ${1-} == --workspace ]]; then
          [[ -n ${2-} && $2 != -* ]] || library_help_usage
          dx_help_paths=(--workspace "$2" "${dx_help_paths[@]}")
          shift 2
        fi
      fi
      if (( $# )); then
        [[ $# == 2 && $1 == --search && -n $2 ]] || library_help_usage
        symbol=$2
      fi
      if [[ $path == *::* || ! -f $path/lib.dx || -L $path/lib.dx ]]; then
        printf '%s: expected a regular lib.dx\n' "$path" >&2
        exit 2
      fi ;;
    --file)
      if [[ $# == 4 && -n $2 && $3 == --search && -n $4 ]]; then
        kind=search symbol=$4
      elif [[ -n ${2-} && ( $# == 2 || ( $# == 3 && -n $3 && $3 != --search ) ) ]]; then
        kind=file symbol=${3-}
      else
        echo 'Usage: dx help [--sexp] --file FILE [SYMBOL | --search TERM]' >&2
        exit 2
      fi
      name=$2 path=$2
      if [[ $path != - ]]; then
        if [[ -d $path ]]; then
          printf '%s: Failed to read file %s: Is a directory (os error 21)\n' "$path" "$path" >&2
          exit 2
        fi
        local parent=${path%/*}
        if [[ $parent == "$path" ]]; then parent=.; fi
        if [[ ! -e $path && ! -L $path && -d ${parent:-/} && -x ${parent:-/} ]]; then
          printf '%s: Failed to read file %s: No such file or directory (os error 2)\n' "$path" "$path" >&2
          exit 2
        fi
      fi ;;
    std|std/*)
      if [[ $1 == std && $# == 1 ]]; then
        if [[ $format == sexp ]]; then kind=library; else list_modules; fi
      else
        if [[ $1 == std ]]; then
          [[ $# -le 3 && -n $2 ]] || unknown_topic
          name=$2 symbol=${3-}
        elif [[ $1 =~ ^std/([^/]+)/(.+)$ ]]; then
          [[ $# == 1 ]] || unknown_topic
          name=${BASH_REMATCH[1]} symbol=${BASH_REMATCH[2]}
        elif [[ $1 =~ ^std/([^/]+)$ && $# -le 2 ]]; then name=${1#std/} symbol=${2-}
        else unknown_topic; fi
        kind=module path=$repo/std/$name.dx
        name=std/$name
        if [[ $name == std/*/* || ( ! -e $path && ! -L $path ) ]]; then
          printf 'Unknown module %s. Try dx help std.\n' "$name" >&2
          exit 2
        fi
        [[ $name =~ ^std/[a-z][a-z0-9-]*$ ]] || return 0
      fi ;;
    *)
      echo 'Usage: dx help --sexp {--commands [TERM] | --targets [DIR] | std[/MODULE[/SYMBOL]] | --search TERM | --file FILE [SYMBOL | --search TERM] | --library DIR [--dependency NAME [--candidate FILE] [--workspace DIR]] [--search TERM]}' >&2
      exit 2 ;;
  esac
  type -P wasmtime >/dev/null || return 0
  if [[ -f $help_command ]]; then
    if [[ $kind == library ]]; then
      operations=$repo/tools/operation
    elif [[ $kind == module ]]; then
      local example=$repo/tools/operation/${name#std/}
      while [[ -f $example-$i.dx ]]; do
        examples[i]=$(<"$example-$i.dx") || return 0
        i=$((i + 1))
      done
    fi
  else
    [[ -f $repo/tools/checkout-help.sh ]] || return 0
    help_command=$repo/tools/offline/help.wasm
    if [[ $kind != targets && $kind != commands && $OSTYPE == linux* && $HOSTTYPE == x86_64 && -f $repo/lib/dx.wasm ]]; then
      local cached
      source "$repo/tools/checkout-help.sh"
      if cached=$(checkout_help </dev/null 2>/dev/null); then help_command=$cached; fi
    fi
    [[ -f $help_command ]] || return 0
    if [[ $kind == library || $kind == module ]]; then operations=$repo/tools/builtin; fi
  fi
  reader=("$help_command")
  if [[ -n $operations ]]; then
    [[ $repo != *::* && /$repo/ != */../* && ! -L $repo/tools ]] && stream_arguments "$repo" || return 0
    [[ -d $operations && ! -L $operations && -r $operations && -x $operations ]] || return 0
    reader=(--dir "$operations::operation" "$help_command")
  fi
  if [[ $kind == targets ]]; then
    # Use a fixed grant name even when the directory contains the Wasmtime separator.
    cd -P -- "$path" || exit 2
    exec "${plain_compiler[@]}" --dir .::project "$help_command" targets "$format" "$path"
  fi
  if [[ $kind == commands ]]; then
    set -o pipefail
    source "$repo/tools/command-help.sh" catalog | "${plain_compiler[@]}" "$help_command" commands "$format" "${2-}"
    exit
  fi
  if [[ $kind == exposed ]]; then
    dx_help_reader=$help_command dx_help_format=$format dx_help_dependency=$name dx_help_term=$symbol
    return
  fi
  if [[ $kind == library ]]; then
    [[ -d $repo/std && ! -L $repo/std && -r $repo/std && -x $repo/std ]] || return 0
    "${plain_compiler[@]}" --dir "$repo/std::std" "${reader[@]}" library "$format" "${2-}" </dev/null || status=$?
    if [[ $status != 4 ]]; then exit "$status"; fi
    return 0
  fi
  if [[ $kind != module && $path == - ]]; then
    [[ ! -d /dev/stdin ]] || return 0
    exec "${plain_compiler[@]}" "$help_command" "$format" "$kind" - "$symbol"
  fi
  [[ -f $path && -r $path ]] && { exec 3<"$path"; } 2>/dev/null || return 0
  "${plain_compiler[@]}" "${reader[@]}" "$format" "$kind" "$name" "$symbol" ${examples[@]+"${examples[@]}"} <&3 3<&- || status=$?
  exec 3<&-
  if [[ $status != 4 ]]; then exit "$status"; fi
}
if [[ $1 == module ]]; then
  shift
  module_help "$@"
  return
fi

source_note="Use - to read dX from stdin.\
 Use --workspace DIR for local imports."
inspection_note="$source_note
Use --stdin-file FILE.dx to inspect an unsaved revision with the imports and diagnostic path of FILE.dx.
Use --find-library to resolve imports through the closest library inside the workspace.
Use --as-module to inspect a named source under its import name in that library."
query_note="$inspection_note
Use --candidate DIR before output options to inspect a named file against a proposed manifest and lock."
type_note='Use --sexp with --select to query written names, spans, types and function results.'
references_note='Find same-spelling symbols in this file that resolve to the selected definition.
Use --all to follow an exported function or a named parameter across the current project or --workspace DIR.
Each matching file includes its path, source digest and UTF-16 spans of the unqualified name.'
rename_note='Preview a rename on stdout without modifying files.
Use --edits for a local binding to print JSON with original UTF-16 spans and the replacement.
Use --all for an exported function or a named parameter in the current directory or --workspace DIR.
For a parameter, start at the declaration, a body use or a call label such as :amount.
Each file in the JSON preview includes a source digest and the spans to replace.
The implicitWasmExport flag warns when the automatic Wasm export name will change.
Use dx rename --review PLAN.json to see the changed lines without writing files.
Use dx rename --apply PLAN.json in the same workspace to write the changes.
Both commands check the project again and accept - to read the plan from stdin.'
if [[ $1 == inspection ]]; then
  inspection_forms "$2"
  printf 'Usage: %s\n' "${forms[@]}"
  if [[ $2 == type ]]; then printf '%s\n' "$type_note"; fi
  if [[ $2 == lint ]]; then
    printf '%s\n' 'Find unread names and check annotated data flow.' 'Use --stdin-file FILE.dx to lint an unsaved entry with its usual imports.' 'Use --preview-fix to print checked source with unread let names replaced by _.' 'Use --rule flow for both unit and encoding checks and --explain for incomplete inputs.' 'Use --rule all to include unread names with both flow checks.' 'Use --sexp for a versioned report with source revisions.' \
      'Check paths in order and discover .dx files recursively in directories.' \
      'Use --changed to check files affected by Git changes since HEAD or --base REV.' \
      'Add --list to preview paths or --print0 to separate them with NUL bytes.' \
      'Add --explain to either preview to show the reason for each path on standard error.' \
      'Use --deny-warnings to exit with status 3 for warnings unless a file failed to check.'
    return
  fi
  if [[ $2 == rename ]]; then printf '%s\n' "$inspection_note"
  else printf '%s\n' "$query_note"
  fi
  case $2 in
    bindings|calls)
      facts='local bindings and reads'
      if [[ $2 == calls ]]; then
        printf '%s\n' 'Use --bindings to include local bindings and reads from the same check.'
        facts='calls, targets and argument slots'
      else
        printf '%s\n' 'Use --origins for version 2 with parameter, let and pattern labels on each binding.'
      fi
      printf 'Print checked %s as a versioned S-expression with UTF-16 spans.\n' "$facts" ;;
    references|rename)
      if [[ $2 == rename ]]; then
        printf '%s\n' "$rename_note"
      else printf '%s\n' "$references_note"; fi
      printf '%s\n' 'Use a one-based line and column, a UTF-16 offset or a selector matching exactly one symbol.' ;;
    effects)
      printf '%s\n' 'Use --select QUERY to report matching top-level function declarations in source order.' \
        'Report host imports, callback dependencies and unresolved calls.' \
        'Pass several names for a single (reports ...) tree in request order.' ;;
    type|definition)
      if [[ $2 == type ]]; then
        printf '%s\n' 'Use --with-definition before the source with --offsets or --select to get both fields in one pass.'
        position='a local, function, record field or enum constructor type at a one-based line and column.'
      else
        position='the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
      fi
      printf '%s\n' 'Use --offset N for a zero-based UTF-16 offset from dx select --json.' \
        'Use --offsets N ... for a JSON array of answers in request order with null for misses.' \
        'Use --select QUERY to resolve atom matches with their UTF-16 spans in a single snapshot.' "Print $position" ;;
  esac
  return
fi

help_action=$1
shift

# Use one summary per command for both the overview and the command page.
if [[ $# == 1 ]] && { [ "$1" = -h ] || [ "$1" = --help ]; }; then shift; fi
topic=${1-}
if [[ $topic == update ]]; then topic=upgrade; fi
if [[ $help_action == catalog ]]; then
  command_forms
elif [[ $# == 0 ]]; then
  printf '%s\n' 'Usage: dx [COMMAND] [OPTIONS]' \
    'Run dx in a terminal to start the interactive evaluator. Enter :help for commands or press Ctrl-D to exit.'
elif [[ $# != 1 || -z $topic ]]; then
  unknown_topic
fi
describe() {
  local form
  if [[ $help_action == catalog ]]; then
    # Send one unwrapped row per command to the dX reader.
    printf '%s\t%s\t%s' "$1" "$category" "$2"
    if [[ -z $topic || $topic == "$1" ]]; then print_command_forms "$1" $'\t' catalog; fi
    printf '\n'
    return
  fi
  if [[ -z $topic ]]; then
    printf '  %-13s%s\n' "$1" "$2"
    return
  fi
  [ "$topic" = "$1" ] || return 0
  printf '%s\n\n' "$2"
  shift 2
  command_forms
  printf 'Usage\n'
  print_command_forms "$topic" ''
  if [[ $topic == help ]]; then
    printf '%s\n' "Use --file - to read source from stdin.\
 Use --library DIR to list modules exposed by lib.dx.\
 Add --dependency NAME for a direct dependency under its import prefix.\
 Add --candidate FILE after the dependency name to read a proposed lock or use - for stdin.\
 Use --candidate DIR to read the proposed lib.dx and any dx.lock together.\
 Local help reads declarations without resolving imports."
  fi
  for form in "$@"; do printf '\n%s\n' "$form"; done
  exit 0
}

heading() {
  if [[ $help_action == catalog ]]; then category=$1
  elif [[ -z $topic ]]; then printf '\n%s\n' "$1"; fi
}
heading 'Run and build'
describe eval 'Evaluate expressions interactively or from the command line.' \
"Run dx in a terminal and enter :help for commands or :quit to leave.
Try :search Tokenizes text and :help std/text/words to look up a function.
Use :import std/text to try the module and :imports to list active imports.
Use :type EXPR to check a type and :take N EXPR to collect up to 16 items.
Enter :cancel to discard unfinished input or :reset to restore startup imports.
Use dx eval to read expressions from a pipe or try dx eval '(i31/from-i32 -1)'.
Each expression starts with fresh bindings and can use builtins without imports.
Try dx eval --import std/path '(path/resolve \"src/lib\" \"../main.dx\")' to use a standard module.
Repeat --import for more standard modules.
Use dx eval --workspace DIR and :modules to browse local modules and exposed dependencies.
Add --project DIR to select a library inside the workspace.
Use --candidate DIR to try a proposed lib.dx and its optional dx.lock before acceptance.
Only the compiler can read project files and expressions cannot call the host.
Use --type to check an expression and print its inferred type without running it.
Use --stdio for one JSON reply per input line and put --timeout MS before --stdio.
Pair fields, array elements, variant payloads and SIMD bytes share a 16-slot budget per result.
Nullable integers, text and arrays display null when absent."
service_note='Put --workspace DIR before the file and any listener options to find the nearest library inside DIR.
Without a workspace, use an adjacent lib.dx or run a standalone file with the bundled protocol.'
describe cli 'Run a conforming service file as a command-line program.' "$service_note" \
'The file exports catalog and handle.
Use dx cli FILE.dx --help to list methods.
Use dx cli FILE.dx METHOD --name VALUE to invoke one method.'
describe jsonrpc 'Serve a conforming service file as JSON-RPC.' "$service_note" \
'Without --port, read one JSON-RPC document per standard-input line.
With --port PORT, reply when one JSON-RPC document is complete on a loopback connection and grant --allow-listen automatically.
Each WebSocket text message uses the same JSON-RPC handler after an HTTP upgrade on dx rest.'
describe mcp 'Serve a conforming service file as MCP tools on standard input.' "$service_note" \
'Read one MCP JSON-RPC document per line.
Send initialize and notifications/initialized before tools/list or tools/call.'
describe rest 'Serve a conforming service file as HTTP JSON on loopback.' "$service_note" \
'Use --port PORT to listen on 127.0.0.1 for one connection by default.
Use --count for up to 1024 connections and --timeout for 1 to 30000 ms per accept and per exchange.
GET / lists methods, GET /METHOD reads the query and POST /METHOD reads a JSON body.
An HTTP Upgrade request switches the same port to one WebSocket JSON-RPC message.'
describe run 'Run a script, build target or Wasm command.' "$project_note" \
'Start a script with #!/usr/bin/env dx and run chmod +x FILE to execute it directly.
Use a .dx filename or an extensionless name with a shebang.
Use --list-examples to list installed scripts and --example NAME to run one with the same grants.
Use --project DIR --target NAME after grants to run a command from DIR without changing the working directory.
Use --target NAME --compose-providers PLATFORM TRIPLE PROFILE with --invoke CALL to run a composed component export.
Use --bundle DIR --invoke CALL to verify and run a published composed bundle.
Use --verify-plan FILE to check the staged components against a recorded composition plan before running.
Use --provider-dependency NAME and --provider-target NAME TARGET to use a published dependency provider.'
describe check 'Check types and diagnostics.' "$project_note" "$source_note" \
'Use --all to check the current folder or DIR, including unopened commands and tests.
Add --stdin-file FILE.dx after --all to try one unsaved change across the project.
Use --all --candidate DIR|LOCK|- to check one proposed project without visiting nested libraries.
A proposal directory leaves stdin available for --stdin-file FILE.dx inside that project.
With --all --stdio, send check or check-entry PATH_JSON SOURCE_JSON to recheck the whole folder.
Each reply reports the checked and reused counts, skipped files and errors.
Use --stdin-file FILE.dx to check stdin with the imports and diagnostic path of FILE.dx.
Use --stdin-import MODULE.dx ENTRY to check a saved program with a proposed revision of one of its imports.
Use --candidate LOCK FILE.dx to check a caller offline against a proposed lock without installing it.
Pass a proposal directory instead of LOCK to use its lib.dx and any dx.lock together.
Use - for LOCK to read the proposal from stdin.
Use --candidate DIR --stdin-file FILE.dx to check revised source against a proposed manifest.
Use --find-library to check nested entries in the closest library within the workspace.
Use --as-module to check a named .dx file under its import name in that library.
With --stdio FILE, send check for the saved file or check-source followed by a JSON string for one unsaved revision.
Use check-import followed by two JSON strings for an import path and its proposed source.
Give the path relative to the import root, for example the workspace for a library checked with --workspace.
Append a checker query to inspect the entry, for example type --with-definition --select (atom main).
Use check-entry followed by two JSON strings for a different entry path and its complete source.
Give a .dx path relative to the same import root and read one diagnostic or success reply without a trailing query.
Use --find-library to start on a loose file and resolve each entry within the workspace.
Use rename POSITION NAME for a checked preview in the source field without writing a file.
Use rename --edits POSITION NAME for UTF-16 spans and a replacement in the edits field.
Use patch followed by replace, rewrite, splice or remove clauses to check simultaneous edits.
Add :expect N inside an edit clause to require exactly N matches.
Each line receives one JSON reply.'
describe build 'Compile a command or library to Wasm, WAT or native code.' "$project_note" \
"Use - for command source or --module - for module source on stdin.
Use --example NAME -o OUTPUT to compile a script from dx run --list-examples.
Use --stdin-file FILE.dx to resolve stdin beside a named entry without saving it.
Use --stdin-import MODULE.dx ENTRY to build a saved entry with one revised dependency from stdin.
Use --candidate DIR to build with a proposed lib.dx and its lock, or FILE or - to replace only the lock.
Use --candidate DIR --stdin-file ENTRY.dx to build a revised entry against the same proposal.
Write previews to stdout or a new file with -o NEW.
Native previews and component targets require a new file.
Use --candidate DIR --target NAME -o NEW to build the proposed component or add --module before --candidate for its core.
With --stdio FILE, send build for the saved project or build-import PATH_JSON SOURCE_JSON for one draft.
Each successful request replaces the output file and a failed build leaves it intact.
For a buffer or proposal, put --find-library after the workspace and before --module or any native grants.
Use --module --target NAME for the validated core of a component target.
Use --target NAME --out-dir DIR for both Wasm files and artifacts.json.
Use --target NAME --compose-providers PLATFORM TRIPLE PROFILE to link a guest with selected published components.
Use --out-dir DIR with --compose-providers to publish the composed component and its verified composition plan.
Use --verify-plan FILE to check the staged components against a recorded composition plan before publication.
Use --provider-dependency NAME and --provider-target NAME TARGET to use a published dependency provider.
Use --target NAME --build-provider TRIPLE PROFILE ID to run a declared provider builder and publish its output.
Use --target NAME --publish-provider TRIPLE PROFILE ID FILE to publish a completed provider stage.
Use --publish-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE to publish a completed stage for a Git dependency.
Use --export-pinned-provider NAME TARGET TRIPLE PROFILE ID DIR to copy one published build and its inventory to a new directory.
Add --inventory-only to check the published files in place and export just artifacts.json.
Use --import-pinned-provider NAME TARGET TRIPLE PROFILE ID FILE to copy a published build after checking its Git pin and file digests.
Add --verify-inventory REVIEWED to check the exact inventory before exporting or importing the files.
Building FILE.dx writes FILE.wasm, FILE.wat or FILE.bin beside the source by default.
For Wasm and WAT, -, --stdin-file, --stdin-import and --candidate write to stdout by default.
Use -o FILE to choose a path or -o - to send a one-shot core Wasm or WAT build to stdout.
One-shot command and module builds leave existing .dx files intact.
Build sessions, source maps, components and native builds require file output.
Use --workspace DIR for local imports.
Source maps require a source file."
describe test 'Discover and run tests and documentation examples.' \
"Use - to read one test suite from stdin.\
 Use --workspace DIR for local imports.
Use --find-library to discover the closest library for each named suite within the workspace.
Use --as-module to run or list tests in named .dx files under their library import names.
Use --watch to repeat saved tests when source, imported JSON or CSV data or dx.lock changes.
Press Ctrl+C to stop.
Use --watch --changed to rerun only suites affected by current edits.
Use --changed to test Git working tree edits and untracked files against HEAD.
Use --changed --base REV to compare the working tree with another commit.
Repeat --affected FILE to select saved dX suites that read any named input.
Use --affected0-from FILE for NUL-terminated changed inputs or --affected0-from - to read them from stdin.
Combine the inputs with --list to see the matching tests without running them.
Add --explain to show one matching input per selected suite on standard error.
Use --inline to also discover tests and marked examples in ordinary .dx files.
Use --markdown to discover Markdown pages in directories instead of *.test.dx suites.
Use --files0-from FILE for NUL-terminated paths or --files0-from - to read them from stdin.
An empty path list selects no tests.
Use --stdin-file FILE.dx or --stdin-file FILE.md to resolve imports as if the buffer were saved at that path.
A dX buffer includes marked @example tests alongside ordinary tests.
Use --stdin-import MODULE.dx SUITE.dx to run or list a saved suite with one revised dependency.
Use --stdin-import MODULE.dx DIR to find callers in a directory and test them with the draft from stdin.
Use --candidate LOCK FILE ... to run or list saved dX and Markdown files against one proposed lock.
Use --candidate LOCK PROJECT to discover tests in one project and skip nested libraries.
Use --inline or --markdown with the project to change which files are selected.
Pass a proposal directory instead of LOCK to use its lib.dx and any dx.lock together.
Use - for a proposed lock on stdin.
Use --candidate DIR --stdin-file FILE.dx to run or list one revised suite with a proposed manifest.
Markdown tests keep their original line numbers and run without changing the saved page.
Use --stdio FILE.dx to send test, list or results on separate lines and read one JSON reply per request.
Send results to run the saved suite and read each test label, position and outcome.
Use test-import or list-import with two JSON strings for a dependency path and its proposed source.
Send results-import PATH_JSON SOURCE_JSON to read each test outcome with a proposed dependency.
Give the path relative to the import root and use test again to run the saved suite."
describe new 'Create a command or library with a test.' \
'Use dx new hello to create a command in a new directory.
Run dx test and dx run . Ada inside hello.
Use --lib for a library that exposes the greeting module.
Use --name NAME to choose a project name independently of the directory.'
describe example 'Copy an installed example into a new directory.' \
'Use --list to include projects that need a separate host.
Try dx example extension edit to copy the guest, its tests and the C host into edit.
Use dx example greet demo for a first command with typed arguments and tests.
In demo, run dx test and dx run . -l Ada.
Use dx example tasks demo to copy a project that runs sort and uniq in a pipeline.
Use dx example catalog demo to copy the greeting service.
In demo, run dx test . and dx cli greet.dx greet --name Ada offline.
Use dx example service relay to copy a local change feed, its clients and tests.
Use dx example dusk harbor to copy a game, both pilots and the offline browser host.
In harbor, run dx test or follow examples/dusk/play.md to play.
Use dx example frame player for the browser host alone.'

heading 'Manage dependencies'
describe deps 'List dependencies.' \
'Use --registry to list libraries under DIR and --subject NAME to match a parent directory or package label.
Combine --name NAME and --exposes NAMESPACE with --subject to match exact declarations.
Repeat --affected PACKAGE to list changed directories and all packages that depend on them through local paths.
Repeat --pin-group PACKAGE to list libraries connected by local paths in either direction.
Add --print0 to --registry to write just the relative package directories, each followed by a NUL byte.
Use --compare-lock FILE to compare verified Git dependencies with an earlier lock offline, or - for stdin.
Use --compare-lock --candidate DIR to compare with the project lock or start with no pins if it is absent.
Add --candidate FILE to verify a proposed lock in place of dx.lock and use - for at most one file.
Use --candidate DIR for the graph, --compare-lock or --wit to read a separate lib.dx and its lock.
Add --files to verify earlier snapshots and list edits to existing files.
Use --compare-lock FILE --api to include file edits and changes to exposed dX modules and signatures.
Add --observe-at TIME to record new and replaced pins as one JSON line at a trusted RFC 3339 time.
Add --min-age 48h --as-of TIME --observations FILE to require enough history before printing the comparison.
Use --json --package-index to check every package in the offline library graph.
Use --json --provider-variants to list inventories for a locked provider and repeat --select TRIPLE PROFILE to require one match per build.
Use --compare-plan BEFORE AFTER to review two saved composition plans offline without verifying a build.
Use --bundle DIR --json to verify a composed bundle and print its stored plan.
Use --bundle DIR --wit to print the verified component WIT and add --json for its machine-readable graph.
Use --wit to list interfaces and worlds in DIR/wit or the package selected by --target NAME.
The --wit report lists the selected WIT package and does not require the guest source.
Use --wit --target NAME --import-declarations to generate dX imports for supported WIT functions.
Use --wit --target NAME --export-stubs to print dX functions for an existing WIT world with trap bodies to replace.
Use --wit --api to list the interfaces and worlds of the root package, even without a component target.
Use --wit --target NAME --api to list the imports, exports and public types of one world.
Use --compare-api FILE to compare a package or world with its saved --json report.
Use --wit --target NAME --check-component FILE to check an existing component against the selected world without running it.
Use --wit [--candidate FILE] [--target NAME] --export DEST to copy the checked WIT package and its dependencies into a new directory.
For a generated target, add --docs after DEST to verify the selected contract and include summaries for functions and named types.
Use --dependency NICKNAME to inspect, export or check the WIT contract of a direct dependency.
Use --candidate FILE to inspect a proposed lock offline or use - for stdin.
After --wit, put --dependency, --target and --candidate in any order before the operation.
After --wit, use --candidate FILE to review the client world, component or generated adapters without writing.
Use --wit --target NAME --export-adapters MODULE to generate WIT exports backed by a dX module.
Use --wit --target NAME --type-declarations to generate the shared dX types used by WIT adapters.
Use --wit --target NAME --print-contract to preview the WIT generated from wasm.dx beside the component entry.
Add --docs to print a standalone contract with summaries for functions and named types and no regeneration marker.
Targets sharing one local world use wit/lib.wit and distinct local worlds use wit/world-NAME.wit.
Use --write-contract to update the file or --check-contract to check it without writing.
Add --adapters to either command to include the generated modules for the adjacent wasm.dx.
Use --wit --target NAME --write-adapters MODULE to write every generated adapter module beside the target entry.
Use --wit --target NAME --check-adapters MODULE with optional --check-component FILE to verify the generated files and binary against the same WIT.
Use --json --wit --provider-dependency NAME to index providers owned by an editable or pinned dependency.
Use --wit with --provider FILE or --discover-providers to check complete implementations.
Use --plan-provider-build TRIPLE PROFILE ID to read a declared builder command without running it.
Use --check-provider-artifacts TRIPLE PROFILE ID FILE to check a candidate inventory and its staged files.
Use --target NAME to check a component and report declared and retained host functions.
With --json --wit --target NAME, use --plan-providers TRIPLE PROFILE to list provider output paths.
Use --resolve PLATFORM ABI to compare local providers with explicit features and grants.
With --resolve, use --discover-providers to consider implementations in DIR/host.
Repeat --provider-dependency NAME with --resolve to include editable and pinned dependency providers.
Use --json with --resolve and --artifacts TRIPLE PROFILE to report published provider files.
Add --composition-plan to validate the complete component graph and report its bindings without running it.
Use --provider-target NAME TARGET to locate builds in a selected editable dependency.
The ABI is component or core.
Each --provider FILE, --feature NAME and --grant NAME adds one item to this comparison.
Use --select-provider ID to choose one implementation of an imported interface.'
describe fetch 'Fetch dependencies and check the lockfile.' \
'Use --registry REPOSITORY COMMIT to list packages at an exact revision without changing the project.
Add --name, --exposes or --subject to narrow the search and --json for a machine-readable result.
Use --propose NICKNAME DIR to stage one match for review and --directory PATH to choose between matches.
Add --with-lock to resolve the proposed graph now and reuse the registry fetch without accepting the update.
Use --prepare-update DIR to create an offline proposal with its original files in DIR/base.
Repeat --pin, --remove, --add-path or --add-git to change the proposed manifest.
Review the plan with --plan --candidate DIR before using --resolve-update DIR.
Add --offline after --resolve-update DIR to reuse only pins from the accepted lock.
Add --summary right after --plan for a readable comparison.
Use --accept-update DIR to install the reviewed files offline.'
describe compose 'Link a client component with provider files without running them.' \
'Repeat --with for additional providers and use -o - to write the validated component to stdout.
Match imports by exact name, instantiate each file once and reject unresolved imports.'

heading 'Edit and inspect source'
describe fmt 'Format or check dX files and Markdown examples.' \
'Use - to format dX from stdin and write to stdout or --check - to check without printing the source.
Use --check DIR to check dX sources and Markdown examples recursively.'
describe lint 'Find unread names and check annotated data flow.' 'The default rule is unused-local.
Use --rule unit or --rule encoding to check annotated calls, or --rule flow to run both.
Use --rule all to check unread names and both flow rules in one pass.
Add --explain to show incomplete inputs in the text report.
Use --stdin-file FILE.dx to lint an unsaved entry with its usual imports.
Use --preview-fix on a single file to print checked source with unread let names replaced by _.
The preview preserves initializers and leaves parameters, patterns and files on disk unchanged.
Warnings use zero-based UTF-16 ranges and leave the exit status at zero by default.
Check paths in order and continue after errors.
Directories include visible .dx files recursively and skip links, _build and node_modules.
Use --changed to check saved files whose inputs changed in the Git working tree.
Include untracked files and compare tracked paths with HEAD or --base REV.
Omit the paths to scan the current directory.
Add --list to preview the affected paths or --print0 to separate them with NUL bytes.
Add --explain to either preview to show the reason for each path on standard error.
A failed check exits with status 1 even when --deny-warnings would otherwise return 3.
Use --sexp for a versioned report with the source revision.
With several paths or a directory each successful report is wrapped as (source "PATH" REPORT).'
describe fix 'Repair delimiters or add a checked import.' \
'Use --edits to list missing closers at their original lines and columns.
Use --suggest-import to find public functions that fix the first unresolved call.
Use --json with --suggest-import for the paths, names, signatures and documentation.
Use --import to add a module to the file and check the complete result.
Use --as to choose a local name and --write to apply the change.
Use --candidate DIR to suggest or preview an import against a proposed manifest and lock without writing the source.
Use --find-library for a named entry or --as-module for an imported module.'
describe search 'Find literal text in files with optional case folding (-i).' \
'Use --stdio to send one literal term per line and read one JSON reply per request.
Use --stdio DIR -- PATH ... to search relative paths within a directory grant.
Use -- before a literal flag such as --stdio.'
describe select 'Query or edit source forms.' \
'Use (exact FORM) to match a whole expression by its delimiters and written tokens.
Use --stdio DIR -- PATH ... to send repeated queries over relative paths in one directory grant.
Preview a (replace QUERY FORM) or (remove QUERY) edit or combine edits with (patch EDIT ...).
Use (rewrite QUERY FORM) to reuse (:use) in one form or (splice QUERY [FORM ...]) to insert siblings.
Add :expect N inside an edit clause to require exactly N matches per file.
Use --source to print the complete revised file or pass - to read source from stdin.
Use --check to type-check the patch before printing it or applying it with --write.
For a named file, add --find-library to resolve imports or --as-module to check under its import name.
Add --against ENTRY to check a saved program with the edited module before printing or saving the patch.
Use --test SUITE.dx to require all tests in the suite to pass with the proposed edit.
Name the edited file itself with --test to run its tests and @example blocks before saving it.
Use --against-module FILE.dx or --test-module FILE.dx for a caller that needs its own library import name.
Repeat caller checks and tests in the order you want them to run.
Use QUERY --stdin-file FILE to preview an unsaved revision without writing to disk.'
describe type 'Inspect the type at a source location.' "$query_note" \
"Use --with-definition to get type and definition together for each offset or selected atom.
$type_note"
describe definition 'Locate a declaration.' "$query_note"
describe references 'Find uses of a binding.' "$query_note
$references_note"
describe rename 'Preview a rename, review the changed lines or apply the edits.' "$inspection_note
$rename_note"
describe bindings 'List bindings in a source file.' "$query_note"
describe calls 'Inspect calls in a source file.' "$query_note"
describe effects 'Explain host access for one or more functions.' "$query_note"

heading 'Inspect WebAssembly'
describe inspect 'Inspect a Wasm command and its requested permissions.'
describe size 'List Wasm section sizes.'
describe locate 'Map Wasm offsets to source positions.' \
  'Pass decimal or 0x-prefixed byte offsets from a Wasm backtrace.
Use --segments to list all offsets, including gaps.
Use --source URL LINE to find offsets for a one-based source line.
Add --json for one JSON object per result.'
describe recover 'Recover dX source from Wasm or WAT.'

heading 'Manage dX'
describe doctor 'Check the launcher, compiler and Wasmtime installation.' \
  'Compare the launcher with the first dx executable on PATH.
Check private host tools against the file hashes recorded during installation.
Run the selected compiler under Wasmtime on one fixed function.
Use --compiler to try a specific file in place of DX_COMPILER or the bundled compiler.
No project files or network access are needed.'
describe completion 'Print shell completion setup for the dX launcher.' \
  'In Bash, run eval "$(dx completion bash)".
In Zsh, run source <(dx completion zsh) after compinit.
In Fish, run dx completion fish | source.
Use the same dx on your search path when pressing Tab.'
describe skill 'Read or install the bundled dX skill for a coding agent.' \
  'Use dx skill show to print the bundled Markdown without changing any files.
Run dx skill install in a project or give an existing project directory.
Use --global to install for your user across projects.

The default path for Codex is .agents/skills/dx/SKILL.md.
Use --copilot for GitHub Copilot under .github/skills/dx/SKILL.md.
With --copilot --global the path is ~/.copilot/skills/dx/SKILL.md.
Use --claude for Claude Code under .claude/skills/dx/SKILL.md.
Existing skills are left alone. No network access is needed.'
describe upgrade 'Update a managed installation of dX.' \
  'You can also use dx update with the same options.
Use --check first to compare archive digests without installing (0 for a match, 3 for a difference).
Use --sha256 with --release to verify a saved archive digest.
Add --archive FILE to install the local archive without a download.
Use --tools runtime for a private Wasmtime or --tools native for Wasmtime, wasm-tools, the C API and runners.
Use --tools system to require Wasmtime on PATH.
The selected tools stay with this installation on later upgrades.
With runtime or native, --tools-from DIR supplies the host archives from disk.
Use --save FILE to write a tar file for offline installation without changing this launcher.
The default is a private runtime for this host. Use --target to choose another host.
Add --installed to copy this release and its cached host archives without downloading anything.
It keeps private native tools unless you choose --tools runtime.
A launcher installed with --prefix updates only that installation.
The next plain dx upgrade follows the latest release again.'
describe help 'Browse commands, standard library docs and local modules.' \
  'Use --commands to find a command by name, summary or option.
Use --targets to see how to run or build the declared project targets.
Add --sexp before --commands or --targets to read the matching forms as data.'
if [[ $help_action == catalog ]]; then return; fi

[[ -z $topic ]] || unknown_topic
printf '\nTry these commands\n'
printf '%s\n' \
  "    dx eval '(+ 20 22)'" \
  '    dx help COMMAND' \
  '    dx help --commands --watch' \
  '    dx help std/array/map' \
  '    dx help --search TERM' \
  '    dx --version [--compiler FILE.wasm]'
