# Check explicit recursion groups and independently recovered array modules.
source "$work/recovery.sh"

# A cycle cannot straddle groups and a child cannot precede its parent.
cat >"$work/cycle.dx" <<'DX'
(struct A [(c (Nullable C))]) (struct B []) (struct C [(a (Nullable A))]) (wasm/rec [A B]) (fn f [(x A)] A x)
DX
reject_fixture 'entire recursive component' cycle.dx
cat >"$work/parent.dx" <<'DX'
(struct A [] :wasm/parent B) (struct B [] :wasm/open) (wasm/rec [A B]) (fn f [(x A)] A x)
DX
reject_fixture 'parent before its child' parent.dx

# Selecting a single function must retain both independent types in their original order.
wasm-tools parse - -o "$work/records.wasm" <<'WAT'
(module (rec (type $first (struct (field i32))) (type $second (struct (field i64))))
  (func (export "make") (result (ref $first)) i32.const 42 struct.new $first)
  (func (export "other") (result (ref $second)) i64.const 17 struct.new $second))
WAT
for name in make other; do
  recover_module records "$name" "$name"
  grep -Fq '(wasm/rec [R0000000000 R0000000001])' "$work/$name.dx"
done
cp "$fixtures/check.dx" "$work/"
compile_fixture check.dx >"$work/direct.wasm"
{
  binary_module make
  echo '(register "left")'
  binary_module other
  echo '(register "right")'
  cat "$fixtures/reader.wast"
  binary_module direct
  echo '(register "left") (register "right")'
  cat "$fixtures/reader.wast"
} >"$work/records.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/records.wast"

source "$fixtures/subtype.sh"
source "$fixtures/cyclic.sh"
source "$fixtures/packed.sh"
source "$fixtures/immutable-packed.sh"

# Share the same two instances across both directions of the packed array exchange.
wasm-tools parse "$fixtures/word.wat" -o "$work/word.wasm"
recover_module word recovered-word
[[ $(grep -Fo 'u16-array/T' "$work/recovered-word.dx" | wc -l) -eq 1 ]]
grep -Fq 'byte-array/T' "$work/recovered-word.dx"
{
  binary_module word '$original'
  binary_module recovered-word '$rebuilt'
  echo '(register "make" $original) (register "use" $rebuilt)'
  cat "$fixtures/word.wast"
  echo '(register "make" $rebuilt) (register "use" $original)'
  cat "$fixtures/word.wast"
} >"$work/word.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/word.wast"
