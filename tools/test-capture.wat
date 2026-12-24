(module
  (import "wasi_snapshot_preview1" "fd_write" (func $write (param i32 i32 i32 i32) (result i32)))
  (import "wasi_snapshot_preview1" "fd_close" (func $close (param i32) (result i32)))
  ;; Holds the private WASI iovec and one hexadecimal record.
  (memory $private (export "memory") 1)
  ;; Supplies the test module's linear memory at its original index.
  (memory $guest (export "guest") 1)
  (data (memory $private) (i32.const 16) "0123456789abcdef")

  ;; Complete the entire record even if the host accepts only part of it.
  (func $send (param $end i32) (local $at i32) (local $sent i32)
    (i32.store8 $private (local.get $end) (i32.const 10))
    (local.set $end (i32.add (local.get $end) (i32.const 1)))
    (local.set $at (i32.const 32))
    (loop $more
      (i32.store $private (i32.const 0) (local.get $at))
      (i32.store $private (i32.const 4) (i32.sub (local.get $end) (local.get $at)))
      (if (call $write (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 8)) (then unreachable))
      (local.set $sent (i32.load $private (i32.const 8)))
      (if (i32.eqz (local.get $sent)) (then unreachable))
      (local.set $at (i32.add (local.get $at) (local.get $sent)))
      (br_if $more (i32.lt_u (local.get $at) (local.get $end)))))

  (func $hex (param $at i32) (param $byte i32)
    (i32.store8 $private (local.get $at)
      (i32.load8_u $private offset=16 (i32.shr_u (local.get $byte) (i32.const 4))))
    (i32.store8 $private offset=1 (local.get $at)
      (i32.load8_u $private offset=16 (i32.and (local.get $byte) (i32.const 15)))))

  ;; Keep the table index and property seed out of the guest's argument vector.
  (data $program "dx-test\00")
  (func (export "args_sizes_get") (param $count i32) (param $size i32) (result i32)
    (i32.store $guest (local.get $count) (i32.const 1))
    (i32.store $guest (local.get $size) (i32.const 8))
    (i32.const 0))
  (func (export "args_get") (param $argv i32) (param $buffer i32) (result i32)
    (i32.store $guest (local.get $argv) (local.get $buffer))
    (memory.init $guest $program (local.get $buffer) (i32.const 0) (i32.const 8))
    (i32.const 0))

  ;; Writes the exit code in big-endian order and interrupts only the current case.
  (func (export "proc_exit") (param $status i32)
    (i32.store8 $private (i32.const 32) (i32.const 88))
    (i32.store $private (i32.const 0) (local.get $status))
    (call $hex (i32.const 33) (i32.load8_u $private (i32.const 3)))
    (call $hex (i32.const 35) (i32.load8_u $private (i32.const 2)))
    (call $hex (i32.const 37) (i32.load8_u $private (i32.const 1)))
    (call $hex (i32.const 39) (i32.load8_u $private (i32.const 0)))
    (call $send (i32.const 41))
    unreachable)

  ;; Emits at most 2047 bytes per record, including binary and incomplete UTF-8 data.
  (func $emit (param $fd i32) (param $ptr i32) (param $len i32) (local $at i32)
    (i32.store8 $private (i32.const 32)
      (select (i32.const 79) (i32.const 69) (i32.eq (local.get $fd) (i32.const 1))))
    (loop $record
      (local.set $at (i32.const 33))
      (loop $byte
        (call $hex (local.get $at) (i32.load8_u $guest (local.get $ptr)))
        (local.set $ptr (i32.add (local.get $ptr) (i32.const 1)))
        (local.set $at (i32.add (local.get $at) (i32.const 2)))
        (local.set $len (i32.sub (local.get $len) (i32.const 1)))
        (br_if $byte (i32.and (i32.ne (local.get $len) (i32.const 0))
          (i32.lt_u (local.get $at) (i32.const 4127)))))
      (call $send (local.get $at))
      (br_if $record (local.get $len))))

  ;; Validate guest address arithmetic before emitting any bytes.
  (func $outside (param $ptr i32) (param $size i64) (result i32)
    (i64.gt_u (i64.add (i64.extend_i32_u (local.get $ptr)) (local.get $size))
      (i64.shl (i64.extend_i32_u (memory.size $guest)) (i64.const 16))))

  ;; A guest can close its output streams without closing the adapter's channel.
  (global $closed (mut i32) (i32.const 0))
  (func (export "fd_close") (param $fd i32) (result i32)
    (if (i32.gt_u (i32.sub (local.get $fd) (i32.const 1)) (i32.const 1))
      (then (return (call $close (local.get $fd)))))
    (if (i32.and (global.get $closed) (local.get $fd)) (then (return (i32.const 8))))
    (global.set $closed (i32.or (global.get $closed) (local.get $fd)))
    (i32.const 0))

  ;; Captures the first nonempty guest vector, matching Wasmtime's Preview 1 writes.
  (func (export "fd_write") (param $fd i32) (param $io i32) (param $count i32) (param $out i32) (result i32)
    (local $len i32) (local $ptr i32)
    (if (i32.gt_u (i32.sub (local.get $fd) (i32.const 1)) (i32.const 1))
      (then (return (i32.const 8))))
    (if (i32.and (global.get $closed) (local.get $fd)) (then (return (i32.const 8))))
    (if (i32.or (call $outside (local.get $out) (i64.const 4))
          (call $outside (local.get $io) (i64.shl (i64.extend_i32_u (local.get $count)) (i64.const 3))))
      (then (return (i32.const 21))))
    (block $done
      (loop $next
        (br_if $done (i32.eqz (local.get $count)))
        (local.set $len (i32.load $guest offset=4 (local.get $io)))
        (if (local.get $len)
          (then
            (local.set $ptr (i32.load $guest (local.get $io)))
            (if (call $outside (local.get $ptr) (i64.extend_i32_u (local.get $len)))
              (then (return (i32.const 21))))
            (call $emit (local.get $fd) (local.get $ptr) (local.get $len))
            (br $done)))
        (local.set $io (i32.add (local.get $io) (i32.const 8)))
        (local.set $count (i32.sub (local.get $count) (i32.const 1)))
        (br $next)))
    (i32.store $guest (local.get $out) (local.get $len))
    (i32.const 0)))
