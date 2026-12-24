#!/usr/bin/env bash
# Starts the resident evaluator only when the fresh process measurements finish.
set -euCo pipefail
args=("$@")
if [[ ${1-} == --import && ${2-} == std/path ]]; then shift 2; fi
if ! (( $# == 0 )) && ! [[ $# == 1 && $1 == --type ]] &&
    ! [[ $# == 2 && $1 == --timeout && $2 =~ ^[1-9][0-9]*$ ]]; then
  echo 'Usage: bench/eval.sh [--import std/path] [--type | --timeout MS]' >&2
  exit 2
fi
exec bash "$(dirname -- "$0")/session-driver.sh" eval "${args[@]}"
