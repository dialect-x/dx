# Parses launcher options before the file and leaves every CLI operand for the service.
service_error() {
  printf 'dx %s: %s\n' "$service_mode" "$1" >&2
  command_help synopsis "$service_mode" >&2
  exit 2
}
service_number() {
  [[ $2 =~ ^[1-9][0-9]{0,4}$ ]] && (( $2 <= $3 )) ||
    service_error "$1 requires a number from 1 through $3"
}
service_request() {
  # The stdin compiler and the standalone child need the same absolute directory.
  export TMPDIR=$dx_temp_root
  service_mode=$1
  shift
  local file dir work count= timeout= workspace= base index=0
  local -a flags=()
  service_port=
  service_run=()
  if [[ ${1-} == --workspace ]]; then
    [[ -n ${2-} ]] || service_error 'Expected a workspace directory'
    workspace=$2
    service_run+=(--workspace "$2")
    shift 2
  fi
  if [[ $service_mode == jsonrpc || $service_mode == rest ]]; then
    while [[ ${1-} == --* ]]; do
      case $1 in
        --port)
          [[ -z $service_port ]] || service_error 'Use --port only once'
          service_number "$1" "${2-}" 65535
          service_port=$2 ;;
        --count)
          [[ -z $count ]] || service_error 'Use --count only once'
          service_number "$1" "${2-}" 1024
          count=$2 ;;
        --timeout)
          [[ -z $timeout ]] || service_error 'Use --timeout only once'
          service_number "$1" "${2-}" 30000
          timeout=$2 ;;
        *) service_error "Unknown option $1" ;;
      esac
      flags+=("$1" "$2")
      shift 2
    done
    if [[ -n $service_port ]]; then
      service_run+=(--allow-listen "127.0.0.1:$service_port")
    elif [[ $service_mode == rest || -n $count$timeout ]]; then
      service_error 'Expected --port PORT for a listener'
    fi
  fi
  [[ ${1-} == *.dx && $1 != -* ]] || service_error 'Expected a service module ending in .dx'
  file=$1
  service_input=$file
  shift
  [[ $service_mode == cli || $# == 0 ]] || service_error 'Only cli takes arguments after FILE.dx'
  [[ -f $file && ! -L $file ]] || service_error "Expected a regular file at $file"
  dir=.
  if [[ $file == */* ]]; then dir=${file%/*}; fi
  if [[ -z $workspace && ! -e $dir/lib.dx && ! -L $dir/lib.dx ]]; then
    # A standalone service receives just the packaged protocol and its own source.
    source "$repo/tools/example.sh"
    create_work
    example_inventory copy catalog "$work/app" --dependencies
    cp -- "$file" "$work/app/snippet.dx"
    DX_SERVICE_ORIGINAL=$file "$repo/dx" "$service_mode" ${flags[@]+"${flags[@]}"} "$work/app/snippet.dx" "$@"
    exit
  fi
  base=${file##*/}
  service_module=${base%.dx}
  [[ $service_module =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ && $service_module != lib ]] ||
    service_error 'Use a module name made of letters, digits, underscores and hyphens'
  service_label=$dir/dx-service.dx
  while [[ -e $service_label || -L $service_label ]]; do
    index=$((index + 1))
    service_label=$dir/dx-service-$index.dx
  done
  service_run+=(- "$@")
  service_parameters=
  if [[ -n $service_port ]]; then
    service_entry=listen
    service_parameters=" $service_port ${count:-1} ${timeout:-10000}"
  elif [[ $service_mode == cli ]]; then service_entry=launch
  else service_entry=stdio
  fi
}
# Report entry point errors on the requested module and keep actual source spans intact.
service_diagnostic() {
  local line reason message input=$service_input
  if [[ -n ${DX_SERVICE_ORIGINAL-} && $service_module == snippet ]]; then
    input=$DX_SERVICE_ORIGINAL
  fi
  while IFS= read -r line || [[ -n $line ]]; do
    case $line in
      "$service_virtual":*)
        reason=${line#"$service_virtual":}
        reason=${reason#*:}
        reason=${reason#*: }
        case $reason in
          "unbound name 'service/catalog'") message="export catalog with no arguments and result catalog/Catalog" ;;
          "unbound name 'service/handle'") message="export handle with the signature call/Handler" ;;
          "argument 1 of '$service_entry' "*) message="catalog must return ${reason#*' expects '}" ;;
          "argument 2 of '$service_entry' "*) message="handle must match call/Handler, got ${reason#*', got '}" ;;
          "'service/catalog' expects "*) message="catalog must take no arguments" ;;
          "protocol/"*) message="check the protocol dependency in lib.dx ($reason)" ;;
          *) message=$reason ;;
        esac
        printf '%s: dx %s: %s\n' "$input" "$service_mode" "$message" ;;
      "$service_resolved":*) printf '%s%s\n' "$input" "${line#"$service_resolved"}" ;;
      "$service_relative":*) printf '%s%s\n' "$input" "${line#"$service_relative"}" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done
}
# Compile a virtual sibling so imports use the project's own manifest and lock.
service_source() {
  printf '(import %s :as service)\n' "$service_module"
  cat -- "$repo/tools/service/$service_mode.dx"
  printf '\n(fn main [] unit/T (%s (service/catalog) service/handle%s))\n' "$service_entry" "$service_parameters"
}

# Use the same verified input report as a library command.
# The generated entry goes to the reader on its own descriptor and never enters the source tree.
service_compile() {
  local compiler=$standalone standalone=$standalone entry=$service_resolved dir=$root
  local cache=${DX_CACHE_DIR:-$repo/_build}/dx-service-run-v1 run_key= snapshot= tag identity=$root
  local -a source=("${buffer_source[@]}") plain_compiler=("${plain_compiler[@]}")
  service_source > "$work/input"
  if [[ -n ${DX_SERVICE_ORIGINAL-} && $service_module == snippet ]]; then
    identity=$PWD/$DX_SERVICE_ORIGINAL
  fi
  if [[ $compiler_choice == default && -z $service_port ]] && plain_library_command &&
     library_run_key "dx-service-run-v1/$service_mode/$service_module" "$identity" "${source[1]}" </dev/null 2>/dev/null; then
    if restore_library_run --load-generated 2>/dev/null; then return 0; fi
    standalone=$compiler
    plain_compiler+=(--env "DX_RUN_KEY=$run_key")
  fi
  query_stdin build "$run_module" < "$work/input"
  if [[ -n $run_key ]]; then
    tag=$(< "$work/error")
    if [[ $tag == 'dx-run-v1 '* ]]; then
      run_record=$cache/$run_key
      run_report=${tag#* }
    fi
  fi
}
