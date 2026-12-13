# Shared by one-shot and resident builds. The caller supplies a private
# working directory and a nonempty second argument for source maps.
work=$1
# Older assemblers accept switch but encode it as today's resume_throw_ref.
# Ignore quoted import, export and debug names when inspecting generated WAT.
if awk '/\(switch \$cont/ { gsub(/"([^"\\]|\\.)*"/, ""); if (/\(switch \$cont[0-9]+ /) found=1 } END { exit !found }' "$work/command.wat"; then
  encoding=$(printf '(module (func (switch 0 0)))' | wasm-tools parse - | tail -c4 | od -An -tx1 | tr -d ' \n')
  if [[ $encoding != e600000b ]]; then
    echo 'This wasm-tools cannot encode switch opcode 0xe6. Use wasm-tools 1.264.0 or another assembler version with that encoding.' >&2
    exit 2
  fi
fi
# The WAT writer starts explicitly named modules with (module $".
# Assemble and discard generated names in one pass for ordinary builds.
if [[ -n $2 ]] || [[ $(head -c 10 "$work/command.wat") == '(module $"' ]]; then
  wasm-tools parse "$work/command.wat" -o "$work/command.wasm"
else
  wasm-tools strip -d '^name$' "$work/command.wat" -o "$work/command.wasm"
fi
