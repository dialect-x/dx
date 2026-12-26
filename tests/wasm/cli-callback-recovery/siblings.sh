# Each relay must link only to the providers with the same recursive group order.
check_siblings() {
  local name=$1 siblings=$2 signature='(type $f (func (param i32)))' relay host
  local group="(rec $signature $siblings)"
  wasm-tools parse - -o "$work/$name-match.wasm" <<WAT
(module $group (func (export "f") (type \$f)))
WAT
  wasm-tools parse - -o "$work/$name-other.wasm" <<WAT
(module (rec $siblings $signature) (func (export "f") (type \$f)))
WAT
  wasm-tools parse - -o "$work/$name-relay.wasm" <<WAT
(module $group (import "host" "f" (func (type \$f))) (export "field" (func 0)))
WAT
  recover "$name-match" "$name-match-rebuilt" f
  recover "$name-other" "$name-other-rebuilt" f
  recover "$name-relay" "$name-relay-rebuilt" field
  for relay in "$name-relay" "$name-relay-rebuilt"; do
    inspect provider "$relay.wasm" host field f
    {
      for host in "$name-match" "$name-match-rebuilt"; do
        binary_module "$host"
        echo '(register "host")'
        binary_module "$relay"
        echo '(assert_return (invoke "field" (i32.const 42)))'
      done
      for host in "$name-other" "$name-other-rebuilt"; do
        binary_module "$host"
        echo '(register "host") (assert_unlinkable'
        binary_module "$relay"
        echo '"incompatible import type")'
      done
    } >>"$work/check.wast"
  done
}
check_siblings single '(type (struct))'
check_siblings double '(type (struct)) (type (struct))'
check_siblings array-sibling '(type (array i32))'
check_siblings recursive '(type (struct (field (ref $f)))) (type (struct))'

# A hidden callback signature still requires the record's package identity.
wasm-tools parse - -o "$work/hidden.wasm" <<'WAT'
(module
  (rec (type $r (struct (field (ref $f)))) (type (func (param (ref $r)))) (type $f (func (param i32))))
  (import "host" "f" (func (type $f)))
  (export "field" (func 0)))
WAT
wasm-tools validate "$work/hidden.wasm"
status=0
"${engine[@]}" "$work/recover.wasm" field <"$work/hidden.wasm" >"$work/hidden.out" 2>"$work/hidden.err" || status=$?
[[ $status == 1 && ! -s $work/hidden.out ]] || exit 1
echo 'unsupported function signature or mismatched tail call results' | cmp - "$work/hidden.err"
