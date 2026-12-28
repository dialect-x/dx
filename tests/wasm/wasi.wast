;; The provider owns its memory, so the checker installs its callbacks after both modules link.
(module
  (table (export "calls") 11 funcref)
  (func (export "fd_read") (param i32 i32 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 i32.const 0
    call_indirect (param i32 i32 i32 i32) (result i32))
  (func (export "fd_pread") (param i32 i32 i32 i64 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 i32.const 10
    call_indirect (param i32 i32 i32 i64 i32) (result i32))
  (func (export "fd_write") (param i32 i32 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 i32.const 1
    call_indirect (param i32 i32 i32 i32) (result i32))
  (func (export "path_open") (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4
    local.get 5 local.get 6 local.get 7 local.get 8 i32.const 2
    call_indirect (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32))
  (func (export "fd_close") (param i32) (result i32)
    local.get 0 i32.const 3 call_indirect (param i32) (result i32))
  (func (export "visit")
    i32.const 4 call_indirect (result i32) drop)
  (func (export "proc_exit") (param i32) unreachable)
  (func (export "args_sizes_get") (export "args_get") (export "environ_sizes_get") (export "environ_get")
    (param i32 i32) (result i32) unreachable)
  (func (export "path_filestat_get") (param i32 i32 i32 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 i32.const 5
    call_indirect (param i32 i32 i32 i32 i32) (result i32))
  (func (export "path_link") (param i32 i32 i32 i32 i32 i32 i32) (result i32) unreachable)
  (func (export "path_symlink") (param i32 i32 i32 i32 i32) (result i32) unreachable)
  (func (export "path_create_directory") (export "path_remove_directory") (param i32 i32 i32) (result i32) unreachable)
  (func (export "path_rename") (param i32 i32 i32 i32 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 local.get 5 i32.const 7
    call_indirect (param i32 i32 i32 i32 i32 i32) (result i32))
  (func (export "path_unlink_file") (param i32 i32 i32) (result i32)
    local.get 0 local.get 1 local.get 2 i32.const 8 call_indirect (param i32 i32 i32) (result i32))
  (func (export "callback") (result i32)
    i32.const 9 call_indirect (result i32))
  (func (export "fd_readdir") (param i32 i32 i32 i64 i32) (result i32)
    local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 i32.const 6
    call_indirect (param i32 i32 i32 i64 i32) (result i32)))
(register "wasi_snapshot_preview1")
(register "test")
