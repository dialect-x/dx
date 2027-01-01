#!/usr/bin/env bash
# Exercises a shared component across a managed upgrade and an offline project transfer.
set -EeuC -o pipefail
unset CDPATH
trap 'echo "Deployment check failed at line $LINENO (status $?)." >&2' ERR
tests=$(cd -- "$(dirname -- "$0")" && pwd)
source "$tests/release-loop.sh"
triple=x86_64-unknown-linux-gnu
providers=(types leaf top other)
selection=(--feature component-model --provider-dependency remote
  --provider-target remote chain --grant top --grant other --grant leaf)
compose=(--workspace .. --target chain --compose-providers linux-x86-64 "$triple" release "${selection[@]}")
inspect=(--workspace .. --json --target chain --resolve linux-x86-64 component "${selection[@]}"
  --artifacts "$triple" release --composition-plan)

prepare() (
  mkdir "$1"
  cd "$1"
  # Run in a fresh installation with no native file host or C SDK.
  dx build "$tests/fixtures/provider-chain.dx" -o prepare.wasm
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir . prepare.wasm pinned
  git init -q --template= remote
  git -C remote add .
  git -C remote -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
    -c core.hooksPath=/dev/null commit -qm chain
  local revision id dir
  revision=$(git -C remote rev-parse HEAD)
  cat > app/lib.dx <<DX
(library "chain"
  (target chain (component "src/answer.dx") (world "demo:chain/guest@1.0.0"))
  (depend remote (git "../remote" "$revision")))
DX
  expect "leaf-library $revision" dx fetch --workspace . app
  mv remote offline
  cp app/dx.lock original.lock
  cd app
  for id in "${providers[@]}"; do
    dir=$id-provider
    if [[ $id == types ]]; then dir=type-provider; fi
    wasm-tools component embed --world "$dir" wit "../$dir/code.wat" |
      wasm-tools component new - -o "../$dir/code.wasm"
    dx build --workspace .. --publish-pinned-provider remote chain "$triple" release "$id" "../$dir/artifacts.json"
  done
  dx build --workspace .. --publish-pinned-provider remote chain "$triple" debug leaf ../leaf-provider/debug.json
  dx deps "${inspect[@]}" > ../original.json
  dx build "${compose[@]}" --verify-plan ../original.json -o ../original.wasm
  expect 85 wasmtime run --invoke 'answer()' ../original.wasm
  cmp dx.lock ../original.lock
)

# Confirms a rejected import or plan preserves the installed generations and previous build.
reject() {
  local message=$1
  shift
  expect_status 1 dx build "$@" >| rejected.out 2>| rejected.err
  [[ ! -s rejected.out ]] || exit 1
  grep -Fq "$message" rejected.err
  cmp previous answer.wasm
  cmp ../original.lock dx.lock
  dx deps "${inspect[@]}" | cmp - ../received.json
}

transfer() (
  cd "$1"
  local id profile source file other removed
  removed=$(mktemp -d ../retired.XXXXXXXX)
  mkdir blocked 'second guest'
  printf '%s\n' '#!/bin/sh' 'echo git >> "${0%/*}/calls"' 'exit 92' > blocked/git
  chmod +x blocked/git
  export PATH="$PWD/blocked:$PATH"
  cp -R app/{lib.dx,dx.lock,src,wit,offset.dx} 'second guest/'
  dx fetch --workspace . --locked --export snapshots app > pins
  dx fetch --workspace . --locked --from snapshots 'second guest' | cmp - pins
  mv snapshots offline *-provider "$removed/"
  cd app
  dx deps "${inspect[@]}" | cmp - ../original.json
  # Check both published builds before deciding which files to transfer.
  for profile in release debug; do
    dx build --workspace .. --export-pinned-provider remote chain "$triple" "$profile" leaf "../$profile" --inventory-only
    [[ -f ../$profile/artifacts.json && ! -e ../$profile/builds ]] || exit 1
  done
  cd '../second guest'
  local review=(--workspace .. --json --provider-variants remote chain leaf
    --select "$triple" release --select "$triple" debug)
  dx deps "${review[@]}" ../debug/artifacts.json ../release/artifacts.json > choice
  [[ $(<choice) == *'"inventory":"../release/artifacts.json"'*'"inventory":"../debug/artifacts.json"'* ]] || exit 1
  expect_status 1 dx deps "${review[@]}" ../release/artifacts.json ../release/artifacts.json > ambiguous.out 2> ambiguous.err
  printf '%s\n' "Multiple provider inventories for $triple release" "No provider inventory for $triple debug" |
    cmp - ambiguous.err
  [[ ! -s ambiguous.out && ! -e _build/dx-provider-artifacts ]] || exit 1
  cmp ../original.lock dx.lock
  cd ../app
  local send=(--workspace .. --export-pinned-provider remote chain "$triple" release)
  # Even an extra newline changes the reviewed bytes.
  { cat ../release/artifacts.json; printf '\n'; } > altered.json
  expect_status 1 dx build "${send[@]}" leaf ../leaf --verify-inventory altered.json > stale.out 2> stale.err
  grep -Fq 'Provider delivery differs from the reviewed inventory' stale.err
  [[ ! -s stale.out && ! -e ../leaf ]] || exit 1
  dx build "${send[@]}" leaf ../leaf --verify-inventory ../release/artifacts.json
  for id in "${providers[@]}"; do
    [[ $id != leaf ]] || continue
    dx build "${send[@]}" "$id" "../$id"
  done
  cd '../second guest'
  local receive=(--workspace .. --import-pinned-provider remote chain)
  source=../leaf/artifacts.json
  dx build "${receive[@]}" "$triple" release leaf "$source" --verify-inventory ../release/artifacts.json
  for id in "${providers[@]}"; do
    [[ $id != leaf ]] || continue
    dx build "${receive[@]}" "$triple" release "$id" "../$id/artifacts.json"
  done
  dx deps "${inspect[@]}" > ../received.json
  echo "Retain this output on failure" > previous
  cp previous answer.wasm
  reject 'Expected a separate copy of the reviewed provider inventory' "${receive[@]}" "$triple" release leaf "$source" \
    --verify-inventory "$source"
  reject 'Provider delivery differs from the reviewed inventory' "${receive[@]}" "$triple" release leaf "$source" \
    --verify-inventory ../debug/artifacts.json
  local wrong='Provider inventory does not match the planned destination'
  reject "$wrong" "${receive[@]}" "$triple" debug leaf "$source"
  reject "$wrong" "${receive[@]}" x86_64-unknown-linux-musl release leaf "$source"
  local files=(../leaf/builds/*/code.wasm ../top/builds/*/code.wasm)
  [[ ${#files[@]} == 2 ]] || exit 1
  file=${files[0]}
  other=${files[1]}
  cp "$file" ../saved
  cp "$other" "$file"
  reject 'Published provider artifact digest mismatch' "${receive[@]}" "$triple" release leaf "$source" \
    --verify-inventory ../release/artifacts.json
  cp ../saved "$file"
  printf x >> "$file"
  reject 'Published provider artifact digest mismatch' "${receive[@]}" "$triple" release leaf "$source"
  cp ../saved "$file"
  reject 'Composition plan differs from the verified deployment' "${compose[@]}" --verify-plan ../original.json -o answer.wasm
  cd ../app
  cmp ../original.lock dx.lock
  expect 85 dx run "${compose[@]}" --verify-plan ../original.json --invoke 'answer()'
  cd ..
  mv app types leaf top other saved "$removed/"
  dx deps --compare-plan original.json received.json > changes
  # Compare the four files, seven edges, guest source and its two imports.
  cut -d' ' -f1,2 changes > fields
  {
    printf 'path "/artifacts/%s/files/0/path"\n' 0 1 2 3
    printf 'path "/composition/edges/%s/artifact"\n' 0 1 2 3 4 5 6
    printf 'path "/entry"\n'
    printf 'path "/imports/%s/path"\n' 0 1
  } | cmp - fields
  cd 'second guest'
  dx build "${compose[@]}" --verify-plan ../received.json -o answer.wasm
  cmp answer.wasm ../original.wasm
  expect 85 wasmtime run --invoke 'answer()' answer.wasm
  cmp dx.lock ../original.lock
  [[ ! -e ../blocked/calls ]] || exit 1
  echo 'Verified offline composition with a shared provider in two projects'
)

case ${1-} in
  prepare) prepare "$2" ;;
  transfer) transfer "$2" ;;
  *) exit 2 ;;
esac
