#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > continuation.dx <<'DX'
(import std/cli)
(tag first [])
(tag second [i32/T] i32/T)
(fn/type/private Root (FnRef i32/T i32/T) :wasm/open)
(fn/type/private Step (FnRef i32/T i32/T) :wasm/parent Root)
(wasm/rec [Root Step])

(fn/private increment [(n i32/T)] i32/T :wasm/type Step (+ n 1))

(fn/private prepared [] (cont/T i32/T)
  (cont/bind (cont/new (ref/func increment)) 41))

(fn/private unchanged [] (cont/T i32/T i32/T)
  (cont/bind (cont/new (ref/func increment))))

(fn/private answer [] i32/T 42)
(fn/private pass [(n i32/T) (f non-null-funcref)] (FnRef i32/T)
  (if (= n 41) (ref/cast (FnRef i32/T) f) (trap)))
(fn/private adapt [] (cont/T (FnRef i32/T) non-null-funcref)
  (cont/bind (cont/new (ref/func pass)) 41))
(fn/private bound [] i32/T
  (apply (ref/cast (FnRef i32/T) (cont/resume (adapt) (ref/func answer)))))

(fn/private choose [(n i32/T)] i32/T
  (+ 2
    (if (= n 1) (do (cont/suspend first) 0)
      (if (= n 2) (cont/suspend second 40) 0))))
(fn/private run [(n i32/T)] i32/T
  (if false (let unused "discard" 0)
    (cont/resume (cont/new (ref/func choose)) n
      (:on first [_] 7)
      (:on second [x rest] (cont/resume rest x))
      (:on first [_] -1))))
(fn/private local-run [(n i32/T)] i32/T
  (let resume (lambda [(input i32/T)]
    (cont/resume (cont/new (ref/func choose)) input
      (:on first [_] (+ input 6))
      (:on second [x rest] (+ n x))))
    (resume n)))
(fn/private shared-run [(first-offset i32/T) (second-offset i32/T)] i32/T
  (let resume (lambda [(input i32/T)]
    (cont/resume (cont/new (ref/func choose)) input
      (:on first [_] (+ input first-offset))
      (:on second [x rest] (+ second-offset x))))
    (+ (resume 0) (+ (resume 1) (resume 2)))))
(fn main [] unit/T
  (cli/exit (if (and (= (cont/resume (cont/new (ref/func increment)) 41) 42)
    (= (cont/resume (unchanged) 41) 42) (= (cont/resume (prepared)) 42)
    (= (bound) 42) (= (shared-run 6 2) 51) (= (run 0) 2) (= (run 1) 7)
    (= (local-run 0) 2) (= (local-run 1) 7) (= (local-run 2) 42)) (run 2) 1)))
DX
check_exit_42() {
  local status=0
  "$@" || status=$?
  if [[ $status != 42 ]]; then
    printf 'Expected exit status 42, got %s from' "$status" >&2
    printf ' %q' "$@" >&2
    printf '\n' >&2
    return 1
  fi
}
check_exit_42 "$repo/dx" run continuation.dx
"$repo/dx" build continuation.dx -o continuation.wasm
check_exit_42 wasmtime run -W stack-switching=y continuation.wasm
if [[ ${1-} == --native ]]; then
  status=0
  "$repo/dx" build continuation.dx --format native -o continuation 2>err || status=$?
  if [[ $status != 2 || -e continuation ]] || ! grep -q 'without stack switching' err; then
    printf 'Expected the native continuation build to reject stack switching with status 2 and no output file, got status %s.\n' "$status" >&2
    cat err >&2
    exit 1
  fi
fi
cat > small-pages.dx <<'DX'
(import std/cli)
(memory tiny 1 2 :page-size 1)
(fn main [] unit/T
  (do
    (if (= (memory/grow tiny 1) 1) () (cli/exit 1))
    (memory/store-byte tiny 1 42)
    (if (= (memory/grow tiny 1) -1) () (cli/exit 2))
    (cli/exit (memory/load-byte tiny 1))))
DX
check_exit_42 "$repo/dx" run small-pages.dx
"$repo/dx" build small-pages.dx -o small-pages.wasm
check_exit_42 wasmtime run -W custom-page-sizes=y small-pages.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build small-pages.dx --format native -o small-pages
  check_exit_42 env -i PATH=/nonexistent ./small-pages
fi
cat > wide.dx <<'DX'
(import std/cli)
(import std/pair)
(fn main [] unit/T
  (let n (i64/literal "-1")
    (let [lo hi] (i64/mul-wide-unsigned n n)
      (cli/exit (if (and (i64/= lo (i64/literal "1")) (i64/= hi (i64/literal "-2"))) 42 1)))))
DX
check_exit_42 "$repo/dx" run wide.dx
"$repo/dx" build wide.dx -o wide.wasm
check_exit_42 wasmtime run -W wide-arithmetic=y wide.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build wide.dx --format native -o wide
  check_exit_42 env -i PATH=/nonexistent ./wide
fi
cat > exceptional.dx <<'DX'
(import std/cli)
(tag request [] i64/T)
(tag failed [i32/T])
(tag recovered [i32/T] i32/T)
(fn/private work [] i32/T
  (try (i64/low-bits (cont/suspend request))
    (catch failed [code] (+ 1 (cont/suspend recovered code)))))
(fn/private capture [] exception
  (try (throw failed 40) (catch/all [original] original)))
(fn/private run [(forward bool/T)] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on request [rest]
      (if forward
        (cont/resume-throw-ref rest (capture)
          (:on recovered [code next] (cont/resume next (+ code 1))))
        (cont/resume-throw rest failed 40
          (:on recovered [code next] (cont/resume next (+ code 1))))))))
(fn main [] unit/T
  (cli/exit (if (= (run false) 42) (run true) 1)))
DX
check_exit_42 "$repo/dx" run exceptional.dx
"$repo/dx" build exceptional.dx -o exceptional.wasm
check_exit_42 wasmtime run -W stack-switching=y exceptional.wasm
cat > transfer.dx <<'DX'
(module/exports explicit)
(import std/cli)
(import std/pair)
(global (mut visits) i32/T 0)
(tag handoff [] i32/T)
(fn/private peer [(back (cont/T i32/T i32/T))] i32/T (cont/resume back 40))
(fn/private work [] i32/T
  (+ 2 (cont/switch (cont/new (ref/func peer)) handoff)))
(fn/private send-flag [(back (cont/T bool/T i32/T))] i32/T (cont/resume back true))
(fn/private flag [] i32/T
  (if (cont/switch (cont/new (ref/func send-flag)) handoff) 42 0))
(fn/private send-wide [(back (cont/T i64/T i32/T))] i32/T
  (cont/resume back (i64/literal "42")))
(fn/private wide [] i32/T
  (i64/low-bits (cont/switch (cont/new (ref/func send-wide)) handoff)))
(fn/private send-three [(back (cont/T i64/T bool/T i32/T i32/T))] i32/T
  (do
    (global/set visits (+ 1 (global/get visits)))
    (cont/resume back (i64/literal "30") true 12)))
(fn/private ignored [] i32/T
  (let [_ _] (cont/switch (cont/new (ref/func send-three)) handoff)
    (if (= (global/get visits) 1) 42 0)))
(fn main [] unit/T
  (let/*
    [(a (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))
      (b (cont/resume (cont/new (ref/func flag)) (:on handoff :switch)))
      (c (cont/resume (cont/new (ref/func wide)) (:on handoff :switch)))
      (d (cont/resume (cont/new (ref/func ignored)) (:on handoff :switch)))]
    (cli/exit (if (and (= a b) (= b c) (= c d)) d 1))))
DX
check_exit_42 "$repo/dx" run transfer.dx
"$repo/dx" build transfer.dx -o transfer.wasm
check_exit_42 wasmtime run -W stack-switching=y transfer.wasm
cat > exact-import.dx <<'DX'
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(import/fn step "host" "step" [i32/T] i32/T :wasm/type Step :wasm/exact)
(memory tiny 1 1 :page-size 1)
(fn run [] i32/T :effects [step] (step (memory/load-byte tiny 0)))
DX
"$repo/dx" build --module exact-import.dx -o exact-import.wasm
printf 'build\n' | "$repo/dx" build --module --stdio exact-import.dx -o exact-session.wasm >reply
printf '{"ok":true}\n' | diff -u - reply
cmp exact-import.wasm exact-session.wasm
wasm-tools validate --features custom-descriptors,custom-page-sizes exact-import.wasm
wasm-tools print exact-import.wasm >exact-import.wat
if ! grep -Fq '(exact (type ' exact-import.wat; then
  echo 'Expected an exact function import in exact-import.wasm.' >&2
  cat exact-import.wat >&2
  exit 1
fi
cat > exact-global.dx <<'DX'
(fn/private answer [] i32/T 42)
(global saved (FnRef i32/T) (ref/func answer) :wasm/exact)
(type/alias Bytes (:wasm/exact immutable-byte-array/T))
(global bytes Bytes (as Bytes (immutable-byte-array/literal 42)))
(global copy (Nullable Bytes) (global/get bytes))
(export "saved" (global saved))
(export "copy" (global copy))
DX
"$repo/dx" build --module exact-global.dx -o exact-global.wasm
printf 'build\n' | "$repo/dx" build --module --stdio exact-global.dx -o exact-global-session.wasm >global-reply
printf '{"ok":true}\n' | diff -u - global-reply
cmp exact-global.wasm exact-global-session.wasm
wasm-tools validate --features custom-descriptors exact-global.wasm
wasm-tools print exact-global.wasm >exact-global.wat
grep -Fq '(ref (exact ' exact-global.wat
grep -Fq '(ref null (exact ' exact-global.wat
grep -Fq 'global.get ' exact-global.wat
cat > exact-target.dx <<'DX'
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(fn accepts [(f funcref)] bool/T (ref/test :wasm/exact Step f))
(fn take [(f funcref)] (Nullable Step) (ref/cast :wasm/exact (Nullable Step) f))
(fn checked [(f funcref)] (:wasm/exact Step) (ref/cast :wasm/exact Step f))
(fn run [(f (:wasm/exact Step))] i32/T (apply f 41))
(struct Row [(n i32/T)] :wasm/structural)
(table slots (Nullable (:wasm/exact Row)) 1)
(fn remember [(x (:wasm/exact Row))] (Nullable (:wasm/exact Row))
  (do (table/set slots 0 x) (table/get slots 0)))
(fn row [(x any/T)] (:wasm/exact Row) (ref/cast :wasm/exact Row x))
(fn make [] (:wasm/exact Row) (as (:wasm/exact Row) (new Row 42)))
(fn bytes [] (:wasm/exact immutable-byte-array/T)
  (as (:wasm/exact immutable-byte-array/T) (immutable-byte-array/literal 1 2)))
(fn read [(x (:wasm/exact immutable-byte-array/T))] i32/T (byte-array/get x 0))
(fn suffix [(x (:wasm/exact byte-array/T))] byte-array/T
  (match x ((:bytes 1 :rest tail) tail) (_ x)))
DX
"$repo/dx" build --module exact-target.dx -o exact-target.wasm
printf 'build\n' | "$repo/dx" build --module --stdio exact-target.dx -o exact-target-session.wasm >target-reply
printf '{"ok":true}\n' | diff -u - target-reply
cmp exact-target.wasm exact-target-session.wasm
wasm-tools validate --features custom-descriptors exact-target.wasm
wasm-tools print exact-target.wasm >exact-target.wat
grep -Fq 'ref.test (ref (exact ' exact-target.wat
grep -Fq 'ref.cast (ref null (exact ' exact-target.wat
grep -Fq '(param (ref (exact ' exact-target.wat
grep -Fq '(result (ref (exact ' exact-target.wat
grep -Eq '\(table .*1 \(ref null \(exact ' exact-target.wat
grep -Fq 'table.set ' exact-target.wat
grep -Fq 'table.get ' exact-target.wat
# Only the three casts in the source need a dynamic check.
test "$(grep -Fc 'ref.cast (ref ' exact-target.wat)" -eq 3

# Link described constructions in both directions and observe their metadata.
cat > descriptor.dx <<'DX'
(struct Row [(n i32/T)] :wasm/descriptor Info :wasm/structural)
(struct Info [(tag i32/T)] :wasm/structural)
(wasm/rec [Row Info])

(struct Base [(n i32/T)] :wasm/open :wasm/descriptor Meta :wasm/structural)
(struct Meta [(id i32/T)] :wasm/open :wasm/structural)
(wasm/rec [Base Meta])
(struct Child [(n i32/T) (extra i32/T)] :wasm/parent Base :wasm/descriptor Tag :wasm/structural)
(struct Tag [(id i32/T)] :wasm/parent Meta :wasm/structural)
(wasm/rec [Child Tag])

; Records the order of named fields and the descriptor expression.
(import/fn tick "env" "tick" [i32/T] i32/T)
; Attaches the supplied descriptor after evaluating both fields.
(fn attach [(tag (Nullable (:wasm/exact Tag)))] (:wasm/exact Child)
  (as (:wasm/exact Child)
    (new Child {extra (tick 1) n (tick 2)} :wasm/descriptor (do (tick 3) tag))))
; Returns from a field before evaluating the descriptor.
(fn early [] i32/T
  (do (new Child (tick 1) (return 17) :wasm/descriptor (new Tag (tick 3))) 0))
; Observes a null descriptor even when the result is unused.
(fn dropped [] i32/T
  (do (new Child 0 0 :wasm/descriptor (ref/null none/T)) 42))
; Attaches fresh metadata to a global with a named field.
(global stored Row (new Row {n 8} :wasm/descriptor (new Info 34)))
; Reads the fields and the descriptor of the same global.
(fn stored-sum [] i32/T
  (+ (get (global/get stored) n) (get (ref/descriptor Row (global/get stored)) tag)))

; Checks the metadata object identity through an ordinary parent type.
(fn match-parent [(x (Nullable any/T)) (tag (Nullable Meta))] (Nullable Base)
  (ref/cast (Nullable Base) (do (tick 1) x) :wasm/descriptor (do (tick 2) tag)))
; Checks an exact child using its own descriptor.
(fn match-child [(x (Nullable any/T)) (tag (:wasm/exact Tag))] (:wasm/exact Child)
  (ref/cast :wasm/exact Child x :wasm/descriptor tag))
; Preserves the comparison when the program ignores the narrowed result.
(fn drop-cast [(x (Nullable any/T)) (tag Meta)] i32/T
  (do (ref/cast Base x :wasm/descriptor tag) 42))
; Evaluates the source before the descriptor can return.
(fn exit-cast [] i32/T
  (ref/cast Row (do (tick 1) (ref/null none/T)) :wasm/descriptor (return 17)))
; Skips the descriptor when the source exits.
(fn exit-source [] i32/T
  (ref/cast Row (return 3) :wasm/descriptor (new Info (tick 2))))

; Compares a child through its parent and records the operand order.
(fn test-parent [(x (Nullable any/T)) (tag (Nullable Meta))] bool/T
  (ref/test (Nullable Base) (do (tick 1) x) :wasm/descriptor (do (tick 2) tag)))
; Tests an exact child and rejects a null source.
(fn test-child [(x (Nullable any/T)) (tag (:wasm/exact Tag))] bool/T
  (ref/test :wasm/exact Child x :wasm/descriptor tag))
; Retains a possible null descriptor trap when the boolean is unused.
(fn drop-test [(tag (Nullable Meta))] i32/T
  (do (ref/test (Nullable Base) (ref/null none/T) :wasm/descriptor tag) 42))
; Leaves the outer block from either operand before the comparison.
(fn leave-test [(x any/T) (tag Meta) (stage i32/T)] i32/T
  (block :done i32/T
    (if (ref/test Base
      (if (= stage 1) (leave :done 17) (do (tick 1) x))
      :wasm/descriptor (if (= stage 2) (leave :done 21) (do (tick 2) tag)))
      5 6)))

; Reads a child through its parent type.
(fn number [(x Base)] i32/T (get x n))
; Builds metadata for a child.
(fn child-tag [(id i32/T)] (:wasm/exact Tag)
  (as (:wasm/exact Tag) (new Tag id)))

; Reads the actual descriptor through a parent reference.
(fn inspect [(x Base)] Meta (ref/descriptor Base x))
; Retains exactness at the selected type.
(fn inspect-child [(x (Nullable (:wasm/exact Child)))] (:wasm/exact Tag)
  (ref/descriptor Child x))
; Keeps a trapping read even when its result is discarded.
(fn discard [(x (Nullable Child))] i32/T
  (do (ref/descriptor Base x) 42))
; Traps before the exact bottom reference can produce a descriptor.
(fn absent [] (:wasm/exact Tag)
  (ref/descriptor Child (ref/null none/T)))

; Reads an instance supplied by another module.
(fn read [(row Row)] i32/T (get row n))
; Constructs the descriptor itself.
(fn make [(n i32/T)] Info (new Info n))
; Returns a missing instance.
(fn empty [] (Nullable Row) (ref/null Row))
DX
"$repo/dx" build --module descriptor.dx -o descriptor.wasm
printf 'build\n' | "$repo/dx" build --module --stdio descriptor.dx -o descriptor-session.wasm >reply
cmp descriptor.wasm descriptor-session.wasm
wasm-tools validate --features custom-descriptors descriptor.wasm
# A possibly null descriptor remains live before any export can be called.
for site in global table; do
  cat > "trap-$site.dx" <<'DX'
(struct Row [] :wasm/descriptor Info)
(struct Info [])
(wasm/rec [Row Info])
DX
  if [[ $site == global ]]; then
    echo '(global cell Row (new Row :wasm/descriptor (ref/null none/T)))' >> "trap-$site.dx"
  else
    echo '(table cells (Nullable Row) 0 :init (ref/nullable (new Row :wasm/descriptor (ref/null (:wasm/exact Info)))))' >> "trap-$site.dx"
  fi
  "$repo/dx" build --module "trap-$site.dx" -o "trap-$site.wasm"
  wasm-tools validate --features custom-descriptors "trap-$site.wasm"
done
# Import direct structural records and declared arrays without package markers.
cat > structural-slots.dx <<'DX'
(import std/pair)
(array/type Bytes immutable-byte-array/T :wasm/structural)
(struct Item [(value i32/T)] :wasm/descriptor Label :wasm/structural)
(struct Label [(id i32/T)] :wasm/structural)
(wasm/rec [Item Label])

; Receives two direct results from the external producer.
(import/values supply "client" "supply" [(:wasm/exact Label)] (pair/T (:wasm/exact Item) Bytes))
; Sends the described record back across a separate import.
(import/fn read "dx" "read" [Item] i32/T)
; Checks the attached object before consuming both results.
(fn round-trip [] i32/T
  (let/* [
    (tag (as (:wasm/exact Label) (new Label 7)))
    ([item data] (supply tag))
    (info (ref/descriptor Item item))]
    (if (ref/same info tag)
      (+ (read item) (+ (get info id) (byte-array/get data 0))) 0)))
DX
"$repo/dx" build --module structural-slots.dx -o structural-slots.wasm
wasm-tools validate --features custom-descriptors structural-slots.wasm
wasm-tools parse - -o descriptor-client.wasm <<'WAT'
(module
  (rec
    (type $row (descriptor $info) (struct (field i32)))
    (type $info (describes $row) (struct (field i32))))
  (rec
    (type $base (sub (descriptor $meta) (struct (field i32))))
    (type $meta (sub (describes $base) (struct (field i32)))))
  (rec
    (type $child (sub final $base (descriptor $tag) (struct (field i32 i32))))
    (type $tag (sub final $meta (describes $child) (struct (field i32)))))
  (import "dx" "number" (func $number (param (ref $base)) (result i32)))
  (import "dx" "child-tag" (func $child-tag (param i32) (result (ref (exact $tag)))))
  (import "dx" "attach" (func $attach (param (ref null (exact $tag))) (result (ref (exact $child)))))
  (import "dx" "inspect" (func $inspect (param (ref $base)) (result (ref $meta))))
  (import "dx" "inspect-child" (func $inspect-child
    (param (ref null (exact $child))) (result (ref (exact $tag)))))
  (import "dx" "read" (func $read (param (ref $row)) (result i32)))
  (import "dx" "make" (func $make (param i32) (result (ref $info))))
  (type $bytes (array i8))
  (type $mutable (array (mut i8)))
  (func (export "supply") (param (ref (exact $info))) (result (ref (exact $row)) (ref $bytes))
    (struct.new_desc $row (i32.const 24) (local.get 0))
    (array.new_fixed $bytes 1 (i32.const 11)))
  (func (export "wrong") (param (ref (exact $info))) (result (ref (exact $row)) (ref $mutable))
    unreachable)
  (func (export "identity") (result i32)
    (local $info (ref (exact $tag)))
    (local $value (ref (exact $child)))
    (local.set $info (call $child-tag (i32.const 17)))
    (local.set $value (struct.new_desc $child (i32.const 1) (i32.const 2) (local.get $info)))
    (i32.and
      (ref.eq (local.get $info) (call $inspect (local.get $value)))
      (ref.eq (local.get $info) (call $inspect-child (local.get $value)))))
  (func (export "attached") (result i32)
    (local $info (ref (exact $tag)))
    (local $value (ref (exact $child)))
    (local.set $info (call $child-tag (i32.const 11)))
    (local.set $value (call $attach (local.get $info)))
    (i32.and
      (ref.eq (local.get $info) (ref.get_desc $child (local.get $value)))
      (i32.and
        (i32.eq (struct.get $child 0 (local.get $value)) (i32.const 2))
        (i32.eq (struct.get $child 1 (local.get $value)) (i32.const 1)))))
  (func (export "inherited") (result i32)
    (call $number (struct.new_desc $child (i32.const 53) (i32.const 11) (call $child-tag (i32.const 8)))))
  (func (export "read") (result i32)
    (call $read (struct.new_desc $row (i32.const 42) (struct.new $info (i32.const 7)))))
  (func (export "tag") (result i32)
    (struct.get $info 0 (call $make (i32.const 17)))))
WAT
wasm-tools validate --features custom-descriptors descriptor-client.wasm
wasm-tools parse - -o plain-client.wasm <<'WAT'
(module
  (rec
    (type $row (struct (field i32)))
    (type $info (struct (field i32))))
  (import "dx" "read" (func (param (ref $row)) (result i32))))
WAT
# An identical field layout without the reciprocal links has a different runtime identity.
flags=()
if ! node -e 'process.exitCode = +!WebAssembly.validate(require("node:fs").readFileSync("descriptor.wasm"))'; then
  flags+=(--experimental-wasm-custom-descriptors)
fi
node "${flags[@]}" --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const load = file => new WebAssembly.Module(readFileSync(file))
const events = []
const env = {tick(n) { events.push(n); return n }}
const dx = new WebAssembly.Instance(load('descriptor.wasm'), {env}).exports
const client = new WebAssembly.Instance(load('descriptor-client.wasm'), {dx}).exports
const slots = load('structural-slots.wasm')
assert.equal(new WebAssembly.Instance(slots, {dx, client}).exports['round-trip'](), 42)
assert.throws(() => new WebAssembly.Instance(slots, {dx, client: {supply: client.wrong}}), WebAssembly.LinkError)
assert.equal(client.read(), 42)
assert.equal(client.tag(), 17)
assert.equal(client.inherited(), 53)
assert.equal(client.identity(), 1)
assert.equal(client.attached(), 1)
assert.deepEqual(events.splice(0), [1, 2, 3])
assert.equal(dx.early(), 17)
assert.deepEqual(events.splice(0), [1])
assert.throws(() => dx.attach(null), WebAssembly.RuntimeError)
assert.deepEqual(events.splice(0), [1, 2, 3])
assert.throws(() => dx.dropped(), WebAssembly.RuntimeError)
assert.equal(dx['stored-sum'](), 42)
const tag = dx['child-tag'](8)
const other = dx['child-tag'](8)
const item = dx.attach(tag)
assert.deepEqual(events.splice(0), [1, 2, 3])
assert.equal(dx['match-parent'](item, tag), item)
assert.deepEqual(events.splice(0), [1, 2])
assert.equal(dx['match-parent'](null, tag), null)
assert.deepEqual(events.splice(0), [1, 2])
for (const [value, info] of [[item, other], [item, null], [null, null], [42, tag]]) {
  assert.throws(() => dx['match-parent'](value, info), WebAssembly.RuntimeError)
  assert.deepEqual(events.splice(0), [1, 2])
}
assert.equal(dx['match-child'](item, tag), item)
assert.equal(dx['drop-cast'](item, tag), 42)
for (const name of ['match-child', 'drop-cast']) {
  assert.throws(() => dx[name](item, other), WebAssembly.RuntimeError)
  assert.throws(() => dx[name](null, tag), WebAssembly.RuntimeError)
}
assert.equal(dx['exit-cast'](), 17)
assert.deepEqual(events.splice(0), [1])
assert.equal(dx['exit-source'](), 3)
assert.deepEqual(events, [])
for (const [value, info, result] of [[item, tag, 1], [item, other, 0], [null, tag, 1], [42, tag, 0]]) {
  assert.equal(dx['test-parent'](value, info), result)
  assert.deepEqual(events.splice(0), [1, 2])
  assert.equal(dx['test-child'](value, info), Number(value === item && info === tag))
}
for (const value of [item, null, 42]) {
  assert.throws(() => dx['test-parent'](value, null), WebAssembly.RuntimeError)
  assert.deepEqual(events.splice(0), [1, 2])
}
assert.equal(dx['drop-test'](tag), 42)
assert.throws(() => dx['drop-test'](null), WebAssembly.RuntimeError)
for (const [stage, info, result, trace] of [[1, tag, 17, []], [2, tag, 21, [1]], [0, tag, 5, [1, 2]], [0, other, 6, [1, 2]]]) {
  assert.equal(dx['leave-test'](item, info, stage), result)
  assert.deepEqual(events.splice(0), trace)
}
for (const site of ['global', 'table']) {
  const module = load('trap-' + site + '.wasm')
  assert.throws(() => new WebAssembly.Instance(module), WebAssembly.RuntimeError)
}
assert.throws(() => dx.discard(null), WebAssembly.RuntimeError)
assert.throws(() => dx.absent(), WebAssembly.RuntimeError)
assert.equal(dx.empty(), null)
assert.throws(() => new WebAssembly.Instance(load('plain-client.wasm'), {dx}), WebAssembly.LinkError)
JS
wasm-tools parse - -o invalid-descriptor.wasm <<'WAT'
(module
  (rec (type $row (descriptor $info) (struct)) (type $info (struct))))
WAT

# Wasmtime can stop at the exact heap prefix before reaching the result type mismatch.
wasm-tools parse - -o invalid-target.wasm <<'WAT'
(module
  (type $record (struct))
  (func (param anyref) (result i64)
    local.get 0 ref.test (ref (exact $record))))
WAT
node --input-type=module - "$repo" <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const {validateWithWasmtime} = await import(pathToFileURL(process.argv[2] + '/tools/standalone.mjs'))
const check = path => validateWithWasmtime(path, readFileSync(path))
check('descriptor.wasm')
assert.throws(() => check('invalid-descriptor.wasm'), /descriptor with no matching describes/)
check('exact-target.wasm')
assert.throws(() => check('invalid-target.wasm'), /expected i64, found i32/)
JS
