for name in save read; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  recover_source "$name" "$name-all"
done
echo '(module (table (export "slots") 2 3 eqref))' | wasm-tools parse - -o "$work/wrong.wasm"
wasm-tools parse - -o "$work/strict.wasm" <<'WAT'
(module
  (import "m" "slots" (table $slots 2 3 (ref exn)))
  (func (export "read") i32.const 0 table.get $slots throw_ref))
WAT
wasm-tools parse - -o "$work/seeded.wasm" <<'WAT'
(module
  (import "m" "seed" (global $seed (ref exn)))
  (table (export "saved") 1 (ref exn) (global.get $seed)))
WAT
recover_source strict strict-read read
recover_source seeded seeded-saved saved
grep -Eq '\(table [^ ]+ exception 1 :init \(global/get ' "$work/seeded-saved.dx"
compile_recovered read-all save-all strict-read seeded-saved

{
  echo '(module $tags (tag (export "event") (param i32))) (register "tags")'
  for host in save save-all; do
    for client in read read-all; do
      echo '(register "m" $tags)'
      binary_module "$host" '$host'
      echo '(register "host")'
      cat <<'WAST'
(module
  (import "tags" "event" (tag (param i32)))
  (import "host" "slots" (table 2 3 exnref))
  (export "event" (tag 0))
  (export "slots" (table 0)))
(register "m")
WAST
      binary_module "$client" '$client'
      cat <<'WAST'
(assert_trap (invoke $client "read" (i32.const 0)) "null reference")
(assert_return (invoke $host "save" (i32.const 42)))
(assert_return (invoke $client "read" (i32.const 0)) (i32.const 42))
(module
  (import "host" "slots" (table 2 3 exnref))
  (tag (export "event") (param i32))
  (export "slots" (table 0)))
(register "m")
WAST
      binary_module "$client"
      cat <<'WAST'
(assert_return (invoke "read" (i32.const 0)) (i32.const -1))
(assert_return (invoke $client "copy"))
(assert_return (invoke $client "empty") (i32.const 1))
(assert_return (invoke $client "clear"))
(assert_trap (invoke $client "read" (i32.const 0)) "null reference")
(assert_return (invoke $client "grow") (i32.const 2))
(assert_return (invoke $client "grow") (i32.const -1))
(assert_return (invoke $host "save" (i32.const -7)))
(assert_return (invoke $client "read" (i32.const 0)) (i32.const -7))
(assert_return (invoke $client "read" (i32.const 1)) (i32.const 42))
(assert_return (invoke $client "read" (i32.const 2)) (i32.const 42))
WAST
    done
  done
  binary_module wrong
  cat <<'WAST'
(register "wrong")
(module
  (import "tags" "event" (tag (param i32)))
  (import "wrong" "slots" (table 2 3 eqref))
  (export "event" (tag 0))
  (export "slots" (table 0)))
(register "m")
WAST
  for client in read read-all; do
    echo '(assert_unlinkable'
    binary_module "$client"
    echo '"incompatible import type")'
  done
  echo '(register "m" $tags)'
  binary_module save
  echo '(register "m")'
  for client in strict strict-read; do
    echo '(assert_unlinkable'
    binary_module "$client"
    echo '"incompatible import type")'
  done
} >"$work/table.wast"
wasmtime wast -W gc=y,function-references=y,exceptions=y "$work/table.wast"

while IFS='|' read -r name tables body message; do
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type (func)) $tables (func (export "bad") $body))
WAT
  reject_recovery "$name" bad
  echo "$message" | cmp - "$work/$name.err"
done <<'WAT'
indirect|(table 1 exnref)|i32.const 0 call_indirect (type 0)|unsupported call target or signature at index 0
set|(table 1 exnref)|i32.const 0 ref.null none table.set 0|unsupported operand type at instruction 2
copy|(table 1 exnref) (table 1 eqref)|i32.const 0 i32.const 0 i32.const 1 table.copy 0 1|unsupported table at index 0
none|(table 1 exnref (ref.null none))|table.size 0 drop|unsupported table at index 0
noexn|(table 1 (ref exn) (ref.null noexn))|table.size 0 drop|unsupported table at index 0
WAT
