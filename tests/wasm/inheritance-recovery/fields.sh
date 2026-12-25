signature='unsupported function signature or mismatched tail call results'
arrays=()
while IFS='|' read -r name element; do
  arrays+=("$name")
  activate=''
  if [[ $name == words ]]; then activate='s/;; words: //'; fi
  for ext in wat wast; do
    sed "s/@element@/$element/; $activate" "$fixtures/array.$ext.in" >"$work/$name.$ext"
  done
done <"$fixtures/arrays.txt"
test "${#arrays[@]}" = 5

# A singleton signature outside the recursive group must retain its distinct identity.
sed 's/(export "call") (type $visit)/(export "call") (param (ref $mid) (ref $child)) (result i32)/' \
  "$fixtures/chain.wat" >"$work/separate.wat"

check_invalid_fields() {
  local family prefix parent child cases=0
  for family in callback handle; do
    prefix=''
    if [[ $family == callback ]]; then prefix='(type $f (func (result i32))) (type $g (func (result i64)))'; fi
    while IFS='|' read -r parent child; do
      wasm-tools parse -o "$work/invalid-$cases.wasm" <<WAT
(module $prefix
  (type \$root (sub (struct (field $parent))))
  (type \$leaf (sub final \$root (struct (field $child))))
  (func (export "run") (param (ref \$leaf))))
WAT
      expect_invalid "invalid-$cases" "$signature" run
      cases=$((cases + 1))
    done <"$fixtures/$family.txt"
  done
  test "$cases" = 12
  expect_failure separate "$signature" call
}

fields=(callback visitor caught graph view "${arrays[@]}")
prepare_fields() {
  local name
  check_invalid_fields
  recover_source chain chain-all
  recover_source nested nested-run run
  recover_source callback callback-run run
  for name in "${arrays[@]}"; do recover_source "$name" "$name-read" read; done
  for name in "${fields[@]}"; do recover_source "$name" "$name-all"; done
}

check_fields() {
  local name module writer reader client
  local -a versions
  binary_module nested
  echo '(register "writer")'
  binary_module nested-run
  echo '(register "reader")'
  cat "$fixtures/nested.wast"
  echo '(module (tag (export "event") (param i32))) (register "m")'
  for name in chain "${fields[@]}"; do
    versions=("$name" "$name-all")
    if [[ $name != chain ]]; then versions+=("$name-again"); fi
    if [[ $name == graph || $name == visitor ]]; then versions+=("$name-direct"); fi
    client="$fixtures/$name.wast"
    if [[ $name == callback ]]; then
      binary_module callback-run
      echo '(register "single")'
    elif [[ -f $work/$name-read.wasm ]]; then
      binary_module "$name-read"
      echo '(register "single")'
      client="$work/$name.wast"
    fi
    for module in "${versions[@]}"; do binary_module "$module" "\$$module"; done
    for writer in "${versions[@]}"; do
      echo "(register \"writer\" \$$writer)"
      for reader in "${versions[@]}"; do
        echo "(register \"reader\" \$$reader)"
        cat "$client"
        if [[ $name == visitor ]]; then
          if [[ $reader == visitor-direct ]]; then
            echo '(assert_trap (invoke "after") "null reference")'
          else
            echo '(assert_trap (invoke "after") "null function reference")'
          fi
        fi
      done
    done
  done
}
