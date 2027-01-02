#!/usr/bin/env bash
# Exercises single compiler builds from a clean checkout without Node.
set -euCo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-bootstrap-command.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
seed=$1
adapter=$2
driver=$3
mkdir "$work/one pass"
command="$work/one pass/command.wasm"
module="$work/one pass/module.wasm"
tools/bootstrap.sh --command "$command" "$seed"
tools/bootstrap.sh --module "$module" "$seed"
cmp "$command" "$seed"
cmp "$module" "$adapter"

# Check all four timing columns and the edited generic parameter types without Node.
DX_COMPILER="$command" bash bench/callback-input.sh 1 "$module" generic > "$work/generic"
grep -Fqx 'shape size base-inferred base-typed inferred typed' "$work/generic"
for size in 16 64 128; do
  grep -Eq "^generic $size( [0-9]+[.][0-9]{3}){4}$" "$work/generic"
done

# Exercise the module clients with only the bootstrap tools on PATH.
if ! bash tests/run-wasm.sh --modules --compiler "$command" 2> "$work/modules.err"; then
  cat "$work/modules.err" >&2
  exit 1
fi
bash tests/run-wasm.sh --abi --compiler "$command"
effects=(bash verify/effect.sh --compiler "$command")
selected=$("${effects[@]}" --list --model caughtCases --model pipelineExits --model caughtCases)
[[ $selected == $'pipelineExits 64 run\ncaughtCases 64 run' ]] || false
# Cover every mode and fixture source on the minimal PATH before the full command suite.
"${effects[@]}" --model callbacks --model pipelineExits --model caughtCases --model alternatives \
  --model resultProducers --model resultPayloads --model resultFields --model partial --model nestedPulls
mutations=("${effects[@]}" --model callbacks --model genericResults --model payloads --mutate)
started=$SECONDS
DX_CACHE_DIR="$work/edit cache" "${mutations[@]}" > "$work/callbacks"
echo "Effect mutations with an empty cache $((SECONDS - started))s"
grep -Fqx 'Matched 240 checker replies and 60 Wasm modules with row substitution disabled' "$work/callbacks"
grep -Fqx 'Mutation rejected a safe discarded callback after changing the error type' "$work/callbacks"
grep -Fqx 'Mutation hid a reachable import from the report:' "$work/callbacks"
grep -Fqx 'Mutation accepted and executed a reachable import:' "$work/callbacks"

# Keep a valid binary and rebuild entries with stale inputs or changed bytes.
cache="$work/edit cache/effect-v1"
ln "$cache/rows.wasm" "$work/reused"
ln "$cache/collision.wasm" "$work/stale"
cp "$cache/bound-callbacks.wasm" "$work/expected"
read -r _ digest < "$cache/collision.inputs"
echo "stale $digest" >| "$cache/collision.inputs"
printf 'damaged' >| "$cache/bound-callbacks.wasm"
started=$SECONDS
DX_CACHE_DIR="$work/edit cache" "${mutations[@]}" > "$work/repeated"
echo "Effect mutations with two damaged entries $((SECONDS - started))s"
cmp "$work/callbacks" "$work/repeated"
[[ $cache/rows.wasm -ef $work/reused && ! $cache/collision.wasm -ef $work/stale ]] || false
cmp "$cache/bound-callbacks.wasm" "$work/expected"

reject() {
  local expected=$1
  shift
  if tools/bootstrap.sh "$@" >| "$work/out" 2>| "$work/error"; then exit 1; fi
  if ! grep -Fq "$expected" "$work/error"; then
    printf 'Missing bootstrap diagnostic %s\n' "$expected" >&2
    cat "$work/error" >&2
    exit 1
  fi
}
reject 'Usage:' --command
reject 'Usage:' --check-package
reject 'Usage:' --check-package "$work" --from-adapter "$module" "$driver"
reject 'Expected an extracted dX toolchain' --check-package "$work/one pass" missing.wasm
reject 'Usage:' --module '' "$seed"
reject 'Output already exists' --command "$command" missing.wasm
reject 'Output already exists' --module "$module" missing.wasm
reject 'Output already exists' --cached-command "$command" "$seed"
reject 'Usage:' --cached-command "$work/unused.wasm"
reject 'Usage:' --cached-command "$work/unused.wasm" --from-adapter "$module" "$driver"
cmp "$command" "$seed"
cmp "$module" "$adapter"

# Reuse the same driver in a checkout without a command seed or driver source.
pair=(--from-adapter "$module" "$driver")
reject 'Usage:' --module "$work/bad.wasm" --from-adapter "$module"
reject 'Usage:' "$work/bad" "${pair[@]}"
reject 'Expected an import-free adapter' --command "$work/bad.wasm" --from-adapter "$command" "$driver"
[[ ! -e $work/bad.wasm ]] || false
mkdir "$work"/{compiler,std,tools}
cp -- compiler/*.dx "$work/compiler/"
cp -- std/*.dx "$work/std/"
cp -- tools/bootstrap.sh "$work/tools/"
(
  cd "$work"
  tools/bootstrap.sh --command lookup.wasm "${pair[@]}"
  cmp "$command" lookup.wasm
  mv compiler/adapter.dx original
  echo '(fn broken [] i32/T missing-bootstrap-name)' > compiler/adapter.dx
  reject "compiler/adapter.dx:1:21: unbound name 'missing-bootstrap-name'" --module next.wasm "${pair[@]}"
  [[ ! -e next.wasm && ! -s out ]] || false
  mv -f original compiler/adapter.dx
  tools/bootstrap.sh --module next.wasm "${pair[@]}"
  cmp "$module" next.wasm
  reject 'Output already exists' --module next.wasm "${pair[@]}"
  cmp "$module" next.wasm
)

# A successful process exit cannot certify a valid compiler or the requested interface.
mkdir "$work/bin" "$work/minimal"
for tool in bash cat cp grep link mkdir mktemp rm; do
  ln -s "$(type -P "$tool")" "$work/minimal/$tool"
done
export engine=$(type -P wasmtime)
cat > "$work/bin/wasmtime" <<'SH'
#!/bin/bash
set -euC
# Substitute only the compiler artifact and keep the real reader and validator.
if [[ $1 == compile || $* == *tools/bootstrap-interface.dx* || $* == *../reader.wasm* ]]; then
  exec "$engine" "$@"
fi
if [[ -n ${race-} ]]; then echo winner > "$race"; fi
cat "$reply"
exit "${status:-0}"
SH
chmod +x "$work/bin/wasmtime"
export PATH="$work/bin:$PATH"
bad=$work/bad.wasm
reply=$module reject 'Expected a WASI compiler command' --command "$bad" "$seed"
reply=$command reject 'Expected an import-free compiler module' --module "$bad" "$seed"
wasm-tools parse -o "$work/imports.wasm" <<'WAT'
(module
  (import "host" "call" (func))
  (func (export "build-files"))
  (func (export "build-command"))
  (func (export "compile-module")))
WAT
reply=$work/imports.wasm reject 'Expected an import-free compiler module' --module "$bad" "$seed"
wasm-tools parse -o "$work/no-driver.wasm" <<'WAT'
(module
  (func (export "build-command"))
  (func (export "compile-module")))
WAT
reply=$work/no-driver.wasm reject 'Expected an import-free compiler module' --module "$bad" "$seed"
wasm-tools parse -o "$work/invalid-body.wasm" <<'WAT'
(module (func (export "_start") i32.const 0))
WAT
(
  export PATH="$work/bin:$work/minimal"
  reply=$module reject 'Expected a WASI compiler command' --command "$bad" "$seed"
  reply=$work/imports.wasm reject 'Expected an import-free compiler module' --module "$bad" "$seed"
  reply=$work/no-driver.wasm reject 'Expected an import-free compiler module' --module "$bad" "$seed"
  reply=$work/invalid-body.wasm reject 'type mismatch' --command "$bad" "$seed"
  [[ ! -e $bad ]] || false
)
if reply=$command status=1 tools/bootstrap.sh --command "$bad" "$seed"; then exit 1; fi
[[ ! -e $bad ]] || false
printf 'damaged' > "$work/invalid"
if reply=$work/invalid tools/bootstrap.sh --command "$bad" "$seed" 2>| "$work/error"; then exit 1; fi
[[ ! -e $bad ]] || false
if reply=$command race=$bad tools/bootstrap.sh --command "$bad" "$seed" 2>| "$work/error"; then exit 1; fi
[[ $(<"$bad") == winner ]] || false
shopt -s nullglob
staged=("$work"/.bootstrap-* "$work/one pass"/.bootstrap-*)
(( ${#staged[@]} == 0 )) || false
