build_checker
printf '%s\n' '(import example :as e) (fn run [] i32/T (e/read))' > "$work/entry.dx"
printf '%s\n' '(fn read [] i32/T 10)' > "$work/first.dx"
printf '%s\n' '(fn read [] i32/T false)' > "$work/bad.dx"
printf '%s\n' '(fn read [] i32/T 11)' > "$work/last.dx"
missing='example.dx: not found'
invalid='example.dx:1:19: function result expects i32/T, got bool/T'
if [[ $kind == --adapter ]]; then
  # A preceding entry cannot satisfy the next module's missing import.
  cp "$work/first.dx" "$work/example.dx"
  compile_fixture example.dx >"$work/standalone.wasm"
  reject_fixture "${missing/./\\.}" --modules example entry last --
  cmp "$work/standalone.wasm" "$work/example.wasm"
  test ! -e "$work/entry.wasm"
  test ! -e "$work/last.wasm"
  # Supplying the dependency explicitly should reproduce both standalone builds.
  compile_fixture --modules entry last -- example.dx
  compile_fixture entry.dx example.dx | cmp - "$work/entry.wasm"
  compile_fixture last.dx example.dx | cmp - "$work/last.wasm"
  cp "$work/last.dx" "$work/example.dx"
  reject_fixture 'Cannot create example.wasm' --modules example --
  cmp "$work/standalone.wasm" "$work/example.wasm"
  build_driver module-inputs/replay
  "${engine[@]}" --dir "$work::." --preload "adapter=$selected" "$work/replay.wasm" "$missing" "$invalid"
else
  mv "$work/first.dx" "$work/example.dx"
  compile_fixture entry.dx > "$work/before.wasm"
  rm "$work/example.dx"
  reject_fixture "${missing/./\\.}" entry.dx
  mv "$work/bad.dx" "$work/example.dx"
  reject_fixture "${invalid/./\\.}" entry.dx
  mv "$work/last.dx" "$work/example.dx"
  compile_fixture entry.dx > "$work/after.wasm"
fi
"${engine[@]}" --preload "before=$work/before.wasm" --preload "after=$work/after.wasm" "$work/check.wasm"
