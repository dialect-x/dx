pending=()
for heap in struct array; do
  if [[ $heap == struct ]]; then
    layout='(struct (field (mut i32)))'
    make='struct.new $box'
    init='(struct.new $box (global.get $seed))'
    read='struct.get $box 0'
    index=''
    write='struct.set $box 0'
  else
    layout='(array (mut i32))'
    make='i32.const 1 array.new $box'
    init='(array.new $box (global.get $seed) (i32.const 1))'
    read='i32.const 0 array.get $box'
    index='i32.const 0'
    write='array.set $box'
  fi
  wasm-tools parse - -o "$work/$heap-init.wasm" <<WAT
(module
  (type \$box $layout)
  (import "env" "seed" (global \$seed i32))
  (table \$t 5 (ref \$box) $init)
  (global \$n i32 (i32.const 7))
  (elem (table \$t) (i32.const 2) (ref \$box)
    (item global.get \$n $make) (item global.get \$n $make))
  (elem \$saved (ref \$box) (item global.get \$n $make))
  (func (export "run") (param i32) (result i32)
    i32.const 4 i32.const 0 i32.const 1 table.init \$t \$saved
    i32.const 1 table.get \$t $index i32.const 42 $write
    i32.const 2 table.get \$t $index i32.const 21 $write
    local.get 0 table.get \$t $read)
  (func (export "first") (result i32) i32.const 0 table.get \$t $read))
WAT
  wasm-tools parse - -o "$work/$heap-boxes.wasm" <<WAT
(module
  (type \$box $layout)
  (table \$boxes (export "boxes") 2 4 (ref null \$box) (ref.null \$box))
  (elem (table \$boxes) (i32.const 0) (ref null \$box) (ref.null none))
  (func (export "run") (result i32)
    i32.const 0 i32.const 7 $make table.set \$boxes
    i32.const 1 i32.const 0 i32.const 1 table.copy \$boxes \$boxes
    i32.const 1 table.get \$boxes $index i32.const 42 $write
    i32.const 0 table.get \$boxes $read))
WAT
  wasm-tools parse - -o "$work/$heap-consumer.wasm" <<WAT
(module
  (type \$box $layout)
  (type \$copy $layout)
  (import "env" "boxes" (table \$boxes 2 4 (ref null \$box)))
  (table \$saved 2 (ref null \$copy))
  (table \$wide 2 ${heap}ref)
  (elem \$empty (ref null \$box) (ref.null \$box))
  (func (export "take") (result i32)
    i32.const 0 i32.const 0 i32.const 2 table.copy \$saved \$boxes
    i32.const 0 i32.const 0 i32.const 2 table.copy \$wide \$saved
    i32.const 0 i32.const 0 i32.const 1 table.init \$boxes \$empty
    i32.const 0 table.get \$saved $read))
WAT
done

for name in callback erased converted; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
for name in {struct,array}-{init,boxes,consumer} callback erased converted; do
  entry=run
  if [[ $name == *-consumer ]]; then entry=take; fi
  recover_source "$name" "$name-$entry" "$entry"
  recover_source "$name" "$name-all"
  pending+=("$name-$entry" "$name-all")
done
compile_recovered "${pending[@]}"

{
  for heap in struct array; do
    echo '(module (global (export "seed") i32 (i32.const 13))) (register "env")'
    for module in "$heap"-{init,init-run,init-all}; do
      binary_module "$module"
      cat <<'WAST'
(assert_return (invoke "run" (i32.const 0)) (i32.const 42))
(assert_return (invoke "run" (i32.const 1)) (i32.const 42))
(assert_return (invoke "run" (i32.const 2)) (i32.const 21))
(assert_return (invoke "run" (i32.const 3)) (i32.const 7))
(assert_return (invoke "run" (i32.const 4)) (i32.const 7))
WAST
      binary_module "$module"
      if [[ $module != "$heap-init-run" ]]; then echo '(assert_return (invoke "first") (i32.const 13))'; fi
    done
    # All three consumers use the same provider, which repopulates its table before each pair of reads.
    for provider in "$heap"-{boxes,boxes-all}; do
      binary_module "$provider" '$env'
      echo '(register "env")'
      for client in "$heap"-{consumer,consumer-take,consumer-all}; do
        binary_module "$client"
        cat <<'WAST'
(assert_return (invoke $env "run") (i32.const 42))
(assert_return (invoke "take") (i32.const 42))
(assert_trap (invoke "take") "null reference")
WAST
      done
    done
    binary_module "$heap-boxes-run"
    echo '(assert_return (invoke "run") (i32.const 42))'
  done
  for module in callback callback-run callback-all; do
    binary_module "$module"
    echo '(assert_return (invoke "run" (i32.const 0)) (i32.const 42))'
    echo '(assert_return (invoke "run" (i32.const 1)) (i32.const 42))'
  done
  for module in erased erased-run erased-all; do
    binary_module "$module"
    echo '(assert_return (invoke "run" (i32.const 1)) (i32.const 1))'
    echo '(assert_return (invoke "run" (i32.const 2)) (i32.const 0))'
  done
} >"$work/table.wast"
wasmtime wast -W gc=y,function-references=y "$work/table.wast"

while IFS='|' read -r name tables body; do
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type (func)) (type \$a (struct (field i32))) (type \$b (struct (field (mut i32))))
  $tables (func (export "bad") $body))
WAT
  reject_recovery "$name" bad
  echo 'unsupported table at index 0' | cmp - "$work/$name.err"
done <<'WAT'
layout|(table 1 (ref $a) (struct.new_default $b))|table.size 0 drop
forward|(global $n i32 (i32.const 1)) (table 1 (ref $a) (struct.new $a (global.get $n)))|table.size 0 drop
element|(table 1 eqref) (elem (i32.const 0) (ref $b) (struct.new_default $a))|table.size 0 drop
nullable|(table 1 (ref null $a) (ref.null $b))|table.size 0 drop
copy|(table 1 (ref null $a)) (table 1 (ref null $b))|i32.const 0 i32.const 0 i32.const 1 table.copy 0 1
WAT
