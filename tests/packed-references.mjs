import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

export function checkPackedReferences(compile) {
  const instantiate = (binary, imports) => new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports
  // An independently assembled provider fixes the packed widths and mutability even if dX's producer and consumer would otherwise agree on a wrong ABI.
  {
    const host = instantiate(execFileSync('wasm-tools', ['parse', '-'], {input: `(module
      (type $text (array (mut i16)))
      (type $bytes (array (mut i8)))
      (type $frozen (array i8))
      (type $words (array i16))
      (type $texts (array (mut (ref $text))))
      (type $buffers (array (mut (ref null $bytes))))
      (func (export "immutable") (result eqref) i32.const 0 array.new_default $frozen)
      (func (export "words") (result eqref) i32.const 0 array.new_default $words)
      (func (export "texts") (param (ref $text)) (result eqref)
        local.get 0 array.new_fixed $texts 1)
      (func (export "buffers") (param (ref null $bytes)) (result eqref)
        local.get 0 array.new_fixed $buffers 1)
      (func (export "text") (param (ref $text)) (result (ref $text)) local.get 0)
      (func (export "bytes") (param (ref $bytes)) (result (ref $bytes)) local.get 0)
      (func (export "frozen") (param (ref $frozen)) (result (ref $frozen)) local.get 0)
      (func (export "encode") (param (ref $text)) (result (ref null $bytes)) ref.null $bytes)
      (func (export "decode") (param (ref $bytes)) (result (ref null $text)) ref.null $text)
      (func (export "wrongResult") (param (ref $text)) (result (ref null $text)) ref.null $text)
      (func (export "wrongParam") (param (ref $bytes)) (result (ref null $bytes)) ref.null $bytes)
      (func (export "first") (param (ref $bytes)) (result i32)
        local.get 0 i32.const 0 array.get_u $bytes)
      (func (export "unit") (param (ref $text) i32) (result i32)
        local.get 0 local.get 1 array.get_u $text))`}))
    const client = instantiate(compile(`
      (type/alias Text (FnRef text/T text/T))
      (type/alias Bytes (FnRef byte-array/T byte-array/T))
      (fn classify [(f funcref)] i32/T
        (match f
          ((:is Text _) 1)
          ((:is Bytes _) 2)
          ((:is (FnRef text/T (Nullable byte-array/T)) _) 3)
          ((:is (FnRef byte-array/T (Nullable text/T)) _) 4)
          (_ 0)))
      (enum Field (Value eq/T))
      (fn size [(v (Nullable eq/T))] i32/T
        (match v
          (null -1)
          ((:is text/T s) (text/code-unit-length s))
          ((:is byte-array/T b) (+ 100 (byte-array/length b)))
          ((array _) -2)
          (_ -3)))
      (fn is-text [(v (Nullable eq/T))] bool/T (ref/test text/T v))
      (fn as-text [(v (Nullable eq/T))] (Nullable text/T) (ref/cast (Nullable text/T) v))
      (fn as-bytes [(v eq/T)] byte-array/T (ref/cast byte-array/T v))
      (fn unpack [(v eq/T)] (Nullable eq/T)
        (match (variant Field Value v)
          ((Value (:is (array/T text/T) xs)) (ref/nullable (eq/of-ref (array/get xs 0))))
          ((Value (:is (array/T (Nullable byte-array/T)) xs)) (eq/of-ref (array/get xs 0)))
          (_ (trap))))
      (fn message [(blank bool/T)] text/T (if blank "" "é🙂水"))
      (fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
      (fn echo [(f funcref) (s text/T)] text/T (apply (ref/cast Text f) s))
      (fn pass [(f funcref) (b byte-array/T)] byte-array/T (apply (ref/cast Bytes f) b))
      (fn update [(b byte-array/T)] unit/T (byte-array/set b 0 255))`))
    for (const [name, expected] of Object.entries({
      text: 1, bytes: 2, encode: 3, decode: 4, frozen: 0, wrongResult: 0, wrongParam: 0,
    })) assert.equal(client.classify(host[name]), expected, name)
    assert.equal(client.size(null), -1)
    assert.equal(client['is-text'](null), 0)
    assert.equal(client['as-text'](null), null)
    assert.equal(client.unpack(host.buffers(null)), null)
    for (const value of [host.immutable(), host.words()]) {
      assert.equal(client.size(value), -2)
      assert.throws(() => client['as-text'](value), WebAssembly.RuntimeError)
      assert.throws(() => client['as-bytes'](value), WebAssembly.RuntimeError)
    }
    for (const value of ['', 'é🙂水']) {
      const text = client.message(Number(value === ''))
      assert.equal(client.size(text), value.length)
      assert.equal(client['is-text'](text), 1)
      assert.equal(client['as-text'](text), text)
      assert.equal(client.unpack(host.texts(text)), text)
      assert.throws(() => client['as-bytes'](text), WebAssembly.RuntimeError)
      assert.equal(client.echo(host.text, text), text)
      for (let i = 0; i < value.length; i++) assert.equal(host.unit(text, i), value.charCodeAt(i))
      assert.throws(() => client.echo(host.bytes, text), WebAssembly.RuntimeError)
    }
    for (const n of [0, 1]) {
      const bytes = client.buffer(n)
      assert.equal(client.size(bytes), 100 + n)
      assert.equal(client['is-text'](bytes), 0)
      assert.equal(client['as-bytes'](bytes), bytes)
      assert.equal(client.unpack(host.buffers(bytes)), bytes)
      assert.throws(() => client['as-text'](bytes), WebAssembly.RuntimeError)
      const returned = client.pass(host.bytes, bytes)
      assert.equal(returned, bytes)
      if (n) {
        client.update(returned)
        assert.equal(host.first(bytes), 255)
      }
      assert.throws(() => client.pass(host.frozen, bytes), WebAssembly.RuntimeError)
    }
  }

  const provider = instantiate(compile(`
    (import std/pair)
    (global greeting (Nullable text/T) (ref/nullable "é🙂水"))
    (export "greeting" (global greeting))
    (global (mut saved) (Nullable byte-array/T) (ref/null byte-array/T))
    (export "saved" (global saved))
    (tag changed [byte-array/T (Nullable text/T)])
    (export "changed" (tag changed))
    (fn/private notify [(b byte-array/T)] unit/T (throw changed b (global/get greeting)))
    (export/values "notify" notify)
    (fn echo [(b byte-array/T)] byte-array/T b)
    (fn first [(lines (array/T text/T))] text/T (array/get lines 0))
    (fn/private split [(b byte-array/T)] (pair/T (Nullable text/T) byte-array/T)
      (pair/make (global/get greeting) b))
    (export/values "split" split)`))
  const consumer = compile(`
    (import std/pair)
    (type/alias Reply (pair/T (Nullable text/T) byte-array/T))
    (type/alias Lines (array/T text/T))
    (import/global greeting "p" "greeting" (Nullable text/T))
    (import/global (mut saved) "p" "saved" (Nullable byte-array/T))
    (import/tag changed "p" "changed" [byte-array/T (Nullable text/T)])
    (import/fn notify "p" "notify" [byte-array/T] unit/T)
    (import/fn echo "p" "echo" [byte-array/T] byte-array/T)
    (import/fn first "p" "first" [Lines] text/T)
    (import/values split "p" "split" [byte-array/T] Reply)
    (table slots funcref 2)
    (elements slots 0 [echo split])
    (fn create [] byte-array/T (byte-array/repeat 0 1))
    (fn store [(b byte-array/T)] unit/T (global/set saved (ref/nullable (echo b))))
    (fn line [] text/T (first (array/literal text/T (ref/require-non-null (global/get greeting)))))
    (fn valid [] bool/T (text/= (line) "é🙂水"))
    (fn via [(b byte-array/T)] byte-array/T (table/call slots 0 [byte-array/T] byte-array/T b))
    (fn/private direct [(b byte-array/T)] Reply (split b))
    (fn/private indirect [(b byte-array/T)] Reply (table/call-values slots 1 [byte-array/T] Reply b))
    (fn/private caught [(b byte-array/T)] Reply
      (try (do (notify b) (trap)) (catch changed [payload label] (pair/make label payload))))
    (export/values "direct" direct)
    (export/values "indirect" indirect)
    (export/values "caught" caught)`)
  const client = instantiate(consumer, {p: provider})
  const bytes = client.create()
  assert.equal(provider.saved.value, null)
  client.store(bytes)
  assert.equal(provider.saved.value, bytes)
  assert.equal(client.valid(), 1)
  assert.equal(client.line(), provider.greeting.value)
  assert.equal(client.via(bytes), bytes)
  for (const call of [client.direct, client.indirect, client.caught]) {
    const [label, payload] = call(bytes)
    assert.equal(label, provider.greeting.value)
    assert.equal(payload, bytes)
  }
  const wrong = instantiate(compile(`
    (import std/pair)
    (global (mut saved) (Nullable text/T) (ref/null text/T))
    (export "saved" (global saved))
    (tag changed [byte-array/T text/T])
    (export "changed" (tag changed))
    (fn echo [(s text/T)] text/T s)
    (fn first [(xs (array/T byte-array/T))] text/T "")
    (fn/private split [(b byte-array/T)] (pair/T text/T byte-array/T) (pair/make "" b))
    (export/values "split" split)`))
  for (const name of ['saved', 'changed', 'echo', 'first', 'split']) {
    const p = {...provider, [name]: wrong[name]}
    assert.throws(() => instantiate(consumer, {p}), WebAssembly.LinkError, name)
  }
}
