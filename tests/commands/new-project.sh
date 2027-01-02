#!/usr/bin/env bash
# Exercises both starter projects from outside the installation with Node blocked.
set -euCo pipefail
unset CDPATH DX_COMPILER
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory new-project)
trap 'rm -rf -- "$work"' EXIT
[[ $# == 2 ]] || exit 2
case $1 in
  --compiler)
    dx=$repo/dx
    export DX_COMPILER=$2
    if [[ $DX_COMPILER != /* ]]; then DX_COMPILER=$PWD/$DX_COMPILER; fi ;;
  --package) dx=$(cd -P -- "$2" && pwd)/dx ;;
  *) exit 2 ;;
esac
# Resolve the default SDK before giving the generated projects an empty home.
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
mkdir "$work/bin" "$work/home"
export HOME=$work/home DX_CACHE_DIR=$work/cache PATH=$work/bin:$PATH
printf '%s\n' '#!/bin/sh' 'echo node >> "$HOME/calls"' 'exit 99' > "$work/bin/node"
chmod +x "$work/bin/node"
cd -P -- "$work"

reject() {
  local status=0 expected=$1
  shift
  "$dx" new "$@" >| out 2>| err || status=$?
  if [[ $status != "$expected" || -s out || ! -s err ]]; then
    cat out err >&2
    echo "Expected status $expected for dx new $*, got $status" >&2
    exit 1
  fi
}
reject 2
reject 2 --name
reject 2 --lib --lib repeated
reject 2 --unknown
reject 2 hello extra
reject 2 'my tool'
grep -Fq -- '--name' err
reject 2 --name 'true' reserved
reject 2 --name 'bad") (source "other' injected
[[ ! -e 'my tool' && ! -e reserved && ! -e injected && ! -e repeated ]] || false
# The project directory follows the caller's creation mask along with the files inside it.
(umask 027; "$dx" new shared >| out)
[[ -z $(find shared -type d ! -perm 750) && -z $(find shared -type f ! -perm 640) ]] || false
# Run the guide as written, then exercise other names and an explicit target.
export PATH=${dx%/*}:$PATH
starter() {
  "$dx" run "$repo/tools/release-example.dx" sh "$1" 'Create a named project' < "$repo/docs/guide/cli.md" > "$2.sh"
  bash -eu "$2.sh" > "$2.out"
}
starter 1 command
grep -Fq 'ok greeting.test.dx · greet Ada' command.out
grep -Fxq 'Hello, Ada!' command.out
grep -Fxq 'Hello, world!' command.out
starter 2 library
grep -Fxq '(import labels/greeting)' library.out
grep -Fxq '"Hello, Ada!" : text/T' library.out
[[ ! -e 'shared labels/main.dx' ]] || false
"$dx" fmt --check hello 'shared labels'
mkdir 'work space'
"$dx" new 'work space/hello-2/'
(
  cd 'work space/hello-2'
  "$dx" check .
  "$dx" run . --help > help
  grep -Fq 'Usage: hello-2 ' help
  "$dx" build --target hello-2 -o hello.wasm
  wasmtime run hello.wasm | grep -Fx 'Hello, world!'
)
# The caller's own target cannot stand in for the requested project.
(
  cd 'work space'
  printf '%s\n' '(library "parent" (target parent (command "missing.dx")))' >lib.dx
  "$dx" check hello-2
  "$dx" run hello-2/ Ada | cmp - <(printf 'Hello, Ada!\n')
  "$dx" build "$PWD/hello-2" -o child.wasm
  cmp child.wasm hello-2/hello.wasm
  mkdir hello-2/src
  mv hello-2/main.dx hello-2/src/start.dx
  # Warm the loose entry with a different import before selecting it through the manifest.
  sed 's/Hello, /Loose, /' hello-2/greeting.dx >hello-2/src/greeting.dx
  "$dx" run hello-2/src/start.dx Ada | cmp - <(printf 'Loose, Ada!\n')
  printf '%s\n' '(library "child" (target greet (command "src/start.dx")))' >| hello-2/lib.dx
  "$dx" check --workspace . hello-2
  "$dx" run --workspace . hello-2 Lin | cmp - <(printf 'Hello, Lin!\n')
  "$dx" build --workspace . hello-2 -o nested.wasm
  (
    cd hello-2
    "$dx" run --workspace .. --target greet Ada | cmp - <(printf 'Hello, Ada!\n')
    "$dx" build --workspace .. --target greet -o ../explicit.wasm
  )
  cmp nested.wasm explicit.wasm
  "$dx" build hello-2
  cmp nested.wasm hello-2/src/start.wasm
  "$dx" run hello-2/src/start.dx Ada | cmp - <(printf 'Loose, Ada!\n')
  if "$dx" check --workspace hello-2 ../hello >out 2>err; then exit 1; fi
  grep -Fq 'project inside the workspace' err
  if "$dx" run '../shared labels' >| out 2>| err; then exit 1; fi
  grep -Fq 'no command target' err
  # Explicit grants start in the caller's directory, independently of the source workspace.
  mkdir data reader reader/data
  printf '%s' caller >data/note.txt
  printf '%s' project >reader/data/note.txt
  printf '%s\n' '(library "reader" (target show (command "print.dx")))' >reader/lib.dx
  cat >reader/print.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-text "note.txt")
    ((Ok value) (cli/println value))
    ((Err _) (cli/println "no access"))))
DX
  "$dx" run --workspace . reader | cmp - <(printf 'no access\n')
  # A directory grant needs an installed runner or the optional Wasmtime C SDK.
  runners=${dx%/*}/lib
  case $HOSTTYPE in arm64|aarch64) runners+=/${OSTYPE%%[-0-9]*}-arm64 ;; esac
  if [[ -x $runners/read-host || -f $sdk/include/wasmtime.h ]]; then
    WASMTIME_C_API=$sdk "$dx" run --workspace . --read-dir data reader | cmp - <(printf 'caller\n')
  else
    echo 'Skipped the directory grant check without a native runner or Wasmtime C SDK' >&2
  fi
  mv hello-2/src hello-2/original
  ln -s original hello-2/src
  if "$dx" build hello-2 -o nested.wasm >| out 2>| err; then exit 1; fi
  grep -Fq 'regular command entry' err
  cmp nested.wasm explicit.wasm
)
# Add a local library and a package from a nested directory at the same time.
mkdir -p registry/stable/text
cp -R 'shared labels' registry/stable/text/words
(
  cd registry/stable/text/words
  printf '%s\n' '(library "words" (expose greeting))' >| lib.dx
  sed 's/Hello, /Welcome, /' greeting.dx > next
  mv next greeting.dx
)
# A second package implements just the separator used in the guide.
mkdir -p registry/extras/display
printf '%s\n' '(library "small-page" (expose view))' > registry/extras/display/lib.dx
cat > registry/extras/display/view.dx <<'DX'
(import std/text)

; Keeps the greeting as plain text.
(export/fn text [(value text/T)] text/T value)

; Escapes the separator between the two sample names.
(export/fn render [(value text/T)] text/T
  (text/join (text/split value "&") "&amp;"))
DX
git -C registry init -q --template=
git -C registry add stable/text/words/{lib,greeting}.dx extras/display
git -C registry -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false \
  -c core.hooksPath=/dev/null commit -qm Words
revision=$(git -C registry rev-parse HEAD)
mkdir offline
printf '%s\n' '#!/bin/sh' 'echo git >> "$HOME/calls"' 'exit 92' > offline/git
chmod +x offline/git
online=$PATH
export PATH=$PWD/offline:$PATH
"$dx" fetch --workspace . --prepare-update review --add-path labels '../shared labels' \
  --add-git words ../registry "$revision" --directory stable/text/words hello
cmp hello/lib.dx review/base/lib.dx
[[ ! -e review/dx.lock && ! -e hello/dx.lock ]] || false
"$dx" fetch --workspace . --plan --candidate review hello > plan
grep -Fq '"directory":"stable/text/words"' plan
grep -Fq "$revision" plan
PATH=$online "$dx" fetch --workspace . --resolve-update review hello
cmp hello/lib.dx review/base/lib.dx
[[ ! -e hello/dx.lock && -s review/dx.lock ]] || false
preview=(--workspace . --project hello --candidate review)
[[ $("$dx" eval "${preview[@]}" --import labels/greeting '(greeting/message "Ada")') == '"Hello, Ada!" : text/T' ]] || exit 1
[[ $("$dx" eval "${preview[@]}" --import words/greeting '(greeting/message "Ada")') == '"Welcome, Ada!" : text/T' ]] || exit 1
cmp hello/lib.dx review/base/lib.dx
[[ ! -e hello/dx.lock ]] || exit 1
cat > hello/consumer.test.dx <<'DX'
(import labels/greeting :as local)
(import std/text)
(import words/greeting :as remote)

(test "use both proposed dependencies"
  (and (text/= (local/message "Ada") "Hello, Ada!")
    (text/= (remote/message "Ada") "Welcome, Ada!")))
DX
"$dx" test --workspace . --candidate review hello/consumer.test.dx
"$dx" fetch --workspace . --accept-update review hello
cmp hello/lib.dx review/lib.dx
cmp hello/dx.lock review/dx.lock
"$dx" test --workspace . hello/consumer.test.dx
# Replay the walkthrough with the independent local package and no network dependency.
# Only the resolution command can see Git.
(
  mkdir walkthrough
  cd walkthrough
  source_block() {
    "$dx" run "$repo/tools/release-example.dx" sh 1 "$1" < "$repo/docs/guide/first-package.md" > "$2.sh"
  }
  source_block 'Start with a plain greeting' start
  source_block 'Review the proposed changes' prepare
  source_block 'Resolve the proposal' resolve
  source_block 'Try a call' call
  source_block 'Write the revision separately' write
  source_block 'Check the revision before saving it' preview
  source_block 'Send the review' transfer
  source_block 'Restore without Git' restore
  source_block 'Accept the change' accept
  repository=../../registry
  package_dir=extras/display
  source ./start.sh > start.out
  grep -Fxq 'Hello, Ada & Lin!' start.out
  cp hello/main.dx original.dx
  source ./prepare.sh > plan
  grep -Fxq '  + labels  path "../labels"' plan
  grep -Fxq '  + page  git "../../registry"  directory "extras/display"' plan
  grep -Fxq '  + "../../registry"  direct pins only' plan
  grep -Fxq "      commit $revision" plan
  grep -Fxq "      $revision" plan
  "$dx" fetch --workspace . --plan --summary hello > current-plan
  printf '%s\n' 'Fetch plan for "hello"' 'No direct dependencies.' 'No Git access.' | cmp - current-plan
  [[ ! -e review/dx.lock && ! -e hello/dx.lock ]] || exit 1
  (export PATH=$online; source ./resolve.sh)
  source ./call.sh > call.out
  grep -Fq '(depend "page" "small-page")' call.out
  grep -Fxq '"Hello, Ada &amp; Lin!" : text/T' call.out
  source ./write.sh
  source ./preview.sh > preview.out
  grep -Fxq 'ok hello/main.dx · escapes the separator' preview.out
  printf '%s\n' 'Hello, Ada &amp; Lin!' 'Hello, Ada & Lin!' > expected
  tail -n 2 preview.out | cmp - expected
  cmp hello/lib.dx review/base/lib.dx
  cmp hello/main.dx original.dx
  [[ ! -e hello/dx.lock ]] || exit 1
  source ./transfer.sh
  [[ ! -e hello/_build && ! -e hello/dx.lock ]] || exit 1
  export DX_CACHE_DIR=$PWD/cold-cache
  source ../restore.sh > restored
  grep -Fxq 'Hello, Ada & Lin!' restored
  cmp hello/lib.dx review/base/lib.dx
  cmp hello/main.dx ../original.dx
  [[ ! -e hello/dx.lock ]] || exit 1
  source ../accept.sh > accepted
  grep -Fxq '2 passed, 0 failed, 0 file errors' accepted
  printf '%s\n' 'Hello, Ada &amp; Lin!' 'Hello, Ada &amp; Lin!' > expected
  tail -n 2 accepted | cmp - expected
  cmp hello/lib.dx review/lib.dx
  cmp hello/dx.lock review/dx.lock
  cmp review/original.dx ../original.dx
  cmp hello/main.dx ../next.dx
)
export PATH=$online

# A second invocation cannot replace an edited source or turn the library into a command.
printf '%s\n' '; local edit' >> 'shared labels/greeting.dx'
reject 1 --name tool 'shared labels'
[[ ! -e 'shared labels/main.dx' ]] || false
tail -n 1 'shared labels/greeting.dx' | grep -Fxq '; local edit'
ln -s absent linked
reject 1 linked
[[ -L linked && ! -e absent ]] || false
# Name the actual problem with a destination instead of a shell error or an unrelated rule.
grep -Fxq 'Expected a new project directory but linked already exists.' err
reject 1 --name tool 'shared labels'
grep -Fxq 'Expected a new project directory but shared labels already exists.' err
reject 1 missing/tool
grep -Fxq 'Cannot open the parent directory of missing/tool.' err
reject 1 --name tool 'two::parts'
grep -Fxq 'Expected a new project directory without :: in its path: two::parts' err
[[ ! -e missing && ! -e 'two::parts' ]] || false
[[ -z $(find . -name '.dx-export-*' -print -quit) && ! -e $HOME/calls ]] || false
