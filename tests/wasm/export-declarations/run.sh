build_driver export-declarations/check
queries=(check)
if [[ $group != "$suite" ]]; then queries+=(build); fi
for query in "${queries[@]}"; do
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$query" >"$work/$query.plan"
  count=0
  while read -r id; do
    ((count += 1))
    mv "$work/$id.dx" "$work/main.dx"
    expected=0
    if [[ -s $work/$id.err ]]; then expected=1; fi
    status=0
    if [[ $kind == --adapter ]]; then
      compile_fixture main.dx helper.dx >"$work/$id.out" 2>"$work/$id.actual" || status=$?
    else
      "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry main.dx "$query" \
        >"$work/$id.out" 2>"$work/$id.actual" || status=$?
    fi
    if [[ $status != "$expected" || ( $expected == 1 && -s $work/$id.out ) ]] ||
      ! cmp -s "$work/$id.err" "$work/$id.actual"; then
      echo "Export $query case $id failed (status $status, expected $expected)" >&2
      if [[ -s $work/$id.out ]]; then echo "Unexpected output on stdout" >&2; fi
      diff -u "$work/$id.err" "$work/$id.actual" >&2 || true
      exit 1
    fi
  done <"$work/$query.plan"
  if [[ $query == build ]]; then total=24; else total=15; fi
  if [[ $count != "$total" ]]; then
    echo "Expected $total export $query cases, got $count" >&2
    exit 1
  fi
done
