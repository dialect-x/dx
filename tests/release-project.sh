#!/usr/bin/env bash
set -EeuC -o pipefail
unset CDPATH
trap 'echo "Packaged project check failed at ${BASH_SOURCE[0]}:$LINENO (status $?) while running $BASH_COMMAND" >&2' ERR
tests=$(cd -- "$(dirname -- "$0")" && pwd)
# Parallel release checks unpack a separate bundle for the cache and suite tests.
part=all
case ${1-} in
  --cache-tests) part=cache; shift ;;
  --project) part=project; shift ;;
esac
release=$(cd -- "$1" && pwd)
source "$tests/../tools/scratch.sh"
work=$(scratch_directory release-project)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/installed tools" "$work/project" "$work/home"
tar -xzf "$release/dx-tools.tar.gz" -C "$work/installed tools"
bundle="$work/installed tools/dx-tools"
cmp "$release/dx.wasm" "$bundle/lib/dx.wasm"
portable=false
if [[ $OSTYPE == darwin* || ( $OSTYPE == linux* &&
    ( $HOSTTYPE == x86_64 || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]]; then
  portable=true
  mkdir "$work/no-node"
  : > "$work/no-node/calls"
  cat > "$work/no-node/node" <<'BLOCK'
#!/bin/sh
echo "Unexpected invocation: $0 ${1-}" >> "${0%/*}/calls"
exit 42
BLOCK
  chmod +x "$work/no-node/node"
  ln -s node "$work/no-node/npm"
  ln -s node "$work/no-node/npx"
  export PATH="$work/no-node:$PATH"
fi
if [[ $part != cache ]]; then
  # Compare a pristine archive before any command creates its own cache.
  bash "$tests/../tools/bootstrap.sh" --check-package "$bundle" "$release/dx.wasm"
  bash "$tests/offline-help.sh" --package "$bundle" "${@:2}"
  bash "$tests/commands/doctor.sh" --package "$bundle"
  if "$portable"; then bash "$tests/portable-check.sh" "$bundle"; fi
fi
if "$portable" && [[ $part != project ]]; then
  bash "$tests/portable-cache.sh" "$bundle" "${@:2}"
  bash "$tests/portable-suite.sh" "$bundle"
  bash "$tests/commands/lint-changed.sh" --package "$bundle"
  bash "$tests/commands/test-changed.sh" --package "$bundle"
  bash "$tests/commands/test-inline.sh" --package "$bundle"
  bash "$tests/commands/test-watch.sh" --package "$bundle"
  bash "$tests/portable-test.sh" "$bundle"
fi
if "$portable" && [[ $part != cache ]]; then
  bash "$tests/markdown-discovery.sh" "$bundle"
  bash "$tests/markdown-input.sh" "$bundle"
  bash "$tests/guest-output.sh" "$bundle" "$work/guest-output"
fi
[[ ! -e $bundle/_build && ! -e $bundle/.local && ! -e $bundle/compiler/lookup.dx && ! -e $bundle/tools/bootstrap.sh ]] || exit 1
check_no_node() {
  if [[ -s $work/no-node/calls ]]; then
    cat "$work/no-node/calls" >&2
    exit 1
  fi
}
if [[ $part == cache ]]; then check_no_node; exit 0; fi
# Exercise the installed bundle’s own cache even when the caller redirects builds.
unset DX_COMPILER DX_CACHE_DIR
export WASMTIME_C_API=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
export HOME="$work/home" PATH="$bundle:$PATH"
cd "$work/project"
[[ $(command -v dx) == "$bundle/dx" ]] || exit 1
source "$tests/release-loop.sh"
# Upgrade a module with only the installed tools and consume its public entry.
check_export_migration() (
  mkdir "$work/migration"
  cd "$work/migration"
  local notes=$tests/../releases/v0.26.0.md
  release_example "$notes" lisp > answer.dx
  dx run "$bundle/tools/migrate-exports.dx" < answer.dx > answer-new.dx
  dx check answer-new.dx
  release_example "$notes" dx | cmp - answer-new.dx
  mv answer-new.dx answer.dx
  printf '%s\n' '(import answer)' '(test "migrated" (= (answer/value) 42))' > consumer.test.dx
  dx test consumer.test.dx
  printf '%s\n' '(import answer)' '(fn leak [] i32/T (answer/detail))' > leak.dx
  expect_status 1 dx check leak.dx > rejected.out 2> rejected.err
  grep -Fq "unbound name 'answer/detail'" rejected.err
)
check_export_migration
if "$portable"; then
  # Call a function so Bash 3.2 stops the parent script if the subshell fails.
  check_portable_project() (
    work=$work/portable
    mkdir "$work"
    expect 'Source maps match the emitted commands and modules' bash "$tests/commands/source-map.sh" "$bundle"
    expect 'Mapped traps match disassembled instruction offsets' bash "$tests/commands/arithmetic-map.sh" "$bundle"
    check_mapping_example "$bundle/lib/dx.wasm"
    check_archive_example "$bundle/lib/dx.wasm"
    check_filter_examples
    check_extension_example "${1-}"
    bash "$tests/commands/component-contract.sh" "$bundle/dx" --installed
    bash "$tests/commands/component-records.sh" "$bundle/dx"
    bash "$tests/commands/component-choices.sh" "$bundle/dx"
    bash "$tests/commands/component-model.sh" "$bundle/dx"
    bash "$tests/commands/component-review.sh" "$bundle/dx"
    check_custom_build "$bundle/lib/dx.wasm"
    check_portable_example
    check_nested_library dx
    bash "$tests/commands/new-project.sh" --package "$bundle"
    bash "$tests/commands/eval-prompt.sh" --package "$bundle"
    check_evaluation "$bundle/lib/dx.wasm"
    check_git_fetch "$bundle/lib/dx.wasm"
    check_package_review
    check_component_target "$bundle/lib/dx.wasm"
  )
  check_portable_project "${2-}"
fi
check_component_example
check_reader_example
check_effect_example
check_package_example "$release/dx.wasm"
check_interval_example "$release/dx.wasm"
check_script_example
check_factory_example
check_outbox_example
check_order_example
release_project
expect 'two words' ./greet 'two words'
expect --help ./greet --help
expect --version ./greet --version
dx check main.dx
# Check an unsaved revision under the original entry name and return to disk.
expect $'{"ok":true}\n{"ok":true,"type":"(-> i32/T)"}\n{"ok":true}' dx check --stdio main.dx <<'DX'
check-source "(import answer)\n(fn other [] i32/T (answer/value))"
check-source "(import answer)\n(fn other [] i32/T (answer/value))" type 2 5
check
DX
expect '{"ok":true,"source":"(fn f [(n i32/T)] i32/T n)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [(x i32/T)] i32/T x)" rename --offset 8 n
DX
expect '{"ok":true,"source":"(fn f [] i32/T 42)"}' dx check --stdio main.dx <<'DX'
check-source "(fn f [] i32/T true)" patch (replace (atom true) 42)
DX
check_pipeline general
check_resident_replies
printf '%s\n' build build | expect $'{"ok":true}\n{"ok":true}' dx build --module --stdio answer.dx
expect 42 wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --invoke value answer.wasm
# Default recovery runs the bundled reader while a selected compiler needs its source.
mv "$bundle/tools/recover.dx" "$work/recover.dx"
dx recover answer.wasm value > recovered.dx
expect_status 1 dx recover --compiler "$bundle/lib/dx.wasm" answer.wasm value > selected.out 2> selected.err
[[ ! -s selected.out ]] || exit 1
grep -Fxq 'recover.dx: not found' selected.err
expect_status 1 env DX_COMPILER="$bundle/lib/dx.wasm" dx recover answer.wasm value > environment.out 2> environment.err
cmp selected.out environment.out
cmp selected.err environment.err
mv "$work/recover.dx" "$bundle/tools/recover.dx"
# A missing reader can still be rebuilt with the installed compiler.
mv "$bundle/lib/recover.wasm" "$work/recover.wasm"
dx recover - value < answer.wasm | cmp - recovered.dx
mv "$work/recover.wasm" "$bundle/lib/recover.wasm"
dx build --module recovered.dx
cmp answer.wasm recovered.wasm
bash "$tests/scalar-stdin.sh" "$bundle"
expect $'ok answer.test.dx · answer\n1 passed, 0 failed, 0 file errors' dx test
expect 42 dx run main.dx
expect main.dx dx search -l 'answer/value' main.dx
expect 'answer.dx:2:1: (export/fn value [] i32/T (+ 40 2))' dx select '(form export/fn value)' answer.dx
dx build main.dx -o main.wasm
expect 42 wasmtime main.wasm
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then [[ -d $bundle/_build ]]; fi
if [[ -d $bundle/_build ]]; then rm -r -- "$bundle/_build"; fi
cmp "$release/dx.wasm" "$bundle/lib/dx.wasm"
expect 42 dx run main.dx
if [[ ${2-} == --native ]]; then
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
    bash "$bundle/tools/build-host.sh"
    # Native installation must reuse the shipped Wasm even with no writable engine cache.
    mkdir "$work/no-engine"
    cat > "$work/no-engine/wasmtime" <<'BLOCK'
#!/bin/sh
echo "$*" >> "${0%/*}/calls"
exit 42
BLOCK
    chmod +x "$work/no-engine/wasmtime"
    for helper in test-files test-output test-record; do
      ln "$bundle/lib/$helper.wasm" "$work/$helper.wasm"
    done
    PATH="$work/no-engine:$PATH" bash "$bundle/tools/test-host.sh" --install
    [[ ! -e $work/no-engine/calls ]] || false
    for helper in test-files test-output test-record; do
      [[ $bundle/lib/$helper.wasm -ef $work/$helper.wasm ]] || false
    done
    bash "$tests/markdown-discovery.sh" "$bundle"
    bash "$tests/markdown-input.sh" "$bundle"
    (
      # Keep the earlier general runner from warming any dX command or tool cache.
      export PATH="$work/no-node:$PATH" DX_CACHE_DIR="$work/native cache"
      if (( BASH_VERSINFO >= 5 )); then
        bash "$tests/guest-output.sh" "$bundle" "$work/guest-output" --compare
      fi
      check_effect_clock --native
      check_release_loop "$bundle/lib/dx.wasm"
      check_native_package "$bundle/lib/dx.wasm"
    )
  elif [[ $HOSTTYPE == arm64 || $HOSTTYPE == aarch64 ]]; then
    bash "$bundle/tools/build-host.sh"
    CC=false WASMTIME_C_API="$work/missing-sdk" expect 42 dx run --read-dir "$PWD" main.dx
  fi
  check_service_package
  bash "$tests/commands/service.sh" --native "$bundle/dx"
  dx build main.dx --format native -o main
  PATH='' expect 42 ./main
fi
check_no_node
echo 'Packaged dX passed external project and cache reset checks'
