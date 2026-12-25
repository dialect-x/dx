# Checks operand order independently of the selected reference.
selection_checks() {
  local version name flag expected
  cat "$fixtures/select-host.wast"
  for version in original recovered; do
    if [[ $version == original ]]; then
      binary_module channels
      echo '(register "channel")'
      binary_module select
      echo '(register "choose")'
      echo '(register "maybe")'
    else
      for name in channel choose maybe; do
        binary_module "select-$name"
        echo "(register \"$name\")"
      done
    fi
    cat "$fixtures/select.wast"
    for name in choose maybe; do
      while read -r flag expected; do
        cat <<WAST
(invoke \$host "reset" (i32.const $flag) (i32.const 0))
(assert_return (invoke "$name") (i32.const $expected))
(assert_return (get \$host "trace") (i32.const 123))
WAST
      done <<'CASES'
1 1
0 2
-1 1
CASES
    done
    cat <<'WAST'
(invoke $host "reset" (i32.const 1) (i32.const 1))
(assert_trap (invoke "choose") "null reference")
(assert_return (get $host "trace") (i32.const 12))
(invoke $host "reset" (i32.const 0) (i32.const 1))
(assert_return (invoke "maybe") (i32.const 0))
(assert_return (get $host "trace") (i32.const 123))
(invoke $host "reset" (i32.const 1) (i32.const 1))
(assert_return (invoke "maybe") (i32.const 1))
(assert_return (get $host "trace") (i32.const 123))
WAST
  done
}
