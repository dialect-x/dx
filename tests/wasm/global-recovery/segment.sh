wasm-tools parse "$fixtures/segment.wat" -o "$work/segment.wasm"
recover_source segment segment-all
recover_source segment segment-selected run

# Append a name subsection with a valid first entry and a truncated second entry.
# Discard all names for that segment kind, including those in the original section.
for map in data elements; do
  cp "$work/segment.wasm" "$work/broken-$map.wasm"
  if [[ $map == data ]]; then subsection='\x09'; else subsection='\x08'; fi
  printf '\x00\x0c\x04name%b\x05\x02\x01\x01A\x02' "$subsection" >>"$work/broken-$map.wasm"
  recover_source "broken-$map" "fallback-$map"
done
compile_recovered segment-all segment-selected fallback-data fallback-elements

for fragment in '(data prefix heap ' '(passive-data payload ' '(passive-data d2 ' \
    '(passive-elements entries ' '(passive-elements e2 ' '(data/drop payload)' \
    '(elements/drop entries)' '(data/drop d2)' '(elements/drop e2)'; do
  grep -Fq "$fragment" "$work/segment-all.dx"
done
for module in segment-all segment-selected; do
  grep -Fq '(table/init slots entries ' "$work/$module.dx"
  grep -Fq '(memory/init heap payload ' "$work/$module.dx"
done
grep -Fq '(memory/init heap d1 ' "$work/fallback-data.dx"
grep -Fq '(elements/drop entries)' "$work/fallback-data.dx"
grep -Fq '(table/init slots e1 ' "$work/fallback-elements.dx"
grep -Fq '(data/drop payload)' "$work/fallback-elements.dx"

for module in segment segment-all segment-selected fallback-data fallback-elements; do
  if [[ $module == segment-selected ]]; then
    inspect "$module" run
  else
    inspect "$module" run retry
  fi
  {
    binary_module "$module"
    echo '(assert_return (invoke "run") (i32.const 0x4243))'
    echo '(assert_trap (invoke "run") "out of bounds memory access")'
    if [[ $module != segment-selected ]]; then
      echo '(assert_trap (invoke "retry") "out of bounds table access")'
    fi
  } >>"$work/check.wast"
done
