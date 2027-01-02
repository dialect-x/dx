#!/usr/bin/env bash
# Records the private tools after installation and checks their contents before reuse.
set -euCo pipefail
unset CDPATH
export LC_ALL=C
cd -P -- "$(dirname -- "$0")/../lib"

case $(uname -s) in
  Linux) checksum=(sha256sum) ;;
  Darwin) checksum=(shasum -a 256) ;;
  *) exit 1 ;;
esac

executables=(managed/bin/wasmtime)
files=(managed/mode)
case $(<managed/mode) in
  runtime) ;;
  native)
    executables+=(managed/bin/wasm-tools)
    [[ -f managed/sdk/include/wasmtime.h && -f managed/sdk/lib/libwasmtime.a ]] || exit 1
    # Capture the pipeline status before hashing the entire SDK in one process.
    sdk_files=$(find managed/sdk \( -type f -o -type l \) -print | sort) || exit 1
    while IFS= read -r file; do files+=("$file"); done <<< "$sdk_files"

    # All script entry points share one executable and only Linux amd64 retains the compiler host.
    runners=(clock-process-host read-host write-host tcp-host)
    case "$(uname -s) $(uname -m)" in
      'Linux x86_64') dir=.; runners+=(clock-host build-host); executables+=(test-host) ;;
      'Linux aarch64'|'Linux arm64') dir=linux-arm64 ;;
      'Darwin arm64') dir=darwin-arm64 ;;
      *) exit 1 ;;
    esac
    executables+=("$dir/process-host")
    for runner in "${runners[@]}"; do
      [[ ! -L $dir/$runner && $dir/$runner -ef $dir/process-host ]] || exit 1
    done ;;
  *) exit 1 ;;
esac
for file in "${executables[@]}"; do [[ -x $file ]] || exit 1; done
files+=("${executables[@]}")
for file in "${files[@]}"; do [[ -f $file && ! -L $file ]] || exit 1; done
case ${1-} in
  --check) "${checksum[@]}" "${files[@]}" | cmp -s - managed/files.sha256 ;;
  '') "${checksum[@]}" "${files[@]}" ;;
  *) exit 2 ;;
esac
