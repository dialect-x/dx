build_checker
cp tests/csv-fixture.dx "$work/"
compile_fixture csv-fixture.dx std/*.dx >"$work/csv.wasm"
"${engine[@]}" --preload "csv=$work/csv.wasm" "$work/check.wasm" | python3 tests/csv-reference.py
