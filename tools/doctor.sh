# Keep bootstrap diagnostics available before either Wasmtime or the compiler works.
check_installation() {
  local file=$1 selection=$2 launcher=$repo/dx kind=unpacked found engine identity version reply
  local available=true prefix= command=
  if [[ $repo == */dx-tools && -f $repo/../install-prefix && ! -L $repo/../install-prefix ]]; then
    prefix=$(<"$repo/../install-prefix")
    if [[ $prefix != "${HOME-}/.local" ]]; then
      printf -v command '%q' "${prefix%/}/bin/dx"
    fi
  elif [[ ${HOME-} == /* ]]; then
    prefix=$HOME/.local
  fi
  if [[ -f $repo/tools/seed.txt ]]; then
    kind=checkout
    if [[ $selection == default ]]; then selection=seed; fi
  elif [[ $prefix == /* && $repo == */dx-tools && -L ${prefix%/}/bin/dx &&
          ${prefix%/}/bin/dx -ef $repo/../launch ]]; then
    kind=managed
    launcher=${prefix%/}/bin/dx
  fi
  printf 'Launcher    %s (%s)\n' "$launcher" "$kind"
  if found=$(type -P dx); then
    printf 'PATH        %s\n' "$found"
    if [[ ! $found -ef $launcher && ! $found -ef $repo/dx ]]; then
      echo 'Another dx comes first on PATH. Run type -a dx in your shell.' >&2
      if [[ $kind == managed ]]; then
        if [[ -n $command ]]; then echo "Run $command directly." >&2
        else echo 'Put "$HOME/.local/bin" first on PATH or run "$HOME/.local/bin/dx".' >&2
        fi
      fi
    fi
  else
    echo 'PATH        dx was not found'
    if [[ $kind == managed ]]; then
      if [[ -n $command ]]; then echo "Run $command directly." >&2
      else echo 'Add "$HOME/.local/bin" to PATH in your shell.' >&2
      fi
    fi
  fi

  printf 'Compiler    %s (%s)\n' "$file" "$selection"
  if [[ $selection == DX_COMPILER && $file != /* ]]; then
    echo 'DX_COMPILER must be an absolute path. Unset it to use the default compiler.' >&2
    available=false
  elif identity=$(compiler_version "$file"); then
    printf 'Version     %s\n' "$identity"
  else
    available=false
    case $selection in
      seed) echo 'Run tools/seed.sh from the checkout to install the pinned compiler.' >&2 ;;
      DX_COMPILER) echo 'Unset DX_COMPILER to use the default compiler.' >&2 ;;
      default) echo 'Reinstall dX to restore the bundled compiler.' >&2 ;;
    esac
  fi

  if ! engine=$(type -P wasmtime); then
    echo 'Wasmtime    not found on PATH'
    if [[ $OSTYPE == darwin* ]]; then
      echo 'On macOS with Homebrew, run brew install wasmtime.' >&2
    else
      echo 'Install Wasmtime and check wasmtime --version.' >&2
    fi
    return 1
  fi
  if [[ -f $repo/lib/managed/mode ]]; then
    printf 'Host tools  %s (private)\n' "$(<"$repo/lib/managed/mode")"
    if ! bash "$repo/tools/host-inventory.sh" --check; then
      echo 'Private host tools changed. Run dx upgrade to repair this installation.' >&2
      return 1
    fi
  fi
  printf 'Wasmtime    %s\n' "$engine"
  if ! version=$("$engine" --version </dev/null) || [[ -z $version ]]; then
    echo 'Could not read the Wasmtime version.' >&2
    return 1
  fi
  printf 'Runtime     %s\n' "$version"
  if [[ $available != true ]]; then return 1; fi

  # Give the compiler a fixed source on stdin with no preopened directories.
  plain_compiler[0]=$engine
  if reply=$(printf '%s\n' '(fn ready [] unit/T ())' | "${plain_compiler[@]}" -- "$file" check) &&
     [[ $reply == 'ready (-> unit/T)' ]]; then
    echo 'Check       Wasmtime and the selected compiler passed.'
  else
    echo 'Wasmtime could not check a dX function with this compiler.' >&2
    return 1
  fi
}
