import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

export function checkWide(compile) {
  const binary = compile(`
(import std/wide :as w)
(import std/pair)
(fn/private add [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/+ (pair/make al ah) (pair/make bl bh)))
(fn/private sub [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/- (pair/make al ah) (pair/make bl bh)))
(fn/private mul [(al i64/T) (ah i64/T) (bl i64/T) (bh i64/T)] w/T
  (w/* (pair/make al ah) (pair/make bl bh)))
(export/values "add" add)
(export/values "sub" sub)
(export/values "mul" mul)
(export/values "signed" w/mul-signed)
(export/values "unsigned" w/mul-unsigned)`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const word = n => BigInt.asIntN(64, n)
  const unsigned = n => BigInt.asUintN(64, n)
  const words = n => [word(n), word(n >> 64n)]
  const packed = (lo, hi) => (unsigned(hi) << 64n) | unsigned(lo)
  function check(al, ah, bl, bh) {
    const a = packed(al, ah), b = packed(bl, bh)
    assert.deepEqual(api.add(al, ah, bl, bh), words(a + b))
    assert.deepEqual(api.sub(al, ah, bl, bh), words(a - b))
    assert.deepEqual(api.mul(al, ah, bl, bh), words(a * b))
    assert.deepEqual(api.signed(al, bl), words(word(al) * word(bl)))
    assert.deepEqual(api.unsigned(al, bl), words(unsigned(al) * unsigned(bl)))
  }
  const edges = [0n, 1n, -1n, 0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, -0x8000000000000000n]
  for (const a of edges) for (const b of edges) {
    check(a, b, b, a)
    check(a, -1n, b, 0n)
  }
  let state = 1729n
  function next() {
    state = unsigned(state * 6364136223846793005n + 1442695040888963407n)
    return word(state)
  }
  for (let i = 0; i < 1000; i++) check(next(), next(), next(), next())
}

// Node cannot instantiate the wide-arithmetic proposal.
// Generate the expected words with BigInt, then run the native and portable functions in Wasmtime.
export function checkNativeWide(compile, work) {
  const word = n => BigInt.asIntN(64, n)
  const unsigned = n => BigInt.asUintN(64, n)
  const packed = (lo, hi) => unsigned(lo) | (unsigned(hi) << 64n)
  const cases = []
  function addCase(al, ah, bl, bh) {
    const a = packed(al, ah), b = packed(bl, bh)
    const words = [al, ah, bl, bh]
    for (const value of [a + b, a - b, al * bl, unsigned(al) * unsigned(bl)]) {
      words.push(word(value), word(value >> 64n))
    }
    cases.push('(check ' + words.map(n => `(i64/literal "${n}")`).join(' ') + ')')
  }
  const edges = [0n, 1n, -1n, 0xffffffffn, 1n << 32n, (1n << 63n) - 1n, -(1n << 63n)]
  for (const a of edges) for (const b of edges) addCase(a, b, b, a)
  let state = 1729n
  function next() {
    state = word(state * 6364136223846793005n + 1442695040888963407n)
    return state
  }
  for (let i = 0; i < 64; i++) addCase(next(), next(), next(), next())

  const binary = compile(`
(import std/wide)
(import std/pair)
(import std/i64 :as n)
(fn/private words-match [(native wide/T) (portable wide/T) (low i64/T) (high i64/T)] bool/T
  (and (i64/= (get native first) low) (i64/= (get native second) high)
    (i64/= (get portable first) low) (i64/= (get portable second) high)))
(fn/private check [(al n/T) (ah n/T) (bl n/T) (bh n/T)
  (sl i64/T) (sh i64/T) (dl i64/T) (dh i64/T)
  (ml i64/T) (mh i64/T) (ul i64/T) (uh i64/T)] bool/T
  (let/* [
    (a (pair/make al ah))
    (b (pair/make bl bh))]
    (and (words-match (i64/add128 al ah bl bh) (wide/+ a b) sl sh)
      (words-match (n/sub128 al ah bl bh) (wide/- a b) dl dh)
      (words-match (n/mul-wide al bl) (wide/mul-signed al bl) ml mh)
      (words-match (i64/mul-wide-unsigned al bl) (wide/mul-unsigned al bl) ul uh)
      (words-match (|> al (n/add128 ah bl bh)) (wide/+ a b) sl sh)
      (words-match (|> al (i64/sub128 ah bl bh)) (wide/- a b) dl dh)
      (words-match (|> al (i64/mul-wide bl)) (wide/mul-signed al bl) ml mh)
      (words-match (|> al (n/mul-wide-unsigned bl)) (wide/mul-unsigned al bl) ul uh))))
(fn run [] bool/T (and ${cases.join(' ')}))`)
  const file = join(work, 'wide-arithmetic.wasm')
  writeFileSync(file, binary)
  const result = execFileSync('wasmtime', ['run', '-W', 'wide-arithmetic=y', '--invoke', 'run', file],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
  assert.equal(result.trim(), '1')
}

export function checkModuleOperators(compile) {
  const ops = `
(fn forward [(a i32/T) (b i32/T)] i32/T (i32/+ (+ a b) (* b a)))
(fn + [(a i32/T) (b i32/T)] i32/T (i32/- a b))
(fn/private * [(a i32/T) (b i32/T)] i32/T (i32/+ a b))
(fn - [(a i32/T) (b i32/T)] i32/T (* a b))
(fn through [(a i32/T)] i32/T (apply (ref/func +) a 2))
(fn shadow [(+ (-> i32/T i32/T))] i32/T (i32/+ (+ 5) 1))`
  const source = `
(module/exports explicit)
(import demo/ops :as i64)
(export "demo/ops/forward" i64/forward)
(export "demo/ops/through" i64/through)
(export "run" run)
(export "shadowed" shadowed)
(fn run [] i32/T (+ (i64/+ 8 3) (* 2 (i64/- 1 2))))
(fn shadowed [] i32/T (i64/shadow (lambda [x] (* x 3))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['demo/ops', ops]])))).exports
  assert.equal(api.run(), 11)
  assert.equal(api.shadowed(), 16)
  assert.equal(api['demo/ops/forward'](8, 3), 16)
  assert.equal(api['demo/ops/through'](11), 9)
  assert.equal(api['demo/ops/*'], undefined)
}

export function checkRecoveredWide(compile, recover, work) {
  const assemble = wat => execFileSync('wasm-tools', ['parse'], {input: wat})
  const invoke = (file, name, args) => execFileSync('wasmtime',
    ['run', '-W', 'wide-arithmetic=y', '--invoke', name, file, ...args.map(String)],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim().split(/\s+/).map(BigInt)
  const u64 = n => BigInt.asUintN(64, n)
  const packed = (low, high) => u64(low) | (u64(high) << 64n)
  const operations = [
    ['mul_wide_s', 'mul-wide', 2, (a, b) => a * b],
    ['mul_wide_u', 'mul-wide-unsigned', 2, (a, b) => u64(a) * u64(b)],
    ['add128', 'add128', 4, (a, b, c, d) => packed(a, b) + packed(c, d)],
    ['sub128', 'sub128', 4, (a, b, c, d) => packed(a, b) - packed(c, d)],
  ]
  const fixture = assemble(`(module
    (func (export "add") (param i64 i64 i64 i64) (result i64 i64)
      local.get 0 local.get 1 local.get 2 local.get 3 i64.add128)
    (func (export "mul") (param i64 i64) (result i64 i64)
      local.get 0 local.get 1 i64.mul_wide_u))`)
  for (const [label, inputs, expected] of [
    ['add', [-1n, 7n, 1n, 10n], [0n, 18n]],
    ['mul', [-1n, -1n], [1n, -2n]],
  ]) {
    const src = recover(fixture, label)
    const rebuilt = compile(src)
    assert.deepEqual(compile(recover(rebuilt, label)), rebuilt)
    const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
    assert.doesNotMatch(wat, /struct\.(new|get)|local\.(set|tee)/)
    for (const binary of [fixture, rebuilt]) {
      const file = join(work, 'wide-pair.wasm')
      writeFileSync(file, binary)
      assert.deepEqual(invoke(file, label, inputs), expected)
    }
  }

  // A helper with reversed fields must keep the caller's intended result order.
  const swapped = compile(`
(import std/pair)
(fn/private reverse [(a i64/T) (b i64/T)] (pair/T i64/T i64/T) (new pair/T b a))
(fn/private product [(x i64/T) (y i64/T)] (pair/T i64/T i64/T)
  (let [lo hi] (i64/mul-wide x y) (reverse lo hi)))
(export/values "product" product)`)
  for (const binary of [swapped, compile(recover(swapped, 'product'))]) {
    const file = join(work, 'wide-reversed.wasm')
    writeFileSync(file, binary)
    assert.deepEqual(invoke(file, 'product', [-3n, 2n]), [-1n, -6n])
  }

  const provider = {host: {words: () => [-7n, 1n << 60n]}}
  const imported = '(import "host" "words" (func $words (result i64 i64)))'
  for (const body of ['call $words', 'i32.const 1 call $words return',
    'return_call $words', 'block (result i64 i64) call $words br 0 end',
    'block call $words br 1 end unreachable']) {
    const original = assemble(`(module ${imported} (func (export "read") (result i64 i64) ${body}))`)
    for (const bytes of [original, compile(recover(original, 'read'))]) {
      assert.deepEqual(new WebAssembly.Instance(new WebAssembly.Module(bytes), provider).exports.read(), provider.host.words())
    }
  }
  for (const word of ['i64.const 1 i32.const 2', 'i32.const 1 i64.const 2']) {
    for (const exit of ['', 'return', 'br 0']) {
      const bad = assemble(`(module (func (export "read") (result i64 i64) ${word} ${exit}))`)
      assert.equal(recover(bad, 'read'), 'invalid')
    }
  }
  const badTail = assemble(`(module ${imported} (func (export "read") (result i32 i32) return_call $words))`)
  assert.equal(recover(badTail, 'read'), 'signature')
  for (const [opcode, dx, arity, evaluate] of operations) {
    const operands = Array.from({length: arity}, (_, i) => `i32.const ${i} local.get ${i} call $mark`).join('\n')
    for (const high of [false, true]) {
      const original = assemble(`(module
        (global $visits (mut i32) (i32.const 0))
        (func $mark (param i32 i64) (result i64)
          local.get 0 global.get $visits i32.ne if unreachable end
          global.get $visits i32.const 1 i32.add global.set $visits local.get 1)
        (func (export "run") (param ${Array(arity).fill('i64').join(' ')}) (result i64) (local $hi i64)
          ${operands} i64.${opcode} ${high ? 'local.set $hi drop local.get $hi' : 'drop'}
          global.get $visits i32.const ${arity} i32.ne if unreachable end))`)
      const source = recover(original, 'run')
      assert.equal(source.split(`(i64/${dx} `).length - 1, 1, source)
      assert.equal(source.split('(import std/pair)').length - 1, 1, source)
      const files = ['original-wide.wasm', 'recovered-wide.wasm'].map(name => join(work, name))
      writeFileSync(files[0], original)
      writeFileSync(files[1], compile(source))
      for (const inputs of [[-1n, -1n, 1n, 0n], [-(1n << 63n), 2n, -1n, 3n]]) {
        const args = inputs.slice(0, arity)
        const expected = BigInt.asIntN(64, evaluate(...args) >> (high ? 64n : 0n))
        for (const file of files) assert.deepEqual(invoke(file, 'run', args), [expected], dx)
      }
    }
  }
}
