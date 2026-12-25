for name in request null-exn missing-job grow; do
  cp "$fixtures/$name.dx" "$work/"
  pending+=("$name")
done
for name in absent-host absent-client erased-host erased-client jobs-host jobs-client sum; do
  assemble "$name"
  prepare "$name"
done

# Select each invalid operation separately from the same input.
assemble bad-tables
expect_failure bad-tables 'unsupported table at index 0' copy
expect_failure bad-tables 'unsupported table at index 0' narrow
expect_failure bad-tables 'unsupported operand type at instruction 2' write
expect_failure bad-tables 'unsupported call target or signature at index 0' call

check_tables() {
  local suffix name host client
  grep -Fq '(Nullable nocont/T)' "$work/absent-host-1.dx"
  grep -Fq '(Nullable contref/T)' "$work/erased-host-1.dx"
  {
    binary_module request
    echo '(assert_return (invoke "run") (i32.const 42))'
    binary_module null-exn
    echo '(assert_trap (invoke "run") "null reference")'
    binary_module missing-job
    echo '(assert_return (invoke "run") (i32.const 42))'
    # Growing twice on one instance would reach the table limit before testing the alias.
    binary_module grow
    echo '(assert_return (invoke "run") (i32.const 42))'
    binary_module grow
    echo '(assert_trap (invoke "twice") "continuation already consumed")'
    for suffix in '' -1; do
      binary_module "absent-host$suffix"
      for name in test read typed; do echo "(assert_return (invoke \"$name\") (i32.const 1))"; done
      for name in run bind; do echo "(assert_trap (invoke \"$name\") \"null reference\")"; done
      binary_module "erased-host$suffix"
      echo '(assert_return (invoke "read") (i32.const 2))'
      echo '(assert_return (invoke "read") (i32.const 1))'
      binary_module "jobs-host$suffix"
      echo '(assert_return (invoke "run") (i32.const 42))'
      echo '(assert_trap (invoke "twice") "continuation already consumed")'
      echo '(assert_return (invoke "clear") (i32.const 2))'
      binary_module "sum$suffix"
      echo '(assert_return (invoke "sum") (i32.const 42))'
    done
    for name in absent erased jobs; do
      for host in "$name-host" "$name-host-1"; do
        for client in "$name-client" "$name-client-1"; do
          binary_module "$host"
          echo '(register "host")'
          binary_module "$client"
          case $name in
            absent) echo '(assert_return (invoke "run") (i32.const 2))' ;;
            erased) echo '(assert_return (invoke "read") (i32.const 2))' ;;
            jobs) echo '(assert_return (invoke "linked") (i32.const 42))' ;;
          esac
        done
      done
    done
  } >"$work/tables.wast"
  wasmtime wast -W stack-switching=y,exceptions=y "$work/tables.wast"
}
