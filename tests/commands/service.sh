#!/usr/bin/env bash
# Tests the checkout or installed service commands with Git and Node blocked at launch.
set -euCo pipefail
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory service-test)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
dx=${2:-$repo/dx}
setup_path=$PATH
cd "$work"
mkdir bin
cat >bin/git <<'BLOCK'
#!/usr/bin/env bash
printf '%s\n' "$0" >> "${0%/*}/used"
exit 77
BLOCK
chmod +x bin/git
ln -s git bin/node
export PATH="$work/bin:$PATH"
"$dx" example catalog 'sample project'
"$dx" deps --registry --affected . --print0 'sample project' | cmp - <(printf '.\0')
"$dx" deps --registry --pin-group . --print0 'sample project' | cmp - <(printf '.\0')
file='sample project/greet.dx'
cp "$file" 'one file.dx'
printf '%s\n' '(fn unrelated [] unit/T ())' >'sample project/dx-service.dx'
ln -s missing 'sample project/unrelated'
"$dx" cli "$file" --help | grep -Fx 'greet  Greet someone.'
"$dx" cli "$file" greet --help | grep -F -- '--name TEXT'
"$dx" cli --workspace . "$file" greet --name Ada | cmp - <(printf 'Hello, Ada!\n')
"$dx" cli "$file" greet --name '' --loud=false | cmp - <(printf 'Hello, !\n')
"$dx" cli "$file" greet --name --port | cmp - <(printf 'Hello, --port!\n')
"$dx" cli "$file" greet --name=other.dx --loud | cmp - <(printf 'HELLO, other.dx!\n')
mkdir 'relative scratch'
TMPDIR='relative scratch/' "$dx" cli 'one file.dx' greet --name Ada | cmp - <(printf 'Hello, Ada!\n')
TMPDIR='relative scratch/' "$dx" cli "$file" greet --name Ada | cmp - <(printf 'Hello, Ada!\n')
rmdir 'relative scratch'
test ! -e 'sample project/dx-service-1.dx'
cmp "$file" 'one file.dx'
test ! -e 'sample project/_build'
test ! -e 'sample project/dx.lock'

reject() {
  local status=0 message=$1
  shift
  "$dx" "$@" </dev/null >|out 2>|err || status=$?
  if [[ $status != 2 || -s out ]] || ! grep -Fq -- "$message" err; then
    cat out err >&2
    exit 1
  fi
}
reject 'Only cli' mcp "$file" --port 9000
reject 'only once' rest --port 9000 --port 9001 "$file"
reject 'Expected --port' rest "$file"
reject 'Expected --port' jsonrpc --timeout 100 "$file"
reject '1 through 65535' jsonrpc --port 65536 "$file"
reject '1 through 1024' rest --port 9000 --count 0 "$file"
reject '1 through 30000' rest --port 9000 --timeout 30001 "$file"
reject 'Unknown option' jsonrpc --invalid "$file"
reject 'regular file' cli missing.dx
status=0
"$dx" cli "$file" greet --name Ada --name Jo >|out 2>|err || status=$?
[[ $status == 1 && ! -s out ]] || false
grep -Fx 'duplicate field name' err

# Errors in generated calls belong to the service while actual source errors retain their spans.
reject_service() {
  local status=0 message=$1
  shift
  "$dx" "$@" </dev/null >|out 2>|err || status=$?
  if [[ $status != 1 || -s out ]] || ! grep -Fq -- "$message" err || grep -Eq 'dx-service[.-]|snippet\.dx' err; then
    cat out err >&2
    exit 1
  fi
}
sed 's|^(export/fn handle |(fn handle |' "$file" >'sample project/private.dx'
reject_service 'sample project/private.dx: dx rest: export handle' rest --port 9000 'sample project/private.dx'
sed 's|^(export/fn handle |(fn original |' "$file" >'invalid handler.dx'
printf '\n(export/fn handle [] i32/T 7)\n' >>'invalid handler.dx'
reject_service 'invalid handler.dx: dx mcp: handle must match call/Handler' mcp 'invalid handler.dx'
printf '(export/fn catalog [] i32/T ())\n' >'bad body.dx'
reject_service 'bad body.dx:1:29: function result expects i32/T' cli 'bad body.dx'
printf '(export/fn catalog [] i32/T 42)\n' >'bad result.dx'
reject_service 'bad result.dx: dx cli: catalog must return catalog/Catalog, got i32/T' cli 'bad result.dx'

printf '(import greet)\n' >unrelated.dx
reject_service 'unrelated.dx:1:1: greet.dx: not found' cli unrelated.dx
reject_service 'unrelated.dx: expected a lib.dx library declaration' cli --workspace . unrelated.dx

# The entry chooses the nested query while its own import chooses the source root's query.
nested='nested project/src/inbox/query.dx'
mkdir -p "${nested%/*}"
cat >'nested project/lib.dx' <<'DX'
(library "nested" (source "src") (depend protocol (path "../sample project/.deps/vendor/service")))
DX
printf '; Returns the greeting prefix.\n(export/fn hello [] text/T "Hello, ")\n' >'nested project/src/query.dx'
{
  printf '(import query)\n'
  sed 's/"Hello, "/(query\/hello)/' "$file"
} >"$nested"
"$dx" cli --workspace . "$nested" greet --name --workspace | cmp - <(printf 'Hello, --workspace!\n')
reject_service 'query.dx: not found' cli "$nested"
reject_service 'expected a lib.dx library declaration' cli --workspace 'nested project/src' "$nested"
reject_service 'inside the granted workspace' cli --workspace 'sample project' "$nested"
cp "$file" 'nested project/query.dx'
reject_service 'expected a local .dx module under nested project/src' cli --workspace . 'nested project/query.dx'
cp 'sample project/private.dx' "${nested%/*}/private.dx"
reject_service "${nested%/*}/private.dx: dx rest: export handle" rest --workspace . --port 9000 "${nested%/*}/private.dx"
sed 's|^(export/fn catalog \[\]|(export/fn catalog [(x i32/T)]|' "$file" >"${nested%/*}/argument.dx"
reject_service 'catalog must take no arguments' jsonrpc --workspace . "${nested%/*}/argument.dx"
cp 'bad body.dx' "${nested%/*}/body.dx"
reject_service "${nested%/*}/body.dx:1:29: function result expects i32/T" cli --workspace . "${nested%/*}/body.dx"
ln -s "${nested%/*}" linked
reject_service 'Cannot resolve service file: linked/query.dx' cli --workspace . linked/query.dx
ln -s query.dx "${nested%/*}/alias.dx"
reject 'regular file' cli --workspace . "${nested%/*}/alias.dx"
test ! -e "${nested%/*}/dx-service.dx"

# A silent notification between two requests must leave the reply order intact.
cat >rpc-input <<'JSON'
{"jsonrpc":"2.0","method":"greet","params":{"name":"Ada"},"id":1}
{"jsonrpc":"2.0","method":"greet","params":{"name":"Silent"}}
{"jsonrpc":"2.0","method":"greet","params":{"name":"Bo","loud":true},"id":"two"}
JSON
"$dx" jsonrpc "$file" <rpc-input >rpc
cmp rpc - <<'JSON'
{"jsonrpc":"2.0","id":1,"result":"Hello, Ada!"}
{"jsonrpc":"2.0","id":"two","result":"HELLO, Bo!"}
JSON

"$dx" jsonrpc --workspace . "$nested" <rpc-input | cmp - rpc

# Make a separate Git origin from the installed runtime sources and grant Git only during setup.
prepare_service_pin() (
  export PATH=$setup_path
  source "$repo/tests/commands/git-fixture.sh"
  cp -R 'sample project/.deps/vendor' registry
  fixture_git -C registry init -q
  fixture_git -C registry add .
  fixture_git -C registry commit -qm 'Service packages'
  commit=$(git -C registry rev-parse HEAD)
  mkdir 'locked project'
  cp "$file" 'sample project/greet.test.dx' 'locked project/'
  printf '(library "locked-greeting" (depend protocol (git "../registry" "%s" "service")))\n' "$commit" >'locked project/lib.dx'
  "$dx" fetch 'locked project'
  "$dx" fetch --locked 'locked project'
  cp 'locked project/dx.lock' original.lock
  mv registry disconnected
)
prepare_service_pin
check_locked_service() (
  cd 'locked project'
  chmod a-w . dx.lock
  trap 'chmod u+w . dx.lock' EXIT
  "$dx" test . | tail -1 | cmp - <(printf '1 passed, 0 failed, 0 file errors\n')
  "$dx" cli greet.dx greet --name Ada | cmp - <(printf 'Hello, Ada!\n')
  "$dx" jsonrpc greet.dx <../rpc-input | cmp - ../rpc
  cmp ../original.lock dx.lock
  cmp '../sample project/greet.dx' greet.dx
)
check_locked_service

"$dx" mcp --workspace . "$nested" >early <<'JSON'
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":"too soon","method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}}}
JSON
cmp early - <<'JSON'
{"jsonrpc":"2.0","id":"too soon","error":{"code":-32002,"message":"Server not initialized"}}
JSON
"$dx" mcp "$file" >mcp <<'JSON'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"fixture","version":"1"},"capabilities":{}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"other"}}
JSON
test "$(wc -l <mcp)" -eq 4
sed -n '1p' mcp | grep -F '"protocolVersion":"2025-11-25"'
sed -n '2p' mcp | grep -F '"required":["name"]'
sed -n '3p' mcp | grep -Fx '{"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Hello, Ada!"}],"isError":false}}'
sed -n '4p' mcp | grep -F '"code":-32602'
test ! -e bin/used

if [[ ${1-} == --native ]]; then
  "$dx" run --allow-listen 127.0.0.1:9000 "$repo/tests/fixtures/tcp-interim.dx"
  python3 -IS "$repo/tests/fixtures/service-client.py" "$dx" "$file"
fi
test ! -e bin/used
test ! -e 'sample project/_build'
test ! -e 'sample project/dx.lock'
echo 'Service commands used the offline catalog and left the project unchanged'
