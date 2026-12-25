expect_failure() {
  local name=$1 message=$2 status=0
  "${engine[@]}" "$work/recover.wasm" run <"$work/$name.wasm" >"$work/$name.out" 2>"$work/$name.err" || status=$?
  if [[ $status != 1 || -s $work/$name.out ]] || ! printf '%s\n' "$message" | cmp - "$work/$name.err"; then
    echo "Unexpected recovery result for $name (exit $status)" >&2
    cat "$work/$name.err" >&2
    exit 1
  fi
}

# Both continuation nodes count at each use, even without incoming references.
for width in 509 510; do
  {
    echo '(module (rec (type $step (func (param'
    for ((j = 0; j < width; j++)); do printf 'i32 '; done
    echo '))) (type $a (cont $step)) (type $b (cont $step)))'
    echo '(func (export "run") (param'
    for ((j = 0; j < 4; j++)); do printf '(ref $a) (ref $b) '; done
    echo ')))'
  } | wasm-tools parse - -o "$work/limit-$width.wasm"
  "${validate_recovery[@]}" "$work/limit-$width.wasm"
done
recover_module limit-509 limit-509-1 run
expect_failure limit-510 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots'

# Valid Wasm can refer outside the group or use a subtype that the reader cannot represent.
wasm-tools parse - -o "$work/outside.wasm" <<'WAT'
(module
  (type $outside (func))
  (rec (type $f (func)) (type $k (cont $outside)))
  (func (export "run") (param (ref $k))))
WAT
wasm-tools parse - -o "$work/subtype.wasm" <<'WAT'
(module
  (type $base (sub (func (param (ref null nocont)))))
  (rec (type $f (sub final $base (func (param (ref null $k))))) (type $k (cont $f)))
  (func (export "run") (param (ref $k))))
WAT
unsupported='unsupported function signature or mismatched tail call results'
for name in outside subtype; do
  "${validate_recovery[@]}" "$work/$name.wasm"
  expect_failure "$name" "$unsupported"
done

# A continuation cannot serve as the parent of a function.
wasm-tools parse - -o "$work/bad-parent.wasm" <<'WAT'
(module
  (rec (type $f (func (param (ref null $k)))) (type $k (sub (cont $f))))
  (type $bad (sub final $k (func (param (ref null $k)))))
  (func (export "run") (param (ref $bad))))
WAT
reject_recovery bad-parent run
printf '%s\n' "$unsupported" | cmp - "$work/bad-parent.err"
