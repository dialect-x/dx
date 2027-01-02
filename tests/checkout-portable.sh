#!/usr/bin/env bash
# Exercises checkout selection and bootstrap caching without the JavaScript fallback.
set -euCo pipefail
[[ ( $# == 2 && $1 == --compiler ) || ${1-} == --test ]] || exit 2
[[ $OSTYPE == darwin* || ( $OSTYPE == linux* && $BASH_VERSINFO -ge 5 &&
    ( $HOSTTYPE == x86_64 || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]] || exit 0
source "$PWD/tests/release-loop.sh"
scratch=$(mktemp -d "${TMPDIR:-/tmp}/dx-checkout-portable.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
# Exercise the logical names a shell on macOS can inherit through /var.
mkdir "$scratch/physical"
ln -s physical "$scratch/linked"
work=$scratch/linked
mkdir "$work"/{bin,blocked,scratch}
unset DX_COMPILER DX_REPORTER_BUILDS DX_SUITE_TRACE DX_QUERY_BUILDS
export TMPDIR=$work/scratch DX_CACHE_DIR="$work/shared cache" PATH="$work/bin:$PATH"
export DX_UNEXPECTED=$work/unexpected
for file in bin/node bin/npm bin/npx blocked/wasmtime; do
  printf '%s\n' '#!/bin/sh' 'echo "$0" >> "$DX_UNEXPECTED"' 'exit 91' > "$work/$file"
  chmod +x "$work/$file"
done
# Run discovery in the caller's checkout with the same blocker as the edited copy.
if [[ $1 == --test ]]; then
  shift
  ./dx test "$@"
  [[ ! -e $work/unexpected ]] || exit 1
  exit 0
fi
checkout=$work/'source checkout'
mkdir "$checkout" "$checkout/lib" "$work/project"
cp -- "$2" "$checkout/lib/dx.wasm"
cp -R -- dx compiler std tools "$checkout/"
cd "$checkout"
plain=$work/plain.wasm
tools/bootstrap.sh --command "$plain" lib/dx.wasm
cached() {
  tools/bootstrap.sh --cached-command "$work/$1.wasm" lib/dx.wasm
  cmp "$plain" "$work/$1.wasm"
}
cached initial
cache=$DX_CACHE_DIR/dx-checkout-v1
set -- "$cache"/*.wasm
[[ $# == 1 && -f $1 ]] || exit 1
# Keep the cache key used when the seed and sources shared a parent directory.
cp -p lib/dx.wasm "$work/seed.wasm"
if type -P sha256sum >/dev/null; then sum=(sha256sum)
else sum=(shasum -a 256)
fi
original_key=$(
  export LC_ALL=C
  "${sum[@]}" ../seed.wasm compiler/*.dx std/*.dx | "${sum[@]}"
)
[[ $1 == "$cache/${original_key%% *}.wasm" ]] || exit 1
# A checksum process can write the expected bytes before reporting a failure.
# The launcher must then try a private build even if the record matches.
export DX_REAL_SHA256SUM
DX_REAL_SHA256SUM=$(type -P sha256sum || :)
cat > "$work/blocked/sha256sum" <<'SH'
#!/bin/bash
set -eu
if [[ -n $DX_REAL_SHA256SUM ]]; then "$DX_REAL_SHA256SUM" "$@"
else shasum -a 256 "$@"
fi
for name; do
  if [[ $name == "$DX_FAIL_GROUP"/*.dx ]]; then exit 92; fi
done
SH
chmod +x "$work/blocked/sha256sum"
for group in compiler std; do
  if PATH="$work/blocked:$PATH" DX_FAIL_GROUP=$group DX_UNEXPECTED="$work/$group.rebuild" \
      tools/bootstrap.sh --cached-command "$work/partial.wasm" lib/dx.wasm; then exit 1; fi
  [[ ! -e $work/partial.wasm && $(<"$work/$group.rebuild") == "$work/blocked/wasmtime" ]] || exit 1
done
rm "$work/blocked/sha256sum"
# A hit must not copy the seed or the sources and a miss must key the exact build inputs.
export DX_COPY
DX_COPY=$(type -P cp)
cat > "$work/bin/cp" <<'SH'
#!/bin/bash
set -eu
for arg; do
  if [[ $arg == */seed.wasm && -n ${DX_FORBID_SEED_COPY-} ]]; then exit 93; fi
  if [[ $arg == */compiler/*.dx ]]; then
    probe=${arg%/*}/cache-probe.dx
    [[ -f $probe && $(<"$probe") == '; Before the edit.' ]] || exit 92
    printf '; After the edit.\n' > "$probe"
    break
  fi
done
exec "$DX_COPY" "$@"
SH
chmod +x "$work/bin/cp"
PATH="$work/blocked:$PATH" DX_FORBID_SEED_COPY=1 cached warm
probe=$checkout/compiler/cache-probe.dx
printf '; Before the edit.\n' > "$probe"
cached changed
grep -Fxq '; After the edit.' "$probe"
PATH="$work/blocked:$PATH" cached edited
rm "$probe" "$work/bin/cp"
# A restored copy cannot alias the persistent cache or the next caller's output.
[[ ! $1 -ef $work/warm.wasm ]] || exit 1
printf 'damaged' >| "$1"
cached repaired
cmp "$1" "$plain"
printf 'wrong\n' >| "${1%.wasm}.sha256"
cached checked
PATH="$work/blocked:$PATH" cached verified
# A cached compiler cannot stand in for another seed with the same path, size and timestamp.
printf 'bad!' | dd of=lib/dx.wasm conv=notrunc 2>/dev/null
touch -r "$work/seed.wasm" lib/dx.wasm
if tools/bootstrap.sh --cached-command "$work/invalid.wasm" lib/dx.wasm > "$work/seed.log" 2>&1; then exit 1; fi
[[ ! -e $work/invalid.wasm && -s $work/seed.log ]] || exit 1
cp -p "$work/seed.wasm" lib/dx.wasm
PATH="$work/blocked:$PATH" cached original-seed
DX_CACHE_DIR="$work/initial.wasm/unavailable" cached private
[[ ! -e $work/unexpected ]] || exit 1
compiler=$checkout/lib/dx.wasm
dx=$checkout/dx
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > "$work/project/main.dx"
"$dx" build --module compiler/adapter.dx -o "$work/adapter.wasm"
tools/bootstrap.sh --module "$work/reference.wasm" "$plain"
cmp "$work/reference.wasm" "$work/adapter.wasm"
verified="$work/verified build"
tools/bootstrap.sh "$verified" lib/dx.wasm
# The seed can emit different bytes until the checkout compiler rebuilds itself.
"$dx" build compiler/lookup.dx -o "$work/command.wasm"
cmp "$work/command.wasm" "$verified/dx.wasm"
cmp "$work/adapter.wasm" "$verified/adapter.wasm"
if tools/bootstrap.sh "$verified" lib/dx.wasm > "$work/out" 2> "$work/error"; then exit 1; fi
grep -Fq "Output already exists: $verified" "$work/error"
[[ ! -e $verified/output && -f $verified/bootstrap.wasm ]] || exit 1
cd "$work/project"
"$dx" check main.dx
"$dx" check --workspace "$PWD" "$PWD/main.dx"
"$dx" build main.dx -o main.wasm
[[ $("$dx" run main.dx) == 42 ]] || exit 1
"$dx" build --source-map main.dx -o mapped.wasm
[[ -s mapped.wasm.map && $("$dx" run --source-map main.dx) == 42 ]] || exit 1
"$dx" build --compiler "$plain" main.dx -o explicit.wasm
cmp main.wasm explicit.wasm
[[ $("$dx" check --stdio main.dx <<<check) == '{"ok":true}' ]] || exit 1
[[ $("$dx" build --stdio main.dx -o session.wasm <<<build) == '{"ok":true}' ]] || exit 1
cmp main.wasm session.wasm
# A checkout copied from Linux amd64 can contain executables that cannot run on either ARM platform.
check_copied_hosts() (
  # Keep the first reporter build below observable even after testing a draft.
  export DX_CACHE_DIR="$work/copied cache"
  if [[ $OSTYPE == linux* ]]; then export HOSTTYPE=aarch64; fi
  for host in build-host test-host read-host; do cp "$work/bin/node" "$checkout/lib/$host"; done
  mkdir "$work/copied"
  cd "$work/copied"
  printf '%s\n' '(import price)' '(export/fn total [] i32/T (price/value))' >cart.dx
  draft='-import "price.dx" "(export/fn value [] i32/T 43)"'
  [[ $("$dx" check --stdio cart.dx <<<"check$draft") == '{"ok":true}' ]] || exit 1
  [[ $("$dx" build --module --stdio cart.dx -o cart.wasm <<<"build$draft") == '{"ok":true}' ]] || exit 1
  [[ $(wasmtime run --invoke total cart.wasm 2>cart.err) == 43 ]] || exit 1
  printf '%s\n' '(export/fn value [] i32/T (compile (+ 40 3)))' >draft.dx
  "$dx" build --module --stdin-import price.dx cart.dx -o single.wasm <draft.dx
  cmp cart.wasm single.wasm
  printf '%s\n' '(import price)' '(test "fee" (= (price/value) 43))' >amount.test.dx
  "$dx" test --stdin-import price.dx amount.test.dx <draft.dx >result
  grep -Fxq '1 passed, 0 failed, 0 file errors' result
  "$dx" test --stdin-import price.dx . <draft.dx >from-directory
  cmp result from-directory
  [[ ! -e price.dx ]] || exit 1
  cp draft.dx price.dx
  [[ $("$dx" test --list .) == 'amount.test.dx:2:13 fee' ]] || exit 1
  [[ $("$dx" eval --stdio <<<42) == '{"ok":true,"type":"i32/T","value":"42"}' ]] || exit 1
  printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println (compile (+ 40 2))))' >main.dx
  [[ $("$dx" run main.dx) == 42 && $("$dx" run --source-map main.dx) == 42 ]] || exit 1
  printf '%s\n' '(import std/clock)' '(fn main [] unit/T (let _ (clock/now) ()))' >clock.dx
  status=0
  WASMTIME_C_API=$work/missing-sdk "$dx" run --allow-clock --read-dir . clock.dx >out 2>error || status=$?
  [[ $status == 2 && ! -s out && $(<error) == 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' ]] || exit 1
  [[ ! -e $DX_UNEXPECTED ]] || exit 1
  rm "$checkout/lib/"{build-host,test-host,read-host}
)
check_copied_hosts
if type -P sha256sum >/dev/null && type -P wasm-tools >/dev/null; then
  # Bash 3.2 can ignore the exit status of a bare subshell under set -e.
  check_file_proofs() (
    # Exercise a moving private compiler on macOS and explicit selections on Linux ARM64.
    if [[ $OSTYPE == linux* ]]; then export HOSTTYPE=aarch64 DX_COMPILER=$plain; fi
    mkdir 'file proofs'
    cd -P 'file proofs'
    export DX_CACHE_DIR="$work/file cache"
    printf '%s\n' '(export/fn answer [] i32/T 42)' >value.dx
    printf '%s\n' '(import value)' '(import std/cli)' '(fn main [] unit/T (cli/println (value/answer)))' >client.dx
    "$dx" check client.dx
    "$dx" build client.dx -o first.wasm
    "$dx" build --module value.dx -o value.wasm
    PATH="$work/blocked:$PATH" "$dx" check --compiler "$plain" client.dx
    PATH="$work/blocked:$PATH" "$dx" build client.dx -o second.wasm
    PATH="$work/blocked:$PATH" "$dx" build --compiler "$plain" --module value.dx -o second-module.wasm
    cmp first.wasm second.wasm
    cmp value.wasm second-module.wasm
    set -- "$DX_CACHE_DIR/dx-run-v1/"*.wasm
    [[ $# == 1 && -f $1 ]] || exit 1
    printf damaged >|"$1"
    "$dx" build --compiler "$plain" client.dx -o restored.wasm
    cmp first.wasm restored.wasm
    cp -p value.dx saved
    printf '%s\n' '(export/fn answer [] i32/T 43)' >|value.dx
    touch -r saved value.dx
    expect 43 "$dx" run --compiler "$plain" client.dx

    # A cached command that reads the clock still needs its grant at execution.
    printf '%s\n' '(import std/clock)' '(fn main [] unit/T (do (clock/now) ()))' >timed.dx
    "$dx" build --compiler "$plain" timed.dx -o timed.wasm
    PATH="$work/blocked:$PATH" "$dx" build timed.dx -o second-timed.wasm
    cmp timed.wasm second-timed.wasm
    expect_status 1 env PATH="$work/blocked:$PATH" "$dx" run timed.dx 2>denied
    grep -Fxq 'Monotonic clock access requires --allow-clock' denied
    "$dx" run --allow-clock timed.dx
    [[ ! -e $work/unexpected ]] || exit 1
  )
  check_file_proofs
fi
if [[ $OSTYPE == linux* ]]; then
  # Check a cold explicit selection on ARM64 and verify its inputs without restarting Wasmtime.
  HOSTTYPE=aarch64 DX_CACHE_DIR="$work/selected" "$dx" check --compiler "$plain" main.dx
  HOSTTYPE=aarch64 DX_CACHE_DIR="$work/selected" PATH="$work/blocked:$PATH" "$dx" check --compiler "$plain" main.dx

  # Only the x86-64 runtime can exercise both stack switching settings.
  export DX_ENGINE DX_FEATURES=$work/features
  DX_ENGINE=$(type -P wasmtime)
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/bash
if [[ -n ${DX_PROOF_READERS-} ]]; then
  case " $* " in
    *' --check-library '*) echo check >> "$DX_PROOF_READERS" ;;
    *' --load-run '*) echo run >> "$DX_PROOF_READERS" ;;
    *' --entry client.dx '*) echo compiler >> "$DX_PROOF_READERS" ;;
  esac
fi
if [[ $1 == run && $2 == -W && $3 == *shared-memory=y* ]]; then
  printf '%s\n' "$3" > "$DX_FEATURES"
fi
exec "$DX_ENGINE" "$@"
SH
  chmod +x "$work/bin/wasmtime"
  # A compiler selected by path can share the run record with a plain Wasm build.
  check_selected_package() (
    export DX_CACHE_DIR="$work/selected project"
    local chosen="$work/compiler copy.wasm"
    cp "$plain" "$chosen"
    printf '\000\002\001a' >>"$chosen"
    : >| "$DX_PROOF_READERS"
    "$dx" build --compiler "$chosen" client.dx -o selected.wasm
    expect 43 wasmtime run selected.wasm
    DX_COMPILER="$chosen" expect 43 "$dx" run client.dx
    [[ $(<"$DX_PROOF_READERS") == $'compiler\nrun' ]] || { cat "$DX_PROOF_READERS" >&2; exit 1; }

    # Replace one custom section without changing the path, size or timestamp.
    cp "$plain" "$chosen.next"
    printf '\000\002\001b' >>"$chosen.next"
    touch -r "$chosen" "$chosen.next"
    mv -f "$chosen.next" "$chosen"
    : >| "$DX_PROOF_READERS"
    DX_COMPILER="$chosen" expect 43 "$dx" run client.dx
    "$dx" build --compiler "$chosen" client.dx -o repeated.wasm
    cmp selected.wasm repeated.wasm
    [[ $(<"$DX_PROOF_READERS") == $'compiler\nrun' ]] || { cat "$DX_PROOF_READERS" >&2; exit 1; }

    # A change at the same path and timestamp still invalidates the dependency proof.
    cp -p value.dx prior.dx
    printf '%s\n' '(export/fn answer [] i32/T 44)' >|value.dx
    touch -r prior.dx value.dx
    : >| "$DX_PROOF_READERS"
    expect 44 "$dx" run --compiler "$chosen" client.dx
    DX_COMPILER="$chosen" expect 44 "$dx" run client.dx
    [[ $(<"$DX_PROOF_READERS") == $'run\ncompiler\nrun' ]] || { cat "$DX_PROOF_READERS" >&2; exit 1; }
    mv -f prior.dx value.dx
    DX_CACHE_DIR="$work/initial.wasm/unavailable" expect 43 "$dx" run --compiler "$chosen" client.dx
    expect 43 "$dx" run --compiler "$chosen" client.dx
    printf '%s\n' 'broken' >dx.lock
    expect_status 1 "$dx" run --compiler "$chosen" client.dx 2>selected.err
    grep -Fq dx.lock selected.err
    rm dx.lock
  )
  # A Linux checkout can reuse package results with only the seed installed.
  check_package_proofs() (
    type -P sha256sum >/dev/null || exit 0
    mkdir 'seed project'
    cd 'seed project'
    printf '%s\n' '(library "answers" (expose client) (target answer (command "client.dx")))' >lib.dx
    printf '%s\n' '(import value)' '(import std/cli)' '(fn main [] unit/T (cli/println (value/answer)))' >client.dx
    printf '%s\n' '(export/fn answer [] i32/T 42)' >value.dx
    "$dx" check client.dx
    expect 42 "$dx" run client.dx
    export DX_PROOF_READERS=$work/readers
    "$dx" check client.dx
    "$dx" build client.dx -o client.wasm
    expect 42 wasmtime run client.wasm
    expect 42 "$dx" run client.dx
    # A grant switches to the embedded runner even when the command is cached.
    WASMTIME_C_API=$work/missing-sdk expect_status 2 "$dx" run --read-dir . client.dx 2>grant.err
    grep -Fxq 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' grant.err
    [[ $(<"$DX_PROOF_READERS") == $'check\nrun\nrun\nrun' ]] || exit 1
    # The target resolver must keep the selected compiler available for the same proof.
    : >| "$DX_PROOF_READERS"
    "$dx" build . -o chosen.wasm
    cmp client.wasm chosen.wasm
    expect 42 "$dx" run --target answer
    [[ $(<"$DX_PROOF_READERS") == $'run\nrun' ]] || { cat "$DX_PROOF_READERS" >&2; exit 1; }
    cp -p value.dx saved
    printf '%s\n' '(export/fn answer [] i32/T 43)' >|value.dx
    touch -r saved value.dx
    "$dx" check client.dx
    : >| "$DX_PROOF_READERS"
    "$dx" build --target answer -o client.wasm
    expect 43 wasmtime run client.wasm
    expect 43 "$dx" run client.dx
    [[ $(<"$DX_PROOF_READERS") == $'run\ncompiler\nrun' ]] || exit 1
    check_selected_package
    # The checkout can keep a private copy even if it cannot publish anything.
    DX_CACHE_DIR="$work/initial.wasm/unavailable" "$dx" check client.dx
    DX_CACHE_DIR="$work/initial.wasm/unavailable" expect 43 "$dx" run client.dx
    printf '%s\n' 'broken' >dx.lock
    expect_status 1 "$dx" check client.dx 2>check.err
    expect_status 1 "$dx" run client.dx 2>run.err
    grep -Fq dx.lock check.err
    cmp check.err run.err
  )
  check_package_proofs
  machines=(aarch64-unknown-linux-gnu arm64-apple-darwin24)
  if [[ $HOSTTYPE == x86_64 ]]; then machines+=(x86_64-pc-linux-gnu); fi
  for machine in "${machines[@]}"; do
    [[ $(MACHTYPE=$machine "$dx" run --compiler "$plain" main.dx) == 42 ]] || exit 1
    flags=,$(<"$DX_FEATURES"),
    [[ $flags == *,shared-memory=y,* ]] || exit 1
    if [[ $machine == x86_64-* ]]; then
      [[ $flags == *,stack-switching=y,* ]] || exit 1
    else
      [[ $flags != *,stack-switching=* ]] || exit 1
    fi
    rm "$DX_FEATURES"
  done
  rm "$work/bin/wasmtime"
fi
# A first import needs the checkout compiler before the macOS guard blocks rebuilds.
printf '%s\n' '(fn main [] unit/T (cli/println "hello"))' > missing-import
printf '%s\n' '(import std/cli)' '' | cat - missing-import > checked-import
check_import_preview() {
  DX_CACHE_DIR="$work/first import" "$dx" fix --import std/cli --stdin-file greeting.dx < missing-import | cmp - checked-import
  [[ ! -e greeting.dx ]] || exit 1
}
check_import_preview
# A checkout query may build its own tools after a build has primed the command cache.
printf '%s\n' '(export/fn answer [] i32/T 42)' > answer.dx
"$dx" build --module answer.dx -o answer.wasm
if [[ $OSTYPE == darwin* ]]; then
  export DX_ENGINE
  DX_ENGINE=$(type -P wasmtime)
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/bash
case " $* " in
  # Rebuilding with build-inputs is just as expensive as a plain build.
  *' --entry lookup.dx build'*|*' --entry compiler/lookup.dx build'*)
    echo 'Unexpected compiler rebuild' >> "$DX_UNEXPECTED"
    exit 91 ;;
  *' --entry search.dx build'*|*' --entry select.dx build'*|*' --entry recover.dx build'*|\
  *' --entry component-report.dx build'*)
    if [[ -n ${DX_QUERY_BUILDS-} ]]; then
      args=$*
      input=${args#* --entry }
      echo "${input%% *}" >> "$DX_QUERY_BUILDS"
    fi ;;
  *' --entry test-output.dx build'*)
    if [[ -n ${DX_REPORTER_BUILDS-} ]]; then echo build >> "$DX_REPORTER_BUILDS"; fi ;;
esac
if [[ -n ${DX_SUITE_TRACE-} ]]; then
  if [[ " $* " == *' --entry saved.test.dx '* && ( " $* " != *" -O gc-heap-initial-size=$DX_SUITE_HEAP "* ||
      " $* " != *' -C native-unwind-info=n '* ) ]]; then
    echo "Unexpected compiler options in $*" >> "$DX_SUITE_TRACE"
  fi
  if [[ " $* " == *' --invoke run case.wat '* && " $* " == *' native-unwind-info=n '* ]]; then
    echo "Unexpected compiler option during test execution in $*" >> "$DX_SUITE_TRACE"
  fi
  case " $* " in
    *' --entry test-wrapper.dx build'*|*' --entry test-output.dx build'*)
      echo "$*" >> "$DX_SUITE_TRACE.helpers" ;;
    *' --entry saved.test.dx '*'test-list '*) echo list >> "$DX_SUITE_TRACE" ;;
    *' --entry saved.test.dx '*'--test-block '*) echo compile >> "$DX_SUITE_TRACE" ;;
    *' --siblings '*) echo group >> "$DX_SUITE_TRACE" ;;
    *' --table --fences '*) echo fences >> "$DX_SUITE_TRACE" ;;
    *' --save-fences '*) echo save >> "$DX_SUITE_TRACE" ;;
    *' --table --proof '*) echo single >> "$DX_SUITE_TRACE" ;;
    *' wast '*'/case.wast '*)
      "$DX_ENGINE" "$@" || exit 1
      for script in "$@"; do
        if [[ $script == */case.wast ]]; then echo checked; fi
      done >> "$DX_SUITE_TRACE"
      exit 0 ;;
    *' --invoke run case.wat '*) echo run >> "$DX_SUITE_TRACE" ;;
  esac
fi
exec "$DX_ENGINE" "$@"
SH
  chmod +x "$work/bin/wasmtime"
  if type -P wasm-tools >/dev/null; then export DX_QUERY_BUILDS=$work/query-builds; fi
fi
[[ $("$dx" search -l answer answer.dx) == answer.dx ]] || exit 1
[[ $("$dx" type answer.dx 1 12) == '(-> i32/T)' ]] || exit 1
[[ $("$dx" select --forms '(form export/fn answer)' answer.dx) == '(export/fn answer [] i32/T 42)' ]] || exit 1
"$dx" recover answer.wasm > recovered.dx
grep -Fq '(export "answer"' recovered.dx
"$dx" select --check --write '(replace (atom 42) 43)' answer.dx > edit
grep -Fxq '(export/fn answer [] i32/T 43)' answer.dx
if [[ -n ${DX_QUERY_BUILDS-} ]]; then
  # Point the search hint at a different helper so the first proof reads the compiler and fails.
  # Retrying with the canonical key must still avoid a build.
  hints=$DX_CACHE_DIR/dx-run-v1
  read -r other _ < "$hints/select.dx.key"
  read -r _ search_path < "$hints/search.dx.key"
  printf '%s %s\n' "$other" "$search_path" >| "$hints/search.dx.key"
  [[ $("$dx" search -l answer answer.dx) == answer.dx ]] || exit 1
  "$dx" recover answer.wasm | cmp - recovered.dx
  printf '%s\n' search.dx select.dx recover.dx | cmp - "$DX_QUERY_BUILDS"
  # An imported source can change without a new length or timestamp.
  dependency=$checkout/tools/selector-command.dx
  cp -p "$dependency" saved-dependency
  sed 's/--check requires a patch/--check requires a PATCH/' saved-dependency >| "$dependency"
  touch -r saved-dependency "$dependency"
  expect_status 2 "$dx" select --check '(form export/fn answer)' answer.dx > invalid.out 2> invalid.err
  grep -Fq -- '--check requires a PATCH' invalid.err
  [[ ! -s invalid.out ]] || exit 1
  cp -p saved-dependency "$dependency"
  expect_status 2 "$dx" select --check '(form export/fn answer)' answer.dx >| invalid.out 2>| invalid.err
  grep -Fq -- '--check requires a patch' invalid.err
  printf '%s\n' search.dx select.dx recover.dx select.dx select.dx | cmp - "$DX_QUERY_BUILDS"
  # A custom section keeps the alternate compiler distinct even if the seed is current.
  mkdir "$work/index" "$work/index/wit"
  printf '%s\n' 'package dx:sample@0.1.0; world demo {}' > "$work/index/wit/demo.wit"
  cp "$plain" "$work/selected.wasm"
  printf '\000\001\000' >> "$work/selected.wasm"
  DX_QUERY_BUILDS=$work/component-builds
  "$dx" deps --json --wit "$work/index" > "$work/index.json"
  grep -Fq '"dx:sample/demo@0.1.0"' "$work/index.json"
  "$dx" deps --compiler "$work/selected.wasm" --json --wit "$work/index" | cmp - "$work/index.json"
  "$dx" deps --json --wit "$work/index" | cmp - "$work/index.json"
  "$dx" deps --compiler "$work/selected.wasm" --json --wit "$work/index" | cmp - "$work/index.json"
  printf '%s\n' component-report.dx component-report.dx | cmp - "$DX_QUERY_BUILDS"
  unset DX_QUERY_BUILDS
fi
# Repeat the preview with the compiler rebuild guard active on macOS.
check_import_preview
printf '%s\n' '(test "yes" (= (+ 40 2) 42))' > greet.test.dx
printf '%s\n' '# Hello' '' '```dx' '(test "doc" true)' '```' > guide.md
if [[ $OSTYPE == linux* ]]; then
  # A warm checkout can hide a Node fallback on the first listing or target lookup.
  expect 'greet.test.dx:1:13 yes' env HOSTTYPE=aarch64 DX_CACHE_DIR="$work/first listing" \
    "$dx" test --list greet.test.dx
  printf '%s\n' '(library "first" (target answer (command "main.dx")))' > lib.dx
  expect 'greet.test.dx:1:13 yes' env DX_CACHE_DIR="$work/first library listing" \
    "$dx" test --list greet.test.dx
  expect 42 env HOSTTYPE=aarch64 DX_CACHE_DIR="$work/first target" "$dx" run --target answer
  # An ARM64 report can still use a private compiler when the checkout cache is unavailable.
  "$dx" deps --compiler "$plain" --json > "$work/explicit-report"
  mkdir "$work/report-scratch"
  for directory in "$work/initial.wasm/unavailable" "$work/report-cache"; do
    HOSTTYPE=aarch64 DX_CACHE_DIR="$directory" TMPDIR="$work/report-scratch" \
      "$dx" deps --json >| "$work/automatic-report"
    cmp "$work/explicit-report" "$work/automatic-report"
  done
  rmdir "$work/report-scratch"
  rm lib.dx
fi
# On amd64, exercise ARM64 launcher selection before any of its helper caches are warm.
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  (
    export HOSTTYPE=aarch64 MACHTYPE=aarch64-unknown-linux-gnu DX_CACHE_DIR="$work/arm"
    "$dx" build --source-map main.dx -o arm.wasm
    [[ -s arm.wasm.map && $(wasmtime arm.wasm) == 42 ]] || exit 1
    expect $'ok greet.test.dx · yes\n1 passed, 0 failed, 0 file errors' "$dx" test greet.test.dx
    expect '42 : i32/T' "$dx" eval 42
    printf '%s\n' '(import std/clock)' '(fn main [] unit/T (let _ (clock/now) ()))' > timed.dx
    "$dx" run --source-map --allow-clock timed.dx
    if "$dx" run --source-map timed.dx >| out 2>| error; then exit 1; fi
    [[ ! -s out && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || exit 1
  )
fi
# A checkout can start a second launcher after rebuilding the compiler.
check_piped_listing() {
  printf 'guide.md\0greet.test.dx\0' | "$dx" test "$@" --list --files0-from - >| observed
  printf '%s\n' 'guide.md:4:13 doc' 'greet.test.dx:1:13 yes' | cmp - observed
  printf 'greet.test.dx\0' | "$dx" test "$@" --list --affected0-from - >| observed
  printf '%s\n' 'greet.test.dx:1:13 yes' | cmp - observed
}
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  # Exercise the macOS launcher branch on Linux before waiting for a native runner.
  OSTYPE=darwin check_piped_listing
fi
checkout_tests() {
  local summary='1 passed, 0 failed, 0 file errors'
  DX_REPORTER_BUILDS=$work/reporter-builds "$dx" test "$@" greet.test.dx >| observed
  printf '%s\n' 'ok greet.test.dx · yes' "$summary" >| expected
  cmp expected observed
  "$dx" test "$@" >| observed
  cmp expected observed
  printf 'greet.test.dx\0' | "$dx" test "$@" --workspace . --files0-from - >| observed
  cmp expected observed
  [[ $("$dx" test "$@" --list) == 'greet.test.dx:1:13 yes' ]] || exit 1
  check_piped_listing "$@"
  "$dx" test "$@" - < greet.test.dx >| observed
  printf '%s\n' 'ok <stdin> · yes' "$summary" >| expected
  cmp expected observed
  "$dx" test "$@" guide.md >| observed
  printf '%s\n' 'ok guide.md · doc' "$summary" >| expected
  cmp expected observed
  "$dx" test "$@" --stdio greet.test.dx <<<test >| observed
  printf '%s\n' '{"status":0,"stdout":"ok greet.test.dx · yes\n1 passed, 0 failed, 0 file errors\n","stderr":""}' >| expected
  cmp expected observed
}
# A new private compiler path with identical bytes must reuse each prepared fence.
check_saved_page() (
  mkdir "$work/saved page"
  cd -P "$work/saved page"
  export DX_SUITE_TRACE=$work/page-trace
  printf '~~~dx\n(test "%s" true)\n~~~\n' one two > saved.md
  local expected=$'ok saved.md · one\nok saved.md · two\n2 passed, 0 failed, 0 file errors'
  expect "$expected" "$dx" test --jobs 1 saved.md
  expect "$expected" "$dx" test --jobs 1 saved.md
  expect "$expected" "$dx" test --compiler "$plain" --jobs 1 saved.md
  printf 'fences\nsave\nrun\nrun\nrun\nrun\nrun\nrun\n' | cmp - "$DX_SUITE_TRACE"
)
# Exercise bulk listing verification from a physical directory after the linked project checks.
check_saved_suite() (
  # An unrelated compiler directory keeps the ordinary test heap.
  mkdir -p "$work/saved/compiler"
  cd -P "$work/saved/compiler"
  export DX_SUITE_TRACE=$work/suite-trace DX_SUITE_HEAP=134217728
  printf '%s\n' '(test "one" true)' > saved.test.dx
  local result=$'ok saved.test.dx · one\n1 passed, 0 failed, 0 file errors'
  expect "$result" "$dx" test --jobs 1 saved.test.dx
  expect "$result" "$dx" test --compiler "$plain" --jobs 1 saved.test.dx
  printf 'list\ncompile\nrun\nrun\n' | cmp - "$DX_SUITE_TRACE"
  cp -p saved.test.dx original
  printf '%s\n' '(test "two" true)' >| saved.test.dx
  touch -r original saved.test.dx
  expect "${result/one/two}" "$dx" test --jobs 1 saved.test.dx
  printf 'list\ncompile\nrun\nrun\nlist\ncompile\nrun\n' | cmp - "$DX_SUITE_TRACE"
  # No record reader has been built in this cache when the first library suite runs.
  export DX_CACHE_DIR=$work/library-cache DX_SUITE_TRACE=$work/library-trace
  printf '%s\n' '(library "saved")' > lib.dx
  expect "${result/one/two}" "$dx" test --compiler "$plain" --jobs 1 saved.test.dx
  expect "${result/one/two}" "$dx" test --compiler "$plain" --jobs 1 saved.test.dx
  printf 'list\ncompile\nrun\nrun\n' | cmp - "$DX_SUITE_TRACE"
)
# A batch must keep a separate record for each source across checkout compiler copies.
check_sibling_suites() (
  local dir n result=$'ok left/big.test.dx · large\n'
  mkdir "$work/small suites"
  cd -P "$work/small suites"
  mkdir left right
  export DX_SUITE_TRACE=$work/sibling-trace
  # Keep the first file exactly at the 64 KiB boundary.
  printf '%65515s\n(test "large" true)\n' '' > left/big.test.dx
  for dir in left right; do
    for n in {1..9}; do
      printf '(test "%s %s" true)\n' "$dir" "$n" > "$dir/item-$n.test.dx"
      result+="ok $dir/item-$n.test.dx · $dir $n"$'\n'
    done
  done
  result+='19 passed, 0 failed, 0 file errors'
  expect "$result" "$dx" test --jobs 2 left right
  expect "$result" "$dx" test --compiler "$plain" --jobs 2 left right
  cp -p right/item-3.test.dx original
  printf '%s\n' '(test "other 3" true)' >| right/item-3.test.dx
  touch -r original right/item-3.test.dx
  expect "${result/right 3/other 3}" "$dx" test --jobs 2 left right
  # Both schedulers must check the first 16 suites of each selection in scripts.
  [[ $(grep -cx checked "$DX_SUITE_TRACE") -ge 48 ]] || exit 1
  [[ $(grep -Ecx 'run|checked' "$DX_SUITE_TRACE") == 57 ]] || exit 1
  # The large suite and the edit each need one independent compilation.
  printf 'group\ngroup\nsingle\nsingle\n' > expected
  grep -Evx 'run|checked' "$DX_SUITE_TRACE" | LC_ALL=C sort | cmp - expected
)
# Check both test paths even when the checkout cannot cache suites.
check_compiler_suite() (
  local result=$'ok saved.test.dx · one\n1 passed, 0 failed, 0 file errors'
  cd -P "$checkout/compiler"
  export DX_SUITE_TRACE=$work/compiler-trace DX_SUITE_HEAP=536870912
  printf '%s\n' '(test "one" true)' > saved.test.dx
  expect "$result" "$dx" test --compiler "$plain" --jobs 1 saved.test.dx
  printf 'list\ncompile\nrun\n' | cmp - "$DX_SUITE_TRACE"
  # Start with no helpers and verify that both use the same heap as the focused suite.
  export DX_CACHE_DIR=$work/focused-cache DX_SUITE_TRACE=$work/focused-trace
  expect "$result" "$dx" test --compiler "$plain" saved.test.dx
  printf 'compile\nrun\n' | cmp - "$DX_SUITE_TRACE"
  [[ $(grep -Fc " -O gc-heap-initial-size=$DX_SUITE_HEAP " "$DX_SUITE_TRACE.helpers") == 2 ]] || exit 1
  rm saved.test.dx
)
checkout_tests
checkout_tests --compiler "$plain"
if [[ $OSTYPE == darwin* ]]; then
  if type -P sha256sum >/dev/null && type -P wasm-tools >/dev/null; then
    # Both selections use the same compiler bytes in different private files.
    printf 'build\n' | cmp - "$work/reporter-builds"
    reporter=$checkout/compiler/test-output.dx
    cp -p "$reporter" saved-reporter
    sed 's/" passed, "/" PASSED, "/' saved-reporter >| "$reporter"
    touch -r saved-reporter "$reporter"
    DX_REPORTER_BUILDS=$work/reporter-builds expect $'ok greet.test.dx · yes\n1 PASSED, 0 failed, 0 file errors' \
      "$dx" test --compiler "$plain" greet.test.dx
    printf 'build\nbuild\n' | cmp - "$work/reporter-builds"
    cp -p saved-reporter "$reporter"
  fi
  if type -P sha256sum >/dev/null; then
    check_saved_suite
    check_sibling_suites
  fi
  check_compiler_suite
  check_saved_page
  rm "$work/bin/wasmtime"
fi
check_nested_library "$dx"
checkout_evaluation() {
  [[ $("$dx" eval "$@" --type '(+ 40 2)') == i32/T ]] || exit 1
  [[ $("$dx" eval "$@" --timeout 500 '(array/literal _ true false)') == '[true false] : (array/T bool/T)' ]] || exit 1
  printf '%s\n' '42 : i32/T' '"hello" : text/T' >| expected
  printf '%s\n' '(+ 40 2)' '"hello"' | "$dx" eval "$@" >| observed
  cmp expected observed
  printf '%s\n' '"hi"' 'unknown' '(text/code-unit-length "hi")' '"x"' |
    "$dx" eval "$@" --import std/text --stdio >| observed
  printf '%s\n' '{"ok":true,"type":"text/T","value":"\"hi\""}' \
    "{\"ok\":false,\"diagnostic\":\"<eval>:1:1: unbound name 'unknown'\"}" \
    '{"ok":true,"type":"i32/T","value":"2"}' \
    '{"ok":true,"type":"text/T","value":"\"x\""}' >| expected
  cmp expected observed
}
checkout_evaluation
checkout_evaluation --compiler "$plain"
[[ -z $(find "$checkout/lib" -name 'eval-*.wasm' -print -quit) ]] || exit 1
# A broken display module affects the requested type alone.
display=$checkout/tools/eval-bool-array.dx
cp "$display" saved-display
printf '%s\n' '(fn broken [] unit/T 42)' >> "$display"
[[ $("$dx" eval '"hello"') == '"hello" : text/T' ]] || exit 1
status=0
"$dx" eval '(array/literal _ true)' >| out 2>| error || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
grep -Fq 'eval-bool-array.dx:' error
cp saved-display "$display"
[[ $("$dx" eval '(array/literal _ true)') == '[true] : (array/T bool/T)' ]] || exit 1
printf '%s\n' '(import std/clock)' '(fn main [] unit/T (let _ (clock/now) ()))' > clock-user.dx
if "$dx" run clock-user.dx >| out 2>| error; then exit 1; fi
[[ ! -s out && $(<error) == 'Monotonic clock access requires --allow-clock' ]] || exit 1
clock_flags=(--allow-clock)
if [[ $OSTYPE != linux* || $HOSTTYPE != x86_64 ]]; then
  "$dx" run --allow-clock clock-user.dx
  clock_flags+=(--read-dir "$PWD")
fi
if [[ $OSTYPE == linux* || $HOSTTYPE == arm64 || $HOSTTYPE == aarch64 ]]; then
  # The checkout needs the C SDK for an embedded host even when other commands use only Wasmtime.
  status=0
  WASMTIME_C_API=$work/missing-sdk "$dx" run "${clock_flags[@]}" clock-user.dx >| out 2>| error || status=$?
  [[ $status == 2 && ! -s out && $(<error) == 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' ]] || exit 1
  if [[ -n ${WASMTIME_C_API-} || -d ${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11 ]]; then
    "$dx" run "${clock_flags[@]}" clock-user.dx
  fi
else
  # The clock adapter must never bypass the embedded runner for a directory grant.
  status=0
  "$dx" run "${clock_flags[@]}" clock-user.dx >| out 2>| error || status=$?
  [[ $status == 2 && ! -s out && $(<error) == 'The embedded command runner requires Linux x86-64, Linux ARM64 or Apple Silicon macOS.' ]] || exit 1
fi
# Preserve the size and timestamp while changing an indirect compiler input.
source_file=$checkout/compiler/library-input.dx
cp -p "$source_file" original
sed 's/"not found"/"no source"/' original > edited
[[ $(wc -c < original) -eq $(wc -c < edited) ]] || exit 1
cp edited "$source_file"
touch -r original "$source_file"
missing() {
  local expected=$1 status=0
  shift
  "$dx" check "$@" missing.dx >| out 2>| error || status=$?
  [[ $status == 1 && ! -s out && $(<error) == "missing.dx: $expected" ]] || exit 1
}
missing 'no source'
missing 'not found' --compiler "$compiler"
printf '%s\n' '(fn broken [] unit/T 42)' >> "$source_file"
if "$dx" build main.dx -o main.wasm >| out 2>| error; then exit 1; fi
grep -Fq 'Could not rebuild the dX compiler' error
grep -Fq 'library-input.dx:' error
cmp main.wasm explicit.wasm
if "$dx" search -l answer answer.dx >| out 2>| error; then exit 1; fi
grep -Fq 'library-input.dx:' error
[[ $("$dx" search --compiler "$plain" -l answer answer.dx) == answer.dx ]] || exit 1
status=0
"$dx" test greet.test.dx >| out 2>| error || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
grep -Fq 'library-input.dx:' error
DX_COMPILER="$compiler" "$dx" test greet.test.dx >| out
grep -Fxq 'ok greet.test.dx · yes' out
status=0
"$dx" eval 42 >| out 2>| error || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
grep -Fq 'library-input.dx:' error
[[ $(DX_COMPILER="$compiler" "$dx" eval '"hello"') == '"hello" : text/T' ]] || exit 1
[[ $(DX_COMPILER="$compiler" "$dx" run main.dx) == 42 ]] || exit 1
cp -p original "$source_file"
[[ $("$dx" run main.dx) == 42 ]] || exit 1
# Run the same external projects as the extracted and upgraded toolchains.
checkout_examples() (
  export PATH="$checkout:$PATH"
  [[ $(command -v dx) == "$dx" ]] || exit 1
  check_archive_example "$plain"
  check_script_example
  check_custom_build "$plain"
  check_package_review
)
checkout_examples
printf '%s\n' 'package dx:portable@0.1.0;' 'world reply { export answer: func() -> s32; }' > reply.wit
printf '%s\n' '(library "portable"
  (target sample (command "main.dx"))
  (target api (component "answer.dx") (world "dx:portable/reply@0.1.0" (path "."))))' > lib.dx
# Evaluate the component through the portable relay and keep its last good output on a trap.
cp -p answer.dx literal.dx
printf '%s\n' '(export/fn answer [] i32/T (compile (+ 40 2)))' >| answer.dx
"$dx" build --module --target api -o computed.wasm
[[ $(wasmtime run --invoke answer computed.wasm 2>computed.err) == 42 ]] || exit 1
ln computed.wasm previous.wasm
printf '%s\n' '(export/fn answer [] i32/T (compile (i32// 1 0)))' >| answer.dx
status=0
"$dx" build --module --target api -o computed.wasm >| out 2>| error || status=$?
[[ $status == 1 && ! -s out && previous.wasm -ef computed.wasm ]] || exit 1
grep -Fq 'compile-time expression trapped' error
cp -p literal.dx answer.dx
# Observe the default launcher and both ways to select a compiler explicitly.
engine=$(type -P wasmtime)
{
  echo '#!/bin/bash'
  printf 'plans=%q\n' "$work/plans"
  cat <<'SH'
case " $* " in
  *'/target-entry.wasm '*|*'/dependency-report.wasm '*|*'/component-input.wasm '*|*'/component-report.wasm '*)
    if [[ $OSTYPE == darwin* ]]; then
      [[ " $* " == *' -C native-unwind-info=n '* ]] || echo missing-option >> "$plans"
    elif [[ " $* " == *' native-unwind-info=n '* ]]; then
      echo unexpected-option >> "$plans"
    fi ;;
esac
case " $* " in
  *'/target-entry.wasm '*) echo target >> "$plans" ;;
  *'/dependency-report.wasm '*' --target '*) echo bound >> "$plans" ;;
  *'/dependency-report.wasm '*' deps-json '*) echo report >> "$plans" ;;
  *' target -- --manifest-root '*) echo compiler >> "$plans" ;;
  *' deps-json -- --manifest-root '*) echo graph >> "$plans" ;;
esac
SH
  printf 'exec %q "$@"\n' "$engine"
} > "$work/bin/wasmtime"
chmod +x "$work/bin/wasmtime"
[[ $("$dx" run --target sample) == 42 ]] || exit 1
# Command groups supply DX_COMPILER, so repeat the target query with automatic selection here.
"$dx" deps --json --target api > automatic.json
"$dx" deps --compiler "$plain" --json --target api > explicit.json
cmp automatic.json explicit.json
printf '%s\n' '{"target":"api","world":"dx:portable/reply@0.1.0","entry":"answer.dx","imports":[]}' | cmp - automatic.json
DX_COMPILER="$plain" "$dx" deps --json --target api | cmp - automatic.json
"$dx" deps --json > report.json
"$dx" deps --compiler "$plain" --json | cmp - report.json

# The workspace reader must notice a package added after a failed lookup.
cp -p lib.dx local-manifest
printf '%s\n' '(library "portable" (depend clock (path "../clock"))
  (target api (component "answer.dx") (world "dx:portable/reply@0.1.0" (from clock))))' >| lib.dx
touch -r local-manifest lib.dx
query=(--workspace .. --json --target api)
status=0
"$dx" deps "${query[@]}" >| out 2>| error || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
status=0
"$dx" deps --compiler "$plain" "${query[@]}" >| out 2> explicit-error || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
grep -Fq clock/lib.dx error
cmp error explicit-error
mkdir -p ../clock/wit
printf '%s\n' '(library "clock")' > ../clock/lib.dx
cp reply.wit ../clock/wit/
"$dx" deps "${query[@]}" > bound.json
"$dx" deps --compiler "$plain" "${query[@]}" | cmp - bound.json
printf '%s\n' '{"target":"api","world":"dx:portable/reply@0.1.0","entry":"project/answer.dx","imports":[]}' | cmp - bound.json
cp -p local-manifest lib.dx
rm "$work/bin/wasmtime"
if type -P sha256sum >/dev/null && type -P wasm-tools >/dev/null; then
  printf '%s\n' target target compiler compiler report graph target bound compiler target bound compiler | cmp - "$work/plans"
else
  printf '%s\n' compiler compiler compiler compiler graph graph compiler compiler compiler compiler | cmp - "$work/plans"
fi
# Both planning and the fetch host need the checkout compiler without Node.
"$dx" fetch --plan > fetch-plan.json
"$dx" fetch --compiler "$plain" --plan | cmp - fetch-plan.json
"$dx" fetch --plan --compare lib.dx > fetch-changes.json
"$dx" fetch --compiler "$plain" --plan --compare - < lib.dx | cmp - fetch-changes.json
printf '%s\n' '{"format":"dx-fetch-plan-changes-v1","before":"portable","after":"portable","dependencies":[],"repositories":[]}' | cmp - fetch-changes.json
status=0
"$dx" fetch --locked >| out 2>| error || status=$?
[[ $status == 1 && ! -s out && $(<error) == 'No direct Git dependencies in lib.dx' ]] || exit 1
rm lib.dx reply.wit
cp "$compiler" saved.wasm
if "$dx" build main.dx -o "$compiler" >| out 2>| error; then exit 1; fi
cmp saved.wasm "$compiler"
[[ -z $(find "$TMPDIR" -mindepth 1 -print -quit) ]] || exit 1
[[ ! -e $work/unexpected ]] || exit 1
echo 'Portable checkout builds, compiler edits and explicit selection passed'
