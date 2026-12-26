build_trace
build_driver conditional-depth/generate
"${engine[@]}" --dir "$work::." "$work/generate.wasm"
cp tests/wasm/conditional-depth/folded.dx "$work/"
modules=(--preload "host=$work/trace.wasm")
if [[ $group == "$suite" ]]; then
  build_driver conditional-depth/absent module
  modules+=(--preload "absent=$work/absent.wasm")
fi
cases=(right left condition folded)
for name in "${cases[@]}"; do
  if [[ $name == folded ]]; then export_provider "$name" choose
  else export_provider "$name" run; fi
  modules+=(--preload "$name=$work/$name.wasm")
done
if [[ $group == "$suite" ]]; then
  for name in "${cases[@]}"; do compile_provider "$name"; done
else
  compile_batch "${cases[@]}"
  # Replace the same input between replies to exercise resident invalidation at depth.
  source "$work/stdio-session.sh"
  cp "$work/right.dx" "$work/main.dx"
  start_session ./dx build --compiler "$selected" --stdio "$work/main.dx" -o "$work/current.wasm"
  for name in "${cases[@]}"; do
    if [[ $name != right ]]; then cp "$work/$name.dx" "$work/main.dx"; fi
    printf 'build\n' >&3
    expect_line '{"ok":true}' 30
    cmp "$work/current.wasm" "$work/$name.wasm"
  done
  stop_session
  trap - EXIT
fi
build_driver conditional-depth/check
"${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"
