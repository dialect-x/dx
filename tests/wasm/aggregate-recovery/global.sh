pending=()
for heap in struct array; do
  if [[ $heap == struct ]]; then
    layout='(struct (field (mut i32)))'
    make='struct.new $box'
    read='struct.get $box 0'
    write='i32.const 42 struct.set $box 0'
  else
    layout='(array (mut i32))'
    make='i32.const 1 array.new $box'
    read='i32.const 0 array.get $box'
    write='i32.const 0 i32.const 42 array.set $box'
  fi
  wasm-tools parse - -o "$work/$heap-provider.wasm" <<WAT
(module
  (type \$box $layout)
  (global \$seed (export "seed") (ref \$box) i32.const 7 $make)
  (func (export "read") (result i32) global.get \$seed $read))
WAT
  wasm-tools parse - -o "$work/$heap-client.wasm" <<WAT
(module
  (type \$box $layout)
  (type \$same $layout)
  (import "env" "seed" (global \$seed (ref \$box)))
  (table \$rows 1 (ref null \$same) (global.get \$seed))
  (table \$wide 1 ${heap}ref (global.get \$seed))
  (global \$alias (ref \$same) (global.get \$seed))
  (global (export "wide") ${heap}ref (global.get \$alias))
  (global \$cell (export "cell") (mut (ref null \$box)) (global.get \$alias))
  (global \$saved (export "saved") (mut (ref null \$box)) (ref.null none))
  (func (export "run") (result i32)
    global.get \$cell
    i32.const 5 $make global.set \$cell
    global.set \$saved
    i32.const 0 table.get \$rows $write
    global.get \$saved $read
    global.get \$cell $read i32.add))
WAT
  wasm-tools parse - -o "$work/$heap-local.wasm" <<WAT
(module (type \$box $layout)
  (global \$root (export "root") (mut (ref null \$box)) (ref.null \$box))
  (func (export "run") (result i32)
    i32.const 7 $make global.set \$root
    global.get \$root $write
    global.get \$root $read))
WAT
  recover_source "$heap-provider" "$heap-provider-all"
  recover_source "$heap-client" "$heap-client-run" run
  recover_source "$heap-client" "$heap-client-all"
  recover_source "$heap-local" "$heap-local-run" run
  recover_source "$heap-local" "$heap-local-all"
  recover_source "$heap-local" "$heap-root" root
  pending+=("$heap"-{provider-all,client-run,client-all,local-run,local-all,root})

  cat >"$work/$heap-alias.wast" <<WAST
(module
  (type \$box $layout)
  (import "env" "seed" (global \$seed (ref \$box)))
  (import "client" "wide" (global \$wide ${heap}ref))
  (import "client" "cell" (global \$cell (mut (ref null \$box))))
  (import "client" "saved" (global \$saved (mut (ref null \$box))))
  (func (export "before") (result i32 i32)
    global.get \$saved ref.is_null
    global.get \$cell global.get \$seed ref.eq)
  (func (export "after") (result i32 i32 i32 i32)
    global.get \$wide global.get \$seed ref.eq
    global.get \$saved global.get \$seed ref.eq
    global.get \$cell global.get \$seed ref.eq
    global.get \$cell $read))
WAST
  cat >"$work/$heap-root.wast" <<WAST
(module
  (type \$box $layout)
  (import "local" "root" (global \$root (mut (ref null \$box))))
  (func (export "empty") (result i32) global.get \$root ref.is_null)
  (func (export "value") (result i32) global.get \$root $read))
(assert_return (invoke "empty") (i32.const 1))
WAST
done
compile_recovered "${pending[@]}"

{
  for heap in struct array; do
    for client in "$heap"-{client,client-run,client-all}; do
      for provider in "$heap"-{provider,provider-all}; do
        binary_module "$provider" '$env'
        echo '(register "env")'
        binary_module "$client" '$client'
        echo '(register "client")'
        echo '(assert_return (invoke $env "read") (i32.const 7))'
        if [[ $client != "$heap-client-run" ]]; then
          cat "$work/$heap-alias.wast"
          echo '(assert_return (invoke "before") (i32.const 1) (i32.const 1))'
        fi
        echo '(assert_return (invoke $client "run") (i32.const 47))'
        echo '(assert_return (invoke $env "read") (i32.const 42))'
        if [[ $client != "$heap-client-run" ]]; then
          echo '(assert_return (invoke "after") (i32.const 1) (i32.const 1) (i32.const 0) (i32.const 5))'
        fi
      done
    done
    for module in "$heap"-{local,local-run,local-all,root}; do
      binary_module "$module" '$local'
      if [[ $module != "$heap-local-run" ]]; then
        echo '(register "local")'
        cat "$work/$heap-root.wast"
      fi
      if [[ $module != "$heap-root" ]]; then
        echo '(assert_return (invoke $local "run") (i32.const 42))'
        if [[ $module != "$heap-local-run" ]]; then
          echo '(assert_return (invoke "value") (i32.const 42))'
        fi
      fi
    done
  done
} >"$work/global.wast"
wasmtime wast -W gc=y,function-references=y "$work/global.wast"

while IFS='|' read -r name index init; do
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type \$a (struct (field i32))) (type \$b (struct (field (mut i32)))) $init)
WAT
  reject_recovery "$name" bad
  echo "unsupported global type at index $index" | cmp - "$work/$name.err"
done <<'WAT'
null|0|(global (export "bad") (ref $a) (ref.null $a))
other|0|(global (export "bad") (ref null $a) (ref.null $b))
mutable|1|(global (mut (ref null $a)) (ref.null $a)) (global (export "bad") (ref null $a) (global.get 0))
narrow|1|(global (ref null $a) (ref.null $a)) (global (export "bad") (ref $a) (global.get 0))
mismatch|1|(global (ref null $b) (ref.null $b)) (global (export "bad") (ref null $a) (global.get 0))
WAT
