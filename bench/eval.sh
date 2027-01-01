#!/usr/bin/env bash
# Starts the resident evaluator only when the fresh process measurements finish.
set -euCo pipefail
unset CDPATH
args=("$@")
if [[ ${1-} == --import ]]; then
  case ${2-} in
    std/path) shift 2 ;;
    evaluation)
      args=(--workspace "$(cd -P -- "$(dirname -- "$0")/../compiler" && pwd)" "$@")
      shift 2 ;;
  esac
fi
if ! (( $# == 0 )) && ! [[ $# == 1 && $1 == --type ]] &&
    ! [[ $# == 2 && $1 == --timeout && $2 =~ ^[1-9][0-9]*$ ]]; then
  echo 'Usage: bench/eval.sh [--import std/path|evaluation] [--type | --timeout MS]' >&2
  exit 2
fi
exec bash "$(dirname -- "$0")/session-driver.sh" eval ${args[@]+"${args[@]}"}
