# The tag describes the final result while the back continuation takes the reply.
handoff() {
  local name=$1 params=$2 send=$3 receive=$4 ref=${5-ref} on='(on $move switch)'
  if [[ $name == unhandled ]]; then on=; fi
  cat >"$work/$name.wat" <<WAT
(module
  (type \$base (func (result i32))) (type \$start (cont \$base))
  (type \$reply (func $params (result i32))) (type \$back (cont \$reply))
  (type \$peer (func (param i64 i32 ($ref \$back)) (result i32))) (type \$target (cont \$peer))
  (tag \$move (result i32))
  (func \$peer-fn (type \$peer) $send)
  (func \$work (type \$base)
    i64.const 40 i32.const 2 ref.func \$peer-fn cont.new \$target switch \$target \$move
    $receive)
  (elem declare func \$peer-fn \$work)
  (func (export "run") (type \$base)
    ref.func \$work cont.new \$start resume \$start $on))
WAT
}

handoff finish '' 'local.get 0 i32.wrap_i64 local.get 1 i32.add' unreachable
handoff back '' 'local.get 2 resume $back' 'i32.const 42' 'ref null'
handoff single '(param i64)' 'local.get 0 local.get 2 resume $back' 'i32.wrap_i64 i32.const 2 i32.add'
handoff triple '(param i32 i64 i32)' 'local.get 1 local.get 0 i32.const 1 local.get 2 resume $back' \
  'i32.const 1 i32.ne if unreachable end i32.wrap_i64 i32.add'

# One reply can finish a computation returning zero or two values.
for name in clause relay seen pair; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
for name in finish back single triple; do
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
done
moves=()
for name in clause relay finish back single triple seen pair; do
  "${validate_recovery[@]}" "$work/$name.wasm"
  recover_source "$name" "$name-1" run
  moves+=("$name-1")
  case $name in
    clause|seen|pair) ;;
    *)
      recover_source "$name" "$name-all"
      moves+=("$name-all") ;;
  esac
  binary_module "$name"
  echo '(assert_return (invoke "run") (i32.const 42))'
done >>"$work/check.wast"
compile_recovered "${moves[@]}"
for name in "${moves[@]}"; do
  if [[ $name == clause-1 ]]; then
    mode=clause
    grep -Fq ':switch' "$work/$name.dx"
  else
    mode=handoff
    grep -Fq 'cont/switch' "$work/$name.dx"
  fi
  "${engine[@]}" --dir "$work::." "$work/check.wasm" handlers "$name.wasm" "$mode"
  binary_module "$name"
  echo '(assert_return (invoke "run") (i32.const 42))'
done >>"$work/check.wast"

handoff unhandled '(param i32)' 'i32.const 42' 'drop i32.const 0'
wasm-tools parse "$work/unhandled.wat" -o "$work/unhandled.wasm"
"${validate_recovery[@]}" "$work/unhandled.wasm"
bad_switch() {
  local name=$1 rewrite=$2 error=${3-'unsupported control flow at instruction 4'}
  sed "$rewrite" "$work/unhandled.wat" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" run
  printf '%s\n' "$error" | cmp - "$work/$name.err"
}
bad_switch tag-input 's/(tag $move /(tag $move (param i32) /'
bad_switch tag-output 's/(tag $move (result i32))/(tag $move (result i64))/'
bad_switch back-output 's/(func (param i32) (result i32))/(func (param i32) (result i64))/'
bad_switch back-type 's/(ref $back)/i32/'
bad_switch short-send 's/i32.const 2 ref.func/ref.func/' 'unsupported operand type at instruction 3'
bad_switch missing-send 's/i64.const 40 //' 'missing operand at instruction 3'

bad_label() {
  local name=$1 tag=$2 target=$3 depth=${4-0} error='branch values do not match the label at depth 0'
  if [[ $depth != 0 ]]; then error='branch depth exceeds enclosing labels'; fi
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$fn (func (result i32))) (type \$k (cont \$fn))
  (type \$other (func (result i64))) (type \$wide (cont \$other))
  (type \$unary (func (param i32) (result i32))) (type \$narrow (cont \$unary))
  (tag \$t $tag)
  (func \$s (type \$fn) i32.const 42) (elem declare func \$s)
  (func (export "bad") (result i32)
    block (result $target)
      ref.func \$s cont.new \$k resume \$k (on \$t $depth) return
    end drop i32.const 0))
WAT
  reject_recovery "$name" bad
  printf '%s\n' "$error" | cmp - "$work/$name.err"
}
bad_label label-depth '' '(ref $k)' 3
bad_label label-wide '' '(ref $wide)'
bad_label label-result '(result i64)' '(ref $k)'
bad_label label-input '(param (ref $k))' '(ref $wide) (ref $k)'
bad_label label-null '(param (ref null $k))' '(ref $k) (ref $k)'
bad_label label-short '(param i32)' '(ref $k)'
bad_label label-width '(param i64)' 'i32 (ref $k)'
bad_label label-count '(param i32 i64)' 'i32 (ref $k)'
bad_label label-last '(param i32 i64)' 'i32 i32 (ref $k)'
bad_label label-first '(param i32 i64)' 'i64 i64 (ref $k)'
bad_label label-narrow '(result i64)' '(ref $narrow)'
bad_label label-number '' i32
