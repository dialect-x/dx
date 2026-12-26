source "$work/recovery.sh" --batch
build_checker
"${engine[@]}" "$work/check.wasm" >"$work/pairs.wast"

pending=()
for shape in record array; do
  if [[ $shape == record ]]; then
    layout='(struct (field i32))'
    make='(struct.new $box (i32.const 42))'
    read='struct.get $box 0'
  else
    layout='(array i32)'
    make='(array.new_fixed $box 1 (i32.const 42))'
    read='i32.const 0 array.get $box'
  fi
  outside="(extern.convert_any $make)"
  inside="(any.convert_extern $outside)"
  wasm-tools parse - -o "$work/$shape.wasm" <<WAT
(module
  (type \$box $layout)
  (global \$g (export "object") (ref extern) $outside)
  (global (export "another") anyref $inside)
  (table \$t (export "slots") 5 externref $outside)
  (elem (table \$t) (i32.const 2) (ref extern) $outside (global.get \$g))
  (elem \$passive (ref extern) (extern.convert_any $inside))
  (func (export "reset") (result externref)
    i32.const 4 i32.const 0 i32.const 1 table.init \$t \$passive
    i32.const 4 table.get \$t))
WAT
  wasm-tools parse - -o "$work/$shape-reader.wasm" <<WAT
(module
  (type \$box $layout)
  (func (export "read") (param externref) (result i32)
    local.get 0 any.convert_extern ref.cast (ref \$box) $read))
WAT
  queue_recovery "$shape" "$shape-all"
  pending+=("$shape-all")
  for name in object slots reset; do
    queue_recovery "$shape" "$shape-$name" "$name"
    pending+=("$shape-$name")
  done
done
wasm-tools parse "$fixtures/nested.wat" -o "$work/nested.wasm"
queue_recovery nested nested-get get
queue_recovery nested nested-all
compile_recovered "${pending[@]}" nested-get nested-all

{
  for shape in record array; do
    binary_module "$shape-reader"
    echo '(register "reader")'
    for module in "$shape" "$shape-all"; do
      binary_module "$module"
      echo '(register "subject")'
      binary_module "$module"
      echo '(register "fresh")'
      cat "$fixtures/identity.wast" "$work/pairs.wast"
    done
    for name in object slots reset; do
      binary_module "$shape-$name"
      echo '(register "subject")'
      case $name in
        object) type='(global (ref extern))'; value='global.get 0' ;;
        slots) type='(table 5 externref)'; value='i32.const 3 table.get 0' ;;
        reset) type='(func $reset (result externref))'; value='call $reset' ;;
      esac
      cat <<WAST
(module
  (import "subject" "$name" $type)
  (import "reader" "read" (func \$read (param externref) (result i32)))
  (func (export "check") (result i32) $value call \$read))
(assert_return (invoke "check") (i32.const 42))
WAST
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"

while IFS='|' read -r name init; do
  echo "(module (type \$s (struct)) (global (export \"bad\") $init))" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  echo 'unsupported global type at index 0' | cmp - "$work/$name.err"
  wasm-tools parse - -o "$work/table-$name.wasm" <<WAT
(module (type (func)) (type \$s (struct)) (table 1 $init) (func (export "bad") table.size 0 drop))
WAT
  reject_recovery "table-$name" bad
  echo 'unsupported table at index 0' | cmp - "$work/table-$name.err"
done <<'WAT'
inside|anyref (any.convert_extern (struct.new $s))
twice|externref (extern.convert_any (extern.convert_any (struct.new $s)))
outside|anyref (extern.convert_any (struct.new $s))
WAT

source "$fixtures/global.sh"
source "$fixtures/table.sh"

host_identity() {
  local field=$1 entry=$2 module
  shift 2
  for module in "$@"; do
    echo "(module (global (export \"$field\") externref (ref.null extern))) (register \"env\")"
    binary_module "$module"
    echo "(assert_return (invoke \"$entry\") (ref.null extern))"
    echo "(module (type (struct)) (global (export \"$field\") externref (extern.convert_any (struct.new 0))))"
    echo '(register "env")'
    binary_module "$module"
    cat <<WAST
(register "subject")
(module
  (import "env" "$field" (global \$seed externref))
  (import "subject" "$entry" (func \$get (result externref)))
  (func (export "same") (result i32)
    global.get \$seed any.convert_extern ref.cast (ref eq)
    call \$get any.convert_extern ref.cast (ref eq)
    ref.eq))
(assert_return (invoke "same") (i32.const 1))
WAST
  done
}

{
  host_identity seed get nested nested-get nested-all
  host_identity object run converted converted-run converted-all
} >"$work/host.wast"
wasmtime wast -W gc=y,function-references=y "$work/host.wast"
source "$work/native.sh"
if [[ -f $sdk/include/wasmtime.h ]]; then
  build_native opaque "$work/opaque.c"
  "$work/opaque" get "$work"/nested{,-get,-all}.wasm
  "$work/opaque" run "$work"/converted{,-run,-all}.wasm
fi
