#!/usr/bin/env bash
# Runs the inspection commands printed in the guides against the files that they name.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
repo=$PWD
source "$repo/tools/scratch.sh"
source "$repo/tests/release-loop.sh"
work=$(scratch_directory guide-queries)
trap 'rm -rf -- "$work"' EXIT
export PATH="$repo:$PATH"

# Require a real query on every page even if the page also shows command help.
# Placeholders are upper case and dx.wasm stands for a compiler that the reader supplies.
for page in .claude/skills/dx/references/commands/{positions,types}.md docs/guide/inspection.md; do
  grep -oE '`\./dx (type|definition|references) [^`]+`' "$page" | tr -d '`' |
    grep -vE '(^|[ (])[A-Z]+($|[ )])| dx\.wasm | --help$' > "$work/commands"
  while IFS= read -r command; do
    if ! bash -c "$command" < /dev/null > "$work/out" 2> "$work/err" || [[ $(< "$work/out") != '[{'*'}]' ]] ||
       grep -qE '"(definition|type)":null' "$work/out"; then
      printf '%s: no answer for %s\n' "$page" "$command" >&2
      cat "$work/err" >&2
      exit 1
    fi
  done < "$work/commands"
done

# A module exports only what its source declares, including helpers reached through an import.
guide=$repo/docs/guide/wasm.md
mkdir "$work/module"
cd "$work/module"
ln -s "$repo/dx" dx
release_example "$guide" bash 1 'Pipe source and binary data' > pipe.sh
bash pipe.sh
[[ $(wasmtime run -W gc=y,function-references=y,tail-call=y --invoke answer rebuilt.wasm 2> /dev/null) == 42 ]] || false
release_example "$guide" sh 1 'Resolve local imports' | sed 's/^project=.*/project=$PWD/' > imports.sh
bash imports.sh
[[ $(wasmtime run -W gc=y,function-references=y,tail-call=y --invoke answer main.wasm 2> /dev/null) == 42 ]] || false
