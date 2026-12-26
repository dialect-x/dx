# A local tag can use its slot even when a sibling signature needs a private record.
private_types='(type $base (sub (struct)))
  (rec (type $event (func (param i32))) (type $other (func (param (ref null $base))))
    (type (sub final $base (struct))))'
wasm-tools parse - -o "$work/local-tag.wasm" <<WAT
(module $private_types (tag \$bell (type \$event))
  (func (export "catch") (param i32) (result i32)
    block (result i32)
      try_table (catch \$bell 0) local.get 0 throw \$bell end
      unreachable
    end))
WAT
recover local-tag local-tag-rebuilt
for module in local-tag local-tag-rebuilt; do
  {
    binary_module "$module"
    echo '(assert_return (invoke "catch" (i32.const 42)) (i32.const 42))'
  } >>"$work/check.wast"
done

unsupported_tag() {
  local name=$1 status=0
  echo "(module $private_types $2)" | wasm-tools parse - -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
  "${engine[@]}" "$work/recover.wasm" <"$work/$name.wasm" >"$work/$name.out" 2>"$work/$name.err" || status=$?
  [[ $status == 1 && ! -s $work/$name.out ]] || exit 1
  echo 'unsupported Wasm tag at index 0' | cmp - "$work/$name.err"
}
unsupported_tag private-tag '(tag (type $other))'
unsupported_tag exported-tag '(tag (export "bell") (type $event))'
unsupported_tag imported-tag '(import "host" "bell" (tag (type $event)))'

# The two tag types carry identical payloads in distinct recursive group slots.
tag_types='(rec (type $a (func (param i32))) (type $b (func (param i32))))'
wasm-tools parse - -o "$work/tag-host.wasm" <<WAT
(module $tag_types
  (tag (export "first") (type \$a)) (tag (export "second") (type \$b)))
WAT
wasm-tools parse - -o "$work/tag-client.wasm" <<WAT
(module $tag_types
  (import "host" "event" (tag \$event (type \$b)))
  (func (export "fire") i32.const 42 throw \$event))
WAT
recover tag-host tag-host-rebuilt first second
recover tag-client tag-client-rebuilt
for host in tag-host tag-host-rebuilt; do
  {
    binary_module "$host"
    cat <<WAST
(register "tags")
(module $tag_types
  (import "tags" "first" (tag (type \$a)))
  (export "event" (tag 0)))
(register "host")
WAST
    for client in tag-client tag-client-rebuilt; do
      echo '(assert_unlinkable'
      binary_module "$client"
      echo '"incompatible import type")'
    done
    cat <<WAST
(module $tag_types
  (import "tags" "second" (tag (type \$b)))
  (export "event" (tag 0)))
(register "host")
WAST
    for client in tag-client tag-client-rebuilt; do
      binary_module "$client"
      cat <<WAST
(register "client")
(module $tag_types
  (import "tags" "first" (tag \$first (type \$a)))
  (import "tags" "second" (tag \$second (type \$b)))
  (import "client" "fire" (func \$fire))
  (func (export "payload") (result i32)
    block (result i32)
      block (result i32)
        try_table (catch \$first 0) (catch \$second 1) call \$fire end
        unreachable
      end
      unreachable
    end))
(assert_return (invoke "payload") (i32.const 42))
WAST
    done
  } >>"$work/check.wast"
done
