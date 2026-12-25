# The same table satisfies two imports with different limits.
wasm-tools parse "$fixtures/kinds.wat" -o "$work/kinds.wasm"
recover_module kinds kinds-rebuilt
import_host() {
  local memory=$1 table=$2 tag=$3
  cat <<WAST
(module \$host
  (table (export "table") $table funcref)
  (global (export "seed") i64 (i64.const 9007199254740993))
  (tag (export "event") (param $tag))
  (memory (export "memory") $memory)
  (global (export "total") (mut i64) (i64.const 0))
  (global \$count (export "count") (mut i32) (i32.const 0))
  (global \$seen (export "seen") (mut i64) (i64.const 0))
  (func (export "visit") (param i64)
    local.get 0 global.set \$seen
    global.get \$count i32.const 1 i32.add global.set \$count))
(register "host")
WAST
}
reject_host() {
  import_host "$@"
  echo '(assert_unlinkable'
  binary_module "$module"
  echo '"incompatible import type")'
  echo '(assert_return (get $host "count") (i32.const 0))'
}
for module in kinds kinds-rebuilt; do
  inspect "$module" --imports host table seed event visit memory table total
  inspect "$module"
  {
    import_host '1 2' '1 2' i32
    binary_module "$module"
    cat <<'WAST'
(assert_return (get $host "total") (i64.const 9007199254740993))
(assert_return (get $host "seen") (i64.const 9007199254740993))
(assert_return (get $host "count") (i32.const 1))
WAST
    reject_host '0 2' '1 2' i32
    reject_host '1 2' 1 i32
    reject_host '1 2' '1 2' f32
  } >>"$work/check.wast"
done

wasm-tools parse - -o "$work/numeric.wasm" <<'WAT'
(module
  (import "env" "narrow" (global f32))
  (import "env" "wide" (global (mut f64)))
  (import "env" "lanes" (global (mut v128))))
WAT
recover_module numeric numeric-rebuilt
wasm-tools parse - -o "$work/aliases.wasm" <<'WAT'
(module
  (import "env" "narrow" (global $n f32))
  (import "env" "wide" (global $w (mut f64)))
  (export "first" (global $n)) (export "alias" (global $w)))
WAT
recover_module aliases aliases-rebuilt alias first
inspect aliases-rebuilt alias first
for suffix in '' -rebuilt; do
  inspect "numeric$suffix" --imports env narrow wide lanes
  inspect "numeric$suffix"
  {
    cat <<'WAST'
(module $numbers
  (global (export "narrow") f32 (f32.const 1))
  (global (export "wide") (mut f64) (f64.const 2))
  (global (export "lanes") (mut v128) (v128.const i32x4 1 2 3 4)))
(register "env")
WAST
    binary_module "numeric$suffix"
    cat <<'WAST'
(module
  (import "env" "narrow" (global f32))
  (import "env" "wide" (global (mut f64)))
  (export "narrow" (global 0)) (export "wide" (global 1)) (export "lanes" (global 1)))
(register "env")
(assert_unlinkable
WAST
    binary_module "numeric$suffix"
    echo '"incompatible import type")'
    echo '(register "env" $numbers)'
    binary_module "aliases$suffix"
    cat <<'WAST'
(register "subject")
(assert_return (get "first") (f32.const 1))
(module
  (import "subject" "alias" (global $alias (mut f64)))
  (func (export "write") f64.const 17.5 global.set $alias))
(assert_return (invoke "write"))
(assert_return (get $numbers "wide") (f64.const 17.5))
WAST
  } >>"$work/check.wast"
done

echo '(module (import "host" "init" (func $init)) (start $init))' | wasm-tools parse - -o "$work/start.wasm"
recover_module start start-rebuilt
check_exports start
for module in start start-rebuilt; do
  {
    cat <<'WAST'
(module $host
  (global $count (export "count") (mut i32) (i32.const 0))
  (func (export "init") global.get $count i32.const 1 i32.add global.set $count))
(register "host")
WAST
    binary_module "$module"
    echo '(assert_return (get $host "count") (i32.const 1))'
  } >>"$work/check.wast"
done
