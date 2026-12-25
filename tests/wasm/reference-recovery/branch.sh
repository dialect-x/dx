prepare_branches() {
  local name labels selector
  for name in direct reverse; do
    labels='$inner $outer'
    selector=1
    if [[ $name == reverse ]]; then labels='$outer $inner'; selector=0; fi
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module
  (import "env" "observe" (func \$observe (param i32) (result i32)))
  (func (export "pick") (param i32) (result anyref)
    block \$outer (result anyref)
      block \$inner (result eqref)
        i32.const 12 call \$observe ref.i31
        local.get 0 call \$observe br_table $labels
      end
      drop ref.null any
    end))
WAT
    # Even a statically known selector must satisfy every label.
    wasm-tools parse -o "$work/$name-bad.wasm" <<WAT
(module (func (export "bad") (param anyref) (result anyref)
  block \$outer (result anyref)
    block \$inner (result eqref)
      local.get 0 i32.const $selector br_table $labels
    end
  end))
WAT
    expect_invalid "$name-bad" 'branch values do not match the label at depth 0' bad
    recover_source "$name" "$name-pick" pick
  done
  for name in repeat mixed; do
    wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
    recover_source "$name" "$name-one" "$name"
  done
}

branch_checks() {
  local name suffix zero default
  cat "$fixtures/observe.wast"
  for suffix in '' -pick; do
    for name in direct reverse; do
      zero=-2147483648
      default=12
      if [[ $name == reverse ]]; then zero=12; default=-2147483648; fi
      binary_module "$name$suffix"
      echo '(register "branch")'
      sed "s/@zero@/$zero/g;s/@default@/$default/g" "$fixtures/branch.wast.in"
    done
  done
  for suffix in '' -one; do
    binary_module "repeat$suffix"
    echo '(register "repeat")'
    binary_module "mixed$suffix"
    echo '(register "mixed")'
    cat "$fixtures/results.wast"
  done
}
