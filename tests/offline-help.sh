#!/usr/bin/env bash
set -euC -o pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
root=$repo
package=false
if [[ ${1-} == --package ]]; then
  [[ -n ${2-} ]] || exit 2
  root=$(cd -- "$2" && pwd)
  package=true
  shift 2
fi
[[ $# == 0 || ( $# == 1 && $1 == --native ) ]] || exit 2
source "$repo/tools/scratch.sh"
work=$(scratch_directory offline-help)
trap 'wait; rm -rf -- "$work"' EXIT
mkdir "$work/pages" "$work/bin"
cat > "$work/bin/node" <<'BLOCK'
#!/bin/sh
echo node >> "${0%/*}/calls"
exit 45
BLOCK
chmod +x "$work/bin/node"
if $package; then
  [[ -f $root/lib/help.wasm && ! -e $root/tools/bootstrap.sh ]] || exit 1
  for file in help.mjs builtin-help.mjs checkout-catalog.mjs; do
    [[ ! -e $root/tools/$file ]] || { echo "Unexpected packaged helper $file" >&2; exit 1; }
  done
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then export PATH="$work/bin:$PATH"; fi
fi

if ! $package; then
  PATH="$work/bin:$PATH" bash "$repo/tests/help-catalog.sh"
fi

# Use named functions so Bash 3.2 propagates failures from synchronous subshells.
# Installing agent instructions and completion scripts needs no compiler or client binaries.
check_setup() (
  export HOME="$work/agent home" DX_COMPILER=missing
  project="$work/agent project"
  mkdir "$HOME" "$project" "$work/skill-bin"
  for tool in bash mkdir cat cmp; do
    ln -s "$(type -P "$tool")" "$work/skill-bin/$tool"
  done
  skill=$repo/plugins/dx-language/skills/dx/SKILL.md
  cd "$project"
  run_skill() { PATH="$work/skill-bin" "$root/dx" skill "$@"; }
  reject_agent() {
    local expected=$1 status=0
    shift
    run_skill "$@" >| out 2>| err || status=$?
    [[ $status == "$expected" && ! -s out && -s err ]] || exit 1
  }
  for shell in bash zsh fish; do
    PATH="$work/skill-bin" "$root/dx" completion "$shell" > "$work/$shell"
    grep -Fq '_dx_complete dx' "$work/$shell"
  done
  status=0
  PATH="$work/skill-bin" "$root/dx" completion unknown > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'Usage: dx completion {bash|zsh|fish}' err
  run_skill show > bundled
  cmp "$skill" bundled
  reject_agent 2 show --global
  reject_agent 2 show "$project"
  reject_agent 2
  reject_agent 2 install --global .
  reject_agent 2 install --unknown
  reject_agent 2 install --copilot --claude
  reject_agent 2 install --claude --copilot
  reject_agent 2 install --copilot --copilot
  [[ ! -e .github && ! -e .copilot ]] || exit 1
  reject_agent 2 install --global --global
  reject_agent 1 install missing
  [[ ! -e .agents && ! -e $HOME/.agents && ! -e missing ]] || exit 1
  run_skill install > installed
  cmp "$skill" .agents/skills/dx/SKILL.md
  [[ ! -e $HOME/.agents && ! -e .claude ]] || exit 1
  run_skill install "$project" > repeated
  grep -Fq 'up to date' repeated
  run_skill install --global > global
  cmp "$skill" "$HOME/.agents/skills/dx/SKILL.md"
  run_skill install --claude --global > user
  cmp "$skill" "$HOME/.claude/skills/dx/SKILL.md"
  run_skill install --claude "$project" > local
  cmp "$skill" .claude/skills/dx/SKILL.md
  run_skill install --copilot "$project" > copilot
  cmp "$skill" .github/skills/dx/SKILL.md
  [[ ! -e .copilot && ! -e $HOME/.github && ! -e $HOME/.copilot ]] || exit 1
  run_skill install --copilot > again
  grep -Fq 'up to date' again
  run_skill install --global --copilot > personal
  cmp "$skill" "$HOME/.copilot/skills/dx/SKILL.md"
  [[ ! -e $HOME/.github ]] || exit 1
  printf '%s\n' 'custom' >| "$HOME/.copilot/skills/dx/SKILL.md"
  reject_agent 1 install --copilot --global
  grep -Fxq 'custom' "$HOME/.copilot/skills/dx/SKILL.md"
  printf '%s\n' 'local edits' >| .agents/skills/dx/SKILL.md
  reject_agent 1 install
  grep -Fq 'dx skill show' err
  run_skill show | cmp - bundled
  grep -Fxq 'local edits' .agents/skills/dx/SKILL.md
  mkdir outside linked
  ln -s "$project/outside" linked/.agents
  reject_agent 1 install linked
  ln -s "$project/outside" linked/.github
  reject_agent 1 install --copilot linked
  [[ ! -e outside/skills ]] || exit 1
  mkdir -p nested/.agents/skills
  ln -s "$project/outside" nested/.agents/skills/dx
  reject_agent 1 install nested
  [[ ! -e outside/SKILL.md ]] || exit 1
)
check_setup

# Compare complete options even when an argument continues on the next line.
help_contains() {
  local contents
  contents=$(<"$1")
  [[ ${contents//$'\n    '/ } == *"$2"* ]] || false
}

# Plain names need only Bash and the installed filenames.
check_plain_help() (
  index=$work/'fresh checkout'
  mkdir -p "$index"/{tools,std,bin}
  cp "$root/dx" "$index/"
  cp "$root/tools/command-help.sh" "$root/tools/example.sh" "$root/tools/examples.txt" "$index/tools/"
  ln -s "$BASH" "$index/bin/bash"
  touch "$index"/std/{byte,byte-array,byte-array-get,byte.test,byte2,extra.test}.dx
  printf '%s\n' 'Use dx help std/MODULE or dx help std/MODULE/SYMBOL.' '' \
    std/byte std/byte-array std/byte-array-get std/byte2 > "$work/expected"
  PATH=$index/bin "$index/dx" help std > "$work/names" 2> "$work/names.err"
  [[ ! -s $work/names.err ]] || exit 1
  cmp "$work/expected" "$work/names"
  PATH=$index/bin DX_COMPILER=missing "$index/dx" run --list-examples > "$work/examples"
  printf '%s\n' csv-columns csv-json json-csv json-patch | cmp - "$work/examples"
  PATH=$index/bin DX_COMPILER=missing "$index/dx" example --list > "$work/projects"
  printf '%s\n' catalog csv-columns csv-json dusk extension frame greet json-csv json-patch limits market service shapes shipping tasks | cmp - "$work/projects"
  PATH=$index/bin DX_COMPILER=missing "$index/dx" help example > "$work/example-help"
  grep -Fq 'dx example greet demo' "$work/example-help"
  grep -Fq 'dx example catalog demo' "$work/example-help"
  for verb in cli jsonrpc mcp rest; do
    PATH=$index/bin DX_COMPILER=missing "$index/dx" "$verb" --help > "$work/$verb-help"
    help_contains "$work/$verb-help" "dx $verb [--workspace DIR]"
  done
  grep -Fq 'dx example service relay' "$work/example-help"
  grep -Fq 'dx example dusk harbor' "$work/example-help"
  # Every listed file must be usable before the destination appears.
  mkdir -p "$index/examples" "$index/other"
  touch "$index/examples/first.dx" "$index/other/second.dx"
  ln -s ../other "$index/examples/nested"
  ln -s ../other/second.dx "$index/examples/indirect.dx"
  for file in missing.dx ../other/second.dx nested/second.dx indirect.dx; do
    printf 'demo project first.dx %s\n' "$file" >| "$index/tools/examples.txt"
    status=0
    DX_COMPILER=missing "$index/dx" example demo "$index/output" >| "$work/out" 2>| "$work/err" || status=$?
    [[ $status == 1 && ! -s $work/out && -s $work/err && ! -e $index/output ]] || exit 1
  done
  # A workspace may include sibling source roots while still rejecting links and traversal.
  mkdir -p "$index"/{host/web,support/vendor/frame/wit,support/other}
  printf 'view\n' > "$index/host/web/game.html"
  printf 'library\n' > "$index/support/vendor/frame/lib.dx"
  printf 'world\n' > "$index/support/vendor/frame/wit/lib.wit"
  touch "$index/support/other/private.wit"
  ln -s ../other "$index/host/outside"
  ln -s ../../other/second.dx "$index/host/web/link.dx"
  ln -s ../../other "$index/support/vendor/other"
  for file in other/second.dx host/../other/second.dx host/outside/second.dx host/web/link.dx \
      support/vendor/other/second.dx tools/examples.txt support/other/private.wit /examples/first.dx; do
    printf 'demo workspace examples/first.dx %s\n' "$file" >| "$index/tools/examples.txt"
    status=0
    DX_COMPILER=missing "$index/dx" example demo "$index/output" >| "$work/out" 2>| "$work/err" || status=$?
    [[ $status == 1 && ! -s $work/out && -s $work/err && ! -e $index/output ]] || exit 1
  done
  printf '%s\n' 'demo workspace examples/first.dx host/web/game.html support/vendor/frame/lib.dx support/vendor/frame/wit/lib.wit' \
    'other project first.dx' >| "$index/tools/examples.txt"
  DX_COMPILER=missing "$index/dx" example demo "$index/full copy"
  cmp "$index/host/web/game.html" "$index/full copy/host/web/game.html"
  for file in examples/first.dx support/vendor/frame/lib.dx support/vendor/frame/wit/lib.wit; do
    cmp "$index/$file" "$index/full copy/$file"
  done
  DX_COMPILER=missing "$index/dx" example other "$index/plain copy"
  cmp "$index/examples/first.dx" "$index/plain copy/first.dx"
  # A packager must reject a conflicting root before it writes the first source.
  check_example_collision() (
    repo=$index
    source "$index/tools/example.sh"
    mkdir "$index/staged"
    ln -s ../other "$index/staged/host"
    if example_inventory install '' "$index/staged" 2>"$work/collision"; then exit 1; fi
    grep -Fq 'Existing example directory host' "$work/collision"
    [[ ! -e $index/staged/examples && ! -e $index/staged/support && ! -e $index/other/web ]] || exit 1
  )
  check_example_collision
  # Editing help must work before the checkout has a compiler or Wasmtime.
  for command in check build select; do
    PATH=$index/bin DX_COMPILER=missing "$index/dx" "$command" --help > "$work/$command" 2> "$work/$command.err"
    [[ ! -s $work/$command.err ]] || exit 1
    grep -q "^Usage: dx $command " "$work/$command"
  done
  help_contains "$work/check" '--stdin-import MODULE.dx ENTRY'
  help_contains "$work/build" '--stdin-import MODULE.dx ENTRY'
  help_contains "$work/select" '[--against ENTRY | --test SUITE.dx | --against-module FILE.dx | --test-module FILE.dx]...'
  # Only Bash and a checksum reader are available, even outside the toolchain.
  if type -P sha256sum >/dev/null; then ln -s "$(type -P sha256sum)" "$index/bin/sha256sum"
  else ln -s "$(type -P shasum)" "$index/bin/shasum"
  fi
  mkdir "$index/lib" "$work/another directory"
  cd "$work/another directory"
  unset DX_COMPILER
  export DX_CACHE_DIR=$work/unused-cache
  printf '\0asm\1\0\0\0' > "$index/lib/dx.wasm"
  printf '\0asm\1\0\0\0\0\2\1x' > 'custom compiler.wasm'
  seed=93a44bbb96c751218e4c00d479e4c14358122a389acca16205b1e4d0dc5f9476
  custom=c50e86a2eac362a08107aabb3dfcba703070886e64810653a07b57c6da6a1307
  printf 'v1.2.3 %s\n' "$seed" > "$index/tools/seed.txt"
  version_line() {
    local expected=$1
    shift
    PATH=$index/bin "$index/dx" --version "$@" >| actual 2>| err
    [[ ! -s err && ! -e $DX_CACHE_DIR ]] || exit 1
    printf '%s\n' "$expected" | cmp - actual
  }
  bad_version() {
    local status=0
    PATH=$index/bin "$index/dx" --version "$@" >| actual 2>| err || status=$?
    [[ $status == 2 && ! -s actual && ! -e $DX_CACHE_DIR ]] || exit 1
    grep -Fq 'readable' err
  }
  version_line "dX v1.2.3 sha256:$seed"
  DX_COMPILER="$PWD/custom compiler.wasm" version_line "dX sha256:$custom"
  DX_COMPILER=missing version_line "dX sha256:$custom" --compiler 'custom compiler.wasm'
  DX_COMPILER=relative bad_version
  DX_COMPILER="$PWD/missing.wasm" bad_version
  DX_COMPILER="$PWD" bad_version
  bad_version --compiler missing.wasm
  chmod 000 'custom compiler.wasm'
  if [[ ! -r 'custom compiler.wasm' ]]; then DX_COMPILER="$PWD/custom compiler.wasm" bad_version; fi
  chmod 600 'custom compiler.wasm'
  cp 'custom compiler.wasm' "$index/lib/dx.wasm"
  version_line "dX sha256:$custom"
  rm "$index/lib/dx.wasm"
  bad_version
  DX_COMPILER="$PWD/custom compiler.wasm" version_line "dX sha256:$custom"
  # Only a release build may attach a version to its compiler digest.
  rm "$index/tools/seed.txt"
  cp 'custom compiler.wasm' "$index/lib/dx.wasm"
  printf '%s\n' "$custom" > "$index/lib/resident-compiler.sha256"
  printf '%s\n' unreleased > "$index/tools/version.txt"
  version_line "dX sha256:$custom"
  printf '%s\n' v1.2.4 >| "$index/tools/version.txt"
  version_line "dX v1.2.4 sha256:$custom"
  if $package; then
    read -r version < "$root/tools/version.txt"
    if type -P sha256sum >/dev/null; then sum=$(sha256sum < "$root/lib/dx.wasm")
    else sum=$(shasum -a 256 < "$root/lib/dx.wasm")
    fi
    if [[ $version == unreleased ]]; then version=; fi
    [[ $(PATH=$index/bin "$root/dx" --version) == "dX${version:+ $version} sha256:${sum%% *}" ]] || exit 1
    [[ $(PATH=$index/bin DX_COMPILER="$PWD/custom compiler.wasm" "$root/dx" --version) == "dX sha256:$custom" ]] || exit 1
  fi
)
check_plain_help

# Keep stdout and stderr byte-exact, including empty streams and final newlines.
capture() {
  capture_input "$@" </dev/null
}
capture_input() {
  local file=$work/pages/$1 status=0
  shift
  PATH="$work/bin:$PATH" NODE_OPTIONS=--dx-help-needs-no-node \
    DX_COMPILER="$work/missing.wasm" DX_CACHE_DIR=${reader_cache:-relative} "$root/dx" "$@" \
    > "$file.out" 2> "$file.err" || status=$?
  printf '%s' "$status" > "$file.status"
}
# The launcher must restore case sensitivity even when Bash inherits nocasematch.
shopt -s nocasematch
export BASHOPTS
capture overview help
capture version-extra --version extra
while IFS= read -r line; do
  if [[ $line =~ ^'  '([a-zA-Z0-9_]+)' ' ]]; then
    topic=${BASH_REMATCH[1]}
    capture "topic-$topic" help "$topic"
  fi
done < "$work/pages/overview.out" &
topics=$!
capture upgrade upgrade
capture bare </dev/null
printf '%s\n' '(trap)' | capture_input pipe
capture usage absent-command
capture check check
for flag in -h --help; do
  capture "overview$flag" "$flag"
  capture "help$flag" help "$flag"
  for command in run fmt inspect locate fix upgrade skill completion doctor; do
    capture "$command$flag" "$command" "$flag"
  done
  for command in check build select test eval new example compose fetch recover deps; do
    capture "$command$flag" "$command" "$flag"
  done
done
capture empty help ''
capture upper-short help -H
capture upper-long help --HELP
capture mixed help Run
capture missing help missing
capture extra help run extra
capture extra-flag help --help extra
capture bad-search help --search ''
capture bad-module help std/array/get extra
capture bad-format help --sexp
capture bad-file help --file - ''
capture missing-module help --sexp std/absent-module
capture parent-module help std/../dx
capture directory help --file .
(cd "$work" && capture missing-file help --file 'absent file.dx')
for command in type definition references rename effects calls bindings lint; do
  capture "usage-$command" "$command" --help
done
wait "$topics"
capture update update
capture update-help help update
capture update-flag update --help
for part in out err status; do
  cmp "$work/pages/update.$part" "$work/pages/upgrade.$part"
  cmp "$work/pages/update-help.$part" "$work/pages/topic-upgrade.$part"
  cmp "$work/pages/update-flag.$part" "$work/pages/topic-upgrade.$part"
done
for flag in -h --help; do
  cmp "$work/pages/doctor$flag.out" "$work/pages/topic-doctor.out"
  [[ ! -s $work/pages/doctor$flag.err && $(cat "$work/pages/doctor$flag.status") == 0 ]] || exit 1
  cmp "$work/pages/completion$flag.out" "$work/pages/topic-completion.out"
  [[ ! -s $work/pages/completion$flag.err && $(cat "$work/pages/completion$flag.status") == 0 ]] || exit 1
  cmp "$work/pages/skill$flag.out" "$work/pages/topic-skill.out"
  help_contains "$work/pages/skill$flag.out" 'dx skill show'
  help_contains "$work/pages/skill$flag.out" '--copilot --global'
  help_contains "$work/pages/skill$flag.out" '.github/skills/dx/SKILL.md'
  help_contains "$work/pages/skill$flag.out" '~/.copilot/skills/dx/SKILL.md'
  [[ ! -s $work/pages/skill$flag.err && $(cat "$work/pages/skill$flag.status") == 0 ]] || exit 1
done
help_contains "$work/pages/topic-build.out" 'build-import PATH_JSON SOURCE_JSON'
shopt -u nocasematch

# Warm the reader once before overlapping independent module and search requests.
pages=()
if [[ -f $root/lib/help.wasm || -f $root/tools/offline/help.wasm ]]; then
  pages=(modules)
  reader_cache=$work/'module pages'
  # The completion reader never builds a missing compiler or runs guest code.
  check_completions() (
    mkdir "$work/complete here"
    cd "$work/complete here"
    export DX_CACHE_DIR="$work/no-cache" DX_COMPILER=missing PATH="$work/bin:$PATH"
    complete_words() {
      local want=$1
      shift
      "$root/dx" --dx-complete "$@" >| reply 2>| errors
      printf '%b' "$want" | cmp - reply
      [[ ! -s errors && ! -e "$work/no-cache" ]] || exit 1
    }
    complete_words '--watch\0' test --wa
    complete_words '--remove\0' fetch --prepare-update patch --remove alias --rem
    complete_words '--offline\0' fetch --resolve-update patch --o
    complete_words '' fetch --resolve-update patch --offline --o
    complete_words 'test\0' te
    complete_words 'std/array\0' help std/arr
    complete_words 'std/array/maybe-get\0' help std/array/maybe
    complete_words 'maybe-get\0' help --sexp std/array maybe
    complete_words 'get\0' help std array ge
    complete_words 'std/f64//\0' help --sexp std/f64//
    complete_words '' help std/array/copy-r
    complete_words '' help std/array/GET
    complete_words '' help 'std/../'
    complete_words '' help std invalid/name a
    complete_words '' help std/array/get extra
    complete_words 'json-csv\0json-patch\0' run --example j
    complete_words '' run --target ''
    reader_cache=$work/no-cache
    capture target-missing help --targets
    capture target-empty-path help --targets ''
    capture target-extra help --sexp --targets . .
    capture target-order help --targets --sexp
    # No source file, lock or dependency needs to be present.
    cat > lib.dx <<'LIBRARY'
(library "test"
  (depend absent (path "not here"))
  (target announce (command "hello.dx"))
  (target answer (component "reply.dx") (world "test:service/answer@1.0.0"))
  (target unsafe$HOME (command "ignore.dx")))
LIBRARY
    capture targets help --targets
    capture target-catalog help --sexp --targets
    (cd "$root/examples/viewer" && capture target-viewer help --targets)
    (
      cd "$work"
      capture target-directory help --targets 'complete here'
      capture target-other help --sexp --targets 'complete here'
      complete_words 'announce\0' run --read-dir . --project 'complete here' --target a
      complete_words 'announce\0' run --project "$work/complete here" --target a
    )
    complete_words 'announce\0answer\0' check --target a
    complete_words 'announce\0' run --target a
    complete_words '' run --project missing --target a
    complete_words '' run --project . --target announce --target a
    complete_words 'answer\0' build --module --target a
    complete_words 'answer\0' deps --wit --target a
    complete_words '' deps --dependency spare --target a
    complete_words '' run demo.dx --target a
    mv lib.dx real.dx
    ln -s real.dx lib.dx
    capture target-link help --targets
    complete_words '' check --target a
    unlink lib.dx
    mkfifo lib.dx
    capture target-pipe help --targets
    complete_words '' check --target ''
    unlink lib.dx
    printf '(library "plain")\n' > lib.dx
    capture targets-none help --targets
    capture target-none help --sexp --targets
    printf '%s\n' '(library "app" (target go (command "old.dx")) (target go (command "new.dx")))' >| lib.dx
    capture target-duplicate help --sexp --targets
    complete_words '' run --target ''
    printf '(library "unfinished"\n' >| lib.dx
    capture target-invalid help --targets
    complete_words '' check --target ''
    printf '\377' >| lib.dx
    capture target-encoding help --targets
    complete_words '' check --target ''
    # A manifest beyond the reader's size limit must not leak partial selections.
    cat real.dx >| lib.dx
    dd if=/dev/zero bs=1024 count=1024 2>/dev/null | tr '\0' ' ' >> lib.dx
    complete_words '' check --target a
  )
  check_completions
  capture array help std/array
  (
    for name in immutable-array argument text i32 i64; do capture "$name" help "std/$name"; done
    capture fixed-get help std/immutable-array/get
    capture array-get help std/array/get
    capture multiply help 'std/i64/*'
    capture divide help std/f64//
    capture compare help std/i32/less-equal-unsigned
  ) &
  modules=$!
  (
    capture parse help std/argument/parse
    capture parse-with help std/argument/parse-with
    capture command-parse help std/command/parse
    capture result help std/result/T
    capture spec help std/argument/Spec
    capture maybe help std/array/maybe-get
    capture maybe-module help std/array maybe-get
    capture maybe-parts help std array maybe-get
    capture format help std/text/format
    capture units help std/text/code-unit-length
    capture private help std/array/copy-range
    capture constructor help constructor
  ) &
  symbols=$!
  (
    capture index help std
    capture serial help std/serial
    capture commands help --commands
    capture command-catalog help --sexp --commands
    capture command-find help --commands --WATCH
    capture command-none help --commands --unknown-option
    capture command-empty help --commands ''
    capture command-extra help --sexp --commands run test
    capture catalog help --sexp std
    capture member help --sexp std/array/maybe-get
    capture member-parts help --sexp std array maybe-get
    capture builtin-divide help --sexp std/f64//
    capture builtin-format help --sexp std/text/format
    capture builtin-units help --sexp std/text/code-unit-length
    capture builtin-compare help --sexp std/i32/less-equal-unsigned
    capture matches-format help --sexp --search text/format
    capture matches-units help --sexp --search text/code-unit-length
    capture matches-compare help --sexp --search i32/less-equal-unsigned
    capture matches-maybe help --sexp --search MAYBE-GET
    capture bad-command help --sexp run
    capture hidden-member help --sexp std/array/copy-range
    capture parent-member help --sexp std/../dx
    capture missing-term help --search missing-dx-help-term
    capture no-matches help --sexp --search absent-symbol-for-test
  ) &
  structured=$!
  (
    cd "$work/pages"
    folder='builtin "helper"'
    mkdir "$folder"
    (cd "$folder" && bash "$repo/tests/help-inputs.sh")
    path=$folder/array.dx
    capture local-page help --file "$path"
    capture local-detail help --file "$path" keep
    capture local-member help --sexp --file "$path" keep
    capture local-search help --sexp --file "$path" --search '@RETURNS'
    capture local-catalog help --sexp --file "$path"
    capture local-private help --file "$path" helper
    capture local-invalid help --sexp --file "$folder/invalid.dx"
    capture no-file help --file
    capture extra-file help --file "$path" keep extra
    capture_input stdin-count help --file - --search CoUnT < "$path"
    capture_input stdin-private help --file - --search helper < "$path"
    capture_input stdin-catalog help --sexp --file - < "$path"
    capture_input stdin-detail help --file - keep < "$path"
    capture_input stdin-invalid help --file - < "$folder/invalid.dx"
    capture_input no-term help --file - --search < "$folder/invalid.dx"
    capture_input empty-term help --file - --search '' < "$folder/invalid.dx"
    capture_input extra-term help --file - --search keep extra < "$folder/invalid.dx"
    capture_input unsaved help --sexp --file - < "$folder/buffer"
    capture_input unsaved-search help --sexp --file - --search keep < "$folder/buffer"
    capture_input partial help --file - < "$folder/partial"
  ) &
  local_pages=$!
  capture from-elements help --search from-elements
  capture search-maybe help --search MAYBE-GET
  capture xor help --search 'bitwise XOR'
  capture search-format help --search text/format
  capture unsigned help --search unsigned
  wait "$modules"
  wait "$symbols"
  wait "$structured"
  wait "$local_pages"
  "$root/dx" select --forms '(child (form command) (form usage))' - \
    < "$work/pages/command-catalog.out" > "$work/pages/command-usage"
fi
if $package; then
  pages+=(package)
  check_installed_help() (
    unset DX_COMPILER
    export DX_CACHE_DIR=$work/queries
    cd "$work/pages"
    # A relative launcher must not print a directory selected through CDPATH.
    (cd "${root%/*}" && CDPATH=. bash "${root##*/}/dx" help test) > relative 2> relative.err
    [[ ! -s relative.err ]] || exit 1
    cmp relative topic-test.out
    # Check the module index independently of both installed help paths.
    for path in "$root"/std/*.dx; do
      [[ $path != *.test.dx ]] || continue
      name=${path##*/}
      printf 'std/%s\n' "${name%.dx}"
    done | LC_ALL=C sort > installed
    select_forms() { "$root/dx" select --forms "$1" - < "$2"; }
    select_forms '(form fn)' local-catalog.out > local-fns
    select_forms '(form location)' unsaved-search.out > search-location
    select_forms '(child (form member) (form location))' unsaved.out > locations
    select_forms '(child (form member) (form doc))' unsaved.out > docs
    buffer='builtin "helper"/buffer'
    "$root/dx" select --spans '(form export/fn)' - < "$buffer" > functions
    "$root/dx" select --spans '(name (form export/fn))' - < "$buffer" > names
    offsets=()
    while read -r tag line start end; do
      [[ $tag == '(location' && $end == *')' ]] || exit 1
      offsets+=("${end%?}")
    done < locations
    "$root/dx" type --with-definition - --offsets "${offsets[@]}" < "$buffer" > definitions
    select_forms '(enclosing (form member) (child (form member) (clause :effects [])))' catalog.out > bounded
    select_forms '(child (form member) (text))' bounded > paths
    select_forms '(child (form member "std/f64//") (form builtin))' catalog.out > division
    bash "$repo/tests/help-examples.sh" "$root"
  )
  check_installed_help
fi
# A checkout without a compiler needs only the snapshot and the requested templates.
if ! $package; then
  check_unseeded_help() (
    tree=$work/'checkout with spaces'
    mkdir -p "$tree/lib"
    cp -R "$root"/{dx,examples,support,std,tools} "$tree/"
    export DX_CACHE_DIR="$work/checkout cache" DX_COMPILER="$work/missing.wasm"
    export PATH="$work/bin:$PATH"
    cd "$tree"
    # Even a full catalog must not start a scratch directory or a second reader.
    printf '%s\n' '#!/bin/sh' 'exit 49' > "$work/bin/mktemp"
    chmod +x "$work/bin/mktemp"
    export HELP_ENGINE=$(type -P wasmtime)
    cat > "$work/bin/wasmtime" <<'ENGINE'
#!/bin/bash
echo reader >> "${0%/*}/readers"
exec "$HELP_ENGINE" "$@"
ENGINE
    chmod +x "$work/bin/wasmtime"
    (cd "$work" && CDPATH=. bash "checkout with spaces/dx" help test) > "$work/relative"
    cmp "$work/relative" "$work/pages/topic-test.out"
    ./dx help --sexp std > "$work/unseeded"
    cmp "$work/unseeded" "$work/pages/catalog.out"
    printf '%s\n' reader | cmp - "$work/bin/readers"
    ./dx help --sexp --commands | cmp - "$work/pages/command-catalog.out"
    ./dx help --targets examples/greet | grep -Fx '  dx run --target greet' >/dev/null
    printf '%s\n' reader reader reader | cmp - "$work/bin/readers"
    rm "$work/bin/wasmtime"
    ./dx help std array maybe-get > "$work/detail"
    ./dx help std/array/maybe-get | cmp - "$work/detail"
    grep -Fq '@param index' "$work/detail"
    ./dx help --sexp --search std/array/maybe-get | cmp - "$work/pages/member.out"
    ./dx help --sexp --file - < "$work/pages/builtin \"helper\"/buffer" | cmp - "$work/pages/unsaved.out"
    status=0
    ./dx help --search missing-dx-help-term 2> "$work/unseeded.err" || status=$?
    [[ $status == 2 ]] || false
    cmp "$work/unseeded.err" "$work/pages/missing-term.err"
    [[ ! -e $DX_CACHE_DIR ]] || false
    # A completion cannot follow a link or block on a non-regular module.
    ln -s array.dx std/linked.dx
    mkfifo std/pipe.dx
    ./dx --dx-complete help std/linked/ | cmp - /dev/null
    ./dx --dx-complete help std/pipe/ | cmp - /dev/null
    unlink std/linked.dx
    unlink std/pipe.dx
    ./dx --dx-complete help std/array/ge | cmp - <(printf 'std/array/get\0')
    [[ ! -e $DX_CACHE_DIR ]] || exit 1
    # A module needs only its own templates, including edits with unchanged timestamps.
    mv tools/builtin/array-write.dx "$work/unrelated"
    status=0
    ./dx help std/array/get > "$work/unavailable" 2> "$work/template.err" || status=$?
    [[ $status == 2 && ! -s $work/unavailable ]] || false
    printf '%s\n' 'Cannot package operation example array-write.dx' \
      'Cannot read documentation for std/array/get.' | cmp - "$work/template.err"
    file=tools/builtin/arithmetic.dx
    cp -p "$file" "$work/original"
    sed 's/Adds two values/Sums two values/' "$file" > "$work/revised-template"
    touch -r "$file" "$work/revised-template"
    mv "$work/revised-template" "$file"
    ./dx help std/i64/+ | grep -F 'Sums two values.' > "$work/live-template"
    mv "$work/original" "$file"
    mv "$work/unrelated" tools/builtin/array-write.dx
    rm "$work/bin/mktemp"
    [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -f $root/lib/dx.wasm ]] || exit 0
    cp "$root/lib/dx.wasm" "$tree/lib/"
    # An unavailable cache must not consume the caller's source or require Node.
    DX_CACHE_DIR="$work/detail" ./dx help std/text/format | cmp - "$work/pages/format.out"
    DX_CACHE_DIR="$work/detail" ./dx help --file - < "$work/pages/builtin \"helper\"/partial" | cmp - "$work/pages/partial.out"
    ./dx help std/i64/+ > "$work/integer" &
    first=$!
    printf '%s\n' '; A local value.' '(export/fn local [] i32/T 1)' | ./dx help --file - local > "$work/local"
    wait "$first"
    grep -Fq 'Adds two values.' "$work/integer"
    grep -Fq 'A local value.' "$work/local"
    printf '%s\n' '(import missing)' '; A local value.' '(export/fn local [] i32/T 1)' > "$work/source.dx"
    ./dx help --file "$work/source.dx" --search VALUE > "$work/plain"
    grep -Fxq "$work/source.dx/local  A local value." "$work/plain"
    ./dx help --sexp --file - --search VALUE < "$work/source.dx" > "$work/filtered"
    grep -Fq '(location 3 34 45)' "$work/filtered"
    # After the concurrent cold requests only the reader should run.
    cat > "$work/bin/wasmtime" <<'ENGINE'
#!/bin/bash
for arg in "$@"; do
  if [[ $arg == */lib/dx.wasm ]]; then exit 48; fi
done
exec "$HELP_ENGINE" "$@"
ENGINE
    chmod +x "$work/bin/wasmtime"
    ./dx help --sexp std > "$work/catalog"
    # Standard pages are live inputs even when the compiler did not import them.
    printf '%s\n' '; Newly added.' '(export/fn item [] i32/T 1)' > std/sample-doc.dx
    ./dx help std/sample-doc/item > "$work/new"
    grep -Fq 'Newly added.' "$work/new"
    printf '%s\n' '; Now updated.' '(export/fn item [] i32/T 1)' >| std/sample-doc.dx
    ./dx help std/sample-doc/item > "$work/revised"
    grep -Fq 'Now updated.' "$work/revised"
    ./dx help --search 'Now updated.' > "$work/search"
    grep -Fq 'std/sample-doc/item' "$work/search"
    grep -Fq '(builtin (immutable-array/get ' "$work/catalog"
    ./dx help --search 'Adds two values.' > "$work/before"
    grep -Fq 'std/i64/+' "$work/before"
    file=tools/builtin/arithmetic.dx
    sed 's/Adds two values/Sums two values/' "$file" > "$work/changed"
    touch -r "$file" "$work/changed"
    mv "$work/changed" "$file"
    ./dx help std/i64/+ > "$work/updated"
    grep -Fq 'Sums two values.' "$work/updated"
    ./dx help --search 'Sums two values.' > "$work/after"
    grep -Fq 'std/i64/+' "$work/after"
    rm "$work/bin/wasmtime"
    # An edited reader must replace the command even with unchanged size and timestamp.
    sed 's/Unknown symbol/Missing symbol/' support/help.dx > "$work/reader"
    touch -r support/help.dx "$work/reader"
    mv "$work/reader" support/help.dx
    status=0
    ./dx help std/i64/absent 2> "$work/diagnostic" || status=$?
    [[ $status == 2 ]] || false
    grep -Fq 'Missing symbol absent.' "$work/diagnostic"
  )
  check_unseeded_help
fi
# The verifier gets its own working compiler after the offline invocations have finished.
if [[ $# != 0 ]]; then export DX_COMPILER="$root/lib/dx.wasm"; fi
export DX_CACHE_DIR="$work/verify"
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && ${1-} == --native ]]; then
  "$root/dx" run --read-dir "$work/pages" "$repo/verify/help.dx" ${pages[@]+"${pages[@]}"}
else
  # Check the same pages with Wasmtime when the native directory runner is optional.
  "$root/dx" build "$repo/verify/help.dx" -o "$work/help.wasm"
  wasmtime run --dir "$work/pages::." "$work/help.wasm" ${pages[@]+"${pages[@]}"}
fi
[[ ! -e $work/bin/calls ]] || { echo 'Offline help started Node' >&2; exit 1; }
